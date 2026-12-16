import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { createServer, Server, Socket } from "net";
import { AddressInfo } from "net";
import { isWorkingTime } from "@sampbidx/core";
import { agent, makeApp, resetDb, signIn } from "./helpers";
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
  expect((await mgr.post(`/bids/${id}/submit`).send({})).status).toBe(201);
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
  const owner = await signIn(app, "bids@frequentresearch.com", r.ownerTempPassword as string, true, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { managerWorkspaces: 2, executiveWorkspaces: 4, users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Docs One", slug: "docs-one", planId: plan.id, admin: { name: "Dana Admin", email: "dana@d1.example" } })).body;
  tenantId = c.client.id;
  sup = await signIn(app, c.credentials.username, c.credentials.temporaryPassword);
  const m = (await sup.post("/workspace/workspaces").send({ type: "MANAGER", name: "Ops" })).body;
  const e = (await sup.post("/workspace/workspaces").send({ type: "EXECUTIVE", name: "Desk", parentId: m.id })).body;
  const mk = async (name: string, email: string, ws: string) => { const u = (await sup.post("/workspace/users").send({ name, email, workspaceId: ws })).body; return signIn(app, u.username, u.temporaryPassword); };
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
    expect(lib.visualStyles.length).toBe(10);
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
    expect(p.body.html).toContain("3000.00");
    expect(p.body.html).toContain("10000.00");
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
    expect((await mgr.get(`/terms/for-bid/${bidId}`)).body.conflicts.some((c: { topic: string }) => c.topic === "payment_days")).toBe(true);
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
    expect(raw.replace(/=\r\n/g, "")).toContain("3000.00");
    expect((await mgr.get(`/bids/${bidId}`)).body.status).toBe("quotation_sent");
  });

  it("blocks unknown and suppressed recipients", async () => {
    expect((await mgr.post(`/mailer/quotation/${bidId}/send`).send({ to: ["stranger@else.example"], subject: "Q", blocks: [{ id: "t", type: "quote_tables" }] })).status).toBe(400);
    expect((await mgr.post("/mailer/suppressions").send({ email: "omar@orbit.example" })).status).toBe(403);
    await sup.post("/mailer/suppressions").send({ email: "omar@orbit.example", reason: "Unsubscribed" });
    expect((await mgr.post(`/mailer/quotation/${bidId}/send`).send({ to: ["omar@orbit.example"], subject: "Q", blocks: [{ id: "t", type: "quote_tables" }] })).status).toBe(409);
    const list = (await sup.get("/mailer/suppressions")).body;
    await sup.delete(`/mailer/suppressions/${list[0].id}`);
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
