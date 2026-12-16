import { BadRequestException, Body, Controller, Get, NotFoundException, Post, Put, Query } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature, SuperOnly } from "../common/decorators";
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
  const { passwordEnc, ...rest } = c;
  return { ...rest, hasPassword: !!passwordEnc };
}

/** Settings > Communication > SMTP Configuration, and the email composer. */
@Controller()
export class SmtpController {
  constructor(private prisma: PrismaService, private audit: AuditService, private smtp: SmtpService, private notify: NotifyService, private files: FilesService) {}

  @RequireFeature("smtp", "view")
  @Get("smtp")
  async get(@CurrentUser() u: AuthUser) {
    return { config: present(await this.smtp.config(u.tenantId as string)), presets: SMTP_PRESETS, canConfigure: u.level === "super" };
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
    const saved = await this.prisma.smtpConfig.upsert({ where: { tenantId }, create: { tenantId, ...data }, update: data });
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

  @SuperOnly()
  @RequireFeature("smtp", "full")
  @Post("smtp/disconnect")
  async disconnect(@CurrentUser() u: AuthUser) {
    const tenantId = u.tenantId as string;
    const cfg = await this.smtp.config(tenantId);
    if (!cfg) throw new NotFoundException("SMTP is not configured");
    await this.prisma.smtpConfig.update({ where: { tenantId }, data: { status: "DISCONNECTED", passwordEnc: null, lastError: null } });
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
