import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Put, Query } from "@nestjs/common";
import { ControlService } from "../controls/control.service";
import { PROVIDERS, integrationStatus, sanitizePolicy, DEFAULT_APPEARANCE_POLICY } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import { CurrentUser, Platform } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { CLOSED_STATUSES } from "../common/organisation";
import { NotifyService } from "../notifications/notify.service";

/** The features governed from "Feature & Integration Permissions", in the order of the brief. */
export const GOVERNED_FEATURES = ["appearance", "notifications", "languages", "support_chat", "smtp", "sampforce", "samptrek", "sampconnect", "client_onboarding", "vendor_onboarding"];

@Platform()
@Controller("console")
export class ConsoleExtrasController {
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService, private notify: NotifyService, private control: ControlService) {}

  /** Global switches plus a client-by-feature allocation matrix. */
  @Get("permissions")
  async permissions() {
    const [features, tenants] = await Promise.all([
      this.prisma.feature.findMany({ where: { key: { in: GOVERNED_FEATURES } } }),
      this.prisma.tenant.findMany({ where: { status: { not: "ARCHIVED" } }, include: { plan: true }, orderBy: { name: "asc" } }),
    ]);
    const order = (k: string) => GOVERNED_FEATURES.indexOf(k);
    return {
      features: features.sort((a, b) => order(a.key) - order(b.key)).map((f) => ({ key: f.key, name: f.name, description: f.description, icon: f.icon, module: f.module, enabled: f.enabled, locked: f.locked, deleted: !!f.deletedAt })),
      tenants: tenants.map((t) => {
        const alloc = new Set(this.catalog.allocation(t));
        return {
          id: t.id, name: t.name, status: t.status, plan: t.plan?.name ?? null,
          features: Object.fromEntries(GOVERNED_FEATURES.map((k) => [k, { allowed: alloc.has(k), source: t.removedFeatures.includes(k) ? "removed" : t.extraFeatures.includes(k) ? "added" : t.plan?.features.includes(k) ? "plan" : "none" }])),
        };
      }),
    };
  }

  @Put("permissions/global/:feature")
  async global(@CurrentUser() u: AuthUser, @Param("feature") key: string, @Body() body: unknown) {
    if (!GOVERNED_FEATURES.includes(key)) throw new NotFoundException("Unknown feature");
    const b = parse(z.object({ enabled: z.boolean() }), body);
    await this.prisma.feature.update({ where: { key }, data: { enabled: b.enabled } });
    this.catalog.invalidate();
    await this.audit.log(u, b.enabled ? "feature.enabled" : "feature.disabled", { tenantId: null, entityType: "Feature", entityId: key });
    await this.control.noted(u, [{ feature: key, scope: "GLOBAL", before: { enabled: !b.enabled }, after: { enabled: b.enabled } }]);
    return { ok: true };
  }

  /** Allow or block one feature for one client, on top of its plan. */
  @Put("permissions/:tenantId")
  async perTenant(@CurrentUser() u: AuthUser, @Param("tenantId") tenantId: string, @Body() body: unknown) {
    const b = parse(z.object({ feature: z.string(), allowed: z.boolean() }), body);
    if (!GOVERNED_FEATURES.includes(b.feature)) throw new BadRequestException("This feature is not managed here");
    const t = await this.prisma.tenant.findUnique({ where: { id: tenantId }, include: { plan: true } });
    if (!t) throw new NotFoundException("Client not found");
    const inPlan = t.plan?.features.includes(b.feature) ?? false;
    let extra = t.extraFeatures.filter((x) => x !== b.feature);
    let removed = t.removedFeatures.filter((x) => x !== b.feature);
    if (b.allowed && !inPlan) extra = [...extra, b.feature];
    if (!b.allowed && inPlan) removed = [...removed, b.feature];
    // Dependent features go with it: quotation email needs SMTP
    if (!b.allowed && b.feature === "smtp") { extra = extra.filter((x) => x !== "mailer"); if (t.plan?.features.includes("mailer")) removed = [...new Set([...removed, "mailer"])]; }
    await this.prisma.tenant.update({ where: { id: tenantId }, data: { extraFeatures: extra, removedFeatures: removed } });
    await this.audit.log(u, b.allowed ? "client.feature_allowed" : "client.feature_blocked", { tenantId, entityType: "Tenant", entityId: tenantId, details: { feature: b.feature } });
    await this.control.noted(u, [{ feature: b.feature, scope: "TENANT", tenantId, tenantName: t.name, before: { included: this.catalog.booked(t).includes(b.feature) }, after: { included: b.allowed } }]);
    return { ok: true };
  }

  @Get("appearance")
  async appearance() {
    const s = await this.prisma.systemState.findUniqueOrThrow({ where: { id: 1 } });
    return sanitizePolicy((s.settings as { appearance?: object }).appearance);
  }

  @Put("appearance")
  async setAppearance(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const policy = sanitizePolicy((body ?? DEFAULT_APPEARANCE_POLICY) as object);
    const s = await this.prisma.systemState.findUniqueOrThrow({ where: { id: 1 } });
    await this.prisma.systemState.update({ where: { id: 1 }, data: { settings: { ...(s.settings as object), appearance: policy } as object } });
    await this.audit.log(u, "platform.appearance_policy_updated", { tenantId: null, details: policy as unknown as Record<string, unknown> });
    return policy;
  }

  @Get("announcements")
  async announcements() {
    const rows = await this.prisma.announcement.findMany({ orderBy: { createdAt: "desc" }, take: 50 });
    const tenants = new Map((await this.prisma.tenant.findMany({ select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    return rows.map((r) => ({ ...r, audience: r.tenantIds.length ? r.tenantIds.map((id) => tenants.get(id) ?? "Removed client") : ["All clients"] }));
  }

  /** System announcement: goes to every active user of the chosen clients (or all clients). */
  @Post("announcements")
  async announce(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ title: z.string().trim().min(3, "Add a title").max(140), body: z.string().trim().min(1, "Write the announcement").max(2000), tenantIds: z.array(z.string()).max(1000).default([]) }), body);
    const a = await this.prisma.announcement.create({ data: { title: b.title, body: b.body, tenantIds: b.tenantIds, byId: u.id } });
    const users = await this.prisma.user.findMany({ where: { isPlatform: false, status: "ACTIVE", tenant: { status: { notIn: [...CLOSED_STATUSES] } }, ...(b.tenantIds.length ? { tenantId: { in: b.tenantIds } } : {}) }, select: { id: true, tenantId: true } });
    const byTenant = new Map<string, string[]>();
    for (const x of users) byTenant.set(x.tenantId as string, [...(byTenant.get(x.tenantId as string) ?? []), x.id]);
    for (const [tenantId, ids] of byTenant) await this.notify.send(ids, { category: "announcement", type: "announcement", params: { title: b.title, body: b.body.slice(0, 500) }, link: "/notifications", tenantId });
    await this.audit.log(u, "platform.announcement_sent", { tenantId: null, entityType: "Announcement", entityId: a.id, details: { recipients: users.length, clients: byTenant.size } });
    return { ...a, recipients: users.length };
  }

  /** Integration health across clients. Status and log metadata only, never payloads or credentials. */
  @Get("integrations")
  async integrations(@Query("tenantId") tenantId?: string) {
    const tenants = await this.prisma.tenant.findMany({ where: tenantId ? { id: tenantId } : {}, include: { plan: true }, orderBy: { name: "asc" } });
    const conns = await this.prisma.integrationConnection.findMany({ where: { tenantId: { in: tenants.map((t) => t.id) } } });
    const smtp = await this.prisma.smtpConfig.findMany({ where: { tenantId: { in: tenants.map((t) => t.id) }, scope: "ORG" }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], select: { tenantId: true, status: true, provider: true, lastTestedAt: true, lastError: true } });
    const since = new Date(Date.now() - 7 * 86400_000);
    const failures = await this.prisma.integrationLog.groupBy({ by: ["tenantId", "provider"], where: { status: "FAILED", createdAt: { gte: since } }, _count: true });
    const fail = new Map(failures.map((f) => [`${f.tenantId}:${f.provider}`, f._count]));
    const feats = new Map((await this.catalog.features()).map((f) => [f.key, f]));
    return tenants.map((t) => {
      const alloc = new Set(this.catalog.allocation(t));
      const s = smtp.find((x) => x.tenantId === t.id);
      return {
        id: t.id, name: t.name,
        providers: PROVIDERS.map((p) => {
          const c = conns.find((x) => x.tenantId === t.id && x.provider === p.key) ?? null;
          const allowed = alloc.has(p.key) && !!feats.get(p.key)?.enabled;
          return { provider: p.key, name: p.name, status: integrationStatus(allowed, c), lastSyncAt: c?.lastSyncAt ?? null, lastTestedAt: c?.lastTestedAt ?? null, lastError: c?.lastError ?? null, failures7d: fail.get(`${t.id}:${p.key}`) ?? 0 };
        }),
        smtp: { allowed: alloc.has("smtp"), status: s?.status ?? "NOT_CONFIGURED", provider: s?.provider ?? null, lastTestedAt: s?.lastTestedAt ?? null, lastError: s?.lastError ?? null },
      };
    });
  }

  @Get("integration-logs")
  async logs(@Query("tenantId") tenantId?: string, @Query("provider") provider?: string, @Query("status") status?: string) {
    const rows = await this.prisma.integrationLog.findMany({
      where: { ...(tenantId ? { tenantId } : {}), ...(provider ? { provider } : {}), ...(status ? { status } : {}) },
      orderBy: { createdAt: "desc" }, take: 300,
      select: { id: true, tenantId: true, provider: true, direction: true, action: true, status: true, message: true, createdAt: true },
    });
    const tenants = new Map((await this.prisma.tenant.findMany({ select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    // Messages can name client records, so only connection errors are shown to the Console
    return rows.map((r) => ({ ...r, message: r.status === "FAILED" && r.direction === "OUTBOUND" ? r.message : null, tenant: tenants.get(r.tenantId) }));
  }
}
