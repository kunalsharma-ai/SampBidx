import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { createServer, Server, Socket, AddressInfo } from "net";
import ExcelJS from "exceljs";
import { agent, makeApp, resetDb, signIn } from "./helpers";
import { FollowUpsService } from "../src/followups/followups.service";

/** Phase 8 reports and the follow-up engine, remarks and client replies. A tiny SMTP server captures real e-mails. */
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
  const c = (await owner.post("/console/clients").send({ name: "Rep One", slug: "rep-one", planId: plan.id, admin: { name: "Rita Admin", email: "rita@r1.example" } })).body;
  tenantId = c.client.id;
  sup = await signIn(app, c.credentials.username, c.credentials.temporaryPassword);
  const m = (await sup.post("/workspace/workspaces").send({ type: "MANAGER", name: "Ops" })).body;
  const e = (await sup.post("/workspace/workspaces").send({ type: "EXECUTIVE", name: "Desk", parentId: m.id })).body;
  const mk = async (name: string, email: string, ws: string) => { const u = (await sup.post("/workspace/users").send({ name, email, workspaceId: ws })).body; return { a: await signIn(app, u.username, u.temporaryPassword), id: u.id as string }; };
  mgr = (await mk("Mona Manager", "mona@r1.example", m.id)).a;
  const exU = await mk("Eddie Exec", "eddie@r1.example", e.id);
  ex = exU.a; exId = exU.id ?? (await prisma.user.findFirstOrThrow({ where: { email: "eddie@r1.example" } })).id;
  anon = agent(app);
  await prisma.smtpConfig.create({ data: { tenantId, provider: "CUSTOM", host: "127.0.0.1", port: smtpPort, encryption: "STARTTLS", authEnabled: false, fromName: "Rep One", fromEmail: "bids@r1.example", status: "CONNECTED", timeoutSec: 5 } });
  clientId = (await mgr.post("/companies").send({ type: "CLIENT", name: "Orbit Foods", currency: "USD", clientGroup: "FMCG", contacts: [{ name: "Omar Ruiz", email: "omar@orbit.example", isPrimary: true }] })).body.id;
  bidId = await sentBid("Orbit snacks study");
  bid2 = await sentBid("Orbit drinks study");
  expect((await mgr.post(`/bids/${bid2}/status`).send({ to: "won", awardedValue: "3000" })).status).toBe(201);
  bid3 = await sentBid("Orbit dairy study");
}, 60_000);

afterAll(async () => { await app.close(); smtp.close(); await prisma.$disconnect(); });

describe("Report library and redaction", () => {
  it("lists reports and marks the ones the person cannot run", async () => {
    const lib = (await mgr.get("/reports/library")).body;
    expect(lib.reports.length).toBeGreaterThanOrEqual(40);
    expect(lib.reports.find((r: { key: string }) => r.key === "procurement_costs").available).toBe(false); // no purchase-cost access
    expect(lib.reports.find((r: { key: string }) => r.key === "bid_register").available).toBe(true);
    const bids = lib.sources.find((s: { key: string }) => s.key === "bids").columns.map((c: { key: string }) => c.key);
    expect(bids).not.toContain("cost");
    expect(bids).toContain("quotedValue");
  });

  it("runs with real metrics and never sends hidden values", async () => {
    const r = await mgr.post("/reports/run").send({ key: "bid_register", params: { period: "all" } });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.total).toBe(3);
    expect(r.body.metrics.won).toBe(1);
    expect(r.body.metrics.sent).toBe(3);
    expect(r.body.metrics.winRate).toBe(100);
    expect(JSON.stringify(r.body.rows)).not.toContain("\"cost\"");
    expect(r.body.hiddenSensitive).toContain("Internal cost");
    const s = (await sup.post("/reports/run").send({ key: "bid_register", params: { columns: ["ref", "cost", "marginPct"] } })).body;
    expect(s.rows[0].cost).toBeTruthy();
    expect((await mgr.post("/reports/run").send({ key: "procurement_costs" })).status).toBe(403);
    // Executives only see their own workspace's bids
    expect((await ex.post("/reports/run").send({ key: "bid_register" })).body.total).toBe(0);
    expect((await ex.post("/reports/run").send({ key: "margin" })).status).toBe(403);
  });

  it("groups, filters and compares periods", async () => {
    const g = (await mgr.post("/reports/run").send({ key: "client_wise", params: { compare: true, period: "this_month" } })).body;
    expect(g.groups[0]).toMatchObject({ client: "Orbit Foods", count: 3, won: 1 });
    expect(g.previous.total).toBe(0);
    expect((await mgr.post("/reports/run").send({ key: "won" })).body.total).toBe(1);
    expect((await mgr.post("/reports/run").send({ key: "bid_register", params: { clientGroup: "Nope" } })).body.total).toBe(0);
  });
});

describe("Exports", () => {
  it("builds a multi-sheet Excel workbook in the background without hidden columns", async () => {
    const e = await mgr.post("/reports/exports").send({ key: "bid_register", params: {}, format: "xlsx", structure: "SHEETS" });
    expect(e.status).toBe(201);
    const done = await waitExport(mgr, e.body.id);
    expect(done.status, done.error).toBe("DONE");
    const f = await mgr.get(`/reports/exports/${e.body.id}/download`).buffer(true).parse(binary);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(f.body);
    const names = wb.worksheets.map((w) => w.name);
    expect(names).toEqual(expect.arrayContaining(["Executive Summary", "Master Register", "Both (mixed-method) Summary", "Both (mixed-method) Detail"]));
    const headers = (wb.getWorksheet("Master Register")!.getRow(1).values as string[]).filter(Boolean);
    expect(headers).toContain("Quoted value");
    expect(headers).not.toContain("Internal cost");
    expect((await ex.get(`/reports/exports/${e.body.id}/download`)).status).toBe(404); // not their export
  });

  it("exports CSV, PDF, HTML, JSON and ZIP", async () => {
    for (const [format, magic] of [["csv", "﻿Bid"], ["pdf", "%PDF"], ["html", "<!DOCTYPE"], ["json", "{"], ["zip", "PK"]] as const) {
      const e = await sup.post("/reports/exports").send({ key: "bid_register", params: {}, format });
      const d = await waitExport(sup, e.body.id);
      expect(d.status, `${format}: ${d.error}`).toBe("DONE");
      const f = await sup.get(`/reports/exports/${e.body.id}/download`).buffer(true).parse(binary);
      expect(f.body.subarray(0, 12).toString("utf8").startsWith(magic), format).toBe(true);
      if (format === "csv") expect(f.body.toString("utf8")).toContain("Internal cost");
    }
  });
});

describe("Custom builder, saved reports and schedules", () => {
  it("saves a custom report with calculated fields that only see allowed columns", async () => {
    const s = await mgr.post("/reports/saved").send({ name: "Value check", source: "bids", config: { columns: ["ref", "quotedValue"], calculated: [{ key: "double", label: "Double", formula: "quotedValue * 2" }, { key: "leak", label: "Leak", formula: "cost * 1" }] } });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    const r = (await mgr.post("/reports/run").send({ key: `saved:${s.body.id}` })).body;
    expect(Number(r.rows[0].double)).toBe(Number(r.rows[0].quotedValue) * 2);
    expect(r.rows[0].leak).toBeNull();
    expect((await mgr.post("/reports/saved").send({ name: "Shared", source: "bids", config: {}, shared: true })).status).toBe(403);
    expect((await ex.post("/reports/run").send({ key: `saved:${s.body.id}` })).status).toBe(404);
  });

  it("schedules need approval to send to others and deliver per-recipient exports by secure link", async () => {
    const supId = (await prisma.user.findFirstOrThrow({ where: { email: "rita@r1.example" } })).id;
    const base = { name: "Weekly register", reportKey: "bid_register", format: "csv", frequency: "WEEKLY", weekday: 1, time: "09:00", timezone: "Asia/Kolkata", delivery: "LINK" };
    expect((await mgr.post("/reports/schedules").send({ ...base, recipientIds: [supId] })).status).toBe(403); // outside scope
    const s = await mgr.post("/reports/schedules").send({ ...base, recipientIds: [exId] });
    expect(s.status, JSON.stringify(s.body)).toBe(201);
    expect(s.body.status).toBe("PENDING_APPROVAL");
    expect((await mgr.patch(`/reports/schedules/${s.body.id}`).send({ action: "approve" })).status).toBe(403);
    const ap = (await sup.patch(`/reports/schedules/${s.body.id}`).send({ action: "approve" })).body;
    expect(ap.status).toBe("ACTIVE");
    expect(new Date(ap.nextRunAt).getTime()).toBeGreaterThan(Date.now());
    const before = mails.length;
    const run = (await sup.patch(`/reports/schedules/${s.body.id}`).send({ action: "run_now" })).body;
    expect(run.lastStatus, run.lastError).toBe("OK");
    const exExport = await prisma.reportExport.findFirst({ where: { userId: exId, scheduleId: s.body.id } });
    expect(exExport?.rows).toBe(0); // generated with the executive's own scope
    const sent = mails.slice(before);
    expect(sent.length).toBe(2);
    const token = /\/api\/public\/reports\/([\w-]+)/.exec(sent.join("\n").replace(/=\r\n/g, ""))![1];
    expect((await anon.get(`/public/reports/${token}`)).status).toBe(200);
    expect((await anon.get(`/public/reports/${"x".repeat(32)}`)).status).toBe(404);
  });
});

describe("Follow-up engine", () => {
  let seq = "";
  it("starts a sequence only for eligible bids and prevents duplicates", async () => {
    const r = await mgr.post("/followups").send({ bidId, mode: "AUTO" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    seq = r.body.id;
    expect(r.body.recipients).toEqual(["omar@orbit.example"]);
    expect((await mgr.post("/followups").send({ bidId })).status).toBe(409);
    expect((await mgr.post("/followups").send({ bidId: bid2 })).body.message).toMatch(/won/);
    expect([403, 404]).toContain((await ex.post("/followups").send({ bidId })).status);
    expect((await mgr.post("/followups").send({ bidId: bid3, recipients: ["stranger@else.example"] })).status).toBe(403);
  });

  it("sends now and on schedule, revalidating before each send", async () => {
    const before = mails.length;
    const s = (await mgr.patch(`/followups/${seq}`).send({ action: "send_now" })).body;
    expect(s.attempts).toBe(1);
    expect(mails.length).toBe(before + 1);
    expect(mails[mails.length - 1]).toContain("Omar Ruiz");
    await prisma.followUpSequence.update({ where: { id: seq }, data: { nextAt: new Date(Date.now() - 1000) } });
    await app.get(FollowUpsService).runDue();
    expect((await prisma.followUpSequence.findUniqueOrThrow({ where: { id: seq } })).attempts).toBe(2);
  });

  it("records a client reply, classifies it and stops automation", async () => {
    const r = await mgr.post(`/bids/${bidId}/client-reply`).send({ text: "Thanks. Your price is too high for our budget, can you reduce the price?" });
    expect(r.status).toBe(201);
    expect(r.body.classification.label).toBe("pricing_objection");
    expect(r.body.suggestion.status).toBe("negotiation");
    expect((await mgr.get(`/followups/${seq}`)).body.status).toBe("STOPPED");
    const unclear = (await mgr.post(`/bids/${bidId}/client-reply`).send({ text: "ok" })).body;
    expect(unclear.classification.needsReview).toBe(true);
    expect((await mgr.patch(`/remarks/${unclear.remark.id}/review`).send({ classification: "under_review" })).body.needsReview).toBe(false);
    expect((await mgr.put(`/remarks/${unclear.remark.id}`).send({ text: "changed" })).status).toBe(403); // original client text is preserved
  });

  it("bulk-assigns follow-ups to unanswered bids and explains exclusions", async () => {
    const o = (await mgr.post("/followups/opportunities").send({})).body;
    expect(o.rows.find((r: { id: string }) => r.id === bid3).reason).toBeNull();
    expect(o.note).toMatch(/Mailbox history import is not connected/);
    const b = (await mgr.post("/followups/bulk").send({ filters: {}, sequence: { mode: "SEMI" } })).body;
    expect(b.created.length).toBe(1);
    const why = Object.fromEntries(b.skipped.map((s: { ref: string; reason: string }) => [s.ref, s.reason]));
    expect(Object.values(why)).toEqual(expect.arrayContaining(["Bid is won", "The client already replied"]));
    const s3 = await prisma.followUpSequence.findFirstOrThrow({ where: { bidId: bid3, status: "ACTIVE" } });
    await prisma.followUpSequence.update({ where: { id: s3.id }, data: { nextAt: new Date(Date.now() - 1000) } });
    const before = mails.length;
    await app.get(FollowUpsService).runDue();
    expect((await prisma.followUpSequence.findUniqueOrThrow({ where: { id: s3.id } })).status).toBe("AWAITING_APPROVAL");
    expect(mails.length).toBe(before);
    const ap = (await mgr.patch(`/followups/${s3.id}`).send({ action: "approve" })).body;
    expect(ap.attempts).toBe(1);
    expect(mails.length).toBe(before + 1);
  });

  it("honours opt-outs", async () => {
    const r = (await mgr.post(`/bids/${bid3}/client-reply`).send({ text: "Please unsubscribe me from these emails", fromEmail: "omar@orbit.example" })).body;
    expect(r.classification.label).toBe("opt_out");
    expect(await prisma.suppression.count({ where: { tenantId, email: "omar@orbit.example" } })).toBe(1);
    expect((await mgr.post("/followups").send({ bidId: bid3 })).status).toBe(409);
  });

  it("feeds follow-up and remark reports", async () => {
    expect((await mgr.post("/reports/run").send({ key: "followup_performance" })).body.total).toBeGreaterThanOrEqual(3);
    expect((await mgr.post("/reports/run").send({ key: "client_feedback" })).body.total).toBeGreaterThanOrEqual(3);
  });
});

describe("Remarks", () => {
  it("adds remarks with mentions and keeps edit history", async () => {
    const r = await mgr.post(`/bids/${bidId}/remarks`).send({ kind: "INTERNAL", text: "Client wants a 5% cut", tags: ["pricing"], mentions: [exId], priority: "HIGH", nextActionAt: "2027-01-05" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(await prisma.notification.count({ where: { userId: exId, type: "remark.mention" } })).toBe(1);
    const e = (await mgr.put(`/remarks/${r.body.id}`).send({ text: "Client wants a 4% cut" })).body;
    expect(e.history[0].text).toBe("Client wants a 5% cut");
    const list = (await mgr.get(`/bids/${bidId}/remarks`)).body;
    expect(list.remarks.length).toBeGreaterThanOrEqual(3);
    expect((await mgr.post(`/bids/${bidId}/remarks`).send({ kind: "CLIENT_FEEDBACK", text: "x" })).status).toBe(400);
  });
});
