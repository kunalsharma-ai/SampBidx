import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import Decimal from "decimal.js";
import { Prisma } from "@prisma/client";
import { industryList, balanceRfqs, convertTotals, loadOf, LOST_REASONS, OPEN_STAGES, PRE_SUBMISSION_STAGES, stageLabel, suggestAssignees, TERMINAL_STAGES, toBase, winRate, type FxTable, type PersonLoad } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { FxService } from "../fx/fx";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { rateLimit } from "../common/ratelimit";
import { bidWhere, rfqWhere, workspaceScope } from "../common/scope";
import { METRICS, OpsQuery, parseFilters, WON_STATUSES, type Filters } from "./query";
import { opsSettings } from "./settings";
import { sendTable } from "./ops.controller";
import { NotifyService } from "../notifications/notify.service";
import { OWN_PHONE, phoneFor, tellChanged } from "../people/phone";
import { RfqService } from "./rfq.service";

const OPEN_BID = { notIn: ["won", "partially_won", "converted_to_project", "lost", "cancelled", "no_bid"] };
const MANAGER_METRICS = ["received", "submitted", "won", "lost", "cancelled", "new", "unassigned", "assigned", "evaluation", "awaiting_vendor", "quotation_prep", "awaiting_approval", "followups_pending", "overdue", "upcoming"];
const EXEC_METRICS = ["received", "submitted", "completed", "won", "lost", "newly_assigned", "in_progress", "awaiting_vendor", "quotation_prep", "awaiting_approval", "ready", "awaiting_client", "followups_today", "followups_overdue", "upcoming", "overdue"];
const HOUR = 3600_000;
const round = (n: number, d = 1) => Math.round(n * 10 ** d) / 10 ** d;
const mean = (v: number[]) => (v.length ? round(v.reduce((s, x) => s + x, 0) / v.length) : null);
const month = (d: Date) => d.toISOString().slice(0, 7);

@Controller("ops")
export class InsightController {
  constructor(private prisma: PrismaService, private audit: AuditService, private fx: FxService, private q: OpsQuery, private rfqs: RfqService, private notify: NotifyService) {}

  /** Members always get their own figures, whatever filters they send. */
  private own(u: AuthUser, f: Filters): Filters { return u.level === "member" ? { ...f, executiveId: [u.id], department: undefined } : f; }

  private async sumBase(where: Prisma.BidWhereInput, field: "quotedValue" | "awardedValue", fx: FxTable) {
    const g = await this.prisma.bid.groupBy({ by: ["currency"], where, _sum: { quotedValue: true, awardedValue: true } });
    return convertTotals(Object.fromEntries(g.filter((x) => x._sum[field]).map((x) => [x.currency, x._sum[field]!.toString()])), fx);
  }

  private async team(u: AuthUser, extra: Prisma.UserWhereInput = {}) {
    const scope = await workspaceScope(this.prisma, u);
    return this.prisma.user.findMany({ where: { tenantId: u.tenantId as string, role: "MEMBER", ...(scope ? { workspaceId: { in: scope } } : {}), ...extra }, select: { id: true, name: true, email: true, title: true, department: true, employeeCode: true, status: true, capacity: true, projectCategories: true, responsibilities: true, phone: true, ...OWN_PHONE, workspaceId: true, workspace: { select: { id: true, name: true, parent: { select: { name: true, users: { where: { status: "ACTIVE" }, select: { name: true }, take: 3 } } } } }, lastLoginAt: true }, orderBy: { name: "asc" } });
  }

  // ---------------------------------------------------------------- Dashboards
  @RequireFeature("dashboard", "view")
  @Get("dashboard")
  async dashboard(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    const f = this.own(u, parseFilters(query));
    const keys = u.level === "member" ? EXEC_METRICS : MANAGER_METRICS;
    const usable = keys.filter((k) => (METRICS[k].on === "rfq" ? can(u, "rfqs") : METRICS[k].on === "bid" ? can(u, "bids") : can(u, "follow_up_tasks")));
    const values = await Promise.all(usable.map((k) => this.q.count(u, f, k)));
    const metrics = Object.fromEntries(usable.map((k, i) => [k, { value: values[i], on: METRICS[k].on, group: METRICS[k].group }]));
    const s = await opsSettings(this.prisma, u.tenantId as string);
    const fx = await this.fx.table(u.tenantId as string);
    const sell = can(u, "view_selling") && can(u, "bids");
    const range = await this.q.range(u, f);
    // Stages, months, deadlines and activity come from bids and requests, so they need one of the two rights.
    const work = can(u, "rfqs") || can(u, "bids");
    const [quoted, won, processed, stages, months, upcoming, activity] = await Promise.all([
      sell ? this.sumBase(await this.q.bids(u, f, "submitted"), "quotedValue", fx) : null,
      sell ? this.sumBase(await this.q.bids(u, f, "won"), "awardedValue", fx) : null,
      this.prisma.rfq.findMany({ where: { AND: [await this.q.rfqs(u, { ...f, period: "all" }), { submittedAt: { not: null, ...range } }] }, select: { receivedAt: true, submittedAt: true }, take: 5000 }),
      this.prisma.rfq.groupBy({ by: ["stage"], where: { AND: [await this.q.rfqs(u, { ...f, period: "all" }), { stage: { in: OPEN_STAGES } }] }, _count: true }),
      this.monthly(u, f, 12),
      this.prisma.rfq.findMany({ where: { AND: [await this.q.rfqs(u, { ...f, period: "all" }), { stage: { in: PRE_SUBMISSION_STAGES }, OR: [{ dueAt: { lt: new Date(Date.now() + 14 * 86400_000) } }, { internalDeadline: { lt: new Date(Date.now() + 14 * 86400_000) } }] }] }, select: { id: true, ref: true, title: true, dueAt: true, internalDeadline: true, priority: true, assigneeId: true, stage: true }, orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }], take: 10 }),
      this.activity(u, f),
    ]);
    const times = processed.map((p) => (+p.submittedAt! - +p.receivedAt) / HOUR).filter((h) => h >= 0);
    const people = u.level === "member" || !can(u, "team_performance") ? [] : await this.performance(u, f, fx);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: upcoming.map((x) => x.assigneeId).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return {
      level: u.level, period: f.period, metrics, base: fx.base, quotedValue: quoted, wonValue: won,
      winRate: metrics.won && metrics.lost ? winRate(metrics.won.value, metrics.lost.value) : null, processingHours: mean(times), processed: times.length,
      stages: !work ? [] : stages.map((x) => ({ key: x.stage, label: stageLabel(x.stage, s.stages), count: x._count })).sort((a, b) => OPEN_STAGES.indexOf(a.key as never) - OPEN_STAGES.indexOf(b.key as never)),
      monthly: work ? months : [], team: people,
      upcoming: !work ? [] : upcoming.map((r) => ({ ...r, stageLabel: stageLabel(r.stage, s.stages), assignee: r.assigneeId ? names.get(r.assigneeId) ?? null : null })), activity: work ? activity : [],
    };
  }

  private async monthly(u: AuthUser, f: Filters, n: number) {
    const now = new Date();
    const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - n + 1, 1));
    const all = { ...f, period: "all" as const };
    const [r, sent, done] = await Promise.all([
      this.prisma.rfq.findMany({ where: { AND: [await this.q.rfqs(u, all), { receivedAt: { gte: from } }] }, select: { receivedAt: true } }),
      this.prisma.bid.findMany({ where: { AND: [await this.q.bids(u, all), { submittedAt: { gte: from } }] }, select: { submittedAt: true } }),
      this.prisma.bid.findMany({ where: { AND: [await this.q.bids(u, all), { decidedAt: { gte: from }, status: { in: [...WON_STATUSES, "lost"] } }] }, select: { decidedAt: true, status: true } }),
    ]);
    const out = Array.from({ length: n }, (_, i) => ({ month: month(new Date(Date.UTC(from.getUTCFullYear(), from.getUTCMonth() + i, 1))), received: 0, submitted: 0, won: 0, lost: 0, winRate: null as number | null }));
    const at = new Map(out.map((m) => [m.month, m]));
    for (const x of r) { const m = at.get(month(x.receivedAt)); if (m) m.received++; }
    for (const x of sent) { const m = at.get(month(x.submittedAt!)); if (m) m.submitted++; }
    for (const x of done) { const m = at.get(month(x.decidedAt!)); if (m) m[x.status === "lost" ? "lost" : "won"]++; }
    for (const m of out) m.winRate = winRate(m.won, m.lost);
    return out;
  }

  /** What happened lately on the RFQs this person can open. */
  private async activity(u: AuthUser, f: Filters) {
    const where = await this.q.rfqs(u, { ...f, period: "all" });
    const s = await opsSettings(this.prisma, u.tenantId as string);
    const rows = await this.prisma.rfqStageHistory.findMany({ where: { rfq: where, from: { not: null } }, orderBy: { at: "desc" }, take: 20, include: { rfq: { select: { id: true, ref: true, title: true } } } });
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.byId).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return rows.map((r) => ({ id: r.id, rfq: r.rfq, from: r.from ? stageLabel(r.from, s.stages) : null, to: stageLabel(r.to, s.stages), by: r.byId ? names.get(r.byId) ?? null : null, note: r.note, at: r.at }));
  }

  // ---------------------------------------------------------------- Performance
  private async performance(u: AuthUser, f: Filters, fx: FxTable) {
    const people = await this.team(u, { ...(f.executiveId?.length ? { id: { in: f.executiveId } } : {}), ...(f.department?.length ? { department: { in: f.department } } : {}) });
    const all = { ...f, period: "all" as const }; const now = new Date(); const range = await this.q.range(u, f);
    const base = await this.q.rfqs(u, all); const bbase = await this.q.bids(u, all);
    const by = async (w: Prisma.RfqWhereInput) => new Map((await this.prisma.rfq.groupBy({ by: ["assigneeId"], where: { AND: [base, { assigneeId: { not: null } }, w] }, _count: true })).map((x) => [x.assigneeId as string, x._count]));
    const byBid = async (w: Prisma.BidWhereInput) => new Map((await this.prisma.bid.groupBy({ by: ["ownerId"], where: { AND: [bbase, w] }, _count: true })).map((x) => [x.ownerId, x._count]));
    const [active, assigned, completed, overdue, submitted, won, lost, fuPending, wonRows, asg, sent, fuAll] = await Promise.all([
      by({ stage: { in: OPEN_STAGES } }), by({ receivedAt: range }), by({ stage: { in: TERMINAL_STAGES }, closedAt: range }), by(METRICS.overdue.where({ range, now }) as Prisma.RfqWhereInput),
      byBid({ submittedAt: { not: null, ...range } }), byBid({ status: { in: WON_STATUSES }, decidedAt: range }), byBid({ status: "lost", decidedAt: range }),
      this.prisma.followUpTask.groupBy({ by: ["assigneeId"], where: { AND: [await this.q.followUps(u, all, "followups_pending")] }, _count: true }),
      this.prisma.bid.groupBy({ by: ["ownerId", "currency"], where: { AND: [bbase, { status: { in: WON_STATUSES }, decidedAt: range }] }, _sum: { awardedValue: true } }),
      // Response time: from being given an RFQ to its first move by that person.
      this.prisma.rfqAssignment.findMany({ where: { tenantId: u.tenantId as string, role: "OWNER", assignedAt: range, userId: { in: people.map((p) => p.id) } }, select: { userId: true, rfqId: true, assignedAt: true }, take: 5000, orderBy: { assignedAt: "desc" } }),
      this.prisma.rfq.findMany({ where: { AND: [base, { assigneeId: { not: null }, submittedAt: { not: null, ...range } }] }, select: { assigneeId: true, receivedAt: true, assignedAt: true, submittedAt: true }, take: 5000 }),
      this.prisma.followUpTask.findMany({ where: { AND: [await this.q.followUps(u, all), { dueAt: range }] }, select: { assigneeId: true, status: true }, take: 10_000 }),
    ]);
    const moves = await this.prisma.rfqStageHistory.findMany({ where: { rfqId: { in: [...new Set(asg.map((a) => a.rfqId))] }, from: { notIn: ["RECEIVED", "REGISTERED", "INITIAL_REVIEW", "UNASSIGNED"] } }, select: { rfqId: true, byId: true, at: true }, orderBy: { at: "asc" } });
    const sell = can(u, "view_selling");
    return people.map((p) => {
      const w = won.get(p.id) ?? 0, l = lost.get(p.id) ?? 0;
      const resp = asg.filter((a) => a.userId === p.id).map((a) => { const m = moves.find((x) => x.rfqId === a.rfqId && x.byId === p.id && x.at >= a.assignedAt); return m ? (+m.at - +a.assignedAt) / HOUR : null; }).filter((x): x is number => x !== null);
      const sub = sent.filter((x) => x.assigneeId === p.id).map((x) => (+x.submittedAt! - +(x.assignedAt ?? x.receivedAt)) / HOUR).filter((h) => h >= 0);
      const fu = fuAll.filter((x) => x.assigneeId === p.id && x.status !== "CANCELLED"); const fuDone = fu.filter((x) => x.status === "COMPLETED").length;
      const value = convertTotals(Object.fromEntries(wonRows.filter((x) => x.ownerId === p.id && x._sum.awardedValue).map((x) => [x.currency, x._sum.awardedValue!.toString()])), fx);
      return {
        id: p.id, name: p.name, title: p.title, department: p.department, workspace: p.workspace?.name ?? null, status: p.status, active: active.get(p.id) ?? 0, assigned: assigned.get(p.id) ?? 0, completed: completed.get(p.id) ?? 0, overdue: overdue.get(p.id) ?? 0, submitted: submitted.get(p.id) ?? 0, won: w, lost: l, winRate: winRate(w, l),
        followUpsPending: fuPending.find((x) => x.assigneeId === p.id)?._count ?? 0, followUpCompletion: fu.length ? round((fuDone / fu.length) * 100) : null, responseHours: mean(resp), submissionHours: mean(sub), wonValue: sell ? value.total : null,
      };
    });
  }

  private async analyse(u: AuthUser, f: Filters) {
    const fx = await this.fx.table(u.tenantId as string); const range = await this.q.range(u, f); const all = { ...f, period: "all" as const };
    const sell = can(u, "view_selling") && can(u, "bids");
    const [people, rfqs, bids, pipeline, months, approvals] = await Promise.all([
      this.performance(u, f, fx),
      this.prisma.rfq.findMany({ where: await this.q.rfqs(u, f, "received"), select: { countries: true, projectCategory: true, industry: true, clientId: true, clientCompany: true, client: { select: { name: true } }, assigneeId: true, priority: true }, take: 50_000 }),
      this.prisma.bid.findMany({ where: { AND: [await this.q.bids(u, all), { OR: [{ submittedAt: { not: null, ...range } }, { decidedAt: range, status: { in: [...WON_STATUSES, "lost"] } }] }] }, select: { status: true, submittedAt: true, decidedAt: true, currency: true, quotedValue: true, awardedValue: true, clientId: true, client: { select: { name: true } }, industry: true, ownerId: true, countries: { select: { country: true } }, rfq: { select: { projectCategory: true, industry: true, countries: true } } }, take: 50_000 }),
      sell ? this.sumBase({ AND: [await this.q.bids(u, all), { status: OPEN_BID }] }, "quotedValue", fx) : null,
      this.monthly(u, f, 24),
      this.prisma.approval.findMany({ where: { bid: await this.q.bids(u, all), decidedAt: { not: null, ...range }, decidedById: { not: null } }, select: { createdAt: true, decidedAt: true, status: true }, take: 10_000 }),
    ]);
    const inR = (d: Date | null) => !!d && (!range.gte || d >= range.gte) && (!range.lt || d < range.lt);
    type Row = { key: string; label: string; received: number; submitted: number; won: number; lost: number; winRate: number | null; quoted: number; wonValue: number };
    const table = (rfqKeys: (r: (typeof rfqs)[number]) => [string, string][], bidKeys: (b: (typeof bids)[number]) => [string, string][]) => {
      const m = new Map<string, Row>();
      const row = ([k, label]: [string, string]) => { let x = m.get(k); if (!x) { x = { key: k, label, received: 0, submitted: 0, won: 0, lost: 0, winRate: null, quoted: 0, wonValue: 0 }; m.set(k, x); } return x; };
      for (const r of rfqs) for (const k of rfqKeys(r)) row(k).received++;
      for (const b of bids) for (const k of bidKeys(b)) { const x = row(k); if (inR(b.submittedAt)) { x.submitted++; x.quoted += Number(toBase(b.quotedValue?.toString(), b.currency, fx) ?? 0); } if (inR(b.decidedAt)) { if (WON_STATUSES.includes(b.status)) { x.won++; x.wonValue += Number(toBase(b.awardedValue?.toString(), b.currency, fx) ?? 0); } else if (b.status === "lost") x.lost++; } }
      return [...m.values()].map((x) => ({ ...x, winRate: winRate(x.won, x.lost), quoted: sell ? round(x.quoted, 2) : null, wonValue: sell ? round(x.wonValue, 2) : null })).sort((a, b) => b.received + b.submitted - (a.received + a.submitted)).slice(0, 100);
    };
    const none: [string, string][] = [["", "Not set"]];
    const dep = new Map(people.map((p) => [p.id, p.department ?? ""]));
    const wonRows = bids.filter((b) => WON_STATUSES.includes(b.status) && inR(b.decidedAt)), lostN = bids.filter((b) => b.status === "lost" && inR(b.decidedAt)).length, sentRows = bids.filter((b) => inR(b.submittedAt));
    const vals = (rows: typeof bids, k: "quotedValue" | "awardedValue") => rows.map((b) => toBase(b[k]?.toString(), b.currency, fx)).filter((v): v is string => v !== null).map(Number);
    const missing = [...new Set(bids.filter((b) => b.quotedValue && toBase("1", b.currency, fx) === null).map((b) => b.currency))];
    const quarter = (m: string) => `${m.slice(0, 4)} Q${Math.ceil(Number(m.slice(5)) / 3)}`;
    const roll = (key: (m: string) => string) => { const o = new Map<string, { label: string; received: number; submitted: number; won: number; lost: number }>(); for (const x of months) { const k = key(x.month); const r = o.get(k) ?? { label: k, received: 0, submitted: 0, won: 0, lost: 0 }; r.received += x.received; r.submitted += x.submitted; r.won += x.won; r.lost += x.lost; o.set(k, r); } return [...o.values()].map((x) => ({ ...x, winRate: winRate(x.won, x.lost) })); };
    const departments = new Map<string, { department: string; people: number; active: number; submitted: number; won: number; lost: number; overdue: number }>();
    for (const p of people) { const k = p.department ?? "Not set"; const d = departments.get(k) ?? { department: k, people: 0, active: 0, submitted: 0, won: 0, lost: 0, overdue: 0 }; d.people++; d.active += p.active; d.submitted += p.submitted; d.won += p.won; d.lost += p.lost; d.overdue += p.overdue; departments.set(k, d); }
    const turn = approvals.map((a) => (+a.decidedAt! - +a.createdAt) / HOUR);
    // A bid for several industries counts in each of them, like a bid for several countries.
    const industries = (v?: string | null): [string, string][] => { const l = industryList(v); return l.length ? l.map((x) => [x, x]) : [["", "Not set"]]; };
    return {
      base: fx.base, missingRates: missing,
      totals: { received: rfqs.length, submitted: sentRows.length, won: wonRows.length, lost: lostN, winRate: winRate(wonRows.length, lostN), quotedValue: sell ? round(vals(sentRows, "quotedValue").reduce((a, b) => a + b, 0), 2) : null, wonValue: sell ? round(vals(wonRows, "awardedValue").reduce((a, b) => a + b, 0), 2) : null, averageProject: sell ? mean(vals(wonRows, "awardedValue")) : null, pipeline: pipeline?.total ?? null, approvalHours: mean(turn), approvalsDecided: turn.length, returned: approvals.filter((a) => ["RETURNED", "REJECTED"].includes(a.status)).length },
      executives: people, monthly: months, quarterly: roll(quarter), yearly: roll((m) => m.slice(0, 4)),
      countries: table((r) => (r.countries.length ? r.countries.map((c) => [c, c]) : none), (b) => { const c = b.rfq?.countries.length ? b.rfq.countries : b.countries.map((x) => x.country); return c.length ? c.map((x) => [x, x]) : none; }),
      clients: table((r) => [[r.clientId ?? r.clientCompany ?? "", r.client?.name ?? r.clientCompany ?? "Not set"]], (b) => [[b.clientId, b.client.name]]),
      projectTypes: table((r) => [[r.projectCategory ?? "", r.projectCategory ?? "Not set"]], (b) => [[b.rfq?.projectCategory ?? "", b.rfq?.projectCategory ?? "Not set"]]),
      industries: table((r) => industries(r.industry), (b) => industries(b.industry ?? b.rfq?.industry)),
      departments: [...departments.values()].map((d) => ({ ...d, winRate: winRate(d.won, d.lost) })), hasDepartments: [...dep.values()].some(Boolean),
    };
  }
  private analyticsAllowed(u: AuthUser) {
    if (u.level === "member" ? !can(u, "reports") : !can(u, "team_performance") && !can(u, "reports")) throw new ForbiddenException("You do not have access to analytics");
  }
  /** Members get the same report about their own work only. */
  @RequireFeature("rfqs", "view")
  @Get("analytics")
  async analytics(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    this.analyticsAllowed(u);
    const f = this.own(u, parseFilters(query));
    const a = await this.analyse(u, f);
    if (u.level !== "member") return a;
    const [me] = await this.performance({ ...u, level: "member" }, f, await this.fx.table(u.tenantId as string));
    return { ...a, executives: me ? [me] : [] };
  }
  @RequireFeature("rfqs", "view")
  @Get("analytics/export")
  async analyticsExport(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>, @Res() res: Response) {
    this.analyticsAllowed(u);
    if (!can(u, "reports", u.level === "member" ? "view" : "edit")) throw new ForbiddenException("You cannot export reports");
    rateLimit(`ops-export:${u.id}`, 20, 10 * 60_000, "Too many exports. Please wait a few minutes.");
    const { format = "xlsx", table = "executives", ...rest } = query;
    const a = await this.analyse(u, this.own(u, parseFilters(rest)));
    const tables: Record<string, [string[], unknown[][]]> = {
      executives: [["Name", "Department", "Team", "Assigned", "Active", "Completed", "Submitted", "Won", "Lost", "Win rate %", "Overdue", "Avg response (h)", "Avg time to submit (h)", "Follow-ups completed %"], a.executives.map((p) => [p.name, p.department, p.workspace, p.assigned, p.active, p.completed, p.submitted, p.won, p.lost, p.winRate, p.overdue, p.responseHours, p.submissionHours, p.followUpCompletion])],
      monthly: [["Month", "Received", "Submitted", "Won", "Lost", "Win rate %"], a.monthly.map((m) => [m.month, m.received, m.submitted, m.won, m.lost, m.winRate])],
      ...Object.fromEntries((["countries", "clients", "projectTypes", "industries"] as const).map((k) => [k, [["Name", "Received", "Submitted", "Won", "Lost", "Win rate %", `Quoted (${a.base})`, `Won value (${a.base})`], a[k].map((r) => [r.label, r.received, r.submitted, r.won, r.lost, r.winRate, r.quoted, r.wonValue])]])),
    };
    if (!tables[table]) throw new BadRequestException("Unknown report table");
    await this.audit.log(u, "analytics.exported", { details: { table, format, filters: rest } });
    return sendTable(res, format, `Bidding ${table} ${new Date().toISOString().slice(0, 10)}`, ...tables[table]);
  }

  // ---------------------------------------------------------------- Workload
  private async loads(u: AuthUser): Promise<PersonLoad[]> {
    const s = await opsSettings(this.prisma, u.tenantId as string);
    const people = await this.team(u, { status: "ACTIVE" });
    const [open, bids] = await Promise.all([
      this.prisma.rfq.findMany({ where: { tenantId: u.tenantId as string, archivedAt: null, assigneeId: { in: people.map((p) => p.id) }, stage: { in: PRE_SUBMISSION_STAGES.filter((x) => x !== "ON_HOLD") } }, select: { assigneeId: true, priority: true, dueAt: true, internalDeadline: true } }),
      // Bids made without an RFQ are work too.
      this.prisma.bid.findMany({ where: { tenantId: u.tenantId as string, archivedAt: null, rfqId: null, ownerId: { in: people.map((p) => p.id) }, status: { in: ["draft", "under_analysis", "procurement_pending", "quotation_prepared", "revised"] } }, select: { ownerId: true, dueAt: true } }),
    ]);
    return people.map((p) => ({ id: p.id, name: p.name, capacity: p.capacity ?? s.defaultCapacity, categories: p.projectCategories, department: p.department, active: true, items: [...open.filter((o) => o.assigneeId === p.id).map((o) => ({ priority: o.priority, dueAt: o.internalDeadline && (!o.dueAt || o.internalDeadline < o.dueAt) ? o.internalDeadline : o.dueAt })), ...bids.filter((b) => b.ownerId === p.id).map((b) => ({ priority: "NORMAL", dueAt: b.dueAt }))] }));
  }
  @RequireFeature("workload", "view")
  @Get("workload")
  async workload(@CurrentUser() u: AuthUser, @Query("rfqId") rfqId?: string) {
    const loads = await this.loads(u); const now = new Date();
    if (rfqId) { const r = await this.rfqs.load(u, rfqId); return { suggestions: suggestAssignees(loads, r, now) }; }
    const un = await this.prisma.rfq.findMany({ where: { AND: [await rfqWhere(this.prisma, u, { archivedAt: null }), { assigneeId: null, stage: { in: OPEN_STAGES.filter((s) => s !== "ON_HOLD") } }] }, select: { id: true, ref: true, title: true, priority: true, dueAt: true, projectCategory: true }, orderBy: { receivedAt: "asc" }, take: 200 });
    const plan = balanceRfqs(loads, un, now);
    return {
      people: loads.map((p) => ({ id: p.id, name: p.name, department: p.department, capacity: p.capacity, categories: p.categories, open: p.items.length, urgent: p.items.filter((i) => ["URGENT", "HIGH"].includes(i.priority)).length, overdue: p.items.filter((i) => i.dueAt && new Date(i.dueAt) < now).length, dueSoon: p.items.filter((i) => i.dueAt && new Date(i.dueAt) >= now && +new Date(i.dueAt) - +now < 48 * HOUR).length, ...loadOf(p, now) })).sort((a, b) => b.percent - a.percent),
      unassigned: un.map((r) => ({ ...r, suggestion: plan.find((x) => x.rfqId === r.id) ?? null })), canAssign: can(u, "rfq_assignment", "edit"),
    };
  }

  // ---------------------------------------------------------------- Team
  @RequireFeature("team_performance", "view")
  @Get("team")
  async teamList(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    const f = parseFilters(query);
    const [people, perf, loads] = await Promise.all([this.team(u), this.performance(u, f, await this.fx.table(u.tenantId as string)), this.loads(u)]);
    const now = new Date();
    return { people: people.map((p) => { const l = loads.find((x) => x.id === p.id); return { id: p.id, name: p.name, email: p.email, title: p.title, department: p.department, employeeCode: p.employeeCode, status: p.status, ...phoneFor(p), projectCategories: p.projectCategories, responsibilities: p.responsibilities, capacity: p.capacity, workspace: p.workspace ? { id: p.workspace.id, name: p.workspace.name } : null, manager: p.workspace?.parent?.users.map((x) => x.name).join(", ") || null, lastLoginAt: p.lastLoginAt, performance: perf.find((x) => x.id === p.id) ?? null, load: l ? loadOf(l, now) : null }; }), rights: { users: can(u, "users", "edit"), profile: can(u, "rfq_assignment", "full") } };
  }
  @RequireFeature("team_performance", "view")
  @Get("team/:id")
  async profile(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query() query: Record<string, string>) {
    const list = await this.teamList(u, { ...query });
    const p = list.people.find((x) => x.id === id);
    if (!p) throw new NotFoundException("Person not found in your team");
    const s = await opsSettings(this.prisma, u.tenantId as string);
    const [open, recent, follow] = await Promise.all([
      this.prisma.rfq.findMany({ where: { AND: [await rfqWhere(this.prisma, u, { archivedAt: null }), { assigneeId: id, stage: { in: OPEN_STAGES } }] }, select: { id: true, ref: true, title: true, stage: true, priority: true, dueAt: true, internalDeadline: true, client: { select: { name: true } }, clientCompany: true }, orderBy: { dueAt: { sort: "asc", nulls: "last" } }, take: 100 }),
      this.prisma.rfqAssignment.findMany({ where: { tenantId: u.tenantId as string, userId: id, rfq: await rfqWhere(this.prisma, u) }, include: { rfq: { select: { id: true, ref: true, title: true, stage: true, updatedAt: true } } }, orderBy: { assignedAt: "desc" }, take: 50 }),
      this.prisma.followUpTask.findMany({ where: { tenantId: u.tenantId as string, assigneeId: id, status: { in: ["PENDING", "RESCHEDULED"] } }, include: { rfq: { select: { id: true, ref: true } } }, orderBy: { dueAt: "asc" }, take: 50 }),
    ]);
    const by = new Map((await this.prisma.user.findMany({ where: { id: { in: recent.map((r) => r.assignedById).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return { person: p, rights: list.rights, open: open.map((r) => ({ ...r, client: r.client?.name ?? r.clientCompany, stageLabel: stageLabel(r.stage, s.stages) })), assignments: recent.map((r) => ({ id: r.id, rfq: r.rfq, stageLabel: stageLabel(r.rfq.stage, s.stages), role: r.role, assignedBy: r.assignedById ? by.get(r.assignedById) ?? null : null, assignedAt: r.assignedAt, deadline: r.deadline, priority: r.priority, endedAt: r.endedAt, endReason: r.endReason })), followUps: follow.map((x) => ({ id: x.id, rfq: x.rfq, nextAction: x.nextAction, dueAt: x.dueAt, type: x.type })) };
  }
  /** Work details an Admin keeps for their team. Sign-in, status and role stay under Users and its own permission. */
  @RequireFeature("rfq_assignment", "full")
  @Patch("team/:id")
  async editProfile(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const txt = (n: number) => z.string().trim().max(n).nullable().optional().transform((v) => (v === "" ? null : v));
    const b = parse(z.object({ employeeCode: txt(40), title: txt(80), department: txt(80), projectCategories: z.array(z.string().max(80)).max(60).optional(), responsibilities: txt(1000), capacity: z.number().int().min(1).max(200).nullable().optional() }), body);
    const p = (await this.team(u)).find((x) => x.id === id);
    if (!p) throw new NotFoundException("Person not found in your team");
    if (b.projectCategories) { const known = (await opsSettings(this.prisma, u.tenantId as string)).projectCategories; const bad = b.projectCategories.find((c) => !known.includes(c)); if (bad) throw new BadRequestException(`"${bad}" is not one of your project categories`); }
    if (b.employeeCode && (await this.prisma.user.findFirst({ where: { tenantId: u.tenantId as string, employeeCode: b.employeeCode, id: { not: id } } }))) throw new BadRequestException({ message: "Someone else already has this employee ID", fields: [{ path: "employeeCode", message: "Already in use" }] });
    await this.prisma.user.update({ where: { id }, data: b });
    await this.audit.log(u, "team.profile_updated", { entityType: "user", entityId: id, before: Object.fromEntries(Object.keys(b).map((k) => [k, (p as Record<string, unknown>)[k]])), after: b });
    await tellChanged(this.notify, u, id, p, b);
    return { ok: true };
  }

  // ---------------------------------------------------------------- My tasks
  /** Built from real records: what each one is waiting for from this person. */
  @RequireFeature("rfqs", "view")
  @Get("tasks")
  async tasks(@CurrentUser() u: AuthUser) {
    const tenantId = u.tenantId as string; const now = new Date();
    const s = await opsSettings(this.prisma, tenantId);
    const [rfqs, bids, fu, notes, reviews] = await Promise.all([
      this.prisma.rfq.findMany({ where: { tenantId, archivedAt: null, assigneeId: u.id, stage: { in: ["ASSIGNED", "REQUIREMENT_ANALYSIS", "VENDOR_COORDINATION", "AWAITING_VENDOR", "COSTING", "QUOTATION_PREP", "ON_HOLD"] } }, select: { id: true, ref: true, title: true, stage: true, priority: true, dueAt: true, internalDeadline: true, assignedAt: true, bids: { where: { archivedAt: null }, select: { id: true, ref: true, status: true }, orderBy: { updatedAt: "desc" }, take: 1 } } }),
      this.prisma.bid.findMany({ where: { tenantId, archivedAt: null, ownerId: u.id, status: { in: ["approved", "quotation_prepared", "quotation_sent", "revised"] } }, select: { id: true, ref: true, title: true, status: true, dueAt: true, updatedAt: true, rfqId: true, rfq: { select: { ref: true, priority: true } }, approvals: { orderBy: { createdAt: "desc" }, take: 1 } } }),
      this.prisma.followUpTask.findMany({ where: { tenantId, assigneeId: u.id, status: { in: ["PENDING", "RESCHEDULED"] } }, include: { rfq: { select: { id: true, ref: true, title: true, priority: true } } }, take: 300, orderBy: { dueAt: "asc" } }),
      this.prisma.rfqNote.findMany({ where: { tenantId, kind: "CLARIFICATION", resolvedAt: null, recipientIds: { has: u.id }, rfq: await rfqWhere(this.prisma, u) }, include: { rfq: { select: { id: true, ref: true, title: true, priority: true, dueAt: true } } }, take: 200 }),
      this.prisma.reviewRequest.findMany({ where: { tenantId, requestedById: u.id, status: "CHANGES_REQUESTED", decidedAt: { gte: new Date(+now - 30 * 86400_000) } }, take: 100 }),
    ]);
    type Task = { id: string; name: string; action: string; kind: string; rfqId: string | null; bidId: string | null; ref: string; title: string; assignedAt: Date | null; dueAt: Date | null; priority: string; status: string; link: string };
    const NEXT: Record<string, string> = { ASSIGNED: "Read the request and start the requirement review", REQUIREMENT_ANALYSIS: "Finish the requirement review", VENDOR_COORDINATION: "Collect vendor prices", AWAITING_VENDOR: "Chase vendors for their quotations", COSTING: "Complete the cost sheet", QUOTATION_PREP: "Prepare the quotation and submit it for approval", ON_HOLD: "On hold: decide whether to continue" };
    const open = new Set(bids.filter((b) => ["RETURNED", "REJECTED"].includes(b.approvals[0]?.status ?? "") || b.status === "revised" || b.status === "approved").map((b) => b.rfqId));
    const TAB: Record<string, string> = { ASSIGNED: "overview", REQUIREMENT_ANALYSIS: "review", VENDOR_COORDINATION: "vendors", AWAITING_VENDOR: "vendors" };
    const tasks: Task[] = [
      ...rfqs.filter((r) => !open.has(r.id)).map((r) => ({ id: `rfq-${r.id}`, kind: "RFQ", name: stageLabel(r.stage, s.stages), action: NEXT[r.stage], rfqId: r.id, bidId: r.bids[0]?.id ?? null, ref: r.ref, title: r.title, assignedAt: r.assignedAt, dueAt: r.internalDeadline ?? r.dueAt, priority: r.priority, status: r.stage === "ON_HOLD" ? "On hold" : r.stage === "ASSIGNED" ? "New" : "In progress", link: ["COSTING", "QUOTATION_PREP"].includes(r.stage) && r.bids[0] ? `/bids/${r.bids[0].id}` : `/rfqs/${r.id}?tab=${TAB[r.stage] ?? "overview"}` })),
      ...bids.flatMap((b): Task[] => {
        const a = b.approvals[0]; const base = { rfqId: b.rfqId, bidId: b.id, ref: b.rfq?.ref ?? b.ref, title: b.title, dueAt: b.dueAt, priority: b.rfq?.priority ?? "NORMAL", link: `/bids/${b.id}` };
        if (b.status === "approved") return [{ ...base, id: `bid-${b.id}`, kind: "SUBMIT", name: "Submit the approved quotation", action: "Send it to the client and record the submission", assignedAt: b.updatedAt, status: "Ready" }];
        if (b.status === "quotation_prepared" && a && ["RETURNED", "REJECTED"].includes(a.status)) return [{ ...base, id: `ret-${b.id}`, kind: "RETURNED", name: a.status === "REJECTED" ? "Quotation rejected" : "Quotation returned", action: a.comment ?? "Change the quotation and submit it again", assignedAt: a.decidedAt, status: "Changes needed" }];
        if (b.status === "revised") return [{ ...base, id: `rev-${b.id}`, kind: "REVISION", name: "Revise the quotation", action: "Update prices or details, then submit again", assignedAt: b.updatedAt, status: "In progress" }];
        return [];
      }),
      ...(can(u, "follow_up_tasks") ? fu.map((x) => ({ id: `fu-${x.id}`, kind: "FOLLOW_UP", name: x.nextAction, action: x.contactName ? `Contact ${x.contactName}` : "Contact the client", rfqId: x.rfqId, bidId: x.bidId, ref: x.rfq?.ref ?? "", title: x.rfq?.title ?? "", assignedAt: x.createdAt, dueAt: x.dueAt, priority: x.rfq?.priority ?? "NORMAL", status: x.dueAt < now ? "Overdue" : "Pending", link: "/follow-up-tasks" })) : []),
      ...notes.map((n) => ({ id: `note-${n.id}`, kind: "CLARIFICATION", name: "Answer a clarification request", action: n.text.slice(0, 200), rfqId: n.rfqId, bidId: null, ref: n.rfq.ref, title: n.rfq.title, assignedAt: n.createdAt, dueAt: n.rfq.dueAt, priority: n.rfq.priority, status: "Waiting for you", link: `/rfqs/${n.rfqId}?tab=discussion` })),
    ];
    const rv = new Map((await this.prisma.rfq.findMany({ where: { id: { in: reviews.map((r) => r.rfqId).filter(Boolean) as string[] } }, select: { id: true, ref: true, title: true, priority: true, dueAt: true } })).map((r) => [r.id, r]));
    // A change request stays on the list until the same review is asked for again.
    const again = await this.prisma.reviewRequest.findMany({ where: { tenantId, requestedById: u.id, rfqId: { in: [...rv.keys()] } }, select: { rfqId: true, kind: true, createdAt: true } });
    for (const r of reviews) { const q = r.rfqId ? rv.get(r.rfqId) : null; if (q && !again.some((x) => x.rfqId === r.rfqId && x.kind === r.kind && x.createdAt > r.createdAt)) tasks.push({ id: `review-${r.id}`, kind: "REVIEW", name: "Changes requested in a review", action: r.comment ?? "See the review comments", rfqId: q.id, bidId: r.bidId, ref: q.ref, title: q.title, assignedAt: r.decidedAt, dueAt: q.dueAt, priority: q.priority, status: "Changes needed", link: `/rfqs/${q.id}?tab=reviews` }); }
    const rank = { URGENT: 0, HIGH: 1, NORMAL: 2, LOW: 3 } as Record<string, number>;
    return tasks.map((t) => ({ ...t, overdue: !!t.dueAt && t.dueAt < now })).sort((a, b) => Number(b.overdue) - Number(a.overdue) || +(a.dueAt ?? 8e15) - +(b.dueAt ?? 8e15) || rank[a.priority] - rank[b.priority]);
  }

  // ---------------------------------------------------------------- Lost bids
  @RequireFeature("lost_analysis", "view")
  @Get("lost-analysis")
  async lost(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    const f = parseFilters(query); const fx = await this.fx.table(u.tenantId as string); const sell = can(u, "view_selling");
    const sel = { id: true, ref: true, title: true, currency: true, quotedValue: true, outcome: true, outcomeReason: true, decidedAt: true, submittedAt: true, dueAt: true, ownerId: true, client: { select: { id: true, name: true } }, rfq: { select: { projectCategory: true, countries: true, dueAt: true, receivedAt: true } }, countries: { select: { country: true } } };
    const [lost, won] = await Promise.all([this.prisma.bid.findMany({ where: await this.q.bids(u, f, "lost"), select: sel, orderBy: { decidedAt: "desc" }, take: 5000 }), this.prisma.bid.findMany({ where: await this.q.bids(u, f, "won"), select: { currency: true, quotedValue: true, submittedAt: true, client: { select: { id: true } }, rfq: { select: { projectCategory: true, receivedAt: true, countries: true } }, countries: { select: { country: true } } }, take: 5000 })]);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(lost.map((l) => l.ownerId))] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const val = (b: { quotedValue: Prisma.Decimal | null; currency: string }) => Number(toBase(b.quotedValue?.toString(), b.currency, fx) ?? 0);
    const o = (b: (typeof lost)[number]) => b.outcome as { primary?: string | null; secondary?: string[]; competitor?: string | null } | null;
    const reason = (b: (typeof lost)[number]) => { const p = o(b)?.primary; return p && p !== "custom" ? (LOST_REASONS as Record<string, string>)[p] ?? p : b.outcomeReason || "Not recorded"; };
    const group = (keys: (b: (typeof lost)[number]) => string[], wonKeys?: (b: (typeof won)[number]) => string[]) => { const m = new Map<string, { label: string; lost: number; value: number; won: number }>(); const row = (k: string) => { const x = m.get(k) ?? { label: k, lost: 0, value: 0, won: 0 }; m.set(k, x); return x; }; for (const b of lost) for (const k of keys(b)) { const x = row(k); x.lost++; x.value += val(b); } if (wonKeys) for (const b of won) for (const k of wonKeys(b)) if (m.has(k)) row(k).won++; return [...m.values()].sort((a, b) => b.lost - a.lost).slice(0, 30).map((x) => ({ ...x, value: sell ? round(x.value, 2) : null, winRate: wonKeys ? winRate(x.won, x.lost) : null })); };
    const cs = (b: { rfq: { countries: string[] } | null; countries: { country: string }[] }) => { const c = b.rfq?.countries.length ? b.rfq.countries : b.countries.map((x) => x.country); return c.length ? c : ["Not set"]; };
    const median = (v: number[]) => { const s = v.filter((x) => x > 0).sort((a, b) => a - b); return s.length ? round(s[Math.floor(s.length / 2)], 2) : null; };
    const hrs = (rows: { submittedAt: Date | null; rfq: { receivedAt: Date } | null }[]) => mean(rows.filter((x) => x.submittedAt && x.rfq).map((x) => (+x.submittedAt! - +x.rfq!.receivedAt) / HOUR).filter((x) => x >= 0));
    const price = lost.filter((b) => o(b)?.primary === "high_pricing" || o(b)?.secondary?.includes("high_pricing")).length;
    const late = lost.filter((b) => b.submittedAt && (b.dueAt ?? b.rfq?.dueAt) && b.submittedAt > (b.dueAt ?? b.rfq!.dueAt)!).length;
    return {
      base: fx.base, total: lost.length, won: won.length, winRate: winRate(won.length, lost.length), lostValue: sell ? round(lost.reduce((s, b) => s + val(b), 0), 2) : null, priceRelated: price, submittedLate: late, notRecorded: lost.filter((b) => !b.outcomeReason).length,
      medianLost: sell ? median(lost.map(val)) : null, medianWon: sell ? median(won.map(val)) : null, hoursLost: hrs(lost), hoursWon: hrs(won), missingRates: [...new Set(lost.filter((b) => b.quotedValue && toBase("1", b.currency, fx) === null).map((b) => b.currency))],
      reasons: group((b) => [reason(b)]), competitors: group((b) => (o(b)?.competitor ? [o(b)!.competitor as string] : [])), clients: group((b) => [b.client.name]), countries: group(cs, cs), categories: group((b) => [b.rfq?.projectCategory ?? "Not set"], (b) => [b.rfq?.projectCategory ?? "Not set"]),
      items: lost.slice(0, 200).map((b) => ({ id: b.id, ref: b.ref, title: b.title, client: b.client.name, owner: names.get(b.ownerId) ?? null, value: sell ? b.quotedValue?.toString() ?? null : null, currency: b.currency, reason: reason(b), competitor: o(b)?.competitor ?? null, decidedAt: b.decidedAt })),
    };
  }

  // ---------------------------------------------------------------- Client relationship
  @RequireFeature("client_history", "view")
  @Get("clients/:id/history")
  async client(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.prisma.company.findFirst({ where: { id, tenantId: u.tenantId as string, type: { not: "VENDOR" } }, select: { id: true, name: true, industry: true, country: true, currency: true, contacts: { where: { status: "ACTIVE" }, orderBy: [{ isPrimary: "desc" }, { name: "asc" }], select: { name: true, email: true, designation: true } } } });
    if (!c) throw new NotFoundException("Client not found");
    const fx = await this.fx.table(u.tenantId as string); const sell = can(u, "view_selling"); const s = await opsSettings(this.prisma, u.tenantId as string);
    const [rfqs, bids, counts, rfqTotal] = await Promise.all([
      this.prisma.rfq.findMany({ where: { AND: [await rfqWhere(this.prisma, u), { clientId: id, archivedAt: null }] }, select: { id: true, ref: true, title: true, stage: true, receivedAt: true, projectCategory: true, countries: true }, orderBy: { receivedAt: "desc" }, take: 200 }),
      this.prisma.bid.findMany({ where: { AND: [await bidWhere(this.prisma, u), { clientId: id, archivedAt: null }] }, select: { id: true, ref: true, title: true, status: true, currency: true, quotedValue: true, awardedValue: true, submittedAt: true, decidedAt: true, outcomeReason: true, createdAt: true, pricingResult: true, countries: { select: { country: true } } }, orderBy: { createdAt: "desc" }, take: 200 }),
      this.prisma.bid.groupBy({ by: ["status"], where: { tenantId: u.tenantId as string, clientId: id, archivedAt: null }, _count: true }),
      this.prisma.rfq.count({ where: { tenantId: u.tenantId as string, clientId: id, archivedAt: null } }),
    ]);
    const n = (x: string[]) => counts.filter((k) => x.includes(k.status)).reduce((a, k) => a + k._count, 0);
    const bidIds = bids.map((b) => b.id), rfqIds = rfqs.map((r) => r.id);
    const [remarks, follow] = await Promise.all([
      this.prisma.bidRemark.findMany({ where: { tenantId: u.tenantId as string, bidId: { in: bidIds } }, orderBy: { createdAt: "desc" }, take: 60, select: { id: true, bidId: true, kind: true, text: true, createdAt: true, byId: true } }),
      this.prisma.followUpTask.findMany({ where: { tenantId: u.tenantId as string, OR: [{ rfqId: { in: rfqIds } }, { bidId: { in: bidIds } }] }, orderBy: { dueAt: "desc" }, take: 60, select: { id: true, rfqId: true, bidId: true, type: true, nextAction: true, outcome: true, status: true, dueAt: true, contactName: true, assigneeId: true } }),
    ]);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...remarks.map((r) => r.byId), ...follow.map((x) => x.assigneeId)] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const ref = new Map([...bids.map((b) => [b.id, b.ref] as const), ...rfqs.map((r) => [r.id, r.ref] as const)]);
    const won = bids.filter((b) => WON_STATUSES.includes(b.status));
    const sum = (rows: typeof bids, k: "quotedValue" | "awardedValue") => rows.reduce((a, b) => a.plus(toBase(b[k]?.toString(), b.currency, fx) ?? 0), new Decimal(0)).toFixed(2);
    // Earlier unit prices for this client, so that a new quotation can be checked against them.
    const rates = sell ? bids.filter((b) => b.pricingResult && b.submittedAt).flatMap((b) => ((b.pricingResult as { lines?: { label: string; country?: string; quantity: string; unitPrice: string }[] }).lines ?? []).slice(0, 20).map((l) => ({ bidId: b.id, ref: b.ref, label: l.label, country: l.country ?? null, quantity: l.quantity, unitPrice: l.unitPrice, currency: b.currency, status: b.status, at: b.submittedAt }))).slice(0, 100) : [];
    return {
      client: c, base: fx.base, limited: u.level === "member",
      totals: { rfqs: rfqTotal, bids: counts.reduce((a, k) => a + k._count, 0), won: n(WON_STATUSES), lost: n(["lost"]), winRate: winRate(n(WON_STATUSES), n(["lost"])), quotedValue: sell ? sum(bids.filter((b) => b.submittedAt), "quotedValue") : null, wonValue: sell ? sum(won, "awardedValue") : null },
      rfqs: rfqs.map((r) => ({ ...r, stageLabel: stageLabel(r.stage, s.stages) })), bids: bids.map(({ pricingResult: _p, ...b }) => ({ ...b, countries: b.countries.map((x) => x.country), quotedValue: sell ? b.quotedValue?.toString() ?? null : null, awardedValue: sell ? b.awardedValue?.toString() ?? null : null })), rates,
      discussions: [...remarks.map((r) => ({ id: r.id, kind: r.kind.toLowerCase().replace(/_/g, " "), text: r.text.slice(0, 600), at: r.createdAt, by: names.get(r.byId) ?? null, ref: ref.get(r.bidId) ?? "", bidId: r.bidId as string | null, rfqId: null as string | null })), ...follow.map((x) => ({ id: x.id, kind: "follow-up", text: `${x.nextAction}${x.outcome ? `\nResult: ${x.outcome}` : ""}`, at: x.dueAt, by: names.get(x.assigneeId) ?? null, ref: ref.get(x.rfqId ?? x.bidId ?? "") ?? "", bidId: x.bidId, rfqId: x.rfqId }))].sort((a, b) => +b.at - +a.at).slice(0, 80),
    };
  }

  /** RFQ activity from the audit log: who did what, with the values before and after. Confidential entries are left out for Members. */
  @RequireFeature("rfqs", "view")
  @Get("rfqs/:id/audit")
  async rfqAudit(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.rfqs.load(u, id);
    const bids = (await this.prisma.bid.findMany({ where: { rfqId: id, tenantId: u.tenantId as string }, select: { id: true } })).map((b) => b.id);
    const rows = await this.prisma.auditLog.findMany({ where: { tenantId: u.tenantId, OR: [{ rfqId: id }, { entityType: { in: ["bid", "Bid"] }, entityId: { in: bids } }] }, orderBy: { at: "desc" }, take: 300 });
    const costs = can(u, "costing") || can(u, "view_costs");
    return rows.filter((r) => (u.level !== "member" || !r.action.startsWith("rfq.management")) && (costs || !r.action.startsWith("costing"))).map((r) => ({ id: r.id.toString(), action: r.action, by: r.actorName ?? r.actorEmail ?? "System", role: r.actorRole, at: r.at, before: r.before, after: r.after }));
  }
  /** An Admin reminds the owner of an RFQ, at most once an hour. */
  @RequireFeature("rfq_assignment", "edit")
  @Post("remind/:rfqId")
  async remind(@CurrentUser() u: AuthUser, @Param("rfqId") rfqId: string) {
    const r = await this.rfqs.load(u, rfqId);
    if (!r.assigneeId) throw new BadRequestException("Nobody is assigned yet");
    const last = await this.prisma.auditLog.findFirst({ where: { rfqId, action: "rfq.reminder_sent", at: { gte: new Date(Date.now() - HOUR) } } });
    if (last) throw new BadRequestException("A reminder went out less than an hour ago");
    await this.audit.log(u, "rfq.reminder_sent", { entityType: "rfq", entityId: rfqId, details: { to: r.assigneeId } });
    await this.rfqs.remind(r, u);
    return { ok: true };
  }
}
