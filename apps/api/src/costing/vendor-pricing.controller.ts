import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, HttpException, HttpStatus, NotFoundException, Param, Post, Query } from "@nestjs/common";
import type { EmailLog, Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import {
  attachmentAllowed, escapeHtml, fxConvert, htmlToText, renderMailTemplate, requestState, REQUEST_STATES, sanitizeForVendors, splitEmails, STANDARD_REMINDERS, isEmail, VENDOR_TEMPLATES, withAliases, type EffectiveFeature,
} from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { can, mayDo, type AuthUser } from "../common/context";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { bidWhere } from "../common/scope";
import { parse, z } from "../common/zod";
import { VendorDeskController } from "../dashboards/vendor-desk.controller";
import { MailAutomationService } from "../design/automations";
import { MailDataService } from "../design/mail-data";
import { FilesService } from "../files/files.service";
import { chainFromEml } from "../followups/conversations";
import { FxService } from "../fx/fx";
import { OwnershipService } from "../ops/ownership.guard";
import { ProcurementController, quoteSchema } from "../procurement/procurement.controller";
import { ProcurementService } from "../procurement/procurement.service";
import { formBody, reminderBody } from "../quotes/bodies";
import { QuotesService } from "../quotes/quotes.service";
import { artForScreen, brandOf, frameMail, PLAIN, signMail } from "../smtp/frame";
import { MailPolicyService } from "../smtp/policy";
import { sanitizeMailHtml } from "../smtp/sanitize";
import { mailContext } from "../smtp/smtp.controller";
import { SmtpService } from "../smtp/smtp.service";
import { CostingService, partLabel, partsOf } from "./costing.service";
import { priceQuery } from "@sampbidx/core";
import { OPEN_FOR_COSTING } from "./costing.controller";

const KINDS = { REQUEST: "Pricing request", REMINDER: "Reminder", REVISION: "Request for a revised quotation", CLARIFICATION: "Question" } as const;
type Kind = keyof typeof KINDS;
const kinds = z.enum(Object.keys(KINDS) as [Kind, ...Kind[]]);
const addresses = z.union([z.string(), z.array(z.string())]).optional().transform((v) => splitEmails(v ?? []));
const mailBody = z.object({
  inviteIds: z.array(z.string().uuid()).min(1, "Choose at least one vendor").max(50), kind: kinds.default("REQUEST"), subject: z.string().trim().min(1, "Add a subject").max(300), html: z.string().min(1, "Write a message").max(200_000), cc: addresses, bcc: addresses,
  /** Only for a request to one vendor */ to: z.string().trim().toLowerCase().email("Enter a valid e-mail address").optional(), message: z.string().trim().max(4000).optional(), attachmentIds: z.array(z.string().uuid()).max(20).default([]), templateKey: z.string().max(60).nullable().optional(),
  branding: z.boolean().default(true), signature: z.boolean().default(true),
});
type MailBody = z.infer<typeof mailBody>;
const need = z.object({ country: z.string().length(2).toUpperCase(), sampleSize: z.number().int().min(0).max(10_000_000).default(0), loi: z.number().min(0).max(600).nullable().optional(), ir: z.number().min(0).max(100).nullable().optional(), audience: z.string().max(500).optional(), notes: z.string().max(2000).optional() });
type Invite = Awaited<ReturnType<CostingService["invites"]>>[number];
const FAILED = ["FAILED", "BOUNCED", "CANCELLED"];

/**
 * Vendor-Assisted Pricing inside a bid. It works on the same vendors, requests and quotations as Vendor Management, so
 * nothing is kept twice. What it adds: its own permissions, the e-mail composer, answers and the comparison for the costing.
 */
@RequireFeature("vendor_pricing", "view")
@Controller("bids/:id/vendor-pricing")
export class VendorPricingController {
  constructor(private prisma: PrismaService, private audit: AuditService, private costing: CostingService, private buying: ProcurementController, private portal: ProcurementService, private desk: VendorDeskController, private own: OwnershipService, private fx: FxService, private smtp: SmtpService, private policies: MailPolicyService, private data: MailDataService, private files: FilesService, private automations: MailAutomationService, private quotes: QuotesService) {}

  private allow(u: AuthUser, action: "create" | "import" | "manage" | "edit", text: string) { if (!mayDo(u, "vendor_pricing", action)) throw new ForbiddenException(text); }
  /** After the checks here the shared code of Vendor Management does the work, for people who have this feature and not the other one. */
  private buyer(u: AuthUser): AuthUser { const full: EffectiveFeature = { ...(u.access.vendor_pricing as EffectiveFeature), level: "full", actions: undefined }; return { ...u, access: { ...u.access, procurement: full, vendor_dashboard: full } }; }

  private async load(u: AuthUser, id: string, write = false) {
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), include: { countries: { orderBy: { country: "asc" } }, client: { include: { contacts: true } } } });
    if (!bid) throw new NotFoundException("Bid not found"); if (write) await this.own.assertBid(u, id); return bid;
  }
  private async invite(tenantId: string, bidId: string, id: string) { const i = (await this.costing.invites(tenantId, bidId)).find((x) => x.id === id); if (!i) throw new NotFoundException("Vendor request not found"); return i; }
  private log(u: AuthUser, action: string, inv: { id: string }, bidId: string, details: object) { return this.audit.log(u, action, { entityType: "VendorInvite", entityId: inv.id, details: { bidId, ...details } }); }

  // ---------------------------------------------------------------- The section on the bid
  @Get()
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const bid = await this.load(u, id); const tenantId = bid.tenantId; const invites = await this.costing.invites(tenantId, id);
    const [vendors, mails, entries, table, scores] = await Promise.all([
      this.prisma.company.findMany({ where: { id: { in: invites.map((i) => i.vendorId) } }, select: { id: true, code: true, name: true, logoUrl: true, country: true, qualityScore: true, deliveryScore: true, archivedAt: true, contacts: { where: { status: "ACTIVE" }, select: { id: true, name: true, designation: true, email: true, phone: true, isPrimary: true } } } }),
      this.prisma.emailLog.findMany({ where: { id: { in: invites.map((i) => i.mailId).filter((x): x is string => !!x) } }, select: { id: true, status: true, error: true, subject: true, sentAt: true, deliveredAt: true, createdAt: true } }),
      this.prisma.negotiationEntry.findMany({ where: { tenantId, inviteId: { in: invites.map((i) => i.id) } }, orderBy: { createdAt: "asc" } }), this.fx.table(tenantId), this.desk.scoresFor(u),
    ]);
    const compare = can(u, "vendor_compare"); const chosen = new Set(this.costing.plan("VENDOR", (await this.prisma.costSheet.findUnique({ where: { bidId: id }, select: { plans: true } }))?.plans).quotes.map((q) => q.quoteId));
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set([...entries.map((e) => e.byUserId), ...invites.flatMap((i) => i.quotes.map((q) => q.enteredById))].filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const files = new Map((await this.files.meta([...new Set([...invites.flatMap((i) => [...i.vendorRfq.attachmentIds, ...i.quotes.flatMap((q) => q.attachmentIds)]), ...entries.flatMap((e) => e.attachmentIds)])])).map((f) => [f.id, f])); const list = (ids: string[]) => ids.flatMap((x) => files.get(x) ?? []);
    const into = (v: string, from: string) => (from === bid.currency ? new Decimal(v).toFixed(2) : fxConvert(v, from, bid.currency, table));
    const rows = invites.map((i) => {
      const mail = mails.find((m) => m.id === i.mailId) ?? null; const v = vendors.find((x) => x.id === i.vendorId); const dueAt = i.dueAt ?? i.vendorRfq.deadline; const state = this.state(i, mail);
      return {
        id: i.id, requestId: i.vendorRfqId, vendor: v ? { id: v.id, code: v.code, name: v.name, logoUrl: v.logoUrl, country: v.country, score: scores.get(v.id) ?? null, quality: v.qualityScore, contacts: v.contacts } : null, email: i.email, contactName: i.contactName, countries: i.countries, channel: i.channel, state, label: REQUEST_STATES[state], dueAt, sentAt: i.emailedAt ?? (i.vendorRfq.status === "DRAFT" ? null : i.sentAt), viewedAt: i.viewedAt, respondedAt: i.respondedAt, declineReason: i.declineReason,
        mail: mail ? { id: mail.id, status: mail.status, error: mail.error, subject: mail.subject, sentAt: mail.sentAt } : null, responseHours: i.respondedAt && i.sentAt ? Math.max(0, Math.round((+i.respondedAt - +i.sentAt) / 360_000) / 10) : null, chosen: i.quotes.some((q) => chosen.has(q.id)),
        quotes: i.quotes.map((q) => { const f = this.costing.figures(q, i.vendorRfq.requirements); return {
          id: q.id, version: q.version, reference: q.reference, currency: q.currency, at: q.createdAt, source: q.source, channel: q.channel, by: q.enteredById ? people.get(q.enteredById) ?? null : null, parts: f?.parts ?? [], net: f?.net ?? null, additional: f?.additional ?? null, tax: f?.tax ?? null, gross: f?.gross ?? null, taxPercent: q.taxPercent?.toString() ?? null, taxIncluded: q.taxIncluded,
          inBid: f ? { net: into(f.net, q.currency), additional: into(f.additional, q.currency), tax: into(f.tax, q.currency), gross: into(f.gross, q.currency) } : null, timelineDays: q.timelineDays, deliveryTimeline: q.deliveryTimeline, paymentTerms: q.paymentTerms, validUntil: q.validUntil, notes: q.notes, items: q.items, additionalCharges: q.additionalCharges?.toString() ?? null, totalCost: q.totalCost?.toString() ?? null, files: list(q.attachmentIds), chosen: chosen.has(q.id),
        }; }),
        history: entries.filter((e) => e.inviteId === i.id).map((e) => ({ id: e.id, kind: e.kind, note: e.note, at: e.createdAt, by: e.byVendor ? v?.name ?? "Vendor" : e.byUserId ? people.get(e.byUserId) ?? null : null, amount: e.amount?.toString() ?? null, currency: e.currency, files: list(e.attachmentIds) })),
      };
    });
    const r = { create: mayDo(u, "vendor_pricing", "create"), several: mayDo(u, "vendor_pricing", "import"), send: mayDo(u, "vendor_pricing", "manage"), record: mayDo(u, "vendor_pricing", "edit"), compare, choose: mayDo(u, "vendor_compare", "approve"), addVendor: mayDo(u, "vendors", "create") };
    const seen = new Map(invites.map((i) => [i.vendorRfqId, i.vendorRfq]));
    return { currency: bid.currency, open: OPEN_FOR_COSTING.includes(bid.status), canEdit: await this.own.mayWrite(u, { rfqId: bid.rfqId, ownerId: bid.ownerId }), rights: r, requests: [...seen.values()].map((q) => ({ id: q.id, ref: q.ref, title: q.title, brief: q.brief, deadline: q.deadline, status: q.status, requirements: q.requirements, methodology: q.methodology, files: list(q.attachmentIds) })), invites: rows };
  }
  private state(i: Invite, mail: Pick<EmailLog, "status"> | null) { return requestState({ requestStatus: i.vendorRfq.status, status: i.status, phase: i.phase, email: i.email, mail: mail?.status ?? null, sent: i.vendorRfq.status !== "DRAFT" && (!!i.emailedAt || i.channel !== "EMAIL" || !!i.viewedAt), viewed: !!i.viewedAt, quotes: i.quotes.length, dueAt: i.dueAt ?? i.vendorRfq.deadline, cancelled: !!i.cancelledAt }); }

  /** The vendor directory, searched and filtered inside the bid. */
  @Get("vendors")
  async vendors(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query() q: Record<string, string>) {
    await this.load(u, id); if (!can(u, "vendors")) throw new ForbiddenException("You cannot open the vendor directory"); const r = await this.desk.list(this.buyer(u), { status: "ACTIVE", ...q, pageSize: String(Math.min(60, Number(q.pageSize) || 24)) });
    // How vendors perform belongs to the comparison, and so to the people who may compare.
    return can(u, "vendor_compare") ? r : { ...r, items: r.items.map((x) => ({ ...x, stats: null, score: null, responseRate: null })) };
  }
  @Get("vendors/:vendorId")
  async vendor(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("vendorId") vendorId: string) {
    await this.load(u, id); if (!can(u, "vendors")) throw new ForbiddenException("You cannot open the vendor directory"); const v = await this.desk.one(this.buyer(u), vendorId);
    // Only quotations of bids this person may open.
    const past = await this.prisma.vendorInvite.findMany({ where: { tenantId: v.tenantId, vendorId, quotes: { some: {} } }, include: { vendorRfq: true, quotes: { orderBy: { version: "desc" }, take: 1 } }, orderBy: { respondedAt: "desc" }, take: 40 }); const bids = new Map((await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { id: { in: past.map((x) => x.vendorRfq.bidId) } }), select: { id: true, ref: true, title: true } })).map((b) => [b.id, b]));
    return { ...v, quotations: past.flatMap((x) => { const b = bids.get(x.vendorRfq.bidId); const q = x.quotes[0]; return b ? [{ bid: b, ref: x.vendorRfq.ref, at: q.createdAt, currency: q.currency, net: this.costing.figures(q, x.vendorRfq.requirements)?.net ?? null, selected: x.status === "SELECTED" }] : []; }).slice(0, 12) };
  }
  /** Adds a vendor to Vendor Management without leaving the bid. A twin by name, website or e-mail is shown first. */
  @Post("vendors")
  async addVendor(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    await this.load(u, id, true); if (!mayDo(u, "vendors", "create")) throw new ForbiddenException("You do not have permission to add vendors. Ask an Admin to add this vendor, then choose it here."); const v = await this.desk.create({ ...this.buyer(u), access: { ...this.buyer(u).access, vendors: { ...(u.access.vendors as EffectiveFeature), level: "full", actions: undefined } } }, body); return { id: v.id, code: v.code, name: v.name };
  }

  // ---------------------------------------------------------------- Requests
  /** What a new request starts with, taken from the bid. Client names and contacts are already out. */
  @Get("draft")
  async draft(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    this.allow(u, "create", "You do not have permission to ask vendors"); const bid = await this.load(u, id); const d = await this.buying.draft(this.buyer(u), { bidId: id }); const conf = this.buying.confidential(bid); const s = bid.masterSpec as Record<string, unknown>;
    const day = 86400_000; const due = bid.dueAt && +bid.dueAt > Date.now() + 2 * day ? new Date(Math.max(Date.now() + day, +bid.dueAt - day)) : new Date(Date.now() + 2 * day); const parts = partsOf(bid); const own = [...new Set(parts.map((x) => String(x.values.methodology ?? "")).filter(Boolean))].join(", ").slice(0, 500);
    // Work that is no survey has no LOI or IR: every service is named with its quantity.
    const wanted = parts.filter((x) => x.values.svc).map((x) => `${partLabel(x)}: ${priceQuery(x).qty ?? "to be agreed"} ${String(x.values.unit ?? "")}`.trim()).join("\n"); const brief = [d.brief, wanted ? sanitizeForVendors(wanted, conf).text : ""].filter(Boolean).join("\n\n");
    return { title: sanitizeForVendors(bid.title, conf).text.replaceAll("[the client]", "").replace(/\s+/g, " ").trim() || d.title, brief, removed: d.removed.length, requirements: d.requirements, deadline: due, methodology: own || null, deliverables: typeof s.deliverables === "string" ? sanitizeForVendors(s.deliverables, conf).text : "", timeline: typeof s.timeline === "string" ? sanitizeForVendors(s.timeline, conf).text : "" };
  }

  /** Prepares one request for the chosen vendors. Nothing is sent yet. */
  @Post("requests")
  async create(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.allow(u, "create", "You do not have permission to ask vendors"); const bid = await this.load(u, id, true);
    const b = parse(z.object({ /** Empty: the vendors come through a link */ vendorIds: z.array(z.string().uuid()).max(300).transform((v) => [...new Set(v)]), openToLinks: z.boolean().default(false), form: formBody.optional(), reminders: reminderBody.optional(), revisions: z.enum(["FREE", "ON_REQUEST"]).optional(), deliverables: z.string().trim().max(5000).optional(), timeline: z.string().trim().max(2000).optional(), title: z.string().trim().min(3, "Give the request a title").max(200), brief: z.string().max(20_000).default(""), requirements: z.array(need).min(1, "Add at least one country").max(200), deadline: z.coerce.date(), methodology: z.string().trim().max(500).nullable().optional(), attachmentIds: z.array(z.string().uuid()).max(20).default([]), /** Add the vendors to a request that exists */ requestId: z.string().uuid().optional() }).refine((v) => v.openToLinks || v.vendorIds.length, { path: ["vendorIds"], message: "Choose at least one vendor" }), body); if (b.openToLinks) { if (!mayDo(u, "vendor_links", "create")) throw new ForbiddenException("You do not have permission to create quotation links"); this.allow(u, "import", "You can ask one vendor for this bid. Asking several vendors needs another permission."); }
    if (!OPEN_FOR_COSTING.includes(bid.status)) throw new ConflictException("Vendors can be asked while the price of the bid is still open. Create a revision to ask again.");
    const now = await this.costing.invites(bid.tenantId, id); if (new Set([...now.filter((i) => !i.cancelledAt).map((i) => i.vendorId), ...b.vendorIds]).size > 1) this.allow(u, "import", "You can ask one vendor for this bid. Asking several vendors needs another permission.");
    const open = now.filter((i) => b.vendorIds.includes(i.vendorId) && !i.cancelledAt && ["INVITED", "VIEWED"].includes(i.status) && !["CANCELLED", "CLOSED"].includes(i.vendorRfq.status));
    if (open.length) { const names = await this.prisma.company.findMany({ where: { id: { in: open.map((i) => i.vendorId) } }, select: { name: true } }); throw new ConflictException({ message: `There is already an open request for ${names.map((n) => n.name).join(", ")}. Continue with it in the list below.`, inviteIds: open.map((i) => i.id) }); }
    const attachmentIds = await this.files.ownIds(u, "procurement", b.attachmentIds); const me = this.buyer(u); let requestId = b.requestId ?? null; let removed = 0;
    if (requestId && !now.some((i) => i.vendorRfqId === requestId)) throw new NotFoundException("Vendor request not found");
    if (!requestId) { const r = await this.buying.create(me, { bidId: id, title: b.title, brief: b.brief, requirements: b.requirements, deadline: b.deadline, methodology: b.methodology, attachmentIds }); requestId = r.id; removed = r.removed.length;
      const conf = this.buying.confidential(bid); const clean = (v?: string) => (v ? sanitizeForVendors(v, conf).text : null);
      if (b.form) await this.prisma.vendorRfq.update({ where: { id: r.id }, data: { form: b.form as Prisma.InputJsonValue, reminders: (b.reminders ?? STANDARD_REMINDERS) as unknown as Prisma.InputJsonValue, revisions: b.revisions ?? "ON_REQUEST", deliverables: clean(b.deliverables), timeline: clean(b.timeline) } }); }
    // Added to a request that is out already, a vendor still gets the e-mail from the composer and not by itself.
    if (!b.vendorIds.length) { await this.audit.log(u, "vendor_pricing.request_prepared", { entityType: "bid", entityId: id, rfqId: bid.rfqId, details: { requestId, vendors: [] } }); return { requestId, inviteIds: [], skipped: [], removed }; }
    const r = await this.buying.invite(me, requestId, { vendors: b.vendorIds.map((vendorId) => ({ vendorId })) }, true);
    const invites = await this.prisma.vendorInvite.findMany({ where: { vendorRfqId: requestId, vendorId: { in: b.vendorIds } }, select: { id: true } });
    if (!invites.length) { if (!b.requestId) await this.prisma.vendorRfq.delete({ where: { id: requestId } }); throw new BadRequestException(`These vendors cannot be asked: ${r.skipped.join(", ")}. Each vendor needs an active record with an e-mail address.`); }
    await this.audit.log(u, "vendor_pricing.request_prepared", { entityType: "bid", entityId: id, rfqId: bid.rfqId, details: { requestId, vendors: b.vendorIds, skipped: r.skipped } });
    return { requestId, inviteIds: invites.map((i) => i.id), skipped: r.skipped, removed };
  }

  // ---------------------------------------------------------------- E-mails, one for each vendor
  /** Templates and what this person may do in the composer. */
  @Get("mail")
  async templates(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("inviteId") inviteId?: string) {
    const bid = await this.load(u, id); const mailId = inviteId ? (await this.invite(bid.tenantId, id, inviteId)).mailId : null; const draft = mailId ? await this.prisma.emailLog.findFirst({ where: { id: mailId, status: "DRAFT", sentById: u.id }, select: { id: true, subject: true, html: true, cc: true, bcc: true, attachmentIds: true, templateKey: true } }) : null; const { actor, eff } = await mailContext(this.policies, u); const rows = await this.prisma.mailTemplate.findMany({ where: { tenantId: bid.tenantId, active: true, OR: [{ ownerUserId: u.id }, { scope: "ORG" }] } });
    const mine = rows.filter((t) => t.ownerUserId === u.id || actor.level === "super" || t.sharedWith.includes(actor.level)); const ready = VENDOR_TEMPLATES.map((t) => { const own = rows.find((r) => r.key === t.key && r.scope === "ORG"); return { key: t.key, id: own?.id ?? `default:${t.key}`, name: t.name, description: t.description, subject: own?.subject ?? t.subject, html: own?.html ?? t.html }; });
    return { templates: [...ready, ...mine.filter((t) => !t.key && t.category === "VENDOR").map((t) => ({ key: null, id: t.id, name: t.name, description: "Your own template", subject: t.subject, html: t.html }))], connected: await this.portal.smtpReady(bid.tenantId), allowed: eff.features.compose && !eff.suspended && mayDo(u, "vendor_pricing", "manage"), attachments: eff.features.attachments, maxMb: eff.limits.maxAttachmentMb, from: u.email, draft: draft ? { subject: draft.subject, html: draft.html, cc: draft.cc, bcc: draft.bcc, templateKey: draft.templateKey, files: await this.files.meta(draft.attachmentIds) } : null };
  }

  /** One finished message for one vendor. Everything is checked for this vendor alone. */
  private async write(u: AuthUser, bid: Awaited<ReturnType<VendorPricingController["load"]>>, inv: Invite, b: MailBody) {
    const vars = withAliases({ ...(await this.data.organisation(bid.tenantId)), ...(await this.data.sender(u.id)), ...(await this.data.invite(bid.tenantId, inv.id, this.portal.linkFor(inv))), ...(b.message ? { message: b.message } : {}) });
    return renderMailTemplate(b.subject, sanitizeMailHtml(b.html), vars);
  }
  private async signature(u: AuthUser) { return (await this.prisma.mailUserSettings.findUnique({ where: { userId: u.id } }))?.signatureHtml ?? (await this.smtp.resolve(u.tenantId as string, u.id, { kind: "COMPOSED" })).chain[0]?.signatureHtml ?? null; }
  /** Words that must not reach a vendor: the client, its people, and every other vendor of this bid. */
  private async leaks(bid: Awaited<ReturnType<VendorPricingController["load"]>>, inv: Invite, text: string) {
    const others = (await this.costing.invites(bid.tenantId, bid.id)).filter((i) => i.vendorId !== inv.vendorId); const [names, mine] = await Promise.all([this.prisma.company.findMany({ where: { id: { in: others.map((i) => i.vendorId) } }, select: { name: true } }), this.prisma.company.findUnique({ where: { id: inv.vendorId }, select: { name: true } })]);
    const own = (mine?.name ?? "").toLowerCase(); const words = [bid.client.name, ...bid.client.contacts.map((c) => c.name), ...bid.client.contacts.map((c) => c.email ?? ""), bid.client.website?.replace(/^https?:\/\/(www\.)?/, "").split("/")[0] ?? "", ...names.map((n) => n.name)].map((w) => w.trim()).filter((w) => w.length >= 3 && !own.includes(w.toLowerCase()));
    const low = ` ${text.toLowerCase()} `; return [...new Set(words.filter((w) => new RegExp(`(^|[^\\p{L}\\p{N}])${w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}\\p{N}]|$)`, "u").test(low)))];
  }

  @Post("mail/preview")
  @HttpCode(200)
  async preview(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(mailBody.extend({ subject: z.string().max(300).default(""), html: z.string().max(200_000).default("") }), body); const bid = await this.load(u, id); const inv = await this.invite(bid.tenantId, id, b.inviteIds[0]); const r = await this.write(u, bid, inv, b);
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: bid.tenantId }, select: { name: true, branding: true } }); const sign = b.signature ? await this.signature(u) : null;
    // The vendor's personal link is not shown to people who only look.
    const html = frameMail({ kind: "VENDOR_RFQ", templateKey: b.branding ? b.templateKey ?? null : PLAIN, subject: r.subject }, { html: sign ? signMail(r.html, sign) : r.html, text: null }, brandOf(tenant)) ?? "";
    return { subject: r.subject, html: artForScreen(html).replaceAll(escapeHtml(this.portal.linkFor(inv)), "#"), missing: r.missing, unknown: r.unknown, leaks: await this.leaks(bid, inv, `${r.subject} ${r.text}`), to: b.to ?? inv.email };
  }

  /** Sends or stores the e-mails. The same key never sends twice, and a vendor's failed e-mail does not stop the others. */
  @Post("mail")
  @HttpCode(200)
  async send(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.allow(u, "manage", "You do not have permission to send e-mails to vendors"); const b = parse(mailBody.extend({ action: z.enum(["send", "draft"]).default("send"), key: z.string().min(8).max(60) }), body); const bid = await this.load(u, id, true); const { actor, eff } = await mailContext(this.policies, u);
    if (!eff.features.compose) throw new ForbiddenException("Your organisation has not allowed you to send e-mail from SampBidX"); if (eff.suspended && b.action === "send") throw new ForbiddenException(eff.suspended);
    const all = await this.costing.invites(bid.tenantId, id); const chosen = [...new Set(b.inviteIds)].map((x) => { const i = all.find((y) => y.id === x); if (!i) throw new NotFoundException("Vendor request not found"); return i; });
    if (b.to && chosen.length > 1) throw new BadRequestException("Another address can be used for one vendor at a time");
    const copies = [...b.cc, ...b.bcc]; const bad = copies.filter((e) => !isEmail(e)); if (bad.length) throw new BadRequestException({ message: `Check these addresses: ${bad.join(", ")}`, fields: [{ path: "cc", message: "Not a valid e-mail address" }] });
    // Nobody outside the vendor and the own organisation reads along by mistake.
    const known = await this.prisma.contact.findMany({ where: { tenantId: bid.tenantId, email: { in: [...copies, ...(b.to ? [b.to] : [])], mode: "insensitive" } }, select: { email: true, companyId: true, company: { select: { name: true } } } });
    for (const i of chosen) { const alien = known.find((c) => c.companyId !== i.vendorId); if (alien) throw new BadRequestException({ message: `${alien.email} belongs to ${alien.company.name}. Vendors and clients never see each other's e-mails.`, fields: [{ path: "cc", message: "Belongs to another company" }] }); }
    if (b.attachmentIds.length && !eff.features.attachments) throw new ForbiddenException("Your organisation has not allowed attachments");
    const own = await this.files.ownIds(u, "procurement", b.attachmentIds.filter((x) => !chosen.every((i) => i.vendorRfq.attachmentIds.includes(x)))); const ids = [...new Set([...own, ...b.attachmentIds.filter((x) => chosen.every((i) => i.vendorRfq.attachmentIds.includes(x)))])];
    const files = await this.files.meta(ids); const platform = await this.policies.platform(); const blocked = files.filter((f) => !attachmentAllowed(f.name, platform.blockedExtensions)); if (blocked.length) throw new BadRequestException(`These files cannot be e-mailed: ${blocked.map((f) => f.name).join(", ")}`);
    if (files.reduce((s, f) => s + f.size, 0) > eff.limits.maxAttachmentMb * 1048576) throw new BadRequestException(`Attachments can be at most ${eff.limits.maxAttachmentMb} MB in total`);

    // Every message is checked before the first one goes out.
    const ready: { inv: Invite; subject: string; html: string }[] = [];
    for (const inv of chosen) {
      if (b.action === "send") {
        if (inv.cancelledAt || ["CANCELLED"].includes(inv.vendorRfq.status)) throw new ConflictException("This request was cancelled"); if (inv.status === "DECLINED") throw new ConflictException("This vendor has withdrawn");
        if (b.kind === "REQUEST" && (inv.dueAt ?? inv.vendorRfq.deadline) <= new Date()) throw new BadRequestException("The deadline of this request has passed. Set a new one first.");
        if (["REVISION"].includes(b.kind) && !inv.quotes.length) throw new BadRequestException("This vendor has not sent a quotation yet");
      }
      const r = await this.write(u, bid, inv, b);
      if (b.action === "send") {
        const open = [...new Set([...r.unknown, ...r.missing])]; if (open.length) throw new BadRequestException({ message: `Fill in or remove these placeholders before sending: ${open.map((k) => `{{${k}}}`).join(", ")}`, missing: open });
        const leak = await this.leaks(bid, inv, `${r.subject} ${htmlToText(r.html)}`); if (leak.length) throw new BadRequestException({ message: `This e-mail names ${leak.join(", ")}. Vendors must not see the client or other vendors. Take it out first.`, leaks: leak });
      }
      ready.push({ inv, subject: b.action === "send" ? r.subject : b.subject, html: b.action === "send" ? r.html : sanitizeMailHtml(b.html) });
    }
    if (b.action === "send") { const q = await this.smtp.quotaProblem(bid.tenantId, actor, ready.length * (1 + copies.length), "COMPOSED"); if (q) throw new HttpException({ message: q.message, retryAt: q.retryAt }, HttpStatus.TOO_MANY_REQUESTS); if (!(await this.portal.smtpReady(bid.tenantId))) throw new BadRequestException("No working mail connection. Connect SMTP under Email first, or record the vendor's answer by hand."); }
    const signatureHtml = b.signature ? await this.signature(u) : null; const results: { inviteId: string; ok: boolean; status: string; error: string | null }[] = [];
    for (const { inv, subject, html } of ready) {
      const earlier = await this.prisma.emailLog.findUnique({ where: { sentById_idempotencyKey: { sentById: u.id, idempotencyKey: `${b.key}:${inv.id}` } }, select: { id: true } });
      const r = await this.smtp.send(bid.tenantId, u.id, { to: [b.to ?? inv.email], cc: b.cc, bcc: b.bcc, subject, html }, { kind: b.kind === "REMINDER" ? "VENDOR_REMINDER" : "VENDOR_RFQ", bidId: id, attachmentIds: ids, templateKey: b.branding ? b.templateKey ?? null : PLAIN, idempotencyKey: `${b.key}:${inv.id}`, signatureHtml }, b.action === "draft" ? { draft: true } : ready.length > 10 ? { deliver: "queue" } : {});
      const going = r.ok || r.queued; results.push({ inviteId: inv.id, ok: r.ok, status: r.log.status, error: r.ok ? null : r.error ?? null }); if (earlier) continue;
      const now = new Date(); const phase = b.kind === "CLARIFICATION" ? { phase: "CLARIFICATION", phaseAt: now } : b.kind === "REVISION" ? { phase: "NEGOTIATION", phaseAt: now, revisionAskedAt: now } : {};
      await this.prisma.vendorInvite.update({ where: { id: inv.id }, data: { ...(b.kind === "REQUEST" || !inv.mailId ? { mailId: r.log.id } : {}), ...(b.to ? { email: b.to } : {}), ...(b.action === "send" && going ? { ...(b.kind === "REMINDER" ? { lastReminderAt: now } : b.kind === "REQUEST" ? { emailedAt: now, ...(inv.emailedAt ? {} : { sentAt: now }) } : {}), ...phase } : {}) } });
      if (b.action === "send" && going) {
        if (b.kind === "REQUEST") await this.quotes.requestSent([inv.id], { byId: u.id, way: "EMAIL" });
        if (b.kind === "REQUEST") await this.prisma.vendorRfq.updateMany({ where: { id: inv.vendorRfqId, status: "DRAFT" }, data: { status: "SENT", sentAt: now } });
        if (["CLARIFICATION", "REVISION"].includes(b.kind)) await this.prisma.negotiationEntry.create({ data: { tenantId: bid.tenantId, scope: "VENDOR", inviteId: inv.id, kind: b.kind, note: (b.message || htmlToText(html)).slice(0, 4000), byUserId: u.id, visibleToVendor: true } });
      }
      await this.log(u, b.action === "draft" ? "vendor_pricing.mail_draft" : going ? "vendor_pricing.mail_sent" : "vendor_pricing.mail_failed", inv, id, { kind: b.kind, to: b.to ?? inv.email, cc: b.cc.length, attachments: ids.length, mailId: r.log.id, error: r.ok ? undefined : r.error });
    }
    const failed = results.filter((r) => FAILED.includes(r.status)); const waiting = results.filter((r) => ["RETRYING", "QUEUED", "SENDING"].includes(r.status)).length; return { sent: results.length - failed.length - waiting, waiting, failed: failed.length, results };
  }

  // ---------------------------------------------------------------- Answers
  /** Reads an answer that was saved as .eml: who wrote it, when, the text, and which request it answers. Nothing is stored yet. */
  @Post("read-mail")
  @HttpCode(200)
  async readMail(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.allow(u, "edit", "You do not have permission to record answers of vendors"); const bid = await this.load(u, id); const { emlBase64 } = parse(z.object({ emlBase64: z.string().min(1).max(11_500_000) }), body); const m = await chainFromEml(emlBase64); const invites = await this.costing.invites(bid.tenantId, id);
    // Joined by the numbers inside the e-mail, or by the sender's address. Never by the subject alone.
    const refs = m.references.map((r) => r.replace(/^<|>$/g, "")); const sent = refs.length ? await this.prisma.emailLog.findMany({ where: { tenantId: bid.tenantId, bidId: id, messageId: { in: [...refs, ...refs.map((r) => `<${r}>`)] } }, select: { to: true } }) : []; const to = new Set(sent.flatMap((x) => x.to)); const people = await this.prisma.contact.findMany({ where: { tenantId: bid.tenantId, email: { equals: m.fromEmail ?? "-", mode: "insensitive" }, companyId: { in: invites.map((i) => i.vendorId) } }, select: { companyId: true } });
    const hit = invites.find((i) => to.has(i.email)) ?? invites.find((i) => i.email === m.fromEmail) ?? invites.find((i) => people.some((p) => p.companyId === i.vendorId));
    return { from: m.fromEmail, name: m.fromName, subject: m.subject, at: m.sentAt, text: m.text, messageId: m.messageId, inviteId: hit?.id ?? null, sure: !!hit && to.has(hit.email) };
  }

  /** An answer that is no quotation, or a change of where the vendor stands. */
  @Post("invites/:inviteId/status")
  async status(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("inviteId") inviteId: string, @Body() body: unknown) {
    const b = parse(z.object({ action: z.enum(["REPLY", "CLARIFICATION", "WITHDRAWN", "REJECTED", "CANCELLED", "REOPEN"]), note: z.string().trim().max(10_000).optional(), attachmentIds: z.array(z.string().uuid()).max(20).default([]), messageId: z.string().max(500).optional(), at: z.coerce.date().optional() }), body); const bid = await this.load(u, id, true);
    if (b.action === "REJECTED") { if (!mayDo(u, "vendor_compare", "approve")) throw new ForbiddenException("You do not have permission to reject a quotation"); } else this.allow(u, "edit", "You do not have permission to change vendor requests");
    const inv = await this.invite(bid.tenantId, id, inviteId); const now = new Date(); if (b.at && +b.at > Date.now() + 60_000) throw new BadRequestException("The time of receipt cannot be in the future");
    if (["REPLY", "CLARIFICATION"].includes(b.action) && !b.note) throw new BadRequestException({ message: "Enter what the vendor wrote", fields: [{ path: "note", message: "Required" }] });
    if (b.action === "REJECTED" && !inv.quotes.length) throw new BadRequestException("There is no quotation to reject"); if (inv.status === "SELECTED" && b.action !== "REPLY") throw new ConflictException("The bid is priced with this vendor's quotation. Choose another quotation for the costing first.");
    if (b.messageId && (await this.prisma.negotiationEntry.findFirst({ where: { inviteId, messageId: b.messageId }, select: { id: true } }))) throw new ConflictException("This e-mail was already recorded");
    const attachmentIds = await this.files.ownIds(u, "procurement", b.attachmentIds); const answered = { respondedAt: inv.respondedAt ?? b.at ?? now };
    const data = { REPLY: { phase: inv.quotes.length ? inv.phase : "RESPONDED", phaseAt: now, ...answered }, CLARIFICATION: { phase: "CLARIFICATION", phaseAt: now, ...answered }, WITHDRAWN: { status: "DECLINED", declineReason: b.note ?? null, ...answered }, REJECTED: { status: "NOT_SELECTED", phase: "REJECTED", phaseAt: now }, CANCELLED: { cancelledAt: now }, REOPEN: { cancelledAt: null, phase: null, phaseAt: null, declineReason: null, status: inv.quotes.length ? "QUOTED" : inv.viewedAt ? "VIEWED" : "INVITED" } }[b.action];
    await this.prisma.$transaction([this.prisma.vendorInvite.update({ where: { id: inviteId }, data }), this.prisma.negotiationEntry.create({ data: { tenantId: bid.tenantId, scope: "VENDOR", inviteId, kind: b.action, note: b.note ?? null, attachmentIds, messageId: b.messageId ?? null, byUserId: ["REPLY", "WITHDRAWN"].includes(b.action) ? null : u.id, byVendor: ["REPLY", "WITHDRAWN"].includes(b.action), visibleToVendor: false, ...(b.at ? { createdAt: b.at } : {}) } })]);
    await this.log(u, `vendor_pricing.${b.action.toLowerCase()}`, inv, id, { note: b.note?.slice(0, 500), before: inv.status, messageId: b.messageId }); return this.get(u, id);
  }

  /** A quotation that came by e-mail, phone, WhatsApp or another way. Every version stays. */
  @Post("invites/:inviteId/quote")
  async quote(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("inviteId") inviteId: string, @Body() body: unknown) {
    this.allow(u, "edit", "You do not have permission to record quotations"); const bid = await this.load(u, id, true); const inv = await this.invite(bid.tenantId, id, inviteId); if (inv.cancelledAt) throw new ConflictException("This request was cancelled. Open it again first.");
    const raw = (body ?? {}) as { lines?: unknown[] }; const asked = (inv.countries.length ? inv.countries : (inv.vendorRfq.requirements as { country: string }[]).map((r) => r.country)).map((country) => ({ country })); const b = parse(quoteSchema, { ...raw, lines: raw.lines?.length ? raw.lines : asked });
    if (!b.items.length && b.totalCost == null && !b.lines.some((l) => l.cpi != null)) throw new BadRequestException({ message: "Enter the price of at least one service, or the total", fields: [{ path: "items", message: "Required" }] });
    const attachmentIds = await this.files.ownIds(u, "procurement", b.attachmentIds); const q = await this.buying.saveQuote(inv, { ...b, attachmentIds }, "MANUAL", u.id);
    await this.log(u, "vendor_pricing.quote_recorded", inv, id, { version: q.version, channel: b.channel, currency: b.currency, total: q.totalCost?.toString() ?? null }); await this.automations.on(bid.tenantId, "vendor.costing_received", { inviteId, bidId: id }); return this.get(u, id);
  }

  /** More time for one vendor. */
  @Post("invites/:inviteId/deadline")
  async deadline(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("inviteId") inviteId: string, @Body() body: unknown) {
    this.allow(u, "create", "You do not have permission to ask vendors"); const bid = await this.load(u, id, true); const inv = await this.invite(bid.tenantId, id, inviteId); const { deadline } = parse(z.object({ deadline: z.coerce.date() }), body); if (deadline <= new Date()) throw new BadRequestException("The deadline must be in the future");
    await this.prisma.$transaction([this.prisma.vendorInvite.update({ where: { id: inviteId }, data: { dueAt: deadline } }), ...(deadline > inv.vendorRfq.deadline ? [this.prisma.vendorRfq.update({ where: { id: inv.vendorRfqId }, data: { deadline, ...(inv.vendorRfq.status === "CLOSED" ? { status: "SENT", closedAt: null } : {}) } })] : [])]);
    await this.log(u, "vendor_pricing.deadline_changed", inv, id, { from: inv.dueAt ?? inv.vendorRfq.deadline, to: deadline }); return this.get(u, id);
  }
  /** The vendor's personal link, to be sent another way. */
  @Get("invites/:inviteId/link")
  async link(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("inviteId") inviteId: string) { this.allow(u, "manage", "You do not have permission to share the vendor's link"); const bid = await this.load(u, id); const inv = await this.invite(bid.tenantId, id, inviteId); await this.log(u, "vendor_pricing.link_viewed", inv, id, {}); return { url: this.portal.linkFor(inv) }; }
}
