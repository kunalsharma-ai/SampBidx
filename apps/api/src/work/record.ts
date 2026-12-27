import type { Prisma } from "@prisma/client";
import { localDay, sanitizeWork, type PresenceSettings } from "@sampbidx/core";
import type { AuditService } from "../common/audit.service";
import type { AuthUser } from "../common/context";
import type { PrismaService } from "../common/prisma.service";
import { tatConfig } from "../dashboards/clock";

type Tx = Prisma.TransactionClient | PrismaService;

/**
 * Remembers who prepared the costing of a bid and who changed it later. One row for the first prices and one for each round
 * after an approval was asked for: pressing Save ten times is one costing, not ten.
 * `firstOnly`: the quotation goes for approval now, so there must at least be a first row.
 */
export async function recordCosting(tx: Tx, bid: { id: string; tenantId: string }, userId: string, firstOnly = false) {
  await tx.$executeRaw`
    INSERT INTO "CostingWork" ("id", "tenantId", "bidId", "userId", "round", "at")
    SELECT gen_random_uuid()::text, ${bid.tenantId}, ${bid.id}, ${userId}, CASE WHEN EXISTS (SELECT 1 FROM "CostingWork" WHERE "bidId" = ${bid.id}) THEN (SELECT count(*)::int FROM "Approval" WHERE "bidId" = ${bid.id}) ELSE 0 END, now() at time zone 'utc'
    WHERE NOT ${firstOnly} OR NOT EXISTS (SELECT 1 FROM "CostingWork" WHERE "bidId" = ${bid.id})
    ON CONFLICT ("bidId", "round") DO NOTHING`;
}

/** The first time a person opens a request that was given to them. */
export async function markOpened(prisma: PrismaService, audit: AuditService, u: AuthUser, rfqId: string) {
  const n = await prisma.rfqAssignment.updateMany({ where: { rfqId, userId: u.id, endedAt: null, openedAt: null }, data: { openedAt: new Date() } });
  if (n.count) await audit.log(u, "rfq.opened", { entityType: "rfq", entityId: rfqId });
}

export interface ClockRules { timezone: string; activeTime: boolean }
const rules = new Map<string, { at: number; v: ClockRules }>();
export const forgetRules = (tenantId?: string) => (tenantId ? rules.delete(tenantId) : rules.clear());
/** Whether the time of an organisation is kept: the Console and the Super Admin both have to allow it. */
export async function clockRules(prisma: Tx, tenantId: string): Promise<ClockRules> {
  const hit = rules.get(tenantId); if (hit && Date.now() - hit.at < 30_000) return hit.v;
  const [t, sys, tat] = await Promise.all([prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } }), prisma.systemState.findUnique({ where: { id: 1 }, select: { settings: true } }), tatConfig(prisma, tenantId)]);
  const v = { timezone: tat.timezone, activeTime: consoleAllows(sys?.settings) && !platformOff(t.settings) && sanitizeWork((t.settings as { work?: unknown }).work).activeTime };
  rules.set(tenantId, { at: Date.now(), v }); return v;
}
export const consoleAllows = (settings: unknown) => (settings as { work?: { activeTime?: boolean } } | null)?.work?.activeTime !== false;
/** Set by the Console for one organisation. Kept apart from the settings a Super Admin saves. */
export const platformOff = (settings: unknown) => (settings as { workPlatform?: { activeTimeOff?: boolean } } | null)?.workPlatform?.activeTimeOff === true;

/**
 * Adds the time since the last heartbeat to the working day of a person. All devices of a person share one row, so two open
 * computers are not two people. A gap longer than the timeout means the person was gone, and is not counted.
 */
export async function tickDay(prisma: PrismaService, tenantId: string, userId: string, cfg: Pick<PresenceSettings, "timeoutSeconds" | "awayMinutes">, now = new Date()) {
  const r = await clockRules(prisma, tenantId); if (!r.activeTime) return;
  const at = stamp(now), day = localDay(now, r.timezone);
  await prisma.$executeRaw`
    WITH s AS (SELECT COALESCE(max("activeAt") > CAST(${stamp(new Date(+now - cfg.awayMinutes * 60_000))} AS timestamp), false) AS active FROM "Session" WHERE "userId" = ${userId} AND "revokedAt" IS NULL)
    INSERT INTO "WorkDay" AS w ("userId", "day", "tenantId", "firstAt", "lastAt") VALUES (${userId}, CAST(${day} AS date), ${tenantId}, CAST(${at} AS timestamp), CAST(${at} AS timestamp))
    ON CONFLICT ("userId", "day") DO UPDATE SET "lastAt" = GREATEST(w."lastAt", EXCLUDED."lastAt"),
      "activeSeconds" = w."activeSeconds" + CASE WHEN (SELECT active FROM s) AND EXCLUDED."lastAt" - w."lastAt" BETWEEN interval '0' AND ${cfg.timeoutSeconds}::int * interval '1 second' THEN round(extract(epoch FROM EXCLUDED."lastAt" - w."lastAt"))::int ELSE 0 END,
      "awaySeconds" = w."awaySeconds" + CASE WHEN NOT (SELECT active FROM s) AND EXCLUDED."lastAt" - w."lastAt" BETWEEN interval '0' AND ${cfg.timeoutSeconds}::int * interval '1 second' THEN round(extract(epoch FROM EXCLUDED."lastAt" - w."lastAt"))::int ELSE 0 END`;
}
/** A moment as PostgreSQL stores it here: UTC without a zone. */
export const stamp = (d: Date) => d.toISOString().slice(0, 23).replace("T", " ");
