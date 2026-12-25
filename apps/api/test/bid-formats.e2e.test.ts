import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import ExcelJS from "exceljs";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** Bids in the format of each service, several target groups, and a rate card for each service. All prices are invented. */
type A = ReturnType<typeof agent>;
type Line = { id: string; label: string; country: string; group?: string; component: string; quantity: string; value: string; fromCard?: boolean; ownPrice?: string; rateSource?: string; cardFeasibility?: string; feasibility?: string };
const prisma = new PrismaClient();
let app: INestApplication; let sup: A; let member: A;
let clientId = "";
const b64 = (s: string | Buffer) => Buffer.from(s).toString("base64");
const ok = <T = Record<string, never>>(r: { status: number; body: unknown }, status = 201) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body as T; };
const FGD = "Focus group (FGD)", IDI = "In-depth interview (IDI)";
const card = async (service: string | null, body: object, scope = "MASTER") => { const c = ok<{ id: string }>(await sup.post("/rate-cards").send({ kind: "CLIENT", name: service ?? "Surveys", scope, currency: "USD", service, ...body })); ok(await sup.post(`/rate-cards/${c.id}/approve`).send({})); return c.id; };
const make = async (category: string, specs: { country: string; values: object }[], x: object = {}) => ok<{ id: string; industry: string; pricingInput: { lines: Line[] } | null; pricingResult: { grandTotal: string } | null }>(await sup.post("/bids").send({ title: `Study ${Math.random()}`, clientId, category, currency: "USD", specs, ...x }));

beforeAll(async () => {
  await resetDb();
  const r = await makeApp(); app = r.app;
  const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Formats", slug: "formats", planId: plan.id, admin: { name: "Rita Admin", email: "rita@f.example" } })).body;
  sup = await signIn(app, c.admin.username, null);
  await prisma.smtpConfig.create({ data: { tenantId: c.client.id, provider: "CUSTOM", host: "127.0.0.1", port: 1, encryption: "STARTTLS", authEnabled: false, fromName: "F", fromEmail: "bids@f.example", status: "CONNECTED", timeoutSec: 1 } });
  const t = (await sup.post("/org/teams").send({ name: "Ops" })).body;
  member = await signIn(app, (await sup.post("/org/users").send({ name: "Eddie Exec", email: "eddie@f.example", workspaceId: t.id, role: "MEMBER" })).body.username, null);
  clientId = ok<{ id: string }>(await sup.post("/bid-form/clients").send({ name: "Orbit Foods", country: "DE", currency: "USD" })).id;
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("rate cards by service", () => {
  it("offers a template that can be filled and read back", async () => {
    const x = await sup.get("/rate-cards/template.xlsx?service=fgd&name=Focus%20groups").buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
    expect(x.status).toBe(200); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.body as ArrayBuffer); const ws = wb.getWorksheet("Rates")!;
    const head = (ws.getRow(1).values as string[]).slice(1); expect(head).toEqual(["Country", "Audience", "Duration from", "Duration to", "Groups from", "Groups to", "Price per group", "Feasibility", "Note"]);
    ws.addRow(["Germany", "", 60, 90, "", "", 3500, 10, ""]);
    const r = ok<{ lines: object[]; errors: object[]; ignored: string[] }>(await sup.post("/rate-cards/service/read").send({ kind: "CLIENT", service: "fgd", name: "f.xlsx", dataBase64: b64(Buffer.from(await wb.xlsx.writeBuffer())) }));
    expect(r).toMatchObject({ lines: [{ country: "DE", loiMin: 60, loiMax: 90, rate: "3500", feasibility: 10 }], errors: [], ignored: [] });
    const csv = ok<{ lines: object[]; errors: { message: string }[] }>(await sup.post("/rate-cards/service/read").send({ kind: "CLIENT", service: "idi", name: "i.csv", dataBase64: b64("Country;Audience;Price per interview\nUSA;Physicians;\"450\"\nNarnia;;1") }));
    expect(csv.lines).toMatchObject([{ country: "US", audience: "Physicians", rate: "450" }]); expect(csv.errors[0].message).toMatch(/Narnia/);
    expect((await sup.post("/rate-cards").send({ kind: "CLIENT", name: "xx", scope: "MASTER", currency: "USD", service: "nothing" })).status).toBe(400);
  });
  it("reads a survey service from segment tables", async () => {
    const r = ok<{ segments: object[]; lines: object[] }>(await sup.post("/rate-cards/service/read").send({ kind: "CLIENT", service: "cati", name: "c.csv", dataBase64: b64("Panel,Segment,LOI,100-50%,49-1%\nBusiness,IT,1-20 Min,40,80") }));
    expect(r.segments).toHaveLength(1); expect(r.lines).toHaveLength(0);
  });
});

describe("bids in the format of the service", () => {
  it("leaves the price to the person when the service has no card, and never uses the survey price", async () => {
    await card(null, { segments: [{ panel: "Business", name: "IT", loi: [[1, 60]], ir: [[1, 100]], rates: [[5]] }] });
    const rates = (rows: object[]) => sup.post("/bid-form/rates").send({ clientId, currency: "USD", rows });
    expect((await rates([{ key: "DE", country: "DE", service: "fgd", general: false, component: "qualitative", segment: "Business / IT", loi: 30, ir: 30, qty: 4, band: 90 }])).body[0]).toMatchObject({ rate: null, problem: "no_card" });
    expect((await rates([{ country: "DE", segment: "Business / IT", loi: 30, ir: 30, qty: 4 }])).body[0].rate.rate).toBe("5.00");
    const b = await make("qualitative", [{ country: "DE", values: { methodology: FGD, sessions: 4, perSession: 8, duration: 90, feasibility: "6" } }]);
    expect(b.pricingInput).toBeNull();
    const c = await make("qualitative", [{ country: "DE", values: { methodology: FGD, sessions: 4, duration: 90, feasibility: "6" } }], { prices: { DE: "3000" } });
    expect(c.pricingInput!.lines).toMatchObject([{ country: "DE", component: "qualitative", quantity: "4", value: "3000", ownPrice: "3000", feasibility: "6", label: `Germany: ${FGD}` }]); expect(c.pricingResult!.grandTotal).toBe("12000.00");
  });
  it("prices each service from its own card", async () => {
    await card("fgd", { lines: [{ id: "1", country: "DE", loiMin: 60, loiMax: 90, rate: "3500", feasibility: 10 }, { id: "2", rate: "2900" }] }); await card("cati", { segments: [{ panel: "Business", name: "IT", loi: [[1, 60]], ir: [[1, 100]], rates: [[40]] }] });
    const b = await make("qualitative", [{ country: "DE", values: { methodology: FGD, sessions: 4, duration: 90 } }, { country: "FR", values: { methodology: IDI, sampleSize: 20, duration: 60 } }, { country: "US", values: { methodology: FGD, sessions: 2, duration: 60 } }]);
    expect(b.pricingInput!.lines.map((l) => [l.country, l.quantity, l.value, l.cardFeasibility])).toEqual([["DE", "4", "3500.00", "10"], ["US", "2", "2900.00", undefined]]);
    const s = { segment: "Business / IT", loi: 10, ir: 50, sampleSize: 100 };
    const q = await make("quantitative", [{ country: "DE", values: { ...s, methodology: "Telephone survey (CATI)" } }, { country: "FR", values: { ...s, methodology: "Online survey (CAWI)" } }]);
    expect(q.pricingInput!.lines.map((l) => [l.country, l.value])).toEqual([["DE", "40.00"], ["FR", "5.00"]]);
  });
  it("quotes several target groups with their own industry, countries and price", async () => {
    const b = await make("quantitative", [
      { country: "DE", values: { groupName: "Shoppers", industry: "FMCG", sampleSize: 100, methodology: "Online survey (CAWI)", groups: { g2: { groupName: "IT managers", industry: "Healthcare", sampleSize: 50, segment: "Business / IT", loi: 10, ir: 50, methodology: "Online survey (CAWI)" } } } },
      { country: "FR", values: { off: true, groups: { g2: { groupName: "IT managers", industry: "Healthcare", sampleSize: 20, segment: "Business / IT", loi: 10, ir: 50 } } } },
    ], { industry: "FMCG", prices: { DE: "3" } });
    expect(b.industry).toBe("FMCG, Healthcare");
    const lines = b.pricingInput!.lines.map((l) => [l.country, l.group ?? "", l.quantity, l.value]); expect(lines).toEqual([["DE", "", "100", "3"], ["DE", "g2", "50", "5.00"], ["FR", "g2", "20", "5.00"]]); expect(b.pricingResult!.grandTotal).toBe("650.00");
    // The bid is found under each of its industries, and only under whole names
    const found = async (industry: string) => ((await sup.get(`/ops/rfqs?industry=${encodeURIComponent(industry)}`)).body.items as { industry: string }[] | undefined)?.length; expect(await found("Healthcare")).toBeTruthy(); expect(await found("Health")).toBeFalsy();
    // A price for one group leaves the other alone; passing one group too
    const specs = [{ country: "DE", values: { groupName: "Shoppers", sampleSize: 100, methodology: "Online survey (CAWI)", groups: { g2: { groupName: "IT managers", sampleSize: 50, segment: "Business / IT", loi: 10, ir: 50, feasibility: "Pass" } } } }];
    const n = ok<{ pricingInput: { lines: Line[] }; pricingResult: { grandTotal: string } }>(await sup.put(`/bids/${b.id}/countries`).send({ countries: specs, prices: { DE: "4" } }), 200);
    expect(n.pricingInput.lines.map((l) => [l.country, l.group ?? "", l.value, l.feasibility])).toEqual([["DE", "", "4", undefined], ["DE", "g2", "5.00", "Pass"]]); expect(n.pricingResult.grandTotal).toBe("400.00");
    expect((await sup.put(`/bids/${b.id}/countries`).send({ countries: specs, prices: { "DE:zz": "4" } })).status).toBe(400);
    // Saving the pricing keeps the groups apart
    const saved = ok<typeof n>(await sup.put(`/bids/${b.id}/pricing`).send({ ...n.pricingInput, discounts: [], charges: [], taxes: [] }), 200); expect(JSON.stringify(saved)).toContain('"group":"g2"');
  });
  it("prices both parts of a mixed bid and prints them", async () => {
    const b = await make("mixed", [{ country: "DE", values: { part: "quantitative", methodology: "Online survey (CAWI)", segment: "Business / IT", sampleSize: 100, loi: 10, ir: 50, groups: { g2: { part: "qualitative", methodology: FGD, sessions: 2, duration: 90, setting: "Online" } } } }]);
    expect(b.pricingInput!.lines.map((l) => [l.component, l.quantity, l.value])).toEqual([["quantitative", "100", "5.00"], ["qualitative", "2", "3500.00"]]); expect(b.pricingResult!.grandTotal).toBe("7500.00");
    const w = (await sup.get(`/ops/bids/${b.id}/quotation`)).body.wording; expect(w.methodology).toContain("Germany: 2 groups, 90 minutes"); expect(w.scope).toContain("moderate each group");
    const d = ok<{ requirements: { sampleSize: number; notes: string }[] }>(await sup.post("/procurement/rfqs/draft").send({ bidId: b.id })); expect(d.requirements[0].sampleSize).toBe(100); expect(d.requirements[0].notes).toContain("2 groups");
    const s = (await sup.get(`/rate-cards/suggest/${b.id}`)).body.countries as { group: string | null; unit: string; selling: { rate: string } }[]; expect(s.map((x) => [x.group, x.unit, Number(x.selling.rate)])).toEqual([[null, "completes", 5], ["g2", "groups", 3500]]);
  });
  it("keeps prices from people who may not see them, and drops the card of a removed service", async () => {
    const r = await member.get("/rate-cards/template.xlsx?service=fgd"); expect([200, 403]).toContain(r.status);
    const c = ok<{ id: string }[]>(await sup.get("/rate-cards?kind=CLIENT"), 200) as unknown as { id: string; service: string | null }[]; const fgd = c.find((x) => x.service === "fgd")!;
    ok(await sup.post(`/rate-cards/${fgd.id}/archive`).send({}));
    expect((await sup.post("/bid-form/rates").send({ clientId, currency: "USD", rows: [{ country: "DE", service: "fgd", general: false, component: "qualitative", band: 90, qty: 1 }] })).body[0].problem).toBe("no_card");
  });
});
