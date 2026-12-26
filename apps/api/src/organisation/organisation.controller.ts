import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { Prisma, type OrgRole } from "@prisma/client";
import * as argon2 from "argon2";
import { defaultGrants, ORG_ROLES, PDF_THEMES, roleGrants, validateGrants, type Grants, type StaffLevel } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import { CurrentUser, RequireFeature, SuperOnly } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { createPendingUser } from "../common/users";
import { ActivationService, type InvitationState } from "../auth/activation.service";
import { workspaceScope } from "../common/scope";
import { seats, takeSeat, withTeamsBelow } from "../common/organisation";
import { logoAddress, logoBody, storeLogo } from "../documents/logo";
import { DesignService } from "../design/design.service";
import { NotifyService } from "../notifications/notify.service";
import { OWN_PHONE, phoneFor, tellChanged } from "../people/phone";
import { adminRights, grantSchema, PeopleService } from "./people.service";

const roleEnum = z.enum(ORG_ROLES);
const short = (n: number) => z.string().trim().max(n).nullable().optional();
const profile = { title: short(80), department: short(80), employeeCode: short(40), phone: short(40) };

/** Tabs of the user directory. "All" and the role tabs leave out archived accounts, which have their own tab. */
const VIEWS: Record<string, Prisma.UserWhereInput> = {
  all: { status: { not: "ARCHIVED" } },
  super_admins: { status: { not: "ARCHIVED" }, role: "SUPER_ADMIN" },
  admins: { status: { not: "ARCHIVED" }, role: "ADMIN" },
  members: { status: { not: "ARCHIVED" }, role: "MEMBER" },
  active: { status: "ACTIVE", activatedAt: { not: null } },
  invited: { status: "ACTIVE", activatedAt: null },
  inactive: { status: "INACTIVE" },
  archived: { status: "ARCHIVED" },
};
const SORTS: Record<string, (d: "asc" | "desc") => Prisma.UserOrderByWithRelationInput[]> = {
  name: (d) => [{ name: d }], email: (d) => [{ email: d }], role: (d) => [{ role: d }, { name: "asc" }], status: (d) => [{ status: d }, { name: "asc" }],
  team: (d) => [{ workspace: { name: d } }, { name: "asc" }], number: (d) => [{ userNo: d }], created: (d) => [{ createdAt: d }], lastLogin: (d) => [{ lastLoginAt: { sort: d, nulls: "last" } }],
};

/**
 * The organisation as its Super Admins run it: one directory of people, three roles, optional teams, access per role
 * and per person. The Console decides the capabilities and the number of active users; everything here is the client's own choice.
 */
@Controller("org")
export class OrganisationController {
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService, private people: PeopleService, private activation: ActivationService, private design: DesignService, private notify: NotifyService) {}

  private tenant = (u: AuthUser) => this.people.tenant(u.tenantId as string);
  private loginUrl = (slug: string) => `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/w/${slug}`;

  // ---------------- Subscription ----------------
  @RequireFeature("users", "view")
  @Get("capacity")
  async capacity(@CurrentUser() u: AuthUser) {
    const t = await this.tenant(u);
    const s = await seats(this.prisma, this.catalog, t);
    if (u.level !== "super") return { seats: { capacity: s.capacity, active: s.active, available: s.available, overCapacity: s.overCapacity } };
    const roles = await this.prisma.user.groupBy({ by: ["role"], where: { tenantId: t.id, status: "ACTIVE" }, _count: true });
    const n = (r: OrgRole) => roles.find((x) => x.role === r)?._count ?? 0;
    return {
      plan: t.plan ? { name: t.plan.name, billingCycle: t.plan.billingCycle } : null, status: t.status, validUntil: t.validUntil, trialEndsAt: t.trialEndsAt,
      limits: this.catalog.limits(t), seats: s, roles: { superAdmins: n("SUPER_ADMIN"), admins: n("ADMIN"), members: n("MEMBER") },
      teams: await this.prisma.workspace.count({ where: { tenantId: t.id, archivedAt: null } }),
    };
  }

  /** The capabilities this organisation received from the Console. */
  @RequireFeature("users", "view")
  @Get("features")
  async features(@CurrentUser() u: AuthUser) {
    const t = await this.tenant(u);
    const allocated = new Set(this.catalog.allocation(t));
    const [catalog, modules] = await Promise.all([this.catalog.features(), this.prisma.featureModule.findMany({ orderBy: { sortOrder: "asc" } })]);
    return {
      modules,
      // `mine` is the most this user may hand out.
      features: catalog.filter((f) => f.enabled && allocated.has(f.key)).map((f) => ({ ...f, state: f.locked ? "locked" : f.implemented ? "active" : "not_live", mine: u.access[f.key]?.level ?? "none" })),
    };
  }

  // ---------------- Access per role ----------------
  @RequireFeature("users", "view")
  @Get("role-access")
  async roleAccess(@CurrentUser() u: AuthUser) {
    const t = await this.tenant(u);
    const [catalog, alloc, stored] = [await this.catalog.features(), this.catalog.allocation(t), t.roleAccess as Partial<Record<StaffLevel, Grants>>];
    const of = (l: StaffLevel) => ({ access: roleGrants(catalog, alloc, l, stored), builtIn: defaultGrants(catalog, alloc, l), changed: Object.keys(stored[l] ?? {}) });
    return { admin: of("admin"), member: of("member") };
  }

  /** Changes what everyone with a role starts with. People with their own setting for a feature keep it. */
  @SuperOnly()
  @Put("role-access/:level")
  async setRoleAccess(@CurrentUser() u: AuthUser, @Param("level") levelIn: string, @Body() body: unknown) {
    const level = parse(z.enum(["admin", "member"]), levelIn);
    const { access } = parse(z.object({ access: grantSchema }), body);
    const t = await this.tenant(u);
    const [catalog, alloc] = [await this.catalog.features(), this.catalog.allocation(t)];
    const stored = t.roleAccess as Partial<Record<StaffLevel, Grants>>;
    const builtIn = defaultGrants(catalog, alloc, level);
    const same = (a?: Grants[string], b?: Grants[string]) => (a?.level ?? "none") === (b?.level ?? "none") && (a?.level === undefined || b?.level === undefined || a.visibility === b.visibility);
    // Only differences from the built-in defaults are stored, so later capabilities still get a sensible start.
    const next = Object.fromEntries(Object.entries(access).filter(([k, g]) => !same(g, builtIn[k])));
    const changed = Object.fromEntries(Object.entries(next).filter(([k, g]) => !same(g, stored[level]?.[k]) || !stored[level]?.[k]));
    const check = validateGrants(catalog, alloc, level, changed);
    if (!check.ok) throw new BadRequestException({ message: "Some features cannot be given to this role", problems: check.problems });
    await this.prisma.tenant.update({ where: { id: t.id }, data: { roleAccess: { ...stored, [level]: next } as object } });
    await this.audit.log(u, "role.access_changed", { entityType: "role", entityId: level, before: stored[level] ?? {}, after: next });
    await this.people.refreshOrganisation(t.id);
    return this.roleAccess(u);
  }

  // ---------------- Teams ----------------
  @RequireFeature("users", "view")
  @Get("teams")
  async teams(@CurrentUser() u: AuthUser) {
    const scope = await workspaceScope(this.prisma, u);
    const tenantId = u.tenantId as string;
    const list = await this.prisma.workspace.findMany({
      where: { tenantId, ...(scope ? { id: { in: scope } } : {}) },
      include: { _count: { select: { users: { where: { status: "ACTIVE" } } } }, parent: { select: { id: true, name: true } } }, orderBy: { name: "asc" },
    });
    const [rfqs, bids, admins] = await Promise.all([
      this.prisma.rfq.groupBy({ by: ["workspaceId"], where: { tenantId }, _count: true }),
      this.prisma.bid.groupBy({ by: ["workspaceId"], where: { tenantId }, _count: true }),
      this.prisma.user.findMany({ where: { tenantId, role: "ADMIN", status: "ACTIVE" }, select: { id: true, name: true, workspaceId: true, managedTeamIds: true } }),
    ]);
    return list.map((w) => ({
      id: w.id, name: w.name, kind: w.kind, description: w.description, theme: w.theme, shareRecords: w.shareRecords, parent: w.parent, archived: !!w.archivedAt, createdAt: w.createdAt,
      admins: admins.filter((a) => a.workspaceId === w.id || a.managedTeamIds.includes(w.id)).map((a) => ({ id: a.id, name: a.name })),
      users: w._count.users, rfqs: rfqs.find((r) => r.workspaceId === w.id)?._count ?? 0, bids: bids.find((b) => b.workspaceId === w.id)?._count ?? 0,
    }));
  }

  private teamSchema = z.object({
    name: z.string().trim().min(2, "Enter a name").max(80), kind: z.enum(["TEAM", "DEPARTMENT", "WORKSPACE"]).default("TEAM"),
    description: z.string().trim().max(500).nullable().optional(), parentId: z.string().uuid().nullable().optional(), theme: z.string().max(40).nullable().optional(), shareRecords: z.boolean().optional(),
  });

  private async checkParent(tenantId: string, parentId: string, self?: string) {
    if (!(await this.prisma.workspace.findFirst({ where: { id: parentId, tenantId, archivedAt: null } }))) throw new BadRequestException("Choose an existing team");
    if (self && (await withTeamsBelow(this.prisma, tenantId, [self])).includes(parentId)) throw new BadRequestException("A team cannot sit under itself or one of its own sub-teams");
  }
  private async checkName(tenantId: string, name: string, self?: string) {
    if (await this.prisma.workspace.findFirst({ where: { tenantId, name: { equals: name, mode: "insensitive" }, ...(self ? { id: { not: self } } : {}) } })) throw new BadRequestException({ message: "A team with this name already exists", fields: [{ path: "name", message: "Already in use" }] });
  }

  @SuperOnly()
  @Post("teams")
  async createTeam(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(this.teamSchema, body);
    const tenantId = u.tenantId as string;
    if (b.parentId) await this.checkParent(tenantId, b.parentId);
    await this.checkName(tenantId, b.name);
    const w = await this.prisma.workspace.create({ data: { ...b, tenantId } });
    await this.audit.log(u, "team.created", { entityType: "team", entityId: w.id, details: { name: b.name, kind: b.kind } });
    return w;
  }

  @SuperOnly()
  @Patch("teams/:id")
  async updateTeam(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(this.teamSchema.partial(), body);
    // A default must not overwrite the stored kind when the field was not sent.
    const data = { ...b, kind: (body as { kind?: unknown })?.kind === undefined ? undefined : b.kind };
    const tenantId = u.tenantId as string;
    const w = await this.prisma.workspace.findFirst({ where: { id, tenantId } });
    if (!w) throw new NotFoundException("Team not found");
    if (b.parentId) await this.checkParent(tenantId, b.parentId, id);
    if (b.name) await this.checkName(tenantId, b.name, id);
    const updated = await this.prisma.workspace.update({ where: { id }, data });
    await this.audit.log(u, "team.updated", { entityType: "team", entityId: id, before: { name: w.name, kind: w.kind, parentId: w.parentId, shareRecords: w.shareRecords }, after: data });
    return updated;
  }

  /** Archiving a team keeps its records and its people. They simply have no team until someone gives them another one. */
  @SuperOnly()
  @Post("teams/:id/archive")
  @HttpCode(200)
  async archiveTeam(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ archived: z.boolean() }), body);
    const w = await this.prisma.workspace.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!w) throw new NotFoundException("Team not found");
    await this.prisma.workspace.update({ where: { id }, data: { archivedAt: b.archived ? new Date() : null } });
    await this.audit.log(u, b.archived ? "team.archived" : "team.restored", { entityType: "team", entityId: id, details: { name: w.name } });
    this.people.refresh((await this.prisma.user.findMany({ where: { workspaceId: id }, select: { id: true } })).map((x) => x.id));
    return { ok: true };
  }

  // ---------------- User directory ----------------
  @RequireFeature("users", "view")
  @Get("users")
  async users(@CurrentUser() u: AuthUser, @Query() q: Record<string, string | undefined>) {
    const f = parse(z.object({
      view: z.enum(["all", "super_admins", "admins", "members", "active", "invited", "inactive", "archived"]).default("all"), q: z.string().trim().max(120).optional(), team: z.string().optional(),
      sort: z.enum(["name", "email", "role", "status", "team", "number", "created", "lastLogin"]).default("name"), dir: z.enum(["asc", "desc"]).default("asc"),
      page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(500).default(50),
    }), q);
    const seen = await this.people.visible(u);
    const c = f.q ? { contains: f.q, mode: "insensitive" as const } : null;
    const teams = f.team && f.team !== "none" ? await withTeamsBelow(this.prisma, u.tenantId as string, [f.team]) : null;
    const where: Prisma.UserWhereInput = { AND: [seen, VIEWS[f.view], ...(f.team === "none" ? [{ workspaceId: null }] : teams ? [{ workspaceId: { in: teams } }] : []), ...(c ? [{ OR: [{ name: c }, { email: c }, { username: c }, { title: c }, { department: c }, { employeeCode: c }, { workspace: { name: c } }, ...(/^\d{1,9}$/.test(f.q as string) ? [{ userNo: Number(f.q) }] : [])] }] : [])] };
    const [total, rows, t, ...counts] = await Promise.all([
      this.prisma.user.count({ where }),
      this.prisma.user.findMany({ where, include: { workspace: { select: { id: true, name: true, kind: true, archivedAt: true } }, ...OWN_PHONE }, orderBy: [...SORTS[f.sort](f.dir), { id: "asc" }], skip: (f.page - 1) * f.pageSize, take: f.pageSize }),
      this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string }, select: { primaryAdminId: true } }),
      ...Object.values(VIEWS).map((v) => this.prisma.user.count({ where: { AND: [seen, v] } })),
    ]);
    return { total, page: f.page, pageSize: f.pageSize, counts: Object.fromEntries(Object.keys(VIEWS).map((k, i) => [k, counts[i]])), items: await this.withInvitations(rows.map((x) => this.present(x, t.primaryAdminId))) };
  }

  /** Adds how the invitation of people who have not activated their account yet is doing. */
  private async withInvitations<T extends { id: string; activatedAt: Date | null }>(rows: T[]): Promise<(T & { invitation: InvitationState | null })[]> {
    const states = await this.activation.states(rows.filter((x) => !x.activatedAt).map((x) => x.id));
    return rows.map((x) => ({ ...x, invitation: states.get(x.id) ?? null }));
  }

  private present(x: Prisma.UserGetPayload<{ include: { workspace: { select: { id: true; name: true; kind: true; archivedAt: true } } } & typeof OWN_PHONE }>, primaryAdminId: string | null) {
    return {
      id: x.id, number: x.userNo, name: x.name, email: x.email, username: x.username, title: x.title, department: x.department, employeeCode: x.employeeCode, ...phoneFor(x), role: x.role, primary: x.id === primaryAdminId,
      team: x.workspace ? { id: x.workspace.id, name: x.workspace.name, kind: x.workspace.kind, archived: !!x.workspace.archivedAt } : null, status: x.status, archivedAt: x.archivedAt,
      manageScope: x.manageScope, managedTeamIds: x.managedTeamIds, mayManageAdmins: x.mayManageAdmins, mayManageSuperAdmins: x.mayManageSuperAdmins, ownAccess: Object.keys(x.access as object).length,
      activatedAt: x.activatedAt, mfaEnabled: x.mfaEnabled, locked: !!(x.lockedUntil && x.lockedUntil > new Date()), lastLoginAt: x.lastLoginAt, createdAt: x.createdAt,
    };
  }

  private async find(u: AuthUser, id: string) {
    const x = await this.prisma.user.findFirst({ where: { AND: [{ id }, await this.people.visible(u)] }, include: { workspace: { select: { id: true, name: true, kind: true, archivedAt: true } }, ...OWN_PHONE } });
    if (!x) throw new NotFoundException("User not found");
    return x;
  }

  /** One person with everything that decides what they can do. */
  @RequireFeature("users", "view")
  @Get("users/:id")
  async user(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const x = await this.find(u, id);
    const t = await this.tenant(u);
    const names = new Map((await this.prisma.user.findMany({ where: { tenantId: t.id, id: { in: [x.createdById, x.archivedById].filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    // The same rules the actions use, so the screen offers only what will work.
    const allowed = async (sensitive: boolean) => u.access.users?.level === "edit" || u.access.users?.level === "full" ? this.people.manageable(u, id, sensitive).then(() => true, () => false) : false;
    const [edit, manage] = [await allowed(false), await allowed(true)];
    return {
      ...(await this.withInvitations([this.present(x, t.primaryAdminId)]))[0], createdBy: names.get(x.createdById ?? "") ?? null, archivedBy: names.get(x.archivedById ?? "") ?? null,
      access: x.access, roleAccess: await this.catalog.grantsOf(t, { role: x.role, access: {} }), effective: await this.catalog.accessOf(t, x), rights: { edit, manage },
      sessions: await this.prisma.session.count({ where: { userId: id, revokedAt: null, expiresAt: { gt: new Date() } } }),
    };
  }

  @RequireFeature("users", "view")
  @Get("users/:id/activity")
  async activity(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.find(u, id);
    const [rows, logins] = await Promise.all([
      this.prisma.auditLog.findMany({ where: { tenantId: u.tenantId as string, OR: [{ actorId: id }, { entityType: "user", entityId: id }] }, orderBy: { at: "desc" }, take: 100 }),
      this.prisma.loginEvent.findMany({ where: { userId: id }, orderBy: { at: "desc" }, take: 25, select: { at: true, success: true, reason: true, ip: true, userAgent: true } }),
    ]);
    // What was done to the account is shown in full. What the person did in the business is shown by name only.
    return { events: rows.map((r) => { const account = r.entityType === "user" && r.entityId === id; return { id: r.id.toString(), at: r.at, action: r.action, by: r.actorName ?? r.actorEmail, own: r.actorId === id, ...(account ? { before: r.before, after: r.after, details: r.details } : {}) }; }), logins };
  }

  @RequireFeature("users", "edit")
  @Post("users")
  async createUser(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({
      name: z.string().trim().min(2, "Enter the person's name").max(120), email: z.string().trim().toLowerCase().email("Enter a valid email"),
      role: roleEnum.default("MEMBER"), workspaceId: z.string().uuid().nullable().optional(), ...profile,
    }).extend(adminRights.shape), body);
    this.people.assertMayGiveRole(u, b.role);
    const workspaceId = await this.people.checkTeam(u, b.role, b.workspaceId);
    const rights = await this.people.checkAdminRights(u, b.role, b);
    const access = await this.people.startingAccess(u, b.role);
    if (await this.prisma.user.findUnique({ where: { email: b.email } })) throw new BadRequestException({ message: "Someone already uses this email", fields: [{ path: "email", message: "Already in use" }] });
    const t = await this.tenant(u);
    const created = await this.prisma.$transaction(async (tx) => {
      await takeSeat(tx, this.catalog, t.id);
      return createPendingUser(tx, { tenantId: t.id, email: b.email, name: b.name, role: b.role, workspaceId, access: access as object, ...rights, title: b.title || null, department: b.department || null, employeeCode: b.employeeCode || null, phone: b.phone || null, createdById: u.id });
    }).catch(async (e: unknown) => { throw (await this.prisma.user.findUnique({ where: { email: b.email } })) ? new BadRequestException({ message: "Someone already uses this email", fields: [{ path: "email", message: "Already in use" }] }) : e; });
    await this.audit.log(u, "user.created", { entityType: "user", entityId: created.id, details: { email: created.email, role: b.role, workspaceId, ...rights } });
    return { id: created.id, username: created.email, loginUrl: this.loginUrl(t.slug), invitation: await this.activation.invite(created.id, u) };
  }

  /** Sends the invitation again with a new link. The earlier link stops working. */
  @RequireFeature("users", "edit")
  @Post("users/:id/invitation/resend")
  @HttpCode(200)
  async resendInvitation(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.people.manageable(u, id);
    return this.activation.resend(id, u);
  }

  /** Withdraws an invitation: the link stops working and the place is free again. The account stays, inactive. */
  @RequireFeature("users", "edit")
  @Post("users/:id/invitation/revoke")
  @HttpCode(200)
  async revokeInvitation(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const target = await this.people.manageable(u, id);
    if (target.activatedAt) throw new BadRequestException("This person has already activated their account. Deactivate it instead.");
    await this.activation.withdraw(id, u);
    if (target.status === "ACTIVE") await this.changeStatus(id, target.tenantId as string, "INACTIVE");
    return { ok: true };
  }

  /** What follows from opening or closing an account: people who never activated theirs get or lose an invitation, everyone else is told. */
  private async tell(u: AuthUser, target: { id: string; activatedAt: Date | null }, active: boolean) {
    if (target.activatedAt) return this.activation.tellStatus(target.id, active, "account");
    if (active) await this.activation.invite(target.id, u); else await this.activation.withdraw(target.id, u);
  }

  /** Name, contact details and team. Role, status and access have their own actions. */
  @RequireFeature("users", "edit")
  @Patch("users/:id")
  async updateUser(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ name: z.string().trim().min(2).max(120).optional(), workspaceId: z.string().uuid().nullable().optional(), ...profile }).strict(), body);
    const target = await this.people.manageable(u, id, b.workspaceId !== undefined);
    if (b.workspaceId && target.role === "SUPER_ADMIN") throw new BadRequestException("Super Admins cover the whole organisation, so they have no team");
    if (b.workspaceId !== undefined) b.workspaceId = await this.people.checkTeam(u, target.role ?? "MEMBER", b.workspaceId);
    // A phone number the person entered themselves is theirs: administrators cannot replace it.
    const own = b.phone !== undefined ? await this.prisma.profile.findUnique({ where: { userId: id }, select: { ownPhone: true } }) : null;
    if (own?.ownPhone) delete b.phone;
    await this.prisma.user.update({ where: { id }, data: b });
    const keys = Object.keys(b) as (keyof typeof b)[];
    await this.audit.log(u, "user.updated", { entityType: "user", entityId: id, before: Object.fromEntries(keys.map((k) => [k, target[k]])), after: b });
    await tellChanged(this.notify, u, id, target, b);
    this.people.refresh([id]);
    return { ok: true };
  }

  /** Changes the role, or an Admin's reach. A new role starts with that role's access; earlier individual changes end. */
  @RequireFeature("users", "edit")
  @Put("users/:id/role")
  async setRole(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ role: roleEnum, workspaceId: z.string().uuid().nullable().optional() }).extend(adminRights.shape), body);
    const target = await this.people.manageable(u, id);
    this.people.assertMayGiveRole(u, b.role);
    const changed = target.role !== b.role;
    const workspaceId = b.workspaceId !== undefined || changed ? await this.people.checkTeam(u, b.role, b.workspaceId !== undefined ? b.workspaceId : target.workspaceId) : target.workspaceId;
    const rights = await this.people.checkAdminRights(u, b.role, b, target);
    await this.prisma.user.update({ where: { id }, data: { role: b.role, workspaceId, ...rights, ...(changed ? { access: (await this.people.startingAccess(u, b.role)) as object } : {}) } });
    const pick = (x: object) => Object.fromEntries(["role", "workspaceId", "manageScope", "managedTeamIds", "mayManageAdmins", "mayManageSuperAdmins", ...(changed ? ["access"] : [])].map((k) => [k, (x as Record<string, unknown>)[k]]));
    await this.audit.log(u, changed ? "user.role_changed" : "user.admin_rights_changed", { entityType: "user", entityId: id, before: pick(target), after: pick(await this.prisma.user.findUniqueOrThrow({ where: { id } })) });
    this.people.refresh([id]);
    return { ok: true };
  }

  /** Replaces a person's individual access. What is not listed follows the role. */
  @RequireFeature("users", "edit")
  @Put("users/:id/access")
  async setAccess(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { access } = parse(z.object({ access: grantSchema }), body);
    const target = await this.people.manageable(u, id);
    await this.people.checkAccess(u, target, access);
    await this.prisma.user.update({ where: { id }, data: { access: access as object } });
    await this.audit.log(u, "user.access_changed", { entityType: "user", entityId: id, before: target.access, after: access });
    this.people.refresh([id]);
    return this.user(u, id);
  }

  /** The same changes for several people at once, on top of what they have. Either all of them change or none. */
  @RequireFeature("users", "edit")
  @Post("users/access")
  @HttpCode(200)
  async applyAccess(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ userIds: z.array(z.string().uuid()).min(1).max(500), access: grantSchema, reset: z.boolean().default(false) }), body);
    const updates = [];
    for (const id of new Set(b.userIds)) {
      const target = await this.people.manageable(u, id);
      const access = b.reset ? b.access : { ...(target.access as unknown as Grants), ...b.access };
      await this.people.checkAccess(u, target, access);
      updates.push({ target, access });
    }
    await this.prisma.$transaction(updates.map((x) => this.prisma.user.update({ where: { id: x.target.id }, data: { access: x.access as object } })));
    for (const x of updates) await this.audit.log(u, "user.access_changed", { entityType: "user", entityId: x.target.id, before: x.target.access, after: x.access, details: { together: updates.length } });
    this.people.refresh(updates.map((x) => x.target.id));
    return { updated: updates.length };
  }

  @RequireFeature("users", "edit")
  @Post("users/:id/status")
  @HttpCode(200)
  async setStatus(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ active: z.boolean() }), body);
    const target = await this.people.manageable(u, id);
    if (target.status === "ARCHIVED") throw new BadRequestException("This account is archived. Restore it first.");
    if (b.active === (target.status === "ACTIVE")) return { ok: true };
    await this.changeStatus(id, target.tenantId as string, b.active ? "ACTIVE" : "INACTIVE");
    await this.audit.log(u, b.active ? "user.activated" : "user.deactivated", { entityType: "user", entityId: id, before: { status: target.status }, after: { status: b.active ? "ACTIVE" : "INACTIVE" } });
    await this.tell(u, target, b.active);
    return { ok: true };
  }

  /** "Delete" for a person: the account closes and frees its seat, everything they did stays, and it can be restored. */
  @RequireFeature("users", "edit")
  @Post("users/:id/archive")
  @HttpCode(200)
  async archiveUser(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ archived: z.boolean(), reason: z.string().trim().max(500).optional() }), body);
    const target = await this.people.manageable(u, id);
    if (b.archived === (target.status === "ARCHIVED")) return { ok: true };
    await this.changeStatus(id, target.tenantId as string, b.archived ? "ARCHIVED" : "ACTIVE", b.archived ? u.id : null);
    await this.audit.log(u, b.archived ? "user.archived" : "user.restored", { entityType: "user", entityId: id, before: { status: target.status }, after: { status: b.archived ? "ARCHIVED" : "ACTIVE" }, details: { name: target.name, email: target.email, reason: b.reason } });
    await this.tell(u, target, !b.archived);
    return { ok: true };
  }

  private async changeStatus(id: string, tenantId: string, status: "ACTIVE" | "INACTIVE" | "ARCHIVED", archivedById: string | null = null) {
    await this.prisma.$transaction(async (tx) => {
      if (status === "ACTIVE") await takeSeat(tx, this.catalog, tenantId);
      await tx.user.update({ where: { id }, data: { status, archivedAt: status === "ARCHIVED" ? new Date() : null, archivedById } });
      if (status !== "ACTIVE") await this.people.endSessions(tx, { id });
    });
    this.people.refresh([id]);
  }

  /** The old password stops working and the person gets a link by e-mail to choose a new one. */
  @RequireFeature("users", "edit")
  @Post("users/:id/reset-password")
  async resetPassword(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const target = await this.people.manageable(u, id);
    const link = await this.activation.resetPassword(id, u);
    await this.audit.log(u, "user.password_reset", { entityType: "user", entityId: id });
    return { username: target.email, link };
  }

  @RequireFeature("users", "edit")
  @Post("users/:id/revoke-sessions")
  async revokeSessions(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.people.manageable(u, id);
    const r = await this.prisma.$transaction((tx) => this.people.endSessions(tx, { id }));
    await this.audit.log(u, "user.sessions_revoked", { entityType: "user", entityId: id, details: { count: r.count } });
    return { revoked: r.count };
  }

  @RequireFeature("users", "edit")
  @Post("users/:id/unlock")
  async unlock(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.people.manageable(u, id);
    await this.prisma.user.update({ where: { id }, data: { failedLogins: 0, lockedUntil: null } });
    await this.audit.log(u, "user.unlocked", { entityType: "user", entityId: id });
    return { ok: true };
  }

  /** Hands the organisation to another Super Admin. Only the present owner can do this, with their password. */
  @SuperOnly()
  @Post("ownership/transfer")
  @HttpCode(200)
  async transfer(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ userId: z.string().uuid(), password: z.string().min(1, "Enter your password").max(256) }), body);
    if (!u.isPrimary) throw new ForbiddenException("Only the primary Super Admin can hand over ownership");
    const me = await this.prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    if (!(await argon2.verify(me.passwordHash, b.password))) throw new BadRequestException({ message: "Your password is not correct", fields: [{ path: "password", message: "Not correct" }] });
    const next = await this.prisma.user.findFirst({ where: { id: b.userId, tenantId: u.tenantId as string, role: "SUPER_ADMIN", status: "ACTIVE", activatedAt: { not: null } } });
    if (!next || next.id === u.id) throw new BadRequestException("Choose another active Super Admin");
    await this.prisma.tenant.update({ where: { id: u.tenantId as string }, data: { primaryAdminId: next.id } });
    await this.audit.log(u, "organisation.ownership_transferred", { entityType: "user", entityId: next.id, before: { primaryAdminId: u.id }, after: { primaryAdminId: next.id } });
    this.people.refresh([u.id, next.id]);
    return { ok: true };
  }

  // ---------------- Branding and settings ----------------
  @Get("settings")
  async getSettings(@CurrentUser() u: AuthUser) {
    if (!u.tenantId) throw new ForbiddenException("No organisation");
    const t = await this.tenant(u);
    return { name: t.name, slug: t.slug, branding: t.branding, settings: t.settings, plan: t.plan?.name ?? null, validUntil: t.validUntil, status: t.status };
  }

  @RequireFeature("branding", "edit")
  @Put("settings")
  async putSettings(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({
      branding: z.object({ displayName: z.string().trim().max(120).optional(), accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), secondary: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional().or(z.literal("")), tagline: z.string().trim().max(160).optional(), social: z.array(z.object({ network: z.string().max(30), url: z.string().trim().url("Enter full web addresses for social profiles").max(300).refine((v) => /^https?:/i.test(v), "Use a web address") })).max(10).optional(), logoUrl: logoAddress.optional(), theme: z.string().max(40).optional(), address: z.string().trim().max(400).optional(), email: z.string().trim().email().max(200).optional().or(z.literal("")), phone: z.string().trim().max(60).optional(), website: z.string().trim().max(200).optional(), taxId: z.string().trim().max(60).optional() }).optional(),
      settings: z.object({ defaultCurrency: z.string().length(3).toUpperCase().optional(), minMarginPercent: z.number().min(0).max(99).optional(), maxDiscountPercent: z.number().min(0).max(100).optional(), quoteValidityDays: z.number().int().min(1).max(365).optional(), pdfTheme: z.enum(PDF_THEMES.map((t) => t.key) as [string, ...string[]]).optional() }).optional(),
    }), body);
    const t = await this.tenant(u);
    const updated = await this.prisma.tenant.update({ where: { id: t.id }, data: { branding: { ...(t.branding as object), ...(b.branding ?? {}) }, settings: { ...(t.settings as object), ...(b.settings ?? {}) } } });
    await this.audit.log(u, "organisation.settings_updated", { entityType: "tenant", entityId: t.id, details: b });
    if (b.branding) await this.brandingChanged(u, updated.branding);
    return { branding: updated.branding, settings: updated.settings };
  }

  /** Keeps the earlier branding in the history and makes every linked e-mail template again. */
  private async brandingChanged(u: AuthUser, branding: unknown) {
    const tenantId = u.tenantId as string; const n = await this.prisma.designVersion.count({ where: { tenantId, entity: "BRANDING" } });
    await this.design.version(u, "BRANDING", tenantId, n + 1, "Branding", "SAVED", branding); await this.design.refreshTemplates(tenantId);
  }

  /** The organisation's own logo: app, e-mails and the left side of quotations. */
  @RequireFeature("branding", "edit")
  @Put("logo")
  async logo(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const { dataBase64 } = parse(logoBody, body);
    const t = await this.tenant(u);
    const logoUrl = dataBase64 ? await storeLogo(this.prisma, t.id, u.id, dataBase64) : "";
    const branding = { ...(t.branding as object), logoUrl };
    await this.prisma.tenant.update({ where: { id: t.id }, data: { branding } }); await this.brandingChanged(u, branding);
    await this.audit.log(u, logoUrl ? "organisation.logo_uploaded" : "organisation.logo_removed", { entityType: "tenant", entityId: t.id });
    return { logoUrl };
  }

  @RequireFeature("audit", "view")
  @Get("audit")
  async auditLog(@CurrentUser() u: AuthUser, @Query("q") q?: string, @Query("entityId") entityId?: string) {
    const scope = await workspaceScope(this.prisma, u);
    const actorIds = scope ? (await this.prisma.user.findMany({ where: await this.people.visible(u), select: { id: true } })).map((x) => x.id) : null;
    const rows = await this.prisma.auditLog.findMany({
      where: {
        tenantId: u.tenantId as string,
        ...(actorIds ? { actorId: { in: actorIds } } : {}),
        ...(entityId ? { entityId } : {}),
        ...(q ? { OR: [{ action: { contains: q, mode: "insensitive" } }, { actorEmail: { contains: q, mode: "insensitive" } }] } : {}),
      },
      orderBy: { at: "desc" },
      take: 200,
    });
    return rows.map((r) => ({ ...r, id: r.id.toString() }));
  }
}
