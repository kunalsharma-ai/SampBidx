import { termsCategoriesFor } from "@sampbidx/core";
import type { PrismaService } from "../common/prisma.service";

/**
 * The approved, current clauses that fit a bid. `chosen` holds the clauses picked on the bid:
 * without it every clause applies, and mandatory clauses always stay.
 */
export async function bidTerms(prisma: PrismaService, tenantId: string, category: string, clientId: string | null, chosen?: string[]) {
  const now = new Date();
  const rows = await prisma.termsDoc.findMany({ where: { tenantId, status: "APPROVED", archivedAt: null, category: { in: [...termsCategoriesFor(category), ...(clientId ? ["client"] : [])] }, OR: [{ effectiveFrom: null }, { effectiveFrom: { lte: now } }], AND: [{ OR: [{ effectiveTo: null }, { effectiveTo: { gte: now } }] }] }, orderBy: [{ category: "asc" }, { sortOrder: "asc" }] });
  // Client-specific clauses replace a general clause with the same title
  const client = rows.filter((r) => r.clientId === clientId && clientId);
  const general = rows.filter((r) => !r.clientId && !client.some((c) => c.title.toLowerCase() === r.title.toLowerCase()));
  return [...general, ...client].filter((r) => !chosen || r.mandatory || chosen.includes(r.id));
}
