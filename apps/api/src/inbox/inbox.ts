import { closedTenantIds } from "../common/organisation";
import { backgroundJobs } from "../common/jobs";
import { BadRequestException, Body, Controller, Get, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Param, Post, Put, Query } from "@nestjs/common";
import { ImapFlow } from "imapflow";
import { simpleParser, type AddressObject } from "mailparser";
import { findBidRefs, stripQuotedReply } from "@sampbidx/core";
import type { MailboxConfig } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature, SuperOnly } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { bidWhere } from "../common/scope";
import { parse, z } from "../common/zod";
import { decryptSecret, encryptSecret } from "../common/crypto";
import { friendly } from "../smtp/smtp.service";
import { OAUTH, OAuthService, type OAuthProvider } from "../smtp/oauth";
import { FollowUpsService } from "../followups/followups.service";
import { NotifyService } from "../notifications/notify.service";
import { WorkflowService } from "../workflows/workflows";
import { MailEventsService } from "../smtp/events";

/** A message as read from the mailbox, before matching. */
export interface IncomingMessage { messageId: string; inReplyTo?: string | null; references?: string[]; fromEmail: string; fromName?: string | null; subject: string; text: string; receivedAt: Date; autoReply?: boolean }

const norm = (id?: string | null) => (id ?? "").trim().replace(/^<|>$/g, "").toLowerCase();

/**
 * Reads the organisation's mailbox over IMAP (TLS only) and turns client replies into bid replies.
 * A reply is matched to a bid when it answers a quotation e-mail SampBidX sent (In-Reply-To / References),
 * or when its subject names a bid reference. In both cases the sender must be someone the quotation went to
 * or a contact of the bid's client; anything else waits in the inbox queue for a person to assign or ignore.
 */
@Injectable()
export class InboxService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Inbox");
  private timer?: NodeJS.Timeout;
  private running = new Set<string>();
  constructor(private prisma: PrismaService, private oauth: OAuthService, private followups: FollowUpsService, private notify: NotifyService, private workflows: WorkflowService, private audit: AuditService, private mailEvents: MailEventsService) {}

  onModuleInit() { if (!backgroundJobs()) return; this.timer = setInterval(() => this.tick().catch((e) => this.log.warn(String(e))), 60_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  private async tick() {
    const due = await this.prisma.mailboxConfig.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma, "mail_inbox") }, enabled: true, status: "CONNECTED" } });
    for (const c of due) if (!c.lastPolledAt || Date.now() - c.lastPolledAt.getTime() >= c.pollMinutes * 60_000) await this.poll(c.tenantId).catch((e) => this.log.warn(`${c.tenantId}: ${String(e)}`));
  }

  private async client(cfg: MailboxConfig) {
    let auth: { user: string; pass?: string; accessToken?: string };
    if (cfg.authType === "OAUTH2") {
      const smtp = await this.prisma.smtpConfig.findFirst({ where: { tenantId: cfg.tenantId, scope: "ORG" }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
      if (!smtp || smtp.authType !== "OAUTH2") throw new Error("Sign in with Google or Microsoft in the e-mail settings first");
      auth = { user: smtp.oauthAccount as string, accessToken: await this.oauth.accessToken(smtp) };
    } else {
      if (!cfg.passwordEnc) throw new Error("Enter the mailbox password");
      auth = { user: cfg.username, pass: decryptSecret(cfg.passwordEnc) };
    }
    return new ImapFlow({ host: cfg.host, port: cfg.port, secure: true, auth, logger: false, tls: { rejectUnauthorized: true, minVersion: "TLSv1.2", servername: cfg.host }, connectionTimeout: 20_000, greetingTimeout: 20_000, socketTimeout: 60_000 });
  }

  async verify(tenantId: string) {
    const cfg = await this.prisma.mailboxConfig.findUnique({ where: { tenantId } });
    if (!cfg) throw new NotFoundException("Save the mailbox settings first");
    let ok = true, error: string | undefined;
    try {
      const c = await this.client(cfg);
      await c.connect();
      const box = await c.mailboxOpen(cfg.folder, { readOnly: true });
      if (cfg.uidValidity !== String(box.uidValidity)) await this.prisma.mailboxConfig.update({ where: { tenantId }, data: { uidValidity: String(box.uidValidity), lastUid: Math.max(0, Number(box.uidNext) - 1) } });
      await c.logout();
    } catch (e) { ok = false; error = friendly(e); }
    await this.prisma.mailboxConfig.update({ where: { tenantId }, data: { status: ok ? "CONNECTED" : "ERROR", lastError: error ?? null, lastTestedAt: new Date() } });
    return { ok, error };
  }

  /** Reads new messages since the last run. Only messages that arrived after the mailbox was connected are read. */
  async poll(tenantId: string) {
    if (this.running.has(tenantId)) return { read: 0, matched: 0, unmatched: 0, ignored: 0, busy: true };
    this.running.add(tenantId);
    try {
      const cfg = await this.prisma.mailboxConfig.findUnique({ where: { tenantId } });
      if (!cfg || !cfg.enabled) throw new BadRequestException("The mailbox is not connected");
      const c = await this.client(cfg);
      const messages: IncomingMessage[] = [];
      let lastUid = cfg.lastUid;
      try {
        await c.connect();
        const box = await c.mailboxOpen(cfg.folder, { readOnly: true });
        if (cfg.uidValidity && cfg.uidValidity !== String(box.uidValidity)) lastUid = 0;
        for await (const m of c.fetch(`${lastUid + 1}:*`, { uid: true, source: true, internalDate: true }, { uid: true })) {
          if (m.uid <= lastUid) continue;
          lastUid = Math.max(lastUid, m.uid);
          const received = m.internalDate ? new Date(m.internalDate) : new Date();
          if (received < cfg.since || !m.source) continue;
          if (messages.length >= 200) break;
          const p = await simpleParser(m.source);
          const from = (p.from as AddressObject | undefined)?.value?.[0];
          if (!from?.address) continue;
          const auto = String(p.headers.get("auto-submitted") ?? "no").toLowerCase() !== "no" || /bulk|junk|list/i.test(String(p.headers.get("precedence") ?? "")) || p.headers.has("x-autoreply");
          messages.push({
            messageId: p.messageId ?? `uid-${box.uidValidity}-${m.uid}`, inReplyTo: p.inReplyTo ?? null, references: Array.isArray(p.references) ? p.references : p.references ? [p.references] : [],
            fromEmail: from.address.toLowerCase(), fromName: from.name || null, subject: p.subject ?? "(no subject)", text: (p.text ?? "").slice(0, 50_000), receivedAt: received, autoReply: auto,
          });
        }
        await this.prisma.mailboxConfig.update({ where: { tenantId }, data: { uidValidity: String(box.uidValidity) } });
      } finally { await c.logout().catch(() => undefined); }
      const r = await this.ingest(tenantId, messages);
      await this.prisma.mailboxConfig.update({ where: { tenantId }, data: { lastUid, lastPolledAt: new Date(), status: "CONNECTED", lastError: null } });
      return r;
    } catch (e) {
      const error = e instanceof BadRequestException ? e.message : friendly(e);
      await this.prisma.mailboxConfig.update({ where: { tenantId }, data: { status: "ERROR", lastError: error, lastPolledAt: new Date() } }).catch(() => undefined);
      throw new BadRequestException(error);
    } finally { this.running.delete(tenantId); }
  }

  /** Stores and matches messages. Safe to run twice: a message id is only ever stored once per organisation. */
  async ingest(tenantId: string, messages: IncomingMessage[]) {
    const counts = { read: messages.length, matched: 0, unmatched: 0, ignored: 0 };
    const smtp = await this.prisma.smtpConfig.findFirst({ where: { tenantId, scope: "ORG" }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], select: { fromEmail: true, oauthAccount: true } });
    const own = new Set([smtp?.fromEmail, smtp?.oauthAccount].filter(Boolean).map((x) => String(x).toLowerCase()));
    for (const m of messages) {
      const messageId = norm(m.messageId);
      if (!messageId || (await this.prisma.inboundEmail.findUnique({ where: { tenantId_messageId: { tenantId, messageId } } }))) continue;
      const base = { tenantId, messageId, inReplyTo: m.inReplyTo ? norm(m.inReplyTo) : null, fromEmail: m.fromEmail.toLowerCase(), fromName: m.fromName ?? null, subject: m.subject.slice(0, 500), text: stripQuotedReply(m.text).slice(0, 20_000), receivedAt: m.receivedAt };
      // A bounce (delivery status notification) for an e-mail SampBidX sent: record it on that e-mail.
      if (await this.mailEvents.fromBounceMail(tenantId, m)) {
        await this.prisma.inboundEmail.create({ data: { ...base, status: "IGNORED", note: "Bounce message: the original e-mail is now marked as bounced" } });
        counts.ignored++; continue;
      }
      if (own.has(base.fromEmail) || m.autoReply) {
        await this.prisma.inboundEmail.create({ data: { ...base, status: "IGNORED", note: m.autoReply ? "Automatic reply" : "Sent from this organisation's own address" } });
        counts.ignored++; continue;
      }
      const match = await this.match(tenantId, m, base.fromEmail);
      if (!match.bidId) {
        await this.prisma.inboundEmail.create({ data: { ...base, status: "UNMATCHED", note: match.note } });
        counts.unmatched++; continue;
      }
      const row = await this.prisma.inboundEmail.create({ data: { ...base, status: "MATCHED", matchedBy: match.by, bidId: match.bidId } });
      await this.attach(row.id, match.bidId, null);
      counts.matched++;
    }
    if (counts.unmatched) await this.notify.send(await this.notify.superAdmins(tenantId), { category: "bid_status", type: "inbox.unmatched", params: { count: counts.unmatched }, link: "/settings/inbox", tenantId });
    return counts;
  }

  private async match(tenantId: string, m: IncomingMessage, from: string): Promise<{ bidId?: string; by?: string; note?: string }> {
    const ids = [m.inReplyTo, ...(m.references ?? [])].map(norm).filter(Boolean);
    let bidId: string | undefined, by: string | undefined;
    if (ids.length) {
      const logs = await this.prisma.emailLog.findMany({ where: { tenantId, bidId: { not: null }, status: "SENT", messageId: { not: null } }, select: { messageId: true, bidId: true, to: true, cc: true }, orderBy: { createdAt: "desc" }, take: 5000 });
      const hit = logs.find((l) => ids.includes(norm(l.messageId)));
      if (hit) { bidId = hit.bidId as string; by = norm(m.inReplyTo) === norm(hit.messageId) ? "IN_REPLY_TO" : "REFERENCE"; }
    }
    if (!bidId) {
      const refs = findBidRefs(m.subject);
      if (refs.length === 1) {
        const b = await this.prisma.bid.findFirst({ where: { tenantId, ref: refs[0] }, select: { id: true } });
        if (b) { bidId = b.id; by = "SUBJECT"; }
      } else if (refs.length > 1) return { note: "The subject names more than one bid" };
    }
    if (!bidId) return { note: "No quotation e-mail or bid reference matched" };
    const bid = await this.prisma.bid.findUnique({ where: { id: bidId }, select: { clientId: true } });
    const sentTo = await this.prisma.emailLog.findFirst({ where: { tenantId, bidId, OR: [{ to: { has: from } }, { cc: { has: from } }] }, select: { id: true } });
    const contact = bid ? await this.prisma.contact.findFirst({ where: { companyId: bid.clientId, email: { equals: from, mode: "insensitive" } }, select: { id: true } }) : null;
    if (!sentTo && !contact) return { note: `Looks like a reply about a bid, but ${from} is not a contact of the client and did not receive the quotation` };
    return { bidId, by };
  }

  /** Records the message as a client reply on the bid (classification, follow-ups, opt-outs, owner notified). */
  async attach(inboundId: string, bidId: string, u: AuthUser | null) {
    const row = await this.prisma.inboundEmail.findUniqueOrThrow({ where: { id: inboundId } });
    const bid = await this.prisma.bid.findUniqueOrThrow({ where: { id: bidId } });
    const r = await this.followups.applyReply(bid, { text: `${row.text}\n\n(Received by e-mail from ${row.fromName ? `${row.fromName} <${row.fromEmail}>` : row.fromEmail}: "${row.subject}")`, fromEmail: row.fromEmail, source: "EMAIL" }, { byId: u?.id ?? bid.ownerId, actor: u });
    await this.prisma.inboundEmail.update({ where: { id: inboundId }, data: { status: "MATCHED", bidId, remarkId: r.remark.id, ...(u ? { matchedBy: "MANUAL", note: null } : {}) } });
    await this.workflows.emit(bid.tenantId, "client.replied", { bidId, classification: r.classification.label });
    return r;
  }
}

const configSchema = z.object({
  enabled: z.boolean().default(true),
  authType: z.enum(["PASSWORD", "OAUTH2"]),
  host: z.string().trim().max(255).regex(/^[a-zA-Z0-9.-]*$/, "Enter a host name such as imap.example.com").optional().nullable(),
  port: z.number().int().min(1).max(65535).default(993),
  username: z.string().trim().max(254).optional().nullable(),
  password: z.string().max(512).optional().nullable(),
  folder: z.string().trim().min(1).max(200).default("INBOX"),
  pollMinutes: z.number().int().min(1).max(120).default(5),
});

function present(c: MailboxConfig | null) {
  if (!c) return null;
  const { passwordEnc, ...rest } = c;
  return { ...rest, hasPassword: !!passwordEnc };
}

/** Overview > Messages > Inbox replies. Super Admins connect the mailbox and work the unmatched queue. */
@SuperOnly()
@RequireFeature("smtp", "full")
@Controller("inbox")
export class InboxController {
  constructor(private prisma: PrismaService, private inbox: InboxService, private audit: AuditService) {}

  @Get()
  async get(@CurrentUser() u: AuthUser) {
    const tenantId = u.tenantId as string;
    const [cfg, smtp, counts] = await Promise.all([
      this.prisma.mailboxConfig.findUnique({ where: { tenantId } }),
      this.prisma.smtpConfig.findFirst({ where: { tenantId, scope: "ORG" }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }], select: { authType: true, oauthProvider: true, oauthAccount: true, fromEmail: true } }),
      this.prisma.inboundEmail.groupBy({ by: ["status"], where: { tenantId }, _count: true }),
    ]);
    const prov = smtp?.authType === "OAUTH2" && smtp.oauthProvider ? OAUTH[smtp.oauthProvider as OAuthProvider] : null;
    return { config: present(cfg), oauth: prov && smtp?.oauthAccount ? { provider: smtp.oauthProvider, name: prov.name, account: smtp.oauthAccount, imap: prov.imap } : null, counts: Object.fromEntries(counts.map((c) => [c.status, c._count])) };
  }

  @Put()
  async save(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(configSchema, body);
    const tenantId = u.tenantId as string;
    const existing = await this.prisma.mailboxConfig.findUnique({ where: { tenantId } });
    let host = b.host?.toLowerCase() ?? "", port = b.port, username = b.username ?? "";
    if (b.authType === "OAUTH2") {
      const smtp = await this.prisma.smtpConfig.findFirst({ where: { tenantId, scope: "ORG" }, orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }] });
      if (!smtp || smtp.authType !== "OAUTH2" || !smtp.oauthAccount) throw new BadRequestException("Sign in with Google or Microsoft in the e-mail settings first");
      const p = OAUTH[smtp.oauthProvider as OAuthProvider];
      host = p.imap.host; port = p.imap.port; username = smtp.oauthAccount;
    } else {
      if (host.length < 3) throw new BadRequestException({ message: "Enter the IMAP host", fields: [{ path: "host", message: "Required" }] });
      if (!username) throw new BadRequestException({ message: "Enter the mailbox username", fields: [{ path: "username", message: "Required" }] });
      if (!b.password && !existing?.passwordEnc) throw new BadRequestException({ message: "Enter the mailbox password", fields: [{ path: "password", message: "Required" }] });
    }
    const changedBox = !existing || existing.host !== host || existing.username !== username || existing.folder !== b.folder;
    const data = {
      enabled: b.enabled, authType: b.authType, host, port, username, folder: b.folder, pollMinutes: b.pollMinutes,
      passwordEnc: b.authType === "OAUTH2" ? null : b.password ? encryptSecret(b.password) : existing?.passwordEnc ?? null,
      status: "NOT_TESTED", lastError: null, updatedById: u.id,
      ...(changedBox ? { since: new Date(), uidValidity: null, lastUid: 0 } : {}),
    };
    const saved = await this.prisma.mailboxConfig.upsert({ where: { tenantId }, create: { tenantId, ...data }, update: data });
    await this.audit.log(u, existing ? "inbox.updated" : "inbox.created", { entityType: "MailboxConfig", entityId: tenantId, details: { host, authType: b.authType, folder: b.folder, passwordChanged: !!b.password } });
    return present(saved);
  }

  @Post("test")
  async test(@CurrentUser() u: AuthUser) {
    const r = await this.inbox.verify(u.tenantId as string);
    await this.audit.log(u, r.ok ? "inbox.test_passed" : "inbox.test_failed", { entityType: "MailboxConfig", entityId: u.tenantId as string, details: { error: r.error } });
    return r;
  }

  @Post("poll")
  async poll(@CurrentUser() u: AuthUser) {
    const r = await this.inbox.poll(u.tenantId as string);
    await this.audit.log(u, "inbox.polled", { entityType: "MailboxConfig", entityId: u.tenantId as string, details: r });
    return r;
  }

  @Post("disconnect")
  async disconnect(@CurrentUser() u: AuthUser) {
    const tenantId = u.tenantId as string;
    await this.prisma.mailboxConfig.update({ where: { tenantId }, data: { enabled: false, passwordEnc: null, status: "NOT_TESTED" } });
    await this.audit.log(u, "inbox.disconnected", { entityType: "MailboxConfig", entityId: tenantId });
    return { ok: true };
  }

  @Get("messages")
  async messages(@CurrentUser() u: AuthUser, @Query("status") status?: string) {
    const rows = await this.prisma.inboundEmail.findMany({ where: { tenantId: u.tenantId as string, ...(["MATCHED", "UNMATCHED", "IGNORED"].includes(status ?? "") ? { status } : {}) }, orderBy: { receivedAt: "desc" }, take: 200 });
    const bids = await this.prisma.bid.findMany({ where: { id: { in: rows.map((r) => r.bidId).filter(Boolean) as string[] } }, select: { id: true, ref: true, title: true } });
    const byId = new Map(bids.map((b) => [b.id, b]));
    return rows.map((r) => ({ ...r, bid: r.bidId ? byId.get(r.bidId) ?? null : null }));
  }

  @Post("messages/:id/assign")
  async assign(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ bidId: z.string().uuid("Choose a bid") }), body);
    const row = await this.prisma.inboundEmail.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!row) throw new NotFoundException("Message not found");
    if (row.status === "MATCHED") throw new BadRequestException("This message is already on a bid");
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: b.bidId }), select: { id: true } });
    if (!bid) throw new NotFoundException("Bid not found");
    const r = await this.inbox.attach(id, bid.id, u);
    return { ok: true, classification: r.classification };
  }

  @Post("messages/:id/ignore")
  async ignore(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const row = await this.prisma.inboundEmail.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!row) throw new NotFoundException("Message not found");
    if (row.status === "MATCHED") throw new BadRequestException("This message is already on a bid");
    await this.prisma.inboundEmail.update({ where: { id }, data: { status: "IGNORED", note: `Ignored by ${u.name ?? "an administrator"}` } });
    await this.audit.log(u, "inbox.message_ignored", { entityType: "InboundEmail", entityId: id });
    return { ok: true };
  }
}
