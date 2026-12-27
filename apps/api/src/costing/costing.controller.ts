import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseIntPipe, Post, Put } from "@nestjs/common";
import Decimal from "decimal.js";
import {
  calculateQuote, compareCosting, COMPLEXITY, COST_METHODS, EXPENSE_KINDS, MARKUP_TYPES, redactQuote, withFeasibility,
  type CostCalc, type CostKind, type CostMethod, type CostPlan, type QuoteInput, type QuoteResult,
} from "@sampbidx/core";
import { AuditService } from "../common/audit.service";
import { can, mayDo, type AuthUser } from "../common/context";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { PrismaService } from "../common/prisma.service";
import { rateLimit } from "../common/ratelimit";
import { bidWhere } from "../common/scope";
import { parse, z } from "../common/zod";
import { BidPricingService } from "../bids/bid-pricing.service";
import { NotifyService } from "../notifications/notify.service";
import { recordBidStatus } from "../ops/flow";
import { OwnershipService } from "../ops/ownership.guard";
import { recordCosting } from "../work/record";
import { invalidateApproval } from "../bids/approval";
import { basisOf, CostingService, type Built, type CostingBid } from "./costing.service";

/** While a quotation waits for approval, is approved or sent, its costing stays exactly as it was. */
export const OPEN_FOR_COSTING = ["draft", "under_analysis", "procurement_pending", "quotation_prepared", "revised", "approved"];
const num = z.union([z.string(), z.number()]).transform((v) => String(v).trim()).refine((v) => /^\d{1,12}(\.\d{1,8})?$/.test(v), "Enter a number, zero or more");
const percent = num.refine((v) => Number(v) <= 100, "At most 100%");
const markup = z.object({ type: z.enum(Object.keys(MARKUP_TYPES) as [keyof typeof MARKUP_TYPES, ...(keyof typeof MARKUP_TYPES)[]]), value: num }).refine((m) => m.type !== "margin" || Number(m.value) < 100, "A gross margin must be below 100%");
const method = z.enum(["MANUAL", "VENDOR"]);
const planSchema = z.object({
  cards: z.record(z.string().max(60), z.string().uuid()).optional(), complexity: z.enum(Object.keys(COMPLEXITY) as [keyof typeof COMPLEXITY, ...(keyof typeof COMPLEXITY)[]]).nullable().optional(),
  adjustments: z.array(z.object({ key: z.string().min(1).max(60), field: z.enum(["rate", "quantity"]), value: num, reason: z.string().trim().min(3, "Say why this was changed").max(500) })).max(500).optional(),
  quotes: z.array(z.object({ quoteId: z.string().uuid(), items: z.array(z.string().max(60)).max(300).optional() })).max(30).optional(), vendorTax: z.boolean().optional(),
  expenses: z.array(z.object({ id: z.string().min(1).max(60), kind: z.enum(EXPENSE_KINDS as [CostKind, ...CostKind[]]), label: z.string().trim().min(1, "Name the expense").max(120), amount: num, percent: z.boolean().optional() })).max(60).optional(),
  contingencyPercent: percent.optional(), markup: markup.optional(), scenarios: z.array(z.object({ id: z.string().min(1).max(60), name: z.string().trim().min(1, "Name the scenario").max(60), markup, contingencyPercent: percent.optional() })).max(8).optional(),
  single: z.boolean().optional(), notes: z.string().trim().max(4000).optional(),
});
type PlanChange = z.infer<typeof planSchema>;
const body = z.object({ method, plan: planSchema.default({}) });
const same = CostingService.same;

/** The costing inside the bid: from the organisation's rate cards (Manual Pricing) or from vendor quotations (Vendor-Assisted Pricing). */
@RequireFeature("bids", "view")
@Controller("bids/:id/costing")
export class BidCostingController {
  constructor(private prisma: PrismaService, private audit: AuditService, private svc: CostingService, private pricing: BidPricingService, private own: OwnershipService, private notify: NotifyService) {}

  async load(u: AuthUser, id: string) {
    const b = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), include: { countries: { orderBy: { country: "asc" } }, client: { select: { id: true, name: true } }, costSheet: true } });
    if (!b) throw new NotFoundException("Bid not found"); return b;
  }
  private need(u: AuthUser, m: CostMethod) {
    if (!can(u, "view_selling")) throw new ForbiddenException("Your access does not include prices");
    if (!can(u, m === "MANUAL" ? "rate_card_pricing" : "vendor_pricing")) throw new ForbiddenException(`You do not have access to ${COST_METHODS[m]}`);
  }
  private rights(u: AuthUser) {
    return { MANUAL: can(u, "view_selling") && can(u, "rate_card_pricing"), VENDOR: can(u, "view_selling") && can(u, "vendor_pricing"), adjust: { MANUAL: mayDo(u, "rate_card_pricing", "edit"), VENDOR: mayDo(u, "vendor_pricing", "edit") }, choose: mayDo(u, "vendor_compare", "approve"), markup: mayDo(u, "bid_markup", "edit"), costs: can(u, "view_costs"), margins: can(u, "view_margins"), cards: can(u, "rate_cards", "edit") };
  }

  /** What a person sent, put on what is stored. Whoever may not decide something cannot change it, and what they cannot see stays as it is. */
  private merge(u: AuthUser, m: CostMethod, before: CostPlan, c: PlanChange): CostPlan {
    const r = this.rights(u); const next = { ...before }; const now = new Date().toISOString();
    const put = <K extends keyof CostPlan>(k: K, v: CostPlan[K] | undefined, ok: boolean, text: string) => { if (v === undefined || same(v, before[k])) return; if (!ok) throw new ForbiddenException(text); next[k] = v; };
    put("cards", c.cards, true, ""); put("complexity", c.complexity, true, ""); put("single", c.single, true, ""); put("notes", c.notes, true, "");
    put("quotes", c.quotes, r.choose, "You do not have permission to choose the quotation of a bid"); put("vendorTax", c.vendorTax, r.markup, "You do not have permission to change how the price is built");
    for (const k of ["expenses", "contingencyPercent", "markup", "scenarios"] as const) put(k, c[k] as never, r.markup && r.costs, "You do not have permission to change expenses and markup");
    if (c.adjustments) {
      const list = c.adjustments.map((a) => { const old = before.adjustments.find((x) => x.key === a.key && x.field === a.field); return old && old.value === a.value && old.reason === a.reason ? old : { ...a, byId: u.id, by: u.name, at: now }; });
      if (new Set(list.map((a) => `${a.key}|${a.field}`)).size !== list.length) throw new BadRequestException("A rate or quantity was changed twice");
      put("adjustments", list, r.adjust[m], "You do not have permission to change rates or quantities");
    }
    return next;
  }

  /** Costs and profit are taken out on the server for people who may not see them. */
  private show(u: AuthUser, m: CostMethod, b: Pick<Built, "calc" | "plan" | "exceptions" | "scenarios">) {
    const r = this.rights(u); const c = b.calc;
    const secret = (row: { source: { type: string; basis?: string } }) => !r.costs && (row.source.type === "VENDOR" || (row.source.type === "CARD" && row.source.basis === "COST"));
    const some = c?.rows.some(secret) ?? false;
    const calc = !c ? null : {
      currency: c.currency, decimals: c.decimals, costKnown: c.costKnown, rows: c.rows.map((x) => (secret(x) ? { ...x, rate: null, sourceRate: null, total: null, changed: [], source: { type: x.source.type } } : x)), charges: some ? [] : c.charges, rowsTotal: some ? null : c.rowsTotal, base: some ? null : c.base,
      expenses: r.costs ? c.expenses : [], expensesTotal: r.costs ? c.expensesTotal : null, contingency: r.costs ? c.contingency : null, costBase: r.costs ? c.costBase : null, markup: r.costs && (r.margins || r.markup) ? c.markup : null,
      price: c.price, quoted: c.quoted, rounding: c.rounding, lines: c.lines.map((l) => ({ id: l.id, label: l.label, country: l.country, group: l.group, quantity: l.quantity, value: l.value })),
    };
    const p = b.plan; const money = r.costs && (r.margins || r.markup);
    return { calc, plan: { ...p, ...(r.costs ? {} : { expenses: undefined, contingencyPercent: undefined, adjustments: some ? undefined : p.adjustments }), ...(money ? {} : { markup: undefined, scenarios: undefined }) }, exceptions: r.costs && r.margins ? b.exceptions : b.exceptions.length ? ["This price needs an approval, because it goes beyond the limits of your organisation"] : [], scenarios: money ? b.scenarios : [], method: m };
  }
  private view(u: AuthUser, m: CostMethod, b: Built) { return { ...this.show(u, m, b), problems: b.problems, parts: b.parts, notices: b.notices }; }

  @Get()
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const bid = await this.load(u, id); const r = this.rights(u); const input = bid.pricingInput as unknown as QuoteInput | null; const sheet = bid.costSheet; const open = OPEN_FOR_COSTING.includes(bid.status);
    const versions = r.MANUAL || r.VENDOR ? await this.prisma.costingVersion.findMany({ where: { bidId: id }, orderBy: { number: "desc" } }) : []; const people = new Map((await this.prisma.user.findMany({ where: { id: { in: versions.map((v) => v.createdById) } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const applied = input?.costing ?? null; const chosen = (sheet?.method ?? applied?.method ?? null) as CostMethod | null; const at = applied ? versions.find((v) => v.number === applied.number) : undefined;
    const now = chosen && r[chosen] ? await this.svc.build(bid, chosen, this.svc.plan(chosen, sheet?.plans)) : null;
    // Cards change; the bid keeps the version it was priced with until somebody asks for the newest one and has seen the difference.
    let newer: ReturnType<typeof compareCosting> | null = null;
    if (open && applied && at && at.method === "MANUAL" && r.MANUAL) { const f = chosen === "MANUAL" && now ? now : await this.svc.build(bid, "MANUAL", this.svc.plan("MANUAL", { MANUAL: at.plan })); if (f.calc) { const old = at.calc as unknown as CostCalc; const cards = (c: CostCalc) => c.rows.map((x) => (x.source.type === "CARD" ? `${x.source.cardId}:${x.source.version}` : "")).sort().join(); if (cards(old) !== cards(f.calc)) { const d = compareCosting(old, f.calc); if (d.rows.length || Number(d.price.difference)) newer = d; } } }
    const cost = r.costs;
    return {
      method: chosen, applied: applied ? { number: applied.number, method: applied.method, stale: applied.basis !== basisOf(bid) } : null, version: sheet?.version ?? 0, currency: bid.currency, status: bid.status, open, canEdit: open && can(u, "bids", "edit") && (await this.own.mayWrite(u, { rfqId: bid.rfqId, ownerId: bid.ownerId })), rights: r,
      handPriced: !!input?.lines?.length && !applied, now: now && chosen ? this.view(u, chosen, now) : null, newer: newer && (cost || !(at!.calc as unknown as CostCalc).costKnown) ? newer : newer ? { rows: [], base: null, price: newer.price } : null,
      versions: versions.map((v) => ({ number: v.number, method: v.method, price: v.price.toString(), costBase: cost ? v.costBase?.toString() ?? null : null, currency: v.currency, by: people.get(v.createdById) ?? null, at: v.createdAt, reason: v.reason })), limits: r.costs && r.margins ? await this.svc.limits(bid.tenantId) : null,
    };
  }

  /** Calculates without saving anything. */
  @Post("calculate")
  @HttpCode(200)
  async calculate(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() raw: unknown) {
    const b = parse(body, raw); this.need(u, b.method); const bid = await this.load(u, id);
    return this.view(u, b.method, await this.svc.build(bid, b.method, this.merge(u, b.method, this.svc.plan(b.method, bid.costSheet?.plans), b.plan)));
  }

  private async write(u: AuthUser, id: string) {
    if (!can(u, "bids", "edit")) throw new ForbiddenException("You can only view this bid");
    const bid = await this.load(u, id); await this.own.assertBid(u, id);
    if (!OPEN_FOR_COSTING.includes(bid.status)) throw new ConflictException("The price is fixed once a quotation waits for approval or was sent. Return it or create a revision to change it.");
    return bid;
  }
  private async store(u: AuthUser, bid: { id: string; tenantId: string; currency: string; costSheet: { plans: unknown; version: number } | null }, m: CostMethod, plan: CostPlan | null, version?: number) {
    const plans = { ...((bid.costSheet?.plans as object) ?? {}), ...(plan ? { [m]: plan } : {}) } as object;
    if (!bid.costSheet) { try { await this.prisma.costSheet.create({ data: { bidId: bid.id, tenantId: bid.tenantId, currency: bid.currency, method: m, plans, updatedById: u.id } }); } catch (e) { if ((e as { code?: string }).code !== "P2002") throw e; throw new ConflictException("Someone else just started this costing. Reload the bid."); } return; }
    const n = await this.prisma.costSheet.updateMany({ where: { bidId: bid.id, version: version ?? bid.costSheet.version }, data: { method: m, plans, updatedById: u.id, version: { increment: 1 } } });
    if (!n.count) throw new ConflictException("Someone else changed this costing in the meantime. Reload the bid, then make your change again.");
  }

  /** Saves the draft of one method. The other method and the present price of the bid stay as they are. */
  @RequireFeature("bids", "edit")
  @Put()
  async save(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() raw: unknown) {
    const b = parse(body.extend({ version: z.number().int().optional() }), raw); this.need(u, b.method); const bid = await this.write(u, id);
    const before = this.svc.plan(b.method, bid.costSheet?.plans); const plan = this.merge(u, b.method, before, b.plan); const switched = !!bid.costSheet?.method && bid.costSheet.method !== b.method;
    if (switched || !bid.costSheet?.method || !same(before, plan)) {
      await this.store(u, bid, b.method, plan, b.version);
      const changed = (Object.keys(plan) as (keyof CostPlan)[]).filter((k) => !same(before[k], plan[k]));
      await this.audit.log(u, switched || !bid.costSheet?.method ? "costing.method_chosen" : "costing.draft_saved", { entityType: "bid", entityId: id, rfqId: bid.rfqId, before: { method: bid.costSheet?.method ?? null, ...Object.fromEntries(changed.map((k) => [k, before[k]])) }, after: { method: b.method, ...Object.fromEntries(changed.map((k) => [k, plan[k]])) } });
    }
    return this.get(u, id);
  }

  /** Makes the calculated price the price of the bid and keeps the whole calculation for good. */
  @RequireFeature("bids", "edit")
  @Post("apply")
  async apply(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() raw: unknown) {
    const b = parse(body.extend({ version: z.number().int().optional(), reason: z.string().trim().max(500).optional(), confirm: z.boolean().default(false), /** The price the person saw */ price: z.string().max(30).optional() }), raw); this.need(u, b.method); const bid = await this.write(u, id);
    const plan = this.merge(u, b.method, this.svc.plan(b.method, bid.costSheet?.plans), b.plan); const built = await this.svc.build(bid, b.method, plan); const c = built.calc;
    if (built.problems.length || !c) throw new BadRequestException({ message: built.problems[0]?.text ?? "This price cannot be calculated yet", problems: built.problems });
    if (b.price !== undefined && !new Decimal(b.price || 0).eq(c.price)) throw new ConflictException("A rate changed while you were working. Check the new price and confirm it again.");
    if (new Decimal(c.quoted).lte(0)) throw new BadRequestException("The price is zero. Check the rates and quantities.");
    const prev = bid.pricingInput as unknown as QuoteInput | null; const byHand = (prev?.lines ?? []).filter((l) => !l.fromCosting && (!l.fromCard || l.ownPrice) && Number(l.value) > 0);
    if (!b.confirm && prev?.costing && prev.costing.method !== b.method) throw new ConflictException({ message: `This bid is priced with ${COST_METHODS[prev.costing.method]}. The new price replaces it. The earlier calculation stays in the history.`, confirm: true });
    if (!b.confirm && !prev?.costing && byHand.length) throw new ConflictException({ message: `${byHand.length === 1 ? "One price was" : `${byHand.length} prices were`} entered by hand on this bid. The new price replaces ${byHand.length === 1 ? "it" : "them"}.`, confirm: true });
    const limits = await this.svc.limits(bid.tenantId); const start = prev ?? { ...(await this.pricing.start(bid.tenantId, bid.clientId, bid.currency, bid.id)), currency: bid.currency, lines: [] };
    const lines = withFeasibility([...c.lines, ...(prev?.costing ? prev.lines.filter((l) => !l.fromCosting) : [])], bid.countries);
    const made = await this.prisma.$transaction(async (tx) => {
      // One at a time for each bid, so that two people cannot apply two prices at once.
      await tx.$queryRaw`SELECT id FROM "Bid" WHERE id = ${id} FOR UPDATE`;
      const fresh = await tx.bid.findUniqueOrThrow({ where: { id }, include: { countries: true, costSheet: true } });
      if (!OPEN_FOR_COSTING.includes(fresh.status) || basisOf(fresh) !== built.basis || (b.version !== undefined && (fresh.costSheet?.version ?? 0) !== b.version)) throw new ConflictException("Someone just changed this bid. Reload it and check the price again.");
      // An approval counts for the price it was given for, and only for that one.
      if (await invalidateApproval(tx, u, fresh, "The price changed in the costing")) fresh.status = "quotation_prepared";
      const number = ((await tx.costingVersion.aggregate({ where: { bidId: id }, _max: { number: true } }))._max.number ?? 0) + 1;
      const input: QuoteInput = { ...start, currency: bid.currency, lines, minMarginPercent: limits.minMargin, maxDiscountPercent: limits.maxDiscount, costing: { number, method: b.method, basis: built.basis }, exceptions: built.exceptions }; const result = calculateQuote(input);
      await tx.costingVersion.create({ data: { tenantId: bid.tenantId, bidId: id, number, method: b.method, plan: plan as object, calc: { ...c, exceptions: built.exceptions } as object, currency: bid.currency, costBase: c.costKnown ? c.costBase : null, price: c.price, basis: built.basis, reason: b.reason ?? null, createdById: u.id } });
      // The cost sheet, the reports and the profit figures read the same amounts.
      const sources = new Map<string, { id: string; kind: CostKind; label: string; total: Decimal }>();
      for (const r of c.rows) { const s = r.source; const k = s.type === "CARD" ? s.cardId : s.type === "VENDOR" ? s.quoteId : "hand"; const x = sources.get(k) ?? { id: k, kind: s.type === "VENDOR" ? "VENDOR" : "RATE_CARD", label: s.type === "CARD" ? `${s.card} v${s.version}` : s.type === "VENDOR" ? s.vendor : "Entered on the bid", total: new Decimal(0) }; x.total = x.total.add(r.total).add(c.charges.filter((h) => h.keys[0] === r.key).reduce((a, h) => a.add(h.amount), new Decimal(0))); sources.set(k, x); }
      const items = [...[...sources.values()].map((x) => ({ id: x.id, kind: x.kind, label: x.label, quantity: "1", unitCost: x.total.toFixed(2), currency: bid.currency })), ...c.expenses.map((e) => ({ id: e.id, kind: e.kind, label: e.label, quantity: "1", unitCost: e.total, currency: bid.currency }))];
      const sheet = { method: b.method, plans: { ...((fresh.costSheet?.plans as object) ?? {}), [b.method]: plan } as object, currency: bid.currency, updatedById: u.id, ...(c.costKnown ? { items: items as object[], contingencyPercent: plan.contingencyPercent, totalCost: c.costBase, rates: {} } : {}) };
      await tx.costSheet.upsert({ where: { bidId: id }, create: { ...sheet, bidId: id, tenantId: bid.tenantId }, update: { ...sheet, version: { increment: 1 } } });
      const status = ["draft", "under_analysis", "procurement_pending"].includes(fresh.status) ? "quotation_prepared" : fresh.status;
      await tx.bid.update({ where: { id }, data: { pricingInput: input as object, pricingResult: result as object, quotedValue: result.grandTotal, status } });
      if (status !== fresh.status) await recordBidStatus(tx, { bidId: id, from: fresh.status, to: status, byId: u.id, note: `Priced with ${COST_METHODS[b.method]}` });
      // "Accepted for costing" is true for the quotations in this price and for no others.
      const taken = b.method === "VENDOR" ? [...new Set(c.rows.flatMap((r) => (r.source.type === "VENDOR" ? [r.source.inviteId] : [])))] : [];
      await tx.vendorInvite.updateMany({ where: { vendorRfq: { bidId: id }, /* a vendor selected for the request stays selected, whatever the price is made of */ selections: { none: { cancelledAt: null } }, status: "SELECTED", id: { notIn: taken } }, data: { status: "QUOTED" } }); if (taken.length) await tx.vendorInvite.updateMany({ where: { id: { in: taken } }, data: { status: "SELECTED", phase: null, phaseAt: null } });
      return { number, result };
    });
    await recordCosting(this.prisma, bid, u.id);
    await this.audit.log(u, "costing.applied", { entityType: "bid", entityId: id, rfqId: bid.rfqId, before: { quotedValue: bid.quotedValue?.toString() ?? null, costing: prev?.costing ?? null }, after: { method: b.method, version: made.number, costBase: c.costKnown ? c.costBase : null, markup: c.markup, price: c.price, grandTotal: made.result.grandTotal, exceptions: built.exceptions, reason: b.reason ?? null } });
    return { number: made.number, result: redactQuote(made.result as QuoteResult, { viewPurchaseCosts: can(u, "view_costs"), viewMargins: can(u, "view_margins") }), state: await this.get(u, id) };
  }

  /** Back to prices typed on the bid. The present prices stay as a starting point, and every calculation stays in the history. */
  @RequireFeature("bids", "edit")
  @Post("release")
  async release(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const bid = await this.write(u, id); const input = bid.pricingInput as unknown as QuoteInput | null; if (!can(u, "view_selling")) throw new ForbiddenException("Your access does not include prices");
    if (input?.costing && !mayDo(u, "bid_markup", "edit")) throw new ForbiddenException("You do not have permission to change how the price is built");
    await this.prisma.$transaction(async (tx) => {
      if (input?.costing) await invalidateApproval(tx, u, bid, "The price was taken out of the costing");
      if (input?.costing) { const { costing: _c, exceptions: _e, ...rest } = input; const next = { ...rest, lines: rest.lines.map(({ fromCosting: _f, total: _t, ...l }) => l) }; await tx.bid.update({ where: { id }, data: { pricingInput: next as object, pricingResult: calculateQuote(next) as object } }); }
      await tx.costSheet.updateMany({ where: { bidId: id }, data: { method: null, version: { increment: 1 }, updatedById: u.id } }); await tx.vendorInvite.updateMany({ where: { vendorRfq: { bidId: id }, selections: { none: { cancelledAt: null } }, status: "SELECTED" }, data: { status: "QUOTED" } });
    });
    await this.audit.log(u, "costing.released", { entityType: "bid", entityId: id, rfqId: bid.rfqId, before: { costing: input?.costing ?? null } }); return this.get(u, id);
  }

  /** Every step of one applied calculation, exactly as it was. */
  @Get("versions/:number")
  async one(@CurrentUser() u: AuthUser, @Param("id") id: string, @Param("number", ParseIntPipe) number: number) {
    await this.load(u, id); const v = await this.prisma.costingVersion.findUnique({ where: { bidId_number: { bidId: id, number } } }); if (!v) throw new NotFoundException("Version not found"); this.need(u, v.method as CostMethod);
    const by = await this.prisma.user.findUnique({ where: { id: v.createdById }, select: { name: true } }); const calc = v.calc as unknown as CostCalc & { exceptions?: string[] };
    return { number, at: v.createdAt, by: by?.name ?? null, reason: v.reason, price: v.price.toString(), currency: v.currency, ...this.show(u, v.method as CostMethod, { calc, plan: v.plan as unknown as CostPlan, exceptions: calc.exceptions ?? [], scenarios: [] }) };
  }

  /** No card fits: asks the people who look after the rate cards to add one. */
  @Post("request-card")
  @HttpCode(200)
  async ask(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() raw: unknown) {
    const b = parse(z.object({ note: z.string().trim().max(1000).optional() }), raw ?? {}); const bid = await this.load(u, id); this.need(u, "MANUAL"); rateLimit(`rate-card-request:${u.id}:${id}`, 3, 60 * 60_000, "You have already asked for a rate card for this bid. Please give your team a little time.");
    const missing = (await this.svc.build(bid, "MANUAL", this.svc.plan("MANUAL", bid.costSheet?.plans))).problems.map((p) => p.text).slice(0, 5).join(". ");
    const people = (await this.prisma.user.findMany({ where: { tenantId: bid.tenantId, status: "ACTIVE", deletedAt: null, role: { in: ["SUPER_ADMIN", "ADMIN"] }, id: { not: u.id } }, select: { id: true } })).map((x) => x.id);
    await this.notify.send(people, { category: "approval", type: "ratecard.requested", params: { name: u.name, ref: bid.ref, missing, note: b.note ?? "" }, link: `/rate-cards`, tenantId: bid.tenantId });
    await this.audit.log(u, "ratecard.requested", { entityType: "bid", entityId: id, rfqId: bid.rfqId, details: { missing, note: b.note } }); return { ok: true, asked: people.length };
  }
}
export type { CostingBid };
