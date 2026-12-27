import { Injectable, Logger } from "@nestjs/common";
import { defaultMailTemplate, escapeHtml, mailLayout, mailPreheader, mailTitle, renderMailTemplate } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { SmtpService } from "../smtp/smtp.service";
import { brandOf } from "../smtp/frame";
import { DesignService } from "../design/design.service";
import { MailDataService } from "../design/mail-data";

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
  constructor(private prisma: PrismaService, private smtp: SmtpService, private design: DesignService, private data: MailDataService) {}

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
    // A design the organisation chose in the studio comes first. When a value is missing in it, the built-in version goes out instead.
    const chosen = tenant ? await this.design.systemTemplate(tenant.id, key) : null;
    if (chosen?.template) {
      const m = renderMailTemplate(chosen.template.subject, chosen.template.html, { ...(await this.data.organisation(tenant!.id)), support_contact: "your administrator", ...vars });
      const must = chosen.activity.must ?? []; const secret = must.filter((k) => vars[k] !== undefined && vars[k] !== null);
      if (!m.unknown.length && !m.missing.length && (!must.length || secret.some((k) => m.html.includes(escapeHtml(String(vars[k])))))) return this.send({ to, subject: m.subject, text: m.text, html: m.html }, { tenantId: tenant!.id, userId: opts.userId ?? null, templateId: chosen.template.id, templateKey: key, queue: opts.queue, platform: opts.platform });
    }
    if (!base && !custom) throw new Error(`Unknown e-mail template ${key}`);
    const style = brandOf(tenant);
    const brand = style.brand;
    const all = { company_name: brand, app_name: "SampBidX", login_url: `${webOrigin()}/login`, support_contact: "your administrator", ...vars };
    let r = renderMailTemplate(custom?.subject ?? base!.subject, custom?.html ?? base!.html, all);
    // An organisation's edited template must never stop a reset link from going out: fall back to the built-in one.
    const lostLink = ["activation_url", "reset_password_url", "verification_code"].some((k) => base?.html.includes(`{{${k}}}`) && !custom?.html.includes(`{{${k}}}`));
    if (custom && (r.unknown.length || r.missing.length || lostLink) && base) r = renderMailTemplate(base.subject, base.html, all);
    return this.send({ to, subject: r.subject, text: r.text, html: mailLayout(r.html, { ...style, look: base?.look, title: base?.look ? mailTitle(base.look, all, r.subject) : undefined, preheader: mailPreheader(r.text) }) }, { tenantId: tenant?.id ?? null, userId: opts.userId ?? null, templateId: custom?.id ?? null, templateKey: key, queue: opts.queue, platform: opts.platform });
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
