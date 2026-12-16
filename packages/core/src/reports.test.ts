import { describe, it, expect } from "vitest";
import { resolvePeriod, bidMetrics, groupRows, applyCalculated, sortRows, SOURCE_COLUMNS, REPORTS } from "./reports";
import { classifyReply, addInterval } from "./followups";
import { DEFAULT_RULES } from "./scheduling";

describe("reports", () => {
  it("resolves periods including financial year and previous comparison", () => {
    const now = new Date("2026-12-16T10:00:00Z");
    const m = resolvePeriod("this_month", now);
    expect(m.from?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(m.to?.toISOString()).toBe("2026-12-17T00:00:00.000Z");
    expect(m.previous?.to?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(resolvePeriod("financial_year", now).from?.toISOString()).toBe("2026-04-01T00:00:00.000Z");
    expect(resolvePeriod("last_financial_year", now).to?.toISOString()).toBe("2026-04-01T00:00:00.000Z");
    expect(resolvePeriod("last_quarter", now).from?.toISOString()).toBe("2026-07-01T00:00:00.000Z");
    expect(resolvePeriod("all", now).from).toBeNull();
  });
  it("uses documented denominators", () => {
    const m = bidMetrics([
      { status: "won", currency: "USD", quotedValue: "100", sent: true },
      { status: "partially_won", currency: "USD", quotedValue: "100", awardedValue: "60", sent: true },
      { status: "lost", currency: "USD", quotedValue: "50", sent: true },
      { status: "quotation_sent", currency: "USD", quotedValue: "10", sent: true },
      { status: "draft", currency: "EUR", sent: false },
    ]);
    expect(m.winRate).toBe(66.7);
    expect(m.lossRate).toBe(33.3);
    expect(m.responseRate).toBe(75);
    expect(m.awarded).toEqual({ USD: "160.00" });
    expect(m.lostValue).toEqual({ USD: "90.00" });
    expect(m.pending).toBe(2);
  });
  it("groups, sorts and calculates", () => {
    const rows = [{ client: "A", status: "won", currency: "USD", quotedValue: "10", n: 2 }, { client: "A", status: "lost", currency: "USD", quotedValue: "5", n: 3 }, { client: "B", status: "won", currency: "EUR", quotedValue: "7", n: 1 }];
    const g = groupRows(rows, "client", [{ key: "quotedValue", label: "", type: "money" }, { key: "n", label: "", type: "number" }]);
    expect(g[0]).toMatchObject({ client: "A", count: 2, quotedValue: "USD 15.00", n: 5, won: 1, lost: 1, winRate: 50 });
    expect(applyCalculated(rows, [{ key: "dbl", label: "", formula: "quotedValue * 2" }])[0].dbl).toBe(20);
    expect(applyCalculated(rows, [{ key: "bad", label: "", formula: "process.exit()" }])[0].bad).toBeNull();
    expect(sortRows(rows, [{ key: "quotedValue", dir: "desc" }])[0].quotedValue).toBe("10");
  });
  it("every library report names a real source and real columns", () => {
    for (const r of REPORTS) {
      const keys = new Set(SOURCE_COLUMNS[r.source].map((c) => c.key));
      for (const c of r.columns ?? []) expect(keys.has(c), `${r.key}.${c}`).toBe(true);
      if (r.groupBy) expect(keys.has(r.groupBy), `${r.key} groupBy`).toBe(true);
    }
  });
});

describe("follow-ups", () => {
  it("classifies replies and routes uncertain ones to review", () => {
    expect(classifyReply("Please unsubscribe me").label).toBe("opt_out");
    expect(classifyReply("I am out of the office until Monday").label).toBe("out_of_office");
    expect(classifyReply("Your price is too high for us").label).toBe("pricing_objection");
    expect(classifyReply("We are happy to award this to you, please proceed").label).toBe("award");
    expect(classifyReply("Thanks").needsReview).toBe(true);
    expect(classifyReply("We went with another vendor, but please proceed").needsReview).toBe(true);
  });
  it("adds business days skipping weekends and holidays", () => {
    const fri = new Date("2026-12-18T10:00:00Z");
    expect(addInterval(fri, 1, "business_days", DEFAULT_RULES).toISOString().slice(0, 10)).toBe("2026-12-21");
    expect(addInterval(fri, 1, "business_days", { ...DEFAULT_RULES, holidays: ["2026-12-21"] }).toISOString().slice(0, 10)).toBe("2026-12-22");
    expect(addInterval(fri, 2, "hours", DEFAULT_RULES).toISOString()).toBe("2026-12-18T12:00:00.000Z");
  });
});
