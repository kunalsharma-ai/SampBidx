import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { Prisma, type OrgRole } from "@prisma/client";
import * as argon2 from "argon2";
import { ACTION_INFO, defaultGrants, featureActions, grantedActions, needsOf, ORG_ROLES, PDF_THEMES, type Grants, type StaffLevel } from "@sampbidx/core";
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
import { adminRights, grantSchema, profile, PeopleService } from "./people.service";
import { AccessService } from "../access/access.service";
import { AccessViews } from "../access/access.views";

const roleEnum = z.enum(ORG_ROLES);
/**
 * The organisation as its Super Admins run it: one directory of people, three roles, optional teams, access per role
 * and per person. The Console decides the capabilities and the number of active users; everything here is the client's own choice.
 */
@Controller("org")
export class OrganisationController {
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService, private people: PeopleService, private activation: ActivationService, private design: DesignService, private accessDesk: AccessService, private views: AccessViews) {}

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

  /** The capabilities this organisation received from the Console. `mine` is the most this user may hand out. */
  @RequireFeature("users", "view")
  @Get("features")
  features(@CurrentUser() u: AuthUser) {
    return this.views.capabilities(u);
  }

  // ---------------- Access per role ----------------
  @RequireFeature("users", "view")
  @Get("role-access")
  async roleAccess(@CurrentUser() u: AuthUser) {
    const t = await this.tenant(u);
    const [catalog, alloc, stored] = [await this.catalog.featuresOf(t), this.catalog.allocation(t), t.roleAccess as Partial<Record<StaffLevel, Grants>>];
    const roles = { admin: await this.catalog.roleGrantsOf(t, "admin"), member: await this.catalog.roleGrantsOf(t, "member") };
    const of = (l: StaffLevel) => ({ access: roles[l], builtIn: defaultGrants(catalog, alloc, l), changed: Object.keys(stored[l] ?? {}) });
    return { admin: of("admin"), member: of("member") };
  }

  /** Changes what everyone with a role starts with. People with their own setting for a feature keep it. */
  @SuperOnly()
  @Put("role-access/:level")
  async setRoleAccess(@CurrentUser() u: AuthUser, @Param("level") levelIn: string, @Body() body: unknown) {
    const level = parse(z.enum(["admin", "member"]), levelIn);
    const { access, reason } = parse(z.object({ access: grantSchema, reason: z.string().trim().max(500).optional() }), body);
    const t = await this.tenant(u);
    await this.accessDesk.setRoleAccess(u, level, access, defaultGrants(await this.catalog.featuresOf(t), this.catalog.allocation(t), level), reason);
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
  users(@CurrentUser() u: AuthUser, @Query() q: Record<string, string | undefined>) {
    return this.views.directory(u, q);
  }

  /** One person with everything that decides what they can do. */
  @RequireFeature("users", "view")
  @Get("users/:id")
  user(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    return this.views.person(u, id);
  }

  @RequireFeature("users", "view")
  @Get("users/:id/activity")
  activity(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    return this.views.personActivity(u, id);
  }

  @RequireFeature("users", "edit")
  @Post("users")
  createUser(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.views.create(u, body);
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
    if (target.status !== "ACTIVE") await this.activation.withdraw(id, u);
    if (target.status === "ACTIVE") await this.accessDesk.apply(u, [id], { kind: "status", status: "INACTIVE" }, "Invitation withdrawn");
    return { ok: true };
  }

  /** Name, contact details and team. Role, status and access have their own actions. */
  @RequireFeature("users", "edit")
  @Patch("users/:id")
  async updateUser(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ name: z.string().trim().min(2).max(120).optional(), workspaceId: z.string().uuid().nullable().optional(), ...profile }).strict(), body);
    const target = await this.people.manageable(u, id, b.workspaceId !== undefined);
    if (b.workspaceId && target.role === "SUPER_ADMIN") throw new BadRequestException("Super Admins cover the whole organisation, so they have no team");
    if (b.workspaceId !== undefined) b.workspaceId = await this.people.checkTeam(u, target.role ?? "MEMBER", b.workspaceId);
    await this.prisma.user.update({ where: { id }, data: b });
    const keys = Object.keys(b) as (keyof typeof b)[];
    await this.audit.log(u, "user.updated", { entityType: "user", entityId: id, before: Object.fromEntries(keys.map((k) => [k, target[k]])), after: b });
    this.people.refresh([id]);
    return { ok: true };
  }

  /** Changes the role, or an Admin's reach. A new role starts with that role's access; earlier individual changes end. */
  @RequireFeature("users", "edit")
  @Put("users/:id/role")
  async setRole(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ role: roleEnum, workspaceId: z.string().uuid().nullable().optional() }).extend(adminRights.shape), body);
    await this.accessDesk.apply(u, [id], { kind: "role", ...b });
    return { ok: true };
  }

  /** Replaces a person's individual access. What is not listed follows the role. */
  @RequireFeature("users", "edit")
  @Put("users/:id/access")
  async setAccess(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { access, reason } = parse(z.object({ access: grantSchema, reason: z.string().trim().max(500).optional() }), body);
    await this.accessDesk.apply(u, [id], { kind: "access", access, replace: true }, reason);
    return this.user(u, id);
  }

  /** The same changes for several people at once, on top of what they have. Either all of them change or none. */
  @RequireFeature("users", "edit")
  @Post("users/access")
  @HttpCode(200)
  async applyAccess(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ userIds: z.array(z.string().uuid()).min(1).max(500), access: grantSchema, reset: z.boolean().default(false) }), body);
    const r = await this.accessDesk.apply(u, b.userIds, { kind: "access", access: b.access, replace: b.reset });
    return { updated: r.people.length };
  }

  @RequireFeature("users", "edit")
  @Post("users/:id/status")
  @HttpCode(200)
  async setStatus(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ active: z.boolean() }), body);
    if ((await this.people.manageable(u, id)).status === "ARCHIVED") throw new BadRequestException("This account is archived. Restore it first.");
    await this.accessDesk.apply(u, [id], { kind: "status", status: b.active ? "ACTIVE" : "INACTIVE" });
    return { ok: true };
  }

  /** "Delete" for a person: the account closes and frees its seat, everything they did stays, and it can be restored. */
  @RequireFeature("users", "edit")
  @Post("users/:id/archive")
  @HttpCode(200)
  async archiveUser(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ archived: z.boolean(), reason: z.string().trim().max(500).optional() }), body);
    if (b.archived === ((await this.people.manageable(u, id)).status === "ARCHIVED")) return { ok: true };
    await this.accessDesk.apply(u, [id], { kind: "status", status: b.archived ? "ARCHIVED" : "ACTIVE" }, b.reason);
    return { ok: true };
  }

  /** The old password stops working and the person gets a link by e-mail to choose a new one. */
  @RequireFeature("users", "edit")
  @Post("users/:id/reset-password")
  async resetPassword(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const target = await this.people.manageable(u, id);
    const link = await this.activation.resetPassword(id, u);
    await this.audit.log(u, "user.password_reset", { entityType: "user", entityId: id });
    await this.accessDesk.note(u, target, "PASSWORD", {}, { passwordReset: true });
    return { username: target.email, link };
  }

  @RequireFeature("users", "edit")
  @Post("users/:id/revoke-sessions")
  async revokeSessions(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const target = await this.people.manageable(u, id);
    const r = await this.prisma.$transaction((tx) => this.people.endSessions(tx, { id }));
    await this.audit.log(u, "user.sessions_revoked", { entityType: "user", entityId: id, details: { count: r.count } });
    await this.accessDesk.note(u, target, "SESSIONS", { open: r.count }, { signedOut: true });
    this.people.refresh([id]);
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
    await this.accessDesk.handOver(u.tenantId as string, u.id, next.id);
    await this.accessDesk.note(u, next, "OWNER", { owner: me.name }, { owner: next.name });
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
