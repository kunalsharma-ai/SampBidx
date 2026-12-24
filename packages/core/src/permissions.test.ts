import { describe, expect, it } from "vitest";
import { defaultGrants, exceeds, systemCatalog } from "./permissions";

const catalog = systemCatalog();
const all = catalog.map((f) => f.key);

describe("role defaults", () => {
  it("gives a role nothing that the plan does not include", () => {
    expect(Object.keys(defaultGrants(catalog, ["rfqs"], "admin"))).toEqual(["rfqs"]);
    expect(defaultGrants(catalog, [], "member")).toEqual({});
  });
  it("gives nothing that is switched off for the platform", () => {
    const off = catalog.map((f) => (f.key === "rfqs" ? { ...f, enabled: false } : f));
    expect(defaultGrants(off, all, "admin")).not.toHaveProperty("rfqs");
  });
  it("lets Admins decide on approvals by default, Members not", () => {
    expect(defaultGrants(catalog, all, "admin").approvals?.level).toBe("full");
    expect(defaultGrants(catalog, all, "member")).not.toHaveProperty("approvals");
  });
  it("never lets a Member manage people by default", () => {
    expect(defaultGrants(catalog, all, "member")).not.toHaveProperty("users");
  });
});

describe("handing out access", () => {
  const own = { rfqs: { level: "edit" }, bids: { level: "none" } } as unknown as Parameters<typeof exceeds>[0];
  it("names every feature above the giver's own level", () => {
    expect(exceeds(own, { rfqs: { level: "full", visibility: "visible" }, bids: { level: "view", visibility: "visible" } })).toEqual(["rfqs", "bids"]);
    expect(exceeds(own, { rfqs: { level: "edit", visibility: "visible" } })).toEqual([]);
  });
});
