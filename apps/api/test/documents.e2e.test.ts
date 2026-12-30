import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { createServer, Server, Socket } from "net";
import { AddressInfo } from "net";
import { isWorkingTime } from "@sampbidx/core";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";
import { DocumentsService } from "../src/documents/documents.service";

/**
 * Phase 5: templates, signatures, terms, PDF documents, Smart Mailer with quotation tables and scheduling.
 * A tiny in-process SMTP server receives the e-mails so the test checks what is really sent.
 */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication;
let sup: A, mgr: A, ex: A, ex2: A, anon: A;
let tenantId = "", clientId = "", bidId = "", bid2 = "";
let smtp: Server; let smtpPort = 0;
const mails: string[] = [];

function startSmtp() {
  smtp = createServer((s: Socket) => {
    let data = false; let buf = "";
    s.write("220 test ESMTP\r\n");
    s.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      if (data) {
        const end = buf.indexOf("\r\n.\r\n");
        if (end >= 0) { mails.push(buf.slice(0, end)); buf = buf.slice(end + 5); data = false; s.write("250 OK queued\r\n"); }
        return;
      }
      let i;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO" || cmd === "HELO") s.write("250-test\r\n250 OK\r\n");
        else if (cmd === "DATA") { data = true; s.write("354 go\r\n"); break; }
        else if (cmd === "QUIT") { s.write("221 bye\r\n"); s.end(); }
        else s.write("250 OK\r\n");
      }
    });
  });
  return new Promise<void>((r) => smtp.listen(0, "127.0.0.1", () => { smtpPort = (smtp.address() as AddressInfo).port; r(); }));
}

async function approvedBid(title: string) {
  const id = (await mgr.post("/bids").send({ title, clientId, category: "mixed", countries: ["IN", "GB"] })).body.id;
  await mgr.put(`/bids/${id}/countries`).send({ countries: [
    { country: "GB", values: { sampleSize: 4, methodology: "Focus groups", sessions: 4, duration: 90 }, overridden: [], locked: false },
    { country: "IN", values: { sampleSize: 500, loi: 15, ir: 40, audience: "Adults 18-45" }, overridden: [], locked: false },
  ] });
  const lines = [
    { id: "q-in", label: "India completes", component: "quantitative", country: "IN", quantity: "500", method: "manual", value: "6.00" },
    { id: "ql-gb", label: "Focus groups", component: "qualitative", country: "GB", quantity: "4", method: "manual", value: "2500" },
  ];
  const p = await mgr.put(`/bids/${id}/pricing`).send({ lines, discounts: [], charges: [], taxes: [{ label: "VAT", rate: "20" }] });
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  const sb = await mgr.post(`/bids/${id}/submit`).send({}); expect(sb.status, JSON.stringify(sb.body)).toBe(201);
  const ap = await sup.post(`/bids/${id}/approve`).send({ acknowledgeWarnings: true });
  expect(ap.status, JSON.stringify(ap.body)).toBe(201);
  return id;
}

beforeAll(async () => {
  await resetDb();
  process.env.SMTP_ALLOW_PLAINTEXT = "true";
  await startSmtp();
  const r = await makeApp();
  app = r.app;
  const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Docs One", slug: "docs-one", planId: plan.id, admin: { name: "Dana Admin", email: "dana@d1.example" } })).body;
  tenantId = c.client.id;
  sup = await signIn(app, c.admin.username, null);
  const m = (await sup.post("/org/teams").send({ name: "Ops" })).body;
  const e = (await sup.post("/org/teams").send({ name: "Desk", parentId: m.id })).body;
  const mk = async (name: string, email: string, ws: string) => { const u = (await sup.post("/org/users").send({ name, email, workspaceId: ws, role: [m.id].includes(ws) ? "ADMIN" : "MEMBER" })).body; return signIn(app, u.username, null); };
  mgr = await mk("Mona Manager", "mona@d1.example", m.id);
  ex = await mk("Eddie Exec", "eddie@d1.example", e.id);
  ex2 = await mk("Erin Exec", "erin@d1.example", e.id);
  anon = agent(app);
  clientId = (await mgr.post("/companies").send({ type: "CLIENT", name: "Orbit Foods", currency: "USD", contacts: [{ name: "Omar Ruiz", email: "omar@orbit.example", isPrimary: true }] })).body.id;
  bidId = await approvedBid("Orbit snacks study");
});

afterAll(async () => {
  await app.close();
  smtp.close();
  await prisma.$disconnect();
});

describe("Template studio", () => {
  let tid = "";
  it("offers the pre-built library and starts templates from it", async () => {
    const lib = (await mgr.get("/templates/library")).body;
    expect(lib.emailStyles.length).toBeGreaterThanOrEqual(18);
    expect(lib.visualStyles.length).toBe(12);
    expect(lib).toMatchObject({ defaultPdfTheme: "aurora" });
    const t = await mgr.post("/templates/duplicate").send({ fromStyle: "professional", name: "Orbit standard", visual: "executive_premium" });
    expect(t.status).toBe(201);
    tid = t.body.id;
    expect((await ex.post("/templates/duplicate").send({ fromStyle: "short" })).status).toBe(403); // executives can view, not edit
  });

  it("previews with the real approved quotation", async () => {
    const t = (await mgr.get(`/templates/${tid}`)).body;
    const p = await mgr.post("/templates/preview").send({ blocks: t.blocks, visual: t.visual, bidId });
    expect(p.status).toBe(201);
    expect(p.body.usingBid).toMatch(/^BID-/);
    expect(p.body.html).toContain("3,000.00");
    expect(p.body.html).toContain("10,000.00");
    expect(p.body.html).toContain("Omar Ruiz");
  });

  it("versions, approves, rolls back and sets defaults", async () => {
    expect((await mgr.post(`/templates/${tid}/default`)).status).toBe(403); // needs full access
    expect((await mgr.post(`/templates/${tid}/submit`)).status).toBe(201);
    expect((await mgr.post(`/templates/${tid}/approve`).send({})).status).toBe(403);
    expect((await sup.post(`/templates/${tid}/approve`).send({})).body.status).toBe("APPROVED");
    const ed = await mgr.put(`/templates/${tid}`).send({ subject: "Changed {{bid_ref}}" });
    expect(ed.body.status).toBe("DRAFT");
    expect(ed.body.version).toBe(2);
    expect((await sup.post(`/templates/${tid}/rollback`).send({ version: 1 })).body.subject).toContain("Quotation");
    expect((await mgr.post(`/templates/${tid}/favorite`)).body.favorite).toBe(true);
    const exp = await mgr.get(`/templates/${tid}/export`);
    const imp = await mgr.post("/templates/import").send(JSON.parse(exp.text));
    expect(imp.status).toBe(201);
  });

  it("keeps personal signatures private and restricts company signatures", async () => {
    const s = await ex.post("/templates").send({ kind: "SIGNATURE", name: "Eddie", style: "photo_left", signature: { name: "Eddie Exec", designation: "Bid Executive", email: "eddie@d1.example" } });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    expect((await ex.post(`/templates/${s.body.id}/approve`).send({})).body.status).toBe("APPROVED"); // own signature
    expect((await ex2.get(`/templates/${s.body.id}`)).status).toBe(404);
    expect((await ex.post("/templates").send({ kind: "SIGNATURE", name: "Corp", style: "classic", scope: "COMPANY", signature: { name: "Docs One" } })).status).toBe(403);
    const co = await sup.post("/templates").send({ kind: "SIGNATURE", name: "Corp", style: "promo", scope: "COMPANY", signature: { name: "Docs One team", bannerUrl: "https://cdn.example/banner.png", bannerHref: "https://docs-one.example/launch" } });
    await sup.post(`/templates/${co.body.id}/approve`).send({});
    const click = await anon.get(`/public/sig/${co.body.id}/click`).redirects(0);
    expect(click.status).toBe(302);
    expect(click.headers.location).toBe("https://docs-one.example/launch");
  });

  it("serves only real images as public assets", async () => {
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
    const a = await mgr.post("/templates/assets").send({ name: "logo.png", mime: "image/png", dataBase64: png });
    expect(a.status).toBe(201);
    expect((await anon.get(`/public/assets/${a.body.id}`)).headers["content-type"]).toContain("image/png");
    expect((await mgr.post("/templates/assets").send({ name: "x.png", mime: "image/png", dataBase64: Buffer.from("<script>").toString("base64") })).status).toBe(400);
    expect((await mgr.post("/templates/assets").send({ name: "x.svg", mime: "image/svg+xml", dataBase64: "PHN2Zz4=" })).status).toBe(400);
  });
});

describe("Terms library", () => {
  it("loads pre-built terms, locks mandatory clauses and flags conflicts", async () => {
    expect((await mgr.post("/terms/load-library")).status).toBe(403);
    const l = await sup.post("/terms/load-library");
    expect(l.body.added).toBeGreaterThan(10);
    expect((await sup.post("/terms/load-library")).body.added).toBe(0);
    const items = (await sup.get("/terms")).body.items as { id: string; mandatory: boolean; category: string; title: string }[];
    for (const i of items.filter((x) => ["quantitative", "qualitative", "mixed"].includes(x.category))) await sup.post(`/terms/${i.id}/approve`);
    const mand = items.find((i) => i.mandatory)!;
    expect((await mgr.put(`/terms/${mand.id}`).send({ body: "weaker" })).status).toBe(403);
    expect((await mgr.post(`/terms/${mand.id}/archive`).send({})).status).toBe(403);
    const fb = (await mgr.get(`/terms/for-bid/${bidId}`)).body;
    expect(fb.categories).toEqual(["quantitative", "qualitative", "mixed"]);
    expect(fb.items.length).toBeGreaterThan(5);
    const cl = await sup.post("/terms").send({ category: "client", title: "Orbit payment", body: "Orbit pays in 60 days.", clientId, topics: { payment_days: "60" } });
    await sup.post(`/terms/${cl.body.id}/approve`);
    // The approved quotation keeps its terms. On a new one, two mandatory clauses that say something else than the client's clause are shown and stop it.
    expect((await mgr.get(`/terms/for-bid/${bidId}`)).body.items.some((c: { title: string }) => c.title === "Orbit payment")).toBe(false);
    const fresh = (await mgr.post("/bids").send({ title: "Fresh", clientId, category: "mixed", countries: ["IN"] })).body.id;
    const f = (await mgr.get(`/terms/for-bid/${fresh}`)).body; expect(f.conflicts.some((c: { topic: string }) => c.topic === "payment_days")).toBe(true); expect(f.issues.some((x: { code: string; block: boolean }) => x.code === "CONFLICT" && x.block)).toBe(true);
    // Published as the replacement of both, it settles the matter.
    const pay = items.filter((x) => x.title === "Payment" && ["quantitative", "qualitative"].includes(x.category)).map((x) => x.id);
    expect((await sup.put(`/terms/${cl.body.id}`).send({ replaces: pay, reason: "Agreed with Orbit" })).status).toBe(200); expect((await sup.post(`/terms/${cl.body.id}/approve`)).status).toBe(201);
    expect((await mgr.get(`/terms/for-bid/${fresh}`)).body.issues.filter((x: { block: boolean }) => x.block)).toEqual([]);
  });
});

describe("PDF documents", () => {
  let ref = "";
  it("generates an immutable PDF from the approved snapshot and verifies it publicly without prices", async () => {
    const draft = (await mgr.post("/bids").send({ title: "Not approved", clientId, category: "quantitative" })).body.id;
    expect((await mgr.post(`/bids/${draft}/documents`).send({})).status).toBe(409);
    const g = await mgr.post(`/bids/${bidId}/documents`).send({ type: "QUOTATION", theme: "executive", layout: "country_wise", summary: "Two-market study.", timeline: "Three weeks of fieldwork." });
    expect(g.status, JSON.stringify(g.body)).toBe(201);
    ref = g.body.ref;
    const f = await mgr.get(`/files/${g.body.attachmentId}`);
    expect(f.status).toBe(200);
    expect(Buffer.from(f.body).subarray(0, 4).toString()).toBe("%PDF");
    const v = await anon.get(`/public/documents/${ref}`);
    expect(v.body).toMatchObject({ ref, current: true, version: 1 });
    expect(JSON.stringify(v.body)).not.toMatch(/3000|10000|grand/i);
    const list = (await mgr.get(`/bids/${bidId}/documents`)).body;
    expect(list[0].current).toBe(true);
  });
});

describe("Smart Mailer", () => {
  it("refuses to pretend an e-mail was sent when SMTP is not configured", async () => {
    const r = await mgr.post(`/mailer/quotation/${bidId}/send`).send({ to: ["omar@orbit.example"], subject: "Quote", blocks: [{ id: "a", type: "quote_tables" }] });
    expect(r.status).toBe(400);
    expect((await prisma.emailLog.findFirst({ where: { tenantId }, orderBy: { createdAt: "desc" } }))?.status).toBe("FAILED");
  });

  it("sends the quotation table in the body and the PDF from the same snapshot", async () => {
    await prisma.smtpConfig.create({ data: { tenantId, provider: "CUSTOM", host: "127.0.0.1", port: smtpPort, encryption: "STARTTLS", authEnabled: false, fromName: "Docs One", fromEmail: "bids@d1.example", status: "CONNECTED", timeoutSec: 5 } });
    const pv = await mgr.post(`/mailer/quotation/${bidId}/preview`).send({ blocks: [{ id: "p", type: "paragraph", text: "Dear {{contact_name}}," }, { id: "t", type: "quote_tables" }, { id: "s", type: "signature" }] });
    expect(pv.body.contacts[0]).toMatchObject({ email: "omar@orbit.example", defaultTo: true });
    const s = await mgr.post(`/mailer/quotation/${bidId}/send`).send({ to: ["omar@orbit.example"], subject: "Quotation", blocks: [{ id: "p", type: "paragraph", text: "Dear {{contact_name}}," }, { id: "t", type: "quote_tables" }] });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    const raw = mails.at(-1)!;
    expect(raw).toMatch(/application\/pdf/);
    expect(raw.replace(/=\r\n/g, "")).toContain("3,000.00");
    expect((await mgr.get(`/bids/${bidId}`)).body.status).toBe("quotation_sent");
  });

  it("keeps a draft of the e-mail with the bid until it is sent, and refuses text that is still open", async () => {
    const id = await approvedBid("Orbit draft study"); const url = `/mailer/quotation/${id}`;
    const blocks = [{ id: "p", type: "paragraph", text: "Dear {{contact_name}}, see {{project_code_x}}." }, { id: "t", type: "quote_tables" }];
    expect((await mgr.get(`${url}/draft`)).body.draft).toBeNull();
    const kept = { source: "", subject: "Offer for you", blocks, visual: "plain", signatureId: null, to: ["omar@orbit.example"], cc: [], bcc: [], attachPdf: true, pdfTheme: null };
    expect((await mgr.put(`${url}/draft`).send(kept)).status).toBe(200); expect((await mgr.get(`${url}/draft`)).body.draft).toMatchObject({ data: { subject: "Offer for you", visual: "plain" }, by: "Mona Manager" });
    expect((await mgr.post(`${url}/preview`).send({ blocks })).body.missing).toEqual(["project_code_x"]);
    const n = mails.length; const bad = await mgr.post(`${url}/send`).send({ to: ["omar@orbit.example"], subject: "Offer", blocks });
    expect(bad.status, JSON.stringify(bad.body)).toBe(400); expect(mails.length).toBe(n);
    expect((await mgr.get(`/bids/${id}`)).body.status).not.toBe("quotation_sent");
    // Without logo and colours, the price table and the PDF still go out, and the draft is gone.
    const good = await mgr.post(`${url}/send`).send({ to: ["omar@orbit.example"], subject: "Offer", visual: "plain", blocks: [{ ...blocks[0], text: "Dear {{contact_name}}," }, blocks[1]] });
    expect(good.status, JSON.stringify(good.body)).toBe(201); expect(mails.at(-1)).toMatch(/application\/pdf/); expect(mails.at(-1)!.replace(/=\r\n/g, "")).toContain("3,000.00");
    expect((await mgr.get(`${url}/draft`)).body.draft).toBeNull();
  });

  it("puts the quotation PDF on an ordinary e-mail with a price, and leaves logo and colours out on request", async () => {
    const c = await mgr.get(`/bids/${bidId}/compose`); expect(c.body.quotation).toBe(true);
    const msg = { action: "send", bidId, to: "omar@orbit.example", subject: "Updated offer", html: "<p>Our price is attached.</p>", attachQuotation: true, idempotencyKey: "pdf-on-mail-1" };
    const a = await mgr.post("/mail/messages").send(msg); expect(a.status, JSON.stringify(a.body)).toBe(200); expect(mails.at(-1)).toMatch(/application\/pdf/);
    const b = await mgr.post("/mail/messages").send({ ...msg, attachQuotation: false, branding: false, idempotencyKey: "pdf-on-mail-2" }); expect(b.status, JSON.stringify(b.body)).toBe(200);
    expect(mails.at(-1)).not.toMatch(/application\/pdf/); expect(mails.at(-1)).not.toMatch(/<img/i);
    // Never the quotation of a bid that has no approved price
    const open = (await mgr.post("/bids").send({ title: "No price yet", clientId, category: "mixed", countries: ["IN"] })).body.id;
    expect((await mgr.post("/mail/messages").send({ ...msg, bidId: open, idempotencyKey: "pdf-on-mail-3" })).status).toBeGreaterThanOrEqual(400);
  });

  it("blocks unknown and suppressed recipients", async () => {
    // Without the right to add contacts only the client's own people can be written to; with it a typed address is accepted, also with "+".
    const mona = await prisma.user.findFirstOrThrow({ where: { email: "mona@d1.example" } }); const contacts = async (level: string) => expect((await sup.post("/org/users/access").send({ userIds: [mona.id], access: { client_contacts: { level, visibility: "visible" } } })).status).toBe(200);
    const typed = () => mgr.post(`/mailer/quotation/${bidId}/send`).send({ to: ["name+bid@else.example"], subject: "Q", blocks: [{ id: "t", type: "quote_tables" }] });
    await contacts("view"); const no = await typed(); expect(no.status).toBe(400); expect(no.body.message).toContain("name+bid@else.example");
    await contacts("full"); const yes = await typed(); expect(yes.status, JSON.stringify(yes.body)).toBe(201); expect(mails.at(-1)).toMatch(/^To: .*name\+bid@else\.example/m);
    expect((await mgr.post("/mailer/suppressions").send({ email: "omar@orbit.example" })).status).toBe(403);
    await sup.post("/mailer/suppressions").send({ email: "omar@orbit.example", reason: "Unsubscribed" });
    expect((await mgr.post(`/mailer/quotation/${bidId}/send`).send({ to: ["omar@orbit.example"], subject: "Q", blocks: [{ id: "t", type: "quote_tables" }] })).status).toBe(409);
    const list = (await sup.get("/mailer/suppressions")).body;
    await sup.delete(`/mailer/suppressions/${list[0].id}`);
  });
});

describe("PDF designs, logos and follow-up letters", () => {
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
  const plain = (raw: string) => raw.replace(/=\r\n/g, "").replace(/=3D/g, "=");

  it("stores small PNG or JPEG logos for the organisation and the client, and nothing else", async () => {
    const own = await sup.put("/org/logo").send({ dataBase64: png });
    expect(own.status, JSON.stringify(own.body)).toBe(200);
    const client = await mgr.put(`/companies/${clientId}/logo`).send({ dataBase64: png });
    expect(client.body.logoUrl).toMatch(/^\/api\/public\/assets\//);
    expect((await anon.get(client.body.logoUrl.replace("/api", ""))).headers).toMatchObject({ "content-type": "image/png", "cross-origin-resource-policy": "cross-origin" });
    expect((await mgr.put(`/companies/${clientId}/logo`).send({ dataBase64: Buffer.from("<svg onload=alert(1)>").toString("base64") })).status).toBe(400);
    expect((await sup.put("/org/logo").send({ dataBase64: "A".repeat(600_000) })).status).toBe(400);
    expect((await ex.put("/org/logo").send({ dataBase64: png })).status).toBe(403);
    // Saving the client or the branding form again keeps the uploaded address.
    expect((await mgr.patch(`/companies/${clientId}`).send({ logoUrl: client.body.logoUrl })).status).toBe(200);
    expect((await sup.put("/org/settings").send({ branding: { logoUrl: own.body.logoUrl, address: "12 Lake Road", phone: "+91 11 5550 0148", email: "bids@d1.example" }, settings: { pdfTheme: "ocean" } })).status).toBe(200);
    expect((await sup.put("/org/settings").send({ branding: { logoUrl: "javascript:alert(1)" } })).status).toBe(400);
    expect((await sup.put("/org/settings").send({ settings: { pdfTheme: "nope" } })).status).toBe(400);
  });

  it("makes every design as a small PDF with both logos", async () => {
    const lib = (await mgr.get("/templates/library")).body;
    expect(lib.defaultPdfTheme).toBe("ocean");
    for (const t of lib.pdfThemes) {
      const g = await mgr.post(`/bids/${bidId}/documents`).send({ theme: t.key, remarks: "Weekly progress report." });
      expect(g.status, t.key).toBe(201);
      const f = await mgr.get(`/files/${g.body.attachmentId}`);
      const b = Buffer.from(f.body);
      expect(b.subarray(0, 4).toString()).toBe("%PDF");
      expect(b.length, t.key).toBeLessThan(100_000);
      expect(b.toString("latin1").match(/\/Subtype \/Image/g)?.length ?? 0, t.key).toBeGreaterThanOrEqual(2);
      expect(b.toString("latin1").match(/\/Type \/Page\b(?!s)/g)!.length).toBeLessThanOrEqual(4);
    }
    const std = await mgr.post(`/bids/${bidId}/documents`).send({});
    expect(std.body.theme).toBe("ocean");
  });

  it("never loads a logo from another address", async () => {
    const kept = (await prisma.company.findUniqueOrThrow({ where: { id: clientId } })).logoUrl;
    const real = globalThis.fetch; const seen: string[] = [];
    globalThis.fetch = (async (u: unknown) => { seen.push(String(u)); throw new Error("no"); }) as typeof fetch;
    try {
      await mgr.patch(`/companies/${clientId}`).send({ logoUrl: "http://169.254.169.254/logo.png" });
      expect((await mgr.post(`/bids/${bidId}/documents`).send({ theme: "royal" })).status).toBe(201);
    } finally { globalThis.fetch = real; }
    expect(seen).toEqual([]);
    await mgr.patch(`/companies/${clientId}`).send({ logoUrl: kept });
  });

  it("sends the chosen design and carries both logos inside the message", async () => {
    const s = await mgr.post(`/mailer/quotation/${bidId}/send`).send({ to: ["omar@orbit.example"], subject: "Royal", pdfTheme: "royal", blocks: [{ id: "p", type: "paragraph", text: "Hello" }, { id: "t", type: "quote_tables" }] });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    const raw = plain(mails.at(-1)!);
    expect(raw).toContain("application/pdf");
    expect(raw.match(/src="cid:[0-9a-f-]{36}@sampbidx"/g)?.length).toBeGreaterThanOrEqual(2);
    expect(raw).not.toContain("/api/public/assets/");
  });

  it("shows the approved price table and the PDF in a client follow-up", async () => {
    const step = { after: 3, unit: "days", subject: "Any news on {{project_name}}?", body: "Dear {{contact_name}},\n\nAny news?\n\nKind regards,\n{{sender_name}}", prices: true, attachPdf: true, visual: "ocean_breeze" };
    const pv = await mgr.post("/followups/preview").send({ bidId, step });
    expect(pv.status, JSON.stringify(pv.body)).toBe(201);
    expect(pv.body).toMatchObject({ prices: true, subject: "Any news on Orbit snacks study?" });
    expect(pv.body.html).toContain("3,000.00");
    expect(pv.body.html).toContain("Fifteen thousand six hundred Dollars");
    expect(pv.body.html.indexOf("Grand total")).toBeLessThan(pv.body.html.indexOf("Kind regards"));
    const off = await mgr.post("/followups/preview").send({ bidId, step: { ...step, prices: false } });
    expect(off.body.prices).toBe(false);
    expect(off.body.html).not.toContain("3,000.00");
    const q = await mgr.post("/followups").send({ bidId, steps: [step], maxAttempts: 1 });
    expect(q.status, JSON.stringify(q.body)).toBe(201);
    expect((await mgr.patch(`/followups/${q.body.id}`).send({ action: "send_now" })).status).toBe(200);
    const raw = plain(mails.at(-1)!);
    expect(raw).toContain("3,000.00");
    expect(raw).toContain("application/pdf");
  });

  it("keeps prices out of follow-ups for people who may not see them, and out when the figures are no longer approved", async () => {
    const step = { after: 1, unit: "days", subject: "Hello", body: "Dear client", prices: true };
    const bid = await prisma.bid.findUniqueOrThrow({ where: { id: bidId } });
    const mona = await prisma.user.findFirstOrThrow({ where: { email: "mona@d1.example" } });
    await prisma.user.update({ where: { id: mona.id }, data: { access: { view_selling: "none" } } });
    const hidden = await mgr.post("/followups/preview").send({ bidId, step });
    expect(hidden.body.prices).toBe(false);
    expect(hidden.body.html).not.toContain("3,000.00");
    await prisma.user.update({ where: { id: mona.id }, data: { access: mona.access ?? {} } });
    expect((await mgr.post("/followups/preview").send({ bidId, step })).body.prices).toBe(true);
    await prisma.bid.update({ where: { id: bidId }, data: { quoteDetails: { notes: "changed" } } });
    const changed = await mgr.post("/followups/preview").send({ bidId, step });
    expect(changed.body.prices).toBe(false);
    expect(changed.body.html).not.toContain("3,000.00");
    await prisma.bid.update({ where: { id: bidId }, data: { quoteDetails: bid.quoteDetails ?? {} } });
  });
});

describe("Bid scheduling", () => {
  it("schedules automatically inside working hours in the tenant time zone", async () => {
    expect((await sup.put("/schedule/rules").send({ timezone: "Asia/Kolkata", workingDays: [1, 2, 3, 4, 5], startHour: 10, endHour: 17, holidays: [], weekendRule: "next_working_day" })).status).toBe(200);
    bid2 = await approvedBid("Orbit wave 2");
    const r = await mgr.post(`/mailer/quotation/${bid2}/send`).send({ to: ["omar@orbit.example"], subject: "Wave 2", blocks: [{ id: "t", type: "quote_tables" }], when: "auto" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(isWorkingTime(new Date(r.body.sendAt), { timezone: "Asia/Kolkata", workingDays: [1, 2, 3, 4, 5], startHour: 10, endHour: 17, holidays: [] })).toBe(true);
    expect((await mgr.get(`/bids/${bid2}`)).body.status).toBe("scheduled");
    const id = r.body.id;
    expect((await mgr.patch(`/schedule/${id}`).send({ action: "pause" })).status).toBe(200);
    expect((await mgr.patch(`/schedule/${id}`).send({ action: "resume" })).status).toBe(200);
    expect((await mgr.patch(`/schedule/${id}`).send({ action: "reschedule", sendAt: new Date(Date.now() - 86400000).toISOString() })).status).toBe(400);
  });

  it("never sends a quotation that changed after scheduling", async () => {
    const job = await prisma.scheduledSend.findFirstOrThrow({ where: { bidId: bid2 } });
    // Defence in depth: even if pricing data changes by another route, the job revalidates and is blocked
    const b = await prisma.bid.findUniqueOrThrow({ where: { id: bid2 } });
    await prisma.bid.update({ where: { id: bid2 }, data: { pricingResult: { ...(b.pricingResult as object), grandTotal: "1.00" } } });
    const before = mails.length;
    await app.get(DocumentsService).runDue(new Date(job.sendAt.getTime() + 1000));
    const after = await prisma.scheduledSend.findUniqueOrThrow({ where: { id: job.id } });
    expect(after.status).toBe("BLOCKED");
    expect(after.lastError).toMatch(/approved/i);
    expect(mails.length).toBe(before);
    await prisma.bid.update({ where: { id: bid2 }, data: { pricingResult: b.pricingResult as object } });
  });

  it("cancels pending e-mails when a scheduled bid is taken back", async () => {
    const id = await approvedBid("Orbit wave 4");
    const r = await mgr.post(`/mailer/quotation/${id}/send`).send({ to: ["omar@orbit.example"], subject: "Wave 4", blocks: [{ id: "t", type: "quote_tables" }], when: "at", sendAt: new Date(Date.now() + 3600_000).toISOString() });
    expect(r.status).toBe(201);
    expect((await mgr.post(`/bids/${id}/status`).send({ to: "approved" })).status).toBe(201);
    expect((await prisma.scheduledSend.findUniqueOrThrow({ where: { id: r.body.id } })).status).toBe("CANCELLED");
  });

  it("sends a due job after revalidation", async () => {
    const id = await approvedBid("Orbit wave 3");
    const r = await mgr.post(`/mailer/quotation/${id}/send`).send({ to: ["omar@orbit.example"], subject: "Wave 3", blocks: [{ id: "t", type: "quote_tables" }], when: "at", sendAt: new Date(Date.now() + 120_000).toISOString(), attachPdf: false });
    const before = mails.length;
    await app.get(DocumentsService).runDue(new Date(new Date(r.body.sendAt).getTime() + 1000));
    expect((await prisma.scheduledSend.findUniqueOrThrow({ where: { id: r.body.id } })).status).toBe("SENT");
    expect(mails.length).toBe(before + 1);
    const list = (await mgr.get("/schedule")).body.items;
    expect(list.length).toBeGreaterThanOrEqual(2);
  });
});
