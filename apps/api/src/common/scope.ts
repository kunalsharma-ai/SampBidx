import { Prisma } from "@prisma/client";
import { can, type AuthUser } from "./context";
import { withTeamsBelow } from "./organisation";
import type { PrismaService } from "./prisma.service";

/**
 * Which records a person may open:
 *  - Super Admins see every record of their organisation.
 *  - Admins see the records of the teams they look after, or of the whole organisation when a Super Admin set that.
 *  - Members see what they own, what is shared with them and unassigned RFQs in their team.
 *    A Super Admin can let a whole team share its records.
 */

/** Teams whose records and people this person may see. Null means the whole organisation. */
export async function workspaceScope(prisma: PrismaService, u: AuthUser): Promise<string[] | null> {
  if (u.level === "super" || (u.level === "admin" && u.manageScope === "ORG")) return null;
  const own = u.workspaceId ? [u.workspaceId] : [];
  return u.level === "admin" ? withTeamsBelow(prisma, u.tenantId as string, [...own, ...u.managedTeamIds]) : own;
}

async function sharesRecords(prisma: PrismaService, u: AuthUser) {
  if (u.level !== "member" || !u.workspaceId) return false;
  return !!(await prisma.workspace.findFirst({ where: { id: u.workspaceId, shareRecords: true }, select: { id: true } }));
}

/** Bids in the archive and their requests, for records that point at a bid without being part of it. */
export async function archivedBids(prisma: PrismaService, tenantId: string): Promise<{ bids: string[]; rfqs: string[] }> {
  const where = { tenantId, archivedAt: { not: null } }, select = { id: true };
  const [bids, rfqs] = await Promise.all([prisma.bid.findMany({ where, select }), prisma.rfq.findMany({ where, select })]);
  return { bids: bids.map((x) => x.id), rfqs: rfqs.map((x) => x.id) };
}

const onTeam = (userId: string): Prisma.RfqWhereInput => ({ assignments: { some: { userId, endedAt: null } } });

/** An "OR" of the caller narrows the result further; spread in as it is, it would replace the rule about who may see the record. */
const within = <T extends { OR?: T[]; AND?: T | T[] }>(extra: T): T => { const { OR, ...rest } = extra; return OR ? { ...rest, AND: [{ OR }, ...[extra.AND ?? []].flat()] } as unknown as T : extra; };

export async function bidWhere(prisma: PrismaService, u: AuthUser, extra: Prisma.BidWhereInput = {}): Promise<Prisma.BidWhereInput> {
  const tenantId = u.tenantId as string;
  if (u.level === "member" && !(await sharesRecords(prisma, u))) return { tenantId, OR: [{ ownerId: u.id }, { rfq: onTeam(u.id) }], ...within(extra) };
  const ws = await workspaceScope(prisma, u);
  if (ws === null) return { tenantId, ...extra };
  return { tenantId, OR: [{ workspaceId: { in: ws } }, { ownerId: u.id }, { rfq: onTeam(u.id) }], ...within(extra) };
}

export async function rfqWhere(prisma: PrismaService, u: AuthUser, extra: Prisma.RfqWhereInput = {}): Promise<Prisma.RfqWhereInput> {
  const tenantId = u.tenantId as string;
  if (u.level === "member" && !(await sharesRecords(prisma, u))) return { tenantId, OR: [{ assigneeId: u.id }, onTeam(u.id), { assigneeId: null, workspaceId: u.workspaceId ?? "-" }, { assigneeId: null, createdById: u.id }], ...within(extra) };
  const ws = await workspaceScope(prisma, u);
  if (ws === null) return { tenantId, ...extra };
  // RFQs that arrived from outside (portal, integrations) have no team until someone takes them on; Admins who assign RFQs see them.
  const intake: Prisma.RfqWhereInput[] = u.level === "admin" && can(u, "rfq_assignment", "edit") ? [{ workspaceId: null, assigneeId: null }] : [];
  return { tenantId, OR: [{ workspaceId: { in: ws } }, { assigneeId: u.id }, onTeam(u.id), { createdById: u.id }, ...intake], ...within(extra) };
}

/** Projects of the bids a person can open. Projects without a bid only for those who may see every project. */
export async function projectWhere(prisma: PrismaService, u: AuthUser): Promise<Prisma.ProjectTrackingWhereInput> {
  const real: Prisma.ProjectTrackingWhereInput = { tenantId: u.tenantId as string, OR: [{ externalId: { not: null } }, { pushStatus: "PUSHED" }] };
  if (u.level === "super" || can(u, "pm_dashboard", "full")) return real;
  const bids = await prisma.bid.findMany({ where: await bidWhere(prisma, u), select: { id: true } });
  return { AND: [real, { bidId: { in: bids.map((b) => b.id) } }] };
}
