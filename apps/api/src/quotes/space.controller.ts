import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, HttpCode, HttpException, HttpStatus, NotFoundException, Param, Patch, Post, Query, Res } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Response } from "express";
import { CRITERIA, CRITERION_KEYS, countryByCode, escapeHtml, FEASIBILITY, mailButton, mailFacts, mailSmall, QUOTE_FIELDS, quoteForm, VERDICTS, WEIGHT_PRESETS, weightsOf } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { can, mayDo, type AuthUser } from "../common/context";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { bidWhere } from "../common/scope";
import { sendTable } from "../common/table";
import { parse, z } from "../common/zod";
import { MailAutomationService } from "../design/automations";
import { FilesService } from "../files/files.service";
import { OwnershipService } from "../ops/ownership.guard";
import { ProcurementController } from "../procurement/procurement.controller";
import { ProcurementService } from "../procurement/procurement.service";
import { MailPolicyService } from "../smtp/policy";
import { mailContext } from "../smtp/smtp.controller";
import { SmtpService } from "../smtp/smtp.service";
import { formBody, reminderBody } from "./bodies";
import { QuoteBoard, type Board } from "./board.service";
import { QuotesService } from "./quotes.service";

const weightsBody = z.object(Object.fromEntries(CRITERION_KEYS.map((k) => [k, z.number().min(0).max(100)]))).refine((w) => Object.values(w).some((v) => (v as number) > 0), "Give at least one criterion a weight");
const text = (max: number) => z.string().trim().max(max);
const WAYS = z.enum(["WHATSAPP", "TELEGRAM", "SMS", "EMAIL", "QR", "COPY", "OTHER"]);
const DECIDE = ["SHORTLISTED", "PREFERRED", "UNDER_EVALUATION", "REJECTED", "CLEARED"] as const;

/** "Vendor Quotations & Pricing Analysis": every quotation of a request and its bid in one place, from the first link to the choice of a vendor. */
@RequireFeature("vendor_pricing", "view")
@Controller("vendor-quotes")
export class QuoteSpaceController {
  constructor(private prisma: PrismaService, private audit: AuditService, private quotes: QuotesService, private board: QuoteBoard, private own: OwnershipService, private buying: ProcurementController, private portal: ProcurementService, private smtp: SmtpService, private policies: MailPolicyService, private files: FilesService, private automations: MailAutomationService) {}

  private tid(u: AuthUser) { return u.tenantId as string; }
  private allow(u: AuthUser, feature: string, action: Parameters<typeof mayDo>[2], why: string) { if (!mayDo(u, feature, action)) throw new ForbiddenException(why); }
  private async load(u: AuthUser, id: string, write = false) {
    const r = await this.prisma.vendorRfq.findFirst({ where: { id, tenantId: this.tid(u), archivedAt: null } }); const bid = r && (await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: r.bidId }), include: { client: { include: { contacts: true } } } }));
    if (!r || !bid) throw new NotFoundException("Vendor request not found"); if (write) await this.own.assertBid(u, bid.id); return { r, bid };
  }
  private async inviteOf(r: { id: string }, inviteId: string) { const i = await this.prisma.vendorInvite.findFirst({ where: { id: inviteId, vendorRfqId: r.id }, include: { vendorRfq: true, quotes: { orderBy: { version: "desc" }, take: 1 } } }); if (!i) throw new NotFoundException("Vendor not found in this request"); return i; }
  private log(u: AuthUser, action: string, r: { id: string; bidId: string }, details: object) { return this.audit.log(u, action, { entityType: "VendorRfq", entityId: r.id, details: { bidId: r.bidId, ...details } }); }
  private undecided(r: { status: string }) { if (r.status === "AWARDED") throw new ConflictException("A vendor is already selected for this request. Withdraw the selection first."); if (r.status === "CANCELLED") throw new ConflictException("This request was cancelled"); }
  /** From here on vendors can open their links. */
  private async release(r: { id: string; status: string }) { if (r.status === "DRAFT") await this.prisma.vendorRfq.updateMany({ where: { id: r.id, status: "DRAFT" }, data: { status: "SENT", sentAt: new Date() } }); }

  // ---------------------------------------------------------------- All requests
  @Get()
  async list(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) {
    const tenantId = this.tid(u); const bids = await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { archivedAt: null, ...(q.bidId ? { id: q.bidId } : {}) }), select: { id: true, ref: true, title: true, currency: true, quotedValue: true, pricingResult: true, status: true } }); const bm = new Map(bids.map((b) => [b.id, b]));
    const list = await this.board.requests({ tenantId, archivedAt: null, bidId: { in: [...bm.keys()] } }); const common = await this.board.shared(u, tenantId); const links = await this.prisma.quoteLink.findMany({ where: { vendorRfqId: { in: list.map((r) => r.id) }, revokedAt: null }, select: { vendorRfqId: true, kind: true, opens: true, expiresAt: true } }); const now = new Date();
    const std = await this.board.weights(tenantId, { evaluation: {} }); const items = await Promise.all(list.map(async (r) => { const bid = bm.get(r.bidId)!; const own = r.evaluation as { weights?: unknown }; const b = await this.board.build(u, bid, [r], own?.weights ? weightsOf(own.weights) : std.weights, common, now); return { id: r.id, ref: r.ref, title: r.title, status: r.status, overdue: r.status === "SENT" && r.deadline < now, deadline: r.deadline, createdAt: r.createdAt, bid: { id: bid.id, ref: bid.ref, title: bid.title, status: bid.status }, currency: bid.currency, stats: b.stats, links: links.filter((l) => l.vendorRfqId === r.id && (!l.expiresAt || l.expiresAt > now)).map((l) => ({ kind: l.kind, opens: l.opens })) }; }));
    const sum = (f: (s: Board["stats"]) => number) => items.reduce((a, x) => a + f(x.stats), 0); const answered = list.flatMap((r) => r.invites).filter((i) => i.respondedAt && i.quotes.length); const hours = answered.map((i) => (+i.respondedAt! - +(i.emailedAt ?? i.sentAt)) / 3_600_000).filter((h) => h >= 0);
    return { items, canCompare: can(u, "vendor_compare"), totals: { requests: items.length, open: items.filter((x) => x.status === "SENT" && !x.overdue).length, decided: items.filter((x) => x.status === "AWARDED").length, invited: sum((s) => s.invited), received: sum((s) => s.received), pending: sum((s) => s.pending), waiting: sum((s) => s.waiting), responseRate: sum((s) => s.invited) ? Math.round((sum((s) => s.received) / sum((s) => s.invited)) * 100) : null, averageHours: hours.length ? Math.round((hours.reduce((a, b) => a + b, 0) / hours.length) * 10) / 10 : null } };
  }

  // ---------------------------------------------------------------- Scoring templates
  @Get("templates")
  async templates(@CurrentUser() u: AuthUser) { const own = await this.prisma.evaluationTemplate.findMany({ where: { tenantId: this.tid(u) }, orderBy: { name: "asc" } }); return { own: own.map((t) => ({ id: t.id, name: t.name, weights: weightsOf(t.weights), isDefault: t.isDefault })), ready: WEIGHT_PRESETS }; }
  @RequireFeature("vendor_compare", "view")
  @Post("templates")
  async saveTemplate(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ name: text(80).min(2, "Give it a name"), weights: weightsBody, isDefault: z.boolean().default(false) }), body); const tenantId = this.tid(u);
    await this.prisma.$transaction([...(b.isDefault ? [this.prisma.evaluationTemplate.updateMany({ where: { tenantId }, data: { isDefault: false } })] : []), this.prisma.evaluationTemplate.upsert({ where: { tenantId_name: { tenantId, name: b.name } }, create: { tenantId, name: b.name, weights: b.weights, isDefault: b.isDefault, createdById: u.id }, update: { weights: b.weights, isDefault: b.isDefault } })]);
    await this.audit.log(u, "vendor_quotes.template_saved", { entityType: "EvaluationTemplate", entityId: b.name, details: b }); return this.templates(u);
  }
  @RequireFeature("vendor_compare", "view")
  @Delete("templates/:id")
  async dropTemplate(@CurrentUser() u: AuthUser, @Param("id") id: string) { const r = await this.prisma.evaluationTemplate.deleteMany({ where: { id, tenantId: this.tid(u) } }); if (!r.count) throw new NotFoundException("Template not found"); await this.audit.log(u, "vendor_quotes.template_deleted", { entityType: "EvaluationTemplate", entityId: id }); return this.templates(u); }

  // ---------------------------------------------------------------- One request, together with the other requests of its bid
  private async whole(u: AuthUser, id: string) { const { r, bid } = await this.load(u, id); const all = await this.board.requests({ tenantId: r.tenantId, bidId: bid.id, archivedAt: null }); const w = await this.board.weights(r.tenantId, r); return { r, bid, all, w, b: await this.board.build(u, bid, all, w.weights) }; }

  @Get(":id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const { r, bid, all, w, b } = await this.whole(u, id); const compare = can(u, "vendor_compare"); const ids = all.map((x) => x.id); const inviteIds = b.rows.map((x) => x.id);
    const [links, events, reviews, talk, selections, write, mail] = await Promise.all([
      can(u, "vendor_links") ? this.prisma.quoteLink.findMany({ where: { vendorRfqId: r.id }, orderBy: { createdAt: "desc" }, take: 20 }) : [], this.prisma.quoteEvent.findMany({ where: { vendorRfqId: { in: ids } }, orderBy: { at: "desc" }, take: 400 }), compare ? this.prisma.quoteReview.findMany({ where: { vendorRfqId: { in: ids } }, orderBy: { at: "desc" }, take: 300 }) : [],
      this.prisma.negotiationEntry.findMany({ where: { tenantId: r.tenantId, inviteId: { in: inviteIds }, kind: { notIn: ["ORIGINAL", "REVISED"] } }, orderBy: { createdAt: "asc" } }), this.prisma.vendorSelection.findMany({ where: { vendorRfqId: { in: ids } }, orderBy: { at: "desc" } }), this.own.mayWrite(u, { rfqId: bid.rfqId, ownerId: bid.ownerId }), this.portal.smtpReady(r.tenantId),
    ]);
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set([...events.map((e) => e.byId), ...reviews.map((x) => x.byId), ...talk.map((t) => t.byUserId), ...selections.flatMap((s) => [s.byId, s.cancelledById])].filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name])); const by = (x: string | null) => (x ? names.get(x) ?? null : null); const now = new Date();
    return {
      id: r.id, ref: r.ref, title: r.title, brief: r.brief, methodology: r.methodology, deliverables: r.deliverables, timeline: r.timeline, requirements: r.requirements, status: r.status, deadline: r.deadline, sentAt: r.sentAt, form: quoteForm(r.form), revisions: r.revisions, reminders: r.reminders, files: await this.files.meta(r.attachmentIds), scoring: w,
      bid: { id: bid.id, ref: bid.ref, title: bid.title, currency: bid.currency, status: bid.status }, requests: all.map((x) => ({ id: x.id, ref: x.ref, title: x.title, status: x.status, vendors: x.invites.length })), ...b,
      links: links.map((l) => ({ id: l.id, kind: l.kind, open: !l.revokedAt && !(l.expiresAt && l.expiresAt < now), revokedAt: l.revokedAt, expiresAt: l.expiresAt, maxVendors: l.maxVendors, opens: l.opens, lastOpenedAt: l.lastOpenedAt, createdAt: l.createdAt })),
      events: events.map((e) => ({ id: e.id, kind: e.kind, at: e.at, inviteId: e.inviteId, byVendor: e.byVendor, by: by(e.byId), details: compare || !["EVALUATION"].includes(e.kind) ? e.details : {} })), reviews: reviews.map((x) => ({ id: x.id, kind: x.kind, inviteId: x.inviteId, text: x.text, scores: x.scores, by: by(x.byId), at: x.at, mine: x.byId === u.id })),
      messages: talk.map((t) => ({ id: t.id, inviteId: t.inviteId, kind: t.kind, note: t.note, amount: t.amount?.toString() ?? null, currency: t.currency, byVendor: t.byVendor, visibleToVendor: t.visibleToVendor, by: by(t.byUserId), at: t.createdAt })),
      selections: selections.map((s) => ({ id: s.id, requestId: s.vendorRfqId, inviteId: s.inviteId, quoteId: s.quoteId, reason: s.reason, at: s.at, by: by(s.byId), vendorTold: s.vendorTold, cancelledAt: s.cancelledAt, cancelReason: s.cancelReason, snapshot: compare ? s.snapshot : null })),
      rights: { write, mail, compare, evaluate: write && mayDo(u, "vendor_compare", "edit"), select: write && mayDo(u, "vendor_compare", "approve"), scoring: write && mayDo(u, "vendor_compare", "configure"), export: mayDo(u, "vendor_compare", "export"), ask: write && mayDo(u, "vendor_pricing", "create"), send: write && mayDo(u, "vendor_pricing", "manage"), seeLinks: can(u, "vendor_links"), link: write && mayDo(u, "vendor_links", "create"), closeLink: write && mayDo(u, "vendor_links", "manage"), approveVendor: mayDo(u, "vendors", "edit"), vendors: can(u, "vendors") },
    };
  }

  @Patch(":id")
  async settings(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { r } = await this.load(u, id, true); const b = parse(z.object({ deadline: z.coerce.date().optional(), form: formBody.optional(), revisions: z.enum(["FREE", "ON_REQUEST"]).optional(), reminders: reminderBody.optional(), scoring: z.object({ name: text(80).default("For this request"), weights: weightsBody }).nullable().optional() }), body);
    if (b.scoring !== undefined) this.allow(u, "vendor_compare", "configure", "You do not have permission to change the scoring"); if (b.deadline || b.form || b.revisions || b.reminders) this.allow(u, "vendor_pricing", "create", "You do not have permission to change vendor requests");
    if (b.deadline || b.form) this.undecided(r); if (b.deadline && b.deadline <= new Date()) throw new BadRequestException({ message: "The deadline must be in the future", fields: [{ path: "deadline", message: "Must be in the future" }] }); if (b.form && (await this.prisma.vendorQuote.count({ where: { invite: { vendorRfqId: id } } }))) throw new ConflictException("Vendors have answered already. The questions stay the same, so that every quotation can be compared.");
    await this.prisma.vendorRfq.update({ where: { id }, data: { ...(b.deadline ? { deadline: b.deadline, ...(r.status === "CLOSED" ? { status: "SENT", closedAt: null } : {}) } : {}), ...(b.form ? { form: b.form as Prisma.InputJsonValue } : {}), ...(b.revisions ? { revisions: b.revisions } : {}), ...(b.reminders ? { reminders: b.reminders as Prisma.InputJsonValue } : {}), ...(b.scoring !== undefined ? { evaluation: (b.scoring ?? {}) as Prisma.InputJsonValue } : {}) } });
    await this.quotes.event({ tenantId: r.tenantId, vendorRfqId: id }, "SETTINGS", { byId: u.id, details: { changed: Object.keys(b), ...(b.deadline ? { deadline: b.deadline } : {}) } }); await this.log(u, "vendor_quotes.settings", r, { before: { deadline: r.deadline, revisions: r.revisions }, after: b }); return this.get(u, id);
  }

  // ---------------------------------------------------------------- Shared links
  /** Creates or renews a link. The one before it stops working at the same moment. */
  @RequireFeature("vendor_links", "view")
  @Post(":id/links")
  async createLink(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { r } = await this.load(u, id, true); const b = parse(z.object({ kind: z.enum(["SELECTED", "PUBLIC"]), expiresAt: z.coerce.date().nullable().optional(), maxVendors: z.number().int().min(1).max(1000).optional(), confirmPublic: z.boolean().default(false) }), body); this.undecided(r); if (r.deadline <= new Date()) throw new BadRequestException("The deadline of this request has passed. Set a new one first.");
    if (b.kind === "PUBLIC" && !b.confirmPublic) throw new BadRequestException("A public link lets anybody with an e-mail address read this request. Confirm that you want this."); if (b.expiresAt && b.expiresAt <= new Date()) throw new BadRequestException({ message: "The link has to end in the future", fields: [{ path: "expiresAt", message: "Must be in the future" }] });
    // A public link always has an end and a limit.
    const expiresAt = b.expiresAt ?? (b.kind === "PUBLIC" ? r.deadline : null), maxVendors = b.kind === "PUBLIC" ? b.maxVendors ?? 100 : null; const tok = this.quotes.mintLink();
    const made = await this.prisma.$transaction(async (tx) => { await tx.$queryRaw`SELECT id FROM "VendorRfq" WHERE id = ${id} FOR UPDATE`; const old = await tx.quoteLink.updateMany({ where: { vendorRfqId: id, kind: b.kind, revokedAt: null }, data: { revokedAt: new Date(), revokedById: u.id } }); return { old: old.count, link: await tx.quoteLink.create({ data: { tenantId: r.tenantId, vendorRfqId: id, kind: b.kind, tokenHash: tok.tokenHash, tokenEnc: tok.tokenEnc, expiresAt, maxVendors, createdById: u.id } }) }; });
    await this.release(r); if (b.kind === "SELECTED") { const waiting = await this.prisma.vendorInvite.findMany({ where: { vendorRfqId: id, cancelledAt: null, events: { none: { kind: "INVITED" } } }, select: { id: true } }); if (r.status === "DRAFT") await this.quotes.requestSent(waiting.map((i) => i.id), { byId: u.id, way: "LINK" }); }
    await this.quotes.event({ tenantId: r.tenantId, vendorRfqId: id }, "LINK_CREATED", { byId: u.id, details: { kind: b.kind, expiresAt, maxVendors, replaced: made.old > 0 } }); await this.log(u, "vendor_quotes.link_created", r, { linkId: made.link.id, kind: b.kind, expiresAt, maxVendors, replaced: made.old }); return { id: made.link.id, url: this.quotes.linkUrl(made.link), expiresAt, maxVendors };
  }
  private async linkOf(r: { id: string }, linkId: string) { const l = await this.prisma.quoteLink.findFirst({ where: { id: linkId, vendorRfqId: r.id } }); if (!l) throw new NotFoundException("Link not found"); if (l.revokedAt) throw new ConflictException("This link is closed"); return l; }
  @RequireFeature("vendor_links", "view")
  @Get(":id/links/:linkId")
  async link(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("linkId") linkId: string) { const { r } = await this.load(u, id); return { url: this.quotes.linkUrl(await this.linkOf(r, linkId)) }; }
  @RequireFeature("vendor_links", "view")
  @Patch(":id/links/:linkId")
  async changeLink(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("linkId") linkId: string, @Body() body: unknown) {
    const { r } = await this.load(u, id, true); const l = await this.linkOf(r, linkId); const b = parse(z.object({ expiresAt: z.coerce.date().nullable().optional(), maxVendors: z.number().int().min(1).max(1000).optional() }), body); if (b.expiresAt && b.expiresAt <= new Date()) throw new BadRequestException("The link has to end in the future"); if (l.kind === "PUBLIC" && b.expiresAt === null) throw new BadRequestException("A public link needs an end");
    await this.prisma.quoteLink.update({ where: { id: l.id }, data: { ...(b.expiresAt !== undefined ? { expiresAt: b.expiresAt } : {}), ...(b.maxVendors && l.kind === "PUBLIC" ? { maxVendors: b.maxVendors } : {}) } }); await this.quotes.event({ tenantId: r.tenantId, vendorRfqId: id }, "LINK_CHANGED", { byId: u.id, details: { kind: l.kind, ...b } }); await this.log(u, "vendor_quotes.link_changed", r, { linkId, ...b }); return this.get(u, id);
  }
  @RequireFeature("vendor_links", "view")
  @Delete(":id/links/:linkId")
  async closeLink(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("linkId") linkId: string) { const { r } = await this.load(u, id, true); const l = await this.linkOf(r, linkId); await this.prisma.quoteLink.update({ where: { id: l.id }, data: { revokedAt: new Date(), revokedById: u.id } }); await this.quotes.event({ tenantId: r.tenantId, vendorRfqId: id }, "LINK_CLOSED", { byId: u.id, details: { kind: l.kind } }); await this.log(u, "vendor_quotes.link_closed", r, { linkId }); return this.get(u, id); }
  /** Somebody copied the link, showed the QR code or opened WhatsApp with it. Whether it was really sent is known only to that person. */
  @RequireFeature("vendor_links", "view")
  @Post(":id/links/:linkId/shared")
  @HttpCode(200)
  async shared(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("linkId") linkId: string, @Body() body: unknown) { const { r } = await this.load(u, id, true); const l = await this.linkOf(r, linkId); const { way } = parse(z.object({ way: WAYS }), body); await this.quotes.event({ tenantId: r.tenantId, vendorRfqId: id }, "LINK_SHARED", { byId: u.id, details: { way, kind: l.kind } }); return { ok: true }; }

  // ---------------------------------------------------------------- Personal links and e-mails to many
  /** The personal link of one vendor, to send by WhatsApp or in another way. The request is out from then on. */
  @Post(":id/invites/:inviteId/share")
  @HttpCode(200)
  async share(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("inviteId") inviteId: string, @Body() body: unknown) {
    const { r } = await this.load(u, id, true); const { way } = parse(z.object({ way: WAYS }), body); const i = await this.inviteOf(r, inviteId); if (i.cancelledAt || r.status === "CANCELLED") throw new ConflictException("This request was cancelled"); const first = !(await this.prisma.quoteEvent.count({ where: { inviteId, kind: "INVITED" } }));
    await this.release(r); if (!i.emailedAt && i.channel === "EMAIL") await this.prisma.vendorInvite.update({ where: { id: inviteId }, data: { sentAt: new Date(), channel: way === "WHATSAPP" ? "WHATSAPP" : "OTHER" } }); if (first) { await this.quotes.requestSent([inviteId], { byId: u.id, way }); } else await this.quotes.event({ tenantId: r.tenantId, id: inviteId, vendorRfqId: id }, "LINK_SHARED", { byId: u.id, details: { way, personal: true } });
    await this.log(u, "vendor_quotes.personal_link", r, { inviteId, way }); return { url: this.portal.linkFor(i) };
  }

  /**
   * One message to many: vendors of the directory get their personal link, other addresses the public link. Everybody gets an
   * e-mail of their own and sees no other address. The same key never sends twice.
   */
  @Post(":id/email")
  @HttpCode(200)
  async email(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { r, bid } = await this.load(u, id, true); this.undecided(r); const b = parse(z.object({ vendorIds: z.array(z.string().uuid()).max(300).default([]), emails: z.array(z.string().trim().toLowerCase().email("Check the e-mail addresses")).max(300).default([]), subject: text(300).min(3, "Add a subject"), message: text(8000).min(5, "Write a message"), key: z.string().min(8).max(60) }), body); if (!b.vendorIds.length && !b.emails.length) throw new BadRequestException("Choose vendors or add e-mail addresses"); if (r.deadline <= new Date()) throw new BadRequestException("The deadline of this request has passed. Set a new one first.");
    const low = `${b.subject}\n${b.message}`.toLowerCase(); const names = this.buying.confidential(bid).filter((w) => w.length >= 3 && new RegExp(`(^|[^\\p{L}\\p{N}])${w.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^\\p{L}\\p{N}]|$)`, "u").test(low)); if (names.length) throw new BadRequestException({ message: `This e-mail names ${[...new Set(names)].join(", ")}. Vendors must not see the client. Take it out first.`, leaks: names });
    const { actor, eff } = await mailContext(this.policies, u); if (!eff.features.compose || eff.suspended) throw new ForbiddenException(eff.suspended || "Your organisation has not allowed you to send e-mail from SampBidX"); if (!(await this.portal.smtpReady(r.tenantId))) throw new BadRequestException("No working mail connection. Connect SMTP under Email first, or share the link in another way.");
    // An address of a known vendor is that vendor. Addresses of clients are never written to from here.
    const known = await this.prisma.contact.findMany({ where: { tenantId: r.tenantId, email: { in: b.emails, mode: "insensitive" }, company: { archivedAt: null } }, select: { email: true, companyId: true, company: { select: { type: true, name: true, vendorStatus: true } } } }); const client = known.find((k) => k.company.type === "CLIENT"); if (client) throw new BadRequestException(`${client.email} belongs to the client ${client.company.name}. Requests go to vendors only.`);
    const mine = known.filter((k) => k.company.vendorStatus !== "INACTIVE").map((k) => k.companyId); const outside = [...new Set(b.emails)].filter((e) => !known.some((k) => k.email?.toLowerCase() === e)); const link = outside.length ? await this.prisma.quoteLink.findFirst({ where: { vendorRfqId: id, kind: "PUBLIC", revokedAt: null, OR: [{ expiresAt: null }, { expiresAt: { gt: new Date() } }] } }) : null; if (outside.length) { this.allow(u, "vendor_links", "create", "You do not have permission to share links with new vendors"); if (!link) throw new BadRequestException("New vendors need the public link. Create it first."); }
    const vendorIds = [...new Set([...b.vendorIds, ...mine])]; const before = await this.prisma.vendorInvite.findMany({ where: { vendorRfqId: id }, select: { vendorId: true } }); if (new Set([...before.map((x) => x.vendorId), ...vendorIds]).size + outside.length > 1) this.allow(u, "vendor_pricing", "import", "You can ask one vendor for this bid. Asking several vendors needs another permission.");
    const total = vendorIds.length + outside.length; const quota = await this.smtp.quotaProblem(r.tenantId, actor, total, "COMPOSED"); if (quota) throw new HttpException({ message: quota.message, retryAt: quota.retryAt }, HttpStatus.TOO_MANY_REQUESTS); await this.release(r); let skipped: string[] = [];
    const fresh = vendorIds.filter((v) => !before.some((x) => x.vendorId === v)); if (fresh.length) skipped = (await this.buying.invite(this.buyer(u), id, { vendors: fresh.map((vendorId) => ({ vendorId })) }, true)).skipped;
    const invites = await this.prisma.vendorInvite.findMany({ where: { vendorRfqId: id, vendorId: { in: vendorIds }, cancelledAt: null, status: { not: "DECLINED" } } }); const org = await this.quotes.org(r.tenantId); const late = total > 10; let sent = 0, waiting = 0; const failed: string[] = [];
    const one = async (to: string, name: string | null, url: string) => {
      const fill = (s: string) => s.replaceAll("{{name}}", name ?? "Sir or Madam").replaceAll("{{link}}", url).replaceAll("{{reference}}", r.ref).replaceAll("{{organisation}}", org); const paras = fill(b.message).split(/\n{2,}/); const facts: [string, string][] = [["Reference", r.ref], ["Project", r.title], ["Quotation needed by", r.deadline.toUTCString()]];
      const html = `${paras.map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("")}${mailFacts(facts.map(([k, v]) => [escapeHtml(k), escapeHtml(v)]))}${mailButton(escapeHtml(url), "Open the request and quote")}${mailSmall("No account needed.")}`;
      const x = await this.smtp.send(r.tenantId, u.id, { to: [to], subject: fill(b.subject), text: `${fill(b.message)}\n\n${facts.map(([k, v]) => `${k}: ${v}`).join("\n")}\n\n${url}`, html }, { kind: "VENDOR_RFQ", bidId: bid.id, idempotencyKey: `${b.key}:${to}` }, late ? { deliver: "queue" } : {}); if (x.ok && !late) sent++; else if (x.ok || x.queued) waiting++; else failed.push(to); return x.ok || !!x.queued ? x.log.id : null;
    };
    for (const i of invites) { const mail = await one(i.email, i.contactName, this.portal.linkFor(i)); if (mail) { const now = new Date(); await this.prisma.vendorInvite.update({ where: { id: i.id }, data: { emailedAt: now, mailId: mail, channel: "EMAIL", ...(i.emailedAt ? {} : { sentAt: now }) } }); if (!i.emailedAt) await this.quotes.requestSent([i.id], { byId: u.id, way: "EMAIL" }); } }
    for (const to of outside) if (await one(to, null, this.quotes.linkUrl(link!))) await this.quotes.event({ tenantId: r.tenantId, vendorRfqId: id }, "LINK_EMAILED", { byId: u.id, details: { to }, key: `mail:${b.key}:${to}` });
    await this.log(u, "vendor_quotes.emailed", r, { vendors: invites.length, others: outside.length, failed: failed.length, skipped }); return { sent, waiting, failed, skipped };
  }
  /** The checks are done here with the rights of this feature; the shared code of Vendor Management does the work. */
  private buyer(u: AuthUser): AuthUser { return { ...u, access: { ...u.access, procurement: { ...u.access.vendor_pricing, level: "full", actions: undefined } } }; }

  /** More vendors for a request that is running. They get it with the next link or e-mail. */
  @Post(":id/vendors")
  async addVendors(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { r } = await this.load(u, id, true); this.undecided(r); const { vendorIds } = parse(z.object({ vendorIds: z.array(z.string().uuid()).min(1, "Choose at least one vendor").max(300) }), body); const before = await this.prisma.vendorInvite.findMany({ where: { vendorRfqId: id }, select: { vendorId: true } });
    if (new Set([...before.map((x) => x.vendorId), ...vendorIds]).size > 1) this.allow(u, "vendor_pricing", "import", "You can ask one vendor for this bid. Asking several vendors needs another permission."); const x = await this.buying.invite(this.buyer(u), id, { vendors: vendorIds.map((vendorId) => ({ vendorId })) }, true); const made = await this.prisma.vendorInvite.findMany({ where: { vendorRfqId: id, vendorId: { in: vendorIds.filter((v) => !before.some((y) => y.vendorId === v)) } }, select: { id: true } });
    await this.log(u, "vendor_quotes.vendors_added", r, { vendorIds, skipped: x.skipped }); return { inviteIds: made.map((i) => i.id), skipped: x.skipped };
  }

  @Post(":id/remind")
  @HttpCode(200)
  async remind(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { r } = await this.load(u, id, true); const { inviteIds } = parse(z.object({ inviteIds: z.array(z.string().uuid()).min(1).max(300) }), body); if (r.status !== "SENT") throw new BadRequestException("This request is not open"); if (!(await this.portal.smtpReady(r.tenantId))) throw new BadRequestException("No working mail connection. Share the vendor's personal link in another way.");
    const list = await this.prisma.vendorInvite.findMany({ where: { id: { in: inviteIds }, vendorRfqId: id, cancelledAt: null, status: { in: ["INVITED", "VIEWED"] }, quotes: { none: {} } } }); let sent = 0;
    for (const i of list) { if (i.lastReminderAt && +i.lastReminderAt > Date.now() - 3_600_000) continue; if (await this.portal.email(r.tenantId, u.id, i.id, "reminder", list.length > 10).catch(() => false)) { sent++; await this.quotes.event({ tenantId: r.tenantId, id: i.id, vendorRfqId: id }, "REMINDER", { byId: u.id }); } }
    await this.log(u, "vendor_quotes.reminded", r, { asked: inviteIds.length, sent }); return { sent, skipped: inviteIds.length - sent };
  }

  // ---------------------------------------------------------------- Clarifications
  @Post(":id/messages")
  @HttpCode(200)
  async message(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { r, bid } = await this.load(u, id, true); const b = parse(z.object({ inviteIds: z.array(z.string().uuid()).min(1, "Choose a vendor").max(300), note: text(4000).min(2, "Write a message") }), body); const low = b.note.toLowerCase(); if (this.buying.confidential(bid).some((w) => w.length >= 4 && low.includes(w.toLowerCase()))) throw new BadRequestException("This message names your client. Vendors must not see it."); let mailed = 0;
    for (const inviteId of new Set(b.inviteIds)) { const i = await this.inviteOf(r, inviteId); await this.prisma.negotiationEntry.create({ data: { tenantId: r.tenantId, scope: "VENDOR", inviteId, kind: "NOTE", note: b.note, byUserId: u.id, visibleToVendor: true } }); await this.quotes.event(i, "ANSWER", { byId: u.id }); if (await this.quotes.mailVendor(inviteId, { subject: `Message about ${r.ref}`, intro: [b.note], button: "Read and answer" }, { userId: u.id })) mailed++; }
    await this.log(u, "vendor_quotes.message", r, { vendors: b.inviteIds.length }); return { mailed };
  }

  // ---------------------------------------------------------------- Evaluation
  @RequireFeature("vendor_compare", "view")
  @Post(":id/invites/:inviteId/evaluate")
  @HttpCode(200)
  async evaluate(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("inviteId") inviteId: string, @Body() body: unknown) {
    const { r } = await this.load(u, id, true); const i = await this.inviteOf(r, inviteId); const b = parse(z.object({ kind: z.enum(["NOTE", "SCORE", ...DECIDE]), text: text(4000).optional(), scores: z.object(Object.fromEntries(CRITERION_KEYS.map((k) => [k, z.number().min(0).max(100).nullable().optional()]))).optional() }), body); const q = i.quotes[0];
    if (b.kind === "NOTE" && !b.text) throw new BadRequestException("Write a note"); if (b.kind === "SCORE" && !b.scores) throw new BadRequestException("Give at least one mark"); if (b.kind !== "NOTE") { this.undecided(r); if (!q) throw new BadRequestException("This vendor has not sent a quotation yet"); } if (b.kind === "REJECTED" && !b.text) throw new BadRequestException({ message: "Write down the reason", fields: [{ path: "text", message: "Required" }] });
    if (b.kind === "REJECTED" && i.status === "SELECTED") throw new ConflictException("The bid is priced with this vendor's quotation. Choose another quotation for the costing first.");
    await this.prisma.$transaction([this.prisma.quoteReview.create({ data: { tenantId: r.tenantId, vendorRfqId: id, inviteId, quoteId: q?.id ?? null, kind: b.kind, text: b.text ?? null, scores: b.kind === "SCORE" ? (b.scores as Prisma.InputJsonValue) : Prisma.DbNull, byId: u.id } }), ...((DECIDE as readonly string[]).includes(b.kind) ? [
      ...(b.kind === "PREFERRED" ? [this.prisma.vendorInvite.updateMany({ where: { vendorRfqId: id, evalStatus: "PREFERRED" }, data: { evalStatus: "SHORTLISTED" } })] : []), this.prisma.vendorInvite.update({ where: { id: inviteId }, data: { evalStatus: b.kind === "CLEARED" ? null : b.kind, evalAt: new Date(), ...(i.status === "NOT_SELECTED" && b.kind !== "REJECTED" ? { status: "QUOTED" } : {}), ...(i.phase === "REJECTED" ? { phase: null, phaseAt: null } : {}) } })] : [])]);
    await this.quotes.event(i, "EVALUATION", { byId: u.id, details: { kind: b.kind } }); await this.log(u, `vendor_quotes.${b.kind.toLowerCase()}`, r, { inviteId, quote: q?.code, text: b.text?.slice(0, 500), scores: b.scores }); return this.get(u, id);
  }

  /** Opens the vendor's quotation for a new version. The versions before it stay. */
  @RequireFeature("vendor_compare", "view")
  @Post(":id/invites/:inviteId/revision")
  @HttpCode(200)
  async revision(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("inviteId") inviteId: string, @Body() body: unknown) {
    const { r } = await this.load(u, id, true); this.undecided(r); const i = await this.inviteOf(r, inviteId); const b = parse(z.object({ note: text(4000).min(3, "Say what should change"), until: z.coerce.date() }), body); if (!i.quotes.length) throw new BadRequestException("This vendor has not sent a quotation yet"); if (b.until <= new Date()) throw new BadRequestException({ message: "Choose a time in the future", fields: [{ path: "until", message: "Must be in the future" }] }); const now = new Date();
    await this.prisma.$transaction([this.prisma.vendorInvite.update({ where: { id: inviteId }, data: { revisionAskedAt: now, revisionUntil: b.until, phase: "NEGOTIATION", phaseAt: now, evalStatus: i.evalStatus === "REJECTED" ? null : i.evalStatus, ...(i.status === "NOT_SELECTED" ? { status: "QUOTED" } : {}) } }), this.prisma.negotiationEntry.create({ data: { tenantId: r.tenantId, scope: "VENDOR", inviteId, kind: "REVISION", note: b.note, byUserId: u.id, visibleToVendor: true } }), ...(r.status === "CLOSED" ? [this.prisma.vendorRfq.update({ where: { id }, data: { status: "SENT", closedAt: null } })] : [])]);
    await this.quotes.event(i, "REVISION_ASKED", { byId: u.id, details: { until: b.until } }); const mailed = await this.quotes.mailVendor(inviteId, { subject: `Please revise your quotation for ${r.ref}`, intro: ["We would like a revised quotation from you.", b.note], facts: [["Revised quotation needed by", b.until.toUTCString()]], button: "Revise your quotation" }, { userId: u.id }); await this.log(u, "vendor_quotes.revision_asked", r, { inviteId, until: b.until, mailed }); return { ...(await this.get(u, id)), mailed };
  }

  // ---------------------------------------------------------------- The choice
  /**
   * A person selects the vendor. The comparison is stored as it was. The costing of the bid and the client's quotation are
   * not touched: using the price for the bid stays a separate step on the bid.
   */
  @RequireFeature("vendor_compare", "view")
  @Post(":id/select")
  @HttpCode(200)
  async select(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.allow(u, "vendor_compare", "approve", "You do not have permission to select a vendor"); const { r } = await this.load(u, id, true); this.undecided(r); const b = parse(z.object({ quoteId: z.string().uuid(), reason: text(2000).min(3, "Write down why this vendor was chosen"), tellVendor: z.boolean().default(false), confirm: z.boolean().default(false) }), body); const { b: board, w, bid } = await this.whole(u, id);
    const row = board.rows.find((x) => x.requestId === id && x.versions.some((v) => v.id === b.quoteId)); if (!row) throw new NotFoundException("Quotation not found in this request"); const q = row.versions[0]; if (q.id !== b.quoteId) throw new ConflictException(`There is a newer quotation of this vendor (version ${q.version}). Look at it first.`);
    if (["CANCELLED", "DECLINED"].includes(row.stage)) throw new ConflictException("This vendor has withdrawn"); if (row.vendor.status === "PENDING") throw new ConflictException("Approve this new vendor first. It registered itself and nobody has checked it yet."); if (row.vendor.status !== "ACTIVE") throw new ConflictException("This vendor is inactive in your directory"); if (q.validUntil && q.validUntil < new Date() && !b.confirm) throw new ConflictException({ message: "This quotation is not valid any more. Select it anyway?", confirm: true });
    const snapshot = { at: new Date(), currency: bid.currency, weights: w, stats: board.stats, rows: board.rows.filter((x) => x.versions.length).map((x) => ({ inviteId: x.id, vendor: x.vendor.name, code: x.versions[0].code, version: x.versions[0].version, currency: x.versions[0].currency, net: x.versions[0].net, netInBid: x.versions[0].netInBid, days: x.versions[0].days, coverage: x.versions[0].coverage, stage: x.stage, score: x.score?.score ?? null, rank: x.score?.rank ?? null, verdict: x.verdict?.verdict ?? null })) }; const now = new Date(); let made;
    try {
      made = await this.prisma.$transaction(async (tx) => {
        const s = await tx.vendorSelection.create({ data: { tenantId: r.tenantId, vendorRfqId: id, inviteId: row.id, quoteId: q.id, vendorId: row.vendor.id, reason: b.reason, snapshot: snapshot as unknown as Prisma.InputJsonValue, byId: u.id } });
        await tx.vendorInvite.update({ where: { id: row.id }, data: { status: "SELECTED", phase: null, phaseAt: null } }); await tx.vendorInvite.updateMany({ where: { vendorRfqId: id, id: { not: row.id }, status: { not: "DECLINED" } }, data: { status: "NOT_SELECTED" } }); await tx.vendorRfq.update({ where: { id }, data: { status: "AWARDED", closedAt: now } }); return s;
      });
    } catch (e) { if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") throw new ConflictException("Somebody else has just selected a vendor for this request"); throw e; }
    const inv = await this.inviteOf(r, row.id); await this.quotes.event(inv, "SELECTED", { byId: u.id, details: { code: q.code } }); const told = b.tellVendor && (await this.quotes.mailVendor(row.id, { subject: `You were selected for ${r.ref}`, intro: ["Good news: we would like to work with you on this project.", "We will contact you about the next steps. Please wait for our purchase order before you start."], facts: [["Quotation number", `${q.code ?? ""}, version ${q.version}`]] }, { userId: u.id })); if (told) await this.prisma.vendorSelection.update({ where: { id: made.id }, data: { vendorTold: true } });
    await this.quotes.tellBuyer(inv, `${row.vendor.name} was selected (quotation ${q.code ?? `v${q.version}`})`, "high"); await this.quotes.vendorSelected({ inviteId: row.id, tenantId: r.tenantId, vendorRfqId: id, bidId: r.bidId, byId: u.id, selectionId: made.id }); await this.automations.on(r.tenantId, "vendor.selected", { inviteId: row.id, bidId: r.bidId });
    await this.log(u, "vendor_quotes.selected", r, { inviteId: row.id, vendorId: row.vendor.id, quoteId: q.id, code: q.code, reason: b.reason, told }); return { ...(await this.get(u, id)), vendorTold: told };
  }

  @RequireFeature("vendor_compare", "view")
  @Post(":id/unselect")
  @HttpCode(200)
  async unselect(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.allow(u, "vendor_compare", "approve", "You do not have permission to change the selection"); const { r } = await this.load(u, id, true); const { reason } = parse(z.object({ reason: text(2000).min(3, "Write down the reason") }), body); const s = await this.prisma.vendorSelection.findFirst({ where: { vendorRfqId: id, cancelledAt: null } }); if (!s) throw new BadRequestException("No vendor is selected"); if (await this.prisma.purchaseOrder.count({ where: { inviteId: s.inviteId, status: { notIn: ["CANCELLED", "DECLINED"] } } })) throw new ConflictException("There is a purchase order for this vendor. Cancel it first.");
    const sheet = await this.prisma.costSheet.findUnique({ where: { bidId: r.bidId }, select: { method: true, plans: true } }); const used = sheet?.method === "VENDOR" ? ((sheet.plans as { VENDOR?: { quotes?: { quoteId: string }[] } } | null)?.VENDOR?.quotes ?? []).map((x) => x.quoteId) : []; const priced = await this.prisma.vendorQuote.findMany({ where: { id: { in: used } }, select: { inviteId: true } }); const keep = priced.map((x) => x.inviteId);
    await this.prisma.$transaction([this.prisma.vendorSelection.update({ where: { id: s.id }, data: { cancelledAt: new Date(), cancelledById: u.id, cancelReason: reason } }), this.prisma.vendorInvite.updateMany({ where: { vendorRfqId: id, status: { in: ["SELECTED", "NOT_SELECTED"] }, quotes: { some: {} }, id: { notIn: keep } }, data: { status: "QUOTED" } }), this.prisma.vendorInvite.updateMany({ where: { vendorRfqId: id, status: "NOT_SELECTED", quotes: { none: {} } }, data: { status: "INVITED" } }), this.prisma.vendorRfq.update({ where: { id }, data: r.deadline > new Date() ? { status: "SENT", closedAt: null } : { status: "CLOSED" } })]);
    await this.quotes.event({ tenantId: r.tenantId, id: s.inviteId, vendorRfqId: id }, "UNSELECTED", { byId: u.id, details: { reason } }); await this.log(u, "vendor_quotes.unselected", r, { inviteId: s.inviteId, reason }); return this.get(u, id);
  }

  // ---------------------------------------------------------------- New vendors
  /** Approve, refuse, or say that the company is already in the directory. Until then it takes part and cannot be selected. */
  @Post(":id/invites/:inviteId/registration")
  @HttpCode(200)
  async registration(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("inviteId") inviteId: string, @Body() body: unknown) {
    this.allow(u, "vendors", "edit", "You do not have permission to change vendors"); const { r } = await this.load(u, id); const i = await this.inviteOf(r, inviteId); const b = parse(z.object({ decision: z.enum(["APPROVE", "REFUSE", "MERGE"]), into: z.string().uuid().optional(), note: text(1000).optional() }), body); const v = await this.prisma.company.findUniqueOrThrow({ where: { id: i.vendorId } }); if (v.vendorStatus !== "PENDING") throw new ConflictException("This vendor was already decided"); const tenantId = r.tenantId;
    if (b.decision === "MERGE") {
      const to = b.into && (await this.prisma.company.findFirst({ where: { id: b.into, tenantId, type: { in: ["VENDOR", "BOTH"] }, archivedAt: null, vendorStatus: "ACTIVE" } })); if (!to) throw new BadRequestException("Choose an active vendor of your directory"); if (await this.prisma.vendorInvite.count({ where: { vendorRfqId: { in: (await this.prisma.vendorInvite.findMany({ where: { vendorId: v.id }, select: { vendorRfqId: true } })).map((x) => x.vendorRfqId) }, vendorId: to.id } })) throw new ConflictException(`${to.name} already takes part in this request`);
      const people = await this.prisma.contact.findMany({ where: { companyId: v.id } }); const has = new Set((await this.prisma.contact.findMany({ where: { companyId: to.id }, select: { email: true } })).map((c) => c.email?.toLowerCase()));
      await this.prisma.$transaction([this.prisma.vendorInvite.updateMany({ where: { vendorId: v.id, tenantId }, data: { vendorId: to.id } }), this.prisma.vendorActivity.create({ data: { tenantId, vendorId: to.id, kind: "UPDATED", text: `Joined with ${v.name} (${v.code}), which registered itself`, details: { merged: v.id }, inviteId: i.id, byId: u.id } }), ...people.filter((c) => !has.has(c.email?.toLowerCase())).map((c) => this.prisma.contact.update({ where: { id: c.id }, data: { companyId: to.id, isPrimary: false } })), this.prisma.company.update({ where: { id: v.id }, data: { vendorStatus: "INACTIVE", archivedAt: new Date(), notes: [v.notes, `Same company as ${to.code}`].filter(Boolean).join("\n") } })]);
      await this.quotes.event(i, "MERGED", { byId: u.id, details: { into: to.name } }); await this.log(u, "vendor_quotes.vendor_merged", r, { from: v.id, into: to.id });
    } else {
      const yes = b.decision === "APPROVE"; await this.prisma.$transaction([this.prisma.company.update({ where: { id: v.id }, data: yes ? { vendorStatus: "ACTIVE", verifiedAt: new Date(), verifiedById: u.id } : { vendorStatus: "INACTIVE" } }), this.prisma.vendorActivity.create({ data: { tenantId, vendorId: v.id, kind: "STATUS", text: yes ? "ACTIVE" : "INACTIVE", details: { registration: true, ...(b.note ? { note: b.note } : {}) }, byId: u.id } })]);
      await this.quotes.event(i, yes ? "APPROVED" : "REFUSED", { byId: u.id, details: b.note ? { note: b.note } : {} }); await this.log(u, yes ? "vendor_quotes.vendor_approved" : "vendor_quotes.vendor_refused", r, { vendorId: v.id, note: b.note }); if (yes) await this.quotes.mailVendor(i.id, { subject: `Your company is now registered with ${await this.quotes.org(tenantId)}`, intro: ["Thank you for registering. We checked your details and added your company to our vendors."] }, { userId: u.id });
    }
    return this.get(u, id);
  }
  /** Companies in the directory that could be the same as a new one. */
  @Get(":id/invites/:inviteId/twins")
  async twins(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("inviteId") inviteId: string) {
    if (!can(u, "vendors")) throw new ForbiddenException("You cannot open the vendor directory"); const { r } = await this.load(u, id); const i = await this.inviteOf(r, inviteId); const v = await this.prisma.company.findUniqueOrThrow({ where: { id: i.vendorId } }); const host = (x: string | null) => (x ?? "").toLowerCase().replace(/^https?:\/\/(www\.)?/, "").split("/")[0]; const domain = i.email.split("@")[1]; const free = /^(gmail|yahoo|outlook|hotmail|icloud|proton|aol|gmx|live)\./.test(domain); const first = v.name.split(/\s+/).find((w) => w.length >= 4);
    const list = await this.prisma.company.findMany({ where: { tenantId: r.tenantId, type: { in: ["VENDOR", "BOTH"] }, archivedAt: null, vendorStatus: "ACTIVE", id: { not: v.id }, OR: [...(first ? [{ name: { contains: first, mode: "insensitive" as const } }] : []), ...(!free ? [{ contacts: { some: { email: { endsWith: `@${domain}`, mode: "insensitive" as const } } } }] : []), ...(host(v.website) ? [{ website: { contains: host(v.website), mode: "insensitive" as const } }] : []), { name: { equals: v.name, mode: "insensitive" } }] }, select: { id: true, code: true, name: true, country: true, website: true }, take: 10 }); return list;
  }

  // ---------------------------------------------------------------- Excel, CSV and PDF
  @RequireFeature("vendor_compare", "view")
  @Get(":id/export")
  async export(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("format") format = "xlsx", @Res() res: Response) {
    const { r, bid, b, w } = await this.whole(u, id); const cur = bid.currency; const org = await this.quotes.org(r.tenantId); const rows = b.rows.filter((x) => x.versions.length && x.stage !== "CANCELLED").sort((a, c) => (a.versions[0].netInBid ?? 1e15) - (c.versions[0].netInBid ?? 1e15)); const c = (v: string) => countryByCode(v)?.name ?? v; const d = (v: Date | null | undefined) => v ?? ""; await this.log(u, "vendor_quotes.exported", r, { format });
    return sendTable(res, format, `Vendor quotations ${bid.ref}`, ["Vendor", "Vendor ID", "Quotation", "Version", "Status", "Currency", "Before tax", `Before tax (${cur})`, "Above lowest", "Per unit", "Days", "Sample covered", "Payment terms", "Valid until", "Score", "Assessment", "Received"],
      rows.map((x) => { const q = x.versions[0]; return [x.vendor.name, x.vendor.code, q.code ?? "", q.version, x.stageLabel, q.currency, q.net === null ? "" : Number(q.net) + Number(q.additional ?? 0), q.netInBid ?? "", x.fromLowest ? `${x.fromLowest.percent}%` : "", q.perUnit ?? "", q.days ?? "", q.coverage === null ? "" : `${q.coverage}%`, q.paymentTerms ?? "", d(q.validUntil), x.score?.score ?? "", x.verdict ? VERDICTS[x.verdict.verdict] : "", q.at]; }), [
        { name: "Reasons", header: ["Vendor", "Assessment", "Reasons"], rows: rows.map((x) => [x.vendor.name, x.verdict ? VERDICTS[x.verdict.verdict] : "", x.verdict?.points.map((p) => p.text).join("; ") ?? ""]) },
        { name: "Scores", header: ["Vendor", "Criterion", "Weight", "Marks", "Why"], rows: rows.flatMap((x) => (x.score?.parts ?? []).map((p) => [x.vendor.name, CRITERIA[p.key].name, p.weight, p.value ?? "", p.reason])) },
        { name: "Prices per country", header: ["Vendor", "Country", "Price per complete", "Currency", `In ${cur}`, "Set-up", "Can deliver"], rows: rows.flatMap((x) => x.versions[0].perCountry.map((l) => [x.vendor.name, c(l.country), Number(l.cpi), x.versions[0].currency, l.inBid ?? "", l.setupFee ? Number(l.setupFee) : "", l.feasible ?? ""])) },
        { name: "Prices per service", header: ["Vendor", "Service", "Country", "Quantity", "Price", "Currency", `In ${cur}`], rows: rows.flatMap((x) => x.versions[0].perService.map((l) => [x.vendor.name, l.service, l.country ? c(l.country) : "", Number(l.quantity), Number(l.unitRate), x.versions[0].currency, l.inBid ?? ""])) },
        { name: "All answers", header: ["Vendor", "Question", "Answer"], rows: rows.flatMap((x) => QUOTE_FIELDS.filter((f) => x.versions[0].fields[f.key]).map((f) => [x.vendor.name, f.label, f.kind === "choice" ? FEASIBILITY.find((o) => o.value === x.versions[0].fields[f.key])?.label ?? "" : x.versions[0].fields[f.key]])) },
        { name: "Versions", header: ["Vendor", "Quotation", "Version", "Received", "Currency", "Before tax"], rows: rows.flatMap((x) => x.versions.map((q) => [x.vendor.name, q.code ?? "", q.version, q.at, q.currency, q.net === null ? "" : Number(q.net) + Number(q.additional ?? 0)])) },
        { name: "All vendors", header: ["Vendor", "Status", "Invited", "Opened", "Read", "Answered"], rows: b.rows.map((x) => [x.vendor.name, x.stageLabel, d(x.times.sent), d(x.times.opened), d(x.times.viewed), d(x.times.answered)]) },
      ].filter((s) => s.rows.length), { company: org, by: u.name, sheet: "Comparison", facts: [["Request", r.ref], ["Quotations", `${b.stats.received} of ${b.stats.invited}`], [`Lowest (${cur})`, b.stats.lowest?.toFixed(2) ?? "-"], [`Average (${cur})`, b.stats.average?.toFixed(2) ?? "-"], [`Highest (${cur})`, b.stats.highest?.toFixed(2) ?? "-"], ["Scoring", w.name]] });
  }
}
