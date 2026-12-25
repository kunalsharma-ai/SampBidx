import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** One bid instead of RFQ and bid, Master Data and segment-wise rate cards. All prices are invented. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication;
let sup: A, admin: A, member: A, other: A;
let tenantId = "", clientId = "", cardId = "", bidId = "";
const year = new Date().getUTCFullYear();
const CARD = `<script>
const D={"tabs":[{"id":"b","name":"Business","s":[{"n":"IT Department","d":null,"k":"p1"},{"n":"Sales Team","d":null,"k":"p1"}],"f":[500,10,15]}],"pool":{"p1":[["1-10 Min",10,20],["11-20 Min",12,24]]}};
const IR=["100-50%","49-1%"];
const CT=[['Base','Baseline',1,1,1]].concat('India,Asia,0.5,0.5,1;Germany,EU,1.5,1.5,1'.split(';'));
</script>`;
const b64 = (s: string) => Buffer.from(s).toString("base64");
const ok = (r: { status: number; body: unknown }, status = 201) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body as never; };
const spec = (country: string, sampleSize: number, x: object = {}) => ({ country, values: { segment: "Business / IT Department", sampleSize, loi: 15, ir: 30, ...x } });

beforeAll(async () => {
  await resetDb();
  const r = await makeApp(); app = r.app;
  const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "One Bid", slug: "one-bid", planId: plan.id, admin: { name: "Rita Admin", email: "rita@o.example" } })).body;
  tenantId = c.client.id; sup = await signIn(app, c.admin.username, null);
  await prisma.smtpConfig.create({ data: { tenantId, provider: "CUSTOM", host: "127.0.0.1", port: 1, encryption: "STARTTLS", authEnabled: false, fromName: "One", fromEmail: "bids@o.example", status: "CONNECTED", timeoutSec: 1 } });
  // What the organisation had before Master Data: industries, catalog items and free-text values.
  await prisma.industryConfig.create({ data: { tenantId, key: "hotels", name: "Hotels", definition: {}, createdById: "x" } as never });
  for (const sku of ["GC-1", "GC-2"]) await prisma.catalogItem.create({ data: { tenantId, kind: "PRODUCT", sku, name: "Gift card", sellingPrice: "10", costPrice: "8", currency: "USD" } as never });
  await prisma.company.create({ data: { tenantId, code: "OLD-1", type: "CLIENT", name: "Old Client", industry: "Space travel", currency: "USD" } });
  const t = (await sup.post("/org/teams").send({ name: "Ops" })).body;
  const mk = async (name: string, email: string, role: string) => signIn(app, (await sup.post("/org/users").send({ name, email, workspaceId: t.id, role })).body.username, null);
  admin = await mk("Mona Manager", "mona@o.example", "ADMIN"); member = await mk("Eddie Exec", "eddie@o.example", "MEMBER"); other = await mk("Olga Other", "olga@o.example", "MEMBER");
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("Master Data", () => {
  type L = { key: string; items: { id: string; value: string; active: boolean; moved: boolean; data: { sku?: string; price?: string } }[] };
  const lists = async (a: A) => (await a.get("/master")).body.lists as L[];
  it("starts with the built-in lists and everything the organisation already had", async () => {
    const l = await lists(sup); const ind = l.find((x) => x.key === "industries")!.items;
    expect(ind.find((x) => x.value === "Hotels")).toMatchObject({ moved: true, active: true }); expect(ind.find((x) => x.value === "Space travel")?.moved).toBe(true); expect(ind.some((x) => x.value === "FMCG" && !x.moved)).toBe(true);
    const p = l.find((x) => x.key === "products")!.items.filter((x) => x.moved);
    expect(p.map((x) => [x.value, x.data.sku, x.data.price])).toEqual([["Gift card", "GC-1", "10"], ["Gift card (GC-2)", "GC-2", "10"]]);
    expect(await prisma.catalogItem.count()).toBe(2);
  });
  it("lets members add from a dropdown but not rename or remove", async () => {
    const a = ok(await member.post("/master/industries").send({ value: "  Space   Mining " })) as { id: string; value: string };
    expect((ok(await member.post("/master/industries").send({ value: "space mining" })) as { id: string }).id).toBe(a.id);
    expect((await member.patch(`/master/${a.id}`).send({ active: false })).status).toBe(403);
    ok(await admin.patch(`/master/${a.id}`).send({ active: false }), 200);
    expect((await admin.get("/ops/lookups")).body.industries).not.toContain(a.value);
    expect((ok(await member.post("/master/industries").send({ value: "Space Mining" })) as { id: string }).id).toBe(a.id);
    expect((await admin.get("/ops/lookups")).body.industries).toContain(a.value);
    expect((await admin.post("/master/nothing").send({ value: "x" })).status).toBe(400);
    expect((await admin.patch(`/master/${a.id}`).send({ value: "hotels" })).status).toBe(400);
  });
  it("shares project categories with the bidding rules, both ways", async () => {
    ok(await admin.post("/master/projectCategories").send({ value: "Eye tracking" }));
    const s = (await sup.get("/ops/settings")).body; const o = s.settings ?? s;
    expect(o.projectCategories).toContain("Eye tracking");
    ok(await sup.put("/ops/settings").send({ projectCategories: ["Eye tracking", "Panels"] }), 200);
    expect((await lists(sup)).find((x) => x.key === "projectCategories")!.items.filter((x) => x.active).map((x) => x.value)).toEqual(["Eye tracking", "Panels"]);
  });
  it("retires the Industries and Catalog addresses", async () => {
    for (const p of ["/industries", "/catalog"]) expect((await sup.get(p)).status).toBe(404);
  });
});

describe("Segment-wise rate card", () => {
  it("reads the HTML card, keeps segments and markets through approval and gives them back as Excel", async () => {
    const r = ok(await sup.post("/rate-cards/import-segments").send({ kind: "CLIENT", name: "card.html", dataBase64: b64(CARD) })) as { segments: object[]; markets: object[]; errors: object[] };
    expect([r.segments.length, r.markets.length, r.errors.length]).toEqual([2, 2, 0]);
    cardId = (ok(await sup.post("/rate-cards").send({ kind: "CLIENT", name: "Standard", scope: "MASTER", currency: "USD", segments: r.segments, markets: r.markets })) as { id: string }).id;
    expect((await member.get("/bid-form/segments")).body).toEqual([]); // not approved yet
    ok(await sup.post(`/rate-cards/${cardId}/approve`).send({}));
    expect((await member.get("/bid-form/segments")).body.map((s: { label: string }) => s.label)).toEqual(["Business / IT Department", "Business / Sales Team"]);
    expect((await sup.get("/rate-cards?kind=CLIENT")).body[0]).toMatchObject({ segmentCount: 2, marketCount: 2, panels: ["Business"] });
    const x = await sup.get(`/rate-cards/${cardId}/segments.xlsx`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
    const back = ok(await sup.post("/rate-cards/import-segments").send({ kind: "CLIENT", name: "card.xlsx", dataBase64: (x.body as Buffer).toString("base64") })) as typeof r;
    expect(back.errors).toEqual([]); expect(back.segments).toMatchObject(r.segments.map((s) => ({ ...(s as { rates: object }), feasibility: expect.anything(), source: undefined, difficulty: undefined })).map(({ source: _s, difficulty: _d, ...s }) => s)); expect(back.markets).toEqual(r.markets);
  });
  it("replaces one segment as a new draft while the approved prices stay in use", async () => {
    const one = ok(await sup.post("/rate-cards/import-segments").send({ kind: "CLIENT", name: "sales.csv", dataBase64: b64("LOI,100-50%,49-1%\n1-10 Min,30,40\n11-20 Min,50,60"), target: { panel: "Business", name: "Sales Team" } })) as { segments: object[] };
    expect(one.segments).toHaveLength(1);
    const c = ok(await sup.post(`/rate-cards/${cardId}/segments`).send({ segments: one.segments })) as { version: number; status: string; segments: { rates: number[][] }[] };
    expect(c).toMatchObject({ version: 2, status: "DRAFT" }); expect(c.segments.map((s) => s.rates[0][0])).toEqual([10, 30]);
    const q = { currency: "USD", rows: [{ country: "FR", segment: "Business / Sales Team", loi: 5, ir: 60 }] };
    expect((await admin.post("/bid-form/rates").send(q)).body[0].rate.rate).toBe("10.00");
    ok(await sup.post(`/rate-cards/${cardId}/approve`).send({}));
    expect((await admin.post("/bid-form/rates").send(q)).body[0].rate.rate).toBe("30.00");
    ok(await sup.post(`/rate-cards/${cardId}/rollback`).send({ version: 1 }));
    expect((await admin.post("/bid-form/rates").send(q)).body[0].rate.rate).toBe("10.00");
    // Changing only the terms leaves type, segments and markets as they were
    expect(ok(await sup.put(`/rate-cards/${cardId}`).send({ terms: "30 days" }), 200)).toMatchObject({ scope: "MASTER", segments: { length: 2 }, markets: { length: 2 } });
    ok(await sup.post(`/rate-cards/${cardId}/approve`).send({}));
    expect((await member.post(`/rate-cards/${cardId}/segments`).send({ segments: [] })).status).toBe(403);
    expect((await sup.post(`/rate-cards/${cardId}/segments`).send({ segments: [{ panel: "A", name: "b", loi: [[1, 5]], ir: [[1, 9]], rates: [[1, 2]] }] })).status).toBe(400);
  });
});

describe("One bid", () => {
  it("adds a client and a contact from the bid form", async () => {
    const c = ok(await member.post("/bid-form/clients").send({ name: "Orbit Foods", contact: { name: "Omar Ruiz", email: "omar@orbit.example", phone: "+1 555 010" } })) as { id: string; contacts: object[] };
    clientId = c.id; expect(c.contacts).toMatchObject([{ name: "Omar Ruiz", isPrimary: true }]);
    expect((await member.post("/bid-form/clients").send({ name: "Orbit Foods Ltd" })).body.duplicates).toHaveLength(1);
    ok(await member.post(`/bid-form/clients/${clientId}/contacts`).send({ name: "Lena Berg", email: "lena@orbit.example" }));
    expect((await member.post(`/bid-form/clients/${clientId}/contacts`).send({ name: "Lena", email: "LENA@orbit.example" })).status).toBe(400);
    expect((await member.get(`/bid-form/clients/${clientId}`)).body.contacts).toHaveLength(2);
  });
  it("reads a pasted request into every field", async () => {
    const r = ok(await member.post("/bid-form/read").send({ text: "From: Omar Ruiz <omar@orbit.example>\nSubject: Snack study\n\nOnline survey, US 500, Germany 300. LOI 15 min, IR 30%. IT Department staff, aged 25-54. English and German. Deadline 2027-03-10. Budget USD 20,000" }), 200);
    expect(r).toMatchObject({ client: { id: clientId }, segment: "Business / IT Department", countrySamples: { US: 500, DE: 300 }, loi: 15, ir: 30, age: "25-54", methodology: "Online survey (CAWI)", languages: ["English", "German"], dueDate: "2027-03-10", budget: "20000" });
  });
  it("shows the number first, then saves request, countries and card prices in one step", async () => {
    const next = (await member.get("/bid-form/next")).body.ref; expect(next).toBe(`BID-${year}-0001`);
    const b = ok(await member.post("/bids").send({ title: "Snack study", clientId, category: "quantitative", industry: "FMCG", currency: "USD", specs: [spec("DE", 100), spec("IN", 200), spec("FR", 50, { segment: null })], request: { contactName: "Omar Ruiz", contactEmail: "omar@orbit.example", projectCategory: "Panels", spec: { notes: "Weekly report" } } })) as Record<string, never>;
    bidId = b.id; expect(b.ref).toBe(next); expect(b.status).toBe("draft");
    const lines = (b.pricingInput as { lines: { country: string; value: string; quantity: string; fromCard: boolean }[] }).lines;
    expect(lines.map((l) => [l.country, l.quantity, l.value])).toEqual([["DE", "100", "36.00"], ["IN", "200", "12.00"]]);
    expect(b.quotedValue).toBe("6000");
    const rfq = await prisma.rfq.findUniqueOrThrow({ where: { id: b.rfqId } });
    expect(rfq).toMatchObject({ ref: next, stage: "REQUIREMENT_ANALYSIS", contactName: "Omar Ruiz", countries: ["DE", "FR", "IN"].sort((x, y) => ["DE", "IN", "FR"].indexOf(x) - ["DE", "IN", "FR"].indexOf(y)), projectCategory: "Panels" }); expect(rfq.assigneeId).toBeTruthy();
    const list = (await member.get("/ops/rfqs")).body.items; expect(list[0]).toMatchObject({ ref: next, bid: { id: bidId, ref: next } });
    expect((await other.get(`/bids/${bidId}`)).status).toBe(404);
  });
  it("warns about a duplicate request before a second bid is made", async () => {
    const body = { title: "Snack study", clientId, category: "quantitative", specs: [spec("DE", 100), spec("IN", 200)], request: { contactEmail: "omar@orbit.example" } };
    expect((await member.post("/bids").send(body)).body.duplicates[0].ref).toBe(`BID-${year}-0001`);
    expect((ok(await member.post("/bids").send({ ...body, confirmDuplicate: true })) as { ref: string }).ref).toBe(`BID-${year}-0002`);
  });
  it("follows the card when countries change, but keeps prices changed by hand", async () => {
    const put = (countries: object[]) => member.put(`/bids/${bidId}/countries`).send({ countries });
    const b = ok(await put([spec("DE", 150), spec("IN", 200, { loi: 5 })]), 200) as { pricingInput: { lines: Record<string, unknown>[] }; quotedValue: string };
    expect(b.pricingInput.lines.map((l) => [l.quantity, l.value])).toEqual([["150", "36.00"], ["200", "10.00"]]);
    const lines = b.pricingInput.lines.map((l) => (l.country === "DE" ? { ...l, value: "33", fromCard: false } : l)).map(({ unitCost: _u, ...l }) => l);
    ok(await member.put(`/bids/${bidId}/pricing`).send({ lines }), 200);
    const again = ok(await put([spec("DE", 150, { loi: 5 }), spec("IN", 300, { loi: 5 })]), 200) as typeof b;
    expect(again.pricingInput.lines.map((l) => [l.quantity, l.value])).toEqual([["150", "33"], ["300", "10.00"]]);
    expect((ok(await put([spec("DE", 150)]), 200) as typeof b).pricingInput.lines).toHaveLength(1);
  });
  it("keeps title, client and deadline of request and bid the same", async () => {
    const { rfqId } = await prisma.bid.findUniqueOrThrow({ where: { id: bidId } }); const old = await prisma.company.findFirstOrThrow({ where: { code: "OLD-1" } });
    ok(await member.patch(`/rfqs/${rfqId}`).send({ title: "Snack study wave 2", clientId: old.id }), 200);
    expect(await prisma.bid.findUniqueOrThrow({ where: { id: bidId } })).toMatchObject({ title: "Snack study wave 2", clientId: old.id });
    ok(await member.patch(`/bids/${bidId}`).send({ title: "Snack study wave 3" }), 200);
    expect((await prisma.rfq.findUniqueOrThrow({ where: { id: rfqId as string } })).title).toBe("Snack study wave 3");
  });
  it("turns a request from outside into the bid with the same number", async () => {
    const r = ok(await admin.post("/rfqs").send({ title: "Imported request", clientId, countries: ["DE"] })) as { id: string; ref: string };
    expect(r.ref).toMatch(/^BID-/);
    const b = ok(await admin.post("/bids").send({ title: "Imported request, checked", clientId, category: "quantitative", rfqId: r.id, specs: [spec("DE", 10)], request: { contactName: "Lena Berg" } })) as { ref: string; rfqId: string; quotedValue: string };
    expect(b).toMatchObject({ ref: r.ref, rfqId: r.id, quotedValue: "360" });
    expect(await prisma.rfq.findUniqueOrThrow({ where: { id: r.id } })).toMatchObject({ title: "Imported request, checked", contactName: "Lena Berg" });
    expect((await admin.post("/bids").send({ title: "Again", clientId, category: "quantitative", rfqId: r.id })).status).toBe(409);
  });
  it("hides prices from people who may not see them and names what is missing", async () => {
    const u = await prisma.user.findFirstOrThrow({ where: { email: "olga@o.example" } });
    const rows = [{ country: "DE", segment: "Business / IT Department", loi: 15, ir: 30 }, { country: "DE", segment: "Business / IT Department" }, { country: "DE", segment: "Nobody / Here", loi: 1, ir: 1 }];
    const seen = (await admin.post("/bid-form/rates").send({ clientId, currency: "USD", rows })).body;
    expect(seen.map((x: { problem: string }) => x.problem)).toEqual([null, "incomplete", "no_segment"]);
    expect((await admin.post("/bid-form/rates").send({ clientId, currency: "EUR", rows: rows.slice(0, 1) })).body[0].problem).toBe("no_exchange_rate:USD");
    await prisma.user.update({ where: { id: u.id }, data: { access: { view_selling: "none" } } });
    const hid = (await other.post("/bid-form/rates").send({ clientId, currency: "USD", rows })).body;
    expect(hid[0]).toMatchObject({ rate: null, problem: "hidden" }); expect(hid[0].feasibility).toHaveLength(2); expect(JSON.stringify(hid)).not.toContain("36");
  });
  it("keeps organisations apart", async () => {
    const t2 = await prisma.tenant.create({ data: { name: "Else", slug: "else" } as never });
    const c2 = await prisma.company.create({ data: { tenantId: t2.id, code: "X", type: "CLIENT", name: "Foreign", currency: "USD" } });
    const m2 = await prisma.masterItem.create({ data: { tenantId: t2.id, list: "industries", value: "Secret", valueKey: "secret" } });
    expect((await admin.get(`/bid-form/clients/${c2.id}`)).status).toBe(404); expect((await admin.get(`/bid-form/segments?clientId=${c2.id}`)).status).toBe(404);
    expect((await admin.post(`/bid-form/clients/${c2.id}/contacts`).send({ name: "Q" })).status).toBe(404); expect((await admin.patch(`/master/${m2.id}`).send({ active: false })).status).toBe(404);
    expect((await admin.post("/bids").send({ title: "Foreign", clientId: c2.id, category: "quantitative" })).status).toBe(400);
  });
});
