import { Body, Controller, HttpCode, Injectable, Logger, NotFoundException, Param, Post } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { keyedHash } from "../common/crypto";
import { ServerToServer } from "../common/decorators";
import { rateLimit } from "../common/ratelimit";

export type DeliveryEventType = "delivered" | "bounced" | "soft_bounce" | "complaint" | "opened" | "clicked" | "failed";
export interface DeliveryEvent { messageId: string; type: DeliveryEventType; at: Date; detail?: string; recipient?: string }

const norm = (id?: string | null) => (id ?? "").trim().replace(/^<|>$/g, "").toLowerCase();

/**
 * Turns provider webhooks (SendGrid, Mailgun, Brevo, Amazon SES through SNS, or a generic JSON shape) into
 * delivery events. Unknown shapes produce no events: nothing is ever guessed.
 */
export function parseProviderEvents(body: unknown): { events: DeliveryEvent[]; snsConfirm?: string } {
  const out: DeliveryEvent[] = [];
  const at = (v: unknown) => { const n = typeof v === "number" ? (v < 1e12 ? v * 1000 : v) : Date.parse(String(v ?? "")); return Number.isFinite(n) && n > 0 ? new Date(n) : new Date(); };
  const map: Record<string, DeliveryEventType> = {
    delivered: "delivered", delivery: "delivered", bounce: "bounced", bounced: "bounced", hard_bounce: "bounced", blocked: "bounced", dropped: "failed", permanent_fail: "bounced", failed: "bounced",
    soft_bounce: "soft_bounce", deferred: "soft_bounce", temporary_fail: "soft_bounce", spamreport: "complaint", spam: "complaint", complaint: "complaint", complained: "complaint",
    open: "opened", opened: "opened", unique_opened: "opened", click: "clicked", clicked: "clicked",
  };
  const b = body as Record<string, unknown> | unknown[] | null;
  // Amazon SNS (SES notifications)
  if (b && !Array.isArray(b) && typeof b === "object" && typeof (b as { Type?: string }).Type === "string") {
    const sns = b as { Type: string; SubscribeURL?: string; Message?: string };
    if (sns.Type === "SubscriptionConfirmation" && sns.SubscribeURL) return { events: [], snsConfirm: sns.SubscribeURL };
    if (sns.Type === "Notification" && sns.Message) {
      try {
        const m = JSON.parse(sns.Message) as { notificationType?: string; eventType?: string; mail?: { messageId?: string; commonHeaders?: { messageId?: string }; headers?: { name: string; value: string }[] }; bounce?: { bounceType?: string; timestamp?: string; bouncedRecipients?: { emailAddress?: string; diagnosticCode?: string }[] }; delivery?: { timestamp?: string }; complaint?: { timestamp?: string }; open?: { timestamp?: string } };
        const kind = (m.notificationType ?? m.eventType ?? "").toLowerCase();
        const hdr = m.mail?.headers?.find((h) => h.name.toLowerCase() === "message-id")?.value ?? m.mail?.commonHeaders?.messageId;
        if (!hdr) return { events: [] };
        if (kind === "bounce") out.push({ messageId: norm(hdr), type: m.bounce?.bounceType === "Transient" ? "soft_bounce" : "bounced", at: at(m.bounce?.timestamp), detail: m.bounce?.bouncedRecipients?.[0]?.diagnosticCode, recipient: m.bounce?.bouncedRecipients?.[0]?.emailAddress });
        else if (kind === "delivery") out.push({ messageId: norm(hdr), type: "delivered", at: at(m.delivery?.timestamp) });
        else if (kind === "complaint") out.push({ messageId: norm(hdr), type: "complaint", at: at(m.complaint?.timestamp) });
        else if (kind === "open") out.push({ messageId: norm(hdr), type: "opened", at: at(m.open?.timestamp) });
      } catch { /* not JSON: ignore */ }
      return { events: out };
    }
  }
  // SendGrid: an array of events
  if (Array.isArray(b)) {
    for (const e of b as Record<string, unknown>[]) {
      const t = map[String(e.event ?? "").toLowerCase()];
      const id = norm((e["smtp-id"] as string) ?? (e.message_id as string) ?? (e.messageId as string));
      if (t && id) out.push({ messageId: id, type: t, at: at(e.timestamp), detail: (e.reason as string) ?? (e.response as string), recipient: e.email as string });
    }
    return { events: out };
  }
  if (b && typeof b === "object") {
    const o = b as Record<string, unknown>;
    // Mailgun
    const ed = o["event-data"] as { event?: string; severity?: string; timestamp?: number; recipient?: string; message?: { headers?: Record<string, string> }; "delivery-status"?: { description?: string; message?: string } } | undefined;
    if (ed) {
      let t = map[String(ed.event ?? "").toLowerCase()];
      if (ed.event === "failed") t = ed.severity === "temporary" ? "soft_bounce" : "bounced";
      const id = norm(ed.message?.headers?.["message-id"]);
      if (t && id) out.push({ messageId: id, type: t, at: at(ed.timestamp), detail: ed["delivery-status"]?.description || ed["delivery-status"]?.message, recipient: ed.recipient });
      return { events: out };
    }
    // Brevo and the generic shape { messageId, event, timestamp }
    const t = map[String(o.event ?? o.type ?? "").toLowerCase()];
    const id = norm((o["message-id"] as string) ?? (o.messageId as string) ?? (o.message_id as string));
    if (t && id) out.push({ messageId: id, type: t, at: at(o.ts_event ?? o.ts ?? o.date ?? o.timestamp), detail: (o.reason as string) ?? undefined, recipient: (o.email as string) ?? undefined });
  }
  return { events: out };
}

@Injectable()
export class MailEventsService {
  private log = new Logger("MailEvents");
  constructor(private prisma: PrismaService) {}

  /** Records events on the matching messages of one organisation. Hard bounces and complaints add the address to the suppression list. */
  async apply(tenantId: string | null, events: DeliveryEvent[], source: string) {
    let matched = 0;
    for (const e of events) {
      const candidates = await this.prisma.emailLog.findMany({ where: { tenantId, messageId: { in: [e.messageId, `<${e.messageId}>`] } }, take: 2 });
      const m = candidates[0] ?? (await this.prisma.emailLog.findFirst({ where: { tenantId, messageId: { contains: e.messageId, mode: "insensitive" } } }));
      if (!m) continue;
      matched++;
      const events = [...((m.events as unknown[]) ?? []), { type: e.type, at: e.at.toISOString(), detail: e.detail?.slice(0, 300), recipient: e.recipient, source }];
      const data: Record<string, unknown> = { events };
      if (e.type === "delivered") { data.deliveredAt = m.deliveredAt ?? e.at; if (m.status === "SENT") data.status = "DELIVERED"; }
      if (e.type === "bounced" || e.type === "failed") { data.bouncedAt = m.bouncedAt ?? e.at; data.status = "BOUNCED"; data.error = e.detail?.slice(0, 300) ?? "The recipient's server rejected the message"; }
      if (e.type === "opened" || e.type === "clicked") data.openedAt = m.openedAt ?? e.at;
      await this.prisma.emailLog.update({ where: { id: m.id }, data });
      if ((e.type === "bounced" || e.type === "complaint") && m.tenantId) {
        const addr = (e.recipient ?? (m.to.length === 1 ? m.to[0] : "")).toLowerCase();
        if (addr) await this.prisma.suppression.upsert({ where: { tenantId_email: { tenantId: m.tenantId, email: addr } }, create: { tenantId: m.tenantId, email: addr, reason: e.type === "complaint" ? "COMPLAINT" : "HARD_BOUNCE" }, update: {} }).catch(() => undefined);
      }
    }
    return matched;
  }

  /**
   * A bounce message (delivery status notification) that arrived in the organisation's mailbox. It quotes the
   * Message-ID of the e-mail that failed; that is the evidence used to mark it bounced.
   */
  async fromBounceMail(tenantId: string, m: { fromEmail: string; subject: string; text: string; receivedAt: Date }) {
    const looksLikeBounce = /mailer-daemon|postmaster|mail delivery (sub)?system/i.test(m.fromEmail) || /undeliver|delivery status notification|returned mail|failure notice|delivery (has )?failed|could not be delivered/i.test(m.subject);
    if (!looksLikeBounce) return false;
    const ids = [...new Set([...m.text.matchAll(/<([^<>\s@]+@[^<>\s]+)>/g)].map((x) => norm(x[1])))];
    if (!ids.length) return false;
    const temporary = /delay|will retry|temporar/i.test(`${m.subject} ${m.text.slice(0, 2000)}`);
    const diag = /(?:Diagnostic-Code|Status):\s*([^\n]+)/i.exec(m.text)?.[1]?.trim();
    const n = await this.apply(tenantId, ids.map((id) => ({ messageId: id, type: temporary ? "soft_bounce" : "bounced", at: m.receivedAt, detail: diag ?? m.subject })), "bounce-mail");
    return n > 0;
  }
}

/** Public endpoint for provider webhooks. The secret token in the address identifies the connection. */
@Controller("public/mail-events")
export class MailEventsController {
  private log = new Logger("MailEvents");
  constructor(private prisma: PrismaService, private events: MailEventsService) {}

  @ServerToServer()
  @Post(":token")
  @HttpCode(200)
  async receive(@Param("token") token: string, @Body() body: unknown) {
    rateLimit(`mail-events:${token.slice(0, 12)}`, 600, 60_000);
    const cfg = token.length >= 20 && token.length <= 100 ? await this.prisma.smtpConfig.findUnique({ where: { eventTokenHash: keyedHash(`mail-events:${token}`) } }) : null;
    if (!cfg) throw new NotFoundException();
    const parsed = parseProviderEvents(body);
    if (parsed.snsConfirm) {
      // Amazon SNS asks once to confirm the subscription. Only follow genuine SNS addresses.
      try {
        const u = new URL(parsed.snsConfirm);
        if (u.protocol === "https:" && /^sns\.[a-z0-9-]+\.amazonaws\.com$/.test(u.hostname)) await fetch(u, { signal: AbortSignal.timeout(10_000) });
      } catch (e) { this.log.warn(`SNS confirmation failed: ${String(e)}`); }
      return { ok: true, confirmed: true };
    }
    const matched = await this.events.apply(cfg.tenantId, parsed.events, cfg.provider.toLowerCase());
    return { ok: true, received: parsed.events.length, matched };
  }
}
