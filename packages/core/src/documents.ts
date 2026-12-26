/**
 * Proposal, email body and signature documents: block model, placeholders, email-safe HTML rendering,
 * quotation tables (one data snapshot feeds both the email body and the PDF), signature hierarchy and
 * the pre-built template library. Pure functions shared by the API, the web app and tests.
 */
import Decimal from "decimal.js";
import { amountInWords } from "./amountWords";
import { FORMAT_FIELDS, catalogueFormat, formatForValues, formatOf, knownFormat, lineValues, specParts, type BidFormat } from "./bidFormats";
import { BEST_EFFORTS, currencyDecimals, isPassed, PASS, readFeasibility } from "./pricing";

export const BLOCK_TYPES = ["heading", "paragraph", "quote_tables", "table", "image", "logo", "banner", "divider", "button", "qr", "social", "signature", "video", "html", "spacer"] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];
export interface Block {
  id: string; type: BlockType;
  text?: string; level?: 1 | 2 | 3; align?: "left" | "center" | "right";
  url?: string; href?: string; alt?: string; width?: number;
  rows?: string[][]; label?: string; color?: string;
  links?: { network: string; url: string }[];
  /** Only shown when the bid category is one of these (conditional sections) */
  showFor?: string[];
}

export const PLACEHOLDERS: { key: string; label: string }[] = [
  { key: "client_name", label: "Client name" }, { key: "contact_name", label: "Contact name" }, { key: "company_name", label: "Your company name" },
  { key: "client_logo", label: "Client logo" }, { key: "project_name", label: "Project name" }, { key: "bid_ref", label: "Bid reference" },
  { key: "category", label: "Category" }, { key: "countries", label: "Countries" }, { key: "quotation_table", label: "Quotation table" },
  { key: "quantitative_table", label: "Quantitative table" }, { key: "qualitative_table", label: "Qualitative table" }, { key: "product_table", label: "Product or service table" },
  { key: "discount", label: "Discount" }, { key: "tax", label: "Tax" }, { key: "grand_total", label: "Grand total" }, { key: "grand_total_words", label: "Grand total in words" }, { key: "validity", label: "Validity" },
  { key: "terms", label: "Terms" }, { key: "signature", label: "Signature" }, { key: "proposal_link", label: "Proposal link" }, { key: "sender_name", label: "Sender name" },
];

export interface CompanyDetails { address?: string; email?: string; phone?: string; website?: string; taxId?: string }
export interface QuoteLineView { label: string; component?: string; country?: string; group?: string; quantity: string; unitPrice: string; lineTotal: string; feasibility?: string }
export interface SnapshotCountry { country: string; countryName?: string; values: Record<string, unknown> }
/** The approved, client-facing quotation snapshot. Email and PDF both render from this object. */
export interface QuoteSnapshot {
  ref: string; title: string; category: string; categoryLabel?: string; currency: string; clientName: string; contactName?: string; companyName: string;
  clientLogoUrl?: string | null; companyLogoUrl?: string | null; validUntil?: string | null; hash?: string | null; proposalLink?: string | null; senderName?: string; senderEmail?: string; contactEmail?: string | null;
  /** The sender's details for the footer of the PDF */
  company?: CompanyDetails;
  countries: SnapshotCountry[];
  quote: { currency: string; lines: QuoteLineView[]; subtotal: string; discountTotal: string; minimumChargeAdjustment: string; countryTopUps?: { country: string; amount: string }[]; charges: { label: string; amount: string }[]; taxes: { label: string; rate: string; amount: string }[]; taxTotal: string; grandTotal: string; advance?: { percent: string | null; amount: string; balance: string } | null };
  terms?: { title: string; body: string }[];
  /** The client's own terms, repeated as a note below the signature of the e-mail */
  clientTerms?: string | null;
  /** What the bid says about the project as a whole, for example the industry and the fieldwork timeline */
  facts?: [string, string][];
}

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const money = (v: string | number, cur: string) => `${cur} ${new Decimal(v || 0).toFixed(Math.max(2, currencyDecimals(cur))).replace(/\B(?=(\d{3})+(?!\d))/g, ",")}`;
const nonZero = (v?: string) => !!v && !new Decimal(v).isZero();

export interface Theme { key: string; name: string; description: string; primary: string; accent: string; text: string; muted: string; bg: string; headerBg: string; font: string; radius: number; tableHeaderBg: string; tableHeaderText: string; layout: "band" | "minimal" | "card" | "split" | "centered" }
/** Visual styles: each has its own layout and typography, not only a different colour. */
export const VISUAL_STYLES: Theme[] = [
  { key: "executive_premium", name: "Executive Premium", description: "Dark navy header band, serif headings, gold accents.", primary: "#0F172A", accent: "#B8892D", text: "#0F172A", muted: "#64748B", bg: "#FFFFFF", headerBg: "#0F172A", font: "Georgia, 'Times New Roman', serif", radius: 2, tableHeaderBg: "#0F172A", tableHeaderText: "#F8FAFC", layout: "band" },
  { key: "luxury_minimal", name: "Luxury Minimal", description: "Wide white space, thin rules, no colour blocks.", primary: "#111111", accent: "#8A8A8A", text: "#111111", muted: "#7A7A7A", bg: "#FFFFFF", headerBg: "#FFFFFF", font: "'Helvetica Neue', Arial, sans-serif", radius: 0, tableHeaderBg: "#FFFFFF", tableHeaderText: "#111111", layout: "minimal" },
  { key: "modern_corporate", name: "Modern Corporate", description: "Blue accent bar, clean sans-serif, zebra tables.", primary: "#1D4ED8", accent: "#0EA5E9", text: "#0F172A", muted: "#475569", bg: "#FFFFFF", headerBg: "#EFF6FF", font: "Arial, Helvetica, sans-serif", radius: 6, tableHeaderBg: "#1D4ED8", tableHeaderText: "#FFFFFF", layout: "split" },
  { key: "glass_fluent", name: "Colourful Glass Fluent", description: "Soft gradient header and rounded cards.", primary: "#7C3AED", accent: "#EC4899", text: "#1E1B4B", muted: "#6B7280", bg: "#FAF5FF", headerBg: "#EDE9FE", font: "'Segoe UI', Arial, sans-serif", radius: 14, tableHeaderBg: "#EDE9FE", tableHeaderText: "#4C1D95", layout: "card" },
  { key: "relationship_first", name: "Relationship First", description: "Personal letter layout, warm tones, signature-led.", primary: "#9A3412", accent: "#F59E0B", text: "#292524", muted: "#78716C", bg: "#FFFBF5", headerBg: "#FFFBF5", font: "Georgia, serif", radius: 8, tableHeaderBg: "#FEF3C7", tableHeaderText: "#78350F", layout: "minimal" },
  { key: "quick_commercial", name: "Quick Commercial", description: "Numbers first: totals at the top, compact tables.", primary: "#047857", accent: "#10B981", text: "#064E3B", muted: "#4B5563", bg: "#FFFFFF", headerBg: "#ECFDF5", font: "Arial, sans-serif", radius: 4, tableHeaderBg: "#047857", tableHeaderText: "#FFFFFF", layout: "split" },
  { key: "royal_professional", name: "Royal Professional", description: "Deep purple and gold, centred crest-style header.", primary: "#3B0764", accent: "#CA8A04", text: "#1F1033", muted: "#6B5B7B", bg: "#FFFFFF", headerBg: "#3B0764", font: "'Palatino Linotype', Palatino, serif", radius: 4, tableHeaderBg: "#3B0764", tableHeaderText: "#FEF9C3", layout: "centered" },
  { key: "elegant_international", name: "Elegant International", description: "Two-tone teal, generous margins, suited to multi-country bids.", primary: "#115E59", accent: "#14B8A6", text: "#134E4A", muted: "#5F7A78", bg: "#FFFFFF", headerBg: "#F0FDFA", font: "Arial, sans-serif", radius: 6, tableHeaderBg: "#115E59", tableHeaderText: "#FFFFFF", layout: "band" },
  { key: "creative_business", name: "Creative Business", description: "Bold coral accents and asymmetric blocks.", primary: "#E11D48", accent: "#F97316", text: "#1F2937", muted: "#6B7280", bg: "#FFFFFF", headerBg: "#FFF1F2", font: "'Trebuchet MS', Arial, sans-serif", radius: 12, tableHeaderBg: "#FFE4E6", tableHeaderText: "#9F1239", layout: "card" },
  { key: "ocean_breeze", name: "Ocean Breeze", description: "Blue to turquoise header with soft blue tables.", primary: "#1E40AF", accent: "#06B6D4", text: "#0F172A", muted: "#475569", bg: "#F0F9FF", headerBg: "#1E40AF", font: "'Segoe UI', Arial, sans-serif", radius: 12, tableHeaderBg: "#1E40AF", tableHeaderText: "#FFFFFF", layout: "band" },
  { key: "carnival", name: "Carnival", description: "Indigo header with orange accents.", primary: "#4338CA", accent: "#F97316", text: "#1E1B4B", muted: "#6B7280", bg: "#F5F3FF", headerBg: "#4338CA", font: "'Trebuchet MS', Arial, sans-serif", radius: 12, tableHeaderBg: "#4338CA", tableHeaderText: "#FFFFFF", layout: "band" },
  { key: "white_label", name: "Custom White-Label", description: "Uses your own brand colours and logo only.", primary: "#334155", accent: "#334155", text: "#0F172A", muted: "#64748B", bg: "#FFFFFF", headerBg: "#FFFFFF", font: "Arial, sans-serif", radius: 6, tableHeaderBg: "#F1F5F9", tableHeaderText: "#0F172A", layout: "minimal" },
];
/** A plain letter: no logo, no colours. Not in the gallery, because a switch in the composer chooses it. */
export const PLAIN_VISUAL = "plain";
const PLAIN_THEME: Theme = { ...VISUAL_STYLES[1], key: PLAIN_VISUAL, name: "Plain letter", description: "Without logo and colours.", primary: "#1F2937", accent: "#1F2937", text: "#1F2937", muted: "#4B5563" };
export const themeByKey = (k?: string | null, brandAccent?: string | null): Theme => {
  if (k === PLAIN_VISUAL) return PLAIN_THEME;
  const t = VISUAL_STYLES.find((v) => v.key === k) ?? VISUAL_STYLES[2];
  return t.key === "white_label" && brandAccent ? { ...t, primary: brandAccent, accent: brandAccent } : t;
};

// ------------------------------------------------------------------ quotation tables
const num = (v: unknown) => (v === undefined || v === null || v === "" ? "—" : String(v));
function linesFor(s: QuoteSnapshot, comp: (c?: string) => boolean) { return s.quote.lines.filter((l) => comp(l.component)); }
const isQuant = (c?: string) => !c || c === "quantitative";
const isQual = (c?: string) => c === "qualitative";

/** 8380.00 becomes 8,380.00 */
const grouped = (v: string) => (/^\d+(\.\d+)?$/.test(v) ? v.replace(/\B(?<!\.\d*)(?=(\d{3})+(?!\d))/g, ",") : v);
function table(head: string[], rows: string[][], t: Theme, numeric: number[] = []) {
  const th = head.map((h, i) => `<th style="padding:8px;text-align:${numeric.includes(i) ? "right" : "left"};background:${t.tableHeaderBg};color:${t.tableHeaderText};font-weight:600;font-size:12px;border-bottom:2px solid ${t.primary}">${esc(h)}</th>`).join("");
  const tr = rows.map((r, ri) => `<tr style="background:${ri % 2 ? "#F8FAFC" : "#FFFFFF"}">${r.map((c, i) => `<td style="padding:7px 8px;border-bottom:1px solid #E5E7EB;font-size:13px;text-align:${numeric.includes(i) ? "right" : "left"}">${esc(numeric.includes(i) ? grouped(c) : c)}</td>`).join("")}</tr>`).join("");
  return `<table role="presentation" cellpadding="0" cellspacing="0" style="border-collapse:collapse;width:100%;margin:8px 0 12px;font-family:${t.font};color:${t.text}"><thead><tr>${th}</tr></thead><tbody>${tr}</tbody></table>`;
}

export interface QuoteTable { head: string[]; rows: string[][]; /** Columns with figures, aligned right */ numeric: number[] }
/** Leaves out columns in which no row has a value. */
function tidy(head: string[], rows: string[][], numeric: number[]): QuoteTable {
  const keep = head.map((_, i) => i).filter((i) => i === 0 || rows.some((r) => r[i] !== "—"));
  return { head: keep.map((i) => head[i]), rows: rows.map((r) => keep.map((i) => r[i])), numeric: keep.flatMap((i, at) => (numeric.includes(i) ? [at] : [])) };
}
const without = (t: QuoteTable, names: string[]): QuoteTable => { const keep = t.head.map((_, i) => i).filter((i) => !names.includes(t.head[i])); return { head: keep.map((i) => t.head[i]), rows: t.rows.map((r) => keep.map((i) => r[i])), numeric: keep.flatMap((i, at) => (t.numeric.includes(i) ? [at] : [])) }; };
export interface QuoteTables { quantitative: QuoteTable | null; qualitative: QuoteTable | null; other: QuoteTable | null; /** What each country gets, apart from the figures in the price tables */ details: QuoteTable | null; /** Further columns, when they do not all fit beside each other */ moreDetails: QuoteTable | null; summary: [string, string][]; /** The grand total in English words */ totalInWords: string }
/** Columns that already stand in a price table. */
const PRICED = ["sampleSize", "sessions", "perSession", "loi", "ir", "duration", "days", "recruitment", "incentive", "methodology"];
const written = (v: unknown) => (Array.isArray(v) ? v.join(", ") : num(v));
/** Heading for the quantity and the price. Rows that are counted differently get neutral ones and name their unit in the cell. */
function counted(formats: BidFormat[], quantity: string, price: string) {
  const one = new Set(formats.map((x) => x.unit[0])).size <= 1;
  return { one, quantity: !one ? "Quantity" : formats[0]?.card ? "Sample" : formats[0]?.quantity ?? quantity, price: !one ? "Price per unit" : formats[0]?.price ?? price };
}
/** The format of values that name a service; nothing for the general one, whose unit says nothing. */
const namedFormat = (v: Record<string, unknown>) => catalogueFormat(v) ?? knownFormat(v.methodology);
/** The tables the spec requires per category, built from the snapshot only. The columns follow the methodology of each country. */
export function quoteTables(s: QuoteSnapshot): QuoteTables {
  const cur = s.quote.currency;
  const spec = new Map(s.countries.map((c) => [c.country, c]));
  const q = linesFor(s, isQuant);
  const ql = linesFor(s, isQual);
  const other = s.quote.lines.filter((l) => !isQuant(l.component) && !isQual(l.component));
  // A passed country stays in the table, so the client sees that it was considered.
  const price = (l: QuoteLineView) => (isPassed(l.feasibility) ? "—" : new Decimal(l.unitPrice).toFixed(Math.max(2, new Decimal(l.unitPrice).decimalPlaces())));
  const remark = (l: QuoteLineView) => (l.feasibility === BEST_EFFORTS || l.feasibility === PASS ? ` (${l.feasibility})` : "");
  const country = (l: QuoteLineView) => spec.get(l.country ?? "")?.countryName ?? l.country;
  const read = (l: QuoteLineView, part: string) => { const v = lineValues(spec.get(l.country ?? "")?.values ?? {}, l.group, s.category); return { l, v, x: formatOf(v, part) }; };
  const amount = (x: BidFormat, v: string, one: boolean) => (one || v === "—" ? v : `${grouped(v)} ${x.unit[Number(v) === 1 ? 0 : 1]}`);
  const qr = q.map((l) => read(l, "quantitative")); const qh = counted(qr.map((r) => r.x), "Sample", "CPI");
  const methods = new Set(qr.map((r) => written(r.v.methodology))).size > 1 || qr.some((r) => !r.x.card);
  const quantitative = (s.category === "quantitative" || s.category === "mixed") && q.length ? tidy(["Country", "Target group", "Methodology", "Audience", qh.quantity, "LOI (min)", "IR %", "Products per person", "Days", "Cities / locations", "Feasibility", `${qh.price} (${cur})`, `Total (${cur})`],
    qr.map(({ l, v, x }) => [country(l) ?? l.label, num(v.groupName), methods ? written(v.methodology) : "—", num(v.audience ?? v.targetAudience), amount(x, num(l.quantity), qh.one), x.fields.includes("duration") ? num(v.duration) : num(v.loi), num(v.ir), ...["products", "days", "locations"].map((k) => (x.fields.includes(k) ? num(v[k]) : "—")), num(l.feasibility ?? readFeasibility(v.feasibility) ?? v.feasible), price(l), new Decimal(l.lineTotal).toFixed(2)]), [4, 5, 6, 7, 8, 9, 11, 12]) : null;
  const lr = ql.map((l) => read(l, "qualitative")); const lh = counted(lr.map((r) => r.x), "Participants", "Price per participant");
  const talks = (s.category === "qualitative" || s.category === "mixed") && ql.length ? tidy(["Country", "Target group", "Methodology", lh.quantity, "Sessions", "People per group", "Duration (min)", "Days", "Recruitment", "Incentive", "Feasibility", `${lh.price} (${cur})`, `Total (${cur})`],
    lr.map(({ l, v, x }) => { const has = (k: string) => (x.fields.includes(k) ? num(v[k]) : "—"); return [country(l) ?? "—", num(v.groupName), num(v.methodology ?? l.label), amount(x, num(isPassed(l.feasibility) ? 0 : x.qty === "sampleSize" ? v.participants ?? l.quantity : l.quantity), lh.one), x.qty === "sessions" ? "—" : num(v.sessions), has("perSession"), num(v.duration ?? v.loi), has("days"), num(v.recruitment), num(v.incentive), num(l.feasibility ?? readFeasibility(v.feasibility) ?? v.feasible), price(l), new Decimal(l.lineTotal).toFixed(2)]; }), [3, 4, 5, 6, 7, 10, 11, 12]) : null;
  // A wide price table cannot be read on paper, so these two go to the specifications then.
  const qualitative = talks && talks.head.length > 8 ? without(talks, ["Recruitment", "Incentive"]) : talks;
  const restLines = s.category === "other" ? s.quote.lines : other;
  const otherT = restLines.length ? tidy(["Item", "Quantity", "Unit", `Unit price (${cur})`, `Total (${cur})`], restLines.map((l) => [l.label + (l.country ? ` (${l.country})` : "") + remark(l), num(l.quantity), s.category === "other" && l.country ? namedFormat(lineValues(spec.get(l.country)?.values ?? {}, l.group, s.category))?.unit[Number(l.quantity) === 1 ? 0 : 1] ?? "—" : "—", price(l), new Decimal(l.lineTotal).toFixed(2)]), [1, 3, 4]) : null;
  const [details, moreDetails] = specTables(s, { quantitative, qualitative });
  const summary: [string, string][] = [["Subtotal", money(s.quote.subtotal, cur)]];
  if (nonZero(s.quote.discountTotal)) summary.push(["Discount", `- ${money(s.quote.discountTotal, cur)}`]);
  if (s.quote.countryTopUps) for (const c of s.quote.countryTopUps) summary.push([`Project minimum fee: ${spec.get(c.country)?.countryName ?? c.country}`, money(c.amount, cur)]);
  else if (nonZero(s.quote.minimumChargeAdjustment)) summary.push(["Project minimum fee adjustment", money(s.quote.minimumChargeAdjustment, cur)]);
  for (const c of s.quote.charges) summary.push([c.label, money(c.amount, cur)]);
  for (const t of s.quote.taxes) summary.push([`${t.label} (${t.rate}%)`, money(t.amount, cur)]);
  summary.push(["Grand total", money(s.quote.grandTotal, cur)]);
  if (s.quote.advance) summary.push([s.quote.advance.percent ? `Advance payment (${s.quote.advance.percent}%)` : "Advance payment", money(s.quote.advance.amount, cur)], ["Balance due", money(s.quote.advance.balance, cur)]);
  return { quantitative, qualitative, other: otherT, details, moreDetails, summary, totalInWords: amountInWords(s.quote.grandTotal, cur) };
}

const SPEC_COLUMNS = 8;
/** The other specifications of every country, in the order and with the names of the bid form. */
function specTables(s: QuoteSnapshot, t: { quantitative: QuoteTable | null; qualitative: QuoteTable | null }): [QuoteTable | null, QuoteTable | null] {
  const own = new Map(FORMAT_FIELDS.map((f) => [f.k, f.label])); const LABEL: Record<string, string> = { subs: "Includes", sampleSize: s.countries.some((c) => c.values.svc) ? "Quantity" : "Sample", ir: "IR %", targetAudience: "Target audience" };
  const parts = s.countries.flatMap((c) => specParts(c.country, c.values, s.category).map((p) => ({ ...p, name: c.countryName ?? c.country })));
  const named = parts.some((p) => p.values.groupName);
  const skip = (p: (typeof parts)[number], k: string) => {
    if (["cpi", "notes", "feasibility", "feasible", "groupName", "part", "svc", "prd", "unit"].includes(k)) return true;
    const x = formatForValues(p.values, p.part), known = namedFormat(p.values);
    if (known && own.has(k) && !x.fields.includes(k)) return true; // left over from another methodology
    if (p.part === "qualitative" ? t.qualitative : t.quantitative) return p.part === "qualitative" ? ([...PRICED, "participants"].includes(k) && !(k === "recruitment" && !t.qualitative!.head.includes("Recruitment")) && !(k === "incentive" && !t.qualitative!.head.includes("Incentive"))) : ["sampleSize", "loi", "ir", "audience", "targetAudience", "products", "days", "locations", ...(x.card ? [] : ["duration"])].includes(k) || (k === "methodology" && !!t.quantitative!.head.includes("Methodology"));
    return false;
  };
  const cell = (p: (typeof parts)[number], k: string) => (skip(p, k) ? "—" : written(p.values[k]));
  const all = [...new Set(parts.flatMap((p) => Object.keys(p.values)))].filter((k) => parts.some((p) => cell(p, k) !== "—"));
  const at = (k: string) => { if (k === "industry") return -1; const i = FORMAT_FIELDS.findIndex((f) => f.k === k); return i < 0 ? 99 : i; };
  const keys = all.sort((a, b) => at(a) - at(b));
  const part = (keys: string[]): QuoteTable | null => (!keys.length ? null : { head: ["Country", ...(named ? ["Target group"] : []), ...keys.map((k) => LABEL[k] ?? own.get(k) ?? k.replace(/([A-Z])/g, " $1").replace(/^./, (c) => c.toUpperCase()))], rows: parts.map((p) => [p.name, ...(named ? [num(p.values.groupName)] : []), ...keys.map((k) => cell(p, k))]).filter((r) => r.slice(named ? 2 : 1).some((c) => c !== "—")), numeric: [] });
  return [part(keys.slice(0, SPEC_COLUMNS)), part(keys.slice(SPEC_COLUMNS))];
}

export function quoteTablesHtml(s: QuoteSnapshot, t: Theme, which: "all" | "quantitative" | "qualitative" | "other" = "all") {
  const qt = quoteTables(s);
  const parts: string[] = [];
  if ((which === "all" || which === "quantitative") && qt.quantitative) parts.push(`<div style="font-family:${t.font};font-weight:700;font-size:14px;margin-top:8px;color:${t.primary}">Quantitative</div>${table(qt.quantitative.head, qt.quantitative.rows, t, qt.quantitative.numeric)}`);
  if ((which === "all" || which === "qualitative") && qt.qualitative) parts.push(`<div style="font-family:${t.font};font-weight:700;font-size:14px;margin-top:8px;color:${t.primary}">Qualitative</div>${table(qt.qualitative.head, qt.qualitative.rows, t, qt.qualitative.numeric)}`);
  if ((which === "all" || which === "other") && qt.other) parts.push(`${qt.quantitative || qt.qualitative ? `<div style="font-family:${t.font};font-weight:700;font-size:14px;margin-top:8px;color:${t.primary}">Other items</div>` : ""}${table(qt.other.head, qt.other.rows, t, qt.other.numeric)}`);
  // Groups, interviews and the like are described by more than their figures, so a mail lists the other details as well.
  if (which === "all" && qt.details && (qt.qualitative || s.category === "other")) parts.push(`<div style="font-family:${t.font};font-weight:700;font-size:14px;margin-top:8px;color:${t.primary}">Specifications</div>${[qt.details, qt.moreDetails].map((x) => (x ? table(x.head, x.rows, t) : "")).join("")}`);
  if (which === "all") {
    const strong = t.primary.toUpperCase() === "#FFFFFF" ? "#0F172A" : t.primary;
    const row = ([k, v]: [string, string]) => { const g = k === "Grand total"; const c = `padding:${g ? "9px 12px" : "5px 12px"};${g ? `background:${strong};color:#FFFFFF;font-weight:700;font-size:15px` : "border-bottom:1px solid #E5E7EB"}`; return `<tr><td style="${c}">${esc(k)}</td><td style="${c};text-align:right;white-space:nowrap">${esc(v)}</td></tr>${g && qt.totalInWords ? `<tr><td colspan="2" style="padding:7px 12px;border-bottom:1px solid #E5E7EB;font-size:12px;font-style:italic;color:${t.text}">${esc(qt.totalInWords)}</td></tr>` : ""}`; };
    parts.push(`<table role="presentation" align="right" cellpadding="0" cellspacing="0" style="border-collapse:collapse;margin:0 0 16px auto;min-width:280px;max-width:380px;font-family:${t.font};font-size:13px;color:${t.text}">${qt.summary.map(row).join("")}</table><div style="clear:both;font-size:1px;line-height:1px">&nbsp;</div>`);
  }
  return parts.join("");
}

export function quoteTablesText(s: QuoteSnapshot) {
  const qt = quoteTables(s);
  const block = (title: string, x: { head: string[]; rows: string[][] } | null) => (x ? `${title}\n${x.head.join(" | ")}\n${x.rows.map((r) => r.join(" | ")).join("\n")}\n` : "");
  return [block("Quantitative", qt.quantitative), block("Qualitative", qt.qualitative), block("Items", qt.other), block("Specifications", qt.qualitative || s.category === "other" ? qt.details : null), block("Further specifications", qt.qualitative || s.category === "other" ? qt.moreDetails : null), qt.summary.map(([k, v]) => `${k}: ${v}${k === "Grand total" && qt.totalInWords ? `\nAmount in words: ${qt.totalInWords}` : ""}`).join("\n")].filter(Boolean).join("\n");
}

// ------------------------------------------------------------------ placeholders and rendering
/** A date as it is written in a letter: 24 Jan 2027. */
export const letterDate = (d: string | Date) => new Date(d).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
export function placeholderValues(s: QuoteSnapshot | null, t: Theme, extra: Record<string, string> = {}): Record<string, string> {
  if (!s) return { company_name: extra.company_name ?? "", sender_name: extra.sender_name ?? "", ...extra };
  const total = money(s.quote.grandTotal, s.quote.currency), countries = s.countries.map((c) => c.countryName ?? c.country).join(", "), validity = s.validUntil ? letterDate(s.validUntil) : "";
  return {
    // The names that the templates for clients use for the same values.
    recipient_name: s.contactName ?? s.clientName, organization_name: s.companyName, bid_id: s.ref, bid_title: s.title, country: countries, quotation_amount: total, valid_until: validity,
    client_name: s.clientName, contact_name: s.contactName ?? s.clientName, company_name: s.companyName, project_name: s.title, bid_ref: s.ref,
    category: s.categoryLabel ?? s.category, countries,
    discount: nonZero(s.quote.discountTotal) ? money(s.quote.discountTotal, s.quote.currency) : "", tax: nonZero(s.quote.taxTotal) ? money(s.quote.taxTotal, s.quote.currency) : "",
    grand_total: total, grand_total_words: amountInWords(s.quote.grandTotal, s.quote.currency), advance: s.quote.advance ? money(s.quote.advance.amount, s.quote.currency) : "", balance_due: s.quote.advance ? money(s.quote.advance.balance, s.quote.currency) : "", validity, proposal_link: s.proposalLink ?? "", sender_name: s.senderName ?? "",
    terms: (s.terms ?? []).map((x) => x.title).join(", "), ...extra,
  };
}
const HTML_PLACEHOLDERS = new Set(["quotation_table", "quantitative_table", "qualitative_table", "product_table", "client_logo", "signature"]);
export function fillText(text: string, vals: Record<string, string>) {
  return text.replace(/\{\{\s*(\w+)\s*(?:\|([^{}]*))?\}\}/g, (m, k, other) => (HTML_PLACEHOLDERS.has(k) ? m : vals[k] || (other ?? "").trim()));
}
/** Placeholders in the texts of an e-mail that have no value and no other text for that case. Such an e-mail must not leave. */
export function openPlaceholders(texts: (string | null | undefined)[], vals: Record<string, string>): string[] {
  return [...new Set(texts.flatMap((t) => [...(t ?? "").matchAll(/\{\{\s*(\w+)\s*(\|[^{}]*)?\}\}/g)]).filter(([, k, other]) => !HTML_PLACEHOLDERS.has(k) && !vals[k] && !other).map(([, k]) => k))];
}
/** A letter written as HTML as blocks of the quotation e-mail. Its table of facts gives way to the price table, its closing to the signature. */
export function letterBlocks(html: string): Block[] {
  const plain = (x: string) => x.replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").trim();
  const src = html.replace(/\{\{#if[\s\S]*?\{\{\/if\}\}/g, "").replace(/<table[\s\S]*?<\/table>(?![\s\S]*?<\/table>)|<table[\s\S]*<\/table>/gi, "\n<!--table-->\n"); const out: Omit<Block, "id">[] = [];
  for (const [, tag, inner] of src.matchAll(/<(p|h[1-6]|ul|ol|blockquote)\b[^>]*>([\s\S]*?)<\/\1>/gi)) {
    const text = /^[uo]l$/i.test(tag) ? [...inner.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => `• ${plain(m[1])}`).join("\n") : plain(inner); if (!text) continue;
    // The signature already names the sender and the company.
    out.push(/^h/i.test(tag) ? { type: "heading", level: 2, text } : { type: "paragraph", text: /\{\{\s*sender_name/.test(text) ? text.split("\n")[0] : text });
  }
  // The greeting and the first sentence are one block, so that the price table comes after what introduces it.
  if (out[0]?.type === "paragraph" && out[1]?.type === "paragraph" && /^[^\n]{1,80},$/.test(out[0].text ?? "")) out.splice(0, 2, { type: "paragraph", text: `${out[0].text}\n\n${out[1].text}` });
  return withIds([...out, { type: "signature" }]);
}

/** Minimal allow-list sanitiser for custom HTML blocks: keeps formatting tags, drops scripts, handlers and javascript: links. */
export function sanitizeHtml(html: string) {
  const allowed = new Set(["p", "br", "b", "strong", "i", "em", "u", "a", "ul", "ol", "li", "span", "div", "h1", "h2", "h3", "h4", "table", "thead", "tbody", "tr", "td", "th", "img", "hr", "small", "blockquote"]);
  return String(html ?? "")
    .replace(/<\s*(script|style|iframe|object|embed|form|input|button|link|meta)[^>]*>[\s\S]*?<\s*\/\s*\1\s*>/gi, "")
    .replace(/<\s*(script|style|iframe|object|embed|form|input|button|link|meta)[^>]*\/?>/gi, "")
    .replace(/<\/?([a-z0-9]+)([^>]*)>/gi, (m, tag: string, attrs: string) => {
      if (!allowed.has(tag.toLowerCase())) return "";
      if (m.startsWith("</")) return `</${tag.toLowerCase()}>`;
      const keep = [...attrs.matchAll(/\s([a-z-]+)\s*=\s*("[^"]*"|'[^']*')/gi)].filter(([, n, v]) => ["href", "src", "alt", "style", "width", "height", "colspan", "rowspan", "align"].includes(n.toLowerCase()) && !/javascript:|expression\(|url\(\s*['"]?\s*javascript/i.test(v)).map(([, n, v]) => ` ${n.toLowerCase()}=${v}`).join("");
      return `<${tag.toLowerCase()}${keep}>`;
    })
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
}

const safeUrl = (u?: string) => (u && /^(https?:\/\/|data:image\/(png|jpe?g|gif|webp);base64,|\/api\/)/i.test(u) ? u : "");

export interface RenderContext { snapshot: QuoteSnapshot | null; theme: Theme; signatureHtml?: string; values?: Record<string, string>; qrDataUrl?: string | null; absoluteBase?: string; /** Terms printed as a note at the very end, below the signature */ note?: string | null }
/** The sender's logo on the left and the client's on the right, on white plates so that every logo can be read. A missing logo shows the name. */
function mailHeader(s: QuoteSnapshot | null, t: Theme, company: string, abs: (u: string) => string) {
  const dark = t.layout === "band" || t.layout === "centered" || t.layout === "split" || t.layout === "card"; const bg = t.layout === "minimal" ? "#FFFFFF" : t.primary;
  const side = (url: string | null | undefined, name: string, align: "left" | "right") => {
    const u = safeUrl(url ?? undefined);
    const inner = u ? `<img src="${esc(abs(u))}" alt="${esc(name)}" height="36" style="display:block;height:36px;max-width:170px;border:0">` : `<span style="font-family:${t.font};font-weight:700;font-size:${align === "left" ? 18 : 14}px;color:${dark ? "#FFFFFF" : t.primary}">${esc(name)}</span>`;
    return `<td align="${align}" valign="middle" style="padding:16px 24px">${u && dark ? `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="background:#FFFFFF;border-radius:8px;padding:6px 10px">${inner}</td></tr></table>` : inner}</td>`;
  };
  return `<tr><td bgcolor="${bg}" style="padding:0;background:${dark ? `${bg} linear-gradient(100deg,${t.primary},${t.accent})` : bg}"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${side(s?.companyLogoUrl, company, "left")}${s ? side(s.clientLogoUrl, s.clientName, "right") : ""}</tr></table></td></tr><tr><td style="height:4px;line-height:4px;font-size:1px;background:${t.accent}">&nbsp;</td></tr>`;
}
/** Adds the price tables under the first paragraph when a text does not have them, or takes them out. */
export function withPriceTable(blocks: Block[], show: boolean): Block[] {
  const has = blocks.some((b) => b.type === "quote_tables" || /\{\{\s*(quotation|quantitative|qualitative|product)_table\s*\}\}/.test(b.text ?? ""));
  if (!show) return blocks.filter((b) => b.type !== "quote_tables").map((b) => (b.text ? { ...b, text: b.text.replace(/\{\{\s*(quotation|quantitative|qualitative|product)_table\s*\}\}/g, "") } : b));
  if (has) return blocks;
  const at = blocks.findIndex((b) => b.type === "paragraph") + 1;
  return [...blocks.slice(0, at), { id: "prices", type: "quote_tables" }, ...blocks.slice(at)];
}

/** Renders email-safe HTML (tables and inline styles only) from blocks. Irrelevant sections are hidden. */
export function renderBlocksHtml(blocks: Block[], ctx: RenderContext): string {
  const t = ctx.theme;
  const vals = placeholderValues(ctx.snapshot, t, ctx.values);
  const abs = (u: string) => (u.startsWith("/api/") && ctx.absoluteBase ? ctx.absoluteBase + u : u);
  const fillHtml = (txt: string) => esc(fillText(txt, vals)).replace(/\n/g, "<br>").replace(/\{\{\s*(\w+)\s*\}\}/g, (_, k) => inlineToken(k));
  const inlineToken = (k: string) => {
    if (!ctx.snapshot && ["quotation_table", "quantitative_table", "qualitative_table", "product_table"].includes(k)) return "";
    if (k === "quotation_table") return quoteTablesHtml(ctx.snapshot!, t, "all");
    if (k === "quantitative_table") return quoteTablesHtml(ctx.snapshot!, t, "quantitative");
    if (k === "qualitative_table") return quoteTablesHtml(ctx.snapshot!, t, "qualitative");
    if (k === "product_table") return quoteTablesHtml(ctx.snapshot!, t, "other");
    if (k === "signature") return ctx.signatureHtml ?? "";
    if (k === "client_logo") return ctx.snapshot?.clientLogoUrl ? `<img src="${esc(abs(ctx.snapshot.clientLogoUrl))}" alt="" style="max-height:48px">` : "";
    return "";
  };
  const out: string[] = [];
  for (const b of blocks) {
    if (b.showFor?.length && ctx.snapshot && !b.showFor.includes(ctx.snapshot.category)) continue;
    const align = b.align ?? "left";
    switch (b.type) {
      case "heading": { const size = b.level === 1 ? 24 : b.level === 3 ? 16 : 20; out.push(`<div style="font-family:${t.font};font-size:${size}px;font-weight:700;color:${b.color || t.primary};text-align:${align};margin:16px 0 8px">${fillHtml(b.text ?? "")}</div>`); break; }
      case "paragraph": { const txt = fillHtml(b.text ?? ""); if (txt.trim()) out.push(`<div style="font-family:${t.font};font-size:14px;line-height:1.6;color:${t.text};text-align:${align};margin:0 0 12px">${txt}</div>`); break; }
      case "quote_tables": if (ctx.snapshot) out.push(quoteTablesHtml(ctx.snapshot, t, "all")); else out.push(`<div style="padding:12px;border:1px dashed ${t.muted};color:${t.muted};font-size:12px;font-family:${t.font}">The approved quotation tables appear here.</div>`); break;
      case "table": if (b.rows?.length) out.push(table(b.rows[0].map((c) => fillText(c, vals)), b.rows.slice(1).map((r) => r.map((c) => fillText(c, vals))), t)); break;
      case "image": case "banner": case "logo": { const u = safeUrl(b.url); if (!u) break; const img = `<img src="${esc(abs(u))}" alt="${esc(b.alt ?? "")}" style="max-width:100%;${b.type === "logo" ? "max-height:56px;" : ""}${b.width ? `width:${b.width}px;` : b.type === "banner" ? "width:100%;" : ""}border:0;display:inline-block">`; out.push(`<div style="text-align:${align};margin:8px 0">${b.href && safeUrl(b.href) ? `<a href="${esc(b.href)}">${img}</a>` : img}</div>`); break; }
      case "video": { const u = safeUrl(b.url); if (!u || !safeUrl(b.href)) break; out.push(`<div style="text-align:${align};margin:8px 0"><a href="${esc(b.href)}"><img src="${esc(abs(u))}" alt="${esc(b.alt || "Play video")}" style="max-width:100%;border:0"></a><div style="font-size:12px;color:${t.muted};font-family:${t.font}">▶ ${esc(b.label || "Watch the video")}</div></div>`); break; }
      case "divider": out.push(`<hr style="border:0;border-top:1px solid ${b.color || "#E5E7EB"};margin:16px 0">`); break;
      case "spacer": out.push(`<div style="height:${b.width ?? 16}px;line-height:${b.width ?? 16}px">&nbsp;</div>`); break;
      case "button": { const href = safeUrl(fillText(b.href ?? "", vals)); if (!href) break; out.push(`<div style="text-align:${align};margin:12px 0"><a href="${esc(href)}" style="display:inline-block;padding:10px 20px;background:${b.color || t.primary};color:#FFFFFF;text-decoration:none;border-radius:${t.radius}px;font-family:${t.font};font-weight:600;font-size:14px">${esc(fillText(b.label ?? "Open", vals))}</a></div>`); break; }
      case "qr": if (ctx.qrDataUrl) out.push(`<div style="text-align:${align};margin:8px 0"><img src="${ctx.qrDataUrl}" alt="QR code" width="96" height="96"><div style="font-size:11px;color:${t.muted};font-family:${t.font}">${esc(b.label ?? "Scan to verify this quotation")}</div></div>`); break;
      case "social": if (b.links?.length) out.push(`<div style="text-align:${align};margin:8px 0;font-family:${t.font};font-size:12px">${b.links.filter((l) => safeUrl(l.url)).map((l) => `<a href="${esc(l.url)}" style="color:${t.primary};text-decoration:none;margin-right:10px">${esc(l.network)}</a>`).join("")}</div>`); break;
      case "signature": if (ctx.signatureHtml) out.push(`<div style="margin-top:16px">${ctx.signatureHtml}</div>`); break;
      case "html": out.push(sanitizeHtml(fillText(b.text ?? "", vals))); break;
    }
  }
  if (ctx.note?.trim()) out.push(`<div style="margin-top:20px;padding-top:12px;border-top:1px solid #E5E7EB;font-family:${t.font};font-size:11px;line-height:1.55;color:${t.muted}"><b style="color:${t.text}">Note: Terms and conditions</b><br>${esc(ctx.note.trim()).replace(/\n/g, "<br>")}</div>`);
  const header = t.key === PLAIN_VISUAL ? "" : mailHeader(ctx.snapshot, t, vals.company_name ?? "", abs);
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:${t.bg}"><tr><td align="center"><table role="presentation" width="640" cellpadding="0" cellspacing="0" style="max-width:640px;width:100%;background:#FFFFFF;${t.layout === "card" ? `border-radius:${t.radius}px;border:1px solid #E5E7EB;` : ""}">${header}<tr><td style="padding:24px">${out.join("")}</td></tr></table></td></tr></table>`;
}

export function renderBlocksText(blocks: Block[], ctx: RenderContext): string {
  const vals = placeholderValues(ctx.snapshot, ctx.theme, ctx.values);
  const out: string[] = [];
  for (const b of blocks) {
    if (b.showFor?.length && ctx.snapshot && !b.showFor.includes(ctx.snapshot.category)) continue;
    if (b.type === "heading" || b.type === "paragraph") out.push(fillText(b.text ?? "", vals).replace(/\{\{\s*quotation_table\s*\}\}/g, ctx.snapshot ? quoteTablesText(ctx.snapshot) : "").replace(/\{\{\s*\w+\s*\}\}/g, ""));
    else if (b.type === "quote_tables" && ctx.snapshot) out.push(quoteTablesText(ctx.snapshot));
    else if (b.type === "button" && b.href) out.push(`${fillText(b.label ?? "", vals)}: ${fillText(b.href, vals)}`);
    else if (b.type === "table" && b.rows) out.push(b.rows.map((r) => r.join(" | ")).join("\n"));
    else if (b.type === "divider") out.push("----");
  }
  return out.filter(Boolean).join("\n\n");
}

// ------------------------------------------------------------------ signatures
export interface SignatureData { name: string; designation?: string; company?: string; email?: string; phone?: string; website?: string; logoUrl?: string; photoUrl?: string; handwrittenUrl?: string; bannerUrl?: string; bannerHref?: string; videoThumbUrl?: string; videoUrl?: string; social?: { network: string; url: string }[]; vcard?: boolean; disclaimer?: string }
export const SIGNATURE_LAYOUTS = [
  { key: "classic", name: "Classic stacked", description: "Name, title and contact lines with a thin divider." },
  { key: "photo_left", name: "Photo left", description: "Round profile photo beside contact details." },
  { key: "logo_right", name: "Logo right", description: "Details left, company logo right." },
  { key: "executive", name: "Executive band", description: "Coloured side bar with serif name." },
  { key: "compact", name: "Compact one-line", description: "Single line for replies and short notes." },
  { key: "promo", name: "Promotional banner", description: "Contact block with a clickable campaign banner." },
  { key: "handwritten", name: "Handwritten", description: "Scanned handwritten signature above typed details." },
  { key: "video", name: "Video card", description: "Clickable video thumbnail with static fallback." },
] as const;
export type SignatureLayout = (typeof SIGNATURE_LAYOUTS)[number]["key"];

export function renderSignatureHtml(d: SignatureData, layout: SignatureLayout, color = "#0F172A", absoluteBase = ""): string {
  const abs = (u?: string) => { const s = safeUrl(u); return s ? (s.startsWith("/api/") ? absoluteBase + s : s) : ""; };
  const f = "font-family:Arial,Helvetica,sans-serif;";
  const lines = [d.designation && esc(d.designation) + (d.company ? `, ${esc(d.company)}` : ""), !d.designation && d.company && esc(d.company), d.email && `<a href="mailto:${esc(d.email)}" style="color:${color};text-decoration:none">${esc(d.email)}</a>`, d.phone && esc(d.phone), d.website && safeUrl(d.website) && `<a href="${esc(d.website)}" style="color:${color};text-decoration:none">${esc(d.website.replace(/^https?:\/\//, ""))}</a>`].filter(Boolean);
  const social = (d.social ?? []).filter((s) => safeUrl(s.url)).map((s) => `<a href="${esc(s.url)}" style="color:${color};font-size:11px;margin-right:8px;text-decoration:none">${esc(s.network)}</a>`).join("");
  const name = `<div style="${f}font-weight:700;font-size:15px;color:${color}${layout === "executive" ? ";font-family:Georgia,serif;font-size:17px" : ""}">${esc(d.name)}</div>`;
  const details = `${name}<div style="${f}font-size:12px;line-height:1.6;color:#475569">${lines.join(layout === "compact" ? " · " : "<br>")}</div>${social ? `<div style="margin-top:4px">${social}</div>` : ""}`;
  const banner = abs(d.bannerUrl) ? `<div style="margin-top:10px">${safeUrl(d.bannerHref) ? `<a href="${esc(d.bannerHref)}">` : ""}<img src="${esc(abs(d.bannerUrl))}" alt="" style="max-width:480px;width:100%;border:0">${safeUrl(d.bannerHref) ? "</a>" : ""}</div>` : "";
  const disclaimer = d.disclaimer ? `<div style="${f}font-size:10px;color:#94A3B8;margin-top:8px">${esc(d.disclaimer)}</div>` : "";
  let body: string;
  switch (layout) {
    case "photo_left": body = `<table role="presentation" cellpadding="0" cellspacing="0"><tr>${abs(d.photoUrl) ? `<td style="padding-right:12px;vertical-align:top"><img src="${esc(abs(d.photoUrl))}" alt="" width="64" height="64" style="border-radius:32px"></td>` : ""}<td style="vertical-align:top">${details}</td></tr></table>`; break;
    case "logo_right": body = `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="vertical-align:top;padding-right:16px;border-right:2px solid ${color}">${details}</td>${abs(d.logoUrl) ? `<td style="padding-left:16px;vertical-align:middle"><img src="${esc(abs(d.logoUrl))}" alt="" style="max-height:48px"></td>` : ""}</tr></table>`; break;
    case "executive": body = `<table role="presentation" cellpadding="0" cellspacing="0"><tr><td style="width:4px;background:${color}"></td><td style="padding-left:12px">${details}${abs(d.logoUrl) ? `<img src="${esc(abs(d.logoUrl))}" alt="" style="max-height:32px;margin-top:6px">` : ""}</td></tr></table>`; break;
    case "compact": body = `<div style="${f}font-size:12px;color:#475569"><b style="color:${color}">${esc(d.name)}</b>${lines.length ? " · " + lines.join(" · ") : ""}</div>`; break;
    case "handwritten": body = `${abs(d.handwrittenUrl) ? `<img src="${esc(abs(d.handwrittenUrl))}" alt="" style="max-height:48px;display:block;margin-bottom:4px">` : ""}${details}`; break;
    case "video": body = `${details}${abs(d.videoThumbUrl) && safeUrl(d.videoUrl) ? `<div style="margin-top:8px"><a href="${esc(d.videoUrl)}"><img src="${esc(abs(d.videoThumbUrl))}" alt="Play video" style="max-width:240px;border:0"></a></div>` : ""}`; break;
    default: body = `<div style="border-top:1px solid #E2E8F0;padding-top:8px">${details}</div>${abs(d.logoUrl) ? `<img src="${esc(abs(d.logoUrl))}" alt="" style="max-height:36px;margin-top:6px">` : ""}`;
  }
  return `${body}${layout === "promo" || banner ? banner : ""}${disclaimer}`;
}

export const SIGNATURE_SCOPES = ["COMPANY", "BRAND", "DEPARTMENT", "USER", "CLIENT", "CAMPAIGN"] as const;
export type SignatureScope = (typeof SIGNATURE_SCOPES)[number];
export interface SignatureCandidate { id: string; scope: SignatureScope; userId?: string | null; clientId?: string | null; department?: string | null; brand?: string | null; isDefault?: boolean; validFrom?: string | Date | null; validTo?: string | Date | null; status: string }
/** Picks the signature by hierarchy: an override, then campaign, client, user, department, brand, company. */
export function resolveSignature(c: SignatureCandidate[], ctx: { userId: string; clientId?: string | null; department?: string | null; brand?: string | null; now?: Date; overrideId?: string | null }) {
  const now = ctx.now ?? new Date();
  const live = c.filter((s) => s.status === "APPROVED" && (!s.validFrom || new Date(s.validFrom) <= now) && (!s.validTo || new Date(s.validTo) >= now));
  if (ctx.overrideId) { const o = live.find((s) => s.id === ctx.overrideId); if (o) return o; }
  const order: [SignatureScope, (s: SignatureCandidate) => boolean][] = [
    ["CAMPAIGN", () => true], ["CLIENT", (s) => !!ctx.clientId && s.clientId === ctx.clientId], ["USER", (s) => s.userId === ctx.userId],
    ["DEPARTMENT", (s) => !!ctx.department && s.department === ctx.department], ["BRAND", (s) => !ctx.brand || s.brand === ctx.brand], ["COMPANY", () => true],
  ];
  for (const [scope, ok] of order) {
    const m = live.filter((s) => s.scope === scope && ok(s));
    if (m.length) return m.find((s) => s.isDefault) ?? m[0];
  }
  return null;
}

// ------------------------------------------------------------------ email body library
export const EMAIL_STYLES: { key: string; name: string; subject: string; blocks: Omit<Block, "id">[] }[] = [
  { key: "first_time", name: "First-time client", subject: "Quotation {{bid_ref}}: {{project_name}}", blocks: [
    { type: "paragraph", text: "Dear {{contact_name}},\n\nThank you for considering {{company_name}} for {{project_name}}. We are pleased to share our first quotation for you, prepared against the specifications you shared." },
    { type: "heading", level: 2, text: "Your quotation" }, { type: "quote_tables" },
    { type: "paragraph", text: "This quotation is valid until {{validity}}. A short introduction to how we work and our quality controls is attached with the proposal PDF." },
    { type: "paragraph", text: "We would welcome a short call to walk you through the approach and answer any questions." }, { type: "signature" } ] },
  { key: "existing_client", name: "Existing client", subject: "{{bid_ref}}: quotation for {{project_name}}", blocks: [
    { type: "paragraph", text: "Hi {{contact_name}},\n\nGood to work with you again. Please find our quotation for {{project_name}} below, on the same terms as our previous projects unless noted." }, { type: "quote_tables" },
    { type: "paragraph", text: "Valid until {{validity}}. Reply to this email to confirm and we will schedule kick-off." }, { type: "signature" } ] },
  { key: "professional", name: "Professional", subject: "Quotation {{bid_ref}} | {{project_name}}", blocks: [
    { type: "paragraph", text: "Dear {{contact_name}},\n\nPlease find below our quotation for {{project_name}} (reference {{bid_ref}}) covering {{countries}}." }, { type: "quote_tables" },
    { type: "paragraph", text: "The full proposal with assumptions, timeline and terms is attached. The offer is valid until {{validity}}." }, { type: "signature" } ] },
  { key: "friendly", name: "Friendly", subject: "Here's our quote for {{project_name}}", blocks: [
    { type: "paragraph", text: "Hi {{contact_name}},\n\nThanks for thinking of us! Here's what {{project_name}} would look like with us:" }, { type: "quote_tables" },
    { type: "paragraph", text: "Happy to tweak anything. Just hit reply." }, { type: "signature" } ] },
  { key: "premium", name: "Premium", subject: "{{company_name}} proposal for {{client_name}}: {{project_name}}", blocks: [
    { type: "heading", level: 1, text: "{{project_name}}" }, { type: "paragraph", text: "Prepared exclusively for {{client_name}}" }, { type: "divider" },
    { type: "paragraph", text: "Dear {{contact_name}},\n\nIt is our privilege to present this proposal. Every figure below has been reviewed and approved by our commercial team." }, { type: "quote_tables" },
    { type: "button", label: "View full proposal", href: "{{proposal_link}}" }, { type: "signature" } ] },
  { key: "short", name: "Short", subject: "Quote {{bid_ref}}", blocks: [{ type: "paragraph", text: "Hi {{contact_name}}, our quotation for {{project_name}} is below. Total {{grand_total}}, valid until {{validity}}." }, { type: "quote_tables" }, { type: "signature" }] },
  { key: "detailed", name: "Detailed", subject: "Detailed quotation {{bid_ref}}: {{project_name}}", blocks: [
    { type: "paragraph", text: "Dear {{contact_name}},\n\nThank you for the detailed brief. Our quotation for {{project_name}} is structured as follows:" },
    { type: "heading", level: 3, text: "1. Scope" }, { type: "paragraph", text: "Category: {{category}}. Markets: {{countries}}." },
    { type: "heading", level: 3, text: "2. Commercials" }, { type: "quote_tables" },
    { type: "heading", level: 3, text: "3. Validity and terms" }, { type: "paragraph", text: "Valid until {{validity}}. Terms: {{terms}}." }, { type: "signature" } ] },
  { key: "competitive", name: "Competitive", subject: "Best-value quotation for {{project_name}}", blocks: [
    { type: "paragraph", text: "Dear {{contact_name}},\n\nWe have sharpened our pricing for {{project_name}} while keeping our full quality controls in place." }, { type: "quote_tables" },
    { type: "paragraph", text: "We are confident this is a strong offer for the scope. Valid until {{validity}}." }, { type: "signature" } ] },
  { key: "urgent", name: "Urgent", subject: "Time-sensitive: quotation {{bid_ref}}", blocks: [
    { type: "paragraph", text: "Dear {{contact_name}},\n\nAs your timeline is tight, here is our quotation for {{project_name}} so you can decide quickly. We can start within 24 hours of confirmation." }, { type: "quote_tables" }, { type: "signature" } ] },
  { key: "revised", name: "Revised quotation", subject: "Revised quotation {{bid_ref}}: {{project_name}}", blocks: [
    { type: "paragraph", text: "Dear {{contact_name}},\n\nFollowing our discussion, please find the revised quotation for {{project_name}}. This replaces our earlier version." }, { type: "quote_tables" }, { type: "signature" } ] },
  { key: "discount", name: "Discount proposal", subject: "Special pricing for {{project_name}}", blocks: [
    { type: "paragraph", text: "Dear {{contact_name}},\n\nWe are pleased to offer a discount of {{discount}} on {{project_name}}, reflected in the quotation below." }, { type: "quote_tables" }, { type: "signature" } ] },
  { key: "negotiation", name: "Negotiation", subject: "Re: pricing for {{project_name}}", blocks: [
    { type: "paragraph", text: "Dear {{contact_name}},\n\nThank you for your feedback on pricing. We have reviewed the scope and can offer the revised figures below. Happy to discuss any element further." }, { type: "quote_tables" }, { type: "signature" } ] },
  { key: "final_offer", name: "Final offer", subject: "Final offer: {{project_name}}", blocks: [
    { type: "paragraph", text: "Dear {{contact_name}},\n\nThis is our best and final offer for {{project_name}}. It reflects the maximum flexibility we can provide without affecting quality." }, { type: "quote_tables" }, { type: "paragraph", text: "The offer stands until {{validity}}." }, { type: "signature" } ] },
  { key: "tender", name: "Tender", subject: "Tender response {{bid_ref}}: {{project_name}}", blocks: [
    { type: "paragraph", text: "To the evaluation committee,\n\n{{company_name}} submits the following commercial response for {{project_name}}. The technical response and compliance documents are attached." }, { type: "quote_tables" }, { type: "signature" } ] },
  { key: "renewal", name: "Renewal", subject: "Renewal proposal: {{project_name}}", blocks: [
    { type: "paragraph", text: "Dear {{contact_name}},\n\nAs the current term approaches its end, here is our renewal proposal for {{project_name}}." }, { type: "quote_tables" }, { type: "signature" } ] },
  { key: "follow_up", name: "Follow-up", subject: "Following up: quotation {{bid_ref}}", blocks: [
    { type: "paragraph", text: "Hi {{contact_name}},\n\nI wanted to check whether you had a chance to review our quotation for {{project_name}}. A quick summary is below." }, { type: "quote_tables" }, { type: "signature" } ] },
  { key: "vendor_rfq", name: "Vendor request", subject: "Request for quotation: {{project_name}}", blocks: [
    { type: "paragraph", text: "Hello,\n\nWe would like your feasibility and pricing for the study below. Please respond through your private vendor link before the deadline." }, { type: "signature" } ] },
  { key: "custom", name: "Custom (blank)", subject: "{{project_name}}", blocks: [{ type: "paragraph", text: "Dear {{contact_name}}," }, { type: "quote_tables" }, { type: "signature" }] },
];
export const withIds = (blocks: Omit<Block, "id">[]): Block[] => blocks.map((b, i) => ({ ...b, id: `b${i + 1}` }) as Block);

// ------------------------------------------------------------------ PDF themes and document types
/** Shape of the coloured header and footer of a PDF design. */
export type PdfShape = "wave" | "diagonal" | "band" | "arc" | "circles" | "mosaic" | "clean";
export interface PdfDesign { key: string; name: string; description: string; /** E-mail design with the same look */ style: string; shape: PdfShape; from: string; to: string; accent: string; tint: string }
export const PDF_THEMES: PdfDesign[] = [
  { key: "aurora", name: "Aurora", description: "Violet to pink with a flowing wave.", style: "glass_fluent", shape: "wave", from: "#6D28D9", to: "#DB2777", accent: "#F59E0B", tint: "#FAF5FF" },
  { key: "ocean", name: "Ocean", description: "Deep blue to turquoise waves.", style: "ocean_breeze", shape: "wave", from: "#1E40AF", to: "#06B6D4", accent: "#22D3EE", tint: "#F0F9FF" },
  { key: "sunset", name: "Sunset", description: "Orange to rose with bold diagonals.", style: "creative_business", shape: "diagonal", from: "#EA580C", to: "#E11D48", accent: "#FBBF24", tint: "#FFF7ED" },
  { key: "emerald", name: "Emerald", description: "Fresh greens with a soft arc.", style: "quick_commercial", shape: "arc", from: "#065F46", to: "#10B981", accent: "#A3E635", tint: "#F0FDF4" },
  { key: "carnival", name: "Carnival", description: "Multicolour geometric blocks.", style: "carnival", shape: "mosaic", from: "#4338CA", to: "#7C3AED", accent: "#F97316", tint: "#F5F3FF" },
  { key: "corporate", name: "Corporate", description: "Clean blue band, classic and clear.", style: "modern_corporate", shape: "band", from: "#1D4ED8", to: "#0EA5E9", accent: "#0EA5E9", tint: "#EFF6FF" },
  { key: "international", name: "International", description: "Teal with globe circles, suited to many countries.", style: "elegant_international", shape: "circles", from: "#115E59", to: "#14B8A6", accent: "#FBBF24", tint: "#F0FDFA" },
  { key: "royal", name: "Royal", description: "Deep purple with a gold arc.", style: "royal_professional", shape: "arc", from: "#3B0764", to: "#7E22CE", accent: "#EAB308", tint: "#FAF5FF" },
  { key: "executive", name: "Executive", description: "Navy and gold with sharp diagonals.", style: "executive_premium", shape: "diagonal", from: "#0F172A", to: "#1E3A5F", accent: "#D4A640", tint: "#F8FAFC" },
  { key: "commercial", name: "Commercial", description: "Green band with circles and strong totals.", style: "quick_commercial", shape: "circles", from: "#166534", to: "#65A30D", accent: "#FACC15", tint: "#F7FEE7" },
  { key: "minimal", name: "Minimal", description: "White page, thin lines, one accent.", style: "luxury_minimal", shape: "clean", from: "#111827", to: "#111827", accent: "#6366F1", tint: "#F9FAFB" },
];
export const DEFAULT_PDF_THEME = "aurora";
export const pdfDesign = (key?: string | null) => PDF_THEMES.find((p) => p.key === key) ?? PDF_THEMES[0];
export const PDF_LAYOUTS = ["compact", "detailed", "country_wise"] as const;
export const DOCUMENT_TYPES: Record<string, string> = {
  QUOTATION: "Quotation", COMMERCIAL_PROPOSAL: "Commercial proposal", TECHNICAL_PROPOSAL: "Technical proposal", COMBINED_PROPOSAL: "Combined proposal",
  TENDER: "Tender response", PROFORMA: "Proforma invoice", SOW: "Statement of work", BOQ: "Bill of quantities", AMC: "AMC proposal",
  SUBSCRIPTION: "Subscription proposal", RENEWAL: "Renewal proposal",
};

// ------------------------------------------------------------------ terms library
export const TERMS_CATEGORIES = ["quantitative", "qualitative", "mixed", "industry", "product", "service", "vendor", "procurement", "client"] as const;
export interface TermsSeed { category: (typeof TERMS_CATEGORIES)[number]; title: string; body: string; mandatory?: boolean; topics?: Record<string, string> }
export const TERMS_LIBRARY: TermsSeed[] = [
  { category: "quantitative", title: "Valid completes", body: "Only completes that pass the agreed quality checks and fall within the agreed quotas are invoiced.", mandatory: true },
  { category: "quantitative", title: "Quality rejection", body: "The client may reject completes for speeding, straight-lining or failed attention checks within 10 working days of field close. Rejected completes are replaced or credited." },
  { category: "quantitative", title: "LOI and IR changes", body: "Prices assume the LOI and incidence stated in the quotation. If the actual median LOI exceeds the estimate by more than 20% or the incidence falls below 80% of the estimate, prices will be revised by mutual agreement before further fieldwork." },
  { category: "quantitative", title: "Quotas and reconciliation", body: "Final counts are reconciled against the platform record within 5 working days of field close.", topics: { reconciliation_days: "5" } },
  { category: "quantitative", title: "Cancellation", body: "If the project is cancelled after launch, completes collected and set-up costs incurred are invoiced." },
  { category: "quantitative", title: "Payment", body: "Invoices are payable within 30 days of the invoice date.", mandatory: true, topics: { payment_days: "30" } },
  { category: "quantitative", title: "Data privacy", body: "Respondent personal data is processed in line with applicable data protection law and never shared with the client without consent.", mandatory: true },
  { category: "qualitative", title: "Recruitment", body: "Participants are recruited against the agreed screener. Recruitment is complete once the confirmed participant list is shared." },
  { category: "qualitative", title: "No-shows and replacements", body: "No-shows are replaced at no extra cost where time allows; otherwise the recruitment fee for that participant is credited." },
  { category: "qualitative", title: "Incentives", body: "Participant incentives are passed through at cost and paid only to participants who attend." },
  { category: "qualitative", title: "Rescheduling", body: "Sessions rescheduled by the client with less than 48 hours' notice may incur a rescheduling fee." },
  { category: "qualitative", title: "Consent and recordings", body: "Sessions are recorded only with participant consent. Recordings are confidential and retained for 90 days unless agreed otherwise.", mandatory: true },
  { category: "qualitative", title: "Payment", body: "50% is invoiced on confirmation and 50% on delivery, payable within 30 days.", mandatory: true, topics: { payment_days: "30" } },
  { category: "mixed", title: "Combined terms", body: "Quantitative and qualitative terms both apply to their respective components." },
  { category: "product", title: "Delivery and warranty", body: "Products are delivered within the agreed lead time. Manufacturing defects are covered for 12 months from delivery." },
  { category: "service", title: "Service levels", body: "Service levels and response times are as stated in the statement of work." },
  { category: "service", title: "Payment", body: "Service fees are invoiced monthly in advance and payable within 15 days.", topics: { payment_days: "15" } },
  { category: "service", title: "Changes to the scope", body: "The price covers the scope stated in the quotation. Work beyond it is quoted separately and starts after written approval." },
  { category: "service", title: "Confidentiality", body: "Material received from the client is used only for this project and is not shared with third parties without consent." },
  { category: "vendor", title: "Vendor quality", body: "The vendor guarantees that all completes meet the agreed quality standards and accepts replacement of rejected completes." },
  { category: "vendor", title: "Vendor confidentiality", body: "The vendor shall not contact or identify the end client and shall keep all study materials confidential.", mandatory: true },
  { category: "procurement", title: "Purchase order", body: "Work starts only on a signed purchase order. Invoices must quote the PO number." },
];
export const STANDARD_TERM = /^std:[a-z]+:[a-z0-9-]+$/;
/**
 * Clauses for organisations that have not approved any of their own, so that no quotation goes out without terms.
 * A payment clause is left out when the bid states its own payment terms.
 */
export function standardTerms(bidCategory: string, ownPayment = false) {
  const mixed = bidCategory === "mixed";
  const list = TERMS_LIBRARY.filter((t) => (bidCategory === "other" ? t.category === "service" && t.title !== "Payment" : termsCategoriesFor(bidCategory).includes(t.category)) && !(ownPayment && t.title === "Payment"));
  return list.map((t) => ({
    id: `std:${t.category}:${t.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`, category: t.category as string, body: t.body, topics: t.topics ?? {},
    // Both parts of a mixed study have a clause with this name, and they say different things.
    title: mixed && list.filter((x) => x.title === t.title).length > 1 ? `${t.title} (${t.category} part)` : t.title,
  }));
}
/** Combines terms for a bid and flags conflicting values on the same topic (for example different payment days). */
export function combineTerms(items: { id: string; title: string; category: string; topics?: Record<string, string> | null }[]) {
  const seen = new Map<string, { value: string; id: string; title: string }>();
  const conflicts: { topic: string; a: string; b: string; values: [string, string] }[] = [];
  for (const t of items) for (const [k, v] of Object.entries(t.topics ?? {})) {
    const prev = seen.get(k);
    if (prev && prev.value !== v) conflicts.push({ topic: k, a: prev.title, b: t.title, values: [prev.value, v] });
    else if (!prev) seen.set(k, { value: v, id: t.id, title: t.title });
  }
  return { conflicts };
}
export const termsCategoriesFor = (bidCategory: string): string[] => (bidCategory === "mixed" ? ["quantitative", "qualitative", "mixed"] : bidCategory === "other" ? ["industry", "product", "service"] : [bidCategory]);
