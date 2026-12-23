import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { defaultGrants, effectiveAccess, validateGrants, WorkspaceGrants, ACCESS_LEVELS } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import { CurrentUser, RequireFeature, SuperOnly } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { createUserWithTempPassword, hashPassword } from "../common/users";
import { temporaryPassword } from "../common/crypto";
import { TEMP_PASSWORD_TTL_HOURS } from "../common/constants";
import { workspaceScope } from "../common/scope";

const grantSchema = z.record(z.string(), z.object({ level: z.enum(ACCESS_LEVELS), visibility: z.enum(["visible", "hidden", "locked"]) }));

/** Super Workspace administration: capacity, workspaces, feature distribution, users, branding. */
@Controller("workspace")
export class SuperController {
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService) {}

  private async tenant(u: AuthUser) {
    return this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string }, include: { plan: true } });
  }

  private async usage(tenantId: string) {
    const [managerWorkspaces, executiveWorkspaces, users] = await Promise.all([
      this.prisma.workspace.count({ where: { tenantId, type: "MANAGER", archivedAt: null } }),
      this.prisma.workspace.count({ where: { tenantId, type: "EXECUTIVE", archivedAt: null } }),
      this.prisma.user.count({ where: { tenantId, status: "ACTIVE" } }),
    ]);
    return { managerWorkspaces, executiveWorkspaces, users };
  }

  @SuperOnly()
  @Get("capacity")
  async capacity(@CurrentUser() u: AuthUser) {
    const t = await this.tenant(u);
    const limits = this.catalog.limits(t);
    const usage = await this.usage(t.id);
    return {
      plan: t.plan ? { name: t.plan.name, billingCycle: t.plan.billingCycle } : null,
      status: t.status, validUntil: t.validUntil, trialEndsAt: t.trialEndsAt,
      limits, usage,
      remaining: { managerWorkspaces: Math.max(0, limits.managerWorkspaces - usage.managerWorkspaces), executiveWorkspaces: Math.max(0, limits.executiveWorkspaces - usage.executiveWorkspaces), users: Math.max(0, limits.users - usage.users) },
    };
  }

  /** The features this organisation received from the Console, for the distribution screen. */
  @SuperOnly()
  @Get("features")
  async features(@CurrentUser() u: AuthUser) {
    const t = await this.tenant(u);
    const allocated = new Set(this.catalog.allocation(t));
    const [catalog, modules] = await Promise.all([this.catalog.features(), this.prisma.featureModule.findMany({ orderBy: { sortOrder: "asc" } })]);
    return {
      modules,
      features: catalog.filter((f) => f.enabled && allocated.has(f.key)).map((f) => ({ ...f, state: f.locked ? "locked" : f.implemented ? "active" : "not_live" })),
    };
  }

  @RequireFeature("users", "view")
  @Get("workspaces")
  async workspaces(@CurrentUser() u: AuthUser) {
    const scope = await workspaceScope(this.prisma, u);
    const list = await this.prisma.workspace.findMany({
      where: { tenantId: u.tenantId as string, ...(scope ? { id: { in: scope } } : {}) },
      include: { _count: { select: { users: true } }, parent: { select: { id: true, name: true } } },
      orderBy: [{ type: "asc" }, { name: "asc" }],
    });
    const [rfqs, bids] = await Promise.all([
      this.prisma.rfq.groupBy({ by: ["workspaceId"], where: { tenantId: u.tenantId as string }, _count: true }),
      this.prisma.bid.groupBy({ by: ["workspaceId"], where: { tenantId: u.tenantId as string }, _count: true }),
    ]);
    return list.map((w) => ({
      id: w.id, name: w.name, type: w.type, theme: w.theme, parent: w.parent, archived: !!w.archivedAt, createdAt: w.createdAt, grants: w.grants,
      users: w._count.users, rfqs: rfqs.find((r) => r.workspaceId === w.id)?._count ?? 0, bids: bids.find((b) => b.workspaceId === w.id)?._count ?? 0,
    }));
  }

  @SuperOnly()
  @Post("workspaces")
  async createWorkspace(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ type: z.enum(["MANAGER", "EXECUTIVE"]), name: z.string().trim().min(2, "Enter a workspace name").max(80), parentId: z.string().uuid().nullable().optional(), grants: grantSchema.optional(), theme: z.string().max(40).optional() }), body);
    const t = await this.tenant(u);
    const limits = this.catalog.limits(t);
    const usage = await this.usage(t.id);
    const key = b.type === "MANAGER" ? "managerWorkspaces" : "executiveWorkspaces";
    if (usage[key] >= limits[key]) {
      throw new ForbiddenException(`Your plan allows ${limits[key]} ${b.type === "MANAGER" ? "Bid Manager" : "Bid Executive"} workspace(s) and all are in use. Contact the SampBidX team to increase the limit.`);
    }
    if (b.parentId) {
      if (b.type !== "EXECUTIVE") throw new BadRequestException("Only Bid Executive workspaces can report to a Bid Manager workspace");
      const p = await this.prisma.workspace.findFirst({ where: { id: b.parentId, tenantId: t.id, type: "MANAGER", archivedAt: null } });
      if (!p) throw new BadRequestException("Choose an existing Bid Manager workspace");
    }
    const catalog = await this.catalog.features();
    const allocation = this.catalog.allocation(t);
    const level = b.type === "MANAGER" ? "manager" : "executive";
    const grants = b.grants ?? defaultGrants(catalog, allocation, level);
    const check = validateGrants(catalog, allocation, level, grants);
    if (!check.ok) throw new BadRequestException({ message: "Some features cannot be given to this workspace", problems: check.problems });
    const w = await this.prisma.workspace.create({ data: { tenantId: t.id, type: b.type, name: b.name, parentId: b.parentId ?? null, grants: grants as object, theme: b.theme } });
    await this.audit.log(u, "workspace.created", { entityType: "workspace", entityId: w.id, details: { type: b.type, name: b.name, grants } });
    return w;
  }

  @SuperOnly()
  @Patch("workspaces/:id")
  async updateWorkspace(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ name: z.string().trim().min(2).max(80).optional(), parentId: z.string().uuid().nullable().optional(), grants: grantSchema.optional(), theme: z.string().max(40).nullable().optional() }), body);
    const w = await this.prisma.workspace.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!w) throw new NotFoundException("Workspace not found");
    if (b.parentId) {
      if (w.type !== "EXECUTIVE") throw new BadRequestException("Only Bid Executive workspaces can report to a Bid Manager workspace");
      if (!(await this.prisma.workspace.findFirst({ where: { id: b.parentId, tenantId: u.tenantId as string, type: "MANAGER" } }))) throw new BadRequestException("Choose an existing Bid Manager workspace");
    }
    if (b.grants) {
      const t = await this.tenant(u);
      const check = validateGrants(await this.catalog.features(), this.catalog.allocation(t), w.type === "MANAGER" ? "manager" : "executive", b.grants);
      if (!check.ok) throw new BadRequestException({ message: "Some features cannot be given to this workspace", problems: check.problems });
    }
    const updated = await this.prisma.workspace.update({ where: { id }, data: { name: b.name, parentId: b.parentId, grants: b.grants, theme: b.theme } });
    await this.audit.log(u, b.grants ? "workspace.permissions_changed" : "workspace.updated", { entityType: "workspace", entityId: id, details: { before: { name: w.name, grants: w.grants }, changes: b } });
    return updated;
  }

  /** Apply the same feature set to several workspaces at once. */
  @SuperOnly()
  @Post("workspaces/apply-grants")
  async applyGrants(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ workspaceIds: z.array(z.string().uuid()).min(1), grants: grantSchema, merge: z.boolean().default(true) }), body);
    const t = await this.tenant(u);
    const catalog = await this.catalog.features();
    const allocation = this.catalog.allocation(t);
    const list = await this.prisma.workspace.findMany({ where: { id: { in: b.workspaceIds }, tenantId: t.id } });
    if (list.length !== b.workspaceIds.length) throw new NotFoundException("One or more workspaces were not found");
    const updates = list.map((w) => {
      const grants = b.merge ? { ...(w.grants as unknown as WorkspaceGrants), ...b.grants } : b.grants;
      const check = validateGrants(catalog, allocation, w.type === "MANAGER" ? "manager" : "executive", grants);
      if (!check.ok) throw new BadRequestException({ message: `${w.name}: some features cannot be given`, problems: check.problems });
      return { id: w.id, grants };
    });
    await this.prisma.$transaction(updates.map((x) => this.prisma.workspace.update({ where: { id: x.id }, data: { grants: x.grants } })));
    await this.audit.log(u, "workspace.permissions_bulk_changed", { details: { workspaceIds: b.workspaceIds, grants: b.grants, merge: b.merge } });
    return { updated: updates.length };
  }

  @SuperOnly()
  @Post("workspaces/:id/archive")
  async archiveWorkspace(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ archived: z.boolean() }), body);
    const w = await this.prisma.workspace.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!w) throw new NotFoundException("Workspace not found");
    if (!b.archived) {
      const t = await this.tenant(u);
      const limits = this.catalog.limits(t);
      const usage = await this.usage(t.id);
      const key = w.type === "MANAGER" ? "managerWorkspaces" : "executiveWorkspaces";
      if (usage[key] >= limits[key]) throw new ForbiddenException("No capacity left to restore this workspace");
    }
    await this.prisma.workspace.update({ where: { id }, data: { archivedAt: b.archived ? new Date() : null } });
    if (b.archived) await this.prisma.session.updateMany({ where: { user: { workspaceId: id }, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.audit.log(u, b.archived ? "workspace.archived" : "workspace.restored", { entityType: "workspace", entityId: id });
    return { ok: true };
  }

  /** Preview what a workspace's members can actually do (plan + console + grants combined). */
  @SuperOnly()
  @Get("workspaces/:id/effective")
  async effective(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const w = await this.prisma.workspace.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!w) throw new NotFoundException("Workspace not found");
    const t = await this.tenant(u);
    return effectiveAccess(await this.catalog.features(), this.catalog.allocation(t), { level: w.type === "MANAGER" ? "manager" : "executive", grants: w.grants as unknown as WorkspaceGrants });
  }

  // ---------------- Users ----------------
  private async manageableWorkspaceIds(u: AuthUser): Promise<string[] | null> {
    return workspaceScope(this.prisma, u);
  }

  private async assertCanManage(u: AuthUser, targetId: string) {
    if (targetId === u.id) throw new ForbiddenException("Ask another administrator to change your own account");
    const target = await this.prisma.user.findFirst({ where: { id: targetId, tenantId: u.tenantId as string } });
    if (!target) throw new NotFoundException("User not found");
    if (u.level !== "super") {
      const scope = (await this.manageableWorkspaceIds(u)) ?? [];
      if (target.tenantRole === "SUPER_ADMIN" || !target.workspaceId || !scope.includes(target.workspaceId)) throw new ForbiddenException("You can only manage people in your own workspaces");
    }
    return target;
  }

  @RequireFeature("users", "view")
  @Get("users")
  async users(@CurrentUser() u: AuthUser, @Query("q") q?: string) {
    const scope = await this.manageableWorkspaceIds(u);
    const users = await this.prisma.user.findMany({
      where: { tenantId: u.tenantId as string, ...(scope ? { workspaceId: { in: scope } } : {}), ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { email: { contains: q, mode: "insensitive" } }] } : {}) },
      include: { workspace: { select: { id: true, name: true, type: true } } },
      orderBy: [{ tenantRole: "desc" }, { name: "asc" }],
    });
    return users.map((x) => ({
      id: x.id, name: x.name, email: x.email, title: x.title, department: x.department, employeeCode: x.employeeCode, phone: x.phone, tenantRole: x.tenantRole, workspace: x.workspace, status: x.status,
      mustChangePassword: x.mustChangePassword, mfaEnabled: x.mfaEnabled, locked: !!(x.lockedUntil && x.lockedUntil > new Date()), lastLoginAt: x.lastLoginAt, createdAt: x.createdAt,
    }));
  }

  @RequireFeature("users", "edit")
  @Post("users")
  async createUser(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({
      name: z.string().trim().min(2, "Enter the person's name").max(120),
      email: z.string().trim().toLowerCase().email("Enter a valid email"),
      title: z.string().trim().max(80).optional(),
      superAdmin: z.boolean().default(false),
      workspaceId: z.string().uuid().nullable().optional(),
      department: z.string().trim().max(80).nullable().optional(), employeeCode: z.string().trim().max(40).nullable().optional(), phone: z.string().trim().max(40).nullable().optional(),
    }), body);
    const t = await this.tenant(u);
    const limits = this.catalog.limits(t);
    if ((await this.usage(t.id)).users >= limits.users) throw new ForbiddenException(`Your plan allows ${limits.users} active users and all are in use.`);
    if (b.superAdmin) {
      if (u.level !== "super") throw new ForbiddenException("Only Super Workspace administrators can add administrators");
    } else {
      if (!b.workspaceId) throw new BadRequestException({ message: "Choose a workspace for this person", fields: [{ path: "workspaceId", message: "Required" }] });
      const ws = await this.prisma.workspace.findFirst({ where: { id: b.workspaceId, tenantId: t.id, archivedAt: null } });
      if (!ws) throw new BadRequestException("Workspace not found");
      const scope = await this.manageableWorkspaceIds(u);
      if (scope && !scope.includes(ws.id)) throw new ForbiddenException("You can only add people to your own workspaces");
    }
    if (await this.prisma.user.findUnique({ where: { email: b.email } })) throw new BadRequestException({ message: "Someone already uses this email", fields: [{ path: "email", message: "Already in use" }] });
    const r = await this.prisma.$transaction((tx) => createUserWithTempPassword(tx, { tenantId: t.id, email: b.email, name: b.name, title: b.title, tenantRole: b.superAdmin ? "SUPER_ADMIN" : "MEMBER", workspaceId: b.superAdmin ? null : b.workspaceId, createdById: u.id }));
    if (b.department || b.employeeCode || b.phone) await this.prisma.user.update({ where: { id: r.user.id }, data: { department: b.department || null, employeeCode: b.employeeCode || null, phone: b.phone || null } });
    await this.audit.log(u, "user.created", { entityType: "user", entityId: r.user.id, details: { email: r.user.email, superAdmin: b.superAdmin, workspaceId: b.workspaceId } });
    return { id: r.user.id, username: r.user.email, temporaryPassword: r.temporaryPassword, loginUrl: `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/w/${t.slug}`, expiresInHours: TEMP_PASSWORD_TTL_HOURS };
  }

  @RequireFeature("users", "edit")
  @Patch("users/:id")
  async updateUser(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ name: z.string().trim().min(2).max(120).optional(), title: z.string().trim().max(80).nullable().optional(), status: z.enum(["ACTIVE", "SUSPENDED"]).optional(), workspaceId: z.string().uuid().optional(), department: z.string().trim().max(80).nullable().optional(), employeeCode: z.string().trim().max(40).nullable().optional(), phone: z.string().trim().max(40).nullable().optional() }), body);
    const target = await this.assertCanManage(u, id);
    if (b.workspaceId) {
      if (target.tenantRole === "SUPER_ADMIN") throw new BadRequestException("Administrators are not placed in a workspace");
      const scope = await this.manageableWorkspaceIds(u);
      if (scope && !scope.includes(b.workspaceId)) throw new ForbiddenException("You can only move people into your own workspaces");
      if (!(await this.prisma.workspace.findFirst({ where: { id: b.workspaceId, tenantId: u.tenantId as string, archivedAt: null } }))) throw new BadRequestException("Workspace not found");
    }
    if (b.status === "ACTIVE" && target.status !== "ACTIVE") {
      const t = await this.tenant(u);
      if ((await this.usage(t.id)).users >= this.catalog.limits(t).users) throw new ForbiddenException("No user capacity left to reactivate this person");
    }
    await this.prisma.user.update({ where: { id }, data: b });
    if (b.status === "SUSPENDED" || b.workspaceId) await this.prisma.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.audit.log(u, b.status === "SUSPENDED" ? "user.suspended" : b.status === "ACTIVE" ? "user.reactivated" : "user.updated", { entityType: "user", entityId: id, details: b });
    return { ok: true };
  }

  @RequireFeature("users", "edit")
  @Post("users/:id/reset-password")
  async resetPassword(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const target = await this.assertCanManage(u, id);
    const pw = temporaryPassword();
    await this.prisma.$transaction([
      this.prisma.user.update({ where: { id }, data: { passwordHash: await hashPassword(pw), mustChangePassword: true, tempPasswordExpiresAt: new Date(Date.now() + TEMP_PASSWORD_TTL_HOURS * 3600_000), failedLogins: 0, lockedUntil: null } }),
      this.prisma.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } }),
    ]);
    await this.audit.log(u, "user.password_reset", { entityType: "user", entityId: id });
    return { username: target.email, temporaryPassword: pw, expiresInHours: TEMP_PASSWORD_TTL_HOURS };
  }

  @RequireFeature("users", "edit")
  @Post("users/:id/revoke-sessions")
  async revokeSessions(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.assertCanManage(u, id);
    const r = await this.prisma.session.updateMany({ where: { userId: id, revokedAt: null }, data: { revokedAt: new Date() } });
    await this.audit.log(u, "user.sessions_revoked", { entityType: "user", entityId: id, details: { count: r.count } });
    return { revoked: r.count };
  }

  @RequireFeature("users", "edit")
  @Post("users/:id/unlock")
  async unlock(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.assertCanManage(u, id);
    await this.prisma.user.update({ where: { id }, data: { failedLogins: 0, lockedUntil: null } });
    await this.audit.log(u, "user.unlocked", { entityType: "user", entityId: id });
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
      branding: z.object({ displayName: z.string().trim().max(120).optional(), accent: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(), logoUrl: z.string().url().max(500).optional().or(z.literal("")), theme: z.string().max(40).optional() }).optional(),
      settings: z.object({ defaultCurrency: z.string().length(3).toUpperCase().optional(), minMarginPercent: z.number().min(0).max(99).optional(), maxDiscountPercent: z.number().min(0).max(100).optional(), quoteValidityDays: z.number().int().min(1).max(365).optional() }).optional(),
    }), body);
    const t = await this.tenant(u);
    const updated = await this.prisma.tenant.update({ where: { id: t.id }, data: { branding: { ...(t.branding as object), ...(b.branding ?? {}) }, settings: { ...(t.settings as object), ...(b.settings ?? {}) } } });
    await this.audit.log(u, "workspace.settings_updated", { entityType: "tenant", entityId: t.id, details: b });
    return { branding: updated.branding, settings: updated.settings };
  }

  @RequireFeature("audit", "view")
  @Get("audit")
  async auditLog(@CurrentUser() u: AuthUser, @Query("q") q?: string, @Query("entityId") entityId?: string) {
    const scope = await this.manageableWorkspaceIds(u);
    const actorIds = scope ? (await this.prisma.user.findMany({ where: { tenantId: u.tenantId as string, workspaceId: { in: scope } }, select: { id: true } })).map((x) => x.id) : null;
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
