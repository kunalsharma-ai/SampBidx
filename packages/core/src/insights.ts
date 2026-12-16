/**
 * History-based estimates (spec section 24, without trained models).
 * Every number here is a plain statistic over the tenant's own decided bids, shown with its basis,
 * labelled as an estimate, and never used to change a price, margin, tax or approval.
 */
export interface DecidedBid { clientId: string; category: string; countries: string[]; won: boolean; awardRate?: number | null }

const smooth = (wins: number, n: number, prior: number, k = 4) => (wins + prior * k) / (n + k);

export function winEstimate(history: DecidedBid[], c: { clientId: string; category: string; countries: string[] }) {
  const n = history.length;
  if (n < 5) return { available: false as const, reason: `Needs at least 5 decided bids; this organisation has ${n}.` };
  const wins = history.filter((h) => h.won).length;
  const overall = wins / n;
  const factor = (label: string, rows: DecidedBid[]) => ({ label, decided: rows.length, won: rows.filter((r) => r.won).length, rate: rows.length ? rows.filter((r) => r.won).length / rows.length : null });
  const client = factor("This client", history.filter((h) => h.clientId === c.clientId));
  const category = factor("This category", history.filter((h) => h.category === c.category));
  const country = factor("These countries", history.filter((h) => h.countries.some((x) => c.countries.includes(x))));
  // Each factor pulls the overall rate toward its own rate in proportion to how much history it has.
  const parts = [client, category, country].filter((f) => f.decided > 0);
  const est = parts.length ? parts.reduce((s, f) => s + smooth(f.won, f.decided, overall) * f.decided, 0) / parts.reduce((s, f) => s + f.decided, 0) : overall;
  const evidence = client.decided + category.decided;
  return {
    available: true as const,
    probability: Math.round(est * 100),
    confidence: evidence >= 20 ? "medium" : "low",
    basis: [{ label: "All decided bids", decided: n, won: wins, rate: overall }, client, category, country],
    note: "Estimate from your own past results. It does not change the price or the approval.",
  };
}

export interface PricePoint { country: string; category: string; loi: number | null; currency: string; unitPrice: number; won: boolean }
const pct = (xs: number[], p: number) => { const s = [...xs].sort((a, b) => a - b); const i = (s.length - 1) * p; const lo = Math.floor(i), hi = Math.ceil(i); return s[lo] + (s[hi] - s[lo]) * (i - lo); };
export const loiBand = (loi: number | null) => (loi === null ? "any" : loi <= 10 ? "1-10" : loi <= 20 ? "11-20" : loi <= 30 ? "21-30" : "31+");

/** Range of past approved unit prices for the same country, category, LOI band and currency. */
export function priceGuidance(points: PricePoint[], q: { country: string; category: string; loi: number | null; currency: string }) {
  const band = loiBand(q.loi);
  const same = points.filter((p) => p.country === q.country && p.category === q.category && p.currency === q.currency && (band === "any" || loiBand(p.loi) === band));
  if (same.length < 3) return { available: false as const, count: same.length, reason: "Fewer than 3 approved quotations to compare with." };
  const all = same.map((p) => p.unitPrice), won = same.filter((p) => p.won).map((p) => p.unitPrice);
  const r = (x: number) => Math.round(x * 100) / 100;
  return {
    available: true as const, count: same.length, wonCount: won.length, band,
    low: r(pct(all, 0.25)), median: r(pct(all, 0.5)), high: r(pct(all, 0.75)),
    wonMedian: won.length >= 2 ? r(pct(won, 0.5)) : null,
  };
}

/** Flags values far outside what the organisation usually quotes (spec 24.2 anomaly detection). */
export function priceAnomaly(g: ReturnType<typeof priceGuidance>, unitPrice: number) {
  if (!g.available) return null;
  const iqr = Math.max(g.high - g.low, g.median * 0.1);
  if (unitPrice > g.high + 1.5 * iqr) return { level: "high" as const, text: `Much higher than usual (usual range ${g.low} to ${g.high})` };
  if (unitPrice < g.low - 1.5 * iqr) return { level: "low" as const, text: `Much lower than usual (usual range ${g.low} to ${g.high})` };
  return null;
}
