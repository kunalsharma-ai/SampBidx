import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { applyFieldRules, ControlMap, customValue, dependants, fieldSlug, indexRules, patternProblem, settleRules, type ControlRule, type ControlViewer, type Manifest } from "./controls";
import { REGISTRY } from "./registry.generated";

const viewer: ControlViewer = { tenantId: "a", planId: "p", workspaces: ["w"], role: "member", userId: "u" };
let n = 0;
const rule = (x: Partial<ControlRule>): ControlRule => ({ id: `r${++n}`, node: "feature:bids", scope: "GLOBAL", tenantId: null, target: null, effect: { state: "off" }, strict: true, startsAt: null, until: null, ...x });

describe("which rule counts", () => {
  it("leaves everything alone without a rule that fits", () => {
    expect(settleRules([], viewer)).toBeNull();
    expect(settleRules([rule({ scope: "TENANT", tenantId: "b" }), rule({ scope: "USER", tenantId: "a", target: "someone" }), rule({ scope: "ROLE", target: "admin" }), rule({ scope: "PLAN", target: "q" }), rule({ scope: "WORKSPACE", tenantId: "a", target: "x" })], viewer)).toBeNull();
  });
  it("a strict rule cannot be opened further down", () => {
    expect(settleRules([rule({}), rule({ scope: "TENANT", tenantId: "a", effect: { state: "on" } }), rule({ scope: "USER", tenantId: "a", target: "u", effect: { state: "on" } })], viewer)?.state).toBe("off");
  });
  it("a rule that is not strict can be opened for one company or person", () => {
    const open = rule({ strict: false }), forCompany = rule({ scope: "TENANT", tenantId: "a", effect: { state: "on" } });
    expect(settleRules([open, forCompany], viewer)?.state).toBe("on"); expect(settleRules([open, forCompany], { ...viewer, tenantId: "b" })?.state).toBe("off");
    expect(settleRules([open, rule({ scope: "USER", tenantId: "a", target: "u", effect: { state: "on" } })], viewer)).toMatchObject({ state: "on", given: true });
  });
  it("the stricter state stays, whatever the order", () => {
    const rules = [rule({ scope: "USER", tenantId: "a", target: "u", effect: { state: "readonly" } }), rule({ scope: "PLAN", target: "p", effect: { state: "locked" } })];
    expect(settleRules(rules, viewer)?.state).toBe("locked"); expect(settleRules([...rules].reverse(), viewer)?.state).toBe("locked");
  });
  it("names come from the narrowest rule", () => {
    expect(settleRules([rule({ scope: "TENANT", tenantId: "a", effect: { label: "Ours" } }), rule({ effect: { label: "All" } })], viewer)).toMatchObject({ state: "on", label: "Ours" });
  });
  it("counts only between its start and its end", () => {
    const r = [rule({ startsAt: new Date(1000), until: new Date(2000) })];
    expect(settleRules(r, viewer, 999)).toBeNull(); expect(settleRules(r, viewer, 1000)?.state).toBe("off"); expect(settleRules(r, viewer, 2000)).toBeNull();
  });
});

describe("fields", () => {
  const at = (effect: object, path = ["taxId"]) => [{ path, label: "Tax ID", effect }];
  it("takes out what is hidden or locked, and keeps the usual value for a new record", () => {
    const change: Record<string, unknown> = { name: "A", taxId: "x" }; expect(applyFieldRules(change, at({ state: "off" }), false)).toEqual([]); expect(change).toEqual({ name: "A" });
    const fresh: Record<string, unknown> = { taxId: "x" }; applyFieldRules(fresh, at({ state: "readonly", default: "none" }), true); expect(fresh).toEqual({ taxId: "none" });
  });
  it("asks for a required value, but not in a change that leaves it alone", () => {
    expect(applyFieldRules({}, at({ required: true }), true)).toEqual([{ path: "taxId", message: "Tax ID is needed" }]);
    expect(applyFieldRules({}, at({ required: true }), false)).toEqual([]); expect(applyFieldRules({ taxId: " " }, at({ required: true }), false)).toHaveLength(1);
  });
  it("checks length, number and pattern, also in rows", () => {
    expect(applyFieldRules({ rows: [{ taxId: "12" }, { taxId: "1234" }] }, at({ minLength: 3 }, ["rows", "*", "taxId"]), true)).toEqual([{ path: "rows.0.taxId", message: "Tax ID needs at least 3 characters" }]);
    expect(applyFieldRules({ taxId: 7 }, at({ max: 5 }), true)).toHaveLength(1); expect(applyFieldRules({ taxId: "ab" }, at({ pattern: "^\\d+$", patternText: "Digits only" }), true)).toEqual([{ path: "taxId", message: "Digits only" }]);
  });
  it("refuses patterns that are wrong or could take for ever", () => { expect(patternProblem("(a+)+$")).toBeTruthy(); expect(patternProblem("[")).toBeTruthy(); expect(patternProblem("^[A-Z]{2}\\d+$")).toBeNull(); });
  it("checks own fields by their type", () => {
    const f = { id: "1", record: "client" as const, key: "k", label: "Since", hint: null, type: "date" as const, options: [], required: true, order: 0 };
    expect(customValue(f, "2026-13-45")).toHaveProperty("problem"); expect(customValue(f, "")).toHaveProperty("problem"); expect(customValue(f, "2026-12-26")).toEqual({ value: "2026-12-26" });
  });
});

describe("what depends on what", () => {
  it("finds every step", () => {
    const f = (key: string, ...dependsOn: string[]) => ({ key, dependsOn }); expect(dependants([f("c", "b"), f("b", "a"), f("a"), f("d")], ["a"]).map((x) => x.key).sort()).toEqual(["b", "c"]);
  });
  it("an address stays open while one page that uses it is open", () => {
    const page = (path: string) => ({ path, name: path, entry: null, features: [], needs: [], also: [], deep: false });
    const m: Manifest = { menu: [], pages: [page("/x"), page("/y")], forms: [], widgets: [], operations: [{ method: "GET", path: "/things", kind: "app", area: "a", pages: ["/x", "/y"] }] };
    const map = new ControlMap(m); const closed = (...pages: string[]) => { const index = indexRules(pages.map((p) => rule({ node: `page:${p}` }))); return !!map.operationsFor(index, viewer, map.view(index, viewer)).get("GET /things")?.off; };
    expect(closed("/x")).toBe(false); expect(closed("/x", "/y")).toBe(true);
  });
});

describe("the feature registry", () => {
  const root = join(__dirname, "../../..");
  it("is up to date with the source code. Run `pnpm registry` after adding a page, a field or an address", () => {
    expect(() => execFileSync("node", [join(root, "packages/core/registry/scan.mjs"), "--check"], { cwd: root, stdio: "pipe" })).not.toThrow();
  }, 60_000);
  it("has every name once, and the build names fields the same way", () => {
    const ids = REGISTRY.forms.map((f) => f.key); expect(new Set(ids).size).toBe(ids.length); const ops = REGISTRY.operations.map((o) => `${o.method} ${o.path}`); expect(new Set(ops).size).toBe(ops.length);
    const { slug } = createRequire(__filename)("../registry/fields.cjs") as { slug: (s: string) => string };
    for (const f of REGISTRY.forms.flatMap((x) => x.fields)) expect(slug(f.label)).toBe(fieldSlug(f.label));
  });
});
