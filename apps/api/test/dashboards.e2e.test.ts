import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { createServer, Server } from "http";
import { AddressInfo } from "net";
import { createHmac } from "crypto";
import ExcelJS from "exceljs";
import { DEFAULT_TAT } from "@sampbidx/core";
import { TatService } from "../src/dashboards/tat.service";
import { ProjectSyncService } from "../src/dashboards/project-sync.service";
import { agent, giveTeam, importFile, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** Bid, Vendor and PM Dashboards, the TAT clock and the SAMPTREK project sync. Starts from an empty database. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
const HOUR = 3600_000;
let app: INestApplication;
let sup: A, admin: A, mem: A, mem2: A, other: A;
let tenantId = "", teamId = "", memId = "", clientId = "", client2 = "";
let bid: { id: string; ref: string; rfqId: string };
const vendors: string[] = [];
const iso = (ms: number) => new Date(Date.now() + ms).toISOString();
const newBid = async (a: A, body: object) => { const r = await a.post("/bids").send(body); expect(r.status, JSON.stringify(r.body)).toBe(201); return prisma.bid.findUniqueOrThrow({ where: { id: r.body.id }, select: { id: true, ref: true, rfqId: true } }) as Promise<{ id: string; ref: string; rfqId: string }>; };
const b64 = (s: string) => Buffer.from(s).toString("base64");

// A SAMPTREK that speaks the API of the integration document
let trek: Server; let trekUrl = ""; let trekProjects: Record<string, unknown>[] = []; let trekDown = false, tokenCalls = 0, revoked = ""; const trekHits: string[] = [];

beforeAll(async () => {
  await resetDb();
  process.env.INTEGRATIONS_ALLOW_PRIVATE = "true"; process.env.INTEGRATIONS_ALLOW_HTTP = "true";
  trek = createServer((req, res) => {
    const url = new URL(req.url!, "http://x"); trekHits.push(`${req.method} ${req.url}`); res.setHeader("Content-Type", "application/json");
    const out = (code: number, body: unknown) => { res.writeHead(code); res.end(JSON.stringify(body)); };
    if (url.pathname === "/oauth/token") { if (req.headers.authorization !== `Basic ${Buffer.from("cid:csecret").toString("base64")}`) return out(401, { error: "invalid_client" }); tokenCalls++; return out(200, { access_token: `tok-${tokenCalls}`, token_type: "Bearer", expires_in: 3600 }); }
    if (trekDown) return out(503, { error: { code: "UNAVAILABLE", message: "Maintenance" } });
    const auth = String(req.headers.authorization ?? ""); if (!auth.startsWith("Bearer tok-") || auth === `Bearer ${revoked}`) return out(401, { error: { code: "UNAUTHENTICATED", message: "Token expired" } });
    if (url.pathname === "/api/v1/integration/health") return out(200, { status: "ok" });
    if (req.method === "POST") return out(200, { project_id: "TRK-1" });
    if (url.pathname === "/api/v1/projects" || url.pathname === "/api/v1/projects/updated-since") {
      const since = url.searchParams.get("since"); const all = trekProjects.filter((p) => !since || String(p.updated_at) >= since); const at = Number(url.searchParams.get("cursor") ?? 0);
      return out(200, { data: all.slice(at, at + 2), next_cursor: at + 2 < all.length ? String(at + 2) : null, has_more: at + 2 < all.length });
    }
    out(404, { error: { code: "NOT_FOUND", message: "No such address" } });
  });
  await new Promise<void>((r) => trek.listen(0, "127.0.0.1", () => r())); trekUrl = `http://127.0.0.1:${(trek.address() as AddressInfo).port}`;

  const r = await makeApp(); app = r.app;
  const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const mk = async (name: string, slug: string, email: string) => (await owner.post("/console/clients").send({ name, slug, planId: plan.id, admin: { name: `${name} Admin`, email } })).body;
  const c = await mk("Desk One", "desk-one", "sue@d1.example"), c2 = await mk("Desk Two", "desk-two", "ola@d2.example");
  tenantId = c.client.id; sup = await signIn(app, c.admin.username, null); other = await signIn(app, c2.admin.username, null);
  const t = (await sup.post("/org/teams").send({ name: "Team A" })).body, t2 = (await sup.post("/org/teams").send({ name: "Team B" })).body; teamId = t.id;
  const person = async (name: string, email: string, workspaceId: string, role: string) => signIn(app, (await sup.post("/org/users").send({ name, email, workspaceId, role })).body.username, null);
  admin = await person("Ada Admin", "ada@d1.example", t.id, "ADMIN"); mem = await person("Mia Member", "mia@d1.example", t.id, "MEMBER"); mem2 = await person("Moe Member", "moe@d1.example", t2.id, "MEMBER");
  memId = (await prisma.user.findUniqueOrThrow({ where: { email: "mia@d1.example" } })).id;
  clientId = (await sup.post("/companies").send({ type: "CLIENT", name: "Zenith Beverages", currency: "USD", contacts: [{ name: "Marta Lopez", email: "marta@zenith.example", isPrimary: true }] })).body.id;
  client2 = (await sup.post("/companies").send({ type: "CLIENT", name: "Orion Foods", currency: "USD", contacts: [{ name: "Ivo Orion", email: "ivo@orion.example", isPrimary: true }] })).body.id;
});
afterAll(async () => { delete process.env.INTEGRATIONS_ALLOW_PRIVATE; delete process.env.INTEGRATIONS_ALLOW_HTTP; await app.close(); trek.close(); await prisma.$disconnect(); });

describe("TAT of a bid", () => {
  it("starts by itself with the time of the methodology", async () => {
    bid = await newBid(mem, { title: "Soft drinks U&A", clientId, category: "quantitative" });
    const t = (await sup.get(`/tat/bids/${bid.rfqId}`)).body;
    expect(t.clock.minutes).toBe(30); expect(+new Date(t.clock.deadline) - +new Date(t.clock.startedAt)).toBe(30 * 60_000);
    const q = await newBid(mem, { title: "Shopper groups", clientId, category: "qualitative" });
    expect((await sup.get(`/tat/bids/${q.rfqId}`)).body.clock.minutes).toBe(60);
  });
  it("takes a time of its own only from people who may set it", async () => {
    expect((await mem.post("/bids").send({ title: "Own time", clientId, category: "quantitative", tatMinutes: 240 })).status).toBe(403);
    const b = await newBid(admin, { title: "Own time", clientId: client2, category: "quantitative", tatMinutes: 240 });
    expect((await sup.get(`/tat/bids/${b.rfqId}`)).body.clock.minutes).toBe(240);
  });
  it("is extended only with a reason and keeps the first deadline", async () => {
    const before = (await sup.get(`/tat/bids/${bid.rfqId}`)).body;
    expect((await mem.post(`/tat/bids/${bid.rfqId}/extend`).send({ minutes: 30, reason: "Client agreed" })).status).toBe(403);
    expect((await admin.post(`/tat/bids/${bid.rfqId}/extend`).send({ minutes: 30, reason: "" })).status).toBe(400);
    const r = await admin.post(`/tat/bids/${bid.rfqId}/extend`).send({ minutes: 30, reason: "Client agreed on the phone" }); expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body.originalDeadline).toBe(before.clock.deadline); expect(+new Date(r.body.clock.deadline) - +new Date(before.clock.deadline)).toBe(30 * 60_000); expect(r.body.clock.startedAt).toBe(before.clock.startedAt);
    const e = r.body.events.at(-1); expect(e).toMatchObject({ kind: "EXTENDED", reason: "Client agreed on the phone", by: "Ada Admin", from: before.clock.deadline });
    await expect(prisma.tatEvent.deleteMany({ where: { rfqId: bid.rfqId } })).rejects.toThrow();
  });
  it("lets only full rights change the rules, and new rules apply to new bids", async () => {
    const s = (await sup.get("/tat/settings")).body; const { canEdit, ...rules } = s; expect(canEdit).toBe(true);
    expect((await admin.put("/tat/settings").send(rules)).status).toBe(403);
    const r = await sup.put("/tat/settings").send({ ...rules, rules: [{ id: "zenith", name: "Zenith", minutes: 45, enabled: true, basis: null, match: { clientId } }, ...rules.rules] }); expect(r.status, JSON.stringify(r.body)).toBe(200);
    const b = await newBid(mem, { title: "Client rule", clientId, category: "quantitative" }); expect((await sup.get(`/tat/bids/${b.rfqId}`)).body.clock).toMatchObject({ minutes: 45, rule: "Zenith" });
    expect((await sup.get(`/tat/bids/${bid.rfqId}`)).body.clock.minutes).toBe(60);
    expect((await other.get("/tat/settings")).body.rules.length).toBe(DEFAULT_TAT.rules.length);
  });
  it("reminds once per step and escalates to the Admin and Super Admin", async () => {
    const b = await newBid(mem, { title: "Reminder bid", clientId: client2, category: "quantitative" }); const start = +(await prisma.rfq.findUniqueOrThrow({ where: { id: b.rfqId } })).tatStartedAt!; const svc = app.get(TatService);
    const got = async (email: string) => { const u = await prisma.user.findUniqueOrThrow({ where: { email } }); return (await prisma.notification.findMany({ where: { userId: u.id, link: `/rfqs/${b.rfqId}`, type: { startsWith: "tat." } } })).map((n) => n.type); };
    await svc.tick(new Date(start + 16 * 60_000)); await svc.tick(new Date(start + 17 * 60_000));
    expect(await got("mia@d1.example")).toEqual(["tat.reminder"]); expect(await got("sue@d1.example")).toEqual([]);
    await svc.tick(new Date(start + 27.5 * 60_000)); expect(await got("ada@d1.example")).toEqual(["tat.reminder"]);
    await svc.tick(new Date(start + 30.5 * 60_000)); expect(await got("sue@d1.example")).toEqual(["tat.reached"]);
    await svc.tick(new Date(start + 61 * 60_000)); expect((await got("sue@d1.example")).sort()).toEqual(["tat.overdue", "tat.reached"]);
  });
});

describe("Bid Dashboard", () => {
  it("counts what its lists show", async () => {
    const s = (await sup.get("/desk/bids/summary")).body; expect(s.figures.received).toBe(await prisma.rfq.count({ where: { tenantId } }));
    for (const k of Object.keys(s.figures)) { const r = await sup.get(`/desk/bids?metric=${k}`); expect(r.status, k).toBe(200); expect(r.body.total, k).toBe(s.figures[k]); }
    for (const k of ["received", "new", "evaluation", "awaiting_costing", "submitted", "won", "lost", "pending", "cancelled"]) expect(s.figures[k], k).toBeTypeOf("number");
    for (const k of ["tat_met", "tat_missed", "tat_approaching", "tat_overdue"]) expect((await sup.get(`/desk/bids?metric=${k}`)).status, k).toBe(200); // TAT management opens these
    expect(s.received.day.at(-1).count).toBe(s.figures.received); const last = s.received.day.at(-1); expect((await sup.get(`/desk/bids?receivedFrom=${last.from}&receivedTo=${last.to}`)).body.total).toBe(last.count);
    expect(s.statuses.reduce((a: number, x: { count: number }) => a + x.count, 0)).toBe(s.figures.received); expect(JSON.stringify(s)).not.toMatch(/"tat|clock|compliance/i);
    for (const step of s.conversion.slice(1)) expect((await sup.get(`/desk/bids?stage=${step.stages.join(",")}`)).body.total, step.key).toBe(step.count);
  });
  it("adds up values over currencies, only for people who may see them", async () => {
    const [a, b, c] = await prisma.bid.findMany({ where: { tenantId, archivedAt: null, rfqId: { not: null } }, orderBy: { createdAt: "asc" }, take: 3 }); const keep = [a, b, c].map((x) => ({ id: x.id, quotedValue: x.quotedValue, currency: x.currency, submittedAt: x.submittedAt, status: x.status, decidedAt: x.decidedAt, awardedValue: x.awardedValue }));
    await prisma.exchangeRate.create({ data: { tenantId, base: "USD", currency: "EUR", rate: 2, effectiveDate: new Date("2020-01-01"), source: "MANUAL" } });
    await prisma.bid.updateMany({ where: { tenantId }, data: { quotedValue: null } });
    await prisma.bid.update({ where: { id: a.id }, data: { quotedValue: 1000, currency: "USD", submittedAt: new Date() } }); await prisma.bid.update({ where: { id: b.id }, data: { quotedValue: 700, currency: "EUR" } }); await prisma.bid.update({ where: { id: c.id }, data: { quotedValue: 5, currency: "JPY" } });
    const s = (await sup.get("/desk/bids/summary")).body; expect(s.value).toMatchObject({ currency: "USD", submitted: 1000, open: 2400, missingRates: ["JPY"] }); expect(s.value.months.at(-1)).toMatchObject({ value: 1000, count: 1 }); expect(s.value.top.map((x: { value: number }) => x.value)).toEqual([1400, 1000]);
    const today = s.submitted.day.at(-1); expect(today.count).toBe(1); expect((await sup.get(`/desk/bids?submittedFrom=${today.from}&submittedTo=${today.to}`)).body.total).toBe(1);
    const order = async (q: string) => (await sup.get(`/desk/bids?pageSize=200&${q}`)).body.items as { value: string | null; priority: string; lastActivityAt: string }[];
    expect((await order("sort=value&dir=desc")).slice(0, 2).map((x) => Number(x.value))).toEqual([700, 1000]); expect((await order("sort=value&dir=asc")).slice(0, 2).map((x) => Number(x.value))).toEqual([1000, 700]);
    const act = (await order("sort=activity&dir=desc")).map((x) => +new Date(x.lastActivityAt)); expect(act).toEqual([...act].sort((x, y) => y - x));
    await giveTeam(sup, teamId, { view_selling: "none" }); const m = (await mem.get("/desk/bids/summary")).body; expect(m.value).toBeNull(); expect(m.clients.every((x: object) => !("value" in x))).toBe(true); expect((await mem.get("/desk/bids")).body.items.every((x: object) => !("value" in x))).toBe(true); await giveTeam(sup, teamId, { view_selling: "view" });
    for (const { id, ...data } of keep) await prisma.bid.update({ where: { id }, data }); await prisma.exchangeRate.deleteMany({ where: { tenantId, currency: "EUR" } });
  });
  it("compares with the period before", async () => {
    const r = await prisma.rfq.findFirstOrThrow({ where: { tenantId }, orderBy: { createdAt: "asc" } }); const n = await prisma.rfq.count({ where: { tenantId } }); await prisma.rfq.update({ where: { id: r.id }, data: { receivedAt: new Date(Date.now() - 40 * 86400_000) } });
    const all = (await sup.get("/desk/bids/summary")).body; expect(all.figures.received).toBe(n); expect(all.compare).toMatchObject({ days: 30, values: { received: { now: n - 1, before: 1 } } });
    const month = (await sup.get("/desk/bids/summary?period=last_30_days")).body; expect(month.compare).toMatchObject({ days: null, values: { received: { now: n - 1, before: 1 } } }); expect(month.figures.received).toBe(n - 1);
    await prisma.rfq.update({ where: { id: r.id }, data: { receivedAt: r.receivedAt } });
  });
  it("compares calendar days of the organisation, not of UTC", async () => {
    // A place where it is another date than in UTC, whatever the hour of this test.
    const { settings } = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } }); const old = settings as { scheduling?: object };
    const timezone = new Date().getUTCHours() >= 11 ? "Pacific/Kiritimati" : "Pacific/Pago_Pago"; await prisma.tenant.update({ where: { id: tenantId }, data: { settings: { ...old, scheduling: { ...old.scheduling, timezone } } } });
    const n = await prisma.rfq.count({ where: { tenantId } }); const r = await prisma.rfq.findFirstOrThrow({ where: { tenantId }, orderBy: { createdAt: "asc" } });
    for (const [days, period, now, before] of [[0, "", n, 0], [30, "", n - 1, 1], [30, "?period=last_30_days", n - 1, 1], [59, "?period=last_30_days", n - 1, 1], [60, "?period=last_30_days", n - 1, 0]] as const) {
      await prisma.rfq.update({ where: { id: r.id }, data: { receivedAt: new Date(Date.now() - days * 86400_000) } });
      expect((await sup.get(`/desk/bids/summary${period}`)).body.compare.values.received, `${days} days ${period}`).toEqual({ now, before });
    }
    await prisma.rfq.update({ where: { id: r.id }, data: { receivedAt: r.receivedAt } }); await prisma.tenant.update({ where: { id: tenantId }, data: { settings: settings as object } });
  });
  it("shows the bids that matter and what happened, within the reach of each person", async () => {
    const g = (await sup.get("/desk/bids/spotlight")).body as { key: string; metric: string | null; total: number; items: { id: string; reason: string | null }[] }[]; expect(g.map((x) => x.key)).toEqual(["attention", "priority", "recent", "waiting", "submitted"]);
    for (const x of g.filter((y) => y.metric)) expect((await sup.get(`/desk/bids?metric=${x.metric}`)).body.total, x.key).toBe(x.total); expect(g[0].items.every((x) => x.reason)).toBe(true);
    const feed = (await sup.get("/desk/bids/activity")).body as { kind: string; at: string; bid: { ref: string } }[]; expect(feed.length).toBeGreaterThan(0); expect(feed.map((x) => +new Date(x.at))).toEqual(feed.map((x) => +new Date(x.at)).sort((a, b) => b - a));
    for (const k of ["received", "assigned", "status", "costing", "submitted", "result", "people"]) { const r = await sup.get(`/desk/bids/activity?kind=${k}`); expect(r.status, k).toBe(200); expect(r.body.every((x: { kind: string }) => x.kind === k), k).toBe(true); }
    expect((await other.get("/desk/bids/activity")).body).toEqual([]); expect((await mem2.get("/desk/bids/activity")).body).toEqual([]);
    const own = new Set(((await mem.get("/desk/bids?pageSize=200")).body.items as { ref: string }[]).map((x) => x.ref)); expect(((await mem.get("/desk/bids/activity")).body as typeof feed).every((x) => own.has(x.bid.ref))).toBe(true);
    await giveTeam(sup, teamId, { bid_dashboard: "none" }); expect((await mem.get("/desk/bids/activity")).status).toBe(403); expect((await mem.get("/desk/bids/spotlight")).status).toBe(403); await giveTeam(sup, teamId, { bid_dashboard: "view" });
  });
  it("follows the countries of a bid, also after they change", async () => {
    const values = { methodology: "Online survey (CAWI)", audience: "Car owners", sampleSize: 300, ir: 40, loi: 12 };
    const b = await newBid(mem, { title: "Car survey", clientId, category: "quantitative", specs: ["US", "DE"].map((country) => ({ country, overridden: [], locked: false, values })) });
    const row = async () => (await sup.get(`/desk/bids?q=${b.ref}`)).body.items[0]; expect(await row()).toMatchObject({ methodology: "Online survey (CAWI)", audience: "Car owners", sample: "600", ir: "40", loi: "12" });
    expect((await sup.put(`/bids/${b.id}/countries`).send({ countries: [{ country: "US", overridden: [], locked: false, values: { ...values, methodology: "CATI", sampleSize: 100 } }] })).status).toBe(200);
    expect(await row()).toMatchObject({ methodology: "CATI", sample: "100", countries: ["US"] }); expect((await sup.get("/desk/bids?methodology=CATI")).body.total).toBe(1);
  });
  it("reports finished bids for all time too", async () => {
    const some = await prisma.rfq.findFirstOrThrow({ where: { tenantId, tatDeadline: { not: null }, tatEndedAt: null }, orderBy: { createdAt: "desc" } }); const keep = { tatEndedAt: null, tatResult: null };
    await prisma.rfq.update({ where: { id: some.id }, data: { tatEndedAt: new Date(), tatResult: "MET" } });
    for (const period of ["all", "this_month"]) expect((await sup.get(`/tat/report?period=${period}`)).body.totals.finished, period).toBeGreaterThan(0);
    await prisma.rfq.update({ where: { id: some.id }, data: keep });
  });
  it("shows people only their own bids", async () => {
    expect((await mem2.get("/desk/bids")).body.total).toBe(0); expect((await mem2.get("/desk/bids/summary")).body.figures.received).toBe(0); expect((await other.get("/desk/bids")).body.total).toBe(0);
    const row = (await mem.get("/desk/bids?q=soft drinks")).body.items[0]; expect(row).toMatchObject({ ref: bid.ref, client: "Zenith Beverages", executive: "Mia Member", managers: ["Ada Admin"], internalCosting: "Not started" }); expect(row.clock.deadline).toBeTruthy();
  });
  it("follows switches of the Super Admin and exports files", async () => {
    await giveTeam(sup, teamId, { bid_dashboard: "none" }); expect((await mem.get("/desk/bids")).status).toBe(403); await giveTeam(sup, teamId, { bid_dashboard: "view" });
    expect((await mem.get("/desk/bids/export")).status).toBe(403);
    for (const f of ["xlsx", "csv", "pdf"]) { const r = await sup.get(`/desk/bids/export?format=${f}`).buffer(true).parse((res, cb) => { const d: Buffer[] = []; res.on("data", (x) => d.push(x)); res.on("end", () => cb(null, Buffer.concat(d))); }); expect(r.status, f).toBe(200); expect(r.body.length).toBeGreaterThan(200); if (f === "pdf") expect(r.body.subarray(0, 4).toString()).toBe("%PDF"); if (f === "xlsx") { const w = new ExcelJS.Workbook(); await w.xlsx.load(r.body); expect(w.worksheets[0].actualRowCount).toBeGreaterThan(3); } }
  });
});

describe("Vendor Dashboard: registration and import", () => {
  it("registers a vendor and refuses a second one with the same e-mail", async () => {
    const body = { name: "PanelWorks", currency: "USD", country: "IN", city: "Mumbai", countriesCovered: ["IN", "GB"], methodologies: ["CATI"], specializations: ["Healthcare"], audiences: ["B2B"], panelSize: 25000, preferredChannel: "EMAIL", priority: 1, contact: { name: "Raj", email: "raj@panelworks.example", phone: "+91 9800000000" } };
    const r = await sup.post("/desk/vendors").send(body); expect(r.status, JSON.stringify(r.body)).toBe(201); expect(r.body).toMatchObject({ vendorPriority: 1, city: "Mumbai", audiences: ["B2B"] }); expect(r.body.timeline.map((x: { kind: string }) => x.kind)).toContain("REGISTERED"); vendors.push(r.body.id);
    const d = await sup.post("/desk/vendors").send({ ...body, name: "Another name" }); expect(d.status).toBe(400); expect(d.body.duplicates[0].name).toBe("PanelWorks");
    expect((await mem.post("/desk/vendors").send({ ...body, name: "X Y", contact: { name: "a", email: "a@b.example" } })).status).toBe(403);
  });
  const head = "Supplier,Mail,Based in,Coverage,Methodology,Priority,Audience\n";
  const file = head + ["FieldNet,ana@fieldnet.example,UK,\"United Kingdom, India\",CATI,2,B2B", "Panel Works,raj@panelworks.example,India,India,Online,3,B2C", ",no@name.example,India,,,,", "Bad Mail,not-an-address,India,,,,", "Nowhere,x@nowhere.example,Atlantis,,,9,", "FieldNet Copy,ana@fieldnet.example,India,,,,", "Insight Asia,hello@insightasia.example,IN,India,Focus group,P4,HCP"].join("\n");
  it("checks every row first and saves nothing", async () => {
    const r = await sup.post("/imports/vendors/check").send({ name: "v.csv", dataBase64: b64(file) }); expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.summary).toMatchObject({ rows: 7, added: 2, same: 2, failed: 3 }); expect(r.body.mapping).toMatchObject({ name: 0, email: 1, country: 2 });
    expect(r.body.results.find((x: { row: number }) => x.row === 6).notes.length).toBe(2); expect(await prisma.company.count({ where: { tenantId, type: "VENDOR" } })).toBe(1);
  });
  it("creates the good rows once, updates known vendors only when asked", async () => {
    expect(await importFile(sup, "vendors", { name: "v.csv", dataBase64: b64(file) })).toMatchObject({ status: "DONE", added: 2, skipped: 2, failed: 3 });
    const again = await importFile(sup, "vendors", { name: "v.csv", dataBase64: b64(file), existing: "update", again: true }); expect(again).toMatchObject({ added: 0, updated: 1 }); expect(await prisma.company.count({ where: { tenantId, type: "VENDOR" } })).toBe(3);
    const pw = await prisma.company.findUniqueOrThrow({ where: { id: vendors[0] } }); expect(pw.city).toBe("Mumbai"); expect(pw.code).toMatch(/^VN/);
    for (const n of ["FieldNet", "Insight Asia"]) vendors.push((await prisma.company.findFirstOrThrow({ where: { tenantId, name: n } })).id);
  });
  it("reads 3,000 vendors in seconds", async () => {
    const big = head + Array.from({ length: 3000 }, (_, i) => `Bulk Vendor ${i} Research,b${i}@bulk.example,India,India,Online,4,B2C`).join("\n"); const t = Date.now();
    expect(await importFile(other, "vendors", { name: "big.csv", dataBase64: b64(big) })).toMatchObject({ added: 3000, failed: 0 }); expect(Date.now() - t).toBeLessThan(20_000);
    const l = Date.now(); expect((await other.get("/desk/vendors?q=bulk&pageSize=25")).body.total).toBe(3000); expect(Date.now() - l).toBeLessThan(3000);
  }, 60_000);
  it("changes many vendors at once and keeps a set priority locked", async () => {
    const r = await sup.post("/desk/vendors/bulk").send({ ids: vendors.slice(1), set: { priority: 2, addCountries: ["US"] } }); expect(r.body.changed).toBe(2);
    const v = await prisma.company.findUniqueOrThrow({ where: { id: vendors[1] } }); expect(v).toMatchObject({ vendorPriority: 2, priorityLocked: true }); expect(v.countriesCovered).toContain("US");
    expect((await mem.post("/desk/vendors/bulk").send({ ids: vendors, set: { vendorStatus: "INACTIVE" } })).status).toBe(403); expect((await other.post("/desk/vendors/bulk").send({ ids: vendors, set: { vendorStatus: "INACTIVE" } })).status).toBe(400);
    const t = await sup.get("/imports/vendors/template").buffer(true).parse((res, cb) => { const d: Buffer[] = []; res.on("data", (x) => d.push(x)); res.on("end", () => cb(null, Buffer.concat(d))); }); const w = new ExcelJS.Workbook(); await w.xlsx.load(t.body); expect(w.worksheets[0].getRow(1).values).toContain("Company name");
  });
});

describe("Vendor Dashboard: requests, costings and timers", () => {
  let reqId = "", inv: { id: string; vendorId: string }[] = [];
  it("sends one request to everybody who fits and leaves inactive vendors out", async () => {
    await sup.post(`/desk/vendors/${vendors[2]}/status`).send({ status: "INACTIVE", reason: "On leave" });
    const to = { mode: "all", filter: { country: "IN" } }; expect((await sup.post("/desk/vendors/eligible").send(to)).body).toMatchObject({ count: 2 });
    const body = { bidId: bid.id, to, title: "Costing for a survey", brief: "Please quote for Zenith Beverages", requirements: [{ country: "IN", sampleSize: 100 }], deadline: iso(24 * HOUR), requestedCosting: "CPI and set-up", methodology: "CATI", assignedToId: memId };
    expect((await mem2.post("/desk/vendors/distribute").send(body)).status).toBe(403);
    const r = await sup.post("/desk/vendors/distribute").send(body); expect(r.status, JSON.stringify(r.body)).toBe(201); expect(r.body).toMatchObject({ invited: 2, sent: true }); reqId = r.body.id;
    expect((await prisma.vendorRfq.findUniqueOrThrow({ where: { id: reqId } })).brief).not.toContain("Zenith"); inv = await prisma.vendorInvite.findMany({ where: { vendorRfqId: reqId }, select: { id: true, vendorId: true }, orderBy: { sentAt: "asc" } });
    const d = (await sup.get("/desk/vendors/requests")).body; expect(d.total).toBe(2); expect(d.items[0]).toMatchObject({ response: "SENT", sample: 100, assignedTo: "Mia Member", bid: { ref: bid.ref }, requestedCosting: "CPI and set-up" });
  });
  it("follows each vendor's own steps and never touches the client's clock", async () => {
    const clock = (await sup.get(`/tat/bids/${bid.rfqId}`)).body.clock; const [a, b] = [inv.find((x) => x.vendorId === vendors[0])!, inv.find((x) => x.vendorId === vendors[1])!];
    expect((await sup.patch(`/desk/vendors/requests/${a.id}`).send({ response: "ACKNOWLEDGED" })).status).toBe(200); expect((await sup.patch(`/desk/vendors/requests/${a.id}`).send({ response: "NEGOTIATION" })).status).toBe(400);
    expect((await sup.patch(`/desk/vendors/requests/${b.id}`).send({ dueAt: iso(2 * HOUR) })).status).toBe(200); expect((await sup.patch(`/desk/vendors/requests/${b.id}`).send({ dueAt: iso(90 * HOUR) })).status).toBe(400);
    for (const [i, cpi, extra] of [[a, "5", { additionalCharges: "20", taxes: "10", sampleAvailable: 80 }], [b, "8", {}]] as const) { const q = await sup.post(`/procurement/invites/${i.id}/quote`).send({ currency: "USD", lines: [{ country: "IN", cpi, setupFee: null, feasible: 100 }], timelineDays: 7, ...extra }); expect(q.status, JSON.stringify(q.body)).toBeLessThan(300); }
    const after = (await sup.get(`/tat/bids/${bid.rfqId}`)).body; expect(after.clock.deadline).toBe(clock.deadline); expect(after.clock.startedAt).toBe(clock.startedAt); expect(after.clock.endedAt ?? null).toBeNull(); expect(after.vendors).toHaveLength(2); expect(after.vendors.every((v: { clock: { endedAt: string } }) => v.clock.endedAt)).toBe(true);
  });
  it("compares costings side by side without choosing one", async () => {
    const c = await sup.get(`/desk/vendors/costings/${bid.id}`); expect(c.status).toBe(200); expect(c.body.spread).toEqual([{ currency: "USD", count: 2, lowest: "530.00", highest: "800.00", average: "665.00" }]); const row = c.body.rows.find((x: { vendorId: string }) => x.vendorId === vendors[0]); expect(row.quote).toMatchObject({ total: "530.00", feasible: 80, coverage: 80 });
    expect(await prisma.vendorInvite.count({ where: { vendorRfqId: reqId, status: "SELECTED" } })).toBe(0); expect((await mem.get(`/desk/vendors/costings/${bid.id}`)).status).toBe(403);
    const seen = (await mem.get("/desk/vendors/requests")).body.items; expect(seen).toHaveLength(2); expect(seen[0].quote).toMatchObject({ total: null, hidden: true }); expect((await mem2.get("/desk/vendors/requests")).body.total).toBe(0);
  });
  it("shows one vendor with its history and hides prices and foreign bids", async () => {
    await sup.post(`/desk/vendors/${vendors[0]}/activity`).send({ kind: "ISSUE", text: "Late data file", bidId: bid.id }); const v = (await sup.get(`/desk/vendors/${vendors[0]}`)).body; const kinds = v.timeline.map((x: { kind: string }) => x.kind);
    expect(kinds).toEqual(expect.arrayContaining(["REGISTERED", "UPDATED", "RFQ_SENT", "PHASE", "COSTING", "ISSUE"])); expect(v.stats).toMatchObject({ sent: 1, answered: 1, quoted: 1, issues: 1 }); expect(v.timeline.find((x: { kind: string }) => x.kind === "COSTING")).toMatchObject({ amount: "530.00", bid: { ref: bid.ref } });
    const m = (await mem2.get(`/desk/vendors/${vendors[0]}`)).body; expect(JSON.stringify(m.timeline)).not.toContain(bid.ref); expect(JSON.stringify(m.timeline)).not.toContain("530.00"); expect((await other.get(`/desk/vendors/${vendors[0]}`)).status).toBe(404);
  });
  it("counts vendors as its lists do", async () => {
    const s = (await sup.get("/desk/vendors/summary")).body; expect(s.figures).toMatchObject({ total: 3, active: 2, inactive: 1, priority: 2, sent: 2, received: 2, pending: 0, activeBids: 2 }); expect(s.rates).toMatchObject({ response: 100, costing: 100 });
    for (const [q, k] of [["status=ACTIVE", "active"], ["group=new", "new"], ["group=priority", "priority"], ["group=active_bids", "activeBids"], ["group=waiting", "waiting"]]) expect((await sup.get(`/desk/vendors?${q}`)).body.total, q).toBe(s.figures[k]);
  });
  it("ranks by its rules but leaves locked priorities alone", async () => {
    await sup.post(`/desk/vendors/${vendors[0]}/priority`).send({ priority: 4, locked: true, reason: "Contract ended" }); await sup.post(`/desk/vendors/${vendors[1]}/priority`).send({ priority: 4, locked: false });
    const r = (await sup.get("/desk/vendors/ranking")).body; expect((await admin.put("/desk/vendors/ranking").send({ ...r, minRequests: 1 })).status).toBe(403); const { canEdit: _c, preview: _p, ...rules } = r; const s = await sup.put("/desk/vendors/ranking").send({ ...rules, minRequests: 1 }); expect(s.status, JSON.stringify(s.body)).toBe(200); expect(s.body.preview.changes.map((x: { id: string }) => x.id)).toEqual([vendors[1]]);
    expect((await sup.post("/desk/vendors/ranking/apply")).body.changed).toBe(1); expect((await prisma.company.findUniqueOrThrow({ where: { id: vendors[0] } })).vendorPriority).toBe(4); expect((await prisma.company.findUniqueOrThrow({ where: { id: vendors[1] } })).vendorPriority).toBeLessThan(4);
  });
  it("lets a vendor acknowledge a request on its private page", async () => {
    const r = (await sup.post("/desk/vendors/distribute").send({ bidId: bid.id, to: { mode: "ids", ids: [vendors[0]] }, title: "Second question", requirements: [{ country: "IN", sampleSize: 50 }], deadline: iso(5 * HOUR) })).body; const i = await prisma.vendorInvite.findFirstOrThrow({ where: { vendorRfqId: r.id } });
    const link = (await sup.get(`/procurement/invites/${i.id}/link`)).body; const token = String(link.url ?? link.link).split("/").pop()!; const v = agent(app); expect((await v.post(`/public/vendor/${token}/acknowledge`)).status).toBe(201); expect((await sup.get(`/desk/vendors/requests?bidId=${bid.id}&response=ACKNOWLEDGED`)).body.total).toBe(1);
  });
});

describe("PM Dashboard and the SAMPTREK sync", () => {
  const sync = async (a: A, body: object = {}) => { const r = await a.post("/desk/projects/sync").send(body); expect(r.status, JSON.stringify(r.body)).toBe(200); for (let i = 0; i < 100; i++) { const x = await prisma.syncRun.findUniqueOrThrow({ where: { id: r.body.id } }); if (x.status !== "RUNNING") return x; await new Promise((d) => setTimeout(d, 50)); } throw new Error("sync did not end"); };
  const day = (n: number) => iso(n * 24 * HOUR).slice(0, 10);
  it("connects with OAuth 2.0 and shows an honest state before", async () => {
    expect((await sup.get("/desk/projects/summary")).body).toMatchObject({ figures: { total: 0 }, connection: { status: "NOT_CONNECTED" } });
    expect((await sup.put("/integrations/samptrek").send({ baseUrl: trekUrl, authType: "OAUTH2", credentials: { clientId: "cid" } })).status).toBe(400);
    const s = await sup.put("/integrations/samptrek").send({ baseUrl: trekUrl, authType: "OAUTH2", credentials: { clientId: "cid", clientSecret: "csecret" }, options: { autoSync: true, syncEveryMinutes: 15 } }); expect(s.status, JSON.stringify(s.body)).toBe(200); expect(JSON.stringify(s.body)).not.toContain("csecret");
    const t = await sup.post("/integrations/samptrek/test"); expect(t.body.status, JSON.stringify(t.body.lastError)).toBe("CONNECTED"); expect(tokenCalls).toBe(1);
  });
  it("reads every page once, then only changes, and never makes a second copy", async () => {
    const at = iso(-HOUR); const p = (id: string, x: object) => ({ project_id: id, project_name: `Project ${id}`, client_name: "Zenith Beverages", project_manager: { name: "Pia Manager" }, start_date: day(-30), updated_at: at, status: "in_progress", completion_percent: 40, internal_budget: 99999, ...x });
    trekProjects = [p("T1", { bid_id: bid.ref, expected_completion_date: day(-3) }), p("T2", { bid_id: bid.ref, expected_completion_date: day(3) }), p("T3", { status: "On Hold" }), p("T4", { status: "Completed", completion_percent: 100, closure_date: day(-1) }), { project_id: "T5", updated_at: at }];
    const r = await sync(sup); expect(r).toMatchObject({ kind: "INITIAL", status: "PARTIAL", fetched: 5, created: 4, failed: 1 }); expect(r.error).toContain("T5"); expect(JSON.stringify(await prisma.projectTracking.findMany({ where: { tenantId } }))).not.toContain("99999");
    trekProjects = trekProjects.filter((x) => x.project_id !== "T5"); expect(await sync(sup)).toMatchObject({ kind: "INITIAL", status: "SUCCESS", created: 0, unchanged: 4 });
    trekProjects[2] = { ...trekProjects[2], status: "in progress", updated_at: iso(60_000) }; expect(await sync(sup)).toMatchObject({ kind: "MANUAL", fetched: 1, updated: 1 }); expect(trekHits.at(-1)).toContain("updated-since?since="); expect(await prisma.projectTracking.count({ where: { tenantId, externalId: { not: null } } })).toBe(4);
    const l = (await sup.get("/desk/projects?sort=ref")).body.items; expect(l[0]).toMatchObject({ projectId: "T1", bidRef: bid.ref, manager: "Pia Manager", deadline: "overdue", progress: 40 }); expect(l[1].bid).toBeNull();
    expect(await prisma.integrationLog.count({ where: { tenantId, action: "project_mapping", status: "CONFLICT" } })).toBeGreaterThan(0);
    const s = (await sup.get("/desk/projects/summary")).body; expect(s.figures).toMatchObject({ total: 4, overdue: 1, soon: 1, closed: 1, unlinked: 3 }); expect(s.overdue).toMatchObject({ longestDays: 4, averageDays: 4, buckets: [{ count: 1 }, { count: 0 }, { count: 0 }] }); expect(s.closing).toMatchObject({ closed: 1, awaitingClosure: 0, measured: 0, onTimePercent: null, averageDays: 29 }); expect(s.trend.reduce((n: number, x: { completed: number }) => n + x.completed, 0)).toBe(1); expect(s.trend.reduce((n: number, x: { started: number }) => n + x.started, 0)).toBe(4); expect(s.reportedAt).toBeTruthy(); for (const [q, k] of [["group=overdue", "overdue"], ["group=soon", "soon"], ["state=CLOSED", "closed"], ["group=unlinked", "unlinked"]]) expect((await sup.get(`/desk/projects?${q}`)).body.total, q).toBe(s.figures[k]);
  });
  it("renews a withdrawn token, and tries again after a failure", async () => {
    revoked = `tok-${tokenCalls}`; const n = tokenCalls; expect((await sync(sup)).status).toBe("SUCCESS"); expect(tokenCalls).toBe(n + 1);
    trekDown = true; expect(await sync(sup)).toMatchObject({ status: "FAILED" }); const svc = app.get(ProjectSyncService); const runs = () => prisma.syncRun.count({ where: { tenantId } }); const k = await runs();
    await svc.scheduled(new Date(Date.now() + 2 * 60_000)); expect(await runs()).toBe(k); trekDown = false; await prisma.integrationConnection.updateMany({ where: { tenantId, provider: "samptrek" }, data: { status: "CONNECTED" } });
    await svc.scheduled(new Date(Date.now() + 6 * 60_000)); expect(await prisma.syncRun.findFirst({ where: { tenantId }, orderBy: { startedAt: "desc" } })).toMatchObject({ kind: "RETRY", status: "SUCCESS" });
  });
  it("takes signed messages and ignores older news", async () => {
    const secret = (await sup.post("/integrations/samptrek/webhook-secret")).body.secret as string; let n = 0;
    const hook = (event: string, data: object, key = secret) => { const body = JSON.stringify({ event, data }); const ts = Math.floor(Date.now() / 1000); return request(app.getHttpServer()).post("/api/hooks/samptrek/desk-one").set("Content-Type", "application/json").set("X-Samp-Timestamp", String(ts)).set("X-Samp-Event-Id", `e-${n++}`).set("X-Samp-Signature", `sha256=${createHmac("sha256", key).update(`${ts}.${body}`).digest("hex")}`).send(body); };
    expect((await hook("project.created", { project_id: "T9", project_name: "Nine" }, "wrong")).status).toBe(403);
    expect((await hook("project.created", { project_id: "T9", project_name: "Nine", status: "new", updated_at: iso(-5000) })).status).toBe(200); expect((await hook("project.updated", { project_id: "T9", status: "completed", completion_percent: 100, updated_at: iso(-3000) })).status).toBe(200);
    await hook("project.status_changed", { project_id: "T9", status: "on_hold", updated_at: iso(-4000) }); expect(await prisma.projectTracking.findFirstOrThrow({ where: { tenantId, externalId: "T9" } })).toMatchObject({ state: "COMPLETED", projectStatus: "completed", progress: 100 });
  });
  it("finds the bid by its BID- number in either field", async () => {
    const svc = app.get(ProjectSyncService); const b = await newBid(mem2, { title: "Named by number", clientId, category: "quantitative" });
    await svc.apply(tenantId, { project_id: "T77", project_name: "Seventy", sampbidx_bid_id: b.ref }); const p = await prisma.projectTracking.findFirstOrThrow({ where: { tenantId, externalId: "T77" } }); expect(p.bidId).toBe(b.id);
    await prisma.projectTracking.delete({ where: { id: p.id } });
  });
  it("shows members the projects of their bids only, read-only", async () => {
    expect((await mem.get("/desk/projects")).body.items.map((x: { projectId: string }) => x.projectId)).toEqual(["T1"]); expect((await mem2.get("/desk/projects")).body.total).toBe(0); expect((await mem.post("/desk/projects/sync").send({})).status).toBe(403); expect((await other.get("/desk/projects")).body.total).toBe(0);
    const t3 = (await sup.get("/desk/projects?q=T3")).body.items[0]; const b = await newBid(mem, { title: "Won later", clientId, category: "quantitative" }); expect((await sup.post(`/desk/projects/${t3.id}/link`).send({ bidId: bid.id })).status).toBe(400); expect((await sup.post(`/desk/projects/${t3.id}/link`).send({ bidId: b.id })).body.bid.ref).toBe(b.ref);
    expect((await mem.get(`/desk/projects/${t3.id}`)).status).toBe(200); expect((await sup.patch(`/desk/projects/${t3.id}`).send({ status: "x" })).status).toBe(404); const e = await sup.get("/desk/projects/export?format=csv"); expect(e.status).toBe(200); expect(e.text).toContain("Project ID");
  });
});
