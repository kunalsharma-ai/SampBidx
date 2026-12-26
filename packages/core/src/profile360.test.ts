import { describe, expect, it } from "vitest";
import { ALERTS, alertRules, cleanTerms, collectionDays, concentration, COVERS, dealMoney, defaultCover, lifetimeValue, MAIN_TERMS, paperState, pricingAccuracy, reliabilityIndex, specsOf, termsOn, termText, TERM_FIELDS } from "./profile360";

const now = new Date("2026-12-26T12:00:00Z"), d = (s: string) => new Date(`${s}T00:00:00Z`);
describe("Client 360 and Vendor 360 rules", () => {
  it("counts a payment once, whether it was entered here or reported by SampTrek", () => {
    const e = [{ kind: "INVOICED", amount: "100", currency: "USD" }, { kind: "COLLECTED", amount: "40", currency: "USD" }]; const m = dealMoney(e, { paid: "60", outstanding: "999", currency: "USD" });
    expect(m).toEqual({ invoiced: [{ currency: "USD", amount: "100.00" }], collected: [{ currency: "USD", amount: "60.00" }], outstanding: [{ currency: "USD", amount: "40.00" }] }); expect(dealMoney([], { paid: null, outstanding: "15", currency: "EUR" }).outstanding).toEqual([{ currency: "EUR", amount: "15.00" }]); expect(dealMoney([], null)).toEqual({ invoiced: [], collected: [], outstanding: [] });
  });
  it("measures the collection period from the oldest invoice, and not without dates", () => {
    expect(collectionDays([{ ledger: [{ kind: "INVOICED", day: d("2026-01-01"), amount: "100", currency: "USD" }, { kind: "INVOICED", day: d("2026-02-01"), amount: "100", currency: "USD" }, { kind: "COLLECTED", day: d("2026-01-11"), amount: "100", currency: "USD" }, { kind: "COLLECTED", day: d("2026-02-21"), amount: "100", currency: "USD" }] }])).toBe(15);
    expect(collectionDays([{ ledger: [{ kind: "COLLECTED", day: d("2026-01-11"), amount: "100", currency: "USD" }] }])).toBeNull();
  });
  it("estimates the lifetime value only from enough history", () => {
    const c = (day: string, awarded: number | null) => ({ result: awarded ? "won" : null, receivedAt: d(day), decidedAt: awarded ? d(day) : null, closedAt: null, submittedAt: d(day), quoted: 1000, awarded });
    expect(lifetimeValue([c("2026-12-01", 500)], null, 50, now)).toMatchObject({ awarded: 500, next12: null, total: null, reason: "history" }); const v = lifetimeValue([c("2024-12-26", 1000), c("2026-06-01", 3000), c("2026-12-01", null)], 200, 50, now)!; expect(v).toMatchObject({ awarded: 4000, collected: 200, pipeline: 500, wonDeals: 2, reason: null }); expect(v.next12).toBeGreaterThan(1900); expect(v.total).toBe(4000 + v.next12!); expect(lifetimeValue([], null, null, now)).toBeNull();
  });
  it("gives no reliability from too little data and shows each part", () => {
    expect(reliabilityIndex({ response: 90, delivery: null, quality: null, accuracy: null, compliance: null }).value).toBeNull(); const r = reliabilityIndex({ response: 100, delivery: 50, quality: null, accuracy: null, compliance: null }); expect(r).toMatchObject({ coverage: 55, value: 73 }); expect(r.parts).toHaveLength(5);
    const o = (inv: string) => ({ total: "100", currency: "USD", cancelledAt: null, invoices: [{ id: "1", number: "1", status: "PAID", amount: inv, currency: "USD", submittedAt: now, paidAt: null, paymentRef: null }] }); expect([pricingAccuracy([o("100")]), pricingAccuracy([o("150")]), pricingAccuracy([o("90")]), pricingAccuracy([])]).toEqual([100, 50, 100, null]);
  });
  it("applies the terms that were valid on the day", () => {
    const t = (id: string, from: string, made: string, o = {}) => ({ id, arrangement: MAIN_TERMS, validFrom: d(from), createdAt: d(made), dealIds: [] as string[], endedAt: null as Date | null, ...o }); const all = [t("old", "2026-01-01", "2026-01-01"), t("new", "2026-06-01", "2026-06-01"), t("fix", "2026-06-01", "2026-06-02"), t("own", "2026-02-01", "2026-02-01", { arrangement: "Tracker", dealIds: ["x"] }), t("end", "2026-08-01", "2026-08-01", { arrangement: "Tracker", dealIds: ["x"], endedAt: d("2026-08-01") })];
    expect([termsOn(all, d("2025-12-31"))?.id, termsOn(all, d("2026-03-01"))?.id, termsOn(all, d("2026-07-01"))?.id, termsOn(all, d("2026-03-01"), "x")?.id, termsOn(all, d("2026-09-01"), "x")?.id]).toEqual([undefined, "old", "fix", "own", "fix"]);
  });
  it("checks terms by their kind", () => {
    const { data, problems } = cleanTerms({ dueDays: "30", advancePercent: 101, poRequired: "yes", taxTreatment: "EXCLUSIVE", methods: ["Bank transfer", " "], billingEmail: "nope", unknown: 1 }); expect(data).toEqual({ dueDays: 30, taxTreatment: "EXCLUSIVE", methods: ["Bank transfer"] }); expect(problems.map((p) => p.key).sort()).toEqual(["advancePercent", "billingEmail", "poRequired"]); expect(termText(TERM_FIELDS.find((f) => f.key === "dueDays")!, 30)).toBe("30 days");
  });
  it("names the state of an agreement by what is most urgent", () => {
    const s = (o: object) => paperState({ kind: "NDA", signing: null, ...o }, now); expect([s({}), s({ signing: "SIGNED" }), s({ signing: "PENDING" }), s({ signing: "NOT_SIGNED" }), s({ signing: "UNDER_REVIEW" }), s({ signing: "SIGNED", expiresAt: "2027-01-10" }), s({ signing: "NOT_SIGNED", expiresAt: "2026-12-01" }), s({ signing: "SIGNED", expiresAt: "2026-12-26" }), s({ kind: "TAX" })]).toEqual(["unknown", "ok", "pending", "unsigned", "review", "expiring", "expired", "expiring", "ok"]);
  });
  it("measures dependence, bands and defaults", () => {
    expect(concentration([])).toBeNull(); expect(concentration([100])).toMatchObject({ top1: 100, level: "high" }); expect(concentration(Array(20).fill(5))).toMatchObject({ top1: 5, level: "low" }); expect(specsOf({ sampleSize: "1,200", loi: 12, ir: "8%", audience: " Doctors " })).toEqual({ sample: "More than 1,000", loi: "11 to 20 minutes", ir: "Up to 10%", audience: "Doctors" }); expect(specsOf(null).sample).toBeNull();
    const r = alertRules({ CLIENT: { decline: { on: false, limit: 5 } } }); expect(r.CLIENT.decline.on).toBe(false); expect(Object.keys(r.VENDOR)).toHaveLength(ALERTS.VENDOR.length); expect(COVERS[defaultCover("abc")]).toBeTruthy(); expect(defaultCover("abc")).toBe(defaultCover("abc"));
  });
});
