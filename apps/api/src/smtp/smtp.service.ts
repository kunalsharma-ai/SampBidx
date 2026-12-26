import { closedTenantIds, isClosed } from "../common/organisation";
import { HttpException, HttpStatus, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";
import { isIP } from "net";
import nodemailer from "nodemailer";
import type { EmailLog, Prisma, SmtpConfig } from "@prisma/client";
import { MAX_SEND_ATTEMPTS, RETRY_BACKOFF_MINUTES, SMTP_PROVIDERS, classifySmtpError, cleanSmtpPassword, htmlToText, isCompleteMail, smtpEncryption, type SmtpFailure } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { decryptSecret, encryptSecret } from "../common/crypto";
import { backgroundJobs } from "../common/jobs";
import { OAuthService } from "./oauth";
import { MailPolicyService, type MailActor } from "./policy";
import { sanitizeMailHtml } from "./sanitize";
import { artAttachments, brandOf, frameMail, signMail } from "./frame";

/** Kept for the settings pages of earlier builds. */
export const SMTP_PRESETS: Record<string, { host: string; port: number; encryption: string; note: string }> = Object.fromEntries(SMTP_PROVIDERS.map((p) => [p.key, { host: p.host, port: p.port, encryption: p.encryption, note: p.note }]));

export interface MailAttachment { filename: string; content: Buffer; contentType: string; cid?: string }
export interface OutgoingMail {
  to: string[]; cc?: string[]; bcc?: string[]; subject: string; text?: string; html?: string;
  attachments?: MailAttachment[];
}
export interface SendMeta {
  kind?: string; bidId?: string; attachmentIds?: string[];
  /** Use this connection first, when the sender may use it */
  configId?: string | null;
  /** ORG or PERSONAL, when the policy lets the person choose */
  source?: "ORG" | "PERSONAL" | null;
  templateId?: string | null; replyTo?: string | null; signatureHtml?: string | null;
  /** Sent by a plan or a timer, not by a person */
  automatic?: boolean;
  /** Account e-mails: body stored encrypted until delivered and never shown */
  secret?: boolean;
  /** The account an automatic e-mail is about, and which e-mail it is */
  userId?: string | null; templateKey?: string | null;
  /** Platform account e-mail (no organisation): send through the platform connection */
  platform?: boolean;
  idempotencyKey?: string | null; workspaceId?: string | null; copiedFromId?: string | null;
  /** What a mail to a client is about, its follow-up choices, the plan it belongs to and the chain it continues. Without a chain a new one starts. */
  purpose?: string | null; followUp?: object | null; sequenceId?: string | null; conversationId?: string | null;
}
export type SendResult = { ok: true; log: EmailLog; queued?: false } | { ok: false; error: string; log: EmailLog; queued: boolean };

/** Messages that do not count against organisation quotas and are never blocked by a pause. */
const EXEMPT_KINDS = new Set(["ACCOUNT", "TEST"]);
/** Waiting states the worker picks up */
const DUE_STATES = ["QUEUED", "RETRYING", "SCHEDULED"];
/** Mails about a bid that go to the client: they belong to an e-mail chain. */
export const CLIENT_KINDS = ["COMPOSED", "QUOTATION", "SCHEDULED_QUOTATION", "FOLLOW_UP"];
const COUNTED = ["SENT", "DELIVERED", "BOUNCED", "SENDING"];
const ENV_CONFIG_ID = "env";

/** The saved password was encrypted with another key than the one the server has now. */
class UnreadableSecret extends Error { code = "ESECRET"; }

/** What went wrong, in words that say what to change. Never contains the password. */
export function friendly(e: unknown): string {
  const err = e as { code?: string; responseCode?: number; message?: string; command?: string };
  const m = (err?.message ?? String(e)).replace(/\s+/g, " ").trim();
  const said = m.slice(0, 200);
  if (err?.code === "ESECRET") return "The saved password can no longer be read because the server's encryption key changed. Enter the password again and save.";
  if (/wrong version number|packet length too long|unknown protocol|SSL routines.*(wrong|record)/i.test(m)) return "The encryption setting does not fit this port. Use SSL/TLS with port 465, or STARTTLS with port 587.";
  if (/STARTTLS/i.test(m) && (err?.code === "ETLS" || /not (offered|supported|available)|Upgrad/i.test(m) || err?.command === "STARTTLS")) return "The server does not offer STARTTLS on this port, so the connection would not be encrypted. Try SSL/TLS with port 465, or ask your mail provider.";
  if (err?.code === "EAUTH" || err?.responseCode === 535) {
    const hint = /gmail|google|gsmtp/i.test(m) ? " Google needs an app password (Google Account > Security > App passwords), not your normal password."
      : /outlook|office365|5\.7\.139|SmtpClientAuthentication/i.test(m) ? " For Microsoft 365, SMTP AUTH must be allowed for this mailbox, or use Sign in with Microsoft."
        : " Check both. Many providers need an app password or SMTP key instead of the normal password.";
    return `Authentication failed: the server rejected the username or password.${hint} (${said.slice(0, 160)})`;
  }
  if (err?.responseCode === 530) return `Authentication failed: the server wants a sign-in first. Switch authentication on. (${said})`;
  if (err?.code === "ETIMEDOUT" || err?.code === "ETIMEOUT" || /timeout/i.test(m)) return "The server did not answer in time. Check host and port. Many hosting providers block outgoing mail on ports 25, 465 and 587: ask yours to open them, or try port 2525 if your mail provider has it.";
  if (/ECONNREFUSED/.test(`${err?.code} ${m}`)) return "Connection refused: nothing accepts mail on this host and port. Check both.";
  if (err?.code === "EDNS" || err?.code === "ENOTFOUND" || /ENOTFOUND|EAI_AGAIN/.test(m)) return "The host name could not be found. Check the spelling of the SMTP host.";
  if (/certificate|self[- ]signed|CERT_|altnames/i.test(m)) return `The server's TLS certificate is not valid for this host: ${said}`;
  if (/^MAIL FROM/i.test(err?.command ?? "") || /SendAsDenied|not allowed to send as|sender address rejected/i.test(m)) return `The server does not let this account send with this sender e-mail. Use the account's own address or verify the sender with your provider. (${said})`;
  if (/^RCPT TO/i.test(err?.command ?? "")) return `The server refused the recipient: ${said}`;
  if (/ECONNRESET|EPIPE|socket hang up|closed unexpectedly/i.test(`${err?.code} ${m}`)) return "The server closed the connection. The encryption setting may not fit this port: use SSL/TLS with port 465, or STARTTLS with port 587.";
  return m.slice(0, 300);
}

/** The server's own words for the delivery log: reply code and text, or the network error code. */
const serverReply = (e: unknown) => { const x = e as { response?: string; code?: string; responseCode?: number }; return (x?.response ?? [x?.code, x?.responseCode].filter(Boolean).join(" ")).toString().slice(0, 300) || null; };

/** The name SampBidX introduces itself with. A container's own host name is not a real one and some servers refuse it. */
function ownName(fromEmail: string): string {
  if (process.env.SMTP_EHLO_NAME) return process.env.SMTP_EHLO_NAME;
  try {
    const h = new URL(process.env.WEB_ORIGIN ?? "").hostname;
    if (h.includes(".") && !isIP(h)) return h;
  } catch { /* no public address set */ }
  return fromEmail.split("@")[1] || "localhost";
}

export interface ConnectionStep { key: "connection" | "encryption" | "sign_in"; ok: boolean | null; detail: string }
export interface ConnectionCheck { ok: boolean; error?: string; failure?: SmtpFailure; steps: ConnectionStep[] }

/** Account e-mails whose body holds a code or link. It is deleted as soon as the message is delivered or given up. */
const SECRET_BODIES = (key: string | null) => !key || ["OTP_LOGIN", "FORGOT_PASSWORD", "EMAIL_VERIFICATION", "INVITATION", "PASSWORD_SETUP", "INVITATION_RESENT", "ACCOUNT_ACTIVATION"].includes(key) || key.startsWith("INVITE_");

/** Amazon SES gives every message a new Message-ID and says so only in its answer. The client's reply and our next mail refer to that one. */
export function realMessageId(own: string, host: string, response: string): string {
  const m = /^email-smtp\.([a-z0-9-]+)\.amazonaws\.com$/i.exec(host.trim()); const id = /^250\s+(?:2\.0\.0\s+)?(?:ok\s+)?([0-9a-f]{12,}-[0-9a-f-]+)\s*$/i.exec(response.trim())?.[1];
  return m && id ? `<${id}@${m[1].toLowerCase() === "us-east-1" ? "email" : m[1].toLowerCase()}.amazonses.com>` : own;
}

const dayStart = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
const monthStart = (d = new Date()) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));

/**
 * The one e-mail service of SampBidX. Every module (composer, quotations, follow-ups, reports,
 * notifications, procurement, account e-mails) sends through it. It picks the connection the sender
 * is allowed to use, applies quotas and provider limits, records every message, retries temporary
 * failures from a queue in the database and never sends the same message twice.
 */
@Injectable()
export class SmtpService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Mail");
  private timer: NodeJS.Timeout | null = null;
  private busy = false;
  constructor(private prisma: PrismaService, private oauth: OAuthService, private policies: MailPolicyService, private moduleRef: ModuleRef) {}

  onModuleInit() {
    if (!backgroundJobs()) return;
    void this.checkServerMail();
    this.timer = setInterval(() => { void this.processDue().catch((e) => this.log.warn(String(e))); }, 15_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  // ------------------------------------------------------------------ after sending, and e-mail chains

  private listeners: ((log: EmailLog) => Promise<void>)[] = [];
  /** Called once for every message a mail server really accepted, also when it was scheduled or needed several attempts. */
  onSent(fn: (log: EmailLog) => Promise<void>) { this.listeners.push(fn); }

  /** Takes a message that could not be sent yet out of the queue, so that the caller can send it again without the client getting it twice. */
  async withdraw(id: string) {
    return (await this.prisma.emailLog.updateMany({ where: { id, status: { in: ["RETRYING", "QUEUED"] } }, data: { status: "FAILED", nextAttemptAt: null } })).count > 0;
  }

  /** The headers that make a message an answer: to the last one sent in the chain, otherwise to the client's own mail. */
  private async chainHeaders(row: EmailLog): Promise<{ inReplyTo: string; references: string[] } | null> {
    if (!row.conversationId) return null;
    const last = await this.prisma.emailLog.findFirst({ where: { conversationId: row.conversationId, tenantId: row.tenantId, id: { not: row.id }, status: { in: ["SENT", "DELIVERED"] }, messageId: { not: null } }, orderBy: { sentAt: "desc" }, select: { messageId: true, references: true } });
    const c = last ? null : await this.prisma.mailConversation.findFirst({ where: { id: row.conversationId, tenantId: row.tenantId as string } });
    const before = last ?? c; if (!before?.messageId) return null;
    const refs = [...before.references.filter((x) => x !== before.messageId), before.messageId];
    // The first message names the chain and the newest ones place it: very long lists are cut in the middle.
    return { inReplyTo: before.messageId, references: refs.length > 20 ? [refs[0], ...refs.slice(-19)] : refs };
  }

  /** The chain a sent client mail started or continued becomes the one the bid goes on with. */
  private async keepChain(log: EmailLog, late = false): Promise<EmailLog> {
    const { tenantId, bidId } = log;
    if (!tenantId || !bidId || !log.purpose || !CLIENT_KINDS.includes(log.kind)) return log;
    let id = log.conversationId;
    if (!id) {
      const bid = await this.prisma.bid.findFirst({ where: { id: bidId, tenantId }, select: { rfqId: true, clientId: true } }); if (!bid) return log;
      id = (await this.prisma.mailConversation.create({ data: { tenantId, bidId, rfqId: bid.rfqId, clientId: bid.clientId, source: "SENT", subject: log.subject, createdById: log.sentById } })).id;
      log = await this.prisma.emailLog.update({ where: { id: log.id }, data: { conversationId: id } });
    }
    await this.prisma.bid.updateMany({ where: { id: bidId, tenantId, ...(late ? { conversationId: null } : {}) }, data: { conversationId: id } });
    return log;
  }

  /** A person connected a sent mail to a bid afterwards: it joins the bid's chain and, when wanted, starts its follow-ups. */
  async connected(log: EmailLog) { return this.afterSent(log, true); }

  private async afterSent(log: EmailLog, late = false) {
    try { log = await this.keepChain(log, late); } catch (e) { this.log.warn(`chain of ${log.id}: ${String(e)}`); }
    for (const fn of this.listeners) await fn(log).catch((e) => this.log.warn(`after sending ${log.id}: ${String(e)}`));
    return log;
  }

  // ------------------------------------------------------------------ connections

  async transport(cfg: SmtpConfig, o: { signIn?: boolean } = {}) {
    const implicitTls = smtpEncryption(cfg.port, cfg.encryption) === "SSL";
    const password = () => {
      if (!cfg.passwordEnc) return "";
      try { return cleanSmtpPassword(cfg.host, decryptSecret(cfg.passwordEnc)); } catch { throw new UnreadableSecret("The saved password cannot be decrypted"); }
    };
    const auth = o.signIn === false ? undefined : cfg.authType === "OAUTH2"
      ? { type: "OAuth2" as const, user: cfg.oauthAccount as string, accessToken: await this.oauth.accessToken(cfg) }
      : cfg.authEnabled && cfg.username ? { user: cfg.username, pass: password() } : undefined;
    return nodemailer.createTransport({
      host: cfg.host, port: cfg.port, secure: implicitTls, requireTLS: !implicitTls && process.env.SMTP_ALLOW_PLAINTEXT !== "true",
      auth, name: ownName(cfg.fromEmail),
      tls: { rejectUnauthorized: true, minVersion: "TLSv1.2", ...(isIP(cfg.host) ? {} : { servername: cfg.host }) },
      connectionTimeout: cfg.timeoutSec * 1000, greetingTimeout: cfg.timeoutSec * 1000, socketTimeout: cfg.timeoutSec * 1000,
    });
  }

  /** Really connects and signs in, and says which of the steps worked. */
  async verify(cfg: SmtpConfig): Promise<ConnectionCheck> {
    const tls = smtpEncryption(cfg.port, cfg.encryption) === "SSL" ? "SSL/TLS" : "STARTTLS";
    const needsSignIn = cfg.authType === "OAUTH2" || (cfg.authEnabled && !!cfg.username);
    const reached = `${cfg.host}, port ${cfg.port}`;
    const step = (key: ConnectionStep["key"], ok: boolean | null, detail: string): ConnectionStep => ({ key, ok, detail });
    try {
      await (await this.transport(cfg)).verify();
      return { ok: true, steps: [step("connection", true, reached), step("encryption", true, tls), step("sign_in", needsSignIn ? true : null, needsSignIn ? "Accepted" : "This connection is set up without a sign-in")] };
    } catch (e) {
      const error = friendly(e);
      const failure = classifySmtpError(e as never);
      if (failure === "auth") {
        const unreadable = (e as { code?: string }).code === "ESECRET";
        return { ok: false, error, failure, steps: [step("connection", unreadable ? null : true, unreadable ? "Not tried" : reached), step("encryption", unreadable ? null : true, unreadable ? "Not tried" : tls), step("sign_in", false, error)] };
      }
      const encryption = /encryption|STARTTLS|certificate/i.test(error);
      return { ok: false, error, failure, steps: [step("connection", encryption ? true : false, encryption ? reached : error), step("encryption", encryption ? false : null, encryption ? error : "Not reached"), step("sign_in", null, "Not reached")] };
    }
  }

  /** Checks a saved connection and stores the outcome. Only this and a message the server accepted make it "Connected". */
  async check(cfg: SmtpConfig) {
    const result = await this.verify(cfg);
    const config = await this.prisma.smtpConfig.update({ where: { id: cfg.id }, data: { status: result.ok ? "CONNECTED" : result.failure === "auth" ? "AUTH_FAILED" : "ERROR", lastError: result.error ?? null, lastTestedAt: new Date() } });
    if (!result.ok) this.log.warn(`SMTP check failed for "${cfg.name}" (${cfg.host}:${cfg.port}): ${result.error}`);
    return { result, config };
  }

  /** The last message a connection's server accepted, and the last one that failed. */
  async lastMessages(cfg: Pick<SmtpConfig, "id">) {
    const where = cfg.id === ENV_CONFIG_ID ? { configScope: "ENV" } : { configId: cfg.id };
    const [accepted, failed] = await Promise.all([
      this.prisma.emailLog.findFirst({ where: { ...where, status: { in: ["SENT", "DELIVERED", "BOUNCED"] } }, orderBy: { sentAt: "desc" }, select: { sentAt: true, kind: true } }),
      this.prisma.emailLog.findFirst({ where: { ...where, status: { in: ["FAILED", "RETRYING"] } }, orderBy: { updatedAt: "desc" }, select: { updatedAt: true, error: true } }),
    ]);
    return { lastAcceptedAt: accepted?.sentAt ?? null, lastFailedAt: failed?.updatedAt ?? null, lastFailure: failed?.error ?? null };
  }

  /** SYSTEM_SMTP_* has no row in the database, so what is known about it lives here until the next start. */
  private server: Pick<SmtpConfig, "status" | "lastError" | "lastTestedAt"> = { status: "NOT_TESTED", lastError: null, lastTestedAt: null };
  private noteServer(status: string, lastError: string | null) { this.server = { status, lastError, lastTestedAt: new Date() }; }

  async checkServerMail() {
    if (process.env.SYSTEM_SMTP_HOST && !this.envConfig()) this.log.warn("SYSTEM_SMTP_HOST is set, but there is no sender address. Set SYSTEM_SMTP_FROM, otherwise the server mail settings are not used.");
    const env = this.envConfig();
    if (!env) return null;
    const r = await this.verify(env);
    this.noteServer(r.ok ? "CONNECTED" : r.failure === "auth" ? "AUTH_FAILED" : "ERROR", r.error ?? null);
    this.log[r.ok ? "log" : "warn"](r.ok ? `Server mail settings work (${env.host}:${env.port})` : `Server mail settings do not work (${env.host}:${env.port}): ${r.error}`);
    return r;
  }

  /** The organisation's default connection (or its first working one). Used by older modules for "is e-mail set up". */
  async config(tenantId: string) {
    return (await this.prisma.smtpConfig.findFirst({ where: { tenantId, scope: "ORG", isDefault: true } }))
      ?? this.prisma.smtpConfig.findFirst({ where: { tenantId, scope: "ORG", active: true }, orderBy: { createdAt: "asc" } });
  }

  async platformConfig() {
    return this.prisma.smtpConfig.findFirst({ where: { scope: "PLATFORM", tenantId: null } });
  }

  /** The server environment's mail settings (SYSTEM_SMTP_*), presented as a connection. */
  envConfig(): SmtpConfig | null {
    const user = process.env.SYSTEM_SMTP_USER || null;
    // Without a sender address, an account name that is an address is what the provider expects as the sender anyway.
    const from = process.env.SYSTEM_SMTP_FROM || (user?.includes("@") ? user : "");
    if (!process.env.SYSTEM_SMTP_HOST || !from) return null;
    const port = Number(process.env.SYSTEM_SMTP_PORT) || 587;
    const m = /^(.*)<([^>]+)>\s*$/.exec(from);
    const now = new Date();
    return {
      id: ENV_CONFIG_ID, tenantId: null, scope: "PLATFORM", workspaceId: null, ownerUserId: null, name: "Server mail settings", isDefault: true, active: true, fallbackOrder: null,
      provider: "CUSTOM", host: process.env.SYSTEM_SMTP_HOST.trim(), port, encryption: smtpEncryption(port, process.env.SYSTEM_SMTP_SECURE === "true" ? "SSL" : "STARTTLS"),
      authEnabled: !!user, username: user, passwordEnc: process.env.SYSTEM_SMTP_PASSWORD ? encryptSecret(process.env.SYSTEM_SMTP_PASSWORD) : null,
      fromName: m ? m[1].trim().replace(/^"|"$/g, "") || "SampBidX" : "SampBidX", fromEmail: m ? m[2].trim() : from, replyTo: null, defaultCc: [], defaultBcc: [], signatureHtml: null,
      providerDailyLimit: 0, providerPerMinute: 0, timeoutSec: 20, authType: "PASSWORD", oauthProvider: null, oauthClientId: null, oauthClientSecretEnc: null, oauthTenant: null,
      oauthRefreshTokenEnc: null, oauthAccount: null, oauthConnectedAt: null, eventTokenHash: null, eventTokenEnc: null, ...this.server,
      createdById: null, updatedById: null, createdAt: now, updatedAt: now,
    };
  }

  private usable = (c: SmtpConfig | null | undefined): c is SmtpConfig => !!c && c.active && c.status !== "DISCONNECTED" && c.status !== "SUSPENDED";

  /** Organisation connections for someone in a workspace: the workspace's own, its parent's, the organisation default, then fallbacks. */
  async orgChain(tenantId: string, workspaceId?: string | null, parentWorkspaceId?: string | null, preferId?: string | null): Promise<SmtpConfig[]> {
    const rows = await this.prisma.smtpConfig.findMany({ where: { tenantId, scope: { in: ["ORG", "WORKSPACE"] } }, orderBy: { createdAt: "asc" } });
    const out: SmtpConfig[] = [];
    const add = (c?: SmtpConfig | null) => { if (this.usable(c) && !out.some((x) => x.id === c.id)) out.push(c); };
    if (preferId) add(rows.find((r) => r.id === preferId));
    for (const ws of [workspaceId, parentWorkspaceId]) if (ws) add(rows.find((r) => r.scope === "WORKSPACE" && r.workspaceId === ws && r.isDefault) ?? rows.find((r) => r.scope === "WORKSPACE" && r.workspaceId === ws));
    add(rows.find((r) => r.scope === "ORG" && r.isDefault) ?? rows.find((r) => r.scope === "ORG" && this.usable(r)));
    for (const r of rows.filter((x) => x.scope === "ORG" && x.fallbackOrder !== null).sort((a, b) => (a.fallbackOrder as number) - (b.fallbackOrder as number))) add(r);
    return out;
  }

  async personalConfigs(userId: string) {
    return this.prisma.smtpConfig.findMany({ where: { scope: "USER", ownerUserId: userId }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
  }

  /**
   * The connections a message may go through, best first. Applies the Super Admin policy at the moment of sending,
   * so a permission that was taken away stops personal connections at once.
   */
  async resolve(tenantId: string | null, userId: string | null, meta: Pick<SendMeta, "configId" | "source" | "platform" | "kind"> = {}): Promise<{ chain: SmtpConfig[]; source: "ORG" | "PERSONAL" | "PLATFORM"; actor: MailActor | null }> {
    if (!tenantId || meta.platform) return { chain: await this.platformChain(), source: "PLATFORM", actor: null };
    const actor = userId ? await this.policies.actor(userId) : null;
    if (!actor || actor.tenantId !== tenantId) return { chain: await this.orgChain(tenantId), source: "ORG", actor: null };
    // Notifications and account e-mails always come from the organisation, never from someone's own mailbox.
    if (meta.kind === "NOTIFICATION" || meta.kind === "ACCOUNT") return { chain: await this.orgChain(tenantId, actor.workspaceId, actor.parentWorkspaceId), source: "ORG", actor };
    if (actor.level === "super") return { chain: await this.orgChain(tenantId, null, null, meta.configId), source: "ORG", actor };
    const eff = await this.policies.effective(actor);
    const org = await this.orgChain(tenantId, actor.workspaceId, actor.parentWorkspaceId);
    if (eff.mode === "ORG_ONLY") return { chain: org, source: "ORG", actor };
    let wantPersonal = eff.mode === "PERSONAL";
    if (eff.mode === "CHOOSE") {
      const pref = meta.source ?? (await this.prisma.mailUserSettings.findUnique({ where: { userId: actor.id } }))?.source ?? "ORG";
      wantPersonal = pref === "PERSONAL";
    }
    if (!wantPersonal) return { chain: org, source: "ORG", actor };
    const mine = (await this.personalConfigs(actor.id)).filter(this.usable);
    const pick = (meta.configId && mine.find((c) => c.id === meta.configId)) || mine.find((c) => c.isDefault) || mine[0];
    return { chain: pick ? [pick, ...org] : org, source: pick ? "PERSONAL" : "ORG", actor };
  }

  private async platformChain() {
    const out: SmtpConfig[] = [];
    const p = await this.platformConfig();
    if (this.usable(p)) out.push(p);
    const env = this.envConfig();
    if (env) out.push(env);
    return out;
  }

  /**
   * True when an account e-mail for this organisation (or the platform) has somewhere to go. The state of a connection
   * does not matter here: one failed message must not silently stop every password reset and invitation after it.
   */
  async canDeliverAccountMail(tenantId?: string | null) {
    if (tenantId) {
      if ((await this.orgChain(tenantId)).length) return true;
      if (!(await this.policies.platform()).tenantPlatformFallback) return false;
    }
    return (await this.platformChain()).length > 0;
  }

  /** Test e-mail through one particular connection (no fallback), recorded like any other message. */
  async testSend(cfg: SmtpConfig, to: string, by: { id: string; tenantId: string | null } | null) {
    const log = await this.prisma.emailLog.create({ data: {
      tenantId: cfg.tenantId, sentById: by?.id ?? null, to: [to], cc: [], bcc: [], subject: "SampBidX test email", kind: "TEST", attachmentIds: [], status: "SENDING", attempts: 1,
      text: `This is a test email from SampBidX sent through "${cfg.name}". Your SMTP settings work.`, configId: cfg.id === ENV_CONFIG_ID ? null : cfg.id, configScope: cfg.id === ENV_CONFIG_ID ? "ENV" : cfg.scope, provider: cfg.provider, fromName: cfg.fromName, fromEmail: cfg.fromEmail,
    } });
    const tenant = cfg.tenantId ? await this.prisma.tenant.findUnique({ where: { id: cfg.tenantId }, select: { name: true, branding: true } }) : null;
    const testHtml = frameMail(log, { html: null, text: log.text }, brandOf(tenant)) as string;
    try {
      const info = await (await this.transport(cfg)).sendMail({ from: { name: cfg.fromName, address: cfg.fromEmail }, replyTo: cfg.replyTo || undefined, to, subject: log.subject, text: log.text as string, html: testHtml, attachments: artAttachments(testHtml), headers: { "X-SampBidX-Message": log.id } });
      await this.prisma.emailLog.update({ where: { id: log.id }, data: { status: "SENT", sentAt: new Date(), messageId: info.messageId, smtpResponse: String(info.response ?? "").slice(0, 300), events: [{ type: "accepted", at: new Date().toISOString(), source: "smtp" }] } });
      if (cfg.id === ENV_CONFIG_ID) this.noteServer("CONNECTED", null);
      else await this.prisma.smtpConfig.update({ where: { id: cfg.id }, data: { status: "CONNECTED", lastError: null, lastTestedAt: new Date() } });
      return { ok: true as const, response: String(info.response ?? "").slice(0, 300) };
    } catch (e) {
      const error = friendly(e);
      const failure = classifySmtpError(e as never);
      await this.prisma.emailLog.update({ where: { id: log.id }, data: { status: "FAILED", error, smtpResponse: serverReply(e), events: [{ type: "failed", at: new Date().toISOString(), detail: error.slice(0, 200), source: "smtp" }] } });
      const status = failure === "auth" ? "AUTH_FAILED" : "ERROR";
      if (cfg.id === ENV_CONFIG_ID) this.noteServer(status, error);
      else await this.prisma.smtpConfig.update({ where: { id: cfg.id }, data: { status, lastError: error, lastTestedAt: new Date() } });
      return { ok: false as const, error };
    }
  }

  // ------------------------------------------------------------------ quotas

  /** Null when the message may be sent now; otherwise why not, and when it could be. */
  async quotaProblem(tenantId: string, actor: MailActor | null, recipients: number, kind: string): Promise<{ message: string; retryAt: Date } | null> {
    if (EXEMPT_KINDS.has(kind)) return null;
    // Waiting mail of a closed organisation stays in the queue and goes out when the organisation is open again.
    if (isClosed((await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { status: true } }))?.status)) return { message: "Your organisation is not active", retryAt: new Date(Date.now() + 3600_000) };
    const p = await this.policies.policy(tenantId);
    const now = new Date();
    const tomorrow = new Date(dayStart(now).getTime() + 86400_000);
    if (p.suspended && (!p.suspendedUntil || p.suspendedUntil > now)) return { message: p.suspendReason ? `E-mail sending is paused: ${p.suspendReason}` : "Your organisation has paused e-mail sending", retryAt: p.suspendedUntil ?? new Date(now.getTime() + 3600_000) };
    const eff = actor && actor.level !== "super" ? await this.policies.effective(actor) : null;
    if (eff?.suspended) return { message: eff.suspended, retryAt: new Date(now.getTime() + 3600_000) };
    if (eff && recipients > eff.limits.maxRecipients) return { message: `A message can have at most ${eff.limits.maxRecipients} recipients`, retryAt: tomorrow };
    if (!eff && recipients > p.maxRecipients && kind === "COMPOSED") return { message: `A message can have at most ${p.maxRecipients} recipients`, retryAt: tomorrow };
    const count = (where: Prisma.EmailLogWhereInput) => this.prisma.emailLog.count({ where: { tenantId, status: { in: COUNTED }, kind: { notIn: [...EXEMPT_KINDS] }, ...where } });
    const platform = await this.policies.platform();
    const daily = platform.maxDailyPerTenant > 0 ? (p.dailyLimit > 0 ? Math.min(p.dailyLimit, platform.maxDailyPerTenant) : platform.maxDailyPerTenant) : p.dailyLimit;
    if (p.perMinuteLimit > 0 && (await count({ sentAt: { gte: new Date(now.getTime() - 60_000) } })) >= p.perMinuteLimit) return { message: `Your organisation sends at most ${p.perMinuteLimit} e-mails a minute. Try again in a minute.`, retryAt: new Date(now.getTime() + 60_000) };
    if (daily > 0 && (await count({ sentAt: { gte: dayStart(now) } })) >= daily) return { message: `Your organisation's daily limit of ${daily} e-mails is reached`, retryAt: tomorrow };
    if (p.monthlyLimit > 0 && (await count({ sentAt: { gte: monthStart(now) } })) >= p.monthlyLimit) {
      const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
      return { message: `Your organisation's monthly limit of ${p.monthlyLimit} e-mails is reached`, retryAt: next };
    }
    if (actor && eff) {
      if (eff.limits.perUserDaily > 0 && (await count({ sentById: actor.id, sentAt: { gte: dayStart(now) } })) >= eff.limits.perUserDaily) return { message: `You can send at most ${eff.limits.perUserDaily} e-mails a day`, retryAt: tomorrow };
      if (actor.workspaceId && eff.limits.perWorkspaceDaily > 0 && (await count({ workspaceId: actor.workspaceId, sentAt: { gte: dayStart(now) } })) >= eff.limits.perWorkspaceDaily) return { message: `Your team can send at most ${eff.limits.perWorkspaceDaily} e-mails a day`, retryAt: tomorrow };
    }
    return null;
  }

  /** Usage numbers for the quota cards. */
  async usage(tenantId: string, actor: MailActor | null) {
    const now = new Date();
    const count = (where: Prisma.EmailLogWhereInput) => this.prisma.emailLog.count({ where: { tenantId, status: { in: COUNTED }, kind: { notIn: [...EXEMPT_KINDS] }, ...where } });
    const [orgToday, orgMonth, mineToday, wsToday, scheduled] = await Promise.all([
      count({ sentAt: { gte: dayStart(now) } }), count({ sentAt: { gte: monthStart(now) } }),
      actor ? count({ sentById: actor.id, sentAt: { gte: dayStart(now) } }) : Promise.resolve(0),
      actor?.workspaceId ? count({ workspaceId: actor.workspaceId, sentAt: { gte: dayStart(now) } }) : Promise.resolve(0),
      this.prisma.emailLog.count({ where: { tenantId, status: "SCHEDULED", ...(actor && actor.level !== "super" ? { sentById: actor.id } : {}) } }),
    ]);
    return { orgToday, orgMonth, mineToday, workspaceToday: wsToday, scheduled };
  }

  private async providerLimitHit(cfg: SmtpConfig) {
    if (cfg.id === ENV_CONFIG_ID) return null;
    const now = Date.now();
    if (cfg.providerPerMinute > 0 && (await this.prisma.emailLog.count({ where: { configId: cfg.id, status: { in: COUNTED }, sentAt: { gte: new Date(now - 60_000) } } })) >= cfg.providerPerMinute) return new Date(now + 60_000);
    if (cfg.providerDailyLimit > 0 && (await this.prisma.emailLog.count({ where: { configId: cfg.id, status: { in: COUNTED }, sentAt: { gte: new Date(now - 86400_000) } } })) >= cfg.providerDailyLimit) return new Date(now + 3600_000);
    return null;
  }

  // ------------------------------------------------------------------ sending

  /** Writes attachments that arrive as bytes (generated PDFs, exports) so a retry can send them again. */
  private async storeAttachments(tenantId: string | null, ownerId: string | null, list: MailAttachment[] | undefined) {
    const ids: string[] = [];
    for (const a of list ?? []) {
      const row = await this.prisma.attachment.create({ data: { tenantId, ownerId: ownerId ?? "system", scope: "email", name: a.filename.slice(0, 200), mime: a.contentType || "application/octet-stream", size: a.content.length, data: new Uint8Array(a.content) } });
      ids.push(row.id);
    }
    return ids;
  }

  /**
   * Records a message and, unless it is scheduled or queued, tries to deliver it straight away.
   * A temporary failure leaves it RETRYING: the background queue sends it later and nothing is lost.
   */
  async send(tenantId: string | null, sentById: string | null, mail: OutgoingMail, meta: SendMeta = {}, o: { deliver?: "now" | "queue"; scheduledAt?: Date | null; draft?: boolean } = {}): Promise<SendResult> {
    const kind = meta.kind ?? "COMPOSED";
    if (meta.idempotencyKey && sentById) {
      const dup = await this.prisma.emailLog.findUnique({ where: { sentById_idempotencyKey: { sentById, idempotencyKey: meta.idempotencyKey } } });
      if (dup) return ["SENT", "DELIVERED", "QUEUED", "SCHEDULED", "SENDING", "DRAFT"].includes(dup.status) ? { ok: true, log: dup } : { ok: false, error: dup.error ?? "Not sent", log: dup, queued: dup.status === "RETRYING" };
    }
    const html = mail.html ? sanitizeMailHtml(mail.html) : null;
    const text = mail.text ?? (html ? htmlToText(html) : "");
    const extraIds = await this.storeAttachments(tenantId, sentById, mail.attachments?.filter((a) => !a.cid));
    const actor = sentById ? await this.policies.actor(sentById) : null;
    const status = o.draft ? "DRAFT" : o.scheduledAt && o.scheduledAt.getTime() > Date.now() ? "SCHEDULED" : "QUEUED";
    const secret = !!meta.secret;
    let log: EmailLog;
    try {
      log = await this.prisma.emailLog.create({
        data: {
          tenantId, sentById, workspaceId: meta.workspaceId ?? actor?.workspaceId ?? null, to: mail.to, cc: mail.cc ?? [], bcc: mail.bcc ?? [], subject: mail.subject, kind, bidId: meta.bidId,
          attachmentIds: [...(meta.attachmentIds ?? []), ...extraIds], status, scheduledAt: status === "SCHEDULED" ? o.scheduledAt : null,
          html: secret ? null : html, text: secret ? null : text, bodyEnc: secret ? encryptSecret(JSON.stringify({ html, text })) : null,
          configId: meta.configId ?? null, source: meta.platform ? "PLATFORM" : meta.source ?? null, templateId: meta.templateId ?? null, replyTo: meta.replyTo ?? null,
          automatic: !!meta.automatic, userId: meta.userId ?? null, templateKey: meta.templateKey ?? null, signatureHtml: meta.signatureHtml ?? null, idempotencyKey: meta.idempotencyKey ?? null, copiedFromId: meta.copiedFromId ?? null,
          purpose: meta.purpose ?? null, followUp: (meta.followUp as Prisma.InputJsonValue | null) ?? undefined, sequenceId: meta.sequenceId ?? null, conversationId: meta.conversationId ?? null, nextAttemptAt: status === "QUEUED" ? new Date() : null,
        },
      });
    } catch (e) {
      // Two requests with the same idempotency key at once: the other one won.
      if ((e as { code?: string }).code === "P2002" && meta.idempotencyKey && sentById) {
        const dup = await this.prisma.emailLog.findUniqueOrThrow({ where: { sentById_idempotencyKey: { sentById, idempotencyKey: meta.idempotencyKey } } });
        return { ok: true, log: dup };
      }
      throw e;
    }
    if (status !== "QUEUED" || o.deliver === "queue") return { ok: true, log };
    return this.deliver(log.id);
  }

  /** Account e-mails through the platform when an organisation has no working connection. */
  private async withPlatformFallback(log: EmailLog, chain: SmtpConfig[]) {
    if (log.kind !== "ACCOUNT" || !log.tenantId) return chain;
    if (!(await this.policies.platform()).tenantPlatformFallback) return chain;
    const p = await this.platformChain();
    return [...chain, ...p.filter((c) => !chain.some((x) => x.id === c.id))];
  }

  /**
   * Delivers one message. The status change to SENDING is a compare-and-set, so two workers (or a worker and a
   * user pressing Retry) can never send the same message twice.
   */
  async deliver(id: string): Promise<SendResult> {
    const now = new Date();
    const claimed = await this.prisma.emailLog.updateMany({
      where: { id, status: { in: DUE_STATES }, OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
      data: { status: "SENDING", lockedUntil: new Date(now.getTime() + 5 * 60_000), attempts: { increment: 1 } },
    });
    const row = await this.prisma.emailLog.findUniqueOrThrow({ where: { id } });
    if (!claimed.count) {
      const ok = ["SENT", "DELIVERED", "SENDING"].includes(row.status);
      return ok ? { ok: true, log: row } : { ok: false, error: row.error ?? "This message is not waiting to be sent", log: row, queued: row.status === "RETRYING" };
    }

    const r = await this.resolve(row.tenantId, row.sentById, { configId: row.configId, source: (row.source as "ORG" | "PERSONAL" | null) ?? null, platform: row.source === "PLATFORM" || !row.tenantId, kind: row.kind });
    const chain = await this.withPlatformFallback(row, r.chain);
    const fail = (error: string, retryAt: Date | null, extra: Prisma.EmailLogUpdateInput = {}) => this.finish(row, error, retryAt, extra);

    // E-mail switched off for the organisation: the message waits. Sign-in codes and links always go out.
    if (row.tenantId && row.kind !== "ACCOUNT" && !row.source?.startsWith("PLATFORM") && (await closedTenantIds(this.prisma, "smtp")).includes(row.tenantId)) return fail("E-mail is switched off for your organisation", new Date(Date.now() + 30 * 60_000), { attempts: { decrement: 1 } });
    if (row.tenantId && !row.source?.startsWith("PLATFORM")) {
      const q = await this.quotaProblem(row.tenantId, r.actor, row.to.length + row.cc.length + row.bcc.length, row.kind);
      if (q) {
        // Over a quota: keep the message and try again when the window opens (attempts are not used up).
        if (row.kind !== "COMPOSED" || row.scheduledAt) return fail(q.message, q.retryAt, { attempts: { decrement: 1 } });
        return fail(q.message, null);
      }
    }
    if (!chain.length) return fail(row.tenantId ? "SMTP is not configured" : "No mail server is configured for account e-mails", row.kind === "ACCOUNT" ? this.retryAt(row.attempts) : null);

    let body: { html: string | null; text: string | null } = { html: row.html, text: row.text };
    if (row.bodyEnc) body = JSON.parse(decryptSecret(row.bodyEnc)) as typeof body;
    if (row.signatureHtml) {
      body = { html: signMail(body.html ?? "", row.signatureHtml), text: isCompleteMail(body.html) ? htmlToText(signMail(body.html ?? "", row.signatureHtml)) : `${body.text ?? ""}\n\n-- \n${htmlToText(row.signatureHtml)}` };
    }
    const files = row.attachmentIds.length ? await this.prisma.attachment.findMany({ where: { id: { in: row.attachmentIds } } }) : [];
    const tenant = row.tenantId ? await this.prisma.tenant.findUnique({ where: { id: row.tenantId }, select: { name: true, branding: true } }) : null;
    const framed = frameMail(row, body, brandOf(tenant));
    const inline = await this.inlineImages(row.tenantId, framed && /^\s*<html/i.test(framed) ? `<!doctype html>${framed}` : framed);
    const attachments = [
      ...files.map((f) => ({ filename: f.name, content: Buffer.from(f.data), contentType: f.mime })),
      ...inline.files, ...artAttachments(inline.html),
    ];

    const chainOf = await this.chainHeaders(row);
    const copy = row.sentById && row.tenantId && CLIENT_KINDS.includes(row.kind) && r.actor && (await this.prisma.mailUserSettings.findUnique({ where: { userId: row.sentById } }))?.copyToMe ? row.replyTo ?? r.actor.email : null;
    const bcc = copy && ![...row.to, ...row.cc, ...row.bcc].includes(copy.toLowerCase()) ? [...row.bcc, copy] : row.bcc;

    let lastError = "";
    let lastFailure: SmtpFailure = "transient";
    let limitedUntil = null as Date | null;
    let lastCfg = null as SmtpConfig | null;
    let reply = null as string | null;
    let sent = null as EmailLog | null;
    for (const cfg of chain) {
      const limited = await this.providerLimitHit(cfg);
      if (limited) { limitedUntil = !limitedUntil || limited < limitedUntil ? limited : limitedUntil; lastError = `${cfg.name}: the provider's sending limit is reached`; continue; }
      try {
        // The same id on every attempt: should a server have taken the message in spite of an error, mail programs show it once.
        const ownId = `<${row.id}@${cfg.fromEmail.split("@")[1]}>`;
        const info = await (await this.transport(cfg)).sendMail({
          messageId: ownId, ...(chainOf ? { inReplyTo: chainOf.inReplyTo, references: chainOf.references } : {}),
          from: { name: cfg.fromName, address: cfg.fromEmail }, replyTo: row.replyTo || cfg.replyTo || undefined,
          to: row.to, cc: row.cc.length ? row.cc : undefined, bcc: bcc.length ? bcc : undefined, subject: row.subject,
          text: body.text ?? undefined, html: inline.html ?? undefined, attachments,
          headers: { "X-SampBidX-Message": row.id },
        });
        if (cfg.id === ENV_CONFIG_ID) this.noteServer("CONNECTED", null);
        else if (cfg.status !== "CONNECTED") await this.prisma.smtpConfig.update({ where: { id: cfg.id }, data: { status: "CONNECTED", lastError: null } });
        const log = await this.prisma.emailLog.update({ where: { id: row.id }, data: {
          status: "SENT", sentAt: new Date(), messageId: realMessageId(info.messageId, cfg.host, String(info.response ?? "")), inReplyTo: chainOf?.inReplyTo ?? null, references: chainOf?.references ?? [], smtpResponse: String(info.response ?? "").slice(0, 300), error: null, lockedUntil: null, nextAttemptAt: null,
          configId: cfg.id === ENV_CONFIG_ID ? null : cfg.id, configScope: cfg.id === ENV_CONFIG_ID ? "ENV" : cfg.scope, provider: cfg.provider, fromName: cfg.fromName, fromEmail: cfg.fromEmail,
          bodyEnc: null,
          events: [...((row.events as unknown[]) ?? []), { type: "accepted", at: new Date().toISOString(), detail: String(info.response ?? "").slice(0, 200), source: "smtp" }] as object,
        } });
        sent = log;
        break;
      } catch (e) {
        lastError = friendly(e);
        lastFailure = classifySmtpError(e as never);
        lastCfg = cfg;
        reply = serverReply(e);
        if (cfg.id === ENV_CONFIG_ID && lastFailure !== "permanent") this.noteServer(lastFailure === "auth" ? "AUTH_FAILED" : "ERROR", lastError);
        // A refused recipient or message says nothing about the connection itself, so its state is left alone.
        if (cfg.id !== ENV_CONFIG_ID && lastFailure !== "permanent") {
          const status = lastFailure === "auth" ? "AUTH_FAILED" : lastFailure === "transient" ? "ERROR" : cfg.status;
          await this.prisma.smtpConfig.update({ where: { id: cfg.id }, data: { status, lastError } }).catch(() => undefined);
          await this.alertConfigFailure(cfg, lastError);
        }
        // The server refused this message itself (bad recipient, content): another server would refuse it too.
        if (lastFailure === "permanent") break;
      }
    }
    if (sent) return { ok: true, log: await this.afterSent(sent) };
    // Record which connection refused it, so history and analytics can show it.
    const via: Prisma.EmailLogUpdateInput = lastCfg ? { ...(lastCfg.id === ENV_CONFIG_ID ? { configScope: "ENV" } : { configId: lastCfg.id, configScope: lastCfg.scope }), provider: lastCfg.provider, fromName: lastCfg.fromName, fromEmail: lastCfg.fromEmail, smtpResponse: reply } : {};
    if (lastFailure === "permanent") return fail(lastError, null, via);
    if (limitedUntil && lastError.includes("sending limit")) return fail(`${lastError}. It goes out automatically when the limit allows.`, limitedUntil, { attempts: { decrement: 1 } });
    return fail(lastError, this.retryAt(row.attempts), row.kind === "ACCOUNT" ? via : reply ? { smtpResponse: reply } : {});
  }

  private retryAt(attemptsSoFar: number) {
    if (attemptsSoFar >= MAX_SEND_ATTEMPTS) return null;
    const m = RETRY_BACKOFF_MINUTES[Math.max(0, attemptsSoFar - 1)] ?? RETRY_BACKOFF_MINUTES[RETRY_BACKOFF_MINUTES.length - 1];
    return new Date(Date.now() + m * 60_000);
  }

  private async finish(row: EmailLog, error: string, retryAt: Date | null, extra: Prisma.EmailLogUpdateInput): Promise<SendResult> {
    const final = !retryAt;
    const log = await this.prisma.emailLog.update({ where: { id: row.id }, data: {
      status: final ? "FAILED" : "RETRYING", error: final ? error : `${error}`, nextAttemptAt: retryAt, lockedUntil: null, ...(final && SECRET_BODIES(row.templateKey) ? { bodyEnc: null } : {}),
      events: [...((row.events as unknown[]) ?? []), { type: final ? "failed" : "deferred", at: new Date().toISOString(), detail: error.slice(0, 200), source: "smtp" }] as object, ...extra,
    } });
    this.log.warn(`E-mail ${row.id} (${row.templateKey ?? row.kind}) ${final ? "failed" : "is waiting to be sent again"}: ${error}`);
    if (final && row.sentById && row.tenantId && row.kind !== "ACCOUNT") await (await this.notifier())?.send([row.sentById], { category: "smtp_failure", type: "smtp.failure", params: { error }, tenantId: row.tenantId }).catch(() => undefined);
    return { ok: false, error: final ? error : `${error}. SampBidX will retry automatically.`, log, queued: !final };
  }

  /** Resolved lazily: the notification service itself sends e-mail through this service. */
  private async notifier() {
    try {
      const { NotifyService } = await import("../notifications/notify.service");
      return this.moduleRef.get(NotifyService, { strict: false });
    } catch { return undefined; }
  }

  private lastAlert = new Map<string, number>();
  private async alertConfigFailure(cfg: SmtpConfig, error: string) {
    if (!cfg.tenantId) return;
    const key = `${cfg.id}:${cfg.status}`;
    if (Date.now() - (this.lastAlert.get(key) ?? 0) < 30 * 60_000) return;
    this.lastAlert.set(key, Date.now());
    const n = await this.notifier();
    if (!n) return;
    const to = cfg.scope === "USER" && cfg.ownerUserId ? [cfg.ownerUserId] : await n.superAdmins(cfg.tenantId);
    await n.send(to, { category: "smtp_failure", type: "smtp.failure", params: { error: `${cfg.name}: ${error}` }, link: cfg.scope === "USER" ? undefined : "/email/connections", tenantId: cfg.tenantId }).catch(() => undefined);
  }

  /** Images pasted into the editor point at /api/files/<id>; e-mail clients need them embedded (cid). */
  private async inlineImages(tenantId: string | null, html: string | null) {
    if (!html) return { html, files: [] as MailAttachment[] };
    const ids = [...new Set([...html.matchAll(/src="(?:[^"]*?)\/api\/files\/([0-9a-f-]{36})"/g)].map((m) => m[1]))];
    // Small logos and signature pictures travel inside the message too, so that they show without "download pictures".
    const logos = [...new Set([...html.matchAll(/src="(?:[^"]*?)\/api\/public\/assets\/([0-9a-f-]{36})"/g)].map((m) => m[1]))];
    if (!ids.length && !logos.length) return { html, files: [] };
    const rows = await this.prisma.attachment.findMany({ where: { tenantId, mime: { startsWith: "image/" }, OR: [{ id: { in: ids }, scope: "email" }, { id: { in: logos }, scope: "asset", size: { lte: 150_000 } }] } });
    let out = html;
    const files: MailAttachment[] = [];
    for (const r of rows) {
      const cid = `${r.id}@sampbidx`;
      out = out.replace(new RegExp(`src="[^"]*?/api/(?:files|public/assets)/${r.id}"`, "g"), `src="cid:${cid}"`);
      files.push({ filename: r.name, content: Buffer.from(r.data), contentType: r.mime, cid });
    }
    return { html: out, files };
  }

  /** Background queue: scheduled messages that are due, retries whose wait is over, and sends that were interrupted. */
  async processDue(limit = 50) {
    if (this.busy) return 0;
    this.busy = true;
    try {
      const now = new Date();
      // A process that stopped in the middle of sending leaves the row locked; after the lock expires it is retried.
      await this.prisma.emailLog.updateMany({ where: { status: "SENDING", lockedUntil: { lt: now } }, data: { status: "RETRYING", nextAttemptAt: now, error: "Sending was interrupted; retrying" } });
      const due = await this.prisma.emailLog.findMany({
        where: { OR: [{ status: { in: ["QUEUED", "RETRYING"] }, nextAttemptAt: { lte: now } }, { status: "SCHEDULED", scheduledAt: { lte: now } }] },
        // "ACCOUNT" sorts first, so sign-in codes and reset links never wait behind bulk mail.
        orderBy: [{ kind: "asc" }, { createdAt: "asc" }], take: limit, select: { id: true },
      });
      for (const d of due) await this.deliver(d.id).catch((e) => this.log.warn(`deliver ${d.id}: ${String(e)}`));
      return due.length;
    } finally { this.busy = false; }
  }
}
