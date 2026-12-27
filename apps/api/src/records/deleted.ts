import type { Prisma } from "@prisma/client";
import type { RecordKind } from "@sampbidx/core";
import type { PrismaService } from "../common/prisma.service";

/** Whether somebody deleted this record for good, so that a sync or a form must not bring it back. */
export async function wasDeleted(db: PrismaService | Prisma.TransactionClient, tenantId: string, externalSource: string, externalId: string | null | undefined, kind: RecordKind): Promise<boolean> {
  return !!externalId && !!(await db.deletedRecord.findFirst({ where: { tenantId, externalSource, externalId, kind }, select: { id: true } }));
}
