import { describe, expect, it } from "vitest";
import { ACCESS_TEMPLATES, actionsAt, allowsAction, cleanGrant, currentGrants, effectiveAccess, exceeds, featureActions, givesMore, grantedActions, limitCatalog, systemCatalog, templateGrants, tidyActions, type Grants } from "./index";

const catalog = systemCatalog(); const all = catalog.map((f) => f.key);
const on = (level: "view" | "edit" | "full", actions?: Grants[string]["actions"]) => ({ level, visibility: "visible" as const, ...(actions ? { actions } : {}) });
const owner = effectiveAccess(catalog, all, null);

describe("single actions", () => {
  it("turn into the lowest level that holds them", () => {
    expect(tidyActions("bids", ["view", "create"])).toEqual({ level: "edit", actions: ["view", "create"] });
    expect(tidyActions("bids", actionsAt("bids", "edit"))).toEqual({ level: "edit" });
    expect(tidyActions("bids", [])).toEqual({ level: "none" });
    expect(tidyActions("bids", ["delete"]).actions).toEqual(["view", "delete"]);
  });
  it("ignore what a feature does not have", () => { expect(cleanGrant("audit", on("full", ["view", "delete"]))).toEqual({ level: "view", visibility: "visible" }); expect(featureActions("something_new")).toEqual(["view"]); });
  it("count when access is compared", () => {
    expect(givesMore("bids", on("edit"), on("edit", ["view", "create"]))).toBe(true); expect(givesMore("bids", on("edit", ["view"]), on("edit"))).toBe(false);
    expect(allowsAction({ level: "edit", actions: ["view"] }, "edit")).toBe(false); expect(allowsAction(undefined, "view")).toBe(false);
  });
});

describe("the chain", () => {
  const sup = effectiveAccess(catalog, all, { level: "super", grants: { bids: on("view"), vendors: { level: "none", visibility: "hidden" } } }, owner);
  it("starts a Super Admin with everything except what was taken away", () => { expect(sup.clients.level).toBe(owner.clients.level); expect(sup.bids.level).toBe("view"); expect(sup.vendors.level).toBe("none"); });
  it("gives nobody more than the level above", () => {
    const admin = effectiveAccess(catalog, all, { level: "admin", grants: { rfqs: on("full"), bids: on("full"), vendors: on("edit"), clients: on("edit") } }, sup);
    expect(admin.bids).toMatchObject({ level: "view", capped: true }); expect(admin.vendors).toMatchObject({ level: "none", capped: true }); expect(admin.clients.level).toBe("edit"); expect(admin.clients.capped).toBeUndefined();
    for (const k of all) expect(givesMore(k, admin[k], sup[k]), k).toBe(false);
  });
  it("names what somebody cannot hand out", () => expect(exceeds(sup, { bids: on("edit"), clients: on("view") })).toEqual(["bids"]));
});

describe("limits of the Console", () => {
  it("apply to the owner", () => {
    const e = effectiveAccess(limitCatalog(catalog, { bids: { level: "full", actions: ["view", "create", "edit"] }, vendors: { level: "none" } }), all, null);
    expect(grantedActions("bids", e.bids)).toEqual(["view", "create", "edit"]); expect(e.vendors.level).toBe("none"); expect(e.vendor_import.level).toBe("none");
  });
});

describe("temporary access", () => {
  const now = new Date("2026-06-01T00:00:00Z"); const g: Grants = { bids: { ...on("full"), until: "2026-06-02T00:00:00Z", then: on("view") }, clients: { ...on("full"), until: "2026-05-02T00:00:00Z", then: on("view") }, vendors: { ...on("full"), until: "2026-05-02T00:00:00Z", then: null } };
  it("goes back to what applied before", () => { const c = currentGrants(g, now); expect(c.bids.level).toBe("full"); expect(c.clients.level).toBe("view"); expect(c.vendors).toBeUndefined(); });
});

describe("templates", () => {
  it("fit their role and name every feature", () => { for (const t of ACCESS_TEMPLATES) { const r = templateGrants(catalog, all, t.role, t.access, t.key === "full_admin"); expect(r.cut, t.name).toEqual([]); expect(Object.keys(r.access).length, t.name).toBeGreaterThan(30); } });
  it("are cut to what the giver has", () => {
    const giver = effectiveAccess(catalog, all, { level: "super", grants: { bids: on("view") } }, owner); const t = ACCESS_TEMPLATES.find((x) => x.key === "bid_manager")!;
    const r = templateGrants(catalog, all, "admin", t.access, false, giver); expect(r.cut).toContain("bids"); expect(r.access.bids.level).toBe("view"); expect(exceeds(giver, r.access)).toEqual([]);
  });
});
