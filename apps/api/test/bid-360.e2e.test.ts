import { createServer, type AddressInfo, type Server } from "net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** The 360° dashboard of one bid: recorded facts only, and nothing a person may not see. */
type A = ReturnType<typeof agent>;
interface Step { key: string; state: string; person: { name: string } | null; at: string | null; note: string | null }
interface Over { see: Record<string, boolean>; money: boolean; head: Record<string, never> & { amount: { value: string | null } | null; executive: { name: string; email: string | null } | null; managers: { name: string }[]; statusLabel: string; clock: object | null; sender: object }; spec: Record<string, unknown> | null; commercial: Record<string, never> | null; email: { quotation: { status: string; sender: string; to: string[]; bcc: string[]; hiddenCopies: number } | null; lastSent: { status: string } | null; replies: number } | null; team: { members: { name: string; role: string }[]; createdBy: { name: string } | null } | null; ownership: { steps: { key: string; person: { name: string } | null; note: string | null }[] } | null; progress: { percent: number; steps: Step[] } | null; followups: { next: object | null; open: number } | null; outcome: Record<string, never> | null }
const prisma = new PrismaClient(); let smtp: Server; let refuse = false; let bytes = 0;
let app: INestApplication; let sup: A; let mgr: A; let mia: A; let max: A; let stranger: A; let clientId = ""; let bidId = ""; let rfqId = ""; let miaId = ""; let maxId = ""; let tenantId = "";
const ok = <T = Record<string, never>>(r: { status: number; body: unknown }, status = 200) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body as T; };
const open = async (a: A, id = bidId) => ok<Over>(await a.get(`/bids/${id}/360`)); const step = (o: Over, k: string) => o.progress!.steps.find((s) => s.key === k)!; const owner = (o: Over, k: string) => o.ownership!.steps.find((s) => s.key === k)!;
const log = async (a: A, q = "") => ok<{ total: number; items: { what: string; group: string; at: string; detail: string | null; person: { id: string | null; name: string } }[]; people: { id: string; name: string }[]; counts: Record<string, number> }>(await a.get(`/bids/${bidId}/360/activity?pageSize=100${q}`));
const access = (id: string, a: Record<string, string>) => sup.post("/org/users/access").send({ userIds: [id], access: Object.fromEntries(Object.entries(a).map(([k, level]) => [k, { level, visibility: level === "none" ? "hidden" : "visible" }])) });
const send = (a: A) => a.post(`/mailer/quotation/${bidId}/send`).send({ to: ["ana@orbit.example"], subject: "Our quotation", blocks: [{ id: "t", type: "quote_tables" }], attachPdf: true });

/** A mail server that takes or refuses recipients. */
const mailServer = () => new Promise<number>((done) => { smtp = createServer((s) => { let data = false, buf = ""; s.on("error", () => undefined); s.write("220 test ESMTP\r\n"); s.on("data", (c) => { buf += c.toString(); bytes += c.length; for (;;) { if (data) { const e = buf.indexOf("\r\n.\r\n"); if (e < 0) return; buf = buf.slice(e + 5); data = false; s.write("250 OK queued\r\n"); continue; } const i = buf.indexOf("\r\n"); if (i < 0) return; const l = buf.slice(0, i).toUpperCase(); buf = buf.slice(i + 2); if (l.startsWith("DATA")) { data = true; s.write("354 go\r\n"); } else if (l.startsWith("RCPT") && refuse) s.write("550 5.1.1 No such mailbox\r\n"); else if (l.startsWith("QUIT")) { s.write("221 bye\r\n"); s.end(); } else s.write("250 OK\r\n"); } }); }); smtp.listen(0, "127.0.0.1", () => done((smtp.address() as AddressInfo).port)); });

beforeAll(async () => {
  process.env.SMTP_ALLOW_PLAINTEXT = "true"; await resetDb(); const port = await mailServer(); const r = await makeApp(); app = r.app;
  const root = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9"); const feats = (await root.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await root.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await root.post("/console/clients").send({ name: "Round", slug: "round", planId: plan.id, admin: { name: "Rita Super", email: "rita@r.example" } })).body, x = (await root.post("/console/clients").send({ name: "Else", slug: "else", planId: plan.id, admin: { name: "Olaf Else", email: "olaf@e.example" } })).body;
  tenantId = c.client.id; sup = await signIn(app, c.admin.username, null); stranger = await signIn(app, x.admin.username, null);
  const t = (await sup.post("/org/teams").send({ name: "Ops" })).body; const add = async (name: string, email: string, role: string) => (await sup.post("/org/users").send({ name, email, workspaceId: t.id, role })).body as { id: string; username: string };
  mgr = await signIn(app, (await add("Ada Manager", "ada@r.example", "ADMIN")).username, null); const m = await add("Mia Member", "mia@r.example", "MEMBER"), n = await add("Max Member", "max@r.example", "MEMBER"); miaId = m.id; maxId = n.id; mia = await signIn(app, m.username, null); max = await signIn(app, n.username, null);
  await prisma.smtpConfig.create({ data: { tenantId, provider: "CUSTOM", host: "127.0.0.1", port, encryption: "STARTTLS", authEnabled: false, fromName: "Round", fromEmail: "bids@r.example", status: "CONNECTED", timeoutSec: 5 } });
  clientId = ok<{ id: string }>(await sup.post("/companies").send({ type: "CLIENT", name: "Orbit Foods", contacts: [{ name: "Ana Lead", email: "ana@orbit.example", designation: "Insights Manager" }] }), 201).id;
  const file = ok<{ id: string }>(await mia.post("/files").send({ scope: "rfq", name: "brief.txt", mime: "text/plain", dataBase64: Buffer.from("The brief").toString("base64") }), 201).id;
  const b = ok<{ id: string; rfqId: string }>(await mia.post("/bids").send({ title: "Snack study in Germany", clientId, category: "quantitative", currency: "USD", specs: [{ country: "DE", values: { sampleSize: 100, methodology: "Online survey (CAWI)", audience: "Snack buyers", loi: 12, ir: 40 } }], request: { source: "EMAIL", senderName: "Ana Lead", senderEmail: "ana@orbit.example", emailSubject: "RFQ snacks", sourceText: "Please quote 100 snack buyers.", priority: "HIGH", attachmentIds: [file] } }), 201); bidId = b.id; rfqId = b.rfqId;
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); smtp.close(); delete process.env.SMTP_ALLOW_PLAINTEXT; });

describe("a new bid", () => {
  it("shows what was recorded and says what is missing", async () => {
    const o = await open(mia);
    expect(o.head).toMatchObject({ title: "Snack study in Germany", client: { name: "Orbit Foods" }, statusLabel: "Draft", priority: "HIGH", sender: { name: "Ana Lead", email: "ana@orbit.example", designation: "Insights Manager" }, amount: { value: null }, executive: { name: "Mia Member" }, managers: [{ name: "Ada Manager" }] });
    expect(o.head.clock).toBeTruthy(); expect(o.spec).toMatchObject({ audience: "Snack buyers", original: { text: "Please quote 100 snack buyers." }, formats: ["cawi"] });
    expect(o.email).toMatchObject({ quotation: null, replies: 0 }); expect(o.ownership!.steps.map((s) => s.person)).toEqual([null, null, null, null, null]);
    expect(["received", "created", "assigned"].map((k) => step(o, k).state)).toEqual(["done", "done", "done"]); expect(step(o, "specs").state).toBe("active"); expect(step(o, "sent").state).toBe("pending"); expect(o.outcome).toMatchObject({ kind: "pending", closedAt: null });
  });
  it("is closed to others, to other organisations and to people without it", async () => {
    for (const p of ["", "/activity", "/documents", "/summary"]) { expect((await max.get(`/bids/${bidId}/360${p}`)).status, p).toBe(404); expect((await stranger.get(`/bids/${bidId}/360${p}`)).status, p).toBe(404); expect((await agent(app).get(`/bids/${bidId}/360${p}`)).status, p).toBe(401); }
  });
});

describe("the way of a quotation", () => {
  it("credits each step to the person who did it", async () => {
    ok(await mia.put(`/ops/rfqs/${rfqId}/review`).send({ understood: "YES", remarks: "Clear" }));
    ok(await mia.put(`/bids/${bidId}/pricing`).send({ lines: [{ id: "l-1", label: "Germany completes", component: "quantitative", country: "DE", quantity: "100", method: "manual", value: "12" }], discounts: [], charges: [], taxes: [{ label: "VAT", rate: "10" }] }));
    ok(await mia.post(`/bids/${bidId}/submit`).send({}), 201); expect(step(await open(mia), "review")).toMatchObject({ state: "active", person: { name: "Mia Member" } });
    ok(await mgr.post(`/bids/${bidId}/approve`).send({ acknowledgeWarnings: true }), 201);
    const o = await open(mia); expect(o.head.amount).toMatchObject({ value: "1320" }); expect(owner(o, "prepared").person!.name).toBe("Mia Member"); expect(owner(o, "approved").person!.name).toBe("Ada Manager"); expect(owner(o, "reviewed").person).toBeNull(); expect(owner(o, "sent").person).toBeNull();
    expect(step(o, "review").state).toBe("skipped"); expect(step(o, "specs")).toMatchObject({ state: "done", person: { name: "Mia Member" } });
  });
  it("never calls a refused e-mail sent", async () => {
    refuse = true; expect((await send(sup)).status).toBe(400); refuse = false;
    const o = await open(mia); expect(o.email!.quotation!.status).toBe("FAILED"); expect(o.email!.lastSent).toBeNull(); expect(step(o, "sent").state).not.toBe("done"); expect(owner(o, "sent").person).toBeNull();
    expect((await log(mia, "&group=email")).items.map((i) => i.what)).toEqual(["E-mail could not be sent"]);
  });
  it("shows the sender once the mail server took it, and a later return", async () => {
    ok(await send(sup), 201); let o = await open(mia); expect(o.email!.quotation).toMatchObject({ status: "SENT", sender: "Rita Super", to: ["ana@orbit.example"] });
    expect(owner(o, "sent").person!.name).toBe("Rita Super"); expect(owner(o, "prepared").person!.name).toBe("Mia Member"); expect(step(o, "sent")).toMatchObject({ state: "done", person: { name: "Rita Super" } }); expect(o.head.statusLabel).toBe("Quotation sent");
    const m = await prisma.emailLog.findFirstOrThrow({ where: { bidId, status: "SENT" } }); await prisma.emailLog.update({ where: { id: m.id }, data: { status: "BOUNCED", bouncedAt: new Date(), error: "Mailbox full" } });
    o = await open(mia); expect(o.email!.quotation!.status).toBe("BOUNCED"); expect((await log(mia, "&group=email")).items[0]).toMatchObject({ what: "E-mail returned" });
    await prisma.emailLog.update({ where: { id: m.id }, data: { status: "SENT", bouncedAt: null, error: null, bcc: ["quiet@r.example"] } });
    expect((await open(mia)).email!.quotation).toMatchObject({ bcc: [], hiddenCopies: 1 }); expect((await open(mgr)).email!.quotation!.bcc).toEqual(["quiet@r.example"]);
  });
  it("lists the papers and who has them", async () => {
    const later = ok<{ id: string }>(await mia.post("/files").send({ scope: "rfq", name: "own-notes.txt", mime: "text/plain", dataBase64: Buffer.from("Ours").toString("base64") }), 201).id; ok(await mia.post(`/ops/rfqs/${rfqId}/attachments`).send({ ids: [later] }), 201);
    const d = ok<{ label: string; reach: string; allowed: boolean; name: string; version: number | null; text: string | null }[]>(await mia.get(`/bids/${bidId}/360/documents`));
    expect(d.find((x) => x.name === "own-notes.txt")).toMatchObject({ reach: "internal", label: "Added by the team" });
    expect(d.find((x) => x.name === "brief.txt")).toMatchObject({ reach: "from_client", allowed: true }); expect(d.find((x) => x.label === "Quotation")).toMatchObject({ reach: "shared", allowed: true, version: expect.any(Number) }); expect(d.find((x) => x.label === "Original request")!.text).toContain("100 snack buyers");
  });
});

describe("the activity log", () => {
  it("filters by type, person and day", async () => {
    const all = await log(sup); expect(all.items.map((i) => i.what)).toEqual(expect.arrayContaining(["RFQ received", "Bid created", "Bid assigned", "Specifications reviewed", "Quotation prepared", "Approval requested", "Quotation approved", "E-mail sent", "File added"]));
    expect(all.total).toBe(Object.values(all.counts).reduce((a, b) => a + b, 0)); const ada = all.people.find((p) => p.name === "Ada Manager")!.id; const hers = await log(sup, `&by=${ada}`); expect(hers.total).toBeGreaterThan(0); expect(hers.items.every((i) => i.person.name === "Ada Manager")).toBe(true);
    expect((await log(sup, "&to=2020-01-01")).total).toBe(0); expect((await sup.get(`/bids/${bidId}/360/activity?group=nonsense`)).status).toBe(400);
  });
  it("stays complete when old audit entries are archived", async () => {
    const before = await log(sup); await prisma.$transaction(async (tx) => { await tx.$executeRawUnsafe("SET LOCAL sbx.archive = 'verified'"); await tx.auditLog.deleteMany({ where: { tenantId } }); }); const after = await log(sup);
    expect(after.items.map((i) => i.what)).toEqual(expect.arrayContaining(["Bid created", "Quotation prepared", "Quotation approved", "E-mail sent", "File added"])); expect(before.total).toBeGreaterThan(after.total);
  });
  it("keeps notes for the management from members", async () => {
    ok(await mgr.post(`/ops/rfqs/${rfqId}/notes`).send({ kind: "MANAGEMENT", text: "Careful with this client" }), 201); expect(JSON.stringify(await log(mia))).not.toContain("Careful with"); expect(JSON.stringify(await log(mgr))).toContain("Careful with");
  });
});

describe("rights", () => {
  it("hides costs, margins and prices on the server", async () => {
    const s = JSON.stringify((await open(sup)).commercial); expect(s).toContain('"margin"'); const m = (await open(mia)).commercial!; expect(m).toMatchObject({ total: "1320" }); expect("cost" in m).toBe(false); expect("margin" in m).toBe(false); expect("profit" in m).toBe(false);
    ok(await access(miaId, { view_selling: "none" })); const o = await open(mia); expect(o.money).toBe(false); expect(o.commercial).toBeNull(); expect(o.head.amount).toBeNull();
    const everything = JSON.stringify([o, await log(mia), ok(await mia.get(`/bids/${bidId}/360/documents`))]); expect(everything).not.toMatch(/1320|1200\.00/); const file = await mia.get(`/bids/${bidId}/360/summary?format=csv`); expect(file.status).toBe(200); expect(file.text).not.toContain("1320"); expect(file.text).not.toContain("1,320");
    ok(await access(miaId, { view_selling: "view" }));
  });
  it("switches each part off on its own", async () => {
    const parts = { spec: "bid_360_spec", commercial: "bid_360_commercial", email: "bid_360_email", team: "bid_360_team", ownership: "bid_360_ownership", progress: "bid_360_progress", followups: "bid_360_followups", outcome: "bid_360_outcome" };
    ok(await access(miaId, Object.fromEntries(Object.values(parts).map((k) => [k, "none"])))); const o = await open(mia) as unknown as Record<string, unknown>; for (const k of Object.keys(parts)) expect(o[k], k).toBeNull();
    ok(await access(miaId, { ...Object.fromEntries(Object.values(parts).map((k) => [k, "view"])), bid_360_activity: "none", bid_360_documents: "none", bid_360_summary: "none" })); for (const p of ["activity", "documents", "summary"]) expect((await mia.get(`/bids/${bidId}/360/${p}`)).status, p).toBe(403);
    ok(await access(miaId, { bid_360_activity: "view", bid_360_documents: "view", bid_360_summary: "view", bid_360: "none" })); for (const p of ["", "/activity", "/documents", "/summary"]) expect((await mia.get(`/bids/${bidId}/360${p}`)).status, p).toBe(403);
    expect((await mia.get(`/bids/${bidId}`)).status).toBe(200); ok(await access(miaId, { bid_360: "view" }));
  });
});

describe("the end of a bid", () => {
  it("records reply, follow-up and result", async () => {
    ok(await mia.post(`/ops/follow-ups`).send({ bidId, type: "QUOTATION", dueAt: new Date(Date.now() + 86400_000).toISOString(), nextAction: "Call Ana", alongside: true }), 201); expect((await open(mia)).followups).toMatchObject({ next: { action: expect.any(String) } });
    ok(await mia.post(`/bids/${bidId}/client-reply`).send({ text: "Can you do 1200?" }), 201); let o = await open(mia); expect(step(o, "response").state).toBe("done"); expect(o.email!.replies).toBe(1);
    ok(await mgr.post(`/bids/${bidId}/status`).send({ to: "lost", outcome: { primary: "high_pricing", secondary: [], competitor: "Rival Ltd", clientCommunication: "Too expensive" }, reason: "Price" }), 201);
    o = await open(mia); expect(o.outcome).toMatchObject({ kind: "closed", label: "Lost", competitor: "Rival Ltd" }); expect(step(o, "outcome")).toMatchObject({ state: "done", person: { name: "Ada Manager" } }); expect(o.progress!.steps.some((s) => ["active", "pending", "delayed"].includes(s.state))).toBe(false); expect(o.progress!.percent).toBe(100);
  });
  it("makes the summary as PDF and Excel and records it", async () => {
    const r = await mgr.get(`/bids/${bidId}/360/summary`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); }); expect(r.status).toBe(200); expect((r.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-"); expect((await mgr.get(`/bids/${bidId}/360/summary?format=xlsx`)).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: "bid.summary_downloaded", entityId: bidId } })).toBe(3); expect(maxId && bytes).toBeTruthy();
  });
});
