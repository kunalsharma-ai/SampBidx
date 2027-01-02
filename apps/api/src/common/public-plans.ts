/**
 * Plans as the Master Samp Console manages them and as visitors may see them. A copy of packages/contract/src/plans.ts in the
 * SampConsole repository: both websites get their plans from publicPlans, so they always agree.
 */
export const PLAN_PARTS = ["name", "text", "prices", "priceText", "features", "limits", "points", "public", "active", "highlighted", "order"];
export type Period = "month" | "quarter" | "year";
export interface PlanPrice { currency: string; every: Period; amount: number }
export interface PlanStatus {
  id: string; name: string; text: string; prices: PlanPrice[]; priceText: string; features: string[]; limits: Record<string, number | null>; points: string[];
  public: boolean; active: boolean; highlighted: boolean; subscribers: number; locked: string | null;
}
export interface PlansStatus {
  version: string; parts: string[]; canAdd: boolean; subscriptions: { on: boolean; canSwitch: boolean }; priceAppliesTo: "new" | "all"; contentsApplyTo: "new" | "all";
  pricing: { per: string; currencies: string[]; periods: Period[]; single: boolean; yearlyByMonth: boolean };
  features: { key: string; label: string; text: string; group: string | null; always: boolean }[];
  limits: { key: string; label: string; unit: string; min: number; max: number | null; unlimited: boolean }[];
  plans: PlanStatus[];
}
export function publicPlans(s: PlansStatus) {
  const shown = s.plans.filter((p) => s.subscriptions.on && p.public && p.active);
  const has = (p: PlanStatus, f: PlansStatus["features"][number]) => f.always || p.features.includes(f.key);
  const features = s.features.filter((f) => shown.some((p) => has(p, f)));
  const used = [...new Set(shown.flatMap((p) => p.prices.map((x) => x.currency)))];
  return {
    subscriptions: s.subscriptions.on, per: s.pricing.per, currencies: [...s.pricing.currencies.filter((c) => used.includes(c)), ...used.filter((c) => !s.pricing.currencies.includes(c))], yearlyByMonth: s.pricing.yearlyByMonth,
    plans: shown.map((p) => ({
      key: p.id, name: p.name, text: p.text, priceText: p.priceText, prices: p.prices, highlighted: p.highlighted, points: p.points,
      features: features.map((f) => ({ name: f.label, text: f.text, group: f.group, included: has(p, f) })), limits: s.limits.map((l) => ({ name: l.label, unit: l.unit, value: p.limits[l.key] ?? null })),
    })),
  };
}
