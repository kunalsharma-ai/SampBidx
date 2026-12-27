import { BadRequestException, ForbiddenException, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { createHash } from "crypto";
import {
  ABSENCE_KINDS, addCounts, calendarWorks, completeCounts, consistency, DONE_ACTIONS, fairTarget, localDay, localParts, localToday, NOW_KEYS, PERIOD_LABEL, quietMinutes, resolvePeriod, sanitizeWork, targetsOf, tatMinutes, WORK_ACTION_KEYS, WORK_ACTIONS,
  workRates, workStatus, zonedTime, type AbsenceKind, type DueCounts, type Period, type PresenceStatus, type RawCounts, type TargetPeriod, type TargetScope, type WorkTargetState, type TatSettings, type WorkCounts, type WorkKey, type WorkSettings, type WorkStatus,
} from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { can, type AuthUser } from "../common/context";
import { withTeamsBelow } from "../common/organisation";
import { PrismaService } from "../common/prisma.service";
import { bidWhere, rfqWhere } from "../common/scope";
import { tatConfig } from "../dashboards/clock";
import { PeopleService } from "../organisation/people.service";
import { PresenceService } from "../people/presence.service";
import { EventsService } from "../realtime/events.service";
import { workContext, workDue, workEvents, workNow, type Range } from "./work.sql";
import { stamp } from "./record";

const DAY = 86400_000;
/** Several people look at the same board: within this time they share one answer of the database. */
const FRESH_MS = 3000, HINT_MS = 2000, HINT_MAX_MS = 20_000;
const NO_DUE: DueCounts = { due: 0, done: 0, onTime: 0 };

export interface Rules { tz: string; cal: TatSettings; work: WorkSettings; fyStart: number; now: Date; today: string }
export interface Filter { teamId?: string; userId?: string; role?: string }
export interface Span extends Range { label: string; /** Days of the organisation, first and last */ first: string; last: string; before: Range | null }
export interface Employee { id: string; name: string; title: string | null; role: string; code: string | null; team: { id: string; name: string } | null; photo: string | null; managers: { id: string; name: string }[]; gone: boolean }
export interface TaskRef { text: string; at: Date; ref: string | null; link: string | null }

const next = (day: string, n = 1) => new Date(+new Date(`${day}T12:00:00Z`) + n * DAY).toISOString().slice(0, 10);
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay();
export const isWorkday = (day: string, cal: TatSettings) => cal.workingDays.includes(weekday(day)) && !cal.holidays.includes(day);
export const daysOf = (first: string, last: string) => { const out: string[] = []; for (let d = first; d <= last && out.length < 800; d = next(d)) out.push(d); return out; };

@Injectable()
export class WorkService implements OnModuleInit, OnModuleDestroy {
  private cache = new Map<string, { at: number; v: Promise<unknown> }>();
  /** How long the slowest count of an organisation took last time, in milliseconds */
  private cost = new Map<string, number>();
  private waiting = new Map<string, NodeJS.Timeout>();
  constructor(private prisma: PrismaService, private people: PeopleService, private presence: PresenceService, private events: EventsService) {}

  // ---------------------------------------------------------------- Live
  onModuleInit() { AuditService.heard = (tenantId, action) => { if (tenantId && (action in WORK_ACTIONS || action.startsWith("auth.") || action.startsWith("work."))) this.hint(tenantId); }; }
  onModuleDestroy() { AuditService.heard = null; for (const t of this.waiting.values()) clearTimeout(t); }
  /** Tells open pages that something was finished, at most once in two seconds (less often where counting takes long), without saying what or by whom. */
  hint(tenantId: string) {
    if (this.waiting.has(tenantId)) return;
    const t = setTimeout(() => { this.waiting.delete(tenantId); this.forget(tenantId); this.events.broadcast(`presence:${tenantId}`, "work", {}); }, Math.min(HINT_MAX_MS, Math.max(HINT_MS, 10 * (this.cost.get(tenantId) ?? 0)))); t.unref?.(); this.waiting.set(tenantId, t);
  }
  forget(tenantId: string) { for (const k of this.cache.keys()) if (k.startsWith(tenantId)) this.cache.delete(k); }
  private once<T>(key: string, make: () => Promise<T>): Promise<T> {
    const hit = this.cache.get(key); if (hit && Date.now() - hit.at < (process.env.NODE_ENV === "test" ? 0 : FRESH_MS)) return hit.v as Promise<T>;
    if (this.cache.size > 500) this.cache.clear();
    const start = Date.now(), v = make(); this.cache.set(key, { at: start, v }); const org = key.split(":")[0];
    v.then(() => { const ms = Date.now() - start, was = this.cost.get(org) ?? 0; this.cost.set(org, ms > was ? ms : Math.round(was * 0.9)); }, () => this.cache.delete(key)); return v;
  }

  // ---------------------------------------------------------------- Rules and dates
  async rules(tenantId: string): Promise<Rules> {
    const [cal, t] = await Promise.all([tatConfig(this.prisma, tenantId), this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } })]);
    const s = t.settings as { work?: unknown; financialYearStart?: number }; const now = new Date();
    return { tz: cal.timezone, cal, work: sanitizeWork(s.work), fyStart: Number(s.financialYearStart ?? 4) || 4, now, today: localDay(now, cal.timezone) };
  }
  dayRange(first: string, last: string, tz: string): Range { return { from: zonedTime(first, 0, 0, tz), to: zonedTime(next(last), 0, 0, tz) }; }
  span(r: Rules, q: { period: Period; from?: string; to?: string }): Span {
    const p = resolvePeriod(q.period, localToday(r.now, r.tz), r.fyStart, { from: q.from ?? null, to: q.to ?? q.from ?? null });
    if (!p.from || !p.to) throw new BadRequestException("Choose a period with a first and a last day");
    const first = p.from.toISOString().slice(0, 10), last = next(p.to.toISOString().slice(0, 10), -1), n = Math.round((+p.to - +p.from) / DAY);
    if (n < 1) throw new BadRequestException("The last day is before the first day"); if (n > 400) throw new BadRequestException("Choose at most 400 days");
    // A period that still runs is compared with the same part of the one before, so Monday is not measured against a whole week.
    const range = this.dayRange(first, last, r.tz), before = this.dayRange(next(first, -n), next(first, -1), r.tz); if (r.now < range.to && r.now > range.from) before.to = new Date(Math.min(+before.to, +before.from + (+r.now - +range.from)));
    return { ...range, first, last, label: q.period === "custom" ? (first === last ? first : `${first} to ${last}`) : PERIOD_LABEL[q.period], before };
  }
  /** The day, week or month a target runs for, from its first day to its last. */
  targetSpan(r: Rules, period: TargetPeriod) {
    const d = r.today; if (period === "DAY") return { first: d, last: d };
    if (period === "WEEK") { const first = next(d, -((weekday(d) + 6) % 7)); return { first, last: next(first, 6) }; }
    const first = `${d.slice(0, 7)}-01`; return { first, last: new Date(Date.UTC(+d.slice(0, 4), +d.slice(5, 7), 0, 12)).toISOString().slice(0, 10) };
  }

  // ---------------------------------------------------------------- People
  /** People whose work this person may see: Members themselves, Admins the teams they look after, Super Admins everyone. */
  async employees(u: AuthUser, f: Filter = {}, former = false): Promise<Employee[]> {
    const tenantId = u.tenantId as string;
    const mine: Prisma.UserWhereInput = u.level === "member" ? { id: u.id, tenantId, deletedAt: null } : await this.people.visible(u);
    const teams = f.teamId ? await withTeamsBelow(this.prisma, tenantId, [f.teamId]) : null;
    const rows = await this.prisma.user.findMany({
      where: { AND: [mine, { isPlatform: false, activatedAt: { not: null }, ...(former ? {} : { status: "ACTIVE" }) }, ...(teams ? [{ workspaceId: { in: teams } }] : []), ...(f.userId ? [{ id: f.userId }] : []), ...(f.role ? [{ role: f.role as "ADMIN" }] : [])] },
      select: { id: true, name: true, title: true, role: true, status: true, employeeCode: true, userNo: true, workspaceId: true, workspace: { select: { id: true, name: true } }, personal: { select: { photoId: true } } }, orderBy: { name: "asc" }, take: 5000,
    });
    const managers = await this.managers(tenantId);
    return rows.map((x) => ({ id: x.id, name: x.name, title: x.title, role: x.role as string, code: x.employeeCode || (x.userNo ? `#${x.userNo}` : null), team: x.workspace, photo: x.personal?.photoId ?? null, managers: x.role === "MEMBER" ? managers(x.workspaceId).filter((m) => m.id !== x.id) : [], gone: x.status !== "ACTIVE" }));
  }
  /** Bid Managers of a team: Admins placed in it or above it, or given it. Those for the whole organisation only when a team has none of its own. */
  private async managers(tenantId: string) {
    const [admins, teams] = await Promise.all([
      this.prisma.user.findMany({ where: { tenantId, role: "ADMIN", status: "ACTIVE", deletedAt: null }, select: { id: true, name: true, workspaceId: true, manageScope: true, managedTeamIds: true }, orderBy: { name: "asc" } }),
      this.prisma.workspace.findMany({ where: { tenantId }, select: { id: true, parentId: true } }),
    ]);
    const up = new Map(teams.map((t) => [t.id, t.parentId])); const known = new Map<string | null, { id: string; name: string }[]>();
    return (teamId: string | null) => {
      const had = known.get(teamId); if (had) return had; const chain = new Set<string>(); for (let t = teamId; t && !chain.has(t); t = up.get(t) ?? null) chain.add(t);
      const own = admins.filter((a) => [a.workspaceId, ...a.managedTeamIds].some((t) => !!t && chain.has(t))); const out = (own.length ? own : admins.filter((a) => a.manageScope === "ORG")).map((a) => ({ id: a.id, name: a.name })); known.set(teamId, out); return out;
    };
  }
  async one(u: AuthUser, id: string): Promise<Employee> { const [p] = await this.employees(u, { userId: id }, true); if (!p) throw new NotFoundException("You cannot see this person"); return p; }

  // ---------------------------------------------------------------- Counting
  /** Every person of the organisation. Whoever asks picks the people they may see from it. */
  private raw(tenantId: string, r: Range) {
    return this.once(`${tenantId}:ev:${+r.from}:${+r.to}`, async () => {
      const rows = await this.prisma.$queryRaw<{ uid: string; kind: string; n: number }[]>`${workEvents(tenantId, r)} SELECT uid, kind, count(DISTINCT item)::int AS n FROM ev WHERE uid IS NOT NULL GROUP BY uid, kind`;
      const m = new Map<string, Record<string, number>>(); for (const x of rows) { const c = m.get(x.uid) ?? {}; c[x.kind] = x.n; m.set(x.uid, c); } return m;
    });
  }
  private nowRows(tenantId: string, r: Rules) {
    const t = next(r.today);
    return this.once(`${tenantId}:now`, async () => new Map((await this.prisma.$queryRaw<({ uid: string } & Record<string, number>)[]>(workNow(tenantId, r.now, this.dayRange(t, t, r.tz)))).map((x) => [x.uid, x])));
  }
  async counts(tenantId: string, r: Rules, range: Range): Promise<(id: string) => WorkCounts & { late: number }> {
    const [ev, now] = await Promise.all([this.raw(tenantId, range), this.nowRows(tenantId, r)]);
    return (id) => { const n = now.get(id); const raw = { ...(ev.get(id) ?? {}) } as RawCounts & { late?: number }; if (n) for (const k of NOW_KEYS) raw[k] = n[k]; return { ...completeCounts(raw), late: raw.late ?? 0 }; };
  }
  async due(tenantId: string, range: Range): Promise<(id: string) => DueCounts> {
    const m = await this.once(`${tenantId}:due:${+range.from}:${+range.to}`, async () => new Map((await this.prisma.$queryRaw<({ uid: string } & DueCounts)[]>(workDue(tenantId, range))).map((x) => [x.uid, { due: x.due, done: x.done, onTime: x.onTime }])));
    return (id) => m.get(id) ?? NO_DUE;
  }
  async context(tenantId: string, range: Range) { return new Map((await this.prisma.$queryRaw<{ uid: string; n: number; minutes: number; countries: number }[]>(workContext(tenantId, range))).map((x) => [x.uid, x])); }
  /** Totals of a group. A bid that two people worked on counts once here. */
  async together(tenantId: string, list: (WorkCounts & { late: number })[], ids: string[], range: Range): Promise<WorkCounts> {
    const sum = addCounts(list); if (ids.length < 2) return sum; const mine = new Set(ids);
    const shared = await this.once(`${tenantId}:shared:${+range.from}:${+range.to}`, () => this.prisma.$queryRaw<{ who: string[] }[]>`${workEvents(tenantId, range)} SELECT array_agg(DISTINCT uid) AS who FROM ev WHERE kind = 'bid_created' AND uid IS NOT NULL GROUP BY item HAVING count(DISTINCT uid) > 1`);
    return { ...sum, bid_created: sum.bid_created - shared.reduce((n, x) => n + Math.max(0, x.who.filter((w) => mine.has(w)).length - 1), 0) };
  }
  /** Finished work per day of the organisation and person. */
  async daily(tenantId: string, r: Rules, range: Range, ids: string[]) {
    if (!ids.length) return [];
    const rows = await this.prisma.$queryRaw<{ uid: string; kind: string; day: string; n: number }[]>`${workEvents(tenantId, range)}
      SELECT uid, kind, to_char(at AT TIME ZONE 'UTC' AT TIME ZONE ${r.tz}, 'YYYY-MM-DD') AS day, count(DISTINCT item)::int AS n FROM ev WHERE uid = ANY (${ids}::text[]) GROUP BY uid, kind, 3`;
    const m = new Map<string, { uid: string; day: string; raw: Record<string, number> }>(); for (const x of rows) { const k = `${x.uid}:${x.day}`, c = m.get(k) ?? { uid: x.uid, day: x.day, raw: {} }; c.raw[x.kind] = x.n; m.set(k, c); }
    return [...m.values()].map((x) => ({ uid: x.uid, day: x.day, counts: completeCounts(x.raw as RawCounts) }));
  }
  /** Finished work of today by the hour of the organisation. */
  async hourly(tenantId: string, r: Rules, ids: string[]) {
    const today = this.dayRange(r.today, r.today, r.tz), mine = new Set(ids);
    const rows = await this.once(`${tenantId}:hours:${r.today}`, () => this.prisma.$queryRaw<{ uid: string; kind: string; hour: number; n: number }[]>`${workEvents(tenantId, today)}
      SELECT uid, kind, extract(hour FROM at AT TIME ZONE 'UTC' AT TIME ZONE ${r.tz})::int AS hour, count(DISTINCT item)::int AS n FROM ev WHERE uid IS NOT NULL GROUP BY uid, kind, 3`);
    const by = new Map<number, Record<string, number>>(); for (const x of rows) if (mine.has(x.uid)) { const c = by.get(x.hour) ?? {}; c[x.kind] = (c[x.kind] ?? 0) + x.n; by.set(x.hour, c); }
    const now = localParts(r.now, r.tz).hour; const from = Math.min(+r.cal.start.slice(0, 2), ...by.keys(), now), to = Math.max(now, ...by.keys());
    return Array.from({ length: to - from + 1 }, (_, i) => { const c = completeCounts((by.get(from + i) ?? {}) as RawCounts); return { hour: from + i, bids: c.bid_submitted, costings: c.cost_completed, followups: c.followups, all: c.activities }; });
  }

  // ---------------------------------------------------------------- Leave and time
  async absences(tenantId: string, range: Range, ids?: string[]) {
    return this.prisma.absence.findMany({ where: { tenantId, cancelledAt: null, fromAt: { lt: range.to }, toAt: { gt: range.from }, ...(ids ? { userId: { in: ids } } : {}) }, orderBy: { fromAt: "asc" } });
  }
  /** Working days a person was on leave the whole day. */
  leaveDays(list: { userId: string; kind: string; fromAt: Date; toAt: Date }[], id: string, days: string[], r: Rules) {
    const own = list.filter((a) => a.userId === id && a.kind === "LEAVE"); if (!own.length) return 0;
    return days.filter((d) => isWorkday(d, r.cal) && own.some((a) => localDay(a.fromAt, r.tz) <= d && localDay(new Date(+a.toAt - 1), r.tz) >= d)).length;
  }
  async time(tenantId: string, first: string, last: string, ids: string[]) {
    return this.prisma.workDay.findMany({ where: { tenantId, userId: { in: ids }, day: { gte: new Date(first), lte: new Date(last) } } });
  }

  // ---------------------------------------------------------------- Targets
  async targets(tenantId: string) { return this.prisma.workTarget.findMany({ where: { tenantId, endedAt: null }, orderBy: [{ metric: "asc" }, { period: "asc" }] }); }
  /** Targets of each person with what was reached, for the day, week and month that run now. */
  async targetStates(tenantId: string, r: Rules, people: Employee[]) {
    const all = await this.targets(tenantId); const mine = new Map(people.map((p) => [p.id, targetsOf(all.map((t) => ({ ...t, scope: t.scope as TargetScope })), { id: p.id, role: p.role, teamId: p.team?.id ?? null })]));
    const out = new Map<string, WorkTargetState[]>(people.map((p) => [p.id, []])); const used = new Set([...mine.values()].flat().map((t) => t.period as TargetPeriod));
    // Counted side by side; the loop below then finds the results ready.
    await Promise.all([...used].flatMap((period) => { const s = this.targetSpan(r, period), range = this.dayRange(s.first, s.last, r.tz); return [this.counts(tenantId, r, range), this.due(tenantId, range)]; }));
    for (const period of used) {
      const s = this.targetSpan(r, period), range = this.dayRange(s.first, s.last, r.tz), days = daysOf(s.first, s.last), working = days.filter((d) => isWorkday(d, r.cal)).length;
      if (period === "DAY" && !working) continue; // nobody has a daily target on a day off
      const [c, d, away] = await Promise.all([this.counts(tenantId, r, range), this.due(tenantId, range), this.absences(tenantId, range)]);
      for (const p of people) for (const t of mine.get(p.id)!.filter((x) => x.period === period)) {
        const rate = t.metric === "completion"; const done = rate ? workRates(c(p.id), d(p.id)).completion : c(p.id)[t.metric as WorkKey]; if (done === null) continue;
        const value = rate ? t.value : fairTarget(t.value, working, this.leaveDays(away, p.id, days, r)); if (value > 0) out.get(p.id)!.push({ id: t.id, metric: t.metric as WorkKey, period, value, full: t.value, done, scope: t.scope as TargetScope });
      }
    }
    return out;
  }
  /** Targets a team reaches together. */
  async teamTargets(tenantId: string, r: Rules, teams: string[] | null) {
    const rows = (await this.targets(tenantId)).filter((t) => t.scope === "TEAM_TOTAL" && t.scopeId && (!teams || teams.includes(t.scopeId))); if (!rows.length) return [];
    const names = new Map((await this.prisma.workspace.findMany({ where: { tenantId, id: { in: rows.map((t) => t.scopeId as string) } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    return Promise.all(rows.map(async (t) => {
      const s = this.targetSpan(r, t.period as TargetPeriod), range = this.dayRange(s.first, s.last, r.tz); const below = await withTeamsBelow(this.prisma, tenantId, [t.scopeId as string]);
      const ids = (await this.prisma.user.findMany({ where: { tenantId, workspaceId: { in: below }, deletedAt: null }, select: { id: true } })).map((x) => x.id); const [c, d] = await Promise.all([this.counts(tenantId, r, range), this.due(tenantId, range)]); const sum = addCounts(ids.map(c));
      const due = ids.map(d).reduce((a, x) => ({ due: a.due + x.due, done: a.done + x.done, onTime: a.onTime + x.onTime }), NO_DUE); return { id: t.id, metric: t.metric, period: t.period as TargetPeriod, value: t.value, full: t.value, done: t.metric === "completion" ? workRates(sum, due).completion ?? 0 : sum[t.metric as WorkKey], scope: "TEAM_TOTAL" as const, team: { id: t.scopeId as string, name: names.get(t.scopeId as string) ?? "Team" } };
    }));
  }

  // ---------------------------------------------------------------- What someone is doing
  /** Links and numbers only of bids this viewer may open. Everything else stays without a name. */
  async refs(u: AuthUser, ids: string[]): Promise<Map<string, { ref: string; title: string; link: string }>> {
    const list = [...new Set(ids)]; if (!list.length) return new Map<string, { ref: string; title: string; link: string }>();
    // The database takes a limited number of values in one question.
    if (list.length > 10_000) { const all = new Map<string, { ref: string; title: string; link: string }>(); for (let i = 0; i < list.length; i += 10_000) for (const [k, v] of await this.refs(u, list.slice(i, i + 10_000))) all.set(k, v); return all; }
    const [r, b] = await Promise.all([
      can(u, "rfqs") ? this.prisma.rfq.findMany({ where: await rfqWhere(this.prisma, u, { AND: [{ id: { in: list } }] }), select: { id: true, ref: true, title: true, archivedAt: true, bids: { where: { archivedAt: null }, select: { id: true, ref: true }, take: 1, orderBy: { createdAt: "asc" } } } }) : [],
      can(u, "bids") ? this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { AND: [{ id: { in: list } }] }), select: { id: true, ref: true, title: true } }) : [],
    ]);
    const m = new Map<string, { ref: string; title: string; link: string }>();
    for (const x of r) { const bid = can(u, "bids") ? x.bids[0] : undefined; m.set(x.id, { ref: bid?.ref ?? x.ref, title: x.title, link: bid ? `/bids/${bid.id}` : `/rfqs/${x.id}` }); }
    for (const x of b) m.set(x.id, { ref: x.ref, title: x.title, link: `/bids/${x.id}` }); return m;
  }
  /** The last step of work and the last finished one of each person, from the activity log. */
  private async lastSteps(tenantId: string, ids: string[], since: Date) {
    if (!ids.length) return []; const work = WORK_ACTION_KEYS.filter((k) => WORK_ACTIONS[k].c !== "session");
    type Row = { uid: string; done: boolean; action: string; at: Date; item: string | null };
    const one = (keys: string[], done: boolean) => Prisma.sql`SELECT x.uid, ${done} AS done, l.action, l.at, COALESCE(l."rfqId", CASE WHEN l."entityType" IN ('bid', 'rfq') THEN l."entityId" END) AS item FROM unnest(${ids}::text[]) AS x(uid)
      CROSS JOIN LATERAL (SELECT a.action, a.at, a."rfqId", a."entityType", a."entityId" FROM "AuditLog" a WHERE a."tenantId" = ${tenantId} AND a."actorId" = x.uid AND a.at >= CAST(${stamp(since)} AS timestamp) AND a.action = ANY (${keys}::text[]) ORDER BY a.at DESC LIMIT 1) l`;
    return this.prisma.$queryRaw<Row[]>`${one(work, false)} UNION ALL ${one(DONE_ACTIONS, true)}`;
  }

  /** Status, sign-in, time and current work of these people at this moment. */
  async live(u: AuthUser, r: Rules, people: Employee[]) {
    const tenantId = u.tenantId as string, ids = people.map((p) => p.id), today = this.dayRange(r.today, r.today, r.tz);
    const [cfg, users, locks, steps, away, days, logins] = await Promise.all([
      this.presence.settings(tenantId),
      this.prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, activatedAt: true, presence: { select: { shown: true, since: true, manual: true, lastActiveAt: true } } } }),
      this.prisma.workLock.findMany({ where: { tenantId, userId: { in: ids }, expiresAt: { gt: r.now } }, orderBy: { acquiredAt: "desc" } }),
      this.once(`${tenantId}:steps:${createHash("sha1").update(ids.join()).digest("hex")}`, () => this.lastSteps(tenantId, ids, new Date(+r.now - 60 * DAY))),
      this.absences(tenantId, { from: r.now, to: new Date(+r.now + 1) }, ids), this.time(tenantId, r.today, r.today, ids),
      this.prisma.loginEvent.groupBy({ by: ["userId"], where: { userId: { in: ids }, success: true, at: { gte: today.from, lt: today.to } }, _min: { at: true } }),
    ]);
    const lock = new Map<string, string>(); for (const l of locks) if (!lock.has(l.userId)) lock.set(l.userId, l.key.split(":")[1]);
    const refs = await this.refs(u, [...lock.values(), ...steps.flatMap((s) => (s.item ? [s.item] : []))]); const by = new Map(users.map((x) => [x.id, x]));
    const task = (s: (typeof steps)[number] | undefined): TaskRef | null => { if (!s) return null; const x = s.item ? refs.get(s.item) : undefined; return { text: WORK_ACTIONS[s.action].text, at: s.at, ref: x?.ref ?? null, link: x?.link ?? null }; };
    const stepOf = new Map(steps.map((s) => [`${s.uid}:${s.done}`, s])), dayOf = new Map(days.map((d) => [d.userId, d])), loginOf = new Map(logins.map((l) => [l.userId, l._min.at])); const inSchedule = calendarWorks(r.cal) ? tatMinutes(new Date(+r.now - 60_000), r.now, "working", r.cal) > 0 : true;
    return new Map(people.map((p) => {
      const x = by.get(p.id)!, last = stepOf.get(`${p.id}:false`), done = stepOf.get(`${p.id}:true`), day = dayOf.get(p.id), gone = away.filter((a) => a.userId === p.id), absence = (gone.find((a) => a.kind === "LEAVE") ?? gone[0]) as { kind: AbsenceKind; toAt: Date; note: string | null } | undefined;
      // Someone who chose to appear offline looks like everyone else who is offline.
      const presence = (x.presence?.shown ?? "OFFLINE") as PresenceStatus, hidden = x.presence?.manual === "OFFLINE"; const seen = Math.max(+(x.presence?.lastActiveAt ?? 0), +(day?.lastAt ?? 0)); const lastSeenAt = seen ? new Date(seen) : null;
      const facts = { presence, absence: absence?.kind ?? null, editing: lock.has(p.id) && !hidden, lastWorkAt: last?.at ?? null, lastSeenAt, joinedAt: x.activatedAt ?? r.now }; const status: WorkStatus = workStatus(facts, r.work, r.cal, r.now); const held = lock.get(p.id), open = held ? refs.get(held) : undefined;
      const current: TaskRef | null = held && !hidden ? { text: "Working on", at: r.now, ref: open?.ref ?? null, link: open?.link ?? null } : last && +r.now - +last.at < r.work.busyMinutes * 60_000 ? task(last) : null;
      return [p.id, {
        status, presence, since: x.presence?.since ?? null, absence: absence ? { kind: absence.kind, label: ABSENCE_KINDS[absence.kind], until: absence.toAt } : null, loginAt: loginOf.get(p.id) ?? null, firstAt: day?.firstAt ?? null, lastActiveAt: lastSeenAt, lastWorkAt: last?.at ?? null,
        activeMinutes: day ? Math.round(day.activeSeconds / 60) : 0, awayMinutes: day ? Math.round(day.awaySeconds / 60) : 0, current, lastDone: task(done), quiet: Math.round(quietMinutes(facts, r.cal, r.now)), timeout: cfg.timeoutSeconds, workingHours: inSchedule,
      }] as const;
    }));
  }

  /** How much of today's working hours is over, 0 to 100. Null on a day off. */
  dayPassed(r: Rules): number | null {
    if (!isWorkday(r.today, r.cal) || !calendarWorks(r.cal)) return null; const { from, to } = this.dayRange(r.today, r.today, r.tz); const all = tatMinutes(from, to, "working", r.cal);
    return all ? Math.round((tatMinutes(from, r.now, "working", r.cal) / all) * 100) : null;
  }
  consistency(days: { day: string; counts: WorkCounts }[], span: Span, r: Rules, leave: (day: string) => boolean) { const m = new Map(days.map((d) => [d.day, d.counts.activities])); return consistency(daysOf(span.first, span.last < r.today ? span.last : r.today).filter((d) => isWorkday(d, r.cal) && !leave(d)).map((d) => m.get(d) ?? 0)); }
  mayManage(u: AuthUser) { if (u.level === "member" || !can(u, "work_status", "edit")) throw new ForbiddenException("You cannot change targets or leave of the team"); }
}
