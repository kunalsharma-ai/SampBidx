import { Injectable } from "@nestjs/common";
import nodemailer from "nodemailer";
import type { SmtpConfig } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { decryptSecret } from "../common/crypto";
import { OAuthService } from "./oauth";

export const SMTP_PRESETS: Record<string, { host: string; port: number; encryption: string; note: string }> = {
  GMAIL: { host: "smtp.gmail.com", port: 587, encryption: "STARTTLS", note: "Sign in with Google (recommended), or use a Google app password (2-step verification must be on)." },
  OUTLOOK: { host: "smtp.office365.com", port: 587, encryption: "STARTTLS", note: "Sign in with Microsoft 365 (recommended), or use a password if SMTP AUTH is enabled for the mailbox." },
  ZOHO: { host: "smtp.zoho.com", port: 465, encryption: "SSL", note: "Use your Zoho mail password or an application-specific password." },
  CUSTOM: { host: "", port: 587, encryption: "STARTTLS", note: "Any SMTP server that supports SSL/TLS or STARTTLS." },
};

export interface OutgoingMail {
  to: string[]; cc?: string[]; bcc?: string[]; subject: string; text: string; html?: string;
  attachments?: { filename: string; content: Buffer; contentType: string }[];
}

/** Sends mail through the tenant's own SMTP server. Certificates are always validated. */
@Injectable()
export class SmtpService {
  constructor(private prisma: PrismaService, private oauth: OAuthService) {}

  async transport(cfg: SmtpConfig) {
    const implicitTls = cfg.encryption === "SSL" || cfg.encryption === "TLS";
    const auth = cfg.authType === "OAUTH2"
      ? { type: "OAuth2" as const, user: cfg.oauthAccount as string, accessToken: await this.oauth.accessToken(cfg) }
      : cfg.authEnabled && cfg.username ? { user: cfg.username, pass: cfg.passwordEnc ? decryptSecret(cfg.passwordEnc) : "" } : undefined;
    return nodemailer.createTransport({
      host: cfg.host, port: cfg.port, secure: implicitTls, requireTLS: !implicitTls && process.env.SMTP_ALLOW_PLAINTEXT !== "true",
      auth,
      tls: { rejectUnauthorized: true, minVersion: "TLSv1.2", servername: cfg.host },
      connectionTimeout: cfg.timeoutSec * 1000, greetingTimeout: cfg.timeoutSec * 1000, socketTimeout: cfg.timeoutSec * 1000,
    });
  }

  async verify(cfg: SmtpConfig): Promise<{ ok: boolean; error?: string }> {
    try {
      await (await this.transport(cfg)).verify();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: friendly(e) };
    }
  }

  async config(tenantId: string) {
    return this.prisma.smtpConfig.findUnique({ where: { tenantId } });
  }

  /** Sends and writes a delivery log row. Never throws for delivery problems; check result.ok. */
  async send(tenantId: string, sentById: string, mail: OutgoingMail, meta: { kind?: string; bidId?: string; attachmentIds?: string[] } = {}) {
    const cfg = await this.config(tenantId);
    if (!cfg || cfg.status === "DISCONNECTED") {
      const log = await this.prisma.emailLog.create({ data: { tenantId, sentById, to: mail.to, cc: mail.cc ?? [], bcc: mail.bcc ?? [], subject: mail.subject, kind: meta.kind ?? "COMPOSED", bidId: meta.bidId, attachmentIds: meta.attachmentIds ?? [], status: "FAILED", error: "SMTP is not configured" } });
      return { ok: false as const, error: "SMTP is not configured", log };
    }
    try {
      const info = await (await this.transport(cfg)).sendMail({
        from: { name: cfg.fromName, address: cfg.fromEmail }, replyTo: cfg.replyTo || undefined,
        to: mail.to, cc: mail.cc, bcc: mail.bcc, subject: mail.subject, text: mail.text, html: mail.html, attachments: mail.attachments,
      });
      const log = await this.prisma.emailLog.create({ data: { tenantId, sentById, to: mail.to, cc: mail.cc ?? [], bcc: mail.bcc ?? [], subject: mail.subject, kind: meta.kind ?? "COMPOSED", bidId: meta.bidId, attachmentIds: meta.attachmentIds ?? [], status: "SENT", messageId: info.messageId } });
      return { ok: true as const, log };
    } catch (e) {
      const error = friendly(e);
      await this.prisma.smtpConfig.update({ where: { tenantId }, data: { status: "ERROR", lastError: error } });
      const log = await this.prisma.emailLog.create({ data: { tenantId, sentById, to: mail.to, cc: mail.cc ?? [], bcc: mail.bcc ?? [], subject: mail.subject, kind: meta.kind ?? "COMPOSED", bidId: meta.bidId, attachmentIds: meta.attachmentIds ?? [], status: "FAILED", error } });
      return { ok: false as const, error, log };
    }
  }
}

export function friendly(e: unknown): string {
  const err = e as { code?: string; responseCode?: number; message?: string };
  const m = err?.message ?? String(e);
  if (err?.code === "EAUTH") return `Authentication failed: the server rejected the username or password (${m.slice(0, 160)})`;
  if (err?.code === "ETIMEDOUT" || err?.code === "ETIMEOUT") return "The server did not answer in time. Check host, port and firewall.";
  if (err?.code === "ECONNREFUSED") return "Connection refused. Check host and port.";
  if (err?.code === "EDNS" || err?.code === "ENOTFOUND") return "The host name could not be found.";
  if (/certificate|self[- ]signed|CERT_/i.test(m)) return `The server's TLS certificate is not valid: ${m.slice(0, 160)}`;
  return m.slice(0, 300);
}
