/**
 * Price lists of services that are not sold per complete: focus groups, interviews, translation and so on.
 * One row is one price for a country and audience, with an optional range of duration, incidence and quantity, and a feasibility.
 */
import Decimal from "decimal.js";
import { bandField, formatByKey, GENERAL_FORMATS, type BidFormat, type PriceQuery } from "./bidFormats";
import { SCOPE_PRIORITY, type CardForResolve, type RateLine } from "./rateCards";
import { countryCode, parseBand } from "./rateSegments";

/** For a service the organisation added itself */
const general: BidFormat = { ...GENERAL_FORMATS.other, fields: ["methodology", "sampleSize", "duration", "audience"] };
const formatOfService = (service: string | null | undefined): BidFormat => formatByKey(service) ?? general;
const BAND = { duration: "Duration", days: "Days", loi: "LOI" } as const;

export interface ListColumn { k: keyof RateLine; label: string; num?: boolean }
/** Columns of a service's price list, on the screen and in the template file. */
export function listColumns(service: string | null | undefined): ListColumn[] {
  const x = formatOfService(service); const b = bandField(x); const n = (k: keyof RateLine, label: string): ListColumn => ({ k, label, num: true });
  return [{ k: "country", label: "Country" }, ...(x.fields.includes("audience") ? [{ k: "audience", label: "Audience" } as ListColumn] : []), ...(b ? [n("loiMin", `${BAND[b]} from`), n("loiMax", `${BAND[b]} to`)] : []), ...(x.fields.includes("ir") ? [n("irMin", "IR from"), n("irMax", "IR to")] : []),
    n("minQty", `${x.quantity.replace(/ \(N\)$/, "")} from`), n("maxQty", `${x.quantity.replace(/ \(N\)$/, "")} to`), { k: "rate", label: x.price }, n("feasibility", "Feasibility"), { k: "note", label: "Note" }];
}

type Meaning = keyof RateLine | "band" | "irBand" | "qtyBand";
/** What a column of an uploaded list can be, for a person who chooses it by hand. */
export function listTargets(service: string | null | undefined): { k: Meaning; label: string }[] {
  const x = formatOfService(service); const b = bandField(x); const qty = x.quantity.replace(/ \(N\)$/, "");
  return [...listColumns(service).flatMap((c): { k: Meaning; label: string }[] => (c.k === "minQty" ? [{ k: "qtyBand", label: `${qty} (range)` }, c] : c.k === "loiMin" && b ? [{ k: "band", label: `${BAND[b]} (range)` }, c] : c.k === "irMin" ? [{ k: "irBand", label: "IR (range)" }, c] : [c])),
    ...(service ? [] : ([{ k: "band", label: "LOI (range)" }, { k: "loiMin", label: "LOI from" }, { k: "loiMax", label: "LOI to" }, { k: "irBand", label: "IR (range)" }, { k: "irMin", label: "IR from" }, { k: "irMax", label: "IR to" }, { k: "region", label: "Region" }, { k: "component", label: "Component" }, { k: "methodology", label: "Methodology" }, { k: "unit", label: "Unit" }] as { k: Meaning; label: string }[]).filter((t) => !(b && ["band", "loiMin", "loiMax"].includes(t.k))))];
}

const key = (h: string) => h.trim().toLowerCase().replace(/[_()%*.:]/g, " ").replace(/\s+/g, " ").trim();
/** What a heading in somebody's own file means for this service; null when it is not known. */
function meaning(h: string, x: BidFormat, any = false): Meaning | null {
  const t = key(h.replace(/\((min|mins|minutes|days?|%)\.?\)/i, " ")); if (!t) return null;
  const end = /\b(from|min|minimum)$/.test(t) || /^(min|minimum|from)\b/.test(t) ? "Min" : /\b(to|max|maximum|up to)$/.test(t) || /^(max|maximum|up to)\b/.test(t) ? "Max" : "";
  const at = (min: keyof RateLine, max: keyof RateLine, both: "band" | "irBand" | "qtyBand") => (end === "Min" ? min : end === "Max" ? max : both);
  if (any && /^(region|component|type|methodology|method|unit)$/.test(t)) return t === "type" ? "component" : t === "method" ? "methodology" : (t as Meaning);
  if (/^(country|countries|market|country code)$/.test(t)) return "country";
  if (/^(note|notes|remark|remarks|comment|comments)$/.test(t)) return "note";
  if (/^(min |max )?(ir|incidence)\b/.test(t)) return at("irMin", "irMax", "irBand");
  if (/feasib/.test(t)) return "feasibility";
  if (/\b(price|rate|cpi|cpr|cost|fee|amount)\b/.test(t)) return "rate";
  if (/^(target )?(audience|respondent type|segment|target|target group)$/.test(t)) return "audience";
  if (/\bper\b/.test(t)) return null;
  if (new RegExp(`\\b(qty|quantity|number|no|sample|n|${x.unit[1]}|${x.unit[0]})\\b`).test(t)) return at("minQty", "maxQty", "qtyBand");
  if (/\b(duration|length|minutes|mins|loi|days?)\b/.test(t)) return at("loiMin", "loiMax", "band");
  return null;
}

export interface ListParse { lines: RateLine[]; errors: { row: number; message: string }[]; /** Headings that were not understood */ ignored: string[]; /** The headings of the file, and what each one was read as */ columns?: { head: string; as: Meaning | null }[] }
/**
 * Reads a price list from a table with a header row. Rows that cannot be understood are reported, never guessed.
 * `chosen` says by hand what a heading means ("" leaves the column out). Without a service it is a list for all surveys.
 */
export function parseServiceList(rows: string[][], service: string | null, chosen: Record<string, string> = {}): ListParse {
  const x = formatOfService(service); const errors: ListParse["errors"] = []; const lines: RateLine[] = []; const can = new Set<string>(listTargets(service).map((t) => t.k));
  const read = (h: string | undefined) => { const own = chosen[(h ?? "").trim()]; return own === undefined || (own && !can.has(own)) ? meaning(h ?? "", x, !service) : own === "" ? null : (own as Meaning); };
  const filled = (r: string[]) => r.filter((c) => (c ?? "").trim()).length;
  const at = rows.findIndex((r) => r.some((c) => read(c) === "rate") && filled(r) > 1);
  // Without a price column the first full row is shown as the header, so that a person can say which column holds the price.
  const top = at >= 0 ? at : rows.findIndex((r) => filled(r) > 1);
  const seen = new Set<string>(); const map = (rows[top] ?? []).map((h) => { const m = read(h); if (!m || seen.has(m)) return null; seen.add(m); return m; });
  const columns = (rows[top] ?? []).map((h, i) => ({ head: (h ?? "").trim(), as: map[i] })).filter((c) => c.head);
  if (at < 0) return { lines, errors: [{ row: 1, message: `No price column found. Name the columns ${listColumns(service).map((c) => c.label).join(", ")}.` }], ignored: [], columns };
  rows.slice(at + 1).forEach((r, i) => {
    const row = at + i + 2; if (!r.some((c) => (c ?? "").trim())) return;
    const l: RateLine = { id: `s${row}`, rate: "" }; let bad = "";
    map.forEach((k, j) => {
      const v = String(r[j] ?? "").trim(); if (!k || !v || bad) return;
      const whole = (t: string) => { const n = Number(t.replace(/[%,\s]/g, "")); return Number.isFinite(n) && n >= 0 ? n : null; };
      if (k === "country") { if (/^(all|any|global|all countries|worldwide)$/i.test(v)) return; const c = countryCode(v); if (c) l.country = c; else bad = `Unknown country "${v}"`; }
      else if (k === "audience") { if (!/^(all|any)$/i.test(v)) l.audience = v.slice(0, 200); }
      else if (k === "note") l.note = v.slice(0, 300);
      else if (k === "region" || k === "component" || k === "methodology" || k === "unit") l[k] = v.slice(0, k === "component" || k === "unit" ? 40 : 60);
      else if (k === "rate") { const t = v.replace(/[^\d.,-]/g, "").replace(/,(?=\d{3}(\D|$))/g, ""); if (/^\d+(\.\d+)?$/.test(t)) l.rate = t; else bad = `"${v}" is not a price`; }
      else if (k === "feasibility") { const n = whole(v); if (n === null) bad = `"${v}" is not a number for the feasibility`; else l.feasibility = Math.floor(n); }
      else if (k === "band" || k === "irBand" || k === "qtyBand") {
        const open = /^(\d[\d,]*)\s*\+$/.exec(v) ?? /^(?:from|over|above)\s*(\d[\d,]*)/i.exec(v); const b = open ? null : parseBand(v.replace(/,/g, "")); const one = whole(v.replace(/[a-z]+\.?$/i, ""));
        const [lo, hi] = open ? [whole(open[1]), null] : b ?? (one !== null ? [one, one] : [undefined, undefined]);
        if (lo === undefined) { bad = `"${v}" is not a range such as 60-90`; return; }
        if (k === "band") { l.loiMin = lo; l.loiMax = hi; } else if (k === "irBand") { l.irMin = lo; l.irMax = hi; } else { l.minQty = lo; l.maxQty = hi; }
      } else { const n = whole(v.replace(/\s*[a-z]+\.?$/i, "")); if (n === null) bad = `"${v}" is not a number`; else (l as unknown as Record<string, unknown>)[k] = n; }
    });
    if (!bad && !l.rate) bad = "This row has no price";
    if (!bad && [[l.loiMin, l.loiMax], [l.irMin, l.irMax], [l.minQty, l.maxQty]].some(([a, b]) => a != null && b != null && a > b)) bad = "A range starts above its end";
    if (bad) errors.push({ row, message: bad }); else lines.push(l);
  });
  return { lines, errors, ignored: columns.filter((c) => !c.as && chosen[c.head] !== "").map((c) => c.head), columns };
}

export interface ServicePrice { rate: string; currency: string; source: string; estimated: boolean; explanation: string; scope: CardForResolve["scope"]; feasibility: [number, number] | null }
/** Either a price, or what is missing on the bid to choose one: "audience", "band" (duration, days or LOI), "ir" or "qty". */
export type ServiceHit = { price: ServicePrice } | { missing: ("audience" | "band" | "ir" | "qty")[] } | null;
const norm = (v: string) => v.trim().toLowerCase().replace(/\s+/g, " ");
/** Rows for exactly this audience, else rows whose audience is named in it as whole words ("Physicians" for "Physicians, cardiology"). */
const forAudience = (rows: RateLine[], audience: string) => {
  const exact = rows.filter((l) => l.audience && norm(l.audience) === norm(audience)); if (exact.length) return exact;
  return rows.filter((l) => l.audience && ` ${norm(audience).replace(/[^\p{L}\p{N}]+/gu, " ")} `.includes(` ${norm(l.audience).replace(/[^\p{L}\p{N}]+/gu, " ")} `));
};
const dist = (v: number, lo?: number | null, hi?: number | null) => (lo != null && v < lo ? lo - v : hi != null && v > hi ? v - hi : 0);

/**
 * The price of a service for one country. The most specific card comes first, on a card a row for the country beats one for all countries,
 * and a row for the audience beats a general one. Outside all ranges the nearest row counts, marked as estimated.
 */
export function priceService(cards: CardForResolve[], q: PriceQuery, strict = false): ServiceHit {
  let missing: ServiceHit = null;
  for (const c of [...cards].sort((a, b) => SCOPE_PRIORITY.indexOf(a.scope) - SCOPE_PRIORITY.indexOf(b.scope))) {
    const here = c.lines.filter((l) => l.country?.toUpperCase() === q.country); const pool = here.length ? here : c.lines.filter((l) => !l.country);
    if (!pool.length) continue;
    const named = q.audience ? forAudience(pool, q.audience) : []; const open = pool.filter((l) => !l.audience);
    const rows = named.length ? named : open;
    if (!rows.length) { if (!q.audience) missing ??= { missing: ["audience"] }; continue; }
    const need = ([["band", q.band, "loiMin", "loiMax"], ["ir", q.ir, "irMin", "irMax"], ["qty", q.qty, "minQty", "maxQty"]] as const).filter(([, v, a, b]) => v === null && rows.some((l) => l[a] != null || l[b] != null)).map(([k]) => k);
    // Rows that all cost the same do not need the missing figure.
    if (need.length && new Set(rows.map((l) => Number(l.rate))).size > 1) { missing ??= { missing: need }; continue; }
    const off = (l: RateLine) => dist(q.band ?? l.loiMin ?? 0, l.loiMin, l.loiMax) * 2 + dist(q.ir ?? l.irMin ?? 0, l.irMin, l.irMax) + (q.qty !== null && dist(q.qty, l.minQty, l.maxQty) ? 0.5 : 0);
    const best = rows.map((l) => ({ l, d: off(l) })).sort((a, b) => a.d - b.d)[0]; if (best.d > 0 && strict) continue;
    const l = best.l; const range = (a: number | null | undefined, b: number | null | undefined, unit: string) => (a == null && b == null ? "" : a != null && b != null ? `${a === b ? a : `${a}-${b}`}${unit}` : a != null ? `from ${a}${unit}` : `up to ${b}${unit}`);
    const x = formatOfService(q.service); const b = bandField(x);
    const explanation = [l.country ?? "All countries", l.audience, range(l.loiMin, l.loiMax, b === "days" ? " days" : " min"), l.irMin != null || l.irMax != null ? `IR ${range(l.irMin, l.irMax, "%")}` : "", range(l.minQty, l.maxQty, ` ${x.unit[1]}`), best.d > 0 ? "nearest row" : "", l.note].filter(Boolean).join(", ");
    return { price: { rate: new Decimal(l.rate).toFixed(4), currency: c.currency, source: `${c.name} v${c.version}${best.d > 0 ? " (estimated)" : ""}`, estimated: best.d > 0, explanation, scope: c.scope, feasibility: l.feasibility != null ? [l.feasibility, l.feasibility] : null } };
  }
  return missing;
}
