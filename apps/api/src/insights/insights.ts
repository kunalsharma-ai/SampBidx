import { Controller, Get, NotFoundException, Param, Query } from "@nestjs/common";
import { outcomeKind, priceAnomaly, priceGuidance, suggestOutcomeReasons, winEstimate, type DecidedBid, type PricePoint, type QuoteResult } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { bidWhere } from "../common/scope";
import { can } from "../common/context";

const WON = ["won", "partially_won", "converted_to_project"];
const loiOf = (v: unknown) => { const n = Number((v as Record<string, unknown> | null)?.loi); return Number.isFinite(n) && n > 0 ? n : null; };

/**
 * History-based estimates for a bid (spec 24, without trained models): win chance, usual price range per country,
 * unusual prices, and outcome reasons suggested from client messages. All labelled as estimates; nothing here changes a bid.
 */
@Controller("insights")
export class InsightsController {
  constructor(private prisma: PrismaService) {}

  @RequireFeature("bids", "view")
  @Get("bids/:id")
  async bid(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("outcome") outcome?: string) {
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), include: { countries: true } });
    if (!bid) throw new NotFoundException("Bid not found");
    const history = await this.prisma.bid.findMany({
      where: await bidWhere(this.prisma, u, { id: { not: id }, status: { in: [...WON, "lost"] } }),
      select: { clientId: true, category: true, status: true, currency: true, approvedSnapshot: true, masterSpec: true, countries: { select: { country: true, values: true } } },
      take: 2000, orderBy: { updatedAt: "desc" },
    });
    const decided: DecidedBid[] = history.map((h) => ({ clientId: h.clientId, category: h.category, countries: h.countries.map((c) => c.country), won: WON.includes(h.status) }));
    const win = winEstimate(decided, { clientId: bid.clientId, category: bid.category, countries: bid.countries.map((c) => c.country) });

    // Prices are selling information: only for people who may see selling prices.
    let prices: unknown[] | null = null;
    if (can(u, "view_selling")) {
      const points: PricePoint[] = [];
      for (const h of history) {
        const res = (h.approvedSnapshot as { result?: QuoteResult } | null)?.result;
        if (!res) continue;
        for (const l of res.lines) {
          if (!l.country || l.component !== "quantitative") continue;
          const cv = h.countries.find((c) => c.country === l.country)?.values;
          points.push({ country: l.country, category: h.category, loi: loiOf(cv) ?? loiOf(h.masterSpec), currency: h.currency, unitPrice: Number(l.unitPrice), won: WON.includes(h.status) });
        }
      }
      const current = (bid.pricingResult as QuoteResult | null)?.lines ?? [];
      prices = bid.countries.map((c) => {
        const g = priceGuidance(points, { country: c.country, category: bid.category, loi: loiOf(c.values) ?? loiOf(bid.masterSpec), currency: bid.currency });
        const line = current.find((l) => l.country === c.country && l.component === "quantitative");
        return { country: c.country, guidance: g, current: line ? Number(line.unitPrice) : null, anomaly: line ? priceAnomaly(g, Number(line.unitPrice)) : null };
      });
    }

    // Reason suggestions from what the client wrote on this bid.
    const kind = outcomeKind(outcome ?? bid.status);
    let reasons: unknown[] = [];
    if (kind) {
      const [remarks, mails] = await Promise.all([
        this.prisma.bidRemark.findMany({ where: { bidId: id }, select: { text: true }, orderBy: { createdAt: "desc" }, take: 30 }),
        this.prisma.inboundEmail.findMany({ where: { bidId: id, tenantId: bid.tenantId }, select: { text: true }, orderBy: { receivedAt: "desc" }, take: 10 }),
      ]);
      reasons = suggestOutcomeReasons(kind, [...mails.map((m) => m.text), ...remarks.map((r) => r.text)]);
    }
    return { win, prices, reasons, note: "Estimates from your organisation's own records. They never change prices, margins, taxes or approvals." };
  }
}
