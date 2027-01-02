import { ControlService } from "../controls/control.service";
import { CompanyService } from "../company/company.service";
import { optionalLimits } from "../company/console-company.controller";
import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { Prisma, type Plan, type Tenant } from "@prisma/client";
import Decimal from "decimal.js";
import { ACCESS_LEVELS, ROLE_LEVELS } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService, DEFAULT_LIMITS, Limits } from "../common/catalog.service";
import { CurrentUser, Platform } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, parseChanges, z } from "../common/zod";
import { createPendingUser } from "../common/users";
import { ActivationService } from "../auth/activation.service";
import { rateLimit } from "../common/ratelimit";
import { isClosed, seats } from "../common/organisation";
import { OrganisationLifecycle } from "./organisations.service";
import { SubscriptionService } from "../subscription/subscription.service";

const keySchema = z.string().trim().toLowerCase().regex(/^[a-z][a-z0-9_]{1,40}$/, "Use 2-40 lowercase letters, numbers or underscores, starting with a letter");
const limitsSchema = z.object({
  /** Total active users. The client decides how many of them are Super Admins, Admins or Members. */
  users: z.number().int().min(1).max(1000000),
  storageGb: z.number().min(0).max(1000000),
});
/** A plan can carry the optional limits of Company Setup as well. For one client they have their own form (console/companies/:id/limits). */
export const planLimits = limitsSchema.extend(optionalLimits.shape);
const CYCLE_MONTHS: Record<string, number> = { MONTHLY: 1, QUARTERLY: 3, ANNUAL: 12 };

/** Features that were added (true) or taken away (false). */
const changed = (before: string[], after: string[]): [string, boolean][] => [...after.filter((k) => !before.includes(k)).map((k) => [k, true] as [string, boolean]), ...before.filter((k) => !after.includes(k)).map((k) => [k, false] as [string, boolean])];

@Platform()
@Controller("console")
export class ConsoleController {
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService, private lifecycle: OrganisationLifecycle, private activation: ActivationService, private subscriptions: SubscriptionService, private company: CompanyService, private control: ControlService) {}

  // ================= Global dashboard =================
  @Get("overview")
  async overview() {
    const now = new Date();
    const in30 = new Date(Date.now() + 30 * 86400_000);
    const t0 = Date.now();
    const [all, plans, users, activeUsers, bids, rfqs, logins24h, recent, features] = await Promise.all([
      this.prisma.tenant.findMany({ include: { plan: true, _count: { select: { users: true } } } }),
      this.prisma.plan.findMany({ where: { forTenantId: null } }),
      this.prisma.user.count({ where: { isPlatform: false, deletedAt: null } }),
      this.prisma.user.count({ where: { isPlatform: false, status: "ACTIVE", tenant: { status: { not: "ARCHIVED" } } } }),
      this.prisma.bid.count(),
      this.prisma.rfq.count(),
      this.prisma.loginEvent.count({ where: { at: { gt: new Date(Date.now() - 86400_000) } } }),
      this.prisma.auditLog.findMany({ where: { action: { startsWith: "platform." } }, orderBy: { at: "desc" }, take: 12 }),
      this.catalog.features(),
    ]);
    const dbLatencyMs = Date.now() - t0;
    const days14 = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - 13)); const live = { isPlatform: false, deletedAt: null, status: "ACTIVE" as const, tenant: { status: { not: "ARCHIVED" as const } } };
    const [roles, perClient, twoStep, suspended, attempts, imports] = await Promise.all([
      this.prisma.user.groupBy({ by: ["role"], where: live, _count: true }), this.prisma.user.groupBy({ by: ["tenantId"], where: live, _count: true }),
      this.prisma.user.count({ where: { ...live, mfaEnabled: true } }), this.prisma.user.count({ where: { isPlatform: false, deletedAt: null, status: "INACTIVE" } }),
      this.prisma.loginEvent.findMany({ where: { at: { gte: days14 } }, select: { at: true, success: true }, take: 100_000 }),
      this.prisma.importRun.aggregate({ _count: true, _sum: { rows: true, added: true, failed: true }, where: { status: "DONE", createdAt: { gte: new Date(+now - 30 * 86400_000) } } }),
    ]);
    const inRole = (r: string) => roles.find((x) => x.role === r)?._count ?? 0; const day = (d: Date) => d.toISOString().slice(0, 10);
    const signIns = Array.from({ length: 14 }, (_, i) => ({ day: day(new Date(+days14 + i * 86400_000)), ok: 0, failed: 0 })); const byDay = new Map(signIns.map((d) => [d.day, d]));
    for (const a of attempts) { const d = byDay.get(day(a.at)); if (d) d[a.success ? "ok" : "failed"]++; }
    const tenants = all.filter((t) => t.status !== "ARCHIVED");
    const expired = tenants.filter((t) => (t.validUntil && t.validUntil < now) || (t.status === "TRIAL" && t.trialEndsAt && t.trialEndsAt < now));
    // Monthly recurring revenue from active, paid subscriptions, converted per plan currency.
    const mrr: Record<string, string> = {};
    for (const t of tenants) {
      if (t.status !== "ACTIVE" || !t.plan || expired.includes(t)) continue;
      const months = t.plan.billingCycle === "CUSTOM" ? Math.max(1, (t.plan.customCycleDays ?? 30) / 30) : CYCLE_MONTHS[t.plan.billingCycle] ?? 1;
      const monthly = new Decimal(t.plan.price.toString()).mul(new Decimal(1).sub(new Decimal(t.plan.discountPercent.toString()).div(100))).div(months);
      mrr[t.plan.currency] = new Decimal(mrr[t.plan.currency] ?? 0).add(monthly).toFixed(2);
    }
    const allocationCount = (key: string) => tenants.filter((t) => this.catalog.allocation(t).includes(key)).length;
    const months: { month: string; clients: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
      months.push({ month: d.toISOString().slice(0, 7), clients: tenants.filter((t) => t.createdAt < end).length });
    }
    return {
      clients: {
        total: tenants.length,
        active: tenants.filter((t) => t.status === "ACTIVE").length,
        trial: tenants.filter((t) => t.status === "TRIAL").length,
        inactive: tenants.filter((t) => t.status === "INACTIVE").length,
        suspended: tenants.filter((t) => t.status === "SUSPENDED").length,
        expired: expired.length,
        archived: all.length - tenants.length,
      },
      users: { total: users, active: activeUsers, capacity: tenants.reduce((n, t) => n + this.catalog.limits(t).users, 0) },
      activity: { bids, rfqs, logins24h },
      // Totals only: the Console never sees who the people of a client are.
      roles: { superAdmins: inRole("SUPER_ADMIN"), admins: inRole("ADMIN"), members: inRole("MEMBER") },
      usage: tenants.map((t) => ({ id: t.id, name: t.name, status: t.status, active: perClient.find((x) => x.tenantId === t.id)?._count ?? 0, capacity: this.catalog.limits(t).users })).sort((a, b) => b.active / Math.max(1, b.capacity) - a.active / Math.max(1, a.capacity) || a.name.localeCompare(b.name)).slice(0, 8),
      security: { twoStep, people: activeUsers, inactive: suspended, failed24h: attempts.filter((a) => !a.success && +a.at > +now - 86400_000).length },
      signIns, imports: { runs: imports._count, rows: imports._sum.rows ?? 0, added: imports._sum.added ?? 0, problems: imports._sum.failed ?? 0 },
      planDistribution: [
        ...plans.map((p) => ({ planId: p.id, name: p.name, status: p.status, clients: tenants.filter((t) => t.planId === p.id).length })),
        { planId: null, name: "Custom plans", status: "ACTIVE", clients: tenants.filter((t) => t.plan?.forTenantId).length },
        { planId: null, name: "No plan", status: "ACTIVE", clients: tenants.filter((t) => !t.planId).length },
      ].filter((p) => p.planId || p.clients > 0),
      mrr,
      upcomingRenewals: tenants
        .filter((t) => t.validUntil && t.validUntil >= now && t.validUntil <= in30)
        .map((t) => ({ id: t.id, name: t.name, validUntil: t.validUntil, plan: t.plan?.name ?? null }))
        .sort((a, b) => +a.validUntil! - +b.validUntil!),
      featureUtilization: features.map((f) => ({ key: f.key, name: f.name, enabled: f.enabled, locked: f.locked, implemented: f.implemented, clients: allocationCount(f.key) })),
      growth: months,
      storage: { tracked: false, note: "Document storage is not connected yet, so usage is not measured." },
      health: { database: "ok", dbLatencyMs, uptimeSeconds: Math.round(process.uptime()), memoryMb: Math.round(process.memoryUsage().rss / 1048576), node: process.version },
      recentActivity: recent.map((r) => ({ id: r.id.toString(), action: r.action, actorEmail: r.actorEmail, at: r.at, tenantId: r.tenantId })),
    };
  }

  // ================= Modules =================
  @Get("modules")
  modules() {
    return this.prisma.featureModule.findMany({ orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
  }

  @Post("modules")
  async createModule(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ key: keySchema, name: z.string().trim().min(2).max(80), icon: z.string().trim().max(40).default("box"), sortOrder: z.number().int().default(999) }), body);
    const m = await this.prisma.featureModule.create({ data: b });
    await this.audit.log(u, "platform.module_created", { tenantId: null, entityType: "module", entityId: m.key, details: b });
    return m;
  }

  @Patch("modules/:key")
  async updateModule(@CurrentUser() u: AuthUser, @Param("key") key: string, @Body() body: unknown) {
    const b = parse(z.object({ name: z.string().trim().min(2).max(80).optional(), icon: z.string().trim().max(40).optional(), sortOrder: z.number().int().optional() }), body);
    const before = await this.prisma.featureModule.findUnique({ where: { key } });
    if (!before) throw new NotFoundException("Module not found");
    const m = await this.prisma.featureModule.update({ where: { key }, data: b });
    await this.audit.log(u, "platform.module_updated", { tenantId: null, entityType: "module", entityId: key, details: { before, after: b } });
    return m;
  }

  @Delete("modules/:key")
  async deleteModule(@CurrentUser() u: AuthUser, @Param("key") key: string) {
    const m = await this.prisma.featureModule.findUnique({ where: { key } });
    if (!m) throw new NotFoundException("Module not found");
    if (m.isSystem) throw new BadRequestException("Built-in modules cannot be deleted. You can rename them.");
    const n = await this.prisma.feature.count({ where: { module: key, deletedAt: null } });
    if (n) throw new BadRequestException(`Move or delete the ${n} feature(s) in this module first`);
    await this.prisma.featureModule.delete({ where: { key } });
    await this.audit.log(u, "platform.module_deleted", { tenantId: null, entityType: "module", entityId: key });
    return { ok: true };
  }

  // ================= Features =================
  @Get("features")
  async features(@Query("deleted") deleted?: string) {
    const rows = await this.prisma.feature.findMany({ where: deleted === "true" ? { deletedAt: { not: null } } : { deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
    const tenants = await this.prisma.tenant.findMany({ include: { plan: true } });
    return rows.map((f) => ({ ...f, clients: tenants.filter((t) => this.catalog.allocation(t).includes(f.key)).length }));
  }

  private async validateFeatureRefs(module: string | undefined, dependsOn: string[] | undefined, selfKey?: string) {
    if (module && !(await this.prisma.featureModule.findUnique({ where: { key: module } }))) throw new BadRequestException("Choose an existing module");
    if (dependsOn?.length) {
      if (selfKey && dependsOn.includes(selfKey)) throw new BadRequestException("A feature cannot depend on itself");
      const found = await this.prisma.feature.count({ where: { key: { in: dependsOn }, deletedAt: null } });
      if (found !== new Set(dependsOn).size) throw new BadRequestException("One of the dependencies does not exist");
      // Reject cycles
      if (selfKey) {
        const all = await this.prisma.feature.findMany({ select: { key: true, dependsOn: true } });
        const graph = new Map(all.map((f) => [f.key, f.key === selfKey ? dependsOn : f.dependsOn]));
        const seen = new Set<string>();
        const stack = [...dependsOn];
        while (stack.length) {
          const k = stack.pop()!;
          if (k === selfKey) throw new BadRequestException("These dependencies would create a loop");
          if (seen.has(k)) continue;
          seen.add(k);
          stack.push(...(graph.get(k) ?? []));
        }
      }
    }
  }

  @Post("features")
  async createFeature(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(
      z.object({
        key: keySchema, module: z.string().min(1), name: z.string().trim().min(2).max(80), description: z.string().trim().max(500).default(""),
        icon: z.string().trim().max(40).default("box"), 
        maxLevel: z.enum(ACCESS_LEVELS).default("full"), dependsOn: z.array(z.string()).default([]), sortOrder: z.number().int().default(999),
        enabled: z.boolean().default(true),
      }),
      body,
    );
    if (await this.prisma.feature.findUnique({ where: { key: b.key } })) throw new BadRequestException("A feature with this key already exists");
    await this.validateFeatureRefs(b.module, b.dependsOn);
    // Custom features are configuration only until they are built, and the UI says so.
    const f = await this.prisma.feature.create({ data: { ...b, levels: [...ROLE_LEVELS], implemented: false, isSystem: false } });
    this.catalog.invalidate();
    await this.audit.log(u, "platform.feature_created", { tenantId: null, entityType: "feature", entityId: f.key, details: b });
    await this.control.noted(u, [{ feature: f.key, name: f.name, scope: "GLOBAL", after: { created: f.name, enabled: f.enabled } }], { sync: true });
    return f;
  }

  @Patch("features/:key")
  async updateFeature(@CurrentUser() u: AuthUser, @Param("key") key: string, @Body() body: unknown) {
    const b = parse(
      z.object({
        module: z.string().min(1).optional(), name: z.string().trim().min(2).max(80).optional(), description: z.string().trim().max(500).optional(),
        icon: z.string().trim().max(40).optional(), maxLevel: z.enum(ACCESS_LEVELS).optional(),
        dependsOn: z.array(z.string()).optional(), sortOrder: z.number().int().optional(), enabled: z.boolean().optional(), locked: z.boolean().optional(),
      }),
      body,
    );
    const before = await this.prisma.feature.findUnique({ where: { key } });
    if (!before || before.deletedAt) throw new NotFoundException("Feature not found");
    await this.validateFeatureRefs(b.module, b.dependsOn, key);
    const f = await this.prisma.feature.update({ where: { key }, data: { ...b, version: { increment: 1 } } });
    this.catalog.invalidate();
    const action = b.enabled === false ? "platform.feature_disabled" : b.enabled === true && !before.enabled ? "platform.feature_enabled" : b.locked === true ? "platform.feature_locked" : b.locked === false && before.locked ? "platform.feature_unlocked" : "platform.feature_updated";
    await this.audit.log(u, action, { tenantId: null, entityType: "feature", entityId: key, details: { before: { name: before.name, enabled: before.enabled, locked: before.locked, maxLevel: before.maxLevel, version: before.version }, changes: b } });
    const part = (x: typeof f) => ({ name: x.name, module: x.module, enabled: x.enabled, locked: x.locked, maxLevel: x.maxLevel, dependsOn: x.dependsOn });
    await this.control.noted(u, [{ feature: key, name: f.name, scope: "GLOBAL", before: part(before), after: part(f) }], { sync: before.name !== f.name || before.module !== f.module || before.description !== f.description });
    return f;
  }

  @Post("features/reorder")
  async reorder(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ keys: z.array(z.string()).min(1).max(500) }), body);
    await this.prisma.$transaction(b.keys.map((k, i) => this.prisma.feature.update({ where: { key: k }, data: { sortOrder: i * 10 } })));
    this.catalog.invalidate();
    await this.audit.log(u, "platform.features_reordered", { tenantId: null, details: { keys: b.keys } });
    return { ok: true };
  }

  /** Soft delete: business data stays; the feature disappears from every plan and organisation. Needs the key typed to confirm. */
  @Post("features/:key/delete")
  async deleteFeature(@CurrentUser() u: AuthUser, @Param("key") key: string, @Body() body: unknown) {
    const b = parse(z.object({ confirmKey: z.string() }), body);
    const f = await this.prisma.feature.findUnique({ where: { key } });
    if (!f || f.deletedAt) throw new NotFoundException("Feature not found");
    if (b.confirmKey !== key) throw new BadRequestException(`Type ${key} to confirm`);
    const dependants = await this.prisma.feature.findMany({ where: { dependsOn: { has: key }, deletedAt: null }, select: { name: true } });
    if (dependants.length) throw new BadRequestException(`Other features need this one: ${dependants.map((d) => d.name).join(", ")}. Change them first.`);
    await this.prisma.feature.update({ where: { key }, data: { deletedAt: new Date(), enabled: false, version: { increment: 1 } } });
    this.catalog.invalidate();
    await this.audit.log(u, "platform.feature_deleted", { tenantId: null, entityType: "feature", entityId: key, details: { name: f.name, system: f.isSystem } });
    await this.control.noted(u, [{ feature: key, name: f.name, scope: "GLOBAL", before: { removed: false }, after: { removed: true } }], { sync: true });
    return { ok: true };
  }

  @Post("features/:key/restore")
  async restoreFeature(@CurrentUser() u: AuthUser, @Param("key") key: string) {
    const f = await this.prisma.feature.findUnique({ where: { key } });
    if (!f?.deletedAt) throw new NotFoundException("Feature is not deleted");
    await this.prisma.feature.update({ where: { key }, data: { deletedAt: null, version: { increment: 1 } } });
    this.catalog.invalidate();
    await this.audit.log(u, "platform.feature_restored", { tenantId: null, entityType: "feature", entityId: key });
    await this.control.noted(u, [{ feature: key, name: f.name, scope: "GLOBAL", before: { removed: true }, after: { removed: false, enabled: false } }], { sync: true });
    return { ok: true };
  }

  // ================= Plans =================
  private planSchema = z.object({
    name: z.string().trim().min(2).max(80),
    description: z.string().trim().max(1000).default(""),
    price: z.union([z.string(), z.number()]).transform((v) => String(v)).refine((v) => /^\d{1,10}(\.\d{1,2})?$/.test(v), "Enter a price like 499 or 499.00"),
    currency: z.string().trim().length(3).toUpperCase().default("USD"),
    billingCycle: z.enum(["MONTHLY", "QUARTERLY", "ANNUAL", "CUSTOM"]).default("MONTHLY"),
    customCycleDays: z.number().int().min(1).max(3650).nullable().optional(),
    trialDays: z.number().int().min(0).max(365).default(0),
    discountPercent: z.number().min(0).max(100).default(0),
    features: z.array(z.string()).default([]),
    category: z.string().trim().max(60).default(""),
    /** Shown to clients in Company Setup as a plan they can ask for */
    listed: z.boolean().default(false),
    limits: planLimits.default(DEFAULT_LIMITS),
    // How a plan is presented. Written by the Master Samp Console.
    priceText: z.string().trim().max(80).optional(), priceHidden: z.boolean().optional(), points: z.array(z.string().trim().min(1).max(160)).max(30).optional(), sortOrder: z.number().int().min(0).max(100_000).optional(),
    forTenantId: z.string().uuid().nullable().optional(),
  });

  private async checkPlanFeatures(keys: string[]) {
    const n = await this.prisma.feature.count({ where: { key: { in: keys }, deletedAt: null } });
    if (n !== new Set(keys).size) throw new BadRequestException("One or more features do not exist");
  }

  @Get("plans")
  async plans() {
    const plans = await this.prisma.plan.findMany({ orderBy: [{ status: "asc" }, { price: "asc" }], include: { _count: { select: { tenants: true } } } });
    return plans.map((p) => ({ ...p, price: p.price.toString(), discountPercent: p.discountPercent.toString(), clients: p._count.tenants, _count: undefined }));
  }

  @Post("plans")
  createPlan(@CurrentUser() u: AuthUser, @Body() body: unknown) { return this.addPlan(this.prisma, u, body); }
  /** db: the transaction it belongs to, if any. */
  async addPlan(db: Prisma.TransactionClient, u: AuthUser, body: unknown) {
    const b = parse(this.planSchema, body);
    if (b.billingCycle === "CUSTOM" && !b.customCycleDays) throw new BadRequestException("Enter the number of days for a custom billing cycle");
    await this.checkPlanFeatures(b.features);
    const p = await db.plan.create({ data: { ...b, features: [...new Set(b.features)] } });
    await new AuditService(db as PrismaService).log(u, "platform.plan_created", { tenantId: null, entityType: "plan", entityId: p.id, details: b });
    return { ...p, price: p.price.toString() };
  }

  @Patch("plans/:id")
  async updatePlan(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { plan, after } = await this.changePlan(this.prisma, u, id, body);
    await after();
    return plan;
  }
  /** Changes a plan inside the caller's transaction. after() tells its clients and has to follow once that is through. */
  async changePlan(db: Prisma.TransactionClient, u: AuthUser, id: string, body: unknown) {
    const b = parseChanges(this.planSchema.partial().extend({ status: z.enum(["ACTIVE", "INACTIVE", "ARCHIVED"]).optional() }), body);
    const before = await db.plan.findUnique({ where: { id } });
    if (!before) throw new NotFoundException("Plan not found");
    if (b.features) await this.checkPlanFeatures(b.features);
    const p = await db.plan.update({ where: { id }, data: { ...b, features: b.features ? [...new Set(b.features)] : undefined, version: { increment: 1 } } });
    await new AuditService(db as PrismaService).log(u, "platform.plan_updated", { tenantId: null, entityType: "plan", entityId: id, details: { before: { ...before, price: before.price.toString(), discountPercent: before.discountPercent.toString() }, changes: b } });
    const after = async () => {
    if (b.features) await this.control.noted(u, changed(before.features, p.features).map(([feature, on]) => ({ feature, scope: "PLAN" as const, target: p.id, targetName: p.name, before: { included: !on }, after: { included: on } })));
    for (const x of await this.prisma.tenant.findMany({ where: { planId: id, status: { in: ["ACTIVE", "TRIAL"] } }, select: { id: true } })) await this.company.announce(x.id);
    };
    return { plan: { ...p, price: p.price.toString() }, after };
  }

  @Post("plans/:id/duplicate")
  async duplicatePlan(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const p = await this.prisma.plan.findUnique({ where: { id } });
    if (!p) throw new NotFoundException("Plan not found");
    const { id: _id, createdAt, updatedAt, version, ...rest } = p;
    const copy = await this.prisma.plan.create({ data: { ...rest, limits: rest.limits as object, name: `${p.name} (copy)`, status: "INACTIVE", forTenantId: null } });
    await this.audit.log(u, "platform.plan_duplicated", { tenantId: null, entityType: "plan", entityId: copy.id, details: { from: id } });
    return { ...copy, price: copy.price.toString() };
  }

  // ================= Clients (tenants) =================
  /** Totals only: how a client divides its users over roles and teams is not the Console's business. */
  private clientUsage = async (t: Tenant & { plan: Plan | null }) => seats(this.prisma, this.catalog, t);

  @Get("clients")
  async clients(@Query("q") q?: string, @Query("status") status?: string) {
    const list = await this.prisma.tenant.findMany({
      where: {
        ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { slug: { contains: q, mode: "insensitive" } }, { contactEmail: { contains: q, mode: "insensitive" } }] } : {}),
        ...(status ? { status: parse(z.enum(["TRIAL", "ACTIVE", "INACTIVE", "SUSPENDED", "ARCHIVED"]), status) } : { status: { not: "ARCHIVED" as const } }),
      },
      orderBy: { createdAt: "desc" },
      include: { plan: true },
    });
    return Promise.all(list.map(async (t) => ({
      id: t.id, name: t.name, slug: t.slug, status: t.status, plan: t.plan ? { id: t.plan.id, name: t.plan.name } : null, contactEmail: t.contactEmail, country: t.country,
      subscriptionStart: t.subscriptionStart, validUntil: t.validUntil, trialEndsAt: t.trialEndsAt, createdAt: t.createdAt, archivedAt: t.archivedAt,
      limits: this.catalog.limits(t), usage: await this.clientUsage(t), featureCount: this.catalog.allocation(t).length,
    })));
  }

  @Get("clients/:id")
  async client(@Param("id") id: string) {
    const t = await this.prisma.tenant.findUnique({ where: { id }, include: { plan: true } });
    if (!t) throw new NotFoundException("Client not found");
    // The Console sees the owner's contact and totals, never the client's people, teams or business records.
    const [primary, activity, logins, keepers] = await Promise.all([
      t.primaryAdminId ? this.prisma.user.findUnique({ where: { id: t.primaryAdminId }, select: { id: true, name: true, email: true, status: true, activatedAt: true, lastLoginAt: true, createdAt: true } }) : null,
      this.prisma.auditLog.findMany({ where: { tenantId: id, action: { startsWith: "platform." } }, orderBy: { at: "desc" }, take: 30 }),
      this.prisma.loginEvent.count({ where: { userId: { in: (await this.prisma.user.findMany({ where: { tenantId: id }, select: { id: true } })).map((x) => x.id) }, success: true, at: { gt: new Date(Date.now() - 30 * 86400_000) } } }),
      this.prisma.user.findMany({ where: { isPlatform: true, id: { in: [t.archivedById, t.restoredById].filter(Boolean) as string[] } }, select: { id: true, name: true } }),
    ]);
    const { roleAccess: _r, userSeq: _s, primaryAdminId: _p, settings: _c, ...rest } = t;
    return {
      ...rest, limits: this.catalog.limits(t), allocation: this.catalog.allocation(t), usage: await this.clientUsage(t), primaryAdmin: primary ? { ...primary, invitation: primary.activatedAt ? null : await this.activation.stateOf(primary.id) } : null,
      archivedBy: keepers.find((k) => k.id === t.archivedById)?.name ?? null, restoredBy: keepers.find((k) => k.id === t.restoredById)?.name ?? null,
      loginsLast30d: logins, activity: activity.map((a) => ({ id: a.id.toString(), action: a.action, actorEmail: a.actorEmail, at: a.at, details: a.details })),
      plan: t.plan ? { ...t.plan, price: t.plan.price.toString() } : null,
    };
  }

  @Post("clients")
  async createClient(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(
      z.object({
        name: z.string().trim().min(2, "Enter the company name").max(160),
        slug: z.string().trim().toLowerCase().regex(/^[a-z0-9-]{2,40}$/, "Use 2-40 lowercase letters, numbers or dashes"),
        planId: z.string().uuid("Choose a plan"),
        contactName: z.string().trim().max(120).optional(), contactEmail: z.string().trim().toLowerCase().email().optional().or(z.literal("")),
        phone: z.string().trim().max(40).optional(), country: z.string().trim().max(2).optional(), address: z.string().trim().max(500).optional(),
        taxId: z.string().trim().max(60).optional(), website: z.string().trim().max(200).optional(),
        subscriptionStart: z.coerce.date().optional(), validUntil: z.coerce.date().optional(), trial: z.boolean().default(false),
        extraFeatures: z.array(z.string()).default([]), removedFeatures: z.array(z.string()).default([]),
        limitOverrides: limitsSchema.partial().default({}),
        admin: z.object({ name: z.string().trim().min(2, "Enter the Super Admin's name").max(120), email: z.string().trim().toLowerCase().email("Enter a valid email") }),
      }),
      body,
    );
    const plan = await this.prisma.plan.findUnique({ where: { id: b.planId } });
    if (!plan || plan.status !== "ACTIVE") throw new BadRequestException("Choose an active plan");
    await this.checkPlanFeatures([...b.extraFeatures, ...b.removedFeatures]);
    if (await this.prisma.tenant.findUnique({ where: { slug: b.slug } })) throw new BadRequestException({ message: "This web address is taken", fields: [{ path: "slug", message: "Taken" }] });
    if (await this.prisma.user.findUnique({ where: { email: b.admin.email } })) throw new BadRequestException("Someone already uses the Super Admin's email");
    const start = b.subscriptionStart ?? new Date();
    const trialEndsAt = b.trial ? new Date(start.getTime() + Math.max(plan.trialDays, 1) * 86400_000) : null;
    const { admin, trial, ...data } = b;
    const r = await this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({ data: { ...data, contactEmail: data.contactEmail || null, subscriptionStart: start, status: trial ? "TRIAL" : "ACTIVE", trialEndsAt, limitOverrides: data.limitOverrides } });
      const owner = await createPendingUser(tx, { tenantId: tenant.id, email: admin.email, name: admin.name, role: "SUPER_ADMIN", title: "Super Admin", createdById: u.id });
      await tx.tenant.update({ where: { id: tenant.id }, data: { primaryAdminId: owner.id } });
      return { tenant, owner };
    }).catch((e: { code?: string }) => { throw e.code === "P2002" ? new BadRequestException("This organisation or its Super Admin has just been created. Check the list of clients.") : e; });
    await this.audit.log(u, "platform.client_created", { tenantId: r.tenant.id, entityType: "tenant", entityId: r.tenant.id, details: { name: b.name, plan: plan.name, admin: admin.email, trial } });
    return {
      client: { id: r.tenant.id, name: r.tenant.name, slug: r.tenant.slug },
      admin: { id: r.owner.id, name: r.owner.name, username: r.owner.email, loginUrl: `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/w/${r.tenant.slug}` },
      invitation: await this.activation.invite(r.owner.id, u),
    };
  }

  @Patch("clients/:id")
  async updateClient(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(
      z.object({
        name: z.string().trim().min(2).max(160).optional(),
        status: z.enum(["TRIAL", "ACTIVE", "INACTIVE", "SUSPENDED"]).optional(),
        planId: z.string().uuid().optional(),
        validUntil: z.coerce.date().nullable().optional(),
        trialEndsAt: z.coerce.date().nullable().optional(),
        extraFeatures: z.array(z.string()).optional(),
        removedFeatures: z.array(z.string()).optional(),
        limitOverrides: limitsSchema.partial().optional(),
        contactName: z.string().trim().max(120).optional(), contactEmail: z.string().trim().toLowerCase().email().optional().or(z.literal("")),
        phone: z.string().trim().max(40).optional(), country: z.string().trim().max(2).optional(), address: z.string().trim().max(500).optional(),
        reason: z.string().trim().max(500).optional(),
      }),
      body,
    );
    const before = await this.prisma.tenant.findUnique({ where: { id }, include: { plan: true } });
    if (!before) throw new NotFoundException("Client not found");
    if (before.status === "ARCHIVED") throw new BadRequestException("This client is archived. Restore it first.");
    if (b.planId) {
      const plan = await this.prisma.plan.findUnique({ where: { id: b.planId } });
      if (!plan || plan.status === "ARCHIVED") throw new BadRequestException("Choose an available plan");
    }
    await this.checkPlanFeatures([...(b.extraFeatures ?? []), ...(b.removedFeatures ?? [])]);
    const { reason, ...data } = b;
    // This form knows the total number of users and the storage. The optional limits stay as they were.
    if (data.limitOverrides) { const { users: _u, storageGb: _s, ...optional } = before.limitOverrides as Partial<Record<string, number | null>>; data.limitOverrides = { ...optional, ...data.limitOverrides } as typeof data.limitOverrides; }
    const t = await this.prisma.tenant.update({ where: { id }, data: { ...data, contactEmail: data.contactEmail === "" ? null : data.contactEmail }, include: { plan: true } });
    // Lowering the capacity never deactivates anyone. New active users are refused until the client is under it again.
    if ((b.status === "SUSPENDED" || b.status === "INACTIVE") && before.status !== b.status) {
      await this.prisma.session.updateMany({ where: { user: { tenantId: id }, revokedAt: null }, data: { revokedAt: new Date() } });
    }
    const closedBefore = isClosed(before.status), closedNow = isClosed(t.status);
    if (closedBefore !== closedNow && t.primaryAdminId) await this.activation.tellStatus(t.primaryAdminId, !closedNow, "organisation");
    const action = b.status && b.status !== before.status ? `platform.client_${b.status.toLowerCase()}` : b.planId && b.planId !== before.planId ? "platform.client_plan_changed" : b.validUntil ? "platform.client_extended" : "platform.client_updated";
    await this.audit.log(u, action, { tenantId: id, entityType: "tenant", entityId: id, details: { reason, changes: data, before: { status: before.status, plan: before.plan?.name, validUntil: before.validUntil, limits: this.catalog.limits(before), features: this.catalog.allocation(before) } } });
    const had = this.catalog.booked(before), has = this.catalog.booked(t);
    await this.control.noted(u, changed(had, has).map(([feature, on]) => ({ feature, scope: "TENANT" as const, tenantId: id, tenantName: t.name, before: { included: !on }, after: { included: on }, reason: reason ?? null })));
    // A new date or status opens or locks the workspaces, and tells the client, straight away.
    if (b.validUntil !== undefined || b.trialEndsAt !== undefined || b.status) await this.subscriptions.process(id);
    await this.company.refresh(id);
    return { ...t, limits: this.catalog.limits(t), allocation: this.catalog.allocation(t), usage: await this.clientUsage(t) };
  }

  /** Account recovery for the owner: a link by e-mail to choose a new password. Everyone else is looked after by the client's own administrators. */
  @Post("clients/:id/primary-admin/reset-password")
  async resetPrimaryPassword(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const t = await this.prisma.tenant.findUnique({ where: { id } });
    if (!t) throw new NotFoundException("Client not found");
    if (!t.primaryAdminId) throw new NotFoundException("This client has no primary Super Admin");
    const link = await this.activation.resetPassword(t.primaryAdminId, u);
    const target = await this.prisma.user.findUniqueOrThrow({ where: { id: t.primaryAdminId } });
    await this.audit.log(u, "platform.client_primary_admin_password_reset", { tenantId: id, entityType: "user", entityId: target.id });
    return { username: target.email, link };
  }

  /** Sends the owner's invitation again with a new link. */
  @Post("clients/:id/primary-admin/resend-invitation")
  @HttpCode(200)
  async resendPrimaryInvitation(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const t = await this.prisma.tenant.findUnique({ where: { id } });
    if (!t?.primaryAdminId) throw new NotFoundException("This client has no primary Super Admin");
    const r = await this.activation.resend(t.primaryAdminId, u);
    await this.audit.log(u, "platform.client_primary_admin_invited_again", { tenantId: id, entityType: "user", entityId: t.primaryAdminId, details: { delivery: r.delivery } });
    return r;
  }

  @Post("clients/:id/archive")
  @HttpCode(200)
  async archiveClient(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    await this.lifecycle.archive(u, id, parse(z.object({ reason: z.string().trim().min(3, "Give a short reason").max(500) }), body).reason);
    return this.client(id);
  }

  @Post("clients/:id/restore")
  @HttpCode(200)
  async restoreClient(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.lifecycle.restore(u, id);
    return this.client(id);
  }

  @Post("clients/:id/delete-permanently")
  @HttpCode(200)
  async purgeClient(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ slug: z.string(), password: z.string().min(1, "Enter your password").max(256), code: z.string().max(12).optional(), reason: z.string().trim().min(3, "Give a reason").max(500) }), body);
    rateLimit(`purge:${u.id}`, 10, 3600_000);
    return this.lifecycle.purge(u, id, b);
  }

  // ================= Global settings =================
  @Get("settings")
  async settings() {
    const s = await this.prisma.systemState.findUniqueOrThrow({ where: { id: 1 } });
    return { platformName: s.platformName, ...(s.settings as object) };
  }

  @Patch("settings")
  async putSettings(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(
      z.object({
        platformName: z.string().trim().min(2).max(60).optional(),
        defaultTheme: z.string().max(40).optional(),
        supportEmail: z.string().trim().email().optional().or(z.literal("")),
        termsText: z.string().max(50000).optional(),
        privacyText: z.string().max(50000).optional(),
        subscriptionPolicy: z.string().max(20000).optional(),
        dataRetentionDays: z.number().int().min(30).max(3650).optional(),
        passwordMinLength: z.number().int().min(10).max(64).optional(),
        requireMfaForAdmins: z.boolean().optional(),
        maintenanceBanner: z.string().max(300).optional(),
      }),
      body,
    );
    const s = await this.prisma.systemState.findUniqueOrThrow({ where: { id: 1 } });
    const { platformName, ...rest } = b;
    const updated = await this.prisma.systemState.update({ where: { id: 1 }, data: { platformName, settings: { ...(s.settings as object), ...rest } } });
    await this.audit.log(u, "platform.settings_updated", { tenantId: null, details: { fields: Object.keys(b) } });
    return { platformName: updated.platformName, ...(updated.settings as object) };
  }

  // ================= Audit =================
  @Get("audit")
  async auditLog(@Query("tenantId") tenantId?: string, @Query("q") q?: string, @Query("take") take = "100") {
    const rows = await this.prisma.auditLog.findMany({
      // Only platform actions. Client business activity stays private to the client.
      where: { action: { startsWith: "platform." }, ...(tenantId ? { tenantId } : {}), ...(q ? { OR: [{ action: { contains: q, mode: "insensitive" } }, { actorEmail: { contains: q, mode: "insensitive" } }] } : {}) },
      orderBy: { at: "desc" },
      take: Math.min(Number(take) || 100, 500),
    });
    return rows.map((r) => ({ ...r, id: r.id.toString() }));
  }

  @Get("logins")
  logins() {
    return this.prisma.loginEvent.findMany({ where: { console: true }, orderBy: { at: "desc" }, take: 100 });
  }
}

export type { Limits };
export const _unused = Prisma;
