import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import Decimal from "decimal.js";
import { answerProblems, CHARGES, DOCUMENT_KINDS, PRICE_WAYS, QUOTE_FIELDS, quoteForm, type DocumentKind, type PriceWay, type QuoteAnswer } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { rateLimit } from "../common/ratelimit";
import { parse, z } from "../common/zod";
import { FilesService } from "../files/files.service";
import { ProcurementController, quoteSchema, type Line } from "../procurement/procurement.controller";
import { QuotesService, type PortalInvite } from "./quotes.service";

export const email = z.string().trim().toLowerCase().email("Enter a valid e-mail address").max(200);
export const phone = z.string().trim().max(40).regex(/^[+\d][\d\s().-]{5,}$/, "Enter the number with its country code");
export const person = { company: z.string().trim().min(2, "Enter the company name").max(200), contact: z.string().trim().min(2, "Enter the contact person").max(120), designation: z.string().trim().max(120).default(""), phone: z.union([z.literal(""), phone]).default(""), country: z.union([z.literal(""), z.string().length(2).toUpperCase()]).default(""), city: z.string().trim().max(120).default(""), website: z.string().trim().max(300).default("") };
const confirmBody = z.object({ ...person, email });
const num = z.string().trim().max(24);
const answerBody = z.object({
  currency: z.string().length(3).toUpperCase(), way: z.enum(Object.keys(PRICE_WAYS) as [PriceWay, ...PriceWay[]]), total: num.default(""), taxIncluded: z.boolean().default(false), reference: z.string().trim().max(120).default(""),
  lines: z.array(z.object({ country: z.string().length(2).toUpperCase(), cpi: num.nullable().optional(), setupFee: num.nullable().optional(), feasible: z.number().int().min(0).max(10_000_000).nullable().optional(), note: z.string().max(500).optional() })).max(200).default([]),
  items: z.array(z.object({ id: z.string().min(1).max(40), service: z.string().trim().max(160), country: z.string().length(2).toUpperCase().nullable().optional(), quantity: num, unitRate: num })).max(300).default([]),
  fields: z.record(z.string().max(40), z.string().max(4000)).default({}), files: z.array(z.object({ id: z.string().uuid(), kind: z.enum(Object.keys(DOCUMENT_KINDS) as [DocumentKind, ...DocumentKind[]]) })).max(12).default([]),
});

/**
 * Everything a vendor can do with one invitation: read the request, confirm details, write and send a quotation, ask, decline.
 * It does not know how the vendor was recognised. Public links and the vendor workspace find the invitation with
 * QuotesService.byToken or byId and then use the same methods, so there is one set of quotations and one set of rules.
 */
@Injectable()
export class VendorSideService {
  constructor(private prisma: PrismaService, private files: FilesService, private buying: ProcurementController, private quotes: QuotesService) {}
  byToken(token: string) { return this.quotes.byToken(token); }

  /** All a vendor may see of an invitation. No other vendor, score or internal note is read here. */
  async view(inv: PortalInvite) {
    if (!inv.viewedAt) { await this.prisma.vendorInvite.update({ where: { id: inv.id }, data: { viewedAt: new Date(), status: inv.status === "INVITED" ? "VIEWED" : inv.status } }); await this.quotes.event(inv, "OPENED", { byVendor: true }); }
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: inv.tenantId } });
    const br = t.branding as { displayName?: string; logoUrl?: string };
    const vendor = await this.prisma.company.findUniqueOrThrow({ where: { id: inv.vendorId }, select: { name: true, code: true, country: true, city: true, website: true, vendorStatus: true, contacts: { where: { status: "ACTIVE" }, select: { name: true, email: true, phone: true, designation: true, isPrimary: true } } } });
    const reqs = (inv.vendorRfq.requirements as { country: string; sampleSize: number; loi?: number | null; ir?: number | null; audience?: string; notes?: string }[])
      .filter((r) => !inv.countries.length || inv.countries.includes(r.country)).map(({ country, sampleSize, loi, ir, audience, notes }) => ({ country, sampleSize, loi, ir, audience, notes }));
    const quotes = await this.prisma.vendorQuote.findMany({ where: { inviteId: inv.id }, orderBy: { version: "desc" }, omit: { tenantId: true, enteredById: true, submitKey: true } });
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
      ...this.quotes.portalPart(inv, vendor, quotes[0] ?? null), draftFiles: await this.quotes.draftFiles(inv),
      acknowledged: ["ACKNOWLEDGED", "UNDER_REVIEW"].includes(inv.phase ?? ""), ownDeadline: inv.dueAt,
      rfq: { requestedCosting: inv.vendorRfq.requestedCosting, methodology: inv.vendorRfq.methodology, deliverables: inv.vendorRfq.deliverables, timeline: inv.vendorRfq.timeline, ref: inv.vendorRfq.ref, title: inv.vendorRfq.title, brief: inv.vendorRfq.brief, deadline: inv.vendorRfq.deadline, status: inv.vendorRfq.status, requirements: reqs, attachments: await this.files.meta(inv.vendorRfq.attachmentIds) },
      invite: { status: inv.status, declineReason: inv.declineReason }, open: inv.vendorRfq.status === "SENT" && inv.vendorRfq.deadline > new Date() && !["SELECTED", "NOT_SELECTED"].includes(inv.status),
      quotes: await Promise.all(quotes.map(async (q) => ({ ...q, attachments: await this.files.meta(q.attachmentIds) }))), negotiation, rank,
      purchaseOrders: pos.map((p) => ({ id: p.id, ref: p.ref, status: p.status, currency: p.currency, lines: p.lines, total: p.total, terms: p.terms, dueDate: p.dueDate, issuedAt: p.issuedAt, deliveries: p.deliveries, invoices: p.invoices.map((i) => ({ id: i.id, number: i.number, amount: i.amount, currency: i.currency, status: i.status, note: i.note, submittedAt: i.submittedAt, paidAt: i.paidAt, paymentRef: i.paymentRef })) })),
    };
  }

  async quote(inv: PortalInvite, body: unknown) {
    const rfq = inv.vendorRfq;
    if (rfq.status !== "SENT") throw new BadRequestException("This request is not open for quotations");
    if (rfq.deadline < new Date()) throw new BadRequestException("The response deadline has passed. Ask the buyer to extend it.");
    if (["SELECTED", "NOT_SELECTED"].includes(inv.status)) throw new BadRequestException("A decision has already been made on this request");
    if (Object.keys(rfq.form as object).length) throw new BadRequestException("Please use the form of this request");
    const b = parse(quoteSchema, body);
    const own = new Set((await this.prisma.attachment.findMany({ where: { id: { in: b.attachmentIds }, ownerId: `vendor:${inv.id}` }, select: { id: true } })).map((a) => a.id));
    if (b.attachmentIds.some((x) => !own.has(x))) throw new BadRequestException("One or more attachments were not found");
    const q = await this.buying.saveQuote(inv, b, "PORTAL", null, { check: (now, last) => this.quotes.assertMaySubmit(now, last) });
    await this.quotes.tellBuyer(inv, q.version > 1 ? `revised quotation v${q.version}` : "quotation received");
    return { version: q.version };
  }

  /** "We have it and are working on it." Tells the buyer without a price. */
  async acknowledge(inv: PortalInvite) {
    if (inv.vendorRfq.status !== "SENT" || !["INVITED", "VIEWED"].includes(inv.status)) throw new BadRequestException("This request no longer waits for an answer");
    if (inv.phase !== "ACKNOWLEDGED") {
      await this.prisma.vendorInvite.update({ where: { id: inv.id }, data: { phase: "ACKNOWLEDGED", phaseAt: new Date() } });
      await this.prisma.vendorActivity.create({ data: { tenantId: inv.tenantId, vendorId: inv.vendorId, kind: "PHASE", text: "ACKNOWLEDGED", details: { byVendor: true, ref: inv.vendorRfq.ref }, bidId: inv.vendorRfq.bidId, inviteId: inv.id } });
      await this.quotes.tellBuyer(inv, "vendor acknowledged the request");
    }
    return { ok: true };
  }

  async decline(inv: PortalInvite, body: unknown) {
    const { reason } = parse(z.object({ reason: z.string().trim().min(2, "Tell the buyer why").max(1000) }), body);
    if (["SELECTED", "NOT_SELECTED"].includes(inv.status)) throw new BadRequestException("A decision has already been made");
    await this.prisma.vendorInvite.update({ where: { id: inv.id }, data: { status: "DECLINED", declineReason: reason, respondedAt: new Date() } });
    await this.quotes.event(inv, "DECLINED", { byVendor: true, details: { reason } });
    await this.quotes.tellBuyer(inv, "vendor declined");
    return { ok: true };
  }

  async message(inv: PortalInvite, body: unknown) {
    const { note } = parse(z.object({ note: z.string().trim().min(1).max(2000) }), body);
    await this.prisma.negotiationEntry.create({ data: { tenantId: inv.tenantId, scope: "VENDOR", inviteId: inv.id, kind: "NOTE", note, byVendor: true, visibleToVendor: true } });
    await this.quotes.event(inv, "QUESTION", { byVendor: true });
    await this.quotes.tellBuyer(inv, "new message from vendor");
    return { ok: true };
  }

  async upload(inv: PortalInvite, body: unknown) {
    const b = parse(z.object({ name: z.string().min(1).max(200), mime: z.string().max(120), dataBase64: z.string().min(1) }), body);
    const recent = await this.prisma.attachment.count({ where: { ownerId: `vendor:${inv.id}`, createdAt: { gte: new Date(Date.now() - 3600_000) } } });
    if (recent > 100) throw new BadRequestException("Too many uploads. Please try again later.");
    this.quotes.checkFile(b);
    return this.files.store({ id: `vendor:${inv.id}`, tenantId: inv.tenantId }, "procurement", b, inv.tenantId);
  }

  /** A file of the request, or one this vendor uploaded. */
  async file(inv: PortalInvite, id: string) {
    const f = await this.prisma.attachment.findUnique({ where: { id } });
    if (!f || (!inv.vendorRfq.attachmentIds.includes(id) && f.ownerId !== `vendor:${inv.id}`)) throw new NotFoundException("File not found");
    return f;
  }

  // ---------------------------------------------------------------- The quotation form
  private last(inviteId: string) { return this.prisma.vendorQuote.findFirst({ where: { inviteId }, orderBy: { version: "desc" } }); }

  async seen(inv: PortalInvite) { if (!inv.seenAt) { await this.prisma.vendorInvite.update({ where: { id: inv.id }, data: { seenAt: new Date() } }); await this.quotes.event(inv, "VIEWED", { byVendor: true, key: `seen:${inv.id}` }); } return { ok: true }; }

  /** The vendor's details for this quotation. The record in the vendor directory stays as it is. */
  async confirm(inv: PortalInvite, body: unknown) {
    const b = parse(confirmBody, body); await this.prisma.vendorInvite.update({ where: { id: inv.id }, data: { confirmedAt: new Date(), confirmedInfo: b } });
    if (!inv.confirmedAt) await this.quotes.event(inv, "CONFIRMED", { byVendor: true }); return { ok: true };
  }

  async draft(inv: PortalInvite, body: unknown) {
    this.quotes.assertMaySubmit(inv, await this.last(inv.id)); const b = parse(z.object({ answer: answerBody }), body); if (JSON.stringify(b.answer).length > 150_000) throw new BadRequestException("The draft is too long");
    const at = new Date(); await this.prisma.vendorInvite.update({ where: { id: inv.id }, data: { draft: b.answer as unknown as Prisma.InputJsonValue, draftAt: at, startedAt: inv.startedAt ?? at } }); if (!inv.startedAt) await this.quotes.event(inv, "STARTED", { byVendor: true, key: `start:${inv.id}` }); return { at };
  }

  async submit(inv: PortalInvite, body: unknown) {
    const r = inv.vendorRfq; const b = parse(z.object({ answer: answerBody, key: z.string().min(8).max(60) }), body);
    // Pressed twice, or sent again after a lost connection: the same answer, one quotation.
    const before = await this.prisma.vendorQuote.findUnique({ where: { inviteId_submitKey: { inviteId: inv.id, submitKey: b.key } } }); if (before) return { code: before.code, version: before.version, at: before.createdAt };
    if (!inv.confirmedAt) throw new BadRequestException("Please check and confirm your company details first"); const v = await this.prisma.company.findUniqueOrThrow({ where: { id: inv.vendorId }, select: { name: true, vendorStatus: true } }); if (v.vendorStatus === "INACTIVE") throw new BadRequestException("Quotations from your company cannot be accepted at the moment. Please contact the buyer.");
    const last = await this.last(inv.id); this.quotes.assertMaySubmit(inv, last);
    const form = quoteForm(r.form); const needs = (r.requirements as { country: string; sampleSize: number }[]).filter((x) => !inv.countries.length || inv.countries.includes(x.country)); const a = b.answer as QuoteAnswer; const fields: Record<string, string> = {};
    for (const f of QUOTE_FIELDS) { const x = a.fields[f.key]?.trim(); if (x && form.fields[f.key] !== "off") fields[f.key] = x; } a.fields = fields; if (form.documents === "off") a.files = []; if (a.way === "COUNTRY") a.lines = a.lines.filter((l) => l.cpi || l.setupFee || l.feasible != null || l.note);
    const wrong = answerProblems(a, form, needs); if (wrong.length) throw new BadRequestException({ message: wrong.length === 1 ? wrong[0].message : `Please check ${wrong.length} fields`, fields: wrong.map((x) => ({ path: x.path, message: x.message })) });
    const ids = a.files.map((f) => f.id); const own = await this.prisma.attachment.count({ where: { id: { in: ids }, ownerId: `vendor:${inv.id}` } }); if (own !== new Set(ids).size) throw new BadRequestException("One or more attachments were not found");
    const extra = CHARGES.reduce((s, k) => (fields[k] ? s.plus(fields[k]) : s), new Decimal(0)); const q = parse(quoteSchema, {
      currency: a.currency, lines: a.way === "COUNTRY" ? a.lines.map((l) => ({ ...l, cpi: l.cpi || null, setupFee: l.setupFee || null })) : needs.map((n) => ({ country: n.country })), items: a.way === "LINES" ? a.items.map((x) => ({ ...x, country: x.country || null })) : [], totalCost: a.way === "TOTAL" ? a.total : null,
      additionalCharges: extra.gt(0) ? extra.toFixed(2) : null, taxPercent: fields.taxPercent ?? null, taxIncluded: a.taxIncluded, timelineDays: fields.totalDays ? Number(fields.totalDays) : null, deliveryTimeline: fields.deliveryDate ?? null, paymentTerms: fields.paymentTerms ?? null, validUntil: fields.validUntil ? `${fields.validUntil}T23:59:59Z` : null, notes: fields.notes ?? null,
      sampleAvailable: fields.sampleCapacity ? Number(fields.sampleCapacity) : null, feasibilityNote: fields.feasibilityNote?.slice(0, 2000) ?? null, reference: a.reference || null, attachmentIds: [...new Set(ids)],
    });
    const saved = await this.buying.saveQuote(inv, q, "PORTAL", null, { key: b.key, discount: Number(fields.discount) > 0 ? fields.discount : null, details: { way: a.way, fields, files: a.files }, check: (now, prev) => this.quotes.assertMaySubmit(now, prev) });
    void this.after(inv, saved, v.name).catch(() => undefined); return { code: saved.code, version: saved.version, at: saved.createdAt };
  }
  private async after(inv: PortalInvite, q: { code: string | null; version: number; createdAt: Date }, vendor: string) {
    await this.quotes.tellBuyer(inv, q.version > 1 ? `revised quotation ${q.code} from ${vendor} (version ${q.version})` : `quotation ${q.code} from ${vendor}`, "high");
    await this.quotes.mailVendor(inv.id, { subject: `We received your quotation ${q.code} (${inv.vendorRfq.ref})`, intro: ["Thank you. Your quotation has reached us and is now locked.", "You can read it again and write to us on your quotation page."], facts: [["Quotation number", `${q.code}, version ${q.version}`], ["Received", q.createdAt.toUTCString()]] }, { automatic: true });
  }

  /** The vendor wants to change a locked quotation. Only the buyer can open it again. */
  async askRevision(inv: PortalInvite, body: unknown) {
    const { note } = parse(z.object({ note: z.string().trim().min(3, "Say what you want to change").max(1000) }), body); if (!(await this.last(inv.id)) || ["SELECTED", "NOT_SELECTED"].includes(inv.status) || inv.vendorRfq.status !== "SENT") throw new BadRequestException("This quotation cannot be changed any more");
    rateLimit(`quote-ask:${inv.id}`, 5, 3_600_000); await this.prisma.negotiationEntry.create({ data: { tenantId: inv.tenantId, scope: "VENDOR", inviteId: inv.id, kind: "REVISION_WANTED", note, byVendor: true, visibleToVendor: true } }); await this.quotes.event(inv, "REVISION_WANTED", { byVendor: true, details: { note } }); await this.quotes.tellBuyer(inv, "a vendor asks to change its quotation"); return { ok: true };
  }
}
