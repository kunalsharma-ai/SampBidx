import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import JSZip from "jszip";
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
  it("reads prices from tables in Word and web pages and refuses old Word files", async () => {
    const cell = (t: string, x = "") => `<w:tc><w:tcPr>${x}</w:tcPr><w:p><w:r><w:t xml:space="preserve">${t}</w:t></w:r></w:p></w:tc>`; const row = (...c: string[]) => `<w:tr>${c.join("")}</w:tr>`;
    const first = '<w:vMerge w:val="restart"/>', more = "<w:vMerge/>";
    const doc = `<w:document><w:body><w:p><w:r><w:t>Health / </w:t></w:r><w:r><w:t>Nurses</w:t></w:r></w:p><w:tbl>${row(cell("LOI"), cell("100-50%"), cell("49-1%"))}${row(cell("1-10 Min"), cell("5"), cell("6.5"))}</w:tbl><w:p/>
      <w:tbl>${row(cell("Panel"), cell("Segment"), cell("LOI"), cell("100-1%"))}${row(cell("Health", first), cell("Doctors", first), cell("1-10"), cell("8"))}${row(cell("", more), cell("", more), cell("11-20"), cell("9"))}</w:tbl></w:body></w:document>`;
    const word = async (path: string) => { const z = new JSZip(); z.file(path, doc); return (await z.generateAsync({ type: "nodebuffer" })).toString("base64"); };
    const read = async (name: string, dataBase64: string) => sup.post("/rate-cards/import-segments").send({ kind: "CLIENT", name, dataBase64 });
    const r = ok(await read("card.docx", await word("word/document.xml"))) as { segments: object[]; errors: object[] };
    expect(r.errors).toEqual([]); expect(r.segments).toMatchObject([{ panel: "Health", name: "Nurses", rates: [[5, 6.5]] }, { panel: "Health", name: "Doctors", loi: [[1, 10], [11, 20]], rates: [[8], [9]] }]);
    expect((ok(await read("Nurses.csv", b64("LOI,100-1%\n1-10,4"))) as typeof r).segments).toMatchObject([{ panel: "General", name: "Nurses", rates: [[4]] }]);
    expect((ok(await read("page.html", b64("<h3>Teachers</h3><table><tr><th>LOI</th><th>100-1%</th></tr><tr><td>1-10</td><td>2</td></tr></table>"))) as typeof r).segments).toMatchObject([{ name: "Teachers", rates: [[2]] }]);
    expect((await read("old.doc", b64("x"))).body.message).toContain(".docx"); expect((await read("bad.docx", b64("not a zip"))).status).toBe(400); expect((await read("empty.docx", await word("other.xml"))).status).toBe(400);
  });
  it("lets the card be changed on the screen: a new segment, new bands and name, feasibility removed", async () => {
    const seg = (x: object) => ({ panel: "Health", name: "Nurses", loi: [[1, 10]], ir: [[50, 100], [1, 49]], rates: [[5, null]], ...x });
    type C = { segments: { id: string; name: string; feasibility: number[] | null; rates: (number | null)[][] }[] };
    const put = async (body: object) => ok(await sup.post(`/rate-cards/${cardId}/segments`).send(body)) as C;
    const n = (await put({ segments: [seg({ feasibility: [300, 20, 40] })] })).segments.find((s) => s.name === "Nurses")!; expect(n.feasibility).toEqual([300, 20, 40]);
    // A file without feasibility keeps the figures, clearing them on the screen removes them
    expect((await put({ segments: [seg({})], source: "n.csv" })).segments.find((s) => s.id === n.id)!.feasibility).toEqual([300, 20, 40]);
    expect((await put({ segments: [seg({ feasibility: null })] })).segments.find((s) => s.id === n.id)!.feasibility).toBeNull();
    const c = await put({ segments: [seg({ name: "Senior nurses", loi: [[1, 10], [11, 20]], rates: [[5, null], [7, 8]] })], remove: [n.id] });
    expect(c.segments.map((s) => s.name)).toEqual(["IT Department", "Sales Team", "Senior nurses"]);
    ok(await sup.put(`/rate-cards/${cardId}`).send({ name: "Standard 2027" }), 200); ok(await sup.post(`/rate-cards/${cardId}/approve`).send({}));
    expect((await admin.post("/bid-form/rates").send({ currency: "USD", rows: [{ country: "FR", segment: "Health / Senior nurses", loi: 15, ir: 20 }] })).body[0].rate).toMatchObject({ rate: "8.00" });
    ok(await sup.post(`/rate-cards/${cardId}/segments`).send({ remove: c.segments.slice(2).map((s) => s.id) })); ok(await sup.post(`/rate-cards/${cardId}/approve`).send({}));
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
  it("sends the card price and feasibility, or the price entered on the country list", async () => {
    type B = { id: string; pricingInput: { lines: Record<string, string>[] }; pricingResult: { lines: Record<string, string>[] } };
    const specs = [spec("DE", 100), spec("IN", 200), spec("FR", 50, { segment: null })];
    const b = ok(await member.post("/bids").send({ title: "Own prices", clientId, category: "quantitative", currency: "USD", confirmDuplicate: true, specs, prices: { IN: "15" } })) as B;
    expect(b.pricingInput.lines.map((l) => [l.country, l.value, l.ownPrice])).toEqual([["DE", "36.00", undefined], ["IN", "15", "15"]]);
    expect(b.pricingResult.lines[0].feasibility).toBe("10 to 15");
    const put = async (countries: object[], prices?: object) => (ok(await member.put(`/bids/${b.id}/countries`).send({ countries, prices }), 200) as B).pricingInput.lines.map((l) => [l.country, l.quantity, l.value]);
    // The entered price stays when the sample changes, null brings the card price back, a country without a card price can get one
    expect(await put([specs[0], spec("IN", 300), specs[2]], { FR: "9.5" })).toEqual([["DE", "100", "36.00"], ["IN", "300", "15"], ["FR", "50", "9.5"]]);
    expect(await put(specs, { IN: null, FR: null })).toEqual([["DE", "100", "36.00"], ["IN", "200", "12.00"]]);
    const own = (await prisma.bid.findUniqueOrThrow({ where: { id: b.id } })).pricingInput as B["pricingInput"];
    ok(await member.put(`/bids/${b.id}/pricing`).send({ lines: own.lines.map((l) => ({ ...l, fromCard: false, value: "44" })) }), 200);
    expect(await put(specs, { DE: null, IN: "13" })).toEqual([["IN", "200", "13"], ["DE", "100", "36.00"]]);
    expect((await member.put(`/bids/${b.id}/countries`).send({ countries: specs, prices: { DE: "-1" } })).status).toBe(400);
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
    expect((await other.post("/bids").send({ title: "Not allowed", clientId, category: "quantitative", confirmDuplicate: true, specs: [spec("DE", 1)], prices: { DE: "1" } })).status).toBe(403);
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

describe("Fees, tax, advance payment, feasibility and terms", () => {
  type Priced = { id: string; status: string; quotedValue: string | null; pricingInput: { lines: { id: string; country: string; feasibility?: string }[]; taxes: object[] }; pricingResult: { grandTotal: string; taxTotal: string; charges: object[]; advance: object | null; countryTopUps?: object[]; lines: { country: string; quantity: string; lineTotal: string; feasibility?: string }[] } | null };
  const defaults = { taxes: [{ country: "IN", label: "CGST", rate: "9" }, { country: "IN", label: "SGST", rate: "9" }, { country: "DE", label: "VAT", rate: "19" }], pmf: { amount: "200", currency: "USD", per: "country" }, setupFee: { amount: "50", currency: "USD" }, advancePercent: "40" };
  let indian = "", id = "", input: object = {};
  const read = async () => (await admin.get(`/bids/${id}`)).body as Priced;

  it("lets only a Super Admin keep the defaults and checks them", async () => {
    expect((await admin.put("/ops/settings").send({ quoteDefaults: defaults })).status).toBe(403);
    expect((await sup.put("/ops/settings").send({ quoteDefaults: { ...defaults, advancePercent: "140" } })).status).toBe(400);
    expect((await sup.put("/ops/settings").send({ quoteDefaults: { ...defaults, taxes: [{ country: "XX", label: "VAT", rate: "1" }] } })).status).toBe(400);
    expect((ok(await sup.put("/ops/settings").send({ quoteDefaults: defaults }), 200) as { quoteDefaults: object }).quoteDefaults).toEqual(defaults);
    ok(await sup.put("/ops/settings").send({ departments: ["Quant"] }), 200);
    expect((await sup.get("/ops/settings")).body.quoteDefaults).toEqual(defaults);
  });

  it("starts a bid with the tax of the client's country, the fees and the advance payment", async () => {
    indian = (await prisma.company.create({ data: { tenantId, code: "IND-1", type: "CLIENT", name: "Indian Client", country: "IN", currency: "USD" } })).id;
    const b = ok(await admin.post("/bids").send({ title: "Fees and tax", clientId: indian, category: "quantitative", currency: "USD", specs: [spec("IN", 10), spec("DE", 10)] })) as Priced; id = b.id;
    // India 120 is raised to 200, Germany 360 stays, setup 50: 610 ; CGST and SGST 54.90 each
    expect(b.pricingResult).toMatchObject({ countryTopUps: [{ country: "IN", amount: "80.00" }], taxTotal: "109.80", grandTotal: "719.80", advance: { percent: "40", amount: "287.92", balance: "431.88" } });
    expect((await admin.get(`/bids/${id}/charge-defaults`)).body).toMatchObject({ country: "IN", countryName: "India", taxes: [{ label: "CGST", rate: "9" }, { label: "SGST", rate: "9" }], pmf: { amount: "200", per: "country" }, missingRates: [] });
  });

  it("counts a passed country as zero and brings it back when it is quoted again", async () => {
    const save = async (f: unknown) => ok(await admin.put(`/bids/${id}/countries`).send({ countries: [spec("IN", 10), spec("DE", 10, { feasibility: f }), spec("FR", 5, { segment: "", feasibility: "pass" })] }), 200) as Priced;
    for (const f of ["PASS", 0]) {
      const b = await save(f);
      expect(b.pricingResult!.lines.find((l) => l.country === "DE")).toMatchObject({ quantity: "0", lineTotal: "0.00", feasibility: f === 0 ? "0" : "Pass" });
      expect(b.pricingResult!.lines.find((l) => l.country === "FR")).toMatchObject({ lineTotal: "0.00", feasibility: "Pass" });
      expect(b.pricingResult!.grandTotal).toBe("295.00"); // (200 + 50) + 18%
    }
    const b = await save("best effort");
    expect(b.pricingResult).toMatchObject({ grandTotal: "719.80" });
    expect(b.pricingResult!.lines.find((l) => l.country === "DE")!.feasibility).toBe("Best efforts");
    ok(await admin.put(`/bids/${id}/countries`).send({ countries: [spec("IN", 10), spec("DE", 10, { feasibility: "Best efforts" }), spec("FR", 5, { segment: "" })] }), 200);
    expect((await read()).pricingInput.lines.map((l) => l.country)).toEqual(["DE", "IN"]);
    ok(await admin.put(`/bids/${id}/countries`).send({ countries: [spec("IN", 10), spec("DE", 10, { feasibility: "Best efforts" })] }), 200);
  });

  it("keeps a bid open instead of failing when a country without a cost is quoted again", async () => {
    const cid = (ok(await admin.post("/bids").send({ title: "No cost yet", clientId: indian, category: "quantitative", currency: "USD", specs: [{ country: "FR", values: { sampleSize: 5, feasibility: "Pass" } }] })) as Priced).id;
    const line = { id: "l-FR", label: "France", country: "FR", quantity: "5", method: "markup", value: "40", unitCost: null };
    expect((ok(await admin.put(`/bids/${cid}/pricing`).send({ lines: [line], minimumCharge: "100" }), 200) as { grandTotal: string }).grandTotal).toBe("0.00");
    const b = ok(await admin.put(`/bids/${cid}/countries`).send({ countries: [{ country: "FR", values: { sampleSize: 5 } }] }), 200) as Priced;
    expect(b).toMatchObject({ pricingResult: null, quotedValue: null }); expect(b.pricingInput.lines).toHaveLength(1);
  });

  it("saves the minimum fee for the full project and an advance as an amount", async () => {
    const b = await read(); input = { ...b.pricingInput, minimumCharge: "1000", minimumPer: "project", countryMinimums: {}, advance: { type: "fixed", value: "500" } };
    const r = ok(await admin.put(`/bids/${id}/pricing`).send(input), 200) as Priced["pricingResult"];
    expect(r).toMatchObject({ minimumChargeAdjustment: "520.00", grandTotal: "1239.00", advance: { percent: null, amount: "500.00", balance: "739.00" } });
    expect((await admin.put(`/bids/${id}/pricing`).send({ ...input, advance: { type: "percent", value: "101" } })).status).toBe(400);
  });

  it("prints only the chosen terms, always with the mandatory ones, and asks for approval again after a change", async () => {
    const mk = async (title: string, mandatory: boolean) => { const t = ok(await sup.post("/terms").send({ category: "quantitative", title, body: `${title} text`, mandatory })) as { id: string }; await sup.post(`/terms/${t.id}/approve`); return t.id; };
    const must = await mk("Data protection", true), a = await mk("Cancellation", false), b = await mk("Late payment", false);
    const q = (await admin.get(`/ops/bids/${id}/quotation`)).body;
    expect(q.terms.automatic).toBe(true); expect(q.terms.items.map((c: { id: string }) => c.id)).toEqual(expect.arrayContaining([must, a, b])); const fixed = q.terms.items.filter((c: { mandatory: boolean }) => c.mandatory).map((c: { id: string }) => c.id) as string[];
    const s = ok(await admin.put(`/ops/bids/${id}/quotation`).send({ termIds: [a] }), 200) as { terms: { automatic: boolean; items: { id: string; on: boolean }[] } };
    expect(s.terms.automatic).toBe(false); expect(Object.fromEntries(s.terms.items.map((c) => [c.id, c.on]))).toMatchObject({ [must]: true, [a]: true, [b]: false }); expect(s.terms.items.filter((c) => c.on).map((c) => c.id).sort()).toEqual([...new Set([...fixed, a])].sort());
    ok(await admin.post(`/bids/${id}/submit`).send({})); ok(await sup.post(`/bids/${id}/approve`).send({}));
    const { DocumentsService } = await import("../src/documents/documents.service");
    const docs = app.get(DocumentsService, { strict: false }); const u = await prisma.user.findFirstOrThrow({ where: { email: "rita@o.example" } });
    const { snapshot } = await docs.snapshot((await docs.actingUser(u.id))!, id);
    expect(snapshot.terms!.map((t) => t.title)).toEqual(expect.arrayContaining(["Cancellation", "Data protection"])); expect(snapshot.terms!.map((t) => t.title)).not.toContain("Late payment");
    expect(snapshot.quote).toMatchObject({ grandTotal: "1239.00", advance: { amount: "500.00", balance: "739.00" } });
    const made = ok(await sup.post(`/bids/${id}/documents`).send({})) as { attachmentId: string };
    const file = Buffer.from((await prisma.attachment.findUniqueOrThrow({ where: { id: made.attachmentId } })).data!).toString("latin1");
    expect(file.match(/\/Type \/Page\b/g)!.length).toBeLessThanOrEqual(3); // cover and content, no empty pages at the end
    expect((await admin.put(`/ops/bids/${id}/quotation`).send({ termIds: null })).status).toBe(409);
    ok(await admin.put(`/ops/bids/${id}/quotation`).send({ termIds: null, confirmCancelApproval: true }), 200);
    expect((await admin.get(`/ops/bids/${id}/quotation`)).body.terms.automatic).toBe(true); expect((await read()).status).toBe("quotation_prepared");
  });

  it("leaves a fee out when its currency has no exchange rate", async () => {
    ok(await sup.put("/ops/settings").send({ quoteDefaults: { ...defaults, setupFee: { amount: "50", currency: "CHF" } } }), 200);
    expect((await admin.get(`/bids/${id}/charge-defaults`)).body).toMatchObject({ setupFee: null, missingRates: ["CHF"] });
  });
});
