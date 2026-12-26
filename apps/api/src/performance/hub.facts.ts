import { ForbiddenException, Injectable } from "@nestjs/common";
import { dayBefore, localDay, localToday, Performance, RateBook, resolvePeriod, type AccessLevel, type CreditSpan, type Deal, type DaySpan, type LedgerItem, type PerfOwner, type Period, type CreditShare } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { can, type AuthUser } from "../common/context";
import { rfqWhere, workspaceScope } from "../common/scope";
import { parse, z } from "../common/zod";
import { tatConfig } from "../dashboards/clock";
import { BiFacts } from "../bi/bi.facts";
import { hubSettings, type HubSettings } from "./settings";

export const HUB_PERIODS = ["today", "this_week", "this_month", "last_month", "this_quarter", "last_quarter", "financial_year", "last_financial_year", "all", "custom"] as const;
const list = z.string().max(4000).transform((v) => v.split(",").map((x) => x.trim()).filter(Boolean)).optional(); const day = z.string().regex(/^\d{4}-\d\d-\d\d$/);
const FILTERS = z.object({ period: z.enum(HUB_PERIODS).default("financial_year"), from: day.optional(), to: day.optional(), ownerId: list, clientId: list, category: list, industry: list, state: list, teamId: list, executiveId: list });
export type HubFilters = z.infer<typeof FILTERS>;
export const hubFilters = (q: Record<string, unknown>): HubFilters => { const f = parse(FILTERS, Object.fromEntries(Object.entries(q ?? {}).filter(([, v]) => v !== "" && v !== undefined && v !== null))); if (f.period === "custom" && f.from && f.to && f.from > f.to) [f.from, f.to] = [f.to, f.from]; return f; };
export const PERIOD_NAMES: Record<(typeof HUB_PERIODS)[number], string> = { today: "Today", this_week: "This week", this_month: "This month", last_month: "Previous month", this_quarter: "This quarter", last_quarter: "Previous quarter", financial_year: "This financial year", last_financial_year: "Previous financial year", all: "All time", custom: "Custom dates" };

export interface HubDeal extends Deal { executive: { id: string; name: string } | null; bidId: string | null; rfqId: string | null; createdById: string | null; estimate: string | null; expected: string | null }
export interface OwnerInfo extends PerfOwner { userId: string | null; photoUrl: string | null; designation: string | null }
export interface Hub {
  u: AuthUser; tenantId: string; tz: string; today: string; fy: number; base: string; settings: HubSettings; f: HubFilters; span: DaySpan; before: DaySpan | null; label: string;
  owners: OwnerInfo[]; owner: Map<string, OwnerInfo>; me: OwnerInfo | null; deals: HubDeal[]; deal: Map<string, HubDeal>;
  /** Everything, for ranks, targets and commissions. Never give its amounts to somebody without looking at `see` */ all: Performance;
  /** Only what this person may see, with the filters of the page */ mine: Performance;
  /** Owners whose figures this person may see */ people: OwnerInfo[];
  see: { company: boolean; people: boolean; portfolio: boolean; earnings: boolean; money: boolean }; maySee: (ownerId: string) => boolean;
}

/** A super-user copy of the person, only used to read the bids the ranks are worked out from. */
const wide = (u: AuthUser): AuthUser => ({ ...u, level: "super", access: { ...u.access, ...Object.fromEntries((["rfqs", "bids", "view_selling"] as const).map((k) => [k, { key: k, level: "view" as AccessLevel, state: "active" as const }])), vendors: { key: "vendors", level: "none", state: "hidden" }, bi_projects: { key: "bi_projects", level: "none", state: "hidden" }, pm_dashboard: { key: "pm_dashboard", level: "none", state: "hidden" } } });

@Injectable()
export class HubFacts {
  constructor(private prisma: PrismaService, private bi: BiFacts) {}

  span(f: Pick<HubFilters, "period" | "from" | "to">, today: string, fy: number) {
    const p = resolvePeriod(f.period as Period, localToday(new Date(`${today}T12:00:00Z`), "UTC"), fy, { from: f.from ?? null, to: f.to ?? null }); const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null); const s = (x: { from: Date | null; to: Date | null }): DaySpan => ({ from: iso(x.from), to: x.to ? dayBefore(iso(x.to)!) : null });
    return { span: s(p), before: p.previous ? s(p.previous) : null };
  }

  async load(u: AuthUser, query: Record<string, unknown> = {}): Promise<Hub> {
    if (!u.tenantId) throw new ForbiddenException("The hub belongs to an organisation");
    const tenantId = u.tenantId, f = hubFilters(query), money = can(u, "view_selling");
    const [tenant, facts, extra, single, ledger, credits, owners, tat] = await Promise.all([
      this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } }), this.bi.load(wide(u), { period: "all" }),
      this.prisma.rfq.findMany({ where: { tenantId }, select: { id: true, industry: true, budget: true, currency: true, estimatedValue: true, expectedRevenue: true, duplicateOf: true, createdById: true } }),
      this.prisma.bid.findMany({ where: { tenantId, rfqId: null }, select: { id: true, industry: true } }),
      this.prisma.revenueEntry.findMany({ where: { tenantId, voidedAt: null }, orderBy: [{ day: "asc" }, { createdAt: "asc" }] }), this.prisma.ownershipChange.findMany({ where: { tenantId, entityType: "DEAL" }, orderBy: { at: "asc" } }),
      this.prisma.relationshipOwner.findMany({ where: { tenantId }, orderBy: { name: "asc" } }), tatConfig(this.prisma, tenantId),
    ]);
    const settings = hubSettings(tenant.settings), fy = Number((tenant.settings as { financialYearStart?: number }).financialYearStart ?? 4) || 4, tz = tat.timezone, today = localDay(new Date(), tz), base = facts.reporting; const at = (d: Date | null) => (d ? localDay(d, tz) : null);
    const more = new Map(extra.map((e) => [e.id, e])), old = new Map(single.map((e) => [e.id, e])); const spans = new Map<string, CreditSpan[]>(); for (const c of credits) /* A correction from the beginning replaces everything before it, so nobody keeps sight of a bid that was theirs by mistake */ spans.set(c.entityId, [...(c.from ? spans.get(c.entityId) ?? [] : []), { from: c.from ? c.from.toISOString().slice(0, 10) : null, shares: c.shares as unknown as CreditShare[] }]);
    const rates = await this.prisma.exchangeRate.findMany({ where: { tenantId, base }, orderBy: [{ effectiveDate: "desc" }, { createdAt: "desc" }] });
    const deals = facts.bids.map((b): HubDeal => {
      const e = more.get(b.id); const own = e?.estimatedValue ?? e?.budget ?? null; const other = e?.currency && e.currency !== b.currency ? e.currency : null;
      // The estimate has the currency of the request. A quotation in another currency replaces it anyway.
      const currency = !Number(b.quoted ?? 0) && other ? other : b.currency;
      return { id: b.id, rfqId: b.rfqId, bidId: b.bidId, ref: b.ref, title: b.title, client: b.client, category: b.studyType, industries: (e?.industry ?? old.get(b.id)?.industry ?? "").split(/\s*,\s*/).filter(Boolean), teamId: b.team?.id ?? null, state: b.state, received: at(b.receivedAt)!, submitted: at(b.submittedAt), decided: at(b.decidedAt), currency, estimated: own?.toString() ?? null, quoted: b.quoted, awarded: b.awarded, netShare: b.netShare, credits: spans.get(b.id) ?? [], duplicate: !!e?.duplicateOf && (settings.duplicates === "NEVER" || ["new", "assignment"].includes(b.state)), executive: b.owner, createdById: e?.createdById ?? null, estimate: own?.toString() ?? null, expected: e?.expectedRevenue?.toString() ?? null };
    });
    const items: LedgerItem[] = ledger.map((l) => ({ id: l.id, dealId: l.dealId, kind: l.kind as LedgerItem["kind"], day: l.day.toISOString().slice(0, 10), amount: l.amount.toString(), tax: l.tax.toString(), currency: l.currency, reference: l.reference, source: l.source }));
    const info = owners.map((o): OwnerInfo => ({ id: o.id, name: o.name, active: o.active, teamIds: o.teamIds, userId: o.userId, photoUrl: o.photoUrl, designation: o.designation })); const me = info.find((o) => o.userId === u.id) ?? null;
    const book = () => new RateBook(base, rates.map((r) => ({ currency: r.currency, rate: r.rate.toString(), day: r.effectiveDate.toISOString().slice(0, 10), source: r.source })), settings.fxPolicy, today);
    const input = { ledger: items, owners: info, confirmedBasis: settings.confirmedBasis, excluded: settings.excludedCategories }; const all = new Performance({ ...input, deals, rates: book() });

    const see = { people: can(u, "rp_people"), company: can(u, "rp_people") && can(u, "rp_company"), portfolio: can(u, "rp_people") && can(u, "rp_portfolio"), earnings: can(u, "rp_people") && can(u, "rp_money"), money };
    const mineToo = (d: Deal) => !!me && d.credits.some((c) => c.shares.some((s) => s.ownerId === me.id)); let visible: (d: HubDeal) => boolean = () => true, people = info;
    if (!see.company) {
      if (!see.people) { visible = mineToo; people = me ? [me] : []; }
      else {
        const open = new Set((await this.prisma.rfq.findMany({ where: await rfqWhere(this.prisma, u), select: { id: true } })).map((r) => r.id)); const teams = await workspaceScope(this.prisma, u); visible = (d) => open.has(d.id) || mineToo(d) || (!d.rfqId && (teams === null || (!!d.teamId && teams.includes(d.teamId))));
        const named = new Set(deals.filter(visible).flatMap((d) => d.credits.flatMap((c) => c.shares.map((s) => s.ownerId)))); people = info.filter((o) => o.id === me?.id || named.has(o.id) || (teams !== null && o.teamIds.some((t) => teams.includes(t))));
      }
    }
    const { span, before } = this.span(f, today, fy); const has = (l: string[] | undefined, v: string | null | undefined) => !l?.length || (!!v && l.includes(v));
    const picked = (d: HubDeal) => visible(d) && has(f.clientId, d.client.id) && has(f.category, d.category) && has(f.state, d.state) && has(f.teamId, d.teamId) && has(f.executiveId, d.executive?.id) && (!f.industry?.length || d.industries.some((i) => f.industry!.includes(i)));
    const mine = new Performance({ ...input, deals, rates: book(), only: (d) => picked(d as HubDeal) }); const may = new Set(people.map((o) => o.id));
    return { u, tenantId, tz, today, fy, base, settings, f, span, before, label: f.period === "custom" ? `${f.from ?? "start"} to ${f.to ?? "today"}` : PERIOD_NAMES[f.period], owners: info, owner: new Map(info.map((o) => [o.id, o])), me, deals, deal: new Map(deals.map((d) => [d.id, d])), all, mine, people, see, maySee: (id) => may.has(id) };
  }
}
