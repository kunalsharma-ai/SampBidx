import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Bid, ExternalRelease, ExternalWorkspace, VendorRfq } from "@prisma/client";
import { countryByCode, extClosedText, extState, mayReleaseNow, quoteFigures, VENDOR_STATES } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { can, mayDo, type AuthUser } from "../common/context";
import { nextRef } from "../common/counters";
import { PrismaService } from "../common/prisma.service";
import { bidWhere } from "../common/scope";
import { parse, z } from "../common/zod";
import { FilesService } from "../files/files.service";
import { OwnershipService } from "../ops/ownership.guard";
import { RfqService } from "../ops/rfq.service";
import { ProcurementController } from "../procurement/procurement.controller";
import { QuotesService } from "../quotes/quotes.service";
import { QuoteSpaceController } from "../quotes/space.controller";
import { ExternalNews } from "./news.service";
import { inviteWork, needsOf, openQuestions, stateOf } from "./vendor.service";

const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const ASK = z.object({ workspaceIds: z.array(z.string().uuid()).min(1, "Choose at least one vendor").max(200), note: text(2000) });
const AWARD = z.object({ quoteId: z.string().uuid(), reason: text(2000), terms: text(8000), instructions: text(8000), startAt: z.coerce.date().nullish(), deliveryAt: z.coerce.date().nullish(), confirm: z.boolean().default(false) });
type FullBid = Bid & { client: { name: string; website: string | null; contacts: { name: string; email: string | null }[] } };

/** Requests on their way into Vendor Workspaces, and projects awarded there. The request, its invitations and quotations are those of the vendor pricing; nothing is copied. */
@Injectable()
export class SourcingService {
  constructor(private prisma: PrismaService, private audit: AuditService, private own: OwnershipService, private rfqs: RfqService, private quotes: QuotesService, private buying: ProcurementController, private space: QuoteSpaceController, private news: ExternalNews, private files: FilesService) {}

  private async load(u: AuthUser, id: string): Promise<{ r: VendorRfq; bid: FullBid }> {
    if (!can(u, "vendor_pricing") && !can(u, "procurement")) throw new ForbiddenException("You do not have access to vendor requests");
    const r = await this.prisma.vendorRfq.findFirst({ where: { id, tenantId: u.tenantId as string, archivedAt: null } }), bid = r && (await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: r.bidId }), include: { client: { include: { contacts: true } } } }));
    if (!r || !bid) throw new NotFoundException("Vendor request not found"); return { r, bid };
  }
  /** The rights were checked here; the shared code of the vendor requests does the work. */
  private buyer(u: AuthUser): AuthUser { const has = u.access.vendor_pricing ?? u.access.procurement; return { ...u, access: { ...u.access, procurement: { ...has, level: "full", actions: undefined } } }; }
  private clean(bid: FullBid, ...texts: (string | null | undefined)[]) {
    const low = texts.filter(Boolean).join("\n").toLowerCase(), hit = this.buying.confidential(bid).find((w) => w.length >= 4 && low.includes(w.toLowerCase()));
    if (hit) throw new BadRequestException(`This text names ${hit}. Vendors must not see the client. Take it out first.`);
  }

  /** The vendor workspaces for one request: who has it, who could get it, and how far each one is. */
  async ofRequest(u: AuthUser, id: string) {
    const { r } = await this.load(u, id), spaces = await this.prisma.externalWorkspace.findMany({ where: { tenantId: r.tenantId, side: "VENDOR", company: { archivedAt: null } }, include: { company: { select: { id: true, name: true, code: true, logoUrl: true, country: true, vendorStatus: true, specializations: true } } }, orderBy: { name: "asc" } });
    const invites = await this.prisma.vendorInvite.findMany({ where: { vendorRfqId: id, cancelledAt: null }, include: inviteWork }), asked = await openQuestions(this.prisma, r.tenantId, invites), waiting = await this.prisma.externalRelease.findMany({ where: { vendorRfqId: id, status: "PENDING" } });
    const told = new Set((await this.prisma.quoteEvent.findMany({ where: { vendorRfqId: id, kind: "INVITED", inviteId: { not: null } }, select: { inviteId: true } })).map((e) => e.inviteId)), out = (i: (typeof invites)[number]) => told.has(i.id) || !!i.emailedAt || !!i.viewedAt;
    const work = can(u, "vendor_pricing", "edit") || can(u, "procurement", "edit");
    return {
      id: r.id, ref: r.ref, title: r.title, status: r.status, deadline: r.deadline, approve: mayDo(u, "external_release", "approve"), canSend: work && mayDo(u, "external_release", "create") && ["DRAFT", "SENT"].includes(r.status) && r.deadline > new Date(), canAward: mayDo(u, "vendor_compare", "approve"),
      items: spaces.map((w) => { const i = invites.find((x) => x.vendorId === w.companyId), state = extState(w), s = i && out(i) ? stateOf(i, asked.has(i.id)) : null, q = i?.quotes[0], f = q && quoteFigures(q as never, needsOf(i)); return { id: w.id, code: w.code, name: w.name, company: w.company, state, closed: extClosedText(state) !== null || w.company.vendorStatus !== "ACTIVE" || !w.modules.includes("rfqs"), needsApproval: w.needsApproval, inviteId: i?.id ?? null, sent: !!s, waiting: waiting.some((x) => x.workspaceId === w.id), vendorState: s, vendorStateLabel: s ? VENDOR_STATES[s] : null, quotation: q && can(u, "view_costs") ? { id: q.id, code: q.code, version: q.version, currency: q.currency, total: f?.gross ?? null, at: q.createdAt } : null, quoted: !!q, award: i?.externalAwards[0] ? { id: i.externalAwards[0].id, ref: i.externalAwards[0].ref, status: i.externalAwards[0].status } : null }; }),
    };
  }

  /** Sends a request into workspaces. What a Bid Executive sends waits for a Bid Manager where the workspace asks for it. */
  async distribute(u: AuthUser, id: string, body: unknown) {
    const { r, bid } = await this.load(u, id), b = parse(ASK, body); if (!can(u, "vendor_pricing", "edit") && !can(u, "procurement", "edit")) throw new ForbiddenException("You do not have permission to send vendor requests");
    if (!mayDo(u, "external_release", "approve")) await this.own.assertBid(u, bid.id, "team"); this.open(r); this.clean(bid, b.note);
    const spaces = await this.prisma.externalWorkspace.findMany({ where: { id: { in: b.workspaceIds }, tenantId: r.tenantId, side: "VENDOR" }, include: { company: true } }); if (spaces.length !== new Set(b.workspaceIds).size) throw new NotFoundException("Workspace not found");
    for (const w of spaces) this.ready(w); let sent = 0, waiting = 0; const skipped: string[] = [];
    for (const w of spaces) {
      if (await this.has(r.id, w.companyId)) { skipped.push(w.company.name); continue; }
      const data = { title: r.title, brief: r.brief, requirements: r.requirements, methodology: r.methodology, deliverables: r.deliverables, timeline: r.timeline, deadline: r.deadline };
      const made = await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM "VendorRfq" WHERE id = ${id} FOR UPDATE`; await tx.externalRelease.updateMany({ where: { vendorRfqId: id, workspaceId: w.id, status: "PENDING" }, data: { status: "CANCELLED", decidedAt: new Date(), decidedById: u.id, decisionNote: "Prepared again" } });
        const number = ((await tx.externalRelease.aggregate({ where: { bidId: r.bidId, workspaceId: w.id, kind: "VENDOR_RFQ" }, _max: { number: true } }))._max.number ?? 0) + 1;
        return tx.externalRelease.create({ data: { tenantId: r.tenantId, workspaceId: w.id, bidId: r.bidId, vendorRfqId: id, kind: "VENDOR_RFQ", number, status: "PENDING", hash: "", data: data as object, note: b.note, validUntil: r.deadline, requestedById: u.id } });
      });
      if (mayReleaseNow({ canApprove: mayDo(u, "external_release", "approve"), needsApproval: w.needsApproval, approvedByPerson: false })) { await this.release(u, made); sent++; } else waiting++;
    }
    if (waiting) {
      await this.audit.log(u, "external.release_asked", { entityType: "VendorRfq", entityId: id, rfqId: bid.rfqId, details: { ref: r.ref, vendors: waiting } });
      await this.news.tellInside((await this.rfqs.managers(r.tenantId, bid.workspaceId)).filter((x) => x !== u.id), { category: "approval", type: "external.release_asked", params: { ref: r.ref, name: u.name, company: spaces.length === 1 ? spaces[0].company.name : `${waiting} vendors` }, link: "/external/releases", tenantId: r.tenantId });
    }
    return { sent, waiting, skipped };
  }
  private open(r: VendorRfq) { if (!["DRAFT", "SENT"].includes(r.status)) throw new ConflictException("This request is closed"); if (r.deadline <= new Date()) throw new ConflictException("The deadline of this request has passed. Set a new one first."); }
  private ready(w: ExternalWorkspace & { company: { name: string; vendorStatus: string | null; archivedAt: Date | null } }) { if (extClosedText(extState(w)) || w.company.archivedAt || w.company.vendorStatus !== "ACTIVE") throw new ConflictException(`The workspace of ${w.company.name} is not open`); if (!w.modules.includes("rfqs")) throw new ConflictException(`Requests are switched off in the workspace of ${w.company.name}`); }
  private async has(vendorRfqId: string, vendorId: string) { const i = await this.prisma.vendorInvite.findUnique({ where: { vendorRfqId_vendorId: { vendorRfqId, vendorId } }, select: { id: true, cancelledAt: true, emailedAt: true, viewedAt: true } }); return !!i && !i.cancelledAt && (!!i.emailedAt || !!i.viewedAt || !!(await this.prisma.quoteEvent.count({ where: { inviteId: i.id, kind: "INVITED" } }))); }

  /** The moment the vendor gets it. */
  async release(u: AuthUser, rel: ExternalRelease, note?: string | null) {
    const { r, bid } = await this.load(u, rel.vendorRfqId as string), w = await this.prisma.externalWorkspace.findUniqueOrThrow({ where: { id: rel.workspaceId }, include: { company: true } }); this.open(r); this.ready(w);
    if (!(await this.prisma.externalRelease.updateMany({ where: { id: rel.id, status: "PENDING" }, data: { status: "RELEASED", decidedById: u.id, decidedAt: new Date(), decisionNote: note } })).count) throw new ConflictException("Somebody just decided this");
    try {
      let inv = await this.prisma.vendorInvite.findUnique({ where: { vendorRfqId_vendorId: { vendorRfqId: r.id, vendorId: w.companyId } } }); if (inv?.cancelledAt) throw new ConflictException(`The request to ${w.company.name} was cancelled`);
      if (!inv) { const x = await this.buying.invite(this.buyer(u), r.id, { channel: "PORTAL", vendors: [{ vendorId: w.companyId, ...(w.contactEmail ? { email: w.contactEmail } : {}) }] }, true); inv = await this.prisma.vendorInvite.findUnique({ where: { vendorRfqId_vendorId: { vendorRfqId: r.id, vendorId: w.companyId } } }); if (!inv) throw new ConflictException(`${x.skipped[0] ?? w.company.name} could not be added. Check the e-mail address and the status of this vendor.`); }
      if (r.status === "DRAFT") await this.prisma.vendorRfq.updateMany({ where: { id: r.id, status: "DRAFT" }, data: { status: "SENT", sentAt: new Date() } });
      if (!(await this.has(r.id, w.companyId))) { await this.prisma.vendorInvite.update({ where: { id: inv.id }, data: { sentAt: new Date() } }); await this.quotes.requestSent([inv.id], { byId: u.id, way: "WORKSPACE" }); }
    } catch (e) { await this.prisma.externalRelease.update({ where: { id: rel.id }, data: { status: "PENDING", decidedById: null, decidedAt: null, decisionNote: null } }); throw e; }
    await this.audit.log(u, "external.request_released", { entityType: "external_workspace", entityId: w.id, rfqId: bid.rfqId, details: { ref: r.ref, workspace: w.code, preparedBy: rel.requestedById } }); return { status: "RELEASED" };
  }

  // ------------------------------------------------------------------ awards
  /**
   * Awards the project to one vendor. When nobody was selected yet, this also selects the vendor with the reason. The terms are frozen as they
   * are now; the other vendors read "Rejected" and keep their quotations.
   */
  async award(u: AuthUser, inviteId: string, body: unknown) {
    const b = parse(AWARD, body); if (!mayDo(u, "vendor_compare", "approve")) throw new ForbiddenException("You do not have permission to award a project");
    const found = await this.prisma.vendorInvite.findFirst({ where: { id: inviteId, tenantId: u.tenantId as string }, include: { quotes: { orderBy: { version: "desc" } } } }); if (!found) throw new NotFoundException("Vendor not found in this request");
    const { r, bid } = await this.load(u, found.vendorRfqId); await this.own.assertBid(u, bid.id); this.clean(bid, b.terms, b.instructions);
    const w = await this.prisma.externalWorkspace.findUnique({ where: { tenantId_companyId_side: { tenantId: r.tenantId, companyId: found.vendorId, side: "VENDOR" } }, include: { company: true } }); if (!w) throw new BadRequestException("This vendor has no workspace yet. Create one first."); if (!w.modules.includes("awards")) throw new ConflictException("Awards are switched off in this workspace"); this.ready(w);
    if (b.startAt && b.deliveryAt && b.deliveryAt < b.startAt) throw new BadRequestException({ message: "Delivery cannot be before the start", fields: [{ path: "deliveryAt", message: "Before the start" }] });
    const q = found.quotes[0]; if (!q || q.id !== b.quoteId) throw new ConflictException("There is a newer quotation of this vendor. Look at it first."); if (await this.prisma.externalAward.count({ where: { inviteId, status: { not: "CANCELLED" } } })) throw new ConflictException("This project was already awarded to this vendor");
    if (found.status !== "SELECTED") { if (!b.reason) throw new BadRequestException({ message: "Write down why this vendor was chosen", fields: [{ path: "reason", message: "Required" }] }); await this.space.select(u, r.id, { quoteId: q.id, reason: b.reason, tellVendor: false, confirm: b.confirm }); }
    const f = quoteFigures(q as never, needsOf({ ...found, vendorRfq: r })), d = q.details as { fields?: Record<string, string> };
    const data = {
      request: { ref: r.ref, title: r.title, brief: r.brief, methodology: r.methodology, deliverables: r.deliverables, timeline: r.timeline, countries: needsOf({ ...found, vendorRfq: r }).map((n) => ({ ...n, name: countryByCode(n.country)?.name ?? n.country, allocation: undefined })), files: await this.files.meta(r.attachmentIds) },
      quote: { id: q.id, code: q.code, version: q.version, currency: q.currency, net: f?.net ?? null, tax: f?.tax ?? null, total: f?.gross ?? null, parts: f?.parts ?? [], paymentTerms: q.paymentTerms, validUntil: q.validUntil, notes: q.notes, fields: d.fields ?? {} }, terms: b.terms, instructions: b.instructions, startAt: b.startAt ?? null, deliveryAt: b.deliveryAt ?? null,
    };
    const a = await this.prisma.$transaction(async (tx) => { const ref = await nextRef(tx, r.tenantId, "vendor_award", "AWD"); return tx.externalAward.create({ data: { tenantId: r.tenantId, workspaceId: w.id, bidId: bid.id, vendorRfqId: r.id, inviteId, quoteId: q.id, ref, data: data as object, awardedById: u.id } }); }).catch((e) => { throw (e as { code?: string }).code === "P2002" ? new ConflictException("Somebody just awarded this project") : e; });
    await this.audit.log(u, "external.project_awarded", { entityType: "external_workspace", entityId: w.id, rfqId: bid.rfqId, details: { award: a.ref, ref: r.ref, quotation: q.code, version: q.version, reason: b.reason ?? undefined } });
    await this.news.tell(w.id, { kind: "award", needs: "award.view", text: `Congratulations! The project "${r.title}" was awarded to you (${a.ref}). Please read the terms and confirm it.`, path: "/awards" });
    // The others learn that the decision was made, never who was chosen.
    for (const x of await this.prisma.vendorInvite.findMany({ where: { vendorRfqId: r.id, id: { not: inviteId }, status: "NOT_SELECTED", quotes: { some: {} } }, select: { id: true, vendorId: true } })) { const o = await this.prisma.externalWorkspace.findUnique({ where: { tenantId_companyId_side: { tenantId: r.tenantId, companyId: x.vendorId, side: "VENDOR" } }, select: { id: true } }); if (o) await this.news.tell(o.id, { kind: "quotation", needs: "quote.view", text: `A decision was made on ${r.ref} "${r.title}". Your quotation was not chosen this time. Thank you for your work.`, path: `/requests/${x.id}` }); }
    return { id: a.id, ref: a.ref };
  }
  async withdraw(u: AuthUser, id: string, body: unknown) {
    const { reason } = parse(z.object({ reason: z.string().trim().min(3, "Write down the reason").max(1000) }), body); if (!mayDo(u, "vendor_compare", "approve")) throw new ForbiddenException("You do not have permission to change an award");
    const a = await this.prisma.externalAward.findFirst({ where: { id, tenantId: u.tenantId as string } }); if (!a) throw new NotFoundException("Award not found"); const { r, bid } = await this.load(u, a.vendorRfqId); await this.own.assertBid(u, bid.id);
    if (!(await this.prisma.externalAward.updateMany({ where: { id, status: { not: "CANCELLED" } }, data: { status: "CANCELLED", cancelledAt: new Date(), cancelledById: u.id, cancelReason: reason } })).count) throw new ConflictException("This award was already withdrawn");
    await this.audit.log(u, "external.award_withdrawn", { entityType: "external_workspace", entityId: a.workspaceId, rfqId: bid.rfqId, details: { award: a.ref, reason } });
    await this.news.tell(a.workspaceId, { kind: "award", needs: "award.view", text: `The award ${a.ref} for "${r.title}" was withdrawn. Please contact us before you continue.`, path: "/awards" }); return { ok: true };
  }
}
