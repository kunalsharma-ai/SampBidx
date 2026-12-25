import { Prisma } from "@prisma/client";

/** Gap-free, per-tenant reference numbers such as BID-2026-0001. Runs inside the caller's transaction. */
export async function nextRef(tx: Prisma.TransactionClient, tenantId: string, name: string, prefix: string): Promise<string> {
  const year = new Date().getUTCFullYear();
  const key = `${name}:${year}`;
  const c = await tx.counter.upsert({
    where: { tenantId_name: { tenantId, name: key } },
    create: { tenantId, name: key, value: 1 },
    update: { value: { increment: 1 } },
  });
  return `${prefix}-${year}-${String(c.value).padStart(4, "0")}`;
}

/** The number `nextRef` would give now, without taking it. */
export async function peekRef(db: Pick<Prisma.TransactionClient, "counter">, tenantId: string, name: string, prefix: string): Promise<string> {
  const year = new Date().getUTCFullYear();
  const c = await db.counter.findUnique({ where: { tenantId_name: { tenantId, name: `${name}:${year}` } } });
  return `${prefix}-${year}-${String((c?.value ?? 0) + 1).padStart(4, "0")}`;
}
