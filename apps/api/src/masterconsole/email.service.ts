import { BadRequestException, HttpException, Injectable } from "@nestjs/common";
import type { SmtpConfig } from "@prisma/client";
import { smtpEncryption } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import type { AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { z } from "../common/zod";
import { ConsoleEmailController } from "../console/console-email.controller";
import { SmtpService } from "../smtp/smtp.service";
import { hash, reasonOf } from "./kit";

// The shapes of packages/contract/src/email.ts in the SampConsole repository.
const line = (max: number) => z.string().trim().max(max).regex(/^[^\r\n<>"]*$/, "Leave out quotes, angle brackets and line breaks");
const address = z.string().trim().max(254).email("Enter a full email address");
const settingsSchema = z.object({
  host: z.string().trim().toLowerCase().max(253).regex(/^(?=.*[a-z0-9])[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/, "Enter the server name only, such as smtp.example.com"), port: z.number().int().min(1).max(65535), security: z.enum(["tls", "starttls"]),
  username: z.string().trim().max(254).regex(/^[^\r\n]*$/, "Leave out line breaks").nullable(), password: z.string().min(1).max(500).regex(/^[^\r\n]*$/, "Leave out line breaks").optional(),
  fromName: line(100).min(1, "Enter the sender name"), fromEmail: address, replyTo: address.nullable(), automatic: z.record(z.string().max(64), z.boolean()),
});
export const emailSaveSchema = z.object({ baseVersion: z.string().min(1).max(200), settings: settingsSchema });
export const emailTestSchema = z.object({ to: address });

/** E-mails SampBidX sends by itself to the contact of each new client. Nobody gets in without them, so they have no switch. */
const INVITATIONS = ["INVITE_PRIMARY_ADMIN", "WELCOME_FREE", "INVITE_SAMPLEDGE"], LABEL = "Invitation to a new client";
/** The Master Console waits 10 seconds for an answer, and 25 for a test. */
const SAVE_WAIT_MS = 7000, TEST_WAIT_MS = 19_000;
const later = <T>(ms: number, v: T) => { let t: NodeJS.Timeout; return { value: new Promise<T>((ok) => { t = setTimeout(() => ok(v), ms); }), stop: () => clearTimeout(t) }; };
/** Mail servers sometimes repeat what they were sent, so their words are never passed on. */
function own(status: string, error: string | null, host: string): string {
  if (status === "CONNECTED") return `Accepted by ${host}`;
  const e = error ?? "";
  if (status === "AUTH_FAILED") return /encryption key changed/.test(e) ? "The saved password can no longer be read. Enter it again." : "The mail server did not accept the user name or password.";
  if (/STARTTLS|encryption setting/i.test(e)) return "A secure connection was not possible. Check the port and the encryption.";
  if (/certificate/i.test(e)) return `The security certificate of ${host} is not valid.`;
  if (/host name could not be found/i.test(e)) return `The mail server ${host} was not found. Check its name.`;
  if (/in time|refused: nothing|closed the connection/i.test(e)) return `The mail server ${host} could not be reached on this port.`;
  if (/sender/i.test(e)) return "The mail server does not let this account send with this sender address.";
  if (/recipient/i.test(e)) return "The mail server refused the recipient address.";
  return "The mail server refused the email.";
}

/**
 * The e-mail setup of the Master Console. It reads and writes the same platform connection as "Email setup" in the Console Admin,
 * through the same code. The connections of client organisations are not touched.
 */
@Injectable()
export class MasterEmailService {
  constructor(private prisma: PrismaService, private smtp: SmtpService, private email: ConsoleEmailController, private audit: AuditService) {}

  /** The connection account e-mails go through now: the one saved in a console, else the one in the server's own settings. */
  private async current() {
    const saved = await this.smtp.platformConfig(), { chain } = await this.smtp.resolve(null, null);
    return { saved, cfg: chain[0] ?? saved ?? null, usable: chain.length > 0 };
  }
  private source = (cfg: SmtpConfig | null, saved: SmtpConfig | null) => (!cfg ? "none" : cfg.id === saved?.id ? "saved" : "server");
  private version(cfg: SmtpConfig | null, source: string) {
    if (!cfg) return "0";
    return hash([source, cfg.host, cfg.port, cfg.encryption, cfg.authEnabled, cfg.authType, cfg.username, cfg.fromName, cfg.fromEmail, cfg.replyTo, cfg.active, source === "saved" ? cfg.passwordEnc : !!cfg.passwordEnc]);
  }

  async status() {
    const { saved, cfg, usable } = await this.current(), source = this.source(cfg, saved);
    const sent = await this.prisma.emailLog.findMany({ where: { kind: "ACCOUNT", templateKey: { in: INVITATIONS } }, orderBy: { createdAt: "desc" }, take: 20, select: { createdAt: true, to: true, status: true } });
    const state = (s: string) => (["SENT", "DELIVERED"].includes(s) ? "sent" : ["FAILED", "BOUNCED"].includes(s) ? "failed" : s === "CANCELLED" ? "skipped" : "queued");
    return {
      version: this.version(cfg, source), configured: usable, source, locked: saved?.authType === "OAUTH2" ? "This connection signs in with Google or Microsoft. It can only be changed in the SampBidX console, under Email setup." : null,
      host: cfg?.host ?? null, port: cfg?.port ?? null, security: !cfg ? null : smtpEncryption(cfg.port, cfg.encryption) === "SSL" ? "tls" : "starttls", username: cfg?.authEnabled ? cfg.username : null, hasPassword: !!cfg?.passwordEnc,
      fromName: cfg?.fromName.slice(0, 200) ?? null, fromEmail: cfg?.fromEmail ?? null, replyTo: cfg?.replyTo ?? null,
      automatic: [{ key: "client.invitation", label: LABEL, description: "SampBidX sends it once to the first Super Admin of each new client, with the link to get in. Nobody gets in without it, so it is always on. Existing clients get nothing.", enabled: true, fixed: true }],
      lastTest: cfg?.lastTestedAt && cfg.status !== "NOT_TESTED" ? { at: cfg.lastTestedAt.toISOString(), ok: cfg.status === "CONNECTED", message: own(cfg.status, cfg.lastError, cfg.host) } : null,
      recent: sent.map((m) => { const s = state(m.status); return { at: m.createdAt.toISOString(), label: LABEL, to: (m.to[0] ?? "").slice(0, 254), status: s, detail: s === "failed" ? "The email could not be sent. It can be sent again under Email messages." : null }; }),
    };
  }

  async save(u: AuthUser, { baseVersion, settings: s }: z.infer<typeof emailSaveSchema>) {
    const now = await this.status(), no = (outcome: string, message: string, fields?: Record<string, string>) => ({ outcome, message, fields, status: now });
    if (now.version !== baseVersion) return no("conflict", "The email settings were changed in SampBidX meanwhile.");
    if (now.locked) return no("refused", now.locked);
    if ((smtpEncryption(s.port, s.security === "tls" ? "SSL" : "STARTTLS") === "SSL") !== (s.security === "tls")) return no("refused", "The encryption does not fit the port.", { security: `Port ${s.port} uses ${s.security === "tls" ? "STARTTLS" : "TLS from the start"}.` });
    const username = s.username || null;
    // The stored password is used only with the server and account it was entered for.
    if (username && !s.password && (now.source !== "saved" || !now.hasPassword || now.host?.toLowerCase() !== s.host || now.port !== s.port || now.security !== s.security || now.username !== username)) return no("refused", "Enter the password.", { password: "Enter the password for this server and account." });

    const old = await this.smtp.platformConfig(), same = old?.host === s.host;
    const body = {
      ...(old ? { name: old.name, providerDailyLimit: same ? old.providerDailyLimit : 0, providerPerMinute: same ? old.providerPerMinute : 0, timeoutSec: old.timeoutSec } : {}), provider: old && same ? old.provider : "CUSTOM",
      host: s.host, port: s.port, encryption: s.security === "tls" ? "SSL" : "STARTTLS", authEnabled: !!username, username, password: s.password ?? null, fromName: s.fromName, fromEmail: s.fromEmail, replyTo: s.replyTo,
    };
    // Saving also tries the connection. A server that does not answer must not hold up the reply: the settings are stored before that.
    const slow = later(SAVE_WAIT_MS, "slow" as const);
    try {
      const saving = this.email.savePlatform(u, body);
      saving.catch(() => undefined);
      await Promise.race([saving, slow.value]);
    } catch (e) {
      if (!(e instanceof HttpException)) throw e;
      const given = (e.getResponse() as { fields?: { path: string; message: string }[] }).fields ?? [];
      return no("refused", e instanceof BadRequestException ? reasonOf(e) : "SampBidX did not accept these settings.", Object.fromEntries(given.map((f) => [f.path === "encryption" ? "security" : f.path, f.message.slice(0, 300)])));
    } finally { slow.stop(); }
    return { outcome: "applied", status: await this.status() };
  }

  async test(u: AuthUser, to: string) {
    const { cfg, usable } = await this.current();
    if (!cfg || !usable) return { ok: false, message: "Save the mail server first.", status: await this.status() };
    const slow = later(TEST_WAIT_MS, { ok: false as const, error: "The server did not answer in time" });
    const sending = this.smtp.testSend({ ...cfg, timeoutSec: 6 }, to.toLowerCase(), { id: u.id, tenantId: null });
    sending.catch(() => undefined);
    const r = await Promise.race([sending, slow.value]).finally(slow.stop);
    await this.audit.log(u, r.ok ? "console.platform_smtp_test_email" : "console.platform_smtp_test_email_failed", { tenantId: null, entityType: "SmtpConfig", entityId: cfg.id });
    const status = await this.status();
    return { ok: r.ok, message: r.ok ? own("CONNECTED", null, cfg.host) : own(/^Authentication failed/.test(r.error) || /encryption key changed/.test(r.error) ? "AUTH_FAILED" : "ERROR", r.error, cfg.host), status };
  }
}
