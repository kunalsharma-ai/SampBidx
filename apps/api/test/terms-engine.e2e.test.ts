import { createServer, type AddressInfo, type Server, type Socket } from "net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** Terms and conditions from the choice on the bid to the PDF at the client: the fourteen situations of the specification. All names are invented. */
type A = ReturnType<typeof agent>;
interface Clause { id: string; ref: string; title: string; body: string; on: boolean; mandatory: boolean; exception?: { by: string } | null }
interface BidTerms { facts: Record<string, string[]>; frozen: boolean; clauses: Clause[]; templates: { name: string; id: string }[]; rules: { name: string }[]; issues: { code: string; block: boolean; text: string }[]; advancePercent: string | null; revision: { from: number; differs: boolean; use: string | null } | null; documents: { id: string; version: number; revision: number; attachmentId: string; mails: { subject: string }[]; clauses: { body: string }[] }[]; exceptions: { id: string; status: string }[]; others: { id: string; name: string }[] }
const prisma = new PrismaClient(); let app: INestApplication, sup: A, admin: A, member: A, tenantId = "", clientId = "", otherId = "", smtp: Server, port = 0; const mails: string[] = [];
const ok = <T = Record<string, never>>(r: { status: number; body: unknown }, status = 201) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body as T; };
const startSmtp = () => { smtp = createServer((s: Socket) => { let data = false, buf = ""; s.write("220 test ESMTP\r\n"); s.on("error", () => undefined); s.on("data", (c) => { buf += c.toString("utf8"); if (data) { const end = buf.indexOf("\r\n.\r\n"); if (end >= 0) { mails.push(buf.slice(0, end)); buf = buf.slice(end + 5); data = false; s.write("250 OK queued\r\n"); } return; } let i; while ((i = buf.indexOf("\r\n")) >= 0) { const cmd = buf.slice(0, 4).toUpperCase(); buf = buf.slice(i + 2); if (cmd === "EHLO" || cmd === "HELO") s.write("250-test\r\n250 OK\r\n"); else if (cmd === "DATA") { data = true; s.write("354 go\r\n"); break; } else if (cmd === "QUIT") { s.write("221 bye\r\n"); s.end(); } else s.write("250 OK\r\n"); } }); }); return new Promise<void>((r) => smtp.listen(0, "127.0.0.1", () => { port = (smtp.address() as AddressInfo).port; r(); })); };
const files = (m: string) => [...new Set([...m.matchAll(/filename="?([^"\r\n;]+)"?/g)].map((x) => x[1]))]; const attached = (m: string) => (m.match(/Content-Disposition: attachment/gi) ?? []).length;

const make = async (o: { category?: string; methodology?: string; client?: string; values?: object; who?: A } = {}) => ok<{ id: string }>(await (o.who ?? sup).post("/bids").send({ title: `Study ${Math.random()}`, clientId: o.client ?? clientId, category: o.category ?? "quantitative", currency: "USD", specs: [{ country: "DE", values: { sampleSize: 100, methodology: o.methodology ?? "Online survey (CAWI)", loi: 10, ir: 40, ...o.values } }] })).id;
const price = async (id: string, o: object = {}, value = "12") => ok(await sup.put(`/bids/${id}/pricing`).send({ lines: [{ id: "l-1", label: "Germany", component: "quantitative", country: "DE", quantity: "100", method: "manual", value }], discounts: [], charges: [], taxes: [], minimumCharge: null, ...o }), 200) as { advance?: { percent: string | null } | null };
const terms = async (id: string, who: A = sup) => ok<BidTerms>(await who.get(`/terms/bids/${id}`), 200); const titles = (t: BidTerms) => t.clauses.filter((c) => c.on).map((c) => c.title); const stops = (t: BidTerms) => t.issues.filter((i) => i.block).map((i) => i.code);
const quotation = (id: string, body: object, who: A = sup) => who.put(`/ops/bids/${id}/quotation`).send(body);
const approve = async (id: string) => { ok(await sup.post(`/bids/${id}/submit`).send({})); ok(await sup.post(`/bids/${id}/approve`).send({ acknowledgeWarnings: true })); };
const send = (id: string, o: object = {}, who: A = sup) => who.post(`/mailer/quotation/${id}/send`).send({ to: ["omar@orbit.example"], subject: "Our quotation", blocks: [{ id: "a", type: "paragraph", text: "Dear Omar" }, { id: "q", type: "quote_tables" }], ...o });
const publish = async (path: string, body: object) => { const c = ok<{ id: string }>(await sup.post(path).send(body)); const kind = path === "/terms" ? "clause" : path.split("/")[2].replace(/s$/, ""); ok(await sup.post(`/terms/items/${kind}/${c.id}/approve`).send({})); return c.id; };
const clause = async (title: string) => prisma.termsDoc.findFirstOrThrow({ where: { tenantId, title } });

beforeAll(async () => {
  await resetDb(); process.env.SMTP_ALLOW_PLAINTEXT = "true"; await startSmtp(); const r = await makeApp(); app = r.app; const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key); const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Northwind Research", slug: "northwind", planId: plan.id, admin: { name: "Rita Admin", email: "rita@n.example" } })).body; tenantId = c.client.id; sup = await signIn(app, c.admin.username, null);
  await prisma.smtpConfig.create({ data: { tenantId, provider: "CUSTOM", host: "127.0.0.1", port, encryption: "STARTTLS", authEnabled: false, fromName: "N", fromEmail: "bids@n.example", status: "CONNECTED", timeoutSec: 5 } });
  const t = (await sup.post("/org/teams").send({ name: "Ops" })).body; const mk = async (name: string, email: string, role: string) => signIn(app, (await sup.post("/org/users").send({ name, email, workspaceId: t.id, role })).body.username, null); admin = await mk("Ada Admin", "ada@n.example", "ADMIN"); member = await mk("Milo Member", "milo@n.example", "MEMBER");
  const client = async (name: string, mail: string) => ok<{ id: string }>(await sup.post("/companies").send({ type: "CLIENT", name, currency: "USD", contacts: [{ name: "Omar Ruiz", email: mail, isPrimary: true }] })).id; clientId = await client("Orbit Foods", "omar@orbit.example"); otherId = await client("Comet Retail", "ines@comet.example");
}, 60_000);
afterAll(async () => { await app.close(); smtp.close(); await prisma.$disconnect(); });

describe("which terms a bid gets", () => {
  it("1. online study: open-ended question and incidence rules, no advance payment", async () => {
    const t = await terms(await make()); expect(titles(t)).toEqual(expect.arrayContaining(["Pricing basis", "Taxes", "Open-ended questions", "Incidence rate"])); expect(titles(t)).not.toContain("Advance payment"); expect(t.advancePercent).toBeNull(); expect(stops(t)).toEqual([]);
    expect(t.clauses.find((c) => c.title === "Full sample and top-up")!.body).toContain("Northwind Research"); expect(JSON.stringify(t.clauses.map((c) => c.body))).not.toMatch(/\{\{|\}\}/);
  });
  it.each([["2. qualitative", "qualitative", "Focus group (FGD)"], ["3. CATI", "quantitative", "Telephone survey (CATI)"], ["4. CAPI", "quantitative", "Face-to-face survey (CAPI)"], ["4. PAPI", "quantitative", "PAPI"]])("%s: 50%% in advance, the same in the price and in the terms", async (_n, category, methodology) => {
    const id = await make({ category, methodology }); const t = await terms(id); expect(titles(t)).toContain("Advance payment"); expect(t.advancePercent).toBe("50"); expect(t.rules).toHaveLength(1);
    expect((await price(id)).advance!.percent).toBe("50"); const d = await terms(id); expect(d.clauses.find((c) => c.title === "Advance payment")!.body).toBe("50% advance payment is required prior to project commencement."); expect(stops(d)).toEqual([]);
    // Another advance in the price does not go to the client beside terms that say 50%.
    await price(id, { advance: null }); expect(stops(await terms(id))).toContain("ADVANCE"); const no = await sup.post(`/bids/${id}/submit`).send({}); expect(no.status).toBe(409); expect(no.body.message).toContain("terms and conditions");
  });
  it("5 and 6. IT and digital marketing get their own terms after a review, never those for Market Research", async () => {
    const id = await make({ category: "other", methodology: "" }); ok(await quotation(id, { termsFacts: { industry: "it-software-development" } }), 200); const first = await terms(id); expect(titles(first)).not.toContain("Respondent incentives"); expect(titles(first)).not.toContain("Open-ended questions"); expect(first.templates.some((t) => t.name.includes("IT"))).toBe(false);
    for (const seedKey of ["it", "dm"]) { const x = await prisma.termsTemplate.findFirstOrThrow({ where: { tenantId, seedKey } }); for (const c of x.clauses as { id: string }[]) if ((await prisma.termsDoc.findUniqueOrThrow({ where: { id: c.id } })).status !== "APPROVED") ok(await sup.post(`/terms/items/clause/${c.id}/approve`).send({})); ok(await sup.post(`/terms/items/template/${x.id}/approve`).send({})); }
    const it1 = await terms(id); expect(it1.templates).toHaveLength(1); expect(titles(it1)).toEqual(expect.arrayContaining(["Rights to the software", "Support after delivery"])); expect(titles(it1)).not.toContain("Advertising budget");
    ok(await quotation(id, { termsFacts: { industry: "digital-marketing" } }), 200); const dm = await terms(id); expect(titles(dm)).toEqual(expect.arrayContaining(["Advertising budget", "Content approval"])); expect(titles(dm)).not.toContain("Rights to the software"); expect(titles(dm)).not.toContain("Respondent incentives");
  });
  it("adds an industry with its own terms without anything being programmed", async () => {
    for (const [kind, key, name] of [["INDUSTRY", "translation", "Translation"], ["SERVICE", "translation.legal", "Legal translation"]]) { await prisma.catalogueEntry.create({ data: { kind, key, name, industryKeys: kind === "SERVICE" ? ["translation"] : [] } }); }
    expect((await sup.get("/terms/meta")).body.areas.map((x: { key: string }) => x.key)).not.toContain("translation"); await prisma.catalogueAccess.createMany({ data: ["translation", "translation.legal"].map((entryKey) => ({ tenantId, entryKey, on: true })) });
    expect((await sup.get("/terms/meta")).body.areas).toContainEqual({ key: "translation", name: "Translation", services: [{ key: "translation.legal", name: "Legal translation" }] });
    const c = await publish("/terms", { title: "Certified copies", body: "Certified copies are charged separately.", apply: "TEMPLATE", section: "Pricing and Costing" }); await publish("/terms/templates", { name: "Translation", when: { match: "all", items: [{ fact: "industry", op: "is", values: ["translation"] }] }, clauses: [{ id: c, on: true }] });
    const id = await make({ category: "other", methodology: "" }); ok(await quotation(id, { termsFacts: { industry: "translation", service: "translation.legal" } }), 200); expect(titles(await terms(id))).toEqual(["Certified copies"]);
    // Chosen on the bid itself, the industry needs no second choice, and one made here does not count.
    const made = await sup.post("/bids").send({ clientId, title: "Contract in three languages", category: "other", currency: "USD", choice: { industryKey: "translation", productKeys: [], services: [{ key: "translation.legal", subs: [] }], fields: {} }, specs: [{ country: "DE", values: { svc: "translation.legal", unit: "Page", sampleSize: 3 } }] });
    ok(made); ok(await quotation(made.body.id, { termsFacts: { industry: "digital-marketing" } }), 200); const t = await terms(made.body.id); expect(titles(t)).toEqual(["Certified copies"]); expect(t.facts).toMatchObject({ industry: ["translation"], service: ["translation.legal"] });
  });
  it("7. several templates together: in order, without repeating a clause, conflicts shown", async () => {
    const pay30 = await publish("/terms", { title: "Payment", body: "Invoices are due within 30 days.", section: "Payment Terms", apply: "TEMPLATE", topics: { payment_days: "30" } }), pay60 = await publish("/terms", { title: "Payment of retail studies", body: "Invoices are due within 60 days.", section: "Payment Terms", apply: "TEMPLATE", topics: { payment_days: "60" } }), tax = (await clause("Taxes")).id;
    const a = await publish("/terms/templates", { name: "Payment A", when: { match: "all", items: [{ fact: "clientIndustry", op: "is", values: ["Nothing like it"] }] }, priority: 10, clauses: [{ id: pay30, on: true }, { id: tax, on: true }] }), b = await publish("/terms/templates", { name: "Payment B", when: { match: "all", items: [{ fact: "clientIndustry", op: "is", values: ["Nothing like it"] }] }, priority: 20, clauses: [{ id: pay60, on: true }] });
    const id = await make(); ok(await quotation(id, { termTemplates: [a, b] }), 200); const t = await terms(id); expect(t.templates.map((x) => x.name).filter((x) => x.startsWith("Payment"))).toEqual(["Payment A", "Payment B"]); expect(titles(t).filter((x) => x === "Taxes")).toHaveLength(1); expect(stops(t)).toContain("CONFLICT");
    await price(id); expect((await sup.post(`/bids/${id}/submit`).send({})).status).toBe(409); ok(await quotation(id, { termTemplates: [a] }), 200); expect(stops(await terms(id))).toEqual([]);
  });
  it("8. client exception: asked with a reason, decided by somebody else, original kept", async () => {
    const id = await make({ category: "qualitative", methodology: "Focus group (FGD)", who: admin }), adv = (await terms(id, admin)).clauses.find((c) => c.title === "Advance payment")!;
    expect((await admin.post(`/terms/bids/${id}/exceptions`).send({ kind: "CHANGE", clauseId: adv.id, body: "30% advance payment is required prior to project commencement.", reason: "" })).status).toBe(400);
    const e = ok<{ id: string }>(await admin.post(`/terms/bids/${id}/exceptions`).send({ kind: "CHANGE", clauseId: adv.id, body: "30% advance payment is required prior to project commencement.", reason: "Framework agreement with Orbit Foods" })).id;
    expect((await terms(id)).clauses.find((c) => c.id === adv.id)!.body).toContain("50%"); expect((await admin.post(`/terms/exceptions/${e}/decide`).send({ approve: true })).status).toBe(403); ok(await sup.post(`/terms/exceptions/${e}/decide`).send({ approve: true, comment: "Agreed" }));
    const t = await terms(id); expect(t.clauses.find((c) => c.id === adv.id)).toMatchObject({ body: "30% advance payment is required prior to project commencement.", exception: { by: "Rita Admin" } }); expect(await prisma.termsException.findUniqueOrThrow({ where: { id: e } })).toMatchObject({ status: "APPROVED", original: { body: "{{advance_percentage}} advance payment is required prior to project commencement." } });
    await price(id, { advance: { type: "percent", value: "30" } }); expect(stops(await terms(id))).toEqual([]);
    // Only this bid changed.
    expect((await terms(await make({ category: "qualitative", methodology: "Focus group (FGD)" }))).clauses.find((c) => c.title === "Advance payment")!.body).toContain("50%");
  });
  it("8. terms for one client only reach that client", async () => {
    const c = await publish("/terms", { category: "client", title: "Comet purchase order", body: "Work starts with a purchase order of Comet Retail.", clientId: otherId }); expect(titles(await terms(await make({ client: otherId })))).toContain("Comet purchase order"); expect(titles(await terms(await make()))).not.toContain("Comet purchase order"); expect((await clause("Comet purchase order")).id).toBe(c);
  });
  it("9. missing terms and missing values stop the quotation", async () => {
    const id = await make(); await price(id); const c = await publish("/terms", { title: "Start of the project", body: "The project starts on {{project_start_date}}." }); expect(stops(await terms(id))).toEqual(["MISSING_VALUE"]); expect((await sup.post(`/bids/${id}/submit`).send({})).status).toBe(409);
    ok(await quotation(id, { termValues: { project_start_date: "15 Jan 2027" } }), 200); const t = await terms(id); expect(stops(t)).toEqual([]); expect(t.clauses.find((x) => x.id === c)!.body).toBe("The project starts on 15 Jan 2027."); ok(await sup.post(`/terms/${c}/archive`).send({}));
    const on = await prisma.termsTemplate.findMany({ where: { tenantId, active: true } }); await prisma.termsTemplate.updateMany({ where: { tenantId }, data: { active: false } }); const bare = await make(); await price(bare); expect(stops(await terms(bare))).toEqual(["NO_TERMS"]); expect((await sup.post(`/bids/${bare}/submit`).send({})).status).toBe(409); await prisma.termsTemplate.updateMany({ where: { id: { in: on.map((x) => x.id) } }, data: { active: true } });
    expect((await sup.post("/terms").send({ title: "Broken", body: "Within {{no_such_thing}}" })).status).toBe(400); expect((await sup.post("/terms").send({ title: "Broken", body: "Within {{client_name" })).status).toBe(400);
  });
});

describe("the terms at the client", () => {
  let bid = "", firstDoc = "";
  it("11. the quotation mail carries the quotation and the terms, each once, and keeps them on record", async () => {
    bid = await make({ category: "qualitative", methodology: "Focus group (FGD)" }); await price(bid); expect((await sup.get(`/terms/bids/${bid}/mail`)).body.attaches).toBe(false); await approve(bid);
    const m = (await sup.get(`/terms/bids/${bid}/mail`)).body; expect(m).toMatchObject({ attaches: true, problem: null, advancePercent: "50" }); expect(m.notice).toMatch(/MSA/); const n = mails.length; ok(await send(bid)); expect(mails).toHaveLength(n + 1);
    expect(attached(mails[n]), files(mails[n]).join()).toBe(2); expect(files(mails[n]).join()).toContain("Quotation v1.pdf"); expect(files(mails[n]).join()).toContain("Terms and"); const t = await terms(bid); expect(t.frozen).toBe(true); expect(t.documents).toHaveLength(1); expect(t.documents[0].mails[0].subject).toBe("Our quotation"); firstDoc = t.documents[0].attachmentId;
    const file = Buffer.from((await prisma.attachment.findUniqueOrThrow({ where: { id: firstDoc } })).data!); expect(file.subarray(0, 5).toString()).toBe("%PDF-"); await expect(prisma.termsDocument.update({ where: { id: t.documents[0].id }, data: { version: 9 } })).rejects.toThrow();
    ok(await send(bid, { subject: "Again" })); expect((await terms(bid)).documents).toHaveLength(1);
  });
  it("11. leaving the terms out needs the right to do so and is written down", async () => {
    const own = await make({ who: admin }); await price(own); await approve(own); { const no = await send(own, { attachTerms: false }, admin); expect(no.status, JSON.stringify(no.body)).toBe(400); expect(JSON.stringify(no.body)).toContain("cannot leave them out"); }; const n = mails.length; const s = ok<{ mayRemove: boolean }>(await sup.get("/terms/meta"), 200) && (await sup.get("/terms/meta")).body.settings; ok(await sup.put("/terms/settings").send({ mayRemove: true }), 200); ok(await send(bid, { attachTerms: false })); expect(files(mails[n]).join()).not.toContain("Terms and"); expect((await send(own, { attachTerms: false }, admin)).status).toBe(400); ok(await sup.put("/terms/settings").send({ mayRemove: s.mayRemove }), 200);
    expect(await prisma.auditLog.count({ where: { tenantId, details: { path: ["terms"], equals: "left out" } } })).toBeGreaterThan(0);
  });
  it("13. a change of the library leaves what was sent alone", async () => {
    const before = await terms(bid), c = await clause("Taxes"); expect((await sup.put(`/terms/${c.id}`).send({ body: "All prices exclude taxes." })).status).toBe(400); ok(await sup.put(`/terms/${c.id}`).send({ body: "All prices exclude taxes.", reason: "Shorter" }), 200);
    const open = await make(); expect((await terms(open)).clauses.find((x) => x.id === c.id)!.body).not.toBe("All prices exclude taxes."); ok(await sup.post(`/terms/${c.id}/approve`).send({})); expect((await terms(open)).clauses.find((x) => x.id === c.id)!.body).toBe("All prices exclude taxes.");
    const after = await terms(bid); expect(after.clauses).toEqual(before.clauses); expect(after.documents.map((d) => d.attachmentId)).toEqual([firstDoc]);
    const h = ok<{ items: { action: string; version: number; before: { body: string }; after: { body: string }; reason: string; by: string }[] }>(await sup.get(`/terms/history?itemId=${c.id}`), 200).items; expect(h[0]).toMatchObject({ action: "APPROVED", version: 2, after: { body: "All prices exclude taxes." }, by: "Rita Admin" }); expect(h[0].reason).toContain("Shorter"); expect(h[0].before.body).toContain("exclusive of GST");
    await expect(prisma.termsChange.deleteMany({ where: { itemId: c.id } })).rejects.toThrow();
  });
  it("10. a revised quotation asks: original terms or the updated ones", async () => {
    ok(await sup.post(`/bids/${bid}/status`).send({ to: "negotiation" })); ok(await sup.post(`/bids/${bid}/status`).send({ to: "revised", reason: "Client wants fewer groups" })); ok(await sup.post(`/bids/${bid}/status`).send({ to: "quotation_prepared" })); const t = await terms(bid); expect(t.revision).toMatchObject({ from: 1, differs: true, use: null }); expect(stops(t)).toEqual(["REVISION"]); await price(bid); expect((await sup.post(`/bids/${bid}/submit`).send({})).status).toBe(409);
    expect((await quotation(bid, { termsBasis: { use: "ORIGINAL", reason: "" } })).status).toBe(400); ok(await quotation(bid, { termsBasis: { use: "ORIGINAL", reason: "Agreed with the client before the change" } }), 200); expect((await terms(bid)).clauses.find((c) => c.title === "Taxes")!.body).toContain("exclusive of GST");
    ok(await quotation(bid, { termsBasis: { use: "UPDATED", reason: "Client accepted the shorter text" } }), 200); expect((await terms(bid)).clauses.find((c) => c.title === "Taxes")!.body).toBe("All prices exclude taxes."); await price(bid, {}, "11"); await approve(bid); ok(await send(bid, { subject: "Revised" }));
    const d = (await terms(bid)).documents; expect(d.map((x) => [x.version, x.revision])).toEqual([[2, 2], [1, 1]]); expect(JSON.stringify(d[1].clauses)).toContain("exclusive of GST"); expect(JSON.stringify(d[0].clauses)).toContain("All prices exclude taxes."); expect((await prisma.attachment.findUniqueOrThrow({ where: { id: firstDoc } })).data).toBeTruthy();
  });
});

describe("vendors and rights", () => {
  it("12. vendor mails carry vendor terms and nothing about the client", async () => {
    expect((await sup.post("/terms").send({ title: "Wrong", body: "For {{client_name}}", audience: "VENDOR" })).body.message).toContain("vendors never see client details");
    await publish("/terms", { title: "Vendor data", body: "{{vendor_name}} deletes personal data after {{request_id}}.", audience: "VENDOR", section: "Data Protection" }); const id = await make({ client: otherId }); await price(id);
    const v = ok<{ id: string }>(await sup.post("/companies").send({ type: "VENDOR", name: "Panel Partner", currency: "USD", contacts: [{ name: "Vera", email: "vera@panel.example", isPrimary: true }] })).id; const n = mails.length;
    const r = ok<{ id: string }>(await sup.post("/procurement/rfqs").send({ bidId: id, title: "Sample for Germany", deadline: new Date(Date.now() + 5 * 86400_000).toISOString(), requirements: [{ country: "DE", audience: "Adults", sampleSize: 100 }] })); ok(await sup.post(`/procurement/rfqs/${r.id}/invite`).send({ vendors: [{ vendorId: v }] })); ok(await sup.post(`/procurement/rfqs/${r.id}/send`).send({}));
    const m = mails.slice(n).find((x) => x.includes("vera@panel.example"))!; expect(m).toBeTruthy(); expect(files(m).join()).toContain("Vendor Terms"); expect(attached(m)).toBe(1); expect(m).not.toContain("Comet Retail");
    const doc = await prisma.termsDocument.findFirstOrThrow({ where: { tenantId, audience: "VENDOR" } }); const words = JSON.stringify(doc.content); expect(words).toContain("Panel Partner deletes personal data"); for (const x of ["Comet", "Orbit", "advance payment", "GST"]) expect(words).not.toContain(x);
    // The other way round neither.
    expect(titles(await terms(id))).not.toContain("Vendor data");
  });
  it("14. everybody sees the terms, only people with the right change or publish them", async () => {
    const c = await clause("Cancellation or postponement"); for (const who of [admin, member]) { expect((await who.get("/terms")).status).toBe(200); expect((await who.post("/terms").send({ title: "Mine", body: "My text" })).status).toBe(403); expect((await who.post("/terms/load-library").send({})).status).toBe(403); expect((await who.post(`/terms/items/clause/${c.id}/duplicate`).send({})).status).toBe(403); expect((await who.put(`/terms/${c.id}`).send({ body: "Weaker", reason: "Easier" })).status).toBe(403); expect((await who.post(`/terms/${c.id}/approve`).send({})).status).toBe(403); expect((await who.put("/terms/settings").send({ required: false })).status).toBe(403); expect((await who.post(`/terms/items/clause/${c.id}/active`).send({ on: false })).status).toBe(403); }
    const id = await make({ who: member }); expect(titles(await terms(id, member))).toContain("Cancellation or postponement"); ok(await quotation(id, { termIds: [] }, member), 200); const t = await terms(id, member); expect(t.clauses.find((x) => x.id === c.id)!.on).toBe(true); expect(titles(t)).not.toContain("Pricing basis");
    expect((await member.get(`/terms/bids/${await make()}`)).status).toBe(404); expect((await member.get("/terms/items/clause/nope")).status).toBe(404);
  });
  it("14. a second person approves sensitive terms where the organisation wants that", async () => {
    ok(await sup.put("/terms/settings").send({ secondPerson: true }), 200); const c = ok<{ id: string }>(await sup.post("/terms").send({ title: "Limit of liability", body: "Liability is limited to the project fee.", section: "Liability", ask: true })).id; expect((await sup.post(`/terms/${c}/approve`).send({})).status).toBe(403); ok(await sup.put("/terms/settings").send({ secondPerson: false }), 200); ok(await sup.post(`/terms/${c}/approve`).send({}));
    expect(await prisma.termsChange.count({ where: { itemId: c } })).toBe(2);
  });
});
