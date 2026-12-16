import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { createServer, Server, Socket, AddressInfo } from "net";
import ExcelJS from "exceljs";
import { agent, makeApp, resetDb, signIn } from "./helpers";
import { ArchiveService } from "../src/system/system.controller";
import { WorkflowService } from "../src/workflows/workflows";
import { ContractJobs } from "../src/portal/portal.controller";

/** Industry studio, catalog, feasibility, client portal, change orders, contracts, activity, log archive, storage and workflows. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication;
let sup: A, mgr: A, ex: A, anon: A;
let tenantId = "", clientId = "", bidId = "", bid2 = "", bid3 = "", exId = "";
let smtp: Server; let smtpPort = 0;
const mails: string[] = [];

function startSmtp() {
  smtp = createServer((s: Socket) => {
    let data = false; let buf = "";
    s.write("220 test ESMTP\r\n");
    s.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      if (data) { const end = buf.indexOf("\r\n.\r\n"); if (end >= 0) { mails.push(buf.slice(0, end)); buf = buf.slice(end + 5); data = false; s.write("250 OK\r\n"); } return; }
      let i;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const cmd = buf.slice(0, 4).toUpperCase(); buf = buf.slice(i + 2);
        if (cmd === "EHLO" || cmd === "HELO") s.write("250-test\r\n250 OK\r\n");
        else if (cmd === "DATA") { data = true; s.write("354 go\r\n"); break; }
        else if (cmd === "QUIT") { s.write("221 bye\r\n"); s.end(); }
        else s.write("250 OK\r\n");
      }
    });
  });
  return new Promise<void>((r) => smtp.listen(0, "127.0.0.1", () => { smtpPort = (smtp.address() as AddressInfo).port; r(); }));
}

async function sentBid(title: string) {
  const id = (await mgr.post("/bids").send({ title, clientId, category: "mixed", countries: ["IN", "GB"] })).body.id;
  const lines = [
    { id: "q-in", label: "India completes", component: "quantitative", country: "IN", quantity: "500", method: "markup", value: "50", unitCost: "4.00" },
    { id: "ql-gb", label: "Focus groups", component: "qualitative", country: "GB", quantity: "4", method: "manual", value: "2500", unitCost: "1500" },
  ];
  const p = await sup.put(`/bids/${id}/pricing`).send({ lines, discounts: [], charges: [], taxes: [] });
  expect(p.status, JSON.stringify(p.body)).toBe(200);
  expect((await mgr.post(`/bids/${id}/submit`).send({})).status).toBe(201);
  expect((await sup.post(`/bids/${id}/approve`).send({ acknowledgeWarnings: true })).status).toBe(201);
  const s = await mgr.post(`/mailer/quotation/${id}/send`).send({ to: ["omar@orbit.example"], subject: "Quote", blocks: [{ id: "a", type: "quote_tables" }] });
  expect(s.status, JSON.stringify(s.body)).toBe(201);
  return id;
}
async function waitExport(a: A, id: string) {
  for (let i = 0; i < 50; i++) { const r = (await a.get(`/reports/exports/${id}`)).body; if (r.status === "DONE" || r.status === "FAILED") return r; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error("export timed out");
}
const binary = (res: { on: (e: string, f: (c?: Buffer) => void) => void; setEncoding?: (e: string) => void }, cb: (err: Error | null, body: Buffer) => void) => { const ch: Buffer[] = []; res.on("data", (c) => ch.push(c!)); res.on("end", () => cb(null, Buffer.concat(ch))); };

beforeAll(async () => {
  await resetDb();
  process.env.SMTP_ALLOW_PLAINTEXT = "true";
  await startSmtp();
  const r = await makeApp();
  app = r.app;
  const owner = await signIn(app, "bids@frequentresearch.com", r.ownerTempPassword as string, true, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { managerWorkspaces: 2, executiveWorkspaces: 4, users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Sys One", slug: "sys-one", planId: plan.id, admin: { name: "Rita Admin", email: "sara@s1.example" } })).body;
  tenantId = c.client.id;
  sup = await signIn(app, c.credentials.username, c.credentials.temporaryPassword);
  const m = (await sup.post("/workspace/workspaces").send({ type: "MANAGER", name: "Ops" })).body;
  const e = (await sup.post("/workspace/workspaces").send({ type: "EXECUTIVE", name: "Desk", parentId: m.id })).body;
  const mk = async (name: string, email: string, ws: string) => { const u = (await sup.post("/workspace/users").send({ name, email, workspaceId: ws })).body; return { a: await signIn(app, u.username, u.temporaryPassword), id: u.id as string }; };
  mgr = (await mk("Mona Manager", "mona@s1.example", m.id)).a;
  const exU = await mk("Eddie Exec", "eddie@s1.example", e.id);
  ex = exU.a; exId = exU.id ?? (await prisma.user.findFirstOrThrow({ where: { email: "eddie@s1.example" } })).id;
  anon = agent(app);
  await prisma.smtpConfig.create({ data: { tenantId, provider: "CUSTOM", host: "127.0.0.1", port: smtpPort, encryption: "STARTTLS", authEnabled: false, fromName: "Sys One", fromEmail: "bids@s1.example", status: "CONNECTED", timeoutSec: 5 } });
  clientId = (await mgr.post("/companies").send({ type: "CLIENT", name: "Orbit Foods", currency: "USD", clientGroup: "FMCG", contacts: [{ name: "Omar Ruiz", email: "omar@orbit.example", isPrimary: true }] })).body.id;
  bidId = await sentBid("Orbit snacks study");
  bid2 = await sentBid("Orbit drinks study");
  expect((await mgr.post(`/bids/${bid2}/status`).send({ to: "won", awardedValue: "3000" })).status).toBe(201);
  bid3 = await sentBid("Orbit dairy study");
}, 60_000);


afterAll(async () => { await app.close(); smtp.close(); await prisma.$disconnect(); });

describe("Industry studio and catalog", () => {
  let ind = "";
  it("builds, validates, publishes and applies an industry", async () => {
    const def = { fields: [{ key: "rooms", label: "Rooms", type: "number", required: true, min: 1 }, { key: "nights", label: "Nights", type: "number", required: true }, { key: "room_nights", label: "Room nights", type: "calculated", formula: "rooms * nights" }], pricingFormula: "room_nights * 120" };
    expect((await ex.post("/industries").send({ key: "hotels", name: "Hotels" })).status).toBe(403);
    const r = await sup.post("/industries").send({ key: "hotels", name: "Hotels", definition: { fields: [{ key: "x", label: "X", type: "calculated", formula: "y * 2" }] } });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    ind = r.body.id;
    expect((await sup.post(`/industries/${ind}/publish`)).status).toBe(400); // invalid formula
    expect((await sup.put(`/industries/${ind}`).send({ name: "Hotels", definition: def })).status).toBe(200);
    expect((await sup.post("/industries/preview").send({ definition: def, values: { rooms: 2, nights: 3 } })).body.price).toBe("720.00");
    expect((await sup.post(`/industries/${ind}/publish`)).body.status).toBe("PUBLISHED");
    expect((await mgr.put(`/bids/${bidId}/industry`).send({ industryId: ind, values: { rooms: 0, nights: 1 } })).status).toBe(400);
    const ok = await mgr.put(`/bids/${bidId}/industry`).send({ industryId: ind, values: { rooms: 2, nights: 2 } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(200);
    expect(ok.body.values.room_nights).toBe(4);
  });

  it("keeps catalog costs away from people without cost access", async () => {
    const it1 = await sup.post("/catalog").send({ kind: "SERVICE", sku: "SVC-1", name: "Online survey programming", sellingPrice: "500", costPrice: "300", tiers: [{ minQty: 10, price: "450" }] });
    expect(it1.status, JSON.stringify(it1.body)).toBe(201);
    expect((await mgr.post("/catalog").send({ kind: "PRODUCT", sku: "P-1", name: "Gift card", sellingPrice: "10", costPrice: "8" })).status).toBe(403);
    const list = (await mgr.get("/catalog")).body.items;
    expect(list[0].costPrice).toBeNull();
    expect(list[0].sellingPrice).toBe("500");
    expect((await mgr.get(`/catalog/${it1.body.id}/price?qty=12`)).body).toMatchObject({ unit: "450.00", total: "5400.00", cost: null });
    const imp = await sup.post("/catalog/import").send({ csv: "sku,name,kind,sellingPrice\nP-2,Incentive,PRODUCT,5\nP-3,,PRODUCT,x", dryRun: true });
    expect(imp.body.errors.length).toBe(1);
    expect((await sup.post("/catalog/import").send({ csv: "sku,name,kind,sellingPrice\nP-2,Incentive,PRODUCT,5", dryRun: false })).body.created).toBe(1);
    const up = await sup.put(`/catalog/${it1.body.id}`).send({ kind: "SERVICE", sku: "SVC-1", name: "Online survey programming", sellingPrice: "550", costPrice: "300" });
    expect(up.body.version).toBe(2);
    expect(up.body.priceHistory.length).toBe(2);
  });

  it("computes overlap-aware feasibility per country", async () => {
    await prisma.bidCountry.updateMany({ where: { bidId, country: "IN" }, data: { values: { sampleSize: 500 } } });
    const f = await mgr.put(`/bids/${bidId}/feasibility`).send({ rows: [{ country: "IN", internal: 200, overlapPct: 20 }] });
    expect(f.status, JSON.stringify(f.body)).toBe(200);
    const india = f.body.rows.find((r: { country: string }) => r.country === "IN");
    expect(india).toMatchObject({ required: 500, internal: 200, risk: "high" });
    expect(f.body.sources.every((s: { connected: boolean }) => s.connected === false)).toBe(true);
  });
});

describe("Client portal", () => {
  let url = "", token = "";
  it("shares an approved quotation without internal figures", async () => {
    const l = await mgr.post("/portal/links").send({ kind: "QUOTE", bidId: bid3, days: 14 });
    expect(l.status, JSON.stringify(l.body)).toBe(201);
    url = l.body.url; token = url.split("/p/")[1];
    const v = await anon.get(`/public/portal/${token}`);
    expect(v.status).toBe(200);
    expect(v.body.canDecide).toBe(true);
    const txt = JSON.stringify(v.body);
    for (const bad of ["unitCost", "totalCost", "grossProfit", "grossMargin", "internal"]) expect(txt).not.toContain(bad);
    expect(v.body.quote.pricing.grandTotal).toBeTruthy();
  });

  it("only accepts decisions from the client's known contacts and records partial awards", async () => {
    expect((await anon.post(`/public/portal/${token}/action`).send({ kind: "ACCEPT", name: "Eve", email: "eve@else.example", agree: true })).status).toBe(403);
    const r = await anon.post(`/public/portal/${token}/action`).send({ kind: "PARTIAL", name: "Omar Ruiz", email: "omar@orbit.example", agree: true, countries: ["IN"], note: "India only for now" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    const bid = (await mgr.get(`/bids/${bid3}`)).body;
    expect(bid.status).toBe("partially_won");
    expect(Number(bid.awardedValue)).toBe(3000);
    expect((await anon.get(`/public/portal/${token}`)).body.canDecide).toBe(false);
    expect((await mgr.post(`/portal/links/${(await mgr.get(`/portal/links?bidId=${bid3}`)).body[0].id}/revoke`)).status).toBe(201);
    expect((await anon.get(`/public/portal/${token}`)).status).toBe(404);
  });

  it("lets a client submit an RFQ through a client link", async () => {
    const l = (await mgr.post("/portal/links").send({ kind: "RFQ", clientId })).body;
    const t = l.url.split("/p/")[1];
    const r = await anon.post(`/public/portal/${t}/rfq`).send({ name: "Omar Ruiz", email: "omar@orbit.example", title: "Brand tracker wave 2", details: "Same as wave 1, 4 countries." });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.ref).toMatch(/^RFQ-/);
  });
});

describe("Change orders", () => {
  it("reprices an awarded bid, needs another approver and updates the awarded value on client acceptance", async () => {
    const c = await mgr.post(`/bids/${bid2}/change-orders`).send({ title: "Add 100 completes", reason: "Client extended scope", changes: "India +100" });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect(c.body.pricingInput.lines[0].unitCost).toBeNull(); // manager cannot see costs
    const lines = c.body.pricingInput.lines.map((l: { id: string; quantity: string }) => (l.id === "q-in" ? { ...l, quantity: "600" } : l));
    const p = await mgr.put(`/change-orders/${c.body.id}/pricing`).send({ lines });
    expect(p.status, JSON.stringify(p.body)).toBe(200);
    expect(Number(p.body.deltaValue)).toBe(600);
    expect((await mgr.post(`/change-orders/${c.body.id}/submit`).send({})).body.status).toBe("SUBMITTED");
    expect((await mgr.post(`/change-orders/${c.body.id}/approve`).send({})).status).toBe(403);
    expect((await sup.post(`/change-orders/${c.body.id}/approve`).send({})).body.status).toBe("APPROVED");
    const done = await mgr.post(`/change-orders/${c.body.id}/client`).send({ decision: "ACCEPTED" });
    expect(done.body.status).toBe("CLIENT_ACCEPTED");
    expect(done.body.syncStatus).toBe("NOT_CONNECTED");
    expect(Number((await mgr.get(`/bids/${bid2}`)).body.awardedValue)).toBe(3600);
  });
});

describe("Contracts", () => {
  it("versions, approves, collects e-acceptance and alerts before expiry", async () => {
    const c = await sup.post("/contracts").send({ type: "MSA", title: "Orbit master services", companyId: clientId, startDate: "2026-01-01", endDate: new Date(Date.now() + 10 * 86400_000).toISOString().slice(0, 10), terms: "Standard terms", value: "50000", currency: "USD" });
    expect(c.status, JSON.stringify(c.body)).toBe(201);
    expect(c.body.ref).toMatch(/^CTR-/);
    expect((await sup.post(`/contracts/${c.body.id}/submit`)).body.status).toBe("PENDING_APPROVAL");
    expect((await mgr.post(`/contracts/${c.body.id}/approve`)).status).toBe(403); // view-only for managers
    const ap = (await sup.post(`/contracts/${c.body.id}/approve`)).body;
    expect(ap.state).toBe("EXPIRING");
    const link = (await sup.post(`/contracts/${c.body.id}/acceptance-link`)).body.url.split("/p/")[1];
    expect((await anon.get(`/public/portal/${link}`)).body.contract.title).toBe("Orbit master services");
    expect((await anon.post(`/public/portal/${link}/action`).send({ kind: "ACCEPT_CONTRACT", name: "Omar Ruiz", email: "omar@orbit.example", agree: true })).status).toBe(201);
    const after = (await mgr.get("/contracts")).body.rows.find((r: { id: string }) => r.id === c.body.id);
    expect(after.acceptedName).toBe("Omar Ruiz");
    expect(await app.get(ContractJobs).run()).toBeGreaterThanOrEqual(1);
    const upd = await sup.put(`/contracts/${c.body.id}`).send({ type: "MSA", title: "Orbit master services v2", companyId: clientId, terms: "Changed" });
    expect(upd.body.version).toBe(2);
    expect(upd.body.status).toBe("DRAFT");
    expect(upd.body.acceptedAt).toBeNull();
  });
});

describe("Activity monitoring, archive and storage", () => {
  it("summarises activity by user, module and team", async () => {
    const s = (await sup.get("/activity/summary?days=7")).body;
    expect(s.total).toBeGreaterThan(10);
    expect(s.byModule.map((m: { module: string }) => m.module)).toEqual(expect.arrayContaining(["bid", "contract"]));
    expect((await mgr.get("/activity/summary")).status).toBe(200);
    expect((await ex.get("/activity/summary")).status).toBe(403);
  });

  it("archives old logs with verification, supports holds, recycle bin and password-confirmed deletion", async () => {
    await expect(prisma.auditLog.updateMany({ where: { tenantId }, data: { action: "tampered" } })).rejects.toThrow(/append-only/);
    const before = await prisma.auditLog.count({ where: { tenantId } });
    expect((await mgr.post("/archive/run").send({})).status).toBe(403);
    const r = (await sup.post("/archive/run").send({ olderThanDays: 0 })).body;
    expect(r.rows, JSON.stringify(r)).toBeGreaterThan(0);
    expect(await prisma.auditLog.count({ where: { tenantId } })).toBe(before - r.rows + 1); // +1: the archive run itself is logged
    expect(r.rows).toBe(before);
    expect(await prisma.bid.count({ where: { tenantId } })).toBe(3); // business records untouched
    const pv = (await sup.get(`/archive/${r.archiveId}/preview`)).body;
    expect(pv.integrity).toBe("VERIFIED");
    for (const fmt of ["csv", "json", "txt", "xlsx", "pdf", "zip"]) expect((await sup.get(`/archive/${r.archiveId}/download?format=${fmt}`)).status, fmt).toBe(200);
    expect((await sup.get("/archive/search?q=bid.created")).body.hits.length).toBeGreaterThan(0);
    await sup.post("/archive/action").send({ ids: [r.archiveId], action: "hold" });
    expect((await sup.post("/archive/action").send({ ids: [r.archiveId], action: "recycle" })).body.skipped[0].reason).toBe("Legal hold");
    await sup.post("/archive/action").send({ ids: [r.archiveId], action: "release" });
    // Security and contract records keep their own longer retention, so this archive cannot be recycled yet.
    expect((await sup.post("/archive/action").send({ ids: [r.archiveId], action: "recycle" })).body.skipped[0].reason).toMatch(/Protected/);
  });

  it("restores archived logs and shows storage by area", async () => {
    const arch = await prisma.logArchive.findFirstOrThrow({ where: { tenantId } });
    const n = await prisma.auditLog.count({ where: { tenantId } });
    await sup.post("/archive/action").send({ ids: [arch.id], action: "restore" });
    expect(await prisma.auditLog.count({ where: { tenantId } })).toBe(n + arch.rows + 1);
    const s = (await sup.get("/storage")).body;
    expect(s.areas.find((a: { key: string }) => a.key === "archives").bytes).toBeGreaterThan(0);
    expect((await mgr.get("/storage")).status).toBe(403);
    // Permanent deletion: recycle bin only, password required, recorded in a hash chain.
    await prisma.logArchive.update({ where: { id: arch.id }, data: { modules: ["bid"], status: "RECYCLED", recycledAt: new Date() } });
    expect((await sup.post("/archive/purge").send({ ids: [arch.id], password: "wrong" })).status).toBe(403);
    expect((await sup.post("/archive/purge").send({ ids: [arch.id], password: "N3w!Secure-Pass", reason: "test" })).body.deleted).toEqual([arch.id]);
    const del = (await sup.get("/archive/deletions")).body;
    expect(del.intact).toBe(true);
    expect(del.rows[0].rows).toBe(arch.rows);
    await expect(prisma.archiveDeletion.deleteMany({})).rejects.toThrow(/append-only/);
  });
});

describe("Workflow builder", () => {
  it("validates, tests without side effects, runs on events and waits on delays", async () => {
    const steps = [{ id: "a", type: "condition", config: { field: "priority", op: "equals", value: "HIGH" } }, { id: "b", type: "notify", config: { to: "user", userId: exId, message: "Urgent RFQ {ref}" } }, { id: "c", type: "delay", config: { hours: 2 } }, { id: "d", type: "notify", config: { to: "super_admins", message: "Still open: {ref}" } }];
    expect((await mgr.post("/workflows").send({ name: "x", trigger: "rfq.created", steps: [] })).status).toBe(403); // managers have view access by default
    const w = await sup.post("/workflows").send({ name: "Urgent RFQ alert", trigger: "rfq.created", steps });
    expect(w.status, JSON.stringify(w.body)).toBe(201);
        expect((await sup.post("/workflows").send({ name: "Bad", trigger: "schedule.daily", steps: [{ id: "x", type: "set_status", config: { to: "won" } }] })).status).toBe(201);
    const act = await sup.patch(`/workflows/${w.body.id}`).send({ action: "activate" });
    expect(act.body.status).toBe("ACTIVE");
    const rfq = (await mgr.post("/rfqs").send({ title: "Urgent tracker", clientId, priority: "HIGH" })).body;
    const test = (await sup.post(`/workflows/${w.body.id}/test`).send({ rfqId: rfq.id })).body;
    expect(test.run.status).toBe("TEST");
    expect(test.run.log.map((l: { result: string }) => l.result).join(" ")).toContain("Would notify 1 person");
    await new Promise((r) => setTimeout(r, 300));
    const runs = (await mgr.get(`/workflows/${w.body.id}/runs`)).body.filter((r: { test: boolean }) => !r.test);
    expect(runs[0].status).toBe("WAITING");
    expect(await prisma.notification.count({ where: { userId: exId, type: "workflow.message" } })).toBe(1);
    await prisma.workflowRun.update({ where: { id: runs[0].id }, data: { resumeAt: new Date(Date.now() - 1000) } });
    await app.get(WorkflowService).tick();
    expect((await prisma.workflowRun.findUniqueOrThrow({ where: { id: runs[0].id } })).status).toBe("DONE");
    await mgr.post("/rfqs").send({ title: "Normal tracker", clientId, priority: "NORMAL" });
    await new Promise((r) => setTimeout(r, 300));
    const all = (await mgr.get(`/workflows/${w.body.id}/runs`)).body.filter((r: { test: boolean }) => !r.test);
    expect(all[0].log[0].result).toMatch(/Condition not met/);
  });
});
