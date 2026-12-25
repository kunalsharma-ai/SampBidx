/**
 * Segment-wise rate cards: every audience segment (for example "B2B Panel / IT Department") has its own price table with
 * interview length in the rows and incidence in the columns. One market list per card adjusts prices and feasibility by country.
 */
import { COUNTRIES } from "./countries";
import type { RateLine } from "./rateCards";

export type Band = [min: number, max: number];
export interface RateSegment {
  id: string; panel: string; name: string;
  /** Interview length bands in minutes, one per row */
  loi: Band[];
  /** Incidence bands in percent, one per column */
  ir: Band[];
  /** Price per complete: rates[row][column]. Empty cells are null. */
  rates: (number | null)[][];
  /** Most completes at the widest incidence, and the low and high end at the narrowest */
  feasibility?: [number, number, number] | null;
  difficulty?: string | null; source?: string | null; updatedAt?: string | null;
}
/** Price multiplier and feasibility factor of one country. */
export interface RateMarket { country: string; cpi: number; feasibility: number }
export interface SegmentRates { segments: RateSegment[]; markets: RateMarket[] }

export const segmentLabel = (s: { panel: string; name: string }) => `${s.panel} / ${s.name}`;
const same = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");
export const findSegment = (list: RateSegment[], label: string) => list.find((s) => same(segmentLabel(s), label));
export const segmentId = (panel: string, name: string) => `${panel}-${name}`.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 120);

const round2 = (v: number) => Math.round((v + Number.EPSILON) * 100) / 100;
export const marketOf = (markets: RateMarket[], country?: string | null) => markets.find((m) => m.country === country?.toUpperCase()) ?? null;

/** Row and column for a requirement. Decimals between two bands belong to the longer interview and to the lower incidence, never to the cheaper cell. */
export function rateCell(s: RateSegment, loi: number, ir: number): { row: number; col: number; exact: boolean } | null {
  if (!s.loi.length || !s.ir.length) return null;
  const pick = (bands: Band[], v: number) => {
    const i = bands.findIndex(([a, b]) => v >= a && v <= b);
    if (i >= 0) return { i, exact: true };
    const d = bands.map(([a, b]) => (v < a ? a - v : v - b));
    return { i: d.indexOf(Math.min(...d)), exact: false };
  };
  const row = pick(s.loi, Math.ceil(loi)); const col = pick(s.ir, ir >= 1 ? Math.floor(ir) : ir);
  return { row: row.i, col: col.i, exact: row.exact && col.exact };
}

/** The price table of one segment for one country, as slabs for the normal rate lookup. */
export function segmentLines(card: SegmentRates, label: string, country: string): RateLine[] {
  const s = findSegment(card.segments, label);
  if (!s) return [];
  const m = marketOf(card.markets, country)?.cpi ?? 1;
  return s.rates.flatMap((r, i) => r.flatMap((v, j) => (v === null || !s.loi[i] || !s.ir[j] ? [] : [{ id: `${s.id}:${i}:${j}`, segment: segmentLabel(s), loiMin: s.loi[i][0], loiMax: s.loi[i][1], irMin: s.ir[j][0], irMax: s.ir[j][1], rate: String(round2(v * m)) }])));
}

const nice = (v: number) => (v >= 1000 ? Math.round(v / 50) * 50 : v >= 100 ? Math.round(v / 10) * 10 : v >= 30 ? Math.round(v / 5) * 5 : Math.max(1, Math.round(v)));
const mid = (b: Band) => (b[0] + b[1]) / 2;
/** Long interviews find fewer people: unchanged up to 35 minutes, then falling to 65%. */
const loiFactor = (max: number) => (max <= 35 ? 1 : max <= 40 ? 0.85 : max <= 45 ? 0.8 : max <= 50 ? 0.75 : max <= 55 ? 0.7 : 0.65);
/** Indicative most completes per project, as a range. Null when the segment has no feasibility figures. */
export function segmentFeasibility(s: RateSegment, row: number, col: number, factor = 1): [number, number] | null {
  if (!s.feasibility || !s.ir[col] || !s.loi[row]) return null;
  const [most, low, high] = s.feasibility; const first = mid(s.ir[0]), last = mid(s.ir[s.ir.length - 1]);
  const at = (end: number) => (first === last || most <= 0 || end <= 0 ? most : most * Math.pow(mid(s.ir[col]) / first, Math.log(end / most) / Math.log(last / first)));
  const x = factor * loiFactor(s.loi[row][1]); const a = nice(at(low) * x), b = nice(at(high) * x);
  return a < b ? [a, b] : [b, b];
}

export interface SegmentPrice { label: string; row: number; col: number; base: number; cpi: number; multiplier: number; exact: boolean; feasibility: [number, number] | null; loi: Band; ir: Band }
export function priceSegment(card: SegmentRates, q: { segment: string; country?: string | null; loi: number; ir: number }): SegmentPrice | null {
  const s = findSegment(card.segments, q.segment); if (!s) return null;
  const c = rateCell(s, q.loi, q.ir); if (!c) return null;
  const base = s.rates[c.row]?.[c.col]; if (base === null || base === undefined) return null;
  const m = marketOf(card.markets, q.country);
  return { label: segmentLabel(s), ...c, base, multiplier: m?.cpi ?? 1, cpi: round2(base * (m?.cpi ?? 1)), feasibility: segmentFeasibility(s, c.row, c.col, m?.feasibility ?? 1), loi: s.loi[c.row], ir: s.ir[c.col] };
}

// ------------------------------------------------------------------ Reading files
export interface SegmentParse extends SegmentRates { errors: { row: number; message: string }[] }
/** "100-75%", "49 to 30", "5%" or "11-15 Min" as a band, lowest number first. */
export function parseBand(v: string): Band | null {
  const n = v.replace(/,/g, "").match(/\d+(?:\.\d+)?/g)?.map(Number);
  if (!n?.length || n.length > 2) return null;
  const a = n[0], b = n[1] ?? n[0];
  return a <= b ? [a, b] : [b, a];
}
const COUNTRY_ALIAS: Record<string, string> = { usa: "US", us: "US", uk: "GB", uae: "AE", "czech republic": "CZ", "korea": "KR", "great britain": "GB", "türkiye": "TR", ksa: "SA", holland: "NL" };
export function countryCode(v: string): string | null {
  const s = v.trim(); const l = s.toLowerCase();
  return COUNTRY_ALIAS[l] ?? COUNTRIES.find((c) => c.name.toLowerCase() === l || c.code === s.toUpperCase())?.code ?? null;
}
const key = (h: string) => h.trim().toLowerCase().replace(/[_*:]+/g, " ").replace(/\s+/g, " ").trim();
const HEADS = { panel: ["panel", "rate card", "group", "category"], name: ["segment", "segment name", "audience", "target", "target audience"], loi: ["loi", "loi \\ ir", "loi \\ ir %", "loi/ir", "loi / ir", "length", "length of interview", "loi (min)"] };
const FEAS = /^(feasibility|feasibility \(n\)|n)$/;

/**
 * Reads price tables from a sheet: a header row with the incidence bands and one row per interview length.
 * With Panel and Segment columns one sheet can hold many segments; without them every row belongs to `target`.
 */
export function parseSegmentSheet(rows: string[][], target?: { panel: string; name: string }): Omit<SegmentParse, "markets"> {
  const errors: SegmentParse["errors"] = []; const out = new Map<string, RateSegment>();
  const at = rows.findIndex((r) => r.some((c) => HEADS.loi.includes(key(c ?? ""))));
  if (at < 0) return { segments: [], errors: [{ row: 1, message: "No header row found. The first column of the table must be called LOI, followed by one column for each incidence band." }] };
  const head = rows[at].map((h) => key(h ?? "")); const col = (names: string[]) => head.findIndex((h) => names.includes(h));
  const pc = col(HEADS.panel), sc = col(HEADS.name), lc = col(HEADS.loi);
  const cols = rows[at].map((h, i) => ({ i, band: i > lc ? parseBand(h ?? "") : null })).filter((c): c is { i: number; band: Band } => !!c.band && c.band[1] <= 100);
  if (!cols.length) return { segments: [], errors: [{ row: at + 1, message: "No incidence columns found. Name them like 100-75% or 74-50%." }] };
  if (sc < 0 && !target) return { segments: [], errors: [{ row: at + 1, message: "Add a Segment column, or upload this file from inside one segment." }] };
  let panel = target?.panel ?? "", name = target?.name ?? "";
  rows.slice(at + 1).forEach((r, k) => {
    const row = at + k + 2;
    if (!r.some((c) => String(c ?? "").trim())) return;
    if (sc >= 0 && !target) { panel = (pc >= 0 && r[pc]?.trim()) || panel || "General"; name = r[sc]?.trim() || name; }
    if (!name) { errors.push({ row, message: "This row has no segment" }); return; }
    const lead = String(r[lc] ?? "").trim();
    const id = segmentId(panel, name);
    const s = out.get(id) ?? { id, panel, name, loi: [], ir: cols.map((c) => c.band), rates: [], feasibility: null };
    if (FEAS.test(key(lead))) {
      const nums = cols.map((c) => String(r[c.i] ?? "").match(/\d[\d,]*/g)?.map((x) => Number(x.replace(/,/g, ""))) ?? []);
      const first = nums[0], last = nums[nums.length - 1];
      if (first?.length && last?.length) s.feasibility = [first[first.length - 1], last[0], last[last.length - 1]];
      out.set(id, s); return;
    }
    const band = parseBand(lead);
    if (!band) { errors.push({ row, message: `"${lead || "empty"}" is not an interview length such as 11-15 Min` }); return; }
    const vals = cols.map((c) => { const t = String(r[c.i] ?? "").replace(/[^0-9.\-]/g, ""); if (!t) return null; const n = Number(t); if (!Number.isFinite(n) || n < 0) { errors.push({ row, message: `"${r[c.i]}" is not a price` }); return null; } return round2(n); });
    if (vals.every((v) => v === null)) { errors.push({ row, message: "This row has no prices" }); return; }
    if (s.loi.some((b) => b[0] <= band[1] && band[0] <= b[1])) { errors.push({ row, message: `${lead} is listed twice for ${name}` }); return; }
    s.loi.push(band); s.rates.push(vals); out.set(id, s);
  });
  return { segments: [...out.values()].filter((s) => s.loi.length), errors };
}

/** Countries with their price multiplier and feasibility factor (1 = unchanged). */
export function parseMarketSheet(rows: string[][]): { markets: RateMarket[]; errors: SegmentParse["errors"] } {
  const markets: RateMarket[] = []; const errors: SegmentParse["errors"] = [];
  const at = rows.findIndex((r) => ["country", "market"].includes(key(r[0] ?? "")));
  if (at < 0) return { markets, errors };
  const head = rows[at].map((h) => key(h ?? "")); const cc = head.findIndex((h) => /cpi|price|multiplier/.test(h)), fc = head.findIndex((h) => /feasib/.test(h));
  rows.slice(at + 1).forEach((r, k) => {
    if (!r[0]?.trim()) return;
    const code = countryCode(r[0]); const cpi = Number(cc >= 0 ? r[cc] : 1), f = fc >= 0 && String(r[fc] ?? "").trim() ? Number(r[fc]) : 1;
    if (!code) errors.push({ row: at + k + 2, message: `Unknown country "${r[0]}"` });
    else if (!(cpi > 0) || cpi > 100 || !(f >= 0) || f > 100) errors.push({ row: at + k + 2, message: `${r[0]}: the multiplier is not a number above 0` });
    else if (!markets.some((m) => m.country === code)) markets.push({ country: code, cpi, feasibility: f });
  });
  return { markets, errors };
}

/** One table of a file: a worksheet, or a table in a Word or web page with the heading above it. */
export interface TableSheet { name: string; rows: string[][] }
/** Reads every table of a file. A table without a Segment column belongs to the segment in its name ("Panel / Segment" or just the segment). */
export function parseTableSheets(sheets: TableSheet[], target?: { panel: string; name: string }): SegmentParse {
  const out: SegmentParse = { segments: [], markets: [], errors: [] };
  for (const { name, rows } of sheets) {
    if (!rows.some((r) => r.some((c) => c.trim()))) continue;
    const err = (e: { row: number; message: string }) => ({ row: e.row, message: `${name}: ${e.message}` });
    const m = parseMarketSheet(rows);
    if (m.markets.length || m.errors.length) { if (!target) { out.markets.push(...m.markets.filter((x) => !out.markets.some((y) => y.country === x.country))); out.errors.push(...m.errors.map(err)); } continue; }
    const hasSegment = rows.some((r) => r.some((c) => /^segment( name)?$/i.test(c.trim())));
    const cut = name.indexOf(" / "); const named = cut > 0 ? { panel: name.slice(0, cut).trim().slice(0, 80), name: name.slice(cut + 3).trim().slice(0, 120) } : { panel: "General", name: name.trim().slice(0, 120) || "Segment" };
    const s = parseSegmentSheet(rows, target ?? (hasSegment ? undefined : named));
    for (const x of s.segments) if (!out.segments.some((y) => y.id === x.id)) out.segments.push(x);
    out.errors.push(...s.errors.map(err));
  }
  return out;
}

const ENTITY: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "-", mdash: "-" };
/** Plain text of a piece of HTML or Word XML. */
export const markupText = (v: string) => v.replace(/<[^<>]*>/g, " ").replace(/&(?:#(\d{1,6})|#x([0-9a-f]{1,5})|([a-z]{2,6}));/gi, (all, d, h, n) => { const code = d ? Number(d) : h ? parseInt(h, 16) : 0; return n ? ENTITY[n.toLowerCase()] ?? all : code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : " "; }).replace(/[\u2010-\u2015]/g, "-").replace(/\s+/g, " ").trim();
/** Puts cells that span rows or columns on a plain grid. A cell over several rows is repeated in each, one over several columns stands in the first. */
export function spanGrid(rows: { text: string; cols: number; rows: number }[][]): string[][] {
  const out: string[][] = []; const down = new Map<number, { text: string; left: number }>();
  for (const cells of rows) {
    const r: string[] = []; let at = 0;
    const held = () => { for (let h = down.get(at); h && h.left > 0; h = down.get(at)) { r[at++] = h.text; h.left--; } };
    for (const c of cells) { held(); for (let i = 0; i < Math.min(Math.max(c.cols, 1), 80); i++) { r[at] = i ? "" : c.text; down.set(at++, { text: i ? "" : c.text, left: Math.max(c.rows, 1) - 1 }); } }
    held(); out.push(Array.from(r, (x) => x ?? ""));
  }
  return out;
}
/** The tables of an ordinary web page, each named after its caption or the heading above it. */
export function htmlTables(html: string): TableSheet[] {
  const page = html.replace(/<!--[\s\S]*?-->/g, "").replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, "");
  const parts = page.split(/<table\b[^>]*>/i); let title = "";
  return parts.slice(1).map((part, i) => {
    const above = [...parts[i].split(/<\/table>/i).pop()!.matchAll(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/gi)].pop(); if (above) title = markupText(above[1]);
    const body = part.split(/<\/table>/i)[0]; const caption = /<caption\b[^>]*>([\s\S]*?)<\/caption>/i.exec(body);
    const span = (tag: string, k: string) => Number(new RegExp(`${k}\\s*=\\s*["']?(\\d{1,3})`, "i").exec(tag)?.[1] ?? 1);
    const rows = body.split(/<tr\b[^>]*>/i).slice(1).map((r) => r.split(/(?=<t[dh]\b)/i).filter((c) => /^<t[dh]\b/i.test(c)).map((c) => { const tag = /^<[^>]*>/.exec(c)?.[0] ?? ""; return { text: markupText(c), cols: span(tag, "colspan"), rows: span(tag, "rowspan") }; }));
    return { name: (caption && markupText(caption[1])) || title || `Table ${i + 1}`, rows: spanGrid(rows) };
  });
}

/**
 * Reads the interactive HTML rate card. Only its data is taken: the JSON with panels, segments and prices, the incidence bands and the country list.
 * Nothing in the page is executed.
 */
export function parseRateHtml(html: string): SegmentParse {
  const fail = (message: string): SegmentParse => ({ segments: [], markets: [], errors: [{ row: 1, message }] });
  const start = html.search(/const\s+D\s*=\s*\{/); if (start < 0) { const t = parseTableSheets(htmlTables(html)); return t.segments.length || t.markets.length ? t : fail("No price table was found in this page. It needs a table with LOI in the first column and one column for each incidence band."); }
  const from = html.indexOf("{", start); let depth = 0, str = false, end = -1;
  for (let i = from; i < html.length; i++) {
    const c = html[i];
    if (str) { if (c === "\\") i++; else if (c === '"') str = false; continue; }
    if (c === '"') str = true; else if (c === "{" || c === "[") depth++; else if ((c === "}" || c === "]") && --depth === 0) { end = i + 1; break; }
  }
  type Raw = { tabs?: { name?: unknown; f?: unknown; s?: { n?: unknown; d?: unknown; k?: unknown; f?: unknown }[] }[]; pool?: Record<string, unknown[][]> };
  let d: Raw; let irs: string[];
  try { d = JSON.parse(html.slice(from, end)) as Raw; irs = JSON.parse(/const\s+IR\s*=\s*(\[[^\]]*\])/.exec(html)?.[1] ?? "[]") as string[]; } catch { return fail("The prices in this HTML rate card could not be read."); }
  const ir = irs.map((x) => parseBand(String(x)));
  if (!Array.isArray(d.tabs) || !d.pool || !ir.length || ir.some((b) => !b)) return fail("The prices in this HTML rate card could not be read.");
  const errors: SegmentParse["errors"] = []; const segments: RateSegment[] = []; const seen = new Set<string>();
  const feas = (v: unknown) => (Array.isArray(v) && v.length === 3 && v.every((x) => typeof x === "number" && x >= 0) ? (v as [number, number, number]) : null);
  for (const t of d.tabs) for (const s of t.s ?? []) {
    const panel = String(t.name ?? "").trim().slice(0, 80), name = String(s.n ?? "").trim().slice(0, 120); const table = Object.hasOwn(d.pool, String(s.k)) ? d.pool[String(s.k)] : undefined; const id = segmentId(panel, name);
    if (!panel || !name || !Array.isArray(table) || seen.has(id)) { errors.push({ row: segments.length + 1, message: `${name || "A segment"} has no price table` }); continue; }
    const loi = table.map((r) => parseBand(String(r[0]))); const rates = table.map((r) => ir.map((_, j) => (typeof r[j + 1] === "number" && (r[j + 1] as number) >= 0 ? (r[j + 1] as number) : null)));
    if (loi.some((b) => !b)) { errors.push({ row: segments.length + 1, message: `${name}: an interview length could not be read` }); continue; }
    seen.add(id); segments.push({ id, panel, name, loi: loi as Band[], ir: ir as Band[], rates, feasibility: feas(s.f) ?? feas(t.f), difficulty: s.d ? String(s.d).slice(0, 20) : null });
  }
  const markets: RateMarket[] = [];
  for (const row of (/\.concat\('([^']*)'/.exec(html)?.[1] ?? "").split(";").filter(Boolean)) {
    const [n, , a, , f] = row.split(","); const code = countryCode(n ?? "");
    if (!code) errors.push({ row: 1, message: `Unknown country "${n}"` });
    else if (Number(a) > 0) markets.push({ country: code, cpi: Number(a), feasibility: Number.isFinite(Number(f)) ? Number(f) : 1 });
  }
  return { segments, markets, errors };
}
export const bandLabel = (b: Band, unit = "") => `${b[0]}-${b[1]}${unit}`;
