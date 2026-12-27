/**
 * How the price of a bid is worked out: from a rate card (Manual Pricing) or from vendor quotations (Vendor-Assisted
 * Pricing). Both ways end in the same steps: base cost, own expenses, contingency, profit, price before tax. Discount,
 * client charges, tax and advance follow in the pricing engine (pricing.ts), which the PDF, the approval and the e-mail use.
 *
 * Nothing here invents a figure: a rate that is not on a card or a quotation stays missing and is named.
 */
import Decimal from "decimal.js";
import { currencyDecimals, PricingError, type LineInput } from "./pricing";
import { COST_KINDS, type CostKind } from "./bidOps";
import { SCOPE_LABEL, SCOPE_PRIORITY, type RateCardScope } from "./rateCards";
import { countryByCode } from "./countries";
import { rateKeysFor } from "./catalogue";

export const COST_METHODS = { MANUAL: "Manual Pricing", VENDOR: "Vendor-Assisted Pricing" } as const;
export type CostMethod = keyof typeof COST_METHODS;
/** SELLING: the card holds what clients pay. COST: it holds the own cost, and the profit is added on the bid. */
export const CARD_BASIS = { SELLING: "Selling prices", COST: "Own cost, profit is added on the bid" } as const;
export type CardBasis = keyof typeof CARD_BASIS;
export const COMPLEXITY = { LOW: "Low", MEDIUM: "Medium", HIGH: "High" } as const;
export type Complexity = keyof typeof COMPLEXITY;

// ------------------------------------------------------------------ Which card fits
type Range = { min?: number | null; max?: number | null };
/** What a card is meant for. An empty list or range means "any". */
export interface CardMatch {
  countries?: string[]; methodologies?: string[]; industries?: string[]; clientCategories?: string[]; projectTypes?: string[]; businessUnits?: string[];
  loi?: Range | null; ir?: Range | null; sample?: Range | null;
}
export const CARD_CRITERIA = {
  scope: "Client agreement", service: "Service", country: "Country", methodology: "Methodology", industry: "Industry", clientCategory: "Client category", projectType: "Project type", businessUnit: "Business unit", currency: "Currency",
  loi: "Interview length (LOI)", ir: "Incidence rate (IR)", sample: "Sample size",
} as const;
export type CardCriterion = keyof typeof CARD_CRITERIA;
/** The criteria an organisation can put in its own order. The ranges only decide whether a card fits at all. */
export const DEFAULT_CARD_ORDER: CardCriterion[] = ["scope", "service", "country", "methodology", "industry", "clientCategory", "projectType", "businessUnit", "currency"];
export interface BidFacts { country: string; service?: string | null; methodology?: string | null; industries: string[]; clientCategory?: string | null; projectType?: string | null; businessUnit?: string | null; currency: string; loi?: number | null; ir?: number | null; sample?: number | null }
export interface MatchableCard { id: string; name: string; scope: RateCardScope; service: string | null; currency: string; match?: CardMatch | null; priority?: number }
export interface CardReason { criterion: CardCriterion; state: "match" | "any" | "no" | "missing"; text: string }

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const listed = (list: string[] | undefined, v: string[]): "match" | "any" | "no" | "missing" => (!list?.length ? "any" : !v.length ? "missing" : list.some((x) => v.some((y) => same(x, y))) ? "match" : "no");
const ranged = (r: Range | null | undefined, v: number | null | undefined): "match" | "any" | "no" | "missing" => (!r || (r.min == null && r.max == null) ? "any" : v == null ? "missing" : (r.min == null || v >= r.min) && (r.max == null || v <= r.max) ? "match" : "no");
const span = (r?: Range | null) => (r?.min != null && r.max != null ? `${r.min} to ${r.max}` : r?.min != null ? `from ${r.min}` : `up to ${r?.max}`);

/** Whether a card may be used for one part of a bid, with a reason for every criterion a person can check. */
export function matchCard(c: MatchableCard, f: BidFacts): { fits: boolean; reasons: CardReason[]; missing: string[] } {
  const m = c.match ?? {}; const reasons: CardReason[] = [];
  const add = (criterion: CardCriterion, state: CardReason["state"], yes: string, own?: string) => { reasons.push({ criterion, state, text: state === "any" ? `Any ${CARD_CRITERIA[criterion].toLowerCase()}` : state === "missing" ? `The bid does not say the ${CARD_CRITERIA[criterion].toLowerCase()}` : state === "no" ? `Only for ${own}` : yes }); };
  const of = (v?: string | null) => (v ? v.split(",").map((x) => x.trim()).filter(Boolean) : []);
  add("scope", "match", SCOPE_LABEL[c.scope]);
  add("service", !c.service ? "any" : rateKeysFor(f.service ?? "").includes(c.service) ? "match" : "no", "Made for this service", "another service");
  add("country", listed(m.countries, [f.country]), countryByCode(f.country)?.name ?? f.country, (m.countries ?? []).slice(0, 6).map((x) => countryByCode(x)?.name ?? x).join(", "));
  add("methodology", listed(m.methodologies, of(f.methodology)), f.methodology ?? "", m.methodologies?.join(", "));
  add("industry", listed(m.industries, f.industries), f.industries.join(", "), m.industries?.join(", "));
  add("clientCategory", listed(m.clientCategories, of(f.clientCategory)), f.clientCategory ?? "", m.clientCategories?.join(", "));
  add("projectType", listed(m.projectTypes, of(f.projectType)), f.projectType ?? "", m.projectTypes?.join(", "));
  add("businessUnit", listed(m.businessUnits, of(f.businessUnit)), f.businessUnit ?? "", m.businessUnits?.join(", "));
  // Another currency never rules a card out: it is converted with the stored rate, and a card in the bid's currency is preferred.
  reasons.push({ criterion: "currency", state: c.currency === f.currency ? "match" : "any", text: c.currency === f.currency ? c.currency : `${c.currency}, converted to ${f.currency}` });
  add("loi", ranged(m.loi, f.loi), `${f.loi} minutes`, `${span(m.loi)} minutes`); add("ir", ranged(m.ir, f.ir), `${f.ir}%`, `${span(m.ir)}%`); add("sample", ranged(m.sample, f.sample), String(f.sample), span(m.sample));
  return { fits: reasons.every((r) => r.state === "match" || r.state === "any"), reasons, missing: reasons.filter((r) => r.state === "missing").map((r) => CARD_CRITERIA[r.criterion]) };
}
/** Best card first: criterion by criterion in the organisation's order, then the card's own priority. */
export function rankCards<T extends MatchableCard>(cards: T[], f: BidFacts, order: CardCriterion[] = DEFAULT_CARD_ORDER): { card: T; reasons: CardReason[]; missing: string[]; fits: boolean }[] {
  const full = [...order.filter((x) => DEFAULT_CARD_ORDER.includes(x)), ...DEFAULT_CARD_ORDER.filter((x) => !order.includes(x))];
  const rows = cards.map((card) => ({ card, ...matchCard(card, f) }));
  const points = (r: (typeof rows)[number], c: CardCriterion) => (c === "scope" ? SCOPE_PRIORITY.length - SCOPE_PRIORITY.indexOf(r.card.scope) : r.reasons.find((x) => x.criterion === c)?.state === "match" ? 1 : 0);
  return rows.sort((a, b) => { if (a.fits !== b.fits) return a.fits ? -1 : 1; for (const c of full) { const d = points(b, c) - points(a, c); if (d) return d; } return (b.card.priority ?? 0) - (a.card.priority ?? 0); });
}

// ------------------------------------------------------------------ Charges and discounts of a card
export const RULE_PER = { UNIT: "Per unit (interview, group, complete)", COUNTRY: "Per country", PROJECT: "Per project", PERCENT: "Percent of the amount" } as const;
export type RulePer = keyof typeof RULE_PER;
/** A charge or discount on top of the rates. Conditions that are empty always apply; several quantity ranges make a scale. */
export interface CardRule {
  id: string; label: string; kind: "CHARGE" | "DISCOUNT"; per: RulePer; amount: string;
  countries?: string[]; loi?: Range | null; ir?: Range | null; qty?: Range | null; complexity?: Complexity | null;
}
/** Mistakes in the rules of a card, before it can be approved. */
export function cardRuleProblems(rules: CardRule[]): string[] {
  const out: string[] = [];
  rules.forEach((r, i) => {
    const n = r.label.trim() || `Rule ${i + 1}`;
    if (!r.label.trim()) out.push(`${n}: give it a name`);
    if (!/^\d+(\.\d+)?$/.test(r.amount)) out.push(`${n}: enter an amount`);
    if (r.kind === "DISCOUNT" && r.per === "PERCENT" && Number(r.amount) > 100) out.push(`${n}: a discount can be at most 100%`);
    for (const [k, v] of [["LOI", r.loi], ["IR", r.ir], ["quantity", r.qty]] as const) if (v?.min != null && v.max != null && v.min > v.max) out.push(`${n}: the ${k} range starts after it ends`);
  });
  return out;
}

// ------------------------------------------------------------------ Rows, expenses, profit
export interface CardSource { type: "CARD"; cardId: string; card: string; version: number; basis: CardBasis; rule: string; estimated: boolean; currency: string; rate: string; /** Card currency to bid currency */ fx: string }
export interface VendorSource { type: "VENDOR"; inviteId: string; quoteId: string; version: number; vendorId: string; vendor: string; reference: string | null; description: string; currency: string; rate: string; fx: string; tax?: string | null; paymentTerms?: string | null; deliveryTimeline?: string | null }
export interface HandSource { type: "HAND"; note: string }
export type RowSource = CardSource | VendorSource | HandSource;
export interface CostRow {
  key: string; /** What the client may read: never a vendor's name */ label: string; country?: string; group?: string; component?: "quantitative" | "qualitative" | "other"; service?: string | null; unit?: string;
  methodology?: string | null; loi?: number | null; ir?: number | null; quantity: string; rate: string; source: RowSource;
}
/** A change by hand on what the card or quotation says. Kept with the original value, the reason and the person. */
export interface Adjustment { key: string; field: "rate" | "quantity"; value: string; reason: string; original?: string | null; byId?: string; by?: string; at?: string; approval?: "NOT_NEEDED" | "NEEDED" }
export interface Expense { id: string; kind: CostKind; label: string; amount: string; /** Percent of the base cost instead of an amount */ percent?: boolean }
export const MARKUP_TYPES = { markup: "Markup on the cost (%)", margin: "Target gross margin (% of the price)", fixed: "Fixed markup (amount)" } as const;
export type MarkupType = keyof typeof MARKUP_TYPES;
export interface Markup { type: MarkupType; value: string }
export interface Scenario { id: string; name: string; markup: Markup; contingencyPercent?: string }
/** What a person decided for one way of pricing. */
export interface CostPlan {
  /** Card chosen by a person for a part of the bid, or "*" for all of it */
  cards: Record<string, string>; complexity: Complexity | null; adjustments: Adjustment[];
  /** Quotations taken over, and which of their items (empty: all) */
  quotes: { quoteId: string; items?: string[] }[]; vendorTax: boolean;
  expenses: Expense[]; contingencyPercent: string; markup: Markup; scenarios: Scenario[]; /** One price for the whole project instead of a price for each part */ single: boolean; notes?: string;
}
export const emptyPlan = (_method: CostMethod): CostPlan => ({ cards: {}, complexity: null, adjustments: [], quotes: [], vendorTax: false, expenses: [], contingencyPercent: "0", markup: { type: "markup", value: "0" }, scenarios: [], single: false });

export interface CostCalcRow extends CostRow { total: string; sourceRate: string; changed: (Adjustment & { difference: string; percent: string | null })[] }
export interface CalcCharge { id: string; label: string; kind: "CHARGE" | "DISCOUNT" | "MINIMUM" | "TAX"; card: string; logic: string; amount: string; keys: string[] }
export interface CostCalc {
  currency: string; decimals: number; rows: CostCalcRow[]; charges: CalcCharge[]; expenses: (Expense & { total: string })[];
  /** Rates times quantities, before charges */ rowsTotal: string; /** What was bought or taken from the card, with its charges */ base: string; expensesTotal: string; contingency: string; costBase: string;
  markup: Markup & { amount: string; percent: string | null; margin: string | null }; price: string;
  /** False while a card holds selling prices: the own cost, and so the profit, is not known */ costKnown: boolean;
  lines: LineInput[]; /** Difference between the price above and unit prices times quantities */ rounding: string; quoted: string;
}

const D = (v: string | number | null | undefined) => new Decimal(v === "" || v == null ? 0 : v);
const inside = (r: Range | null | undefined, v: number | null | undefined) => !r || (r.min == null && r.max == null) || (v != null && (r.min == null || v >= r.min) && (r.max == null || v <= r.max));
const applies = (r: CardRule, x: CostRow, qty: Decimal, complexity: Complexity | null) => (!r.countries?.length || (!!x.country && r.countries.includes(x.country))) && inside(r.loi, x.loi) && inside(r.ir, x.ir) && inside(r.qty, qty.toNumber()) && (!r.complexity || r.complexity === complexity);

/** The amount of profit on a cost. Margin is a share of the price, so price = cost / (1 - margin). */
export function profitOn(cost: Decimal, m: Markup): Decimal {
  const v = D(m.value); if (v.isNeg()) throw new PricingError("The markup cannot be negative");
  if (m.type === "fixed") return v;
  if (m.type === "markup") return cost.mul(v).div(100);
  if (v.gte(100)) throw new PricingError("Gross margin must be below 100%");
  return cost.div(new Decimal(1).sub(v.div(100))).sub(cost);
}

export interface CostingInput {
  currency: string; plan: Pick<CostPlan, "adjustments" | "expenses" | "contingencyPercent" | "markup" | "complexity" | "single" | "vendorTax">; rows: CostRow[]; projectLabel?: string;
  /** Rules and minimum charge of the cards in use, in the currency of the bid */
  cards?: Record<string, { name: string; rules: CardRule[]; minimum: string | null; fx: string }>;
  /** Charges and tax of the quotations in use, in the currency of the bid */
  quotes?: { quoteId: string; name: string; additional: string; tax: string }[];
}

/** The whole way from rates to the price before tax. Pure: the same input always gives the same figures. */
export function calculateCosting(i: CostingInput): CostCalc {
  const decimals = currencyDecimals(i.currency); const round = (d: Decimal) => d.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP); const fmt = (d: Decimal) => round(d).toFixed(decimals);
  if (!i.rows.length) throw new PricingError("There is nothing to price yet");
  const change = (key: string, field: Adjustment["field"]) => i.plan.adjustments.find((a) => a.key === key && a.field === field);
  const rows = i.rows.map((r) => {
    const rateBy = change(r.key, "rate"), qtyBy = change(r.key, "quantity"); const rate = D(rateBy?.value ?? r.rate), quantity = D(qtyBy?.value ?? r.quantity);
    if (rate.isNeg() || quantity.isNeg()) throw new PricingError(`${r.label}: a rate or quantity cannot be negative`);
    const note = (a: Adjustment | undefined, original: string) => (a ? [{ ...a, original, difference: D(a.value).sub(D(original)).toString(), percent: D(original).isZero() ? null : D(a.value).sub(D(original)).div(D(original)).mul(100).toDecimalPlaces(2).toString() }] : []);
    return { ...r, sourceRate: r.rate, rate: rate.toString(), quantity: quantity.toString(), sum: round(rate.mul(quantity)), changed: [...note(rateBy, r.rate), ...note(qtyBy, r.quantity)] };
  });
  // Each row carries its share of the charges, so that the price of every line covers what belongs to it.
  const share = new Map(rows.map((r) => [r.key, r.sum])); const charges: CalcCharge[] = [];
  const spread = (keys: string[], amount: Decimal) => {
    const base = keys.reduce((a, k) => a.add(share.get(k)!), D(0)); let left = amount;
    keys.forEach((k, n) => { const part = n === keys.length - 1 ? left : round(base.isZero() ? amount.div(keys.length) : amount.mul(share.get(k)!).div(base)); share.set(k, share.get(k)!.add(part)); left = left.sub(part); });
  };
  for (const [cardId, c] of Object.entries(i.cards ?? {})) {
    const mine = rows.filter((r) => r.source.type === "CARD" && r.source.cardId === cardId); if (!mine.length) continue;
    let sum = mine.reduce((a, r) => a.add(r.sum), D(0));
    for (const rule of [...c.rules.filter((x) => x.kind === "CHARGE"), ...c.rules.filter((x) => x.kind === "DISCOUNT")]) {
      const hit = mine.filter((r) => applies(rule, r, D(r.quantity), i.plan.complexity)); if (!hit.length) continue;
      const own = D(rule.amount), one = rule.per === "PERCENT" ? own : own.mul(c.fx); const qty = hit.reduce((a, r) => a.add(r.quantity), D(0)); const from = hit.reduce((a, r) => a.add(rule.kind === "DISCOUNT" ? share.get(r.key)! : r.sum), D(0)); const lands = new Set(hit.map((r) => r.country ?? "")).size;
      let amount = round(rule.per === "UNIT" ? one.mul(qty) : rule.per === "COUNTRY" ? one.mul(lands) : rule.per === "PROJECT" ? one : from.mul(one).div(100));
      if (rule.kind === "DISCOUNT") amount = Decimal.min(amount, from).neg(); if (amount.isZero()) continue;
      const logic = rule.per === "UNIT" ? `${fmt(one)} × ${qty.toString()}` : rule.per === "COUNTRY" ? `${fmt(one)} × ${lands} ${lands === 1 ? "country" : "countries"}` : rule.per === "PROJECT" ? "Once for the project" : `${own.toString()}% of ${fmt(from)}`;
      charges.push({ id: `${cardId}:${rule.id}`, label: rule.label, kind: rule.kind, card: c.name, logic, amount: fmt(amount), keys: hit.map((r) => r.key) }); spread(hit.map((r) => r.key), amount); sum = sum.add(amount);
    }
    const min = c.minimum ? D(c.minimum) : null;
    if (min && sum.lt(min) && sum.gt(0)) { const amount = round(min.sub(sum)); charges.push({ id: `${cardId}:minimum`, label: "Minimum charge of the rate card", kind: "MINIMUM", card: c.name, logic: `${fmt(min)} at least, ${fmt(sum)} so far`, amount: fmt(amount), keys: mine.map((r) => r.key) }); spread(mine.map((r) => r.key), amount); }
  }
  for (const q of i.quotes ?? []) {
    const keys = rows.filter((r) => r.source.type === "VENDOR" && r.source.quoteId === q.quoteId).map((r) => r.key); if (!keys.length) continue;
    const add = (id: string, label: string, kind: "CHARGE" | "TAX", v: string, logic: string) => { const a = round(D(v)); if (a.lte(0)) return; charges.push({ id: `${q.quoteId}:${id}`, label, kind, card: q.name, logic, amount: fmt(a), keys }); spread(keys, a); };
    add("extra", "Additional charges of the vendor", "CHARGE", q.additional, "As quoted"); if (i.plan.vendorTax) add("tax", "Tax of the vendor", "TAX", q.tax, "Counted as cost, because it cannot be reclaimed");
  }
  const rowsTotal = rows.reduce((a, r) => a.add(r.sum), D(0)); const base = [...share.values()].reduce((a, x) => a.add(x), D(0));
  const expenses = i.plan.expenses.map((e) => { const t = round(e.percent ? base.mul(D(e.amount)).div(100) : D(e.amount)); if (t.isNeg()) throw new PricingError(`${e.label}: an expense cannot be negative`); return { ...e, total: fmt(t), t }; });
  const expensesTotal = expenses.reduce((a, e) => a.add(e.t), D(0)); const contingency = round(base.add(expensesTotal).mul(D(i.plan.contingencyPercent)).div(100)); const costBase = base.add(expensesTotal).add(contingency);
  const profit = round(profitOn(costBase, i.plan.markup)); const price = costBase.add(profit); const costKnown = rows.every((r) => r.source.type !== "CARD" || r.source.basis === "COST");
  const pct = (a: Decimal, b: Decimal) => (b.isZero() ? null : a.div(b).mul(100).toDecimalPlaces(2).toFixed(2));
  // What the client sees: the same parts, each with its share of the whole price.
  const factor = (of: Decimal) => (base.isZero() ? D(0) : of.div(base));
  // Rounded one after the other, so that the parts always add up to the price.
  let left = base, given = D(0);
  const line = (r: { key: string; label: string; country?: string; group?: string; component?: LineInput["component"]; quantity: string; share: Decimal; source?: string }): LineInput => {
    left = left.sub(r.share); const upTo = round(price.sub(left.mul(factor(price)))), total = upTo.sub(given); given = upTo;
    const qty = D(r.quantity).isZero() ? D(1) : D(r.quantity);
    return { id: `cost-${r.key}`, label: r.label.slice(0, 200), component: r.component ?? "other", ...(r.country ? { country: r.country } : {}), ...(r.group ? { group: r.group } : {}), quantity: qty.toString(), unitCost: costKnown ? r.share.mul(factor(costBase)).div(qty).toDecimalPlaces(6).toString() : null, method: "manual", value: round(r.share.mul(factor(price)).div(qty)).toString(), fromCosting: true, total: fmt(total), ...(r.source ? { rateSource: r.source } : {}) };
  };
  const lines = i.plan.single ? [line({ key: "all", label: i.projectLabel || "Research project", quantity: "1", share: base })] : rows.filter((r) => D(r.quantity).gt(0)).map((r) => line({ ...r, share: share.get(r.key)!, source: r.source.type === "CARD" ? `${r.source.card} v${r.source.version}` : r.source.type === "VENDOR" ? "Vendor quotation" : "Entered on the bid" }));
  const quoted = lines.reduce((a, l) => a.add(D(l.total!)), D(0));
  return {
    currency: i.currency, decimals, rows: rows.map(({ sum, ...r }) => ({ ...r, total: fmt(sum) })), charges, expenses: expenses.map(({ t: _t, ...e }) => e), rowsTotal: fmt(rowsTotal), base: fmt(base), expensesTotal: fmt(expensesTotal), contingency: fmt(contingency), costBase: fmt(costBase),
    markup: { ...i.plan.markup, amount: fmt(profit), percent: pct(profit, costBase), margin: pct(profit, price) }, price: fmt(price), costKnown, lines, rounding: fmt(quoted.sub(price)), quoted: fmt(quoted),
  };
}
/** The same costs with other profits, side by side. */
export function compareScenarios(i: CostingInput): { id: string; name: string; markup: Markup; costBase: string; profit: string; price: string; margin: string | null; percent: string | null }[] {
  return ((i.plan as CostPlan).scenarios ?? []).map((s) => { const c = calculateCosting({ ...i, plan: { ...i.plan, markup: s.markup, contingencyPercent: s.contingencyPercent ?? i.plan.contingencyPercent } }); return { id: s.id, name: s.name, markup: s.markup, costBase: c.costBase, profit: c.markup.amount, price: c.price, margin: c.markup.margin, percent: c.markup.percent }; });
}

// ------------------------------------------------------------------ Limits of the organisation
export interface CostLimits { /** Percent a rate may be changed by hand before somebody has to approve it. Null: no limit */ maxRateChange: string | null; /** Every change by hand needs approval */ approveChanges: boolean; cardOrder: CardCriterion[] }
export const DEFAULT_COST_LIMITS: CostLimits = { maxRateChange: null, approveChanges: false, cardOrder: DEFAULT_CARD_ORDER };
/** What an approver has to look at. Only for people inside: the texts name rates and margins. */
export function costingExceptions(c: CostCalc, l: CostLimits, minMargin?: string | number | null): string[] {
  const out: string[] = [];
  for (const r of c.rows) for (const a of r.changed) {
    const by = a.percent === null ? null : new Decimal(a.percent).abs(); const what = a.field === "rate" ? "rate" : "quantity"; const text = `${r.label}: the ${what} was changed from ${a.original} to ${a.value}${a.percent ? ` (${Number(a.percent) > 0 ? "+" : ""}${a.percent}%)` : ""}. ${a.reason}`;
    if (l.approveChanges || (a.field === "rate" && l.maxRateChange !== null && by && by.gt(l.maxRateChange))) out.push(text);
  }
  if (c.costKnown && minMargin != null && c.markup.margin !== null && new Decimal(c.markup.margin).lt(minMargin)) out.push(`The gross margin of ${c.markup.margin}% is below the minimum of ${minMargin}%`);
  return out;
}

/** What changed between two calculations of the same bid, row by row. */
export function compareCosting(a: CostCalc, b: CostCalc) {
  const keys = [...new Set([...a.rows, ...b.rows].map((r) => r.key))]; const of = (c: CostCalc, k: string) => c.rows.find((r) => r.key === k); const diff = (x: string, y: string) => new Decimal(y).sub(x).toFixed(Math.max(a.decimals, 2));
  return {
    rows: keys.flatMap((k) => { const x = of(a, k), y = of(b, k); if (x && y && x.rate === y.rate && x.quantity === y.quantity && x.total === y.total) return []; return [{ key: k, label: (y ?? x)!.label, before: x ? { rate: x.rate, quantity: x.quantity, total: x.total } : null, after: y ? { rate: y.rate, quantity: y.quantity, total: y.total } : null, difference: diff(x?.total ?? "0", y?.total ?? "0") }]; }),
    base: { before: a.base, after: b.base, difference: diff(a.base, b.base) }, price: { before: a.price, after: b.price, difference: diff(a.price, b.price) },
  };
}
/** Expenses a person can add in the costing. The vendor's and the card's own amounts are not in this list. */
export const EXPENSE_KINDS = (Object.keys(COST_KINDS) as CostKind[]).filter((k) => !["VENDOR", "RATE_CARD"].includes(k));

// ------------------------------------------------------------------ Vendor requests on a bid
export const REQUEST_STATES = {
  DRAFT: "Draft", READY: "Ready to Send", FAILED: "Not sent", SENT: "Sent", DELIVERED: "Delivered", AWAITING: "Awaiting Response", RESPONDED: "Response Received", QUOTED: "Quotation Submitted", CLARIFICATION: "Clarification Required",
  REVISED: "Revised Quotation Received", ACCEPTED: "Accepted for Costing", REJECTED: "Rejected", WITHDRAWN: "Withdrawn", OVERDUE: "Overdue", CANCELLED: "Cancelled",
} as const;
export type RequestState = keyof typeof REQUEST_STATES;
export interface RequestFacts { requestStatus: string; status: string; phase?: string | null; email: string; /** State of the last request e-mail (EmailLog) */ mail?: string | null; sent: boolean; viewed: boolean; quotes: number; dueAt: Date | string; cancelled: boolean }
/** Where one vendor stands. It follows from what really happened: an opened link is never a price, a sent e-mail is never "delivered" by itself. */
export function requestState(f: RequestFacts, now = new Date()): RequestState {
  if (f.cancelled || f.requestStatus === "CANCELLED") return "CANCELLED";
  if (f.status === "SELECTED") return "ACCEPTED";
  if (f.status === "DECLINED") return "WITHDRAWN";
  if (f.phase === "REJECTED" || (f.status === "NOT_SELECTED" && f.quotes > 0)) return "REJECTED";
  if (f.phase === "CLARIFICATION") return "CLARIFICATION";
  if (f.quotes) return f.quotes > 1 ? "REVISED" : "QUOTED";
  if (f.phase === "RESPONDED") return "RESPONDED";
  if (!f.sent) return f.mail === "FAILED" || f.mail === "BOUNCED" ? "FAILED" : f.mail === "DRAFT" ? "DRAFT" : f.email ? "READY" : "DRAFT";
  if (new Date(f.dueAt) < now) return "OVERDUE";
  if (f.mail === "FAILED" || f.mail === "BOUNCED") return "FAILED";
  if (f.viewed) return "AWAITING";
  return f.mail === "DELIVERED" ? "DELIVERED" : f.mail ? "SENT" : "AWAITING";
}

// ------------------------------------------------------------------ Quotations item by item
export interface QuoteItem { id: string; /** Service or part of the project */ service: string; description?: string; country?: string | null; quantity: string; unitRate: string }
export interface QuoteFigures { lines: { country: string; cpi?: string | number | null; setupFee?: string | number | null }[]; items?: QuoteItem[]; totalCost?: string | null; additionalCharges?: string | null; taxes?: string | null; taxPercent?: string | null; taxIncluded?: boolean; /** Taken off the price, not off the additional charges */ discount?: string | null }
export interface QuotePart { id: string; label: string; country: string | null; quantity: string; rate: string }
/**
 * A quotation in one form, whichever way it came in: items, prices per country, or one sum. When the prices include tax the
 * tax is taken out, so that quotations with and without tax can be compared and tax never ends up in the cost unseen.
 */
export function quoteFigures(q: QuoteFigures, needs: { country: string; sampleSize: number }[]): { parts: QuotePart[]; net: string; additional: string; tax: string; gross: string } | null {
  let parts: QuotePart[] = (q.items ?? []).map((x) => ({ id: x.id, label: [x.service, x.description].filter(Boolean).join(": "), country: x.country || null, quantity: x.quantity, rate: x.unitRate }));
  if (!parts.length && q.totalCost) parts = [{ id: "total", label: "Whole project", country: null, quantity: "1", rate: String(q.totalCost) }];
  if (!parts.length) parts = q.lines.flatMap((l) => (l.cpi == null || l.cpi === "" ? [] : [{ id: l.country, label: countryByCode(l.country)?.name ?? l.country, country: l.country, quantity: String(needs.find((n) => n.country === l.country)?.sampleSize || 1), rate: String(l.cpi) }, ...(Number(l.setupFee) > 0 ? [{ id: `${l.country}:setup`, label: `${countryByCode(l.country)?.name ?? l.country}: set-up`, country: l.country, quantity: "1", rate: String(l.setupFee) }] : [])]));
  if (!parts.length) return null;
  // A discount lowers every part by the same share, so that a part of a quotation carries its share too.
  const full = parts.reduce((a, p) => a.add(D(p.quantity).mul(D(p.rate))), D(0)); const off = Decimal.min(D(q.discount), full);
  if (off.gt(0)) parts = parts.map((p) => ({ ...p, rate: D(p.rate).mul(full.sub(off)).div(full).toDecimalPlaces(8).toString() }));
  const pct = D(q.taxPercent); const sum = off.gt(0) ? full.sub(off) : parts.reduce((a, p) => a.add(D(p.quantity).mul(D(p.rate))), D(0)); const extra = D(q.additionalCharges); let less = new Decimal(1);
  if (q.taxIncluded && sum.add(extra).gt(0)) less = pct.gt(0) ? new Decimal(1).div(pct.div(100).add(1)) : D(q.taxes).gt(0) ? sum.add(extra).sub(D(q.taxes)).div(sum.add(extra)) : new Decimal(1);
  if (!less.eq(1)) parts = parts.map((p) => ({ ...p, rate: D(p.rate).mul(less).toDecimalPlaces(8).toString() }));
  const net = sum.mul(less), additional = extra.mul(less); const tax = q.taxIncluded ? sum.add(extra).sub(net).sub(additional) : D(q.taxes).gt(0) ? D(q.taxes) : net.add(additional).mul(pct).div(100);
  return { parts, net: net.toFixed(2), additional: additional.toFixed(2), tax: tax.toFixed(2), gross: net.add(additional).add(tax).toFixed(2) };
}
