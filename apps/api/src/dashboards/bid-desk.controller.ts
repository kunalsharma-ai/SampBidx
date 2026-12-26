import { Controller, ForbiddenException, Get, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import type { Prisma } from "@prisma/client";
import { BID_CATEGORIES, countryByCode, formatMinutes, PRIORITY_LABELS, stageLabel, tatClock, TAT_STATES, zonedTime, vendorResponse, winRate, type RfqStage } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { rateLimit } from "../common/ratelimit";
import { sendTable } from "../common/table";
import { teamAdmins, withTeamsBelow } from "../common/organisation";
import { opsSettings } from "../ops/settings";
import { METRICS, OpsQuery, parseFilters, type Filters } from "../ops/query";
import { CLOCK, clockOf, tatConfig } from "./clock";

const FIGURES = ["received", "new", "unassigned", "evaluation", "awaiting_vendor", "quotation_prep", "awaiting_approval", "submitted", "won", "lost", "rejected", "only_cancelled", "desk_overdue", "tat_met", "tat_missed", "tat_approaching", "tat_overdue"];
/** Statuses as the dashboard shows them, each with the lifecycle stages behind it. */
export const STATUS_GROUPS: { key: string; label: string; stages: RfqStage[] }[] = [
  { key: "new", label: "New", stages: ["RECEIVED", "REGISTERED"] }, { key: "assignment", label: "Assignment", stages: ["UNASSIGNED", "ASSIGNED"] }, { key: "review", label: "Under review", stages: ["INITIAL_REVIEW", "REQUIREMENT_ANALYSIS"] },
  { key: "vendor", label: "Vendor costing", stages: ["VENDOR_COORDINATION", "AWAITING_VENDOR"] }, { key: "costing", label: "Internal costing", stages: ["COSTING", "QUOTATION_PREP"] }, { key: "approval", label: "Approval", stages: ["AWAITING_APPROVAL", "APPROVED"] },
  { key: "submitted", label: "With the client", stages: ["SUBMITTED", "AWAITING_CLIENT", "NEGOTIATION"] }, { key: "won", label: "Won", stages: ["WON"] }, { key: "lost", label: "Lost", stages: ["LOST"] }, { key: "closed", label: "Rejected or cancelled", stages: ["NO_BID", "CANCELLED", "ON_HOLD"] },
];
const SORTS: Record<string, (d: "asc" | "desc") => Prisma.RfqOrderByWithRelationInput> = {
  ref: (d) => ({ ref: d }), client: (d) => ({ client: { name: d } }), contact: (d) => ({ contactName: { sort: d, nulls: "last" } }), receivedAt: (d) => ({ receivedAt: d }), dueAt: (d) => ({ dueAt: { sort: d, nulls: "last" } }), tat: (d) => ({ tatDeadline: { sort: d, nulls: "last" } }),
  stage: (d) => ({ stage: d }), submittedAt: (d) => ({ submittedAt: { sort: d, nulls: "last" } }), title: (d) => ({ title: d }),
};
const include = { client: { select: { id: true, name: true } }, bids: { where: { archivedAt: null }, orderBy: { updatedAt: "desc" as const }, take: 1, select: { id: true, ref: true, status: true, category: true, submittedAt: true, quotedValue: true, currency: true, costSheet: { select: { totalCost: true, updatedAt: true } } } }, vendors: { where: { archivedAt: null }, select: { status: true } } } satisfies Prisma.RfqInclude;
type Row = Prisma.RfqGetPayload<{ include: typeof include }>;

/** The Bid Dashboard. Every figure and every list uses the conditions of OpsQuery, so a number always opens exactly the bids it counted. */
@RequireFeature("bid_dashboard", "view")
@Controller("desk/bids")
export class BidDeskController {
  constructor(private prisma: PrismaService, private audit: AuditService, private q: OpsQuery) {}

  private async leads(tenantId: string, teams: (string | null)[]) {
    const ids = [...new Set(teams)]; const by = new Map<string | null, string[]>();
    for (const t of ids) by.set(t, await teamAdmins(this.prisma, tenantId, t));
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set([...by.values()].flat())] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return new Map([...by].map(([t, v]) => [t, v.map((id) => ({ id, name: names.get(id) ?? "" }))]));
  }
  /** ?managerId= means the teams this Admin looks after. */
  private async filters(u: AuthUser, query: Record<string, string>): Promise<Filters> {
    const { managerId, ...rest } = query; const f = parseFilters(rest);
    if (!managerId) return f;
    const m = await this.prisma.user.findFirst({ where: { id: managerId, tenantId: u.tenantId as string }, select: { workspaceId: true, managedTeamIds: true, manageScope: true } });
    if (m?.manageScope === "ORG") return f;
    return { ...f, teamId: m ? [...(await withTeamsBelow(this.prisma, u.tenantId as string, [...(m.workspaceId ? [m.workspaceId] : []), ...m.managedTeamIds])), "-"] : ["-"] };
  }
  /** Days are days of the organisation's time zone, the same as in the chart they were clicked in. */
  private async where(u: AuthUser, query: Record<string, string>): Promise<Prisma.RfqWhereInput> {
    const { receivedFrom, receivedTo, closedFrom, closedTo, ...rest } = query; const f = await this.filters(u, rest); const where = await this.q.rfqs(u, f, f.metric && METRICS[f.metric] ? f.metric : undefined);
    const day = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null); const span = [["receivedAt", day(receivedFrom), day(receivedTo)], ["closedAt", day(closedFrom), day(closedTo)]] as const; if (!span.some(([, a, b]) => a || b)) return where;
    const tz = (await tatConfig(this.prisma, u.tenantId as string)).timezone; const after = (d: string) => new Date(+new Date(`${d}T12:00:00Z`) + 86400_000).toISOString().slice(0, 10);
    return { AND: [where, ...span.filter(([, a, b]) => a || b).map(([col, a, b]) => ({ [col]: { ...(a ? { gte: zonedTime(a, 0, 0, tz) } : {}), ...(b ? { lt: zonedTime(after(b), 0, 0, tz) } : {}) } }))] };
  }
  private seen(u: AuthUser) { if (!can(u, "rfqs")) throw new ForbiddenException("You cannot open bids"); }

  @Get("summary")
  async summary(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    this.seen(u); const tenantId = u.tenantId as string; const tat = can(u, "tat");
    const f = await this.filters(u, query); const { sort: _s, metric: _m, stage: _st, tat: _t, ...clean } = f; const base = { ...clean, sort: undefined, metric: undefined, stage: undefined, tat: undefined } as Filters;
    const keys = FIGURES.filter((k) => (METRICS[k].on === "bid" ? can(u, "bids") : true) && (tat || !k.startsWith("tat_")));
    const [values, conf, range] = await Promise.all([Promise.all(keys.map((k) => this.q.count(u, base, k))), tatConfig(this.prisma, tenantId), this.q.range(u, base)]);
    const all = { ...base, period: "all" as const }; const scope = await this.q.rfqs(u, all); const now = new Date();
    const inPeriod = { AND: [scope, { receivedAt: range }] };
    const [rows, urgent, closed] = await Promise.all([
      this.prisma.rfq.findMany({ where: inPeriod, select: { receivedAt: true, stage: true, spec: true, countries: true, clientId: true, client: { select: { name: true } }, clientCompany: true, assigneeId: true, workspaceId: true, tatResult: true, tatStartedAt: true, tatEndedAt: true, bids: { where: { archivedAt: null }, take: 1, select: { category: true } } }, take: 50_000 }),
      tat ? this.prisma.rfq.findMany({ where: { AND: [scope, { tatResult: null, tatDeadline: { not: null } }] }, select: { id: true, ref: true, title: true, stage: true, priority: true, assigneeId: true, client: { select: { name: true } }, clientCompany: true, ...CLOCK }, orderBy: { tatDeadline: "asc" }, take: 8 }) : [],
      this.prisma.rfq.findMany({ where: { AND: [scope, { closedAt: { gte: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11, 1)) } }] }, select: { closedAt: true, stage: true }, take: 50_000 }),
    ]);
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: conf.timezone }); const keyOf = (d: Date) => day.format(d);
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set([...rows, ...urgent].map((r) => r.assigneeId).filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const leads = await this.leads(tenantId, rows.map((r) => r.workspaceId));
    const count = (of: (r: (typeof rows)[number]) => [string, string][]) => { const m = new Map<string, { key: string; label: string; count: number }>(); for (const r of rows) for (const [key, label] of of(r)) { const g = m.get(key) ?? { key, label, count: 0 }; g.count++; m.set(key, g); } return [...m.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)); };
    const performance = (of: (r: (typeof rows)[number]) => [string, string][]) => {
      const m = new Map<string, { key: string; label: string; received: number; open: number; submitted: number; won: number; lost: number; met: number; finished: number; minutes: number }>();
      for (const r of rows) for (const [key, label] of of(r)) {
        const g = m.get(key) ?? { key, label, received: 0, open: 0, submitted: 0, won: 0, lost: 0, met: 0, finished: 0, minutes: 0 }; g.received++;
        if (r.stage === "WON") g.won++; else if (r.stage === "LOST") g.lost++; if (["SUBMITTED", "AWAITING_CLIENT", "NEGOTIATION", "WON", "LOST"].includes(r.stage)) g.submitted++; else if (!["CANCELLED", "NO_BID"].includes(r.stage)) g.open++;
        if (r.tatResult === "MET" || r.tatResult === "MISSED") { g.finished++; if (r.tatResult === "MET") g.met++; g.minutes += (+r.tatEndedAt! - +r.tatStartedAt!) / 60_000; }
        m.set(key, g);
      }
      return [...m.values()].map(({ minutes, ...g }) => ({ ...g, winRate: winRate(g.won, g.lost), compliance: tat && g.finished ? Math.round((g.met / g.finished) * 100) : null, avgMinutes: tat && g.finished ? Math.round(minutes / g.finished) : null })).sort((a, b) => b.received - a.received).slice(0, 25);
    };
    const v = Object.fromEntries(keys.map((k, i) => [k, values[i]])) as Record<string, number>;
    const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1)).toISOString().slice(0, 7));
    const decided = (v.tat_met ?? 0) + (v.tat_missed ?? 0);
    return {
      figures: v, winRate: winRate(v.won ?? 0, v.lost ?? 0), compliance: decided ? Math.round(((v.tat_met ?? 0) / decided) * 100) : null, tat, timezone: conf.timezone, calendar: { timezone: conf.timezone, workingDays: conf.workingDays, start: conf.start, end: conf.end, holidays: conf.holidays },
      statuses: STATUS_GROUPS.map((g) => ({ key: g.key, label: g.label, stages: g.stages, count: rows.filter((r) => g.stages.includes(r.stage as RfqStage)).length })),
      received: { day: this.series(rows.map((r) => keyOf(r.receivedAt)), "day", keyOf(now)), week: this.series(rows.map((r) => keyOf(r.receivedAt)), "week", keyOf(now)), month: this.series(rows.map((r) => keyOf(r.receivedAt)), "month", keyOf(now)) },
      closures: months.map((m) => { const x = closed.filter((r) => keyOf(r.closedAt!).startsWith(m)); return { month: m, closed: x.length, won: x.filter((r) => r.stage === "WON").length, lost: x.filter((r) => r.stage === "LOST").length }; }),
      methodologies: count((r) => { const m = String((r.spec as { methodology?: string }).methodology ?? "").split(", ").filter(Boolean); return m.length ? [...new Set(m)].map((x) => [x, x]) : [["-", "Not set"]]; }).slice(0, 12),
      categories: count((r) => [[r.bids[0]?.category ?? "-", BID_CATEGORIES[r.bids[0]?.category as keyof typeof BID_CATEGORIES] ?? "Not set"]]),
      countries: count((r) => r.countries.map((c) => [c, countryByCode(c)?.name ?? c])).slice(0, 12), clients: count((r) => (r.clientId ? [[r.clientId, r.client?.name ?? ""]] : [["-", r.clientCompany ?? "Not set"]])).slice(0, 10),
      executives: performance((r) => [r.assigneeId ? [r.assigneeId, people.get(r.assigneeId) ?? ""] : ["-", "Unassigned"]]), managers: u.level === "member" ? [] : performance((r) => (leads.get(r.workspaceId) ?? []).map((l) => [l.id, l.name])),
      urgent: urgent.map((r) => ({ id: r.id, ref: r.ref, title: r.title, client: r.client?.name ?? r.clientCompany, stage: stageLabel(r.stage), priority: r.priority, owner: r.assigneeId ? people.get(r.assigneeId) ?? null : null, clock: clockOf(r) })),
    };
  }
  /** Bids per day, week or month up to today, with empty ones as zero. */
  private series(days: string[], by: "day" | "week" | "month", today: string) {
    const start = (d: string) => { if (by === "month") return d.slice(0, 7); if (by === "day") return d; const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
    const n = by === "day" ? 14 : 12; const out: { key: string; from: string; to: string; count: number }[] = [];
    for (let i = n - 1; i >= 0; i--) { const x = new Date(`${today}T12:00:00Z`); if (by === "month") x.setUTCMonth(x.getUTCMonth() - i, 1); else x.setUTCDate(x.getUTCDate() - i * (by === "week" ? 7 : 1)); const key = start(x.toISOString().slice(0, 10)); const from = by === "month" ? `${key}-01` : key; const end = new Date(`${from}T12:00:00Z`); if (by === "month") end.setUTCMonth(end.getUTCMonth() + 1, 0); else if (by === "week") end.setUTCDate(end.getUTCDate() + 6); out.push({ key, from, to: end.toISOString().slice(0, 10), count: 0 }); }
    const at = new Map(out.map((x) => [x.key, x])); for (const d of days) { const x = at.get(start(d)); if (x) x.count++; }
    return out;
  }

  private async present(u: AuthUser, rows: Row[]) {
    const tenantId = u.tenantId as string; const s = await opsSettings(this.prisma, tenantId); const now = new Date();
    const [people, leads, asked] = await Promise.all([
      this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.assigneeId).filter(Boolean) as string[])] } }, select: { id: true, name: true } }), this.leads(tenantId, rows.map((r) => r.workspaceId)),
      this.prisma.vendorRfq.findMany({ where: { tenantId, bidId: { in: rows.flatMap((r) => r.bids.map((b) => b.id)) }, status: { not: "CANCELLED" } }, select: { bidId: true, status: true, deadline: true, invites: { select: { status: true, phase: true, viewedAt: true, dueAt: true, quotes: { select: { id: true }, take: 1 } } } } }),
    ]);
    const names = new Map(people.map((x) => [x.id, x.name])); const tat = can(u, "tat");
    return rows.map((r) => {
      const spec = r.spec as Record<string, unknown>; const bid = r.bids[0]; const v = asked.filter((x) => x.bidId === bid?.id);
      const states = v.flatMap((x) => x.invites.map((i) => vendorResponse({ status: i.status, phase: i.phase, viewedAt: i.viewedAt, quoted: i.quotes.length > 0, dueAt: i.dueAt ?? x.deadline }, x.status, now)));
      const quoted = states.filter((x) => ["COSTING_RECEIVED", "CLARIFICATION", "NEGOTIATION", "APPROVED", "REJECTED"].includes(x)).length + r.vendors.filter((x) => ["QUOTATION_RECEIVED", "NEGOTIATION", "SELECTED"].includes(x.status)).length;
      const total = states.length + r.vendors.length; const past = ["AWAITING_APPROVAL", "APPROVED", "SUBMITTED", "AWAITING_CLIENT", "NEGOTIATION", "WON", "LOST"].includes(r.stage);
      const text = (k: string) => (spec[k] === undefined || spec[k] === null || spec[k] === "" ? null : String(spec[k]));
      return {
        id: r.id, ref: r.ref, bidId: bid?.id ?? null, title: r.title, contact: r.contactName, client: r.client?.name ?? r.clientCompany, clientId: r.clientId, receivedAt: r.receivedAt, studyType: bid ? BID_CATEGORIES[bid.category as keyof typeof BID_CATEGORIES] ?? bid.category : r.projectCategory, methodology: text("methodology"),
        countries: r.countries, audience: text("audience"), sample: text("sampleSize"), ir: text("ir"), loi: text("loi"), vendorCosting: total ? { quoted, total } : null, internalCosting: past ? "Done" : bid?.costSheet?.totalCost ? "Cost sheet saved" : ["COSTING", "QUOTATION_PREP"].includes(r.stage) ? "In progress" : "Not started",
        managers: (leads.get(r.workspaceId) ?? []).map((l) => l.name), executive: r.assigneeId ? names.get(r.assigneeId) ?? null : null, stage: r.stage, stageLabel: stageLabel(r.stage, s.stages), dueAt: r.dueAt, submittedAt: r.submittedAt,
        outcome: r.stage === "WON" ? "Won" : r.stage === "LOST" ? "Lost" : r.stage === "NO_BID" ? "Rejected" : r.stage === "CANCELLED" ? "Cancelled" : null, priority: r.priority, clock: tat ? clockOf(r) : null, open: !r.submittedAt && !r.closedAt,
      };
    });
  }

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    this.seen(u); const f = await this.filters(u, query); const where = await this.where(u, query);
    const key = f.sort && SORTS[f.sort] ? f.sort : "receivedAt";
    const [total, rows] = await Promise.all([this.prisma.rfq.count({ where }), this.prisma.rfq.findMany({ where, include, orderBy: [SORTS[key](f.sort ? f.dir : "desc"), { id: "asc" }], skip: (f.page - 1) * f.pageSize, take: f.pageSize })]);
    return { total, page: f.page, pageSize: f.pageSize, items: await this.present(u, rows) };
  }

  @RequireFeature("dashboard_export", "view")
  @Get("export")
  async export(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>, @Res() res: Response) {
    this.seen(u); if (!can(u, "bid_dashboard")) throw new ForbiddenException("You cannot open the Bid Dashboard");
    rateLimit(`desk-export:${u.id}`, 30, 10 * 60_000, "Too many exports. Please wait a few minutes.");
    const { format = "xlsx", ...rest } = query; const tenantId = u.tenantId as string;
    const rows = await this.prisma.rfq.findMany({ where: await this.where(u, rest), include, orderBy: { receivedAt: "desc" }, take: format === "pdf" ? 2000 : 10_000 });
    const items = await this.present(u, rows); const [conf, t] = await Promise.all([tatConfig(this.prisma, tenantId), this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true } })]);
    const tat = can(u, "tat"); const now = new Date();
    await this.audit.log(u, "bid_dashboard.exported", { entityType: "rfq", details: { rows: items.length, format, filters: rest } });
    const clock = (x: (typeof items)[number]) => { if (!x.clock) return ["", ""]; const c = tatClock(x.clock, conf, now); return [c.running ? `${c.remainingMinutes < 0 ? "-" : ""}${formatMinutes(c.remainingMinutes)}` : "", TAT_STATES[c.state].label]; };
    return sendTable(res, format, `Bid report ${now.toISOString().slice(0, 10)}`, ["Bid ID", "Title", "Client contact", "Client company", "Received", "Study type", "Methodology", "Countries", "Audience", "Sample", "IR", "LOI", "Vendor costings", "Internal costing", "Bid Manager", "Bid Executive", "Status", "Client deadline", ...(tat ? ["TAT left", "TAT status"] : []), "Submitted", "Outcome", "Priority"],
      items.map((x) => [x.ref, x.title, x.contact, x.client, x.receivedAt, x.studyType, x.methodology, x.countries.map((c) => countryByCode(c)?.name ?? c).join(", "), x.audience, x.sample ? Number(x.sample) : "", x.ir ? Number(x.ir) : "", x.loi ? Number(x.loi) : "", x.vendorCosting ? `${x.vendorCosting.quoted} of ${x.vendorCosting.total}` : "Not requested", x.internalCosting, x.managers.join(", "), x.executive ?? "Unassigned", x.stageLabel, x.dueAt ?? "", ...(tat ? clock(x) : []), x.submittedAt ?? "", x.outcome ?? "", PRIORITY_LABELS[x.priority] ?? x.priority]), [], { company: t.name, by: u.name });
  }
}
