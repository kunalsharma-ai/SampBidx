import { Injectable } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import { DEFAULT_RANKING, EMPTY_STATS, quoteTotal, rankedPriority, reliability, type RankingSettings, type VendorStats } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";

export interface StatsFilter { from?: Date; to?: Date; methodology?: string; country?: string }
export const lineTotal = (q: { lines: unknown; totalCost: Prisma.Decimal | null; additionalCharges: Prisma.Decimal | null; taxes: Prisma.Decimal | null; discount?: Prisma.Decimal | null }, requirements: unknown) => quoteTotal(q.lines as { country: string }[], requirements as { country: string; sampleSize: number }[], { totalCost: q.totalCost?.toString(), additionalCharges: q.additionalCharges?.toString(), taxes: q.taxes?.toString(), discount: q.discount?.toString() });

/** Figures of vendors, always worked out from requests, quotations and orders. Nothing is typed in or stored twice. */
@Injectable()
export class VendorDeskService {
  constructor(private prisma: PrismaService) {}

  async ranking(tenantId: string): Promise<RankingSettings> {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } }); const s = (t.settings as { vendorRanking?: Partial<RankingSettings> }).vendorRanking ?? {};
    return { ...DEFAULT_RANKING, ...s, weights: { ...DEFAULT_RANKING.weights, ...(s.weights ?? {}) } };
  }

  async stats(tenantId: string, f: StatsFilter = {}): Promise<Map<string, VendorStats & { lastAt: Date | null }>> {
    const range = (col: Prisma.Sql) => Prisma.sql`${f.from ? Prisma.sql`AND ${col} >= ${f.from}` : Prisma.empty} ${f.to ? Prisma.sql`AND ${col} < ${f.to}` : Prisma.empty}`;
    const req = Prisma.sql`${f.methodology ? Prisma.sql`AND r."methodology" ILIKE ${`%${f.methodology.replace(/[%_\\]/g, "\\$&")}%`}` : Prisma.empty} ${f.country ? Prisma.sql`AND r."requirements" @> ${JSON.stringify([{ country: f.country }])}::jsonb AND (cardinality(i."countries") = 0 OR ${f.country} = ANY(i."countries"))` : Prisma.empty}`;
    const [a, p, k] = await Promise.all([
      this.prisma.$queryRaw<{ vendorId: string; sent: number; answered: number; quoted: number; declined: number; on_time: number; selected: number; minutes: number | null; last_at: Date | null }[]>`
        SELECT i."vendorId", count(*)::int AS sent, count(i."respondedAt")::int AS answered, count(*) FILTER (WHERE EXISTS (SELECT 1 FROM "VendorQuote" q WHERE q."inviteId" = i.id))::int AS quoted,
          count(*) FILTER (WHERE i.status = 'DECLINED')::int AS declined, count(*) FILTER (WHERE i."respondedAt" <= COALESCE(i."dueAt", r.deadline))::int AS on_time, count(*) FILTER (WHERE i.status = 'SELECTED')::int AS selected,
          (avg(EXTRACT(EPOCH FROM (i."respondedAt" - i."sentAt")) / 60))::float8 AS minutes, max(GREATEST(i."sentAt", COALESCE(i."respondedAt", i."sentAt"), COALESCE(i."lastReminderAt", i."sentAt"))) AS last_at
        FROM "VendorInvite" i JOIN "VendorRfq" r ON r.id = i."vendorRfqId" WHERE i."tenantId" = ${tenantId} AND r.status <> 'DRAFT' ${range(Prisma.sql`i."sentAt"`)} ${req} GROUP BY i."vendorId"`,
      this.prisma.$queryRaw<{ vendorId: string; orders: number; completed: number; cancelled: number }[]>`
        SELECT o."vendorId", count(*)::int AS orders, count(*) FILTER (WHERE o.status IN ('DELIVERED','INVOICED','PAID'))::int AS completed, count(*) FILTER (WHERE o.status IN ('CANCELLED','DECLINED'))::int AS cancelled
        FROM "PurchaseOrder" o ${f.methodology || f.country ? Prisma.sql`JOIN "VendorInvite" i ON i.id = o."inviteId" JOIN "VendorRfq" r ON r.id = i."vendorRfqId"` : Prisma.empty} WHERE o."tenantId" = ${tenantId} ${range(Prisma.sql`o."issuedAt"`)} ${req} GROUP BY o."vendorId"`,
      this.prisma.$queryRaw<{ vendorId: string; issues: number; last_at: Date }[]>`SELECT "vendorId", GREATEST(0, count(*) FILTER (WHERE kind = 'ISSUE') - count(*) FILTER (WHERE kind = 'ISSUE_CLOSED'))::int AS issues, max(at) FILTER (WHERE kind NOT IN ('UPDATED','STATUS','PRIORITY','REGISTERED','REMARK')) AS last_at FROM "VendorActivity" WHERE "tenantId" = ${tenantId} GROUP BY "vendorId"`,
    ]);
    const out = new Map<string, VendorStats & { lastAt: Date | null }>(); const at = (id: string) => { let x = out.get(id); if (!x) { x = { ...EMPTY_STATS, lastAt: null }; out.set(id, x); } return x; };
    for (const r of a) Object.assign(at(r.vendorId), { sent: r.sent, answered: r.answered, quoted: r.quoted, declined: r.declined, onTime: r.on_time, selected: r.selected, avgResponseMinutes: r.minutes === null ? null : Math.round(r.minutes), lastAt: r.last_at });
    for (const r of p) Object.assign(at(r.vendorId), { orders: r.orders, completed: r.completed, cancelledOrders: r.cancelled });
    for (const r of k) { const x = at(r.vendorId); x.issues = r.issues; if (r.last_at && (!x.lastAt || r.last_at > x.lastAt)) x.lastAt = r.last_at; }
    return out;
  }

  /** What the automatic ranking would change. Locked priorities and vendors with too little history are left alone. */
  async proposal(tenantId: string, r: RankingSettings) {
    const [vendors, stats] = await Promise.all([this.prisma.company.findMany({ where: { tenantId, type: { in: ["VENDOR", "BOTH"] }, archivedAt: null }, select: { id: true, name: true, code: true, vendorPriority: true, priorityLocked: true, qualityScore: true } }), this.stats(tenantId)]);
    let locked = 0, unknown = 0; const changes: { id: string; name: string; code: string; from: number | null; to: number; score: number | null }[] = [];
    for (const v of vendors) {
      const s = stats.get(v.id) ?? EMPTY_STATS; const to = rankedPriority(s, v.qualityScore, r);
      if (v.priorityLocked) locked++; else if (to === null) unknown++; else if (to !== v.vendorPriority) changes.push({ id: v.id, name: v.name, code: v.code, from: v.vendorPriority, to, score: reliability(s, v.qualityScore, r).score });
    }
    return { vendors: vendors.length, locked, unknown, changes };
  }
}
