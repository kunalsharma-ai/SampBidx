import { describe, expect, it } from "vitest";
import { awardSummary, checkOutcome, priceAnomaly, priceGuidance, suggestOutcomeReasons, winEstimate } from "./index";

describe("outcomes", () => {
  it("needs a primary reason unless not disclosed", () => {
    expect(checkOutcome("lost", {}).ok).toBe(false);
    const nd = checkOutcome("lost", { notDisclosed: true });
    expect(nd.ok && nd.label).toBe("Reason not disclosed");
    const r = checkOutcome("lost", { primary: "high_pricing", secondary: ["timeline_mismatch", "high_pricing"] });
    expect(r.ok && r.outcome.secondary).toEqual(["timeline_mismatch"]);
    expect(r.ok && r.label).toBe("Price too high");
    expect(checkOutcome("won", { primary: "high_pricing" }).ok).toBe(false);
    expect(checkOutcome("lost", { primary: "custom" }).ok).toBe(false);
  });
  it("sums partial awards and rejects over-awards", () => {
    const s = awardSummary([
      { scope: "US", level: "country", quotedSample: 500, awardedSample: 500, quotedValue: "5000", awardedValue: "5000" },
      { scope: "DE", level: "country", quotedSample: 300, awardedSample: 0, quotedValue: "3600", awardedValue: "0" },
    ]);
    expect(s.awardedValue).toBe("5000.00"); expect(s.unawardedScopes).toEqual(["DE"]); expect(s.awardRate).toBe(58.1);
    expect(awardSummary([{ scope: "US", level: "country", quotedSample: 10, awardedSample: 20, quotedValue: null, awardedValue: null }]).errors.length).toBe(1);
  });
  it("suggests reasons with evidence", () => {
    const s = suggestOutcomeReasons("lost", ["Thanks, but we went with another vendor as your price was too high."]);
    expect(s.map((x) => x.reason).sort()).toEqual(["competitor_selected", "high_pricing"]);
  });
});

describe("insights", () => {
  const h = (clientId: string, category: string, won: boolean) => ({ clientId, category, countries: ["US"], won });
  it("needs history", () => expect(winEstimate([h("a", "quantitative", true)], { clientId: "a", category: "quantitative", countries: ["US"] }).available).toBe(false));
  it("leans toward the client's own record", () => {
    const hist = [h("a", "quantitative", true), h("a", "quantitative", true), h("a", "quantitative", true), h("b", "quantitative", false), h("b", "quantitative", false), h("b", "quantitative", false)];
    const ea = winEstimate(hist, { clientId: "a", category: "quantitative", countries: ["US"] }), eb = winEstimate(hist, { clientId: "b", category: "quantitative", countries: ["US"] });
    expect(ea.available && eb.available && ea.probability > eb.probability).toBe(true);
  });
  it("gives a price range and flags outliers", () => {
    const pts = [4, 5, 5.5, 6, 7].map((u) => ({ country: "US", category: "quantitative", loi: 15, currency: "USD", unitPrice: u, won: u < 6 }));
    const g = priceGuidance(pts, { country: "US", category: "quantitative", loi: 12, currency: "USD" });
    expect(g.available && g.median).toBe(5.5);
    expect(priceAnomaly(g, 20)?.level).toBe("high");
    expect(priceAnomaly(g, 5.2)).toBeNull();
  });
});

import { inQuietHours, notificationPriority, sanitizePreferences } from "./index";
describe("quiet hours", () => {
  const q = { enabled: true, start: "21:00", end: "08:00", timeZone: "Asia/Kolkata", allowUrgent: true };
  it("crosses midnight in the person's time zone", () => {
    expect(inQuietHours(q, new Date("2026-12-16T17:00:00Z"))).toBe(true);  // 22:30 IST
    expect(inQuietHours(q, new Date("2026-12-16T06:00:00Z"))).toBe(false); // 11:30 IST
    expect(inQuietHours({ ...q, enabled: false }, new Date("2026-12-16T17:00:00Z"))).toBe(false);
  });
  it("sanitises preferences", () => {
    const p = sanitizePreferences({ notifications: { quiet: { enabled: true, start: "25:00", timeZone: "Nowhere/City" } }, dashboard: { super: { order: ["kpis", "bad id!"], hidden: ["trend"] } } } as never);
    expect(p.notifications.quiet).toMatchObject({ enabled: true, start: "21:00", timeZone: "UTC" });
    expect(p.dashboard?.super).toEqual({ order: ["kpis"], hidden: ["trend"] });
    const q = sanitizePreferences({ dashboard: { member: { order: [], hidden: [], arrangement: "focus", spans: { my_tasks: "full", "bad id!": "half", my_win: "huge" } }, admin: { order: [], hidden: [], arrangement: "sideways" }, owner: { order: [], hidden: [] } } } as never);
    expect(q.dashboard).toEqual({ member: { order: [], hidden: [], arrangement: "focus", spans: { my_tasks: "full" } }, admin: { order: [], hidden: [] } });
    expect(notificationPriority("escalation.approval")).toBe("high");
  });
});

import { helpForPath, searchHelp } from "./index";
describe("page help", () => {
  it("finds help for every workspace route, including record pages", () => {
    expect(helpForPath("/super/bids/5f0c2a7e-1111-4c2b-9a3e-123456789abc")?.entry.title).toBe("Bid workspace");
    expect(helpForPath("/manager")?.entry.title).toBe("Dashboard");
    expect(helpForPath("/console")?.entry.title).toBe("Command deck");
    expect(helpForPath("/super/settings/currency")?.entry.title).toBe("Currency conversion");
    expect(searchHelp("exchange rates").some((r) => r.id === "page.settings/currency")).toBe(true);
  });
});
