import { BadRequestException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import type { Prisma, VendorInvite, VendorQuote, VendorRfq } from "@prisma/client";
import { dueSteps, escapeHtml, mailButton, mailFacts, mailSmall, QUOTE_FILES, quoteForm, stepKey, submitProblem, type ReminderPlan } from "@sampbidx/core";
import { decryptSecret, encryptSecret, newToken } from "../common/crypto";
import { backgroundJobs } from "../common/jobs";
import { assertOrganisationOpen, closedTenantIds } from "../common/organisation";
import { PrismaService } from "../common/prisma.service";
import type { UploadInput } from "../files/files.service";
import { NotifyService } from "../notifications/notify.service";
import { hashToken, ProcurementService } from "../procurement/procurement.service";
import { looksRight } from "../site/enquiries";
import { SmtpService } from "../smtp/smtp.service";

export type PortalInvite = VendorInvite & { vendorRfq: VendorRfq };
type VendorCard = { name: string; code: string; country: string | null; city: string | null; website: string | null; vendorStatus: string; contacts: { name: string; email: string | null; phone: string | null; designation: string | null; isPrimary: boolean }[] };
export type QuoteEventKind = "LINK_CREATED" | "LINK_CLOSED" | "LINK_CHANGED" | "LINK_SHARED" | "LINK_EMAILED" | "INVITED" | "JOINED" | "REGISTERED" | "OPENED" | "VIEWED" | "CONFIRMED" | "STARTED" | "SUBMITTED" | "REVISED" | "DECLINED" | "QUESTION" | "ANSWER" | "REVISION_ASKED" | "REVISION_WANTED" | "REMINDER" | "REMINDER_FAILED" | "DEADLINE_PASSED" | "EXPIRES_SOON" | "EVALUATION" | "SELECTED" | "UNSELECTED" | "APPROVED" | "REFUSED" | "MERGED" | "SETTINGS";
export interface SentEvent { inviteId: string; tenantId: string; vendorRfqId: string; vendorId: string; byId: string; way: string }
export interface QuoteHistoryEvent { tenantId: string; inviteId: string; vendorRfqId: string; kind: QuoteEventKind; byVendor: boolean; byId: string | null; details: Record<string, unknown> }
export interface SelectedEvent { inviteId: string; tenantId: string; vendorRfqId: string; bidId: string; byId: string; /** Null: chosen per country on the page of the vendor request */ selectionId: string | null }
const GONE = "This link is not valid. Ask the buyer for a new one.";
const DAY = 86_400_000;
export const quoteUrl = (token: string) => `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/quote/${token}`;

/** What the vendor's side and the buyer's side share: who a link belongs to, what happened, e-mails to vendors and reminders. */
@Injectable()
export class QuotesService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Quotes"); private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private notify: NotifyService, private smtp: SmtpService, private buying: ProcurementService) {}
  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => this.runReminders().catch((e) => this.log.warn(String(e))), 15 * 60_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  // ---------------------------------------------------------------- Links
  mintLink() { const token = `ql_${newToken()}`; return { token, tokenHash: hashToken(token), tokenEnc: encryptSecret(token) }; }
  linkUrl(l: { tokenEnc: string }) { return quoteUrl(decryptSecret(l.tokenEnc)); }

  /** The invitation behind a personal link (vp_…) or behind a session that proved its e-mail address on the shared link (vs_…). */
  async byToken(token: string): Promise<PortalInvite> {
    const hash = hashToken(String(token)); let inv: PortalInvite | null;
    if (String(token).startsWith("vs_")) {
      const s = await this.prisma.quoteSession.findUnique({ where: { tokenHash: hash }, include: { link: true, invite: { include: { vendorRfq: true } } } });
      if (!s || !s.expiresAt || s.expiresAt < new Date() || s.link.revokedAt) throw new NotFoundException("Your session has ended. Open the link again and confirm your e-mail address.");
      if (s.link.expiresAt && s.link.expiresAt < new Date()) throw new NotFoundException(GONE); await assertOrganisationOpen(this.prisma, s.tenantId, "vendor_links"); inv = s.invite;
    } else inv = await this.prisma.vendorInvite.findUnique({ where: { tokenHash: hash }, include: { vendorRfq: true } });
    if (!inv) throw new NotFoundException(GONE); return this.assertOpenTo(inv);
  }
  /** The same, for a vendor who is known in another way, for example signed in to a workspace. The caller has checked that the invitation is theirs. */
  async byId(tenantId: string, inviteId: string): Promise<PortalInvite> { const inv = await this.prisma.vendorInvite.findFirst({ where: { id: inviteId, tenantId }, include: { vendorRfq: true } }); if (!inv) throw new NotFoundException(GONE); return this.assertOpenTo(inv); }
  private async assertOpenTo(inv: PortalInvite): Promise<PortalInvite> {
    const r = inv.vendorRfq; const rests = r.archivedAt || (await this.prisma.bid.count({ where: { id: r.bidId, archivedAt: { not: null } } }));
    if (rests || inv.cancelledAt || ["DRAFT", "CANCELLED"].includes(r.status) || +r.deadline + 180 * DAY < Date.now()) throw new NotFoundException(GONE);
    // The old address of a request needs the old feature, the new one needs pricing with vendors. Either is enough for what they share.
    await assertOrganisationOpen(this.prisma, inv.tenantId, Object.keys(r.form as object).length ? "vendor_pricing" : "procurement"); return inv;
  }

  // ---------------------------------------------------------------- Two moments other parts of the application hang on to
  private sentTo: ((e: SentEvent) => Promise<unknown>)[] = []; private chosen: ((e: SelectedEvent) => Promise<unknown>)[] = []; private history: ((e: QuoteHistoryEvent) => Promise<unknown>)[] = [];
  /** Called for every vendor a request was sent to, whichever way: e-mail, link or release. */
  onRequestSent(f: (e: SentEvent) => Promise<unknown>) { this.sentTo.push(f); }
  onVendorSelected(f: (e: SelectedEvent) => Promise<unknown>) { this.chosen.push(f); }
  /** Every entry of the history that concerns one vendor. */
  onEvent(f: (e: QuoteHistoryEvent) => Promise<unknown>) { this.history.push(f); }
  async requestSent(inviteIds: string[], o: { byId: string; way: string }) {
    for (const i of await this.prisma.vendorInvite.findMany({ where: { id: { in: inviteIds } }, select: { id: true, tenantId: true, vendorRfqId: true, vendorId: true } })) { await this.event(i, "INVITED", { byId: o.byId, details: { way: o.way } }); for (const f of this.sentTo) await f({ inviteId: i.id, tenantId: i.tenantId, vendorRfqId: i.vendorRfqId, vendorId: i.vendorId, ...o }).catch((e) => this.log.warn(String(e))); }
  }
  async vendorSelected(e: SelectedEvent) { for (const f of this.chosen) await f(e).catch((x) => this.log.warn(String(x))); }

  /** Adds to the history of a request. With a key, the second attempt returns false and changes nothing. */
  async event(inv: { tenantId: string; id?: string; vendorRfqId: string }, kind: QuoteEventKind, o: { byVendor?: boolean; byId?: string; details?: object; key?: string } = {}): Promise<boolean> {
    const r = await this.prisma.quoteEvent.createMany({ data: [{ tenantId: inv.tenantId, vendorRfqId: inv.vendorRfqId, inviteId: inv.id ?? null, kind, byVendor: o.byVendor ?? false, byId: o.byId ?? null, details: o.details ?? {}, key: o.key ?? null }], skipDuplicates: true });
    if (r.count && inv.id) for (const f of this.history) await f({ tenantId: inv.tenantId, inviteId: inv.id, vendorRfqId: inv.vendorRfqId, kind, byVendor: o.byVendor ?? false, byId: o.byId ?? null, details: (o.details ?? {}) as Record<string, unknown> }).catch((x) => this.log.warn(String(x)));
    return r.count > 0;
  }

  /** The person who asked, the owner of the bid, and who looks after this vendor. */
  async tellBuyer(inv: { tenantId: string; assignedToId?: string | null; vendorRfq: Pick<VendorRfq, "id" | "ref" | "createdById" | "bidId" | "form"> }, what: string, priority?: "high") {
    const q = inv.vendorRfq; const own = Object.keys(q.form as object).length > 0; const bid = own ? await this.prisma.bid.findUnique({ where: { id: q.bidId }, select: { ownerId: true } }) : null;
    await this.notify.send([q.createdById, ...(bid ? [bid.ownerId] : []), ...(own && inv.assignedToId ? [inv.assignedToId] : [])], { category: "rfq_received", type: "procurement.vendor_update", params: { ref: q.ref, what }, link: own ? `/vendors/quotations/${q.id}` : `/procurement/${q.id}`, tenantId: inv.tenantId, ...(priority ? { priority } : {}) });
  }

  // ---------------------------------------------------------------- What the vendor's page needs beyond the request
  problem(inv: PortalInvite, last: Pick<VendorQuote, "version" | "createdAt"> | null) {
    const r = inv.vendorRfq; return submitProblem({ requestStatus: r.status, status: inv.status, quotes: last?.version ?? 0, revisions: r.revisions, revisionAskedAt: inv.revisionAskedAt, lastQuoteAt: last?.createdAt, dueAt: inv.dueAt ?? r.deadline, revisionUntil: inv.revisionUntil, cancelled: !!inv.cancelledAt });
  }
  assertMaySubmit(inv: PortalInvite, last: VendorQuote | null) { const p = this.problem(inv, last); if (p) throw new BadRequestException(p); }
  profile(v: VendorCard, inv: Pick<VendorInvite, "email" | "contactName">) {
    const c = v.contacts.find((x) => x.email?.toLowerCase() === inv.email.toLowerCase()) ?? v.contacts.find((x) => x.isPrimary) ?? v.contacts[0];
    return { company: v.name, contact: inv.contactName ?? c?.name ?? "", email: inv.email, phone: c?.phone ?? "", designation: c?.designation ?? "", country: v.country ?? "", city: v.city ?? "", website: v.website ?? "" };
  }
  portalPart(inv: PortalInvite, v: VendorCard, last: Pick<VendorQuote, "version" | "createdAt"> | null) {
    const asked = !!last && !!inv.revisionAskedAt && inv.revisionAskedAt > last.createdAt; const p = this.problem(inv, last);
    return { vendorCode: v.code, pendingApproval: v.vendorStatus === "PENDING", profile: this.profile(v, inv), confirmed: inv.confirmedInfo, confirmedAt: inv.confirmedAt, form: quoteForm(inv.vendorRfq.form), draft: p ? null : inv.draft, draftAt: p ? null : inv.draftAt, problem: p, mayAskToRevise: !!last && !!p && !asked && inv.vendorRfq.status === "SENT" && !["SELECTED", "NOT_SELECTED", "DECLINED"].includes(inv.status), revision: asked ? { until: inv.revisionUntil } : null };
  }
  async draftFiles(inv: Pick<VendorInvite, "id" | "draft">) { const ids = ((inv.draft as { files?: { id: string }[] } | null)?.files ?? []).map((f) => f.id).slice(0, 20); return ids.length ? this.prisma.attachment.findMany({ where: { id: { in: ids }, ownerId: `vendor:${inv.id}` }, select: { id: true, name: true, size: true, mime: true } }) : []; }
  checkFile(f: UploadInput) {
    if (!QUOTE_FILES.types.test(f.name)) throw new BadRequestException("This kind of file cannot be sent. Use PDF, Word, Excel, PowerPoint, CSV, text or pictures.");
    if (!looksRight(f.name, Buffer.from(f.dataBase64.slice(0, 8192), "base64"))) throw new BadRequestException(`${f.name} is damaged or is not the kind of file its name says`);
  }

  // ---------------------------------------------------------------- E-mails to a vendor
  async org(tenantId: string) { const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true, branding: true } }); return (t.branding as { displayName?: string }).displayName || t.name; }
  /** One vendor, one e-mail, with the personal link. False when no connection can send it; nothing else depends on it. */
  async mailVendor(inviteId: string, m: { subject: string; intro: string[]; facts?: [string, string][]; button?: string }, o: { userId?: string | null; automatic?: boolean; kind?: string } = {}): Promise<boolean> {
    const inv = await this.prisma.vendorInvite.findUniqueOrThrow({ where: { id: inviteId }, include: { vendorRfq: true } }); if (!(await this.buying.smtpReady(inv.tenantId))) return false; const url = this.buying.linkFor(inv), org = await this.org(inv.tenantId);
    const hello = `Hello${inv.contactName ? ` ${inv.contactName}` : ""},`; const facts: [string, string][] = [["Reference", inv.vendorRfq.ref], ["Project", inv.vendorRfq.title], ...(m.facts ?? [])];
    const html = `<p>${escapeHtml(hello)}</p>${m.intro.map((p) => `<p>${escapeHtml(p)}</p>`).join("")}${mailFacts(facts.map(([k, v]) => [escapeHtml(k), escapeHtml(v)]))}${mailButton(escapeHtml(url), m.button ?? "Open the quotation page")}${mailSmall("No account needed. This link is personal to your company. Please do not forward it.")}`;
    const text = [hello, ...m.intro, facts.map(([k, v]) => `${k}: ${v}`).join("\n"), url, org].join("\n\n");
    return (await this.smtp.send(inv.tenantId, o.userId ?? inv.vendorRfq.createdById, { to: [inv.email], subject: m.subject, text, html }, { kind: o.kind ?? "VENDOR_RFQ", bidId: inv.vendorRfq.bidId, automatic: o.automatic ?? false }).catch(() => ({ ok: false }))).ok;
  }

  // ---------------------------------------------------------------- Every 15 minutes
  async runReminders(now = new Date()) {
    const closed = await closedTenantIds(this.prisma, "vendor_pricing"); const own: Prisma.VendorRfqWhereInput = { tenantId: { notIn: closed }, archivedAt: null, NOT: { reminders: { equals: {} } } };
    const list = await this.prisma.vendorRfq.findMany({ where: { ...own, status: "SENT" }, include: { invites: { include: { quotes: { orderBy: { version: "desc" }, take: 1 } } } } }); const resting = new Set((await this.prisma.bid.findMany({ where: { id: { in: list.map((r) => r.bidId) }, archivedAt: { not: null } }, select: { id: true } })).map((b) => b.id)); let sent = 0;
    for (const r of list) {
      if (resting.has(r.bidId)) continue; const plan = r.reminders as unknown as ReminderPlan; const inactive = new Set((await this.prisma.company.findMany({ where: { id: { in: r.invites.map((i) => i.vendorId) }, vendorStatus: "INACTIVE" }, select: { id: true } })).map((v) => v.id));
      for (const i of r.invites) {
        // Only vendors who were told by e-mail or came themselves, and who still owe a quotation.
        if (i.cancelledAt || i.quotes.length || !["INVITED", "VIEWED"].includes(i.status) || inactive.has(i.vendorId) || (i.origin === "DIRECTORY" && !i.emailedAt)) continue;
        const due = i.dueAt ?? r.deadline; const steps = dueSteps(plan, i.emailedAt ?? i.sentAt, due, now); const fresh: string[] = [];
        for (const s of steps) if (await this.event({ tenantId: r.tenantId, id: i.id, vendorRfqId: r.id }, "REMINDER", { key: `remind:${i.id}:${stepKey(s)}${s.kind === "BEFORE" ? `:${+due}` : ""}`, details: { automatic: true, step: stepKey(s) } })) fresh.push(stepKey(s));
        // After a pause several steps can be due together: the vendor still gets one e-mail.
        if (fresh.length && (await this.buying.email(r.tenantId, r.createdById, i.id, "reminder", false, true).catch(() => false))) sent++; else if (fresh.length) await this.event({ tenantId: r.tenantId, id: i.id, vendorRfqId: r.id }, "REMINDER_FAILED");
      }
      if (plan.expiry && r.deadline < now && +r.deadline > +now - 7 * DAY && (await this.event({ tenantId: r.tenantId, vendorRfqId: r.id }, "DEADLINE_PASSED", { key: `closed:${r.id}:${+r.deadline}` }))) { const asked = r.invites.filter((i) => !i.cancelledAt); await this.tellBuyer({ tenantId: r.tenantId, vendorRfq: r }, `deadline passed, ${asked.filter((i) => i.quotes.length).length} of ${asked.length} vendors answered`); }
    }
    // Prices that run out while the choice is still open
    const ending = await this.prisma.vendorQuote.findMany({ where: { validUntil: { gt: now, lt: new Date(+now + 3 * DAY) }, invite: { cancelledAt: null, status: { in: ["QUOTED", "SELECTED"] }, vendorRfq: { ...own, status: { in: ["SENT", "CLOSED"] } } } }, include: { invite: { include: { vendorRfq: true, quotes: { orderBy: { version: "desc" }, take: 1, select: { id: true } } } } } });
    for (const q of ending) if (q.invite.quotes[0]?.id === q.id && !resting.has(q.invite.vendorRfq.bidId) && (await this.event({ tenantId: q.tenantId, id: q.inviteId, vendorRfqId: q.invite.vendorRfqId }, "EXPIRES_SOON", { key: `valid:${q.id}`, details: { code: q.code } }))) await this.tellBuyer(q.invite, `quotation ${q.code ?? ""} is valid only until ${(q.validUntil as Date).toISOString().slice(0, 10)}`);
    await this.prisma.quoteSession.deleteMany({ where: { OR: [{ verifiedAt: null, codeExpires: { lt: new Date(+now - DAY) } }, { expiresAt: { lt: new Date(+now - DAY) } }] } });
    return { sent };
  }
}
