import { describe, it, expect } from "vitest";
import { validateIndustryDef, evaluateIndustry, tierPrice, bundlePrice, feasibility, contractState, validateWorkflow, checkCondition } from "./studio";

describe("industry studio", () => {
  const def = { fields: [
    { key: "rooms", label: "Rooms", type: "number" as const, required: true, min: 1 },
    { key: "nights", label: "Nights", type: "number" as const, required: true },
    { key: "transfer", label: "Airport transfer", type: "checkbox" as const },
    { key: "pickup", label: "Pickup point", type: "text" as const, required: true, showIf: { field: "transfer", equals: true } },
    { key: "room_nights", label: "Room nights", type: "calculated" as const, formula: "rooms * nights" },
  ], pricingFormula: "room_nights * 120 + transfer * 40" };
  it("validates definitions and rejects unsafe or unknown formulas", () => {
    expect(validateIndustryDef(def)).toEqual([]);
    expect(validateIndustryDef({ fields: [{ key: "a", label: "A", type: "calculated", formula: "b * 2" }] })[0]).toMatch(/not a numeric field/);
    expect(validateIndustryDef({ fields: [{ key: "Bad Key", label: "x", type: "text" }] })[0]).toMatch(/valid field key/);
    expect(validateIndustryDef({ fields: [], pricingFormula: "require('fs')" }).length).toBeGreaterThan(0);
  });
  it("evaluates conditional and calculated fields with pricing", () => {
    const r = evaluateIndustry(def, { rooms: 3, nights: 2, transfer: true });
    expect(r.errors.map((e) => e.field)).toEqual(["pickup"]);
    const ok = evaluateIndustry(def, { rooms: 3, nights: 2, transfer: false });
    expect(ok.errors).toEqual([]);
    expect(ok.values.room_nights).toBe(6);
    expect(ok.price).toBe("720.00");
  });
});

describe("catalog, feasibility, contracts, workflows", () => {
  it("prices tiers and bundles", () => {
    expect(tierPrice("10", [{ minQty: 100, price: "8" }, { minQty: 500, price: "7" }], 200)).toMatchObject({ unit: "8.00", total: "1600.00" });
    expect(tierPrice("10", [], 3).total).toBe("30.00");
    expect(bundlePrice([{ unit: "10", qty: 2 }, { unit: "5", qty: 1 }], 10)).toBe("22.50");
  });
  it("does not blindly add overlapping vendor feasibility", () => {
    const f = feasibility({ country: "IN", required: 1000, internal: 0, vendors: [{ name: "A", feasible: 800 }, { name: "B", feasible: 600 }], overlapPct: 50 });
    expect(f.vendorGross).toBe(1400);
    expect(f.total).toBe(1100);
    expect(f.risk).toBe("medium");
    expect(feasibility({ country: "IN", required: 1000, internal: 200, vendors: [], overlapPct: 30 }).risk).toBe("high");
  });
  it("derives contract state", () => {
    const now = new Date("2026-12-16");
    expect(contractState({ status: "ACTIVE", endDate: "2026-12-01" }, now)).toBe("EXPIRED");
    expect(contractState({ status: "ACTIVE", endDate: "2027-01-05" }, now)).toBe("EXPIRING");
    expect(contractState({ status: "ACTIVE", endDate: "2027-06-05" }, now)).toBe("ACTIVE");
  });
  it("validates workflows and conditions", () => {
    expect(validateWorkflow("rfq.created", [{ id: "1", type: "notify", config: { to: "managers", message: "New RFQ" } }])).toEqual([]);
    expect(validateWorkflow("schedule.daily", [{ id: "1", type: "set_status", config: { to: "won" } }], { time: "09:00" })[0]).toMatch(/cannot run on a daily schedule/);
    expect(checkCondition({ quotedValue: "5000" }, { field: "quotedValue", op: "gt", value: "1000" })).toBe(true);
    expect(checkCondition({ category: "mixed" }, { field: "category", op: "in", value: "quantitative, mixed" })).toBe(true);
  });
});
