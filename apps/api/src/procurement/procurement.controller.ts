import { assertOrganisationOpen } from "../common/organisation";
import { OwnershipService } from "../ops/ownership.guard";
import { recordBidStatus } from "../ops/flow";
import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import Decimal from "decimal.js";
import { formatOf, formatQuantity, formatSummary, specParts, compareQuotes, DEFAULT_WEIGHTS, PO_TRANSITIONS, sanitizeForVendors, type PoStatus, type QuoteForCompare, type Weights } from "@sampbidx/core";
import { MailAutomationService } from "../design/automations";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Public, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { bidWhere } from "../common/scope";
import { nextRef } from "../common/counters";
import { FilesService } from "../files/files.service";
import { NotifyService } from "../notifications/notify.service";
import { hashToken, ProcurementService } from "./procurement.service";

const money = z.union([z.number(), z.string().regex(/^\d+(\.\d+)?$/)]).transform((v) => String(v));
const quoteLine = z.object({ country: z.string().length(2).transform((s) => s.toUpperCase()), feasible: z.number().int().min(0).max(10_000_000).nullable().optional(), cpi: money.nullable().optional(), setupFee: money.nullable().optional(), note: z.string().max(500).optional() });
export const quoteSchema = z.object({
  currency: z.string().length(3).transform((s) => s.toUpperCase()), lines: z.array(quoteLine).min(1).max(200),
  timelineDays: z.number().int().min(0).max(3650).nullable().optional(), paymentTerms: z.string().max(300).nullable().optional(),
  validUntil: z.coerce.date().nullable().optional(), notes: z.string().max(5000).nullable().optional(), attachmentIds: z.array(z.string()).max(20).default([]),
  totalCost: money.nullable().optional(), additionalCharges: money.nullable().optional(), taxes: money.nullable().optional(), sampleAvailable: z.number().int().min(0).max(10_000_000).nullable().optional(), feasibilityNote: z.string().trim().max(2000).nullable().optional(),
  /** When a quotation that came by e-mail or phone was received. Only staff can say this. */ receivedAt: z.coerce.date().optional(),
  /** The vendor's own number, service by service prices, and how the price treats tax */
  reference: z.string().trim().max(120).nullable().optional(), deliveryTimeline: z.string().trim().max(300).nullable().optional(), channel: z.enum(["EMAIL", "PHONE", "WHATSAPP", "PORTAL", "OTHER"]).nullable().optional(),
  items: z.array(z.object({ id: z.string().min(1).max(40), service: z.string().trim().min(1, "Name the service").max(160), description: z.string().trim().max(500).optional(), country: z.string().length(2).toUpperCase().nullable().optional(), quantity: money, unitRate: money })).max(300).default([]),
  taxPercent: money.refine((v) => Number(v) <= 100, "At most 100%").nullable().optional(), taxIncluded: z.boolean().default(false),
}).refine((q) => !q.taxIncluded || Number(q.taxPercent) > 0, { path: ["taxPercent"], message: "Enter the tax rate that is included in the price" });
const requirement = z.object({ country: z.string().length(2), sampleSize: z.number().int().min(0).max(10_000_000).default(0), loi: z.number().min(0).max(600).nullable().optional(), ir: z.number().min(0).max(100).nullable().optional(), audience: z.string().max(500).optional(), notes: z.string().max(2000).optional() });

type Line = { country: string; feasible?: number | null; cpi?: string | null; setupFee?: string | null; note?: string };

/** Vendor procurement: sanitised vendor RFQs, invitations, quotations, comparison, negotiation and purchase orders. */
@RequireFeature("procurement", "view")
@Controller("procurement")
export class ProcurementController {
  constructor(private prisma: PrismaService, private audit: AuditService, private svc: ProcurementService, private files: FilesService, private own: OwnershipService, private automations: MailAutomationService) {}

  private tid(u: AuthUser) { return u.tenantId as string; }
  private edit(u: AuthUser) { if (!can(u, "procurement", "edit")) throw new ForbiddenException("Your workspace can only view procurement"); }

  private async rfq(u: AuthUser, id: string, write = false) {
    const r = await this.prisma.vendorRfq.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!r) throw new NotFoundException("Vendor request not found");
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: r.bidId }), include: { client: { include: { contacts: true } }, countries: true } });
    if (!bid) throw new NotFoundException("Vendor request not found");
    if (write) await this.own.assertBid(u, bid.id);
    return { r, bid };
  }

  /** Purchase costs are removed for people who may not see them (spec section 34). */
  private redactLines(u: AuthUser, lines: Line[]) {
    return can(u, "view_costs") ? lines : lines.map((l) => ({ ...l, cpi: null, setupFee: null }));
  }

  // ------------------------------------------------------------ vendor matching and scorecards
  @Get("vendors")
  async vendors(@CurrentUser() u: AuthUser, @Query() q: Record<string, string>) {
    const vendors = await this.prisma.company.findMany({
      where: {
        tenantId: this.tid(u), type: { in: ["VENDOR", "BOTH"] }, archivedAt: null,
        ...(q.country ? { countriesCovered: { has: q.country.toUpperCase() } } : {}),
        ...(q.methodology ? { methodologies: { has: q.methodology } } : {}),
        ...(q.service ? { services: { has: q.service } } : {}),
        ...(q.industry ? { industry: { contains: q.industry, mode: "insensitive" } } : {}),
        ...(q.minQuality ? { qualityScore: { gte: Number(q.minQuality) } } : {}),
        ...(q.q ? { name: { contains: q.q, mode: "insensitive" } } : {}),
      },
      include: { contacts: { where: { isPrimary: true }, take: 1 } }, orderBy: { name: "asc" }, take: 500,
    });
    const ids = vendors.map((v) => v.id);
    const invites = await this.prisma.vendorInvite.findMany({ where: { tenantId: this.tid(u), vendorId: { in: ids } }, select: { vendorId: true, status: true, sentAt: true, respondedAt: true } });
    const pos = await this.prisma.purchaseOrder.findMany({ where: { tenantId: this.tid(u), vendorId: { in: ids } }, select: { vendorId: true, status: true, dueDate: true, deliveries: true } });
    return vendors.map((v) => {
      const mine = invites.filter((i) => i.vendorId === v.id);
      const answered = mine.filter((i) => i.respondedAt);
      const hours = answered.map((i) => (i.respondedAt!.getTime() - i.sentAt.getTime()) / 3_600_000);
      const vpos = pos.filter((p) => p.vendorId === v.id);
      const delivered = vpos.filter((p) => ["DELIVERED", "INVOICED", "PAID"].includes(p.status));
      return {
        id: v.id, code: v.code, name: v.name, countries: v.countriesCovered, methodologies: v.methodologies, services: v.services, industry: v.industry,
        qualityScore: v.qualityScore, deliveryScore: v.deliveryScore, riskLevel: v.riskLevel, contact: v.contacts[0] ? { name: v.contacts[0].name, email: v.contacts[0].email } : null,
        scorecard: {
          invited: mine.length, responded: answered.length, responseRate: mine.length ? Math.round((answered.length / mine.length) * 100) : null,
          avgResponseHours: hours.length ? Math.round(hours.reduce((a, b) => a + b, 0) / hours.length) : null,
          selected: mine.filter((i) => i.status === "SELECTED").length, purchaseOrders: vpos.length, delivered: delivered.length,
        },
      };
    });
  }

  // ------------------------------------------------------------ vendor RFQs
  @Get("rfqs")
  async list(@CurrentUser() u: AuthUser, @Query("bidId") bidId?: string, @Query("status") status?: string) {
    const bids = await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { archivedAt: null, ...(bidId ? { id: bidId } : {}) }), select: { id: true, ref: true, title: true } });
    const bm = new Map(bids.map((b) => [b.id, b]));
    const rows = await this.prisma.vendorRfq.findMany({ where: { tenantId: this.tid(u), archivedAt: null, bidId: { in: [...bm.keys()] }, ...(status ? { status } : {}) }, include: { invites: { select: { status: true } } }, orderBy: { createdAt: "desc" }, take: 300 });
    return rows.map(({ invites, brief: _b, ...r }) => ({ ...r, bid: bm.get(r.bidId), invited: invites.length, quoted: invites.filter((i) => ["QUOTED", "SELECTED", "NOT_SELECTED"].includes(i.status)).length, declined: invites.filter((i) => i.status === "DECLINED").length }));
  }

  /** Suggested sanitised draft from a bid: the user reviews it before anything is saved or sent. */
  @Post("rfqs/draft")
  async draft(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.edit(u);
    const { bidId } = parse(z.object({ bidId: z.string() }), body);
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }), include: { client: { include: { contacts: true } }, countries: true, rfq: true } });
    if (!bid) throw new NotFoundException("Bid not found");
    const spec = bid.masterSpec as Record<string, unknown>;
    const original = [bid.rfq?.sourceText ?? "", typeof spec.notes === "string" ? spec.notes : ""].filter(Boolean).join("\n\n");
    const s = sanitizeForVendors(original, this.confidential(bid));
    const requirements = bid.countries.map((c) => {
      let v = c.values as Record<string, unknown>;
      const parts = specParts(c.country, v, bid.category); const first = parts[0]; const unit = formatOf(first?.values ?? {}, first?.part ?? "quantitative");
      // Vendors have to know what is counted and for whom: 4 groups are not 4 completes.
      const notes = parts.length > 1 || !unit.card ? parts.map((p) => [[p.values.groupName, p.values.methodology].filter(Boolean).join(", "), formatSummary(p.values, p.part)].filter(Boolean).join(": ")).filter(Boolean).join("\n").slice(0, 2000) : "";
      const count = parts.filter((p) => formatOf(p.values, p.part).unit[0] === unit.unit[0]).reduce((a, p) => a + (formatQuantity(p.values, p.part) ?? 0), 0); v = first?.values ?? v;
      return { ...(notes ? { notes } : {}), country: c.country, sampleSize: Math.round(count), loi: v.loi != null ? Number(v.loi) : null, ir: v.ir != null ? Number(v.ir) : null, audience: String(v.audience ?? v.targetAudience ?? "") };
    });
    return { title: `${bid.category === "qualitative" ? "Qualitative" : bid.category === "mixed" ? "Mixed-method" : bid.category === "other" ? "Services" : "Quantitative"} study: ${requirements.map((r) => r.country).join(", ") || "countries to confirm"}`, brief: s.text.slice(0, 20000), removed: s.removed, requirements, original: original.slice(0, 20000) };
  }

  confidential(bid: { client: { name: string; website: string | null; contacts: { name: string; email: string | null }[] } }) {
    const words = [bid.client.name, ...bid.client.name.split(/\s+/).filter((w) => w.length >= 5), ...bid.client.contacts.map((c) => c.name), bid.client.website?.replace(/^https?:\/\/(www\.)?/, "").split("/")[0] ?? ""];
    return words.filter(Boolean) as string[];
  }

  @Post("rfqs")
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.edit(u);
    const b = parse(z.object({ bidId: z.string(), title: z.string().trim().min(3).max(200), brief: z.string().max(20000).default(""), requirements: z.array(requirement).min(1, "Add at least one country").max(200), deadline: z.coerce.date(), attachmentIds: z.array(z.string()).max(20).default([]), rankFeedback: z.boolean().default(false), requestedCosting: z.string().trim().max(1000).nullable().optional(), methodology: z.string().trim().max(500).nullable().optional() }), body);
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: b.bidId }), include: { client: { include: { contacts: true } } } });
    if (!bid) throw new NotFoundException("Bid not found");
    await this.own.assertBid(u, bid.id);
    if (b.deadline <= new Date()) throw new BadRequestException({ message: "The deadline must be in the future", fields: [{ path: "deadline", message: "Must be in the future" }] });
    // The server sanitises again: a user cannot paste client details back in
    const s = sanitizeForVendors(b.brief, this.confidential(bid));
    const t2 = sanitizeForVendors(b.title, this.confidential(bid));
    const rfq = await this.prisma.$transaction(async (tx) => {
      const ref = await nextRef(tx, this.tid(u), "vendor_rfq", "VRQ");
      return tx.vendorRfq.create({ data: { tenantId: this.tid(u), ref, bidId: bid.id, title: t2.text, brief: s.text, requirements: b.requirements as object, deadline: b.deadline, attachmentIds: b.attachmentIds, rankFeedback: b.rankFeedback, requestedCosting: b.requestedCosting ? sanitizeForVendors(b.requestedCosting, this.confidential(bid)).text : null, methodology: b.methodology ?? null, createdById: u.id } });
    });
    if (["draft", "under_analysis"].includes(bid.status)) {
      await this.prisma.$transaction(async (tx) => {
        await tx.bid.update({ where: { id: bid.id }, data: { status: "procurement_pending" } });
        await recordBidStatus(tx, { bidId: bid.id, from: bid.status, to: "procurement_pending", byId: u.id, note: `Vendor request ${rfq.ref} created` });
      });
    }
    await this.audit.log(u, "procurement.rfq_created", { entityType: "VendorRfq", entityId: rfq.id, details: { ref: rfq.ref, bidId: bid.id, removed: s.removed.length + t2.removed.length } });
    return { ...rfq, removed: [...t2.removed, ...s.removed] };
  }

  @Get("rfqs/:id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query() q: Record<string, string>) {
    const { r, bid } = await this.rfq(u, id);
    const invites = await this.prisma.vendorInvite.findMany({ where: { vendorRfqId: r.id }, include: { quotes: { orderBy: { version: "desc" } } }, orderBy: { sentAt: "asc" } });
    const vendors = await this.prisma.company.findMany({ where: { id: { in: invites.map((i) => i.vendorId) } }, select: { id: true, name: true, code: true, qualityScore: true, deliveryScore: true, riskLevel: true } });
    const vm = new Map(vendors.map((v) => [v.id, v]));
    const negotiations = await this.prisma.negotiationEntry.findMany({ where: { tenantId: this.tid(u), inviteId: { in: invites.map((i) => i.id) } }, orderBy: { createdAt: "asc" } });
    const pos = await this.prisma.purchaseOrder.findMany({ where: { tenantId: this.tid(u), vendorRfqId: r.id }, include: { invoices: true }, orderBy: { createdAt: "desc" } });
    const costs = can(u, "view_costs");
    const weights: Weights = { ...DEFAULT_WEIGHTS, ...Object.fromEntries(Object.entries(q).filter(([k]) => k in DEFAULT_WEIGHTS).map(([k, v]) => [k, Math.max(0, Math.min(100, Number(v) || 0))])) };
    const forCompare: QuoteForCompare[] = invites.filter((i) => i.quotes[0]).map((i) => {
      const v = vm.get(i.vendorId);
      const qt = i.quotes[0];
      return { inviteId: i.id, vendorId: i.vendorId, vendorName: v?.name ?? "Vendor", currency: qt.currency, lines: qt.lines as Line[], timelineDays: qt.timelineDays, paymentTerms: qt.paymentTerms, validUntil: qt.validUntil?.toISOString() ?? null, sentAt: i.sentAt, submittedAt: qt.createdAt, qualityScore: v?.qualityScore, deliveryScore: v?.deliveryScore, riskLevel: v?.riskLevel };
    });
    const needs = (r.requirements as { country: string; sampleSize: number }[]).map((x) => ({ country: x.country, sampleSize: x.sampleSize }));
    const comparison = costs ? compareQuotes(needs, forCompare, weights) : null;
    return {
      ...r, bid: { id: bid.id, ref: bid.ref, title: bid.title, currency: bid.currency, status: bid.status, client: bid.client.name },
      attachments: await this.files.meta(r.attachmentIds),
      invites: invites.map((i) => ({
        id: i.id, vendorId: i.vendorId, vendor: vm.get(i.vendorId), email: i.email, contactName: i.contactName, countries: i.countries, status: i.status,
        sentAt: i.sentAt, emailedAt: i.emailedAt, viewedAt: i.viewedAt, respondedAt: i.respondedAt, lastReminderAt: i.lastReminderAt, declineReason: i.declineReason,
        quotes: i.quotes.map((qt) => ({ ...qt, ...(costs ? {} : { totalCost: null, additionalCharges: null, taxes: null }), lines: this.redactLines(u, qt.lines as Line[]) })),
      })),
      negotiations: negotiations.map((n) => ({ ...n, amount: costs ? n.amount : null })),
      purchaseOrders: pos.map((p) => ({ ...p, total: costs ? p.total : null, lines: costs ? p.lines : null, invoices: p.invoices.map((iv) => ({ ...iv, amount: costs ? iv.amount : null })) })),
      comparison, weights, canSeeCosts: costs, canEdit: !r.archivedAt && can(u, "procurement", "edit"),
    };
  }

  @Put("rfqs/:id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.edit(u);
    const { r, bid } = await this.rfq(u, id, true);
    const b = parse(z.object({ title: z.string().trim().min(3).max(200).optional(), brief: z.string().max(20000).optional(), requirements: z.array(requirement).min(1).max(200).optional(), deadline: z.coerce.date().optional(), attachmentIds: z.array(z.string()).max(20).optional(), rankFeedback: z.boolean().optional() }), body);
    if (["AWARDED", "CANCELLED"].includes(r.status)) throw new BadRequestException("This request is closed");
    if (r.status !== "DRAFT" && (b.requirements || b.brief !== undefined || b.title)) throw new BadRequestException("After sending you can only change the deadline. Create a new request for different requirements.");
    if (b.deadline && b.deadline <= new Date()) throw new BadRequestException("The deadline must be in the future");
    const conf = this.confidential(bid);
    const data = {
      ...(b.title ? { title: sanitizeForVendors(b.title, conf).text } : {}), ...(b.brief !== undefined ? { brief: sanitizeForVendors(b.brief, conf).text } : {}),
      ...(b.requirements ? { requirements: b.requirements as object } : {}), ...(b.deadline ? { deadline: b.deadline, ...(r.status === "CLOSED" ? { status: "SENT", closedAt: null } : {}) } : {}),
      ...(b.attachmentIds ? { attachmentIds: b.attachmentIds } : {}), ...(b.rankFeedback !== undefined ? { rankFeedback: b.rankFeedback } : {}),
    };
    await this.prisma.vendorRfq.update({ where: { id }, data });
    await this.audit.log(u, "procurement.rfq_updated", { entityType: "VendorRfq", entityId: id, details: { fields: Object.keys(data) } });
    return this.get(u, id, {});
  }

  /** Adds vendors. Each gets a personal portal link; e-mails go out when the request is sent and SMTP is connected. */
  @Post("rfqs/:id/invite")
  async invite(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown, quiet = false) {
    this.edit(u);
    const { r } = await this.rfq(u, id, true);
    if (["AWARDED", "CANCELLED", "CLOSED"].includes(r.status)) throw new BadRequestException("This request is closed");
    const b = parse(z.object({ vendors: z.array(z.object({ vendorId: z.string(), email: z.string().email().optional(), countries: z.array(z.string().length(2)).default([]) })).min(1).max(2000), channel: z.enum(["EMAIL", "PHONE", "WHATSAPP", "PORTAL", "OTHER"]).default("EMAIL"), assignedToId: z.string().uuid().nullable().optional(), dueAt: z.coerce.date().nullable().optional() }), body);
    if (b.dueAt && (b.dueAt <= new Date() || b.dueAt > r.deadline)) throw new BadRequestException("A vendor's own deadline lies between now and the deadline of the request");
    if (b.assignedToId && !(await this.prisma.user.findFirst({ where: { id: b.assignedToId, tenantId: this.tid(u), status: "ACTIVE" }, select: { id: true } }))) throw new BadRequestException("The employee was not found");
    const vendors = await this.prisma.company.findMany({ where: { tenantId: this.tid(u), id: { in: b.vendors.map((v) => v.vendorId) }, type: { in: ["VENDOR", "BOTH"] }, archivedAt: null }, include: { contacts: true } });
    const created: string[] = [];
    const skipped: string[] = [];
    for (const v of b.vendors) {
      const co = vendors.find((x) => x.id === v.vendorId);
      if (!co) { skipped.push(v.vendorId); continue; }
      if (co.vendorStatus !== "ACTIVE") { skipped.push(`${co.name} (inactive)`); continue; }
      const contact = co.contacts.find((c) => c.isPrimary && c.email) ?? co.contacts.find((c) => c.email);
      const email = (v.email ?? contact?.email ?? "").toLowerCase();
      if (!email) { skipped.push(co.name); continue; }
      const exists = await this.prisma.vendorInvite.findUnique({ where: { vendorRfqId_vendorId: { vendorRfqId: r.id, vendorId: co.id } } });
      if (exists) { skipped.push(co.name); continue; }
      const tok = this.svc.mintToken();
      const inv = await this.prisma.vendorInvite.create({ data: { tenantId: this.tid(u), vendorRfqId: r.id, vendorId: co.id, email, contactName: contact?.name ?? null, tokenHash: tok.tokenHash, tokenEnc: tok.tokenEnc, countries: v.countries.map((c) => c.toUpperCase()), channel: b.channel, assignedToId: b.assignedToId ?? null, dueAt: b.dueAt ?? null } });
      created.push(inv.id);
      if (!quiet && r.status === "SENT" && b.channel === "EMAIL") await this.svc.email(this.tid(u), u.id, inv.id, "invite");
    }
    await this.audit.log(u, "procurement.vendors_invited", { entityType: "VendorRfq", entityId: id, details: { invited: created.length, skipped } });
    return { invited: created.length, skipped };
  }

  @Post("rfqs/:id/send")
  async send(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    this.edit(u);
    const { r } = await this.rfq(u, id, true);
    if (r.status !== "DRAFT") throw new BadRequestException("This request was already sent");
    if (r.deadline <= new Date()) throw new BadRequestException("Move the deadline into the future first");
    const invites = await this.prisma.vendorInvite.findMany({ where: { vendorRfqId: id } });
    if (!invites.length) throw new BadRequestException("Add at least one vendor first");
    await this.prisma.vendorRfq.update({ where: { id }, data: { status: "SENT", sentAt: new Date() } });
    await this.prisma.vendorInvite.updateMany({ where: { vendorRfqId: id }, data: { sentAt: new Date() } });
    let emailed = 0;
    // Many e-mails go through the outbox, so nobody waits for a mail server.
    const queue = invites.length > 10;
    for (const i of invites) if (i.channel === "EMAIL" && await this.svc.email(this.tid(u), u.id, i.id, "invite", queue)) emailed++;
    await this.audit.log(u, "procurement.rfq_sent", { entityType: "VendorRfq", entityId: id, details: { vendors: invites.length, emailed } });
    return { vendors: invites.length, emailed, smtp: emailed > 0 || (await this.svc.smtpReady(this.tid(u))) };
  }

  @Post("rfqs/:id/close")
  async close(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.edit(u);
    const { r } = await this.rfq(u, id, true);
    const { cancel } = parse(z.object({ cancel: z.boolean().default(false) }), body ?? {});
    if (["AWARDED", "CANCELLED"].includes(r.status)) throw new BadRequestException("Already closed");
    await this.prisma.vendorRfq.update({ where: { id }, data: { status: cancel ? "CANCELLED" : "CLOSED", closedAt: new Date() } });
    await this.audit.log(u, cancel ? "procurement.rfq_cancelled" : "procurement.rfq_closed", { entityType: "VendorRfq", entityId: id });
    return { ok: true };
  }

  /** The vendor's personal link, for sharing when e-mail is not available. Shown to procurement editors only. */
  @Get("invites/:id/link")
  async link(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    this.edit(u);
    const inv = await this.invite_(u, id);
    await this.audit.log(u, "procurement.link_viewed", { entityType: "VendorInvite", entityId: id });
    return { url: this.svc.linkFor(inv) };
  }

  @Post("invites/:id/rotate-link")
  async rotate(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    this.edit(u);
    await this.invite_(u, id, true);
    const tok = this.svc.mintToken();
    await this.prisma.vendorInvite.update({ where: { id }, data: { tokenHash: tok.tokenHash, tokenEnc: tok.tokenEnc } });
    await this.audit.log(u, "procurement.link_rotated", { entityType: "VendorInvite", entityId: id });
    return { url: this.svc.linkFor(tok) };
  }

  @Post("invites/:id/remind")
  async remind(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    this.edit(u);
    const inv = await this.invite_(u, id, true);
    if (inv.vendorRfq.status !== "SENT") throw new BadRequestException("Send the request first");
    const ok = await this.svc.email(this.tid(u), u.id, id, "reminder");
    if (!ok) throw new BadRequestException("SMTP is not connected. Copy the vendor's link and send it yourself.");
    await this.audit.log(u, "procurement.reminder_sent", { entityType: "VendorInvite", entityId: id });
    return { ok: true };
  }

  private async invite_(u: AuthUser, id: string, write = false) {
    const inv = await this.prisma.vendorInvite.findFirst({ where: { id, tenantId: this.tid(u) }, include: { vendorRfq: true } });
    if (!inv) throw new NotFoundException("Invitation not found");
    await this.rfq(u, inv.vendorRfqId, write);
    return inv;
  }

  /** A quotation received by e-mail or document, entered by staff. Recorded with who entered it. */
  @Post("invites/:id/quote")
  async manualQuote(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.edit(u);
    if (!can(u, "view_costs")) throw new ForbiddenException("You cannot enter purchase costs");
    const inv = await this.invite_(u, id, true);
    const b = parse(quoteSchema, body);
    const q = await this.saveQuote(inv, b, "MANUAL", u.id);
    await this.audit.log(u, "procurement.quote_entered", { entityType: "VendorInvite", entityId: id, details: { version: q.version } });
    await this.automations.on(inv.tenantId, "vendor.costing_received", { inviteId: inv.id, bidId: (await this.prisma.vendorRfq.findUniqueOrThrow({ where: { id: inv.vendorRfqId }, select: { bidId: true } })).bidId });
    return q;
  }

  async saveQuote(inv: { id: string; tenantId: string; status: string; countries: string[] }, b: z.infer<typeof quoteSchema>, source: "PORTAL" | "MANUAL", userId: string | null) {
    const allowed = inv.countries.length ? new Set(inv.countries) : null;
    const lines = b.lines.filter((l) => !allowed || allowed.has(l.country));
    if (!lines.length) throw new BadRequestException("Quote at least one of the requested countries");
    if (new Set(b.items.map((x) => x.id)).size !== b.items.length) throw new BadRequestException("A line of the quotation is listed twice");
    // Lists and reports that only know one sum read it from here.
    const sum = b.items.length ? b.items.reduce((a, x) => a.plus(new Decimal(x.quantity).mul(x.unitRate)), new Decimal(0)).toFixed(2) : b.totalCost ?? null; const plus = b.additionalCharges ?? 0; const tax = b.taxIncluded || !Number(b.taxPercent) ? (b.taxIncluded ? null : b.taxes ?? null) : b.taxes ?? (sum ? new Decimal(sum).plus(plus).mul(b.taxPercent as string).div(100).toFixed(2) : null);
    const last = await this.prisma.vendorQuote.findFirst({ where: { inviteId: inv.id }, orderBy: { version: "desc" } });
    const at = source === "MANUAL" ? b.receivedAt : undefined;
    if (at && at > new Date(Date.now() + 60_000)) throw new BadRequestException("The time of receipt cannot be in the future");
    const q = await this.prisma.vendorQuote.create({ data: { tenantId: inv.tenantId, inviteId: inv.id, version: (last?.version ?? 0) + 1, currency: b.currency, lines: lines as object, timelineDays: b.timelineDays ?? null, paymentTerms: b.paymentTerms ?? null, validUntil: b.validUntil ?? null, notes: b.notes ?? null, attachmentIds: b.attachmentIds, source, enteredById: userId, totalCost: sum, additionalCharges: b.additionalCharges ?? null, taxes: tax, reference: b.reference ?? null, items: b.items as object, taxPercent: b.taxPercent ?? null, taxIncluded: b.taxIncluded, deliveryTimeline: b.deliveryTimeline ?? null, channel: source === "PORTAL" ? "PORTAL" : b.channel ?? null, sampleAvailable: b.sampleAvailable ?? null, feasibilityNote: b.feasibilityNote ?? null, ...(at ? { createdAt: at } : {}) } });
    // The first answer decides the vendor's response time; later versions do not make it slower.
    const first = last ? (await this.prisma.vendorInvite.findUniqueOrThrow({ where: { id: inv.id }, select: { respondedAt: true } })).respondedAt : null;
    await this.prisma.vendorInvite.update({ where: { id: inv.id }, data: { status: ["SELECTED", "NOT_SELECTED"].includes(inv.status) ? inv.status : "QUOTED", respondedAt: first ?? at ?? new Date(), phase: null, phaseAt: null } });
    const total = sum ? new Decimal(sum) : lines.reduce((a, l) => a.plus(new Decimal(l.cpi ?? 0)), new Decimal(0));
    await this.prisma.negotiationEntry.create({ data: { tenantId: inv.tenantId, scope: "VENDOR", inviteId: inv.id, kind: last ? "REVISED" : "ORIGINAL", amount: total.toFixed(4), currency: b.currency, note: last ? `Revised quotation v${q.version}` : "Original quotation", byUserId: userId, byVendor: source === "PORTAL", visibleToVendor: true } });
    return q;
  }

  /** Counteroffer, target price, note or agreed price. Entries are append-only. */
  @Post("invites/:id/negotiate")
  async negotiate(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.edit(u);
    const inv = await this.invite_(u, id, true);
    const b = parse(z.object({ kind: z.enum(["COUNTER", "TARGET", "NOTE", "AGREED"]), amount: money.optional(), country: z.string().length(2).optional(), note: z.string().max(2000).optional(), visibleToVendor: z.boolean().default(true) }), body);
    if (b.kind !== "NOTE" && !b.amount) throw new BadRequestException("Enter an amount");
    if (b.amount && !can(u, "view_costs")) throw new ForbiddenException("You cannot negotiate purchase prices");
    const latest = await this.prisma.vendorQuote.findFirst({ where: { inviteId: id }, orderBy: { version: "desc" } });
    const e = await this.prisma.negotiationEntry.create({ data: { tenantId: this.tid(u), scope: "VENDOR", inviteId: id, kind: b.kind, amount: b.amount ?? null, currency: latest?.currency ?? null, country: b.country?.toUpperCase() ?? null, note: b.note ?? null, visibleToVendor: b.visibleToVendor, byUserId: u.id } });
    if (b.visibleToVendor && inv.vendorRfq.status === "SENT" && b.kind !== "AGREED") await this.svc.email(this.tid(u), u.id, id, "reminder").catch(() => false);
    await this.audit.log(u, "procurement.negotiation", { entityType: "VendorInvite", entityId: id, details: { kind: b.kind } });
    return e;
  }

  /** Selects vendors per country (with optional backups). Returns the costs so they can be applied to the bid. */
  @Post("rfqs/:id/select")
  async select(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.edit(u);
    if (!can(u, "view_costs")) throw new ForbiddenException("Selecting vendors needs access to purchase costs");
    const { r, bid } = await this.rfq(u, id, true);
    const b = parse(z.object({ allocations: z.array(z.object({ country: z.string().length(2), inviteId: z.string(), backupInviteId: z.string().nullable().optional(), quantity: z.number().int().min(0).optional() })).min(1).max(200), close: z.boolean().default(true) }), body);
    const invites = await this.prisma.vendorInvite.findMany({ where: { vendorRfqId: r.id }, include: { quotes: { orderBy: { version: "desc" }, take: 1 } } });
    const vendors = new Map((await this.prisma.company.findMany({ where: { id: { in: invites.map((i) => i.vendorId) } }, select: { id: true, name: true } })).map((v) => [v.id, v.name]));
    const costs = b.allocations.map((a) => {
      const inv = invites.find((i) => i.id === a.inviteId);
      const line = (inv?.quotes[0]?.lines as Line[] | undefined)?.find((l) => l.country === a.country.toUpperCase());
      if (!inv || !line?.cpi) throw new BadRequestException(`No quoted price for ${a.country} from the chosen vendor`);
      return { country: a.country.toUpperCase(), unitCost: new Decimal(line.cpi).toFixed(4), currency: inv.quotes[0].currency, source: `${vendors.get(inv.vendorId)} quote v${inv.quotes[0].version}`, inviteId: inv.id, backupInviteId: a.backupInviteId ?? null, quantity: a.quantity ?? null };
    });
    const chosen = new Set(costs.map((c) => c.inviteId));
    await this.prisma.$transaction([
      ...invites.map((i) => this.prisma.vendorInvite.update({ where: { id: i.id }, data: { status: chosen.has(i.id) ? "SELECTED" : i.status === "DECLINED" ? "DECLINED" : "NOT_SELECTED" } })),
      this.prisma.vendorRfq.update({ where: { id }, data: { status: b.close ? "AWARDED" : r.status, closedAt: b.close ? new Date() : r.closedAt, requirements: (r.requirements as object[]).map((x) => ({ ...(x as object), allocation: costs.filter((c) => c.country === (x as { country: string }).country).map((c) => ({ inviteId: c.inviteId, backupInviteId: c.backupInviteId, quantity: c.quantity })) })) as object } }),
    ]);
    for (const i of chosen) await this.automations.on(this.tid(u), "vendor.selected", { inviteId: i, bidId: r.bidId });
    await this.audit.log(u, "procurement.vendors_selected", { entityType: "VendorRfq", entityId: id, details: { allocations: costs.map((c) => ({ country: c.country, vendor: c.source })) } });
    return { bidId: bid.id, bidCurrency: bid.currency, costs };
  }

  // ------------------------------------------------------------ purchase orders
  @Get("purchase-orders")
  async pos(@CurrentUser() u: AuthUser, @Query("status") status?: string, @Query("vendorId") vendorId?: string) {
    const rows = await this.prisma.purchaseOrder.findMany({ where: { tenantId: this.tid(u), archivedAt: null, ...(status ? { status } : {}), ...(vendorId ? { vendorId } : {}) }, include: { invoices: true }, orderBy: { createdAt: "desc" }, take: 300 });
    const allowedBids = new Set((await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { id: { in: rows.map((r) => r.bidId).filter(Boolean) as string[] } }), select: { id: true } })).map((b) => b.id));
    const vendors = new Map((await this.prisma.company.findMany({ where: { id: { in: rows.map((r) => r.vendorId) } }, select: { id: true, name: true } })).map((v) => [v.id, v.name]));
    const costs = can(u, "view_costs");
    return rows.filter((r) => !r.bidId || allowedBids.has(r.bidId) || u.level === "super").map((r) => ({ ...r, vendor: vendors.get(r.vendorId), total: costs ? r.total : null, lines: costs ? r.lines : null, invoices: r.invoices.map((i) => ({ ...i, amount: costs ? i.amount : null })) }));
  }

  @Post("purchase-orders")
  async createPo(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.edit(u);
    if (!can(u, "view_costs")) throw new ForbiddenException("Purchase orders need access to purchase costs");
    const b = parse(z.object({ inviteId: z.string(), lines: z.array(z.object({ country: z.string().max(2).optional(), description: z.string().min(1).max(300), quantity: z.number().min(0), unitCost: money })).min(1).max(200), terms: z.string().max(5000).optional(), dueDate: z.coerce.date().optional() }), body);
    const inv = await this.invite_(u, b.inviteId, true);
    if (inv.status !== "SELECTED") throw new BadRequestException("Select this vendor before issuing a purchase order");
    const quote = await this.prisma.vendorQuote.findFirst({ where: { inviteId: inv.id }, orderBy: { version: "desc" } });
    const lines = b.lines.map((l) => ({ ...l, total: new Decimal(l.unitCost).mul(l.quantity).toFixed(2) }));
    const total = lines.reduce((a, l) => a.plus(l.total), new Decimal(0));
    const po = await this.prisma.$transaction(async (tx) => {
      const ref = await nextRef(tx, this.tid(u), "purchase_order", "PO");
      return tx.purchaseOrder.create({ data: { tenantId: this.tid(u), ref, vendorRfqId: inv.vendorRfqId, inviteId: inv.id, vendorId: inv.vendorId, bidId: inv.vendorRfq.bidId, currency: quote?.currency ?? "USD", lines: lines as object, total: total.toFixed(4), terms: b.terms ?? null, dueDate: b.dueDate ?? null, issuedById: u.id, history: [{ at: new Date(), to: "ISSUED", by: u.id }] as object } });
    });
    const emailed = await this.svc.email(this.tid(u), u.id, inv.id, "po").catch(() => false);
    await this.audit.log(u, "procurement.po_issued", { entityType: "PurchaseOrder", entityId: po.id, details: { ref: po.ref, total: po.total.toString(), currency: po.currency, emailed } });
    return { ...po, emailed };
  }

  @Post("purchase-orders/:id/status")
  async poStatus(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.edit(u);
    const b = parse(z.object({ to: z.enum(["IN_DELIVERY", "DELIVERED", "CANCELLED"]), note: z.string().max(1000).optional() }), body);
    const po = await this.prisma.purchaseOrder.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!po) throw new NotFoundException("Purchase order not found");
    if (!PO_TRANSITIONS[po.status as PoStatus].includes(b.to)) throw new BadRequestException(`A purchase order that is ${po.status.toLowerCase().replace("_", " ")} cannot move to ${b.to.toLowerCase().replace("_", " ")}`);
    await this.prisma.purchaseOrder.update({ where: { id }, data: { status: b.to, history: [...(po.history as object[]), { at: new Date(), from: po.status, to: b.to, by: u.id, note: b.note ?? null }] as object } });
    await this.audit.log(u, "procurement.po_status", { entityType: "PurchaseOrder", entityId: id, details: { from: po.status, to: b.to } });
    return { ok: true };
  }

  /** Reconciliation and payment: approve, reject or mark a vendor invoice paid. */
  @Post("invoices/:id/decision")
  async invoice(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.edit(u);
    if (!can(u, "view_costs")) throw new ForbiddenException("Invoices need access to purchase costs");
    const b = parse(z.object({ decision: z.enum(["APPROVE", "REJECT", "PAID"]), note: z.string().max(1000).optional(), paymentRef: z.string().max(200).optional() }), body);
    const iv = await this.prisma.vendorInvoice.findFirst({ where: { id, tenantId: this.tid(u) }, include: { po: { include: { invoices: true } } } });
    if (!iv) throw new NotFoundException("Invoice not found");
    if (b.decision === "PAID" && iv.status !== "APPROVED") throw new BadRequestException("Approve the invoice before marking it paid");
    if (b.decision !== "PAID" && iv.status !== "SUBMITTED") throw new BadRequestException("This invoice was already decided");
    if (b.decision === "REJECT" && !b.note) throw new BadRequestException("Give the vendor a reason");
    const status = b.decision === "APPROVE" ? "APPROVED" : b.decision === "REJECT" ? "REJECTED" : "PAID";
    await this.prisma.vendorInvoice.update({ where: { id }, data: { status, note: b.note ?? iv.note, decidedAt: new Date(), decidedById: u.id, ...(status === "PAID" ? { paidAt: new Date(), paymentRef: b.paymentRef ?? null } : {}) } });
    // When every invoice is paid and the paid amount covers the order, the PO is paid
    const others = iv.po.invoices.filter((x) => x.id !== id);
    const paid = [...others.filter((x) => x.status === "PAID").map((x) => new Decimal(x.amount)), ...(status === "PAID" ? [new Decimal(iv.amount)] : [])].reduce((a, x) => a.plus(x), new Decimal(0));
    if (status === "PAID" && paid.gte(iv.po.total) && iv.po.status === "INVOICED") await this.prisma.purchaseOrder.update({ where: { id: iv.poId }, data: { status: "PAID", history: [...(iv.po.history as object[]), { at: new Date(), from: "INVOICED", to: "PAID", by: u.id }] as object } });
    await this.audit.log(u, `procurement.invoice_${status.toLowerCase()}`, { entityType: "VendorInvoice", entityId: id, details: { po: iv.po.ref } });
    return { ok: true, status };
  }

  // ------------------------------------------------------------ client negotiation (separate workspace, spec section 33)
  @Get("negotiations/bid/:bidId")
  async clientNegotiation(@CurrentUser() u: AuthUser, @Param("bidId") bidId: string) {
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }), select: { id: true, currency: true, quotedValue: true } });
    if (!bid) throw new NotFoundException("Bid not found");
    const selling = can(u, "view_selling");
    const rows = await this.prisma.negotiationEntry.findMany({ where: { tenantId: this.tid(u), scope: "CLIENT", bidId }, orderBy: { createdAt: "asc" } });
    const first = rows.find((r) => r.kind === "ORIGINAL")?.amount ?? bid.quotedValue;
    const agreed = [...rows].reverse().find((r) => r.kind === "AGREED")?.amount ?? null;
    return { entries: rows.map((r) => ({ ...r, amount: selling ? r.amount : null })), original: selling ? first : null, agreed: selling ? agreed : null, concession: selling && first && agreed ? new Decimal(first).minus(agreed).toFixed(2) : null, currency: bid.currency };
  }
  @Post("negotiations/bid/:bidId")
  async addClientNegotiation(@CurrentUser() u: AuthUser, @Param("bidId") bidId: string, @Body() body: unknown) {
    if (!can(u, "bids", "edit")) throw new ForbiddenException("You cannot edit this bid");
    if (!can(u, "view_selling")) throw new ForbiddenException("Client negotiation needs access to selling prices");
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }), select: { id: true, currency: true } });
    if (!bid) throw new NotFoundException("Bid not found");
    await this.own.assertBid(u, bidId, "team");
    const b = parse(z.object({ kind: z.enum(["ORIGINAL", "CLIENT_COUNTER", "REVISED", "DISCOUNT", "AGREED", "NOTE"]), amount: money.optional(), note: z.string().max(2000).optional() }), body);
    if (b.kind !== "NOTE" && !b.amount) throw new BadRequestException("Enter an amount");
    const e = await this.prisma.negotiationEntry.create({ data: { tenantId: this.tid(u), scope: "CLIENT", bidId, kind: b.kind, amount: b.amount ?? null, currency: bid.currency, note: b.note ?? null, visibleToVendor: false, byUserId: u.id } });
    await this.audit.log(u, "bid.client_negotiation", { entityType: "Bid", entityId: bidId, details: { kind: b.kind } });
    return e;
  }
}

/** Secure vendor self-service portal. Access is by a personal, unguessable link; no SampBidX subscription needed. */
@Controller("public/vendor")
export class VendorPortalController {
  constructor(private prisma: PrismaService, private files: FilesService, private notify: NotifyService, private procurement: ProcurementController) {}

  private async inv(token: string) {
    const inv = await this.prisma.vendorInvite.findUnique({ where: { tokenHash: hashToken(String(token)) }, include: { vendorRfq: true } });
    const rests = inv && (inv.vendorRfq.archivedAt || (await this.prisma.bid.count({ where: { id: inv.vendorRfq.bidId, archivedAt: { not: null } } })));
    const expired = inv && inv.vendorRfq.deadline.getTime() + 180 * 86400_000 < Date.now();
    if (!inv || rests || inv.vendorRfq.status === "DRAFT" || inv.vendorRfq.status === "CANCELLED" || expired) throw new NotFoundException("This link is not valid. Ask the buyer for a new one.");
    await assertOrganisationOpen(this.prisma, inv.tenantId, "procurement");
    return inv;
  }

  private async tell(inv: { tenantId: string; vendorRfq: { createdById: string; ref: string; id: string } }, what: string) {
    await this.notify.send([inv.vendorRfq.createdById], { category: "rfq_received", type: "procurement.vendor_update", params: { ref: inv.vendorRfq.ref, what }, link: `/procurement/${inv.vendorRfq.id}`, tenantId: inv.tenantId });
  }

  @Public()
  @Get(":token")
  async view(@Param("token") token: string) {
    const inv = await this.inv(token);
    if (!inv.viewedAt) await this.prisma.vendorInvite.update({ where: { id: inv.id }, data: { viewedAt: new Date(), status: inv.status === "INVITED" ? "VIEWED" : inv.status } });
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: inv.tenantId } });
    const br = t.branding as { displayName?: string; logoUrl?: string };
    const vendor = await this.prisma.company.findUniqueOrThrow({ where: { id: inv.vendorId }, select: { name: true } });
    const reqs = (inv.vendorRfq.requirements as { country: string; sampleSize: number; loi?: number | null; ir?: number | null; audience?: string; notes?: string }[])
      .filter((r) => !inv.countries.length || inv.countries.includes(r.country)).map(({ country, sampleSize, loi, ir, audience, notes }) => ({ country, sampleSize, loi, ir, audience, notes }));
    const quotes = await this.prisma.vendorQuote.findMany({ where: { inviteId: inv.id }, orderBy: { version: "desc" } });
    const negotiation = await this.prisma.negotiationEntry.findMany({ where: { inviteId: inv.id, visibleToVendor: true }, orderBy: { createdAt: "asc" }, select: { id: true, kind: true, amount: true, currency: true, country: true, note: true, byVendor: true, createdAt: true } });
    const pos = await this.prisma.purchaseOrder.findMany({ where: { inviteId: inv.id }, include: { invoices: true }, orderBy: { createdAt: "desc" } });
    let rank: { country: string; position: number; of: number }[] | null = null;
    if (inv.vendorRfq.rankFeedback && quotes[0]) {
      // Only this vendor's position is shown, never other vendors' names or prices
      const all = await this.prisma.vendorInvite.findMany({ where: { vendorRfqId: inv.vendorRfqId }, include: { quotes: { orderBy: { version: "desc" }, take: 1 } } });
      rank = (quotes[0].lines as Line[]).filter((l) => l.cpi).map((l) => {
        const prices = all.map((a) => (a.quotes[0]?.lines as Line[] | undefined)?.find((x) => x.country === l.country)?.cpi).filter(Boolean).map((p) => Number(p)).sort((a, b) => a - b);
        return { country: l.country, position: prices.indexOf(Number(l.cpi)) + 1, of: prices.length };
      });
    }
    return {
      organisation: br.displayName || t.name, logoUrl: br.logoUrl ?? null, vendor: vendor.name,
      acknowledged: ["ACKNOWLEDGED", "UNDER_REVIEW"].includes(inv.phase ?? ""), ownDeadline: inv.dueAt,
      rfq: { requestedCosting: inv.vendorRfq.requestedCosting, methodology: inv.vendorRfq.methodology, ref: inv.vendorRfq.ref, title: inv.vendorRfq.title, brief: inv.vendorRfq.brief, deadline: inv.vendorRfq.deadline, status: inv.vendorRfq.status, requirements: reqs, attachments: await this.files.meta(inv.vendorRfq.attachmentIds) },
      invite: { status: inv.status, declineReason: inv.declineReason }, open: inv.vendorRfq.status === "SENT" && inv.vendorRfq.deadline > new Date() && !["SELECTED", "NOT_SELECTED"].includes(inv.status),
      quotes: await Promise.all(quotes.map(async (q) => ({ ...q, attachments: await this.files.meta(q.attachmentIds) }))), negotiation, rank,
      purchaseOrders: pos.map((p) => ({ id: p.id, ref: p.ref, status: p.status, currency: p.currency, lines: p.lines, total: p.total, terms: p.terms, dueDate: p.dueDate, issuedAt: p.issuedAt, deliveries: p.deliveries, invoices: p.invoices.map((i) => ({ id: i.id, number: i.number, amount: i.amount, currency: i.currency, status: i.status, note: i.note, submittedAt: i.submittedAt, paidAt: i.paidAt, paymentRef: i.paymentRef })) })),
    };
  }

  @Public()
  @Post(":token/quote")
  async quote(@Param("token") token: string, @Body() body: unknown) {
    const inv = await this.inv(token);
    const rfq = inv.vendorRfq;
    if (rfq.status !== "SENT") throw new BadRequestException("This request is not open for quotations");
    if (rfq.deadline < new Date()) throw new BadRequestException("The response deadline has passed. Ask the buyer to extend it.");
    if (["SELECTED", "NOT_SELECTED"].includes(inv.status)) throw new BadRequestException("A decision has already been made on this request");
    const b = parse(quoteSchema, body);
    const own = new Set((await this.prisma.attachment.findMany({ where: { id: { in: b.attachmentIds }, ownerId: `vendor:${inv.id}` }, select: { id: true } })).map((a) => a.id));
    if (b.attachmentIds.some((x) => !own.has(x))) throw new BadRequestException("One or more attachments were not found");
    const q = await this.procurement.saveQuote(inv, b, "PORTAL", null);
    await this.tell(inv, q.version > 1 ? `revised quotation v${q.version}` : "quotation received");
    return { version: q.version };
  }

  /** "We have it and are working on it." Tells the buyer without a price. */
  @Public()
  @Post(":token/acknowledge")
  async acknowledge(@Param("token") token: string) {
    const inv = await this.inv(token);
    if (inv.vendorRfq.status !== "SENT" || !["INVITED", "VIEWED"].includes(inv.status)) throw new BadRequestException("This request no longer waits for an answer");
    if (inv.phase !== "ACKNOWLEDGED") {
      await this.prisma.vendorInvite.update({ where: { id: inv.id }, data: { phase: "ACKNOWLEDGED", phaseAt: new Date() } });
      await this.prisma.vendorActivity.create({ data: { tenantId: inv.tenantId, vendorId: inv.vendorId, kind: "PHASE", text: "ACKNOWLEDGED", details: { byVendor: true, ref: inv.vendorRfq.ref }, bidId: inv.vendorRfq.bidId, inviteId: inv.id } });
      await this.tell(inv, "vendor acknowledged the request");
    }
    return { ok: true };
  }

  @Public()
  @Post(":token/decline")
  async decline(@Param("token") token: string, @Body() body: unknown) {
    const inv = await this.inv(token);
    const { reason } = parse(z.object({ reason: z.string().trim().min(2, "Tell the buyer why").max(1000) }), body);
    if (["SELECTED", "NOT_SELECTED"].includes(inv.status)) throw new BadRequestException("A decision has already been made");
    await this.prisma.vendorInvite.update({ where: { id: inv.id }, data: { status: "DECLINED", declineReason: reason, respondedAt: new Date() } });
    await this.tell(inv, "vendor declined");
    return { ok: true };
  }

  @Public()
  @Post(":token/message")
  async message(@Param("token") token: string, @Body() body: unknown) {
    const inv = await this.inv(token);
    const { note } = parse(z.object({ note: z.string().trim().min(1).max(2000) }), body);
    await this.prisma.negotiationEntry.create({ data: { tenantId: inv.tenantId, scope: "VENDOR", inviteId: inv.id, kind: "NOTE", note, byVendor: true, visibleToVendor: true } });
    await this.tell(inv, "new message from vendor");
    return { ok: true };
  }

  @Public()
  @Post(":token/files")
  async upload(@Param("token") token: string, @Body() body: unknown) {
    const inv = await this.inv(token);
    const b = parse(z.object({ name: z.string().min(1).max(200), mime: z.string().max(120), dataBase64: z.string().min(1) }), body);
    const recent = await this.prisma.attachment.count({ where: { ownerId: `vendor:${inv.id}`, createdAt: { gte: new Date(Date.now() - 3600_000) } } });
    if (recent > 100) throw new BadRequestException("Too many uploads. Please try again later.");
    return this.files.store({ id: `vendor:${inv.id}`, tenantId: inv.tenantId }, "procurement", b, inv.tenantId);
  }

  @Public()
  @Get(":token/files/:id")
  async download(@Param("token") token: string, @Param("id") id: string, @Res() res: Response) {
    const inv = await this.inv(token);
    const f = await this.prisma.attachment.findUnique({ where: { id } });
    if (!f || (!inv.vendorRfq.attachmentIds.includes(id) && f.ownerId !== `vendor:${inv.id}`)) throw new NotFoundException("File not found");
    res.setHeader("Content-Type", f.mime);
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(f.name)}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(Buffer.from(f.data));
  }

  private async po(token: string, poId: string) {
    const inv = await this.inv(token);
    const po = await this.prisma.purchaseOrder.findFirst({ where: { id: poId, inviteId: inv.id }, include: { invoices: true } });
    if (!po) throw new NotFoundException("Purchase order not found");
    return { inv, po };
  }

  @Public()
  @Post(":token/po/:poId/respond")
  async respond(@Param("token") token: string, @Param("poId") poId: string, @Body() body: unknown) {
    const { inv, po } = await this.po(token, poId);
    const b = parse(z.object({ accept: z.boolean(), note: z.string().max(1000).optional() }), body);
    if (po.status !== "ISSUED") throw new BadRequestException("This purchase order was already answered");
    const to = b.accept ? "ACCEPTED" : "DECLINED";
    await this.prisma.purchaseOrder.update({ where: { id: po.id }, data: { status: to, acceptedAt: b.accept ? new Date() : null, history: [...(po.history as object[]), { at: new Date(), from: po.status, to, byVendor: true, note: b.note ?? null }] as object } });
    await this.tell(inv, `${po.ref} ${b.accept ? "accepted" : "declined"} by vendor`);
    return { ok: true };
  }

  @Public()
  @Post(":token/po/:poId/delivery")
  async delivery(@Param("token") token: string, @Param("poId") poId: string, @Body() body: unknown) {
    const { inv, po } = await this.po(token, poId);
    const b = parse(z.object({ delivered: z.number().int().min(0).max(10_000_000), note: z.string().max(2000).optional(), complete: z.boolean().default(false) }), body);
    if (!["ACCEPTED", "IN_DELIVERY"].includes(po.status)) throw new BadRequestException("Deliveries can be recorded after you accept the order");
    const to = b.complete ? "DELIVERED" : "IN_DELIVERY";
    await this.prisma.purchaseOrder.update({ where: { id: po.id }, data: { status: to, deliveries: [...(po.deliveries as object[]), { at: new Date(), delivered: b.delivered, note: b.note ?? null, byVendor: true }] as object, history: po.status === to ? (po.history as object) : ([...(po.history as object[]), { at: new Date(), from: po.status, to, byVendor: true }] as object) } });
    await this.tell(inv, `${po.ref} delivery update`);
    return { ok: true };
  }

  @Public()
  @Post(":token/po/:poId/invoice")
  async submitInvoice(@Param("token") token: string, @Param("poId") poId: string, @Body() body: unknown) {
    const { inv, po } = await this.po(token, poId);
    const b = parse(z.object({ number: z.string().trim().min(1).max(60), amount: money, attachmentIds: z.array(z.string()).max(10).default([]) }), body);
    if (!["DELIVERED", "INVOICED"].includes(po.status)) throw new BadRequestException("Invoices can be submitted after delivery is complete");
    const own = new Set((await this.prisma.attachment.findMany({ where: { id: { in: b.attachmentIds }, ownerId: `vendor:${inv.id}` }, select: { id: true } })).map((a) => a.id));
    if (b.attachmentIds.some((x) => !own.has(x))) throw new BadRequestException("One or more attachments were not found");
    const invoiced = po.invoices.filter((i) => i.status !== "REJECTED").reduce((a, i) => a.plus(i.amount), new Decimal(0));
    if (invoiced.plus(b.amount).gt(new Decimal(po.total).mul(1.0001))) throw new BadRequestException("The invoices would exceed the purchase order total");
    await this.prisma.vendorInvoice.create({ data: { tenantId: inv.tenantId, poId: po.id, number: b.number, amount: b.amount, currency: po.currency, attachmentIds: b.attachmentIds } });
    if (po.status !== "INVOICED") await this.prisma.purchaseOrder.update({ where: { id: po.id }, data: { status: "INVOICED", history: [...(po.history as object[]), { at: new Date(), from: po.status, to: "INVOICED", byVendor: true }] as object } });
    await this.tell(inv, `invoice ${b.number} for ${po.ref}`);
    return { ok: true };
  }
}
