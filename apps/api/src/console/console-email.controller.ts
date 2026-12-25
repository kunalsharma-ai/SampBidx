import { BadRequestException, Body, Controller, Delete, Get, HttpCode, NotFoundException, Param, Post, Put, Query } from "@nestjs/common";
import type { EmailLog, Prisma } from "@prisma/client";
import { cleanSmtpPassword, cleanSmtpUsername, trimPastedSecret, defaultMailTemplate, smtpEncryption, SMTP_PROVIDER_KEYS, SMTP_PROVIDERS } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import { CurrentUser, Platform } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { encryptSecret } from "../common/crypto";
import { ActivationService } from "../auth/activation.service";
import { SmtpService } from "../smtp/smtp.service";
import { MailPolicyService, type PlatformEmailSettings } from "../smtp/policy";
import { presentConfig } from "../smtp/smtp.controller";

const EMAIL_FEATURES = ["smtp", "smtp_personal", "email_analytics"];

const PLATFORM_MAIL: Prisma.EmailLogWhereInput = { OR: [{ tenantId: null }, { kind: "ACCOUNT", OR: [{ source: "PLATFORM" }, { configScope: { in: ["PLATFORM", "ENV"] } }, { configScope: null }] }] };

/** A message as the delivery log shows it. "Accepted" means that the mail server took it; "delivered" only when the provider confirmed it. */
function presentMail(m: EmailLog, organisation: string | null) {
  return {
    id: m.id, organisation, tenantId: m.tenantId, userId: m.userId, to: m.to, from: m.fromEmail, category: m.kind === "TEST" ? "Test e-mail" : (m.templateKey && defaultMailTemplate(m.templateKey)?.name) || "Account e-mail", templateKey: m.templateKey,
    // One-time codes are part of some subjects.
    subject: m.subject.replace(/\b\d{6}\b/g, "••••••"), status: m.status, attempts: m.attempts, error: m.error, smtpResponse: m.smtpResponse, createdAt: m.createdAt, sentAt: m.sentAt, deliveredAt: m.deliveredAt, bouncedAt: m.bouncedAt, nextAttemptAt: m.nextAttemptAt,
    retry: m.kind === "ACCOUNT" && (["RETRYING", "QUEUED"].includes(m.status) || (m.status === "FAILED" && (!!m.bodyEnc || (!!m.userId && /^INVITE_|^INVITATION_RESENT$|^ACCOUNT_ACTIVATION$|^PASSWORD_SETUP$/.test(m.templateKey ?? ""))))),
  };
}

/**
 * Console Admin: the e-mail module across the platform. The Console switches the module and its parts on or off,
 * sets platform rules, runs the platform connection for account e-mails and watches health. It sees counts and
 * statuses only: never a client's SMTP password, account details or e-mail content.
 */
@Platform()
@Controller("console/email")
export class ConsoleEmailController {
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService, private smtp: SmtpService, private policies: MailPolicyService, private activation: ActivationService) {}

  @Get()
  async overview() {
    const feats = (await this.catalog.features()).filter((f) => EMAIL_FEATURES.includes(f.key));
    const tenants = await this.prisma.tenant.findMany({ include: { plan: true }, orderBy: { name: "asc" } });
    const since = new Date(Date.now() - 7 * 86400_000);
    const [configs, stats, platformCfg] = await Promise.all([
      this.prisma.smtpConfig.groupBy({ by: ["tenantId", "scope", "status"], where: { tenantId: { not: null } }, _count: true }),
      this.prisma.emailLog.groupBy({ by: ["tenantId", "status"], where: { createdAt: { gte: since }, status: { not: "DRAFT" } }, _count: true }),
      this.smtp.platformConfig(),
    ]);
    const server = this.smtp.envConfig();
    const plans = await this.prisma.plan.findMany({ where: { status: { not: "ARCHIVED" } }, select: { id: true, name: true, features: true } });
    const pending = new Set(["QUEUED", "SENDING", "RETRYING", "SCHEDULED"]);
    const health = tenants.map((t) => {
      const alloc = new Set(this.catalog.allocation(t));
      const cs = configs.filter((c) => c.tenantId === t.id);
      const ms = stats.filter((s) => s.tenantId === t.id);
      const sum = (f: (s: string) => boolean) => ms.filter((m) => f(m.status)).reduce((a, m) => a + m._count, 0);
      const org = cs.filter((c) => c.scope === "ORG");
      return {
        id: t.id, name: t.name, status: t.status, plan: t.plan?.name ?? null,
        entitlements: { smtp: alloc.has("smtp"), personal: alloc.has("smtp_personal"), analytics: alloc.has("email_analytics") },
        connections: { total: cs.reduce((a, c) => a + c._count, 0), organisation: org.reduce((a, c) => a + c._count, 0), personal: cs.filter((c) => c.scope === "USER").reduce((a, c) => a + c._count, 0), connected: cs.filter((c) => c.status === "CONNECTED").reduce((a, c) => a + c._count, 0), failing: cs.filter((c) => c.status === "ERROR" || c.status === "AUTH_FAILED").reduce((a, c) => a + c._count, 0) },
        last7: { accepted: sum((s) => ["SENT", "DELIVERED", "BOUNCED"].includes(s)), failed: sum((s) => s === "FAILED"), bounced: sum((s) => s === "BOUNCED"), pending: sum((s) => pending.has(s)) },
      };
    });
    const platformStats = stats.filter((s) => s.tenantId === null);
    const all = (f: (s: string) => boolean) => stats.filter((m) => f(m.status)).reduce((a, m) => a + m._count, 0);
    return {
      module: Object.fromEntries(feats.map((f) => [f.key, { name: f.name, enabled: f.enabled }])),
      plans: plans.map((p) => ({ id: p.id, name: p.name, smtp: p.features.includes("smtp"), personal: p.features.includes("smtp_personal"), analytics: p.features.includes("email_analytics") })),
      settings: await this.policies.platform(),
      platformConnection: platformCfg ? { ...presentConfig(platformCfg, { details: true }), ...(await this.smtp.lastMessages(platformCfg)) } : null,
      serverMail: server ? { host: server.host, port: server.port, encryption: server.encryption, username: server.username, fromName: server.fromName, fromEmail: server.fromEmail, status: server.status, lastError: server.lastError, lastTestedAt: server.lastTestedAt, ...(await this.smtp.lastMessages(server)) } : null,
      failed: await this.prisma.emailLog.count({ where: { AND: [PLATFORM_MAIL, { status: "FAILED" }] } }),
      providers: SMTP_PROVIDERS,
      totals: { accepted: all((s) => ["SENT", "DELIVERED", "BOUNCED"].includes(s)), failed: all((s) => s === "FAILED"), bounced: all((s) => s === "BOUNCED"), pending: all((s) => pending.has(s)), platformAccount: platformStats.reduce((a, m) => a + m._count, 0) },
      health,
    };
  }

  /** Switch the e-mail module, personal connections or analytics on or off for every client. */
  @Put("module")
  async module(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ feature: z.enum(EMAIL_FEATURES as [string, ...string[]]), enabled: z.boolean() }), body);
    await this.prisma.feature.update({ where: { key: b.feature }, data: { enabled: b.enabled } });
    this.catalog.invalidate();
    await this.audit.log(u, "console.email_module", { tenantId: null, details: b });
    return { ok: true };
  }

  /** Include or remove an e-mail entitlement in a subscription plan. */
  @Put("plans")
  async plans(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ planId: z.string().uuid(), feature: z.enum(EMAIL_FEATURES as [string, ...string[]]), included: z.boolean() }), body);
    const p = await this.prisma.plan.findUnique({ where: { id: b.planId } });
    if (!p) throw new NotFoundException("Plan not found");
    const set = new Set(p.features);
    if (b.included) { set.add(b.feature); if (b.feature !== "smtp") set.add("smtp"); } else { set.delete(b.feature); if (b.feature === "smtp") { set.delete("smtp_personal"); set.delete("email_analytics"); } }
    await this.prisma.plan.update({ where: { id: p.id }, data: { features: [...set], version: { increment: 1 } } });
    await this.audit.log(u, "console.email_entitlement", { tenantId: null, entityType: "Plan", entityId: p.id, details: b });
    return { ok: true };
  }

  @Put("settings")
  async settings(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({
      personalSmtpAllowed: z.boolean(), tenantPlatformFallback: z.boolean(), maxAttachmentMb: z.number().int().min(1).max(100),
      blockedExtensions: z.array(z.string().trim().toLowerCase().regex(/^\.?[a-z0-9]{1,10}$/, "Use extensions such as zip or .xlsm")).max(50).default([]),
      maxConfigsPerTenant: z.number().int().min(1).max(1000), maxDailyPerTenant: z.number().int().min(0).max(10_000_000),
    }), body) as PlatformEmailSettings;
    const s = await this.prisma.systemState.findUniqueOrThrow({ where: { id: 1 } });
    await this.prisma.systemState.update({ where: { id: 1 }, data: { settings: { ...(s.settings as object), email: { ...b, blockedExtensions: b.blockedExtensions.map((x) => x.replace(/^\./, "")) } } } });
    await this.audit.log(u, "console.email_settings", { tenantId: null, details: b as unknown as Record<string, unknown> });
    return this.policies.platform();
  }

  /** The platform connection: account e-mails for the Console, requests for new organisations and (when allowed) clients without their own SMTP. */
  @Put("platform-smtp")
  async savePlatform(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({
      name: z.string().trim().min(1).max(80).default("Platform mail"), provider: z.string().refine((p) => SMTP_PROVIDER_KEYS.includes(p), "Choose a provider"),
      host: z.string().trim().min(3).max(255).regex(/^[a-zA-Z0-9.-]+$/, "Enter a host name such as smtp.example.com"), port: z.number().int().min(1).max(65535), encryption: z.enum(["SSL", "TLS", "STARTTLS"]),
      authEnabled: z.boolean().default(true), username: z.string().transform(cleanSmtpUsername).pipe(z.string().max(254)).nullable().optional(), password: z.string().max(512).transform(trimPastedSecret).nullable().optional(),
      fromName: z.string().trim().min(1, "Enter the sender name").max(120), fromEmail: z.string().trim().toLowerCase().email("Enter a valid sender email"),
      replyTo: z.string().trim().toLowerCase().email().nullable().optional().or(z.literal("")), providerDailyLimit: z.number().int().min(0).default(0), providerPerMinute: z.number().int().min(0).default(0), timeoutSec: z.number().int().min(5).max(120).default(20),
    }), body);
    const existing = await this.smtp.platformConfig();
    if (b.authEnabled && !b.username) throw new BadRequestException({ message: "Enter the SMTP username", fields: [{ path: "username", message: "Required" }] });
    if (b.authEnabled && !b.password && !existing?.passwordEnc) throw new BadRequestException({ message: "Enter the SMTP password", fields: [{ path: "password", message: "Required" }] });
    const data = {
      name: b.name, provider: b.provider, host: b.host.toLowerCase(), port: b.port, encryption: smtpEncryption(b.port, b.encryption), authEnabled: b.authEnabled, username: b.authEnabled ? b.username : null,
      passwordEnc: !b.authEnabled ? null : b.password ? encryptSecret(cleanSmtpPassword(b.host, b.password)) : existing?.passwordEnc ?? null, fromName: b.fromName, fromEmail: b.fromEmail, replyTo: b.replyTo || null,
      providerDailyLimit: b.providerDailyLimit, providerPerMinute: b.providerPerMinute, timeoutSec: b.timeoutSec, status: "NOT_TESTED", lastError: null, updatedById: u.id, active: true,
    };
    const saved = existing
      ? await this.prisma.smtpConfig.update({ where: { id: existing.id }, data })
      : await this.prisma.smtpConfig.create({ data: { ...data, tenantId: null, scope: "PLATFORM", isDefault: true, createdById: u.id } });
    await this.audit.log(u, existing ? "console.platform_smtp_updated" : "console.platform_smtp_created", { tenantId: null, entityType: "SmtpConfig", entityId: saved.id, details: { host: data.host, port: data.port, passwordChanged: !!b.password } });
    const { result, config } = await this.smtp.check(saved);
    await this.audit.log(u, result.ok ? "console.platform_smtp_test_passed" : "console.platform_smtp_test_failed", { tenantId: null, entityType: "SmtpConfig", entityId: saved.id, details: { error: result.error, afterSaving: true } });
    return { ...presentConfig(config, { details: true }), check: { ok: result.ok, error: result.error, steps: result.steps } };
  }

  /** Connects and signs in for real and reports each step. Without a saved connection it checks the server's own mail settings. */
  @Post("platform-smtp/test")
  @HttpCode(200)
  async testPlatform(@CurrentUser() u: AuthUser) {
    const c = await this.smtp.platformConfig();
    if (!c) {
      const s = await this.smtp.checkServerMail();
      if (!s) throw new NotFoundException("Save the platform connection first");
      return { ok: s.ok, error: s.error, steps: s.steps, config: null };
    }
    const { result: r, config: saved } = await this.smtp.check(c);
    await this.audit.log(u, r.ok ? "console.platform_smtp_test_passed" : "console.platform_smtp_test_failed", { tenantId: null, entityType: "SmtpConfig", entityId: c.id, details: { error: r.error } });
    return { ok: r.ok, error: r.error, steps: r.steps, config: presentConfig(saved, { details: true }) };
  }

  @Post("platform-smtp/test-email")
  @HttpCode(200)
  async testPlatformEmail(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ to: z.string().trim().toLowerCase().email("Enter a valid email") }), body);
    const c = (await this.smtp.platformConfig()) ?? this.smtp.envConfig();
    if (!c) throw new NotFoundException("Save the platform connection first");
    const r = await this.smtp.testSend(c, b.to, { id: u.id, tenantId: null });
    await this.audit.log(u, r.ok ? "console.platform_smtp_test_email" : "console.platform_smtp_test_email_failed", { tenantId: null, entityType: "SmtpConfig", entityId: c.id, details: { error: r.ok ? undefined : r.error } });
    return r;
  }

  /**
   * Delivery log of the e-mails the platform is responsible for: everything without an organisation, and account e-mails
   * that went, or should have gone, through the platform connection. Never the text, a code or a link.
   */
  @Get("messages")
  async messages(@Query() query: Record<string, string | undefined>) {
    const f = parse(z.object({
      status: z.enum(["all", "pending", "sent", "failed", "bounced"]).default("all"), template: z.string().max(60).optional(), q: z.string().trim().max(120).optional(), page: z.coerce.number().int().min(1).default(1),
    }), query);
    const states: Record<string, string[]> = { pending: ["QUEUED", "SENDING", "RETRYING", "SCHEDULED"], sent: ["SENT", "DELIVERED"], failed: ["FAILED"], bounced: ["BOUNCED"] };
    const where: Prisma.EmailLogWhereInput = { AND: [PLATFORM_MAIL, f.status === "all" ? { status: { not: "DRAFT" } } : { status: { in: states[f.status] } }, ...(f.template ? [{ templateKey: f.template }] : []), ...(f.q ? [{ OR: [{ to: { has: f.q.toLowerCase() } }, { fromEmail: { contains: f.q, mode: "insensitive" as const } }, { error: { contains: f.q, mode: "insensitive" as const } }, { subject: { contains: f.q, mode: "insensitive" as const } }] }] : [])] };
    const size = 25;
    const [total, rows] = await Promise.all([this.prisma.emailLog.count({ where }), this.prisma.emailLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (f.page - 1) * size, take: size })]);
    const names = new Map((await this.prisma.tenant.findMany({ where: { id: { in: rows.map((r) => r.tenantId).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    return { total, page: f.page, pageSize: size, items: rows.map((r) => presentMail(r, r.tenantId ? names.get(r.tenantId) ?? null : null)) };
  }

  /** Sends a failed e-mail again. Invitations and password links go out with a new link. */
  @Post("messages/:id/retry")
  @HttpCode(200)
  async retry(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const m = await this.prisma.emailLog.findFirst({ where: { AND: [{ id }, PLATFORM_MAIL] } });
    if (!m) throw new NotFoundException("E-mail not found");
    return this.activation.retry(m, u);
  }

  @Delete("platform-smtp")
  async deletePlatform(@CurrentUser() u: AuthUser) {
    const c = await this.smtp.platformConfig();
    if (!c) throw new NotFoundException("No platform connection");
    await this.prisma.smtpConfig.delete({ where: { id: c.id } });
    await this.audit.log(u, "console.platform_smtp_deleted", { tenantId: null, entityType: "SmtpConfig", entityId: c.id });
    return { ok: true };
  }
}
