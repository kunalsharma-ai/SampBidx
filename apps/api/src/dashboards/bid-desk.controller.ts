import { Controller, ForbiddenException, Get, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import type { Prisma } from "@prisma/client";
import { BID_CATEGORIES, countryByCode, localToday, OPEN_STAGES, PRIORITY_LABELS, stageLabel, toBase, zonedTime, vendorResponse, winRate, type RfqStage } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { rateLimit } from "../common/ratelimit";
import { sendTable } from "../common/table";
import { teamAdmins, withTeamsBelow } from "../common/organisation";
import { opsSettings } from "../ops/settings";
import { METRICS, OpsQuery, parseFilters, WON_STATUSES, type Filters } from "../ops/query";
import { FxService } from "../fx/fx";
import { clockOf, tatConfig } from "./clock";
import { bidActivity, ACTIVITY_KINDS, type ActivityKind } from "./bid-activity";

/** The figures of the dashboard. Period figures are also counted for the period before, so the change can be shown. */
const FIGURES = ["received", "new", "evaluation", "awaiting_costing", "submitted", "won", "lost", "pending", "cancelled", "unassigned", "awaiting_vendor", "quotation_prep", "awaiting_approval", "attention", "high_priority"];
/** The groups of important bids: which bids belong to each, and which come first. */
const SPOTLIGHT: Record<string, { metric?: string; order: Prisma.RfqOrderByWithRelationInput[] }> = {
  attention: { metric: "attention", order: [{ dueAt: { sort: "asc", nulls: "last" } }, { receivedAt: "asc" }] },
  priority: { metric: "high_priority", order: [{ priority: "desc" }, { dueAt: { sort: "asc", nulls: "last" } }] },
  recent: { order: [{ receivedAt: "desc" }] },
  waiting: { metric: "waiting_update", order: [{ stageChangedAt: "asc" }] },
  submitted: { metric: "submitted", order: [{ submittedAt: { sort: "desc", nulls: "last" } }] },
};
const DAY = 86400_000;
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
const include = { client: { select: { id: true, name: true } }, bids: { where: { archivedAt: null }, orderBy: { updatedAt: "desc" as const }, take: 1, select: { id: true, ref: true, status: true, category: true, submittedAt: true, updatedAt: true, quotedValue: true, currency: true, costSheet: { select: { totalCost: true, updatedAt: true } }, submissions: { orderBy: { submittedAt: "desc" as const }, take: 1, select: { method: true } } } }, vendors: { where: { archivedAt: null }, select: { status: true } } } satisfies Prisma.RfqInclude;
type Row = Prisma.RfqGetPayload<{ include: typeof include }>;
const lastTouch = (r: { updatedAt: Date; stageChangedAt: Date; bids: { updatedAt: Date }[] }) => new Date(Math.max(+r.updatedAt, +r.stageChangedAt, ...r.bids.map((b) => +b.updatedAt)));
const RANK: Record<string, number> = { URGENT: 3, HIGH: 2, NORMAL: 1, LOW: 0 };
/** Sortings the database cannot do by itself: over several currencies, by the meaning of a priority, by the latest of several dates. */
const COMPUTED = ["value", "priority", "activity"];

/** The Bid Dashboard. Every figure and every list uses the conditions of OpsQuery, so a number always opens exactly the bids it counted. */
@RequireFeature("bid_dashboard", "view")
@Controller("desk/bids")
export class BidDeskController {
  constructor(private prisma: PrismaService, private audit: AuditService, private q: OpsQuery, private fx: FxService) {}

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
    const { receivedFrom, receivedTo, closedFrom, closedTo, submittedFrom, submittedTo, ...rest } = query; const f = await this.filters(u, rest);
    const day = (d?: string) => (d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : null); const span = [["receivedAt", day(receivedFrom), day(receivedTo)], ["closedAt", day(closedFrom), day(closedTo)], ["submittedAt", day(submittedFrom), day(submittedTo)]] as const; const dated = span.some(([, a, b]) => a || b);
    // Days chosen in a chart take the place of the period of the page.
    const where = await this.q.rfqs(u, dated ? { ...f, period: "all" } : f, f.metric && METRICS[f.metric] ? f.metric : undefined); if (!dated) return where;
    const tz = (await tatConfig(this.prisma, u.tenantId as string)).timezone; const after = (d: string) => new Date(+new Date(`${d}T12:00:00Z`) + 86400_000).toISOString().slice(0, 10);
    return { AND: [where, ...span.filter(([, a, b]) => a || b).map(([col, a, b]) => { const r = { ...(a ? { gte: zonedTime(a, 0, 0, tz) } : {}), ...(b ? { lt: zonedTime(after(b), 0, 0, tz) } : {}) }; return col === "submittedAt" ? { bids: { some: { archivedAt: null, submittedAt: r } } } : { [col]: r }; })] };
  }
  private seen(u: AuthUser) { if (!can(u, "rfqs")) throw new ForbiddenException("You cannot open bids"); }

  /** The same filters for the days right before the chosen period. For all time: the last 30 days against the 30 before. */
  private async before(u: AuthUser, f: Filters): Promise<{ now: Filters; before: Filters; days: number | null }> {
    const d = (x: number) => new Date(x).toISOString().slice(0, 10); const on = (from: number, to: number): Filters => ({ ...f, period: "custom", from: d(from), to: d(to) });
    const { span, tz } = await this.q.spans(u, f);
    // Calendar days of the organisation: shortly after midnight in India it is still the day before in UTC.
    const dayOf = (m: Date) => +new Date(d(+localToday(m, tz))); const today = dayOf(new Date());
    if (!span.from || !span.to) return { now: on(today - 29 * DAY, today), before: on(today - 59 * DAY, today - 30 * DAY), days: 30 };
    const from = dayOf(span.from), to = dayOf(span.to); return { now: f, before: on(from - (to - from), from - DAY), days: null };
  }

  @Get("summary")
  async summary(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    this.seen(u); const tenantId = u.tenantId as string; const sell = can(u, "view_selling");
    const f = await this.filters(u, query); const base = { ...f, sort: undefined, metric: undefined, stage: undefined, tat: undefined } as Filters;
    const keys = FIGURES.filter((k) => (METRICS[k].on === "bid" ? can(u, "bids") : true)); const timed = keys.filter((k) => METRICS[k].group === "period");
    // Counted with the condition of the list itself, so a figure always equals the list it opens.
    const count1 = async (x: Filters, k: string) => this.prisma.rfq.count({ where: await this.q.rfqs(u, x, k) }); const cmp = await this.before(u, base);
    const [values, now1, before1, conf, range, fx] = await Promise.all([Promise.all(keys.map((k) => count1(base, k))), Promise.all(timed.map((k) => count1(cmp.now, k))), Promise.all(timed.map((k) => count1(cmp.before, k))), tatConfig(this.prisma, tenantId), this.q.range(u, base), this.fx.table(tenantId)]);
    const scope = await this.q.rfqs(u, { ...base, period: "all" }); const now = new Date();
    const every = await this.prisma.rfq.findMany({ where: scope, select: { id: true, ref: true, title: true, receivedAt: true, closedAt: true, stage: true, spec: true, countries: true, clientId: true, client: { select: { name: true } }, clientCompany: true, assigneeId: true, workspaceId: true, bids: { where: { archivedAt: null }, orderBy: { updatedAt: "desc" }, take: 1, select: { id: true, category: true, status: true, submittedAt: true, decidedAt: true, quotedValue: true, awardedValue: true, currency: true } } }, take: 50_000 });
    const within = (d: Date | null | undefined) => !!d && (!range.gte || d >= range.gte) && (!range.lt || d < range.lt); const rows = every.filter((r) => within(r.receivedAt));
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: conf.timezone }); const keyOf = (d: Date) => day.format(d); const today = keyOf(now);
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.assigneeId).filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const leads = await this.leads(tenantId, rows.map((r) => r.workspaceId)); type R = (typeof every)[number];
    /** Value in the currency of the organisation. Null when nothing is quoted or the exchange rate is missing. */
    const worth = (r: R, won = false) => { const b = r.bids[0]; const v = b && (won ? b.awardedValue ?? b.quotedValue : b.quotedValue); const x = sell && v ? toBase(v.toString(), b.currency, fx) : null; return x === null ? null : Number(x); };
    const total = (list: R[], won = false) => Math.round(list.reduce((a, r) => a + (worth(r, won) ?? 0), 0) * 100) / 100;
    const count = (of: (r: R) => [string, string][]) => { const m = new Map<string, { key: string; label: string; count: number }>(); for (const r of rows) for (const [key, label] of of(r)) { const g = m.get(key) ?? { key, label, count: 0 }; g.count++; m.set(key, g); } return [...m.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)); };
    const performance = (of: (r: R) => [string, string][], limit = 25) => {
      const m = new Map<string, { key: string; label: string; received: number; open: number; submitted: number; won: number; lost: number; value: number }>();
      for (const r of rows) for (const [key, label] of of(r)) {
        const g = m.get(key) ?? { key, label, received: 0, open: 0, submitted: 0, won: 0, lost: 0, value: 0 }; g.received++; g.value += worth(r) ?? 0;
        if (r.stage === "WON") g.won++; else if (r.stage === "LOST") g.lost++; if (["SUBMITTED", "AWAITING_CLIENT", "NEGOTIATION", "WON", "LOST"].includes(r.stage)) g.submitted++; else if (!["CANCELLED", "NO_BID"].includes(r.stage)) g.open++;
        m.set(key, g);
      }
      return [...m.values()].map(({ value, ...g }) => ({ ...g, winRate: winRate(g.won, g.lost), ...(sell ? { value: Math.round(value) } : {}) })).sort((a, b) => b.received - a.received || a.label.localeCompare(b.label)).slice(0, limit);
    };
    const v = Object.fromEntries(keys.map((k, i) => [k, values[i]])) as Record<string, number>;
    const months = Array.from({ length: 12 }, (_, i) => { const x = new Date(`${today.slice(0, 7)}-15T12:00:00Z`); x.setUTCMonth(x.getUTCMonth() - 11 + i); return x.toISOString().slice(0, 7); });
    const sent = every.filter((r) => r.bids[0]?.submittedAt); const byMonth = (list: R[], at: (r: R) => Date | null | undefined) => { const m = new Map<string, R[]>(); for (const r of list) { const d = at(r); if (d) { const k = keyOf(d).slice(0, 7); m.set(k, [...(m.get(k) ?? []), r]); } } return m; };
    const closed = byMonth(every, (r) => r.closedAt), quoted = byMonth(sent, (r) => r.bids[0].submittedAt);
    const grains = (days: string[]) => ({ day: this.series(days, "day", today), week: this.series(days, "week", today), month: this.series(days, "month", today) });
    const received = grains(every.map((r) => keyOf(r.receivedAt))), submitted = grains(sent.map((r) => keyOf(r.bids[0].submittedAt!)));
    const spark = (days: string[]) => this.series(days, "week", today).map((x) => x.count); const ended = (stages: string[]) => every.filter((r) => r.closedAt && stages.includes(r.stage)).map((r) => keyOf(r.closedAt!));
    const at = (stages: string[]) => rows.filter((r) => stages.includes(r.stage)).length; const answered = ["WON", "LOST"], sentStages = ["SUBMITTED", "AWAITING_CLIENT", "NEGOTIATION", ...answered];
    const priced = every.filter((r) => worth(r) !== null); const open = priced.filter((r) => (OPEN_STAGES as string[]).includes(r.stage)); const isWon = (r: R) => WON_STATUSES.includes(r.bids[0]?.status);
    return {
      figures: v, compare: { days: cmp.days, values: Object.fromEntries(timed.map((k, i) => [k, { now: now1[i], before: before1[i] }])) },
      sparks: { received: received.week.map((x) => x.count), submitted: submitted.week.map((x) => x.count), won: spark(ended(["WON"])), lost: spark(ended(["LOST"])), cancelled: spark(ended(["CANCELLED", "NO_BID"])) },
      winRate: winRate(v.won ?? 0, v.lost ?? 0), timezone: conf.timezone,
      statuses: STATUS_GROUPS.map((g) => ({ key: g.key, label: g.label, stages: g.stages, count: at(g.stages) })), received, submitted,
      closures: months.map((m) => { const x = closed.get(m) ?? []; return { month: m, closed: x.length, won: x.filter((r) => r.stage === "WON").length, lost: x.filter((r) => r.stage === "LOST").length }; }),
      /** What became of the bids received in the period. Each step is part of the one before. */
      conversion: [{ key: "received", label: "Received", stages: [] as string[], count: rows.length }, { key: "sent", label: "Sent to the client", stages: sentStages, count: at(sentStages) }, { key: "answered", label: "Decided by the client", stages: answered, count: at(answered) }, { key: "won", label: "Won", stages: ["WON"], count: at(["WON"]) }],
      methodologies: performance((r) => { const m = String((r.spec as { methodology?: string }).methodology ?? "").split(", ").filter(Boolean); return m.length ? [...new Set(m)].map((x): [string, string] => [x, x]) : [["-", "Not set"]]; }, 12),
      categories: count((r) => [[r.bids[0]?.category ?? "-", BID_CATEGORIES[r.bids[0]?.category as keyof typeof BID_CATEGORIES] ?? "Not set"]]),
      countries: count((r) => r.countries.map((c) => [c, countryByCode(c)?.name ?? c])).slice(0, 12), clients: performance((r) => (r.clientId ? [[r.clientId, r.client?.name ?? ""]] : [["-", "Not in the client list"]]), 10),
      executives: performance((r) => [r.assigneeId ? [r.assigneeId, people.get(r.assigneeId) ?? ""] : ["-", "Unassigned"]]), managers: u.level === "member" ? [] : performance((r) => (leads.get(r.workspaceId) ?? []).map((l) => [l.id, l.name])),
      /** Money only for people who may see selling values, in the currency of the organisation. */
      value: !sell ? null : {
        currency: fx.base, missingRates: [...new Set(every.filter((r) => r.bids[0]?.quotedValue && toBase("1", r.bids[0].currency, fx) === null).map((r) => r.bids[0].currency))],
        submitted: total(sent.filter((r) => within(r.bids[0].submittedAt))), won: total(every.filter((r) => isWon(r) && within(r.bids[0].decidedAt)), true), lost: total(every.filter((r) => r.bids[0]?.status === "lost" && within(r.bids[0].decidedAt))), open: total(open),
        months: months.map((m) => ({ month: m, value: total(quoted.get(m) ?? []), count: (quoted.get(m) ?? []).length })),
        top: open.sort((a, b) => worth(b)! - worth(a)!).slice(0, 6).map((r) => ({ id: r.id, bidId: r.bids[0].id, ref: r.ref, title: r.title, client: r.client?.name ?? r.clientCompany, stage: stageLabel(r.stage), value: worth(r)! })),
      },
    };
  }

  /** The bids that matter now, in five groups. Each group is the start of a list the table can show in full. */
  @Get("spotlight")
  async spotlight(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    this.seen(u); const base = { ...(await this.filters(u, query)), sort: undefined, metric: undefined, stage: undefined, tat: undefined, period: "all" } as Filters; const now = Date.now();
    const groups = Object.entries(SPOTLIGHT).filter(([, g]) => !g.metric || METRICS[g.metric].on === "rfq" || can(u, "bids"));
    const found = await Promise.all(groups.map(async ([key, g]) => { const where = await this.q.rfqs(u, base, g.metric); const [total, rows] = await Promise.all([this.prisma.rfq.count({ where }), this.prisma.rfq.findMany({ where, include, orderBy: [...g.order, { id: "asc" }], take: 6 })]); return { key, metric: g.metric ?? null, total, items: await this.present(u, rows) }; }));
    const past = (d: Date | null) => !!d && +d < now; const soon = (d: Date | null) => !!d && +d >= now && +d < now + DAY;
    /** Why a bid needs somebody now, the most pressing reason first. */
    const reason = (x: { dueAt: Date | null; internalDeadline: Date | null; executive: string | null }) => (past(x.dueAt) ? "Client deadline passed" : past(x.internalDeadline) ? "Internal deadline passed" : soon(x.dueAt) ? "Client deadline within a day" : !x.executive ? "Nobody works on it yet" : null);
    return found.map((g) => ({ ...g, items: g.items.map(({ clock: _c, ...x }) => ({ ...x, reason: g.key === "attention" ? reason(x) : null })) }));
  }

  /** What happened lately in the bids a person may open. */
  @Get("activity")
  async activity(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    this.seen(u); const { kind, ...rest } = query; const base = { ...(await this.filters(u, rest)), sort: undefined, metric: undefined, stage: undefined, tat: undefined, period: "all" } as Filters;
    return bidActivity(this.prisma, u, await this.q.rfqs(u, base), ACTIVITY_KINDS.includes(kind as ActivityKind) ? (kind as ActivityKind) : undefined);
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
    const tenantId = u.tenantId as string; const s = await opsSettings(this.prisma, tenantId); const now = new Date(); const sell = can(u, "view_selling");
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
        outcome: r.stage === "WON" ? "Won" : r.stage === "LOST" ? "Lost" : r.stage === "NO_BID" ? "Rejected" : r.stage === "CANCELLED" ? "Cancelled" : null, priority: r.priority, assigneeId: r.assigneeId, internalDeadline: r.internalDeadline, instructions: r.instructions, stageChangedAt: r.stageChangedAt, submissionMethod: bid?.submissions[0]?.method ?? null, lastActivityAt: lastTouch(r),
        ...(sell ? { value: bid?.quotedValue?.toString() ?? null, currency: bid?.currency ?? null } : {}), clock: tat ? clockOf(r) : null, open: !r.submittedAt && !r.closedAt,
      };
    });
  }

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    this.seen(u); const f = await this.filters(u, query); const where = await this.where(u, query);
    if (f.sort && COMPUTED.includes(f.sort) && (f.sort !== "value" || can(u, "view_selling"))) {
      const all = await this.prisma.rfq.findMany({ where, orderBy: [{ receivedAt: "desc" }, { id: "asc" }], select: { id: true, priority: true, updatedAt: true, stageChangedAt: true, bids: { where: { archivedAt: null }, orderBy: { updatedAt: "desc" }, take: 1, select: { updatedAt: true, quotedValue: true, currency: true } } } });
      const fx = f.sort === "value" ? await this.fx.table(u.tenantId as string) : null; const of = (r: (typeof all)[number]) => (f.sort === "priority" ? RANK[r.priority] ?? 1 : f.sort === "activity" ? +lastTouch(r) : r.bids[0]?.quotedValue ? Number(toBase(r.bids[0].quotedValue.toString(), r.bids[0].currency, fx!) ?? NaN) : NaN);
      // Bids without a value stay at the end in both directions.
      const ids = all.map((r) => ({ id: r.id, n: of(r) })).sort((a, b) => (Number.isNaN(a.n) || Number.isNaN(b.n) ? Number(Number.isNaN(a.n)) - Number(Number.isNaN(b.n)) : f.dir === "asc" ? a.n - b.n : b.n - a.n)).slice((f.page - 1) * f.pageSize, f.page * f.pageSize).map((x) => x.id);
      const at = new Map(ids.map((id, i) => [id, i])); const rows = (await this.prisma.rfq.findMany({ where: { id: { in: ids } }, include })).sort((a, b) => at.get(a.id)! - at.get(b.id)!);
      return { total: all.length, page: f.page, pageSize: f.pageSize, items: await this.present(u, rows) };
    }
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
    const items = await this.present(u, rows); const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true } }); const sell = can(u, "view_selling"); const now = new Date();
    await this.audit.log(u, "bid_dashboard.exported", { entityType: "rfq", details: { rows: items.length, format, filters: rest } });
    return sendTable(res, format, `Bid report ${now.toISOString().slice(0, 10)}`, ["Bid ID", "Title", "Client contact", "Client company", "Received", "Study type", "Methodology", "Countries", "Audience", "Sample", "IR", "LOI", "Vendor costings", "Internal costing", "Bid Manager", "Bid Executive", "Status", "Client deadline", ...(sell ? ["Quoted value", "Currency"] : []), "Submitted", "Outcome", "Priority"],
      items.map((x) => [x.ref, x.title, x.contact, x.client, x.receivedAt, x.studyType, x.methodology, x.countries.map((c) => countryByCode(c)?.name ?? c).join(", "), x.audience, x.sample ? Number(x.sample) : "", x.ir ? Number(x.ir) : "", x.loi ? Number(x.loi) : "", x.vendorCosting ? `${x.vendorCosting.quoted} of ${x.vendorCosting.total}` : "Not requested", x.internalCosting, x.managers.join(", "), x.executive ?? "Unassigned", x.stageLabel, x.dueAt ?? "", ...(sell ? [x.value ? Number(x.value) : "", x.value ? x.currency ?? "" : ""] : []), x.submittedAt ?? "", x.outcome ?? "", PRIORITY_LABELS[x.priority] ?? x.priority]), [], { company: t.name, by: u.name });
  }
}
