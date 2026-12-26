import { ForbiddenException, Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { biState, BID_DIMS, BID_SETS, Exchange, GRAINS, inSet, LOST_REASONS, OPEN_PROJECT_STATES, PERIOD_LABEL, PERIODS, PROJECT_SETS, REQUEST_SETS, stageFromBids, WON_REASONS, type BiBid, type BiProject, type BiRequest, type BiVendor, type Grain, type Named, type Outcome, type Period, type Span } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { bidWhere } from "../common/scope";
import { teamAdmins, withTeamsBelow } from "../common/organisation";
import { FxService } from "../fx/fx";
import { OpsQuery, parseFilters, type Filters } from "../ops/query";
import { lineTotal } from "../dashboards/vendor-desk.service";

const csv = z.string().max(4000).transform((v) => v.split(",").map((x) => x.trim()).filter(Boolean)).optional();
export const FINANCIAL = ["quoted", "confirmed", "collected", "outstanding"] as const;
/** The filters every page shares. Those of the bid lists keep their names, so a link from a dashboard works here as well. */
const EXTRA = z.object({
  grain: z.enum(GRAINS).optional(), managerId: z.string().uuid().optional(), vendorId: csv, bidRef: z.string().trim().max(60).optional(), projectState: csv, financial: z.enum(FINANCIAL).optional(), currency: z.string().regex(/^[A-Za-z]{3}$/).transform((v) => v.toUpperCase()).optional(),
  weights: z.string().max(200).optional(), least: z.coerce.number().int().min(1).max(100).optional(),
});
export type BiFilters = Filters & z.infer<typeof EXTRA>;
export function biFilters(q: Record<string, unknown>): BiFilters {
  const v = Object.fromEntries(Object.entries(q ?? {}).filter(([, x]) => x !== "" && x !== undefined && x !== null)); const { currency: _c, sort: _s, dir: _d, page: _p, pageSize: _n, metric: _m, stage: _st, ...rest } = v;
  return { ...parseFilters({ period: "this_year", ...rest }), ...parse(EXTRA, v) } as BiFilters;
}
/** Filters that describe a bid. When one is set, projects and vendor requests are limited to those bids as well. */
/** The words on the date button; the reports spell some of them out. */
const NAMES: Record<string, string> = { this_year: "This year", last_year: "Previous year", last_month: "Previous month", last_quarter: "Previous quarter", all: "All time" };
const NARROW: (keyof BiFilters)[] = ["executiveId", "department", "projectCategory", "industry", "country", "clientId", "priority", "source", "methodology", "category", "teamId", "managerId", "vendorId", "bidRef", "tat", "financial", "currency", "q", "status"];
export const narrowed = (f: BiFilters) => NARROW.some((k) => { const v = f[k]; return Array.isArray(v) ? v.length > 0 : !!v; });

const s = (v: Prisma.Decimal | null | undefined) => (v === null || v === undefined ? null : v.toString());
const words = (v: unknown): string[] => (typeof v === "string" ? v.split(/\s*,\s*/) : Array.isArray(v) ? v.map(String) : []).map((x) => x.trim()).filter(Boolean);

/** Everything one page is worked out from, already limited to what this person may open. */
export interface Facts {
  u: AuthUser; f: BiFilters; now: Date; tz: string; span: Span; before: Span | null; label: string; grain?: Grain; x: Exchange; reporting: string;
  see: { sell: boolean; cost: boolean; margin: boolean; vendors: boolean; projects: boolean };
  bids: BiBid[]; requests: BiRequest[]; projects: BiProject[]; vendors: BiVendor[]; orders: { id: string; vendorId: string; bidId: string | null; currency: string; total: string; status: string; issuedAt: Date }[]; currencies: string[];
  bidsIn: (set: string, span?: Span) => BiBid[]; requestsIn: (set: string, span?: Span) => BiRequest[]; projectsIn: (set: string, span?: Span) => BiProject[];
}

@Injectable()
export class BiFacts {
  constructor(private prisma: PrismaService, private q: OpsQuery, private fx: FxService) {}

  private async managers(tenantId: string, teams: (string | null)[]) {
    const by = new Map<string | null, string[]>(); for (const t of new Set(teams)) by.set(t, await teamAdmins(this.prisma, tenantId, t)); return by;
  }
  private async teamsOf(tenantId: string, managerId: string): Promise<string[] | null> {
    const m = await this.prisma.user.findFirst({ where: { id: managerId, tenantId }, select: { workspaceId: true, managedTeamIds: true, manageScope: true, role: true } });
    if (m?.manageScope === "ORG" || m?.role === "SUPER_ADMIN") return null;
    return m ? [...(await withTeamsBelow(this.prisma, tenantId, [...(m.workspaceId ? [m.workspaceId] : []), ...m.managedTeamIds])), "-"] : ["-"];
  }

  async load(u: AuthUser, query: Record<string, unknown>): Promise<Facts> {
    if (!u.tenantId) throw new ForbiddenException("Analytics belong to an organisation");
    const f = biFilters(query); const tenantId = u.tenantId; const now = new Date(); const { span, before, tz } = await this.q.spans(u, f);
    const base: Filters = { ...f, period: "all", from: undefined, to: undefined, sort: undefined, metric: undefined, stage: undefined, currency: undefined, status: undefined };
    if (f.managerId) { const t = await this.teamsOf(tenantId, f.managerId); if (t) base.teamId = f.teamId ? t.filter((x) => f.teamId!.includes(x)) : t; }
    const see = { sell: can(u, "view_selling"), cost: can(u, "view_costs"), margin: can(u, "view_margins") && can(u, "view_selling"), vendors: can(u, "vendors"), projects: can(u, "bi_projects") || can(u, "pm_dashboard") };
    const table = await this.fx.table(tenantId); const x = new Exchange(table, f.currency ?? table.base);
    const bidSelect = { id: true, ref: true, title: true, category: true, status: true, currency: true, ownerId: true, workspaceId: true, quotedValue: true, awardedValue: true, outcome: true, outcomeReason: true, submittedAt: true, decidedAt: true, createdAt: true, updatedAt: true, costSheet: { select: { totalCost: true, currency: true } }, countries: { select: { country: true } } } satisfies Prisma.BidSelect;
    const plain = !f.methodology && !f.tat && !f.priority && !f.source && !f.projectCategory;
    const [rfqs, alone, money, users, teams] = await Promise.all([
      can(u, "rfqs") ? this.prisma.rfq.findMany({ where: await this.q.rfqs(u, base), select: { id: true, ref: true, title: true, clientId: true, clientCompany: true, client: { select: { name: true } }, countries: true, projectCategory: true, spec: true, stage: true, receivedAt: true, submittedAt: true, closedAt: true, assigneeId: true, workspaceId: true, tatResult: true, tatStartedAt: true, tatDeadline: true, tatWarnAt: true, tatEndedAt: true, currency: true, bids: { where: { archivedAt: null }, select: bidSelect } } }) : [],
      // Very old bids exist without a request record. They count once, like every other bid.
      can(u, "bids") && plain ? this.prisma.bid.findMany({ where: { AND: [await this.q.bids(u, base), { rfqId: null }, ...(base.category?.length ? [{ category: { in: base.category } }] : []), ...(base.teamId?.length ? [{ workspaceId: { in: base.teamId } }] : [])] }, select: { ...bidSelect, clientId: true, client: { select: { name: true } } } }) : [],
      this.prisma.$queryRaw<{ id: string; total: string | null; tax: string | null; cost: string | null }[]>`SELECT id, "pricingResult"->>'grandTotal' AS total, "pricingResult"->>'taxTotal' AS tax, "pricingResult"->'internal'->>'totalCost' AS cost FROM "Bid" WHERE "tenantId" = ${tenantId} AND "archivedAt" IS NULL AND "pricingResult" IS NOT NULL`,
      this.prisma.user.findMany({ where: { tenantId }, select: { id: true, name: true } }), this.prisma.workspace.findMany({ where: { tenantId }, select: { id: true, name: true } }),
    ]);
    const priced = new Map(money.map((m) => [m.id, m])); const user = new Map(users.map((x) => [x.id, x.name])), team = new Map(teams.map((x) => [x.id, x.name])); const named = (m: Map<string, string>, id: string | null | undefined): Named | null => (id && m.has(id) ? { id, name: m.get(id)! } : null);
    type Quote = Prisma.BidGetPayload<{ select: typeof bidSelect }>;
    /** Several quotations for one request: the won one speaks for the bid, then the last one sent, then the newest. */
    const main = (l: Quote[]) => [...l].sort((a, b) => Number(!!biWon(b.status)) - Number(!!biWon(a.status)) || +(b.submittedAt ?? 0) - +(a.submittedAt ?? 0) || +b.updatedAt - +a.updatedAt)[0] as Quote | undefined;
    const one = (id: string, q: Quote | undefined, r: { rfqId: string | null; ref: string; title: string; client: Named; countries: string[]; methodologies: string[]; projectType: string | null; ownerId: string | null; teamId: string | null; stage: string; receivedAt: Date; submittedAt: Date | null; closedAt: Date | null; currency: string | null; tat: BiBid["tat"] }): BiBid => {
      const p = q ? priced.get(q.id) : undefined, total = Number(p?.total ?? 0), won = q ? biWon(q.status) : false; const quoted = s(q?.quotedValue) ?? (q?.submittedAt ? p?.total ?? null : null); const o = q?.outcome as Outcome | null; const list: Record<string, string> = won ? WON_REASONS : LOST_REASONS;
      const sheet = q?.costSheet?.totalCost ? q.costSheet : null; const state = biState(r.stage);
      return {
        id, rfqId: r.rfqId, bidId: q?.id ?? null, ref: r.ref, title: r.title, client: r.client, countries: r.countries, methodologies: r.methodologies, studyType: q?.category ?? null, projectType: r.projectType, owner: named(user, r.ownerId), team: named(team, r.teamId), managers: [], state,
        receivedAt: r.receivedAt, submittedAt: r.submittedAt ?? q?.submittedAt ?? null, decidedAt: ["won", "lost"].includes(state) ? q?.decidedAt ?? r.closedAt : null, closedAt: r.closedAt, currency: q?.currency ?? r.currency ?? table.base, quoted, awarded: won ? s(q?.awardedValue) ?? quoted : null,
        netShare: total > 0 ? Math.max(0, Math.min(1, (total - Number(p?.tax ?? 0)) / total)) : 1, cost: sheet ? s(sheet.totalCost) : p?.cost ?? null, costCurrency: sheet?.currency ?? q?.currency ?? table.base, costSource: sheet ? "Cost sheet" : p?.cost ? "Quotation" : null, orders: [], bills: [], tat: r.tat,
        reason: ["won", "lost"].includes(state) && o && (o.primary || o.notDisclosed) ? { key: o.primary === "custom" ? `custom:${o.custom}` : o.primary ?? "undisclosed", label: o.primary === "custom" ? o.custom ?? "Other" : o.primary ? list[o.primary] ?? o.primary : "Reason not disclosed", also: (o.secondary ?? []).map((k) => list[k] ?? k), competitor: o.competitor?.trim() || null } : ["won", "lost"].includes(state) && q?.outcomeReason ? { key: `custom:${q.outcomeReason}`, label: q.outcomeReason, also: [], competitor: null } : null,
      };
    };
    let bids = rfqs.map((r) => { const q = main(r.bids); return one(r.id, q, { rfqId: r.id, ref: r.ref, title: r.title, client: { id: r.clientId ?? `name:${r.clientCompany ?? ""}`, name: r.client?.name ?? r.clientCompany ?? "Not set" }, countries: r.countries.length ? r.countries : q?.countries.map((c) => c.country) ?? [], methodologies: words((r.spec as { methodology?: unknown }).methodology), projectType: r.projectCategory, ownerId: r.assigneeId ?? q?.ownerId ?? null, teamId: r.workspaceId ?? q?.workspaceId ?? null, stage: r.stage, receivedAt: r.receivedAt, submittedAt: r.submittedAt, closedAt: r.closedAt, currency: r.currency, tat: { result: r.tatResult, startedAt: r.tatStartedAt, deadline: r.tatDeadline, warnAt: r.tatWarnAt, endedAt: r.tatEndedAt } }); });
    const idle = { result: null, startedAt: null, deadline: null, warnAt: null, endedAt: null };
    bids.push(...alone.map((b) => one(b.id, b, { rfqId: null, ref: b.ref, title: b.title, client: { id: b.clientId, name: b.client.name }, countries: b.countries.map((c) => c.country), methodologies: [], projectType: null, ownerId: b.ownerId, teamId: b.workspaceId, stage: stageFromBids("REGISTERED", [b.status]) ?? "REGISTERED", receivedAt: b.createdAt, submittedAt: b.submittedAt, closedAt: b.decidedAt, currency: b.currency, tat: idle })));
    const leads = await this.managers(tenantId, bids.map((b) => b.team?.id ?? null)); for (const b of bids) b.managers = (leads.get(b.team?.id ?? null) ?? []).map((id) => named(user, id)).filter(Boolean) as Named[];

    const everything = u.level === "super"; const quoteIds = () => new Set(bids.map((b) => b.bidId).filter(Boolean) as string[]); const ofQuote = new Map(rfqs.flatMap((r) => r.bids.map((q) => [q.id, r.id] as const)).concat(alone.map((b) => [b.id, b.id] as const)));
    const [orders, invites, vendors, tracked, readable] = await Promise.all([
      this.prisma.purchaseOrder.findMany({ where: { tenantId, status: { notIn: ["CANCELLED", "DECLINED"] } }, select: { id: true, vendorId: true, bidId: true, currency: true, total: true, status: true, issuedAt: true, invoices: { where: { status: { not: "REJECTED" } }, select: { amount: true, currency: true } } } }),
      see.vendors ? this.prisma.vendorInvite.findMany({ where: { tenantId, vendorRfq: { status: { not: "DRAFT" } } }, select: { id: true, vendorId: true, countries: true, status: true, sentAt: true, respondedAt: true, dueAt: true, vendorRfq: { select: { bidId: true, ref: true, requirements: true, methodology: true, deadline: true, createdById: true, status: true } }, quotes: { orderBy: { version: "desc" }, take: 1, select: { currency: true, lines: true, totalCost: true, additionalCharges: true, taxes: true, createdAt: true } } } }) : [],
      see.vendors ? this.prisma.company.findMany({ where: { tenantId, type: { in: ["VENDOR", "BOTH"] }, archivedAt: null }, select: { id: true, name: true, code: true, vendorStatus: true, vendorPriority: true, qualityScore: true, country: true } }) : [],
      see.projects ? this.prisma.projectTracking.findMany({ where: { tenantId, OR: [{ externalId: { not: null } }, { pushStatus: "PUSHED" }] } }) : [],
      see.projects && !everything && !can(u, "pm_dashboard", "full") ? this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u), select: { id: true } }).then((l) => new Set(l.map((b) => b.id))) : null,
    ]);
    const byId = new Map(bids.map((b) => [b.id, b])); const bidOf = (quoteId: string | null) => (quoteId ? byId.get(ofQuote.get(quoteId) ?? "") : undefined);
    for (const o of orders) { const b = bidOf(o.bidId); if (!b) continue; b.orders.push({ currency: o.currency, amount: s(o.total)! }); for (const i of o.invoices) b.bills.push({ currency: i.currency, amount: s(i.amount)! }); }

    // Filters on things that hang on a bid
    const trackOf = new Map(tracked.filter((t) => t.bidId).map((t) => [ofQuote.get(t.bidId!) ?? "", t]));
    if (f.vendorId?.length) { const hit = new Set([...invites.filter((i) => f.vendorId!.includes(i.vendorId)).map((i) => ofQuote.get(i.vendorRfq.bidId)), ...orders.filter((o) => f.vendorId!.includes(o.vendorId)).map((o) => ofQuote.get(o.bidId ?? ""))]); bids = bids.filter((b) => hit.has(b.id)); }
    if (f.bidRef) { const l = f.bidRef.toLowerCase(); bids = bids.filter((b) => b.ref.toLowerCase().includes(l)); }
    if (f.projectState?.length) bids = bids.filter((b) => f.projectState!.includes(trackOf.get(b.id)?.state ?? "-"));
    if (f.financial && see.sell) bids = bids.filter((b) => { const t = trackOf.get(b.id); return f.financial === "quoted" ? !!b.quoted && !!b.submittedAt : f.financial === "confirmed" ? b.state === "won" : f.financial === "collected" ? Number(t?.paidAmount ?? 0) > 0 : Number(t?.outstandingAmount ?? 0) > 0; });
    const currencies = [...new Set(bids.map((b) => b.currency))].sort(); if (f.currency) bids = bids.filter((b) => b.currency === f.currency);
    const kept = new Set(bids.map((b) => b.id)), tight = narrowed(f) || !!f.projectState?.length; const mine = (quoteId: string | null) => { const id = quoteId ? ofQuote.get(quoteId) : undefined; return id ? kept.has(id) : everything && !tight; };
    const vendor = new Map(vendors.map((v) => [v.id, v])); const person = new Map(users.map((x) => [x.id, x.name]));
    const requests: BiRequest[] = invites.filter((i) => mine(i.vendorRfq.bidId) && (!f.vendorId?.length || f.vendorId.includes(i.vendorId))).map((i) => {
      const q = i.quotes[0]; const need = (Array.isArray(i.vendorRfq.requirements) ? i.vendorRfq.requirements : []) as { country: string; sampleSize?: number }[]; const b = bidOf(i.vendorRfq.bidId); const v = vendor.get(i.vendorId);
      return { id: i.id, vendor: { id: i.vendorId, name: v?.name ?? "Archived vendor" }, priority: v?.vendorPriority ?? null, bidId: b?.id ?? "", bidRef: b?.ref ?? "", ref: i.vendorRfq.ref, person: named(person, i.vendorRfq.createdById), countries: i.countries.length ? i.countries : need.map((n) => n.country), methodology: i.vendorRfq.methodology ?? (b?.methodologies.join(", ") || null), sentAt: i.sentAt, answeredAt: i.respondedAt, dueAt: i.dueAt ?? i.vendorRfq.deadline, status: i.status,
        quoted: !!q, declined: i.status === "DECLINED", closed: ["CLOSED", "AWARDED", "CANCELLED"].includes(i.vendorRfq.status), currency: q?.currency ?? null, total: q ? lineTotal(q, i.vendorRfq.requirements) : null, quotedAt: q?.createdAt ?? null, lines: ((q?.lines ?? []) as { country: string; cpi?: string | number | null; feasible?: number | null }[]).map((l) => ({ country: l.country, cpi: l.cpi === null || l.cpi === undefined || l.cpi === "" ? null : String(l.cpi), feasible: l.feasible ?? null, asked: Number(need.find((n) => n.country === l.country)?.sampleSize ?? 0) })) };
    });
    const projects: BiProject[] = tracked.filter((t) => { const id = t.bidId ? ofQuote.get(t.bidId) : undefined; if (tight) return !!id && kept.has(id); return !readable || (!!t.bidId && readable.has(t.bidId)); }).filter((t) => !f.projectState?.length || f.projectState.includes(t.state)).map((t) => { const b = bidOf(t.bidId); return {
      id: t.id, ref: t.externalRef ?? t.externalId ?? "", name: t.name, client: b?.client.name ?? t.clientName, manager: t.projectManager, bidId: b?.id ?? null, bidRef: b?.ref ?? t.bidRef, state: t.state, status: t.projectStatus, createdAt: t.externalCreatedAt ?? t.createdAt, startDate: t.startDate, expectedCompletion: t.expectedCompletion,
      doneAt: (OPEN_PROJECT_STATES as string[]).includes(t.state) || t.state === "CANCELLED" ? null : t.actualCompletion ?? t.closedAt, closedAt: t.closedAt, progress: t.progress, currency: t.currency ?? b?.currency ?? null, value: s(t.totalValue), paid: s(t.paidAmount), outstanding: s(t.outstandingAmount),
    }; });
    const pick = <T>(rows: T[], sets: Record<string, Parameters<typeof inSet<T>>[0]>) => (set: string, sp: Span = span) => rows.filter(inSet(sets[set], sp, now));
    return {
      u, f, now, tz, span, before, label: f.period === "custom" ? `${f.from?.slice(0, 10) ?? "start"} to ${f.to?.slice(0, 10) ?? "today"}` : NAMES[f.period ?? ""] ?? NAMES[f.period] ?? PERIOD_LABEL[(PERIODS as readonly string[]).includes(f.period) ? (f.period as Period) : "all"], grain: f.grain, x, reporting: table.base, see, bids, requests, projects,
      vendors: vendors.filter((v) => !f.vendorId?.length || f.vendorId.includes(v.id)).map((v) => ({ id: v.id, name: v.name, code: v.code, status: v.vendorStatus, priority: v.vendorPriority, quality: v.qualityScore, country: v.country })), orders: orders.filter((o) => mine(o.bidId) && (!f.vendorId?.length || f.vendorId.includes(o.vendorId))).map((o) => ({ ...o, total: s(o.total)! })), currencies,
      bidsIn: pick(bids, BID_SETS), requestsIn: pick(requests, REQUEST_SETS), projectsIn: pick(projects, PROJECT_SETS),
    };
  }
}
const biWon = (status: string) => ["won", "partially_won", "converted_to_project"].includes(status);
export const bidDim = (k: string | undefined) => (k ? BID_DIMS[k] : undefined);
