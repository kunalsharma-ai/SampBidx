import { ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Company, Contact, Prisma } from "@prisma/client";
import {
  actualProfit, dealMoney, estimatedProfit, Exchange, pick360, SETS_360, specsOf, type Ask360, type AskState, type Deal360, type Order360, type PartnerSide, type Span,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { can, mayDo, type AuthUser } from "../common/context";
import { archivedBids, bidWhere } from "../common/scope";
import { FxService } from "../fx/fx";
import { OpsQuery } from "../ops/query";
import { BiFacts } from "../bi/bi.facts";
import { lineTotal } from "../dashboards/vendor-desk.service";
import { seesMoney, seesPartners, } from "../partners/partners.filter";
import { sideTypes } from "../partners/partners.service";

const DONE = ["DELIVERED", "INVOICED", "PAID"], GONE = ["CANCELLED", "DECLINED"], NEGOTIATION = "NEGOTIATION";
const words = (v: unknown): string[] => (typeof v === "string" ? v.split(/\s*,\s*/) : Array.isArray(v) ? v.map(String) : []).map((x) => x.trim()).filter(Boolean);
export type Firm = Company & { contacts: Contact[] };
/** What this person may see and do on the page of one company. The server decides; the page only follows. */
export interface Rights360 {
  work: boolean; money: boolean; margin: boolean; intelligence: boolean; contacts: boolean; terms: boolean; papers: boolean; contracts: boolean; bank: boolean; export: boolean; timeline: boolean;
  edit: boolean; editTerms: boolean; editPapers: boolean; editBank: boolean; archive: boolean;
}
export function rights360(u: AuthUser, s: PartnerSide): Rights360 {
  const c = s === "CLIENT", k = c ? "client" : "vendor", base = c ? "clients" : "vendors";
  return {
    work: c ? can(u, "rfqs") || can(u, "bids") : can(u, "procurement"), money: c ? seesMoney(u, "CLIENT") : can(u, "view_costs") && can(u, "procurement"), margin: c && seesMoney(u, "CLIENT") && can(u, "view_margins"), intelligence: seesPartners(u, s), contacts: c ? can(u, "client_contacts") : true,
    terms: can(u, `${k}_terms`), papers: can(u, `${k}_documents`), contracts: can(u, `${k}_documents`) && can(u, "contracts"), bank: !c && can(u, "vendor_bank"), export: can(u, `${k}_export`), timeline: true,
    edit: mayDo(u, base, "edit"), editTerms: mayDo(u, `${k}_terms`, "edit"), editPapers: mayDo(u, `${k}_documents`, "edit"), editBank: !c && mayDo(u, "vendor_bank", "edit"), archive: mayDo(u, base, "delete"),
  };
}

export interface Facts360 { side: PartnerSide; firm: Firm; rights: Rights360; deals: Deal360[]; asks: Ask360[]; orders: Order360[]; x: Exchange; base: string; tz: string; now: Date; span: Span; before: Span | null; /** True when this person can open every record of the organisation */ whole: boolean }

/** Every record behind the page of one client or vendor, limited to what this person may open. */
@Injectable()
export class Profile360Facts {
  constructor(private prisma: PrismaService, private bi: BiFacts, private q: OpsQuery, private fx: FxService) {}

  tenant(u: AuthUser) { if (!u.tenantId || u.isPlatform) throw new ForbiddenException("Console accounts cannot open client business data"); return u.tenantId; }
  side(s: string): PartnerSide { if (s === "clients") return "CLIENT"; if (s === "vendors") return "VENDOR"; throw new NotFoundException("Not found"); }
  /** The company, if it exists in this organisation and on this side, and the person may open that side. */
  async firm(u: AuthUser, side: PartnerSide, id: string): Promise<Firm> {
    const tenantId = this.tenant(u); if (!can(u, side === "CLIENT" ? "clients" : "vendors")) throw new ForbiddenException(side === "CLIENT" ? "You do not have permission to open clients" : "You do not have permission to open vendors");
    const c = await this.prisma.company.findFirst({ where: { id, tenantId, type: sideTypes(side) }, include: { contacts: { orderBy: [{ isPrimary: "desc" }, { name: "asc" }] } } }); if (!c) throw new NotFoundException(side === "CLIENT" ? "This client was not found" : "This vendor was not found"); return c;
  }

  async load(u: AuthUser, side: PartnerSide, id: string, dates: { period?: string; from?: string; to?: string } = {}): Promise<Facts360> {
    const firm = await this.firm(u, side, id), rights = rights360(u, side), now = new Date(); const table = await this.fx.table(firm.tenantId), x = new Exchange(table, table.base);
    const { span, before, tz } = await this.q.spans(u, { period: (dates.period ?? "all") as never, from: dates.from as never, to: dates.to as never });
    const deals = side === "CLIENT" && rights.work ? await this.deals(u, firm, rights, x) : []; const work = side === "VENDOR" && rights.work ? await this.vendor(u, firm, rights, now) : { asks: [], orders: [] };
    return { side, firm, rights, deals, ...work, x, base: table.base, tz, now, span, before, whole: u.level === "super" };
  }
  pick(f: Facts360, of: "deals", set: string, span?: Span): Deal360[]; pick(f: Facts360, of: "asks", set: string, span?: Span): Ask360[]; pick(f: Facts360, of: "orders", set: string, span?: Span): Order360[];
  pick(f: Facts360, of: "deals" | "asks" | "orders", set: string, span: Span = f.span) { return pick360(f[of] as Deal360[], (SETS_360[of] as Record<string, never>)[set], span, f.now) as never; }

  // ---------------------------------------------------------------- Bids of a client
  private async deals(u: AuthUser, firm: Firm, r: Rights360, x: Exchange): Promise<Deal360[]> {
    const d = await this.bi.load(u, { clientId: firm.id, period: "all" }); const rfqIds = d.bids.flatMap((b) => b.rfqId ?? []), bidIds = d.bids.flatMap((b) => b.bidId ?? []), ids = d.bids.map((b) => b.id);
    const [rfqs, bids, talks, answers, remarks, entries, tracked] = await Promise.all([
      this.prisma.rfq.findMany({ where: { id: { in: rfqIds } }, select: { id: true, spec: true, industry: true, stage: true } }), this.prisma.bid.findMany({ where: { id: { in: bidIds } }, select: { id: true, status: true, revision: true, createdAt: true, industry: true } }),
      this.prisma.rfqStageHistory.findMany({ where: { rfqId: { in: rfqIds }, to: NEGOTIATION }, select: { rfqId: true } }), this.prisma.bidSubmission.findMany({ where: { bidId: { in: bidIds }, respondedAt: { not: null } }, select: { bidId: true, respondedAt: true } }), this.prisma.bidRemark.findMany({ where: { bidId: { in: bidIds }, kind: "CLIENT_FEEDBACK" }, select: { bidId: true, createdAt: true } }),
      r.money ? this.prisma.revenueEntry.findMany({ where: { tenantId: firm.tenantId, dealId: { in: ids }, voidedAt: null, kind: { in: ["INVOICED", "COLLECTED"] } }, orderBy: { day: "asc" } }) : [], this.prisma.projectTracking.findMany({ where: { tenantId: firm.tenantId, bidId: { in: bidIds }, OR: [{ externalId: { not: null } }, { pushStatus: "PUSHED" }] } }),
    ]);
    const rfq = new Map(rfqs.map((v) => [v.id, v])), bid = new Map(bids.map((v) => [v.id, v])), project = new Map(tracked.map((t) => [t.bidId!, t])), talked = new Set(talks.map((t) => t.rfqId)); const reply = new Map<string, Date>();
    for (const [b, at] of [...answers.map((a) => [a.bidId, a.respondedAt!] as const), ...remarks.map((a) => [a.bidId, a.createdAt] as const)]) if (!reply.has(b) || reply.get(b)! > at) reply.set(b, at);
    return d.bids.map((b): Deal360 => {
      const q = b.bidId ? bid.get(b.bidId) : undefined, a = b.rfqId ? rfq.get(b.rfqId) : undefined, p = b.bidId ? project.get(b.bidId) : undefined; const own = entries.filter((e) => e.dealId === b.id); const finished = !!p && ["COMPLETED", "CLOSED"].includes(p.state); const won = b.state === "won";
      const real = r.margin ? actualProfit(b, finished, x) : null, planned = r.margin && !real ? estimatedProfit(b, x) : null; const got = real ?? planned;
      return {
        id: b.id, ref: b.ref, title: b.title, href: b.bidId ? `/bids/${b.bidId}` : b.rfqId ? `/rfqs/${b.rfqId}` : null, bidId: b.bidId, stage: a?.stage ?? (q?.status === "negotiation" ? NEGOTIATION : ""), state: b.state, status: q?.status ?? null, revision: q?.revision ?? 1,
        receivedAt: b.receivedAt, preparedAt: q?.createdAt ?? null, submittedAt: b.submittedAt, repliedAt: b.bidId ? reply.get(b.bidId) ?? null : null, decidedAt: b.decidedAt, closedAt: b.closedAt, deadline: b.tat.deadline, negotiated: (b.rfqId ? talked.has(b.rfqId) : false) || q?.status === "negotiation",
        owner: b.owner, service: b.studyType, projectType: b.projectType, methodologies: b.methodologies, industry: a?.industry ?? q?.industry ?? firm.industry, countries: b.countries, specs: specsOf(a?.spec),
        currency: b.currency, quoted: r.money ? b.quoted : null, awarded: r.money ? b.awarded : null, cost: r.margin ? b.cost : null, costCurrency: b.costCurrency, ledger: own.map((e) => ({ kind: e.kind as "INVOICED" | "COLLECTED", day: e.day, amount: e.amount.toString(), currency: e.currency })),
        ...(r.money && won ? dealMoney(own.map((e) => ({ kind: e.kind, amount: e.amount.toString(), currency: e.currency })), p && p.state !== "CANCELLED" ? { paid: p.paidAmount?.toString() ?? null, outstanding: p.outstandingAmount?.toString() ?? null, currency: p.currency ?? b.currency } : null) : { invoiced: [], collected: [], outstanding: [] }),
        project: p ? { state: p.state, startedAt: p.startDate ?? p.externalCreatedAt ?? p.createdAt, doneAt: finished ? p.actualCompletion ?? p.closedAt ?? p.lastUpdateAt : null } : null, profit: got ? { kind: real ? "actual" : "estimated", revenue: got.revenue, profit: got.profit } : null,
      };
    });
  }

  // ---------------------------------------------------------------- Requests to a vendor and its orders
  private async vendor(u: AuthUser, firm: Firm, r: Rights360, now: Date): Promise<{ asks: Ask360[]; orders: Order360[] }> {
    const tenantId = firm.tenantId; const mine = u.level === "super" ? null : (await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { archivedAt: null }), select: { id: true } })).map((b) => b.id); const away = (await archivedBids(this.prisma, tenantId)).bids;
    const reach: Prisma.StringFilter = mine ? { in: mine } : { notIn: away };
    const [invites, orders] = await Promise.all([
      this.prisma.vendorInvite.findMany({ where: { tenantId, vendorId: firm.id, vendorRfq: { archivedAt: null, status: { not: "DRAFT" }, bidId: reach } }, include: { vendorRfq: true, quotes: { orderBy: { version: "asc" } } }, orderBy: { sentAt: "desc" } }),
      this.prisma.purchaseOrder.findMany({ where: { tenantId, vendorId: firm.id, archivedAt: null, ...(mine ? { bidId: { in: mine } } : { OR: [{ bidId: null }, { bidId: { notIn: away } }] }) }, include: { invoices: true }, orderBy: { issuedAt: "desc" } }),
    ]);
    const [bids, people] = await Promise.all([
      this.prisma.bid.findMany({ where: { tenantId, id: { in: [...new Set([...invites.map((i) => i.vendorRfq.bidId), ...orders.flatMap((o) => o.bidId ?? [])])] } }, select: { id: true, ref: true, title: true, category: true, countries: { select: { country: true } }, rfq: { select: { projectCategory: true, spec: true, countries: true } } } }),
      this.prisma.user.findMany({ where: { tenantId }, select: { id: true, name: true } }),
    ]);
    const bid = new Map(bids.map((b) => [b.id, b])), name = new Map(people.map((p) => [p.id, p.name])); const order = new Map(orders.filter((o) => o.inviteId && !GONE.includes(o.status)).map((o) => [o.inviteId!, o]));
    const kind = (bidId: string | null, own?: string | null) => { const b = bidId ? bid.get(bidId) : undefined; const m = words(own ?? null); return { service: b?.category ?? null, projectType: b?.rfq?.projectCategory ?? null, methodologies: m.length ? m : words((b?.rfq?.spec as { methodology?: unknown } | null)?.methodology), countries: b ? (b.rfq?.countries.length ? b.rfq.countries : b.countries.map((c) => c.country)) : [] }; };
    return {
      asks: invites.map((i): Ask360 => {
        const v = i.vendorRfq, q = i.quotes.at(-1), f = i.quotes[0], b = bid.get(v.bidId), due = i.dueAt ?? v.deadline, o = order.get(i.id); const closed = ["CLOSED", "AWARDED", "CANCELLED"].includes(v.status); const k = kind(v.bidId, v.methodology); const sum = (x: typeof f | undefined) => { const t = x ? lineTotal(x, v.requirements) : null; return t !== null && Number(t) > 0 ? t : null; }; /** Prices for none of the countries asked: no total, not a quotation of zero */ const total = sum(q);
        const state: AskState = i.status === "SELECTED" ? "selected" : i.status === "DECLINED" ? "declined" : q ? (closed ? "not_selected" : "quoted") : closed ? "closed" : due < now ? "overdue" : "waiting";
        return { id: i.id, ref: v.ref, title: v.title, href: `/procurement/${v.id}`, bid: b ? { id: b.id, ref: b.ref } : null, state, sentAt: i.sentAt, dueAt: due, answeredAt: i.respondedAt, quotedAt: f?.createdAt ?? null, versions: i.quotes.length, person: name.has(v.createdById) ? { id: v.createdById, name: name.get(v.createdById)! } : null, ...k, countries: i.countries.length ? i.countries : k.countries,
          currency: q?.currency ?? null, first: r.money ? sum(f) : null, total: r.money ? total : null, approved: r.money && state === "selected" ? total : null, ordered: r.money && o && o.currency === q?.currency ? o.total.toString() : null };
      }),
      orders: orders.map((o): Order360 => {
        const steps = (Array.isArray(o.history) ? o.history : []) as { at?: string; to?: string }[], drops = (Array.isArray(o.deliveries) ? o.deliveries : []) as { at?: string }[]; const day = (v?: string) => { const d = new Date(v ?? ""); return isNaN(+d) ? null : d; }; const to = (l: string[]) => day(steps.find((x) => l.includes(x.to ?? ""))?.at); const b = o.bidId ? bid.get(o.bidId) : undefined;
        return { id: o.id, ref: o.ref, title: b?.title ?? null, href: o.vendorRfqId ? `/procurement/${o.vendorRfqId}` : "/vendors/orders", bid: b ? { id: b.id, ref: b.ref } : null, status: o.status, issuedAt: o.issuedAt, dueAt: o.dueDate, doneAt: DONE.includes(o.status) ? to(DONE) ?? day(drops.at(-1)?.at) ?? o.updatedAt : null, cancelledAt: GONE.includes(o.status) ? to(GONE) ?? o.updatedAt : null,
          ...kind(o.bidId), currency: o.currency, total: r.money ? o.total.toString() : "0", invoices: r.money ? o.invoices.map((i) => ({ id: i.id, number: i.number, status: i.status, amount: i.amount.toString(), currency: i.currency, submittedAt: i.submittedAt, paidAt: i.paidAt, paymentRef: i.paymentRef })) : [] };
      }),
    };
  }
}
