import type { Prisma } from "@prisma/client";

/** Turnaround rules that only hold for these clients go with them: without the client they would hold for everyone. */
export async function cleanTatRules(tx: Prisma.TransactionClient, tenantId: string, clientIds: string[]): Promise<number> {
  const t = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } });
  const settings = (t.settings ?? {}) as { tat?: { rules?: { match?: { clientId?: string } }[] } };
  const rules = settings.tat?.rules;
  if (!Array.isArray(rules)) return 0;
  const keep = rules.filter((r) => !r.match?.clientId || !clientIds.includes(r.match.clientId));
  if (keep.length === rules.length) return 0;
  await tx.tenant.update({ where: { id: tenantId }, data: { settings: { ...settings, tat: { ...settings.tat, rules: keep } } as object } });
  return rules.length - keep.length;
}
