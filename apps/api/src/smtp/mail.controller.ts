import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, HttpException, HttpStatus, NotFoundException, Param, Patch, Post, Put, Query } from "@nestjs/common";
import type { EmailLog, Prisma } from "@prisma/client";
import { DEFAULT_MAIL_TEMPLATES, MAIL_PLACEHOLDERS, MAIL_PURPOSE_KEYS, type MailPurpose, attachmentAllowed, followUpDue, defaultMailTemplate, extractPlaceholders, isCompleteMail, mailLayout, mailTitle, renderMailTemplate, withAliases, splitEmails, isEmail } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { ActivationService } from "../auth/activation.service";
import { AuditService } from "../common/audit.service";
import { workspaceScope } from "../common/scope";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { SmtpService } from "./smtp.service";
import { MailPolicyService, type EffectiveMailPolicy, type MailActor } from "./policy";
import { mailContext } from "./smtp.controller";
import { FilesService } from "../files/files.service";
import { artForScreen, brandOf, designKey, frameMail, PLAIN, signMail } from "./frame";
import { MailDataService } from "../design/mail-data";
import { unreachable } from "../bids/recipients";
import { bidWhere } from "../common/scope";
import { ConversationsService } from "../followups/conversations";
import { may, PlansService } from "../followups/plans.service";
import { DocumentsService } from "../documents/documents.service";
import { sanitizeMailHtml } from "./sanitize";
import { TermsEngine } from "../terms/engine.service";

const addressList = z.union([z.string(), z.array(z.string())]).optional().transform((v) => splitEmails(v ?? []));
const messageSchema = z.object({
  to: addressList, cc: addressList, bcc: addressList,
  subject: z.string().trim().max(300).default(""),
  html: z.string().max(500_000).default(""),
  attachmentIds: z.array(z.string().uuid()).max(20).default([]),
  /** ORG or PERSONAL, when the policy lets the person choose */
  source: z.enum(["ORG", "PERSONAL"]).nullable().optional(),
  configId: z.string().uuid().nullable().optional(),
  templateId: z.string().nullable().optional(),
  vars: z.record(z.string(), z.string().max(2000)).default({}),
  replyTo: z.string().trim().toLowerCase().email("Enter a valid reply-to address").nullable().optional().or(z.literal("")),
  includeSignature: z.boolean().default(true),
  /** Off: a plain letter without the logo and colours of the company */
  branding: z.boolean().default(true),
  /** Takes the PDF of the approved quotation of the bid along */
  attachQuotation: z.boolean().default(false),
  scheduledAt: z.string().datetime({ offset: true }).nullable().optional(),
  bidId: z.string().uuid().nullable().optional(),
  idempotencyKey: z.string().min(8).max(100).nullable().optional(),
  /** Mails to a client about a bid: what it is, which e-mail chain it goes into, and what follows */
  purpose: z.enum(MAIL_PURPOSE_KEYS as [MailPurpose, ...MailPurpose[]]).nullable().optional(),
  chain: z.enum(["continue", "new"]).nullable().optional(),
  conversationId: z.string().uuid().nullable().optional(),
  followUp: z.object({ on: z.boolean().nullable().optional(), at: z.string().datetime({ offset: true }).nullable().optional(), template: z.string().max(80).nullable().optional(), assigneeId: z.string().uuid().nullable().optional() }).nullable().optional(),
});
type MessageInput = z.infer<typeof messageSchema>;
const FOLDERS: Record<string, string[]> = {
  sent: ["SENT", "DELIVERED", "BOUNCED"], drafts: ["DRAFT"], scheduled: ["SCHEDULED"], outbox: ["QUEUED", "SENDING", "RETRYING"], failed: ["FAILED", "BOUNCED"], cancelled: ["CANCELLED"],
};

/** A stored draft keeps the choice made when it was written: this chain, or a new one. */
const stored = (m: EmailLog) => { const f = (m.followUp ?? null) as MessageInput["followUp"] & { chain?: "continue" | "new" } | null; const { chain, ...rest } = f ?? {}; return { chain: m.purpose ? chain ?? "continue" : null, conversationId: chain === "new" ? null : m.conversationId, followUp: Object.keys(rest).length ? rest : null }; };

/** The composer, mailbox (sent, drafts, scheduled, failed), templates, personal settings and analytics. */
@Controller("mail")
export class MailController {
  constructor(private prisma: PrismaService, private audit: AuditService, private smtp: SmtpService, private policies: MailPolicyService, private files: FilesService, private activation: ActivationService, private data: MailDataService, private chains: ConversationsService, private plans: PlansService, private terms: TermsEngine, private docs: DocumentsService) {}

  private tid = (u: AuthUser) => u.tenantId as string;

  /** Messages this person may see: a Super Admin everything in the organisation, an Admin their own and their teams', a Member their own. */
  private async visible(u: AuthUser, actor: MailActor): Promise<Prisma.EmailLogWhereInput> {
    const base = { tenantId: this.tid(u) };
    if (actor.level === "super") return base;
    if (actor.level === "admin") {
      const scope = await workspaceScope(this.prisma, u);
      return { ...base, OR: [{ sentById: u.id }, { ...(scope ? { workspaceId: { in: scope } } : {}), kind: { not: "ACCOUNT" }, status: { not: "DRAFT" } }] };
    }
    return { ...base, sentById: u.id };
  }

  private present(m: EmailLog, full = false) {
    const secret = m.kind === "ACCOUNT";
    const { bodyEnc: _b, idempotencyKey: _i, lockedUntil: _l, starredBy: _s, archivedBy: _a, ...rest } = m;
    return { ...rest, html: secret || !full ? undefined : m.html, text: secret || !full ? undefined : m.text, subject: m.subject, secret, accepted: !!m.sentAt, delivered: !!m.deliveredAt, bounced: !!m.bouncedAt, opened: !!m.openedAt };
  }

  @RequireFeature("smtp", "view")
  @Get("messages")
  async messages(@CurrentUser() u: AuthUser, @Query() q: Record<string, string | undefined>) {
    const { actor, eff } = await mailContext(this.policies, u);
    if (!eff.features.history && actor.level !== "super") throw new ForbiddenException("Your organisation has not given you access to e-mail history");
    const where: Prisma.EmailLogWhereInput = { AND: [await this.visible(u, actor)] };
    const and = where.AND as Prisma.EmailLogWhereInput[];
    // Starring and archiving are personal: they change what this person sees and nothing else.
    if (q.folder === "archive") and.push({ archivedBy: { has: u.id }, status: { not: "DRAFT" } });
    else if (q.folder === "starred") and.push({ starredBy: { has: u.id } });
    else if (!q.q) and.push({ NOT: { archivedBy: { has: u.id } } });
    if (q.folder === "followups") and.push({ purpose: "FOLLOW_UP", status: { notIn: ["DRAFT", "CANCELLED"] } });
    else if (q.folder === "bids") and.push({ purpose: { notIn: ["FOLLOW_UP", "GENERAL"] }, status: { notIn: ["DRAFT", "CANCELLED"] } });
    else if (q.folder === "starred" || q.folder === "archive") { /* set above */ }
    else if (q.folder && FOLDERS[q.folder]) and.push({ status: { in: FOLDERS[q.folder] } });
    else and.push({ status: { notIn: ["DRAFT"] } });
    if (q.folder === "drafts") and.push({ sentById: u.id });
    if (q.status) and.push({ status: q.status });
    if (q.bidId) and.push({ bidId: q.bidId });
    if (q.purpose) and.push({ purpose: q.purpose });
    if (q.kind) and.push({ kind: q.kind });
    if (q.userId && actor.level !== "member") and.push({ sentById: q.userId });
    if (q.workspaceId && actor.level !== "member") and.push({ workspaceId: q.workspaceId });
    if (q.from) and.push({ createdAt: { gte: new Date(q.from) } });
    if (q.to) and.push({ createdAt: { lte: new Date(q.to) } });
    if (q.q) {
      const s = q.q.trim().slice(0, 200);
      and.push({ OR: [{ subject: { contains: s, mode: "insensitive" } }, { to: { has: s.toLowerCase() } }, { cc: { has: s.toLowerCase() } }, { fromEmail: { contains: s, mode: "insensitive" } }] });
    }
    const page = Math.max(1, Number(q.page ?? 1) || 1);
    const [rows, total, counts] = await Promise.all([
      this.prisma.emailLog.findMany({ where, orderBy: { createdAt: "desc" }, skip: (page - 1) * 50, take: 50 }),
      this.prisma.emailLog.count({ where }),
      this.prisma.emailLog.groupBy({ by: ["status"], where: { AND: [await this.visible(u, actor), { OR: [{ status: { not: "DRAFT" } }, { sentById: u.id }] }] }, _count: true }),
    ]);
    const senders = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.sentById).filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const c = Object.fromEntries(counts.map((x) => [x.status, x._count]));
    const folderCounts = Object.fromEntries(Object.entries(FOLDERS).map(([k, v]) => [k, v.reduce((s, st) => s + (c[st] ?? 0), 0)]));
    const seen = await this.visible(u, actor); const not = { NOT: { archivedBy: { has: u.id } } };
    const [starred, archive, followups, bidMails] = await Promise.all([{ starredBy: { has: u.id } }, { archivedBy: { has: u.id }, status: { not: "DRAFT" } }, { purpose: "FOLLOW_UP", status: { notIn: ["DRAFT", "CANCELLED"] }, ...not }, { purpose: { notIn: ["FOLLOW_UP", "GENERAL"] }, status: { notIn: ["DRAFT", "CANCELLED"] }, ...not }].map((w) => this.prisma.emailLog.count({ where: { AND: [seen, w] } })));
    Object.assign(folderCounts, { starred, archive, followups, bids: bidMails });
    const bids = new Map((await this.prisma.bid.findMany({ where: { tenantId: this.tid(u), id: { in: [...new Set(rows.map((r) => r.bidId).filter((x): x is string => !!x))] } }, select: { id: true, ref: true, title: true, client: { select: { id: true, name: true } } } })).map((b) => [b.id, b]));
    return { rows: rows.map((r) => ({ ...this.present(r), starred: r.starredBy.includes(u.id), archived: r.archivedBy.includes(u.id), bid: r.bidId ? bids.get(r.bidId) ?? null : null, senderName: r.sentById ? senders.get(r.sentById) ?? null : "SampBidX" })), total, page, pages: Math.max(1, Math.ceil(total / 50)), folders: folderCounts };
  }

  private async own(u: AuthUser, id: string, write = false) {
    const { actor, eff } = await mailContext(this.policies, u);
    const m = await this.prisma.emailLog.findFirst({ where: { AND: [{ id }, await this.visible(u, actor)] } });
    if (!m) throw new NotFoundException("E-mail not found");
    if (write && m.sentById !== u.id && actor.level !== "super") throw new ForbiddenException("Only the sender can change this e-mail");
    return { m, actor, eff };
  }

  @RequireFeature("smtp", "view")
  @Get("messages/:id")
  async message(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const { m } = await this.own(u, id);
    const files = await this.files.meta(m.attachmentIds);
    const sender = m.sentById ? await this.prisma.user.findUnique({ where: { id: m.sentById }, select: { name: true, email: true } }) : null;
    const tenant = await this.prisma.tenant.findUnique({ where: { id: this.tid(u) }, select: { name: true, branding: true } });
    const signed = m.signatureHtml ? signMail(m.html ?? "", m.signatureHtml) : m.html;
    const view = m.kind === "ACCOUNT" ? null : frameMail(m, { html: signed, text: m.text }, brandOf(tenant));
    const bid = m.bidId ? await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: m.bidId }), select: { id: true, ref: true, title: true, client: { select: { id: true, name: true } } } }) : null;
    return { ...this.present(m, true), bid, starred: m.starredBy.includes(u.id), archived: m.archivedBy.includes(u.id), view: view && artForScreen(view), attachments: files, sender };
  }

  /** What SampBidX knows by itself: the organisation, the sender, the bid and the person the message goes to. */
  private async known(u: AuthUser, bidId?: string | null, to: string[] = []) {
    const bid = bidId ? await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }), select: { id: true } }) : null;
    const { vars } = await this.data.all(this.tid(u), u.id, { bidId: bid?.id }); const out: Record<string, string> = Object.fromEntries(Object.entries(vars).filter((e): e is [string, string] => !!e[1]));
    // The name must belong to the address the message really goes to.
    if (to.length === 1 && out.recipient_email?.toLowerCase() !== to[0]) {
      const c = await this.prisma.contact.findFirst({ where: { tenantId: this.tid(u), email: { equals: to[0], mode: "insensitive" } }, select: { name: true, company: { select: { type: true } } } }); const s = c ? null : await this.prisma.user.findFirst({ where: { tenantId: this.tid(u), email: to[0] }, select: { name: true } });
      out.recipient_email = to[0]; if (c?.name ?? s?.name) out.recipient_name = (c?.name ?? s?.name) as string; else delete out.recipient_name; out.recipient_type = c ? (c.company.type === "VENDOR" ? "vendor" : "client") : s ? "employee" : out.recipient_type ?? "client";
      // A vendor never learns who the client is or what the client pays.
      if (out.recipient_type === "vendor") for (const k of ["client_name", "recipient_company", "client_contact_name", "rfq_id", "quotation_amount", "previous_amount", "payment_terms", "valid_until"]) delete out[k];
    } else if (to.length > 1) { delete out.recipient_name; delete out.recipient_email; }
    return out;
  }

  /** The chain and the follow-up choices of a mail to a client. In an existing chain the subject stays the original one. */
  private async client(u: AuthUser, b: MessageInput, mode: "draft" | "send" | "schedule") {
    if (!b.bidId) {
      if (b.chain === "continue" || b.followUp?.on) throw new BadRequestException({ message: "Choose the bid this e-mail is about", fields: [{ path: "bidId", message: "Required" }] });
      return { purpose: null, conversationId: null, subject: null, followUp: null };
    }
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: b.bidId }) }); if (!bid) throw new NotFoundException("Bid not found");
    const all = [...b.to, ...b.cc, ...b.bcc];
    // Mails about a bid to colleagues or vendors are no client mails: no chain, no follow-ups.
    const outside = await this.outsiders(u, all); const purpose = b.purpose ?? (b.chain ? "GENERAL" : null);
    if (!purpose || (mode !== "draft" && !outside.client)) {
      if (purpose && purpose !== "GENERAL" && mode !== "draft") throw new BadRequestException({ message: "Add the client as a recipient, or choose \"Other message\"", fields: [{ path: "to", message: "No client address" }] });
      return { purpose: null, conversationId: null, subject: null, followUp: null };
    }
    if (mode !== "draft") {
      const off = [...(await unreachable(this.prisma, bid.tenantId, bid.clientId, all)).values()].filter((w) => w.code === "DO_NOT_EMAIL");
      if (off.length) throw new ConflictException(off.map((w) => w.message).join(" "));
    }
    let conv = null as Awaited<ReturnType<ConversationsService["active"]>>;
    if (b.chain !== "new") {
      conv = b.conversationId ? await this.prisma.mailConversation.findFirst({ where: { AND: [{ id: b.conversationId }, { OR: [this.chains.ofBid(bid), { id: bid.conversationId ?? "" }] }] } }) : await this.chains.active(bid);
      if (b.conversationId && !conv) throw new BadRequestException("This e-mail chain does not belong to the bid");
      if (conv && mode !== "draft") await this.chains.refuseVendors(bid.tenantId, all);
    }
    const f = b.followUp ?? null;
    if (f?.at || f?.assigneeId || f?.template || f?.on !== undefined) {
      if (!can(u, "follow_ups", "edit")) throw new ForbiddenException("You cannot change the follow-ups of this e-mail");
      const { manual } = (await this.plans.policy(bid.tenantId)).data; const control = may(u, "follow_up_control", "edit");
      if (f?.on === true && !manual.create && !control) throw new ForbiddenException("Your organisation has not allowed you to plan follow-ups yourself");
      if (f?.at) {
        const at = new Date(f.at); if (!manual.changeDate && !control) throw new ForbiddenException("Your organisation has not allowed you to choose follow-up dates"); if (at <= new Date()) throw new BadRequestException({ message: "Choose a follow-up date in the future", fields: [{ path: "followUp.at", message: "In the future" }] });
        if (!control && manual.maxDaysLater > 0) { const { plan, policy } = await this.plans.effective(bid.tenantId, bid.id, purpose); const usual = plan.stages[0] ? followUpDue(new Date(b.scheduledAt ?? Date.now()), plan.stages[0], policy.data, policy.rules) : new Date(); if (+at > +usual + manual.maxDaysLater * 86400_000) throw new ForbiddenException(`You can move a follow-up by at most ${manual.maxDaysLater} days. Ask an Admin for a later date.`); }
      }
      if (f?.assigneeId && f.assigneeId !== u.id && f.assigneeId !== bid.ownerId && !may(u, "follow_up_control", "manage")) throw new ForbiddenException("You have not been given the right to assign follow-ups");
      if (f?.assigneeId && !(await this.prisma.user.findFirst({ where: { id: f.assigneeId, tenantId: bid.tenantId, status: "ACTIVE" } }))) throw new BadRequestException("Choose an active person for the follow-up");
    }
    return { purpose, conversationId: conv?.id ?? null, subject: conv ? this.chains.subject(conv) : null, followUp: { ...(f ?? {}), chain: b.chain ?? "continue" } };
  }
  private async outsiders(u: AuthUser, all: string[]) {
    const [staff, vendors, known] = await Promise.all([this.prisma.user.findMany({ where: { tenantId: this.tid(u), email: { in: all } }, select: { email: true } }), this.prisma.contact.findMany({ where: { tenantId: this.tid(u), email: { in: all, mode: "insensitive" }, company: { type: "VENDOR" } }, select: { email: true } }), this.prisma.contact.findMany({ where: { tenantId: this.tid(u), email: { in: all, mode: "insensitive" }, company: { type: { not: "VENDOR" } } }, select: { email: true } })]);
    const low = (l: { email: string | null }[]) => new Set(l.map((x) => x.email?.toLowerCase())); const ours = low(staff), vend = low(vendors), cl = low(known);
    return { client: all.some((e) => cl.has(e) || (!ours.has(e) && !vend.has(e))) };
  }

  /** Checks recipients, attachments, placeholders and limits, and builds the stored message. */
  private async prepare(u: AuthUser, actor: MailActor, eff: EffectiveMailPolicy, b: MessageInput, mode: "draft" | "send" | "schedule") {
    if (!eff.features.compose) throw new ForbiddenException("Your organisation has not allowed you to send e-mail from SampBidX");
    if (eff.suspended && mode !== "draft") throw new ForbiddenException(eff.suspended);
    const all = [...b.to, ...b.cc, ...b.bcc];
    const bad = all.filter((e) => !isEmail(e));
    if (bad.length) throw new BadRequestException({ message: `Check these addresses: ${bad.slice(0, 5).join(", ")}`, fields: [{ path: "to", message: "Not a valid e-mail address" }] });
    if (mode !== "draft") {
      if (!b.to.length) throw new BadRequestException({ message: "Add at least one recipient", fields: [{ path: "to", message: "Required" }] });
      if (!b.subject && !(b.bidId && b.chain !== "new")) throw new BadRequestException({ message: "Add a subject", fields: [{ path: "subject", message: "Required" }] });
      if (!b.html.replace(/<[^>]+>/g, "").trim() && !/<img/i.test(b.html)) throw new BadRequestException({ message: "Write a message", fields: [{ path: "html", message: "Required" }] });
      if (all.length > eff.limits.maxRecipients) throw new BadRequestException({ message: `A message can have at most ${eff.limits.maxRecipients} recipients`, fields: [{ path: "to", message: "Too many recipients" }] });
    }
    if (b.attachmentIds.length && !eff.features.attachments) throw new ForbiddenException("Your organisation has not allowed attachments");
    // A quotation PDF of the bid is no upload of this person, but it may travel again.
    const quotes = b.bidId && b.attachmentIds.length && can(u, "view_selling") ? (await this.prisma.quoteDocument.findMany({ where: { tenantId: this.tid(u), bidId: b.bidId, attachmentId: { in: b.attachmentIds } }, select: { attachmentId: true } })).map((d) => d.attachmentId) : [];
    // A terms PDF from an earlier copy of this mail is not taken over: the one that fits now is added below.
    const old = new Set((await this.prisma.termsDocument.findMany({ where: { tenantId: this.tid(u), attachmentId: { in: b.attachmentIds } }, select: { attachmentId: true } })).map((d) => d.attachmentId));
    const ids = [...(await this.files.ownIds(u, "email", b.attachmentIds.filter((x) => !quotes.includes(x) && !old.has(x)))), ...quotes];
    const files = ids.length ? await this.prisma.attachment.findMany({ where: { id: { in: ids } }, select: { name: true, size: true } }) : [];
    const platform = await this.policies.platform();
    const blocked = files.filter((f) => !attachmentAllowed(f.name, platform.blockedExtensions));
    if (blocked.length) throw new BadRequestException(`These files cannot be e-mailed: ${blocked.map((f) => f.name).join(", ")}. Allowed: PDF, Word, Excel, PowerPoint, CSV, text, images and ZIP.`);
    if (files.reduce((s, f) => s + f.size, 0) > eff.limits.maxAttachmentMb * 1024 * 1024) throw new BadRequestException(`Attachments can be at most ${eff.limits.maxAttachmentMb} MB in total`);
    // Inline images must be the sender's own uploads.
    const inline = [...b.html.matchAll(/\/api\/files\/([0-9a-f-]{36})/g)].map((m) => m[1]);
    if (inline.length) await this.files.ownIds(u, "email", [...new Set(inline)]).catch(() => { throw new BadRequestException("An image in the message is not available. Insert it again."); });

    const about = await this.client(u, b, mode);
    let subject = about.subject ?? b.subject;
    let html = sanitizeMailHtml(b.html);
    let templateId: string | null = null;
    let templateKey: string | null | undefined;
    if (b.templateId) {
      const t = await this.templateFor(u, actor, b.templateId);
      templateId = t.id && !t.id.startsWith("default:") ? t.id : null;
      templateKey = t.key ?? null;
    }
    if (!b.branding) templateKey = PLAIN;
    if (mode !== "draft") {
      if (!subject) throw new BadRequestException({ message: "Add a subject", fields: [{ path: "subject", message: "Required" }] });
      const me = await this.prisma.user.findUnique({ where: { id: u.id }, select: { name: true } });
      const tenant = await this.prisma.tenant.findUnique({ where: { id: this.tid(u) } });
      const ws = actor.workspaceId ? await this.prisma.workspace.findUnique({ where: { id: actor.workspaceId } }) : null;
      const vars = { sender_name: me?.name, company_name: (tenant?.branding as { displayName?: string } | null)?.displayName || tenant?.name, workspace_name: ws?.name ?? tenant?.name, login_url: `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/login`, ...b.vars };
      const r = renderMailTemplate(subject, html, { ...(await this.known(u, b.bidId, b.to)), ...vars });
      if (r.unknown.length) throw new BadRequestException({ message: `Unknown placeholders: ${r.unknown.map((k) => `{{${k}}}`).join(", ")}`, fields: [{ path: "html", message: "Unknown placeholder" }] });
      if (r.missing.length) throw new BadRequestException({ message: `Fill in these placeholders before sending: ${r.missing.map((k) => `{{${k}}}`).join(", ")}`, fields: r.missing.map((k) => ({ path: `vars.${k}`, message: "Needs a value" })), missing: r.missing });
      subject = r.subject; html = r.html;
    }
    if (b.attachQuotation && b.bidId && mode !== "draft") { const pdf = await this.docs.approvedPdf(u, b.bidId); if (!ids.includes(pdf.id)) ids.push(pdf.id); }
    let signatureHtml: string | null = null;
    if (b.includeSignature) {
      const s = await this.prisma.mailUserSettings.findUnique({ where: { userId: u.id } });
      if (s?.signatureHtml) signatureHtml = s.signatureHtml;
      else {
        const chain = (await this.smtp.resolve(this.tid(u), u.id, { configId: b.configId, source: b.source ?? null, kind: "COMPOSED" })).chain;
        signatureHtml = chain[0]?.signatureHtml ?? null;
      }
    }
    let scheduledAt: Date | null = null;
    if (mode === "schedule") {
      if (!eff.features.schedule) throw new ForbiddenException("Your organisation has not allowed scheduled e-mail");
      scheduledAt = b.scheduledAt ? new Date(b.scheduledAt) : null;
      if (!scheduledAt || scheduledAt.getTime() < Date.now() + 30_000) throw new BadRequestException({ message: "Choose a time at least one minute from now", fields: [{ path: "scheduledAt", message: "In the future" }] });
      if (scheduledAt.getTime() > Date.now() + 366 * 86400_000) throw new BadRequestException({ message: "Schedule within the next year", fields: [{ path: "scheduledAt", message: "Too far ahead" }] });
      const pending = await this.prisma.emailLog.count({ where: { tenantId: this.tid(u), status: "SCHEDULED", ...(actor.level === "super" ? {} : { sentById: u.id }) } });
      if (eff.limits.maxScheduled > 0 && pending >= eff.limits.maxScheduled) throw new HttpException(`You can have at most ${eff.limits.maxScheduled} scheduled e-mails`, HttpStatus.TOO_MANY_REQUESTS);
    }
    if (mode === "send") {
      const q = await this.smtp.quotaProblem(this.tid(u), actor, all.length, "COMPOSED");
      if (q) throw new HttpException({ message: q.message, retryAt: q.retryAt }, HttpStatus.TOO_MANY_REQUESTS);
    }
    if (b.configId && actor.level !== "super") {
      const mine = await this.prisma.smtpConfig.findFirst({ where: { id: b.configId, scope: "USER", ownerUserId: u.id } });
      if (!mine) throw new ForbiddenException("You can only choose your own SMTP connection");
    }
    if (mode !== "draft" && b.bidId && about.purpose) { const doc = await this.terms.forMail(u, b.bidId, about.purpose); if (doc) ids.push(doc.file.id); }
    return { about, subject, html, ids, signatureHtml, scheduledAt, templateId, templateKey, replyTo: b.replyTo || (await this.prisma.mailUserSettings.findUnique({ where: { userId: u.id } }))?.replyTo || null };
  }

  @RequireFeature("smtp", "edit")
  @Post("messages")
  @HttpCode(200)
  async compose(@CurrentUser() u: AuthUser, @Body() body: unknown, @Query("action") actionQ?: string) {
    const raw = body as { action?: string };
    const action = (raw?.action ?? actionQ ?? "send") as "send" | "schedule" | "draft";
    if (!["send", "schedule", "draft"].includes(action)) throw new BadRequestException("Unknown action");
    const b = parse(messageSchema, body);
    const { actor, eff } = await mailContext(this.policies, u);
    const p = await this.prepare(u, actor, eff, b, action);
    if (b.bidId && !(await this.prisma.bid.findFirst({ where: { id: b.bidId, tenantId: this.tid(u) } }))) throw new NotFoundException("Bid not found");
    const r = await this.smtp.send(this.tid(u), u.id, { to: b.to, cc: b.cc, bcc: b.bcc, subject: p.subject, html: p.html }, {
      kind: "COMPOSED", attachmentIds: p.ids, configId: b.configId ?? null, source: b.source ?? null, templateId: p.templateId, templateKey: p.templateKey, replyTo: p.replyTo, signatureHtml: p.signatureHtml,
      idempotencyKey: b.idempotencyKey ?? null, bidId: b.bidId ?? undefined, purpose: p.about.purpose, conversationId: p.about.conversationId, followUp: p.about.followUp,
    }, { draft: action === "draft", scheduledAt: p.scheduledAt });
    await this.audit.log(u, action === "draft" ? "email.draft_saved" : action === "schedule" ? "email.scheduled" : r.ok ? "email.sent" : r.queued ? "email.queued" : "email.failed", { entityType: "EmailLog", entityId: r.log.id, details: { to: b.to.length, cc: b.cc.length, bcc: b.bcc.length, attachments: p.ids.length, scheduledAt: p.scheduledAt, error: r.ok ? undefined : r.error } });
    if (!r.ok && !r.queued) throw new BadRequestException({ message: r.error, id: r.log.id });
    return { ok: r.ok, queued: !r.ok && r.queued, message: r.ok ? undefined : r.error, id: r.log.id, status: r.log.status, log: this.present(r.log) };
  }

  /** Plain-text composer of earlier builds: sends straight away. */
  @RequireFeature("smtp", "edit")
  @Post("send")
  async sendPlain(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ to: z.array(z.string()).min(1, "Add at least one recipient").max(50), cc: z.array(z.string()).default([]), bcc: z.array(z.string()).default([]), subject: z.string().trim().min(1, "Add a subject").max(300), body: z.string().min(1, "Write a message").max(100000), attachmentIds: z.array(z.string()).max(10).optional() }), body);
    const html = `<p>${b.body.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string).replace(/\n/g, "<br>")}</p>`;
    const r = await this.compose(u, { to: b.to, cc: b.cc, bcc: b.bcc, subject: b.subject, html, attachmentIds: b.attachmentIds ?? [], includeSignature: false, action: "send" });
    return { ok: true, id: r.id, queued: r.queued };
  }

  /** Changes a draft or a scheduled e-mail. */
  @RequireFeature("smtp", "edit")
  @Put("messages/:id")
  async edit(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { m, actor, eff } = await this.own(u, id, true);
    if (m.status !== "DRAFT" && m.status !== "SCHEDULED") throw new BadRequestException("Only drafts and scheduled e-mails can be changed");
    const b = parse(messageSchema, body);
    const mode = m.status === "SCHEDULED" && b.scheduledAt ? "schedule" : "draft";
    const p = await this.prepare(u, actor, eff, b, mode);
    const upd = await this.prisma.emailLog.updateMany({ where: { id, status: m.status }, data: {
      to: b.to, cc: b.cc, bcc: b.bcc, subject: p.subject, html: p.html, text: null, attachmentIds: p.ids, configId: b.configId ?? null, source: b.source ?? null, templateId: p.templateId, templateKey: p.templateKey, replyTo: p.replyTo,
      ...(b.bidId !== undefined ? { bidId: b.bidId, purpose: p.about.purpose, conversationId: p.about.conversationId, followUp: (p.about.followUp ?? undefined) as Prisma.InputJsonValue | undefined } : {}), signatureHtml: p.signatureHtml, scheduledAt: mode === "schedule" ? p.scheduledAt : null, status: mode === "schedule" ? "SCHEDULED" : "DRAFT",
    } });
    if (!upd.count) throw new BadRequestException("This e-mail was sent or changed in the meantime");
    await this.audit.log(u, "email.updated", { entityType: "EmailLog", entityId: id });
    return this.present(await this.prisma.emailLog.findUniqueOrThrow({ where: { id } }), true);
  }

  /** Sends a draft or a scheduled e-mail now. */
  @RequireFeature("smtp", "edit")
  @Post("messages/:id/send")
  @HttpCode(200)
  async sendNow(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const { m, actor, eff } = await this.own(u, id, true);
    if (m.status !== "DRAFT" && m.status !== "SCHEDULED") throw new BadRequestException("This e-mail is not a draft or scheduled");
    const b = parse(messageSchema, { to: m.to, cc: m.cc, bcc: m.bcc, subject: m.subject, html: m.html ?? "", attachmentIds: m.attachmentIds, source: m.source as "ORG" | "PERSONAL" | null, configId: m.configId, replyTo: m.replyTo, includeSignature: false, bidId: m.bidId, purpose: m.purpose, ...stored(m) });
    const p = await this.prepare(u, actor, eff, b, "send");
    const upd = await this.prisma.emailLog.updateMany({ where: { id, status: m.status }, data: { status: "QUEUED", subject: p.subject, html: p.html, attachmentIds: p.ids, conversationId: p.about.conversationId, scheduledAt: null, nextAttemptAt: new Date() } });
    if (!upd.count) throw new BadRequestException("This e-mail was sent or changed in the meantime");
    const r = await this.smtp.deliver(id);
    await this.audit.log(u, r.ok ? "email.sent" : "email.failed", { entityType: "EmailLog", entityId: id, details: { error: r.ok ? undefined : r.error } });
    if (!r.ok && !r.queued) throw new BadRequestException(r.error);
    return { ok: r.ok, queued: !r.ok && r.queued, message: r.ok ? undefined : r.error, status: r.log.status };
  }

  @RequireFeature("smtp", "edit")
  @Post("messages/:id/cancel")
  @HttpCode(200)
  async cancel(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ toDraft: z.boolean().default(false) }), body ?? {});
    const { m } = await this.own(u, id, true);
    const upd = await this.prisma.emailLog.updateMany({ where: { id, status: { in: ["SCHEDULED", "QUEUED", "RETRYING"] } }, data: { status: b.toDraft ? "DRAFT" : "CANCELLED", scheduledAt: null, nextAttemptAt: null } });
    if (!upd.count) throw new BadRequestException(m.status === "SENDING" ? "This e-mail is being sent right now" : "Only scheduled or waiting e-mails can be cancelled");
    await this.audit.log(u, "email.cancelled", { entityType: "EmailLog", entityId: id, details: { toDraft: b.toDraft } });
    return { ok: true };
  }

  /** Tries a failed (or waiting) e-mail again. The send is claimed atomically, so it can never go out twice. */
  @RequireFeature("smtp", "edit")
  @Post("messages/:id/retry")
  @HttpCode(200)
  async retry(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const { m } = await this.own(u, id, true);
    if (m.kind === "ACCOUNT") {
      if (u.level !== "super") throw new ForbiddenException("Only Super Admins can send account e-mails again");
      const r = await this.activation.retry(m, u);
      return { ok: r.ok, queued: !!r.queued, message: r.error, status: r.ok ? "SENT" : r.queued ? "RETRYING" : "FAILED" };
    }
    const upd = await this.prisma.emailLog.updateMany({ where: { id, status: { in: ["FAILED", "RETRYING"] } }, data: { status: "QUEUED", nextAttemptAt: new Date(), attempts: 0, error: null } });
    if (!upd.count) throw new BadRequestException(["SENT", "DELIVERED"].includes(m.status) ? "This e-mail was already sent. Use Resend to send a new copy." : "Only failed e-mails can be retried");
    const r = await this.smtp.deliver(id);
    await this.audit.log(u, r.ok ? "email.retry_sent" : "email.retry_failed", { entityType: "EmailLog", entityId: id, details: { error: r.ok ? undefined : r.error } });
    return { ok: r.ok, queued: !r.ok && r.queued, message: r.ok ? undefined : r.error, status: r.log.status };
  }

  /** Sends a new copy of an e-mail (the original stays as it was). */
  @RequireFeature("smtp", "edit")
  @Post("messages/:id/resend")
  @HttpCode(200)
  async resend(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ idempotencyKey: z.string().min(8).max(100).optional() }), body ?? {});
    const { m, actor, eff } = await this.own(u, id, true);
    if (m.kind === "ACCOUNT") throw new BadRequestException("Account e-mails cannot be resent from here");
    const input = parse(messageSchema, { to: m.to, cc: m.cc, bcc: m.bcc, subject: m.subject, html: m.html ?? (m.text ? `<p>${m.text.replace(/[<>&]/g, "").replace(/\n/g, "<br>")}</p>` : ""), attachmentIds: m.sentById === u.id ? m.attachmentIds : [], source: m.source as "ORG" | "PERSONAL" | null, replyTo: m.replyTo, includeSignature: false, bidId: m.bidId, purpose: m.purpose, conversationId: m.conversationId, chain: m.conversationId ? "continue" : null, followUp: null });
    const p = await this.prepare(u, actor, eff, input, "send");
    const r = await this.smtp.send(this.tid(u), u.id, { to: m.to, cc: m.cc, bcc: m.bcc, subject: p.subject, html: p.html }, { kind: "COMPOSED", attachmentIds: p.ids, source: input.source ?? null, replyTo: p.replyTo, signatureHtml: m.signatureHtml, templateKey: designKey(m), copiedFromId: m.id, idempotencyKey: b.idempotencyKey ?? null, bidId: m.bidId ?? undefined, purpose: p.about.purpose, conversationId: p.about.conversationId });
    await this.audit.log(u, "email.resent", { entityType: "EmailLog", entityId: r.log.id, details: { from: id, error: r.ok ? undefined : r.error } });
    if (!r.ok && !r.queued) throw new BadRequestException(r.error);
    return { ok: r.ok, queued: !r.ok && r.queued, id: r.log.id, status: r.log.status };
  }

  /** Star or archive for this person only, or connect a mail to a bid afterwards. */
  @RequireFeature("smtp", "view")
  @Patch("messages/:id")
  async mark(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ starred: z.boolean().optional(), archived: z.boolean().optional(), bidId: z.string().uuid().nullable().optional(), purpose: z.enum(MAIL_PURPOSE_KEYS as [MailPurpose, ...MailPurpose[]]).optional(), startFollowUps: z.boolean().default(false) }), body);
    const { m } = await this.own(u, id, b.bidId !== undefined); const flip = (l: string[], on?: boolean) => (on === undefined ? l : on ? [...new Set([...l, u.id])] : l.filter((x) => x !== u.id));
    if (b.bidId !== undefined) {
      if (!can(u, "smtp", "edit")) throw new ForbiddenException("You can read e-mail but not change it"); if (m.kind !== "COMPOSED") throw new BadRequestException("Only e-mails written by a person can be connected to a bid");
      if (m.sequenceId || (m.purpose && m.bidId && m.bidId !== b.bidId && m.sentAt)) throw new ConflictException("This e-mail already belongs to the history of a bid");
      const bid = b.bidId ? await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: b.bidId }) }) : null; if (b.bidId && !bid) throw new NotFoundException("Bid not found");
      if (bid && !(await this.outsiders(u, [...m.to, ...m.cc])).client) throw new BadRequestException("This e-mail went to colleagues or vendors, not to the client");
      const saved = await this.prisma.emailLog.update({ where: { id }, data: { bidId: bid?.id ?? null, purpose: bid ? b.purpose ?? "GENERAL" : null, followUpAt: m.sentAt && b.startFollowUps && bid ? null : m.followUpAt ?? new Date() } });
      if (bid && m.sentAt && !["BOUNCED", "FAILED"].includes(m.status)) await this.smtp.connected(saved);
      await this.audit.log(u, "email.linked", { entityType: "EmailLog", entityId: id, details: { bidId: bid?.id ?? null } });
    }
    if (b.starred !== undefined || b.archived !== undefined) await this.prisma.emailLog.update({ where: { id }, data: { starredBy: flip(m.starredBy, b.starred), archivedBy: flip(m.archivedBy, b.archived) } });
    return { ok: true };
  }

  /** Copies an e-mail into a new draft. */
  @RequireFeature("smtp", "edit")
  @Post("messages/:id/duplicate")
  @HttpCode(200)
  async duplicate(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const { m } = await this.own(u, id);
    if (m.kind === "ACCOUNT") throw new BadRequestException("Account e-mails cannot be copied");
    const row = await this.prisma.emailLog.create({ data: {
      tenantId: this.tid(u), sentById: u.id, workspaceId: u.workspaceId, to: m.to, cc: m.cc, bcc: m.bcc, subject: m.subject, kind: "COMPOSED", status: "DRAFT",
      html: m.html ?? (m.text ? `<p>${m.text.replace(/[<>&]/g, "").replace(/\n/g, "<br>")}</p>` : ""), attachmentIds: m.sentById === u.id ? m.attachmentIds : [], replyTo: m.replyTo, signatureHtml: m.signatureHtml, templateKey: designKey(m), source: m.source, copiedFromId: m.id, bidId: m.bidId, purpose: m.purpose, conversationId: m.conversationId,
    } });
    await this.audit.log(u, "email.duplicated", { entityType: "EmailLog", entityId: row.id, details: { from: id } });
    return { id: row.id };
  }

  @RequireFeature("smtp", "edit")
  @Delete("messages/:id")
  async discard(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.own(u, id, true);
    const del = await this.prisma.emailLog.deleteMany({ where: { id, status: { in: ["DRAFT", "CANCELLED"] } } });
    if (!del.count) throw new BadRequestException("Only drafts and cancelled e-mails can be deleted; sent e-mails stay in the history");
    await this.audit.log(u, "email.draft_deleted", { entityType: "EmailLog", entityId: id });
    return { ok: true };
  }

  /** Preview with placeholders filled in (sample values for anything not given) and the signature. */
  @RequireFeature("smtp", "view")
  @Post("preview")
  @HttpCode(200)
  async preview(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ bidId: z.string().uuid().nullable().optional(), to: addressList.optional(), subject: z.string().max(300).default(""), html: z.string().max(500_000).default(""), vars: z.record(z.string(), z.string().max(2000)).default({}), includeSignature: z.boolean().default(true), source: z.enum(["ORG", "PERSONAL"]).nullable().optional(), configId: z.string().uuid().nullable().optional(), templateId: z.string().max(100).nullable().optional(), templateKey: z.string().max(60).nullable().optional(), branding: z.boolean().default(true) }), body);
    const samples = Object.fromEntries(MAIL_PLACEHOLDERS.map((p) => [p.key, p.sample]));
    if (/^INVITE_(PRIMARY|SUPER)/.test(b.templateKey ?? "")) samples.role_name = "Super Admin";
    if (b.templateKey === "INVITE_MEMBER") samples.role_name = "Member";
    const me = await this.prisma.user.findUnique({ where: { id: u.id }, select: { name: true } });
    // Other names of one value are filled first, so that a sample never stands where the real value is known.
    const known = withAliases({ ...(await this.known(u, b.bidId, b.to)), sender_name: me?.name ?? undefined }) as Record<string, string>;
    const needed = renderMailTemplate(b.subject, b.html, { ...known, ...b.vars }).missing;
    // With a bid the preview is the real e-mail: a sample stands only where a value is still needed, not where a text for "empty" exists.
    const fill = b.bidId ? Object.fromEntries(Object.entries(samples).filter(([k]) => needed.includes(k))) : samples;
    const r = renderMailTemplate(b.subject, sanitizeMailHtml(b.html), { ...fill, organization_logo: null, ...withAliases({ ...known, ...b.vars }) });
    let signature: string | null = null;
    if (b.includeSignature) signature = (await this.prisma.mailUserSettings.findUnique({ where: { userId: u.id } }))?.signatureHtml ?? (await this.smtp.resolve(this.tid(u), u.id, { source: b.source ?? null, configId: b.configId, kind: "COMPOSED" })).chain[0]?.signatureHtml ?? null;
    const tenant = await this.prisma.tenant.findUnique({ where: { id: this.tid(u) }, select: { name: true, branding: true } });
    let key = b.templateKey ?? null;
    if (!key && b.templateId) key = b.templateId.startsWith("default:") ? b.templateId.slice(8) : (await this.prisma.mailTemplate.findFirst({ where: { id: b.templateId, tenantId: this.tid(u) }, select: { key: true } }))?.key ?? null;
    const style = brandOf(tenant);
    const look = key ? defaultMailTemplate(key)?.look : undefined;
    const signed = signature ? signMail(r.html, signature) : r.html;
    if (!b.branding) return { subject: r.subject, html: artForScreen(frameMail({ kind: "COMPOSED", templateKey: PLAIN, subject: r.subject }, { html: signed, text: null }, style) ?? ""), unknown: r.unknown, missing: needed, known };
    if (isCompleteMail(signed)) return { subject: r.subject, html: artForScreen(signed), unknown: r.unknown, missing: needed, known };
    // Account e-mails fill the title with the person's details; messages people write themselves use the subject then.
    const vars = look && defaultMailTemplate(key as string)?.category === "ACCOUNT" ? { ...samples, company_name: style.brand, ...b.vars } : {};
    const html = mailLayout(signed, { ...style, look, title: look ? mailTitle(look, vars, r.subject) : undefined, footer: Object.keys(vars).length ? undefined : `Sent by ${style.brand}.` });
    return { subject: r.subject, html: artForScreen(html), unknown: r.unknown, missing: b.bidId ? needed : extractPlaceholders(b.subject, b.html).filter((k) => !(k in b.vars) && !known[k]), known };
  }

  @RequireFeature("smtp", "view")
  @Get("quota")
  async quota(@CurrentUser() u: AuthUser) {
    const { actor, eff } = await mailContext(this.policies, u);
    return { limits: eff.limits, usage: await this.smtp.usage(this.tid(u), actor), suspended: eff.suspended };
  }

  // ------------------------------------------------------------------ personal settings

  @RequireFeature("smtp", "view")
  @Get("settings")
  async settings(@CurrentUser() u: AuthUser) {
    return (await this.prisma.mailUserSettings.findUnique({ where: { userId: u.id } })) ?? { source: "ORG", signatureHtml: null, replyTo: null, confirmBeforeSend: true, copyToMe: false };
  }

  @RequireFeature("smtp", "view")
  @Put("settings")
  async saveSettings(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ source: z.enum(["ORG", "PERSONAL"]).default("ORG"), signatureHtml: z.string().max(20000).nullable().optional(), replyTo: z.string().trim().toLowerCase().email("Enter a valid reply-to address").nullable().optional().or(z.literal("")), confirmBeforeSend: z.boolean().default(true), copyToMe: z.boolean().default(false) }), body);
    const { eff } = await mailContext(this.policies, u);
    if (b.source === "PERSONAL" && eff.mode !== "CHOOSE" && eff.mode !== "PERSONAL") throw new ForbiddenException("Your organisation sends all e-mail through the organisation's SMTP");
    const data = { source: b.source, signatureHtml: b.signatureHtml ? sanitizeMailHtml(b.signatureHtml) : null, replyTo: b.replyTo || null, confirmBeforeSend: b.confirmBeforeSend, copyToMe: b.copyToMe };
    const row = await this.prisma.mailUserSettings.upsert({ where: { userId: u.id }, create: { userId: u.id, tenantId: this.tid(u), ...data }, update: data });
    await this.audit.log(u, "email.settings_updated", { details: { source: b.source, signature: !!data.signatureHtml, replyTo: !!data.replyTo } });
    return row;
  }

  // ------------------------------------------------------------------ templates

  /** Built-in templates (as the organisation edited them), the organisation's shared templates and the person's own. */
  @RequireFeature("smtp", "view")
  @Get("templates")
  async templates(@CurrentUser() u: AuthUser) {
    const { actor, eff } = await mailContext(this.policies, u);
    const rows = await this.prisma.mailTemplate.findMany({ where: { tenantId: this.tid(u) }, orderBy: [{ category: "asc" }, { name: "asc" }] });
    const visible = rows.filter((t) => ((t.doc || isCompleteMail(t.html)) && t.status !== "PUBLISHED" ? false : actor.level === "super") ? t.scope === "ORG" || t.ownerUserId === u.id : (t.scope === "ORG" && t.active && t.sharedWith.includes(actor.level)) || t.ownerUserId === u.id);
    const builtIns = DEFAULT_MAIL_TEMPLATES.map((d) => {
      const custom = rows.find((r) => r.key === d.key && r.scope === "ORG");
      return { id: custom?.id ?? `default:${d.key}`, key: d.key, stage: custom?.stage ?? d.stage ?? null, teamIds: custom?.teamIds ?? [], category: d.category, name: d.name, description: d.description, subject: custom?.subject ?? d.subject, html: custom?.html ?? d.html, active: custom ? custom.active : true, builtIn: true, customised: !!custom, scope: "ORG", sharedWith: custom?.sharedWith ?? ["admin", "member"], ownerUserId: null, updatedAt: custom?.updatedAt ?? null };
    }).filter((t) => actor.level === "super" || (t.active && t.sharedWith.includes(actor.level) && t.category !== "ACCOUNT" && (t.category !== "FOLLOW_UP" || (can(u, "follow_up_templates") && (!t.teamIds.length || t.teamIds.includes(u.workspaceId ?? ""))))));
    const custom = visible.filter((t) => (t.category !== "FOLLOW_UP" || actor.level === "super" || !t.teamIds.length || t.teamIds.includes(u.workspaceId ?? "")) && !t.key || !DEFAULT_MAIL_TEMPLATES.some((d) => d.key === t.key)).map(({ draft: _d, doc, favoriteBy, ...t }) => ({ ...t, designed: !!doc || isCompleteMail(t.html), favorite: favoriteBy.includes(u.id), builtIn: false, customised: false, description: "", mine: t.ownerUserId === u.id }));
    return { templates: [...builtIns, ...custom], placeholders: MAIL_PLACEHOLDERS, canCreate: actor.level === "super" || eff.features.templates, level: actor.level };
  }

  private async templateFor(u: AuthUser, actor: MailActor, id: string) {
    if (id.startsWith("default:")) {
      const d = DEFAULT_MAIL_TEMPLATES.find((t) => `default:${t.key}` === id);
      if (!d) throw new NotFoundException("Template not found");
      return { id, key: d.key, subject: d.subject, html: d.html };
    }
    const t = await this.prisma.mailTemplate.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!t) throw new NotFoundException("Template not found");
    const ok = actor.level === "super" ? t.scope === "ORG" || t.ownerUserId === u.id : t.ownerUserId === u.id || (t.scope === "ORG" && t.active && t.sharedWith.includes(actor.level));
    if (!ok) throw new NotFoundException("Template not found");
    return t;
  }

  private templateSchema = z.object({
    name: z.string().trim().min(2, "Name the template").max(120), /** One of the usual groups, or the name of a group of its own */ category: z.string().trim().min(2, "Name the category").max(40).regex(/^[\p{L}\p{N} _&-]+$/u, "Use letters and numbers").refine((v) => v.toUpperCase() !== "FOLLOW_UP", "Follow-up templates are changed in the Follow-Up Center").default("GENERAL"),
    subject: z.string().trim().min(1, "Add a subject").max(300), html: z.string().min(1, "Write the template").max(200_000),
    key: z.string().max(60).nullable().optional(), sharedWith: z.array(z.enum(["admin", "member"])).default([]), active: z.boolean().default(true),
  });

  private validatePlaceholders(subject: string, html: string) {
    const r = renderMailTemplate(subject, html, {});
    if (r.unknown.length) throw new BadRequestException({ message: `Unknown placeholders: ${r.unknown.map((k) => `{{${k}}}`).join(", ")}. Use the placeholder list.`, fields: [{ path: "html", message: "Unknown placeholder" }] });
  }

  @RequireFeature("smtp", "edit")
  @Post("templates")
  async createTemplate(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(this.templateSchema, body);
    const { actor, eff } = await mailContext(this.policies, u);
    const isSuper = actor.level === "super";
    if (!isSuper && !eff.features.templates) throw new ForbiddenException("Your organisation has not allowed you to create templates");
    this.validatePlaceholders(b.subject, b.html);
    if (b.key) {
      if (!isSuper) throw new ForbiddenException("Only Super Admins can change built-in templates");
      if (!DEFAULT_MAIL_TEMPLATES.some((d) => d.key === b.key && d.category !== "FOLLOW_UP")) throw new BadRequestException("Unknown built-in template");
      if (await this.prisma.mailTemplate.findFirst({ where: { tenantId: this.tid(u), key: b.key, scope: "ORG" } })) throw new BadRequestException("This built-in template was already customised; edit that one");
    }
    const t = await this.prisma.mailTemplate.create({ data: {
      tenantId: this.tid(u), key: b.key ?? null, category: b.key ? DEFAULT_MAIL_TEMPLATES.find((d) => d.key === b.key)!.category : b.category === "ACCOUNT" && !isSuper ? "GENERAL" : b.category,
      name: b.name, subject: b.subject, html: sanitizeMailHtml(b.html), scope: isSuper ? "ORG" : "USER", ownerUserId: isSuper ? null : u.id, workspaceId: actor.workspaceId,
      sharedWith: isSuper ? b.sharedWith : [], active: b.active, createdById: u.id,
    } });
    await this.audit.log(u, "email.template_created", { entityType: "MailTemplate", entityId: t.id, details: { name: t.name, key: t.key, scope: t.scope } });
    return t;
  }

  private async templateGuard(u: AuthUser, id: string) {
    const { actor } = await mailContext(this.policies, u);
    const t = await this.prisma.mailTemplate.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!t) throw new NotFoundException("Template not found");
    if (t.category === "FOLLOW_UP" && t.scope === "ORG") throw new ForbiddenException("Follow-up templates are changed in the Follow-Up Center");
    if (t.scope === "ORG" ? actor.level !== "super" : t.ownerUserId !== u.id) throw new ForbiddenException("You cannot change this template");
    return t;
  }

  @RequireFeature("smtp", "edit")
  @Put("templates/:id")
  async updateTemplate(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const t = await this.templateGuard(u, id);
    if (t.doc || isCompleteMail(t.html)) throw new BadRequestException("This template has its own design. Change it in the Email Design Studio.");
    const b = parse(this.templateSchema, body);
    this.validatePlaceholders(b.subject, b.html);
    const saved = await this.prisma.mailTemplate.update({ where: { id }, data: { name: b.name, subject: b.subject, html: sanitizeMailHtml(b.html), ...(t.key ? {} : { category: b.category }), sharedWith: t.scope === "ORG" ? b.sharedWith : [], active: b.active, status: b.active ? "PUBLISHED" : "DRAFT", updatedById: u.id } });
    await this.audit.log(u, "email.template_updated", { entityType: "MailTemplate", entityId: id, details: { name: b.name, active: b.active, sharedWith: saved.sharedWith } });
    return saved;
  }

  /** Deleting a customised built-in template puts the original back. */
  @RequireFeature("smtp", "edit")
  @Delete("templates/:id")
  async deleteTemplate(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const t = await this.templateGuard(u, id);
    if (t.doc || isCompleteMail(t.html)) throw new BadRequestException("Archive this template in the Email Template Library.");
    await this.prisma.mailTemplate.delete({ where: { id } });
    await this.audit.log(u, "email.template_deleted", { entityType: "MailTemplate", entityId: id, details: { name: t.name, key: t.key } });
    return { ok: true, restoredDefault: !!t.key };
  }

  // ------------------------------------------------------------------ analytics

  /**
   * Accepted means the SMTP server took the message. Delivered, bounced and opened are counted only from provider
   * events or bounce messages SampBidX actually received; without them those numbers stay empty, not guessed.
   */
  @RequireFeature("email_analytics", "view")
  @Get("analytics")
  async analytics(@CurrentUser() u: AuthUser, @Query() q: Record<string, string | undefined>) {
    const tenantId = this.tid(u);
    const to = q.to ? new Date(q.to) : new Date();
    const from = q.from ? new Date(q.from) : new Date(to.getTime() - 29 * 86400_000);
    const { actor } = await mailContext(this.policies, u);
    const where: Prisma.EmailLogWhereInput = {
      AND: [await this.visible(u, actor)], tenantId, createdAt: { gte: from, lte: to }, status: { not: "DRAFT" },
      ...(q.workspaceId ? { workspaceId: q.workspaceId } : {}), ...(q.userId ? { sentById: q.userId } : {}), ...(q.provider ? { provider: q.provider } : {}),
      ...(q.status ? { status: q.status } : {}), ...(q.sender ? { fromEmail: q.sender.toLowerCase() } : {}), ...(q.kind ? { kind: q.kind } : {}),
    };
    const rows = await this.prisma.emailLog.findMany({ where, select: { status: true, kind: true, sentAt: true, deliveredAt: true, bouncedAt: true, openedAt: true, createdAt: true, workspaceId: true, sentById: true, provider: true, fromEmail: true, configId: true }, take: 200_000 });
    const pending = new Set(["QUEUED", "SENDING", "RETRYING", "SCHEDULED"]);
    const totals = { total: rows.length, accepted: 0, delivered: 0, bounced: 0, failed: 0, pending: 0, opened: 0, cancelled: 0 };
    const days = new Map<string, { accepted: number; failed: number; bounced: number; delivered: number }>();
    const bump = <K extends string>(m: Map<K, Record<string, number>>, k: K, f: string) => { const x = m.get(k) ?? { total: 0, accepted: 0, failed: 0, bounced: 0, delivered: 0 }; x.total++; if (f) x[f] = (x[f] ?? 0) + 1; m.set(k, x); };
    const byWs = new Map<string, Record<string, number>>(), byUser = new Map<string, Record<string, number>>(), byProvider = new Map<string, Record<string, number>>(), bySender = new Map<string, Record<string, number>>(), byKind = new Map<string, Record<string, number>>();
    for (let d = new Date(from); d <= to; d = new Date(d.getTime() + 86400_000)) days.set(d.toISOString().slice(0, 10), { accepted: 0, failed: 0, bounced: 0, delivered: 0 });
    for (const r of rows) {
      let f = "";
      if (r.sentAt) { totals.accepted++; f = "accepted"; }
      if (r.deliveredAt) totals.delivered++;
      if (r.bouncedAt || r.status === "BOUNCED") { totals.bounced++; f = "bounced"; }
      if (r.openedAt) totals.opened++;
      if (r.status === "FAILED") { totals.failed++; f = "failed"; }
      if (pending.has(r.status)) totals.pending++;
      if (r.status === "CANCELLED") totals.cancelled++;
      const day = days.get((r.sentAt ?? r.createdAt).toISOString().slice(0, 10));
      if (day) { if (r.sentAt) day.accepted++; if (r.status === "FAILED") day.failed++; if (r.bouncedAt) day.bounced++; if (r.deliveredAt) day.delivered++; }
      bump(byWs, r.workspaceId ?? "super", f); bump(byUser, r.sentById ?? "system", f); bump(byProvider, r.provider ?? "—", f); bump(bySender, r.fromEmail ?? "—", f); bump(byKind, r.kind, f);
      if (r.deliveredAt) { byWs.get(r.workspaceId ?? "super")!.delivered++; byProvider.get(r.provider ?? "—")!.delivered++; }
    }
    const scope = await workspaceScope(this.prisma, u);
    const [wsNames, userNames, configs] = await Promise.all([
      this.prisma.workspace.findMany({ where: { tenantId, ...(scope ? { id: { in: scope } } : {}) }, select: { id: true, name: true } }),
      this.prisma.user.findMany({ where: { tenantId, ...(scope ? { OR: [{ workspaceId: { in: scope } }, { id: u.id }] } : {}) }, select: { id: true, name: true, email: true } }),
      this.prisma.smtpConfig.findMany({ where: { tenantId, ...(scope ? { OR: [{ scope: "ORG" }, { workspaceId: { in: scope } }, { ownerUserId: u.id }] } : {}) } }),
    ]);
    const ws = new Map(wsNames.map((w) => [w.id, w])); const us = new Map(userNames.map((x) => [x.id, x]));
    const list = (m: Map<string, Record<string, number>>, label: (k: string) => string) => [...m.entries()].map(([k, v]) => ({ key: k, label: label(k), ...v } as { key: string; label: string; total: number } & Record<string, number | string>)).sort((a, b) => b.total - a.total).slice(0, 50);
    const attempted = totals.accepted + totals.failed;
    const evidence = configs.some((c) => c.eventTokenHash) || rows.some((r) => r.deliveredAt || r.bouncedAt);
    const since7 = new Date(Date.now() - 7 * 86400_000);
    const health = await Promise.all(configs.map(async (c) => ({
      id: c.id, name: c.name, scope: c.scope, provider: c.provider, status: c.status, active: c.active, isDefault: c.isDefault, lastTestedAt: c.lastTestedAt, lastError: c.scope === "USER" ? null : c.lastError,
      owner: c.ownerUserId ? us.get(c.ownerUserId)?.name ?? null : null, events: !!c.eventTokenHash,
      sent7: await this.prisma.emailLog.count({ where: { configId: c.id, sentAt: { gte: since7 } } }), failed7: await this.prisma.emailLog.count({ where: { configId: c.id, status: "FAILED", updatedAt: { gte: since7 } } }),
    })));
    return {
      range: { from, to }, totals,
      rates: { acceptance: attempted ? totals.accepted / attempted : null, delivery: evidence && totals.accepted ? totals.delivered / totals.accepted : null, bounce: evidence && totals.accepted ? totals.bounced / totals.accepted : null, open: totals.opened && totals.accepted ? totals.opened / totals.accepted : null },
      evidence,
      daily: [...days.entries()].map(([day, v]) => ({ day, ...v })),
      byWorkspace: list(byWs, (k) => (k === "super" ? "No team / system" : ws.get(k)?.name ?? "Removed team")),
      byUser: list(byUser, (k) => (k === "system" ? "SampBidX (account e-mails)" : us.get(k)?.name ?? "Former user")),
      byProvider: list(byProvider, (k) => k), bySender: list(bySender, (k) => k), byKind: list(byKind, (k) => k),
      health,
      filters: { workspaces: wsNames, users: userNames.map((x) => ({ id: x.id, name: x.name })), providers: [...new Set(configs.map((c) => c.provider))], senders: [...new Set(configs.map((c) => c.fromEmail).filter(Boolean))] },
    };
  }
}
