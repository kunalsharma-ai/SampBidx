import { describe, expect, it } from "vitest";
import { allowedByConsole, catalogueFormat, catalogueRateKey, clientCatalogue, detectConflicts, fieldProblem, fieldsFor, formatOf, listColumns, optionsNow, parseServiceList, priceQuery, priceService, rateKeysFor, readChoice, scopeFacts, servicesFor, similarEntries, type CardForResolve, type CatalogueEntry, type EntryAccess } from "./index";

/** Everything here is invented for the test. */
const e = (kind: CatalogueEntry["kind"], key: string, x: Partial<CatalogueEntry> = {}): CatalogueEntry => ({ key, kind, name: key, industryKeys: [], serviceKeys: [], productKeys: [], data: {}, sort: 0, active: true, locked: false, ...x });
const all = [e("INDUSTRY", "it"), e("INDUSTRY", "law"), e("PRODUCT", "app", { industryKeys: ["it"] }), e("SERVICE", "web", { name: "Website", industryKeys: ["it", "law"] }), e("SERVICE", "setup", { industryKeys: ["it"], productKeys: ["app"] }), e("SUBSERVICE", "web--shop", { name: "Shop", parentKey: "web" }),
  e("FIELD", "f-kind", { name: "Kind", industryKeys: ["it"], serviceKeys: ["web"], data: { type: "select", required: true, options: [{ value: "Shop" }, { value: "Blog" }, { value: "Old", off: true }] } }), e("FIELD", "f-pay", { name: "Payment", industryKeys: ["it"], data: { type: "dependent", dependsOn: "f-kind", options: [{ value: "Card", when: ["Shop"] }, { value: "None", when: ["Blog"] }] } }), e("FIELD", "f-note", { name: "Note", data: { type: "text", internal: true, roles: ["super"] } })];
const on = (...keys: string[]): EntryAccess[] => keys.map((entryKey) => ({ entryKey, on: true, clientOff: false, data: {} }));
const card = (service: string, lines: object[]) => ({ id: "c", name: "Card", version: 2, scope: "MASTER", currency: "USD", missingRule: "nearest", service, lines: lines.map((l, i) => ({ id: `${i}`, ...l })) }) as unknown as CardForResolve;
const ask = (v: object) => priceQuery({ key: "DE", country: "DE", group: "", part: "other", values: { svc: "web", unit: "Month", methodology: "Website", sampleSize: 3, ...v } });

describe("Each client's part of the catalogue", () => {
  it("shares industries, products and services one by one, and never what nobody decided on", () => {
    expect(allowedByConsole(all[0], undefined, "t")).toBe(false); expect(clientCatalogue(all, [], "t").map((x) => x.key)).toEqual(["f-note"]);
    const c = clientCatalogue(all, on("it", "web"), "t"); expect(c.map((x) => x.key).sort()).toEqual(["f-kind", "f-note", "f-pay", "it", "web", "web--shop"]); expect(c.find((x) => x.key === "web")!.industryKeys).toEqual(["it"]); // the other industry is not even named
  });
  it("drops everything below an industry that is taken away, although its services stay granted", () => expect(clientCatalogue(all, [...on("web", "setup", "app"), { entryKey: "it", on: false, clientOff: false, data: {} }], "t").map((x) => x.key)).toEqual(["f-note"]));
  it("never shows one client's own service to another", () => { const own = [...all, e("SERVICE", "mine", { industryKeys: ["it"], ownerTenantId: "t" })]; expect(clientCatalogue(own, on("it"), "t").some((x) => x.key === "mine")).toBe(true); expect(clientCatalogue(own, on("it"), "u").some((x) => x.key === "mine")).toBe(false); });
  it("lets a client switch off, but not a locked entry", () => { const off = (locked: boolean) => clientCatalogue(all.map((x) => (x.key === "web" ? { ...x, locked } : x)), [...on("it"), { entryKey: "web", on: true, clientOff: true, data: {} }], "t").some((x) => x.key === "web"); expect([off(false), off(true)]).toEqual([false, true]); });
  it("offers a product's service only with the product", () => { expect(servicesFor(all, "it", []).map((x) => x.key)).toEqual(["web"]); expect(servicesFor(all, "it", ["app"]).map((x) => x.key)).toEqual(["web", "setup"]); });
});
describe("Fields and choices", () => {
  const mine = clientCatalogue(all, on("it", "web", "app"), "t"); const pick = (fields: object, services = [{ key: "web", subs: ["web--shop"] }]) => readChoice({ industryKey: "it", productKeys: ["app"], services, fields: fields as Record<string, unknown> }, mine, "super");
  it("checks values by their type and follows another field", () => {
    expect(optionsNow(mine.find((x) => x.key === "f-kind")!.data, {})).toEqual(["Shop", "Blog"]); expect(optionsNow(all[7].data, { "f-kind": "Shop" })).toEqual(["Card"]);
    expect(fieldProblem("Kind", { type: "select", options: [{ value: "A" }] }, "B", {})).toBeTruthy(); expect(fieldProblem("N", { type: "number", min: 1, max: 5 }, 9, {})).toBeTruthy(); expect(fieldProblem("N", { type: "number" }, "", {})).toBeNull();
    expect(fieldsFor(mine, { industryKey: "it", productKeys: [], serviceKeys: [] }).map((x) => x.key)).not.toContain("f-kind");
  });
  it("reads a choice with the names of the day, and refuses what is missing or foreign", () => {
    const r = pick({ "f-kind": "Shop", "f-pay": "Card", "f-note": "for us" }); if (!("scope" in r)) throw new Error(r.problem);
    expect(r.scope.services).toEqual([{ key: "web", name: "Website", subs: [{ key: "web--shop", name: "Shop" }] }]); const facts = JSON.stringify(scopeFacts(r.scope)); expect(facts).toContain("Shop"); expect(facts).not.toContain("for us"); // team only
    expect(pick({})).toHaveProperty("problem"); expect(pick({ "f-kind": "Shop", "f-pay": "None" })).toHaveProperty("problem"); expect(pick({ "f-kind": "Shop" }, [{ key: "setup", subs: [] }])).toHaveProperty("problem");
  });
  it("warns about names that mean the same", () => { const s = [{ name: "Search & Social Ads", data: {} }]; expect(similarEntries("search and social ads", s)[0].exact).toBe(true); expect(similarEntries("Social Ads Search", s)).toHaveLength(1); expect(similarEntries("Bookkeeping", s)).toHaveLength(0); });
});
describe("Rate cards of catalogue services", () => {
  it("takes the row of the unit, the quantity and the country, and says why", () => {
    const c = [card("cat:web", [{ unit: "Month", rate: "100", minQty: 1, maxQty: 5 }, { unit: "Month", rate: "80", minQty: 6 }, { unit: "Project", rate: "900" }, { unit: "Month", country: "FR", rate: "70" }])]; const price = (v: object) => { const r = priceService(c, ask(v)); return r && "price" in r ? Number(r.price.rate) : r; };
    expect(price({})).toBe(100); expect(price({ sampleSize: 8 })).toBe(80); expect(price({ unit: "Project" })).toBe(900); const r = priceService(c, ask({})); expect(r && "price" in r && r.price.explanation.length).toBeGreaterThan(5);
  });
  it("never estimates and never takes the row of another unit or service", () => { const c = [card("cat:web", [{ unit: "Hour", rate: "50" }])]; const r = priceService(c, ask({})); expect(r && "price" in r).toBeFalsy(); expect(ask({ svc: "seo" }).service).toBe("cat:seo"); });
  it("looks for the product's card first, then for the general one", () => { expect(rateKeysFor(catalogueRateKey("web", "app"))).toEqual(["cat:web@app", "cat:web"]); expect(formatOf({ svc: "web", prd: "app", unit: "Users" }, "other").key).toBe("cat:web@app"); expect(catalogueFormat({ svc: "web", unit: "User" })!.unit).toEqual(["user", "users"]); });
  it("does not take rows with different units for doubles", () => expect(detectConflicts([{ id: "a", rate: "1", unit: "Hour" }, { id: "b", rate: "2", unit: "Day" }])).toHaveLength(0));
  it("reads a price list by its headings, or by the columns a person assigned", () => {
    expect(listColumns("cat:web").map((c) => c.label)).toContain("Unit"); const known = parseServiceList([["Country", "Unit", "Price"], ["Germany", "per Month", "120"], ["Germany", "", "10"]], "cat:web"); expect(known.lines).toMatchObject([{ country: "DE", unit: "Month", rate: "120" }]); expect(known.errors).toHaveLength(1);
    const odd = [["Land", "Abrechnung", "Betrag"], ["Germany", "Hour", "45"]]; const first = parseServiceList(odd, "cat:web"); expect(first.lines).toHaveLength(0); expect(first.columns!.map((c) => c.head)).toEqual(["Land", "Abrechnung", "Betrag"]);
    expect(parseServiceList(odd, "cat:web", { Land: "country", Abrechnung: "unit", Betrag: "rate" }).lines).toMatchObject([{ country: "DE", unit: "Hour", rate: "45" }]); expect(parseServiceList(odd, "cat:web", { Land: "country", Abrechnung: "unit", Betrag: "id" }).lines).toHaveLength(0);
  });
});
