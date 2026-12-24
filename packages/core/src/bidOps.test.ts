import { describe, expect, it } from "vitest";
import { approvalRoute, balanceRfqs, BID_STATUSES, calculateCostSheet, canMoveStage, duplicateScore, followUpState, loadOf, manualStages, parsePastedEmail, resolvePeriod, RFQ_STAGES, stageFromBids, suggestAssignees, winRate, workPoints, DUPLICATE_AT, statusForStage } from "./index";

const now = new Date("2026-12-23T12:00:00Z");
describe("RFQ lifecycle", () => {
  it("allows the planned path and blocks shortcuts", () => {
    const path = ["RECEIVED", "REGISTERED", "INITIAL_REVIEW", "UNASSIGNED", "ASSIGNED", "REQUIREMENT_ANALYSIS", "VENDOR_COORDINATION", "AWAITING_VENDOR", "COSTING", "QUOTATION_PREP", "AWAITING_APPROVAL", "APPROVED", "SUBMITTED", "AWAITING_CLIENT", "NEGOTIATION", "WON"] as const;
    for (let i = 1; i < path.length; i++) expect(canMoveStage(path[i - 1], path[i]), `${path[i - 1]} > ${path[i]}`).toBe(true);
    expect(canMoveStage("ASSIGNED", "SUBMITTED")).toBe(false);
    expect(canMoveStage("QUOTATION_PREP", "APPROVED")).toBe(false);
    expect(canMoveStage("WON", "LOST")).toBe(false);
  });
  it("never offers approval, submission or outcome as a manual step", () => {
    for (const s of RFQ_STAGES) expect(manualStages(s, true).some((x) => ["AWAITING_APPROVAL", "APPROVED", "SUBMITTED", "AWAITING_CLIENT", "NEGOTIATION", "WON", "LOST", "ASSIGNED", "UNASSIGNED"].includes(x))).toBe(false);
    expect(manualStages("REQUIREMENT_ANALYSIS", true, { COSTING: { enabled: false } })).not.toContain("COSTING");
  });
  it("follows its bids", () => {
    expect(stageFromBids("COSTING", ["draft"])).toBe("COSTING");
    expect(stageFromBids("ASSIGNED", ["draft"])).toBe("REQUIREMENT_ANALYSIS");
    expect(stageFromBids("APPROVED", ["quotation_prepared"])).toBe("QUOTATION_PREP");
    expect(stageFromBids("SUBMITTED", ["lost", "negotiation"])).toBe("NEGOTIATION");
    expect(stageFromBids("NEGOTIATION", ["lost", "won"])).toBe("WON");
    expect(stageFromBids("NEGOTIATION", ["lost", "cancelled"])).toBe("LOST");
    expect(stageFromBids("ASSIGNED", [])).toBeNull();
    for (const b of BID_STATUSES) expect(stageFromBids("ASSIGNED", [b]), b).not.toBeNull();
    for (const s of RFQ_STAGES) expect(statusForStage(s)).toBeTruthy();
  });
});
describe("duplicates", () => {
  const a = { title: "US consumer snacks study", clientId: "c1", countries: ["US"], sampleSize: 1000, dueAt: "2027-01-05" };
  it("flags the same request and explains why", () => {
    const d = duplicateScore(a, { ...a, title: "Consumer snacks US" });
    expect(d.score).toBeGreaterThanOrEqual(DUPLICATE_AT); expect(d.reasons).toContain("Same client");
    expect(duplicateScore({ title: "x", textHash: "h" }, { title: "y", textHash: "h" }).score).toBe(100);
  });
  it("leaves a second wave or another client alone", () => {
    expect(duplicateScore(a, { title: "Brand tracker", clientId: "c1", countries: ["DE"] }).score).toBeLessThan(DUPLICATE_AT);
    expect(duplicateScore(a, { ...a, clientId: "c2", countries: ["BR"], sampleSize: 300, dueAt: null }).score).toBeLessThan(DUPLICATE_AT);
  });
});
describe("workload", () => {
  const p = (id: string, n: number, categories: string[] = []) => ({ id, name: id, capacity: 10, categories, active: true, items: Array.from({ length: n }, () => ({ priority: "NORMAL" })) });
  it("weighs priority and deadlines", () => {
    expect(workPoints({ priority: "NORMAL" }, now)).toBe(1);
    expect(workPoints({ priority: "URGENT", dueAt: "2026-12-22" }, now)).toBe(3);
    expect(loadOf(p("a", 12), now)).toMatchObject({ percent: 120, band: "over" });
  });
  it("suggests the lighter person, prefers a category match and spreads a batch", () => {
    expect(suggestAssignees([p("busy", 8), p("free", 1)], { priority: "NORMAL" }, now)[0].id).toBe("free");
    expect(suggestAssignees([p("free", 1), p("cati", 2, ["CATI"])], { priority: "NORMAL", projectCategory: "CATI" }, now)[0].id).toBe("cati");
    const plan = balanceRfqs([p("a", 0), p("b", 0)], [{ id: "1", priority: "NORMAL" }, { id: "2", priority: "NORMAL" }], now);
    expect(new Set(plan.map((x) => x.userId)).size).toBe(2);
  });
});
describe("approval policy", () => {
  const p = { mode: "OVER_LIMIT" as const, autoApproveUpTo: 1000, managerLimit: 50000, requireCostSheet: false };
  it("routes by value and never guesses", () => {
    expect(approvalRoute(p, 900, false).auto).toBe(true);
    expect(approvalRoute(p, 900, true).auto).toBe(false);
    expect(approvalRoute(p, 60000, false)).toMatchObject({ auto: false, level: "SUPER" });
    expect(approvalRoute(p, null, false)).toMatchObject({ auto: false, level: "SUPER" });
    expect(approvalRoute({ ...p, mode: "ALWAYS" }, 1, false).auto).toBe(false);
  });
});
describe("cost sheet", () => {
  const item = (currency: string, unitCost: string, quantity = "100") => ({ id: "1", kind: "VENDOR" as const, label: "Sample", quantity, unitCost, currency });
  it("adds costs, contingency, profit and margin", () => {
    const r = calculateCostSheet({ currency: "USD", items: [item("USD", "4"), item("EUR", "2")], contingencyPercent: "10", rates: { EUR: "1.1" } }, "1000");
    expect(r).toMatchObject({ subtotal: "620.00", contingency: "62.00", totalCost: "682.00", grossProfit: "318.00", marginPercent: "31.80" });
  });
  it("leaves totals open when a rate is missing", () => {
    const r = calculateCostSheet({ currency: "USD", items: [item("INR", "4")], contingencyPercent: "0", rates: {} }, "1000");
    expect(r).toMatchObject({ totalCost: null, grossProfit: null, missingRates: ["INR"] });
  });
});
describe("pasted e-mail", () => {
  it("reads Outlook headers and keeps the body", () => {
    const e = parsePastedEmail('From: Dana Cole <dana@orbit.example>\nSent: Tuesday, December 22, 2026 9:15 AM\nTo: bids@x.example\nSubject: RFQ - Snack study US\n\nHi team,\nWe need n=500 in the US.\nDana');
    expect(e).toMatchObject({ senderName: "Dana Cole", senderEmail: "dana@orbit.example", subject: "RFQ - Snack study US" });
    expect(e.receivedAt?.slice(0, 10)).toBe("2026-12-22"); expect(e.body.startsWith("Hi team,")).toBe(true);
  });
  it("keeps a text without headers as it is", () => { expect(parsePastedEmail("Please quote 500 completes")).toEqual({ body: "Please quote 500 completes" }); });
});
it("win rate leaves out cancelled and open bids", () => { expect(winRate(3, 1)).toBe(75); expect(winRate(0, 0)).toBeNull(); });
it("follow-ups become overdue by themselves", () => { expect(followUpState({ status: "PENDING", dueAt: "2026-12-22" }, now)).toBe("OVERDUE"); expect(followUpState({ status: "COMPLETED", dueAt: "2026-12-22" }, now)).toBe("COMPLETED"); });
it("rolling periods include today", () => {
  const p = resolvePeriod("last_7_days", now); expect(p.from?.toISOString().slice(0, 10)).toBe("2026-12-17"); expect(p.to?.toISOString().slice(0, 10)).toBe("2026-12-24");
  expect(resolvePeriod("last_30_days", now).from?.toISOString().slice(0, 10)).toBe("2026-11-24");
});
