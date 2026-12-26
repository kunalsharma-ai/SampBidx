/**
 * Rate cards: client selling cards and vendor purchase cards (kept separate), slab lookup,
 * missing-rate handling, conflict detection and pricing priority (spec sections 26 to 28).
 */
import Decimal from "decimal.js";

export type RateCardKind = "CLIENT" | "VENDOR";
export type RateCardScope = "PROJECT" | "INDIVIDUAL" | "SHARED" | "GROUP" | "MASTER";
export type MissingRateRule = "exact" | "nearest" | "round_up" | "round_down" | "interpolate" | "manual";
export type PricingMode = "strict" | "hybrid" | "judgment";

export interface RateLine {
  id: string; country?: string | null; region?: string | null; audience?: string | null; component?: string | null; methodology?: string | null;
  loiMin?: number | null; loiMax?: number | null; irMin?: number | null; irMax?: number | null; minQty?: number | null; maxQty?: number | null;
  rate: string; unit?: string; note?: string;
  /** Audience segment on segment-wise cards, "Panel / Segment" */
  segment?: string | null;
  /** Number that can be delivered at this price, on the price list of a service */
  feasibility?: number | null;
}
export interface RateQuery { country: string; region?: string | null; audience?: string | null; component?: string | null; loi?: number | null; ir?: number | null; qty?: number | null }
export interface RateMatch { line: RateLine; rate: string; exact: boolean; estimated: boolean; method: MissingRateRule; explanation: string }

export const SCOPE_PRIORITY: RateCardScope[] = ["PROJECT", "INDIVIDUAL", "SHARED", "GROUP", "MASTER"];
export const SCOPE_LABEL: Record<RateCardScope, string> = { PROJECT: "Project-specific agreement", INDIVIDUAL: "Individual client rate card", SHARED: "Shared client rate card", GROUP: "Client group rate card", MASTER: "Company master rate card" };

const inRange = (v: number | null | undefined, min?: number | null, max?: number | null) => v == null || ((min == null || v >= min) && (max == null || v <= max));
const gap = (v: number | null | undefined, min?: number | null, max?: number | null) => (v == null ? 0 : min != null && v < min ? min - v : max != null && v > max ? v - max : 0);
const norm = (s?: string | null) => (s ?? "").trim().toLowerCase();

/** Lines that apply to the query's country (or all countries), audience and component. */
function candidates(lines: RateLine[], q: RateQuery) {
  return lines.filter((l) =>
    (!l.country || l.country.toUpperCase() === q.country.toUpperCase() || (!!l.region && norm(l.region) === norm(q.region))) &&
    (!l.audience || !q.audience || norm(q.audience).includes(norm(l.audience))) &&
    (!l.component || !q.component || norm(l.component) === norm(q.component)));
}

/** Finds the rate for a requirement. Only "exact" is binding; everything else is labelled estimated. */
export function lookupRate(lines: RateLine[], q: RateQuery, rule: MissingRateRule = "exact"): RateMatch | null {
  const c = candidates(lines, q);
  // Country-specific lines beat global ones
  const specific = (l: RateLine) => (l.country ? 0 : 1);
  const exact = c.filter((l) => inRange(q.loi, l.loiMin, l.loiMax) && inRange(q.ir, l.irMin, l.irMax) && inRange(q.qty, l.minQty, l.maxQty)).sort((a, b) => specific(a) - specific(b));
  if (exact[0]) return { line: exact[0], rate: new Decimal(exact[0].rate).toFixed(4), exact: true, estimated: false, method: "exact", explanation: `Exact slab match${exact[0].country ? ` for ${exact[0].country}` : " (all countries)"}` };
  if (rule === "exact" || rule === "manual" || !c.length) return null;
  const qtyOk = c.filter((l) => inRange(q.qty, l.minQty, l.maxQty));
  const pool = qtyOk.length ? qtyOk : c;
  if (rule === "interpolate" && q.loi != null) {
    const sorted = pool.filter((l) => l.loiMin != null && l.loiMax != null && inRange(q.ir, l.irMin, l.irMax)).sort((a, b) => (a.loiMin as number) - (b.loiMin as number));
    const below = [...sorted].reverse().find((l) => (l.loiMax as number) < (q.loi as number));
    const above = sorted.find((l) => (l.loiMin as number) > (q.loi as number));
    if (below && above) {
      const x0 = below.loiMax as number, x1 = above.loiMin as number;
      const r = new Decimal(below.rate).plus(new Decimal(above.rate).minus(below.rate).mul(((q.loi as number) - x0) / (x1 - x0)));
      return { line: above, rate: r.toFixed(4), exact: false, estimated: true, method: "interpolate", explanation: `Interpolated between LOI ${below.loiMin}-${below.loiMax} and ${above.loiMin}-${above.loiMax}` };
    }
  }
  const scored = pool.map((l) => ({ l, d: gap(q.loi, l.loiMin, l.loiMax) * 2 + gap(q.ir, l.irMin, l.irMax), up: (q.loi == null || l.loiMin == null || l.loiMin >= q.loi || inRange(q.loi, l.loiMin, l.loiMax)) && (q.ir == null || l.irMax == null || l.irMax <= q.ir || inRange(q.ir, l.irMin, l.irMax)) }));
  let pick = scored;
  if (rule === "round_up") pick = scored.filter((s) => s.up);
  if (rule === "round_down") pick = scored.filter((s) => !s.up);
  const best = (pick.length ? pick : scored).sort((a, b) => a.d - b.d || specific(a.l) - specific(b.l))[0];
  if (!best) return null;
  const label = rule === "round_up" ? "Rounded up to the next slab" : rule === "round_down" ? "Rounded down to the previous slab" : "Nearest approved slab";
  return { line: best.l, rate: new Decimal(best.l.rate).toFixed(4), exact: false, estimated: true, method: rule === "interpolate" ? "nearest" : rule, explanation: `${label} (LOI ${best.l.loiMin ?? "any"}-${best.l.loiMax ?? "any"}, IR ${best.l.irMin ?? "any"}-${best.l.irMax ?? "any"})` };
}

export interface RateConflict { a: string; b: string; reason: string }
/** Overlapping slabs for the same country, audience and component with different rates. */
export function detectConflicts(lines: RateLine[]): RateConflict[] {
  const out: RateConflict[] = [];
  const overlap = (a1?: number | null, a2?: number | null, b1?: number | null, b2?: number | null) => (a1 ?? -Infinity) <= (b2 ?? Infinity) && (b1 ?? -Infinity) <= (a2 ?? Infinity);
  for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
    const a = lines[i], b = lines[j];
    if (norm(a.country) !== norm(b.country) || norm(a.audience) !== norm(b.audience) || norm(a.component) !== norm(b.component) || norm(a.methodology) !== norm(b.methodology) || norm(a.unit) !== norm(b.unit)) continue;
    if (!overlap(a.loiMin, a.loiMax, b.loiMin, b.loiMax) || !overlap(a.irMin, a.irMax, b.irMin, b.irMax) || !overlap(a.minQty, a.maxQty, b.minQty, b.maxQty)) continue;
    const same = new Decimal(a.rate).eq(b.rate);
    out.push({ a: a.id, b: b.id, reason: same ? `Duplicate slab for ${a.country || "all countries"}` : `Overlapping slabs for ${a.country || "all countries"} with different rates (${a.rate} and ${b.rate})` });
  }
  return out;
}

export interface CardForResolve { id: string; name: string; scope: RateCardScope; version: number; lines: RateLine[]; currency: string }
export interface ResolvedRate extends RateMatch { cardId: string; cardName: string; scope: RateCardScope; version: number; currency: string; source: string }

/** Applies the pricing priority: the most specific approved card with a usable rate wins. Strict mode only accepts exact matches. */
export function resolveRate(cards: CardForResolve[], q: RateQuery, mode: PricingMode = "hybrid", rule: MissingRateRule = "nearest"): ResolvedRate | null {
  const ordered = [...cards].sort((a, b) => SCOPE_PRIORITY.indexOf(a.scope) - SCOPE_PRIORITY.indexOf(b.scope));
  for (const c of ordered) {
    const m = lookupRate(c.lines, q, "exact");
    if (m) return { ...m, cardId: c.id, cardName: c.name, scope: c.scope, version: c.version, currency: c.currency, source: `${c.name} v${c.version}` };
  }
  if (mode === "strict") return null;
  for (const c of ordered) {
    const m = lookupRate(c.lines, q, rule);
    if (m) return { ...m, cardId: c.id, cardName: c.name, scope: c.scope, version: c.version, currency: c.currency, source: `${c.name} v${c.version} (estimated)` };
  }
  return null;
}

/** Parses CSV text (with a header row) into rate lines. Columns are matched by common names. */
export function parseRateCsv(text: string): { lines: RateLine[]; errors: { row: number; message: string }[] } {
  const rows = splitCsv(text);
  if (rows.length < 2) return { lines: [], errors: [{ row: 1, message: "The file needs a header row and at least one rate" }] };
  return rowsToLines(rows[0], rows.slice(1));
}

const HEAD: Record<string, keyof RateLine> = {
  country: "country", "country code": "country", region: "region", audience: "audience", target: "audience", component: "component", type: "component", methodology: "methodology", method: "methodology",
  "loi min": "loiMin", "loi from": "loiMin", "loi max": "loiMax", "loi to": "loiMax", "ir min": "irMin", "ir from": "irMin", "ir max": "irMax", "ir to": "irMax",
  "min qty": "minQty", "qty from": "minQty", "max qty": "maxQty", "qty to": "maxQty", rate: "rate", cpi: "rate", price: "rate", cost: "rate", unit: "unit", note: "note", notes: "note",
};
export function rowsToLines(header: string[], rows: string[][]) {
  const map = header.map((h) => HEAD[norm(h).replace(/[_()%]/g, " ").replace(/\s+/g, " ").trim()]);
  const lines: RateLine[] = [];
  const errors: { row: number; message: string }[] = [];
  if (!map.includes("rate")) return { lines, errors: [{ row: 1, message: "No rate, CPI or price column found" }] };
  rows.forEach((r, i) => {
    if (r.every((c) => !String(c ?? "").trim())) return;
    const l: Record<string, unknown> = { id: `r${i + 1}` };
    map.forEach((k, j) => {
      if (!k) return;
      const v = String(r[j] ?? "").trim();
      if (!v) return;
      if (["loiMin", "loiMax", "irMin", "irMax", "minQty", "maxQty"].includes(k)) { const n = Number(v.replace(/[%,]/g, "")); if (!isNaN(n)) l[k] = n; else errors.push({ row: i + 2, message: `${k} is not a number` }); }
      else if (k === "rate") { const n = v.replace(/[^0-9.]/g, ""); if (n && !isNaN(Number(n))) l.rate = n; else errors.push({ row: i + 2, message: "Rate is not a number" }); }
      else if (k === "country") l.country = v.length === 2 ? v.toUpperCase() : v;
      else l[k] = v;
    });
    if (l.rate) lines.push(l as unknown as RateLine);
  });
  return { lines, errors };
}

function splitCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const sep = (text.split("\n")[0].match(/;/g)?.length ?? 0) > (text.split("\n")[0].match(/,/g)?.length ?? 0) ? ";" : ",";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') q = false; else cell += ch; continue; }
    if (ch === '"') q = true; else if (ch === sep) { row.push(cell); cell = ""; } else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell); out.push(row); row = []; cell = ""; } else cell += ch;
  }
  if (cell || row.length) { row.push(cell); out.push(row); }
  return out;
}
