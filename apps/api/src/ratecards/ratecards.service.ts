import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import type { CardForResolve, RateCardScope, RateLine, RateMarket, RateSegment, SegmentRates } from "@sampbidx/core";
import { closedTenantIds } from "../common/organisation";
import { backgroundJobs } from "../common/jobs";
import { PrismaService } from "../common/prisma.service";
import { NotifyService } from "../notifications/notify.service";

type Card = Awaited<ReturnType<PrismaService["rateCard"]["findFirstOrThrow"]>>;

/** The lines that are binding: the latest approved version, even while a new draft is being edited. */
export function activeLines(c: Card): (SegmentRates & { lines: RateLine[]; version: number }) | null {
  if (c.status === "APPROVED") return { lines: c.lines as unknown as RateLine[], segments: c.segments as unknown as RateSegment[], markets: c.markets as unknown as RateMarket[], version: c.version };
  const v = (c.versions as unknown as (Partial<SegmentRates> & { version: number; lines: RateLine[] })[]).at(-1);
  return v && c.status !== "EXPIRED" ? { lines: v.lines, segments: v.segments ?? [], markets: v.markets ?? [], version: v.version } : null;
}
/** A card in use, with its segment tables. */
export type ActiveCard = CardForResolve & SegmentRates & { service: string | null };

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

  /** Client cards that apply to one client, in priority order. */
  async clientCards(tenantId: string, clientId: string, bidId?: string): Promise<ActiveCard[]> {
    const client = await this.prisma.company.findFirst({ where: { id: clientId, tenantId } });
    if (!client) return [];
    const cards = await this.prisma.rateCard.findMany({
      where: { tenantId, kind: "CLIENT", archivedAt: null, status: { in: ["APPROVED", "DRAFT", "PENDING"] }, OR: [
        { scope: "PROJECT", bidId: bidId ?? "__none__" }, { scope: "INDIVIDUAL", companyId: clientId }, { scope: "MASTER" },
        { assignments: { some: { OR: [{ clientId }, ...(client.clientGroup ? [{ clientGroup: client.clientGroup }] : [])] } } },
      ] },
      include: { assignments: true }, orderBy: [{ approvedAt: { sort: "desc", nulls: "last" } }, { createdAt: "desc" }],
    });
    const now = new Date();
    return cards.flatMap((c) => {
      if (c.validFrom && c.validFrom > now) return [];
      const a = activeLines(c);
      if (!a) return [];
      const asg = c.assignments.find((x) => x.clientId === clientId);
      const overrides = (asg?.overrides ?? {}) as Record<string, string>;
      const lines = c.syncMode === "LINKED" && Object.keys(overrides).length ? a.lines.map((l) => (overrides[l.id] ? { ...l, rate: overrides[l.id] } : l)) : a.lines;
      const scope = (c.scope === "SHARED" && asg?.clientGroup ? "GROUP" : c.scope) as RateCardScope;
      return [{ id: c.id, name: c.name, scope, version: a.version, lines, segments: a.segments, markets: a.markets, currency: c.currency, service: c.service }];
    });
  }

  /** Company-wide cards, for a bid whose client is not chosen yet. */
  async masterCards(tenantId: string): Promise<ActiveCard[]> {
    const now = new Date();
    const cards = await this.prisma.rateCard.findMany({ where: { tenantId, kind: "CLIENT", scope: "MASTER", archivedAt: null }, orderBy: { approvedAt: "desc" } });
    return cards.flatMap((c) => { const a = c.validFrom && c.validFrom > now ? null : activeLines(c); return a ? [{ id: c.id, name: c.name, scope: "MASTER" as RateCardScope, version: a.version, lines: a.lines, segments: a.segments, markets: a.markets, currency: c.currency, service: c.service }] : []; });
  }

  async vendorCards(tenantId: string, vendorId?: string): Promise<(ActiveCard & { vendorId: string | null })[]> {
    const cards = await this.prisma.rateCard.findMany({ where: { tenantId, kind: "VENDOR", archivedAt: null, ...(vendorId ? { companyId: vendorId } : {}) } });
    return cards.flatMap((c) => { const a = activeLines(c); return a ? [{ id: c.id, name: c.name, scope: "INDIVIDUAL" as RateCardScope, version: a.version, lines: a.lines, segments: a.segments, markets: a.markets, currency: c.currency, service: c.service, vendorId: c.companyId }] : []; });
  }
}
