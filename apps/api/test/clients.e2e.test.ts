import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import ExcelJS from "exceljs";
import { agent, importFile, makeApp, resetDb, signIn, setupConsole } from "./helpers";
import { IntegrationsService } from "../src/integrations/integrations.service";

/** One client list that is filled by SampForce, by files, by the client form and by hand. */
type A = ReturnType<typeof agent>;
type Client = { id: string; name: string; sources: string[]; contacts: number; type: string };
const prisma = new PrismaClient();
let app: INestApplication, sup: A, member: A, other: A, tenantId = "", mock: Server, url = "";
let sf: { clients: object[]; profiles: object[]; rfqs: object[]; sandbox: boolean; hits: string[] };
const ok = <T = never>(r: { status: number; body: unknown }, status = 200) => { expect(r.status, JSON.stringify(r.body).slice(0, 600)).toBe(status); return r.body as T; };
const b64 = (s: string | Buffer) => Buffer.from(s as string).toString("base64");
const csv = (rows: string[][]) => b64(rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n"));
const list = async (q = "") => ok<{ total: number; items: Client[] }>(await sup.get(`/clients?pageSize=100${q}`));
const byName = (name: string) => prisma.company.findFirstOrThrow({ where: { tenantId, name }, include: { contacts: true } });
const sync = async (body = {}) => ok<Record<string, number>>(await sup.post("/integrations/sampforce/sync").send(body), 201);
type Import = { summary: Record<string, number> | null; results: { row: number; state: string; notes: string[]; match?: { name: string; reason: string }; sameAsRow?: number }[]; mapping: Record<string, number>; importId: string | null };
const imp = async (dataBase64: string, o: object = {}, name = "list.csv") => ok<Import>(await sup.post("/imports/clients/check").send({ name, dataBase64, ...o }));
const save = async (dataBase64: string, o: object = {}, name = "list.csv") => importFile(sup, "clients", { name, dataBase64, ...o });

beforeAll(async () => {
  await resetDb();
  process.env.INTEGRATIONS_ALLOW_PRIVATE = "true"; process.env.INTEGRATIONS_ALLOW_HTTP = "true";
  sf = { clients: [], profiles: [], rfqs: [], sandbox: true, hits: [] };
  mock = createServer((req, res) => {
    sf.hits.push(req.url ?? ""); res.setHeader("Content-Type", "application/json");
    const p = (req.url ?? "").replace("/api/v1/sampbidx/", "").split("?")[0];
    if (p === "health") return res.end(JSON.stringify({ status: "ok", service: "SampForce", organisation: { id: "o1", name: "Demo CRM" }, sandbox: sf.sandbox }));
    res.end(JSON.stringify({ data: p === "clients" ? sf.clients : p === "company-profiles" ? sf.profiles : sf.rfqs, next_cursor: null, has_more: false }));
  });
  await new Promise<void>((r) => mock.listen(0, "127.0.0.1", () => r())); url = `http://127.0.0.1:${(mock.address() as AddressInfo).port}`;
  const r = await makeApp(); app = r.app;
  const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const mk = async (slug: string) => { const c = (await owner.post("/console/clients").send({ name: slug, slug, planId: plan.id, admin: { name: "Rita Admin", email: `rita@${slug}.example` } })).body; return { id: c.client.id as string, a: await signIn(app, c.admin.username, null) }; };
  const one = await mk("one"); tenantId = one.id; sup = one.a; other = (await mk("two")).a;
  const t = (await sup.post("/org/teams").send({ name: "Ops" })).body;
  member = await signIn(app, (await sup.post("/org/users").send({ name: "Eddie", email: "eddie@one.example", workspaceId: t.id, role: "MEMBER" })).body.username, null);
}, 60_000);
afterAll(async () => { await app.close(); mock.close(); await prisma.$disconnect(); });

describe("SampForce", () => {
  it("is not connected before a real test has passed", async () => {
    expect(ok<{ sampforce: { status: string } }>(await sup.get("/clients/overview")).sampforce.status).toBe("NOT_CONNECTED");
    ok(await sup.put("/integrations/sampforce").send({ baseUrl: url, authType: "BEARER", credentials: { token: "sbxk_1" } }));
    expect(ok<{ sampforce: { status: string } }>(await sup.get("/clients/overview")).sampforce.status).not.toBe("CONNECTED");
    expect((await sup.post("/integrations/sampforce/sync").send({})).status).toBe(400);
    ok(await sup.post("/integrations/sampforce/test"), 201);
    expect(ok<{ sampforce: object }>(await sup.get("/clients/overview")).sampforce).toMatchObject({ status: "CONNECTED", sandbox: true, organisation: "Demo CRM" });
  });
  it("brings in clients with details and several contacts, labelled with their source", async () => {
    sf.clients = [{ id: "S1", name: "Helix Insights", website: "https://helix.example", industry: "Healthcare", country: "Germany", state: "Berlin", city: "Berlin", company_size: "51–200 Employees", code: "L-1", relationship: "WON", contacts: [{ name: "Ada", email: "ada@helix.example" }, { name: "Ben", email: "ben@helix.example", designation: "Buyer" }], contact_person: "Ada", email: "ada@helix.example", owner: { name: "Sales One", email: "s1@one.example" } }];
    expect(await sync()).toMatchObject({ created: 1, failed: 0 });
    const c = await byName("Helix Insights"); expect(c).toMatchObject({ sources: ["SAMPFORCE"], country: "DE", city: "Berlin", type: "CLIENT" }); expect(c.contacts.map((x) => x.name).sort()).toEqual(["Ada", "Ben"]); expect(c.contacts.filter((x) => x.isPrimary)).toHaveLength(1);
    expect((await list("&source=SAMPFORCE")).items.map((x) => x.name)).toEqual(["Helix Insights"]);
  });
  it("keeps every detail when only the id and name arrive with a request", async () => {
    sf.rfqs = [{ id: "R1", title: "Oncology study", client: { id: "S1", name: "Helix Insights" } }];
    await sync();
    expect(await byName("Helix Insights")).toMatchObject({ website: "https://helix.example", industry: "Healthcare", country: "DE" });
    expect((await prisma.rfq.findFirstOrThrow({ where: { tenantId, externalId: "R1" } })).clientId).toBe((await byName("Helix Insights")).id);
  });
  it("follows changes from SampForce, also right after a sync, and keeps what a person wrote", async () => {
    const id = (await byName("Helix Insights")).id;
    ok(await sup.patch(`/companies/${id}`).send({ city: "Potsdam" }));
    sf.clients = [{ ...sf.clients[0], industry: "Pharmaceuticals", city: "Hamburg", payment_terms: "Net 45", website: null }];
    expect(await sync()).toMatchObject({ created: 0, conflicts: 1 });
    expect(await byName("Helix Insights")).toMatchObject({ industry: "Pharmaceuticals", city: "Potsdam", paymentTerms: "Net 45", website: "https://helix.example" });
    const d = ok<{ fromSampforce: { owner: object; differences: object[] }; sensitiveEnc?: string }>(await sup.get(`/companies/${id}`));
    expect(d.fromSampforce).toMatchObject({ owner: { name: "Sales One" }, differences: [{ field: "city", value: "Hamburg" }] }); expect(d).not.toHaveProperty("sensitiveEnc"); expect(d).not.toHaveProperty("sourceData");
    expect(await sync()).toMatchObject({ conflicts: 0, unchanged: 2 }); // the client and the request
  });
  it("does not bring back a contact that was removed here", async () => {
    const c = await byName("Helix Insights"), ben = c.contacts.find((x) => x.name === "Ben")!;
    ok(await sup.patch(`/companies/${c.id}`).send({ contacts: c.contacts.filter((x) => x.id !== ben.id).map(({ tenantId: _t, companyId: _c, createdAt: _d, ...x }) => x), removedContactIds: [ben.id] }));
    sf.clients = [{ ...sf.clients[0], company_size: "201–500 Employees" }]; await sync();
    expect((await byName("Helix Insights")).contacts.map((x) => x.name)).toEqual(["Ada"]);
  });
  it("links a client that is there already instead of copying it, and turns a vendor into both", async () => {
    ok(await sup.post("/companies").send({ type: "VENDOR", name: "Orbit Panels Ltd", website: "orbit.example", currency: "EUR" }), 201);
    sf.clients = [{ id: "S2", name: "ORBIT PANELS", website: "https://www.orbit.example/about", country: "FR" }];
    expect(await sync()).toMatchObject({ created: 0, duplicates: 1 });
    expect(await byName("Orbit Panels Ltd")).toMatchObject({ type: "BOTH", externalId: "S2", country: "FR", currency: "EUR", website: "orbit.example", sources: ["MANUAL", "SAMPFORCE"] });
  });
  it("follows a merge and shows an archived SampForce client without archiving it here", async () => {
    sf.clients = [{ id: "S9", name: "Helix Insights", merged_ids: ["S1"], archived: true }]; await sync();
    expect(await byName("Helix Insights")).toMatchObject({ externalId: "S9", archivedAt: null });
    expect((await list("&q=helix")).items[0]).toMatchObject({ sampforceArchived: true });
  });
  it("reads each kind from its own starting point, and everything again after another key", async () => {
    sf.hits = []; await sync({ what: ["clients"] }); await sync({ what: ["rfqs"] });
    const since = (k: string) => new URL(sf.hits.find((h) => h.includes(`/${k}?`)) as string, url).searchParams.get("updated_since") as string;
    expect(since("rfqs") < since("clients") || since("rfqs") === since("clients")).toBe(true); expect(since("rfqs")).not.toContain("1970");
    sf.hits = []; await sync({ what: ["clients"] }); expect(+new Date(since("clients"))).toBeGreaterThan(Date.now() - 60_000);
    ok(await sup.put("/integrations/sampforce").send({ baseUrl: url, authType: "BEARER", credentials: { token: "sbxk_live" } }));
    ok(await sup.post("/integrations/sampforce/test"), 201);
    sf.hits = []; await sync(); expect(since("clients")).toContain("1970"); expect(since("rfqs")).toContain("1970");
  });
  it("makes one client when several updates arrive at the same moment", async () => {
    const svc = app.get(IntegrationsService);
    await Promise.all([1, 2, 3, 4, 5, 6].map((n) => svc.upsertCompany(tenantId, null, { id: `P${n % 3}`, name: "Parallel Co" }, false, null)));
    expect(await prisma.company.count({ where: { tenantId, name: "Parallel Co" } })).toBe(1);
  });
});

describe("File import", () => {
  const head = ["Client Name", "Web Site", "Country", "Contact Person", "Email", "Sector", "Curr"];
  const rows = [head,
    ["Nova Foods Pvt Ltd", "novafoods.example", "India", "Ira", "ira@nova.example", "market research", ""],
    ["NOVA FOODS", "", "", "Jay", "jay@nova.example", "", ""],
    ["Nova Foods", "", "", "Ira", "ira@nova.example", "", ""],
    ["", "x.example", "India", "", "", "", ""],
    ["Orbit Panels", "orbit.example", "", "Zed", "zed@orbit.example", "Panels", ""],
    ["Helix Insights", "another-helix.example", "US", "", "", "", ""],
    ["Kite Labs", "not a site", "Atlantis", "Kim", "kim-at-kite", "", ""]];
  it("matches columns and checks every row without saving anything", async () => {
    const before = await prisma.company.count(); const r = await imp(csv(rows));
    expect(r.mapping).toMatchObject({ name: 0, website: 1, country: 2, contactName: 3, contactEmail: 4, industry: 5 });
    expect(r.results.map((x) => x.state)).toEqual(["new", "person", "same", "error", "fill", "check", "new"]);
    expect(r.results[4]).toMatchObject({ row: 6, match: { name: "Orbit Panels Ltd", reason: "Same website" } }); expect(r.results[6].notes).toHaveLength(3); expect(r.results[1].sameAsRow).toBe(2);
    expect(r.summary).toMatchObject({ rows: 7, added: 2, updated: 1, failed: 1, check: 1, contacts: 4 }); expect(await prisma.company.count()).toBe(before);
  });
  it("saves what was shown, never overwrites, and a second run adds nothing", async () => {
    const r = await save(csv(rows)); expect(r).toMatchObject({ status: "DONE", added: 2, updated: 1, contacts: 4, failed: 1, progress: 7, by: "Rita Admin" });
    const n = await byName("Nova Foods Pvt Ltd"); expect(n).toMatchObject({ sources: ["IMPORT"], country: "IN", industry: "Market Research", currency: "USD" }); expect(n.contacts.map((c) => c.name).sort()).toEqual(["Ira", "Jay"]); expect(n.contacts.filter((c) => c.isPrimary)).toHaveLength(1);
    expect(await byName("Orbit Panels Ltd")).toMatchObject({ sources: ["MANUAL", "SAMPFORCE", "IMPORT"], country: "FR", industry: "Panels", currency: "EUR" });
    expect((await sup.post("/imports/clients/run").send({ name: "list.csv", dataBase64: csv(rows) })).status).toBe(409);
    const again = await save(csv(rows), { again: true }); expect(again).toMatchObject({ added: 0, updated: 0, contacts: 0 });
    const h = ok<{ items: { id: string; by: string; added: number }[] }>(await sup.get("/imports?kind=clients")).items; expect(h).toHaveLength(2); expect(h[1]).toMatchObject({ added: 2, by: "Rita Admin" });
    const rep = await sup.get(`/imports/runs/${h[1].id}/report?format=csv`); expect(rep.status).toBe(200); expect(rep.text.split("\r\n")[0]).toContain('"Client Name","Web Site","Country"'); expect(rep.text).toMatch(/"x\.example".*"5","Cannot be used","Company name is missing"/);
    // The next client made by hand continues the numbers
    expect(ok<{ code: string }>(await sup.post("/companies").send({ type: "CLIENT", name: "After Import" }), 201).code).toMatch(/^CL-\d{4}-\d{4}$/);
  });
  it("follows the decision of a person for a row", async () => {
    const two = [head, rows[6]]; expect((await imp(csv(two), { decisions: { 2: "skip" } })).summary).toMatchObject({ added: 0, skipped: 1 });
    expect(await save(csv(two), { decisions: { 2: "new" } })).toMatchObject({ added: 1 }); expect(await prisma.company.count({ where: { tenantId, name: "Helix Insights" } })).toBe(2);
    expect((await imp(csv([head, ["Nova Foods", "", "", "New Person", "np@nova.example", "", ""]]), { existing: "skip" })).summary).toMatchObject({ same: 1, contacts: 0 });
  });
  it("reads its own template, other separators, Windows letters and a heading below a title", async () => {
    const res = await sup.get("/imports/clients/template").buffer(true).parse((r, cb) => { const c: Buffer[] = []; r.on("data", (d: Buffer) => c.push(d)); r.on("end", () => cb(null, Buffer.concat(c))); });
    const t = await imp(b64(res.body as Buffer), {}, "SampBidX-client-import.xlsx"); expect(t.results[0]).toMatchObject({ state: "new", notes: [] }); expect(Object.keys(t.mapping)).toHaveLength(24);
    const semi = await save(Buffer.from('Kundenliste;;\nCompany;City;Notes\nMüller GmbH;Köln;"a;b, c"\n', "latin1").toString("base64")); expect(semi.added).toBe(1);
    expect(await byName("Müller GmbH")).toMatchObject({ city: "Köln", notes: "a;b, c" });
    const wb = new ExcelJS.Workbook(); wb.addWorksheet("Read me"); const ws = wb.addWorksheet("Data"); ws.addRow(["Clients 2026"]); ws.addRow([]); ws.addRow(["Company", "Website"]); ws.addRow(["Linked Ltd", { text: "linked.example", hyperlink: "https://linked.example" }]);
    const x = await imp(b64(Buffer.from(await wb.xlsx.writeBuffer())), {}, "a.xlsx"); expect(x.results).toMatchObject([{ row: 4, name: "Linked Ltd", state: "new" }]);
  });
  it("answers clearly when a file cannot be used", async () => {
    const bad = async (name: string, dataBase64: string, o = {}) => (await sup.post(`/imports/clients/${(o as { run?: boolean }).run ? "run" : "check"}`).send({ name, dataBase64, ...o })) as { status: number; body: { message: string } };
    expect((await bad("a.xls", b64("x"))).body.message).toContain(".xlsx"); expect((await bad("a.xlsx", b64("nonsense"))).status).toBe(400); expect((await bad("a.csv", b64("Company\n"))).status).toBe(400);
    const none = ok<Import>(await bad("a.csv", b64("Foo,Bar\n1,2\n")) as never); expect(none.summary).toBeNull(); expect((await bad("a.csv", b64("Foo,Bar\n1,2\n"), { run: true })).status).toBe(400);
    expect((await imp(b64("Foo,Bar\nAcme X,2\n"), { mapping: { name: 0 } })).summary?.added).toBe(1);
  });
  it("adds 5,000 clients in one go, all with their own number", async () => {
    const many = [["Company", "Email"], ...Array.from({ length: 5000 }, (_, i) => [`Bulk Company ${i}`, `p${i}@bulk${i}.example`])]; const t = Date.now();
    expect(await save(csv(many))).toMatchObject({ added: 5000, contacts: 5000 }); expect(Date.now() - t).toBeLessThan(20_000);
    expect((await list("&q=bulk company 4999")).items).toMatchObject([{ name: "Bulk Company 4999", contacts: 1 }]);
    expect((await sup.post("/imports/clients/check").send({ name: "a.csv", dataBase64: csv([...many, ["One more", ""]]) })).status).toBe(400);
  }, 60_000);
});

describe("Client form and by hand", () => {
  it("labels an approved form, and links it when the company is known", async () => {
    ok(await sup.put("/onboarding/forms/CLIENT").send({ enabled: true, mapping: {} })); const f = await prisma.onboardingForm.findFirstOrThrow({ where: { tenantId, kind: "CLIENT" } });
    const send = async (companyName: string, website: string) => { const r = ok<{ ref: string }>(await agent(app).post(`/public/onboarding/${f.token}`).send({ data: { companyName, companyType: "Other", industry: "Retail", website, registeredAddress: "1 Way", country: "IN", city: "Pune", contactName: "Lee", officialEmail: `lee@${companyName.replace(/\W/g, "")}.example`, mobile: "+91 98765 43210", currency: "INR", servicesRequired: "CATI" } }), 201); return prisma.onboardingSubmission.findFirstOrThrow({ where: { tenantId, ref: r.ref } }); };
    const a = await send("Fresh Form Co", "https://fresh.example"), b = await send("Nova Foods", "https://novafoods.example");
    expect(ok<{ form: { waiting: number; records: { ref: string }[] } }>(await sup.get("/clients/overview")).form).toMatchObject({ waiting: 2, open: true, canAdd: true });
    for (const s of [a, b]) { ok(await sup.patch(`/onboarding/clients/submissions/${s.id}`).send({ status: "APPROVED" })); ok(await sup.post(`/onboarding/clients/submissions/${s.id}/add`).send({})); }
    expect(await byName("Fresh Form Co")).toMatchObject({ sources: ["FORM"] }); expect(await byName("Nova Foods Pvt Ltd")).toMatchObject({ sources: ["IMPORT", "FORM"] });
    expect(ok<{ form: { waiting: number } }>(await sup.get("/clients/overview")).form.waiting).toBe(0);
  });
  it("asks before a second copy is made by hand, with the reason", async () => {
    const r = await sup.post("/companies").send({ type: "CLIENT", name: "Nova Foods Limited" }); expect(r.status).toBe(400); expect(r.body.duplicates).toMatchObject([{ name: "Nova Foods Pvt Ltd", reason: "Same name" }]);
    const both = await Promise.all([1, 2, 3].map(() => sup.post("/companies").send({ type: "CLIENT", name: "Double Click" }))); expect(both.map((x) => x.status).sort()).toEqual([201, 400, 400]);
  });
});

describe("Who may do what", () => {
  it("lets people who only read see the list, not import", async () => {
    ok(await member.get("/clients")); expect((await member.post("/imports/clients/check").send({ name: "a.csv", dataBase64: b64("Company\nX1\n") })).status).toBe(403);
    const id = ok<{ items: { id: string }[] }>(await sup.get("/imports")).items[0].id; expect((await member.get(`/imports/runs/${id}`)).status).toBe(404); expect((await other.get(`/imports/runs/${id}`)).status).toBe(404); expect(ok<{ total: number }>(await member.get("/imports")).total).toBe(0);
    expect(ok<{ total: number }>(await other.get("/clients")).total).toBe(0);
  });
  it("shows clients only, with filters, and archived ones apart", async () => {
    ok(await sup.post("/companies").send({ type: "VENDOR", name: "Only Vendor" }), 201); expect((await list("&q=only vendor")).total).toBe(0);
    const c = await byName("Kite Labs"); ok(await sup.post(`/companies/${c.id}/archive`).send({ archived: true }), 201); expect((await list("&q=kite")).total).toBe(0); expect((await list("&q=kite&view=archived")).total).toBe(1);
    expect((await list("&country=IN&industry=Market Research")).items.map((x) => x.name)).toEqual(["Nova Foods Pvt Ltd"]); expect((await sup.get("/clients?source=NOPE")).status).toBe(400);
  });
});
