/**
 * Vendor quotations: the form a vendor fills in, where each vendor stands, and an explainable score.
 * Pure functions, so the vendor portal, the application, the API and the tests use the same rules.
 */
import Decimal from "decimal.js";

// ------------------------------------------------------------------ The form
export type FieldMode = "off" | "optional" | "required";
export type FieldKind = "text" | "long" | "money" | "percent" | "days" | "int" | "date" | "choice";
export interface QuoteField { key: string; section: QuoteSection; label: string; kind: FieldKind; hint?: string; options?: { value: string; label: string }[]; /** In the standard form */ standard?: FieldMode }
export const QUOTE_SECTIONS = { commercial: "Commercial details", timeline: "Project timeline", capability: "Project capabilities", terms: "Terms and further details" } as const;
export type QuoteSection = keyof typeof QUOTE_SECTIONS;
export const FEASIBILITY = [{ value: "FULL", label: "Yes, completely" }, { value: "PARTLY", label: "Partly" }, { value: "NO", label: "No" }];

const q = (section: QuoteSection, key: string, label: string, kind: FieldKind, standard: FieldMode = "off", more: Partial<QuoteField> = {}): QuoteField => ({ key, section, label, kind, standard, ...more });
export const QUOTE_FIELDS: QuoteField[] = [
  q("commercial", "costPerSample", "Cost per sample", "money"),
  q("commercial", "pmCost", "Project management", "money", "optional"),
  q("commercial", "programmingCost", "Programming", "money", "optional"),
  q("commercial", "dataCost", "Data processing", "money", "optional"),
  q("commercial", "translationCost", "Translation", "money", "optional"),
  q("commercial", "otherCost", "Other charges", "money", "optional"),
  q("commercial", "otherCostNote", "What the other charges are for", "text", "optional"),
  q("commercial", "taxPercent", "Tax", "percent", "optional"),
  q("commercial", "discount", "Discount offered", "money", "optional"),
  q("commercial", "minimumValue", "Minimum project value", "money"),
  q("timeline", "startDate", "Project start date", "date", "optional"),
  q("timeline", "recruitmentDays", "Recruitment", "days", "optional"),
  q("timeline", "fieldworkDays", "Fieldwork", "days", "optional"),
  q("timeline", "deliveryDays", "Data delivery", "days", "optional"),
  q("timeline", "totalDays", "Total project duration", "days", "required"),
  q("timeline", "deliveryDate", "Expected delivery date", "date", "optional"),
  q("timeline", "dependencies", "What the timeline depends on", "long", "optional"),
  q("capability", "feasibility", "Can you do this project?", "choice", "required", { options: FEASIBILITY }),
  q("capability", "feasibilityNote", "About the feasibility", "long", "optional"),
  q("capability", "sampleCapacity", "Sample you can deliver", "int", "optional"),
  q("capability", "audienceCoverage", "Audience coverage", "text", "optional"),
  q("capability", "geographicCoverage", "Geographic coverage", "text"),
  q("capability", "experience", "Experience with this methodology", "long", "optional"),
  q("capability", "qualityProcess", "Quality assurance process", "long", "optional"),
  q("capability", "recruitmentApproach", "Recruitment approach", "long"),
  q("capability", "certifications", "Certifications and compliance", "text", "optional"),
  q("terms", "commercialTerms", "Commercial terms", "long"),
  q("terms", "paymentTerms", "Payment terms", "text", "optional"),
  q("terms", "advancePercent", "Advance payment", "percent", "optional"),
  q("terms", "cancellationTerms", "Cancellation terms", "long"),
  q("terms", "validUntil", "Quotation valid until", "date", "optional"),
  q("terms", "exclusions", "Not included", "long"),
  q("terms", "assumptions", "Assumptions", "long", "optional"),
  q("terms", "notes", "Remarks", "long", "optional"),
];
export const PRICE_WAYS = { COUNTRY: "Price per country", LINES: "Price per service or methodology", TOTAL: "One price for the whole project" } as const;
export type PriceWay = keyof typeof PRICE_WAYS;
export const DOCUMENT_KINDS = { PROPOSAL: "Quotation proposal", PROFILE: "Company profile", CERTIFICATE: "Certificate", METHODOLOGY: "Methodology document", COSTS: "Price breakdown", OTHER: "Other document" } as const;
export type DocumentKind = keyof typeof DOCUMENT_KINDS;
/** What a vendor may upload. The API also compares the first bytes with the name. */
export const QUOTE_FILES = { types: /\.(pdf|docx?|xlsx?|pptx?|csv|txt|png|jpe?g|webp)$/i, accept: ".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.csv,.txt,.png,.jpg,.jpeg,.webp", bytes: 8 * 1024 * 1024, count: 12 };

export interface QuoteFormSetup { fields: Record<string, FieldMode>; ways: PriceWay[]; documents: FieldMode }
export const STANDARD_FORM: QuoteFormSetup = { fields: Object.fromEntries(QUOTE_FIELDS.map((f) => [f.key, f.standard ?? "off"])), ways: ["COUNTRY", "LINES", "TOTAL"], documents: "optional" };
const FORM_SHORT = new Set(["taxPercent", "totalDays", "feasibility", "sampleCapacity", "paymentTerms", "validUntil", "notes"]);
export const FORM_PRESETS: { key: string; name: string; text: string; setup: QuoteFormSetup }[] = [
  { key: "short", name: "Quick quote", text: "Price, duration and feasibility only", setup: { fields: Object.fromEntries(QUOTE_FIELDS.map((f) => [f.key, FORM_SHORT.has(f.key) ? (f.standard === "required" ? "required" : "optional") : "off"])), ways: ["COUNTRY", "TOTAL"], documents: "optional" } },
  { key: "standard", name: "Standard", text: "What most projects need for a fair comparison", setup: STANDARD_FORM },
  { key: "full", name: "Complete", text: "Every question about costs, timeline, capabilities and terms", setup: { fields: Object.fromEntries(QUOTE_FIELDS.map((f) => [f.key, f.standard === "required" ? "required" : "optional"])), ways: ["COUNTRY", "LINES", "TOTAL"], documents: "optional" } },
];
/** The form of a request, complete whatever was stored. */
export function quoteForm(stored: unknown): QuoteFormSetup {
  const s = (stored ?? {}) as Partial<QuoteFormSetup>; const ok = (v: unknown): v is FieldMode => v === "off" || v === "optional" || v === "required";
  const ways = (s.ways ?? []).filter((w) => w in PRICE_WAYS);
  return { fields: Object.fromEntries(QUOTE_FIELDS.map((f) => { const v = s.fields?.[f.key]; return [f.key, ok(v) ? v : s.fields ? "off" : STANDARD_FORM.fields[f.key]]; })), ways: ways.length ? ways : STANDARD_FORM.ways, documents: ok(s.documents) ? s.documents : STANDARD_FORM.documents };
}

export interface PriceLine { country: string; cpi?: string | null; setupFee?: string | null; feasible?: number | null; note?: string }
export interface PriceItem { id: string; service: string; country?: string | null; quantity: string; unitRate: string }
export interface QuoteAnswer { currency: string; way: PriceWay; lines: PriceLine[]; items: PriceItem[]; total: string; taxIncluded: boolean; reference: string; fields: Record<string, string>; files: { id: string; kind: DocumentKind }[] }
export const emptyAnswer = (currency = "USD", way: PriceWay = "COUNTRY"): QuoteAnswer => ({ currency, way, lines: [], items: [], total: "", taxIncluded: false, reference: "", fields: {}, files: [] });

const NUM = /^\d{1,13}(\.\d{1,5})?$/, DAY = /^\d{4}-\d{2}-\d{2}$/;
const num = (v: string | null | undefined) => !!v && NUM.test(v);
export const CHARGES = ["pmCost", "programmingCost", "dataCost", "translationCost", "otherCost"] as const;
const sum = (v: (string | null | undefined)[]) => v.reduce((a, x) => (num(x) ? a.add(x as string) : a), new Decimal(0));

/** The price before charges, discount and tax. */
export function answerBase(a: QuoteAnswer, needs: { country: string; sampleSize: number }[]): Decimal {
  if (a.way === "TOTAL") return sum([a.total]);
  if (a.way === "LINES") return a.items.reduce((s, x) => (num(x.quantity) && num(x.unitRate) ? s.add(new Decimal(x.quantity).mul(x.unitRate)) : s), new Decimal(0));
  return a.lines.reduce((s, l) => s.add(num(l.cpi) ? new Decimal(l.cpi as string).mul(needs.find((n) => n.country === l.country)?.sampleSize || 1) : 0).add(num(l.setupFee) ? (l.setupFee as string) : 0), new Decimal(0));
}
export interface AnswerTotals { base: string; charges: string; discount: string; net: string; tax: string; total: string }
/** Only for showing the vendor what it adds up to. The API works out the stored figures itself. */
export function answerTotals(a: QuoteAnswer, needs: { country: string; sampleSize: number }[], form: QuoteFormSetup): AnswerTotals {
  const on = (k: string) => (form.fields[k] !== "off" ? a.fields[k] : undefined); const base = answerBase(a, needs), charges = sum(CHARGES.map(on)), discount = Decimal.min(sum([on("discount")]), base); const net = base.sub(discount).add(charges); const pct = new Decimal(num(on("taxPercent")) ? (on("taxPercent") as string) : 0);
  const tax = a.taxIncluded ? net.sub(net.div(pct.div(100).add(1))) : net.mul(pct).div(100);
  return { base: base.toFixed(2), charges: charges.toFixed(2), discount: discount.toFixed(2), net: (a.taxIncluded ? net.sub(tax) : net).toFixed(2), tax: tax.toFixed(2), total: (a.taxIncluded ? net : net.add(tax)).toFixed(2) };
}

export interface AnswerProblem { path: string; message: string; section: QuoteSection | "documents" }
/** What is missing or wrong. The same list stops the vendor's button and the API. */
export function answerProblems(a: QuoteAnswer, form: QuoteFormSetup, needs: { country: string; sampleSize: number }[], today = new Date().toISOString().slice(0, 10)): AnswerProblem[] {
  const out: AnswerProblem[] = []; const add = (path: string, message: string, section: AnswerProblem["section"] = "commercial") => out.push({ path, message, section });
  if (!/^[A-Z]{3}$/.test(a.currency)) add("currency", "Choose a currency");
  if (!form.ways.includes(a.way)) add("way", "Choose how you give your price");
  if (a.way === "TOTAL" && !(num(a.total) && Number(a.total) > 0)) add("total", "Enter your total price");
  if (a.way === "COUNTRY") {
    const known = new Set(needs.map((n) => n.country)); if (!a.lines.some((l) => num(l.cpi) && Number(l.cpi) > 0)) add("lines", "Enter a price for at least one country");
    a.lines.forEach((l, i) => { if (!known.has(l.country)) add(`lines.${i}`, "This country is not part of the request"); for (const k of ["cpi", "setupFee"] as const) if (l[k] && !num(l[k])) add(`lines.${i}.${k}`, "Enter an amount"); if (l.feasible != null && !(Number.isInteger(l.feasible) && l.feasible >= 0 && l.feasible <= 10_000_000)) add(`lines.${i}.feasible`, "Enter a whole number"); });
    if (new Set(a.lines.map((l) => l.country)).size !== a.lines.length) add("lines", "A country is listed twice");
  }
  if (a.way === "LINES") {
    if (!a.items.length) add("items", "Add at least one line"); a.items.forEach((x, i) => { if (!x.service.trim()) add(`items.${i}.service`, "Name the service"); if (!(num(x.quantity) && Number(x.quantity) > 0)) add(`items.${i}.quantity`, "Enter a quantity"); if (!num(x.unitRate)) add(`items.${i}.unitRate`, "Enter a price"); });
    if (a.items.length && !answerBase(a, needs).gt(0)) add("items", "Enter a price for at least one line");
  }
  for (const f of QUOTE_FIELDS) {
    const mode = form.fields[f.key]; const v = (a.fields[f.key] ?? "").trim(); if (mode === "off") continue; const bad = (m: string) => add(`fields.${f.key}`, m, f.section);
    if (!v) { if (mode === "required") bad("Please fill this in"); continue; }
    if (f.kind === "money" && !num(v)) bad("Enter an amount"); if (f.kind === "percent" && !(num(v) && Number(v) <= 100)) bad("Enter a percentage from 0 to 100");
    if (f.kind === "days" && !(/^\d{1,4}$/.test(v) && Number(v) <= 3650)) bad("Enter a number of days"); if (f.kind === "int" && !(/^\d{1,8}$/.test(v) && Number(v) <= 10_000_000)) bad("Enter a whole number");
    if (f.kind === "date") { if (!DAY.test(v) || Number.isNaN(Date.parse(v))) bad("Choose a date"); else if (v < today) bad("Choose a date that lies ahead"); }
    if (f.kind === "choice" && !f.options?.some((o) => o.value === v)) bad("Choose an answer"); if (f.kind === "text" && v.length > 300) bad("At most 300 characters"); if (f.kind === "long" && v.length > 4000) bad("At most 4,000 characters");
  }
  const on = (k: string) => form.fields[k] !== "off" && a.fields[k];
  if (on("discount") && num(a.fields.discount) && answerBase(a, needs).lt(a.fields.discount)) add("fields.discount", "The discount is larger than the price");
  if (on("otherCost") && Number(a.fields.otherCost) > 0 && form.fields.otherCostNote !== "off" && !a.fields.otherCostNote?.trim()) add("fields.otherCostNote", "Say what the other charges are for");
  if (a.taxIncluded && !(on("taxPercent") && Number(a.fields.taxPercent) > 0)) add("fields.taxPercent", "Enter the tax rate that is included in the price");
  if (a.files.length > QUOTE_FILES.count) add("files", `Add at most ${QUOTE_FILES.count} files`, "documents"); if (form.documents === "required" && !a.files.length) add("files", "Add at least one document", "documents");
  return out;
}

// ------------------------------------------------------------------ Where a vendor stands
export const QUOTE_STAGES = {
  PREPARED: "Not sent yet", INVITED: "Invitation Sent", OPENED: "Link Opened", VIEWED: "RFQ Viewed", IN_PROGRESS: "Quotation In Progress", SUBMITTED: "Quotation Submitted", REVISION_REQUESTED: "Revision Requested", REVISED: "Revised Quotation Received",
  EVALUATION: "Under Evaluation", SHORTLISTED: "Shortlisted", SELECTED: "Selected", REJECTED: "Rejected", EXPIRED: "Expired", DECLINED: "Declined", CANCELLED: "Cancelled",
} as const;
export type QuoteStage = keyof typeof QUOTE_STAGES;
type When = Date | string | null | undefined;
export interface StageFacts { requestStatus: string; status: string; phase?: string | null; sent: boolean; viewedAt: When; seenAt: When; startedAt: When; draftAt: When; quotes: number; lastQuoteAt: When; revisionAskedAt: When; evalStatus: string | null; evalAt: When; dueAt: Date | string; cancelled: boolean; selected: boolean }
const at = (v: When) => (v ? +new Date(v) : 0);
/** Follows from recorded events only. The later of two things that happened decides. */
export function quoteStage(f: StageFacts, now = new Date()): QuoteStage {
  if (f.selected) return "SELECTED"; if (f.cancelled || f.requestStatus === "CANCELLED") return "CANCELLED"; if (f.status === "DECLINED") return "DECLINED";
  if (f.quotes) {
    if (f.status === "NOT_SELECTED" || f.phase === "REJECTED" || f.evalStatus === "REJECTED") return "REJECTED";
    if (at(f.revisionAskedAt) > at(f.lastQuoteAt)) return "REVISION_REQUESTED"; const fresh = at(f.lastQuoteAt) > at(f.evalAt);
    if (!fresh && (f.evalStatus === "SHORTLISTED" || f.evalStatus === "PREFERRED")) return "SHORTLISTED"; if (!fresh && f.evalStatus === "UNDER_EVALUATION") return "EVALUATION";
    return f.quotes > 1 ? "REVISED" : "SUBMITTED";
  }
  if ((f.status === "NOT_SELECTED" && f.requestStatus !== "AWARDED") || f.evalStatus === "REJECTED") return "REJECTED"; if (f.requestStatus !== "DRAFT" && (at(f.dueAt) < +now || ["CLOSED", "AWARDED"].includes(f.requestStatus))) return "EXPIRED";
  if (f.startedAt || f.draftAt) return "IN_PROGRESS"; if (f.seenAt) return "VIEWED"; if (f.viewedAt) return "OPENED"; return f.sent ? "INVITED" : "PREPARED";
}
/** May this vendor send a quotation now? null: yes. Otherwise the reason, in words for the vendor. */
export function submitProblem(f: { requestStatus: string; status: string; quotes: number; revisions: string; revisionAskedAt: When; lastQuoteAt: When; dueAt: Date | string; revisionUntil: When; cancelled: boolean }, now = new Date()): string | null {
  if (f.cancelled || f.requestStatus === "CANCELLED") return "This request was withdrawn"; if (["SELECTED", "NOT_SELECTED"].includes(f.status) || f.requestStatus === "AWARDED") return "A decision has already been made on this request";
  if (f.requestStatus !== "SENT") return "This request is not open for quotations"; if (f.status === "DECLINED") return "You declined this request"; const asked = f.quotes > 0 && at(f.revisionAskedAt) > at(f.lastQuoteAt);
  if ((asked && f.revisionUntil ? Math.max(at(f.revisionUntil), at(f.dueAt)) : at(f.dueAt)) < +now) return "The response deadline has passed. Ask the buyer to extend it.";
  return f.quotes > 0 && f.revisions !== "FREE" && !asked ? "Your quotation is submitted and locked. Ask the buyer if you want to change it." : null;
}

// ------------------------------------------------------------------ Score
export const CRITERIA = {
  commercial: { name: "Commercial competitiveness", text: "The lowest price before tax gets 100, others their share of it" }, quality: { name: "Vendor quality", text: "Quality score in the vendor's record" }, feasibility: { name: "Technical feasibility", text: "What the vendor can deliver of the sample" }, timeline: { name: "Timeline", text: "The shortest duration gets 100" },
  performance: { name: "Previous performance", text: "Performance score from finished work" }, experience: { name: "Relevant project experience", text: "Work this vendor has finished for you, full marks from five orders" }, compliance: { name: "Compliance and documentation", text: "Certifications, quality process, documents and a checked vendor record" }, payment: { name: "Payment terms", text: "The less paid in advance, the better" },
} as const;
export type Criterion = keyof typeof CRITERIA;
export const CRITERION_KEYS = Object.keys(CRITERIA) as Criterion[];
export type ScoreWeights = Record<Criterion, number>;
export const SCORE_WEIGHTS: ScoreWeights = { commercial: 35, quality: 15, feasibility: 15, timeline: 10, performance: 10, experience: 5, compliance: 5, payment: 5 };
export const WEIGHT_PRESETS: { name: string; weights: ScoreWeights }[] = [
  { name: "Balanced", weights: SCORE_WEIGHTS }, { name: "Price first", weights: { commercial: 60, quality: 10, feasibility: 10, timeline: 5, performance: 5, experience: 0, compliance: 5, payment: 5 } },
  { name: "Quality first", weights: { commercial: 20, quality: 25, feasibility: 15, timeline: 5, performance: 20, experience: 10, compliance: 5, payment: 0 } }, { name: "Fast delivery", weights: { commercial: 25, quality: 10, feasibility: 20, timeline: 35, performance: 10, experience: 0, compliance: 0, payment: 0 } },
];
export function weightsOf(v: unknown): ScoreWeights { const w = (v ?? {}) as Partial<ScoreWeights>; const out = Object.fromEntries(CRITERION_KEYS.map((k) => [k, Math.max(0, Math.min(100, Number(w[k]) || 0))])) as ScoreWeights; return CRITERION_KEYS.some((k) => out[k] > 0) ? out : SCORE_WEIGHTS; }

export interface ScoreFacts { id: string; /** Before tax, in one currency. null: no price or no exchange rate */ net: number | null; days: number | null; need: number; capacity: number | null; feasible: string | null; quality: number | null; performance: number | null; finished: number; certifications: boolean; process: boolean; documents: number; verified: boolean; advance: number | null; /** Marks a person gave, 0 to 100. They replace the calculated one. */ marks: Partial<Record<Criterion, number>> }
export interface ScorePartOf { key: Criterion; weight: number; value: number | null; reason: string; byHand: boolean }
export interface QuoteScore { id: string; score: number | null; rank: number | null; parts: ScorePartOf[]; /** Share of the weights that rests on facts */ coverage: number }
/** A criterion without facts is left out and named, never guessed. Nothing here selects a vendor. */
export function scoreQuotes(rows: ScoreFacts[], weights: ScoreWeights): QuoteScore[] {
  const prices = rows.map((r) => r.net).filter((x): x is number => x !== null && x > 0), low = prices.length ? Math.min(...prices) : null; const spans = rows.map((r) => r.days).filter((x): x is number => x !== null && x > 0), fast = spans.length ? Math.min(...spans) : null;
  const of = (r: ScoreFacts): Record<Criterion, [number | null, string]> => {
    const cover = r.capacity !== null && r.need > 0 ? Math.min(100, (r.capacity / r.need) * 100) : null; const said = r.feasible === "FULL" ? 100 : r.feasible === "PARTLY" ? 50 : r.feasible === "NO" ? 0 : null; const feas = cover === null ? said : said === null ? cover : Math.min(cover, said);
    const have = [r.certifications && "certifications", r.process && "quality process", r.documents > 0 && "documents", r.verified && "checked record"].filter(Boolean) as string[];
    return {
      commercial: r.net && low ? [(low / r.net) * 100, r.net === low ? "Lowest price" : `${(((r.net - low) / low) * 100).toFixed(1)}% above the lowest price`] : [null, "No price that can be compared"],
      quality: r.quality !== null ? [r.quality, `Quality score ${r.quality} in the vendor's record`] : [null, "No quality score on record"], feasibility: feas !== null ? [feas, cover !== null ? `Can deliver ${Math.round(cover)}% of the sample` : r.feasible === "FULL" ? "Vendor says it can do all of it" : r.feasible === "PARTLY" ? "Vendor can do a part of it" : "Vendor says it is not feasible"] : [null, "No answer about feasibility"],
      timeline: r.days && fast ? [(fast / r.days) * 100, r.days === fast ? `Shortest duration, ${r.days} days` : `${r.days} days, ${r.days - fast} more than the shortest`] : [null, "No duration given"], performance: r.performance !== null ? [r.performance, `Performance score ${Math.round(r.performance)}`] : [null, "Not enough finished work for a performance score"],
      experience: r.finished > 0 ? [Math.min(100, r.finished * 20), `${r.finished} finished ${r.finished === 1 ? "order" : "orders"} for you`] : [null, "No finished work for you yet"], compliance: [have.length * 25, have.length ? `Has ${have.join(", ")}` : "No certification, process or document given"], payment: r.advance !== null ? [100 - r.advance, r.advance ? `${r.advance}% in advance` : "Nothing in advance"] : [null, "No advance payment stated"],
    };
  };
  const out = rows.map((r): QuoteScore => {
    const got = of(r); const parts = CRITERION_KEYS.filter((k) => weights[k] > 0).map((k): ScorePartOf => { const m = r.marks[k]; const by = typeof m === "number"; const v = by ? m : got[k][0]; return { key: k, weight: weights[k], value: v === null ? null : Math.round(Math.max(0, Math.min(100, v)) * 10) / 10, reason: by ? "Marked by your team" : got[k][1], byHand: by }; });
    const all = parts.reduce((a, p) => a + p.weight, 0), known = parts.filter((p) => p.value !== null), w = known.reduce((a, p) => a + p.weight, 0); const priced = r.net !== null || r.marks.commercial !== undefined;
    return { id: r.id, score: w && priced ? Math.round((known.reduce((a, p) => a + p.weight * (p.value as number), 0) / w) * 10) / 10 : null, rank: null, parts, coverage: all ? Math.round((w / all) * 100) : 0 };
  });
  [...out].filter((x) => x.score !== null).sort((a, b) => (b.score as number) - (a.score as number)).forEach((x, i, l) => { x.rank = i && l[i - 1].score === x.score ? l[i - 1].rank : i + 1; }); return out;
}

/** Quotations that look alike: the same price and duration, or the same file. For people who evaluate; never shown to vendors. */
export function sameQuotes(rows: { id: string; net: string | null; currency: string; days: number | null; files: string[] }[]): { ids: [string, string]; why: string }[] {
  const out: { ids: [string, string]; why: string }[] = [];
  rows.forEach((a, i) => rows.slice(i + 1).forEach((b) => { const file = a.files.some((x) => b.files.includes(x)), price = !!a.net && Number(a.net) > 0 && a.net === b.net && a.currency === b.currency; if (file || price) out.push({ ids: [a.id, b.id], why: file && price ? "The same price and the same file" : file ? "The same file" : "The same price" }); })); return out;
}

// ------------------------------------------------------------------ Reminders
export type ReminderStep = { kind: "AFTER"; days: number } | { kind: "BEFORE"; hours: number };
export interface ReminderPlan { on: boolean; steps: ReminderStep[]; /** Tell the buyer when the deadline has passed */ expiry: boolean }
export const STANDARD_REMINDERS: ReminderPlan = { on: true, steps: [{ kind: "AFTER", days: 2 }, { kind: "AFTER", days: 4 }, { kind: "BEFORE", hours: 24 }], expiry: true };
export const stepKey = (s: ReminderStep) => (s.kind === "AFTER" ? `a${s.days}` : `b${s.hours}`);
/** Reminder moments that have come and lie before the deadline, oldest first. */
export function dueSteps(p: ReminderPlan, sentAt: Date, dueAt: Date, now: Date): ReminderStep[] {
  if (!p.on || now >= dueAt) return []; const when = (s: ReminderStep) => (s.kind === "AFTER" ? +sentAt + s.days * 86_400_000 : +dueAt - s.hours * 3_600_000);
  return p.steps.filter((s) => when(s) <= +now && when(s) > +sentAt && when(s) < +dueAt).sort((a, b) => when(a) - when(b));
}

// ------------------------------------------------------------------ Go with this vendor or not
export type VerdictPoint = { tone: "good" | "check" | "stop"; text: string };
export interface VerdictFacts { net: number | null; lowest: number | null; average: number | null; priced: number; /** What the client pays before tax, in the same currency. undefined: the reader may not see it. null: no price yet */ clientPrice?: number | null; minMargin: number; feasible: string | null; coverage: number | null; days: number | null; validUntil: When; vendorStatus: string; finished: number; performance: number | null; quality: number | null; score: number | null; rank: number | null; sameAs: number; missing: string[]; declined?: boolean }
export const VERDICTS = { GO: "Good to go", CHECK: "Check first", STOP: "Better not" } as const;
export type Verdict3 = keyof typeof VERDICTS;
export const marginOf = (cost: number | null, price: number | null | undefined) => (cost === null || !price || price <= 0 ? null : Math.round(((price - cost) / price) * 1000) / 10);
/** The price a client has to pay so that this cost leaves the wanted margin. */
export const priceForMargin = (cost: number, margin: number) => Math.round((cost / (1 - Math.min(95, Math.max(0, margin)) / 100)) * 100) / 100;
/** Fixed rules, each with its reason. It is advice to read before deciding; the choice stays with a person. */
export function vendorVerdict(f: VerdictFacts, now = new Date()): { verdict: Verdict3; margin: number | null; points: VerdictPoint[] } {
  const points: VerdictPoint[] = []; const add = (tone: VerdictPoint["tone"], text: string) => points.push({ tone, text }); const pct = (v: number) => `${Math.abs(v).toFixed(1).replace(/\.0$/, "")}%`;
  if (f.net === null) add("stop", "There is no price that can be compared, or no exchange rate for its currency");
  else {
    if (f.priced > 1 && f.lowest) { const up = ((f.net - f.lowest) / f.lowest) * 100; add(up > 25 ? "check" : "good", up === 0 ? "Lowest price of all quotations" : `${pct(up)} above the lowest price`); } else if (f.priced === 1) add("check", "It is the only price so far, so there is nothing to compare it with");
    if (f.priced > 2 && f.average && f.net < f.average * 0.7) add("check", `${pct(((f.average - f.net) / f.average) * 100)} below the average. Check that nothing is missing in it`);
    if (f.clientPrice !== undefined) { const m = marginOf(f.net, f.clientPrice); if (m === null) add("check", "The client has no price yet, so the margin is not known"); else if (m < 0) add("stop", `It costs more than the client pays: a loss of ${pct(m)}`); else add(m < f.minMargin ? "check" : "good", m < f.minMargin ? `Leaves a margin of ${pct(m)}, below your minimum of ${pct(f.minMargin)}` : `Leaves a margin of ${pct(m)}`); }
  }
  if (f.feasible === "NO") add("stop", "The vendor says it cannot do this project"); else if (f.coverage !== null && f.coverage < 100) add(f.coverage < 50 ? "stop" : "check", `Can deliver only ${Math.round(f.coverage)}% of the sample`); else if (f.feasible === "PARTLY") add("check", "The vendor can do only a part"); else if (f.feasible === "FULL" || f.coverage !== null) add("good", "Can deliver the whole sample"); else add("check", "Nothing is said about feasibility");
  if (f.days === null) add("check", "No duration given"); if (f.validUntil) { const left = Math.ceil((+new Date(f.validUntil) - +now) / 86_400_000); if (left < 1) add("stop", "The price is not valid any more. Ask for a new one"); else if (left <= 7) add("check", `The price is valid for only ${left} more ${left === 1 ? "day" : "days"}`); }
  if (f.vendorStatus === "INACTIVE") add("stop", "This vendor is inactive in your directory"); if (f.vendorStatus === "PENDING") add("check", "A new company that nobody has approved yet");
  if (f.performance !== null) add(f.performance >= 70 ? "good" : f.performance < 50 ? "stop" : "check", `Performance score ${Math.round(f.performance)} from earlier work`); else if (!f.finished) add("check", "No finished work for you yet"); if (f.quality !== null && f.quality < 50) add("check", `Low quality score (${f.quality})`);
  if (f.sameAs) add("check", "Another quotation has the same price or the same file"); if (f.missing.length) add("check", `Not answered: ${f.missing.join(", ")}`); if (f.rank === 1 && f.score !== null) add("good", `Highest score (${f.score}) with your weights`);
  return { verdict: points.some((p) => p.tone === "stop") ? "STOP" : points.some((p) => p.tone === "check") ? "CHECK" : "GO", margin: f.net !== null ? marginOf(f.net, f.clientPrice) : null, points };
}
