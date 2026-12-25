import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import type { SmtpConfig } from "@prisma/client";
import { cleanSmtpPassword, cleanSmtpUsername, trimPastedSecret, smtpEncryption, EMAIL_FEATURE_KEYS, EMAIL_MODES, SMTP_PROVIDERS, SMTP_PROVIDER_KEYS } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Public, RequireFeature, SuperOnly } from "../common/decorators";
import { OAUTH, OAuthService, redirectUri, type OAuthProvider } from "./oauth";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { encryptSecret, decryptSecret, keyedHash, newToken } from "../common/crypto";
import { SMTP_PRESETS, SmtpService } from "./smtp.service";
import { MailPolicyService, type EffectiveMailPolicy, type MailActor } from "./policy";
import { NotifyService } from "../notifications/notify.service";
import { FilesService } from "../files/files.service";
import { sanitizeMailHtml } from "./sanitize";

const emails = z.array(z.string().trim().toLowerCase().email("Enter valid email addresses")).max(50);
const host = z.string().trim().min(3, "Enter the SMTP host").max(255).regex(/^[a-zA-Z0-9.-]+$/, "Enter a host name such as smtp.example.com");
const connectionSchema = z.object({
  name: z.string().trim().min(1, "Give the connection a name").max(80).default("SMTP connection"),
  provider: z.string().refine((p) => SMTP_PROVIDER_KEYS.includes(p), "Choose a provider"),
  host, port: z.number().int().min(1).max(65535),
  encryption: z.enum(["SSL", "TLS", "STARTTLS"]), // "TLS" is the older name of SSL
  authEnabled: z.boolean().default(true),
  username: z.string().transform(cleanSmtpUsername).pipe(z.string().max(254)).optional().nullable(),
  /** Leave empty to keep the stored password */
  password: z.string().max(512).transform(trimPastedSecret).optional().nullable(),
  fromName: z.string().trim().min(1, "Enter the sender name").max(120),
  fromEmail: z.string().trim().toLowerCase().email("Enter a valid sender email"),
  replyTo: z.string().trim().toLowerCase().email("Enter a valid reply-to email").optional().nullable().or(z.literal("")),
  defaultCc: emails.default([]), defaultBcc: emails.default([]),
  signatureHtml: z.string().max(20000).optional().nullable(),
  providerDailyLimit: z.number().int().min(0).max(10_000_000).default(0),
  providerPerMinute: z.number().int().min(0).max(100_000).default(0),
  timeoutSec: z.number().int().min(5).max(120).default(20),
  isDefault: z.boolean().optional(),
  fallbackOrder: z.number().int().min(1).max(99).nullable().optional(),
  active: z.boolean().optional(),
});
const createSchema = connectionSchema.extend({ scope: z.enum(["ORG", "WORKSPACE", "USER"]).default("ORG"), workspaceId: z.string().uuid().optional().nullable() });

const SECRET_FIELDS = ["passwordEnc", "oauthClientSecretEnc", "oauthRefreshTokenEnc", "eventTokenHash", "eventTokenEnc"] as const;

/** A connection as the browser may see it: never a password, secret or token. Members see the organisation's account details only when a Super Admin allows. */
export function presentConfig(c: SmtpConfig | null, o: { details?: boolean; webhook?: boolean } = { details: true }) {
  if (!c) return null;
  const rest = { ...c } as Record<string, unknown>;
  for (const k of SECRET_FIELDS) delete rest[k];
  const base = { ...rest, hasPassword: !!c.passwordEnc, hasClientSecret: !!c.oauthClientSecretEnc, oauthSignedIn: !!c.oauthRefreshTokenEnc, eventsConnected: !!c.eventTokenHash,
    eventsUrl: o.webhook && c.eventTokenEnc ? `${process.env.API_PUBLIC_ORIGIN ?? process.env.WEB_ORIGIN ?? "http://localhost:3000"}/api/public/mail-events/${decryptSecret(c.eventTokenEnc)}` : undefined };
  if (o.details) return base;
  return { id: c.id, scope: c.scope, name: c.name, provider: c.provider, status: c.status, active: c.active, isDefault: c.isDefault, fromName: c.fromName, fromEmail: c.fromEmail, replyTo: c.replyTo, defaultCc: c.defaultCc, defaultBcc: c.defaultBcc, signatureHtml: c.signatureHtml, lastTestedAt: c.lastTestedAt, authType: c.authType, hidden: true };
}

export async function mailContext(policies: MailPolicyService, u: AuthUser): Promise<{ actor: MailActor; eff: EffectiveMailPolicy }> {
  const actor = await policies.actor(u.id);
  if (!actor) throw new ForbiddenException("E-mail is available inside an organisation only");
  return { actor, eff: await policies.effective(actor) };
}

/**
 * Email and SMTP: connections for the organisation, its workspaces and (when allowed) individual people,
 * the organisation's e-mail policy, and the older single-connection endpoints kept for earlier screens.
 */
@Controller()
export class SmtpController {
  constructor(private prisma: PrismaService, private audit: AuditService, private smtp: SmtpService, private notify: NotifyService, private files: FilesService, private oauth: OAuthService, private policies: MailPolicyService) {}

  private tid = (u: AuthUser) => u.tenantId as string;

  /** What this person can see and do with e-mail right now. */
  @RequireFeature("smtp", "view")
  @Get("smtp")
  async overview(@CurrentUser() u: AuthUser) {
    const { actor, eff } = await mailContext(this.policies, u);
    const org = await this.smtp.config(this.tid(u));
    const chain = await this.smtp.orgChain(this.tid(u), actor.workspaceId, actor.parentWorkspaceId);
    const personal = actor.level === "super" ? [] : await this.smtp.personalConfigs(u.id);
    const resolved = await this.smtp.resolve(this.tid(u), u.id, { kind: "COMPOSED" });
    const settings = await this.prisma.mailUserSettings.findUnique({ where: { userId: u.id } });
    // Delivery falls back along the chain, so show the first connection that works (or the first one when none has passed a test).
    const firstWorking = <T extends { status: string }>(list: T[]) => list.find((c) => c.status === "CONNECTED") ?? list[0] ?? null;
    const sending = firstWorking(resolved.chain);
    const orgFirst = firstWorking(chain);
    return {
      level: actor.level,
      policy: eff,
      config: presentConfig(org, { details: eff.showOrgDetails }),
      organisation: orgFirst ? presentConfig(orgFirst, { details: eff.showOrgDetails }) : null,
      personal: personal.map((c) => ({ ...presentConfig(c, { details: true, webhook: true }), usable: eff.mode !== "ORG_ONLY" })),
      sending: sending ? { ...presentConfig(sending, { details: sending.scope === "USER" || eff.showOrgDetails }), source: resolved.source } : null,
      settings: settings ?? { source: "ORG", signatureHtml: null, replyTo: null, confirmBeforeSend: true },
      usage: await this.smtp.usage(this.tid(u), actor),
      presets: SMTP_PRESETS, providers: SMTP_PROVIDERS, canConfigure: actor.level === "super",
      oauth: { redirectUri: redirectUri(), providers: Object.fromEntries(Object.entries(OAUTH).map(([k, v]) => [k, { name: v.name, console: v.console, smtp: v.smtp, imap: v.imap }])) },
    };
  }

  // ------------------------------------------------------------------ connections

  @RequireFeature("smtp", "view")
  @Get("smtp/configs")
  async list(@CurrentUser() u: AuthUser) {
    const { actor } = await mailContext(this.policies, u);
    if (actor.level !== "super") return (await this.smtp.personalConfigs(u.id)).map((c) => presentConfig(c, { details: true, webhook: true }));
    const rows = await this.prisma.smtpConfig.findMany({ where: { tenantId: this.tid(u) }, orderBy: [{ scope: "asc" }, { isDefault: "desc" }, { createdAt: "asc" }] });
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.ownerUserId).filter(Boolean) as string[] } }, select: { id: true, name: true, email: true } })).map((p) => [p.id, p]));
    const ws = new Map((await this.prisma.workspace.findMany({ where: { tenantId: this.tid(u) }, select: { id: true, name: true } })).map((w) => [w.id, w]));
    const since = new Date(Date.now() - 7 * 86400_000);
    const stats = await this.prisma.emailLog.groupBy({ by: ["configId", "status"], where: { tenantId: this.tid(u), createdAt: { gte: since }, configId: { not: null } }, _count: true });
    return rows.map((c) => ({
      // A person's own connection: the Super Admin sees that it exists and its state, never its account or password.
      ...(c.scope === "USER" ? presentConfig(c, { details: false }) : presentConfig(c, { details: true, webhook: true })),
      owner: c.ownerUserId ? people.get(c.ownerUserId) ?? null : null,
      workspace: c.workspaceId ? ws.get(c.workspaceId) ?? null : null,
      last7: Object.fromEntries(stats.filter((s) => s.configId === c.id).map((s) => [s.status, s._count])),
    }));
  }

  /** Who may change a connection, and how. */
  private async guard(u: AuthUser, id: string, action: "edit" | "delete" | "toggle" | "use") {
    const c = await this.prisma.smtpConfig.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!c) throw new NotFoundException("Connection not found");
    const { actor, eff } = await mailContext(this.policies, u);
    if (c.scope === "USER") {
      if (actor.level === "super") {
        // A Super Admin can switch off or remove a person's connection (revoking it), but never open or change its credentials.
        if (action === "toggle" || action === "delete") return { c, actor, eff };
        throw new ForbiddenException("Only the person who owns this connection can change it");
      }
      if (c.ownerUserId !== u.id) throw new NotFoundException("Connection not found");
      if (!eff.canConfigurePersonal) throw new ForbiddenException("Your organisation has not allowed you to use your own SMTP");
      if ((action === "edit" || action === "toggle") && !eff.canEditPersonal) throw new ForbiddenException("Your organisation does not allow changes to SMTP settings");
      if (action === "delete" && !eff.canDeletePersonal) throw new ForbiddenException("Your organisation does not allow removing SMTP connections");
      return { c, actor, eff };
    }
    if (actor.level !== "super") throw new ForbiddenException("Only Super Admins can manage the organisation's SMTP");
    if (!u.access.smtp || u.access.smtp.level !== "full") throw new ForbiddenException("You need full access to Email and SMTP");
    return { c, actor, eff };
  }

  private async makeDefault(c: SmtpConfig) {
    const where = c.scope === "USER" ? { scope: "USER", ownerUserId: c.ownerUserId } : c.scope === "WORKSPACE" ? { scope: "WORKSPACE", workspaceId: c.workspaceId } : { scope: "ORG", tenantId: c.tenantId };
    await this.prisma.$transaction([
      this.prisma.smtpConfig.updateMany({ where: { ...where, isDefault: true, id: { not: c.id } }, data: { isDefault: false } }),
      this.prisma.smtpConfig.update({ where: { id: c.id }, data: { isDefault: true, active: true } }),
    ]);
  }

  private connectionData(b: z.infer<typeof connectionSchema>, existing: SmtpConfig | null, u: AuthUser) {
    if (b.authEnabled && !b.username) throw new BadRequestException({ message: "Enter the SMTP username", fields: [{ path: "username", message: "Required when authentication is on" }] });
    if (b.authEnabled && !b.password && !existing?.passwordEnc) throw new BadRequestException({ message: "Enter the SMTP password", fields: [{ path: "password", message: "Required" }] });
    const changedServer = !existing || existing.host !== b.host.toLowerCase() || existing.port !== b.port || existing.username !== (b.username ?? null) || !!b.password || existing.encryption !== smtpEncryption(b.port, b.encryption);
    return {
      name: b.name, provider: b.provider, host: b.host.toLowerCase(), port: b.port, encryption: smtpEncryption(b.port, b.encryption), authEnabled: b.authEnabled,
      username: b.authEnabled ? b.username : null,
      passwordEnc: !b.authEnabled ? null : b.password ? encryptSecret(cleanSmtpPassword(b.host, b.password)) : existing?.passwordEnc ?? null,
      fromName: b.fromName, fromEmail: b.fromEmail, replyTo: b.replyTo || null, defaultCc: b.defaultCc, defaultBcc: b.defaultBcc,
      signatureHtml: b.signatureHtml ? sanitizeMailHtml(b.signatureHtml) : null, providerDailyLimit: b.providerDailyLimit, providerPerMinute: b.providerPerMinute, timeoutSec: b.timeoutSec,
      ...(b.fallbackOrder !== undefined ? { fallbackOrder: b.fallbackOrder } : {}), ...(b.active !== undefined ? { active: b.active } : {}),
      // New server or credentials: the connection must be verified again before it shows as connected.
      ...(changedServer ? { status: "NOT_TESTED", lastError: null, authType: "PASSWORD", oauthRefreshTokenEnc: null, oauthAccount: null, oauthConnectedAt: null } : {}),
      updatedById: u.id,
    };
  }

  /** Saving is not connecting: a new server or password is tried at once, and the answer says what happened. */
  private async checked(u: AuthUser, c: SmtpConfig) {
    const { result, config } = await this.smtp.check(c);
    await this.audit.log(u, result.ok ? "smtp.test_passed" : "smtp.test_failed", { entityType: "SmtpConfig", entityId: c.id, details: { error: result.error, afterSaving: true } });
    return { ...presentConfig(config, { details: true, webhook: true }), check: { ok: result.ok, error: result.error, steps: result.steps } };
  }

  @RequireFeature("smtp", "edit")
  @Post("smtp/configs")
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(createSchema, body);
    const { actor, eff } = await mailContext(this.policies, u);
    const tenantId = this.tid(u);
    if (b.scope === "USER") {
      if (actor.level === "super") throw new BadRequestException("Super Admins manage organisation connections");
      if (!eff.canConfigurePersonal) throw new ForbiddenException("Your organisation has not allowed you to connect your own SMTP");
      if (!eff.canEditPersonal) throw new ForbiddenException("Your organisation does not allow changes to SMTP settings");
    } else {
      if (actor.level !== "super" || u.access.smtp?.level !== "full") throw new ForbiddenException("Only Super Admins can add organisation connections");
      if (b.scope === "WORKSPACE") {
        if (!b.workspaceId) throw new BadRequestException({ message: "Choose the team", fields: [{ path: "workspaceId", message: "Required" }] });
        if (!(await this.prisma.workspace.findFirst({ where: { id: b.workspaceId, tenantId, archivedAt: null } }))) throw new BadRequestException("Team not found");
      }
    }
    const platform = await this.policies.platform();
    if ((await this.prisma.smtpConfig.count({ where: { tenantId } })) >= platform.maxConfigsPerTenant) throw new ForbiddenException(`Your organisation can hold at most ${platform.maxConfigsPerTenant} SMTP connections`);
    const data = this.connectionData(b, null, u);
    const scopeWhere = b.scope === "USER" ? { scope: "USER", ownerUserId: u.id } : b.scope === "WORKSPACE" ? { scope: "WORKSPACE", workspaceId: b.workspaceId } : { scope: "ORG", tenantId };
    const first = !(await this.prisma.smtpConfig.findFirst({ where: scopeWhere }));
    const row = await this.prisma.smtpConfig.create({ data: { ...data, tenantId, scope: b.scope, workspaceId: b.scope === "WORKSPACE" ? b.workspaceId : null, ownerUserId: b.scope === "USER" ? u.id : null, createdById: u.id, isDefault: false } });
    if (first || b.isDefault) await this.makeDefault(row);
    await this.audit.log(u, "smtp.created", { entityType: "SmtpConfig", entityId: row.id, details: { scope: b.scope, name: b.name, host: data.host, port: data.port, encryption: data.encryption } });
    return this.checked(u, await this.prisma.smtpConfig.findUniqueOrThrow({ where: { id: row.id } }));
  }

  @RequireFeature("smtp", "edit")
  @Put("smtp/configs/:id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { c } = await this.guard(u, id, "edit");
    const b = parse(connectionSchema, body);
    const data = this.connectionData(b, c, u);
    const saved = await this.prisma.smtpConfig.update({ where: { id }, data });
    if (data.status === "NOT_TESTED") this.oauth.forget(id);
    if (b.isDefault && !c.isDefault) await this.makeDefault(saved);
    await this.audit.log(u, "smtp.updated", { entityType: "SmtpConfig", entityId: id, details: { host: data.host, port: data.port, encryption: data.encryption, passwordChanged: !!b.password } });
    const now = await this.prisma.smtpConfig.findUniqueOrThrow({ where: { id } });
    return now.status === "NOT_TESTED" ? this.checked(u, now) : { ...presentConfig(now, { details: true, webhook: true }), check: null };
  }

  @RequireFeature("smtp", "edit")
  @Delete("smtp/configs/:id")
  async remove(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const { c } = await this.guard(u, id, "delete");
    await this.prisma.smtpConfig.delete({ where: { id } });
    this.oauth.forget(id);
    // Another connection of the same kind becomes the default.
    if (c.isDefault) {
      const next = await this.prisma.smtpConfig.findFirst({ where: c.scope === "USER" ? { scope: "USER", ownerUserId: c.ownerUserId } : c.scope === "WORKSPACE" ? { scope: "WORKSPACE", workspaceId: c.workspaceId } : { scope: "ORG", tenantId: c.tenantId }, orderBy: { createdAt: "asc" } });
      if (next) await this.makeDefault(next);
    }
    await this.audit.log(u, "smtp.deleted", { entityType: "SmtpConfig", entityId: id, details: { scope: c.scope, name: c.name, owner: c.ownerUserId } });
    if (c.scope === "USER" && c.ownerUserId && c.ownerUserId !== u.id) await this.notify.send([c.ownerUserId], { category: "smtp_failure", type: "smtp.failure", params: { error: `A Super Admin removed your SMTP connection "${c.name}". E-mail now goes through the organisation's connection.` }, tenantId: this.tid(u) });
    return { ok: true };
  }

  @RequireFeature("smtp", "edit")
  @Post("smtp/configs/:id/activate")
  @HttpCode(200)
  activate(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.toggle(u, id, true); }

  @RequireFeature("smtp", "edit")
  @Post("smtp/configs/:id/deactivate")
  @HttpCode(200)
  deactivate(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.toggle(u, id, false); }

  private async toggle(u: AuthUser, id: string, active: boolean) {
    const { c } = await this.guard(u, id, "toggle");
    await this.prisma.smtpConfig.update({ where: { id }, data: { active, ...(active ? {} : { isDefault: c.scope === "USER" ? c.isDefault : false }) } });
    if (!active && c.isDefault && c.scope !== "USER") {
      const next = await this.prisma.smtpConfig.findFirst({ where: { tenantId: c.tenantId, scope: c.scope, active: true, id: { not: id }, ...(c.scope === "WORKSPACE" ? { workspaceId: c.workspaceId } : {}) }, orderBy: { createdAt: "asc" } });
      if (next) await this.makeDefault(next);
    }
    await this.audit.log(u, active ? "smtp.activated" : "smtp.deactivated", { entityType: "SmtpConfig", entityId: id, details: { scope: c.scope, name: c.name } });
    return presentConfig(await this.prisma.smtpConfig.findUniqueOrThrow({ where: { id } }), { details: c.scope !== "USER" || c.ownerUserId === u.id });
  }

  @RequireFeature("smtp", "edit")
  @Post("smtp/configs/:id/default")
  @HttpCode(200)
  async setDefault(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const { c } = await this.guard(u, id, "edit");
    await this.makeDefault(c);
    await this.audit.log(u, "smtp.set_default", { entityType: "SmtpConfig", entityId: id, details: { scope: c.scope, name: c.name } });
    return { ok: true };
  }

  @RequireFeature("smtp", "edit")
  @Post("smtp/configs/:id/test")
  @HttpCode(200)
  async testConfig(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const { c } = await this.guard(u, id, "use");
    const { result: r, config: saved } = await this.smtp.check(c);
    await this.audit.log(u, r.ok ? "smtp.test_passed" : "smtp.test_failed", { entityType: "SmtpConfig", entityId: id, details: { error: r.error } });
    return { ok: r.ok, error: r.error, steps: r.steps, config: presentConfig(saved, { details: true, webhook: true }) };
  }

  @RequireFeature("smtp", "edit")
  @Post("smtp/configs/:id/test-email")
  @HttpCode(200)
  async testConfigEmail(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ to: z.string().trim().toLowerCase().email("Enter a valid email") }), body);
    const { c } = await this.guard(u, id, "use");
    const r = await this.smtp.testSend(c, b.to, { id: u.id, tenantId: u.tenantId });
    await this.audit.log(u, r.ok ? "smtp.test_email_sent" : "smtp.test_email_failed", { entityType: "SmtpConfig", entityId: id, details: { error: r.ok ? undefined : r.error } });
    return r;
  }

  @RequireFeature("smtp", "edit")
  @Post("smtp/configs/:id/disconnect")
  @HttpCode(200)
  async disconnectConfig(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const { c } = await this.guard(u, id, "edit");
    await this.prisma.smtpConfig.update({ where: { id }, data: { status: "DISCONNECTED", passwordEnc: null, oauthRefreshTokenEnc: null, lastError: null } });
    this.oauth.forget(id);
    await this.audit.log(u, "smtp.disconnected", { entityType: "SmtpConfig", entityId: id, details: { scope: c.scope, name: c.name } });
    return { ok: true };
  }

  /** Connection log: tests, changes and sign-ins for one connection. */
  @RequireFeature("smtp", "view")
  @Get("smtp/configs/:id/logs")
  async connectionLogs(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const { c } = await this.guard(u, id, "use");
    const rows = await this.prisma.auditLog.findMany({ where: { entityType: "SmtpConfig", entityId: { in: [id, ...(c.isDefault && c.scope === "ORG" ? [this.tid(u)] : [])] }, tenantId: this.tid(u) }, orderBy: { at: "desc" }, take: 100 });
    const recent = await this.prisma.emailLog.findMany({ where: { configId: id, tenantId: this.tid(u) }, orderBy: { createdAt: "desc" }, take: 30, select: { id: true, status: true, kind: true, subject: true, error: true, smtpResponse: true, createdAt: true, sentAt: true } });
    return { events: rows.map((r) => ({ id: String(r.id), action: r.action, actor: r.actorEmail, at: r.at, details: r.details })), recent: recent.map((m) => (m.kind === "ACCOUNT" ? { ...m, subject: "Account e-mail" } : m)) };
  }

  /** Delivery events: a secret URL the provider (SendGrid, Mailgun, Brevo, Amazon SES) posts delivery, bounce and open events to. */
  @RequireFeature("smtp", "edit")
  @Post("smtp/configs/:id/events-url")
  @HttpCode(200)
  async eventsUrl(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ enabled: z.boolean().default(true) }), body ?? {});
    const { c } = await this.guard(u, id, "edit");
    if (!b.enabled) {
      await this.prisma.smtpConfig.update({ where: { id }, data: { eventTokenHash: null, eventTokenEnc: null } });
      await this.audit.log(u, "smtp.events_disabled", { entityType: "SmtpConfig", entityId: id });
      return { url: null };
    }
    const token = newToken();
    const saved = await this.prisma.smtpConfig.update({ where: { id: c.id }, data: { eventTokenHash: keyedHash(`mail-events:${token}`), eventTokenEnc: encryptSecret(token) } });
    await this.audit.log(u, "smtp.events_url_created", { entityType: "SmtpConfig", entityId: id });
    return { url: (presentConfig(saved, { details: true, webhook: true }) as { eventsUrl?: string } | null)?.eventsUrl ?? null };
  }

  @RequireFeature("smtp", "edit")
  @Put("smtp/configs/:id/oauth")
  async saveConfigOAuth(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { c } = await this.guard(u, id, "edit");
    return this.applyOAuth(u, c, body);
  }

  @RequireFeature("smtp", "edit")
  @Post("smtp/configs/:id/oauth/start")
  @HttpCode(200)
  async startConfigOAuth(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.guard(u, id, "edit");
    const r = await this.oauth.start(id, u.id);
    await this.audit.log(u, "smtp.oauth_started", { entityType: "SmtpConfig", entityId: id });
    return r;
  }

  private async applyOAuth(u: AuthUser, existing: SmtpConfig, body: unknown) {
    const b = parse(z.object({
      provider: z.enum(["GOOGLE", "MICROSOFT"]),
      clientId: z.string().trim().min(8, "Enter the client ID").max(300),
      clientSecret: z.string().max(500).optional().nullable(),
      tenant: z.string().trim().max(100).regex(/^[A-Za-z0-9.-]*$/, "Use the directory (tenant) ID, a domain, or leave empty").optional().nullable(),
      fromName: z.string().trim().min(1, "Enter the sender name").max(120),
      replyTo: z.string().trim().toLowerCase().email("Enter a valid reply-to email").optional().nullable().or(z.literal("")),
    }), body);
    const sameApp = existing.oauthProvider === b.provider && existing.oauthClientId === b.clientId;
    if (!b.clientSecret && !(sameApp && existing.oauthClientSecretEnc)) throw new BadRequestException({ message: "Enter the client secret", fields: [{ path: "clientSecret", message: "Required" }] });
    const p = OAUTH[b.provider as OAuthProvider];
    const data = {
      provider: b.provider === "GOOGLE" ? "GMAIL" : "OUTLOOK", host: p.smtp.host, port: p.smtp.port, encryption: p.smtp.encryption, authEnabled: true,
      authType: "OAUTH2", oauthProvider: b.provider, oauthClientId: b.clientId, oauthTenant: b.provider === "MICROSOFT" ? b.tenant || "common" : null,
      oauthClientSecretEnc: b.clientSecret ? encryptSecret(b.clientSecret) : existing.oauthClientSecretEnc ?? null,
      ...(sameApp ? {} : { oauthRefreshTokenEnc: null, oauthAccount: null, oauthConnectedAt: null }),
      passwordEnc: null, fromName: b.fromName, replyTo: b.replyTo || null, status: "NOT_TESTED", lastError: null, updatedById: u.id,
    };
    const saved = await this.prisma.smtpConfig.update({ where: { id: existing.id }, data });
    this.oauth.forget(existing.id);
    await this.audit.log(u, "smtp.oauth_configured", { entityType: "SmtpConfig", entityId: existing.id, details: { provider: b.provider, clientId: b.clientId, secretChanged: !!b.clientSecret } });
    return presentConfig(saved, { details: true, webhook: true });
  }

  // ------------------------------------------------------------------ policy (Super Admin)

  @SuperOnly()
  @RequireFeature("smtp", "view")
  @Get("smtp/policy")
  async getPolicy(@CurrentUser() u: AuthUser) {
    const tenantId = this.tid(u);
    const [p, entitled, platform] = await Promise.all([this.policies.policy(tenantId), this.policies.personalEntitled(tenantId), this.policies.platform()]);
    const people = await this.prisma.user.findMany({ where: { tenantId, role: { not: "SUPER_ADMIN" }, status: { not: "ARCHIVED" } }, select: { id: true, name: true, email: true, status: true, role: true, workspace: { select: { id: true, name: true } } }, orderBy: { name: "asc" } });
    const personal = await this.prisma.smtpConfig.groupBy({ by: ["ownerUserId"], where: { tenantId, scope: "USER" }, _count: true });
    const counts = new Map(personal.map((x) => [x.ownerUserId, x._count]));
    const workspaces = await this.prisma.workspace.findMany({ where: { tenantId, archivedAt: null }, select: { id: true, name: true, parentId: true }, orderBy: { name: "asc" } });
    return {
      policy: p, personalEntitled: entitled, platform: { personalSmtpAllowed: platform.personalSmtpAllowed, maxAttachmentMb: platform.maxAttachmentMb, maxDailyPerTenant: platform.maxDailyPerTenant },
      people: people.map((x) => ({ ...x, personalConnections: counts.get(x.id) ?? 0 })), workspaces, usage: await this.smtp.usage(tenantId, null),
    };
  }

  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Put("smtp/policy")
  async savePolicy(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const flags = z.object(Object.fromEntries(EMAIL_FEATURE_KEYS.map((k) => [k, z.boolean()])) as Record<string, z.ZodBoolean>).partial();
    const b = parse(z.object({
      adminMode: z.enum(EMAIL_MODES as [string, ...string[]]), memberMode: z.enum(EMAIL_MODES as [string, ...string[]]),
      adminCanEdit: z.boolean(), adminCanDelete: z.boolean(), memberCanEdit: z.boolean(), memberCanDelete: z.boolean(), showOrgDetails: z.boolean(),
      features: z.object({ admin: flags.default({}), member: flags.default({}) }).default({ admin: {}, member: {} }),
      dailyLimit: z.number().int().min(0).max(10_000_000), monthlyLimit: z.number().int().min(0).max(100_000_000), perUserDailyLimit: z.number().int().min(0).max(1_000_000),
      perWorkspaceDailyLimit: z.number().int().min(0).max(1_000_000), perMinuteLimit: z.number().int().min(0).max(100_000),
      maxRecipients: z.number().int().min(1).max(500), maxAttachmentMb: z.number().int().min(1).max(100), maxScheduled: z.number().int().min(0).max(10_000),
      suspended: z.boolean(), suspendedUntil: z.string().datetime().nullable().optional(), suspendReason: z.string().trim().max(300).nullable().optional(), loginAlerts: z.boolean(),
    }), body);
    const tenantId = this.tid(u);
    const before = await this.policies.policy(tenantId);
    const entitled = await this.policies.personalEntitled(tenantId);
    if (!entitled && (b.adminMode !== "ORG_ONLY" || b.memberMode !== "ORG_ONLY")) throw new ForbiddenException("Personal SMTP connections are not part of your plan. Ask SampBidX to add them.");
    const platform = await this.policies.platform();
    if (b.maxAttachmentMb > platform.maxAttachmentMb) throw new BadRequestException({ message: `Attachments can be at most ${platform.maxAttachmentMb} MB on this platform`, fields: [{ path: "maxAttachmentMb", message: `At most ${platform.maxAttachmentMb}` }] });
    const saved = await this.prisma.emailPolicy.update({ where: { tenantId }, data: { ...b, suspendedUntil: b.suspendedUntil ? new Date(b.suspendedUntil) : null, suspendReason: b.suspendReason || null, features: b.features as object, updatedById: u.id } });
    const changed = Object.keys(b).filter((k) => JSON.stringify((before as Record<string, unknown>)[k]) !== JSON.stringify((saved as Record<string, unknown>)[k]));
    await this.audit.log(u, "email.policy_updated", { entityType: "EmailPolicy", entityId: tenantId, details: { changed, adminMode: b.adminMode, memberMode: b.memberMode, suspended: b.suspended } });
    // Tell people whose own SMTP just stopped being allowed.
    const revoked: ("ADMIN" | "MEMBER")[] = [];
    if (before.adminMode !== "ORG_ONLY" && b.adminMode === "ORG_ONLY") revoked.push("ADMIN");
    if (before.memberMode !== "ORG_ONLY" && b.memberMode === "ORG_ONLY") revoked.push("MEMBER");
    if (revoked.length) {
      const owners = await this.prisma.smtpConfig.findMany({ where: { tenantId, scope: "USER" }, select: { ownerUserId: true } });
      const affected = await this.prisma.user.findMany({ where: { id: { in: owners.map((o) => o.ownerUserId as string) }, role: { in: revoked } }, select: { id: true } });
      await this.notify.send(affected.map((a) => a.id), { category: "smtp_failure", type: "smtp.failure", params: { error: "Your organisation now sends all e-mail through the organisation's SMTP. Your own connection is kept but not used." }, tenantId });
    }
    return saved;
  }

  /** Per person: allow or restrict their own SMTP, pause their sending, or give them their own daily limit. */
  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Put("smtp/policy/users/:userId")
  async saveUserOverride(@CurrentUser() u: AuthUser, @Param("userId") userId: string, @Body() body: unknown) {
    const b = parse(z.object({ mode: z.enum(["INHERIT", ...EMAIL_MODES] as [string, ...string[]]).default("INHERIT"), suspended: z.boolean().default(false), dailyLimit: z.number().int().min(0).max(1_000_000).nullable().optional() }), body);
    const tenantId = this.tid(u);
    const person = await this.prisma.user.findFirst({ where: { id: userId, tenantId, role: { not: "SUPER_ADMIN" } } });
    if (!person) throw new NotFoundException("Person not found");
    if (b.mode !== "INHERIT" && b.mode !== "ORG_ONLY" && !(await this.policies.personalEntitled(tenantId))) throw new ForbiddenException("Personal SMTP connections are not part of your plan");
    const p = await this.policies.policy(tenantId);
    const all = { ...((p.userOverrides ?? {}) as Record<string, unknown>) };
    if (b.mode === "INHERIT" && !b.suspended && (b.dailyLimit === null || b.dailyLimit === undefined)) delete all[userId];
    else all[userId] = { mode: b.mode, suspended: b.suspended, ...(b.dailyLimit !== null && b.dailyLimit !== undefined ? { dailyLimit: b.dailyLimit } : {}) };
    await this.prisma.emailPolicy.update({ where: { tenantId }, data: { userOverrides: all as object, updatedById: u.id } });
    await this.audit.log(u, "email.user_policy_updated", { entityType: "User", entityId: userId, details: b });
    return { ok: true, override: all[userId] ?? null };
  }

  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Put("smtp/policy/workspaces/:workspaceId")
  async saveWorkspaceOverride(@CurrentUser() u: AuthUser, @Param("workspaceId") workspaceId: string, @Body() body: unknown) {
    const b = parse(z.object({ suspended: z.boolean().default(false), dailyLimit: z.number().int().min(0).max(1_000_000).nullable().optional() }), body);
    const tenantId = this.tid(u);
    if (!(await this.prisma.workspace.findFirst({ where: { id: workspaceId, tenantId } }))) throw new NotFoundException("Team not found");
    const p = await this.policies.policy(tenantId);
    const all = { ...((p.workspaceOverrides ?? {}) as Record<string, unknown>) };
    if (!b.suspended && (b.dailyLimit === null || b.dailyLimit === undefined)) delete all[workspaceId];
    else all[workspaceId] = { suspended: b.suspended, ...(b.dailyLimit !== null && b.dailyLimit !== undefined ? { dailyLimit: b.dailyLimit } : {}) };
    await this.prisma.emailPolicy.update({ where: { tenantId }, data: { workspaceOverrides: all as object, updatedById: u.id } });
    await this.audit.log(u, "email.workspace_policy_updated", { entityType: "Workspace", entityId: workspaceId, details: b });
    return { ok: true };
  }

  // ------------------------------------------------------------------ earlier single-connection endpoints (organisation default)

  private async orgDefaultOrNull(u: AuthUser) { return this.smtp.config(this.tid(u)); }

  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Put("smtp")
  async save(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const existing = await this.orgDefaultOrNull(u);
    const raw = { name: existing?.name ?? "Organisation SMTP", ...(body as object) };
    if (existing) return this.update(u, existing.id, { ...raw, isDefault: true });
    return this.create(u, { ...raw, scope: "ORG", isDefault: true });
  }

  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Post("smtp/test-connection")
  async test(@CurrentUser() u: AuthUser) {
    const c = await this.orgDefaultOrNull(u);
    if (!c) throw new NotFoundException("Save the SMTP settings first");
    const r = await this.testConfig(u, c.id);
    if (!r.ok) await this.notify.send(await this.notify.superAdmins(this.tid(u)), { category: "smtp_failure", type: "smtp.failure", params: { error: r.error }, link: "/email/connections", tenantId: this.tid(u) });
    return r;
  }

  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Post("smtp/test-email")
  async testEmail(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const c = await this.orgDefaultOrNull(u);
    if (!c) throw new NotFoundException("Save the SMTP settings first");
    return this.testConfigEmail(u, c.id, body);
  }

  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Put("smtp/oauth")
  async saveOAuth(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    let c = await this.orgDefaultOrNull(u);
    if (!c) {
      c = await this.prisma.smtpConfig.create({ data: { tenantId: this.tid(u), scope: "ORG", name: "Organisation SMTP", host: "pending", port: 587, fromName: "", fromEmail: "", createdById: u.id } });
      await this.makeDefault(c);
    }
    return this.applyOAuth(u, c, body);
  }

  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Post("smtp/oauth/start")
  async startOAuth(@CurrentUser() u: AuthUser) {
    const c = await this.orgDefaultOrNull(u);
    if (!c) throw new BadRequestException("Save the Google or Microsoft app details first");
    return this.startConfigOAuth(u, c.id);
  }

  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Post("smtp/disconnect")
  async disconnect(@CurrentUser() u: AuthUser) {
    const c = await this.orgDefaultOrNull(u);
    if (!c) throw new NotFoundException("SMTP is not configured");
    return this.disconnectConfig(u, c.id);
  }

  @RequireFeature("smtp", "view")
  @Get("smtp/logs")
  async logs(@CurrentUser() u: AuthUser, @Query("status") status?: string) {
    return this.prisma.emailLog.findMany({
      where: { tenantId: this.tid(u), ...(u.level === "super" ? {} : { sentById: u.id }), ...(status ? { status } : {}), NOT: { status: "DRAFT" } },
      orderBy: { createdAt: "desc" }, take: 200,
      select: { id: true, to: true, cc: true, bcc: true, subject: true, kind: true, status: true, error: true, createdAt: true, sentAt: true, fromEmail: true, configScope: true, bidId: true, messageId: true },
    });
  }
}

/** Where Google or Microsoft sends the browser back after sign-in. Validates the one-time state, then returns to the settings page. */
@Controller("public/oauth")
export class OAuthCallbackController {
  constructor(private oauth: OAuthService, private audit: AuditService, private prisma: PrismaService) {}

  @Public()
  @Get("callback")
  async callback(@Query("code") code: string | undefined, @Query("state") state: string | undefined, @Query("error") error: string | undefined, @Res() res: Response) {
    const r = await this.oauth.callback(code, state, error);
    if (r.tenantId) await this.audit.log(null, r.ok ? "smtp.oauth_connected" : "smtp.oauth_failed", { tenantId: r.tenantId, entityType: "SmtpConfig", entityId: r.configId ?? r.tenantId, details: { by: r.userId, account: r.ok ? r.account : undefined, error: r.ok ? undefined : r.error } });
    const q = new URLSearchParams(r.ok ? { oauth: "ok", account: r.account } : { oauth: "error", message: r.error });
    // Back to the page the sign-in started from: the organisation's connections, or the person's own e-mail settings.
    let path = "/app/email/connections";
    const cfg = r.configId ? await this.prisma.smtpConfig.findUnique({ where: { id: r.configId } }) : null;
    if (cfg?.scope === "USER" && cfg.ownerUserId) {
      path = "/app/email/settings";
    }
    res.redirect(302, `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}${path}?${q.toString()}`);
  }
}
