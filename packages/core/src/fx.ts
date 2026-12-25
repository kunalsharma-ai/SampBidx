import Decimal from "decimal.js";

/** 1 unit of a currency = `rate` units of the base currency. */
export interface FxRate { currency: string; rate: string; effectiveDate: string; source: string }
export interface FxTable { base: string; rates: Record<string, FxRate> }

/** Converts an amount into the base currency. Returns null when no rate is known (never guesses). */
export function toBase(amount: string | number | null | undefined, currency: string, t: FxTable): string | null {
  if (amount === null || amount === undefined || amount === "") return null;
  if (currency === t.base) return new Decimal(String(amount)).toFixed(2);
  const r = t.rates[currency];
  if (!r) return null;
  return new Decimal(String(amount)).mul(r.rate).toFixed(2);
}

/** Converts between two currencies through the base currency, unrounded. Null when a rate is missing. */
export function fxConvert(amount: string | number, from: string, to: string, t: FxTable): string | null {
  if (from === to) return String(amount);
  const a = from === t.base ? "1" : t.rates[from]?.rate, b = to === t.base ? "1" : t.rates[to]?.rate;
  return a && b && Number(b) > 0 ? new Decimal(String(amount)).mul(a).div(b).toString() : null;
}

/** Adds per-currency totals into one base-currency total and lists currencies that had no rate. */
export function convertTotals(totals: Record<string, string> | null | undefined, t: FxTable) {
  const missing: string[] = [];
  let sum = new Decimal(0);
  let oldest: string | null = null;
  for (const [cur, v] of Object.entries(totals ?? {})) {
    const c = toBase(v, cur, t);
    if (c === null) { missing.push(cur); continue; }
    sum = sum.add(c);
    const d = cur === t.base ? null : t.rates[cur]?.effectiveDate ?? null;
    if (d && (!oldest || d < oldest)) oldest = d;
  }
  return { base: t.base, total: sum.toFixed(2), missing, ratesAsOf: oldest, complete: missing.length === 0 };
}

/**
 * Parses the European Central Bank daily reference rates (EUR based) and re-bases them.
 * Returns 1 unit of each currency in `base` units.
 */
export function rebaseEcb(xml: string, base: string): { date: string; rates: Record<string, string> } {
  const date = /time=['"](\d{4}-\d{2}-\d{2})['"]/.exec(xml)?.[1];
  if (!date) throw new Error("The ECB answer did not contain a date");
  const eur: Record<string, Decimal> = { EUR: new Decimal(1) };
  for (const m of xml.matchAll(/currency=['"]([A-Z]{3})['"]\s+rate=['"]([0-9.]+)['"]/g)) eur[m[1]] = new Decimal(m[2]);
  if (Object.keys(eur).length < 5) throw new Error("The ECB answer did not contain rates");
  const b = eur[base];
  if (!b) throw new Error(`The ECB does not publish a rate for ${base}`);
  const out: Record<string, string> = {};
  // 1 X = (b / eur[X]) base
  for (const [cur, v] of Object.entries(eur)) if (cur !== base) out[cur] = b.div(v).toDecimalPlaces(10).toString();
  return { date, rates: out };
}
