import { PlansService } from "../followups/plans.service";
import { assertOrganisationOpen, closedTenantIds, isClosed } from "../common/organisation";
import { OwnershipService } from "../ops/ownership.guard";
import { backgroundJobs } from "../common/jobs";
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit, Param, Post, Put, Query, Req, Res } from "@nestjs/common";
import type { Request, Response } from "express";
import { createHash, randomBytes } from "crypto";
import Decimal from "decimal.js";
import {
  calculateQuote, canTransition, classifyReply, clientFacingQuote, CONTRACT_TYPES, contractState, countryByCode, redactQuote, REPLY_LABEL,
  type BidStatus, type QuoteInput, type QuoteResult,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { NotifyService } from "../notifications/notify.service";
import { FilesService } from "../files/files.service";
import { IntegrationsService } from "../integrations/integrations.service";
import { CurrentUser, Public, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { bidWhere } from "../common/scope";
import { nextRef } from "../common/counters";
import { encryptSecret, decryptSecret } from "../common/crypto";
import { openRfq, recordBidStatus, snapshotHash, textHash } from "../ops/flow";

const hash = (t: string) => createHash("sha256").update(t).digest("hex");
const origin = () => process.env.WEB_ORIGIN ?? "http://localhost:3000";
const SENT = ["quotation_sent", "awaiting_response", "negotiation", "revised"];
const upload = z.object({ name: z.string().min(1).max(200), mime: z.string().max(120), dataBase64: z.string().min(1).max(12_000_000) });

@Injectable()
export class PortalService {
  constructor(private prisma: PrismaService) {}
  async createLink(u: AuthUser, kind: "QUOTE" | "RFQ" | "CONTRACT", clientId: string, opts: { bidId?: string; contractId?: string; days: number }) {
    const token = randomBytes(24).toString("base64url");
    const link = await this.prisma.portalLink.create({ data: { tenantId: u.tenantId as string, kind, clientId, bidId: opts.bidId, contractId: opts.contractId, tokenHash: hash(token), tokenEnc: encryptSecret(token), expiresAt: new Date(Date.now() + opts.days * 86400_000), createdById: u.id } });
    return { ...link, url: `${origin()}/p/${token}` };
  }
  async byToken(token: string) {
    if (!/^[\w-]{20,64}$/.test(token)) throw new NotFoundException("This link is not valid");
    const l = await this.prisma.portalLink.findUnique({ where: { tokenHash: hash(token) } });
    if (!l || l.revokedAt) throw new NotFoundException("This link is not valid");
    if (l.expiresAt < new Date()) throw new NotFoundException("This link has expired. Ask your contact for a new one.");
    const t = await this.prisma.tenant.findUnique({ where: { id: l.tenantId } });
    if (!t || isClosed(t.status)) throw new NotFoundException("This link is not valid");
    await assertOrganisationOpen(this.prisma, t.id, "client_portal"); if (l.contractId) await assertOrganisationOpen(this.prisma, t.id, "contracts");
    // While a bid, contract or client is in the archive its link rests.
    const rests = await Promise.all([
      this.prisma.company.count({ where: { id: l.clientId, archivedAt: { not: null } } }), l.bidId ? this.prisma.bid.count({ where: { id: l.bidId, archivedAt: { not: null } } }) : 0, l.contractId ? this.prisma.contract.count({ where: { id: l.contractId, archivedAt: { not: null } } }) : 0,
    ]);
    if (rests.some(Boolean)) throw new NotFoundException("This link is not available at the moment. Ask your contact for a new one.");
    await this.prisma.portalLink.update({ where: { id: l.id }, data: { lastUsedAt: new Date() } });
    return { link: l, tenant: t };
  }
}

@Controller()
export class PortalController {
  constructor(private prisma: PrismaService, private portal: PortalService, private audit: AuditService, private notify: NotifyService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }

  @RequireFeature("client_portal", "edit")
  @Post("portal/links")
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind: z.enum(["QUOTE", "RFQ"]), bidId: z.string().uuid().optional(), clientId: z.string().uuid().optional(), days: z.number().int().min(1).max(90).default(30) }), body);
    if (b.kind === "QUOTE") {
      const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: b.bidId ?? "" }) });
      if (!bid) throw new NotFoundException("Bid not found");
      const snap = bid.approvedSnapshot as { hash: string } | null;
      if (!snap || snap.hash !== snapshotHash(bid.pricingInput, bid.pricingResult, bid.quoteDetails)) throw new ConflictException("Only an approved, unchanged quotation can be shared");
      if (!["approved", "scheduled", ...SENT].includes(bid.status)) throw new ConflictException("This quotation cannot be shared in its current stage");
      const l = await this.portal.createLink(u, "QUOTE", bid.clientId, { bidId: bid.id, days: b.days });
      await this.audit.log(u, "portal.link", { entityType: "bid", entityId: bid.id, details: { kind: "QUOTE", days: b.days } });
      return l;
    }
    const c = await this.prisma.company.findFirst({ where: { id: b.clientId ?? "", tenantId: this.tid(u), type: "CLIENT" } });
    if (!c) throw new NotFoundException("Client not found");
    const l = await this.portal.createLink(u, "RFQ", c.id, { days: b.days });
    await this.audit.log(u, "portal.link", { entityType: "company", entityId: c.id, details: { kind: "RFQ", days: b.days } });
    return l;
  }

  @RequireFeature("client_portal", "view")
  @Get("portal/links")
  async links(@CurrentUser() u: AuthUser, @Query("bidId") bidId?: string, @Query("clientId") clientId?: string) {
    if (bidId && !(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }) }))) throw new NotFoundException("Bid not found");
    const rows = await this.prisma.portalLink.findMany({ where: { tenantId: this.tid(u), ...(bidId ? { bidId } : {}), ...(clientId ? { clientId, kind: "RFQ" } : {}), ...(!bidId && !clientId ? { kind: { in: ["QUOTE", "RFQ"] } } : {}) }, orderBy: { createdAt: "desc" }, take: 200 });
    const actions = await this.prisma.portalAction.findMany({ where: { tenantId: this.tid(u), linkId: { in: rows.map((r) => r.id) } }, orderBy: { createdAt: "desc" } });
    const edit = can(u, "client_portal", "edit");
    return rows.map((r) => ({ id: r.id, kind: r.kind, bidId: r.bidId, clientId: r.clientId, expiresAt: r.expiresAt, revokedAt: r.revokedAt, lastUsedAt: r.lastUsedAt, createdAt: r.createdAt, url: edit && !r.revokedAt ? `${origin()}/p/${decryptSecret(r.tokenEnc)}` : null, actions: actions.filter((a) => a.linkId === r.id).map(({ ip, userAgent, ...a }) => a) }));
  }

  @RequireFeature("client_portal", "edit")
  @Post("portal/links/:id/revoke")
  async revoke(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const l = await this.prisma.portalLink.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!l) throw new NotFoundException("Link not found");
    await this.prisma.portalLink.update({ where: { id }, data: { revokedAt: new Date() } });
    await this.audit.log(u, "portal.revoke", { entityType: "portal_link", entityId: id });
    return { ok: true };
  }
}

/** Public client portal. Shows only client-facing figures: no costs, vendors, margins or internal remarks. */
@Controller("public/portal")
export class PublicPortalController {
  private log = new Logger("Portal");
  constructor(private prisma: PrismaService, private portal: PortalService, private audit: AuditService, private notify: NotifyService, private files: FilesService, private integrations: IntegrationsService, private plans: PlansService) {}

  @Public()
  @Get(":token")
  async view(@Param("token") token: string) {
    const { link, tenant } = await this.portal.byToken(token);
    const br = tenant.branding as { displayName?: string; logoUrl?: string; accent?: string };
    const client = await this.prisma.company.findUniqueOrThrow({ where: { id: link.clientId }, select: { name: true } });
    const base = { kind: link.kind, company: { name: br.displayName || tenant.name, logoUrl: br.logoUrl ?? null, accent: br.accent ?? null }, client: client.name, expiresAt: link.expiresAt };
    const history = (await this.prisma.portalAction.findMany({ where: { linkId: link.id }, orderBy: { createdAt: "desc" } })).map((a) => ({ kind: a.kind, name: a.name, note: a.note, at: a.createdAt }));
    if (link.kind === "RFQ") return { ...base, history };
    if (link.kind === "CONTRACT") {
      const c = await this.prisma.contract.findUniqueOrThrow({ where: { id: link.contractId! } });
      return { ...base, history, contract: { ref: c.ref, type: CONTRACT_TYPES[c.type as keyof typeof CONTRACT_TYPES] ?? c.type, title: c.title, terms: c.terms, startDate: c.startDate, endDate: c.endDate, value: c.value?.toString() ?? null, currency: c.currency, version: c.version, acceptedAt: c.acceptedAt, acceptedName: c.acceptedName, canAccept: c.status === "ACTIVE" || c.status === "PENDING_CLIENT" } };
    }
    const bid = await this.prisma.bid.findUniqueOrThrow({ where: { id: link.bidId! }, include: { countries: { select: { country: true } } } });
    const snap = bid.approvedSnapshot as { result: QuoteResult; hash: string } | null;
    const valid = !!snap && snap.hash === snapshotHash(bid.pricingInput, bid.pricingResult, bid.quoteDetails);
    const doc = await this.prisma.quoteDocument.findFirst({ where: { bidId: bid.id, ...(snap ? { snapshotHash: snap.hash } : {}) }, orderBy: { createdAt: "desc" } });
    const project = await this.prisma.projectTracking.findFirst({ where: { bidId: bid.id }, select: { projectStatus: true, progressStatus: true, updatedAt: true } });
    const decided = ["won", "partially_won", "lost", "cancelled", "converted_to_project"].includes(bid.status);
    return {
      ...base, history,
      quote: { ref: bid.ref, title: bid.title, status: decided ? bid.status : "awaiting_your_decision", validUntil: bid.validUntil, expired: !!bid.validUntil && bid.validUntil < new Date(), countries: bid.countries.map((c) => ({ code: c.country, name: countryByCode(c.country)?.name ?? c.country })), pricing: valid ? clientFacingQuote(snap!.result) : null, pdf: !!doc, documentRef: doc?.ref ?? null },
      project: project && ["won", "partially_won", "converted_to_project"].includes(bid.status) ? project : null,
      canDecide: valid && !decided && SENT.concat(["approved", "scheduled"]).includes(bid.status) && !(bid.validUntil && bid.validUntil < new Date()),
    };
  }

  @Public()
  @Get(":token/pdf")
  async pdf(@Param("token") token: string, @Res() res: Response) {
    const { link } = await this.portal.byToken(token);
    if (link.kind !== "QUOTE") throw new NotFoundException("No document");
    const bid = await this.prisma.bid.findUniqueOrThrow({ where: { id: link.bidId! } });
    const snap = bid.approvedSnapshot as { hash: string } | null;
    const doc = await this.prisma.quoteDocument.findFirst({ where: { bidId: bid.id, ...(snap ? { snapshotHash: snap.hash } : {}) }, orderBy: { createdAt: "desc" } });
    if (!doc) throw new NotFoundException("No PDF has been issued for this quotation yet");
    const f = await this.prisma.attachment.findUniqueOrThrow({ where: { id: doc.attachmentId } });
    res.setHeader("Content-Type", "application/pdf");
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(f.name)}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.send(Buffer.from(f.data));
  }

  private async contactCheck(tenantId: string, companyId: string, email: string) {
    const c = await this.prisma.contact.findFirst({ where: { tenantId, companyId, status: "ACTIVE", email: { equals: email.trim(), mode: "insensitive" } } });
    if (!c) throw new ForbiddenException("Use the e-mail address your account team has on file for you");
    return c;
  }

  @Public()
  @Post(":token/action")
  async action(@Param("token") token: string, @Body() body: unknown, @Req() req: Request) {
    const b = parse(z.object({
      kind: z.enum(["ACCEPT", "PARTIAL", "REJECT", "REVISION", "FEEDBACK", "PO_UPLOAD", "ACCEPT_CONTRACT"]), name: z.string().trim().min(2).max(120), email: z.string().trim().email(), note: z.string().max(5000).optional(),
      countries: z.array(z.string().length(2)).max(200).optional(), agree: z.boolean().optional(), files: z.array(upload).max(3).default([]),
    }), body);
    const { link } = await this.portal.byToken(token);
    if ((await this.prisma.portalAction.count({ where: { linkId: link.id } })) >= 50) throw new ForbiddenException("Too many submissions on this link");
    await this.contactCheck(link.tenantId, link.clientId, b.email);
    const ip = (req.ip ?? "").slice(0, 60), ua = String(req.headers["user-agent"] ?? "").slice(0, 300);
    const owner = { id: link.createdById, tenantId: link.tenantId };
    const attachmentIds: string[] = [];
    for (const f of b.files) attachmentIds.push((await this.files.store(owner, "portal", f, link.tenantId)).id);

    if (link.kind === "CONTRACT") {
      if (b.kind !== "ACCEPT_CONTRACT" || !b.agree) throw new BadRequestException("Confirm that you accept the agreement");
      const c = await this.prisma.contract.findUniqueOrThrow({ where: { id: link.contractId! } });
      if (c.acceptedAt) throw new ConflictException("This agreement has already been accepted");
      await this.prisma.contract.update({ where: { id: c.id }, data: { acceptedName: b.name, acceptedEmail: b.email.toLowerCase(), acceptedAt: new Date(), acceptedIp: ip, status: "ACTIVE" } });
      await this.prisma.portalAction.create({ data: { tenantId: link.tenantId, linkId: link.id, kind: b.kind, name: b.name, email: b.email.toLowerCase(), note: b.note, ip, userAgent: ua } });
      await this.audit.log(null, "contract.accepted_by_counterparty", { tenantId: link.tenantId, entityType: "contract", entityId: c.id, details: { name: b.name, email: b.email, version: c.version }, ip });
      await this.notify.send([c.ownerId], { category: "approval", type: "contract.accepted", params: { ref: c.ref, name: b.name }, link: `/contracts`, tenantId: link.tenantId });
      return { ok: true };
    }
    if (link.kind !== "QUOTE") throw new BadRequestException("Use the bid form on this link");
    const bid = await this.prisma.bid.findUniqueOrThrow({ where: { id: link.bidId! } });
    const snap = bid.approvedSnapshot as { result: QuoteResult; hash: string } | null;
    const decisive = ["ACCEPT", "PARTIAL", "REJECT"].includes(b.kind);
    let to: BidStatus | null = null, awarded: string | null = null;
    if (decisive) {
      if (!snap || snap.hash !== snapshotHash(bid.pricingInput, bid.pricingResult, bid.quoteDetails)) throw new ConflictException("This quotation changed. Ask your contact for the current version.");
      if (bid.validUntil && bid.validUntil < new Date()) throw new ConflictException("This quotation has expired");
      if (b.kind !== "REJECT" && !b.agree) throw new BadRequestException("Confirm that you accept the quotation and its terms");
      to = b.kind === "ACCEPT" ? "won" : b.kind === "PARTIAL" ? "partially_won" : "lost";
      if (!canTransition(bid.status as BidStatus, to)) throw new ConflictException("This quotation can no longer be decided online. Please contact us.");
      if (b.kind === "ACCEPT") awarded = snap.result.grandTotal;
      if (b.kind === "PARTIAL") {
        const set = new Set(b.countries ?? []);
        if (!set.size) throw new BadRequestException("Choose the countries you approve");
        awarded = snap.result.lines.filter((l) => l.country && set.has(l.country)).reduce((s, l) => s.plus(l.lineTotal), new Decimal(0)).toFixed(2);
      }
    }
    const action = await this.prisma.portalAction.create({ data: { tenantId: link.tenantId, linkId: link.id, kind: b.kind, name: b.name, email: b.email.toLowerCase(), note: b.note, scope: b.countries ? { countries: b.countries, awardedValue: awarded } : {}, attachmentIds, ip, userAgent: ua } });
    const text = `[Client portal: ${b.kind.toLowerCase().replace(/_/g, " ")} by ${b.name} <${b.email}>]${b.note ? `\n${b.note}` : ""}${b.countries ? `\nApproved countries: ${b.countries.join(", ")}` : ""}`;
    const cls = b.kind === "ACCEPT" || b.kind === "PARTIAL" ? "award" : b.kind === "REJECT" ? "rejection" : b.kind === "REVISION" ? "revision_requested" : b.kind === "PO_UPLOAD" ? "award" : classifyReply(b.note ?? "").label;
    await this.prisma.bidRemark.create({ data: { tenantId: link.tenantId, bidId: bid.id, kind: "CLIENT_FEEDBACK", text, classification: cls, needsReview: b.kind === "FEEDBACK" && classifyReply(b.note ?? "").needsReview, attachmentIds, clientVisible: true, revision: bid.revision, byId: link.createdById, tags: ["Client portal", REPLY_LABEL[cls as keyof typeof REPLY_LABEL] ?? cls] } });
    // A reply from the client pauses automated follow-ups; a decision stops them.
    const seqs = await this.prisma.followUpSequence.findMany({ where: { tenantId: link.tenantId, bidId: bid.id, target: "CLIENT", status: { in: ["ACTIVE", "AWAITING_APPROVAL"] } } });
    for (const s of seqs) {
      await this.prisma.followUpSequence.update({ where: { id: s.id }, data: { status: decisive || b.kind === "REVISION" ? "STOPPED" : "PAUSED", stopReason: "Client responded in the portal", nextAt: null } });
      await this.prisma.followUpEvent.create({ data: { tenantId: s.tenantId, sequenceId: s.id, kind: "REPLY", note: `Client portal: ${b.kind}` } });
      await this.plans.sync(this.prisma, s.id);
    }
    await this.plans.responded(this.prisma, bid.id);
    if (to) {
      await this.prisma.$transaction(async (tx) => {
        await tx.bid.update({ where: { id: bid.id }, data: { status: to!, awardedValue: awarded ?? undefined, outcomeReason: b.kind === "REJECT" ? (b.note || "Rejected by the client in the portal").slice(0, 300) : bid.outcomeReason } });
        await recordBidStatus(tx, { bidId: bid.id, from: bid.status, to: to!, byId: link.createdById, note: `Client portal: ${b.name} <${b.email}> (${ip})` });
        await tx.scheduledSend.updateMany({ where: { bidId: bid.id, status: { in: ["SCHEDULED", "PAUSED"] } }, data: { status: "CANCELLED", lastError: "Client decided in the portal" } });
      });
      if (to !== "lost") await this.integrations.onBidWon(bid.tenantId, bid.id).catch((e) => this.log.warn(String(e)));
    }
    await this.audit.log(null, `portal.${b.kind.toLowerCase()}`, { tenantId: link.tenantId, entityType: "bid", entityId: bid.id, details: { actionId: action.id, name: b.name, email: b.email, awarded }, ip });
    const audience = [...new Set([bid.ownerId, ...(await this.notify.workspaceAudience(bid.tenantId, bid.workspaceId))])];
    await this.notify.send(audience, { category: "bid_status", type: "portal.action", params: { ref: bid.ref, name: b.name, action: b.kind.toLowerCase().replace(/_/g, " ") }, link: `/bids/${bid.id}`, tenantId: bid.tenantId });
    return { ok: true, status: to };
  }

  @Public()
  @Post(":token/rfq")
  async rfq(@Param("token") token: string, @Body() body: unknown, @Req() req: Request) {
    const b = parse(z.object({ name: z.string().trim().min(2).max(120), email: z.string().trim().email(), title: z.string().trim().min(3).max(200), details: z.string().trim().min(10).max(20000), dueAt: z.string().max(30).optional(), files: z.array(upload).max(5).default([]) }), body);
    const { link } = await this.portal.byToken(token);
    if (link.kind !== "RFQ") throw new BadRequestException("This link is for a quotation");
    if ((await this.prisma.portalAction.count({ where: { linkId: link.id } })) >= 50) throw new ForbiddenException("Too many submissions on this link");
    await this.contactCheck(link.tenantId, link.clientId, b.email);
    const owner = { id: link.createdById, tenantId: link.tenantId };
    const ids: string[] = [];
    for (const f of b.files) ids.push((await this.files.store(owner, "portal", f, link.tenantId)).id);
    const due = b.dueAt ? new Date(b.dueAt) : null;
    const r = await this.prisma.$transaction(async (tx) => {
      const ref = await nextRef(tx, link.tenantId, "bid", "BID");
      const made = await tx.rfq.create({ data: { tenantId: link.tenantId, ref, textHash: textHash(b.details), contactName: b.name, contactEmail: b.email.toLowerCase(), senderName: b.name, senderEmail: b.email.toLowerCase(), description: b.details, attachmentIds: ids, clientId: link.clientId, title: b.title, source: "CLIENT_PORTAL", sourceText: `${b.details}\n\nSubmitted by ${b.name} <${b.email}>${ids.length ? `\nAttachments: ${ids.length}` : ""}`, dueAt: due && !isNaN(+due) ? due : null, createdById: link.createdById, extracted: { portalAttachmentIds: ids } } });
      await openRfq(tx, made, link.createdById, "Sent by the client through the portal");
      return made;
    });
    await this.prisma.portalAction.create({ data: { tenantId: link.tenantId, linkId: link.id, kind: "RFQ", name: b.name, email: b.email.toLowerCase(), note: b.title, attachmentIds: ids, ip: (req.ip ?? "").slice(0, 60) } });
    await this.audit.log(null, "portal.rfq", { tenantId: link.tenantId, entityType: "rfq", entityId: r.id, details: { email: b.email } });
    await this.notify.send([link.createdById, ...(await this.notify.superAdmins(link.tenantId))], { category: "rfq_received", type: "rfq.received", params: { ref: r.ref, title: r.title }, link: `/rfqs/${r.id}`, tenantId: link.tenantId });
    return { ok: true, ref: r.ref };
  }
}

// ---------------------------------------------------------------------- Change orders
const lineSchema = z.object({ id: z.string().max(60).optional(), label: z.string().min(1).max(200), component: z.enum(["quantitative", "qualitative", "product", "service"]).optional(), country: z.string().max(3).optional(), quantity: z.union([z.string(), z.number()]), unitCost: z.union([z.string(), z.number()]).nullish(), method: z.enum(["markup", "margin", "fixed_profit", "manual"]), value: z.union([z.string(), z.number()]) }).passthrough();

@Controller()
export class ChangeOrdersController {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private own: OwnershipService) {}
  private view(u: AuthUser, c: { pricingResult: unknown; baseSnapshot: unknown; deltaValue: Decimal | null; [k: string]: unknown }) {
    const vis = { viewPurchaseCosts: can(u, "view_costs"), viewMargins: can(u, "view_margins"), viewSelling: can(u, "view_selling") };
    const base = c.baseSnapshot as { result: QuoteResult | null; awardedValue: string | null };
    const red = (r: QuoteResult | null) => (r ? redactQuote(r, vis) : null);
    const pin = c.pricingInput as QuoteInput | null;
    return { ...c, pricingInput: pin && !vis.viewPurchaseCosts ? { ...pin, lines: pin.lines.map((l) => ({ ...l, unitCost: null })) } : pin, pricingResult: red(c.pricingResult as QuoteResult | null), baseSnapshot: { awardedValue: base.awardedValue, result: red(base.result) }, deltaValue: c.deltaValue?.toString() ?? null };
  }
  private async bid(u: AuthUser, id: string) {
    const b = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }) });
    if (!b) throw new NotFoundException("Bid not found");
    return b;
  }

  @RequireFeature("change_orders", "view")
  @Get("bids/:id/change-orders")
  async list(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    await this.bid(u, id);
    if (!can(u, "view_selling")) throw new ForbiddenException("Change orders contain prices you cannot see");
    const rows = await this.prisma.changeOrder.findMany({ where: { bidId: id }, orderBy: { number: "desc" } });
    return rows.map((r) => this.view(u, r));
  }

  @RequireFeature("change_orders", "edit")
  @Post("bids/:id/change-orders")
  async create(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ title: z.string().trim().min(3).max(200), reason: z.string().trim().min(3).max(2000), changes: z.string().trim().min(3).max(10000) }), body);
    if (!can(u, "view_selling")) throw new ForbiddenException("Change orders need access to selling prices");
    const bid = await this.bid(u, id);
    await this.own.assertBid(u, id, "team");
    if (!["won", "partially_won", "converted_to_project"].includes(bid.status)) throw new ConflictException("Change orders are for awarded bids");
    if (await this.prisma.changeOrder.findFirst({ where: { bidId: id, status: { in: ["DRAFT", "SUBMITTED", "APPROVED"] } } })) throw new ConflictException("Finish the open change order first");
    const last = await this.prisma.changeOrder.findFirst({ where: { bidId: id, status: "CLIENT_ACCEPTED" }, orderBy: { number: "desc" } });
    const n = (await this.prisma.changeOrder.count({ where: { bidId: id } })) + 1;
    const baseResult = (last?.pricingResult ?? bid.pricingResult) as QuoteResult | null;
    const baseInput = (last?.pricingInput ?? bid.pricingInput) as object | null;
    const c = await this.prisma.changeOrder.create({ data: { tenantId: bid.tenantId, bidId: id, number: n, title: b.title, reason: b.reason, changes: b.changes, baseSnapshot: { result: baseResult, input: baseInput, awardedValue: bid.awardedValue?.toString() ?? null } as object, pricingInput: baseInput ?? undefined, pricingResult: (baseResult ?? undefined) as object | undefined, deltaValue: 0, requestedById: u.id, history: [{ at: new Date().toISOString(), by: u.name, event: "created" }] } });
    await this.audit.log(u, "change_order.create", { entityType: "bid", entityId: id, details: { number: n } });
    return this.view(u, c);
  }

  @RequireFeature("change_orders", "edit")
  @Put("change-orders/:id/pricing")
  async pricing(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ lines: z.array(lineSchema).min(1).max(500), discounts: z.array(z.any()).max(20).default([]), charges: z.array(z.any()).max(20).default([]), taxes: z.array(z.any()).max(10).default([]) }), body);
    const c = await this.prisma.changeOrder.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!c) throw new NotFoundException("Change order not found");
    const bid = await this.bid(u, c.bidId);
    await this.own.assertBid(u, c.bidId, "team");
    if (c.status !== "DRAFT") throw new ConflictException("Only draft change orders can be repriced");
    if (!can(u, "view_selling")) throw new ForbiddenException("You cannot price change orders");
    const before = c.pricingInput as QuoteInput | null;
    const prev = new Map(((before?.lines ?? []) as QuoteInput["lines"]).map((l) => [l.id, l]));
    // People without cost access keep the existing costs; they cannot set or see them.
    const lines = can(u, "view_costs") ? b.lines : b.lines.map((l) => ({ ...l, unitCost: l.id ? prev.get(l.id)?.unitCost ?? null : null }));
    // A passed country stays passed until its quantity is changed; the minimum fee and the advance payment stay as agreed.
    const kept = lines.map((l) => { const p = l.id ? prev.get(l.id) : undefined; return p?.feasibility && Number(p.quantity) === Number(l.quantity) ? { ...l, feasibility: p.feasibility } : l; });
    const input = { currency: bid.currency, lines: kept, discounts: b.discounts, charges: b.charges, taxes: b.taxes, advance: before?.advance, minimumCharge: before?.minimumCharge, minimumPer: before?.minimumPer, countryMinimums: before?.countryMinimums } as unknown as QuoteInput;
    let result: QuoteResult;
    try { result = calculateQuote(input); } catch (e) { throw new BadRequestException((e as Error).message); }
    const base = (c.baseSnapshot as { result: QuoteResult | null }).result;
    const delta = new Decimal(result.grandTotal).minus(base?.grandTotal ?? 0).toFixed(2);
    const n = await this.prisma.changeOrder.update({ where: { id }, data: { pricingInput: input as object, pricingResult: result as object, deltaValue: delta, history: [...(c.history as object[]), { at: new Date().toISOString(), by: u.name, event: "repriced" }] } });
    await this.audit.log(u, "change_order.pricing", { entityType: "change_order", entityId: id, details: { delta } });
    return this.view(u, n);
  }

  @RequireFeature("change_orders", "edit")
  @Post("change-orders/:id/:step")
  async step(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("step") step: string, @Body() body: unknown) {
    const b = parse(z.object({ comment: z.string().max(2000).optional(), decision: z.enum(["ACCEPTED", "REJECTED"]).optional() }), body ?? {});
    const c = await this.prisma.changeOrder.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!c) throw new NotFoundException("Change order not found");
    const bid = await this.bid(u, c.bidId);
    await this.own.assertBid(u, c.bidId, "team");
    const hist = (event: string) => [...(c.history as object[]), { at: new Date().toISOString(), by: u.name, event, comment: b.comment }];
    let data: Record<string, unknown>;
    if (step === "submit") {
      if (c.status !== "DRAFT") throw new ConflictException("Already submitted");
      data = { status: "SUBMITTED" };
      await this.notify.send(await this.notify.workspaceAudience(bid.tenantId, bid.workspaceId), { category: "approval", type: "change_order.submitted", params: { ref: bid.ref, number: c.number }, link: `/bids/${bid.id}`, tenantId: bid.tenantId });
    } else if (step === "approve" || step === "reject") {
      if (c.status !== "SUBMITTED") throw new ConflictException("Nothing to approve");
      if (!can(u, "approvals", "edit")) throw new ForbiddenException("Approving change orders needs approval rights");
      if (c.requestedById === u.id && u.level !== "super") throw new ForbiddenException("Someone else must approve your change order");
      data = step === "approve" ? { status: "APPROVED", approvedById: u.id, approvedAt: new Date() } : { status: "REJECTED" };
    } else if (step === "client") {
      if (c.status !== "APPROVED" || !b.decision) throw new ConflictException("Record the client decision on an approved change order");
      if (b.decision === "ACCEPTED") {
        const result = c.pricingResult as unknown as QuoteResult;
        const newAwarded = new Decimal(bid.awardedValue ?? (c.baseSnapshot as { awardedValue: string | null }).awardedValue ?? 0).plus(c.deltaValue ?? 0).toFixed(2);
        const conn = await this.prisma.integrationConnection.findFirst({ where: { tenantId: bid.tenantId, provider: "SAMPTREK", status: "CONNECTED" } });
        await this.prisma.bid.update({ where: { id: bid.id }, data: { awardedValue: newAwarded } });
        await this.prisma.bidStatusHistory.create({ data: { bidId: bid.id, from: bid.status, to: bid.status, byId: u.id, note: `Change order ${c.number} accepted: awarded value now ${bid.currency} ${newAwarded} (was ${bid.awardedValue?.toFixed(2) ?? "n/a"}); quotation total ${result.grandTotal}` } });
        data = { status: "CLIENT_ACCEPTED", clientDecision: "ACCEPTED", clientDecidedAt: new Date(), syncStatus: conn ? "PENDING_PUSH" : "NOT_CONNECTED" };
      } else data = { status: "CLIENT_REJECTED", clientDecision: "REJECTED", clientDecidedAt: new Date() };
    } else throw new NotFoundException("Unknown step");
    const n = await this.prisma.changeOrder.update({ where: { id }, data: { ...data, history: hist(step) } as object });
    await this.audit.log(u, `change_order.${step}`, { entityType: "change_order", entityId: id, details: { decision: b.decision } });
    return this.view(u, n);
  }
}

// ---------------------------------------------------------------------- Contracts
const contractBody = z.object({
  type: z.enum(Object.keys(CONTRACT_TYPES) as [string, ...string[]]), title: z.string().trim().min(3).max(200), companyId: z.string().uuid().nullish(), startDate: z.string().max(30).nullish(), endDate: z.string().max(30).nullish(),
  renewalDate: z.string().max(30).nullish(), autoRenew: z.boolean().default(false), value: z.string().regex(/^\d+(\.\d{1,4})?$/).nullish(), currency: z.string().length(3).nullish(), terms: z.string().max(100_000).nullish(),
  rateCardId: z.string().uuid().nullish(), pricingNotes: z.string().max(5000).nullish(), attachmentIds: z.array(z.string().uuid()).max(20).default([]), confidential: z.boolean().default(false),
});
const d = (s?: string | null) => (s ? new Date(s) : null);

@Controller("contracts")
export class ContractsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private portal: PortalService, private files: FilesService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }
  private visible(u: AuthUser) { return can(u, "contracts", "full") ? {} : { OR: [{ confidential: false }, { ownerId: u.id }] }; }
  private show(u: AuthUser, c: { value: Decimal | null; status: string; endDate: Date | null; renewalDate: Date | null; [k: string]: unknown }) {
    return { ...c, value: can(u, "view_selling") ? c.value?.toString() ?? null : null, state: contractState(c) };
  }

  @RequireFeature("contracts", "view")
  @Get()
  async list(@CurrentUser() u: AuthUser, @Query("type") type?: string) {
    const rows = await this.prisma.contract.findMany({ where: { tenantId: this.tid(u), archivedAt: null, ...this.visible(u), ...(type ? { type } : {}) }, orderBy: [{ endDate: "asc" }, { createdAt: "desc" }] });
    const cos = new Map((await this.prisma.company.findMany({ where: { id: { in: rows.map((r) => r.companyId).filter(Boolean) as string[] } }, select: { id: true, name: true, type: true } })).map((c) => [c.id, c]));
    const files = await this.files.meta(rows.flatMap((r) => r.attachmentIds));
    return { rows: rows.map((r) => ({ ...this.show(u, r), company: r.companyId ? cos.get(r.companyId) ?? null : null, files: files.filter((f) => r.attachmentIds.includes(f.id)) })), types: CONTRACT_TYPES };
  }

  @RequireFeature("contracts", "edit")
  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(contractBody, body);
    if (b.companyId && !(await this.prisma.company.findFirst({ where: { id: b.companyId, tenantId: this.tid(u) } }))) throw new NotFoundException("Company not found");
    const ids = await this.files.ownIds(u, "contract", b.attachmentIds);
    const c = await this.prisma.$transaction(async (tx) => tx.contract.create({ data: { ...b, tenantId: this.tid(u), ref: await nextRef(tx, this.tid(u), "contract", "CTR"), startDate: d(b.startDate), endDate: d(b.endDate), renewalDate: d(b.renewalDate), attachmentIds: ids, ownerId: u.id } }));
    await this.audit.log(u, "contract.create", { entityType: "contract", entityId: c.id });
    return this.show(u, c);
  }

  @RequireFeature("contracts", "edit")
  @Put(":id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(contractBody, body);
    const c = await this.prisma.contract.findFirst({ where: { id, tenantId: this.tid(u), archivedAt: null, ...this.visible(u) } });
    if (!c) throw new NotFoundException("Contract not found");
    if (c.ownerId !== u.id && !can(u, "contracts", "full")) throw new ForbiddenException("Only the owner can edit this contract");
    const ids = [...new Set([...c.attachmentIds.filter((x) => b.attachmentIds.includes(x)), ...(await this.files.ownIds(u, "contract", b.attachmentIds.filter((x) => !c.attachmentIds.includes(x))))])];
    // Changing an active or accepted contract creates a new version that needs approval again.
    const material = c.status === "ACTIVE" || !!c.acceptedAt;
    const versions = material ? [...(c.versions as object[]), { version: c.version, title: c.title, terms: c.terms, startDate: c.startDate, endDate: c.endDate, value: c.value?.toString() ?? null, acceptedAt: c.acceptedAt, acceptedName: c.acceptedName, at: new Date().toISOString() }] : (c.versions as object[]);
    const n = await this.prisma.contract.update({ where: { id }, data: { ...b, startDate: d(b.startDate), endDate: d(b.endDate), renewalDate: d(b.renewalDate), attachmentIds: ids, versions, ...(material ? { version: c.version + 1, status: "DRAFT", approvedById: null, acceptedAt: null, acceptedName: null, acceptedEmail: null, acceptedIp: null } : {}) } });
    await this.audit.log(u, "contract.update", { entityType: "contract", entityId: id, details: { newVersion: material } });
    return this.show(u, n);
  }

  @RequireFeature("contracts", "edit")
  @Post(":id/:step")
  async step(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("step") step: string, @Body() body: unknown) {
    const c = await this.prisma.contract.findFirst({ where: { id, tenantId: this.tid(u), archivedAt: null, ...this.visible(u) } });
    if (!c) throw new NotFoundException("Contract not found");
    if (step === "submit") { if (c.status !== "DRAFT") throw new ConflictException("Only drafts can be submitted"); return this.show(u, await this.prisma.contract.update({ where: { id }, data: { status: "PENDING_APPROVAL" } })); }
    if (step === "approve") {
      if (!can(u, "contracts", "full")) throw new ForbiddenException("Approving contracts needs full contract access");
      if (c.status !== "PENDING_APPROVAL") throw new ConflictException("Nothing to approve");
      if (c.ownerId === u.id && u.level !== "super") throw new ForbiddenException("Someone else must approve your contract");
      const n = await this.prisma.contract.update({ where: { id }, data: { status: "ACTIVE", approvedById: u.id } });
      await this.audit.log(u, "contract.approve", { entityType: "contract", entityId: id, details: { version: c.version } });
      return this.show(u, n);
    }
    if (step === "terminate") {
      if (!can(u, "contracts", "full")) throw new ForbiddenException("Terminating contracts needs full contract access");
      const n = await this.prisma.contract.update({ where: { id }, data: { status: "TERMINATED" } });
      await this.audit.log(u, "contract.terminate", { entityType: "contract", entityId: id, details: { reason: (body as { reason?: string })?.reason } });
      return this.show(u, n);
    }
    if (step === "acceptance-link") {
      if (c.status !== "ACTIVE" || !c.companyId) throw new ConflictException("Approve the contract and link it to a company first");
      const l = await this.portal.createLink(u, "CONTRACT", c.companyId, { contractId: c.id, days: 30 });
      await this.audit.log(u, "contract.acceptance_link", { entityType: "contract", entityId: id });
      return { url: l.url, expiresAt: l.expiresAt };
    }
    throw new NotFoundException("Unknown step");
  }
}

/** Contract expiry alerts and auto-renewal, hourly. */
@Injectable()
export class ContractJobs implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private notify: NotifyService, private audit: AuditService) {}
  onModuleInit() { if (!backgroundJobs()) return; this.timer = setInterval(() => this.run().catch(() => undefined), 3600_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  async run(now = new Date()) {
    const due = await this.prisma.contract.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma, "contracts") }, status: "ACTIVE", archivedAt: null, endDate: { not: null, lte: new Date(now.getTime() + 30 * 86400_000) } } });
    for (const c of due) {
      if (c.endDate! < now) {
        if (c.autoRenew && c.startDate) {
          const term = c.endDate!.getTime() - c.startDate.getTime();
          await this.prisma.contract.update({ where: { id: c.id }, data: { startDate: c.endDate, endDate: new Date(c.endDate!.getTime() + term), version: c.version + 1, versions: [...(c.versions as object[]), { version: c.version, startDate: c.startDate, endDate: c.endDate, renewed: true, at: now.toISOString() }] } });
          await this.audit.log(null, "contract.auto_renewed", { tenantId: c.tenantId, entityType: "contract", entityId: c.id });
        } else await this.prisma.contract.update({ where: { id: c.id }, data: { status: "EXPIRED" } });
        continue;
      }
      if (c.lastAlertAt && now.getTime() - c.lastAlertAt.getTime() < 7 * 86400_000) continue;
      await this.notify.send([c.ownerId], { category: "deadline", type: "contract.expiring", params: { ref: c.ref, title: c.title, date: c.endDate!.toISOString().slice(0, 10) }, link: "/contracts", tenantId: c.tenantId });
      await this.prisma.contract.update({ where: { id: c.id }, data: { lastAlertAt: now } });
    }
    return due.length;
  }
}
