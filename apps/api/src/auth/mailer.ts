import { Injectable, Logger } from "@nestjs/common";
import nodemailer from "nodemailer";
import { PrismaService } from "../common/prisma.service";
import { SmtpService } from "../smtp/smtp.service";

export interface SystemMail { to: string; subject: string; text: string; html?: string }

/** Messages captured when SYSTEM_MAIL_TRANSPORT=memory (automated tests only). */
export const MEMORY_OUTBOX: SystemMail[] = [];
const memoryMode = () => process.env.SYSTEM_MAIL_TRANSPORT === "memory" && process.env.NODE_ENV === "test";

/**
 * Sends account e-mails (sign-in codes, password reset, sign-up verification).
 * Uses the platform mail server from the environment (SYSTEM_SMTP_*). When that is not set,
 * a code for an existing user goes through their organisation's own connected SMTP server.
 * If neither exists, nothing is sent and the caller says so honestly.
 */
@Injectable()
export class SystemMailer {
  private log = new Logger("SystemMailer");
  constructor(private prisma: PrismaService, private smtp: SmtpService) {}

  platformConfigured() {
    return memoryMode() || !!(process.env.SYSTEM_SMTP_HOST && process.env.SYSTEM_SMTP_FROM);
  }

  /** True when a code could be delivered to this person by some configured route. */
  async canDeliver(tenantId?: string | null) {
    if (this.platformConfigured()) return true;
    if (!tenantId) return false;
    const cfg = await this.smtp.config(tenantId);
    return !!cfg && cfg.status === "CONNECTED";
  }

  async send(mail: SystemMail, opts: { tenantId?: string | null; userId?: string | null } = {}): Promise<{ ok: boolean; via?: string; error?: string }> {
    if (memoryMode()) {
      MEMORY_OUTBOX.push(mail);
      return { ok: true, via: "memory" };
    }
    if (process.env.SYSTEM_SMTP_HOST && process.env.SYSTEM_SMTP_FROM) {
      try {
        const port = Number(process.env.SYSTEM_SMTP_PORT ?? 587);
        const secure = port === 465 || process.env.SYSTEM_SMTP_SECURE === "true";
        const t = nodemailer.createTransport({
          host: process.env.SYSTEM_SMTP_HOST, port, secure, requireTLS: !secure,
          auth: process.env.SYSTEM_SMTP_USER ? { user: process.env.SYSTEM_SMTP_USER, pass: process.env.SYSTEM_SMTP_PASSWORD ?? "" } : undefined,
          tls: { rejectUnauthorized: true, minVersion: "TLSv1.2" }, connectionTimeout: 20_000, socketTimeout: 20_000,
        });
        await t.sendMail({ from: process.env.SYSTEM_SMTP_FROM, to: mail.to, subject: mail.subject, text: mail.text, html: mail.html });
        return { ok: true, via: "platform" };
      } catch (e) {
        this.log.warn(`Platform mail failed: ${(e as Error).message}`);
        return { ok: false, error: "The platform mail server did not accept the message" };
      }
    }
    if (opts.tenantId && opts.userId) {
      const r = await this.smtp.send(opts.tenantId, opts.userId, { to: [mail.to], subject: mail.subject, text: mail.text, html: mail.html }, { kind: "ACCOUNT" });
      return r.ok ? { ok: true, via: "organisation" } : { ok: false, error: r.error };
    }
    return { ok: false, error: "No mail server is configured for account e-mails" };
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

/** Branded HTML for a one-time code. */
export function codeMail(code: string, title: string, intro: string, minutes: number) {
  const text = `${intro}\n\nYour SampBidX code: ${code}\n\nIt expires in ${minutes} minutes. If you did not ask for it, you can ignore this e-mail; nobody can sign in without the code.`;
  const html = `<!doctype html><html><body style="margin:0;background:#0f172a;font-family:Segoe UI,Arial,sans-serif">
<table width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table width="480" cellpadding="0" cellspacing="0" style="background:#ffffff;border-radius:18px;overflow:hidden">
<tr><td style="background:linear-gradient(135deg,#fbbf24,#f97316,#e11d48);padding:22px 28px;color:#fff;font-size:20px;font-weight:800;letter-spacing:.3px">SampBidX</td></tr>
<tr><td style="padding:28px">
<h1 style="margin:0 0 8px;font-size:20px;color:#0f172a">${esc(title)}</h1>
<p style="margin:0 0 20px;color:#475569;font-size:14px;line-height:1.6">${esc(intro)}</p>
<div style="font-size:34px;font-weight:800;letter-spacing:10px;color:#0f172a;background:#f1f5f9;border-radius:12px;padding:16px;text-align:center">${esc(code)}</div>
<p style="margin:20px 0 0;color:#64748b;font-size:12px;line-height:1.6">The code expires in ${minutes} minutes. If you did not ask for it, ignore this e-mail; nobody can use your account without the code.</p>
</td></tr></table></td></tr></table></body></html>`;
  return { text, html };
}
