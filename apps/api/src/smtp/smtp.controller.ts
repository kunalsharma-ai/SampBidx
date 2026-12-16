import { BadRequestException, Body, Controller, Get, NotFoundException, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Public, RequireFeature, SuperOnly } from "../common/decorators";
import { OAUTH, OAuthService, redirectUri, type OAuthProvider } from "./oauth";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { encryptSecret } from "../common/crypto";
import { SMTP_PRESETS, SmtpService } from "./smtp.service";
import { NotifyService } from "../notifications/notify.service";
import { FilesService } from "../files/files.service";

const emails = z.array(z.string().trim().toLowerCase().email("Enter valid email addresses")).max(50);
const configSchema = z.object({
  provider: z.enum(["GMAIL", "OUTLOOK", "ZOHO", "CUSTOM"]),
  host: z.string().trim().min(3, "Enter the SMTP host").max(255).regex(/^[a-zA-Z0-9.-]+$/, "Enter a host name such as smtp.example.com"),
  port: z.number().int().min(1).max(65535),
  encryption: z.enum(["SSL", "TLS", "STARTTLS"]),
  authEnabled: z.boolean(),
  username: z.string().trim().max(254).optional().nullable(),
  /** Leave empty to keep the stored password */
  password: z.string().max(512).optional().nullable(),
  fromName: z.string().trim().min(1, "Enter the sender name").max(120),
  fromEmail: z.string().trim().toLowerCase().email("Enter a valid sender email"),
  replyTo: z.string().trim().toLowerCase().email("Enter a valid reply-to email").optional().nullable().or(z.literal("")),
  timeoutSec: z.number().int().min(5).max(120).default(20),
});

function present(c: Awaited<ReturnType<SmtpService["config"]>>) {
  if (!c) return null;
  const { passwordEnc, oauthClientSecretEnc, oauthRefreshTokenEnc, ...rest } = c;
  return { ...rest, hasPassword: !!passwordEnc, hasClientSecret: !!oauthClientSecretEnc, oauthSignedIn: !!oauthRefreshTokenEnc };
}

/** Settings > Communication > SMTP Configuration, and the email composer. */
@Controller()
export class SmtpController {
  constructor(private prisma: PrismaService, private audit: AuditService, private smtp: SmtpService, private notify: NotifyService, private files: FilesService, private oauth: OAuthService) {}

  @RequireFeature("smtp", "view")
  @Get("smtp")
  async get(@CurrentUser() u: AuthUser) {
    return {
      config: present(await this.smtp.config(u.tenantId as string)), presets: SMTP_PRESETS, canConfigure: u.level === "super",
      oauth: { redirectUri: redirectUri(), providers: Object.fromEntries(Object.entries(OAUTH).map(([k, v]) => [k, { name: v.name, console: v.console, smtp: v.smtp, imap: v.imap }])) },
    };
  }

  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Put("smtp")
  async save(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(configSchema, body);
    const tenantId = u.tenantId as string;
    const existing = await this.smtp.config(tenantId);
    if (b.authEnabled && !b.username) throw new BadRequestException({ message: "Enter the SMTP username", fields: [{ path: "username", message: "Required when authentication is on" }] });
    if (b.authEnabled && !b.password && !existing?.passwordEnc) throw new BadRequestException({ message: "Enter the SMTP password", fields: [{ path: "password", message: "Required" }] });
    const data = {
      provider: b.provider, host: b.host.toLowerCase(), port: b.port, encryption: b.encryption, authEnabled: b.authEnabled,
      username: b.authEnabled ? b.username : null,
      passwordEnc: !b.authEnabled ? null : b.password ? encryptSecret(b.password) : existing?.passwordEnc ?? null,
      fromName: b.fromName, fromEmail: b.fromEmail, replyTo: b.replyTo || null, timeoutSec: b.timeoutSec,
      status: "NOT_TESTED", lastError: null, updatedById: u.id,
    };
    const saved = await this.prisma.smtpConfig.upsert({ where: { tenantId }, create: { tenantId, ...data }, update: { ...data, authType: "PASSWORD", oauthRefreshTokenEnc: null, oauthAccount: null, oauthConnectedAt: null } });
    this.oauth.forget(tenantId);
    await this.audit.log(u, existing ? "smtp.updated" : "smtp.created", { entityType: "SmtpConfig", entityId: tenantId, details: { host: data.host, port: data.port, encryption: data.encryption, passwordChanged: !!b.password } });
    return present(saved);
  }

  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Post("smtp/test-connection")
  async test(@CurrentUser() u: AuthUser) {
    const tenantId = u.tenantId as string;
    const cfg = await this.smtp.config(tenantId);
    if (!cfg) throw new NotFoundException("Save the SMTP settings first");
    const r = await this.smtp.verify(cfg);
    const saved = await this.prisma.smtpConfig.update({ where: { tenantId }, data: { status: r.ok ? "CONNECTED" : "ERROR", lastError: r.error ?? null, lastTestedAt: new Date() } });
    await this.audit.log(u, r.ok ? "smtp.test_passed" : "smtp.test_failed", { entityType: "SmtpConfig", entityId: tenantId, details: { error: r.error } });
    if (!r.ok) await this.notify.send(await this.notify.superAdmins(tenantId), { category: "smtp_failure", type: "smtp.failure", params: { error: r.error }, link: "/super/settings/smtp", tenantId });
    return { ok: r.ok, error: r.error, config: present(saved) };
  }

  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Post("smtp/test-email")
  async testEmail(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ to: z.string().trim().toLowerCase().email("Enter a valid email") }), body);
    const r = await this.smtp.send(u.tenantId as string, u.id, { to: [b.to], subject: "SampBidX test email", text: "This is a test email from SampBidX. Your SMTP settings work." }, { kind: "TEST" });
    if (r.ok) await this.prisma.smtpConfig.update({ where: { tenantId: u.tenantId as string }, data: { status: "CONNECTED", lastError: null, lastTestedAt: new Date() } });
    await this.audit.log(u, r.ok ? "smtp.test_email_sent" : "smtp.test_email_failed", { entityType: "SmtpConfig", entityId: u.tenantId as string, details: { error: r.ok ? undefined : r.error } });
    return { ok: r.ok, error: r.ok ? undefined : r.error };
  }

  /** Gmail / Microsoft 365 sign-in: the organisation's own OAuth app. Saving it starts a new sign-in. */
  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Put("smtp/oauth")
  async saveOAuth(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({
      provider: z.enum(["GOOGLE", "MICROSOFT"]),
      clientId: z.string().trim().min(8, "Enter the client ID").max(300),
      clientSecret: z.string().max(500).optional().nullable(),
      tenant: z.string().trim().max(100).regex(/^[A-Za-z0-9.-]*$/, "Use the directory (tenant) ID, a domain, or leave empty").optional().nullable(),
      fromName: z.string().trim().min(1, "Enter the sender name").max(120),
      replyTo: z.string().trim().toLowerCase().email("Enter a valid reply-to email").optional().nullable().or(z.literal("")),
    }), body);
    const tenantId = u.tenantId as string;
    const existing = await this.smtp.config(tenantId);
    const sameApp = existing?.oauthProvider === b.provider && existing?.oauthClientId === b.clientId;
    if (!b.clientSecret && !(sameApp && existing?.oauthClientSecretEnc)) throw new BadRequestException({ message: "Enter the client secret", fields: [{ path: "clientSecret", message: "Required" }] });
    const p = OAUTH[b.provider as OAuthProvider];
    const data = {
      provider: b.provider === "GOOGLE" ? "GMAIL" : "OUTLOOK", host: p.smtp.host, port: p.smtp.port, encryption: p.smtp.encryption, authEnabled: true,
      authType: "OAUTH2", oauthProvider: b.provider, oauthClientId: b.clientId, oauthTenant: b.provider === "MICROSOFT" ? b.tenant || "common" : null,
      oauthClientSecretEnc: b.clientSecret ? encryptSecret(b.clientSecret) : existing?.oauthClientSecretEnc ?? null,
      ...(sameApp ? {} : { oauthRefreshTokenEnc: null, oauthAccount: null, oauthConnectedAt: null }),
      passwordEnc: null, fromName: b.fromName, replyTo: b.replyTo || null, status: "NOT_TESTED", lastError: null, updatedById: u.id,
    };
    const saved = await this.prisma.smtpConfig.upsert({ where: { tenantId }, create: { tenantId, fromEmail: "", username: null, ...data }, update: data });
    this.oauth.forget(tenantId);
    await this.audit.log(u, "smtp.oauth_configured", { entityType: "SmtpConfig", entityId: tenantId, details: { provider: b.provider, clientId: b.clientId, secretChanged: !!b.clientSecret } });
    return present(saved);
  }

  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Post("smtp/oauth/start")
  async startOAuth(@CurrentUser() u: AuthUser) {
    const r = await this.oauth.start(u.tenantId as string, u.id);
    await this.audit.log(u, "smtp.oauth_started", { entityType: "SmtpConfig", entityId: u.tenantId as string });
    return r;
  }

  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Post("smtp/disconnect")
  async disconnect(@CurrentUser() u: AuthUser) {
    const tenantId = u.tenantId as string;
    const cfg = await this.smtp.config(tenantId);
    if (!cfg) throw new NotFoundException("SMTP is not configured");
    await this.prisma.smtpConfig.update({ where: { tenantId }, data: { status: "DISCONNECTED", passwordEnc: null, oauthRefreshTokenEnc: null, lastError: null } });
    this.oauth.forget(tenantId);
    await this.audit.log(u, "smtp.disconnected", { entityType: "SmtpConfig", entityId: tenantId });
    return { ok: true };
  }

  @RequireFeature("smtp", "view")
  @Get("smtp/logs")
  async logs(@CurrentUser() u: AuthUser, @Query("status") status?: string) {
    return this.prisma.emailLog.findMany({
      where: { tenantId: u.tenantId as string, ...(u.level === "super" ? {} : { sentById: u.id }), ...(status === "SENT" || status === "FAILED" ? { status } : {}) },
      orderBy: { createdAt: "desc" }, take: 200,
    });
  }

  /** Email composer. Sends from the organisation's SMTP server. */
  @RequireFeature("smtp", "edit")
  @Post("mail/send")
  async send(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ to: emails.min(1, "Add at least one recipient"), cc: emails.default([]), bcc: emails.default([]), subject: z.string().trim().min(1, "Add a subject").max(300), body: z.string().min(1, "Write a message").max(100000), attachmentIds: z.array(z.string()).max(10).optional() }), body);
    const tenantId = u.tenantId as string;
    const ids = await this.files.ownIds(u, "email", b.attachmentIds);
    const files = ids.length ? await this.prisma.attachment.findMany({ where: { id: { in: ids } } }) : [];
    if (files.reduce((s, f) => s + f.size, 0) > 20 * 1024 * 1024) throw new BadRequestException("Attachments can be at most 20 MB in total");
    const r = await this.smtp.send(tenantId, u.id, { to: b.to, cc: b.cc, bcc: b.bcc, subject: b.subject, text: b.body, attachments: files.map((f) => ({ filename: f.name, content: Buffer.from(f.data), contentType: f.mime })) }, { kind: "COMPOSED", attachmentIds: ids });
    await this.audit.log(u, r.ok ? "email.sent" : "email.failed", { entityType: "EmailLog", entityId: r.log.id, details: { to: b.to.length, cc: b.cc.length, bcc: b.bcc.length, error: r.ok ? undefined : r.error } });
    if (!r.ok) {
      await this.notify.send([u.id, ...(await this.notify.superAdmins(tenantId))], { category: "smtp_failure", type: "smtp.failure", params: { error: r.error }, link: "/super/settings/smtp", tenantId });
      throw new BadRequestException(r.error);
    }
    return { ok: true, id: r.log.id };
  }
}

/** Where Google or Microsoft sends the browser back after sign-in. Validates the one-time state, then returns to the settings page. */
@Controller("public/oauth")
export class OAuthCallbackController {
  constructor(private oauth: OAuthService, private audit: AuditService) {}

  @Public()
  @Get("callback")
  async callback(@Query("code") code: string | undefined, @Query("state") state: string | undefined, @Query("error") error: string | undefined, @Res() res: Response) {
    const r = await this.oauth.callback(code, state, error);
    if (r.tenantId) await this.audit.log(null, r.ok ? "smtp.oauth_connected" : "smtp.oauth_failed", { tenantId: r.tenantId, entityType: "SmtpConfig", entityId: r.tenantId, details: { by: r.userId, account: r.ok ? r.account : undefined, error: r.ok ? undefined : r.error } });
    const q = new URLSearchParams(r.ok ? { oauth: "ok", account: r.account } : { oauth: "error", message: r.error });
    res.redirect(302, `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/super/settings/smtp?${q.toString()}`);
  }
}
