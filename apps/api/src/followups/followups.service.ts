import { TermsEngine } from "../terms/engine.service";
import { closedTenantIds } from "../common/organisation";
import { backgroundJobs } from "../common/jobs";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import {
  addInterval, addressesOf, classifyReply, DEFAULT_RULES, fillText, letterDate, FOLLOWUP_ELIGIBLE_STATUSES, FOLLOWUP_EXCLUDED_REASON, REPLY_LABEL, REPLY_SUGGESTION,
  type FollowUpStep, type FollowUpTarget, type WorkingRules,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { can, type AuthUser } from "../common/context";
import { bidWhere } from "../common/scope";
import { AuditService } from "../common/audit.service";
import { NotifyService } from "../notifications/notify.service";
import { artForScreen, brandOf, DESIGNED, frameMail } from "../smtp/frame";
import { SmtpService } from "../smtp/smtp.service";
import { DocumentsService } from "../documents/documents.service";
import { savedRecipients, unreachable } from "../bids/recipients";
import { ConversationsService } from "./conversations";
import { PlansService, type PlanStep } from "./plans.service";
import { FollowUpMailService } from "./followup-mail.service";

export interface MailDraft { subject: string; body: string; step?: number; html?: string | null; templateKey?: string | null; templateId?: string | null; missing?: string[]; /** Names the price, so the quotation goes with it */ pdf?: boolean }
export interface SequenceInput {
  target: FollowUpTarget; bidId?: string | null; targetId?: string | null; mode: "AUTO" | "SEMI" | "MANUAL" | "REMINDER"; steps: FollowUpStep[];
  continuous?: boolean; maxAttempts?: number; reviewAfter?: number; recipients?: string[]; replace?: boolean;
}

@Injectable()
export class FollowUpsService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("FollowUps");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private smtp: SmtpService, private docs: DocumentsService, private plans: PlansService, private chains: ConversationsService, private mails: FollowUpMailService, private terms: TermsEngine) {}

  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => this.runDue().catch((e) => this.log.warn(String(e))), 60_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  async rules(tenantId: string): Promise<WorkingRules> {
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    return { ...DEFAULT_RULES, ...((t.settings as { scheduling?: Partial<WorkingRules> }).scheduling ?? {}) };
  }

  /** Why a bid cannot be followed up, or null when it can. */
  async ineligible(bid: { id: string; tenantId: string; status: string; clientId: string; validUntil: Date | null; archivedAt?: Date | null }) {
    if (bid.archivedAt) return "The bid is in the archive";
    if (FOLLOWUP_EXCLUDED_REASON[bid.status]) return FOLLOWUP_EXCLUDED_REASON[bid.status];
    if (!FOLLOWUP_ELIGIBLE_STATUSES.includes(bid.status)) return "The quotation has not been sent yet";
    if (bid.validUntil && bid.validUntil < new Date()) return "Quotation expired: use reactivation instead";
    return null;
  }

  /** Who was chosen for the bid, otherwise the client's main contacts. Inactive people are never taken by themselves. */
  private async clientRecipients(tenantId: string, bid: { id: string; clientId: string }, wanted: string[] | undefined, u: AuthUser) {
    const clientId = bid.clientId, saved = await savedRecipients(this.prisma, bid.id); const chosen = saved ? addressesOf(saved) : null;
    const contacts = await this.prisma.contact.findMany({ where: { tenantId, companyId: clientId, email: { not: null } } });
    const known = new Set([...contacts.map((c) => c.email!.toLowerCase()), ...(chosen ? Object.values(chosen).flat() : [])]);
    let list = (wanted?.length ? wanted : chosen?.to.length ? chosen.to : contacts.filter((c) => c.status !== "INACTIVE" && (c.defaultTo || c.isPrimary)).map((c) => c.email!).slice(0, 3)).map((e) => e.trim().toLowerCase()).filter(Boolean);
    const inactive = [...(await unreachable(this.prisma, tenantId, clientId, list)).values()].filter((w) => w.code === "INACTIVE");
    if (inactive.length && (wanted?.length || inactive.length === list.length)) throw new ConflictException(inactive.map((w) => w.message).join(" "));
    list = list.filter((e) => !inactive.some((w) => w.email === e));
    if (!list.length) throw new BadRequestException("The client has no contact e-mail. Add a contact first.");
    const unknown = list.filter((e) => !known.has(e));
    if (unknown.length && !can(u, "mailer", "full")) throw new ForbiddenException(`Only the client's saved contacts can receive follow-ups: ${unknown.join(", ")}`);
    return list;
  }

  async create(u: AuthUser, b: SequenceInput) {
    const tid = u.tenantId as string;
    if (!b.steps.length) throw new BadRequestException("Add at least one follow-up step");
    let bidId = b.bidId ?? null, targetId = b.targetId ?? null, recipients: string[] = [];
    let from = new Date();
    if (b.target === "CLIENT") {
      if (!can(u, "follow_ups", "edit")) throw new ForbiddenException("You cannot set up client follow-ups");
      const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId ?? "", archivedAt: null }), include: { history: { where: { to: "quotation_sent" }, orderBy: { at: "desc" }, take: 1 } } });
      if (!bid) throw new NotFoundException("Bid not found");
      const why = await this.ineligible(bid);
      if (why) throw new ConflictException(why);
      recipients = await this.clientRecipients(tid, bid, b.recipients, u);
      const supp = await this.prisma.suppression.findMany({ where: { tenantId: tid, email: { in: recipients } } });
      if (supp.length) throw new ConflictException(`These addresses opted out or bounced: ${supp.map((s) => s.email).join(", ")}`);
      from = bid.history[0]?.at ?? new Date();
    } else if (b.target === "VENDOR_INVITE") {
      if (!can(u, "procurement", "edit")) throw new ForbiddenException("You cannot follow up vendors");
      const inv = await this.prisma.vendorInvite.findFirst({ where: { id: targetId ?? "", tenantId: tid }, include: { vendorRfq: true } });
      if (!inv || !(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: inv.vendorRfq.bidId }) }))) throw new NotFoundException("Vendor request not found");
      if (!["INVITED", "VIEWED"].includes(inv.status)) throw new ConflictException("The vendor has already responded");
      bidId = inv.vendorRfq.bidId; recipients = [inv.email]; from = inv.emailedAt ?? inv.sentAt;
    } else if (b.target === "PURCHASE_ORDER") {
      if (!can(u, "procurement", "edit") || !can(u, "view_costs")) throw new ForbiddenException("You cannot follow up purchase orders");
      const po = await this.prisma.purchaseOrder.findFirst({ where: { id: targetId ?? "", tenantId: tid } });
      if (!po) throw new NotFoundException("Purchase order not found");
      if (po.status !== "ISSUED") throw new ConflictException("The purchase order is no longer waiting for acceptance");
      const c = await this.prisma.contact.findMany({ where: { tenantId: tid, companyId: po.vendorId, email: { not: null } } });
      recipients = b.recipients?.length ? b.recipients : c.filter((x) => x.isPrimary || x.defaultTo).map((x) => x.email!).slice(0, 2);
      if (!recipients.length && b.mode === "AUTO") throw new BadRequestException("The vendor has no contact e-mail");
      bidId = po.bidId; from = po.issuedAt;
    } else if (b.target === "APPROVAL") {
      if (!can(u, "bids", "edit")) throw new ForbiddenException("You cannot set approval reminders");
      const ap = await this.prisma.approval.findFirst({ where: { id: targetId ?? "", tenantId: tid, status: "PENDING" } });
      if (!ap || !(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: ap.bidId }) }))) throw new NotFoundException("Pending approval not found");
      bidId = ap.bidId; from = ap.createdAt;
      if (b.mode === "AUTO" || b.mode === "SEMI") b = { ...b, mode: "REMINDER" };
    }
    const dup = await this.prisma.followUpSequence.findFirst({ where: { tenantId: tid, target: b.target, ...(b.target === "CLIENT" ? { bidId } : { targetId }), status: { in: ["ACTIVE", "AWAITING_APPROVAL", "PAUSED"] } } });
    if (dup) {
      // The plan the policy made gives way to one a person sets up on purpose.
      const own = b.target === "CLIENT" && dup.origin === "POLICY";
      if (!b.replace && !own) throw new ConflictException("A follow-up sequence already exists for this record");
      if (!own && !can(u, "follow_ups", "full")) throw new ForbiddenException("Replacing an existing sequence needs full follow-up access");
      await this.stop(dup.id, "Replaced by a new sequence", u.id);
    }
    const rules = await this.rules(tid);
    let nextAt = addInterval(from, b.steps[0].after, b.steps[0].unit, rules);
    if (nextAt < new Date()) nextAt = addInterval(new Date(), 0, "hours", rules);
    const s = await this.prisma.followUpSequence.create({
      data: { tenantId: tid, target: b.target, bidId, targetId, mode: b.mode, ownerId: u.id, steps: b.steps as object[], continuous: !!b.continuous, maxAttempts: Math.min(20, Math.max(1, b.maxAttempts ?? b.steps.length)), reviewAfter: Math.max(0, b.reviewAfter ?? 0), recipients, nextAt, createdById: u.id },
    });
    await this.event(s.id, tid, "STARTED", { byId: u.id, note: `${b.mode} sequence with ${b.steps.length} step(s)` });
    await this.plans.sync(this.prisma, s.id);
    await this.audit.log(u, "followup.create", { entityType: "followup", entityId: s.id, details: { target: b.target, bidId, mode: b.mode } });
    return s;
  }

  private event(sequenceId: string, tenantId: string, kind: string, o: { step?: number; note?: string; byId?: string; emailLogId?: string } = {}) {
    return this.prisma.followUpEvent.create({ data: { sequenceId, tenantId, kind, ...o } });
  }

  async stop(id: string, reason: string, byId?: string, status = "STOPPED") {
    const s = await this.prisma.followUpSequence.update({ where: { id }, data: { status, stopReason: reason, nextAt: null, pendingDraft: Prisma.DbNull } });
    await this.event(id, s.tenantId, status === "COMPLETED" ? "COMPLETED" : "STOPPED", { note: reason, byId });
    await this.plans.sync(this.prisma, id);
    return s;
  }

  /** Revalidates that the thing being chased is still outstanding. Returns a reason to finish, or null. */
  async stillPending(s: { tenantId: string; target: string; bidId: string | null; targetId: string | null; lastSentAt: Date | null; createdAt: Date; origin?: string; replySeenAt?: Date | null }) {
    if (s.target === "CLIENT") {
      const bid = await this.prisma.bid.findUnique({ where: { id: s.bidId ?? "" } });
      if (!bid) return "The bid no longer exists";
      // A plan of the company policy started with a mail that was sent, whatever the bid's status says; only closed bids end it.
      const why = s.origin === "POLICY" ? (bid.archivedAt ? "The bid is in the archive" : FOLLOWUP_EXCLUDED_REASON[bid.status] ?? null) : await this.ineligible(bid);
      if (why) return why;
      // An automatic "out of office" is no answer, and a reply somebody has seen and gone on after does not count again.
      const reply = await this.prisma.bidRemark.findFirst({ where: { tenantId: s.tenantId, bidId: bid.id, kind: "CLIENT_FEEDBACK", OR: [{ classification: null }, { classification: { notIn: ["out_of_office", "no_response"] } }], createdAt: { gt: s.replySeenAt && s.replySeenAt > s.createdAt ? s.replySeenAt : s.createdAt } } });
      if (reply) return "The client replied";
      return null;
    }
    if (s.target === "VENDOR_INVITE") { const i = await this.prisma.vendorInvite.findUnique({ where: { id: s.targetId ?? "" } }); return !i ? "Request removed" : ["INVITED", "VIEWED"].includes(i.status) ? null : "The vendor responded"; }
    if (s.target === "PURCHASE_ORDER") { const p = await this.prisma.purchaseOrder.findUnique({ where: { id: s.targetId ?? "" } }); return !p ? "PO removed" : p.status === "ISSUED" ? null : "The vendor acted on the PO"; }
    if (s.target === "APPROVAL") { const a = await this.prisma.approval.findUnique({ where: { id: s.targetId ?? "" } }); return a?.status === "PENDING" ? null : "The approval was decided"; }
    return null;
  }

  async draft(s: { tenantId: string; target: string; bidId: string | null; targetId: string | null; steps: unknown; attempts: number; createdById: string; ownerId?: string | null; origin?: string }): Promise<MailDraft> {
    if (s.origin === "POLICY" && s.bidId) return this.mails.draft(s.tenantId, s.bidId, s.ownerId ?? s.createdById, this.plans.stepOf(s as never) as PlanStep, s.attempts);
    const steps = s.steps as unknown as FollowUpStep[];
    const step = steps[Math.min(s.attempts, steps.length - 1)];
    const bid = s.bidId ? await this.prisma.bid.findUnique({ where: { id: s.bidId }, include: { client: { include: { contacts: true } }, history: { where: { to: "quotation_sent" }, orderBy: { at: "desc" }, take: 1 } } }) : null;
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: s.tenantId } });
    const sender = await this.prisma.user.findUnique({ where: { id: s.createdById } });
    const contact = bid?.client.contacts.find((c) => c.isPrimary) ?? bid?.client.contacts[0];
    let vendorRef = "";
    if (s.target === "VENDOR_INVITE" && s.targetId) vendorRef = (await this.prisma.vendorInvite.findUnique({ where: { id: s.targetId }, include: { vendorRfq: true } }))?.vendorRfq.ref ?? "";
    if (s.target === "PURCHASE_ORDER" && s.targetId) vendorRef = (await this.prisma.purchaseOrder.findUnique({ where: { id: s.targetId } }))?.ref ?? "";
    const vals: Record<string, string> = {
      client_name: bid?.client.name ?? "", contact_name: s.target === "CLIENT" ? contact?.name ?? bid?.client.name ?? "" : "there", project_name: bid?.title ?? "", bid_ref: bid?.ref ?? "", reference: vendorRef || bid?.ref || "",
      company_name: (t.branding as { displayName?: string }).displayName || t.name, sender_name: sender?.name ?? "", quote_date: bid?.history[0] ? letterDate(bid.history[0].at) : "", validity: bid?.validUntil ? letterDate(bid.validUntil) : "",
    };
    const defaults: Record<string, [string, string]> = {
      VENDOR_INVITE: ["Reminder: quotation request {{reference}}", "Hello,\n\nThis is a reminder that we are waiting for your quotation for request {{reference}}. Please use the link in our original e-mail to respond.\n\nThank you,\n{{sender_name}}\n{{company_name}}"],
      PURCHASE_ORDER: ["Please confirm purchase order {{reference}}", "Hello,\n\nPlease confirm acceptance of purchase order {{reference}} at your earliest convenience.\n\nThank you,\n{{sender_name}}\n{{company_name}}"],
      APPROVAL: ["Approval waiting: {{bid_ref}}", "Bid {{bid_ref}} ({{project_name}}) is still waiting for approval."],
    };
    const [ds, db] = defaults[s.target] ?? ["Following up: {{bid_ref}}", "Dear {{contact_name}},\n\nFollowing up on our quotation {{bid_ref}}.\n\nKind regards,\n{{sender_name}}"];
    return { subject: fillText(step.subject || ds, vals).slice(0, 250), body: fillText(step.body || db, vals), step: s.attempts };
  }

  /** The designed e-mail of a client follow-up with its price table and PDF, or null when it goes out as a plain letter.
   *  Prices are only used when the sender may see them and the quotation is still the approved one. */
  private async designed(u: AuthUser, bidId: string, step: FollowUpStep, body: string): Promise<{ html: string; text: string; hash: string } | null> {
    if (!step.prices || !can(u, "view_selling")) return null;
    try { return await this.docs.renderLetter(u, bidId, body, step.visual); } catch (e) { if (e instanceof ConflictException || e instanceof NotFoundException) return null; throw e; }
  }

  async preview(u: AuthUser, bidId: string, step: FollowUpStep) {
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }) });
    if (!bid) throw new NotFoundException("Bid not found");
    const d = await this.draft({ tenantId: bid.tenantId, target: "CLIENT", bidId, targetId: null, steps: [step], attempts: 0, createdById: u.id });
    const letter = await this.designed(u, bidId, step, d.body);
    const t = await this.prisma.tenant.findUnique({ where: { id: bid.tenantId } });
    return { subject: d.subject, prices: !!letter, html: letter?.html ?? artForScreen(frameMail({ kind: "FOLLOW_UP", templateKey: null, subject: d.subject }, { html: null, text: d.body }, brandOf(t)) ?? "") };
  }

  /** The chain a client follow-up continues, and the people in copy there. */
  private async chain(s: { target: string; bidId: string | null; recipients: string[] }) {
    if (s.target !== "CLIENT" || !s.bidId) return null;
    const bid = await this.prisma.bid.findUnique({ where: { id: s.bidId } }); const c = bid && (await this.chains.active(bid)); if (!c) return null;
    const people = await this.chains.people(c); const cc = people.cc.filter((x) => !s.recipients.includes(x));
    return { id: c.id, subject: this.chains.subject(c), cc };
  }

  /** The people of the plan who may still be written to. When none is left, whoever is chosen on the bid now. */
  private async reachable(s: { tenantId: string; bidId: string | null; recipients: string[] }) {
    const { clientId } = await this.prisma.bid.findUniqueOrThrow({ where: { id: s.bidId ?? "" }, select: { clientId: true } });
    const off = await unreachable(this.prisma, s.tenantId, clientId, s.recipients); let to = s.recipients.filter((e) => !off.has(e.toLowerCase()));
    if (!to.length) {
      const saved = await savedRecipients(this.prisma, s.bidId as string), now = saved ? addressesOf(saved).to : []; const gone = await unreachable(this.prisma, s.tenantId, clientId, now); to = now.filter((e) => !gone.has(e));
    }
    return { clientId, to, inactive: [...off.values()].find((w) => w.code === "INACTIVE")?.message ?? null };
  }

  /** Sends (or reminds) for one sequence now. Used by the scheduler and by "send now"/"approve". */
  async fire(id: string, opts: { force?: boolean; byId?: string; draft?: MailDraft } = {}) {
    const s = await this.prisma.followUpSequence.findUnique({ where: { id } });
    if (!s) throw new NotFoundException("Sequence not found");
    const done = await this.stillPending(s);
    if (done) return this.stop(id, done, opts.byId, "COMPLETED");
    const senderId = s.ownerId ?? s.createdById;
    const owner = await this.docs.actingUser(senderId);
    const featureOk = owner && (s.target === "CLIENT" ? can(owner, "follow_ups", "edit") : s.target === "APPROVAL" ? can(owner, "bids", "edit") : can(owner, "procurement", "edit"));
    if (!featureOk) return this.stop(id, "The owner no longer has permission", opts.byId, "PAUSED");
    const d = opts.draft ?? (await this.draft(s));
    // A value the mail needs is not known: it never goes out with a gap, a person completes it.
    const gaps = d.missing?.length ? `Fill in before sending: ${d.missing.join(", ")}` : null;
    if (gaps && opts.force) throw new BadRequestException({ message: gaps, missing: d.missing });
    // Mandatory review: semi-automatic sequences and sequences past the review threshold wait for a person.
    if (!opts.force && ((gaps && s.mode === "AUTO") || s.mode === "SEMI" || (s.mode === "AUTO" && s.reviewAfter > 0 && s.attempts >= s.reviewAfter))) {
      await this.prisma.followUpSequence.update({ where: { id }, data: { status: "AWAITING_APPROVAL", pendingDraft: d as object, nextAt: null } });
      await this.event(id, s.tenantId, "REVIEW", { step: s.attempts, note: gaps ?? "Waiting for approval before sending" });
      await this.plans.sync(this.prisma, id);
      await this.notify.send([senderId], { category: "deadline", type: "followup.review", params: { subject: d.subject }, link: "/follow-ups", tenantId: s.tenantId });
      return this.prisma.followUpSequence.findUniqueOrThrow({ where: { id } });
    }
    if ((s.mode === "MANUAL" && !opts.force) || s.mode === "REMINDER" || s.target === "APPROVAL") {
      let who = [senderId];
      if (s.target === "APPROVAL") {
        const approvers = await this.prisma.user.findMany({ where: { tenantId: s.tenantId, status: "ACTIVE", role: { in: ["SUPER_ADMIN", "ADMIN"] } }, select: { id: true } });
        who = approvers.map((a) => a.id);
      }
      await this.notify.send(who, { category: "deadline", type: "followup.reminder", params: { subject: d.subject }, link: s.target === "APPROVAL" ? "/approvals" : "/follow-ups", tenantId: s.tenantId });
      await this.event(id, s.tenantId, "REMINDER", { step: s.attempts, note: d.subject, byId: opts.byId });
    } else {
      const reach = s.target === "CLIENT" ? await this.reachable(s) : null;
      const supp = reach ? [] : await this.prisma.suppression.findMany({ where: { tenantId: s.tenantId, email: { in: s.recipients } } });
      const to = reach?.to ?? s.recipients.filter((r) => !supp.some((x) => x.email === r));
      if (!to.length) {
        if (!reach?.inactive) return this.stop(id, "All recipients opted out or bounced", opts.byId);
        // Somebody left the client. The plan waits for a person to name the new contact instead of ending unnoticed.
        const why = `${reach.inactive} Write to another contact, then continue.`;
        if (opts.byId) throw new ConflictException(why);
        await this.notify.send([senderId], { category: "deadline", type: "followup.reminder", params: { subject: d.subject }, link: "/follow-up-center", tenantId: s.tenantId });
        return this.stop(id, why, undefined, "PAUSED");
      }
      const all = s.steps as unknown as FollowUpStep[]; const now = all[Math.min(s.attempts, all.length - 1)];
      const letter = s.target === "CLIENT" && s.bidId && now ? await this.designed(owner, s.bidId, now, d.body) : null;
      // A price never travels alone: the quotation goes with it, unless a step says otherwise.
      const pdf = letter && now.attachPdf !== false && s.bidId ? await this.docs.quotationPdf(owner, s.bidId, s.tenantId, letter.hash) : d.pdf && s.target === "CLIENT" && s.bidId ? await this.docs.approvedPdf(owner, s.bidId).catch(() => null) : null;
      const terms = s.target === "CLIENT" && s.bidId ? await this.terms.forMail({ id: senderId }, s.bidId, "FOLLOW_UP") : null;
      const chain = await this.chain(s);
      const blocked = reach && s.bidId ? await unreachable(this.prisma, s.tenantId, reach.clientId, chain?.cc ?? []) : new Map();
      const cc = (chain?.cc ?? []).filter((x) => !blocked.has(x) && !to.includes(x));
      const r = await this.smtp.send(s.tenantId, senderId, { to, ...(cc.length ? { cc } : {}), subject: chain?.subject ?? d.subject, text: letter?.text ?? (d.html ? undefined : d.body), html: letter?.html ?? d.html ?? undefined, ...(pdf ? { attachments: [{ filename: pdf.name, content: Buffer.from(pdf.data), contentType: pdf.mime }] } : {}) }, { kind: "FOLLOW_UP", attachmentIds: terms ? [terms.file.id] : [], automatic: !opts.byId, bidId: s.bidId ?? undefined, sequenceId: s.id, ...(s.target === "CLIENT" ? { purpose: "FOLLOW_UP", conversationId: chain?.id ?? null, signatureHtml: d.html ? await this.mails.signature(s.tenantId, senderId) : null, followUp: opts.byId ? { byId: opts.byId } : null } : {}), ...(letter ? { templateKey: DESIGNED } : d.templateKey ? { templateKey: d.templateKey, templateId: d.templateId } : {}), ...(pdf ? { attachmentIds: [pdf.id] } : {}) });
      if (!r.ok) {
        // This plan decides when to try again. Left in the queue, the same follow-up could reach the client twice.
        if (r.queued) await this.smtp.withdraw(r.log.id);
        const fails = await this.prisma.followUpEvent.count({ where: { sequenceId: id, kind: "FAILED", at: { gte: s.lastSentAt ?? s.createdAt } } });
        await this.event(id, s.tenantId, "FAILED", { step: s.attempts, note: r.error, emailLogId: r.log.id });
        if (fails >= 2) return this.stop(id, `Sending failed: ${r.error}`, opts.byId, "PAUSED");
        return this.prisma.followUpSequence.update({ where: { id }, data: { nextAt: new Date(Date.now() + 3600_000), status: "ACTIVE", pendingDraft: Prisma.DbNull } });
      }
      // Client plans move on in PlansService.mailSent, the same way for every mail, whoever sent it.
      if (s.target === "CLIENT") return this.prisma.followUpSequence.findUniqueOrThrow({ where: { id } });
      await this.event(id, s.tenantId, "SENT", { step: s.attempts, note: d.subject, emailLogId: r.log.id, byId: opts.byId });
    }
    const attempts = s.attempts + 1;
    const steps = s.steps as unknown as FollowUpStep[];
    const more = attempts < s.maxAttempts && (attempts < steps.length || s.continuous);
    const rules = await this.rules(s.tenantId);
    const next = more ? steps[Math.min(attempts, steps.length - 1)] : null;
    const upd = await this.prisma.followUpSequence.update({ where: { id }, data: { attempts, lastSentAt: new Date(), status: more ? "ACTIVE" : "COMPLETED", stopReason: more ? null : "All follow-ups sent", nextAt: next ? addInterval(new Date(), next.after, next.unit, rules) : null, pendingDraft: Prisma.DbNull } });
    if (!more) await this.event(id, s.tenantId, "COMPLETED", { note: "All follow-ups sent" });
    await this.plans.sync(this.prisma, id);
    return upd;
  }

  async runDue(now = new Date()) {
    const due = await this.prisma.followUpSequence.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma, "follow_ups") }, status: "ACTIVE", nextAt: { lte: now }, NOT: { origin: "POLICY", mode: "MANUAL" } }, take: 50, orderBy: { nextAt: "asc" } });
    for (const s of due) { try { await this.fire(s.id); } catch (e) { this.log.warn(`${s.id}: ${String(e)}`); } }
    await this.plans.tick(now);
    return due.length;
  }

  /** Records a client reply: keeps the original text, classifies it with transparent rules and pauses automation for that bid. */
  async recordReply(u: AuthUser, bidId: string, b: { text: string; fromEmail?: string | null; classification?: string | null; applyStatus?: boolean }) {
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }) });
    if (!bid) throw new NotFoundException("Bid not found");
    return this.applyReply(bid, b, { byId: u.id, actor: u });
  }

  /** Records a client reply on a bid: a client-feedback remark, follow-ups paused or stopped, opt-outs honoured, the owner told.
   *  `actor` is null when the reply arrived by e-mail (the remark is then filed under the bid owner and tagged "By e-mail"). */
  async applyReply(bid: { id: string; tenantId: string; ownerId: string; ref: string; revision: number }, b: { text: string; fromEmail?: string | null; classification?: string | null; source?: "EMAIL" }, who: { byId: string; actor: AuthUser | null }) {
    const bidId = bid.id;
    const u = { id: who.byId };
    const auto = classifyReply(b.text);
    const label = (b.classification && b.classification in REPLY_LABEL ? b.classification : auto.label) as keyof typeof REPLY_SUGGESTION;
    const manual = !!b.classification;
    const remark = await this.prisma.bidRemark.create({ data: { tenantId: bid.tenantId, bidId, kind: "CLIENT_FEEDBACK", text: b.text, classification: label, needsReview: !manual && auto.needsReview, revision: bid.revision, byId: u.id, tags: [REPLY_LABEL[label], ...(b.source === "EMAIL" ? ["By e-mail"] : [])] } });
    const sug = REPLY_SUGGESTION[label];
    const active = await this.prisma.followUpSequence.findMany({ where: { tenantId: bid.tenantId, bidId, target: "CLIENT", status: { in: ["ACTIVE", "AWAITING_APPROVAL"] } } });
    for (const s of active) {
      await this.event(s.id, s.tenantId, "REPLY", { note: `Client replied: ${REPLY_LABEL[label]}`, byId: u.id });
      if (sug.followUp === "stop" || label === "opt_out") await this.stop(s.id, `Client replied (${REPLY_LABEL[label]})`, u.id);
      else if (sug.followUp === "snooze" && label === "out_of_office") await this.prisma.followUpSequence.update({ where: { id: s.id }, data: { nextAt: addInterval(new Date(), 7, "days", await this.rules(s.tenantId)), status: "ACTIVE" } });
      else if (sug.followUp === "pause" || sug.followUp === "snooze") await this.prisma.followUpSequence.update({ where: { id: s.id }, data: { status: "PAUSED", stopReason: "Client replied", nextAt: null } });
      await this.plans.sync(this.prisma, s.id);
    }
    if (label !== "out_of_office" && label !== "no_response") await this.plans.responded(this.prisma, bidId);
    if (label === "opt_out" && b.fromEmail) await this.prisma.suppression.upsert({ where: { tenantId_email: { tenantId: bid.tenantId, email: b.fromEmail.toLowerCase() } }, create: { tenantId: bid.tenantId, email: b.fromEmail.toLowerCase(), reason: "Opted out in a reply" }, update: {} });
    await this.audit.log(who.actor, "bid.client_reply", { tenantId: bid.tenantId, entityType: "bid", entityId: bidId, details: { classification: label, confidence: manual ? "manual" : auto.confidence, source: b.source ?? "MANUAL", from: b.fromEmail ?? undefined } });
    if (bid.ownerId !== u.id || !who.actor) await this.notify.send([bid.ownerId], { category: "bid_status", type: "followup.reply", params: { ref: bid.ref, label: REPLY_LABEL[label] }, link: `/bids/${bid.id}`, tenantId: bid.tenantId });
    return { remark, classification: { label, labelText: REPLY_LABEL[label], confidence: manual ? "manual" : auto.confidence, needsReview: remark.needsReview, matches: auto.matches }, suggestion: sug, paused: active.length };
  }
}
