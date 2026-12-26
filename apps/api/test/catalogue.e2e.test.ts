import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";

/** All prices, clients and fields in this file are invented for the test. */
type Agent = ReturnType<typeof agent>;
interface Entry { key: string; kind: string; name: string; industryKeys: string[]; serviceKeys: string[]; productKeys: string[]; parentKey: string | null; categoryKey: string | null; data: Record<string, unknown> & { options?: { value: string }[]; required?: boolean; aka?: string; description?: string }; own: boolean; clientOff: boolean }
const prisma = new PrismaClient(); const PW = "Str0ng!Passw0rd-1"; let app: INestApplication; let owner: Agent; let planId: string; const orgs: Record<string, { id: string; s: Agent; client: string }> = {};
const PRODUCTS = ["sampforce", "sampcrew", "samptrek", "sampcode", "sampconnect", "supply-360", "sampbidx"];

async function org(name: string) {
  const slug = name.toLowerCase(); const r = await owner.post("/console/clients").send({ name, slug, planId, limitOverrides: { users: 20 }, admin: { name: `${name} Owner`, email: `owner@${slug}.example` } }); if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  const s = await signIn(app, `owner@${slug}.example`, null, false, PW); const c = await s.post("/companies").send({ type: "CLIENT", name: `${name} Buyer`, country: "DE", currency: "USD" }); orgs[slug] = { id: r.body.client.id, s, client: c.body.id }; return orgs[slug];
}
const mine = async (s: Agent) => (await s.get("/catalogue")).body.entries as Entry[];
const console1 = (id: string, body: object) => owner.put(`/console/catalogue/clients/${id}`).send(body);
const choice = (industryKey: string, services: string[], fields: Record<string, unknown> = {}, productKeys: string[] = []) => ({ industryKey, productKeys, services: services.map((s) => { const [key, ...subs] = s.split("|"); return { key, subs }; }), fields });
const specs = (rows: { svc: string; prd?: string; unit: string; n: number }[], countries = ["DE"]) => countries.map((country) => { const all = rows.map((r) => ({ methodology: "typed by hand", svc: r.svc, ...(r.prd ? { prd: r.prd } : {}), unit: r.unit, sampleSize: r.n })); const [first, ...more] = all; return { country, values: { ...first, ...(more.length ? { groups: Object.fromEntries(more.map((v, i) => [`g${i + 2}`, v])) } : {}) } }; });
const bid = (o: { s: Agent; client: string }, body: object) => o.s.post("/bids").send({ title: "Test bid", clientId: o.client, category: "other", currency: "USD", ...body });
const card = async (s: Agent, name: string, service: string, lines: object[], more: object = {}) => {
  const c = await s.post("/rate-cards").send({ kind: "CLIENT", name, scope: "MASTER", currency: "USD", service, lines: lines.map((l, i) => ({ id: `l${i}`, ...l })), ...more }); if (c.status !== 201) return c;
  const r = await s.post(`/rate-cards/${c.body.id}/approve`); expect(r.status).toBeLessThan(300); return c;
};

beforeAll(async () => {
  await resetDb(); const m = await makeApp(); app = m.app; owner = await setupConsole(app, m.setupCode as string, PW);
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  planId = (await owner.post("/console/plans").send({ name: "Standard", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 100, storageGb: 5 }, features: feats })).body.id;
  await org("Alpha"); await org("Beta"); expect((await owner.post(`/console/catalogue/clients/${orgs.alpha.id}/all`).send({ on: true })).status).toBe(201);
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("The global catalogue", () => {
  it("holds the 23 industries in order, the seven products, and every service without a double", async () => {
    const { entries } = (await owner.get("/console/catalogue")).body as { entries: (Entry & { active: boolean; description: string | null })[] }; const of = (k: string) => entries.filter((e) => e.kind === k);
    expect(of("INDUSTRY").map((e) => e.name).slice(0, 5)).toEqual(["Market Research", "Digital Marketing", "IT & Software Development", "Finance & Accounting", "SaaS Products & Solutions"]); expect(of("INDUSTRY")).toHaveLength(23);
    expect(of("PRODUCT").filter((e) => e.active).map((e) => e.key)).toEqual(PRODUCTS); const names = of("SERVICE").map((e) => e.name.toLowerCase()); expect(new Set(names).size).toBe(names.length);
    expect(of("PRODUCT").every((e) => ["plans", "licences", "modules"].every((k) => (e.data[k] as unknown[]).length === 0))).toBe(true); // nothing is invented
  });
  it("starts every client with market research only, and gives the Console the numbers", async () => {
    const e = await mine(orgs.beta.s); expect(e.filter((x) => x.kind === "INDUSTRY").map((x) => x.key)).toEqual(["market-research"]); expect(e.filter((x) => x.kind === "SERVICE").every((x) => x.industryKeys.includes("market-research"))).toBe(true); expect(e.some((x) => x.kind === "PRODUCT")).toBe(false);
    const all = (await owner.get("/console/catalogue")).body; expect(all.clients.find((c: { name: string }) => c.name === "Alpha").industries).toHaveLength(23); expect(all.entries.find((x: Entry) => x.key === "seo").sharedWith).toBe(1);
  });
});

describe("Bids of every industry", () => {
  it("1. writes a market research bid with several services", async () => {
    const r = await bid(orgs.beta, { category: "quantitative", choice: choice("market-research", ["cati", "questionnaire-design"], { "f-mr-number-of-open-ended-questions": 4, "f-mr-quotas": "50% women" }), specs: [{ country: "DE", values: { methodology: "Telephone survey (CATI)", sampleSize: 300, loi: 10, ir: 40 } }] });
    expect(r.status).toBe(201); expect(r.body).toMatchObject({ industryKey: "market-research", serviceKeys: ["cati", "questionnaire-design"] }); expect(r.body.scope.services[0].name).toBe("CATI"); expect(r.body.scope.fields.map((f: { label: string }) => f.label)).toEqual(["Number of open-ended questions", "Quotas"]);
  });
  it("2 to 4. writes digital marketing, IT and finance bids, with the fields that belong to them", async () => {
    const dm = await bid(orgs.alpha, { choice: choice("digital-marketing", ["seo", "ppc"], { "f-dm-campaign-objective": "Lead generation", "f-dm-platforms": ["Google", "LinkedIn"], "f-dm-advertising-budget": "5000" }), specs: specs([{ svc: "seo", unit: "Month", n: 6 }, { svc: "ppc", unit: "Month", n: 3 }], ["DE", "FR"]) });
    expect(dm.status).toBe(201); expect(dm.body.countries[0].values).toMatchObject({ methodology: "SEO", svc: "seo", groups: { g2: { methodology: "PPC" } } }); // the name comes from the catalogue, not from the request
    const it1 = await bid(orgs.alpha, { choice: choice("it-software-development", ["website-development"], { "f-it-application-type": "Website" }), specs: specs([{ svc: "website-development", unit: "Project", n: 1 }]) }); expect(it1.status).toBe(201);
    const fa = await bid(orgs.alpha, { choice: choice("finance-accounting", ["payroll-processing"], { "f-fa-accounting-service-type": "Monthly", "f-fa-payroll-headcount": 40 }), specs: specs([{ svc: "payroll-processing", unit: "Employee", n: 40 }]) }); expect(fa.status).toBe(201);
    const wrong = await bid(orgs.alpha, { choice: choice("finance-accounting", ["bookkeeping"], { "f-fa-accounting-service-type": "Now and then" }), specs: [] }); expect(wrong.status).toBe(400); expect(wrong.body.message).toContain("Accounting service type");
    const missing = await bid(orgs.alpha, { choice: choice("digital-marketing", ["seo"]), specs: [] }); expect(missing.status).toBe(400); expect(missing.body.message).toContain("Campaign objective");
  });
  it("5. writes a bid with each of the seven products and with all of them", async () => {
    for (const p of [...PRODUCTS.map((x) => [x]), PRODUCTS]) { const r = await bid(orgs.alpha, { choice: choice("saas-products", ["implementation", "training-onboarding"], { "f-saas-number-of-users-or-licences": 25 }, p), specs: specs(p.map((prd) => ({ svc: "implementation", prd, unit: "Project", n: 1 }))) }); expect(r.status).toBe(201); expect(r.body.productKeys).toEqual(p); }
    const r = await bid(orgs.alpha, { choice: choice("saas-products", ["implementation"], { "f-saas-number-of-users-or-licences": 2 }, ["talk2tax"]) }); expect(r.status).toBe(400); // switched off in the catalogue
  }, 60_000);
  it("6. changes services and fields later, and takes the rows of a removed service out", async () => {
    const r = await bid(orgs.alpha, { choice: choice("digital-marketing", ["seo|seo--content-planning", "ppc"], { "f-dm-campaign-objective": "Online sales" }), specs: specs([{ svc: "seo", unit: "Month", n: 6 }, { svc: "ppc", unit: "Month", n: 3 }]) }); expect(r.body.countries[0].values.subs).toEqual(["Content planning"]);
    const c = await orgs.alpha.s.patch(`/bids/${r.body.id}`).send({ choice: choice("digital-marketing", ["ppc", "email-marketing"], { "f-dm-campaign-objective": "Online sales" }) }); expect(c.status).toBe(200); expect(c.body.serviceKeys).toEqual(["ppc", "email-marketing"]); expect(JSON.stringify(c.body.countries)).not.toContain("seo");
    const put = await orgs.alpha.s.put(`/bids/${r.body.id}/countries`).send({ countries: specs([{ svc: "seo", unit: "Month", n: 1 }]) }); expect(put.status).toBe(400);
    expect((await orgs.alpha.s.patch(`/bids/${r.body.id}`).send({ choice: choice("finance-accounting", ["bookkeeping"], { "f-fa-accounting-service-type": "Monthly" }) })).status).toBe(400);
  });
});

describe("Adding to the catalogue", () => {
  it("7. shows a new industry only where the Console shares it", async () => {
    const r = await owner.post("/console/catalogue").send({ kind: "INDUSTRY", name: "Marine Services", description: "Ports and ships", data: { icon: "truck", accent: "#0369A1" }, share: { mode: "clients", clients: [orgs.alpha.id] } }); expect(r.body).toMatchObject({ key: "marine-services", sharedWith: 1 });
    expect((await mine(orgs.alpha.s)).some((e) => e.key === "marine-services")).toBe(true); expect((await mine(orgs.beta.s)).some((e) => e.key === "marine-services")).toBe(false);
    expect((await owner.patch("/console/catalogue/entries/marine-services").send({ name: "Maritime Services" })).body.name).toBe("Maritime Services"); expect((await mine(orgs.alpha.s)).find((e) => e.key === "marine-services")?.name).toBe("Maritime Services");
    expect((await owner.post("/console/catalogue").send({ kind: "INDUSTRY", name: "maritime services" })).status).toBe(409);
    await owner.patch("/console/catalogue/entries/marine-services").send({ locked: true }); expect((await owner.patch("/console/catalogue/entries/marine-services").send({ name: "X Y" })).status).toBe(409); await owner.patch("/console/catalogue/entries/marine-services").send({ locked: false });
    expect((await owner.delete("/console/catalogue/entries/marine-services")).status).toBe(200); expect((await owner.delete("/console/catalogue/entries/market-research")).status).toBe(409);
  });
  it("8. saves a service a client adds, for that client only, until the Console takes it over", async () => {
    const r = await orgs.alpha.s.post("/catalogue").send({ kind: "SERVICE", name: "Podcast Production", industryKeys: ["digital-marketing"], subs: ["Editing", "Hosting", "editing"] }); expect(r.status).toBe(201); const key = r.body.key as string;
    const e = await mine(orgs.alpha.s); expect(e.find((x) => x.key === key)).toMatchObject({ own: true, name: "Podcast Production" }); expect(e.filter((x) => x.parentKey === key).map((x) => x.name)).toEqual(["Editing", "Hosting"]);
    expect((await orgs.alpha.s.post("/catalogue").send({ kind: "SERVICE", name: "podcast  production", industryKeys: ["digital-marketing"] })).body.message).toContain("already in the catalogue"); expect((await orgs.alpha.s.post("/catalogue/similar").send({ name: "SEO service" })).body[0]).toMatchObject({ key: "seo" });
    expect((await bid(orgs.alpha, { choice: choice("digital-marketing", [key], { "f-dm-campaign-objective": "Brand awareness" }), specs: specs([{ svc: key, unit: "Project", n: 2 }]) })).status).toBe(201);
    await console1(orgs.beta.id, { changes: [{ key: "digital-marketing", on: true, withServices: true }] }); expect((await mine(orgs.beta.s)).some((x) => x.key === key)).toBe(false);
    expect((await owner.post(`/console/catalogue/entries/${key}/publish`)).body.published).toBe(3); expect((await mine(orgs.alpha.s)).find((x) => x.key === key)?.own).toBe(false); expect((await mine(orgs.beta.s)).some((x) => x.key === key)).toBe(false);
    await owner.post(`/console/catalogue/entries/${key}/share`).send({ mode: "industry" }); expect((await mine(orgs.beta.s)).some((x) => x.key === key)).toBe(true);
    await console1(orgs.beta.id, { policy: { mayAddServices: false } }); expect((await orgs.beta.s.post("/catalogue").send({ kind: "SERVICE", name: "Radio Spots", industryKeys: ["digital-marketing"] })).status).toBe(403); expect((await orgs.beta.s.get("/catalogue")).body.canAdd).toBe(false);
    expect((await orgs.alpha.s.post("/catalogue").send({ kind: "INDUSTRY", name: "Mine" })).status).toBe(403);
  });
  it("9. asks for a new field of one service, with a dropdown that depends on another one", async () => {
    const f = await owner.post("/console/catalogue").send({ kind: "FIELD", name: "Store type", industryKeys: ["it-software-development"], serviceKeys: ["e-commerce-development"], data: { type: "select", options: [{ value: "New shop" }, { value: "Relaunch" }], required: true } }); expect(f.status).toBe(201);
    const d = await owner.post("/console/catalogue").send({ kind: "FIELD", name: "Old system", industryKeys: ["it-software-development"], serviceKeys: ["e-commerce-development"], data: { type: "dependent", dependsOn: f.body.key, options: [{ value: "None", when: ["New shop"] }, { value: "Own code", when: ["Relaunch"] }] } }); expect(d.status).toBe(201);
    const base = { "f-it-application-type": "Website" }; const make = (svc: string, fields: object) => bid(orgs.alpha, { choice: choice("it-software-development", [svc], { ...base, ...fields }), specs: specs([{ svc, unit: "Project", n: 1 }]) });
    expect((await make("website-development", {})).status).toBe(201); expect((await make("e-commerce-development", {})).body.message).toContain("Store type"); expect((await make("e-commerce-development", { [f.body.key]: "New shop", [d.body.key]: "Own code" })).status).toBe(400);
    const ok = await make("e-commerce-development", { [f.body.key]: "Relaunch", [d.body.key]: "Own code" }); expect(ok.status).toBe(201); expect(ok.body.scope.fields.at(-1)).toMatchObject({ label: "Old system", value: "Own code" });
    // One client gets it as optional and without one of the options.
    await console1(orgs.alpha.id, { changes: [{ key: f.body.key, required: false, optionsOff: ["Relaunch"] }] }); const seen = (await mine(orgs.alpha.s)).find((x) => x.key === f.body.key)!; expect(seen.data.required).toBe(false); expect(seen.data.options!.map((o) => o.value)).toEqual(["New shop"]);
    expect((await make("e-commerce-development", {})).status).toBe(201); expect((await make("e-commerce-development", { [f.body.key]: "Relaunch" })).status).toBe(400); expect((await owner.delete(`/console/catalogue/entries/${f.body.key}`)).status).toBe(409);
    expect((await owner.post("/console/catalogue").send({ kind: "FIELD", name: "Empty list", industryKeys: ["bpo"], data: { type: "select" } })).status).toBe(400);
  });
});

describe("Rate cards", () => {
  it("10. finds the right card of several, with volume prices, sub-services and the card of one product", async () => {
    const a = orgs.alpha; expect((await card(a.s, "SEO prices", "cat:seo", [{ unit: "Month", rate: "1000", maxQty: 5 }, { unit: "Month", rate: "800", minQty: 6 }, { unit: "Month", rate: "150", methodology: "Content planning" }, { unit: "Month", rate: "50", methodology: "On-page and technical SEO" }, { country: "FR", unit: "Month", rate: "900" }])).status).toBe(201);
    await card(a.s, "Bookkeeping prices", "cat:bookkeeping", [{ unit: "Hour", rate: "30" }]); await card(a.s, "Setup", "cat:implementation", [{ unit: "Project", rate: "400" }]); await card(a.s, "Setup SampTrek", "cat:implementation@samptrek", [{ unit: "Project", rate: "700" }]);
    const price = async (industry: string, rows: Parameters<typeof specs>[0], fields: object, products: string[] = [], services?: string[], countries?: string[]) => { const r = await bid(a, { choice: choice(industry, services ?? [...new Set(rows.map((x) => x.svc))], fields as Record<string, unknown>, products), specs: specs(rows, countries) }); expect(r.status).toBe(201); return r.body.pricingInput?.lines as { value: string; rateSource: string; label: string; quantity: string }[] | undefined; };
    const seo = await price("digital-marketing", [{ svc: "seo", unit: "Month", n: 6 }], { "f-dm-campaign-objective": "Online sales" }, [], undefined, ["DE", "FR"]); expect(seo!.map((l) => [l.label, l.value, l.quantity])).toEqual([["Germany: SEO", "800.00", "6"], ["France: SEO", "900.00", "6"]]); expect(seo![0].rateSource).toContain("SEO prices v1");
    expect((await price("digital-marketing", [{ svc: "seo", unit: "Month", n: 2 }], { "f-dm-campaign-objective": "Online sales" }, [], ["seo|seo--content-planning|seo--on-page-and-technical-seo"]))![0].value).toBe("200.00");
    const saas = await price("saas-products", [{ svc: "implementation", prd: "samptrek", unit: "Project", n: 1 }, { svc: "implementation", prd: "sampcode", unit: "Project", n: 1 }], { "f-saas-number-of-users-or-licences": 5 }, ["samptrek", "sampcode"]); expect(saas!.map((l) => l.value)).toEqual(["700.00", "400.00"]);
  });
  it("11. says that there is no price, and never takes one of another unit or service", async () => {
    const ask = async (rows: object[]) => (await orgs.alpha.s.post("/bid-form/rates").send({ clientId: orgs.alpha.client, currency: "USD", rows })).body as { rate: { rate: string } | null; problem: string | null }[];
    const [a, b, c] = await ask([{ service: "cat:bookkeeping", unit: "Month", country: "DE", qty: 1, general: false }, { service: "cat:payroll-processing", unit: "Month", country: "DE", qty: 1, general: false }, { service: "cat:bookkeeping", unit: "hours", country: "DE", qty: 1, general: false }]);
    expect(a).toMatchObject({ rate: null, problem: "missing:unit" }); expect(b).toMatchObject({ rate: null, problem: "no_card" }); expect(c.rate?.rate).toBe("30.00");
    const none = await bid(orgs.alpha, { choice: choice("finance-accounting", ["payroll-processing"], { "f-fa-accounting-service-type": "Monthly" }), specs: specs([{ svc: "payroll-processing", unit: "Month", n: 2 }]) }); expect(none.body.pricingInput).toBeNull();
    const own = await bid(orgs.alpha, { choice: choice("finance-accounting", ["payroll-processing"], { "f-fa-accounting-service-type": "Monthly" }), specs: specs([{ svc: "payroll-processing", unit: "Month", n: 2 }]), prices: { DE: "250" } }); expect(own.body.pricingInput.lines[0]).toMatchObject({ value: "250", ownPrice: "250" }); expect(own.body.pricingInput.lines[0].rateSource).toContain("entered on the bid");
    expect((await card(orgs.alpha.s, "No unit", "cat:bookkeeping", [{ rate: "10" }])).status).toBe(400); expect((await card(orgs.beta.s, "Not mine", "cat:bookkeeping", [{ unit: "Hour", rate: "10" }])).status).toBe(400);
  });
  it("reads a price list with its units, and refuses a row without one", async () => {
    const csv = Buffer.from("Country,Sub-service,Unit,Quantity from,Quantity to,Price per unit,Note\nDE,,Month,1,5,1200,\n,Content planning,per Month,,,300,all\nFR,,,,,100,\n").toString("base64"); const r = await orgs.alpha.s.post("/rate-cards/service/read").send({ kind: "CLIENT", service: "cat:seo", name: "seo.csv", dataBase64: csv });
    expect(r.body.lines).toMatchObject([{ country: "DE", unit: "Month", minQty: 1, maxQty: 5, rate: "1200" }, { methodology: "Content planning", unit: "Month", rate: "300" }]); expect(r.body.errors[0].message).toContain("Unit"); expect((await orgs.alpha.s.get("/rate-cards/template.xlsx?service=cat:seo&name=SEO")).status).toBe(200);
  });
  it("reads a file with headings of its own once a person says which column is which", async () => {
    const dataBase64 = Buffer.from("Nation,Per,Fee we charge\nDE,Month,1200\nFR,Month,900\n").toString("base64"); const body = { kind: "CLIENT", service: "cat:seo", name: "own.csv", dataBase64 }; const first = await orgs.alpha.s.post("/rate-cards/service/read").send(body);
    expect(Object.keys(first.body.columns)).toEqual(["Nation", "Per", "Fee we charge"]);
    const r = await orgs.alpha.s.post("/rate-cards/service/read").send({ ...body, columns: { Nation: "country", Per: "unit", "Fee we charge": "rate" } }); expect(r.body.errors).toEqual([]); expect(r.body.lines).toMatchObject([{ country: "DE", unit: "Month", rate: "1200" }, { country: "FR", unit: "Month", rate: "900" }]);
  });
});

describe("The Console decides", () => {
  it("12, 14, 15, 17. takes an industry away from every open session at once, and nobody at the client can get it back", async () => {
    const b = orgs.beta; const make = () => bid(b, { choice: choice("digital-marketing", ["seo"], { "f-dm-campaign-objective": "App installs" }), specs: specs([{ svc: "seo", unit: "Month", n: 1 }]) }); const old = await make(); expect(old.status).toBe(201);
    await console1(b.id, { changes: [{ key: "digital-marketing", on: false }] }); // the session of the Super Admin stays open
    const text = JSON.stringify([(await b.s.get("/catalogue")).body, (await b.s.get("/catalogue/manage")).body]); expect(text).not.toMatch(/digital-marketing|"seo"|LinkedIn/);
    expect((await make()).status).toBe(400); expect((await b.s.patch("/catalogue/digital-marketing").send({ on: true })).status).toBe(404); expect((await b.s.patch("/catalogue/seo").send({ on: true })).status).toBe(404); expect((await b.s.post("/catalogue/similar").send({ name: "SEO" })).body).toEqual([]);
    expect((await b.s.post("/bid-form/rates").send({ currency: "USD", rows: [{ service: "cat:seo", unit: "Month", country: "DE", qty: 1 }] })).status).toBe(400);
    for (const [m, p] of [["get", "/console/catalogue"], ["put", `/console/catalogue/clients/${b.id}`], ["post", `/console/catalogue/clients/${b.id}/all`]] as const) expect((await b.s[m](p).send({ on: true })).status).toBe(403);
    // 16. The old bid opens, prints its names and can be finished; a service that was never on it cannot be added.
    const again = await b.s.get(`/bids/${old.body.id}`); expect(again.body.scope).toEqual(old.body.scope); expect(again.body.countries[0].values.methodology).toBe("SEO");
    expect((await b.s.put(`/bids/${old.body.id}/countries`).send({ countries: specs([{ svc: "seo", unit: "Month", n: 9 }]) })).status).toBe(200); expect((await b.s.patch(`/bids/${old.body.id}`).send({ choice: choice("digital-marketing", ["seo", "ppc"], { "f-dm-campaign-objective": "App installs" }) })).status).toBe(400);
    await console1(b.id, { changes: [{ key: "digital-marketing", on: true }] }); expect((await make()).status).toBe(201); // restored exactly as it was
    expect(JSON.stringify((await b.s.get("/org/audit?pageSize=200")).body)).not.toContain("platform.catalogue");
  });
  it("lets a Super Admin switch off what was shared, and on again, but not what the Console locked", async () => {
    const b = orgs.beta; await b.s.patch("/catalogue/ppc").send({ on: false }); expect((await mine(b.s)).some((e) => e.key === "ppc")).toBe(false); expect(((await b.s.get("/catalogue/manage")).body.entries as Entry[]).find((e) => e.key === "ppc")?.clientOff).toBe(true);
    await owner.patch("/console/catalogue/entries/ppc").send({ locked: true }); expect((await mine(b.s)).some((e) => e.key === "ppc")).toBe(true); expect((await b.s.patch("/catalogue/ppc").send({ on: false })).status).toBe(403); await owner.patch("/console/catalogue/entries/ppc").send({ locked: false }); await b.s.patch("/catalogue/ppc").send({ on: true });
    expect((await b.s.patch("/catalogue/ppc").send({ name: "Mine" })).status).toBe(403);
  });
  it("13. hides services while countries, states and cities stay", async () => {
    const b = orgs.beta; await console1(b.id, { changes: [{ key: "market-research", on: true }, { key: "digital-marketing", on: false }, { key: "cati", on: false }] }); const lists = (await b.s.get("/master")).body.lists as { key: string; total: number; items: { value: string }[] }[];
    expect(lists.find((l) => l.key === "countries")!.total).toBeGreaterThan(190); expect((await b.s.get("/master/cities/items?q=berlin")).body.total).toBeGreaterThan(0); expect(lists.find((l) => l.key === "methodologies")!.items.some((i) => i.value.includes("CATI"))).toBe(false); expect(lists.find((l) => l.key === "methodologies")!.items.some((i) => i.value.includes("CAWI"))).toBe(true);
    const cati = [{ country: "DE", values: { methodology: "Telephone survey (CATI)", sampleSize: 10 } }]; expect((await bid(b, { category: "quantitative", choice: choice("market-research", ["online-survey-programming-cawi"]), specs: cati })).status).toBe(400); expect((await bid(b, { category: "quantitative", specs: cati })).status).toBe(400);
    expect((await b.s.post("/master/methodologies").send({ value: "Telephone survey (CATI)" })).status).toBe(403); await console1(b.id, { changes: [{ key: "cati", on: true }] }); expect((await bid(b, { category: "quantitative", specs: cati })).status).toBe(201);
  });
  it("hides and locks common lists, and adds, renames and takes away entries for everybody", async () => {
    const b = orgs.beta, a = orgs.alpha; const list = async (s: Agent, k: string) => ((await s.get("/master")).body.lists as { key: string; locked?: boolean; items: { value: string; active: boolean }[] }[]).find((l) => l.key === k);
    await console1(b.id, { policy: { hiddenLists: ["incentives"], lockedLists: ["audiences"], hiddenValues: { languages: ["german"] } } }); expect(await list(b.s, "incentives")).toBeUndefined(); expect((await b.s.post("/master/incentives").send({ value: "Gift" })).status).toBe(404); expect((await b.s.post("/master/audiences").send({ value: "Pilots" })).status).toBe(403);
    expect((await list(b.s, "languages"))!.items.some((i) => i.value === "German")).toBe(false); expect((await b.s.post("/master/languages").send({ value: "German" })).status).toBe(403); expect((await list(a.s, "languages"))!.items.some((i) => i.value === "German")).toBe(true); expect((await console1(b.id, { policy: { hiddenLists: ["currencies"] } })).status).toBe(400);
    expect((await owner.post("/console/catalogue/lists/units").send({ value: "Kilometre" })).status).toBe(201); expect((await list(a.s, "units"))!.items.some((i) => i.value === "Kilometre")).toBe(true);
    await owner.patch("/console/catalogue/lists/units").send({ key: "kilometre", value: "Mile" }); const u = (await list(a.s, "units"))!.items.map((i) => i.value); expect(u).toContain("Mile"); expect(u).not.toContain("Kilometre");
    await owner.patch("/console/catalogue/lists/units").send({ key: "mile", active: false }); expect((await list(a.s, "units"))!.items.some((i) => i.value === "Mile")).toBe(false); expect((await a.s.post("/master/units").send({ value: "Mile" })).status).toBe(403);
    const c = await org("Gamma"); expect((await list(c.s, "units"))!.items.some((i) => i.value === "Mile")).toBe(false); expect((await owner.post("/console/catalogue/lists/cities").send({ value: "Testville", country: "DE" })).status).toBe(201); expect((await c.s.get("/master/cities/items?q=testville")).body.total).toBe(1);
  }, 60_000);
  it("starts new clients with what the Console chose, and keeps the history of an entry", async () => {
    expect((await owner.put("/console/catalogue/defaults").send({ industries: ["market-research", "bpo"], products: [] })).status).toBe(200); const d = await org("Delta"); expect((await mine(d.s)).filter((e) => e.kind === "INDUSTRY").map((e) => e.key)).toEqual(["market-research", "bpo"]);
    await owner.patch("/console/catalogue/entries/bpo").send({ description: "Processes" }); const i = (await owner.get("/console/catalogue/entries/bpo/info")).body; expect(i.history[0]).toMatchObject({ action: "platform.catalogue_changed", actorName: "Console Owner" }); expect(i.clients.map((c: { name: string }) => c.name)).toContain("Delta");
    expect((await owner.post("/console/catalogue/order").send({ keys: ["digital-marketing", "market-research"] })).status).toBe(201); expect((await mine(orgs.alpha.s)).filter((e) => e.kind === "INDUSTRY")[0].key).toBe("digital-marketing");
  });
  it("lets a Member choose but not add, and shows every catalogue address to nobody who is signed out", async () => {
    const a = orgs.alpha; const m = await a.s.post("/org/users").send({ name: "Mia Member", email: "mia@alpha.example", role: "MEMBER" }); expect(m.status).toBeLessThan(300); const s = await signIn(app, "mia@alpha.example", null, false, PW);
    expect((await s.get("/catalogue")).body).toMatchObject({ canManage: false }); expect((await s.get("/catalogue/manage")).status).toBe(403); expect((await s.patch("/catalogue/seo").send({ on: false })).status).toBe(403); expect((await agent(app).get("/catalogue")).status).toBe(401);
  });
});

it("20. covers the website: every service of the reference file is a service or another name of one", () => {
  const asset = JSON.parse(readFileSync(join(__dirname, "../assets/catalogue/catalogue.json"), "utf8")) as { entries: { kind: string; name: string; data?: { aka?: string } }[] }; const names = new Set(asset.entries.flatMap((e) => [e.name, ...(e.data?.aka ?? "").split("; ")]));
  for (const n of ["Research Consultancy", "Research Design Cycle", "Online Data Collection", "Offline Data Collection", "Consumer Panel", "Business Panel", "Healthcare Panel", "Data Processing & Analytics", "Reporting & Insights", "SEO Services", "Google Ads / PPC", "B2B Digital Marketing", "Landing Page & CRO", "Digital Marketing Audit", "E-commerce Development", "Cloud & DevOps Services", "AI & Automation Solutions", "Data Analytics & Dashboard Development", "TDS Services", "Virtual CFO Services", "Due Diligence & Financial Analysis", "Accounting & Finance Consulting"]) expect(names.has(n), n).toBe(true);
});
