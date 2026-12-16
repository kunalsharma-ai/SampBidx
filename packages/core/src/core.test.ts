import { describe, it, expect } from "vitest";
import { allocateSample } from "./allocation";
import { applyMaster, overrideCountry, undoChanges, copyFromCountry, countrySpecsToCsv, parseCsv, CountrySpec } from "./multiCountry";
import { effectiveAccess, validateGrants, defaultGrants, systemCatalog } from "./permissions";
import { evaluateFormula, FormulaError } from "./formula";
import { canTransition } from "./lifecycle";
import { passwordProblems } from "./passwordPolicy";
import { COUNTRY_GROUPS, countryByCode } from "./countries";
import { HELP } from "./help";

describe("sample allocation", () => {
  it("equal allocation matches target exactly", () => {
    const r = allocateSample(1000, [{ code: "GB" }, { code: "DE" }, { code: "FR" }], "equal");
    expect(r.total).toBe(1000);
    expect(Object.values(r.allocations).sort()).toEqual([333, 333, 334]);
    expect(r.feasible).toBe(true);
  });
  it("weighted allocation respects min and max", () => {
    const r = allocateSample(1000, [{ code: "US", weight: 90, max: 600 }, { code: "CA", weight: 10, min: 150 }, { code: "MX", weight: 0, min: 50 }], "weighted");
    expect(r.total).toBe(1000);
    expect(r.allocations.US).toBeLessThanOrEqual(600);
    expect(r.allocations.CA).toBeGreaterThanOrEqual(150);
    expect(r.allocations.MX).toBeGreaterThanOrEqual(50);
  });
  it("flags infeasible allocations instead of hiding them", () => {
    const r = allocateSample(100, [{ code: "US", max: 30 }, { code: "CA", max: 30 }], "equal");
    expect(r.feasible).toBe(false);
    expect(r.issues.join()).toMatch(/target/);
  });
  it("supports manual overrides", () => {
    const r = allocateSample(500, [{ code: "US", fixed: 200 }, { code: "CA" }, { code: "MX" }], "equal");
    expect(r.allocations).toEqual({ US: 200, CA: 150, MX: 150 });
  });
});

describe("multi-country setup", () => {
  const base = (): CountrySpec[] => ["GB", "DE", "FR"].map((c) => ({ country: c, values: {}, overridden: [], locked: false }));
  it("applies master to all, skipping locked countries and country-specific fields", () => {
    let cs = base();
    cs[2].locked = true;
    const r = applyMaster({ loi: 15, ir: 30, cpi: 5 }, cs, { mode: "all" });
    expect(r.countries[0].values).toEqual({ loi: 15, ir: 30 });
    expect(r.countries[2].values).toEqual({});
    expect(r.skippedLocked).toEqual(["FR"]);
  });
  it("preserves overrides and supports fill-empty and undo", () => {
    let cs = applyMaster({ loi: 15, ir: 30 }, base(), { mode: "all" }).countries;
    cs = overrideCountry(cs, "DE", "ir", 20);
    const r = applyMaster({ loi: 20, ir: 40 }, cs, { mode: "all" });
    expect(r.countries[1].values).toEqual({ loi: 20, ir: 20 });
    const undone = undoChanges(r.countries, r.changes);
    expect(undone[0].values).toEqual({ loi: 15, ir: 30 });
    const fill = applyMaster({ loi: 99, audience: "Gen Pop" }, cs, { mode: "fill_empty" });
    expect(fill.countries[0].values).toEqual({ loi: 15, ir: 30, audience: "Gen Pop" });
  });
  it("copies from a country and applies to selected only, with explicit CPI opt-in", () => {
    let cs = overrideCountry(base(), "GB", "cpi", 4.5);
    cs = overrideCountry(cs, "GB", "loi", 10);
    const r = copyFromCountry("GB", cs, ["DE"]);
    expect(r.countries[1].values).toEqual({ loi: 10 });
    expect(r.countries[2].values).toEqual({});
    const r2 = copyFromCountry("GB", cs, ["DE"], undefined, true);
    expect(r2.countries[1].values).toEqual({ cpi: 4.5, loi: 10 });
  });
  it("round-trips CSV", () => {
    const cs = applyMaster({ loi: 15, audience: 'Adults, "18+"' }, base(), { mode: "all" }).countries;
    const rows = parseCsv(countrySpecsToCsv(cs, ["loi", "audience"]));
    expect(rows[1]).toEqual(["GB", "no", "15", 'Adults, "18+"']);
  });
  it("rejects edits on locked countries", () => {
    const cs = base(); cs[0].locked = true;
    expect(() => overrideCountry(cs, "GB", "loi", 5)).toThrow(/locked/);
  });
});

describe("feature inheritance engine", () => {
  const cat = () => systemCatalog();
  it("super workspace gets only allocated features", () => {
    const a = effectiveAccess(cat(), ["dashboard", "rfqs", "bids", "clients"], null);
    expect(a.bids.level).toBe("full");
    expect(a.approvals.level).toBe("none");
    expect(a.dashboard.level).toBe("view");
  });
  it("lower levels never exceed grants or the plan", () => {
    const grants = { rfqs: { level: "edit", visibility: "visible" }, bids: { level: "full", visibility: "visible" }, approvals: { level: "full", visibility: "visible" } } as const;
    const a = effectiveAccess(cat(), ["rfqs", "bids"], { level: "executive", grants: { ...grants } });
    expect(a.rfqs.level).toBe("edit");
    expect(a.bids.level).toBe("full");
    expect(a.approvals.level).toBe("none"); // not in plan, and not an executive feature
  });
  it("switching off at console removes access below immediately", () => {
    const c = cat().map((x) => (x.key === "rfqs" ? { ...x, enabled: false } : x));
    const a = effectiveAccess(c, ["rfqs", "bids"], { level: "manager", grants: { rfqs: { level: "full", visibility: "visible" }, bids: { level: "full", visibility: "visible" } } });
    expect(a.rfqs.level).toBe("none");
    expect(a.bids.level).toBe("none"); // depends on rfqs
    expect(a.bids.reason).toMatch(/Needs/);
  });
  it("locks show the feature but block it", () => {
    const a = effectiveAccess(cat(), ["rfqs"], { level: "executive", grants: { rfqs: { level: "edit", visibility: "locked" } } });
    expect(a.rfqs).toMatchObject({ level: "none", state: "locked" });
    const c = cat().map((x) => (x.key === "rfqs" ? { ...x, locked: true } : x));
    expect(effectiveAccess(c, ["rfqs"], null).rfqs.state).toBe("locked");
  });
  it("validates grants against plan, level and max access", () => {
    const r = validateGrants(cat(), ["rfqs", "bids", "users", "dashboard"], "executive", {
      rfqs: { level: "full", visibility: "visible" },
      users: { level: "full", visibility: "visible" },
      approvals: { level: "view", visibility: "visible" },
      dashboard: { level: "full", visibility: "visible" },
    });
    expect(r.ok).toBe(false);
    expect(r.problems.join("|")).toMatch(/User Management cannot be given/);
    expect(r.problems.join("|")).toMatch(/Quotation Approval is not in your plan/);
    expect(r.problems.join("|")).toMatch(/at most "view"/);
  });
  it("default grants stay inside the plan", () => {
    const g = defaultGrants(cat(), ["dashboard", "rfqs", "bids"], "executive");
    expect(Object.keys(g).sort()).toEqual(["bids", "dashboard", "rfqs"]);
    expect(validateGrants(cat(), ["dashboard", "rfqs", "bids"], "executive", g).ok).toBe(true);
  });
});

describe("safe formula engine", () => {
  it("evaluates arithmetic, functions and conditions with decimals", () => {
    expect(evaluateFormula("cpi * sample + setup", { cpi: "4.5", sample: 200, setup: 150 }).toString()).toBe("1050");
    expect(evaluateFormula("if(sample > 1000, cpi * 0.9, cpi)", { sample: 1500, cpi: 10 }).toString()).toBe("9");
    expect(evaluateFormula("round(0.1 + 0.2, 2)", {}).toString()).toBe("0.3");
    expect(evaluateFormula("max(min(a, 5), 2) ^ 2", { a: 9 }).toString()).toBe("25");
  });
  it("never executes code", () => {
    expect(() => evaluateFormula("constructor.constructor('x')()", {})).toThrow(FormulaError);
    expect(() => evaluateFormula("process.exit(1)", {})).toThrow(FormulaError);
    expect(() => evaluateFormula("1/0", {})).toThrow(/Division/);
    expect(() => evaluateFormula("missing + 1", {})).toThrow(/no value/);
  });
});

describe("misc", () => {
  it("enforces lifecycle transitions", () => {
    expect(canTransition("draft", "quotation_prepared")).toBe(true);
    expect(canTransition("draft", "quotation_sent")).toBe(false);
    expect(canTransition("approval_pending", "approved")).toBe(true);
  });
  it("checks password strength", () => {
    expect(passwordProblems("short")).not.toHaveLength(0);
    expect(passwordProblems("Str0ng!Passw0rd")).toHaveLength(0);
    expect(passwordProblems("Kunal!Passw0rd1", { minLength: 12, requireUpper: true, requireLower: true, requireDigit: true, requireSymbol: true }, ["kunal"])).toContain("Do not include your name or email");
  });
  it("country groups reference known countries", () => {
    for (const codes of Object.values(COUNTRY_GROUPS)) for (const c of codes) expect(countryByCode(c)).toBeDefined();
  });
  it("help entries have every section filled", () => {
    for (const [id, h] of Object.entries(HELP)) for (const k of ["what", "where", "how", "why", "example", "permission", "impact"] as const) expect(h[k], `${id}.${k}`).toBeTruthy();
  });
});
