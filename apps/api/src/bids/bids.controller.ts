import { ConversationsService } from "../followups/conversations";
import { assertProcessGates } from "../process/load";
import { applyTat, customTat } from "../dashboards/clock";
import { BadRequestException, Body, ConflictException, ForbiddenException, Controller, Get, NotFoundException, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { formatPeople, isPassed, type LineInput, industryList, formatForValues, formatOf, formatQuantity, specParts, type SpecPart, amountInWords, allocateSample, applyMaster, approvalRoute, toBase, BID_CATEGORIES, BID_STATUSES, BidStatus, calculateQuote, canTransition, clientFacingQuote, CountrySpec, countryByCode, LOCKED_PRICING, QuoteInput, QuoteResult, redactQuote, undoChanges, ExtractionResult, checkOutcome, awardSummary, type Outcome, type AwardLine, mailFacts, mailTable, withFeasibility, RESEARCH, type BidChoice, type BidScope } from "@sampbidx/core";
import { Prisma, type Bid, type Rfq } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { markOpened, recordCosting } from "../work/record";
import { AuditService } from "../common/audit.service";
import { NotifyService } from "../notifications/notify.service";
import { WorkflowService } from "../workflows/workflows";
import { IntegrationsService } from "../integrations/integrations.service";
import { SmtpService } from "../smtp/smtp.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { notBackdated, parse, z } from "../common/zod";
import { nextRef } from "../common/counters";
import { bidWhere, rfqWhere, workspaceScope } from "../common/scope";
import { approvalEvent, assignOwner, recordBidStatus, saveQuoteVersion, snapshotHash } from "../ops/flow";
import { opsSettings } from "../ops/settings";
import { OwnershipService, WriteRule } from "../ops/ownership.guard";
import { RECIPIENTS, RecipientsService } from "./recipients";
import { FxService } from "../fx/fx";
import { FilesService } from "../files/files.service";
import { ownerForNew } from "../performance/credit";
import { RFQ_FIELDS, RfqService, type RfqInput } from "../ops/rfq.service";
import { BID_CHOICE, CatalogueService } from "../catalogue/catalogue.service";
import { BidPricingService } from "./bid-pricing.service";
import { invalidateApproval } from "./approval";
import { TermsEngine, type FrozenTerms } from "../terms/engine.service";
import { basisOf } from "../costing/costing.service";

/** What the client asked for, as entered on the bid form. */
const REQUEST = RFQ_FIELDS.omit({ title: true, clientId: true, countries: true, industry: true, currency: true, dueAt: true });

const money = z.union([z.string(), z.number()]).transform(String).refine((v) => /^-?\d{1,12}(\.\d{1,6})?$/.test(v), "Enter a number");
const lineSchema = z.object({
  id: z.string().max(60).optional(),
  label: z.string().trim().min(1).max(200),
  component: z.enum(["quantitative", "qualitative", "other"]).optional(), group: z.string().regex(/^g\d{1,3}$/).optional(),
  country: z.string().length(2).toUpperCase().optional(),
  quantity: money,
  unitCost: money.nullable().optional(),
  method: z.enum(["markup", "margin", "fixed_profit", "manual"]),
  value: money,
  estimated: z.boolean().optional(),
  rateSource: z.string().max(200).optional(),
  fromCard: z.boolean().optional(), costFromCard: z.boolean().optional(), cardFeasibility: z.string().max(40).optional(), ownPrice: money.optional(),
});
const pricingSchema = z.object({
  lines: z.array(lineSchema).min(1, "Add at least one line").max(2000),
  discounts: z.array(z.object({ label: z.string().trim().min(1).max(100), type: z.enum(["percent", "fixed"]), value: money, component: z.enum(["quantitative", "qualitative", "other"]).optional() })).max(20).default([]),
  minimumCharge: money.nullable().optional(), minimumPer: z.enum(["project", "country"]).optional(), countryMinimums: z.record(z.string().length(2), money).optional(),
  charges: z.array(z.object({ label: z.string().trim().min(1).max(100), amount: money, taxable: z.boolean().optional() })).max(20).default([]),
  taxes: z.array(z.object({ label: z.string().trim().min(1).max(60), rate: money })).max(5).default([]),
  advance: z.object({ type: z.enum(["percent", "fixed"]), value: money }).nullable().optional(),
});
/** Prices entered on the country list, in the currency of the bid. Null goes back to the rate card. */
const ownPrices = z.record(z.string().regex(/^[A-Z]{2}(:g\d{1,3})?$/), z.string().regex(/^\d+(\.\d+)?$/, "Enter a price as a number").nullable()).default({});
/** The industries of a bid with those of its target groups added, so that lists and filters find it under each one. */
const withIndustries = (own: string | null | undefined, specs: { country: string; values: Record<string, unknown> }[]) => industryList([...industryList(own), ...specs.flatMap((s) => specParts(s.country, s.values, "quantitative").flatMap((p) => industryList(p.values.industry)))].join(", ")).join(", ").slice(0, 400);
const countrySpecSchema = z.object({ country: z.string().length(2).toUpperCase(), values: z.record(z.string(), z.unknown()).default({}), overridden: z.array(z.string()).default([]), locked: z.boolean().default(false) });

@Controller("bids")
export class BidsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private integrations: IntegrationsService, private smtp: SmtpService, private workflows: WorkflowService, private fx: FxService, private own: OwnershipService, private rfqs: RfqService, private files: FilesService, private cardPrices: BidPricingService, private recipients: RecipientsService, private chains: ConversationsService, private cat: CatalogueService, private terms: TermsEngine) {}

  private vis(u: AuthUser) {
    return { viewPurchaseCosts: can(u, "view_costs"), viewMargins: can(u, "view_margins"), viewSelling: can(u, "view_selling") };
  }

  private mayPrice(u: AuthUser, prices: object) {
    if (Object.keys(prices).length && !can(u, "view_selling")) throw new ForbiddenException("Your workspace cannot work with prices");
  }

  /** Never send internal values to someone who may not see them. */
  private present(u: AuthUser, result: QuoteResult | null) {
    if (!result) return null;
    const v = this.vis(u);
    if (!v.viewSelling) return { hidden: true, message: "Your workspace cannot see prices" };
    return redactQuote(result, v);
  }

  private presentInput(u: AuthUser, input: QuoteInput | null) {
    if (!input) return null;
    if (can(u, "view_costs")) return input;
    return { ...input, lines: input.lines.map((l) => ({ ...l, unitCost: l.unitCost === null || l.unitCost === undefined ? null : "hidden" })) };
  }

  private async load(u: AuthUser, id: string) {
    const b = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), include: { countries: { orderBy: { country: "asc" } }, client: { include: { contacts: true } } } });
    if (!b) throw new NotFoundException("Bid not found");
    return b;
  }

  @RequireFeature("bids", "view")
  @Get()
  async list(@CurrentUser() u: AuthUser, @Query("status") status?: string, @Query("category") category?: string, @Query("q") q?: string, @Query("clientId") clientId?: string, @Query("mine") mine?: string) {
    const where = await bidWhere(this.prisma, u, {
      archivedAt: null,
      ...(status ? { status: { in: status.split(",") } } : {}),
      ...(category ? { category } : {}),
      ...(clientId ? { clientId } : {}),
      ...(mine === "true" ? { ownerId: u.id } : {}),
      ...(q ? { AND: [{ OR: [{ title: { contains: q, mode: "insensitive" } }, { ref: { contains: q, mode: "insensitive" } }] }] } : {}),
    });
    const rows = await this.prisma.bid.findMany({ where, select: { id: true, ref: true, title: true, status: true, category: true, industryKey: true, scope: true, currency: true, quotedValue: true, awardedValue: true, dueAt: true, validUntil: true, updatedAt: true, ownerId: true, revision: true, client: { select: { id: true, name: true, logoUrl: true } }, _count: { select: { countries: true } } }, orderBy: { updatedAt: "desc" }, take: 500 });
    const seeSelling = can(u, "view_selling");
    const owners = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.ownerId))] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return rows.map((b) => ({
      id: b.id, ref: b.ref, title: b.title, status: b.status, category: b.category, industryKey: b.industryKey, bidIndustry: (b.scope as unknown as BidScope | null)?.industry.name ?? null, currency: b.currency, client: b.client, countryCount: b._count.countries,
      quotedValue: seeSelling ? b.quotedValue?.toString() ?? null : null, awardedValue: seeSelling ? b.awardedValue?.toString() ?? null : null,
      dueAt: b.dueAt, validUntil: b.validUntil, updatedAt: b.updatedAt, owner: owners.get(b.ownerId) ?? null, revision: b.revision,
    }));
  }

  @RequireFeature("bids", "view")
  @Get(":id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const b = await this.load(u, id);
    if (b.rfqId) await markOpened(this.prisma, this.audit, u, b.rfqId);
    const [history, approvals] = await Promise.all([
      this.prisma.bidStatusHistory.findMany({ where: { bidId: id }, orderBy: { at: "desc" } }),
      this.prisma.approval.findMany({ where: { bidId: id }, orderBy: { createdAt: "desc" } }),
    ]);
    const people = new Map((await this.prisma.user.findMany({ where: { tenantId: u.tenantId as string, id: { in: [b.ownerId, ...history.map((h) => h.byId), ...approvals.flatMap((a) => [a.requestedById, a.decidedById ?? ""])] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return {
      ...b,
      quotedValue: can(u, "view_selling") ? b.quotedValue?.toString() ?? null : null,
      awardedValue: can(u, "view_selling") ? b.awardedValue?.toString() ?? null : null,
      awardLines: can(u, "view_selling") ? b.awardLines : ((b.awardLines as AwardLine[] | null) ?? null)?.map((l) => ({ ...l, quotedValue: null, awardedValue: null })) ?? null,
      owner: people.get(b.ownerId),
      pricingInput: this.presentInput(u, b.pricingInput as QuoteInput | null),
      pricingResult: this.present(u, b.pricingResult as QuoteResult | null),
      approvedSnapshot: b.approvedSnapshot ? { ...(b.approvedSnapshot as object), result: this.present(u, (b.approvedSnapshot as unknown as { result: QuoteResult }).result) } : null,
      history: history.map((h) => ({ ...h, by: people.get(h.byId) })),
      approvals: approvals.map((a) => ({ ...a, requestedBy: people.get(a.requestedById), decidedBy: a.decidedById ? people.get(a.decidedById) : null })),
      pricingLocked: LOCKED_PRICING.includes(b.status as BidStatus),
      approvesOwn: await this.approvesOwn(u),
      canChange: await this.own.mayWrite(u, { rfqId: b.rfqId, ownerId: b.ownerId }),
      categoryLabel: BID_CATEGORIES[b.category as keyof typeof BID_CATEGORIES],
    };
  }

  /** Client-facing quotation table: the same snapshot the email and PDF will use. */
  @RequireFeature("view_selling", "view")
  @Get(":id/quotation")
  async quotation(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const b = await this.load(u, id);
    const snap = b.approvedSnapshot as { result: QuoteResult; approvedAt: string; hash: string } | null;
    const result = (snap?.result ?? b.pricingResult) as QuoteResult | null;
    if (!result) throw new BadRequestException("This bid has no pricing yet");
    return { ref: b.ref, title: b.title, client: { name: b.client.name, logoUrl: b.client.logoUrl }, approved: !!snap, approvedAt: snap?.approvedAt ?? null, hash: snap?.hash ?? null, validUntil: b.validUntil, quote: clientFacingQuote(result) };
  }

  @RequireFeature("bids", "edit")
  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({
      title: z.string().trim().min(3, "Give the bid a title").max(200),
      clientId: z.string().uuid("Choose a client"),
      category: z.enum(Object.keys(BID_CATEGORIES) as [keyof typeof BID_CATEGORIES]),
      industry: z.string().trim().max(400).optional(),
      rfqId: z.string().uuid().optional(),
      currency: z.string().length(3).toUpperCase().optional(),
      countries: z.array(z.string().length(2).toUpperCase()).max(250).default([]),
      masterSpec: z.record(z.string(), z.unknown()).default({}),
      dueAt: z.coerce.date().optional(),
      validUntil: z.coerce.date().optional(),
      confirmSecondBid: z.boolean().default(false),
      confirmDuplicate: z.boolean().default(false),
      request: REQUEST.optional(),
      specs: z.array(countrySpecSchema).max(250).optional(), prices: ownPrices,
      draftId: z.string().uuid().optional(),
      /** Industry, products, services and their fields from the catalogue. Without it the bid is a research bid */
      choice: BID_CHOICE.optional(),
      /** Who the e-mails of this bid go to. Without it the client's directory is suggested */
      recipients: RECIPIENTS.optional(),
      /** Another TAT than the rule gives */
      tatMinutes: z.number().int().min(5).max(525_600).optional(),
    }), body);
    this.mayPrice(u, b.prices);
    if (b.tatMinutes && !can(u, "tat", "edit")) throw new ForbiddenException("You cannot choose the TAT of a bid");
    if (!b.rfqId) { notBackdated(b.dueAt, "The submission deadline"); notBackdated(b.request?.receivedAt, "The received date"); }
    if (b.specs) { b.countries = b.specs.map((s) => s.country); b.industry = withIndustries(b.industry, b.specs) || undefined; }
    const chosen = await this.cat.choose(u, b.choice as BidChoice | undefined); await this.cat.rows(u.tenantId as string, { ...chosen, category: b.category, scope: b.choice ? chosen.scope : null }, b.specs ?? (b.masterSpec.methodology || b.masterSpec.svc ? [{ country: "", values: b.masterSpec }] : []));
    // Files of a field are kept with the request, where everybody who may open the bid finds them.
    const fieldFiles = Object.values(b.choice?.fields ?? {}).flatMap((v) => (Array.isArray(v) ? v.flatMap((x) => (x && typeof x === "object" && typeof (x as { id?: unknown }).id === "string" ? [(x as { id: string }).id] : [])) : []));
    if (fieldFiles.length) b.request = { ...(b.request ?? parse(REQUEST, {})), attachmentIds: [...new Set([...(b.request?.attachmentIds ?? []), ...fieldFiles])] };
    const own = new Map((b.specs ?? []).map((s) => [s.country, s]));
    const tenantId = u.tenantId as string;
    const client = await this.prisma.company.findFirst({ where: { id: b.clientId, tenantId, type: { not: "VENDOR" }, archivedAt: null } });
    if (!client) throw new BadRequestException("Client not found");
    const recipients = b.recipients ? await this.recipients.check(u, client.id, b.recipients) : null;
    let countries = [...new Set(b.countries)];
    let master = { ...b.masterSpec };
    let workspaceId = u.workspaceId;
    let rfq: Rfq | null = null;
    if (b.rfqId) {
      rfq = await this.prisma.rfq.findFirst({ where: await rfqWhere(this.prisma, u, { id: b.rfqId }) });
      if (!rfq) throw new BadRequestException("Bid not found");
      await this.own.assert(u, { rfqId: rfq.id, bidId: null, ownerId: rfq.assigneeId });
      if (["CANCELLED", "NO_BID"].includes(rfq.stage)) throw new ConflictException(`${rfq.ref} is closed. Reopen it before preparing a bid.`);
      if (rfq.countries.length && !countries.length) countries = rfq.countries;
      const spec = rfq.spec as Record<string, unknown>;
      for (const k of ["sampleSize", "loi", "ir", "audience", "methodology", "languages"]) if (spec[k] !== undefined && spec[k] !== null && spec[k] !== "" && master[k] === undefined) master[k] = spec[k];
      workspaceId = rfq.workspaceId ?? workspaceId;
      const ex = rfq.extracted as Partial<ExtractionResult>;
      // Only verified extraction values are carried over; missing ones stay empty.
      if (!countries.length && ex.countries) countries = ex.countries.map((c) => c.value);
      if (ex.sampleSize && master.sampleSize === undefined) master.sampleSize = ex.sampleSize.value;
      if (ex.loiMinutes && master.loi === undefined) master.loi = ex.loiMinutes.value;
      if (ex.incidenceRate && master.ir === undefined) master.ir = ex.incidenceRate.value;
      if (ex.audience && master.audience === undefined) master.audience = ex.audience.value;
      if (ex.ageRange && master.age === undefined) master.age = ex.ageRange.value;
    }
    countries = [...new Set(countries)];
    for (const c of countries) if (!countryByCode(c)) throw new BadRequestException(`Unknown country code ${c}`);
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    const validityDays = (tenant.settings as { quoteValidityDays?: number }).quoteValidityDays ?? 30;
    let bid!: Bid;
    const make = async (tx: Prisma.TransactionClient, rfq: Rfq, fresh: boolean) => {
      if (!fresh) {
        // Two people pressing "Create bid" at the same moment must not produce two quotations for one RFQ.
        await tx.$queryRaw`SELECT id FROM "Rfq" WHERE id = ${rfq.id} FOR UPDATE`;
        const other = await tx.bid.findFirst({ where: { rfqId: rfq.id, archivedAt: null, status: { notIn: ["lost", "cancelled", "no_bid"] } }, select: { id: true, ref: true } });
        if (other && !b.confirmSecondBid) throw new ConflictException({ message: `${rfq.ref} already has ${other.ref}. Open that bid, or confirm that you want a second one.`, existingBid: other });
      }
      // The request and its first bid share one number.
      const free = rfq.ref.startsWith("BID-") && !(await tx.bid.findFirst({ where: { tenantId, ref: rfq.ref }, select: { id: true } }));
      const ref = free ? rfq.ref : await nextRef(tx, tenantId, "bid", "BID");
      const created = await tx.bid.create({
        data: {
          tenantId, ref, title: b.title, clientId: client.id, category: b.category, industry: b.industry ?? rfq.industry, ...chosen, rfqId: rfq.id, currency: b.currency ?? rfq.currency ?? client.currency,
          ownerId: rfq.assigneeId ?? u.id, workspaceId, masterSpec: master as object, dueAt: b.dueAt ?? rfq.dueAt, validUntil: b.validUntil ?? new Date(Date.now() + validityDays * 86400_000),
          countries: { create: countries.map((c) => ({ country: c, values: (own.get(c)?.values ?? master) as object, overridden: own.get(c)?.overridden ?? [], locked: own.get(c)?.locked ?? false })) },
        },
      });
      await recordBidStatus(tx, { bidId: created.id, to: "draft", byId: u.id, note: fresh || rfq.ref === ref ? "Created" : `Created from ${rfq.ref}` });
      if (b.specs || Object.keys(master).length) await this.syncRequest(tx, created.id);
      await applyTat(tx, rfq.id, u.id); // the study type is known now
      if (recipients) {
        await this.recipients.store(tx, u, created.id, recipients); const main = recipients.to[0];
        if (main) await tx.rfq.update({ where: { id: rfq.id }, data: { contactEmail: main.email, contactName: main.name, contactPhone: main.phone } });
      }
      if (b.tatMinutes) await customTat(tx, rfq.id, b.tatMinutes, u.id, "Chosen on the bid form");
      bid = created;
    };
    if (rfq) {
      if (b.request) {
        const { priority, source: _s, attachmentIds, ...req } = b.request;
        const files = attachmentIds ? await this.files.ownIds(u, "rfq", attachmentIds.filter((x) => !rfq!.attachmentIds.includes(x))) : [];
        await this.rfqs.update(u, rfq.id, { ...req, title: b.title, clientId: client.id, countries, industry: b.industry ?? rfq.industry, currency: b.currency ?? rfq.currency, ...(u.level !== "member" ? { priority } : {}), ...(b.dueAt ? { dueAt: b.dueAt } : {}), reason: "Entered on the bid form" });
        if (files.length) await this.prisma.rfq.update({ where: { id: rfq.id }, data: { attachmentIds: { push: files } } });
      }
      const from = rfq;
      await this.prisma.$transaction((tx) => make(tx, from, false));
      if (!rfq.relationshipOwnerId && !b.request?.relationshipOwnerId) { const owner = await ownerForNew(this.prisma, tenantId, null, client.id); if (owner) await this.rfqs.update(u, rfq.id, { relationshipOwnerId: owner }); }
    } else {
      const input: RfqInput = { ...(b.request ?? parse(REQUEST, {})), title: b.title, clientId: client.id, countries, industry: b.industry, currency: b.currency ?? client.currency, dueAt: b.dueAt };
      rfq = await this.rfqs.create(u, input, { confirmDuplicate: b.confirmDuplicate || !b.request, quiet: true, bid: (tx, r) => make(tx, r, true) });
    }
    await this.cardPrices.refresh(tenantId, bid.id, b.prices);
    await this.audit.log(u, "bid.created", { entityType: "bid", entityId: bid.id, details: { ref: bid.ref, client: client.name, category: b.category, countries: countries.length, rfq: rfq.ref, bidIndustry: chosen.industryKey, services: chosen.serviceKeys.length } });
    if (b.draftId) await this.prisma.bidDraft.deleteMany({ where: { id: b.draftId, tenantId, userId: u.id } });
    void this.workflows.emit(bid.tenantId, "bid.created", { bidId: bid.id });
    return this.get(u, bid.id);
  }

  private assertEditable(b: { status: string }) {
    if (LOCKED_PRICING.includes(b.status as BidStatus) && b.status !== "approved") throw new ConflictException("This quotation has been sent or decided and can no longer be changed. Create a revision instead.");
  }

  @RequireFeature("bids", "edit")
  @Patch(":id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ title: z.string().trim().min(3).max(200).optional(), industry: z.string().max(400).nullable().optional(), dueAt: z.coerce.date().nullable().optional(), validUntil: z.coerce.date().nullable().optional(), masterSpec: z.record(z.string(), z.unknown()).optional(), choice: BID_CHOICE.optional() }), body);
    const bid = await this.load(u, id);
    this.assertEditable(bid);
    if (b.dueAt && +b.dueAt !== +(bid.dueAt ?? 0)) notBackdated(b.dueAt, "The submission deadline");
    const { choice, ...plain } = b; if (choice && choice.industryKey !== bid.industryKey) throw new BadRequestException("The industry of a bid cannot be changed. Create a new bid instead.");
    const chosen = choice ? await this.cat.choose(u, choice as BidChoice, bid.scope as unknown as BidScope | null) : null;
    const invalidated = await this.prisma.$transaction(async (tx) => {
      await tx.bid.update({ where: { id }, data: { ...plain, ...chosen, masterSpec: b.masterSpec as object | undefined } });
      if (chosen && bid.industryKey !== RESEARCH) { const kept = this.cat.withoutRemoved(this.toSpecs(bid.countries), chosen); await this.cat.rows(bid.tenantId, { ...bid, ...chosen }, kept, kept); await this.saveSpecs(tx, id, kept); }
      // The request carries the same title, industry and deadline, and the bid list reads them from there.
      if (bid.rfqId && (await tx.bid.count({ where: { rfqId: bid.rfqId, archivedAt: null } })) === 1) await tx.rfq.update({ where: { id: bid.rfqId }, data: { title: b.title, industry: b.industry, dueAt: b.dueAt } });
      return b.validUntil !== undefined || b.masterSpec || chosen ? invalidateApproval(tx, u, bid, "Specification or validity changed") : false;
    });
    await this.audit.log(u, "bid.updated", { entityType: "bid", entityId: id, details: { fields: Object.keys(b), approvalCancelled: invalidated } });
    if (chosen) await this.cardPrices.refresh(bid.tenantId, id);
    return this.get(u, id);
  }

  /** Hand a bid to another person in your team (they get a "bid assigned" notification). */
  @RequireFeature("rfq_assignment", "edit")
  @WriteRule("open")
  @Post(":id/assign")
  async assign(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ ownerId: z.string().uuid() }), body);
    const bid = await this.load(u, id);
    const target = await this.prisma.user.findFirst({ where: { id: b.ownerId, tenantId: u.tenantId as string, status: "ACTIVE" } });
    if (!target) throw new BadRequestException("Person not found");
    const scope = await workspaceScope(this.prisma, u);
    if (scope && target.id !== u.id && (!target.workspaceId || !scope.includes(target.workspaceId))) throw new ForbiddenException("You can only assign bids within your own team");
    await this.prisma.$transaction(async (tx) => {
      // A bid made from an RFQ moves together with its RFQ, so there is one owner for both.
      if (bid.rfqId) await assignOwner(tx, bid.rfqId, target, u.id, { reason: "Bid handed over" });
      await tx.bid.update({ where: { id }, data: { ownerId: target.id, workspaceId: target.workspaceId ?? bid.workspaceId } });
      await tx.workLock.deleteMany({ where: { key: `bid:${id}` } });
    });
    await this.audit.log(u, "bid.assigned", { entityType: "bid", entityId: id, details: { from: bid.ownerId, to: target.id } });
    if (target.id !== bid.ownerId) await this.workflows.emit(bid.tenantId, "bid.assigned", { bidId: id });
    if (target.id !== u.id) await this.notify.send([target.id], { category: "rfq_assigned", type: "bid.assigned", params: { ref: bid.ref, title: bid.title }, link: `/bids/${id}`, tenantId: bid.tenantId });
    return this.get(u, id);
  }

  // ---------------- Multi-country smart setup ----------------
  private toSpecs(rows: { country: string; values: unknown; overridden: string[]; locked: boolean }[]): CountrySpec[] {
    return rows.map((r) => ({ country: r.country, values: (r.values ?? {}) as Record<string, unknown>, overridden: r.overridden, locked: r.locked }));
  }

  private async saveSpecs(tx: Prisma.TransactionClient, bidId: string, specs: CountrySpec[]) {
    await tx.bidCountry.deleteMany({ where: { bidId, country: { notIn: specs.map((s) => s.country) } } });
    for (const s of specs) {
      await tx.bidCountry.upsert({ where: { bidId_country: { bidId, country: s.country } }, create: { bidId, country: s.country, values: s.values as object, overridden: s.overridden, locked: s.locked }, update: { values: s.values as object, overridden: s.overridden, locked: s.locked } });
    }
    await tx.rfq.updateMany({ where: { bids: { some: { id: bidId } } }, data: { countries: specs.map((s) => s.country) } });
    await this.syncRequest(tx, bidId);
  }

  /** The dashboards search and count by the request's methodology, audience, sample, IR and LOI, so these follow the countries of its bid. */
  private async syncRequest(tx: Prisma.TransactionClient, bidId: string) {
    const bid = await tx.bid.findUniqueOrThrow({ where: { id: bidId }, select: { ref: true, category: true, countries: { select: { country: true, values: true } }, rfq: { select: { id: true, ref: true, spec: true } } } });
    if (!bid.rfq || bid.rfq.ref !== bid.ref || !bid.countries.length) return; // a second bid does not speak for the request
    const parts = bid.countries.flatMap((c) => specParts(c.country, (c.values ?? {}) as Record<string, unknown>, bid.category)); const text = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());
    const list = (k: string, max: number) => [...new Set(parts.flatMap((p) => text(p.values[k]).split(/\s*,\s*/)).filter(Boolean))].join(", ").slice(0, max);
    const same = (k: string) => { const v = [...new Set(parts.map((p) => text(p.values[k])))]; return v.length === 1 && v[0] && Number.isFinite(Number(v[0])) ? Number(v[0]) : null; };
    const sampleSize = parts.reduce((a, p) => a + (isPassed(p.values.feasibility) ? 0 : formatPeople(p.values, p.part) ?? 0), 0) || null;
    await tx.rfq.update({ where: { id: bid.rfq.id }, data: { spec: { ...((bid.rfq.spec ?? {}) as object), sampleSize, loi: same("loi"), ir: same("ir"), audience: list("audience", 2000), methodology: list("methodology", 500), languages: list("languages", 300) } } });
  }

  @RequireFeature("bids", "edit")
  @Put(":id/countries")
  async putCountries(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ countries: z.array(countrySpecSchema).max(250), prices: ownPrices }), body);
    this.mayPrice(u, b.prices);
    const bid = await this.load(u, id);
    this.assertEditable(bid);
    const existing = new Map(bid.countries.map((c) => [c.country, c]));
    for (const c of b.countries) {
      if (!countryByCode(c.country)) throw new BadRequestException(`Unknown country code ${c.country}`);
      const prev = existing.get(c.country);
      // A locked country may only be unlocked; its values cannot change in the same save.
      if (prev?.locked && c.locked && JSON.stringify(prev.values) !== JSON.stringify(c.values)) throw new ConflictException(`${c.country} is locked. Unlock it before editing.`);
    }
    await this.cat.rows(bid.tenantId, bid, b.countries, this.toSpecs(bid.countries));
    const invalidated = await this.prisma.$transaction(async (tx) => {
      await this.saveSpecs(tx, id, b.countries);
      const industry = withIndustries(bid.industry, b.countries);
      if (industry !== (bid.industry ?? "")) { await tx.bid.update({ where: { id }, data: { industry } }); if (bid.rfqId && (await tx.bid.count({ where: { rfqId: bid.rfqId, archivedAt: null } })) === 1) await tx.rfq.update({ where: { id: bid.rfqId }, data: { industry } }); }
      return invalidateApproval(tx, u, bid, "Country specifications changed");
    });
    await this.audit.log(u, "bid.countries_saved", { entityType: "bid", entityId: id, details: { countries: b.countries.map((c) => c.country), pricesEntered: Object.keys(b.prices), approvalCancelled: invalidated } });
    await this.cardPrices.refresh(bid.tenantId, id, b.prices);
    return this.get(u, id);
  }

  @RequireFeature("bids", "edit")
  @Post(":id/countries/apply")
  async apply(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({
      master: z.record(z.string(), z.unknown()),
      mode: z.enum(["all", "selected", "region", "fill_empty"]),
      targets: z.array(z.string().length(2).toUpperCase()).optional(),
      fields: z.array(z.string()).optional(),
      includeCountrySpecific: z.boolean().default(false),
      overwriteOverrides: z.boolean().default(false),
    }), body);
    const bid = await this.load(u, id);
    this.assertEditable(bid);
    const result = applyMaster(b.master, this.toSpecs(bid.countries), b); await this.cat.rows(bid.tenantId, bid, result.countries, this.toSpecs(bid.countries));
    const invalidated = await this.prisma.$transaction(async (tx) => {
      await this.saveSpecs(tx, id, result.countries);
      await tx.bid.update({ where: { id }, data: { masterSpec: { ...(bid.masterSpec as object), ...b.master } as object } });
      return result.changes.length ? invalidateApproval(tx, u, bid, "Country specifications changed") : false;
    });
    await this.audit.log(u, "bid.countries_bulk_apply", { entityType: "bid", entityId: id, details: { mode: b.mode, changes: result.changes, skippedLocked: result.skippedLocked, approvalCancelled: invalidated } });
    await this.cardPrices.refresh(bid.tenantId, id);
    return { changes: result.changes.length, skippedLocked: result.skippedLocked, bid: await this.get(u, id) };
  }

  @RequireFeature("bids", "edit")
  @Post(":id/countries/undo")
  async undo(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const bid = await this.load(u, id);
    this.assertEditable(bid);
    const last = await this.prisma.auditLog.findFirst({ where: { tenantId: u.tenantId, entityType: "bid", entityId: id, action: { in: ["bid.countries_bulk_apply", "bid.countries_undo"] } }, orderBy: { at: "desc" } });
    if (!last || last.action !== "bid.countries_bulk_apply") throw new BadRequestException("There is no bulk change to undo");
    const changes = (last.details as { changes: { country: string; field: string; from: unknown; to: unknown }[] }).changes;
    const specs = undoChanges(this.toSpecs(bid.countries), changes);
    await this.prisma.$transaction((tx) => this.saveSpecs(tx, id, specs));
    await this.audit.log(u, "bid.countries_undo", { entityType: "bid", entityId: id, details: { undid: last.id.toString(), changes: changes.length } });
    await this.cardPrices.refresh(bid.tenantId, id);
    return this.get(u, id);
  }

  @RequireFeature("bids", "edit")
  @Post(":id/allocate")
  async allocate(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({
      target: z.number().int().min(0).max(10_000_000),
      mode: z.enum(["equal", "weighted"]),
      countries: z.array(z.object({ code: z.string().length(2).toUpperCase(), weight: z.number().min(0).optional(), min: z.number().int().min(0).optional(), max: z.number().int().min(0).optional(), fixed: z.number().int().min(0).optional() })).optional(),
      save: z.boolean().default(false),
    }), body);
    const bid = await this.load(u, id);
    const input = b.countries ?? bid.countries.map((c) => ({ code: c.country }));
    const result = allocateSample(b.target, input, b.mode);
    if (b.save) {
      if (!result.feasible) throw new BadRequestException({ message: "This allocation is not feasible", issues: result.issues });
      this.assertEditable(bid);
      const qtyKey = (v: unknown) => formatForValues(v as Record<string, unknown>, bid.category).qty;
      const locked = bid.countries.filter((c) => c.locked && (c.values as Record<string, unknown>)[qtyKey(c.values)] !== result.allocations[c.country]);
      if (locked.length) throw new ConflictException(`Unlock ${locked.map((c) => c.country).join(", ")} first`);
      const specs = this.toSpecs(bid.countries).map((s) => ({ ...s, values: { ...s.values, [qtyKey(s.values)]: result.allocations[s.country] ?? s.values[qtyKey(s.values)] }, overridden: [...new Set([...s.overridden, qtyKey(s.values)])] }));
      await this.prisma.$transaction(async (tx) => {
        await this.saveSpecs(tx, id, specs);
        await invalidateApproval(tx, u, bid, "Sample allocation changed");
      });
      await this.audit.log(u, "bid.sample_allocated", { entityType: "bid", entityId: id, details: { target: b.target, mode: b.mode, allocations: result.allocations } });
      await this.cardPrices.refresh(bid.tenantId, id);
    }
    return result;
  }

  // ---------------- Pricing ----------------
  @RequireFeature("bids", "edit")
  @Put(":id/pricing")
  async pricing(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    if (!can(u, "view_selling")) throw new ForbiddenException("Your workspace cannot work with prices");
    const b = parse(pricingSchema, body);
    const bid = await this.load(u, id);
    this.assertEditable(bid);
    // People who cannot see costs cannot set them either; their previous values are kept.
    const prev = new Map(((bid.pricingInput as QuoteInput | null)?.lines ?? []).map((l) => [l.id, l]));
    const lines = b.lines.map((l) => {
      if (can(u, "view_costs")) return l;
      if (l.unitCost !== undefined && l.unitCost !== null && l.unitCost !== "hidden") throw new ForbiddenException("You cannot set purchase costs");
      return { ...l, unitCost: l.id ? prev.get(l.id)?.unitCost ?? null : null };
    });
    const costing = this.keepCosting(bid.pricingInput as QuoteInput | null, lines);
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string } });
    const ts = tenant.settings as { minMarginPercent?: number; maxDiscountPercent?: number };
    // Prices that say nothing about an advance payment take the one the terms of this bid ask for.
    if (b.advance === undefined) { const percent = await this.terms.advancePercent(u.tenantId as string, id); if (percent) b.advance = { type: "percent", value: percent }; }
    const input: QuoteInput = { currency: bid.currency, ...b, lines: withFeasibility(costing.lines, bid.countries), ...costing.marks, minMarginPercent: ts.minMarginPercent ?? 15, maxDiscountPercent: ts.maxDiscountPercent ?? 20 };
    const result = calculateQuote(input);
    const invalidated = await this.prisma.$transaction(async (tx) => {
      const status = ["draft", "under_analysis", "procurement_pending"].includes(bid.status) ? "quotation_prepared" : bid.status;
      await tx.bid.update({ where: { id }, data: { pricingInput: input as object, pricingResult: result as object, quotedValue: result.grandTotal, status } });
      if (status !== bid.status) await recordBidStatus(tx, { bidId: id, from: bid.status, to: status, byId: u.id, note: "Pricing added" });
      return invalidateApproval(tx, u, bid, "Pricing changed");
    });
    await recordCosting(this.prisma, bid, u.id);
    await this.audit.log(u, "bid.pricing_saved", { entityType: "bid", entityId: id, details: { grandTotal: result.grandTotal, currency: result.currency, warnings: result.warnings.map((w) => w.code), approvalCancelled: invalidated } });
    return this.present(u, result);
  }

  /** Lines that come from the costing of the bid keep the price it gave them. Only their wording can be changed here. */
  private keepCosting(prev: QuoteInput | null, lines: LineInput[]): { lines: LineInput[]; marks: Pick<QuoteInput, "costing" | "exceptions"> } {
    const fixed = prev?.costing ? prev.lines.filter((l) => l.fromCosting) : []; if (!prev?.costing || !fixed.length) return { lines, marks: {} };
    const same = (a: unknown, b: unknown) => Number(a ?? 0) === Number(b ?? 0);
    const wrong = fixed.find((f) => { const l = lines.find((x) => x.id === f.id); return !l || l.method !== f.method || !same(l.value, f.value) || !same(l.quantity, f.quantity); });
    if (wrong) throw new ConflictException(`"${wrong.label}" comes from the costing of this bid. Change its price in the costing, then use the new price.`);
    return { lines: lines.map((l) => { const f = fixed.find((x) => x.id === l.id); return f ? { ...f, label: l.label } : l; }), marks: { costing: prev.costing, exceptions: prev.exceptions ?? [] } };
  }

  /** Applies selected vendor purchase costs to the pricing lines of matching countries (procurement selection). */
  @RequireFeature("bids", "edit")
  @Post(":id/costs")
  async applyCosts(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    if (!can(u, "view_costs") || !can(u, "view_selling")) throw new ForbiddenException("You cannot set purchase costs");
    const b = parse(z.object({ costs: z.array(z.object({ country: z.string().length(2), unitCost: z.string().regex(/^\d+(\.\d+)?$/), source: z.string().max(200), currency: z.string().length(3) })).min(1).max(200) }), body);
    const bid = await this.load(u, id);
    this.assertEditable(bid);
    if ((bid.pricingInput as QuoteInput | null)?.costing) throw new ConflictException("This bid is priced through its costing. Choose the vendor quotation there.");
    const wrong = b.costs.find((c) => c.currency !== bid.currency);
    if (wrong) throw new BadRequestException(`The vendor quoted ${wrong.country} in ${wrong.currency} but the bid is in ${bid.currency}. Convert it or ask the vendor to quote in ${bid.currency}.`);
    const prev = (bid.pricingInput as QuoteInput | null) ?? null;
    const tenant = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string } });
    const ts = tenant.settings as { minMarginPercent?: number; maxDiscountPercent?: number };
    const byCountry = new Map(b.costs.map((c) => [c.country.toUpperCase(), c]));
    const lines = [...(prev?.lines ?? [])];
    const touched = new Set<string>();
    // One vendor price per country: it fits every target group that is counted in the same unit as the request to the vendor.
    const unit = (p?: SpecPart) => (p ? formatOf(p.values, p.part).unit[0] : null);
    const sameUnit = (l: LineInput) => { const p = specParts(l.country as string, (bid.countries.find((x) => x.country === l.country)?.values ?? {}) as Record<string, unknown>, bid.category); return !p.length || unit(p.find((x) => x.group === (l.group ?? "")) ?? p[0]) === unit(p[0]); };
    for (let i = 0; i < lines.length; i++) {
      const c = lines[i].country && sameUnit(lines[i]) ? byCountry.get(lines[i].country as string) : undefined;
      if (c) { lines[i] = { ...lines[i], unitCost: c.unitCost, costFromCard: false, ...(lines[i].fromCard ? {} : { rateSource: c.source, estimated: false }) }; touched.add(c.country.toUpperCase()); }
    }
    for (const [country, c] of byCountry) {
      if (touched.has(country)) continue;
      const bc = bid.countries.find((x) => x.country === country);
      const first = specParts(country, (bc?.values ?? {}) as Record<string, unknown>, bid.category)[0]; const qty = (first && formatQuantity(first.values, first.part)) || 1;
      lines.push({ id: `l-${country}-${Date.now()}`, label: `${country} sample`, component: bid.category === "qualitative" ? "qualitative" : bid.category === "other" ? "other" : "quantitative", country, quantity: String(qty), unitCost: c.unitCost, method: "margin", value: String(ts.minMarginPercent ?? 25), rateSource: c.source });
    }
    const input: QuoteInput = { ...(prev ?? (await this.cardPrices.start(bid.tenantId, bid.clientId, bid.currency, bid.id))), currency: bid.currency, lines: withFeasibility(lines, bid.countries), minMarginPercent: ts.minMarginPercent ?? 15, maxDiscountPercent: ts.maxDiscountPercent ?? 20 } as QuoteInput;
    const result = calculateQuote(input);
    const invalidated = await this.prisma.$transaction(async (tx) => {
      await tx.bid.update({ where: { id }, data: { pricingInput: input as object, pricingResult: result as object, quotedValue: result.grandTotal } });
      return invalidateApproval(tx, u, bid, "Vendor costs applied");
    });
    await recordCosting(this.prisma, bid, u.id);
    await this.audit.log(u, "bid.vendor_costs_applied", { entityType: "bid", entityId: id, details: { countries: [...byCountry.keys()], approvalCancelled: invalidated } });
    return this.present(u, result);
  }

  @RequireFeature("bids", "view")
  @WriteRule("open")
  @Post(":id/pricing/preview")
  async preview(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    if (!can(u, "view_selling")) throw new ForbiddenException("Your workspace cannot work with prices");
    const b = parse(pricingSchema, body);
    const bid = await this.load(u, id);
    const prev = new Map(((bid.pricingInput as QuoteInput | null)?.lines ?? []).map((l) => [l.id, l]));
    const lines = can(u, "view_costs") ? b.lines : b.lines.map((l) => ({ ...l, unitCost: l.id ? prev.get(l.id)?.unitCost ?? null : null }));
    const costing = this.keepCosting(bid.pricingInput as QuoteInput | null, lines); return this.present(u, calculateQuote({ currency: bid.currency, ...b, lines: withFeasibility(costing.lines, bid.countries), ...costing.marks }));
  }

  /** Tax, fees and advance payment from the bidding rules that fit this bid, offered on the Pricing tab. */
  @RequireFeature("view_selling", "view")
  @Get(":id/charge-defaults")
  async chargeDefaults(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const bid = await this.load(u, id);
    return this.cardPrices.defaults(bid.tenantId, bid.clientId, bid.currency, bid.id);
  }

  // ---------------- Approval ----------------
  @RequireFeature("bids", "edit")
  @Post(":id/submit")
  async submit(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ note: z.string().max(1000).optional() }), body ?? {});
    const bid = await this.load(u, id);
    if (!bid.pricingResult) throw new BadRequestException("Add pricing before submitting for approval");
    if (bid.status !== "quotation_prepared") throw new ConflictException(`A bid in "${bid.status}" cannot be submitted`);
    const result = bid.pricingResult as unknown as QuoteResult; const costing = (bid.pricingInput as QuoteInput | null)?.costing;
    if (costing && costing.basis !== basisOf(bid)) throw new ConflictException("The countries, the sample or the specifications changed after this price was calculated. Open the costing, check the new price and use it.");
    const settings = await opsSettings(this.prisma, bid.tenantId);
    // A costing that was only started is no cost sheet yet.
    if (settings.approval.requireCostSheet && !costing && !(await this.prisma.costSheet.findFirst({ where: { bidId: id, method: null }, select: { id: true } }))) throw new BadRequestException("Your organisation asks for a cost sheet before a quotation is submitted. Fill in Costing first.");
    await assertProcessGates(this.prisma, bid.tenantId, bid.rfqId);
    const exceptions = result.warnings.some((w) => w.requiresApproval);
    const inBase = toBase(result.grandTotal, bid.currency, await this.fx.table(bid.tenantId));
    const valueBase = inBase === null ? null : Number(inBase);
    const route = approvalRoute(settings.approval, valueBase, exceptions);
    const hash = snapshotHash(bid.pricingInput, bid.pricingResult, bid.quoteDetails);
    // The terms are fixed together with the prices. A clause that changes later never reaches this quotation.
    const terms = await this.terms.freeze(id);
    if (route.auto) return this.autoApprove(u, bid, result, hash, route.reason, terms);
    await this.prisma.$transaction(async (tx) => {
      const moved = await tx.bid.updateMany({ where: { id, status: "quotation_prepared" }, data: { status: "approval_pending" } });
      if (!moved.count) throw new ConflictException("Someone just changed this bid. Reload and try again.");
      await saveQuoteVersion(tx, id, "SUBMITTED_FOR_APPROVAL", u.id, hash, terms);
      await recordCosting(tx, bid, u.id, true);
      await approvalEvent(tx, { tenantId: bid.tenantId, bidId: id, rfqId: bid.rfqId, kind: "QUOTATION", action: "REQUESTED", byId: u.id, comment: b.note, details: { revision: bid.revision, level: route.level, reason: route.reason } });
      await tx.approval.create({ data: { tenantId: bid.tenantId, bidId: id, revision: bid.revision, requestedById: u.id, snapshotHash: hash, warnings: result.warnings as object, comment: b.note, level: route.level, reason: route.reason } });
      await recordBidStatus(tx, { bidId: id, from: bid.status, to: "approval_pending", byId: u.id, note: b.note ?? "Submitted for approval" });
    });
    await this.audit.log(u, "bid.submitted_for_approval", { entityType: "bid", entityId: id, details: { grandTotal: result.grandTotal } });
    await this.notify.send((await this.notify.workspaceAudience(bid.tenantId, bid.workspaceId)).filter((x) => x !== u.id), { category: "approval", type: "approval.requested", params: { ref: bid.ref, title: bid.title }, link: `/bids/${id}`, tenantId: bid.tenantId });
    void this.workflows.emit(bid.tenantId, "approval.requested", { bidId: id });
    return this.get(u, id);
  }

  /** Only a Super Admin may approve their own quotation, and only while the organisation allows it in Bidding rules. */
  private async approvesOwn(u: AuthUser) {
    return u.level === "super" && can(u, "approvals", "full") && (await opsSettings(this.prisma, u.tenantId as string)).approval.superApprovesOwn !== false;
  }

  /** Approval policy: small quotations without commercial exceptions may be approved by the rule the organisation set. The rule is recorded as the approver. */
  private async autoApprove(u: AuthUser, bid: Awaited<ReturnType<BidsController["load"]>>, result: QuoteResult, hash: string, reason: string, terms: FrozenTerms) {
    const now = new Date();
    await this.prisma.$transaction(async (tx) => {
      const snapshot = { result, input: bid.pricingInput, details: bid.quoteDetails, terms, hash, approvedAt: now.toISOString(), approvedBy: "Approval policy", revision: bid.revision };
      const moved = await tx.bid.updateMany({ where: { id: bid.id, status: "quotation_prepared" }, data: { status: "approved", approvedSnapshot: snapshot as object, approvedAt: now } });
      if (!moved.count) throw new ConflictException("Someone just changed this bid. Reload and try again.");
      await recordCosting(tx, bid, u.id, true);
      await tx.approval.create({ data: { tenantId: bid.tenantId, bidId: bid.id, revision: bid.revision, status: "APPROVED", requestedById: u.id, decidedAt: now, comment: reason, reason, snapshotHash: hash, warnings: result.warnings as object } });
      await approvalEvent(tx, { tenantId: bid.tenantId, bidId: bid.id, rfqId: bid.rfqId, kind: "QUOTATION", action: "AUTO_APPROVED", byId: null, comment: reason, details: { requestedBy: u.id, revision: bid.revision } });
      await saveQuoteVersion(tx, bid.id, "APPROVED", null, hash, terms);
      await recordBidStatus(tx, { bidId: bid.id, from: "quotation_prepared", to: "approved", byId: u.id, note: `Approved by the approval policy: ${reason}` });
    });
    await this.audit.log(u, "bid.auto_approved", { entityType: "bid", entityId: bid.id, rfqId: bid.rfqId, details: { hash, grandTotal: result.grandTotal, reason } });
    return this.get(u, bid.id);
  }

  @RequireFeature("approvals", "view")
  @Get("approvals/pending")
  async pending(@CurrentUser() u: AuthUser) {
    const where = await bidWhere(this.prisma, u, { status: "approval_pending", archivedAt: null });
    const bids = await this.prisma.bid.findMany({ where, include: { client: { select: { name: true } }, approvals: { where: { status: "PENDING" }, take: 1, orderBy: { createdAt: "desc" } } }, orderBy: { updatedAt: "asc" } });
    return bids.map((b) => ({ id: b.id, ref: b.ref, title: b.title, level: b.approvals[0]?.level ?? "ADMIN", client: b.client.name, currency: b.currency, quotedValue: can(u, "view_selling") ? b.quotedValue?.toString() : null, submittedAt: b.approvals[0]?.createdAt, warnings: (b.approvals[0]?.warnings as { code: string; requiresApproval: boolean }[] | undefined)?.filter((w) => can(u, "view_margins") || !["LOW_MARGIN", "BELOW_COST", "MISSING_COST"].includes(w.code)) ?? [] }));
  }

  @RequireFeature("approvals", "full")
  @WriteRule("open")
  @Post(":id/approve")
  async approve(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ comment: z.string().max(1000).optional(), acknowledgeWarnings: z.boolean().default(false) }), body ?? {});
    const bid = await this.load(u, id);
    if (bid.status !== "approval_pending") throw new ConflictException("This bid is not waiting for approval");
    const approval = await this.prisma.approval.findFirst({ where: { bidId: id, status: "PENDING" }, orderBy: { createdAt: "desc" } });
    if (!approval) throw new ConflictException("No pending approval found");
    const own = approval.requestedById === u.id;
    if (own && !(await this.approvesOwn(u))) throw new ForbiddenException("You cannot approve a quotation you submitted yourself");
    if (approval.level === "SUPER" && u.level !== "super") throw new ForbiddenException(`This quotation needs a Super Admin${approval.reason ? ` (${approval.reason.toLowerCase()})` : ""}`);
    const hash = snapshotHash(bid.pricingInput, bid.pricingResult, bid.quoteDetails);
    if (hash !== approval.snapshotHash) throw new ConflictException("The pricing changed after it was submitted. It must be submitted again.");
    const result = bid.pricingResult as unknown as QuoteResult;
    if (result.warnings.some((w) => w.requiresApproval) && !b.acknowledgeWarnings) {
      throw new BadRequestException({ message: "This quotation has commercial exceptions. Review and confirm them to approve.", warnings: this.present(u, result) && (this.present(u, result) as QuoteResult).warnings });
    }
    const now = new Date();
    // The approver decides about the terms as they were submitted.
    const terms = await this.terms.freeze(id);
    const snapshot = { result, input: bid.pricingInput, details: bid.quoteDetails, terms, hash, approvedAt: now.toISOString(), approvedBy: u.email, revision: bid.revision };
    await this.prisma.$transaction(async (tx) => {
      // The decision counts only if nothing changed since the checks above, also when two approvers press the button together.
      const decided = await tx.approval.updateMany({ where: { id: approval.id, status: "PENDING" }, data: { status: "APPROVED", decidedById: u.id, decidedAt: now, comment: b.comment ?? approval.comment } });
      const fresh = await tx.bid.findUniqueOrThrow({ where: { id }, select: { status: true, pricingInput: true, pricingResult: true, quoteDetails: true } });
      if (!decided.count || fresh.status !== "approval_pending" || snapshotHash(fresh.pricingInput, fresh.pricingResult, fresh.quoteDetails) !== hash) throw new ConflictException("Someone just changed this quotation. Reload and check it again.");
      await approvalEvent(tx, { tenantId: bid.tenantId, bidId: id, rfqId: bid.rfqId, kind: "QUOTATION", action: "APPROVED", byId: u.id, comment: b.comment, details: { revision: bid.revision, hash, ...(own ? { ownQuotation: true } : {}) } });
      await saveQuoteVersion(tx, id, "APPROVED", u.id, hash, terms);
      await tx.bid.update({ where: { id }, data: { status: "approved", approvedSnapshot: snapshot as object, approvedAt: now, approvedById: u.id } });
      await recordBidStatus(tx, { bidId: id, from: "approval_pending", to: "approved", byId: u.id, note: b.comment ?? "Approved" });
    });
    await this.audit.log(u, "bid.approved", { entityType: "bid", entityId: id, details: { hash, grandTotal: result.grandTotal, ownQuotation: own, acknowledgedWarnings: result.warnings.filter((w) => w.requiresApproval).map((w) => w.code) } });
    await this.notify.send([approval.requestedById, bid.ownerId].filter((x) => x !== u.id), { category: "approval", type: "approval.decided", params: { ref: bid.ref, decision: "approved" }, link: `/bids/${id}`, tenantId: bid.tenantId });
    return this.get(u, id);
  }

  @RequireFeature("approvals", "edit")
  @WriteRule("open")
  @Post(":id/return")
  async returnForRevision(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ comment: z.string().trim().min(3, "Tell the team what to change").max(1000), reject: z.boolean().default(false) }), body);
    const bid = await this.load(u, id);
    if (bid.status !== "approval_pending") throw new ConflictException("This bid is not waiting for approval");
    await this.prisma.$transaction(async (tx) => {
      const decided = await tx.approval.updateMany({ where: { bidId: id, status: "PENDING" }, data: { status: b.reject ? "REJECTED" : "RETURNED", decidedById: u.id, decidedAt: new Date(), comment: b.comment } });
      if (!decided.count) throw new ConflictException("Someone just decided this quotation. Reload to see the decision.");
      await approvalEvent(tx, { tenantId: bid.tenantId, bidId: id, rfqId: bid.rfqId, kind: "QUOTATION", action: b.reject ? "REJECTED" : "RETURNED", byId: u.id, comment: b.comment, details: { revision: bid.revision } });
      await tx.bid.update({ where: { id }, data: { status: "quotation_prepared" } });
      await recordBidStatus(tx, { bidId: id, from: "approval_pending", to: "quotation_prepared", byId: u.id, note: `${b.reject ? "Rejected" : "Returned for revision"}: ${b.comment}` });
    });
    await this.audit.log(u, b.reject ? "bid.rejected" : "bid.returned_for_revision", { entityType: "bid", entityId: id, details: { comment: b.comment } });
    await this.notify.send([bid.ownerId].filter((x) => x !== u.id), { category: "approval", type: "approval.decided", params: { ref: bid.ref, decision: b.reject ? "rejected" : "returned for revision" }, link: `/bids/${id}`, tenantId: bid.tenantId });
    return this.get(u, id);
  }

  // ---------------- Lifecycle ----------------
  @RequireFeature("bids", "edit")
  @Post(":id/status")
  async status(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const OUT = z.object({ primary: z.string().max(40).nullable().optional(), secondary: z.array(z.string().max(40)).max(10).optional(), custom: z.string().max(300).nullable().optional(), notDisclosed: z.boolean().optional(), clientCommunication: z.string().max(4000).nullable().optional(), internalAnalysis: z.string().max(4000).nullable().optional(), competitor: z.string().max(120).nullable().optional() });
    const LINE = z.object({ scope: z.string().trim().min(1).max(80), level: z.enum(["country", "line", "quota", "methodology"]), quotedSample: z.number().int().min(0).nullable(), awardedSample: z.number().int().min(0).nullable(), quotedValue: money.nullable(), awardedValue: money.nullable() });
    const b = parse(z.object({ to: z.enum(BID_STATUSES), note: z.string().max(1000).optional(), reason: z.string().trim().max(300).optional(), awardedValue: money.optional(), outcome: OUT.optional(), awardLines: z.array(LINE).max(300).optional() }), body);
    // Structured outcome (spec 52): won, partially won, lost and no-bid need a reason from the list, a custom reason, or "not disclosed".
    const kind = ["won", "partially_won"].includes(b.to) ? "won" : b.to === "lost" ? "lost" : b.to === "no_bid" ? "no_bid" : null;
    let outcome: Outcome | null = null;
    if (kind && (b.outcome || kind === "won")) {
      const input = b.outcome ?? (b.reason ? { primary: "custom", custom: b.reason } : { notDisclosed: true });
      const r = checkOutcome(kind, input);
      if (!r.ok) throw new BadRequestException({ message: r.errors[0].message, fields: r.errors });
      outcome = r.outcome; b.reason = r.label;
    }
    if (b.awardLines?.length) {
      if (b.to !== "partially_won" && b.to !== "won") throw new BadRequestException("Award lines are only for won or partially won bids");
      const sum = awardSummary(b.awardLines);
      if (sum.errors.length) throw new BadRequestException({ message: sum.errors[0], fields: sum.errors.map((m) => ({ path: "awardLines", message: m })) });
      if (b.awardedValue === undefined) b.awardedValue = sum.awardedValue;
    }
    const bid = await this.load(u, id);
    const from = bid.status as BidStatus;
    const unschedule = from === "scheduled" && b.to === "approved";
    if (["approved", "approval_pending"].includes(b.to) && !unschedule) throw new BadRequestException("Use Submit for approval or Approve instead");
    if (!canTransition(from, b.to)) throw new ConflictException(`A bid cannot move from "${from}" to "${b.to}"`);
    if (["quotation_sent", "scheduled"].includes(b.to)) {
      if (!can(u, "bids", "full")) throw new ForbiddenException("You need full bid access to mark a quotation as sent");
      const snap = bid.approvedSnapshot as { hash: string } | null;
      if (!snap || snap.hash !== snapshotHash(bid.pricingInput, bid.pricingResult, bid.quoteDetails)) throw new ConflictException("Only the approved, unchanged quotation can be sent");
    }
    if (["lost", "no_bid", "cancelled"].includes(b.to) && !b.reason) throw new BadRequestException({ message: "Give a reason", fields: [{ path: "reason", message: "Required" }] });
    if (["won", "partially_won"].includes(b.to) && b.awardedValue === undefined) throw new BadRequestException({ message: "Enter the awarded value", fields: [{ path: "awardedValue", message: "Required" }] });
    await this.prisma.$transaction(async (tx) => {
      const same = await tx.bid.updateMany({ where: { id, status: from }, data: { updatedAt: new Date() } });
      if (!same.count) throw new ConflictException("Someone just changed this bid. Reload and try again.");
      await tx.bid.update({ where: { id }, data: { status: b.to, outcomeReason: b.reason ?? bid.outcomeReason, outcome: outcome ? (outcome as object) : undefined, awardLines: b.awardLines ? (b.awardLines as object[]) : undefined, awardedValue: b.awardedValue ?? undefined, revision: b.to === "revised" ? { increment: 1 } : undefined } });
      await recordBidStatus(tx, { bidId: id, from, to: b.to, byId: u.id, note: [b.note, b.reason, unschedule ? "Scheduled e-mails cancelled" : null].filter(Boolean).join(" — ") || null });
      if (b.to === "quotation_sent") {
        const hash = (bid.approvedSnapshot as { hash: string }).hash;
        await tx.bidSubmission.create({ data: { tenantId: bid.tenantId, bidId: id, revision: bid.revision, method: "OTHER", submittedAt: new Date(), submittedById: u.id, notes: b.note, snapshotHash: hash } });
        await saveQuoteVersion(tx, id, "SUBMITTED", u.id, hash, (bid.approvedSnapshot as { terms?: object }).terms);
      }
      if (unschedule || ["won", "lost", "partially_won", "no_bid", "cancelled", "on_hold"].includes(b.to)) await tx.scheduledSend.updateMany({ where: { bidId: id, status: { in: ["SCHEDULED", "PAUSED"] } }, data: { status: "CANCELLED", lastError: `Bid moved to ${b.to.replace(/_/g, " ")}` } });
    });
    await this.audit.log(u, "bid.status_changed", { entityType: "bid", entityId: id, details: { from, to: b.to, reason: b.reason } });
    await this.notify.send([...new Set([bid.ownerId, ...(await this.notify.workspaceAudience(bid.tenantId, bid.workspaceId))])].filter((x) => x !== u.id), { category: "bid_status", type: "bid.status", params: { ref: bid.ref, title: bid.title, status: b.to }, link: `/bids/${id}`, tenantId: bid.tenantId });
    if (["won", "partially_won"].includes(b.to)) await this.integrations.onBidWon(bid.tenantId, id).catch(() => undefined);
    await this.workflows.emit(bid.tenantId, "bid.status_changed", { bidId: id, from, to: b.to });
    if (b.to === "quotation_sent") await this.workflows.emit(bid.tenantId, "quotation.sent", { bidId: id });
    if (["won", "partially_won"].includes(b.to)) await this.workflows.emit(bid.tenantId, "bid.won", { bidId: id });
    if (b.to === "lost") await this.workflows.emit(bid.tenantId, "bid.lost", { bidId: id });
    return this.get(u, id);
  }

  /** Quotation Email: sends the approved, unchanged quotation through the organisation's SMTP server. */
  @RequireFeature("mailer", "edit")
  @Post(":id/email")
  async email(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({
      to: z.array(z.string().trim().toLowerCase().email("Enter valid email addresses")).min(1, "Add at least one recipient").max(20),
      cc: z.array(z.string().trim().toLowerCase().email()).max(20).default([]), bcc: z.array(z.string().trim().toLowerCase().email()).max(20).default([]),
      subject: z.string().trim().min(1).max(300), message: z.string().max(20000).default(""), markSent: z.boolean().default(true), newChain: z.boolean().default(false),
    }), body);
    const bid = await this.load(u, id);
    const snap = bid.approvedSnapshot as { result: QuoteResult; hash: string } | null;
    if (!snap || snap.hash !== snapshotHash(bid.pricingInput, bid.pricingResult, bid.quoteDetails)) throw new ConflictException("Only the approved, unchanged quotation can be emailed");
    const q = clientFacingQuote(snap.result);
    const esc = (v: unknown) => String(v ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);
    const html = `${b.message ? `<p>${esc(b.message).replace(/\n/g, "<br>")}</p>` : ""}${mailFacts([["Quotation", esc(bid.ref)], ["Project", esc(bid.title)], ...(bid.validUntil ? [["Valid until", bid.validUntil.toISOString().slice(0, 10)] as [string, string]] : [])])}${mailTable(["Item", "Quantity", `Unit price (${esc(q.currency)})`, `Total (${esc(q.currency)})`], q.lines.map((l) => [`${esc(l.label)}${l.country ? ` (${esc(l.country)})` : ""}`, esc(l.quantity), esc(l.unitPrice), esc(l.lineTotal)]), [1, 2, 3], ["Grand total", `${esc(q.currency)} ${esc(q.grandTotal)}`])}<p style="text-align:right"><i>${esc(amountInWords(q.grandTotal, q.currency))}</i></p>`;
    const text = `${b.message}\n\nQuotation ${bid.ref}: ${bid.title}\n${q.lines.map((l) => `- ${l.label}${l.country ? ` (${l.country})` : ""}: ${l.quantity} x ${l.unitPrice} = ${l.lineTotal}`).join("\n")}\nGrand total: ${q.currency} ${q.grandTotal}\nAmount in words: ${amountInWords(q.grandTotal, q.currency)}`;
    const purpose = bid.revision > 1 ? "REVISED_QUOTATION" : "QUOTATION", terms = await this.terms.forMail(u, id, purpose);
    const chain = b.newChain ? null : await this.chains.active(bid);
    if (chain) await this.chains.refuseVendors(bid.tenantId, [...b.to, ...b.cc, ...b.bcc]);
    const r = await this.smtp.send(bid.tenantId, u.id, { to: b.to, cc: b.cc, bcc: b.bcc, subject: chain ? this.chains.subject(chain) : b.subject, text, html }, { kind: "QUOTATION", templateKey: "QUOTATION", bidId: id, attachmentIds: terms ? [terms.file.id] : [], purpose, conversationId: chain?.id ?? null });
    // The person is told that it was not sent, so it must not go out later by itself as well.
    if (!r.ok && r.queued) await this.smtp.withdraw(r.log.id);
    await this.audit.log(u, r.ok ? "bid.quotation_emailed" : "bid.quotation_email_failed", { entityType: "bid", entityId: id, details: { to: b.to.length, error: r.ok ? undefined : r.error, hash: snap.hash } });
    if (!r.ok) {
      await this.notify.send([u.id, ...(await this.notify.superAdmins(bid.tenantId))], { category: "smtp_failure", type: "smtp.failure", params: { error: r.error }, link: `/bids/${id}`, tenantId: bid.tenantId });
      throw new BadRequestException(r.error);
    }
    if (b.markSent && canTransition(bid.status as BidStatus, "quotation_sent") && can(u, "bids", "full")) {
      await this.prisma.$transaction(async (tx) => {
        await tx.bid.update({ where: { id }, data: { status: "quotation_sent" } });
        await recordBidStatus(tx, { bidId: id, from: bid.status, to: "quotation_sent", byId: u.id, note: `Emailed to ${b.to.join(", ")}` });
      });
    }
    return this.get(u, id);
  }
}
