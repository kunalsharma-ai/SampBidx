import { Prisma } from "@prisma/client";
import type { AuthUser } from "./context";
import type { PrismaService } from "./prisma.service";

/**
 * Record visibility by workspace level:
 *  - Super Workspace admins see every record in their organisation.
 *  - Bid Managers see records of their workspace and the executive workspaces under it.
 *  - Bid Executives see records in their own workspace.
 */
export async function workspaceScope(prisma: PrismaService, u: AuthUser): Promise<string[] | null> {
  if (u.level === "super") return null;
  if (!u.workspaceId) return [];
  if (u.level === "manager") {
    const kids = await prisma.workspace.findMany({ where: { tenantId: u.tenantId as string, parentId: u.workspaceId }, select: { id: true } });
    return [u.workspaceId, ...kids.map((k) => k.id)];
  }
  return [u.workspaceId];
}

export async function bidWhere(prisma: PrismaService, u: AuthUser, extra: Prisma.BidWhereInput = {}): Promise<Prisma.BidWhereInput> {
  const ws = await workspaceScope(prisma, u);
  return { tenantId: u.tenantId as string, ...(ws ? { OR: [{ workspaceId: { in: ws } }, { ownerId: u.id }] } : {}), ...extra };
}

export async function rfqWhere(prisma: PrismaService, u: AuthUser, extra: Prisma.RfqWhereInput = {}): Promise<Prisma.RfqWhereInput> {
  const ws = await workspaceScope(prisma, u);
  return { tenantId: u.tenantId as string, ...(ws ? { OR: [{ workspaceId: { in: ws } }, { assigneeId: u.id }, { createdById: u.id }] } : {}), ...extra };
}
