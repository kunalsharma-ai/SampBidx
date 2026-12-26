import { describe, expect, it } from "vitest";
import { actualProfit, autoGrain, BI_SECTIONS, BID_DIMS, BID_SETS, biFormat, bucketLabel, bucketOf, buckets, DEFAULT_VENDOR_WEIGHTS, estimatedProfit, Exchange, groupBy, growth, inSet, median, percent, readableGrain, vendorScore, type BiBid, type BiState } from "./bi";
import { chartSvg, niceMax } from "./biDraw";

const d = (s: string) => new Date(s); const now = d("2027-03-10T10:00:00Z"); const march = { from: d("2027-03-01T00:00:00Z"), to: d("2027-04-01T00:00:00Z") };
const fx = { base: "USD", rates: { EUR: { rate: "1.1", date: "2027-03-01" } } } as never;
const bid = (state: BiState, o: Partial<BiBid> = {}): BiBid => ({
  id: "b", rfqId: null, bidId: "b", ref: "BID-1", title: "Study", client: { id: "c", name: "Client" }, countries: ["DE", "FR"], methodologies: ["CAWI"], studyType: "quantitative", projectType: null, owner: null, team: null, managers: [], state,
  receivedAt: d("2027-02-20T08:00:00Z"), submittedAt: d("2027-02-21T08:00:00Z"), decidedAt: null, closedAt: null, currency: "EUR", quoted: "1000", awarded: null, netShare: 1, cost: null, costCurrency: "EUR", costSource: null, orders: [], bills: [], tat: { result: null, startedAt: null, deadline: null, warnAt: null, endedAt: null }, reason: null, ...o,
});
const has = (set: string, b: BiBid) => inSet(BID_SETS[set], march, now)(b);

describe("sets of bids", () => {
  it("puts a bid into the period of each event, not of its receipt", () => {
    const won = bid("won", { decidedAt: d("2027-03-05T08:00:00Z"), awarded: "900" });
    expect([has("received", won), has("submitted", won), has("won", won), has("decided", won), has("lost", won)]).toEqual([false, false, true, true, false]);
  });
  it("never counts a cancelled or rejected bid as lost", () => {
    for (const s of ["cancelled", "rejected"] as const) { const b = bid(s, { closedAt: d("2027-03-02T08:00:00Z") }); expect([has("lost", b), has("decided", b), has(s, b), has("processed", bid(s, { closedAt: d("2027-03-02T08:00:00Z"), submittedAt: null }))]).toEqual([false, false, true, true]); }
  });
  it("shows overdue bids at this moment, whatever dates are chosen", () => {
    const b = bid("vendor", { submittedAt: null, tat: { result: null, startedAt: d("2026-01-01"), deadline: d("2026-01-02"), warnAt: d("2026-01-01T12:00:00Z"), endedAt: null } }); expect([has("tat_overdue", b), has("tat_approaching", b)]).toEqual([true, false]);
  });
  it("names countries and puts a bid with two countries into both groups", () => { expect(groupBy([bid("new")], BID_DIMS.country.of).map((g) => [g.key, g.label, g.rows.length])).toEqual([["DE", "Germany", 1], ["FR", "France", 1]]); });
});

describe("periods", () => {
  it("uses the day of the organisation", () => { const t = d("2026-12-31T20:00:00Z"); expect([bucketOf(t, "month", "UTC"), bucketOf(t, "month", "Asia/Kolkata"), bucketOf(t, "quarter", "Asia/Kolkata"), bucketOf(t, "week", "UTC")]).toEqual(["2026-12", "2027-01", "2027-Q1", "W2026-12-28"]); });
  it("keeps empty periods and the last one", () => { expect(buckets("2027-01-31", "2027-04-01", "month")).toEqual(["2027-01", "2027-02", "2027-03", "2027-04"]); expect(buckets("2027-03-03", "2027-03-15", "week")).toEqual(["W2027-03-01", "W2027-03-08", "W2027-03-15"]); });
  it("stays readable", () => { expect([autoGrain("2027-03-01", "2027-03-31"), autoGrain("2027-01-01", "2027-03-31"), autoGrain("2027-01-01", "2027-12-31")]).toEqual(["day", "week", "month"]); expect(readableGrain("day", "2020-01-01", "2027-01-01")).toBe("month"); expect([bucketLabel("2027-Q1"), bucketLabel("W2027-03-01", true)]).toEqual(["Q1 '27", "Week of 1 Mar 2027"]); });
});

describe("money", () => {
  it("adds different currencies only after conversion and keeps the original amounts", () => { const x = new Exchange(fx, "USD"); const m = x.sum([{ amount: "100", currency: "EUR" }, { amount: "50", currency: "USD" }, { amount: "20", currency: "EUR" }]); expect([m.total, m.by, m.missing]).toEqual([182, [{ currency: "EUR", amount: "120.00" }, { currency: "USD", amount: "50.00" }], []]); });
  it("names a currency without a rate instead of guessing", () => { const x = new Exchange(fx, "USD"); expect(x.sum([{ amount: "10", currency: "JPY" }])).toMatchObject({ total: null, missing: ["JPY"] }); expect(x.sum([{ amount: "10", currency: "JPY" }, { amount: "5", currency: "USD" }]).total).toBe(5); expect(x.sum([]).total).toBe(0); });
  it("estimates profit without tax and with the share of a partial award", () => {
    const x = new Exchange(fx, "EUR"); expect(estimatedProfit(bid("won", { awarded: "500", cost: "600", netShare: 0.8 }), x)).toEqual({ revenue: 400, cost: 300, profit: 100, margin: 25 }); expect(estimatedProfit(bid("won", { awarded: "500" }), x)).toBeNull(); expect(estimatedProfit(bid("submitted", { cost: "600" }), x)).toBeNull();
  });
  it("calls a profit actual only when the project is finished and vendors have invoiced", () => { const x = new Exchange(fx, "EUR"); const b = bid("won", { awarded: "1000", bills: [{ currency: "EUR", amount: "700" }] }); expect(actualProfit(b, false, x)).toBeNull(); expect(actualProfit({ ...b, bills: [] }, true, x)).toBeNull(); expect(actualProfit(b, true, x)).toMatchObject({ profit: 300, margin: 30 }); });
});

describe("numbers", () => {
  it("has no percentage of nothing", () => { expect([percent(1, 0), percent(1, 3), growth(5, 0), growth(null, 3), growth(15, 10), median([3, 1, 2, 10])]).toEqual([null, 33.3, null, null, 50, 2.5]); });
  it("formats each unit", () => { expect([biFormat(null, "money", "USD"), biFormat(1234567, "money", "USD", true), biFormat(7.5, "money", "EUR"), biFormat(48.5, "percent")]).toEqual(["–", "USD 1.23M", "EUR 7.5", "48.5%"]); });
});

describe("vendor score", () => {
  const all = { response: 100, punctual: 100, costing: 100, price: 0, feasibility: 100, completion: 100, success: 100, quality: 100 };
  it("does not rank too little history", () => { expect(vendorScore(all, DEFAULT_VENDOR_WEIGHTS, 2, 3)).toBeNull(); });
  it("lets no vendor win by price alone", () => { const none = Object.fromEntries(Object.keys(all).map((k) => [k, 0])) as typeof all; expect(vendorScore({ ...none, price: 100 }, DEFAULT_VENDOR_WEIGHTS, 9, 3)!).toBeLessThan(vendorScore(all, DEFAULT_VENDOR_WEIGHTS, 9, 3)!); });
  it("leaves out criteria without data", () => { expect(vendorScore({ ...all, price: null, quality: null }, DEFAULT_VENDOR_WEIGHTS, 9, 3)).toBe(100); });
});

describe("pages and pictures", () => {
  it("has eleven pages with their own address and right", () => { expect(BI_SECTIONS).toHaveLength(11); expect(new Set(BI_SECTIONS.map((s) => s.path)).size).toBe(11); expect(new Set(BI_SECTIONS.map((s) => s.feature)).size).toBe(11); });
  it("writes names into a picture safely", () => { const svg = chartSvg({ type: "chart", key: "k", title: "A & B", def: "", form: "bars", unit: "count", span: 6, series: [{ key: "v", name: "v", color: "var(--d1)" }], rows: [{ key: "a", label: "<script>", values: [3] }] }, "USD", "#4f46e5", "foot"); expect(svg).toContain("&lt;script&gt;"); expect(svg).not.toContain("<script>"); expect(svg).not.toContain("var("); expect(niceMax(87)).toBeGreaterThanOrEqual(87); });
});
