import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import type { CardBasis, CardMatch, CardRule, CardForResolve, RateCardScope, RateLine, RateMarket, RateSegment, SegmentRates } from "@sampbidx/core";
import { closedTenantIds } from "../common/organisation";
import { backgroundJobs } from "../common/jobs";
import { PrismaService } from "../common/prisma.service";
import { NotifyService } from "../notifications/notify.service";

type Card = Awaited<ReturnType<PrismaService["rateCard"]["findFirstOrThrow"]>>;

/** What a version of a card says besides its prices. */
export interface CardTerms { match: CardMatch; rules: CardRule[]; minimumCharge: string | null; basis: CardBasis }
const terms = (c: Pick<Card, "match" | "rules" | "minimumCharge" | "basis">): CardTerms => ({ match: (c.match ?? {}) as CardMatch, rules: (c.rules ?? []) as unknown as CardRule[], minimumCharge: c.minimumCharge?.toString() ?? null, basis: c.basis as CardBasis });
/** One approved version as it is kept for good. */
export const versionOf = (c: Card, version: number, more: object) => ({ version, lines: c.lines, segments: c.segments, markets: c.markets, currency: c.currency, sourceFileId: c.sourceFileId, ...terms(c), approvedAt: new Date(), ...more });

/** The version that is binding: the latest approved one, even while a new draft is being edited. */
export function activeLines(c: Card): (SegmentRates & CardTerms & { lines: RateLine[]; version: number }) | null {
  if (c.status === "APPROVED") return { lines: c.lines as unknown as RateLine[], segments: c.segments as unknown as RateSegment[], markets: c.markets as unknown as RateMarket[], version: c.version, ...terms(c) };
  const v = (c.versions as unknown as (Partial<SegmentRates & CardTerms> & { version: number; lines: RateLine[] })[]).at(-1); const now = terms(c);
  // Versions from before cards had rules hold none; those of a draft do not apply yet.
  return v && c.status !== "EXPIRED" ? { lines: v.lines, segments: v.segments ?? [], markets: v.markets ?? [], version: v.version, match: v.match ?? {}, rules: v.rules ?? [], minimumCharge: v.minimumCharge === undefined ? now.minimumCharge : v.minimumCharge, basis: v.basis ?? "SELLING" } : null;
}
/** A card in use, with its segment tables. */
export type ActiveCard = CardForResolve & SegmentRates & CardTerms & { service: string | null; priority: number };
const inUse = (c: Card, a: NonNullable<ReturnType<typeof activeLines>>, scope: RateCardScope, lines = a.lines): ActiveCard => ({ id: c.id, name: c.name, scope, version: a.version, lines, segments: a.segments, markets: a.markets, currency: c.currency, service: c.service, match: a.match, rules: a.rules, minimumCharge: a.minimumCharge, basis: a.basis, priority: c.priority });
/** Not switched off, already valid and not over. */
const valid = (now = new Date()) => ({ archivedAt: null, active: true, AND: [{ OR: [{ validFrom: null }, { validFrom: { lte: now } }] }, { OR: [{ validTo: null }, { validTo: { gte: now } }] }] });

@Injectable()
export class RateCardService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private notify: NotifyService) {}
  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => this.expiry().catch(() => undefined), 6 * 3600_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Expiry alerts 14 days ahead, and expired cards stop applying. */
  async expiry() {
    const now = new Date();
    await this.prisma.rateCard.updateMany({ where: { status: "APPROVED", validTo: { lt: now } }, data: { status: "EXPIRED" } });
    const soon = await this.prisma.rateCard.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma, "rate_cards") }, status: "APPROVED", validTo: { gte: now, lt: new Date(Date.now() + 14 * 86400_000) } } });
    for (const c of soon) {
      const key = `expiry:${c.id}:${c.validTo?.toISOString().slice(0, 10)}`;
      if (await this.prisma.notification.findFirst({ where: { tenantId: c.tenantId, link: `/rate-cards/${c.id}`, params: { path: ["key"], equals: key } } })) continue;
      await this.notify.send([c.createdById], { category: "deadline", type: "ratecard.expiring", params: { name: c.name, date: c.validTo?.toISOString().slice(0, 10), key }, link: `/rate-cards/${c.id}`, tenantId: c.tenantId });
    }
  }

  /** Client cards that apply to one client, in priority order. Cards that hold the own cost are for the costing only and never become a client's price by themselves. */
  async clientCards(tenantId: string, clientId: string, bidId?: string, o: { costs?: boolean } = {}): Promise<ActiveCard[]> {
    const client = await this.prisma.company.findFirst({ where: { id: clientId, tenantId } });
    if (!client) return [];
    const cards = await this.prisma.rateCard.findMany({
      where: { ...valid(), tenantId, kind: "CLIENT", status: { in: ["APPROVED", "DRAFT", "PENDING"] }, OR: [
        { scope: "PROJECT", bidId: bidId ?? "__none__" }, { scope: "INDIVIDUAL", companyId: clientId }, { scope: "MASTER" },
        { assignments: { some: { OR: [{ clientId }, ...(client.clientGroup ? [{ clientGroup: client.clientGroup }] : [])] } } },
      ] },
      include: { assignments: true }, orderBy: [{ approvedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    });
    return cards.flatMap((c) => {
      const a = activeLines(c);
      if (!a || (a.basis === "COST" && !o.costs)) return [];
      const asg = c.assignments.find((x) => x.clientId === clientId);
      const overrides = (asg?.overrides ?? {}) as Record<string, string>;
      const lines = c.syncMode === "LINKED" && Object.keys(overrides).length ? a.lines.map((l) => (overrides[l.id] ? { ...l, rate: overrides[l.id] } : l)) : a.lines;
      const scope = (c.scope === "SHARED" && asg?.clientGroup ? "GROUP" : c.scope) as RateCardScope;
      return [inUse(c, a, scope, lines)];
    });
  }

  /** Company-wide cards, for a bid whose client is not chosen yet. */
  async masterCards(tenantId: string): Promise<ActiveCard[]> {
    const cards = await this.prisma.rateCard.findMany({ where: { ...valid(), tenantId, kind: "CLIENT", scope: "MASTER" }, orderBy: { approvedAt: "desc" } });
    return cards.flatMap((c) => { const a = activeLines(c); return a && a.basis !== "COST" ? [inUse(c, a, "MASTER")] : []; });
  }

  async vendorCards(tenantId: string, vendorId?: string): Promise<(ActiveCard & { vendorId: string | null })[]> {
    const cards = await this.prisma.rateCard.findMany({ where: { ...valid(), tenantId, kind: "VENDOR", ...(vendorId ? { companyId: vendorId } : {}) } });
    return cards.flatMap((c) => { const a = activeLines(c); return a ? [{ ...inUse(c, a, "INDIVIDUAL"), vendorId: c.companyId }] : []; });
  }
}
