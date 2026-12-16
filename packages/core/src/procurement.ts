/**
 * Vendor procurement helpers: RFQ sanitisation, quote comparison and explainable vendor recommendation.
 * Pure functions so the API, the web app and tests share one implementation.
 */
import Decimal from "decimal.js";

export const VENDOR_RFQ_STATUSES = ["DRAFT", "SENT", "CLOSED", "AWARDED", "CANCELLED"] as const;
export const INVITE_STATUSES = ["INVITED", "VIEWED", "QUOTED", "DECLINED", "SELECTED", "NOT_SELECTED"] as const;
export const PO_STATUSES = ["ISSUED", "ACCEPTED", "DECLINED", "IN_DELIVERY", "DELIVERED", "INVOICED", "PAID", "CANCELLED"] as const;
export type PoStatus = (typeof PO_STATUSES)[number];
export const PO_TRANSITIONS: Record<PoStatus, PoStatus[]> = {
  ISSUED: ["ACCEPTED", "DECLINED", "CANCELLED"],
  ACCEPTED: ["IN_DELIVERY", "DELIVERED", "CANCELLED"],
  DECLINED: [],
  IN_DELIVERY: ["DELIVERED", "CANCELLED"],
  DELIVERED: ["INVOICED"],
  INVOICED: ["PAID"],
  PAID: [],
  CANCELLED: [],
};

export interface SanitizeResult { text: string; removed: { kind: string; value: string }[] }

const EMAIL = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>()]+/gi;
const PHONE = /(?:\+?\d[\d\s().-]{7,}\d)/g;
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Removes client names, people, emails, phone numbers and links from text that goes to vendors.
 * The original stays inside SampBidX; only the sanitised copy is distributed.
 */
export function sanitizeForVendors(text: string, confidential: string[]): SanitizeResult {
  const removed: { kind: string; value: string }[] = [];
  let out = text ?? "";
  const terms = [...new Set(confidential.map((t) => (t ?? "").trim()).filter((t) => t.length >= 3))].sort((a, b) => b.length - a.length);
  out = out.replace(EMAIL, (m) => { removed.push({ kind: "email", value: m }); return "[email removed]"; });
  out = out.replace(URL_RE, (m) => { removed.push({ kind: "link", value: m }); return "[link removed]"; });
  out = out.replace(PHONE, (m) => { if (m.replace(/\D/g, "").length < 8) return m; removed.push({ kind: "phone", value: m.trim() }); return "[phone removed]"; });
  for (const term of terms) {
    const re = new RegExp(`\\b${escape(term)}\\b`, "gi");
    out = out.replace(re, (m) => { removed.push({ kind: "name", value: m }); return "[the client]"; });
  }
  return { text: out, removed };
}

export interface QuoteLine { country: string; feasible?: number | null; cpi?: string | number | null; setupFee?: string | number | null; note?: string }
export interface QuoteForCompare {
  inviteId: string; vendorId: string; vendorName: string; currency: string; lines: QuoteLine[];
  timelineDays?: number | null; paymentTerms?: string | null; validUntil?: string | null;
  sentAt?: string | Date | null; submittedAt?: string | Date | null;
  qualityScore?: number | null; deliveryScore?: number | null; riskLevel?: string | null;
}
export interface Need { country: string; sampleSize: number }
export interface Weights { cost: number; quality: number; feasibility: number; speed: number; delivery: number }
export const DEFAULT_WEIGHTS: Weights = { cost: 45, quality: 20, feasibility: 20, speed: 5, delivery: 10 };

export interface CellScore {
  inviteId: string; vendorName: string; country: string; cpi: string | null; feasible: number | null; total: string | null;
  coverage: number; score: number; reasons: string[]; currency: string;
}
export interface CountryComparison { country: string; sampleSize: number; cells: CellScore[]; recommended: string | null; backup: string | null; explanation: string }

/**
 * Scores each vendor per country. Cost is relative to the cheapest offer, feasibility is the share of the
 * needed sample the vendor can deliver, quality and delivery come from the vendor master.
 * Every score comes with plain-language reasons so the recommendation can be explained.
 */
export function compareQuotes(needs: Need[], quotes: QuoteForCompare[], w: Weights = DEFAULT_WEIGHTS): CountryComparison[] {
  const tw = w.cost + w.quality + w.feasibility + w.speed + w.delivery || 1;
  return needs.map((need) => {
    const raw = quotes.flatMap((q) => {
      const l = q.lines.find((x) => x.country === need.country);
      if (!l || l.cpi === null || l.cpi === undefined || l.cpi === "") return [];
      const cpi = new Decimal(l.cpi);
      const feasible = l.feasible ?? null;
      const n = Math.min(need.sampleSize || 0, feasible ?? need.sampleSize ?? 0);
      const total = cpi.mul(need.sampleSize || 0).plus(new Decimal(l.setupFee || 0));
      const hours = q.sentAt && q.submittedAt ? (new Date(q.submittedAt).getTime() - new Date(q.sentAt).getTime()) / 3_600_000 : null;
      return [{ q, l, cpi, feasible, n, total, hours }];
    });
    if (!raw.length) return { country: need.country, sampleSize: need.sampleSize, cells: [], recommended: null, backup: null, explanation: "No vendor has quoted for this country yet." };
    const minTotal = Decimal.min(...raw.map((r) => r.total));
    const fastest = Math.min(...raw.map((r) => r.hours ?? Infinity));
    const cells: CellScore[] = raw.map((r) => {
      const reasons: string[] = [];
      const costScore = r.total.isZero() ? 1 : minTotal.div(r.total).toNumber();
      const coverage = need.sampleSize ? Math.min(1, (r.feasible ?? need.sampleSize) / need.sampleSize) : 1;
      const quality = (r.q.qualityScore ?? 60) / 100;
      const delivery = (r.q.deliveryScore ?? 60) / 100;
      const speed = r.hours === null || !isFinite(fastest) ? 0.5 : fastest <= 0 ? 1 : Math.min(1, fastest / Math.max(r.hours, 0.01));
      let score = (costScore * w.cost + quality * w.quality + coverage * w.feasibility + speed * w.speed + delivery * w.delivery) / tw * 100;
      if (r.q.riskLevel === "HIGH") { score -= 10; reasons.push("High risk vendor (-10)"); }
      if (r.total.eq(minTotal)) reasons.push("Lowest total cost"); else reasons.push(`${r.total.div(minTotal).minus(1).mul(100).toFixed(0)}% above the lowest cost`);
      if (coverage < 1) reasons.push(`Can deliver ${r.feasible} of ${need.sampleSize} (${Math.round(coverage * 100)}%)`); else reasons.push("Covers the full sample");
      if (r.q.qualityScore != null) reasons.push(`Quality score ${r.q.qualityScore}`); else reasons.push("No quality score on record (60 assumed)");
      if (r.hours !== null) reasons.push(`Responded in ${r.hours < 1 ? "under an hour" : `${Math.round(r.hours)} hours`}`);
      return { inviteId: r.q.inviteId, vendorName: r.q.vendorName, country: need.country, cpi: r.cpi.toFixed(2), feasible: r.feasible, total: r.total.toFixed(2), coverage, score: Math.round(score * 10) / 10, reasons, currency: r.q.currency };
    }).sort((a, b) => b.score - a.score);
    const [best, second] = cells;
    const short = best.coverage < 1 ? ` It covers ${Math.round(best.coverage * 100)}% of the sample, so a second vendor is needed for the rest.` : "";
    return {
      country: need.country, sampleSize: need.sampleSize, cells, recommended: best.inviteId, backup: second?.inviteId ?? null,
      explanation: `${best.vendorName} scores highest (${best.score}) on weighted cost ${w.cost}%, feasibility ${w.feasibility}%, quality ${w.quality}%, delivery ${w.delivery}% and speed ${w.speed}%.${short}`,
    };
  });
}

/** Overlapping feasibility must not be added blindly: combined reach is capped by the largest single vendor plus a share of the rest. */
export function combinedFeasibility(values: number[], overlapPercent = 30): number {
  const v = values.filter((x) => x > 0).sort((a, b) => b - a);
  if (!v.length) return 0;
  return Math.round(v[0] + v.slice(1).reduce((a, x) => a + x * (1 - overlapPercent / 100), 0));
}
