import { Injectable, Logger } from "@nestjs/common";
import { defaultMailTemplate, mailLayout, renderMailTemplate } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { SmtpService } from "../smtp/smtp.service";

export interface SystemMail { to: string; subject: string; text: string; html?: string }

/** Messages captured when SYSTEM_MAIL_TRANSPORT=memory (automated tests only). */
export const MEMORY_OUTBOX: SystemMail[] = [];
const memoryMode = () => process.env.SYSTEM_MAIL_TRANSPORT === "memory" && process.env.NODE_ENV === "test";
const webOrigin = () => process.env.WEB_ORIGIN ?? "http://localhost:3000";

/**
 * Account e-mails: sign-in codes, password reset links, verification, invitations, welcome, activation, security alerts.
 * They go through the same mail service as everything else:
 *  - for someone in an organisation: the organisation's SMTP chosen by its Super Admins (team connection first),
 *    then the platform connection when the Console allows that fallback;
 *  - for the Console and requests for new organisations: the platform connection the Console set up, then SYSTEM_SMTP_* from the server.
 * Bodies with codes or links are stored encrypted until delivered and are never shown in any history.
 */
@Injectable()
export class SystemMailer {
  private log = new Logger("SystemMailer");
  constructor(private prisma: PrismaService, private smtp: SmtpService) {}

  /** A platform route exists (Console connection or server settings). */
  async platformConfigured() {
    if (memoryMode()) return true;
    return this.smtp.canDeliverAccountMail(null);
  }

  /** True when a message to someone of this organisation (or to the platform) can be delivered. */
  async canDeliver(tenantId?: string | null) {
    if (memoryMode()) return true;
    return this.smtp.canDeliverAccountMail(tenantId ?? null);
  }

  /** Fills an account template (the organisation's own version when it made one) and sends it. */
  async sendTemplate(key: string, to: string, vars: Record<string, string | number | null | undefined>, opts: { tenantId?: string | null; userId?: string | null; queue?: boolean; platform?: boolean } = {}) {
    const tenant = opts.tenantId ? await this.prisma.tenant.findUnique({ where: { id: opts.tenantId } }) : null;
    const custom = tenant ? await this.prisma.mailTemplate.findFirst({ where: { tenantId: tenant.id, key, scope: "ORG", active: true }, orderBy: { updatedAt: "desc" } }) : null;
    const base = defaultMailTemplate(key);
    if (!base && !custom) throw new Error(`Unknown e-mail template ${key}`);
    const look = (tenant?.branding ?? {}) as { displayName?: string; accent?: string; logoUrl?: string };
    const brand = look.displayName || tenant?.name || "SampBidX";
    const all = { company_name: brand, app_name: "SampBidX", login_url: `${webOrigin()}/login`, support_contact: "your administrator", ...vars };
    let r = renderMailTemplate(custom?.subject ?? base!.subject, custom?.html ?? base!.html, all);
    // An organisation's edited template must never stop a reset link from going out: fall back to the built-in one.
    const lostLink = ["activation_url", "reset_password_url", "verification_code"].some((k) => base?.html.includes(`{{${k}}}`) && !custom?.html.includes(`{{${k}}}`));
    if (custom && (r.unknown.length || r.missing.length || lostLink) && base) r = renderMailTemplate(base.subject, base.html, all);
    return this.send({ to, subject: r.subject, text: r.text, html: mailLayout(r.html, { brand, accent: look.accent, logoUrl: look.logoUrl || undefined }) }, { tenantId: tenant?.id ?? null, userId: opts.userId ?? null, templateId: custom?.id ?? null, templateKey: key, queue: opts.queue, platform: opts.platform });
  }

  /** queue: hand the message to the background queue instead of waiting for the mail server (security alerts). */
  async send(mail: SystemMail, opts: { tenantId?: string | null; userId?: string | null; templateId?: string | null; templateKey?: string | null; queue?: boolean; platform?: boolean } = {}): Promise<{ ok: boolean; via?: string; error?: string; queued?: boolean; logId?: string }> {
    if (memoryMode()) {
      MEMORY_OUTBOX.push(mail);
      return { ok: true, via: "memory" };
    }
    const tenantId = opts.tenantId ?? null;
    const r = await this.smtp.send(tenantId, null, { to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html }, { kind: "ACCOUNT", secret: true, platform: !tenantId || opts.platform, templateId: opts.templateId ?? null, templateKey: opts.templateKey ?? null, userId: opts.userId ?? null }, { deliver: opts.queue ? "queue" : "now" });
    if (opts.queue) return { ok: true, queued: true, via: "queue", logId: r.log.id };
    if (r.ok) return { ok: true, via: r.log.configScope === "PLATFORM" || r.log.configScope === "ENV" ? "platform" : "organisation", logId: r.log.id };
    if (r.queued) {
      this.log.warn(`Account e-mail queued for retry: ${r.error}`);
      return { ok: true, queued: true, via: "queue", error: r.error, logId: r.log.id };
    }
    return { ok: false, error: r.error, logId: r.log.id };
  }
}

/** Branded HTML for a one-time code (kept for callers that build their own text). */
export function codeMail(code: string, title: string, intro: string, minutes: number) {
  const r = renderMailTemplate("", `<h1 style="margin:0 0 8px;font-size:20px">${title.replace(/[<>&"]/g, "")}</h1><p>${intro.replace(/[<>&"]/g, "")}</p><div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#0f172a;background:#f1f5f9;border-radius:12px;padding:16px;text-align:center">{{verification_code}}</div><p style="color:#64748b;font-size:12px">The code expires in {{expiry_minutes}} minutes. If you did not ask for it, ignore this e-mail; nobody can use your account without the code.</p>`, { verification_code: code, expiry_minutes: minutes });
  return { text: `${intro}\n\nYour SampBidX code: ${code}\n\nIt expires in ${minutes} minutes. If you did not ask for it, you can ignore this e-mail; nobody can sign in without the code.`, html: mailLayout(r.html) };
}
