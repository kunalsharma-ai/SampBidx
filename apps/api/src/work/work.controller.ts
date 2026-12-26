import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import {
  ABSENCE_KINDS, zonedTime, actionsOf, ALERT_KINDS, DONE_ACTIONS, figureOf, localDay, PERIODS, sanitizeWork, WORK_TARGET_METRICS, TARGET_PERIODS, TARGET_SCOPES, targetLabel, tatMinutes, WORK_ACTION_KEYS, WORK_ACTIONS, WORK_CATEGORIES, WORK_KEYS, WORK_LIMITS, WORK_STATUS, WORK_STATUS_ORDER,
  workRates, type AbsenceKind, type AlertKind, type DueCounts, type Period, type TargetMetric, type TargetScope, type WorkCategory, type WorkKey, type WorkSettings,
} from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { can, type AuthUser } from "../common/context";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { rateLimit } from "../common/ratelimit";
import { workspaceScope } from "../common/scope";
import { parse, z } from "../common/zod";
import { pageFile } from "../bi/bi.file";
import { consoleAllows, forgetRules, platformOff } from "./record";
import { workReport } from "./work.report";
import { daysOf, isWorkday, WorkService, type Employee, type Rules } from "./work.service";
import { workEventList, workNowList } from "./work.sql";

/** A moment, or a time on the clock of the organisation ("2026-12-26T14:30"), which is what the form sends. */
const moment = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?Z?)?$/, "Choose a day and a time");
const inZone = (s: string, tz: string) => (s.length === 16 ? zonedTime(s.slice(0, 10), +s.slice(11, 13), +s.slice(14, 16), tz) : new Date(s));
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const id = z.string().uuid();
const WHO = { teamId: id.optional(), userId: id.optional(), role: z.enum(["SUPER_ADMIN", "ADMIN", "MEMBER"]).optional() };
const WHEN = { period: z.enum(PERIODS as unknown as [Period, ...Period[]]).default("today"), from: day.optional(), to: day.optional() };
const tidy = (q: unknown) => Object.fromEntries(Object.entries((q ?? {}) as Record<string, unknown>).filter(([, v]) => v !== "" && v !== undefined));
const COMPOSED: Partial<Record<WorkKey, string[]>> = { followups: ["fu_client", "fu_vendor", "fu_manual"], activities: ["bid_submitted", "closed_unquoted", "cost_completed", "fu_client", "fu_vendor", "fu_manual", "reviews"] };
/** Recorded work of today that puts somebody among the people on bidding, costing or follow-ups. */
const DOING: Record<"bidding" | "costing" | "followups", WorkKey[]> = { bidding: ["bid_created", "bid_submitted", "rfq_processed"], costing: ["cost_prepared", "cost_revised", "cost_completed"], followups: ["followups"] };
const KIND_TEXT: Record<string, string> = { closed_unquoted: "Closed without a quotation" };
const sumDue = (l: DueCounts[]): DueCounts => l.reduce((a, d) => ({ due: a.due + d.due, done: a.done + d.done, onTime: a.onTime + d.onTime }), { due: 0, done: 0, onTime: 0 });

/** Employee Work Status. Who sees whom is decided in WorkService.employees; every address below starts from it. */
@RequireFeature("work_status", "view")
@Controller("work")
export class WorkController {
  constructor(private prisma: PrismaService, private svc: WorkService, private audit: AuditService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }
  private async teams(u: AuthUser) {
    if (u.level === "member") return []; const scope = await workspaceScope(this.prisma, u);
    return this.prisma.workspace.findMany({ where: { tenantId: this.tid(u), archivedAt: null, ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } });
  }

  // ---------------------------------------------------------------- Now
  @Get("live")
  async live(@CurrentUser() u: AuthUser, @Query() query: unknown) {
    const f = parse(z.object({ ...WHO, q: z.string().trim().max(80).optional(), status: z.enum(WORK_STATUS).optional(), doing: z.enum(["bidding", "costing", "followups"]).optional(), sort: z.enum(["name", "status", "pending", "overdue", "active"]).default("status"), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(24) }), tidy(query)), t = this.tid(u), r = await this.svc.rules(t), today = this.svc.dayRange(r.today, r.today, r.tz);
    const people = await this.svc.employees(u, f), ids = people.map((p) => p.id);
    const [state, counts, due, targets, teams, hours, scope] = await Promise.all([this.svc.live(u, r, people), this.svc.counts(t, r, today), this.svc.due(t, today), this.svc.targetStates(t, r, people), this.teams(u), this.svc.hourly(t, r, ids), u.level === "member" ? [] : workspaceScope(this.prisma, u)]);
    const all = people.map((p) => counts(p.id)); const [totals, group] = await Promise.all([this.svc.together(t, all, ids, today), u.level === "member" ? [] : this.svc.teamTargets(t, r, scope)]);
    const rows = people.map((p, i) => ({ ...p, ...state.get(p.id)!, counts: all[i], due: due(p.id), rates: workRates(all[i], due(p.id)), targets: targets.get(p.id) ?? [] })); type Row = (typeof rows)[number]; const late = (x: Row) => x.counts.bid_overdue + x.counts.fu_overdue;
    // The board shows one page of people; the figures above it always cover everyone.
    const word = f.q?.toLowerCase(), chosen = rows.filter((x) => (!word || [x.name, x.title, x.code, x.team?.name].some((v) => v?.toLowerCase().includes(word))) && (!f.status || x.status === f.status) && (!f.doing || DOING[f.doing].some((k) => x.counts[k] > 0)));
    const order: Record<string, (a: Row, b: Row) => number> = { name: () => 0, status: (a, b) => WORK_STATUS_ORDER[a.status] - WORK_STATUS_ORDER[b.status], pending: (a, b) => b.counts.bid_pending - a.counts.bid_pending, overdue: (a, b) => late(b) - late(a), active: (a, b) => +(b.lastActiveAt ?? 0) - +(a.lastActiveAt ?? 0) }; chosen.sort((a, b) => order[f.sort](a, b) || a.name.localeCompare(b.name));
    return {
      at: r.now, today: r.today, timezone: r.tz, dayPassed: this.svc.dayPassed(r), own: u.level === "member", canManage: u.level !== "member" && can(u, "work_status", "edit"), canConfigure: u.level === "super" && can(u, "work_status", "full"), teams, hours, totals, rates: workRates(totals, sumDue(ids.map(due))), due: sumDue(ids.map(due)), teamTargets: group, activeTime: r.work.activeTime,
      status: Object.fromEntries(WORK_STATUS.map((s) => [s, rows.filter((x) => x.status === s).length])), doing: Object.fromEntries(Object.entries(DOING).map(([k, keys]) => [k, rows.filter((x) => keys.some((y) => x.counts[y] > 0)).length])), headcount: rows.length,
      attention: rows.filter((x) => late(x) > 0 && x.status !== "LEAVE").sort((a, b) => late(b) - late(a) || a.name.localeCompare(b.name)).slice(0, 6).map((x) => ({ id: x.id, name: x.name, photo: x.photo, bids: x.counts.bid_overdue, followups: x.counts.fu_overdue })),
      total: chosen.length, page: f.page, pageSize: f.pageSize, people: chosen.slice((f.page - 1) * f.pageSize, f.page * f.pageSize),
    };
  }

  @Get("people/:id")
  async person(@CurrentUser() u: AuthUser, @Param("id") who: string, @Query() query: unknown) {
    const q = parse(z.object(WHEN), { period: "last_30_days", ...tidy(query) }), t = this.tid(u), r = await this.svc.rules(t), p = await this.svc.one(u, who), span = this.svc.span(r, q);
    const today = this.svc.dayRange(r.today, r.today, r.tz);
    const [state, now, counts, before, due, dueBefore, targets, daily, time, away, context] = await Promise.all([this.svc.live(u, r, [p]), this.svc.counts(t, r, today), this.svc.counts(t, r, span), this.svc.counts(t, r, span.before!), this.svc.due(t, span), this.svc.due(t, span.before!), this.svc.targetStates(t, r, [p]), this.svc.daily(t, r, span, [p.id]), this.svc.time(t, span.first, span.last, [p.id]), this.svc.absences(t, span, [p.id]), this.svc.context(t, span)]);
    const list = daysOf(span.first, span.last > r.today && span.first <= r.today ? r.today : span.last); const onLeave = (d: string) => this.svc.leaveDays(away, p.id, [d], r) > 0;
    return {
      at: r.now, today: r.today, timezone: r.tz, range: { first: span.first, last: span.last, label: span.label }, person: { ...p, ...state.get(p.id)! }, now: now(p.id), counts: counts(p.id), before: before(p.id), due: due(p.id), rates: workRates(counts(p.id), due(p.id)), ratesBefore: workRates(before(p.id), dueBefore(p.id)), targets: targets.get(p.id) ?? [], context: context.get(p.id) ?? null, consistency: this.svc.consistency(daily, span, r, onLeave),
      days: list.map((d) => { const c = daily.find((x) => x.day === d)?.counts, w = time.find((x) => x.day.toISOString().slice(0, 10) === d); return { day: d, bids: c?.bid_submitted ?? 0, costings: c?.cost_completed ?? 0, followups: c?.followups ?? 0, all: c?.activities ?? 0, activeMinutes: w ? Math.round(w.activeSeconds / 60) : 0, awayMinutes: w ? Math.round(w.awaySeconds / 60) : 0, firstAt: w?.firstAt ?? null, lastAt: w?.lastAt ?? null, workday: isWorkday(d, r.cal), leave: onLeave(d) }; }),
      absences: away.map((a) => ({ id: a.id, kind: a.kind, label: ABSENCE_KINDS[a.kind as AbsenceKind], fromAt: a.fromAt, toAt: a.toAt, note: a.note })), activeTime: r.work.activeTime, own: p.id === u.id,
    };
  }

  // ---------------------------------------------------------------- The records behind a figure
  @Get("records")
  async records(@CurrentUser() u: AuthUser, @Query() query: unknown) {
    const q = parse(z.object({ ...WHO, ...WHEN, figure: z.enum(WORK_KEYS as [WorkKey, ...WorkKey[]]) }), tidy(query)), t = this.tid(u), r = await this.svc.rules(t), LIMIT = 200;
    const people = await this.svc.employees(u, q, true), ids = people.map((p) => p.id), names = new Map(people.map((p) => [p.id, p.name])); const tomorrow = daysOf(r.today, "9999").slice(1, 2)[0]; const span = figureOf(q.figure).now ? null : this.svc.span(r, q);
    type Row = { uid: string; kind: string; item: string; bid: string | null; at: Date | null };
    const rows = await this.prisma.$queryRaw<Row[]>(span ? workEventList(t, span, COMPOSED[q.figure] ?? [q.figure], ids, LIMIT) : workNowList(t, r.now, this.svc.dayRange(tomorrow, tomorrow, r.tz), q.figure, ids, LIMIT));
    const refs = await this.svc.refs(u, rows.flatMap((x) => (x.bid ? [x.bid] : [])));
    return { figure: q.figure, timezone: r.tz, label: figureOf(q.figure).label, def: figureOf(q.figure).def, now: !span, range: span?.label ?? null, limit: LIMIT, rows: rows.map((x) => { const f = x.bid ? refs.get(x.bid) : undefined; return { key: `${x.uid}:${x.kind}:${x.item}`, person: { id: x.uid, name: names.get(x.uid) ?? "" }, what: KIND_TEXT[x.kind] ?? figureOf(x.kind as WorkKey).label, at: x.at, ref: f?.ref ?? null, title: f?.title ?? null, link: f?.link ?? null }; }) };
  }

  // ---------------------------------------------------------------- Timeline
  @Get("timeline")
  async timeline(@CurrentUser() u: AuthUser, @Query() query: unknown) {
    const q = parse(z.object({ ...WHO, ...WHEN, category: z.enum(Object.keys(WORK_CATEGORIES) as [WorkCategory]).optional(), before: z.coerce.date().optional() }), tidy(query)), t = this.tid(u), r = await this.svc.rules(t), span = this.svc.span(r, q), SIZE = 40;
    const people = await this.svc.employees(u, q, true), by = new Map(people.map((p) => [p.id, p])), ids = people.map((p) => p.id); const at = { gte: span.from, lt: q.before && q.before < span.to ? q.before : span.to };
    const [log, logins] = await Promise.all([
      this.prisma.auditLog.findMany({ where: { tenantId: t, actorId: { in: ids }, at, action: { in: q.category ? actionsOf(q.category) : WORK_ACTION_KEYS } }, orderBy: [{ at: "desc" }, { id: "desc" }], take: SIZE + 1, select: { id: true, action: true, actorId: true, at: true, entityType: true, entityId: true, rfqId: true } }),
      !q.category || q.category === "session" ? this.prisma.loginEvent.findMany({ where: { userId: { in: ids }, success: true, at }, orderBy: { at: "desc" }, take: SIZE + 1, select: { id: true, userId: true, at: true } }) : [],
    ]);
    const all = [...log.map((l) => ({ id: `a${l.id}`, action: l.action, uid: l.actorId as string, at: l.at, item: l.rfqId ?? (["bid", "rfq"].includes(l.entityType ?? "") ? l.entityId : null) })), ...logins.map((l) => ({ id: `l${l.id}`, action: "auth.login", uid: l.userId as string, at: l.at, item: null as string | null }))].sort((a, b) => +b.at - +a.at);
    // Entries of one moment stay together, so that the next page never leaves one out.
    let n = Math.min(SIZE, all.length); while (n > 0 && n < all.length && +all[n].at === +all[n - 1].at) n++; const rows = all.slice(0, n); const [refs, spent] = await Promise.all([this.svc.refs(u, rows.flatMap((x) => (x.item ? [x.item] : []))), this.spent(rows, r)]);
    return {
      timezone: r.tz, range: { first: span.first, last: span.last, label: span.label }, next: all.length > n && rows.length ? rows.at(-1)!.at : null,
      rows: rows.map((x) => { const p = by.get(x.uid) as Employee, f = x.item ? refs.get(x.item) : undefined, a = x.action === "auth.login" ? { c: "session" as WorkCategory, text: "Signed in" } : WORK_ACTIONS[x.action]; return { id: x.id, person: { id: p.id, name: p.name, photo: p.photo, team: p.team }, category: a.c, text: a.text, done: DONE_ACTIONS.includes(x.action), at: x.at, day: localDay(x.at, r.tz), ref: f?.ref ?? null, title: f?.title ?? null, link: f?.link ?? null, spent: spent.get(x.id) ?? null }; }),
    };
  }
  /** Time is shown only where two recorded moments belong together: sign-in and sign-out, assignment and submission. */
  private async spent(rows: { id: string; action: string; uid: string; at: Date; item: string | null }[], r: Rules) {
    const out = new Map<string, { minutes: number; what: string }>(); const sent = rows.filter((x) => ["bid.submitted", "bid.quotation_emailed"].includes(x.action) && x.item);
    for (const x of rows.filter((y) => y.action === "auth.logout")) { const l = await this.prisma.loginEvent.findFirst({ where: { userId: x.uid, success: true, at: { lt: x.at, gt: new Date(+x.at - 86400_000) } }, orderBy: { at: "desc" }, select: { at: true } }); if (l) out.set(x.id, { minutes: Math.round((+x.at - +l.at) / 60_000), what: "signed in" }); }
    if (sent.length) {
      const list = sent.map((x) => x.item as string); const [byRfq, byBid] = await Promise.all([this.prisma.rfq.findMany({ where: { id: { in: list } }, select: { id: true, assignedAt: true, createdAt: true, submittedAt: true } }), this.prisma.bid.findMany({ where: { id: { in: list } }, select: { id: true, rfq: { select: { assignedAt: true, createdAt: true, submittedAt: true } } } })]);
      const m = new Map([...byRfq.map((x) => [x.id, x] as const), ...byBid.flatMap((x) => (x.rfq ? [[x.id, x.rfq] as const] : []))]);
      for (const x of sent) { const f = m.get(x.item as string); if (f?.submittedAt && Math.abs(+f.submittedAt - +x.at) < 120_000) out.set(x.id, { minutes: Math.round(tatMinutes(f.assignedAt ?? f.createdAt, f.submittedAt, "working", r.cal)), what: "working time from assignment to submission" }); }
    }
    return out;
  }

  // ---------------------------------------------------------------- Comparison and reports
  @Get("compare")
  async compare(@CurrentUser() u: AuthUser, @Query() query: unknown) {
    const q = parse(z.object({ ...WHO, ...WHEN }), { period: "this_month", ...tidy(query) }), t = this.tid(u), r = await this.svc.rules(t), span = this.svc.span(r, q); const [people, teams] = await Promise.all([this.svc.employees(u, q, true), this.teams(u)]), ids = people.map((p) => p.id);
    const [counts, before, due, dueBefore, context, away, daily] = await Promise.all([this.svc.counts(t, r, span), this.svc.counts(t, r, span.before!), this.svc.due(t, span), this.svc.due(t, span.before!), this.svc.context(t, span), this.svc.absences(t, span), this.svc.daily(t, r, span, ids)]);
    const days = daysOf(span.first, span.last < r.today ? span.last : r.today).filter((d) => isWorkday(d, r.cal));
    const dailyOf = new Map<string, typeof daily>(); for (const x of daily) { const l = dailyOf.get(x.uid); if (l) l.push(x); else dailyOf.set(x.uid, [x]); }
    const rows = people.map(({ managers: _, ...p }) => { const c = counts(p.id), d = due(p.id), x = context.get(p.id), leave = this.svc.leaveDays(away, p.id, days, r); const present = days.length - leave; return { ...p, counts: c, due: d, rates: workRates(c, d), before: { activities: before(p.id).activities, rates: workRates(before(p.id), dueBefore(p.id)) }, leaveDays: leave, perDay: present > 0 ? Math.round((c.activities / present) * 10) / 10 : null, handling: x ? Math.round(x.minutes) : null, countries: x ? Math.round(x.countries * 10) / 10 : null, consistency: this.svc.consistency(dailyOf.get(p.id) ?? [], span, r, (dd) => this.svc.leaveDays(away, p.id, [dd], r) > 0) }; })
      // People who left are part of a period only when they worked in it.
      .filter((x) => !x.gone || x.counts.activities + x.counts.rfq_assigned > 0);
    const byDay = new Map<string, { bids: number; costings: number; followups: number }>(); for (const x of daily) { const c = byDay.get(x.day) ?? { bids: 0, costings: 0, followups: 0 }; c.bids += x.counts.bid_submitted; c.costings += x.counts.cost_completed; c.followups += x.counts.followups; byDay.set(x.day, c); }
    const totals = await this.svc.together(t, rows.map((x) => ({ ...x.counts })), rows.map((x) => x.id), span);
    return { at: r.now, own: u.level === "member", range: { first: span.first, last: span.last, label: span.label }, workdays: days.length, teams, totals, rates: workRates(totals, sumDue(rows.map((x) => x.due))), rows, trend: daysOf(span.first, span.last < r.today ? span.last : r.today).map((d) => ({ day: d, ...(byDay.get(d) ?? { bids: 0, costings: 0, followups: 0 }) })) };
  }
  private reportQuery(query: unknown) { return parse(z.object({ ...WHO, ...WHEN, type: z.enum(["daily", "weekly", "monthly", "custom"]).default("daily"), day: day.optional() }), tidy(query)); }
  @Get("report")
  async report(@CurrentUser() u: AuthUser, @Query() query: unknown) { return workReport(this.prisma, this.svc, u, this.reportQuery(query)); }
  @Get("report/export")
  async download(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>, @Res() res: Response) {
    const { format = "xlsx", ...rest } = query ?? {}; const q = this.reportQuery(rest); if (!["xlsx", "pdf", "csv"].includes(format)) throw new BadRequestException("Choose Excel, PDF or CSV"); rateLimit(`work-export:${u.id}`, 20, 10 * 60_000, "Too many downloads. Please wait a few minutes.");
    const page = await workReport(this.prisma, this.svc, u, q), org = await this.prisma.tenant.findUniqueOrThrow({ where: { id: this.tid(u) } });
    const f = await pageFile(page, format, { company: (org.branding as { displayName?: string } | null)?.displayName || org.name, by: u.name, at: new Date() });
    await this.audit.log(u, "work_status.exported", { entityType: "work_status", entityId: q.type, details: { format, from: page.range.first, to: page.range.last, ...(q.userId ? { userId: q.userId } : {}), ...(q.teamId ? { teamId: q.teamId } : {}) } });
    res.setHeader("Content-Type", f.mime); res.setHeader("Content-Disposition", `attachment; filename="${f.name}"`); return res.send(f.data);
  }

  // ---------------------------------------------------------------- Targets
  @Get("targets")
  async targets(@CurrentUser() u: AuthUser) {
    const t = this.tid(u), r = await this.svc.rules(t), scope = u.level === "member" ? [] : await workspaceScope(this.prisma, u); const people = await this.svc.employees(u), seen = new Set(people.map((p) => p.id));
    const [rows, teams, states, group] = await Promise.all([this.svc.targets(t), this.teams(u), this.svc.targetStates(t, r, people), u.level === "member" ? [] : this.svc.teamTargets(t, r, scope)]);
    const names = new Map([...people.map((p) => [p.id, p.name] as const), ...teams.map((x) => [x.id, x.name] as const)]); const me = people.find((p) => p.id === u.id);
    const mine = rows.filter((x) => x.scope === "ORG" || x.scope === "ROLE" || (x.scope === "USER" ? seen.has(x.scopeId as string) : names.has(x.scopeId as string) || x.scopeId === me?.team?.id));
    return { canManage: u.level !== "member" && can(u, "work_status", "edit"), wide: u.level === "super", metrics: WORK_TARGET_METRICS.map((k) => ({ key: k, label: targetLabel(k) })), teams, people: people.map((p) => ({ id: p.id, name: p.name, photo: p.photo, role: p.role, team: p.team, targets: states.get(p.id) ?? [] })), teamTargets: group, rows: mine.map((x) => ({ id: x.id, scope: x.scope, scopeId: x.scopeId, name: x.scope === "ORG" ? null : x.scope === "ROLE" ? x.scopeId : names.get(x.scopeId as string) ?? me?.team?.name ?? null, metric: x.metric, period: x.period, value: x.value, canChange: this.mayTarget(u, x.scope, x.scopeId, seen, teams) })) };
  }
  private mayTarget(u: AuthUser, scope: string, scopeId: string | null, people: Set<string>, teams: { id: string }[]) {
    if (u.level === "member" || !can(u, "work_status", "edit")) return false; if (u.level === "super") return true;
    return scope === "USER" ? people.has(scopeId as string) && scopeId !== u.id : scope === "TEAM" || scope === "TEAM_TOTAL" ? teams.some((x) => x.id === scopeId) : false;
  }
  @RequireFeature("work_status", "edit")
  @Post("targets")
  async setTarget(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.svc.mayManage(u); const t = this.tid(u);
    const b = parse(z.object({ scope: z.enum(Object.keys(TARGET_SCOPES) as [TargetScope]), scopeId: z.string().max(60).nullish(), metric: z.enum(WORK_TARGET_METRICS as [TargetMetric, ...TargetMetric[]]), period: z.enum(Object.keys(TARGET_PERIODS) as ["DAY", "WEEK", "MONTH"]), value: z.number().int("Use a whole number").min(1, "At least 1").max(10_000) }), body);
    if (b.metric === "completion" && b.value > 100) throw new BadRequestException({ message: "A rate is at most 100%", fields: [{ path: "value", message: "At most 100" }] });
    const [people, teams] = [new Set((await this.svc.employees(u)).map((p) => p.id)), await this.teams(u)]; const scopeId = b.scope === "ORG" ? null : b.scopeId ?? null;
    if (b.scope === "ROLE" ? !["ADMIN", "MEMBER", "SUPER_ADMIN"].includes(scopeId ?? "") : b.scope === "USER" ? !people.has(scopeId ?? "") : b.scope !== "ORG" && !teams.some((x) => x.id === scopeId)) throw new BadRequestException({ message: "Choose who the target is for", fields: [{ path: "scopeId", message: "Choose one" }] });
    if (!this.mayTarget(u, b.scope, scopeId, people, teams)) throw new ForbiddenException(b.scope === "USER" ? "Your own target is set by the people above you" : "Only Super Admins set targets for everyone or for a role");
    const same = { tenantId: t, scope: b.scope, scopeId, metric: b.metric, period: b.period, endedAt: null };
    const made = await this.prisma.$transaction(async (tx) => { await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${t} FOR UPDATE`; const old = await tx.workTarget.findFirst({ where: same }); if (old?.value === b.value) return { old, row: old }; await tx.workTarget.updateMany({ where: same, data: { endedAt: new Date(), endedById: u.id } }); return { old, row: await tx.workTarget.create({ data: { tenantId: t, scope: b.scope, scopeId, metric: b.metric, period: b.period, value: b.value, createdById: u.id } }) }; });
    if (made.row.id !== made.old?.id) await this.audit.log(u, "work.target_set", { entityType: "work_target", entityId: made.row.id, before: made.old ? { value: made.old.value } : null, after: { scope: b.scope, scopeId, metric: b.metric, period: b.period, value: b.value } });
    this.svc.hint(t); return { id: made.row.id };
  }
  @RequireFeature("work_status", "edit")
  @Delete("targets/:id")
  async endTarget(@CurrentUser() u: AuthUser, @Param("id") which: string) {
    this.svc.mayManage(u); const x = await this.prisma.workTarget.findFirst({ where: { id: which, tenantId: this.tid(u), endedAt: null } }); if (!x) throw new NotFoundException("This target has already ended");
    if (!this.mayTarget(u, x.scope, x.scopeId, new Set((await this.svc.employees(u, {}, true)).map((p) => p.id)), await this.teams(u))) throw new ForbiddenException("This target was set by a Super Admin");
    await this.prisma.workTarget.update({ where: { id: which }, data: { endedAt: new Date(), endedById: u.id } }); await this.audit.log(u, "work.target_ended", { entityType: "work_target", entityId: which, before: { scope: x.scope, scopeId: x.scopeId, metric: x.metric, period: x.period, value: x.value } }); return { ok: true };
  }

  // ---------------------------------------------------------------- Leave, meetings and offline work
  @Get("absences")
  async absences(@CurrentUser() u: AuthUser) {
    const t = this.tid(u), people = await this.svc.employees(u), names = new Map(people.map((p) => [p.id, p])); const now = new Date();
    const rows = await this.svc.absences(t, { from: new Date(+now - 14 * 86400_000), to: new Date(+now + 400 * 86400_000) }, [...names.keys()]); const manage = u.level !== "member" && can(u, "work_status", "edit");
    return { canManage: manage, timezone: (await this.svc.rules(t)).tz, people: (manage ? people : people.filter((p) => p.id === u.id)).map((p) => ({ id: p.id, name: p.name })), rows: rows.map((a) => ({ id: a.id, person: { id: a.userId, name: names.get(a.userId)!.name, photo: names.get(a.userId)!.photo }, kind: a.kind, label: ABSENCE_KINDS[a.kind as AbsenceKind], fromAt: a.fromAt, toAt: a.toAt, note: a.userId === u.id || manage ? a.note : null, running: a.fromAt <= now && a.toAt > now, canChange: manage || a.userId === u.id })) };
  }
  /** Everyone enters their own; whoever may manage the team also enters it for others. */
  @Post("absences")
  async addAbsence(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ userId: id.optional(), kind: z.enum(Object.keys(ABSENCE_KINDS) as [AbsenceKind]), fromDay: day.optional(), toDay: day.optional(), fromAt: moment.optional(), toAt: moment.optional(), note: z.string().trim().max(200).nullish() }), body), t = this.tid(u), r = await this.svc.rules(t); const who = b.userId ?? u.id;
    if (who !== u.id) { this.svc.mayManage(u); await this.svc.one(u, who); }
    // Leave is entered in whole days of the organisation, everything else from one moment to another.
    const span = b.fromDay ? this.svc.dayRange(b.fromDay, b.toDay ?? b.fromDay, r.tz) : b.fromAt && b.toAt ? { from: inZone(b.fromAt, r.tz), to: inZone(b.toAt, r.tz) } : null; if (!span) throw new BadRequestException("Choose from when until when");
    if (span.to <= span.from) throw new BadRequestException({ message: "The end is before the start", fields: [{ path: "toDay", message: "Before the start" }] }); if (+span.to - +span.from > 370 * 86400_000) throw new BadRequestException("Choose at most one year"); if (+span.from < +r.now - 60 * 86400_000) throw new BadRequestException("At most 60 days back");
    if ((await this.svc.absences(t, span, [who])).some((a) => a.kind === b.kind)) throw new BadRequestException("There is already an entry of this kind for this time");
    const a = await this.prisma.absence.create({ data: { tenantId: t, userId: who, kind: b.kind, fromAt: span.from, toAt: span.to, note: b.note || null, createdById: u.id } }); await this.audit.log(u, "work.absence_added", { entityType: "user", entityId: who, after: { kind: b.kind, fromAt: span.from, toAt: span.to } }); return { id: a.id };
  }
  @Delete("absences/:id")
  async endAbsence(@CurrentUser() u: AuthUser, @Param("id") which: string) {
    const a = await this.prisma.absence.findFirst({ where: { id: which, tenantId: this.tid(u), cancelledAt: null } }); if (!a) throw new NotFoundException("Not found"); if (a.userId !== u.id) { this.svc.mayManage(u); await this.svc.one(u, a.userId); }
    // What is already over stays; what runs now ends now; what lies ahead is taken back.
    const now = new Date(); if (a.toAt <= now) throw new BadRequestException("This is over and stays in the history"); await this.prisma.absence.update({ where: { id: which }, data: a.fromAt < now && a.kind !== "LEAVE" ? { toAt: now } : { cancelledAt: now } });
    await this.audit.log(u, "work.absence_ended", { entityType: "user", entityId: a.userId, before: { kind: a.kind, fromAt: a.fromAt, toAt: a.toAt } }); return { ok: true };
  }

  // ---------------------------------------------------------------- Alerts and rules
  @Get("alerts")
  async alerts(@CurrentUser() u: AuthUser, @Query() query: unknown) {
    const q = parse(z.object({ ...WHO, days: z.coerce.number().int().min(1).max(90).default(7), open: z.enum(["true", "false"]).optional() }), tidy(query)), people = await this.svc.employees(u, q), by = new Map(people.map((p) => [p.id, p]));
    const rows = await this.prisma.workAlert.findMany({ where: { tenantId: this.tid(u), userId: { in: [...by.keys()] }, createdAt: { gte: new Date(Date.now() - q.days * 86400_000) }, ...(q.open === "true" ? { seenAt: null } : {}) }, orderBy: { createdAt: "desc" }, take: 300 });
    return { rows: rows.map((a) => ({ id: a.id, kind: a.kind, label: ALERT_KINDS[a.kind as AlertKind]?.label ?? a.kind, unit: ALERT_KINDS[a.kind as AlertKind]?.unit ?? "", metric: a.metric ? targetLabel(a.metric as TargetMetric) : null, value: a.value, threshold: a.threshold, at: a.createdAt, seen: !!a.seenAt, person: { id: a.userId, name: by.get(a.userId)!.name, photo: by.get(a.userId)!.photo } })) };
  }
  @Post("alerts/:id/seen")
  async seen(@CurrentUser() u: AuthUser, @Param("id") which: string) {
    const a = await this.prisma.workAlert.findFirst({ where: { id: which, tenantId: this.tid(u) } }); if (!a) throw new NotFoundException("Not found"); await this.svc.one(u, a.userId);
    await this.prisma.workAlert.updateMany({ where: { id: which, seenAt: null }, data: { seenAt: new Date(), seenById: u.id } }); return { ok: true };
  }
  @Get("settings")
  async settings(@CurrentUser() u: AuthUser) {
    const [r, t, sys] = await Promise.all([this.svc.rules(this.tid(u)), this.prisma.tenant.findUniqueOrThrow({ where: { id: this.tid(u) }, select: { settings: true } }), this.prisma.systemState.findUnique({ where: { id: 1 }, select: { settings: true } })]);
    return { settings: r.work, limits: WORK_LIMITS, canChange: u.level === "super" && can(u, "work_status", "full"), timezone: r.tz, workingDays: r.cal.workingDays, start: r.cal.start, end: r.cal.end, holidays: r.cal.holidays.length, activeTimeAllowed: consoleAllows(sys?.settings) && !platformOff(t.settings) };
  }
  @RequireFeature("work_status", "full")
  @Put("settings")
  async saveSettings(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    if (u.level !== "super") throw new ForbiddenException("Only Super Admins change the rules"); const t = this.tid(u);
    const rule = z.object({ on: z.boolean(), at: z.number(), person: z.boolean(), managers: z.boolean(), supers: z.boolean() });
    const b = parse(z.object({ busyMinutes: z.number().int().min(WORK_LIMITS.busyMinutes[0]).max(WORK_LIMITS.busyMinutes[1]), inactiveHours: z.number().int().min(WORK_LIMITS.inactiveHours[0]).max(WORK_LIMITS.inactiveHours[1]), activeTime: z.boolean(), alerts: z.object(Object.fromEntries((Object.keys(ALERT_KINDS) as AlertKind[]).map((k) => [k, rule.extend({ at: z.number().int().min(ALERT_KINDS[k].min, `At least ${ALERT_KINDS[k].min}`).max(ALERT_KINDS[k].max, `At most ${ALERT_KINDS[k].max}`) })])) as Record<AlertKind, typeof rule>) }), body) as WorkSettings;
    const before = (await this.svc.rules(t)).work, v = sanitizeWork(b); await this.prisma.$executeRaw`UPDATE "Tenant" SET "settings" = jsonb_set("settings", '{work}', ${JSON.stringify(v)}::jsonb) WHERE id = ${t}`; forgetRules(t);
    await this.audit.log(u, "work.settings_changed", { entityType: "tenant", entityId: t, before, after: v }); return v;
  }
}
