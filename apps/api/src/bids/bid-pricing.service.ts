import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { calculateQuote, countryByCode, fxConvert, LOCKED_PRICING, type BidStatus, type LineInput, type QuoteInput } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { FxService } from "../fx/fx";
import { RateCardService } from "../ratecards/ratecards.service";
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
    if (!rows.length && !old.some((l) => l.fromCard)) return { priced: 0 };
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
    const lines: LineInput[] = [];
    for (const l of old) {
      if (!l.fromCard) { lines.push(l); continue; }
      const f = l.country && !own.has(l.country) ? fresh.get(l.country) : undefined;
      if (f) { lines.push(f); fresh.delete(l.country as string); }
    }
    for (const [country, l] of fresh) if (!own.has(country)) lines.push(l);
    const priced = lines.filter((l) => l.fromCard).length;
    if (JSON.stringify(lines) === JSON.stringify(old)) return { priced };
    if (!lines.length) {
      await this.prisma.bid.update({ where: { id: bidId }, data: { pricingInput: Prisma.DbNull, pricingResult: Prisma.DbNull, quotedValue: null } });
      return { priced: 0 };
    }
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
    const ts = tenant.settings as { minMarginPercent?: number; maxDiscountPercent?: number };
    const input: QuoteInput = { discounts: [], charges: [], taxes: [], ...(prev ?? {}), currency: bid.currency, lines, minMarginPercent: ts.minMarginPercent ?? 15, maxDiscountPercent: ts.maxDiscountPercent ?? 20 };
    const result = calculateQuote(input);
    await this.prisma.bid.update({ where: { id: bidId }, data: { pricingInput: input as object, pricingResult: result as object, quotedValue: result.grandTotal } });
    return { priced };
  }
}
