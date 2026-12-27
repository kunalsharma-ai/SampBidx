import { BadRequestException, Controller, ForbiddenException, Get, Param, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { bucketLabel, OPEN_STAGES, periodBefore, PERF_FIGURES, RFQ_STAGES, scoreBand, scorePeriod, scoreRanks, SCORE_BANDS, SCORE_PARAMS, stageLabel, TERMINAL_STAGES, type ScorePeriod } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { can, type AuthUser } from "../common/context";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { rateLimit } from "../common/ratelimit";
import { workspaceScope } from "../common/scope";
import { parse, z } from "../common/zod";
import { pageFile } from "../bi/bi.file";
import { WorkService, type Employee } from "../work/work.service";
import type { Deal, Facts } from "./facts";
import { holders } from "./facts";
import { personPage, teamPage } from "./perf.report";
import { PERIOD_KEYS, ProductivityService, type Dates, type PerfRules, type When } from "./productivity.service";
import { bidsOf, causesOf, only, shown, snapshotOf } from "./snapshot";

const uid = z.string().uuid(), day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
export const WHEN = { kind: z.enum(PERIOD_KEYS as ["MONTH", ...("MONTH" | "CUSTOM")[]]).default("MONTH"), day: day.optional(), from: day.optional(), to: day.optional() };
const WHO = { teamId: uid.optional(), role: z.enum(["SUPER_ADMIN", "ADMIN", "MEMBER"]).optional() };
const FILTER = { userId: uid.optional(), clientId: uid.optional(), relationshipId: uid.optional(), assignerId: uid.optional(), managerId: uid.optional(), status: z.enum(["OPEN", ...RFQ_STAGES] as [string, ...string[]]).optional(), band: z.enum(SCORE_BANDS.map((b) => b.label) as [string, ...string[]]).optional() };
export const tidy = (q: unknown) => Object.fromEntries(Object.entries((q ?? {}) as Record<string, unknown>).filter(([, v]) => v !== "" && v !== undefined));
export function whenOf<T extends { kind: string; from?: string; to?: string; day?: string }>(q: T): T & When { if (q.kind === "CUSTOM") { if (!q.from || !q.to) throw new BadRequestException("Choose the first and the last day"); if (q.to < q.from) throw new BadRequestException("The last day is before the first day"); if (+new Date(q.to) - +new Date(q.from) > 400 * 86400_000) throw new BadRequestException("Choose at most 400 days"); } return q as T & When; }

/** Employee Productivity & Performance Analytics. Who sees whom is decided in ProductivityService.people; every address below starts from it. */
@RequireFeature("emp_perf", "view")
@Controller("productivity")
export class ProductivityController {
  constructor(private prisma: PrismaService, private svc: ProductivityService, private work: WorkService, private audit: AuditService) {}
  private async teams(u: AuthUser) { if (u.level === "member") return []; const scope = await workspaceScope(this.prisma, u); return this.prisma.workspace.findMany({ where: { tenantId: u.tenantId as string, archivedAt: null, ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, name: true }, orderBy: { name: "asc" } }); }
  /** The last months, or weeks, up to the end of the chosen dates. */
  private back(r: PerfRules, d: Dates, kind: ScorePeriod, n: number): Dates[] { const end = d.last < r.today ? d.last : r.today; let p = scorePeriod(kind, end, r.fyStart); const out = [p]; while (out.length < n) { p = periodBefore(kind, p.first, r.fyStart); out.unshift(p); } return out.map((x) => this.svc.dates(r, { kind, day: x.first })); }
  private label(d: Dates) { return d.kind === "WEEK" ? bucketLabel(d.first) : bucketLabel(d.first.slice(0, 7)); }
  private range(d: Dates) { return { kind: d.kind, first: d.first, last: d.last, label: d.label, running: d.running }; }
  private rules(r: PerfRules) { return { minCases: r.policy.minCases, minParams: r.policy.minParams, startHours: r.policy.startHours, weights: r.policy.weights, full: r.policy.full }; }

  @Get("overview")
  async overview(@CurrentUser() u: AuthUser, @Query() query: unknown) {
    const q = whenOf(parse(z.object({ ...WHEN, ...WHO }), tidy(query))), t = u.tenantId as string, r = await this.svc.rules(t), d = this.svc.dates(r, q), b = this.svc.before(r, d), months = this.back(r, d, "MONTH", 6); const [all, teams] = await Promise.all([this.work.employees(u, q), this.teams(u)]);
    const f = await this.svc.facts(t, new Date(Math.min(+b.from, +months[0].from)), r), ids = all.map((p) => p.id), single = this.svc.seesPeople(u, r); const pace = this.svc.pace(f, d, r); const total = this.svc.measure(f, ids, d, r, pace), before = this.svc.measure(f, ids, b, r);
    const people = (single ? all : all.filter((p) => p.id === u.id)).map((p) => { const m = this.svc.measure(f, p.id, d, r, pace); return { ...p, figures: m.figures, score: this.svc.seesScore(u, p.id, r) ? m.score.overall : null, why: m.score.why, complexity: m.score.complexity }; });
    const causes = causesOf(f, ids, d, r); const waiting = await this.prisma.delayReason.count({ where: { tenantId: t, status: "PENDING", userId: { in: ids.filter((x) => x !== u.id) } } });
    return {
      at: r.now, today: r.today, timezone: r.tz, range: this.range(d), own: u.level === "member", single, teams, headcount: all.length, team: { figures: total.figures, score: total.score }, before: { figures: before.figures, score: before.score.overall }, people, causes, waiting, rules: this.rules(r),
      months: months.map((m) => { const x = this.svc.measure(f, ids, m, r); return { key: m.first, label: this.label(m), figures: x.figures, score: x.score.overall }; }),
    };
  }

  @Get("people/:id")
  async person(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query() query: unknown) {
    const q = whenOf(parse(z.object(WHEN), tidy(query))), t = u.tenantId as string, r = await this.svc.rules(t), p = await this.svc.person(u, r, id === "me" ? u.id : id), d = this.svc.dates(r, q), b = this.svc.before(r, d), months = this.back(r, d, "MONTH", 6), weeks = this.back(r, d, "WEEK", 8);
    const f = await this.svc.facts(t, new Date(Math.min(+b.from, +months[0].from, +weeks[0].from)), r), s = snapshotOf(this.svc, f, p, d, r), before = this.svc.measure(f, p.id, b, r), score = this.svc.seesScore(u, p.id, r); const trend = (l: Dates[]) => l.map((m) => { const x = this.svc.measure(f, p.id, m, r); return { key: m.first, label: this.label(m), figures: x.figures, score: score ? x.score.overall : null }; });
    const [user, refs, follow] = await Promise.all([this.prisma.user.findUniqueOrThrow({ where: { id: p.id }, select: { activatedAt: true, createdAt: true, department: true } }), this.svc.refs(u, s.bids.map((x) => x.id)), this.followUps(u, f, p.id, r)]);
    return { at: r.now, today: r.today, timezone: r.tz, range: this.range(d), own: p.id === u.id, person: { ...p, department: user.department, since: user.activatedAt ?? user.createdAt }, figures: s.figures, score: score ? s.score : null, before: { figures: before.figures, score: score ? before.score.overall : null }, bids: shown(s.bids, refs).map((x) => ({ ...x, stageLabel: stageLabel(x.stage) })), causes: s.causes, months: trend(months), weeks: trend(weeks), followUps: follow, rules: this.rules(r) };
  }
  /** Follow-ups that are open past their time, so that a reason can be given for them. */
  private async followUps(u: AuthUser, f: Facts, id: string, r: PerfRules) {
    const l = [...f.followUps.values()].filter((x) => x.uid === id && ["PENDING", "RESCHEDULED"].includes(x.status) && x.dueAt < r.now).sort((a, b) => +a.dueAt - +b.dueAt).slice(0, 20); const refs = await this.svc.refs(u, l.flatMap((x) => (x.dealId ? [x.dealId] : []))); const why = new Set((f.byUser.get(id) ?? []).filter((x) => x.explained).map((x) => x.id));
    return l.map((x) => ({ id: x.id, what: x.what, dueAt: x.dueAt, explained: why.has(x.id), bid: refs.get(x.dealId ?? "") ?? null }));
  }

  @RequireFeature("emp_compare", "view")
  @Get("compare")
  async compare(@CurrentUser() u: AuthUser, @Query() query: unknown) {
    const q = whenOf(parse(z.object({ ...WHEN, ...WHO }), tidy(query))), t = u.tenantId as string, r = await this.svc.rules(t), d = this.svc.dates(r, q), b = this.svc.before(r, d); const [all, teams] = await Promise.all([this.work.employees(u, q), this.teams(u)]); const f = await this.svc.facts(t, b.from, r), pace = this.svc.pace(f, d, r), paceWas = this.svc.pace(f, b, r), single = this.svc.seesPeople(u, r);
    const rows = (single ? all : []).map((p) => { const m = this.svc.measure(f, p.id, d, r, pace), w = this.svc.measure(f, p.id, b, r, paceWas); return { ...p, figures: m.figures, score: m.score, before: w.score.overall }; }); const ranks = r.policy.show.ranking ? scoreRanks(rows) : new Map(); const most = Math.max(0, ...rows.map((x) => x.figures.openPoints));
    const byTeam = teams.map((x) => ({ x, ids: all.filter((p) => p.team?.id === x.id).map((p) => p.id) })).filter((x) => x.ids.length).map(({ x, ids }) => { const m = this.svc.measure(f, ids, d, r, pace); return { id: x.id, name: x.name, people: ids.length, figures: m.figures, score: m.score, perPerson: { completed: +(m.figures.completed / ids.length).toFixed(1), openPoints: +(m.figures.openPoints / ids.length).toFixed(1) } }; });
    return { at: r.now, today: r.today, timezone: r.tz, range: this.range(d), teams, single, ranking: r.policy.show.ranking, rows: rows.map((x) => ({ ...x, rank: ranks.get(x) ?? null, load: most ? Math.round((x.figures.openPoints / most) * 100) : 0 })), byTeam, rules: this.rules(r) };
  }

  // ---------------------------------------------------------------- Reports
  @RequireFeature("emp_reports", "view")
  @Get("report/filters")
  async filters(@CurrentUser() u: AuthUser) {
    const t = u.tenantId as string, r = await this.svc.rules(t); const [people, teams, clients, owners] = await Promise.all([this.svc.people(u, r, {}, true), this.teams(u), can(u, "clients") ? this.prisma.company.findMany({ where: { tenantId: t, type: { not: "VENDOR" }, archivedAt: null }, select: { id: true, name: true }, orderBy: { name: "asc" }, take: 3000 }) : [], this.prisma.relationshipOwner.findMany({ where: { tenantId: t }, select: { id: true, name: true }, orderBy: { name: "asc" } })]);
    return { teams, people: people.map((p) => ({ id: p.id, name: p.name, role: p.role, gone: p.gone })), clients, owners, stages: [{ key: "OPEN", label: "Open bids" }, ...RFQ_STAGES.map((k) => ({ key: k, label: stageLabel(k) }))], bands: SCORE_BANDS.map((b) => b.label) };
  }
  private async build(u: AuthUser, query: unknown) {
    const q = whenOf(parse(z.object({ ...WHEN, ...WHO, ...FILTER }), tidy(query))), t = u.tenantId as string, r = await this.svc.rules(t), d = this.svc.dates(r, q), b = this.svc.before(r, d), months = this.back(r, d, "MONTH", 6); const all = await this.work.employees(u, { teamId: q.teamId, role: q.role }, true), single = this.svc.seesPeople(u, r);
    let people: Employee[] = single ? all : all.filter((p) => p.id === u.id); if (q.userId) people = [await this.svc.person(u, r, q.userId)]; if (q.managerId) people = people.filter((p) => p.managers.some((m) => m.id === q.managerId) || p.id === q.managerId);
    const base = await this.svc.facts(t, new Date(Math.min(+b.from, +months[0].from)), r); const named: string[] = []; const tests: ((x: Deal) => boolean)[] = [];
    const [client, owner, face] = await Promise.all([q.clientId ? this.prisma.company.findFirst({ where: { id: q.clientId, tenantId: t }, select: { name: true } }) : null, q.relationshipId ? this.prisma.relationshipOwner.findFirst({ where: { id: q.relationshipId, tenantId: t }, select: { name: true } }) : null, this.svc.faces(t, [q.assignerId, q.managerId])]);
    if (q.clientId) { named.push(`client ${client?.name ?? "unknown"}`); tests.push((x) => x.clientId === q.clientId); } if (q.relationshipId) { named.push(`relationship owner ${owner?.name ?? "unknown"}`); tests.push((x) => x.relationshipOwnerId === q.relationshipId); }
    if (q.assignerId) { named.push(`assigned by ${face(q.assignerId)?.name ?? "unknown"}`); tests.push((x) => holders(x).some((a) => a.byId === q.assignerId)); } if (q.status) { named.push(q.status === "OPEN" ? "open bids" : `status ${stageLabel(q.status)}`); tests.push((x) => (q.status === "OPEN" ? !(TERMINAL_STAGES as string[]).includes(x.stage) && (OPEN_STAGES as string[]).includes(x.stage) : x.stage === q.status)); } if (q.managerId) named.push(`Bid Manager ${face(q.managerId)?.name ?? "unknown"}`);
    const f = tests.length ? only(base, (x) => tests.every((k) => k(x))) : base, pace = this.svc.pace(base, d, r); return { q, r, d, b, months, people, f, pace, named, all, single };
  }
  private async page(u: AuthUser, query: unknown) {
    const { q, r, d, b, months, people, f, pace, named, all, single } = await this.build(u, query); const t = u.tenantId as string;
    if (q.userId) { const p = people[0], s = snapshotOf(this.svc, f, p, d, r), refs = await this.svc.refs(u, s.bids.map((x) => x.id)); return personPage({ ...s, bids: shown(s.bids, refs) }, { tz: r.tz, before: this.svc.measure(f, p.id, b, r).figures, showScore: this.svc.seesScore(u, p.id, r), months: months.map((m) => { const x = this.svc.measure(f, p.id, m, r); return { key: m.first, label: this.label(m), f: x.figures, score: x.score.overall }; }) }); }
    let rows = people.map((p) => ({ p, ...this.svc.measure(f, p.id, d, r, pace) })).filter((x) => !x.p.gone || x.figures.tasksAssigned + x.figures.tasksDone + x.figures.tasksPending > 0); if (q.band) { named.push(`category ${q.band}`); rows = rows.filter((x) => scoreBand(x.score.overall)?.label === q.band); }
    const ids = single ? rows.map((x) => x.p.id) : all.map((p) => p.id); const parts = rows.map((x) => bidsOf(f, x.p.id, d, r)), refs = await this.svc.refs(u, parts.flat().map((x) => x.id)); const groupBy = (title: string, key: (x: Deal) => [string, string] | null) => { const m = new Map<string, { label: string; ids: Set<string> }>(); for (const x of f.deals.values()) { const k = key(x); if (!k || !refs.has(x.id)) continue; const g = m.get(k[0]) ?? { label: k[1], ids: new Set<string>() }; g.ids.add(x.id); m.set(k[0], g); } return { title, rows: [...m].map(([key2, g]) => ({ key: key2, label: g.label, ...this.svc.measure(only(f, (x) => g.ids.has(x.id)), ids, d, r, pace) })).filter((x) => x.figures.assigned + x.figures.completed + x.figures.pending > 0).sort((a, c) => c.figures.assigned - a.figures.assigned).slice(0, 25) }; };
    const owners = new Map((await this.prisma.relationshipOwner.findMany({ where: { tenantId: t }, select: { id: true, name: true } })).map((x) => [x.id, x.name])); const face = await this.svc.faces(t, [...f.deals.values()].flatMap((x) => holders(x).map((a) => a.byId)));
    return teamPage({ name: "Employee Productivity & Performance report", first: d.first, last: d.last, label: d.label, running: d.running, tz: r.tz, total: this.svc.measure(f, ids, d, r, pace), before: this.svc.measure(f, ids, b, r), causes: causesOf(f, ids, d, r), filters: named, rows: rows.map((x, i) => ({ ...x, bids: shown(parts[i], refs) })), months: months.map((m) => ({ key: m.first, label: this.label(m), f: this.svc.measure(f, ids, m, r).figures })),
      groups: [groupBy("By client", (x) => (x.clientId ? [x.clientId, x.client ?? ""] : null)), groupBy("By Business Relationship Owner", (x) => (x.relationshipOwnerId ? [x.relationshipOwnerId, owners.get(x.relationshipOwnerId) ?? ""] : null)), groupBy("By assignment owner", (x) => { const a = holders(x).at(-1), n = a?.byId ? face(a.byId) : null; return n ? [n.id, n.name] : null; }), groupBy("By status of the bid", (x) => [x.stage, stageLabel(x.stage)])] });
  }
  @RequireFeature("emp_reports", "view")
  @Get("report")
  report(@CurrentUser() u: AuthUser, @Query() query: unknown) { return this.page(u, query); }

  @RequireFeature("emp_reports", "view")
  @Get("report/export")
  async export(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>, @Res() res: Response) {
    const { format = "xlsx", ...rest } = query ?? {}; const page = await this.page(u, rest); return this.send(u, res, page, format, { from: page.range.first, to: page.range.last, ...rest });
  }
  /** Employees can take their own report with them. */
  @Get("me/export")
  async mine(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>, @Res() res: Response) {
    const { format = "pdf", ...rest } = query ?? {}; const page = await this.page(u, { ...Object.fromEntries(["kind", "day", "from", "to"].filter((k) => rest[k]).map((k) => [k, rest[k]])), userId: u.id }); return this.send(u, res, page, format, { from: page.range.first, to: page.range.last, userId: u.id });
  }
  private async send(u: AuthUser, res: Response, page: Parameters<typeof pageFile>[0], format: string, details: Record<string, unknown>) {
    if (!["xlsx", "pdf", "csv"].includes(format)) throw new BadRequestException("Choose Excel, PDF or CSV"); rateLimit(`perf-export:${u.id}`, 20, 10 * 60_000, "Too many downloads. Please wait a few minutes."); if (!u.tenantId) throw new ForbiddenException();
    const org = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId } }), file = await pageFile(page, format, { company: (org.branding as { displayName?: string } | null)?.displayName || org.name, by: u.name, at: new Date() });
    await this.audit.log(u, "performance.exported", { entityType: "performance", entityId: page.key, details: { format, ...details } }); res.setHeader("Content-Type", file.mime); res.setHeader("Content-Disposition", `attachment; filename="${file.name}"`); return res.send(file.data);
  }
  /** What every figure and parameter means, for the pages and the help. */
  @Get("definitions")
  definitions() { return { figures: PERF_FIGURES, params: SCORE_PARAMS, bands: SCORE_BANDS }; }
}
