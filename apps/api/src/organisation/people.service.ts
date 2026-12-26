import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { Prisma, type OrgRole, type User } from "@prisma/client";
import { ACCESS_ACTIONS, ACCESS_LEVELS, allowsAction, atLeast, effectiveAccess, exceeds, givesMore, levelOfRole, LEVEL_LABEL, validateGrants, type Grants } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { CatalogService } from "../common/catalog.service";
import type { AuthUser } from "../common/context";
import { workspaceScope } from "../common/scope";
import { EventsService } from "../realtime/events.service";
import { z } from "../common/zod";

export const grantSchema = z.record(z.string(), z.object({ level: z.enum(ACCESS_LEVELS), visibility: z.enum(["visible", "hidden", "locked"]), actions: z.array(z.enum(ACCESS_ACTIONS)).max(ACCESS_ACTIONS.length).optional(), until: z.string().datetime().optional() }));

const short = (n: number) => z.string().trim().max(n).nullable().optional();
export const profile = { title: short(80), department: short(80), employeeCode: short(40), phone: short(40) };

/** What an Admin may look after. */
export const adminRights = z.object({
  manageScope: z.enum(["TEAMS", "ORG"]).optional(),
  managedTeamIds: z.array(z.string().uuid()).max(500).optional(),
  mayManageAdmins: z.boolean().optional(),
  mayManageSuperAdmins: z.boolean().optional(),
});
export type AdminRights = z.infer<typeof adminRights>;

/** The owner of the organisation, or the Console above it: nobody inside can stop them. */
export const isOwner = (u: AuthUser) => u.isPrimary || !!u.asConsole;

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
    return { tenantId, deletedAt: null, OR: [{ workspaceId: { in: scope } }, { id: u.id }, { workspaceId: null, role: { not: "SUPER_ADMIN" }, createdById: u.id },] };
  }

  /**
   * Refuses roles this person may not hand out. The primary Super Admin gives every role; another Super Admin gives Admin and
   * Member, and Super Admin only with the owner's permission; an Admin gives Member, and Admin only when allowed.
   */
  assertMayGiveRole(u: AuthUser, role: OrgRole) {
    if (isOwner(u)) return;
    if (u.level !== "super" && u.level !== "admin") throw new ForbiddenException("Members cannot manage people");
    if (role === "SUPER_ADMIN" && !(u.level === "super" && u.mayManageSuperAdmins)) throw new ForbiddenException(u.level === "super" ? "The primary Super Admin has not allowed you to add or manage Super Admins" : "Only Super Admins can add or manage Super Admins");
    if (role === "ADMIN" && u.level === "admin" && !u.mayManageAdmins) throw new ForbiddenException("A Super Admin has not allowed you to add or manage Admins");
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

  /** An Admin's reach, and whether a Super Admin may manage others. Rights over Admins come from Super Admins, rights over Super Admins from the owner. */
  async checkAdminRights(u: AuthUser, role: OrgRole, r: AdminRights, before?: User) {
    const none = { manageScope: "TEAMS", managedTeamIds: [] as string[], mayManageAdmins: false, mayManageSuperAdmins: false };
    if (role === "SUPER_ADMIN") {
      const had = before?.role === "SUPER_ADMIN" && before.mayManageSuperAdmins;
      const next = r.mayManageSuperAdmins ?? had;
      if (next !== had && !isOwner(u) && next) throw new ForbiddenException("Only the primary Super Admin can let someone manage Super Admins");
      return { ...none, mayManageSuperAdmins: next };
    }
    if (role !== "ADMIN") return none;
    if (r.mayManageSuperAdmins) throw new ForbiddenException("An Admin cannot manage Super Admins");
    const was = before?.role === "ADMIN" ? before : null;
    const next = {
      manageScope: r.manageScope ?? was?.manageScope ?? "TEAMS", managedTeamIds: [...new Set(r.managedTeamIds ?? was?.managedTeamIds ?? [])],
      mayManageAdmins: r.mayManageAdmins ?? was?.mayManageAdmins ?? false, mayManageSuperAdmins: false,
    };
    if (u.level !== "super" && next.mayManageAdmins && !was?.mayManageAdmins) throw new ForbiddenException("Only a Super Admin can let an Admin manage other Admins");
    const scope = await workspaceScope(this.prisma, u);
    if (scope && next.manageScope === "ORG") throw new ForbiddenException("You look after some teams, so you cannot give someone the whole organisation");
    if (scope && next.managedTeamIds.some((x) => !scope.includes(x))) throw new ForbiddenException("You can only hand over your own teams");
    if (next.managedTeamIds.length && (await this.prisma.workspace.count({ where: { id: { in: next.managedTeamIds }, tenantId: u.tenantId as string } })) !== next.managedTeamIds.length) throw new BadRequestException("One of the teams was not found");
    return next;
  }

  /**
   * Where a new person's access comes from: the administrator who adds them. They start with their role's access and never
   * have more than that administrator has at the time. People the owner adds hang on the organisation itself.
   */
  origin = (u: AuthUser) => ({ managedById: isOwner(u) ? null : u.id });

  /** Checks a person's individual entries. Entries that stay as they were are not judged again. */
  async checkAccess(u: AuthUser, target: Pick<User, "id" | "role" | "access" | "name" | "managedById">, next: Grants) {
    const level = levelOfRole(target.role ?? "MEMBER");
    const t = await this.tenant(u.tenantId as string);
    if (target.id === t.primaryAdminId) throw new BadRequestException("The primary Super Admin has everything the organisation has. The Console sets those limits.");
    const [catalog, allocation] = [await this.catalog.featuresOf(t), this.catalog.allocation(t)];
    const before = (target.access ?? {}) as unknown as Grants;
    const same = (a?: Grants[string], b?: Grants[string]) => a?.level === b?.level && a?.visibility === b?.visibility && a?.until === b?.until && (a?.actions ?? []).join() === (b?.actions ?? []).join();
    const changed = Object.fromEntries(Object.entries(next).filter(([k, g]) => !same(before[k], g)));
    const check = validateGrants(catalog, allocation, level, changed);
    if (!check.ok) throw new BadRequestException({ message: `${target.name}: some features cannot be given`, problems: check.problems });
    if (isOwner(u)) return;
    const [was, will] = [await this.catalog.grantsOf(t, { role: target.role, access: before as object }), await this.catalog.grantsOf(t, { role: target.role, access: next as object })];
    // What a Super Admin's own entries do not mention is everything.
    const full = level === "super" ? Object.fromEntries(catalog.filter((f) => allocation.includes(f.key) && f.levels.includes("super")).map((f) => [f.key, { level: f.maxLevel, visibility: "visible" as const }])) : {};
    const [a, b] = [{ ...full, ...was }, { ...full, ...will }] as [Grants, Grants];
    const raised = Object.fromEntries(Object.entries(b).filter(([k, g]) => g.visibility === "visible" && (changed[k] || k in before && !(k in next)) && givesMore(k, g, a[k]?.visibility === "visible" ? a[k] : undefined)));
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
    if (u.asConsole) return target;
    if (id === u.id) throw new ForbiddenException("Ask another administrator to change your own account");
    if (!isOwner(u)) {
      if (!(await this.prisma.user.findFirst({ where: { AND: [{ id }, await this.visible(u)] }, select: { id: true } }))) throw new ForbiddenException("You can only manage people in your own teams");
      if (!(await this.prisma.tenant.count({ where: { primaryAdminId: id } }))) this.assertMayGiveRole(u, target.role ?? "MEMBER");
      if (target.role !== "MEMBER" && sensitive) await this.assertNotStronger(u, target);
    }
    if (sensitive && (await this.prisma.tenant.count({ where: { primaryAdminId: id } }))) throw new ForbiddenException("This is the primary Super Admin of your organisation. Only they can hand over ownership, and only then can the account be changed.");
    return target;
  }

  /** Nobody takes over, through a password reset for example, an administrator who can do more than they can. */
  private async assertNotStronger(u: AuthUser, target: User) {
    const theirs = await this.catalog.accessOf(await this.tenant(u.tenantId as string), target);
    const scope = await workspaceScope(this.prisma, u);
    const wider = scope && (target.manageScope === "ORG" || target.managedTeamIds.some((x) => !scope.includes(x)));
    if (wider || Object.values(theirs).some((f) => givesMore(f.key, f, u.access[f.key]))) throw new ForbiddenException(`${target.name} has more access than you. Ask a Super Admin.`);
  }

  /** Whether the person who sent an invitation could still add that person today. Null: no. */
  async invitationSender(inv: { createdById: string; tenantId: string; level: string; workspaceId: string | null }): Promise<AuthUser | null> {
    const s = await this.prisma.user.findFirst({ where: { id: inv.createdById, tenantId: inv.tenantId, status: "ACTIVE" }, include: { tenant: { include: { plan: true } }, workspace: true } });
    if (!s) return null;
    const u = await this.catalog.principal(s, { id: "background", stage: "FULL" });
    const role = inv.level === "super" ? "SUPER_ADMIN" : inv.level === "admin" ? "ADMIN" : "MEMBER";
    try {
      if (!atLeast(u.access.users?.level ?? "none", "edit")) return null;
      if (!allowsAction(u.access.users, "create")) return null;
      this.assertMayGiveRole(u, role);
      await this.checkTeam(u, role, inv.workspaceId);
      return u;
    } catch { return null; }
  }

  /** The Console Admin as the highest administrator of one organisation. */
  async asConsole(u: AuthUser, tenantId: string): Promise<AuthUser> {
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, include: { plan: true } });
    if (!t || !u.isPlatform) throw new NotFoundException("Client not found");
    return { ...u, tenantId, level: "super", isPlatform: false, asConsole: true, workspaceId: null, manageScope: "ORG", managedTeamIds: [], mayManageAdmins: true, mayManageSuperAdmins: true, isPrimary: false, access: effectiveAccess(await this.catalog.featuresOf(t), this.catalog.allocation(t), null) };
  }

  /** Tells open browser tabs that this person's role, access or team changed, so the menu follows at once. */
  refresh(ids: string[]) { this.events.publish(ids, "access", {}); }
  async refreshOrganisation(tenantId: string) {
    this.refresh((await this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE" }, select: { id: true } })).map((x) => x.id));
  }

  endSessions = (tx: Prisma.TransactionClient, where: Prisma.UserWhereInput) => tx.session.updateMany({ where: { user: where, revokedAt: null }, data: { revokedAt: new Date() } });

  roleLabel = (r: OrgRole | null) => LEVEL_LABEL[levelOfRole(r ?? "MEMBER")];
}
