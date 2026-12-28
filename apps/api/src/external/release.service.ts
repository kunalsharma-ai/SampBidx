import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import type { Bid, ExternalRelease } from "@prisma/client";
import { extClosedText, extState, mayReleaseNow, RELEASE_KINDS, RELEASE_STATES, type BidStatus } from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { can, mayDo, type AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { bidWhere } from "../common/scope";
import { parse, z } from "../common/zod";
import { DocumentsService } from "../documents/documents.service";
import { NotifyService } from "../notifications/notify.service";
import { handIn, snapshotHash } from "../ops/flow";
import { OwnershipService } from "../ops/ownership.guard";
import { RfqService } from "../ops/rfq.service";
import { WorkflowService } from "../workflows/workflows";
import { ExternalNews } from "./news.service";
import { SourcingService } from "./sourcing.service";

const text = (max: number) => z.string().trim().max(max).nullish().transform((v) => v || null);
const ASK = z.object({ note: text(4000), deliverables: text(4000), assumptions: text(4000), exclusions: text(4000) });
const OPEN: BidStatus[] = ["approved", "scheduled", "quotation_sent", "awaiting_response"];

/** Quotations on their way into a Client Workspace: prepared, approved, released. The client reads the frozen copy, never the bid itself. */
@Injectable()
export class ReleaseService {
  constructor(private prisma: PrismaService, private docs: DocumentsService, private audit: AuditService, private notify: NotifyService, private news: ExternalNews, private own: OwnershipService, private rfqs: RfqService, private workflows: WorkflowService, private sourcing: SourcingService) {}

  private async bid(u: AuthUser, id: string) {
    const b = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), include: { client: { select: { name: true } } } });
    if (!b) throw new NotFoundException("Bid not found"); return b;
  }
  private workspace(b: Pick<Bid, "tenantId" | "clientId">) { return this.prisma.externalWorkspace.findUnique({ where: { tenantId_companyId_side: { tenantId: b.tenantId, companyId: b.clientId, side: "CLIENT" } } }); }
  /** A person approved exactly these prices. What the approval policy let through by itself does not count. */
  private async byPerson(b: Bid, hash: string) { return !!(await this.prisma.approval.findFirst({ where: { bidId: b.id, status: "APPROVED", snapshotHash: hash, decidedById: { not: null } }, select: { id: true } })); }
  private valid(b: Bid) { const s = b.approvedSnapshot as { hash: string } | null; return s && s.hash === snapshotHash(b.pricingInput, b.pricingResult, b.quoteDetails) ? s.hash : null; }

  /** What the bid page shows about the workspace of its client. */
  async ofBid(u: AuthUser, id: string) {
    const b = await this.bid(u, id), w = await this.workspace(b); if (!w) return { workspace: null, client: b.client.name, clientId: b.clientId, items: [], canPrepare: false };
    const rows = await this.prisma.externalRelease.findMany({ where: { bidId: id, kind: "QUOTATION" }, orderBy: { number: "desc" } }), names = await this.names(rows), hash = this.valid(b), state = extState(w), sell = can(u, "view_selling");
    const ready = !!hash && OPEN.includes(b.status as BidStatus) && !extClosedText(state) && w.modules.includes("quotations"), latest = rows.find((r) => ["PENDING", "RELEASED"].includes(r.status));
    const direct = mayReleaseNow({ canApprove: mayDo(u, "external_release", "approve"), needsApproval: w.needsApproval, approvedByPerson: !!hash && (await this.byPerson(b, hash)) });
    return {
      workspace: { id: w.id, name: w.name, code: w.code, state, needsApproval: w.needsApproval }, client: b.client.name, clientId: b.clientId, direct, items: rows.map((r) => this.view(r, names)),
      canPrepare: ready && sell && mayDo(u, "external_release", "create") && !(latest && latest.hash === hash && (latest.status === "PENDING" || !latest.response)),
      why: !hash ? "The quotation has to be approved first." : !OPEN.includes(b.status as BidStatus) ? "In this stage the quotation cannot be released." : extClosedText(state) ? "The workspace of this client is not open." : !w.modules.includes("quotations") ? "Quotations are switched off in this workspace." : null,
    };
  }
  private async names(rows: ExternalRelease[]) { return new Map((await this.prisma.user.findMany({ where: { id: { in: rows.flatMap((r) => [r.requestedById, r.decidedById]).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((x) => [x.id, x.name])); }
  private view(r: ExternalRelease, names: Map<string, string>) {
    return { id: r.id, number: r.number, status: r.status, statusLabel: RELEASE_STATES[r.status as keyof typeof RELEASE_STATES] ?? r.status, note: r.note, requestedAt: r.requestedAt, requestedBy: names.get(r.requestedById) ?? null, decidedAt: r.decidedAt, decidedBy: r.decidedById ? names.get(r.decidedById) ?? null : null, decisionNote: r.decisionNote, firstViewedAt: r.firstViewedAt, response: r.response, responseNote: r.responseNote, respondedAt: r.respondedAt, respondedBy: r.respondedName, validUntil: r.validUntil };
  }

  /** Prepares the quotation for the client. Depending on the workspace and the person it is released at once or waits for a Bid Manager. */
  async ask(u: AuthUser, id: string, body: unknown) {
    const b = parse(ASK, body ?? {}); if (!can(u, "view_selling")) throw new ForbiddenException("Releasing a quotation needs access to selling prices");
    const { bid: full, snapshot: s, text: project } = await this.docs.snapshot(u, id), bid = await this.bid(u, id), hash = s.hash as string;
    if (!mayDo(u, "external_release", "approve")) await this.own.assertBid(u, id, "team");
    if (!OPEN.includes(bid.status as BidStatus)) throw new ConflictException("In this stage the quotation cannot be released");
    const w = await this.workspace(bid); if (!w) throw new BadRequestException("This client has no workspace yet");
    if (extClosedText(extState(w))) throw new ConflictException("The workspace of this client is not open"); if (!w.modules.includes("quotations")) throw new ConflictException("Quotations are switched off in this workspace");
    if (bid.validUntil && bid.validUntil < new Date()) throw new ConflictException("The quotation has expired. Set a new date first.");
    const d = (full.quoteDetails ?? {}) as Record<string, string | undefined>;
    // Only what is listed here ever reaches the client. The prices come from clientFacingQuote, which knows no cost and no margin.
    const data = {
      ref: s.ref, title: s.title, category: s.categoryLabel ?? s.category, currency: s.currency, revision: bid.revision, company: s.companyName, contact: s.contactName ?? null, preparedBy: s.senderName ?? null, validUntil: s.validUntil, quote: s.quote,
      countries: s.countries.map((c) => ({ code: c.country, name: c.countryName })), facts: s.facts ?? [], terms: s.terms ?? [], clientTerms: s.clientTerms ?? null, note: b.note,
      texts: [["Scope", d.scope || project.scope], ["Methodology", d.methodology], ["Country coverage", d.coverage], ["Timeline", d.timeline], ["Deliverables", b.deliverables], ["Payment terms", d.paymentTerms], ["Commercial conditions", d.conditions], ["Assumptions", b.assumptions], ["Exclusions", b.exclusions], ["Notes", d.notes]].filter(([, v]) => v),
    };
    const join = [b.assumptions, b.exclusions && `Exclusions: ${b.exclusions}`].filter(Boolean).join("\n") || undefined, theme = await this.docs.defaultTheme(bid.tenantId);
    // With words of its own the client gets a PDF that says the same.
    const attachmentId = b.deliverables || join ? (await this.docs.generate(u, id, { type: "QUOTATION", layout: "detailed", theme, deliverables: b.deliverables ?? undefined, assumptions: join })).attachmentId : (await this.docs.quotationPdf(u, id, bid.tenantId, hash)).id;
    const direct = mayReleaseNow({ canApprove: mayDo(u, "external_release", "approve"), needsApproval: w.needsApproval, approvedByPerson: await this.byPerson(bid, hash) });
    const r = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Bid" WHERE id = ${id} FOR UPDATE`;
      await tx.externalRelease.updateMany({ where: { bidId: id, kind: "QUOTATION", status: "PENDING" }, data: { status: "CANCELLED", decidedAt: new Date(), decidedById: u.id, decisionNote: "Prepared again" } });
      const number = ((await tx.externalRelease.aggregate({ where: { bidId: id, kind: "QUOTATION" }, _max: { number: true } }))._max.number ?? 0) + 1;
      return tx.externalRelease.create({ data: { tenantId: bid.tenantId, workspaceId: w.id, bidId: id, number, status: "PENDING", hash, data: data as object, note: b.note, attachmentId, validUntil: bid.validUntil, requestedById: u.id } });
    });
    if (direct) return this.release(u, r.id, null, true);
    await this.audit.log(u, "external.release_asked", { entityType: "external_workspace", entityId: w.id, rfqId: bid.rfqId, details: { bid: bid.ref, number: r.number } });
    await this.news.tellInside((await this.approvers(bid)).filter((x) => x !== u.id), { category: "approval", type: "external.release_asked", params: { ref: bid.ref, name: u.name, company: bid.client.name }, link: "/external/releases", tenantId: bid.tenantId });
    return { status: "PENDING" };
  }
  private approvers(b: Bid) { return this.rfqs.managers(b.tenantId, b.workspaceId); }

  private async pending(u: AuthUser, id: string) {
    const r = await this.prisma.externalRelease.findFirst({ where: { id, tenantId: u.tenantId as string } }); if (!r) throw new NotFoundException("Release not found");
    const bid = await this.bid(u, r.bidId); if (r.status !== "PENDING") throw new ConflictException("This was already decided"); return { r, bid };
  }

  /** The moment the client gets it. */
  async release(u: AuthUser, id: string, note?: string | null, own = false) {
    if (!mayDo(u, "external_release", "approve") && !own) throw new ForbiddenException("Only somebody who may approve can release this");
    const { r, bid } = await this.pending(u, id); if (r.kind === "VENDOR_RFQ") { const x = await this.sourcing.release(u, r, note); if (r.requestedById !== u.id) await this.decided(bid, r, "released"); return x; }
    const w = await this.prisma.externalWorkspace.findUniqueOrThrow({ where: { id: r.workspaceId } });
    if (this.valid(bid) !== r.hash || bid.clientId !== w.companyId) throw new ConflictException("The quotation changed since it was prepared. It has to be prepared again."); if (!OPEN.includes(bid.status as BidStatus)) throw new ConflictException("In this stage the quotation cannot be released");
    if (extClosedText(extState(w))) throw new ConflictException("The workspace of this client is not open");
    const now = new Date(), fresh = ["approved", "scheduled"].includes(bid.status);
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.externalRelease.updateMany({ where: { id, status: "PENDING" }, data: { status: "RELEASED", decidedById: u.id, decidedAt: now, decisionNote: note } }); if (!n.count) throw new ConflictException("Somebody just decided this");
      await tx.externalRelease.updateMany({ where: { bidId: bid.id, kind: "QUOTATION", status: "RELEASED", id: { not: id } }, data: { status: "REPLACED" } });
      if (fresh && !(await handIn(tx, bid, { method: "CLIENT_PORTAL", label: "Client Workspace", at: now, byId: u.id, hash: r.hash, recipient: w.contactEmail, notes: `Released in the workspace ${w.code}`, attachmentIds: r.attachmentId ? [r.attachmentId] : [] }))) throw new ConflictException("Somebody just changed this bid. Reload and try again.");
    });
    await this.audit.log(u, "external.quotation_released", { entityType: "external_workspace", entityId: w.id, rfqId: bid.rfqId, details: { bid: bid.ref, number: r.number, preparedBy: r.requestedById } });
    await this.news.tell(w.id, { kind: "quotation", needs: "quote.view", text: r.number > 1 ? `A new version of the quotation ${bid.ref} "${bid.title}" is ready for you.` : `The quotation ${bid.ref} "${bid.title}" is ready for you.`, path: `/quotations/${id}` });
    if (r.requestedById !== u.id) await this.decided(bid, r, "released");
    if (fresh) { await this.workflows.emit(bid.tenantId, "bid.status_changed", { bidId: bid.id, from: bid.status, to: "quotation_sent" }); await this.workflows.emit(bid.tenantId, "quotation.sent", { bidId: bid.id }); }
    return { status: "RELEASED" };
  }
  private decided(bid: Bid & { client: { name: string } }, r: ExternalRelease, decision: string) { return this.news.tellInside([r.requestedById], { category: "approval", type: "external.release_decided", params: { ref: bid.ref, company: bid.client.name, decision }, link: r.vendorRfqId ? `/vendors/quotations/${r.vendorRfqId}` : `/bids/${bid.id}`, tenantId: bid.tenantId }); }

  async sendBack(u: AuthUser, id: string, body: unknown) {
    const { note } = parse(z.object({ note: z.string().trim().min(3, "Say what should change").max(2000) }), body), { r, bid } = await this.pending(u, id);
    if (!mayDo(u, "external_release", "approve")) throw new ForbiddenException("Only somebody who may approve can send this back");
    if (!(await this.prisma.externalRelease.updateMany({ where: { id, status: "PENDING" }, data: { status: "RETURNED", decidedById: u.id, decidedAt: new Date(), decisionNote: note } })).count) throw new ConflictException("Somebody just decided this");
    await this.audit.log(u, "external.release_returned", { entityType: "external_workspace", entityId: r.workspaceId, rfqId: bid.rfqId, details: { bid: bid.ref, number: r.number, note } }); await this.decided(bid, r, "sent back"); return { status: "RETURNED" };
  }

  /** What waits and what was released, for the bids this person may open. */
  async list(u: AuthUser, status?: string) {
    const rows = await this.prisma.externalRelease.findMany({ where: { tenantId: u.tenantId as string, bid: await bidWhere(this.prisma, u, { archivedAt: null }), ...(status && status in RELEASE_STATES ? { status } : {}) }, include: { vendorRfq: { select: { id: true, ref: true, title: true } }, bid: { select: { id: true, ref: true, title: true } }, workspace: { select: { name: true, code: true, company: { select: { id: true, name: true, logoUrl: true } } } } }, orderBy: { requestedAt: "desc" }, take: 200 }), names = await this.names(rows), sell = can(u, "view_selling");
    return rows.map((r) => ({ ...this.view(r, names), kind: r.kind, kindLabel: RELEASE_KINDS[r.kind as keyof typeof RELEASE_KINDS], bid: r.bid, request: r.vendorRfq, workspace: { name: r.workspace.name, code: r.workspace.code }, company: r.workspace.company, total: sell ? (r.data as { quote?: { grandTotal: string } } | null)?.quote?.grandTotal ?? null : null, currency: (r.data as { currency?: string } | null)?.currency ?? null }));
  }
  /** Exactly what the client will read. */
  async preview(u: AuthUser, id: string) {
    const r = await this.prisma.externalRelease.findFirst({ where: { id, tenantId: u.tenantId as string } }); if (!r || (r.kind === "QUOTATION" && !can(u, "view_selling"))) throw new NotFoundException("Release not found"); await this.bid(u, r.bidId); return { ...this.view(r, await this.names([r])), kind: r.kind, data: r.data };
  }
}
