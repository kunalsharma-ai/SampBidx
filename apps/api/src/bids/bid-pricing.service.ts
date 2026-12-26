import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { calculateQuote, countryByCode, currencyDecimals, fxConvert, formatLineLabel, isPassed, LOCKED_PRICING, priceKey, priceQuery, PricingError, specParts, withFeasibility, type BidStatus, type ChargeInput, type LineInput, type AdvanceInput, type QuoteInput, type QuoteResult, type TaxInput } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { FxService } from "../fx/fx";
import { RateCardService } from "../ratecards/ratecards.service";
import { opsSettings } from "../ops/settings";
import { SegmentRatesService } from "../ratecards/segment-rates.service";
import { TermsEngine } from "../terms/engine.service";


/** Keeps the price lines that come from the rate cards in step with the countries of the bid. */
@Injectable()
export class BidPricingService {
  constructor(private prisma: PrismaService, private seg: SegmentRatesService, private cards: RateCardService, private fx: FxService, private terms: TermsEngine) {}

  /** Tax for the client's country, fees and advance payment from the bidding rules, in the currency of the bid. An advance that the terms ask for on this bid comes first. */
  async defaults(tenantId: string, clientId: string, currency: string, bidId?: string) {
    const [{ quoteDefaults: d }, client] = await Promise.all([opsSettings(this.prisma, tenantId), this.prisma.company.findUniqueOrThrow({ where: { id: clientId }, select: { country: true } })]);
    const country = client.country?.toUpperCase() || null;
    const taxes: TaxInput[] = d.taxes.filter((t) => t.country === country).map(({ label, rate }) => ({ label, rate }));
    const missingRates = new Set<string>();
    const table = d.pmf || d.setupFee ? await this.fx.table(tenantId) : null;
    const convert = (f: { amount: string; currency: string } | null) => {
      if (!f || !Number(f.amount)) return null;
      const v = f.currency === currency ? f.amount : fxConvert(f.amount, f.currency, currency, table!);
      if (v === null) missingRates.add(f.currency);
      return v === null ? null : new Decimal(v).toDecimalPlaces(currencyDecimals(currency), Decimal.ROUND_HALF_UP).toString();
    };
    const pmfAmount = convert(d.pmf), setup = convert(d.setupFee);
    const pmf = pmfAmount ? { amount: pmfAmount, per: d.pmf!.per } : null;
    const setupFee: ChargeInput | null = setup ? { label: "Project setup fee", amount: setup, taxable: true } : null;
    const percent = (bidId ? await this.terms.advancePercent(tenantId, bidId) : null) ?? d.advancePercent;
    const advance: AdvanceInput | null = percent && Number(percent) ? { type: "percent", value: percent } : null;
    return { country, countryName: country ? countryByCode(country)?.name ?? country : null, taxes, pmf, setupFee, advance, missingRates: [...missingRates] };
  }
  /** What the pricing of a bid starts with before anybody has saved it. */
  async start(tenantId: string, clientId: string, currency: string, bidId?: string): Promise<Omit<QuoteInput, "currency" | "lines">> {
    const d = await this.defaults(tenantId, clientId, currency, bidId);
    return { discounts: [], charges: d.setupFee ? [d.setupFee] : [], taxes: d.taxes, advance: d.advance, minimumCharge: d.pmf?.amount ?? null, minimumPer: d.pmf?.per ?? "project" };
  }

  /**
   * Fills one line for each country with a segment that has a price. Lines somebody typed or changed by hand are never touched,
   * unless `prices` names their country: a price there is what a person just entered on the country list, null goes back to the card.
   * The bid keeps its status: a person still checks and saves the pricing before it can go for approval.
   */
  async refresh(tenantId: string, bidId: string, prices: Record<string, string | null> = {}): Promise<{ priced: number }> {
    const bid = await this.prisma.bid.findUniqueOrThrow({ where: { id: bidId }, include: { countries: { orderBy: { country: "asc" } } } });
    if (LOCKED_PRICING.includes(bid.status as BidStatus)) return { priced: 0 };
    const prev = bid.pricingInput as QuoteInput | null;
    // Prices that come from the costing of the bid change there, where a person sees the difference first.
    if (prev?.costing) return { priced: 0 };
    const old = prev?.lines ?? [];
    // One priced part for each target group of each country.
    const parts = bid.countries.flatMap((c) => specParts(c.country, c.values as Record<string, unknown>, bid.category)).map((p) => ({ ...p, q: { ...priceQuery(p), facts: { methodology: String(p.values.methodology ?? "") || null } } }));
    const keyOf = (l: LineInput) => (l.country ? priceKey(l.country, l.group) : undefined);
    const rows = parts.map((p) => p.q).filter((q) => q.segment || q.service);
    if (!rows.length && !old.length && !Object.values(prices).some(Boolean)) return { priced: 0 };
    const [quotes, vendors, table] = await Promise.all([this.seg.quote(tenantId, bid.clientId, bid.currency, rows, bidId), this.cards.vendorCards(tenantId), this.fx.table(tenantId)]);
    const cost = (r: (typeof rows)[number]) => vendors.flatMap((v) => { const h = this.seg.hit([v], r); const c = h && fxConvert(h.rate, h.currency, bid.currency, table); return c ? [Number(c)] : []; }).sort((a, b) => a - b)[0];
    const quoted = new Map(rows.map((r, i) => [r.key, quotes[i]]));
    const fresh = new Map<string, LineInput>();
    for (const { key, country, group, part, values, q: r } of parts) {
      const q = quoted.get(key)?.rate; const before = old.find((l) => l.fromCard && keyOf(l) === key);
      const own = key in prices ? prices[key] : before?.ownPrice ?? null;
      if (!q && !own) continue;
      const found = cost(r); const keep = before && !before.costFromCard ? before.unitCost ?? null : null; const name = countryByCode(country)?.name ?? country;
      fresh.set(key, {
        id: `card-${key}`, label: (r.segment || r.service || values.groupName ? formatLineLabel(name, values, part) : name).slice(0, 200), component: r.component as LineInput["component"], country, ...(group ? { group } : {}), quantity: String(r.qty ?? 0),
        unitCost: keep ?? (found === undefined ? null : found.toFixed(2)), costFromCard: keep === null && found !== undefined, method: "manual", value: own ?? q!.rate, estimated: !own && !!q?.estimated,
        rateSource: [own ? "Price entered on the bid" : "", q ? `${q.source}: ${q.explanation}` : ""].filter(Boolean).join(". ").slice(0, 200), fromCard: true, ...(own ? { ownPrice: own } : {}),
      });
    }
    // A price entered on the country list also replaces the one of a line that was changed by hand.
    const hand = (l: LineInput) => !l.fromCard && !!l.country && l.component !== "other" && (keyOf(l) as string) in prices;
    const kept = old.filter((l) => !(hand(l) && prices[keyOf(l) as string] === null && fresh.has(keyOf(l) as string))).map((l) => (hand(l) && prices[keyOf(l) as string] ? { ...l, method: "manual" as const, value: prices[keyOf(l) as string] as string, estimated: false } : l));
    const own = new Set(kept.filter((l) => !l.fromCard && l.country).map((l) => keyOf(l) as string));
    let lines: LineInput[] = [];
    const passed = parts.filter((p) => isPassed(p.values.feasibility));
    for (const l of kept) {
      // Rows that were added only to show a passed country go away when it is quoted again.
      if (l.id === `pass-${keyOf(l)}` && !passed.some((p) => p.key === keyOf(l)) && Number(l.value) === 0) continue;
      if (!l.fromCard) { lines.push(l); continue; }
      const f = l.country && !own.has(keyOf(l) as string) ? fresh.get(keyOf(l) as string) : undefined;
      if (f) { lines.push(f); fresh.delete(keyOf(l) as string); }
    }
    for (const [key, l] of fresh) if (!own.has(key)) lines.push(l);
    if (lines.length) for (const { key, country: c, group, q } of passed) if (!lines.some((l) => keyOf(l) === key)) lines.push({ id: `pass-${key}`, label: countryByCode(c)?.name ?? c, component: q.component as LineInput["component"], country: c, ...(group ? { group } : {}), quantity: "0", unitCost: null, method: "manual", value: "0" });
    lines = withFeasibility(lines, bid.countries).map(({ cardFeasibility: _old, ...l }) => {
      const f = l.component !== "other" && l.country ? quoted.get(keyOf(l) as string)?.feasibility : null;
      return f && f[1] > 0 ? { ...l, cardFeasibility: f[0] === f[1] ? String(f[1]) : `${f[0]} to ${f[1]}` } : l;
    });
    const priced = lines.filter((l) => l.fromCard).length;
    if (JSON.stringify(lines) === JSON.stringify(old)) return { priced };
    if (!lines.length) {
      await this.prisma.bid.update({ where: { id: bidId }, data: { pricingInput: Prisma.DbNull, pricingResult: Prisma.DbNull, quotedValue: null } });
      return { priced: 0 };
    }
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    const ts = tenant.settings as { minMarginPercent?: number; maxDiscountPercent?: number };
    const input: QuoteInput = { ...(prev ?? (await this.start(tenantId, bid.clientId, bid.currency, bidId))), currency: bid.currency, lines, minMarginPercent: ts.minMarginPercent ?? 15, maxDiscountPercent: ts.maxDiscountPercent ?? 20 };
    let result: QuoteResult | null = null;
    // A country that is quoted again may have a line without the cost its method needs. The bid then counts as not priced until somebody completes it.
    try { result = calculateQuote(input); } catch (e) { if (!(e instanceof PricingError)) throw e; }
    await this.prisma.bid.update({ where: { id: bidId }, data: { pricingInput: input as object, pricingResult: result ? (result as object) : Prisma.DbNull, quotedValue: result?.grandTotal ?? null } });
    return { priced };
  }
}
