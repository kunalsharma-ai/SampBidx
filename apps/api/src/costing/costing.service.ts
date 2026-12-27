import { Injectable } from "@nestjs/common";
import { createHash } from "crypto";
import Decimal from "decimal.js";
import {
  calculateCosting, cardRuleProblems, compareScenarios, costingExceptions, countryByCode, DEFAULT_COST_LIMITS, emptyPlan, formatLineLabel, fxConvert, isPassed, priceQuery, PricingError, quoteFigures, rankCards, sanitizeForVendors, specParts,
  type CardReason, type CostCalc, type CostingInput, type CostLimits, type CostMethod, type CostPlan, type CostRow, type PricingMode, type QuoteItem, type SpecPart,
} from "@sampbidx/core";
import type { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { FxService } from "../fx/fx";
import { opsSettings } from "../ops/settings";
import { RateCardService, type ActiveCard } from "../ratecards/ratecards.service";
import { factsOf, SegmentRatesService } from "../ratecards/segment-rates.service";

export type CostingBid = Prisma.BidGetPayload<{ include: { countries: true } }>;
export interface PartCards { key: string; label: string; quantity: number | null; card: string | null; byHand: boolean; missing: string[]; cards: { id: string; name: string; version: number; scope: string; basis: string; fits: boolean; hasRate: boolean; reasons: CardReason[] }[] }
export interface Problem { key: string | null; label: string; code: "NO_CARD" | "MISSING" | "NO_RATE" | "CHOSEN_CARD" | "NO_EXCHANGE_RATE" | "NO_QUANTITY" | "NO_QUOTE" | "QUOTE_GONE" | "NOTHING"; text: string }
export interface Built { plan: CostPlan; input: CostingInput | null; calc: CostCalc | null; problems: Problem[]; parts: PartCards[]; notices: string[]; exceptions: string[]; scenarios: ReturnType<typeof compareScenarios>; basis: string }

/** What a rate card may ask for, in the words of the bid form. */
const ASKS: Record<string, string> = { audience: "Target audience", band: "Duration", ir: "IR", qty: "Quantity", unit: "Unit", sub: "Sub-services" };
const sameJson = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
export const partsOf = (bid: CostingBid): SpecPart[] => [...bid.countries].sort((a, b) => a.country.localeCompare(b.country)).flatMap((c) => specParts(c.country, c.values as Record<string, unknown>, bid.category)).filter((p) => !isPassed(p.values.feasibility));
/** Fingerprint of everything a price depends on: when it changes, the costing has to be looked at again. */
export const basisOf = (bid: CostingBid) => createHash("sha256").update(JSON.stringify([bid.currency, bid.clientId, partsOf(bid).map((p) => priceQuery(p))])).digest("hex").slice(0, 24);
export const partLabel = (p: SpecPart) => { const name = countryByCode(p.country)?.name ?? p.country; const q = priceQuery(p); return (q.segment || q.service || p.values.groupName ? formatLineLabel(name, p.values, p.part) : name).slice(0, 200); };

/** Works out what a bid costs, from the rate cards or from the vendors' quotations. Reads only: nothing is saved here. */
@Injectable()
export class CostingService {
  constructor(private prisma: PrismaService, private fx: FxService, private cards: RateCardService, private seg: SegmentRatesService) {}

  async limits(tenantId: string): Promise<CostLimits & { minMargin: number; maxDiscount: number; mode: PricingMode }> {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } }); const s = t.settings as { minMarginPercent?: number; maxDiscountPercent?: number; pricingMode?: PricingMode };
    return { ...DEFAULT_COST_LIMITS, ...(await opsSettings(this.prisma, tenantId)).costing, minMargin: s.minMarginPercent ?? 15, maxDiscount: s.maxDiscountPercent ?? 20, mode: s.pricingMode ?? "hybrid" };
  }
  plan(method: CostMethod, stored: unknown): CostPlan { return { ...emptyPlan(method), ...((stored as Record<string, Partial<CostPlan>> | null)?.[method] ?? {}) }; }

  async build(bid: CostingBid, method: CostMethod, plan: CostPlan): Promise<Built> {
    const limits = await this.limits(bid.tenantId); const basis = basisOf(bid);
    const got = method === "MANUAL" ? await this.fromCards(bid, plan, limits) : await this.fromQuotes(bid, plan);
    const input: CostingInput | null = got.rows.length ? { currency: bid.currency, plan: { ...plan, adjustments: plan.adjustments.filter((a) => got.rows.some((r) => r.key === a.key && !(r.source.type === "HAND" && a.field === "rate"))) }, rows: got.rows, cards: got.cards, quotes: got.quotes, projectLabel: bid.title } : null;
    const problems = [...got.problems]; let calc: CostCalc | null = null;
    if (!input && !problems.length) problems.push({ key: null, label: bid.title, code: "NOTHING", text: "Add at least one country with its sample first" });
    try { if (input) calc = calculateCosting(input); } catch (e) { if (!(e instanceof PricingError)) throw e; problems.push({ key: null, label: bid.title, code: "NOTHING", text: e.message }); }
    const exceptions = calc ? [...costingExceptions(calc, limits, limits.minMargin), ...(limits.approveChanges || limits.maxRateChange !== null ? got.rows.flatMap((r) => (r.source.type === "HAND" ? [`${r.label}: no rate card has this rate. ${r.rate} was entered by hand. ${r.source.note}`] : [])) : [])] : [];
    return { plan, input, calc, problems, parts: got.parts, notices: got.notices, exceptions, scenarios: calc && input ? compareScenarios({ ...input, plan: { ...input.plan, scenarios: plan.scenarios } as CostPlan }) : [], basis };
  }

  // ---------------------------------------------------------------- Rate cards
  private async fromCards(bid: CostingBid, plan: CostPlan, limits: CostLimits & { mode: PricingMode }) {
    const [cards, facts, table] = await Promise.all([this.cards.clientCards(bid.tenantId, bid.clientId, bid.id, { costs: true }), this.seg.facts(bid.tenantId, bid.clientId, bid.id), this.fx.table(bid.tenantId)]);
    const rows: CostRow[] = [], problems: Problem[] = [], parts: PartCards[] = []; const used = new Map<string, ActiveCard>();
    for (const p of partsOf(bid)) {
      const q = { ...priceQuery(p), ...(bid.category === "other" ? { component: "other" } : {}), facts: { ...facts, methodology: String(p.values.methodology ?? "") || null } }; const label = partLabel(p); const known = factsOf(q);
      const ranked = rankCards(cards, known, limits.cardOrder).map((r) => { const f = r.fits ? this.seg.find([r.card], q, limits.mode) : null; return { ...r, hit: f && "rate" in f ? f : null, asks: f && "missing" in f ? f.missing.map((k) => ASKS[k] ?? k) : [] }; });
      const wish = plan.cards[p.key] ?? plan.cards["*"] ?? null; const wished = wish ? ranked.find((r) => r.card.id === wish) : undefined; const best = wish ? wished : ranked.find((r) => r.hit);
      const hand = plan.adjustments.find((a) => a.key === p.key && a.field === "rate");
      parts.push({ key: p.key, label, quantity: q.qty, card: best?.hit ? best.card.id : null, byHand: !best?.hit && !!hand, missing: [...new Set(ranked.flatMap((r) => [...r.missing, ...r.asks]))], cards: ranked.map((r) => ({ id: r.card.id, name: r.card.name, version: r.card.version, scope: r.card.scope, basis: r.card.basis, fits: r.fits, hasRate: !!r.hit, reasons: r.reasons })) });
      const row = { key: p.key, label, country: p.country, ...(p.group ? { group: p.group } : {}), component: (bid.category === "other" ? "other" : q.component) as CostRow["component"], service: q.service, methodology: q.facts.methodology, loi: q.loi, ir: q.ir, quantity: String(q.qty ?? 0) };
      if (!q.qty && !plan.adjustments.some((a) => a.key === p.key && a.field === "quantity")) problems.push({ key: p.key, label, code: "NO_QUANTITY", text: `${label}: the quantity is missing` });
      if (best?.hit) {
        const c = best.card; const one = c.currency === bid.currency ? "1" : fxConvert("1", c.currency, bid.currency, table); const rate = c.currency === bid.currency ? best.hit.rate : fxConvert(best.hit.rate, c.currency, bid.currency, table);
        if (rate === null || one === null) { problems.push({ key: p.key, label, code: "NO_EXCHANGE_RATE", text: `${label}: there is no exchange rate from ${c.currency} to ${bid.currency}` }); continue; }
        used.set(c.id, c); rows.push({ ...row, rate: new Decimal(rate).toDecimalPlaces(6).toString(), source: { type: "CARD", cardId: c.id, card: c.name, version: c.version, basis: c.basis, rule: best.hit.explanation, estimated: best.hit.estimated, currency: c.currency, rate: new Decimal(best.hit.rate).toString(), fx: one } });
      } else if (hand) rows.push({ ...row, rate: hand.value, source: { type: "HAND", note: hand.reason } });
      else if (wish) problems.push({ key: p.key, label, code: "CHOSEN_CARD", text: `${label}: the chosen rate card ${wished ? `has no rate for it${wished.fits ? "" : ` (${wished.reasons.filter((x) => x.state === "no" || x.state === "missing").map((x) => x.text.toLowerCase()).join(", ")})`}` : "is not in use any more"}` });
      else { const asks = parts[parts.length - 1].missing; const any = ranked.some((r) => r.fits);
        problems.push({ key: p.key, label, code: asks.length ? "MISSING" : any ? "NO_RATE" : "NO_CARD", text: asks.length ? `${label}: add ${asks.join(", ").toLowerCase()} to the bid, so that a rate can be found` : any ? `${label}: your rate cards have no rate for this combination` : `${label}: no applicable rate card found` }); }
    }
    for (const id of new Set(Object.values(plan.cards))) if (!cards.some((c) => c.id === id) && !problems.some((p) => p.code === "CHOSEN_CARD")) problems.push({ key: null, label: bid.title, code: "CHOSEN_CARD", text: "A rate card you chose is not in use any more. Choose another one." });
    const inUse: NonNullable<CostingInput["cards"]> = {};
    for (const [id, c] of used) { const one = c.currency === bid.currency ? "1" : (fxConvert("1", c.currency, bid.currency, table) as string); inUse[id] = { name: `${c.name} v${c.version}`, rules: cardRuleProblems(c.rules).length ? [] : c.rules, minimum: c.minimumCharge ? new Decimal(c.minimumCharge).mul(one).toString() : null, fx: one }; }
    const bases = new Set([...used.values()].map((c) => c.basis));
    return { rows, problems, parts, cards: inUse, quotes: undefined, notices: [...(bases.size > 1 ? ["Some rates are selling prices and others are your own cost. Your markup is added to all of them."] : []), ...(rows.some((r) => r.source.type === "CARD" && r.source.estimated) ? ["Some rates are estimates, because the card has no exact entry."] : [])] };
  }

  // ---------------------------------------------------------------- Vendor quotations
  /** Every request and quotation of a bid, newest quotation first. */
  invites(tenantId: string, bidId: string) { return this.prisma.vendorInvite.findMany({ where: { tenantId, vendorRfq: { bidId, archivedAt: null } }, include: { vendorRfq: true, quotes: { orderBy: { version: "desc" } } }, orderBy: { sentAt: "asc" } }); }
  figures(q: { lines: unknown; items: unknown; totalCost: unknown; additionalCharges: unknown; taxes: unknown; taxPercent: unknown; taxIncluded: boolean; discount?: unknown }, requirements: unknown) {
    const s = (v: unknown) => (v === null || v === undefined ? null : String(v));
    return quoteFigures({ lines: q.lines as { country: string }[], items: q.items as QuoteItem[], totalCost: s(q.totalCost), additionalCharges: s(q.additionalCharges), taxes: s(q.taxes), taxPercent: s(q.taxPercent), taxIncluded: q.taxIncluded, discount: s(q.discount) }, requirements as { country: string; sampleSize: number }[]);
  }
  private async fromQuotes(bid: CostingBid, plan: CostPlan) {
    const rows: CostRow[] = [], problems: Problem[] = [], notices: string[] = [], quotes: NonNullable<CostingInput["quotes"]> = [];
    if (!plan.quotes.length) return { rows, parts: [], quotes, cards: undefined, notices, problems: [{ key: null, label: bid.title, code: "NO_QUOTE" as const, text: "Choose the vendor quotation this bid is priced with" }] };
    const [invites, table] = await Promise.all([this.invites(bid.tenantId, bid.id), this.fx.table(bid.tenantId)]); const vendors = new Map((await this.prisma.company.findMany({ where: { id: { in: invites.map((i) => i.vendorId) } }, select: { id: true, name: true } })).map((v) => [v.id, v.name])); const parts = partsOf(bid);
    for (const pick of plan.quotes) {
      const inv = invites.find((i) => i.quotes.some((q) => q.id === pick.quoteId)); const q = inv?.quotes.find((x) => x.id === pick.quoteId);
      if (!inv || !q || inv.cancelledAt || inv.status === "DECLINED") { problems.push({ key: null, label: bid.title, code: "QUOTE_GONE", text: "A quotation you chose was withdrawn. Choose another one." }); continue; }
      const vendor = vendors.get(inv.vendorId) ?? "Vendor"; const name = `${vendor}, ${inv.vendorRfq.ref} v${q.version}`; const f = this.figures(q, inv.vendorRfq.requirements); const fx = q.currency === bid.currency ? "1" : fxConvert("1", q.currency, bid.currency, table);
      if (inv.quotes[0].id !== q.id) notices.push(`${vendor} has sent a newer quotation (version ${inv.quotes[0].version}). This costing uses version ${q.version}.`);
      if (q.validUntil && q.validUntil < new Date()) notices.push(`The quotation of ${vendor} was valid until ${q.validUntil.toISOString().slice(0, 10)}. Ask whether the price still stands.`);
      if (!f) { problems.push({ key: null, label: bid.title, code: "QUOTE_GONE", text: `The quotation of ${vendor} has no price yet` }); continue; }
      if (fx === null) { problems.push({ key: null, label: bid.title, code: "NO_EXCHANGE_RATE", text: `There is no exchange rate from ${q.currency} to ${bid.currency}` }); continue; }
      const all = !pick.items?.length; const chosen = f.parts.filter((p) => all || pick.items!.includes(p.id));
      for (const p of chosen) {
        // The client reads these words, so a vendor's name in the vendor's own text is taken out.
        const own = p.country ? parts.filter((x) => x.country === p.country) : []; const plain = sanitizeForVendors(p.label, [vendor, ...vendor.split(/\s+/).filter((w) => w.length >= 5)]).text.replaceAll("[the client]", "").trim();
        const label = p.id === "total" ? bid.title : own.length === 1 && p.id === p.country ? partLabel(own[0]) : plain || "Service";
        rows.push({ key: `${q.id.slice(0, 8)}-${p.id}`.slice(0, 50), label: label.slice(0, 200), ...(p.country ? { country: p.country } : {}), component: bid.category === "qualitative" ? "qualitative" : bid.category === "other" || !p.country ? "other" : "quantitative", quantity: p.quantity, rate: new Decimal(p.rate).mul(fx).toDecimalPlaces(8).toString(),
          source: { type: "VENDOR", inviteId: inv.id, quoteId: q.id, version: q.version, vendorId: inv.vendorId, vendor, reference: q.reference, description: p.label, currency: q.currency, rate: p.rate, fx, tax: f.tax, paymentTerms: q.paymentTerms, deliveryTimeline: q.deliveryTimeline ?? (q.timelineDays ? `${q.timelineDays} days` : null) } });
      }
      // Charges and tax belong to the whole quotation; a part of it carries its share.
      const net = new Decimal(f.net); const part = all || net.isZero() ? new Decimal(1) : chosen.reduce((a, p) => a.add(new Decimal(p.rate).mul(p.quantity)), new Decimal(0)).div(net);
      quotes.push({ quoteId: q.id, name, additional: new Decimal(f.additional).mul(part).mul(fx).toString(), tax: new Decimal(f.tax).mul(part).mul(fx).toString() });
    }
    return { rows, problems, parts: [], quotes, cards: undefined, notices };
  }

  static same = sameJson;
}
