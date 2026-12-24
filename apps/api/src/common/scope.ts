import { Prisma } from "@prisma/client";
import { can, type AuthUser } from "./context";
import type { PrismaService } from "./prisma.service";

/**
 * Record visibility by workspace level:
 *  - Super Workspace admins see every record in their organisation.
 *  - Bid Managers see records of their workspace and the executive workspaces under it.
 *  - Bid Executives see what they own, what is shared with them and unassigned RFQs in their workspace.
 *    A Super Workspace administrator can let a whole executive workspace share its records.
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

async function sharesRecords(prisma: PrismaService, u: AuthUser) {
  if (u.level !== "executive" || !u.workspaceId) return false;
  return !!(await prisma.workspace.findFirst({ where: { id: u.workspaceId, shareRecords: true }, select: { id: true } }));
}

const onTeam = (userId: string): Prisma.RfqWhereInput => ({ assignments: { some: { userId, endedAt: null } } });

export async function bidWhere(prisma: PrismaService, u: AuthUser, extra: Prisma.BidWhereInput = {}): Promise<Prisma.BidWhereInput> {
  const tenantId = u.tenantId as string;
  if (u.level === "super") return { tenantId, ...extra };
  if (u.level === "executive" && !(await sharesRecords(prisma, u))) return { tenantId, OR: [{ ownerId: u.id }, { rfq: onTeam(u.id) }], ...extra };
  const ws = (await workspaceScope(prisma, u)) ?? [];
  return { tenantId, OR: [{ workspaceId: { in: ws } }, { ownerId: u.id }, { rfq: onTeam(u.id) }], ...extra };
}

export async function rfqWhere(prisma: PrismaService, u: AuthUser, extra: Prisma.RfqWhereInput = {}): Promise<Prisma.RfqWhereInput> {
  const tenantId = u.tenantId as string;
  if (u.level === "super") return { tenantId, ...extra };
  if (u.level === "executive" && !(await sharesRecords(prisma, u))) return { tenantId, OR: [{ assigneeId: u.id }, onTeam(u.id), { assigneeId: null, workspaceId: u.workspaceId ?? "-" }, { assigneeId: null, createdById: u.id }], ...extra };
  const ws = (await workspaceScope(prisma, u)) ?? [];
  // RFQs that arrived from outside (portal, integrations) have no workspace until someone takes them on; managers who assign RFQs see them.
  const intake: Prisma.RfqWhereInput[] = u.level === "manager" && can(u, "rfq_assignment", "edit") ? [{ workspaceId: null, assigneeId: null }] : [];
  return { tenantId, OR: [{ workspaceId: { in: ws } }, { assigneeId: u.id }, onTeam(u.id), { createdById: u.id }, ...intake], ...extra };
}
