/**
 * Rules of the Vendor Dashboard: priorities and their automatic ranking, the life of a request at a vendor,
 * price comparison and the columns of the vendor list for import.
 */
import Decimal from "decimal.js";

// ------------------------------------------------------------------ Priorities
export const VENDOR_PRIORITIES: Record<number, { name: string; text: string }> = {
  1: { name: "Strategic", text: "First choice for every suitable bid" }, 2: { name: "Preferred", text: "Asked next to the strategic vendors" },
  3: { name: "Regular", text: "Asked when capacity or coverage is needed" }, 4: { name: "Backup", text: "Asked when the others cannot deliver" },
};
export const VENDOR_STATUSES = { ACTIVE: "Active", INACTIVE: "Inactive" } as const;
export const VENDOR_AVAILABILITY = { AVAILABLE: "Available", LIMITED: "Limited capacity", UNAVAILABLE: "Not available" } as const;
export const VENDOR_CHANNELS = { EMAIL: "E-mail", PHONE: "Phone", WHATSAPP: "WhatsApp", PORTAL: "Vendor portal", OTHER: "Other" } as const;
export const VENDOR_AUDIENCES = ["B2B", "B2C", "HCP"] as const;

export interface VendorStats {
  /** Requests that were really sent */
  sent: number; answered: number; quoted: number; declined: number; onTime: number; selected: number;
  avgResponseMinutes: number | null; orders: number; completed: number; cancelledOrders: number; issues: number;
}
export const EMPTY_STATS: VendorStats = { sent: 0, answered: 0, quoted: 0, declined: 0, onTime: 0, selected: 0, avgResponseMinutes: null, orders: 0, completed: 0, cancelledOrders: 0, issues: 0 };
export interface RankingSettings {
  enabled: boolean;
  weights: { response: number; punctual: number; costing: number; success: number; completion: number; quality: number };
  /** Points needed for priority 1, 2 and 3. Below: 4. */
  limits: [number, number, number];
  /** Fewer requests than this say too little about a vendor. */
  minRequests: number;
  /** Points taken off for each open or recent issue */
  issuePenalty: number;
}
export const DEFAULT_RANKING: RankingSettings = { enabled: false, weights: { response: 25, punctual: 20, costing: 20, success: 10, completion: 15, quality: 10 }, limits: [80, 60, 40], minRequests: 3, issuePenalty: 5 };
export const RANKING_LABELS: Record<keyof RankingSettings["weights"], string> = { response: "Answers requests", punctual: "Answers before the deadline", costing: "Sends a costing", success: "Is selected", completion: "Completes its projects", quality: "Quality score" };

const share = (a: number, b: number) => (b > 0 ? (a / b) * 100 : null);
/** 0 to 100 from what really happened. Criteria without any data are left out instead of being guessed. Null: nothing to go by. */
export function reliability(s: VendorStats, quality: number | null | undefined, r: RankingSettings = DEFAULT_RANKING): { score: number | null; parts: { key: keyof RankingSettings["weights"]; value: number | null }[] } {
  const v: Record<keyof RankingSettings["weights"], number | null> = {
    response: share(s.answered, s.sent), punctual: share(s.onTime, s.sent), costing: share(s.quoted, s.sent), success: share(s.selected, s.quoted), completion: share(s.completed, s.completed + s.cancelledOrders), quality: quality ?? null,
  };
  const parts = (Object.keys(v) as (keyof typeof v)[]).map((key) => ({ key, value: v[key] === null ? null : Math.round(v[key]!) }));
  if (!s.sent && !s.orders) return { score: null, parts };
  const known = (Object.keys(v) as (keyof typeof v)[]).filter((k) => v[k] !== null && r.weights[k] > 0);
  const w = known.reduce((a, k) => a + r.weights[k], 0);
  if (!w) return { score: null, parts };
  return { score: Math.round(Math.max(0, Math.min(100, known.reduce((a, k) => a + v[k]! * r.weights[k], 0) / w - s.issues * r.issuePenalty))), parts };
}
/** The priority that follows from the score. Null: keep the present one. */
export function rankedPriority(s: VendorStats, quality: number | null | undefined, r: RankingSettings): number | null {
  if (s.sent < r.minRequests) return null;
  const { score } = reliability(s, quality, r);
  return score === null ? null : score >= r.limits[0] ? 1 : score >= r.limits[1] ? 2 : score >= r.limits[2] ? 3 : 4;
}

// ------------------------------------------------------------------ Life of a request at one vendor
export const VENDOR_RESPONSES = {
  PREPARED: "Prepared", SENT: "Sent", DELIVERED: "Delivered", ACKNOWLEDGED: "Acknowledged", UNDER_REVIEW: "Under vendor review", COSTING_RECEIVED: "Costing received", CLARIFICATION: "Clarification required",
  NEGOTIATION: "Negotiation in progress", APPROVED: "Costing approved", REJECTED: "Costing rejected", DECLINED: "Vendor declined", NO_RESPONSE: "No response", EXPIRED: "Expired",
} as const;
export type VendorResponse = keyof typeof VENDOR_RESPONSES;
/** Steps a person can set by hand. The others follow from what really happened. */
export const MANUAL_BEFORE_QUOTE: VendorResponse[] = ["DELIVERED", "ACKNOWLEDGED", "UNDER_REVIEW", "CLARIFICATION"];
export const MANUAL_AFTER_QUOTE: VendorResponse[] = ["COSTING_RECEIVED", "CLARIFICATION", "NEGOTIATION", "APPROVED", "REJECTED"];
export const OPEN_RESPONSES: VendorResponse[] = ["SENT", "DELIVERED", "ACKNOWLEDGED", "UNDER_REVIEW", "CLARIFICATION"];

export function vendorResponse(i: { status: string; phase?: string | null; viewedAt?: Date | string | null; quoted: boolean; dueAt: Date | string }, requestStatus: string, now = new Date()): VendorResponse {
  if (i.status === "DECLINED") return "DECLINED";
  if (i.status === "SELECTED") return "APPROVED";
  if (i.quoted) { if (i.status === "NOT_SELECTED") return "REJECTED"; return MANUAL_AFTER_QUOTE.includes(i.phase as VendorResponse) ? (i.phase as VendorResponse) : "COSTING_RECEIVED"; }
  if (requestStatus === "DRAFT") return "PREPARED";
  if (i.status === "NOT_SELECTED" || ["CLOSED", "AWARDED", "CANCELLED"].includes(requestStatus)) return "EXPIRED";
  if (new Date(i.dueAt) < now) return "NO_RESPONSE";
  if (MANUAL_BEFORE_QUOTE.includes(i.phase as VendorResponse)) return i.phase as VendorResponse;
  // Opening the link proves that it arrived, not that somebody is working on it.
  return i.viewedAt ? "DELIVERED" : "SENT";
}

// ------------------------------------------------------------------ Price of a quotation
export interface PricedLine { country: string; cpi?: string | number | null; setupFee?: string | number | null; feasible?: number | null }
/** Whole price of a quotation: each country's CPI times its sample, set-up fees, extra charges and taxes. A stated project total wins. */
export function quoteTotal(lines: PricedLine[], needs: { country: string; sampleSize: number }[], extra: { totalCost?: string | number | null; additionalCharges?: string | number | null; taxes?: string | number | null; discount?: string | number | null } = {}): string | null {
  const add = new Decimal(extra.additionalCharges || 0).plus(new Decimal(extra.taxes || 0)).minus(new Decimal(extra.discount || 0));
  if (extra.totalCost !== null && extra.totalCost !== undefined && extra.totalCost !== "") return new Decimal(extra.totalCost).plus(add).toFixed(2);
  const priced = lines.filter((l) => l.cpi !== null && l.cpi !== undefined && l.cpi !== "");
  if (!priced.length) return null;
  return priced.reduce((a, l) => a.plus(new Decimal(l.cpi!).mul(needs.find((n) => n.country === l.country)?.sampleSize ?? 0)).plus(new Decimal(l.setupFee || 0)), add).toFixed(2);
}
/** Lowest, highest and average of the quotations in one currency. Different currencies are never mixed. */
export function priceSpread(totals: { currency: string; total: string | null }[]) {
  const by = new Map<string, Decimal[]>();
  for (const t of totals) if (t.total !== null) by.set(t.currency, [...(by.get(t.currency) ?? []), new Decimal(t.total)]);
  return [...by].map(([currency, v]) => ({ currency, count: v.length, lowest: Decimal.min(...v).toFixed(2), highest: Decimal.max(...v).toFixed(2), average: v.reduce((a, b) => a.plus(b), new Decimal(0)).div(v.length).toFixed(2) }));
}

// ------------------------------------------------------------------ Import
export interface VendorColumn { k: string; label: string; required?: boolean; many?: boolean; example: string; also: string[] }
export const VENDOR_COLUMNS: VendorColumn[] = [
  { k: "code", label: "Vendor ID", example: "", also: ["vendor code", "code", "supplier id"] },
  { k: "name", label: "Company name", required: true, example: "Example Fieldwork Ltd", also: ["company", "vendor name", "vendor", "supplier", "supplier name", "name of company"] },
  { k: "services", label: "Vendor category", many: true, example: "Fieldwork agency", also: ["vendor type", "service categories", "service category", "services", "supplier type", "type of vendor"] },
  { k: "contactName", label: "Contact person", example: "Asha Example", also: ["contact", "contact name", "person", "poc", "spoc"] },
  { k: "email", label: "Email", required: true, example: "rfq@example.com", also: ["e-mail", "email address", "mail", "email id", "contact email"] },
  { k: "phone", label: "Phone", example: "+91 9800000000", also: ["phone number", "mobile", "telephone", "contact number", "mobile number"] },
  { k: "country", label: "Country", example: "India", also: ["based in", "head office country", "location"] },
  { k: "state", label: "State or province", example: "Maharashtra", also: ["state", "province", "region"] },
  { k: "city", label: "City", example: "Mumbai", also: ["town"] },
  { k: "registeredAddress", label: "Address", example: "", also: ["registered address", "street", "street address", "office address", "company address"] },
  { k: "website", label: "Website", example: "https://example.com", also: ["url", "web"] },
  { k: "countriesCovered", label: "Country coverage", many: true, example: "India, Nepal", also: ["countries covered", "coverage", "countries", "markets"] },
  { k: "methodologies", label: "Methodology expertise", many: true, example: "CATI, Focus group", also: ["methodologies", "methodology", "methods", "services offered"] },
  { k: "specializations", label: "Industry specialization", many: true, example: "Healthcare, FMCG", also: ["industries", "industry", "specialization", "specialisation", "sectors"] },
  { k: "audiences", label: "Audience types", many: true, example: "B2B, HCP", also: ["b2b/b2c/hcp", "audience", "audiences", "target audience"] },
  { k: "panelSize", label: "Panel size", example: "25000", also: ["panel", "panel strength", "sample size"] },
  { k: "sampleCapabilities", label: "Sample capabilities", example: "Own consumer panel, doctors on request", also: ["capabilities", "sample", "panel capabilities"] },
  { k: "preferredChannel", label: "Preferred communication", example: "E-mail", also: ["preferred channel", "communication", "channel"] },
  { k: "paymentTerms", label: "Payment terms", example: "30 days", also: ["terms", "payment"] },
  { k: "currency", label: "Currency", example: "USD", also: ["ccy", "billing currency"] },
  { k: "taxId", label: "Tax ID", example: "", also: ["gst", "gstin", "gst number", "vat", "vat number", "tax number", "pan"] },
  { k: "registrationNo", label: "Registration number", example: "", also: ["company number", "registration no", "cin"] },
  { k: "status", label: "Status", example: "Active", also: ["vendor status", "active"] },
  { k: "priority", label: "Priority", example: "3", also: ["vendor priority", "tier", "category"] },
  { k: "notes", label: "Internal remarks", example: "", also: ["remarks", "notes", "comments", "comment"] },
];
const plain = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** Which column of the file belongs to which field. Every column is used once; people can change the result. */
export function guessVendorColumns(headers: string[]): Record<string, number> {
  const out: Record<string, number> = {}; const used = new Set<number>();
  const take = (test: (h: string, names: string[]) => boolean) => { for (const c of VENDOR_COLUMNS) { if (out[c.k] !== undefined) continue; const names = [c.label, c.k, ...c.also].map(plain); const i = headers.findIndex((h, n) => !used.has(n) && !!plain(h) && test(plain(h), names)); if (i >= 0) { out[c.k] = i; used.add(i); } } };
  take((h, names) => names.includes(h));
  take((h, names) => names.some((n) => n.length > 4 && (h.startsWith(n) || h.endsWith(n))));
  return out;
}
export const companyKey = (n: string) => n.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "").replace(/(pvtltd|privatelimited|ltd|llc|inc|gmbh|limited|corp|co)$/g, "");
export const domainOf = (w?: string | null) => (w ? w.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] || null : null);
