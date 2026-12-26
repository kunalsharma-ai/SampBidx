import { describe, expect, it } from "vitest";
import { applyProfileRules, applyRule, readGivenDate } from "./fieldRules";
import { readRfq, RFQ_DEFAULT_MAP, rfqTarget, SAMPLE_RFQ } from "./rfqIntake";

describe("reading a request", () => {
  it("fills bid fields and keeps the rest", () => {
    const x = readRfq(SAMPLE_RFQ);
    expect(x.values).toMatchObject({ title: "Coffee habits in Northern Europe", reference: "RFQ-0042", salesRep: "Sam Example", contactEmail: "ada@example.com", countries: ["DE", "SE"], sampleSize: 1000, sourceStatus: "RECEIVED" });
    expect(x.extra).toEqual([expect.objectContaining({ path: "cost_centre", value: "CC-17" })]); expect(x.files).toHaveLength(1); expect(x.problems).toEqual([]);
  });
  it("follows the organisation's own mapping, words, defaults and names", () => {
    const x = readRfq({ ...SAMPLE_RFQ, currency: null, urgency: "Hot", due_at: "05/02/2027" }, { cost_centre: "_extra:Cost centre", urgency: "priority" }, { priority: { values: { hot: "URGENT" } }, dueAt: { dates: "DMY" }, currency: { default: "EUR" }, budget: { required: true } });
    expect(x.values).toMatchObject({ priority: "URGENT", currency: "EUR", dueAt: "2027-02-05T00:00:00.000Z" }); expect(x.extra[0].label).toBe("Cost centre");
    expect(x.problems).toEqual([{ field: "budget", message: "Client budget is missing", blocking: true }]);
  });
  it("keeps a value it cannot read and says so", () => {
    const x = readRfq({ ...SAMPLE_RFQ, due_at: "03/04/2027", countries: ["DE", "Atlantis"] });
    expect(x.values.dueAt).toBeUndefined(); expect(x.values.countries).toEqual(["DE"]); expect(x.problems.map((p) => p.blocking)).toEqual([false, false]); expect(JSON.stringify(x.extra)).toContain("03/04/2027"); expect(JSON.stringify(x.extra)).toContain("Atlantis");
  });
  it("maps only to fields that exist", () => { for (const t of Object.values(RFQ_DEFAULT_MAP)) expect(rfqTarget(t), t).toBeTruthy(); });
});
describe("rules", () => {
  it("reads dates without guessing", () => {
    expect(readGivenDate("2027-02-31")).toBeNull(); expect(readGivenDate("25/12/2026")).toMatch(/^2026-12-25/); expect(readGivenDate("03/04/2027")).toBeNull(); expect(readGivenDate("03/04/2027", "MDY")).toMatch(/^2027-03-04/); expect(readGivenDate("2026-12-31T23:30:00+05:30")).toBe("2026-12-31T18:00:00.000Z"); expect(readGivenDate("soon")).toBeNull();
  });
  it("normalises phone and country", () => { expect(applyRule("phone", "98765 43210", { phoneCountry: "IN" }).value).toBe("+91 98765 43210"); expect(applyRule("country", "Germany").value).toBe("DE"); expect(applyRule("number", "1,200").value).toBe(1200); });
  it("checks a form's profile without losing anything", () => {
    const x = applyProfileRules({ companyName: "A", incorporatedOn: "sometime" }, { incorporatedOn: {}, email: { required: true }, currency: { default: "INR" } });
    expect(x.profile).toEqual({ companyName: "A", incorporatedOn: "sometime", currency: "INR" }); expect(x.problems.map((p) => p.blocking)).toEqual([false, true]);
  });
});
