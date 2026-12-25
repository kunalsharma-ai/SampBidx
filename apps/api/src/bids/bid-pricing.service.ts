import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { calculateQuote, countryByCode, currencyDecimals, fxConvert, isPassed, LOCKED_PRICING, PricingError, withFeasibility, type BidStatus, type ChargeInput, type LineInput, type AdvanceInput, type QuoteInput, type QuoteResult, type TaxInput } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { FxService } from "../fx/fx";
import { RateCardService } from "../ratecards/ratecards.service";
import { opsSettings } from "../ops/settings";
import { SegmentRatesService, type RateRow } from "../ratecards/segment-rates.service";

const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
/** What the rate cards need to know about one country of a bid. */
export const rateRow = (country: string, v: Record<string, unknown>, category: string): RateRow => ({
  country, segment: v.segment ? String(v.segment) : null, loi: num(v.loi), ir: num(v.ir), qty: num(v.sampleSize), audience: v.audience ? String(v.audience) : null,
  component: category === "qualitative" ? "qualitative" : "quantitative",
});

/** Keeps the price lines that come from the rate cards in step with the countries of the bid. */
@Injectable()
export class BidPricingService {
  constructor(private prisma: PrismaService, private seg: SegmentRatesService, private cards: RateCardService, private fx: FxService) {}

  /** Tax for the client's country, fees and advance payment from the bidding rules, in the currency of the bid. */
  async defaults(tenantId: string, clientId: string, currency: string) {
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
    const advance: AdvanceInput | null = d.advancePercent && Number(d.advancePercent) ? { type: "percent", value: d.advancePercent } : null;
    return { country, countryName: country ? countryByCode(country)?.name ?? country : null, taxes, pmf, setupFee, advance, missingRates: [...missingRates] };
  }
  /** What the pricing of a bid starts with before anybody has saved it. */
  async start(tenantId: string, clientId: string, currency: string): Promise<Omit<QuoteInput, "currency" | "lines">> {
    const d = await this.defaults(tenantId, clientId, currency);
    return { discounts: [], charges: d.setupFee ? [d.setupFee] : [], taxes: d.taxes, advance: d.advance, minimumCharge: d.pmf?.amount ?? null, minimumPer: d.pmf?.per ?? "project" };
  }

  /**
   * Fills one line for each country with a segment that has a price. Lines somebody typed or changed by hand are never touched.
   * The bid keeps its status: a person still checks and saves the pricing before it can go for approval.
   */
  async refresh(tenantId: string, bidId: string): Promise<{ priced: number }> {
    const bid = await this.prisma.bid.findUniqueOrThrow({ where: { id: bidId }, include: { countries: { orderBy: { country: "asc" } } } });
    if (LOCKED_PRICING.includes(bid.status as BidStatus)) return { priced: 0 };
    const prev = bid.pricingInput as QuoteInput | null;
    const old = prev?.lines ?? [];
    const rows = bid.countries.map((c) => rateRow(c.country, c.values as Record<string, unknown>, bid.category)).filter((r) => r.segment);
    if (!rows.length && !old.length) return { priced: 0 };
    const [quotes, vendors, table] = await Promise.all([this.seg.quote(tenantId, bid.clientId, bid.currency, rows, bidId), this.cards.vendorCards(tenantId), this.fx.table(tenantId)]);
    const cost = (r: RateRow) => vendors.flatMap((v) => { const h = this.seg.hit([v], r); const c = h && fxConvert(h.rate, h.currency, bid.currency, table); return c ? [Number(c)] : []; }).sort((a, b) => a - b)[0];
    const fresh = new Map<string, LineInput>();
    rows.forEach((r, i) => {
      const q = quotes[i].rate; if (!q) return;
      const before = old.find((l) => l.fromCard && l.country === r.country); const c = cost(r);
      const keep = before && !before.costFromCard ? before.unitCost ?? null : null;
      fresh.set(r.country, {
        id: `card-${r.country}`, label: `${countryByCode(r.country)?.name ?? r.country}: ${r.segment}`.slice(0, 200), component: r.component as LineInput["component"], country: r.country, quantity: String(r.qty ?? 0),
        unitCost: keep ?? (c === undefined ? null : c.toFixed(2)), costFromCard: keep === null && c !== undefined, method: "manual", value: q.rate, estimated: q.estimated, rateSource: `${q.source}: ${q.explanation}`.slice(0, 200), fromCard: true,
      });
    });
    const own = new Set(old.filter((l) => !l.fromCard && l.country).map((l) => l.country as string));
    let lines: LineInput[] = [];
    const passed = bid.countries.filter((c) => isPassed((c.values as Record<string, unknown>).feasibility)).map((c) => c.country);
    for (const l of old) {
      // Rows that were added only to show a passed country go away when it is quoted again.
      if (l.id === `pass-${l.country}` && !passed.includes(l.country as string) && Number(l.value) === 0) continue;
      if (!l.fromCard) { lines.push(l); continue; }
      const f = l.country && !own.has(l.country) ? fresh.get(l.country) : undefined;
      if (f) { lines.push(f); fresh.delete(l.country as string); }
    }
    for (const [country, l] of fresh) if (!own.has(country)) lines.push(l);
    if (lines.length) for (const c of passed) if (!lines.some((l) => l.country === c)) lines.push({ id: `pass-${c}`, label: countryByCode(c)?.name ?? c, component: bid.category === "qualitative" ? "qualitative" : "quantitative", country: c, quantity: "0", unitCost: null, method: "manual", value: "0" });
    lines = withFeasibility(lines, bid.countries);
    const priced = lines.filter((l) => l.fromCard).length;
    if (JSON.stringify(lines) === JSON.stringify(old)) return { priced };
    if (!lines.length) {
      await this.prisma.bid.update({ where: { id: bidId }, data: { pricingInput: Prisma.DbNull, pricingResult: Prisma.DbNull, quotedValue: null } });
      return { priced: 0 };
    }
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    const ts = tenant.settings as { minMarginPercent?: number; maxDiscountPercent?: number };
    const input: QuoteInput = { ...(prev ?? (await this.start(tenantId, bid.clientId, bid.currency))), currency: bid.currency, lines, minMarginPercent: ts.minMarginPercent ?? 15, maxDiscountPercent: ts.maxDiscountPercent ?? 20 };
    let result: QuoteResult | null = null;
    // A country that is quoted again may have a line without the cost its method needs. The bid then counts as not priced until somebody completes it.
    try { result = calculateQuote(input); } catch (e) { if (!(e instanceof PricingError)) throw e; }
    await this.prisma.bid.update({ where: { id: bidId }, data: { pricingInput: input as object, pricingResult: result ? (result as object) : Prisma.DbNull, quotedValue: result?.grandTotal ?? null } });
    return { priced };
  }
}
