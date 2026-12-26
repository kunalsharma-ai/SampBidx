import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, type OrgRole, type User } from "@prisma/client";
import { ACCESS_LEVELS, atLeast, exceeds, levelOfRole, LEVEL_LABEL, minLevel, personGrants, roleGrants, validateGrants, type Grants, type StaffLevel } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { CatalogService } from "../common/catalog.service";
import type { AuthUser } from "../common/context";
import { workspaceScope } from "../common/scope";
import { takeSeat } from "../common/organisation";
import { EventsService } from "../realtime/events.service";
import { z } from "../common/zod";

export const grantSchema = z.record(z.string(), z.object({ level: z.enum(ACCESS_LEVELS), visibility: z.enum(["visible", "hidden", "locked"]) }));

/** What an Admin may look after. */
export const adminRights = z.object({
  manageScope: z.enum(["TEAMS", "ORG"]).optional(),
  managedTeamIds: z.array(z.string().uuid()).max(500).optional(),
  mayManageAdmins: z.boolean().optional(),
  mayManageSuperAdmins: z.boolean().optional(),
});
export type AdminRights = z.infer<typeof adminRights>;

/** One set of rules for who may create, change and look after whom. Used by every way an account can come about. */
@Injectable()
export class PeopleService {
  constructor(private prisma: PrismaService, private catalog: CatalogService, private events: EventsService) {}

  tenant(tenantId: string) {
    return this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, include: { plan: true } });
  }

  /** People this person may see in the directory. */
  async visible(u: AuthUser): Promise<Prisma.UserWhereInput> {
    const scope = await workspaceScope(this.prisma, u);
    const tenantId = u.tenantId as string;
    if (scope === null) return { tenantId, deletedAt: null };
    return { tenantId, deletedAt: null, OR: [{ workspaceId: { in: scope } }, { id: u.id }, { workspaceId: null, role: { not: "SUPER_ADMIN" }, createdById: u.id }, ...(u.mayManageSuperAdmins ? [{ role: "SUPER_ADMIN" as const }] : [])] };
  }

  /** Refuses roles this person may not hand out. */
  assertMayGiveRole(u: AuthUser, role: OrgRole) {
    if (u.level === "super") return;
    if (u.level !== "admin") throw new ForbiddenException("Members cannot manage people");
    if (role === "ADMIN" && !u.mayManageAdmins) throw new ForbiddenException("A Super Admin has not allowed you to add or manage Admins");
    if (role === "SUPER_ADMIN" && !u.mayManageSuperAdmins) throw new ForbiddenException("Only Super Admins can add or manage Super Admins");
  }

  /** The team a person is placed in: optional for the organisation, required when an Admin only looks after some teams. */
  async checkTeam(u: AuthUser, role: OrgRole, teamId: string | null | undefined): Promise<string | null> {
    if (role === "SUPER_ADMIN") return null;
    const scope = await workspaceScope(this.prisma, u);
    if (!teamId) {
      if (scope) throw new BadRequestException({ message: scope.length ? "Choose one of your teams for this person" : "You do not look after a team yet. Ask a Super Admin to give you one.", fields: [{ path: "workspaceId", message: "Required" }] });
      return null;
    }
    if (!(await this.prisma.workspace.findFirst({ where: { id: teamId, tenantId: u.tenantId as string, archivedAt: null } }))) throw new BadRequestException("Team not found");
    if (scope && !scope.includes(teamId)) throw new ForbiddenException("You can only place people in your own teams");
    return teamId;
  }

  /** An Admin's reach. Rights over Admins and Super Admins are given by Super Admins only; nobody gives more than they have. */
  async checkAdminRights(u: AuthUser, role: OrgRole, r: AdminRights, before?: User) {
    if (role !== "ADMIN") return { manageScope: "TEAMS", managedTeamIds: [], mayManageAdmins: false, mayManageSuperAdmins: false };
    const was = before?.role === "ADMIN" ? before : null;
    const next = {
      manageScope: r.manageScope ?? was?.manageScope ?? "TEAMS", managedTeamIds: [...new Set(r.managedTeamIds ?? was?.managedTeamIds ?? [])],
      mayManageAdmins: r.mayManageAdmins ?? was?.mayManageAdmins ?? false, mayManageSuperAdmins: r.mayManageSuperAdmins ?? was?.mayManageSuperAdmins ?? false,
    };
    if (u.level !== "super" && ((next.mayManageAdmins && !was?.mayManageAdmins) || (next.mayManageSuperAdmins && !was?.mayManageSuperAdmins))) throw new ForbiddenException("Only a Super Admin can let an Admin manage Admins or Super Admins");
    const scope = await workspaceScope(this.prisma, u);
    if (scope && next.manageScope === "ORG") throw new ForbiddenException("You look after some teams, so you cannot give someone the whole organisation");
    if (scope && next.managedTeamIds.some((x) => !scope.includes(x))) throw new ForbiddenException("You can only hand over your own teams");
    if (next.managedTeamIds.length && (await this.prisma.workspace.count({ where: { id: { in: next.managedTeamIds }, tenantId: u.tenantId as string } })) !== next.managedTeamIds.length) throw new BadRequestException("One of the teams was not found");
    return next;
  }

  /**
   * Individual access a new or re-assigned person starts with. Super Admins hand out the role as it is.
   * When an Admin does it, everything above the Admin's own access is written down at the Admin's level.
   */
  async startingAccess(u: AuthUser, role: OrgRole): Promise<Grants> {
    if (u.level === "super" || role === "SUPER_ADMIN") return {};
    const t = await this.tenant(u.tenantId as string);
    const base = await this.catalog.grantsOf(t, { role, access: {} });
    return Object.fromEntries(exceeds(u.access, base).map((k) => {
      const level = minLevel(base[k].level, u.access[k]?.level ?? "none");
      return [k, { level, visibility: level === "none" ? "hidden" as const : "visible" as const }];
    }));
  }

  /** Checks a set of individual changes for one person. Entries that stay as they were are not judged again. */
  async checkAccess(u: AuthUser, target: Pick<User, "role" | "access" | "name">, next: Grants) {
    const level = levelOfRole(target.role ?? "MEMBER");
    if (level === "super") throw new BadRequestException("Super Admins always have everything the organisation has");
    const t = await this.tenant(u.tenantId as string);
    const [catalog, allocation] = [await this.catalog.features(), this.catalog.allocation(t)];
    const before = (target.access ?? {}) as unknown as Grants;
    const changed = Object.fromEntries(Object.entries(next).filter(([k, g]) => before[k]?.level !== g.level || before[k]?.visibility !== g.visibility));
    const check = validateGrants(catalog, allocation, level, changed);
    if (!check.ok) throw new BadRequestException({ message: `${target.name}: some features cannot be given`, problems: check.problems });
    if (u.level === "super") return;
    const role = roleGrants(catalog, allocation, level, t.roleAccess as Partial<Record<StaffLevel, Grants>>);
    const [was, will] = [personGrants(role, before), personGrants(role, next)];
    const raised = Object.fromEntries(Object.entries(will).filter(([k, g]) => g.visibility === "visible" && !(was[k]?.visibility === "visible" && atLeast(was[k].level, g.level))));
    const over = exceeds(u.access, raised);
    if (over.length) throw new ForbiddenException({ message: "You cannot give more access than you have yourself", problems: over.map((k) => catalog.find((f) => f.key === k)?.name ?? k) });
  }

  /**
   * Loads a person this user may manage.
   * @param sensitive true for sign-in, role, status and access changes, which need more care for owners and stronger accounts
   */
  async manageable(u: AuthUser, id: string, sensitive = true): Promise<User> {
    const target = await this.prisma.user.findFirst({ where: { id, tenantId: u.tenantId as string, deletedAt: null } });
    if (!target) throw new NotFoundException("User not found");
    if (id === u.id) throw new ForbiddenException("Ask another administrator to change your own account");
    if (u.level !== "super") {
      if (!(await this.prisma.user.findFirst({ where: { AND: [{ id }, await this.visible(u)] }, select: { id: true } }))) throw new ForbiddenException("You can only manage people in your own teams");
      this.assertMayGiveRole(u, target.role ?? "MEMBER");
      if (target.role === "ADMIN" && sensitive) await this.assertNotStronger(u, target);
    }
    if (sensitive && (await this.prisma.tenant.count({ where: { primaryAdminId: id } }))) throw new ForbiddenException("This is the primary Super Admin of your organisation. Only they can hand over ownership, and only then can the account be changed.");
    return target;
  }

  /** An Admin cannot take over, through a password reset for example, an Admin who can do more than they can. */
  private async assertNotStronger(u: AuthUser, target: User) {
    const theirs = await this.catalog.accessOf(await this.tenant(u.tenantId as string), target);
    const scope = await workspaceScope(this.prisma, u);
    const wider = (scope && (target.manageScope === "ORG" || target.managedTeamIds.some((x) => !scope.includes(x)))) || (target.mayManageSuperAdmins && !u.mayManageSuperAdmins);
    const more = Object.values(theirs).some((f) => !atLeast(u.access[f.key]?.level ?? "none", f.level));
    if (wider || more) throw new ForbiddenException(`${target.name} has more access than you. Ask a Super Admin.`);
  }

  /** Whether the person who sent an invitation could still add that person today. Null: no. */
  async invitationSender(inv: { createdById: string; tenantId: string; level: string; workspaceId: string | null }): Promise<AuthUser | null> {
    const s = await this.prisma.user.findFirst({ where: { id: inv.createdById, tenantId: inv.tenantId, status: "ACTIVE" }, include: { tenant: { include: { plan: true } }, workspace: true } });
    if (!s) return null;
    const u = await this.catalog.principal(s, { id: "background", stage: "FULL" });
    const role = inv.level === "super" ? "SUPER_ADMIN" : inv.level === "admin" ? "ADMIN" : "MEMBER";
    try {
      if (!atLeast(u.access.users?.level ?? "none", "edit")) return null;
      this.assertMayGiveRole(u, role);
      await this.checkTeam(u, role, inv.workspaceId);
      return u;
    } catch { return null; }
  }

  /** Tells open browser tabs that this person's role, access or team changed, so the menu follows at once. */
  refresh(ids: string[]) { this.events.publish(ids, "access", {}); }
  async refreshOrganisation(tenantId: string) {
    this.refresh((await this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE" }, select: { id: true } })).map((x) => x.id));
  }

  /** The one way an account changes its status: takes a seat when it becomes active and ends every session when it does not. */
  async setStatus(tx: Prisma.TransactionClient, id: string, tenantId: string, status: "ACTIVE" | "INACTIVE" | "ARCHIVED", archivedById: string | null = null) {
    if (status === "ACTIVE") await takeSeat(tx, this.catalog, tenantId);
    await tx.user.update({ where: { id }, data: { status, archivedAt: status === "ARCHIVED" ? new Date() : null, archivedById } });
    if (status !== "ACTIVE") await this.endSessions(tx, { id });
  }

  endSessions = (tx: Prisma.TransactionClient, where: Prisma.UserWhereInput) => tx.session.updateMany({ where: { user: where, revokedAt: null }, data: { revokedAt: new Date() } });

  roleLabel = (r: OrgRole | null) => LEVEL_LABEL[levelOfRole(r ?? "MEMBER")];
}
