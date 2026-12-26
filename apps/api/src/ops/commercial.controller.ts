import { FollowUpCenterController } from "../followups/center.controller";
import { BadRequestException, Body, ConflictException, Controller, Delete, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query } from "@nestjs/common";
import Decimal from "decimal.js";
import { Prisma } from "@prisma/client";
import { countryByCode, formatWording, STANDARD_TERM, calculateCostSheet, COST_KINDS, FOLLOWUP_TASK_TYPES, followUpState, REVIEW_KINDS, SUBMISSION_METHODS, SUBMISSION_STATUS_FOR_BID, VENDOR_STATUS_LABELS, type CostItem, type FxTable, type QuoteResult } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { recordCosting } from "../work/record";
import { AuditService } from "../common/audit.service";
import { NotifyService } from "../notifications/notify.service";
import { FilesService } from "../files/files.service";
import { FxService } from "../fx/fx";
import { TERMS_BID, TermsEngine, type TermsPicks } from "../terms/engine.service";
import { WorkflowService } from "../workflows/workflows";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { notBackdated, parse, z } from "../common/zod";
import { archivedBids, bidWhere, rfqWhere } from "../common/scope";
import { approvalEvent, recordBidStatus, saveQuoteVersion, setRfqStage, snapshotHash } from "./flow";
import { OwnershipService, WriteRule } from "./ownership.guard";
import { OpsQuery, parseFilters } from "./query";
import { RfqService } from "./rfq.service";

const money = z.union([z.string(), z.number()]).transform(String).refine((v) => /^\d{1,12}(\.\d{1,6})?$/.test(v), "Enter a number");
const t = (max: number) => z.string().trim().max(max).nullable().optional().transform((v) => (v === "" ? null : v));
const cur = z.string().length(3).toUpperCase();
/** Quotation prices and costs may change only while nothing has been approved or sent. */
const OPEN_FOR_COMMERCIAL = ["draft", "under_analysis", "procurement_pending", "quotation_prepared", "revised"];

@Controller("ops")
export class CommercialController {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private files: FilesService, private fx: FxService, private workflows: WorkflowService, private own: OwnershipService, private q: OpsQuery, private rfqs: RfqService, private followUpCenter: FollowUpCenterController, private terms: TermsEngine) {}

  private async bid(u: AuthUser, id: string) {
    const b = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), include: { client: { select: { id: true, name: true } }, rfq: { select: { id: true, ref: true, stage: true } }, countries: { select: { country: true, values: true }, orderBy: { country: "asc" } } } });
    if (!b) throw new NotFoundException("Bid not found");
    return b;
  }
  private async names(ids: (string | null | undefined)[]) {
    return new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids.filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
  }

  // ---------------------------------------------------------------- Vendor coordination
  private vendorSchema = z.object({
    companyId: z.string().uuid().nullable().optional(), company: z.string().trim().min(1, "Enter the vendor's name").max(200), contactName: t(120), email: z.string().trim().toLowerCase().email("Enter a valid e-mail").nullable().optional().or(z.literal("").transform(() => null)), country: z.string().length(2).toUpperCase().nullable().optional().or(z.literal("").transform(() => null)),
    scope: t(5000), targetSample: z.number().int().min(0).max(10_000_000).nullable().optional(), cpi: money.nullable().optional(), totalCost: money.nullable().optional(), currency: cur.default("USD"), feasibility: t(500), timelineDays: z.number().int().min(0).max(3650).nullable().optional(),
    respondedAt: z.coerce.date().nullable().optional(), remarks: t(5000), attachmentIds: z.array(z.string().uuid()).max(20).optional(), status: z.enum(Object.keys(VENDOR_STATUS_LABELS) as [keyof typeof VENDOR_STATUS_LABELS]).default("NOT_CONTACTED"),
  });
  @RequireFeature("vendor_coordination", "view")
  @Get("rfqs/:id/vendors")
  async vendors(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const r = await this.rfqs.load(u, id);
    const rows = await this.prisma.rfqVendor.findMany({ where: { rfqId: id, archivedAt: null }, orderBy: [{ country: "asc" }, { createdAt: "asc" }] });
    const fx = await this.fx.table(r.tenantId);
    const conv = (v: Decimal | null, c: string) => (v === null ? null : c === fx.base ? new Decimal(v.toString()).toFixed(2) : fx.rates[c] ? new Decimal(v.toString()).mul(fx.rates[c].rate).toFixed(2) : null);
    const files = new Map((await this.files.meta(rows.flatMap((x) => x.attachmentIds))).map((f) => [f.id, f]));
    const items = rows.map((x) => { const total = x.totalCost ?? (x.cpi && x.targetSample ? new Decimal(x.cpi.toString()).mul(x.targetSample) : null); return { ...x, cpi: x.cpi?.toString() ?? null, totalCost: total ? new Decimal(total.toString()).toFixed(2) : null, statusLabel: VENDOR_STATUS_LABELS[x.status as keyof typeof VENDOR_STATUS_LABELS], cpiBase: conv(x.cpi as unknown as Decimal, x.currency), totalBase: conv(total as unknown as Decimal, x.currency), attachments: x.attachmentIds.map((a) => files.get(a)).filter(Boolean) }; });
    // Cheapest comparable CPI per country, only among quotes that could be converted to one currency.
    const best: Record<string, string> = {};
    for (const i of items) if (i.cpiBase && i.status !== "REJECTED") { const k = i.country ?? "-"; const b = items.find((x) => x.id === best[k]); if (!b || Number(i.cpiBase) < Number(b.cpiBase)) best[k] = i.id; }
    return { base: fx.base, items: items.map((i) => ({ ...i, cheapest: best[i.country ?? "-"] === i.id && items.filter((x) => (x.country ?? "-") === (i.country ?? "-") && x.cpiBase).length > 1 })), missingRates: [...new Set(items.filter((i) => i.cpi && !i.cpiBase).map((i) => i.currency))] };
  }
  private async vendorData(u: AuthUser, b: Partial<z.infer<CommercialController["vendorSchema"]>>) {
    if (b.companyId && !(await this.prisma.company.findFirst({ where: { id: b.companyId, tenantId: u.tenantId as string, type: { not: "CLIENT" } } }))) throw new BadRequestException("Vendor not found");
    return b;
  }
  private async afterVendor(u: AuthUser, rfqId: string, status?: string) {
    const r = await this.prisma.rfq.findUniqueOrThrow({ where: { id: rfqId } });
    const to = status === "AWAITING_RESPONSE" ? "AWAITING_VENDOR" : status && status !== "NOT_CONTACTED" ? "VENDOR_COORDINATION" : null;
    // Contacting vendors moves an RFQ forward by itself, never back.
    if (to && (["ASSIGNED", "REQUIREMENT_ANALYSIS"].includes(r.stage) || (to === "AWAITING_VENDOR" && r.stage === "VENDOR_COORDINATION"))) await this.prisma.$transaction(async (tx) => {
      if (r.stage === "ASSIGNED") { await setRfqStage(tx, rfqId, "ASSIGNED", "REQUIREMENT_ANALYSIS", u.id); await setRfqStage(tx, rfqId, "REQUIREMENT_ANALYSIS", "VENDOR_COORDINATION", u.id, "Vendor contacted"); if (to === "AWAITING_VENDOR") await setRfqStage(tx, rfqId, "VENDOR_COORDINATION", to, u.id, "Waiting for vendors"); }
      else if (r.stage === "REQUIREMENT_ANALYSIS") { await setRfqStage(tx, rfqId, r.stage, "VENDOR_COORDINATION", u.id, "Vendor contacted"); if (to === "AWAITING_VENDOR") await setRfqStage(tx, rfqId, "VENDOR_COORDINATION", to, u.id, "Waiting for vendors"); }
      else await setRfqStage(tx, rfqId, r.stage, to, u.id, "Waiting for vendors");
    });
    if (status === "QUOTATION_RECEIVED" && r.assigneeId && r.assigneeId !== u.id) await this.notify.send([r.assigneeId], { category: "bid_status", type: "vendor.quote", params: { ref: r.ref }, link: `/rfqs/${rfqId}?tab=vendors`, tenantId: r.tenantId });
  }
  @RequireFeature("vendor_coordination", "edit")
  @Post("rfqs/:id/vendors")
  async addVendor(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(this.vendorSchema, body);
    const r = await this.rfqs.load(u, id);
    await this.vendorData(u, b);
    if ((await this.prisma.rfqVendor.count({ where: { rfqId: id } })) >= 500) throw new BadRequestException("This bid already has 500 vendor entries");
    const attachmentIds = await this.files.ownIds(u, "vendor_quote", b.attachmentIds);
    const v = await this.prisma.rfqVendor.create({ data: { ...b, attachmentIds, respondedAt: b.respondedAt ?? (["RESPONSE_RECEIVED", "QUOTATION_RECEIVED"].includes(b.status) ? new Date() : null), tenantId: r.tenantId, rfqId: id, createdById: u.id } });
    await this.audit.log(u, "vendor.added", { entityType: "RfqVendor", entityId: v.id, rfqId: id, after: b });
    await this.afterVendor(u, id, b.status);
    return v;
  }
  @RequireFeature("vendor_coordination", "edit")
  @Patch("rfqs/:id/vendors/:vendorId")
  async editVendor(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("vendorId") vendorId: string, @Body() body: unknown) {
    const raw = (body ?? {}) as Record<string, unknown>;
    const b = Object.fromEntries(Object.entries(parse(this.vendorSchema.partial(), raw)).filter(([k]) => k in raw)) as Partial<z.infer<CommercialController["vendorSchema"]>>;
    await this.rfqs.load(u, id);
    const v = await this.prisma.rfqVendor.findFirst({ where: { id: vendorId, rfqId: id, archivedAt: null } });
    if (!v) throw new NotFoundException("Vendor entry not found");
    await this.vendorData(u, b);
    const fresh = b.attachmentIds?.filter((x) => !v.attachmentIds.includes(x));
    if (fresh?.length) await this.files.ownIds(u, "vendor_quote", fresh);
    const got = b.status && ["RESPONSE_RECEIVED", "QUOTATION_RECEIVED"].includes(b.status) && !v.respondedAt && !b.respondedAt;
    const saved = await this.prisma.rfqVendor.update({ where: { id: vendorId }, data: { ...b, ...(got ? { respondedAt: new Date() } : {}) } });
    await this.audit.log(u, "vendor.updated", { entityType: "RfqVendor", entityId: vendorId, rfqId: id, before: Object.fromEntries(Object.keys(b).map((k) => [k, (v as Record<string, unknown>)[k]])), after: b });
    if (b.status && b.status !== v.status) await this.afterVendor(u, id, b.status);
    return saved;
  }
  @RequireFeature("vendor_coordination", "edit")
  @Delete("rfqs/:id/vendors/:vendorId")
  async dropVendor(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("vendorId") vendorId: string) {
    await this.rfqs.load(u, id);
    const n = await this.prisma.rfqVendor.updateMany({ where: { id: vendorId, rfqId: id, archivedAt: null }, data: { archivedAt: new Date() } });
    if (!n.count) throw new NotFoundException("Vendor entry not found");
    await this.audit.log(u, "vendor.removed", { entityType: "RfqVendor", entityId: vendorId, rfqId: id });
    return { ok: true };
  }

  // ---------------------------------------------------------------- Costing
  private quotedNet(b: { pricingResult: unknown }) {
    const r = b.pricingResult as QuoteResult | null;
    return r ? new Decimal(r.grandTotal).minus(r.taxTotal ?? 0).toFixed(2) : null;
  }
  private rate(from: string, to: string, fx: FxTable) {
    const one = (c: string) => (c === fx.base ? "1" : fx.rates[c]?.rate ?? null);
    const a = one(from), b = one(to);
    return a && b ? new Decimal(a).div(b).toDecimalPlaces(8).toString() : null;
  }
  @RequireFeature("costing", "view")
  @Get("bids/:id/costing")
  async costing(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const b = await this.bid(u, id);
    const s = await this.prisma.costSheet.findUnique({ where: { bidId: id } });
    const input = { currency: b.currency, items: (s?.items as unknown as CostItem[]) ?? [], contingencyPercent: s?.contingencyPercent.toString() ?? "0", rates: (s?.rates as Record<string, string>) ?? {} };
    const fx = await this.fx.table(b.tenantId);
    const vendors = b.rfqId ? await this.prisma.rfqVendor.findMany({ where: { rfqId: b.rfqId, status: "SELECTED", archivedAt: null } }) : [];
    return {
      ...calculateCostSheet(input, can(u, "view_selling") ? this.quotedNet(b) : null), contingencyPercent: input.contingencyPercent, rates: input.rates, notes: s?.notes ?? null, version: s?.version ?? 0, updatedAt: s?.updatedAt ?? null, updatedBy: s ? (await this.names([s.updatedById])).get(s.updatedById) ?? null : null,
      storedRates: Object.fromEntries([fx.base, ...Object.keys(fx.rates)].filter((c) => c !== b.currency).map((c) => [c, this.rate(c, b.currency, fx)])), kinds: COST_KINDS,
      selectedVendors: vendors.map((v) => ({ id: v.id, company: v.company, country: v.country, quantity: v.cpi ? String(v.targetSample ?? 1) : "1", unitCost: (v.cpi ?? v.totalCost)?.toString() ?? null, currency: v.currency })),
      locked: !OPEN_FOR_COMMERCIAL.includes(b.status), canEdit: can(u, "costing", "edit") && OPEN_FOR_COMMERCIAL.includes(b.status) && (await this.own.mayWrite(u, { rfqId: b.rfqId, ownerId: b.ownerId })),
    };
  }
  @RequireFeature("costing", "edit")
  @Put("bids/:id/costing")
  async saveCosting(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({
      items: z.array(z.object({ id: z.string().max(60), kind: z.enum(Object.keys(COST_KINDS) as [keyof typeof COST_KINDS]), label: z.string().trim().min(1, "Name every cost line").max(200), quantity: money, unitCost: money, currency: cur })).max(300),
      contingencyPercent: money.refine((v) => Number(v) <= 100, "At most 100%").default("0"), rates: z.record(cur, z.string().regex(/^\d{1,8}(\.\d{1,8})?$/, "Enter a rate").refine((v) => Number(v) > 0, "The rate must be more than zero")).default({}), notes: t(5000), version: z.number().int().optional(),
    }), body);
    const bid = await this.bid(u, id);
    if (!OPEN_FOR_COMMERCIAL.includes(bid.status)) throw new ConflictException("Costs are fixed once a quotation is waiting for approval, approved or sent. Return it or create a revision to change them.");
    if ((bid.pricingInput as { costing?: unknown } | null)?.costing) throw new ConflictException("This bid is costed in its pricing step. Change the costing there, and this sheet follows.");
    const fx = await this.fx.table(bid.tenantId);
    const rates: Record<string, string> = {};
    for (const c of new Set(b.items.map((i) => i.currency))) if (c !== bid.currency) { const r = b.rates[c] ?? this.rate(c, bid.currency, fx); if (r) rates[c] = r; }
    const calc = calculateCostSheet({ currency: bid.currency, items: b.items, contingencyPercent: b.contingencyPercent, rates }, null);
    const prev = await this.prisma.costSheet.findUnique({ where: { bidId: id } });
    const data = { currency: bid.currency, items: b.items as object[], contingencyPercent: b.contingencyPercent, rates, totalCost: calc.totalCost, notes: b.notes ?? null, updatedById: u.id };
    if (prev) {
      const n = await this.prisma.costSheet.updateMany({ where: { bidId: id, ...(b.version ? { version: b.version } : {}) }, data: { ...data, version: { increment: 1 } } });
      if (!n.count) throw new ConflictException("Someone else saved this cost sheet in the meantime. Reload it, then make your change again.");
    } else await this.prisma.costSheet.create({ data: { ...data, bidId: id, tenantId: bid.tenantId } });
    if (bid.rfqId && ["REQUIREMENT_ANALYSIS", "VENDOR_COORDINATION", "AWAITING_VENDOR"].includes(bid.rfq!.stage)) await this.prisma.$transaction((tx) => setRfqStage(tx, bid.rfqId as string, bid.rfq!.stage, "COSTING", u.id, "Cost sheet started"));
    await recordCosting(this.prisma, bid, u.id);
    await this.audit.log(u, "costing.saved", { entityType: "bid", entityId: id, rfqId: bid.rfqId, before: prev ? { totalCost: prev.totalCost, items: (prev.items as unknown[]).length } : null, after: { totalCost: calc.totalCost, items: b.items.length, missingRates: calc.missingRates } });
    return this.costing(u, id);
  }

  // ---------------------------------------------------------------- Quotation details and versions
  @RequireFeature("bids", "view")
  @Get("bids/:id/quotation")
  async quotation(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const b = await this.bid(u, id);
    const spec = b.masterSpec as Record<string, unknown>;
    const [terms, versions, events] = await Promise.all([this.terms.forBid(await this.prisma.bid.findUniqueOrThrow({ where: { id }, include: TERMS_BID })), this.prisma.quoteVersion.findMany({ where: { bidId: id }, orderBy: { number: "desc" } }), this.prisma.approvalEvent.findMany({ where: { bidId: id }, orderBy: { at: "desc" }, take: 200 })]);
    const names = await this.names([...versions.map((v) => v.createdById), ...events.map((e) => e.byId)]);
    const sell = can(u, "view_selling");
    return {
      terms: { automatic: !(b.quoteDetails as TermsPicks).termIds, standard: false, items: terms.clauses.map((c) => ({ id: c.id, title: c.title, body: c.body, mandatory: c.mandatory, forClient: c.scope === "CLIENT", on: c.on })), issues: terms.issues },
      details: b.quoteDetails, defaults: { coverage: b.countries.map((c) => c.country).join(", "), methodology: spec.methodology ?? "" }, wording: formatWording(b.countries.map((c) => ({ name: countryByCode(c.country)?.name ?? c.country, values: c.values as Record<string, unknown> })), b.category), sampleSize: spec.sampleSize ?? null, currency: b.currency, validUntil: b.validUntil, status: b.status,
      editable: can(u, "bids", "edit") && ["draft", "under_analysis", "procurement_pending", "quotation_prepared", "revised", "approval_pending", "approved"].includes(b.status) && (await this.own.mayWrite(u, { rfqId: b.rfqId, ownerId: b.ownerId })),
      versions: versions.map((v) => ({ id: v.id, number: v.number, revision: v.revision, event: v.event, currency: v.currency, grandTotal: sell ? v.grandTotal?.toString() ?? null : null, details: v.details, by: v.createdById ? names.get(v.createdById) ?? null : "Approval policy", at: v.createdAt, lines: sell ? ((v.result as unknown as QuoteResult).lines ?? []).map((l) => ({ label: l.label, country: l.country, quantity: l.quantity, unitPrice: l.unitPrice, lineTotal: l.lineTotal })) : [] })),
      approvalHistory: events.map((e) => ({ id: e.id, kind: e.kind, action: e.action, by: e.byId ? names.get(e.byId) ?? null : "Approval policy", comment: e.comment, at: e.at })),
    };
  }
  @RequireFeature("bids", "edit")
  @Put("bids/:id/quotation")
  async saveQuotation(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const s = z.string().trim().max(10_000).optional();
    const b = parse(z.object({ scope: s, methodology: s, coverage: s, timeline: s, paymentTerms: s, conditions: s, notes: s, termIds: z.array(z.string().uuid().or(z.string().regex(STANDARD_TERM))).max(500).nullable().optional(),
      termTemplates: z.array(z.string().uuid()).max(20).optional(), termsFacts: z.object({ industry: s, service: s, product: s, pricingMethod: s, sampleType: s }).partial().optional(), termValues: z.record(z.string().regex(/^[a-z][a-z0-9_]*$/).max(60), z.string().trim().max(2000)).optional(),
      termsBasis: z.object({ use: z.enum(["ORIGINAL", "UPDATED"]), reason: z.string().trim().min(5, "Say why").max(1000) }).nullable().optional(), confirmCancelApproval: z.boolean().default(false) }), body);
    const { confirmCancelApproval, termsBasis, ...rest } = b;
    const bid = await this.bid(u, id);
    const fields = { ...rest, ...(termsBasis === undefined ? {} : { termsBasis: termsBasis && { ...termsBasis, revision: bid.revision } }) };
    if (!["draft", "under_analysis", "procurement_pending", "quotation_prepared", "revised", "approval_pending", "approved"].includes(bid.status)) throw new ConflictException("This quotation has been sent or decided. Create a revision to change it.");
    const next = Object.fromEntries(Object.entries({ ...(bid.quoteDetails as object), ...fields }).filter(([, v]) => v));
    const changed = JSON.stringify(next) !== JSON.stringify(bid.quoteDetails);
    const cancels = changed && ["approval_pending", "approved"].includes(bid.status);
    // An approved quotation is never changed silently: the person confirms that its approval ends.
    if (cancels && !confirmCancelApproval) throw new ConflictException({ message: "Changing these details cancels the approval, and the quotation has to be approved again.", needsConfirmation: true });
    if (changed) await this.prisma.$transaction(async (tx) => {
      const n = await tx.bid.updateMany({ where: { id, status: bid.status }, data: { quoteDetails: next, ...(cancels ? { status: "quotation_prepared", approvedSnapshot: Prisma.DbNull, approvedAt: null, approvedById: null } : {}) } });
      if (!n.count) throw new ConflictException("Someone just changed this bid. Reload and try again.");
      if (cancels) {
        await tx.approval.updateMany({ where: { bidId: id, status: { in: ["PENDING", "APPROVED"] } }, data: { status: "INVALIDATED", decidedAt: new Date(), comment: "Quotation details changed" } });
        await approvalEvent(tx, { tenantId: bid.tenantId, bidId: id, rfqId: bid.rfqId, kind: "QUOTATION", action: "INVALIDATED", byId: u.id, comment: "Quotation details changed" });
        await recordBidStatus(tx, { bidId: id, from: bid.status, to: "quotation_prepared", byId: u.id, note: "Approval cancelled: Quotation details changed" });
      }
    });
    await this.audit.log(u, "quotation.details_saved", { entityType: "bid", entityId: id, rfqId: bid.rfqId, before: bid.quoteDetails, after: next, details: { approvalCancelled: cancels } });
    return this.quotation(u, id);
  }

  // ---------------------------------------------------------------- Submissions
  @RequireFeature("submissions", "view")
  @Get("submissions")
  async submissions(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    const f = parseFilters(query);
    const and: Prisma.BidWhereInput[] = [await this.q.bids(u, f, f.metric)];
    const where: Prisma.BidWhereInput = { AND: and };
    const [total, rows, counts] = await Promise.all([
      this.prisma.bid.count({ where }),
      this.prisma.bid.findMany({ where, select: { id: true, ref: true, title: true, status: true, revision: true, currency: true, quotedValue: true, dueAt: true, submittedAt: true, decidedAt: true, ownerId: true, outcomeReason: true, approvedAt: true, client: { select: { name: true } }, rfq: { select: { id: true, ref: true, dueAt: true } }, submissions: { orderBy: { submittedAt: "desc" }, take: 1 } }, orderBy: f.sort === "dueAt" ? [{ dueAt: { sort: f.dir, nulls: "last" } }, { id: "asc" }] : [{ updatedAt: "desc" }, { id: "asc" }], skip: (f.page - 1) * f.pageSize, take: f.pageSize }),
      this.prisma.bid.groupBy({ by: ["status"], where: await this.q.bids(u, { ...f, status: undefined }), _count: true }),
    ]);
    const names = await this.names(rows.flatMap((r) => [r.ownerId, r.submissions[0]?.submittedById]));
    const sell = can(u, "view_selling"); const now = new Date();
    return {
      total, page: f.page, pageSize: f.pageSize, counts: counts.map((c) => ({ status: c.status, label: SUBMISSION_STATUS_FOR_BID[c.status] ?? c.status, count: c._count })),
      items: rows.map((r) => { const s = r.submissions[0]; const due = r.dueAt ?? r.rfq?.dueAt ?? null; return {
        id: r.id, ref: r.ref, title: r.title, rfq: r.rfq ? { id: r.rfq.id, ref: r.rfq.ref } : null, client: r.client.name, version: r.revision, status: r.status, statusLabel: SUBMISSION_STATUS_FOR_BID[r.status] ?? r.status, owner: names.get(r.ownerId) ?? null, value: sell ? r.quotedValue?.toString() ?? null : null, currency: r.currency, dueAt: due, late: !!due && !r.submittedAt && due < now && !["won", "lost", "cancelled", "no_bid"].includes(r.status),
        approved: !!r.approvedAt, submittedAt: s?.submittedAt ?? r.submittedAt, method: s ? SUBMISSION_METHODS[s.method as keyof typeof SUBMISSION_METHODS] : r.submittedAt ? "E-mail or earlier record" : null, submittedBy: s ? names.get(s.submittedById) ?? null : null, confirmationRef: s?.confirmationRef ?? null, clientResponse: s?.clientResponse ?? null, outcome: ["won", "partially_won", "converted_to_project", "lost", "cancelled", "no_bid"].includes(r.status) ? r.outcomeReason : null,
      }; }),
    };
  }
  @RequireFeature("submissions", "view")
  @Get("bids/:id/submissions")
  async bidSubmissions(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const b = await this.bid(u, id);
    const rows = await this.prisma.bidSubmission.findMany({ where: { bidId: id }, orderBy: { submittedAt: "desc" } });
    const names = await this.names(rows.map((r) => r.submittedById));
    const files = new Map((await this.files.meta(rows.flatMap((r) => r.attachmentIds))).map((f) => [f.id, f]));
    return { ready: ["approved", "scheduled"].includes(b.status), canSubmit: can(u, "submissions", "edit") && (await this.own.mayWrite(u, { rfqId: b.rfqId, ownerId: b.ownerId })), status: SUBMISSION_STATUS_FOR_BID[b.status] ?? b.status, methods: SUBMISSION_METHODS, items: rows.map((r) => ({ ...r, methodLabel: SUBMISSION_METHODS[r.method as keyof typeof SUBMISSION_METHODS], submittedBy: names.get(r.submittedById) ?? null, attachments: r.attachmentIds.map((x) => files.get(x)).filter(Boolean) })) };
  }
  /** Records that the approved quotation went to the client. Only the approved, unchanged version can be submitted, whoever asks. */
  @RequireFeature("submissions", "edit")
  @Post("bids/:id/submissions")
  async submit(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ method: z.enum(Object.keys(SUBMISSION_METHODS) as [keyof typeof SUBMISSION_METHODS]), submittedAt: z.coerce.date().optional(), recipient: t(300), confirmationRef: t(200), notes: t(5000), attachmentIds: z.array(z.string().uuid()).max(20).default([]) }), body);
    const at = b.submittedAt ?? new Date();
    notBackdated(b.submittedAt, "The submission time");
    if (at.getTime() > Date.now() + 5 * 60_000) throw new BadRequestException({ message: "The submission time cannot be in the future", fields: [{ path: "submittedAt", message: "In the future" }] });
    const bid = await this.bid(u, id);
    if (!["approved", "scheduled"].includes(bid.status)) throw new ConflictException(["quotation_sent", "awaiting_response", "negotiation"].includes(bid.status) ? "This quotation is already submitted" : "Only an approved quotation can be submitted");
    const snap = bid.approvedSnapshot as { hash: string } | null;
    const hash = snapshotHash(bid.pricingInput, bid.pricingResult, bid.quoteDetails);
    if (!snap || snap.hash !== hash) throw new ConflictException("The quotation changed after it was approved. It has to be approved again.");
    if (bid.approvedAt && +at < +bid.approvedAt - 60_000) throw new BadRequestException({ message: "The submission time is before the approval", fields: [{ path: "submittedAt", message: "Before the approval" }] });
    const attachmentIds = await this.files.ownIds(u, "submission", b.attachmentIds);
    const s = await this.prisma.$transaction(async (tx) => {
      const n = await tx.bid.updateMany({ where: { id, status: bid.status, revision: bid.revision }, data: { status: "quotation_sent", ...(bid.submittedAt ? {} : { submittedAt: at }) } });
      if (!n.count) throw new ConflictException("Someone else just submitted or changed this quotation. Reload to see it.");
      const made = await tx.bidSubmission.create({ data: { tenantId: bid.tenantId, bidId: id, revision: bid.revision, method: b.method, submittedAt: at, submittedById: u.id, recipient: b.recipient, confirmationRef: b.confirmationRef, notes: b.notes, attachmentIds, snapshotHash: hash } });
      await saveQuoteVersion(tx, id, "SUBMITTED", u.id, hash);
      await tx.scheduledSend.updateMany({ where: { bidId: id, status: { in: ["SCHEDULED", "PAUSED"] } }, data: { status: "CANCELLED", lastError: "Submitted another way" } });
      await recordBidStatus(tx, { bidId: id, from: bid.status, to: "quotation_sent", byId: u.id, note: `Submitted: ${SUBMISSION_METHODS[b.method]}${b.confirmationRef ? ` (${b.confirmationRef})` : ""}` });
      return made;
    });
    await this.audit.log(u, "bid.submitted", { entityType: "bid", entityId: id, rfqId: bid.rfqId, before: { status: bid.status }, after: { status: "quotation_sent" }, details: { method: b.method, hash, revision: bid.revision } });
    await this.notify.send((await this.rfqs.managers(bid.tenantId, bid.workspaceId)).filter((x) => x !== u.id), { category: "bid_status", type: "bid.submitted", params: { ref: bid.ref, name: u.name }, link: `/bids/${id}`, tenantId: bid.tenantId });
    await this.workflows.emit(bid.tenantId, "bid.status_changed", { bidId: id, from: bid.status, to: "quotation_sent" });
    await this.workflows.emit(bid.tenantId, "quotation.sent", { bidId: id });
    return s;
  }
  @RequireFeature("submissions", "edit")
  @WriteRule("team")
  @Patch("bids/:id/submissions/:submissionId")
  async response(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("submissionId") submissionId: string, @Body() body: unknown) {
    const b = parse(z.object({ clientResponse: t(5000), respondedAt: z.coerce.date().nullable().optional(), confirmationRef: t(200), attachmentIds: z.array(z.string().uuid()).max(20).optional() }), body);
    const bid = await this.bid(u, id);
    const s = await this.prisma.bidSubmission.findFirst({ where: { id: submissionId, bidId: id } });
    if (!s) throw new NotFoundException("Submission not found");
    const fresh = b.attachmentIds ? await this.files.ownIds(u, "submission", b.attachmentIds) : [];
    await this.prisma.bidSubmission.update({ where: { id: submissionId }, data: { ...(b.clientResponse !== undefined ? { clientResponse: b.clientResponse, respondedAt: b.respondedAt ?? new Date() } : {}), ...(b.confirmationRef !== undefined ? { confirmationRef: b.confirmationRef } : {}), ...(fresh.length ? { attachmentIds: { push: fresh } } : {}) } });
    await this.audit.log(u, "bid.submission_updated", { entityType: "bid", entityId: id, rfqId: bid.rfqId, before: { clientResponse: s.clientResponse, confirmationRef: s.confirmationRef }, after: b });
    return this.bidSubmissions(u, id);
  }

  // ---------------------------------------------------------------- Reviews and approval centre
  private async reviewScope(u: AuthUser): Promise<Prisma.ReviewRequestWhereInput> {
    const old = await archivedBids(this.prisma, u.tenantId as string);
    const open: Prisma.ReviewRequestWhereInput = { tenantId: u.tenantId as string, AND: [{ OR: [{ rfqId: null }, { rfqId: { notIn: old.rfqs } }] }, { OR: [{ bidId: null }, { bidId: { notIn: old.bids } }] }] };
    if (u.level === "super") return open;
    if (u.level === "member") return { ...open, requestedById: u.id };
    const [r, b] = await Promise.all([this.prisma.rfq.findMany({ where: await rfqWhere(this.prisma, u), select: { id: true } }), this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u), select: { id: true } })]);
    return { ...open, OR: [{ rfqId: { in: r.map((x) => x.id) } }, { bidId: { in: b.map((x) => x.id) } }] };
  }
  @RequireFeature("rfqs", "edit")
  @Post("reviews")
  async askReview(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ rfqId: z.string().uuid().optional(), bidId: z.string().uuid().optional(), kind: z.enum(Object.keys(REVIEW_KINDS) as [keyof typeof REVIEW_KINDS]), summary: z.string().trim().min(3, "Say what should be reviewed").max(5000) }), body);
    if (!b.rfqId && !b.bidId) throw new BadRequestException("Choose a bid");
    const bid = b.bidId ? await this.bid(u, b.bidId) : null;
    const rfqId = bid?.rfqId ?? b.rfqId ?? null;
    const rfq = rfqId ? await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id: rfqId }) }) : null;
    if (!bid && !rfq) throw new NotFoundException("Bid not found");
    await this.own.assert(u, { rfqId, bidId: bid?.id ?? null, ownerId: bid?.ownerId ?? rfq!.assigneeId }, "team");
    const r = await this.prisma.$transaction(async (tx) => {
      const open = await tx.reviewRequest.findFirst({ where: { tenantId: u.tenantId as string, kind: b.kind, status: "PENDING", ...(bid ? { bidId: bid.id } : { rfqId }) } });
      if (open) throw new ConflictException(`A ${REVIEW_KINDS[b.kind].toLowerCase()} review is already waiting for a decision`);
      const made = await tx.reviewRequest.create({ data: { tenantId: u.tenantId as string, rfqId, bidId: bid?.id ?? null, kind: b.kind, summary: b.summary, requestedById: u.id } });
      await approvalEvent(tx, { tenantId: made.tenantId, rfqId, bidId: made.bidId, reviewId: made.id, kind: b.kind, action: "REQUESTED", byId: u.id, comment: b.summary });
      return made;
    });
    await this.audit.log(u, "review.requested", { entityType: "ReviewRequest", entityId: r.id, rfqId, details: { kind: b.kind } });
    await this.notify.send((await this.rfqs.managers(r.tenantId, bid?.workspaceId ?? rfq?.workspaceId)).filter((x) => x !== u.id), { category: "approval", type: "review.requested", params: { ref: bid?.ref ?? rfq?.ref, kind: REVIEW_KINDS[b.kind].toLowerCase(), from: u.name }, link: "/approvals", tenantId: r.tenantId });
    return r;
  }
  @RequireFeature("approvals", "edit")
  @Post("reviews/:id/decide")
  async decide(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ action: z.enum(["APPROVE", "REJECT", "REQUEST_CHANGES", "ESCALATE", "COMMENT"]), comment: z.string().trim().max(5000).optional() }), body);
    if (b.action !== "APPROVE" && !b.comment) throw new BadRequestException({ message: "Write a comment so the team knows why", fields: [{ path: "comment", message: "Required" }] });
    if (["APPROVE", "REJECT"].includes(b.action) && !can(u, "approvals", "full")) throw new ForbiddenException("You need full approval rights for this decision");
    const r = await this.prisma.reviewRequest.findFirst({ where: { AND: [{ id }, await this.reviewScope(u)] } });
    if (!r) throw new NotFoundException("Review not found");
    if (r.status !== "PENDING") throw new ConflictException("This review is already decided");
    if (b.action !== "COMMENT" && r.requestedById === u.id) throw new ForbiddenException("You cannot decide a review you asked for yourself");
    if (r.level === "SUPER" && u.level !== "super" && !["COMMENT"].includes(b.action)) throw new ForbiddenException("This review was escalated to a Super Admin");
    if (b.action === "ESCALATE" && u.level === "super") throw new BadRequestException("You are the highest level; decide it here");
    const status = { APPROVE: "APPROVED", REJECT: "REJECTED", REQUEST_CHANGES: "CHANGES_REQUESTED" }[b.action as string];
    const action = { APPROVE: "APPROVED", REJECT: "REJECTED", REQUEST_CHANGES: "CHANGES_REQUESTED", ESCALATE: "ESCALATED", COMMENT: "COMMENTED" }[b.action];
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.reviewRequest.updateMany({ where: { id, status: "PENDING", level: r.level }, data: status ? { status, decidedById: u.id, decidedAt: new Date(), comment: b.comment } : b.action === "ESCALATE" ? { level: "SUPER" } : { level: r.level } });
      if (!n.count) throw new ConflictException("Someone just decided this review. Reload to see it.");
      await approvalEvent(tx, { tenantId: r.tenantId, rfqId: r.rfqId, bidId: r.bidId, reviewId: r.id, kind: r.kind, action, byId: u.id, comment: b.comment });
    });
    await this.audit.log(u, `review.${action.toLowerCase()}`, { entityType: "ReviewRequest", entityId: id, rfqId: r.rfqId, before: { status: r.status, level: r.level }, after: { status: status ?? r.status, level: b.action === "ESCALATE" ? "SUPER" : r.level }, details: { comment: b.comment, kind: r.kind } });
    const link = r.rfqId ? `/rfqs/${r.rfqId}?tab=reviews` : `/bids/${r.bidId}`;
    const ref = r.rfqId ? (await this.prisma.rfq.findUnique({ where: { id: r.rfqId }, select: { ref: true } }))?.ref : (await this.prisma.bid.findUnique({ where: { id: r.bidId as string }, select: { ref: true } }))?.ref;
    const to = b.action === "ESCALATE" ? await this.notify.superAdmins(r.tenantId) : [r.requestedById];
    await this.notify.send(to.filter((x) => x !== u.id), { category: "approval", type: b.action === "ESCALATE" ? "review.escalated" : "review.decided", params: { ref, kind: REVIEW_KINDS[r.kind as keyof typeof REVIEW_KINDS]?.toLowerCase(), decision: action.toLowerCase().replace("_", " "), reason: b.comment }, link: b.action === "ESCALATE" ? "/approvals" : link, tenantId: r.tenantId });
    return { ok: true };
  }
  /** Sends a quotation decision one level up, to a Super Admin. */
  @RequireFeature("approvals", "edit")
  @WriteRule("open")
  @Post("bids/:id/escalate")
  async escalate(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ comment: z.string().trim().min(3, "Say why this needs a higher decision").max(5000) }), body);
    const bid = await this.bid(u, id);
    if (u.level === "super") throw new BadRequestException("You are the highest level; decide it here");
    await this.prisma.$transaction(async (tx) => {
      const n = await tx.approval.updateMany({ where: { bidId: id, status: "PENDING", level: "ADMIN" }, data: { level: "SUPER", reason: `Escalated by ${u.name}` } });
      if (!n.count) throw new ConflictException("There is no quotation decision to escalate");
      await approvalEvent(tx, { tenantId: bid.tenantId, bidId: id, rfqId: bid.rfqId, kind: "QUOTATION", action: "ESCALATED", byId: u.id, comment: b.comment });
    });
    await this.audit.log(u, "bid.escalated", { entityType: "bid", entityId: id, rfqId: bid.rfqId, details: { comment: b.comment } });
    await this.notify.send(await this.notify.superAdmins(bid.tenantId), { category: "approval", type: "review.escalated", params: { ref: bid.ref, kind: "quotation" }, link: `/bids/${id}`, tenantId: bid.tenantId });
    return { ok: true };
  }
  @RequireFeature("approvals", "view")
  @WriteRule("open")
  @Post("bids/:id/approval-comment")
  async approvalComment(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ comment: z.string().trim().min(1, "Write a comment").max(5000) }), body);
    const bid = await this.bid(u, id);
    await this.prisma.$transaction((tx) => approvalEvent(tx, { tenantId: bid.tenantId, bidId: id, rfqId: bid.rfqId, kind: "QUOTATION", action: "COMMENTED", byId: u.id, comment: b.comment }));
    await this.notify.send([bid.ownerId].filter((x) => x !== u.id), { category: "approval", type: "review.comment", params: { ref: bid.ref, from: u.name }, link: `/bids/${id}`, tenantId: bid.tenantId });
    return { ok: true };
  }

  @RequireFeature("approvals", "view")
  @Get("approval-center")
  async center(@CurrentUser() u: AuthUser) {
    const [quotes, reviews, unassigned, history] = await Promise.all([
      this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { status: "approval_pending", archivedAt: null }), select: { id: true, ref: true, title: true, rfqId: true, currency: true, quotedValue: true, dueAt: true, ownerId: true, client: { select: { name: true } }, costSheet: { select: { totalCost: true } }, pricingResult: true, approvals: { where: { status: "PENDING" }, orderBy: { createdAt: "desc" }, take: 1 } }, take: 300 }),
      this.prisma.reviewRequest.findMany({ where: { AND: [await this.reviewScope(u), { status: "PENDING" }] }, orderBy: { createdAt: "asc" }, take: 300 }),
      this.prisma.rfq.findMany({ where: { AND: [await rfqWhere(this.prisma, u, { archivedAt: null }), { assigneeId: null, stage: { in: ["RECEIVED", "REGISTERED", "INITIAL_REVIEW", "UNASSIGNED"] } }] }, select: { id: true, ref: true, title: true, priority: true, dueAt: true, receivedAt: true, projectCategory: true, client: { select: { name: true } }, clientCompany: true }, orderBy: [{ dueAt: { sort: "asc", nulls: "last" } }], take: 100 }),
      this.prisma.approvalEvent.findMany({ where: u.level === "super" ? { tenantId: u.tenantId as string } : { tenantId: u.tenantId as string, OR: [{ bidId: { in: (await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u), select: { id: true } })).map((x) => x.id) } }, { rfqId: { in: (await this.prisma.rfq.findMany({ where: await rfqWhere(this.prisma, u), select: { id: true } })).map((x) => x.id) } }] }, orderBy: { at: "desc" }, take: 100 }),
    ]);
    const rf = new Map((await this.prisma.rfq.findMany({ where: { id: { in: [...reviews.map((r) => r.rfqId), ...history.map((h) => h.rfqId)].filter(Boolean) as string[] } }, select: { id: true, ref: true, title: true } })).map((x) => [x.id, x]));
    const bd = new Map((await this.prisma.bid.findMany({ where: { id: { in: [...reviews.map((r) => r.bidId), ...history.map((h) => h.bidId)].filter(Boolean) as string[] } }, select: { id: true, ref: true, title: true } })).map((x) => [x.id, x]));
    const names = await this.names([...quotes.flatMap((q) => [q.ownerId, q.approvals[0]?.requestedById]), ...reviews.map((r) => r.requestedById), ...history.map((h) => h.byId)]);
    const sell = can(u, "view_selling"), margin = can(u, "view_margins");
    return {
      quotations: quotes.map((q) => { const a = q.approvals[0]; const r = q.pricingResult as unknown as QuoteResult; const net = this.quotedNet(q); const cost = q.costSheet?.totalCost; return {
        id: q.id, ref: q.ref, title: q.title, rfqId: q.rfqId, client: q.client.name, currency: q.currency, value: sell ? q.quotedValue?.toString() ?? null : null, dueAt: q.dueAt, owner: names.get(q.ownerId) ?? null, requestedBy: a ? names.get(a.requestedById) ?? null : null, requestedAt: a?.createdAt ?? null, level: a?.level ?? "MANAGER", reason: a?.reason ?? null, note: a?.comment ?? null, own: a?.requestedById === u.id,
        margin: margin ? (cost && net && Number(net) ? new Decimal(net).minus(cost.toString()).div(net).mul(100).toDecimalPlaces(1).toString() : r?.internal?.grossMarginPercent ?? null) : null,
        exceptions: (r?.warnings ?? []).filter((w) => w.requiresApproval && (margin || !["LOW_MARGIN", "BELOW_COST", "MISSING_COST"].includes(w.code))).map((w) => w.message),
      }; }),
      reviews: reviews.map((r) => ({ id: r.id, kind: r.kind, kindLabel: REVIEW_KINDS[r.kind as keyof typeof REVIEW_KINDS], summary: r.summary, level: r.level, requestedBy: names.get(r.requestedById) ?? null, own: r.requestedById === u.id, createdAt: r.createdAt, rfq: r.rfqId ? rf.get(r.rfqId) ?? null : null, bid: r.bidId ? bd.get(r.bidId) ?? null : null })),
      assignments: unassigned.map((r) => ({ id: r.id, ref: r.ref, title: r.title, priority: r.priority, dueAt: r.dueAt, receivedAt: r.receivedAt, projectCategory: r.projectCategory, client: r.client?.name ?? r.clientCompany })),
      history: history.map((h) => ({ id: h.id, kind: h.kind === "QUOTATION" ? "Client quotation" : REVIEW_KINDS[h.kind as keyof typeof REVIEW_KINDS] ?? h.kind, action: h.action, comment: h.comment, at: h.at, by: h.byId ? names.get(h.byId) ?? null : "Approval policy", rfq: h.rfqId ? rf.get(h.rfqId) ?? null : null, bid: h.bidId ? bd.get(h.bidId) ?? null : null })),
      rights: { decide: can(u, "approvals", "full"), edit: can(u, "approvals", "edit"), assign: can(u, "rfq_assignment", "edit"), level: u.level },
    };
  }

  // ---------------------------------------------------------------- Follow-ups
  private fuSchema = z.object({
    rfqId: z.string().uuid().nullable().optional(), bidId: z.string().uuid().nullable().optional(), type: z.enum(Object.keys(FOLLOWUP_TASK_TYPES) as [keyof typeof FOLLOWUP_TASK_TYPES]), contactName: t(120), contactEmail: z.string().trim().toLowerCase().email("Enter a valid e-mail").nullable().optional().or(z.literal("").transform(() => null)),
    alongside: z.boolean().default(false), dueAt: z.coerce.date(), previous: t(5000), nextAction: z.string().trim().min(2, "Say what to do next").max(1000), remarks: t(5000), assigneeId: z.string().uuid().optional(),
  });
  @RequireFeature("follow_up_tasks", "view")
  @Get("follow-ups")
  async followUps(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    const { rfqId, bidId, ...rest } = query;
    const f = parseFilters(rest);
    const base = await this.q.followUps(u, f, f.metric);
    const where: Prisma.FollowUpTaskWhereInput = { AND: [base, rfqId ? { rfqId } : {}, bidId ? { bidId } : {}] };
    const [total, rows] = await Promise.all([this.prisma.followUpTask.count({ where }), this.prisma.followUpTask.findMany({ where, include: { rfq: { select: { id: true, ref: true, title: true, client: { select: { name: true } }, clientCompany: true } } }, orderBy: [{ completedAt: { sort: "desc", nulls: "first" } }, { dueAt: "asc" }, { id: "asc" }], skip: (f.page - 1) * f.pageSize, take: f.pageSize })]);
    const bids = new Map((await this.prisma.bid.findMany({ where: { id: { in: rows.map((r) => r.bidId).filter(Boolean) as string[] } }, select: { id: true, ref: true, title: true, client: { select: { name: true } } } })).map((b) => [b.id, b]));
    const names = await this.names(rows.flatMap((r) => [r.assigneeId, r.createdById]));
    return { total, page: f.page, pageSize: f.pageSize, types: FOLLOWUP_TASK_TYPES, items: rows.map((r) => ({ ...r, state: followUpState(r), typeLabel: FOLLOWUP_TASK_TYPES[r.type as keyof typeof FOLLOWUP_TASK_TYPES], assignee: names.get(r.assigneeId) ?? null, createdBy: names.get(r.createdById) ?? null, client: r.rfq?.client?.name ?? r.rfq?.clientCompany ?? (r.bidId ? bids.get(r.bidId)?.client.name : null) ?? null, bid: r.bidId ? bids.get(r.bidId) ?? null : null, canChange: r.assigneeId === u.id || r.createdById === u.id || u.level !== "member" })) };
  }
  @RequireFeature("follow_up_tasks", "edit")
  @Post("follow-ups")
  async addFollowUp(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(this.fuSchema, body);
    const bid = b.bidId ? await this.bid(u, b.bidId) : null;
    const rfqId = bid?.rfqId ?? b.rfqId ?? null;
    if (!bid && !rfqId) throw new BadRequestException({ message: "Choose the bid this follow-up belongs to", fields: [{ path: "rfqId", message: "Required" }] });
    const rfq = rfqId ? await this.rfqs.load(u, rfqId) : null;
    await this.own.assert(u, { rfqId, bidId: bid?.id ?? null, ownerId: bid?.ownerId ?? rfq?.assigneeId ?? null }, "team");
    const assigneeId = b.assigneeId ?? rfq?.assigneeId ?? bid?.ownerId ?? u.id;
    await this.fuAssignee(u, assigneeId, rfqId, bid?.ownerId ?? rfq?.assigneeId ?? null);
    const { alongside, ...task } = b;
    const running = !alongside ? await this.prisma.followUpTask.findFirst({ where: { tenantId: u.tenantId as string, ...(bid ? { bidId: bid.id } : { rfqId }), sequenceId: { not: null }, clientId: { not: null }, status: { in: ["PENDING", "RESCHEDULED", "PAUSED"] } } }) : null;
    // Two reminders for the same client and bid would mean two e-mails: the planned one can move instead.
    if (running) throw new ConflictException({ message: `A follow-up for this bid is already planned for ${running.dueAt.toISOString().slice(0, 10)}. Change its date, or plan this one in addition.`, planned: { id: running.id, dueAt: running.dueAt } });
    const r = await this.prisma.followUpTask.create({ data: { ...task, clientId: bid?.client.id ?? rfq?.clientId ?? null, rfqId, bidId: bid?.id ?? null, assigneeId, tenantId: u.tenantId as string, createdById: u.id } });
    await this.audit.log(u, "followup.task_created", { entityType: "FollowUpTask", entityId: r.id, rfqId, after: { type: b.type, dueAt: b.dueAt, nextAction: b.nextAction, assigneeId } });
    if (assigneeId !== u.id) await this.notify.send([assigneeId], { category: "deadline", type: "followup.assigned", params: { ref: rfq?.ref ?? bid?.ref, action: b.nextAction, from: u.name }, link: "/follow-up-tasks", tenantId: u.tenantId });
    return r;
  }
  private async fuAssignee(u: AuthUser, id: string, rfqId: string | null, ownerId: string | null) {
    if (id === u.id || id === ownerId) return;
    if (u.level === "member") {
      if (rfqId && (await this.prisma.rfqAssignment.findFirst({ where: { rfqId, userId: id, endedAt: null } }))) return;
      throw new ForbiddenException("You can plan follow-ups for yourself and the team of this bid");
    }
    await this.rfqs.target(u, id);
  }
  @RequireFeature("follow_up_tasks", "edit")
  @Patch("follow-ups/:id")
  async changeFollowUp(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ action: z.enum(["complete", "reschedule", "cancel", "reopen", "edit"]), outcome: t(5000), dueAt: z.coerce.date().optional(), nextAction: z.string().trim().min(2).max(1000).optional(), remarks: t(5000), assigneeId: z.string().uuid().optional(), contactName: t(120) }), body);
    const r = await this.prisma.followUpTask.findFirst({ where: { AND: [{ id }, await this.q.followUps(u, parseFilters({}))] } });
    if (!r) throw new NotFoundException("Follow-up not found");
    if (u.level === "member" && r.assigneeId !== u.id && r.createdById !== u.id) throw new ForbiddenException("This follow-up belongs to someone else");
    // Follow-ups of an automatic plan change in one place, together with their plan.
    if (r.sequenceId && b.action !== "edit") {
      if (b.action === "reopen") throw new ConflictException("An automatic follow-up cannot be opened again. Plan a new one.");
      if (b.assigneeId && b.assigneeId !== r.assigneeId) throw new BadRequestException("Hand this follow-up over in the Follow-Up Center");
      await this.followUpCenter.act(u, id, { action: b.action, dueAt: b.dueAt, note: b.outcome ?? b.remarks ?? undefined });
      return this.prisma.followUpTask.findUniqueOrThrow({ where: { id } });
    }
    const open = ["PENDING", "RESCHEDULED"].includes(r.status);
    if (b.action === "reopen" ? open : !open) throw new ConflictException(open ? "This follow-up is still open" : `This follow-up is already ${r.status.toLowerCase()}`);
    if (b.action === "reschedule" && (!b.dueAt || b.dueAt < new Date())) throw new BadRequestException({ message: "Choose a new time in the future", fields: [{ path: "dueAt", message: "In the future" }] });
    if (b.assigneeId) await this.fuAssignee(u, b.assigneeId, r.rfqId, null);
    const data: Prisma.FollowUpTaskUpdateInput = b.action === "complete" ? { status: "COMPLETED", completedAt: new Date(), outcome: b.outcome } : b.action === "cancel" ? { status: "CANCELLED", completedAt: new Date(), outcome: b.outcome } : b.action === "reschedule" ? { status: "RESCHEDULED", dueAt: b.dueAt, remarks: b.remarks ?? undefined } : b.action === "reopen" ? { status: "PENDING", completedAt: null } : { dueAt: b.dueAt, nextAction: b.nextAction, remarks: b.remarks, contactName: b.contactName, ...(b.assigneeId ? { assigneeId: b.assigneeId } : {}) };
    const saved = await this.prisma.followUpTask.update({ where: { id }, data });
    await this.audit.log(u, `followup.task_${b.action}`, { entityType: "FollowUpTask", entityId: id, rfqId: r.rfqId, before: { status: r.status, dueAt: r.dueAt, assigneeId: r.assigneeId }, after: { status: saved.status, dueAt: saved.dueAt, assigneeId: saved.assigneeId, outcome: saved.outcome } });
    if (b.assigneeId && b.assigneeId !== u.id && b.assigneeId !== r.assigneeId) await this.notify.send([b.assigneeId], { category: "deadline", type: "followup.assigned", params: { ref: "", action: saved.nextAction, from: u.name }, link: "/follow-up-tasks", tenantId: u.tenantId });
    return saved;
  }

  // ---------------------------------------------------------------- Vendor rate history
  @RequireFeature("vendor_rate_history", "view")
  @Get("vendor-rates")
  async vendorRates(@CurrentUser() u: AuthUser, @Query("country") country?: string, @Query("vendor") vendor?: string, @Query("compare") compare?: string) {
    const tenantId = u.tenantId as string;
    const own = await this.prisma.rfqVendor.findMany({ where: { tenantId, archivedAt: null, cpi: { not: null }, ...(country ? { country: country.toUpperCase() } : {}), ...(vendor ? { company: { contains: vendor, mode: "insensitive" } } : {}) }, select: { company: true, country: true, cpi: true, currency: true, targetSample: true, respondedAt: true, createdAt: true, status: true, rfqId: true }, orderBy: { createdAt: "desc" }, take: 3000 });
    const quotes = await this.prisma.vendorQuote.findMany({ where: { tenantId }, select: { currency: true, lines: true, createdAt: true, invite: { select: { vendorId: true, vendorRfqId: true } } }, orderBy: { createdAt: "desc" }, take: 2000 });
    const vn = new Map((await this.prisma.company.findMany({ where: { id: { in: [...new Set(quotes.map((q) => q.invite.vendorId))] } }, select: { id: true, name: true } })).map((v) => [v.id, v.name]));
    const fx = await this.fx.table(tenantId);
    const base = (cpi: string, c: string) => (c === fx.base ? Number(cpi) : fx.rates[c] ? new Decimal(cpi).mul(fx.rates[c].rate).toDecimalPlaces(4).toNumber() : null);
    const visible = new Map((await this.prisma.rfq.findMany({ where: await rfqWhere(this.prisma, u, { id: { in: [...new Set(own.map((o) => o.rfqId))] } }), select: { id: true, ref: true } })).map((r) => [r.id, r.ref]));
    const rows = [
      ...own.map((o) => ({ vendor: o.company, country: o.country, cpi: o.cpi!.toString(), currency: o.currency, sample: o.targetSample, at: o.respondedAt ?? o.createdAt, selected: o.status === "SELECTED", source: "RFQ", ref: visible.get(o.rfqId) ?? null, rfqId: visible.has(o.rfqId) ? o.rfqId : null })),
      ...quotes.flatMap((q) => (q.lines as { country?: string; cpi?: string | number | null }[]).filter((l) => l.cpi && l.country && (!country || l.country === country.toUpperCase())).map((l) => ({ vendor: vn.get(q.invite.vendorId) ?? "Vendor", country: l.country as string, cpi: String(l.cpi), currency: q.currency, sample: null, at: q.createdAt, selected: false, source: "Vendor request", ref: null, rfqId: null })).filter((r) => !vendor || r.vendor.toLowerCase().includes(vendor.toLowerCase()))),
    ].map((r) => ({ ...r, cpiBase: base(r.cpi, r.currency) })).sort((a, b) => +b.at - +a.at);
    const groups = new Map<string, typeof rows>();
    for (const r of rows) if (r.cpiBase !== null) { const k = `${r.vendor}|${r.country ?? ""}`; groups.set(k, [...(groups.get(k) ?? []), r]); }
    const countryAvg = new Map<string, number[]>();
    for (const r of rows) if (r.cpiBase !== null) countryAvg.set(r.country ?? "", [...(countryAvg.get(r.country ?? "") ?? []), r.cpiBase]);
    const avg = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
    // Compares a new price with what was paid or quoted before in the same country.
    let comparison = null;
    const m = /^(\d+(?:\.\d+)?)\s*([A-Za-z]{3})$/.exec(compare ?? "");
    if (m && country) { const now = base(m[1], m[2].toUpperCase()); const past = countryAvg.get(country.toUpperCase()) ?? []; comparison = now === null ? { missingRate: m[2].toUpperCase() } : past.length ? { cpi: now, average: Math.round(avg(past) * 100) / 100, lowest: Math.min(...past), highest: Math.max(...past), quotes: past.length, differencePercent: Math.round(((now - avg(past)) / avg(past)) * 1000) / 10 } : { cpi: now, quotes: 0 }; }
    return {
      base: fx.base, total: rows.length, comparison, missingRates: [...new Set(rows.filter((r) => r.cpiBase === null).map((r) => r.currency))],
      summary: [...groups.entries()].map(([k, g]) => { const [v, c] = k.split("|"); const a = avg(g.map((x) => x.cpiBase as number)); const last = g[0].cpiBase as number, first = g[g.length - 1].cpiBase as number; return { vendor: v, country: c || null, quotes: g.length, latest: last, average: Math.round(a * 100) / 100, lowest: Math.min(...g.map((x) => x.cpiBase as number)), highest: Math.max(...g.map((x) => x.cpiBase as number)), changePercent: g.length > 1 && first ? Math.round(((last - first) / first) * 1000) / 10 : null, vsCountryPercent: Math.round(((last - avg(countryAvg.get(c)!)) / avg(countryAvg.get(c)!)) * 1000) / 10, lastAt: g[0].at, points: g.slice(0, 24).reverse().map((x) => ({ at: x.at, cpi: x.cpiBase })) }; }).sort((a, b) => b.quotes - a.quotes || a.vendor.localeCompare(b.vendor)).slice(0, 300),
      rows: rows.slice(0, 300),
    };
  }
}
