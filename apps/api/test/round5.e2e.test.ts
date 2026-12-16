import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";
import { agent, makeApp, resetDb, signIn } from "./helpers";
import { NotifyService } from "../src/notifications/notify.service";

/** Structured outcomes, history-based estimates, escalation rules, quiet hours, dashboard layouts and encrypted backups. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication;
let owner: A, sup: A, mgr: A, ex: A;
let tenantId = "", clientId = "", supId = "";
const backupDir = mkdtempSync(join(tmpdir(), "sbx-bak-"));

async function sentBid(title: string) {
  const id = (await mgr.post("/bids").send({ title, clientId, category: "quantitative", countries: ["IN", "DE"] })).body.id;
  const lines = [
    { id: "q-in", label: "India completes", component: "quantitative", country: "IN", quantity: "100", method: "markup", value: "50", unitCost: "4.00" },
    { id: "q-de", label: "Germany completes", component: "quantitative", country: "DE", quantity: "50", method: "markup", value: "50", unitCost: "8.00" },
  ];
  expect((await sup.put(`/bids/${id}/pricing`).send({ lines, discounts: [], charges: [], taxes: [] })).status).toBe(200);
  expect((await mgr.post(`/bids/${id}/submit`).send({})).status).toBe(201);
  expect((await sup.post(`/bids/${id}/approve`).send({ acknowledgeWarnings: true })).status).toBe(201);
  await prisma.bid.update({ where: { id }, data: { status: "quotation_sent" } });
  return id;
}

beforeAll(async () => {
  await resetDb();
  process.env.BACKUP_DIR = backupDir;
  const r = await makeApp();
  app = r.app;
  owner = await signIn(app, "bids@frequentresearch.com", r.ownerTempPassword as string, true, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { managerWorkspaces: 2, executiveWorkspaces: 4, users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Five Co", slug: "five-co", planId: plan.id, admin: { name: "Fia Admin", email: "fia@r5.example" } })).body;
  tenantId = c.client.id;
  sup = await signIn(app, c.credentials.username, c.credentials.temporaryPassword);
  supId = (await sup.get("/auth/me")).body.id;
  await sup.put("/workspace/settings").send({ settings: { defaultCurrency: "USD" } });
  const m = (await sup.post("/workspace/workspaces").send({ type: "MANAGER", name: "Ops" })).body;
  const e = (await sup.post("/workspace/workspaces").send({ type: "EXECUTIVE", name: "Desk", parentId: m.id })).body;
  const mk = async (name: string, email: string, ws: string) => { const u = (await sup.post("/workspace/users").send({ name, email, workspaceId: ws })).body; return signIn(app, u.username, u.temporaryPassword); };
  mgr = await mk("Mona Manager", "mona@r5.example", m.id);
  ex = await mk("Eddie Exec", "eddie@r5.example", e.id);
  clientId = (await mgr.post("/companies").send({ type: "CLIENT", name: "Orbit Foods", currency: "USD", contacts: [{ name: "Omar Ruiz", email: "omar@orbit.example", isPrimary: true }] })).body.id;
}, 90_000);

afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("Won, lost and partial award reasons", () => {
  it("requires a reason from the list, a custom reason or 'not disclosed'", async () => {
    const id = await sentBid("Lost study");
    expect((await mgr.post(`/bids/${id}/status`).send({ to: "lost", outcome: {} })).status).toBe(400);
    expect((await mgr.post(`/bids/${id}/status`).send({ to: "lost", outcome: { primary: "fast_turnaround" } })).status).toBe(400);
    const ok = await mgr.post(`/bids/${id}/status`).send({ to: "lost", outcome: { primary: "high_pricing", secondary: ["competitor_selected"], competitor: "Panel X", clientCommunication: "Your price was too high." } });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const b = (await mgr.get(`/bids/${id}`)).body;
    expect(b.outcomeReason).toBe("High pricing");
    expect(b.outcome).toMatchObject({ primary: "high_pricing", secondary: ["competitor_selected"], competitor: "Panel X" });
  });
  it("records partial awards by country and adds up the awarded value", async () => {
    const id = await sentBid("Partial study");
    const over = await mgr.post(`/bids/${id}/status`).send({ to: "partially_won", outcome: { primary: "geographic_coverage" }, awardLines: [{ scope: "IN", level: "country", quotedSample: 100, awardedSample: 150, quotedValue: "600", awardedValue: "600" }] });
    expect(over.status).toBe(400);
    const ok = await mgr.post(`/bids/${id}/status`).send({ to: "partially_won", outcome: { notDisclosed: true }, awardLines: [
      { scope: "IN", level: "country", quotedSample: 100, awardedSample: 100, quotedValue: "600", awardedValue: "600" },
      { scope: "DE", level: "country", quotedSample: 50, awardedSample: 0, quotedValue: "600", awardedValue: "0" },
    ] });
    expect(ok.status, JSON.stringify(ok.body)).toBe(201);
    const b = (await sup.get(`/bids/${id}`)).body;
    expect(Number(b.awardedValue)).toBe(600);
    expect(b.outcomeReason).toBe("Reason not disclosed");
    expect(b.awardLines).toHaveLength(2);
  });
  it("still accepts a plain reason for no-bid and cancelled", async () => {
    const id = (await mgr.post("/bids").send({ title: "Skip", clientId, category: "quantitative", countries: ["IN"] })).body.id;
    expect((await mgr.post(`/bids/${id}/status`).send({ to: "no_bid", reason: "Too small" })).status).toBe(201);
  });
});

describe("History-based estimates", () => {
  it("says when there is not enough history and suggests reasons from client messages, marked as estimates", async () => {
    const id = await sentBid("Estimate study");
    await prisma.bidRemark.create({ data: { tenantId, bidId: id, kind: "CLIENT_FEEDBACK", text: "We went with another vendor because of the timeline.", byId: supId } });
    const r = await mgr.get(`/insights/bids/${id}?outcome=lost`);
    expect(r.status).toBe(200);
    expect(r.body.win.available).toBe(false);
    expect(r.body.reasons.map((x: { reason: string }) => x.reason).sort()).toEqual(["competitor_selected", "timeline_mismatch"]);
    expect(r.body.note).toMatch(/never change prices/);
  });
  it("gives a win estimate once there are enough decided bids", async () => {
    for (let i = 0; i < 4; i++) { const id = await sentBid(`Hist ${i}`); await mgr.post(`/bids/${id}/status`).send(i % 2 ? { to: "lost", outcome: { notDisclosed: true } } : { to: "won", awardedValue: "900", outcome: { primary: "competitive_pricing" } }); }
    const id = await sentBid("New one");
    const r = (await mgr.get(`/insights/bids/${id}`)).body;
    expect(r.win.available).toBe(true);
    expect(r.win.probability).toBeGreaterThan(0);
    expect(r.prices.find((p: { country: string }) => p.country === "IN").guidance.available).toBe(true);
  });
});

describe("Escalation rules and quiet hours", () => {
  it("only the Super Workspace manages rules, and each rule fires once per record", async () => {
    expect((await mgr.get("/escalations")).status).toBe(403);
    const rule = await sup.post("/escalations").send({ name: "Slow approvals", trigger: "APPROVAL_WAITING", afterHours: 2, notify: "SUPER_ADMINS" });
    expect(rule.status, JSON.stringify(rule.body)).toBe(201);
    const id = (await mgr.post("/bids").send({ title: "Waiting", clientId, category: "quantitative", countries: ["IN"] })).body.id;
    await sup.put(`/bids/${id}/pricing`).send({ lines: [{ id: "a", label: "x", component: "quantitative", country: "IN", quantity: "10", method: "markup", value: "50", unitCost: "4" }], discounts: [], charges: [], taxes: [] });
    await mgr.post(`/bids/${id}/submit`).send({});
    expect((await sup.post("/escalations/run")).body.fired).toBe(0);
    await prisma.approval.updateMany({ where: { bidId: id }, data: { createdAt: new Date(Date.now() - 3 * 3600_000) } });
    expect((await sup.post("/escalations/run")).body.fired).toBe(1);
    expect((await sup.post("/escalations/run")).body.fired).toBe(0);
    const n = await prisma.notification.findFirst({ where: { userId: supId, type: "escalation.rule" } });
    expect(n?.priority).toBe("high");
    expect((await sup.get("/escalations")).body.rules[0].fired).toBe(1);
  });
  it("keeps quiet-hours notifications silent and stores the person's settings", async () => {
    const me = (await mgr.get("/auth/me")).body;
    const res = await mgr.put("/auth/preferences").send({ ...me.preferences, notifications: { ...me.preferences.notifications, quiet: { enabled: true, start: "00:00", end: "23:59", timeZone: "Asia/Kolkata", allowUrgent: true } }, dashboard: { manager: { order: ["kpis", "trend"], hidden: ["feed"] } } });
    expect(res.status).toBe(200);
    const after = (await mgr.get("/auth/me")).body.preferences;
    expect(after.notifications.quiet.timeZone).toBe("Asia/Kolkata");
    expect(after.dashboard.manager.hidden).toEqual(["feed"]);
    const mgrId = (await mgr.get("/auth/me")).body.id;
    await app.get(NotifyService).send([mgrId], { category: "bid_status", type: "bid.status", params: { ref: "X", status: "won" }, tenantId });
    expect((await prisma.notification.findFirst({ where: { userId: mgrId, type: "bid.status" }, orderBy: { createdAt: "desc" } }))?.priority).toBe("normal");
  });
});

describe("Encrypted backups", () => {
  it("is for the Console only", async () => {
    expect((await sup.get("/console/backups")).status).toBe(403);
  });
  it("writes an encrypted backup, verifies it and detects tampering", async () => {
    expect((await owner.put("/console/backups/settings").send({ enabled: true, hourUtc: 3, retentionDays: 14, keepAtLeast: 2 })).status).toBe(200);
    const run = await owner.post("/console/backups/run");
    expect(run.status).toBe(201);
    expect(run.body.status, run.body.error).toBe("OK");
    expect(run.body.sha256).toMatch(/^[a-f0-9]{64}$/);
    const file = readdirSync(backupDir).find((f) => f.endsWith(".sbxbak"))!;
    const bytes = readFileSync(join(backupDir, file));
    expect(bytes.subarray(0, 8).toString()).toBe("SBXBAK1\n");
    expect(bytes.includes(Buffer.from("fia@r5.example"))).toBe(false); // encrypted, no readable data
    const v = await owner.post(`/console/backups/${run.body.id}/verify`);
    expect(v.body.ok, v.body.note).toBe(true);
    bytes[bytes.length - 40] ^= 0xff;
    writeFileSync(join(backupDir, file), bytes);
    const bad = await owner.post(`/console/backups/${run.body.id}/verify`);
    expect(bad.body.ok).toBe(false);
    const list = (await owner.get("/console/backups")).body;
    expect(list.settings.retentionDays).toBe(14);
    expect(JSON.stringify(list)).not.toContain(backupDir);
  }, 60_000);
});

describe("Several API instances", () => {
  it("shares real-time events between instances through PostgreSQL", async () => {
    const { EventsService } = await import("../src/realtime/events.service");
    process.env.REALTIME_BUS = "postgres";
    const a = new EventsService(), b = new EventsService();
    await a.onModuleInit(); await b.onModuleInit();
    const got = new Promise<string>((resolve) => { const sub = b.stream("user-x", () => undefined, () => undefined).subscribe((e) => { if (e.type === "notification") { sub.unsubscribe(); resolve(e.data); } }); });
    await new Promise((r) => setTimeout(r, 100));
    a.publish("user-x", "notification", { hello: "from a" });
    expect(JSON.parse(await got)).toEqual({ hello: "from a" });
    await a.onModuleDestroy(); await b.onModuleDestroy();
    delete process.env.REALTIME_BUS;
  });
});
