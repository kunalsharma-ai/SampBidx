import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { quoteTables } from "@sampbidx/core";
import JSZip from "jszip";
import { DocumentsService } from "../src/documents/documents.service";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** The guided way to the client: price, PDF as it will look, confirmation, sent. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication; let sup: A; let admin: A; let clientId = ""; let docs: DocumentsService;
const user = async () => (await docs.actingUser((await prisma.user.findFirstOrThrow({ where: { email: "rita@s.example" } })).id))!;
const ok = <T = Record<string, never>>(r: { status: number; body: unknown }, status = 201) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body as T; };
const pdf = (who: A, id: string, q = "") => who.get(`/bids/${id}/documents/preview${q}`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
const line = { id: "l-1", label: "Germany completes", component: "quantitative", country: "DE", quantity: "100", method: "manual", value: "12" };
const make = async (who: A) => ok<{ id: string }>(await who.post("/bids").send({ title: `Study ${Math.random()}`, clientId, category: "quantitative", currency: "USD", specs: [{ country: "DE", values: { sampleSize: 100 } }] })).id;
const price = async (who: A, id: string) => ok(await who.put(`/bids/${id}/pricing`).send({ lines: [line], discounts: [], charges: [], taxes: [], minimumCharge: null }), 200);

beforeAll(async () => {
  await resetDb();
  const r = await makeApp(); app = r.app; docs = app.get(DocumentsService);
  const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Steps", slug: "steps", planId: plan.id, admin: { name: "Rita Admin", email: "rita@s.example" } })).body;
  sup = await signIn(app, c.admin.username, null);
  await prisma.smtpConfig.create({ data: { tenantId: c.client.id, provider: "CUSTOM", host: "127.0.0.1", port: 1, encryption: "STARTTLS", authEnabled: false, fromName: "S", fromEmail: "bids@s.example", status: "CONNECTED", timeoutSec: 1 } });
  const t = (await sup.post("/org/teams").send({ name: "Ops" })).body;
  admin = await signIn(app, (await sup.post("/org/users").send({ name: "Ada Admin", email: "ada@s.example", workspaceId: t.id, role: "ADMIN" })).body.username, null);
  clientId = ok<{ id: string }>(await sup.post("/bid-form/clients").send({ name: "Orbit Foods", country: "DE", currency: "USD" })).id;
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("from the price to the client", () => {
  it("shows the PDF before the approval and stores nothing", async () => {
    const id = await make(sup); expect((await pdf(sup, id)).status).toBe(409);
    await price(sup, id); const p = await pdf(sup, id, "?theme=does-not-exist");
    expect(p.status).toBe(200); expect(p.headers["content-type"]).toContain("application/pdf"); expect((p.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
    expect(await prisma.quoteDocument.count({ where: { bidId: id } })).toBe(0); expect((await sup.get(`/bids/${id}`)).body.status).toBe("quotation_prepared");
  });
  it("lets a Super Admin confirm their own quotation, and keeps the PDF locked to it", async () => {
    const id = await make(sup); await price(sup, id); expect((await sup.get(`/bids/${id}`)).body.approvesOwn).toBe(true);
    ok(await sup.post(`/bids/${id}/submit`).send({})); const b = ok<{ status: string }>(await sup.post(`/bids/${id}/approve`).send({ acknowledgeWarnings: true })); expect(b.status).toBe("approved");
    expect(await prisma.auditLog.findFirst({ where: { action: "bid.approved", entityId: id } })).toMatchObject({ details: { ownQuotation: true } });
    ok(await sup.post(`/ops/bids/${id}/submissions`).send({ method: "OTHER", attachmentIds: [] })); expect((await sup.get(`/bids/${id}`)).body.status).toBe("quotation_sent");
  });
  it("still needs a second person for Admins, and for Super Admins when the rule is switched off", async () => {
    const a = await make(admin); await price(admin, a); expect((await admin.get(`/bids/${a}`)).body.approvesOwn).toBe(false);
    ok(await admin.post(`/bids/${a}/submit`).send({})); expect((await admin.post(`/bids/${a}/approve`).send({ acknowledgeWarnings: true })).status).toBe(403);
    ok(await sup.post(`/bids/${a}/approve`).send({ acknowledgeWarnings: true }));
    const s = (await sup.get("/ops/settings")).body; ok(await sup.put("/ops/settings").send({ approval: { ...s.approval, superApprovesOwn: false } }), 200);
    const id = await make(sup); await price(sup, id); expect((await sup.get(`/bids/${id}`)).body.approvesOwn).toBe(false);
    ok(await sup.post(`/bids/${id}/submit`).send({})); expect((await sup.post(`/bids/${id}/approve`).send({ acknowledgeWarnings: true })).status).toBe(403);
  });
  it("prints what was entered once, keeps team matters out, and has terms from the start", async () => {
    const id = ok<{ id: string }>(await sup.post("/bids").send({ title: "Filled study", clientId, category: "quantitative", currency: "USD", industry: "Food, Retail", specs: [{ country: "DE", values: { sampleSize: 100, methodology: "Online survey (CAWI)", audience: "Snack buyers" } }],
      request: { source: "MANUAL", projectCategory: "Usage and attitude", budget: "98765", description: "Who buys snacks and why.", spec: { timeline: "3 weeks", targetCompletes: "50 heavy users", notes: "Data in SPSS." } } })).id;
    await price(sup, id); const { snapshot: s, text } = await docs.snapshot(await user(), id, true);
    expect(Object.fromEntries(s.facts!)).toEqual({ "Project category": "Usage and attitude", Industry: "Food, Retail", "Service / methodology": "Online survey (CAWI)", "Target audience": "Snack buyers", "Fieldwork timeline": "3 weeks", "Target completes per group": "50 heavy users" });
    expect(text).toMatchObject({ description: "Who buys snacks and why.", requirements: "Data in SPSS." }); expect(text.scope).toContain("panels"); expect(JSON.stringify([s, text])).not.toContain("98765");
    // Nobody wrote a clause here, so the first setup is used. Mandatory clauses stay whatever is chosen.
    const titles = s.terms!.map((t) => t.title); expect(titles).toContain("Incidence rate"); expect(titles).not.toContain("Advance payment");
    const q = (await sup.get(`/ops/bids/${id}/quotation`)).body.terms as { automatic: boolean; items: { id: string; mandatory: boolean }[] }; expect(q.automatic).toBe(true); const must = q.items.filter((x) => x.mandatory);
    expect(must).toHaveLength(4); ok(await sup.put(`/ops/bids/${id}/quotation`).send({ termIds: [q.items.find((x) => !x.mandatory)!.id] }), 200); expect((await docs.snapshot(await user(), id, true)).snapshot.terms).toHaveLength(5);
    ok(await sup.put(`/ops/bids/${id}/quotation`).send({ termIds: null }), 200);
    // An approved clause of the organisation is added by itself where it fits.
    const c = ok<{ id: string }>(await sup.post("/terms").send({ category: "quantitative", title: "Our clause", body: "Our own words." })).id; ok(await sup.post(`/terms/${c}/approve`).send({}));
    expect((await docs.snapshot(await user(), id, true)).snapshot.terms).toContainEqual({ title: "Our clause", body: "Our own words." });
    await prisma.termsDoc.update({ where: { id: c }, data: { archivedAt: new Date() } });
  });
  it("works without any rate card: what is typed by hand is priced and printed", async () => {
    expect((await sup.post("/bid-form/rates").send({ clientId, currency: "USD", rows: [{ key: "DE", country: "DE", segment: "Tea drinkers", loi: 10, ir: 50, qty: 200 }] })).body[0]).toMatchObject({ rate: null, problem: "by_hand" });
    const id = ok<{ id: string }>(await sup.post("/bids").send({ title: "Typed by hand", clientId, category: "quantitative", currency: "USD", specs: [{ country: "DE", values: { segment: "Tea drinkers", sampleSize: 200, loi: 10, ir: 50, feasibility: 150 } }, { country: "IN", values: { segment: "Coffee drinkers", sampleSize: 100, loi: 10, ir: 50, feasibility: "Best efforts" } }], prices: { DE: "9.50", IN: "4" } })).id;
    const b = (await sup.get(`/bids/${id}`)).body; ok(await sup.put(`/bids/${id}/pricing`).send(b.pricingInput), 200);
    const t = quoteTables((await docs.snapshot(await user(), id, true)).snapshot); const row = (c: string) => t.quantitative!.rows.find((r) => r[0] === c)!;
    expect(row("Germany")).toEqual(expect.arrayContaining(["200", "10", "50", "150", "9.50", "1900.00"])); expect(row("India")).toEqual(expect.arrayContaining(["100", "Best efforts", "4.00", "400.00"]));
    expect(JSON.stringify(t.details)).toContain("Tea drinkers"); expect(JSON.stringify(t.summary)).toContain("2,300.00");
    expect((await sup.get("/bid-form/segments")).body).toEqual(expect.arrayContaining([{ label: "Tea drinkers", typed: true }]));
  });
  it("keeps a client's papers and prints its terms in the bid and under the signature", async () => {
    const c = ok<{ id: string }>(await sup.post("/companies").send({ type: "CLIENT", name: "Papers Client", currency: "USD", contacts: [{ name: "Pia Papers", email: "pia@papers.example", designation: "Buyer", isPrimary: true }, { name: "Carl Copy", email: "carl@papers.example" }, { name: "Nora Nomail" }] })).id; const at = `/companies/${c}/documents`;
    const zip = new JSZip(); zip.file("word/document.xml", '<w:document><w:body><w:p><w:r><w:t>Payment &amp; delivery</w:t></w:r></w:p><w:p><w:pPr><w:numPr/></w:pPr><w:r><w:t>Pay in </w:t></w:r><w:r><w:t>45 days</w:t></w:r></w:p></w:body></w:document>');
    const word = (await zip.generateAsync({ type: "nodebuffer" })).toString("base64");
    const text = ok<{ text: string }>(await sup.post(`${at}/read`).send({ dataBase64: word }), 200).text; expect(text).toBe("Payment & delivery\n• Pay in 45 days");
    const file = { name: "terms.docx", mime: "application/msword", dataBase64: word };
    expect((await sup.post(at).send({ kind: "TERMS", text: " ", file })).status).toBe(400); expect((await sup.post(at).send({ kind: "NDA", file: { ...file, name: "nda.exe" } })).status).toBe(400); expect((await sup.post(at).send({ kind: "NDA" })).status).toBe(400);
    const first = ok<{ id: string }>(await sup.post(at).send({ kind: "TERMS", text, file })).id; const nda = ok<{ id: string }>(await sup.post(at).send({ kind: "NDA", file: { name: "Orbit NDA.pdf", mime: "application/pdf", dataBase64: word } })).id;
    const list = ok<{ id: string; kind: string; title: string; file: { id: string } }[]>(await sup.get(at), 200); expect(list.map((d) => [d.kind, d.title])).toEqual([["NDA", "Orbit NDA"], ["TERMS", "Terms and conditions"]]);
    expect((await admin.get(`/files/${list[0].file.id}`)).status).toBe((await admin.get(at)).status);
    // Another wording replaces the first, which stays in the archive.
    const second = ok<{ id: string }>(await sup.patch(`${at}/${first}`).send({ text: `${text}\nLate fee 2%` }), 200).id; expect((await sup.patch(`${at}/${first}`).send({ text: "Old window" })).status).toBe(404);
    expect(await prisma.clientDocument.count({ where: { companyId: c, kind: "TERMS" } })).toBe(2);

    const id = ok<{ id: string }>(await sup.post("/bids").send({ title: "Papers study", clientId: c, category: "quantitative", currency: "USD", specs: [{ country: "DE", values: { sampleSize: 100 } }] })).id; await price(sup, id);
    const terms = (await docs.snapshot(await user(), id, true)).snapshot.terms!; expect(terms[0]).toEqual({ title: "Terms for Papers Client", body: expect.stringContaining("Late fee 2%") }); expect(terms.slice(1).map((t) => t.title)).toHaveLength(4); // the mandatory clauses of the organisation
    // Choosing clauses can never take the client's terms out.
    const q = ok<{ terms: { items: { id: string; mandatory: boolean; forClient: boolean }[] } }>(await sup.get(`/ops/bids/${id}/quotation`), 200); expect(q.terms.items[0]).toMatchObject({ id: second, mandatory: true, forClient: true }); expect(q.terms.items.every((x) => x.mandatory)).toBe(true);
    ok(await sup.put(`/ops/bids/${id}/quotation`).send({ termIds: [] }), 200); expect((await docs.snapshot(await user(), id, true)).snapshot.terms).toHaveLength(5);
    const st = (await sup.get("/ops/settings")).body; ok(await sup.put("/ops/settings").send({ approval: { ...st.approval, superApprovesOwn: true } }), 200);
    ok(await sup.post(`/bids/${id}/submit`).send({})); ok(await sup.post(`/bids/${id}/approve`).send({ acknowledgeWarnings: true })); ok(await sup.put("/ops/settings").send({ approval: st.approval }), 200);
    const mail = ok<{ html: string; text: string; contacts: { email: string; designation: string | null }[]; withoutEmail: string[] }>(await sup.post(`/mailer/quotation/${id}/preview`).send({ blocks: [{ id: "a", type: "paragraph", text: "Dear client" }, { id: "s", type: "signature" }] }));
    expect(mail.html.indexOf("Note: Terms and conditions")).toBeGreaterThan(mail.html.indexOf("Dear client")); expect(mail.html).toContain("Late fee 2%"); expect(mail.text).toContain("Late fee 2%"); expect(mail.html).not.toContain("Orbit NDA");
    expect(mail.contacts.map((x) => x.email).sort()).toEqual(["carl@papers.example", "pia@papers.example"]); expect(mail.withoutEmail).toEqual(["Nora Nomail"]);
    // A follow-up letter does not repeat them.
    expect((await docs.renderLetter(await user(), id, "Hello")).html).not.toContain("Late fee");

    ok(await sup.post(`${at}/${second}/archive`).send({}), 200); expect((await docs.snapshot(await user(), id, true)).snapshot.terms!.some((t) => t.body.includes("Late fee"))).toBe(true); // an approved quotation keeps what was approved
    const later = await make(sup); await prisma.bid.update({ where: { id: later }, data: { clientId: c } }); await price(sup, later); expect((await docs.snapshot(await user(), later, true)).snapshot.terms!.some((t) => t.body.includes("Late fee"))).toBe(false);
    ok(await sup.post(`${at}/${nda}/archive`).send({}), 200); expect(ok<unknown[]>(await sup.get(at), 200)).toEqual([]);
    expect((await sup.get(`/companies/00000000-0000-4000-8000-000000000000/documents`)).status).toBe(404);
  });
  it("does not print the client's own e-mail as the description", async () => {
    const mail = "Hello, please quote 100 completes in Germany.\nMy boss must not know the price yet."; const id = ok<{ id: string }>(await sup.post("/bids").send({ title: "Pasted study", clientId, category: "quantitative", currency: "USD", specs: [{ country: "DE", values: { sampleSize: 100 } }], request: { source: "PASTE", sourceText: mail, description: mail.replace("\n", " ") } })).id;
    await price(sup, id); expect((await docs.snapshot(await user(), id, true)).text.description).toBe("");
  });
  it("offers the preview as PDF and as Word, and a new PDF when the texts change", async () => {
    const id = await make(admin); await price(admin, id); const get = (q: string) => sup.get(`/bids/${id}/documents/download?${q}`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
    const w = await get("format=docx&theme=ocean"); expect(w.status).toBe(200); expect(w.headers["content-disposition"]).toMatch(/^attachment; filename="BID-.* preview\.docx"$/);
    const zip = await JSZip.loadAsync(w.body as Buffer); const text = async (f: string) => (await zip.file(f)!.async("string")).replace(/<[^>]+>/g, " ");
    expect(await text("word/document.xml")).toMatch(/Terms and conditions/); expect(await text("word/document.xml")).toContain("1,200.00"); expect(await text("word/footer1.xml")).toContain("Preview");
    expect((await get("format=pdf")).headers["content-disposition"]).toContain("preview.pdf"); expect(await prisma.quoteDocument.count({ where: { bidId: id } })).toBe(0); expect((await get("format=exe")).status).toBe(400);
    ok(await admin.post(`/bids/${id}/submit`).send({})); ok(await sup.post(`/bids/${id}/approve`).send({ acknowledgeWarnings: true }));
    const count = () => prisma.quoteDocument.count({ where: { bidId: id } });
    expect((await get("format=pdf")).headers["content-disposition"]).not.toContain("preview"); await get("format=pdf"); expect(await count()).toBe(1);
    const b = await prisma.bid.findUniqueOrThrow({ where: { id } }); await prisma.rfq.update({ where: { id: b.rfqId! }, data: { description: "Added later." } });
    await get("format=pdf"); expect(await count()).toBe(2);
    const done = await JSZip.loadAsync((await get("format=docx")).body as Buffer); expect(await done.file("word/footer1.xml")!.async("string")).not.toContain("Preview");
  });
});
