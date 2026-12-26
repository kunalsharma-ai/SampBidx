import { ForbiddenException, NotFoundException } from "@nestjs/common";
import { Prisma, type Plan, type Tenant } from "@prisma/client";
import type { CatalogService } from "./catalog.service";
import type { PrismaService } from "./prisma.service";

type Db = PrismaService | Prisma.TransactionClient;

/** Organisations in one of these states are closed: nobody signs in, public links stop and background jobs leave them alone. */
export const CLOSED_STATUSES = ["ARCHIVED", "SUSPENDED", "INACTIVE"] as const;
export const isClosed = (status: string | null | undefined) => (CLOSED_STATUSES as readonly string[]).includes(status ?? "");

/** Why nobody of this organisation can sign in now, or null when they can. The end of a subscription is not a reason: see subscription/access.ts. */
export function closedProblem(status: string): string | null {
  if (status === "ARCHIVED") return "Your organisation has been archived. Contact your administrator.";
  if (isClosed(status)) return "Your organisation is not active. Contact your administrator.";
  return null;
}

/** Set by the feature library: the organisations that cannot use a feature now. Free functions below have no access to it otherwise. */
let closedParts: ((feature: string) => Promise<string[]>) | null = null;
export const listenForClosedParts = (f: typeof closedParts) => { closedParts = f; };

/**
 * For background jobs: records of closed organisations wait until the organisation is open again. With a feature, organisations
 * that do not have it, or for which the Console Admin switched it off, are left alone as well. Nothing is deleted: the work continues afterwards.
 */
export async function closedTenantIds(db: Db, feature?: string): Promise<string[]> {
  const closed = (await db.tenant.findMany({ where: { status: { in: [...CLOSED_STATUSES] } }, select: { id: true } })).map((t) => t.id);
  return feature && closedParts ? [...new Set([...closed, ...(await closedParts(feature))])] : closed;
}

/** For public links (client portal, vendor portal, downloads): they stop working while the organisation is closed or does not have the feature. */
export async function assertOrganisationOpen(db: Db, tenantId: string, feature?: string) {
  const t = await db.tenant.findUnique({ where: { id: tenantId }, select: { status: true } });
  if (!t || isClosed(t.status) || (feature && closedParts && (await closedParts(feature)).includes(tenantId))) throw new NotFoundException("This link is not available at the moment. Contact the company that sent it to you.");
}

export interface Seats { capacity: number; active: number; available: number; overCapacity: boolean; pending: number; inactive: number; archived: number; invited: number }

/**
 * The one rule for user capacity: every ACTIVE account uses one seat, whatever its role. People who were invited and
 * have not activated their account yet (pending) already hold theirs, so activating never fails for lack of room.
 * Inactive and archived accounts and unused invitation codes use none.
 */
export async function seats(db: Db, catalog: CatalogService, t: Tenant & { plan: Plan | null }): Promise<Seats> {
  const [groups, invited, pending] = await Promise.all([
    db.user.groupBy({ by: ["status"], where: { tenantId: t.id, deletedAt: null }, _count: true }),
    db.invitation.count({ where: { tenantId: t.id, usedAt: null, revokedAt: null, expiresAt: { gt: new Date() } } }),
    db.user.count({ where: { tenantId: t.id, status: "ACTIVE", activatedAt: null } }),
  ]);
  const n = (s: string) => groups.find((g) => g.status === s)?._count ?? 0;
  const capacity = catalog.limits(t).users;
  const active = n("ACTIVE");
  return { capacity, active, available: Math.max(0, capacity - active), overCapacity: active > capacity, pending, inactive: n("INACTIVE"), archived: n("ARCHIVED"), invited };
}

/**
 * Checks that one more active account fits. Call it inside the transaction that creates or activates the account:
 * the organisation row stays locked until that transaction ends, so two people cannot take the last seat together.
 */
export async function takeSeat(tx: Prisma.TransactionClient, catalog: CatalogService, tenantId: string) {
  await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`;
  const t = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, include: { plan: true } });
  if (t.status === "ARCHIVED") throw new ForbiddenException("This organisation is archived");
  const capacity = catalog.limits(t).users;
  const active = await tx.user.count({ where: { tenantId, status: "ACTIVE" } });
  if (active >= capacity) throw new ForbiddenException({ message: `Your subscription allows ${capacity} active users and all places are in use. Deactivate or archive someone, or ask for a larger plan.`, code: "capacity_reached", capacity, active });
}

/** These teams and every team below them. */
export async function withTeamsBelow(db: Db, tenantId: string, roots: string[]): Promise<string[]> {
  if (!roots.length) return [];
  const all = await db.workspace.findMany({ where: { tenantId }, select: { id: true, parentId: true } });
  const known = new Set(all.map((w) => w.id));
  const out = new Set(roots.filter((r) => known.has(r)));
  for (let grew = true; grew; ) {
    grew = false;
    for (const w of all) if (w.parentId && out.has(w.parentId) && !out.has(w.id)) { out.add(w.id); grew = true; }
  }
  return [...out];
}

/** Active Admins who look after a team: they manage the whole organisation, this team, or a team above it. */
export async function teamAdmins(db: Db, tenantId: string, teamId: string | null | undefined): Promise<string[]> {
  const admins = await db.user.findMany({ where: { tenantId, role: "ADMIN", status: "ACTIVE" }, select: { id: true, workspaceId: true, manageScope: true, managedTeamIds: true } });
  if (!admins.length) return [];
  const chain = new Set<string>();
  if (teamId) {
    const parents = new Map((await db.workspace.findMany({ where: { tenantId }, select: { id: true, parentId: true } })).map((w) => [w.id, w.parentId]));
    for (let id: string | null | undefined = teamId; id && !chain.has(id); id = parents.get(id)) chain.add(id);
  }
  return admins.filter((a) => a.manageScope === "ORG" || [a.workspaceId, ...a.managedTeamIds].some((x) => !!x && chain.has(x))).map((a) => a.id);
}
