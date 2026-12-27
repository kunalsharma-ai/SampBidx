import { TermsEngine } from "../terms/engine.service";
import { mailButton, mailFacts, mailSmall, renderMailTemplate } from "@sampbidx/core";
import { closedTenantIds } from "../common/organisation";
import { backgroundJobs } from "../common/jobs";
import { BadRequestException, Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { createHash, randomBytes } from "crypto";
import { DesignService } from "../design/design.service";
import { MailDataService } from "../design/mail-data";
import { PrismaService } from "../common/prisma.service";
import { decryptSecret, encryptSecret } from "../common/crypto";
import { SmtpService } from "../smtp/smtp.service";

export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const newToken = () => `vp_${randomBytes(32).toString("base64url")}`;
export const portalUrl = (token: string) => `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/v/${token}`;

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

/** Vendor e-mails and automatic reminders. Every vendor gets an individual e-mail; no vendor sees another. */
@Injectable()
export class ProcurementService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Procurement");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private smtp: SmtpService, private design: DesignService, private data: MailDataService, private terms: TermsEngine) {}

  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => this.autoRemind().catch((e) => this.log.warn(String(e))), 60 * 60_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  linkFor(invite: { tokenEnc: string }) { return portalUrl(decryptSecret(invite.tokenEnc)); }
  mintToken() { const token = newToken(); return { token, tokenHash: hashToken(token), tokenEnc: encryptSecret(token) }; }

  async smtpReady(tenantId: string) {
    return (await this.smtp.orgChain(tenantId)).some((c) => c.status === "CONNECTED" || c.status === "ERROR");
  }

  /** Sends the invitation or a reminder. Returns false when SMTP is not connected (the link can still be shared manually). */
  async email(tenantId: string, userId: string, inviteId: string, kind: "invite" | "reminder" | "po", queue = false, automatic = false) {
    if (!(await this.smtpReady(tenantId))) return false;
    const inv = await this.prisma.vendorInvite.findUniqueOrThrow({ where: { id: inviteId }, include: { vendorRfq: true } });
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    const org = (t.branding as { displayName?: string }).displayName || t.name;
    const url = this.linkFor(inv);
    const due = (inv.dueAt ?? inv.vendorRfq.deadline).toUTCString();
    let subject = kind === "invite" ? `Request for quotation ${inv.vendorRfq.ref}: ${inv.vendorRfq.title}` : kind === "reminder" ? `Reminder: quotation ${inv.vendorRfq.ref} due ${due}` : `Purchase order from ${org} (${inv.vendorRfq.ref})`;
    const intro = kind === "invite" ? `${org} invites you to quote for the project below.` : kind === "reminder" ? `This is a reminder that your quotation for ${inv.vendorRfq.ref} is due on ${due}.` : `${org} has issued a purchase order to you. Please review and accept it in the vendor portal.`;
    let text = `Hello${inv.contactName ? ` ${inv.contactName}` : ""},\n\n${intro}\n\nProject: ${inv.vendorRfq.title}\nResponse deadline: ${due}\n\nOpen your secure vendor portal (no account needed):\n${url}\n\nThis link is personal to your company. Please do not forward it.\n\n${org}`;
    let html = `<p>Hello${inv.contactName ? ` ${esc(inv.contactName)}` : ""},</p><p>${esc(intro)}</p>${mailFacts([["Reference", esc(inv.vendorRfq.ref)], ["Project", esc(inv.vendorRfq.title)], ["Response deadline", esc(due)]])}${mailButton(esc(url), kind === "po" ? "Review the purchase order" : "Open the vendor portal")}${mailSmall("No account needed. This link is personal to your company. Please do not forward it.")}`;
    // The organisation may have chosen a designed template for requests and reminders. It is used only when every value is known and the link is in it.
    const chosen = kind === "po" ? null : await this.design.defaultFor(tenantId, kind === "invite" ? "VENDOR_RFQ" : "VENDOR_COSTING_REMINDER");
    if (chosen) {
      const m = renderMailTemplate(chosen.subject, chosen.html, { ...(await this.data.organisation(tenantId)), ...(await this.data.sender(userId)), ...(await this.data.invite(tenantId, inviteId, url)) });
      if (!m.unknown.length && !m.missing.length && m.html.includes(esc(url))) { subject = m.subject; html = m.html; text = m.text.includes(url) ? m.text : `${m.text}\n\n${url}`; }
    }
    // Vendor terms only: the engine reads nothing of the client for them. A reminder does not repeat them.
    const terms = kind === "reminder" ? null : await this.terms.vendorDocument(userId, tenantId, inviteId, kind === "po" ? "PO" : "RFQ");
    const r = await this.smtp.send(tenantId, userId, { to: [inv.email], subject, text, html }, { attachmentIds: terms ? [terms.file.id] : [], kind: kind === "po" ? "VENDOR_PO" : kind === "invite" ? "VENDOR_RFQ" : "VENDOR_REMINDER", templateId: chosen?.id ?? null, automatic }, queue ? { deliver: "queue" } : {});
    if (r.ok) await this.prisma.vendorInvite.update({ where: { id: inviteId }, data: kind === "reminder" ? { lastReminderAt: new Date() } : kind === "invite" ? { emailedAt: new Date() } : {} });
    return r.ok;
  }

  /** Hourly: reminds vendors who have not answered when the deadline is within 24 hours. */
  async autoRemind() {
    const soon = new Date(Date.now() + 24 * 3_600_000);
    const invites = await this.prisma.vendorInvite.findMany({
      where: { tenantId: { notIn: await closedTenantIds(this.prisma, "procurement") }, status: { in: ["INVITED", "VIEWED"] }, channel: "EMAIL", vendorRfq: { status: "SENT", archivedAt: null, deadline: { gt: new Date(), lt: soon } }, OR: [{ lastReminderAt: null }, { lastReminderAt: { lt: new Date(Date.now() - 20 * 3_600_000) } }] },
      include: { vendorRfq: true },
    });
    const resting = new Set((await this.prisma.bid.findMany({ where: { id: { in: invites.map((i) => i.vendorRfq.bidId) }, archivedAt: { not: null } }, select: { id: true } })).map((b) => b.id));
    // Requests with their own reminder plan are looked after by quotes/quotes.service.ts
    for (const i of invites) if (!i.cancelledAt && !Object.keys((i.vendorRfq.reminders ?? {}) as object).length && !resting.has(i.vendorRfq.bidId)) await this.email(i.tenantId, i.vendorRfq.createdById, i.id, "reminder", false, true).catch(() => false);
  }

  assertOpen(rfq: { status: string; deadline: Date }) {
    if (rfq.status !== "SENT") throw new BadRequestException("This request is not open for quotations");
    if (rfq.deadline < new Date()) throw new BadRequestException("The response deadline has passed. Ask the buyer to extend it.");
  }
}
