import Decimal from "decimal.js";

/**
 * Deterministic commercial pricing engine (spec sections 34-37).
 *
 * All money arithmetic uses decimal.js. AI never changes these numbers: it can only
 * suggest inputs, which a person must accept before they enter this engine.
 */

Decimal.set({ precision: 40, rounding: Decimal.ROUND_HALF_UP });

export type PricingMethod = "markup" | "margin" | "fixed_profit" | "manual";
export type Component = "quantitative" | "qualitative" | "other";

/** Written in the Feasibility column instead of a number. */
export const BEST_EFFORTS = "Best efforts";
export const PASS = "Pass";
/** A number of completes, "Best efforts" or "Pass" in one spelling; null when empty or not understood. */
export function readFeasibility(v: unknown): string | null {
  const t = String(v ?? "").trim().toLowerCase().replace(/[\s_]+|(?<=[a-z])-(?=[a-z])/g, " ");
  if (!t) return null;
  if (/^best efforts?( basis)?$/.test(t) || t === "be") return BEST_EFFORTS;
  if (/^(pass|no bid)$/.test(t)) return PASS;
  const n = Number(t.replace(/,/g, ""));
  return Number.isFinite(n) && n >= 0 ? String(Math.floor(n)) : null;
}
/** True for a country we do not quote ("Pass" or 0): it stays on the quotation and counts as zero. */
export const isPassed = (v: unknown) => { const f = readFeasibility(v); return f === PASS || f === "0"; };

export interface LineInput {
  id?: string;
  label: string;
  component?: Component;
  country?: string;
  /** Further target group of the country ("g2"), see bidFormats. Empty for the first one. */
  group?: string;
  quantity: string | number;
  /** Purchase or internal cost per unit. Null means the cost is not known yet. */
  unitCost?: string | number | null;
  method: PricingMethod;
  /** Percent for markup/margin, amount per unit for fixed_profit, unit price for manual. */
  value: string | number;
  /** True when the price came from an estimate rather than an approved rate. */
  estimated?: boolean;
  /** Source of the rate, e.g. "Client rate card v3" */
  rateSource?: string;
  /** Selling price taken from a rate card: it follows the card until somebody changes the line. */
  fromCard?: boolean;
  /** The purchase cost came from a vendor rate card too. */
  costFromCard?: boolean;
  /** Feasibility of the line's country: see readFeasibility. A passed line counts as zero and needs no price or cost. */
  feasibility?: string;
  /** Feasibility on the rate card, such as "230 to 250". Shown when nobody entered one for the country. */
  cardFeasibility?: string;
  /** Price a person entered instead of the card price. The line keeps following the card in everything else. */
  ownPrice?: string;
  /** The line comes from the costing of the bid (bidCosting.ts): its price is changed there, not here. */
  fromCosting?: boolean;
  /** Exact amount of a costing line, so that the parts add up to the agreed price although the unit price is rounded. Set by the server only. */
  total?: string;
}

/** Copies the feasibility of each country onto its price lines. */
export function withFeasibility(lines: LineInput[], countries: { country: string; values: unknown }[]): LineInput[] {
  const by = new Map(countries.map((c) => [c.country, readFeasibility((c.values as Record<string, unknown> | null)?.feasibility)]));
  const inGroup = new Map(countries.flatMap((c) => Object.entries(((c.values as Record<string, unknown> | null)?.groups ?? {}) as Record<string, Record<string, unknown> | null>).map(([g, v]) => [`${c.country}:${g}`, readFeasibility(v?.feasibility)] as const)));
  return lines.map((l) => {
    const { feasibility: _old, ...rest } = l;
    const f = l.country ? (l.group ? inGroup.get(`${l.country}:${l.group}`) : by.get(l.country)) : null;
    return f ? { ...rest, feasibility: f } : rest;
  });
}

export interface DiscountInput {
  label: string;
  type: "percent" | "fixed";
  value: string | number;
  /** Restrict the discount to one component (mixed-method bids). Omit for whole quote. */
  component?: Component;
}

export interface ChargeInput {
  label: string;
  amount: string | number;
  taxable?: boolean;
}

/** What the client pays before the work starts: a share of the grand total, or a fixed amount. */
export interface AdvanceInput {
  type: "percent" | "fixed";
  value: string | number;
}

export interface TaxInput {
  label: string;
  /** Percent, e.g. 18 for 18%. */
  rate: string | number;
}

export interface QuoteInput {
  currency: string;
  lines: LineInput[];
  discounts?: DiscountInput[];
  /** Project minimum fee (PMF): the least the client pays after discounts, before charges and tax. */
  minimumCharge?: string | number | null;
  /** The fee counts once for the whole project (default) or for each quoted country. */
  minimumPer?: "project" | "country";
  /** Countries with a fee of their own when the fee counts per country. */
  countryMinimums?: Record<string, string | number>;
  charges?: ChargeInput[];
  taxes?: TaxInput[];
  advance?: AdvanceInput | null;
  /** Thresholds used for warnings. */
  minMarginPercent?: string | number;
  maxDiscountPercent?: string | number;
  /** The costing the lines were made from, and what an approver has to look at in it. Set by the server only. */
  costing?: { number: number; method: "MANUAL" | "VENDOR"; basis: string } | null;
  exceptions?: string[];
}

export interface LineResult {
  id?: string;
  label: string;
  component: Component;
  country?: string;
  group?: string;
  quantity: string;
  unitPrice: string;
  lineTotal: string;
  unitCost: string | null;
  lineCost: string | null;
  lineProfit: string | null;
  lineMarginPercent: string | null;
  estimated: boolean;
  rateSource?: string;
  feasibility?: string;
}

export interface ComponentTotals {
  component: Component;
  subtotal: string;
  discount: string;
  net: string;
  cost: string | null;
}

export type WarningCode =
  | "BELOW_COST"
  | "LOW_MARGIN"
  | "EXCESSIVE_DISCOUNT"
  | "MISSING_COST"
  | "ESTIMATED_PRICE"
  | "MINIMUM_CHARGE_APPLIED"
  | "ADVANCE_LIMITED"
  | "COSTING_EXCEPTION"
  | "INVALID_INPUT";

export interface PricingWarning {
  code: WarningCode;
  message: string;
  lineId?: string;
  /** True when the warning needs a commercial approval exception. */
  requiresApproval: boolean;
}

export interface QuoteResult {
  currency: string;
  decimals: number;
  lines: LineResult[];
  components: ComponentTotals[];
  subtotal: string;
  discountTotal: string;
  discountedSubtotal: string;
  minimumChargeAdjustment: string;
  /** Which countries were raised to their minimum fee, and by how much. Only when the fee counts per country. */
  countryTopUps?: { country: string; amount: string }[];
  charges: { label: string; amount: string; taxable: boolean }[];
  taxableBase: string;
  taxes: { label: string; rate: string; amount: string }[];
  taxTotal: string;
  grandTotal: string;
  /** Absent on quotations saved before advance payments existed. `percent` is null for a fixed amount. */
  advance?: { percent: string | null; amount: string; balance: string } | null;
  /** Internal figures. Must be removed for users without cost/margin permission. */
  internal: {
    totalCost: string | null;
    grossProfit: string | null;
    grossMarginPercent: string | null;
    markupPercent: string | null;
  };
  warnings: PricingWarning[];
}

const ZERO_DECIMAL_CURRENCIES = new Set(["JPY", "KRW", "VND", "CLP", "ISK", "UGX", "XAF", "XOF", "PYG"]);
const THREE_DECIMAL_CURRENCIES = new Set(["BHD", "KWD", "OMR", "JOD", "TND", "LYD", "IQD"]);

export function currencyDecimals(currency: string): number {
  const c = currency.toUpperCase();
  if (ZERO_DECIMAL_CURRENCIES.has(c)) return 0;
  if (THREE_DECIMAL_CURRENCIES.has(c)) return 3;
  return 2;
}

export class PricingError extends Error {}

function dec(v: string | number | null | undefined, field: string): Decimal {
  if (v === null || v === undefined || v === "") throw new PricingError(`${field} is required`);
  let d: Decimal;
  try {
    d = new Decimal(v);
  } catch {
    throw new PricingError(`${field} is not a valid number`);
  }
  if (!d.isFinite()) throw new PricingError(`${field} is not a valid number`);
  return d;
}

/** Unit selling price from cost using the chosen method. Markup and margin are different things. */
export function unitPriceFor(method: PricingMethod, value: Decimal, unitCost: Decimal | null): Decimal {
  switch (method) {
    case "manual":
      return value;
    case "markup":
      if (!unitCost) throw new PricingError("Markup pricing needs a unit cost");
      // price = cost * (1 + markup%)
      return unitCost.mul(new Decimal(1).add(value.div(100)));
    case "margin": {
      if (!unitCost) throw new PricingError("Margin pricing needs a unit cost");
      // price = cost / (1 - margin%)
      if (value.gte(100)) throw new PricingError("Gross margin must be below 100%");
      return unitCost.div(new Decimal(1).sub(value.div(100)));
    }
    case "fixed_profit":
      if (!unitCost) throw new PricingError("Fixed-profit pricing needs a unit cost");
      return unitCost.add(value);
  }
}

/** Unit price as documents show it. A costing line gets up to three more decimals when unit x quantity would otherwise miss its exact total. */
function shownUnit(l: LineInput, qty: Decimal, total: Decimal, unit: Decimal, decimals: number): string {
  if (!l.fromCosting || l.total === undefined || qty.isZero()) return unit.toFixed(decimals);
  for (let d = decimals; d <= decimals + 3; d++) { const u = total.div(qty).toDecimalPlaces(d, Decimal.ROUND_HALF_UP); if (u.mul(qty).toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP).eq(total)) return u.toFixed(d); }
  return unit.toFixed(decimals);
}

export function calculateQuote(input: QuoteInput): QuoteResult {
  const decimals = currencyDecimals(input.currency);
  const round = (d: Decimal) => d.toDecimalPlaces(decimals, Decimal.ROUND_HALF_UP);
  const fmt = (d: Decimal) => round(d).toFixed(decimals);
  const pct = (d: Decimal) => d.toDecimalPlaces(2, Decimal.ROUND_HALF_UP).toFixed(2);
  const warnings: PricingWarning[] = [];

  if (!input.lines.length) throw new PricingError("A quotation needs at least one line");

  let costKnown = true;
  let totalCost = new Decimal(0);
  const lines: LineResult[] = input.lines.map((l, idx) => {
    if (isPassed(l.feasibility)) {
      const zero = new Decimal(0).toFixed(decimals);
      return { id: l.id, label: l.label, component: l.component ?? "other", country: l.country, ...(l.group ? { group: l.group } : {}), quantity: "0", unitPrice: zero, lineTotal: zero, unitCost: null, lineCost: zero, lineProfit: zero, lineMarginPercent: null, estimated: false, feasibility: l.feasibility };
    }
    const qty = dec(l.quantity, `Line ${idx + 1} quantity`);
    if (qty.isNeg()) throw new PricingError(`Line ${idx + 1} quantity cannot be negative`);
    const value = dec(l.value, `Line ${idx + 1} value`);
    const unitCost = l.unitCost === null || l.unitCost === undefined || l.unitCost === "" ? null : dec(l.unitCost, `Line ${idx + 1} unit cost`);
    if (unitCost && unitCost.isNeg()) throw new PricingError(`Line ${idx + 1} unit cost cannot be negative`);
    // Unit price is rounded to currency precision so that every document shows unit x qty = total. Costing lines carry their exact total.
    const unitPrice = round(unitPriceFor(l.method, value, unitCost));
    if (unitPrice.isNeg()) throw new PricingError(`Line ${idx + 1} price cannot be negative`);
    const lineTotal = round(l.fromCosting && l.total !== undefined ? dec(l.total, `Line ${idx + 1} total`) : unitPrice.mul(qty));
    let lineCost: Decimal | null = null;
    let lineProfit: Decimal | null = null;
    let lineMargin: Decimal | null = null;
    if (unitCost) {
      lineCost = round(unitCost.mul(qty));
      totalCost = totalCost.add(lineCost);
      lineProfit = lineTotal.sub(lineCost);
      lineMargin = lineTotal.isZero() ? null : lineProfit.div(lineTotal).mul(100);
      if (unitPrice.lt(unitCost)) {
        warnings.push({ code: "BELOW_COST", message: `"${l.label}" is priced below cost`, lineId: l.id, requiresApproval: true });
      }
    } else {
      costKnown = false;
      warnings.push({ code: "MISSING_COST", message: `"${l.label}" has no cost, so margin cannot be checked`, lineId: l.id, requiresApproval: false });
    }
    if (l.estimated) {
      warnings.push({ code: "ESTIMATED_PRICE", message: `"${l.label}" uses an estimated, unverified price`, lineId: l.id, requiresApproval: true });
    }
    return {
      id: l.id,
      label: l.label,
      component: l.component ?? "other",
      country: l.country,
      ...(l.group ? { group: l.group } : {}),
      quantity: qty.toString(),
      unitPrice: shownUnit(l, qty, lineTotal, unitPrice, decimals),
      lineTotal: lineTotal.toFixed(decimals),
      unitCost: unitCost ? unitCost.toString() : null,
      lineCost: lineCost ? lineCost.toFixed(decimals) : null,
      lineProfit: lineProfit ? lineProfit.toFixed(decimals) : null,
      lineMarginPercent: lineMargin ? pct(lineMargin) : null,
      estimated: !!l.estimated,
      rateSource: l.rateSource,
      ...(l.feasibility || l.cardFeasibility ? { feasibility: l.feasibility ?? l.cardFeasibility } : {}),
    };
  });

  // Component subtotals
  const comps = new Map<Component, { subtotal: Decimal; discount: Decimal; cost: Decimal; costKnown: boolean }>();
  for (const l of lines) {
    const c = comps.get(l.component) ?? { subtotal: new Decimal(0), discount: new Decimal(0), cost: new Decimal(0), costKnown: true };
    c.subtotal = c.subtotal.add(l.lineTotal);
    if (l.lineCost === null) c.costKnown = false;
    else c.cost = c.cost.add(l.lineCost);
    comps.set(l.component, c);
  }
  const subtotal = lines.reduce((s, l) => s.add(l.lineTotal), new Decimal(0));

  // Discounts: component-specific first, then whole-quote, each in the order given.
  let discountTotal = new Decimal(0);
  const ordered = [...(input.discounts ?? [])].sort((a, b) => (a.component ? 0 : 1) - (b.component ? 0 : 1));
  for (const d of ordered) {
    const v = dec(d.value, `Discount "${d.label}"`);
    if (v.isNeg()) throw new PricingError(`Discount "${d.label}" cannot be negative`);
    if (d.component) {
      const c = comps.get(d.component);
      if (!c) throw new PricingError(`Discount "${d.label}" targets ${d.component}, which has no lines`);
      const base = c.subtotal.sub(c.discount);
      const amt = round(d.type === "percent" ? base.mul(v).div(100) : Decimal.min(v, base));
      c.discount = c.discount.add(amt);
      discountTotal = discountTotal.add(amt);
    } else {
      const base = subtotal.sub(discountTotal);
      const amt = round(d.type === "percent" ? base.mul(v).div(100) : Decimal.min(v, base));
      // spread whole-quote discount across components proportionally for component reporting
      let remaining = amt;
      const entries = [...comps.entries()];
      entries.forEach(([, c], i) => {
        const net = c.subtotal.sub(c.discount);
        const share = i === entries.length - 1 ? remaining : base.isZero() ? new Decimal(0) : round(amt.mul(net).div(base));
        c.discount = c.discount.add(share);
        remaining = remaining.sub(share);
      });
      discountTotal = discountTotal.add(amt);
    }
  }
  const discountedSubtotal = subtotal.sub(discountTotal);

  if (input.maxDiscountPercent !== undefined && !subtotal.isZero()) {
    const discPct = discountTotal.div(subtotal).mul(100);
    if (discPct.gt(dec(input.maxDiscountPercent, "Maximum discount"))) {
      warnings.push({ code: "EXCESSIVE_DISCOUNT", message: `Discount of ${pct(discPct)}% is above the allowed ${input.maxDiscountPercent}%`, requiresApproval: true });
    }
  }

  // Project minimum fee. A quotation where every country is passed has nothing to raise.
  let minAdj = new Decimal(0);
  const countryTopUps: { country: string; amount: Decimal }[] = [];
  const given = (v: unknown): v is string | number => v !== undefined && v !== null && v !== "";
  const quoted = lines.filter((l) => !isPassed(l.feasibility));
  if (input.minimumPer === "country") {
    // Each country keeps its share of the discounts of its component.
    const nets = new Map<string, Decimal>();
    for (const l of quoted) {
      if (!l.country || new Decimal(l.quantity).isZero()) continue;
      const c = comps.get(l.component)!;
      const net = c.subtotal.isZero() ? new Decimal(0) : new Decimal(l.lineTotal).mul(c.subtotal.sub(c.discount)).div(c.subtotal);
      nets.set(l.country, (nets.get(l.country) ?? new Decimal(0)).add(net));
    }
    for (const [country, net] of nets) {
      const own = input.countryMinimums?.[country];
      const fee = given(own) ? own : input.minimumCharge;
      if (!given(fee)) continue;
      const amount = round(dec(fee, `Minimum fee for ${country}`).sub(net));
      if (amount.gt(0)) countryTopUps.push({ country, amount });
    }
    minAdj = countryTopUps.reduce((t, c) => t.add(c.amount), minAdj);
    if (countryTopUps.length) warnings.push({ code: "MINIMUM_CHARGE_APPLIED", message: `Project minimum fee applied for ${countryTopUps.map((c) => c.country).join(", ")} (+${fmt(minAdj)} ${input.currency})`, requiresApproval: false });
  } else if (given(input.minimumCharge) && quoted.length) {
    const min = dec(input.minimumCharge, "Project minimum fee");
    if (discountedSubtotal.lt(min)) {
      minAdj = round(min.sub(discountedSubtotal));
      warnings.push({ code: "MINIMUM_CHARGE_APPLIED", message: `Project minimum fee applied (+${fmt(minAdj)} ${input.currency})`, requiresApproval: false });
    }
  }

  const charges = (input.charges ?? []).map((c) => ({ label: c.label, amount: round(dec(c.amount, `Charge "${c.label}"`)), taxable: c.taxable !== false }));
  const chargeTotal = charges.reduce((s, c) => s.add(c.amount), new Decimal(0));
  const taxableCharges = charges.filter((c) => c.taxable).reduce((s, c) => s.add(c.amount), new Decimal(0));

  const taxableBase = discountedSubtotal.add(minAdj).add(taxableCharges);
  const taxes = (input.taxes ?? []).map((t) => {
    const rate = dec(t.rate, `Tax "${t.label}"`);
    if (rate.isNeg()) throw new PricingError(`Tax "${t.label}" cannot be negative`);
    return { label: t.label, rate: rate.toString(), amount: round(taxableBase.mul(rate).div(100)) };
  });
  const taxTotal = taxes.reduce((s, t) => s.add(t.amount), new Decimal(0));
  const netRevenue = discountedSubtotal.add(minAdj).add(chargeTotal);
  const grandTotal = netRevenue.add(taxTotal);

  let advance: NonNullable<QuoteResult["advance"]> | null = null;
  if (input.advance && !dec(input.advance.value, "Advance payment").isZero()) {
    const value = dec(input.advance.value, "Advance payment");
    const percent = input.advance.type === "percent";
    if (value.isNeg()) throw new PricingError("Advance payment cannot be negative");
    if (percent && value.gt(100)) throw new PricingError("Advance payment cannot be more than 100%");
    let amount = percent ? round(grandTotal.mul(value).div(100)) : round(value);
    if (amount.gt(grandTotal)) {
      amount = grandTotal;
      warnings.push({ code: "ADVANCE_LIMITED", message: "The advance payment is higher than the grand total, so it was limited to the grand total", requiresApproval: false });
    }
    advance = { percent: percent ? value.toString() : null, amount: fmt(amount), balance: fmt(grandTotal.sub(amount)) };
  }

  let grossProfit: Decimal | null = null;
  let grossMargin: Decimal | null = null;
  let markup: Decimal | null = null;
  if (costKnown) {
    grossProfit = netRevenue.sub(totalCost);
    grossMargin = netRevenue.isZero() ? null : grossProfit.div(netRevenue).mul(100);
    markup = totalCost.isZero() ? null : grossProfit.div(totalCost).mul(100);
    if (input.minMarginPercent !== undefined && grossMargin && grossMargin.lt(dec(input.minMarginPercent, "Minimum margin"))) {
      warnings.push({ code: "LOW_MARGIN", message: `Gross margin ${pct(grossMargin)}% is below the ${input.minMarginPercent}% minimum`, requiresApproval: true });
    }
    if (grossProfit.isNeg() && !warnings.some((w) => w.code === "BELOW_COST")) {
      warnings.push({ code: "BELOW_COST", message: "The quotation total is below cost", requiresApproval: true });
    }
  }

  for (const message of input.exceptions ?? []) warnings.push({ code: "COSTING_EXCEPTION", message, requiresApproval: true });

  return {
    currency: input.currency.toUpperCase(),
    decimals,
    lines,
    components: [...comps.entries()].map(([component, c]) => ({
      component,
      subtotal: fmt(c.subtotal),
      discount: fmt(c.discount),
      net: fmt(c.subtotal.sub(c.discount)),
      cost: c.costKnown ? fmt(c.cost) : null,
    })),
    subtotal: fmt(subtotal),
    discountTotal: fmt(discountTotal),
    discountedSubtotal: fmt(discountedSubtotal),
    minimumChargeAdjustment: fmt(minAdj),
    ...(countryTopUps.length ? { countryTopUps: countryTopUps.map((c) => ({ country: c.country, amount: fmt(c.amount) })) } : {}),
    charges: charges.map((c) => ({ label: c.label, amount: fmt(c.amount), taxable: c.taxable })),
    taxableBase: fmt(taxableBase),
    taxes: taxes.map((t) => ({ label: t.label, rate: t.rate, amount: fmt(t.amount) })),
    taxTotal: fmt(taxTotal),
    grandTotal: fmt(grandTotal),
    advance,
    internal: {
      totalCost: costKnown ? fmt(totalCost) : null,
      grossProfit: grossProfit ? fmt(grossProfit) : null,
      grossMarginPercent: grossMargin ? pct(grossMargin) : null,
      markupPercent: markup ? pct(markup) : null,
    },
    warnings,
  };
}

export interface CommercialVisibility {
  viewPurchaseCosts: boolean;
  viewMargins: boolean;
}

/**
 * Removes internal commercial values a user is not allowed to see.
 * The API applies this before any response, export or report leaves the server.
 */
export function redactQuote(result: QuoteResult, vis: CommercialVisibility): QuoteResult {
  const r: QuoteResult = JSON.parse(JSON.stringify(result));
  if (!vis.viewPurchaseCosts) {
    r.internal.totalCost = null;
    r.components.forEach((c) => (c.cost = null));
    r.lines.forEach((l) => {
      l.unitCost = null;
      l.lineCost = null;
    });
  }
  if (!vis.viewMargins) {
    r.internal.grossProfit = null;
    r.internal.grossMarginPercent = null;
    r.internal.markupPercent = null;
    r.lines.forEach((l) => {
      l.lineProfit = null;
      l.lineMarginPercent = null;
    });
  }
  if (!vis.viewPurchaseCosts || !vis.viewMargins) {
    r.warnings = r.warnings.filter((w) => w.code !== "BELOW_COST" && w.code !== "LOW_MARGIN" && w.code !== "MISSING_COST" && w.code !== "COSTING_EXCEPTION");
  }
  return r;
}

/** Client-facing view: never contains any internal figure or internal warning. */
export function clientFacingQuote(result: QuoteResult) {
  const r = redactQuote(result, { viewPurchaseCosts: false, viewMargins: false });
  return {
    currency: r.currency,
    lines: r.lines.map(({ label, component, country, group, quantity, unitPrice, lineTotal, feasibility }) => ({ label, component, country, ...(group ? { group } : {}), quantity, unitPrice, lineTotal, ...(feasibility ? { feasibility } : {}) })),
    components: r.components.map(({ component, subtotal, discount, net }) => ({ component, subtotal, discount, net })),
    subtotal: r.subtotal,
    discountTotal: r.discountTotal,
    minimumChargeAdjustment: r.minimumChargeAdjustment,
    ...(r.countryTopUps ? { countryTopUps: r.countryTopUps } : {}),
    charges: r.charges,
    taxes: r.taxes,
    taxTotal: r.taxTotal,
    grandTotal: r.grandTotal,
    advance: r.advance ?? null,
  };
}
