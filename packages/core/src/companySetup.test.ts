import { describe, expect, it } from "vitest";
import { accountChanges, accountStatus, entitlements, formatDateTimeIn, fromZonedInput, isTimeZone, meter, monthIn, paymentState, regionalSuggestion, resolveLimits, resolvePeriod, setupProgress, SETUP_STEPS, systemCatalog, usageLevel, usageThresholds, zonedInput } from "./index";

describe("limits and usage", () => {
  it("has only the total number of users and the storage until the Console sets more", () => {
    const l = resolveLimits({ users: 25, storageGb: 10 }, {});
    expect(l.users).toBe(25); expect(l.storageGb).toBe(10); expect(l.admins).toBeNull(); expect(l.rfqsPerMonth).toBeNull();
    expect(resolveLimits(null, null)).toMatchObject({ users: 10, storageGb: 5 });
  });
  it("puts the company's own limits on top, null lifting the one of the plan but never the total", () => {
    const l = resolveLimits({ users: 25, admins: 3, clients: 100 }, { admins: null, clients: 5, users: null });
    expect(l.admins).toBeNull(); expect(l.clients).toBe(5); expect(l.users).toBe(25);
    expect(resolveLimits({ users: 25 }, { vendors: 0 }).vendors).toBe(0);
  });
  it("warns at 70, 85, 95 and 100 percent", () => {
    expect([69, 70, 84, 85, 94, 95, 99, 100, 130].map((n) => usageLevel(n, 100))).toEqual(["ok", "info", "info", "warning", "warning", "critical", "critical", "reached", "reached"]);
    expect(usageLevel(5, null)).toBe("ok"); expect(usageLevel(0, 0)).toBe("reached");
    expect(meter("users", 8, 10)).toMatchObject({ remaining: 2, percent: 80, level: "info" });
    expect(usageThresholds({ info: 50, warning: 60, critical: 80 })).toEqual({ info: 50, warning: 60, critical: 80 });
    expect(usageThresholds({ info: 90, warning: 60 })).toEqual({ info: 70, warning: 85, critical: 95 });
  });
});

describe("features of a package", () => {
  const all = systemCatalog(); const of = (o: Partial<Parameters<typeof entitlements>[0]>) => { const r = entitlements({ features: all, planFeatures: ["rfqs", "bids", "clients"], extra: [], removed: [], allocated: ["rfqs", "bids", "clients"], limits: {}, meters: [], offers: [], ...o }); return (k: string) => r.find((x) => x.key === k)!; };
  it("tells included, additional, restricted, switched off and upgrade apart", () => {
    const x = of({ planFeatures: ["rfqs", "bids", "clients", "reports"], extra: ["contracts"], removed: ["reports"], allocated: ["rfqs", "bids", "clients", "contracts"], limits: { bids: { level: "view" }, clients: { level: "none" } }, features: all.map((f) => (f.key === "vendors" ? { ...f, enabled: false } : f)), offers: [{ name: "Growth", features: ["procurement"] }] });
    expect(x("rfqs").state).toBe("included"); expect(x("contracts").state).toBe("additional"); expect(x("reports").state).toBe("restricted"); expect(x("bids")).toMatchObject({ state: "restricted", level: "view" });
    expect(x("clients")).toMatchObject({ state: "restricted", level: "none" }); expect(x("vendors").state).toBe("disabled"); expect(x("procurement")).toMatchObject({ state: "upgrade", upgradeIn: ["Growth"] });
  });
  it("shows a limit that is nearly used up", () => {
    expect(of({ meters: [meter("clients", 9, 10)] })("clients")).toMatchObject({ near: true, meter: { remaining: 1 } });
    expect(of({ meters: [meter("clients", 9, null)] })("clients").meter).toBeNull();
  });
  it("finds what changed in an account", () => {
    const c = accountChanges({ plan: "Start", status: "ACTIVE", features: ["a", "b"], limits: { users: 5 } }, { plan: "Growth", status: "ACTIVE", features: ["b", "c"], limits: { users: 9, admins: 2 } });
    expect(c).toMatchObject({ plan: { from: "Start", to: "Growth" }, status: null, granted: ["c"], revoked: ["a"] }); expect(c.limits.map((l) => l.key)).toEqual(["users", "admins"]);
  });
});

describe("regional format", () => {
  const f = { timeZone: "Asia/Kolkata", dateFormat: "DD-MM-YYYY", timeFormat: "12" } as const; const d = new Date("2026-12-31T20:15:00Z");
  it("shows a UTC moment in the zone of the company", () => {
    expect(formatDateTimeIn(d, f)).toBe("01-01-2027, 1:45 AM"); expect(formatDateTimeIn(d, { ...f, dateFormat: "YYYY-MM-DD", timeFormat: "24" })).toBe("2027-01-01, 01:45");
    expect(formatDateTimeIn(d, { ...f, dateFormat: "D MMM YYYY" })).toBe("1 Jan 2027, 1:45 AM"); expect(monthIn(d, "Asia/Kolkata")).toBe("2027-01"); expect(monthIn(d, "UTC")).toBe("2026-12");
  });
  it("reads a date field in the zone of the company, across summer time", () => {
    expect(fromZonedInput("2026-07-01T09:00", "America/New_York")?.toISOString()).toBe("2026-07-01T13:00:00.000Z"); expect(fromZonedInput("2026-12-01T09:00", "America/New_York")?.toISOString()).toBe("2026-12-01T14:00:00.000Z");
    expect(zonedInput(d, "Asia/Kolkata")).toBe("2027-01-01T01:45"); expect(fromZonedInput("", "UTC")).toBeNull();
  });
  it("suggests the usual choices of a country and refuses unknown zones", () => {
    expect(regionalSuggestion("IN")).toMatchObject({ currency: "INR", dialCode: "+91", numberFormat: "en-IN", financialYearStart: 4 }); expect(regionalSuggestion("AE")?.weekStart).toBe(1); expect(regionalSuggestion("??")).toBeNull();
    expect(isTimeZone("Europe/Paris")).toBe(true); expect(isTimeZone("Mars/Base")).toBe(false);
  });
  it("starts the week where the company does", () => {
    const wed = new Date("2026-12-23T10:00:00Z"); expect(resolvePeriod("this_week", wed).from?.toISOString().slice(0, 10)).toBe("2026-12-21");
    expect(resolvePeriod("this_week", wed, 4, undefined, 0).from?.toISOString().slice(0, 10)).toBe("2026-12-20"); expect(resolvePeriod("last_week", wed, 4, undefined, 6).from?.toISOString().slice(0, 10)).toBe("2026-12-12");
  });
});

describe("setup steps and status", () => {
  it("counts a step only when it is confirmed and nothing is missing", () => {
    const at = "2026-12-26T00:00:00Z"; const p = setupProgress({ confirmed: { company: at, regional: at } }, { regional: ["Time zone"] });
    expect(p.steps[0].status).toBe("completed"); expect(p.steps[1].status).toBe("optional"); expect(p.steps[2]).toMatchObject({ status: "pending", missing: ["Time zone"] }); expect(p.next).toBe("branding"); expect(p.total).toBe(SETUP_STEPS.length);
  });
  it("names the state of an account and of a payment", () => {
    expect(accountStatus({ status: "TRIAL" }, "ACTIVE")).toBe("trial"); expect(accountStatus({ status: "ACTIVE" }, "LOCKED")).toBe("expired"); expect(accountStatus({ status: "SUSPENDED" }, "ACTIVE")).toBe("suspended"); expect(accountStatus({ status: "ARCHIVED" }, "NONE")).toBe("cancelled");
    const now = new Date("2026-12-26T00:00:00Z"); expect(paymentState({ status: "DUE", dueAt: "2026-12-20T00:00:00Z" }, now)).toBe("OVERDUE"); expect(paymentState({ status: "PAID", dueAt: "2026-12-20T00:00:00Z" }, now)).toBe("PAID");
  });
});
