import { isClosed } from "../common/organisation";
import { HttpException, HttpStatus, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ModuleRef } from "@nestjs/core";
import nodemailer from "nodemailer";
import type { EmailLog, Prisma, SmtpConfig } from "@prisma/client";
import { MAX_SEND_ATTEMPTS, RETRY_BACKOFF_MINUTES, SMTP_PROVIDERS, classifySmtpError, htmlToText, type SmtpFailure } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { decryptSecret, encryptSecret } from "../common/crypto";
import { backgroundJobs } from "../common/jobs";
import { OAuthService } from "./oauth";
import { MailPolicyService, type MailActor } from "./policy";
import { sanitizeMailHtml } from "./sanitize";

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
  /** Account e-mails: body stored encrypted until delivered and never shown */
  secret?: boolean;
  /** Platform account e-mail (no organisation): send through the platform connection */
  platform?: boolean;
  idempotencyKey?: string | null; workspaceId?: string | null; copiedFromId?: string | null;
}
export type SendResult = { ok: true; log: EmailLog; queued?: false } | { ok: false; error: string; log: EmailLog; queued: boolean };

/** Messages that do not count against organisation quotas and are never blocked by a pause. */
const EXEMPT_KINDS = new Set(["ACCOUNT", "TEST"]);
/** Waiting states the worker picks up */
const DUE_STATES = ["QUEUED", "RETRYING", "SCHEDULED"];
const COUNTED = ["SENT", "DELIVERED", "BOUNCED", "SENDING"];
const ENV_CONFIG_ID = "env";

export function friendly(e: unknown): string {
  const err = e as { code?: string; responseCode?: number; message?: string; response?: string };
  const m = err?.message ?? String(e);
  if (err?.code === "EAUTH") return `Authentication failed: the server rejected the username or password (${m.slice(0, 160)})`;
  if (err?.code === "ETIMEDOUT" || err?.code === "ETIMEOUT") return "The server did not answer in time. Check host, port and firewall.";
  if (err?.code === "ECONNREFUSED" || /ECONNREFUSED/.test(m)) return "Connection refused. Check host and port.";
  if (err?.code === "EDNS" || err?.code === "ENOTFOUND") return "The host name could not be found.";
  if (/certificate|self[- ]signed|CERT_/i.test(m)) return `The server's TLS certificate is not valid: ${m.slice(0, 160)}`;
  return m.slice(0, 300);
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
    this.timer = setInterval(() => { void this.processDue().catch((e) => this.log.warn(String(e))); }, 15_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  // ------------------------------------------------------------------ connections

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

  async verify(cfg: SmtpConfig): Promise<{ ok: boolean; error?: string; failure?: SmtpFailure }> {
    try {
      await (await this.transport(cfg)).verify();
      return { ok: true };
    } catch (e) {
      return { ok: false, error: friendly(e), failure: classifySmtpError(e as never) };
    }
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
    if (!process.env.SYSTEM_SMTP_HOST || !process.env.SYSTEM_SMTP_FROM) return null;
    const port = Number(process.env.SYSTEM_SMTP_PORT ?? 587);
    const from = process.env.SYSTEM_SMTP_FROM;
    const m = /^(.*)<([^>]+)>\s*$/.exec(from);
    const now = new Date();
    return {
      id: ENV_CONFIG_ID, tenantId: null, scope: "PLATFORM", workspaceId: null, ownerUserId: null, name: "Server mail settings", isDefault: true, active: true, fallbackOrder: null,
      provider: "CUSTOM", host: process.env.SYSTEM_SMTP_HOST, port, encryption: port === 465 || process.env.SYSTEM_SMTP_SECURE === "true" ? "SSL" : "STARTTLS",
      authEnabled: !!process.env.SYSTEM_SMTP_USER, username: process.env.SYSTEM_SMTP_USER ?? null, passwordEnc: process.env.SYSTEM_SMTP_PASSWORD ? encryptSecret(process.env.SYSTEM_SMTP_PASSWORD) : null,
      fromName: m ? m[1].trim().replace(/^"|"$/g, "") || "SampBidX" : "SampBidX", fromEmail: m ? m[2].trim() : from, replyTo: null, defaultCc: [], defaultBcc: [], signatureHtml: null,
      providerDailyLimit: 0, providerPerMinute: 0, timeoutSec: 20, authType: "PASSWORD", oauthProvider: null, oauthClientId: null, oauthClientSecretEnc: null, oauthTenant: null,
      oauthRefreshTokenEnc: null, oauthAccount: null, oauthConnectedAt: null, eventTokenHash: null, eventTokenEnc: null, status: "CONNECTED", lastError: null, lastTestedAt: null,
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

  /** True when an account e-mail for this organisation (or the platform) has somewhere to go. */
  async canDeliverAccountMail(tenantId?: string | null) {
    if (tenantId) {
      const chain = (await this.orgChain(tenantId)).filter((c) => c.status === "CONNECTED");
      if (chain.length) return true;
      if (!(await this.policies.platform()).tenantPlatformFallback) return false;
    }
    return (await this.platformChain()).some((c) => c.id === ENV_CONFIG_ID || c.status === "CONNECTED");
  }

  /** Test e-mail through one particular connection (no fallback), recorded like any other message. */
  async testSend(cfg: SmtpConfig, to: string, by: { id: string; tenantId: string | null } | null) {
    const log = await this.prisma.emailLog.create({ data: {
      tenantId: cfg.tenantId, sentById: by?.id ?? null, to: [to], cc: [], bcc: [], subject: "SampBidX test email", kind: "TEST", attachmentIds: [], status: "SENDING", attempts: 1,
      text: `This is a test email from SampBidX sent through "${cfg.name}". Your SMTP settings work.`, configId: cfg.id, configScope: cfg.scope, provider: cfg.provider, fromName: cfg.fromName, fromEmail: cfg.fromEmail,
    } });
    try {
      const info = await (await this.transport(cfg)).sendMail({ from: { name: cfg.fromName, address: cfg.fromEmail }, replyTo: cfg.replyTo || undefined, to, subject: log.subject, text: log.text as string, headers: { "X-SampBidX-Message": log.id } });
      await this.prisma.emailLog.update({ where: { id: log.id }, data: { status: "SENT", sentAt: new Date(), messageId: info.messageId, smtpResponse: String(info.response ?? "").slice(0, 300), events: [{ type: "accepted", at: new Date().toISOString(), source: "smtp" }] } });
      await this.prisma.smtpConfig.update({ where: { id: cfg.id }, data: { status: "CONNECTED", lastError: null, lastTestedAt: new Date() } });
      return { ok: true as const };
    } catch (e) {
      const error = friendly(e);
      const failure = classifySmtpError(e as never);
      await this.prisma.emailLog.update({ where: { id: log.id }, data: { status: "FAILED", error, events: [{ type: "failed", at: new Date().toISOString(), detail: error.slice(0, 200), source: "smtp" }] } });
      await this.prisma.smtpConfig.update({ where: { id: cfg.id }, data: { status: failure === "auth" ? "AUTH_FAILED" : "ERROR", lastError: error, lastTestedAt: new Date() } });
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
      if (actor.workspaceId && eff.limits.perWorkspaceDaily > 0 && (await count({ workspaceId: actor.workspaceId, sentAt: { gte: dayStart(now) } })) >= eff.limits.perWorkspaceDaily) return { message: `This workspace can send at most ${eff.limits.perWorkspaceDaily} e-mails a day`, retryAt: tomorrow };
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
          signatureHtml: meta.signatureHtml ?? null, idempotencyKey: meta.idempotencyKey ?? null, copiedFromId: meta.copiedFromId ?? null, nextAttemptAt: status === "QUEUED" ? new Date() : null,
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
      body = { html: `${body.html ?? ""}<div class="sbx-signature" style="margin-top:18px">${row.signatureHtml}</div>`, text: `${body.text ?? ""}\n\n-- \n${htmlToText(row.signatureHtml)}` };
    }
    const files = row.attachmentIds.length ? await this.prisma.attachment.findMany({ where: { id: { in: row.attachmentIds } } }) : [];
    const inline = await this.inlineImages(row.tenantId, body.html);
    const attachments = [
      ...files.map((f) => ({ filename: f.name, content: Buffer.from(f.data), contentType: f.mime })),
      ...inline.files,
    ];

    let lastError = "";
    let lastFailure: SmtpFailure = "transient";
    let limitedUntil = null as Date | null;
    let lastCfg = null as SmtpConfig | null;
    for (const cfg of chain) {
      const limited = await this.providerLimitHit(cfg);
      if (limited) { limitedUntil = !limitedUntil || limited < limitedUntil ? limited : limitedUntil; lastError = `${cfg.name}: the provider's sending limit is reached`; continue; }
      try {
        const info = await (await this.transport(cfg)).sendMail({
          from: { name: cfg.fromName, address: cfg.fromEmail }, replyTo: row.replyTo || cfg.replyTo || undefined,
          to: row.to, cc: row.cc.length ? row.cc : undefined, bcc: row.bcc.length ? row.bcc : undefined, subject: row.subject,
          text: body.text ?? undefined, html: inline.html ?? undefined, attachments,
          headers: { "X-SampBidX-Message": row.id },
        });
        if (cfg.id !== ENV_CONFIG_ID && cfg.status !== "CONNECTED") await this.prisma.smtpConfig.update({ where: { id: cfg.id }, data: { status: "CONNECTED", lastError: null } });
        const log = await this.prisma.emailLog.update({ where: { id: row.id }, data: {
          status: "SENT", sentAt: new Date(), messageId: info.messageId, smtpResponse: String(info.response ?? "").slice(0, 300), error: null, lockedUntil: null, nextAttemptAt: null,
          configId: cfg.id === ENV_CONFIG_ID ? null : cfg.id, configScope: cfg.id === ENV_CONFIG_ID ? "ENV" : cfg.scope, provider: cfg.provider, fromName: cfg.fromName, fromEmail: cfg.fromEmail,
          bodyEnc: null,
          events: [...((row.events as unknown[]) ?? []), { type: "accepted", at: new Date().toISOString(), detail: String(info.response ?? "").slice(0, 200), source: "smtp" }] as object,
        } });
        return { ok: true, log };
      } catch (e) {
        lastError = friendly(e);
        lastFailure = classifySmtpError(e as never);
        lastCfg = cfg;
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
    // Record which connection refused it, so history and analytics can show it.
    const via: Prisma.EmailLogUpdateInput = lastCfg && lastCfg.id !== ENV_CONFIG_ID ? { configId: lastCfg.id, configScope: lastCfg.scope, provider: lastCfg.provider, fromName: lastCfg.fromName, fromEmail: lastCfg.fromEmail } : {};
    if (lastFailure === "permanent") return fail(lastError, null, via);
    if (limitedUntil && lastError.includes("sending limit")) return fail(`${lastError}. It goes out automatically when the limit allows.`, limitedUntil, { attempts: { decrement: 1 } });
    return fail(lastError, this.retryAt(row.attempts));
  }

  private retryAt(attemptsSoFar: number) {
    if (attemptsSoFar >= MAX_SEND_ATTEMPTS) return null;
    const m = RETRY_BACKOFF_MINUTES[Math.max(0, attemptsSoFar - 1)] ?? RETRY_BACKOFF_MINUTES[RETRY_BACKOFF_MINUTES.length - 1];
    return new Date(Date.now() + m * 60_000);
  }

  private async finish(row: EmailLog, error: string, retryAt: Date | null, extra: Prisma.EmailLogUpdateInput): Promise<SendResult> {
    const final = !retryAt;
    const log = await this.prisma.emailLog.update({ where: { id: row.id }, data: {
      status: final ? "FAILED" : "RETRYING", error: final ? error : `${error}`, nextAttemptAt: retryAt, lockedUntil: null, ...(final ? { bodyEnc: null } : {}),
      events: [...((row.events as unknown[]) ?? []), { type: final ? "failed" : "deferred", at: new Date().toISOString(), detail: error.slice(0, 200), source: "smtp" }] as object, ...extra,
    } });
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
    if (!ids.length) return { html, files: [] };
    const rows = await this.prisma.attachment.findMany({ where: { id: { in: ids }, tenantId, scope: "email", mime: { startsWith: "image/" } } });
    let out = html;
    const files: MailAttachment[] = [];
    for (const r of rows) {
      const cid = `${r.id}@sampbidx`;
      out = out.replace(new RegExp(`src="[^"]*?/api/files/${r.id}"`, "g"), `src="cid:${cid}"`);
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
