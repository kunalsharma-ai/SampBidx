import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import ExcelJS from "exceljs";
import { REQUEST_SETS, type BiBlock, type BiChart, type BiKpi, type BiPage, type BiTable, type Drill } from "@sampbidx/core";
import { BiService } from "../src/bi/bi.service";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";

/** Analytics & Business Intelligence: every figure is checked against records whose answer is known. All names and amounts are invented. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient(); const Q = "period=custom&from=2025-01-01&to=2025-03-31"; const at = (d: string) => new Date(`2025-${d}Z`);
const PAGES = ["overview", "bids", "outcomes", "vendors", "costing", "revenue", "projects", "tat", "people", "clients"];
let app: INestApplication; let sup: A, admin: A, mem: A, mem2: A, other: A; let tenantId = "", supId = "", memId = "", mem2Id = ""; const id: Record<string, string> = {}, quote: Record<string, string> = {};
const page = async (a: A, key: string, q = Q) => { const r = await a.get(`/bi/pages/${key}?${q}`); expect(r.status, `${key} ${JSON.stringify(r.body).slice(0, 300)}`).toBe(200); return r.body as BiPage; };
const kpis = (p: BiPage) => new Map([p.top, ...p.groups.map((g) => g.kpis)].flat().map((k) => [k.key, k] as [string, BiKpi])); const val = (p: BiPage, k: string) => { const m = kpis(p); expect([...m.keys()]).toContain(k); return m.get(k)!.value; };
const blocks = (p: BiPage) => p.groups.flatMap((g) => g.blocks); const chart = (p: BiPage, k: string) => { const b = blocks(p).find((x) => x.key === k); expect(b, k).toBeTruthy(); return b as BiChart; };
const qs = (d: Drill) => Object.entries(d).filter(([, v]) => v !== undefined).map(([k, v]) => `${k}=${encodeURIComponent(String(v))}`).join("&");
const list = async (a: A, section: string, d: Drill, q = Q) => { const r = await a.get(`/bi/records?section=${section}&${qs(d)}&${q}`); expect(r.status, `${qs(d)} ${JSON.stringify(r.body).slice(0, 200)}`).toBe(200); return r.body as { total: number; rows: { id: string; cells: unknown[]; canReason?: boolean }[]; columns: { label: string }[] }; };

beforeAll(async () => {
  await resetDb(); const r = await makeApp(); app = r.app; const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key); const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const mk = async (name: string, slug: string, email: string) => (await owner.post("/console/clients").send({ name, slug, planId: plan.id, admin: { name: `${name} Admin`, email } })).body; const c = await mk("Bi One", "bi-one", "sue@b1.example"), c2 = await mk("Bi Two", "bi-two", "ola@b2.example"); tenantId = c.client.id; sup = await signIn(app, c.admin.username, null); other = await signIn(app, c2.admin.username, null);
  const t1 = (await sup.post("/org/teams").send({ name: "Team A" })).body.id as string, t2 = (await sup.post("/org/teams").send({ name: "Team B" })).body.id as string; const person = async (name: string, email: string, workspaceId: string, role: string) => signIn(app, (await sup.post("/org/users").send({ name, email, workspaceId, role })).body.username, null);
  admin = await person("Ada Admin", "ada@b1.example", t1, "ADMIN"); mem = await person("Mia Member", "mia@b1.example", t1, "MEMBER"); mem2 = await person("Moe Member", "moe@b1.example", t2, "MEMBER"); const uid = async (email: string) => (await prisma.user.findUniqueOrThrow({ where: { email } })).id; supId = await uid("sue@b1.example"); memId = await uid("mia@b1.example"); mem2Id = await uid("moe@b1.example");
  await prisma.tenant.update({ where: { id: tenantId }, data: { settings: { defaultCurrency: "USD" } } }); await prisma.exchangeRate.create({ data: { tenantId, base: "USD", currency: "EUR", rate: "1.5", effectiveDate: new Date("2024-01-01"), source: "MANUAL" } });
  const co = async (name: string, type: "CLIENT" | "VENDOR", x: object = {}) => (await prisma.company.create({ data: { tenantId, name, type, code: `${type[0]}-${name}`, ...x } as never })).id; const zen = await co("Zenith", "CLIENT"), nova = await co("Nova", "CLIENT"); await co("Idle", "CLIENT"); const v1 = await co("Panel One", "VENDOR", { vendorStatus: "ACTIVE", vendorPriority: 1 }), v2 = await co("Panel Two", "VENDOR", { vendorStatus: "ACTIVE", vendorPriority: 2 });
  await co("Panel Off", "VENDOR", { vendorStatus: "INACTIVE" }); id.zen = zen; id.nova = nova; id.v1 = v1; id.v2 = v2;
  const bid = async (n: string, o: { client: string; owner: string; team: string; stage: string; status?: string; recv: Date; sub?: Date; dec?: Date; cur?: string; quoted?: string; awarded?: string; countries: string[]; method: string; cat?: string; outcome?: object; reason?: string; tat?: string; cost?: string }) => {
    const x = await prisma.rfq.create({ data: { tenantId, ref: `BID-${n}`, clientId: o.client, title: `Study ${n}`, stage: o.stage, workspaceId: o.team, assigneeId: o.owner, ownerId: o.owner, createdById: o.owner, countries: o.countries, spec: { methodology: o.method }, receivedAt: o.recv, submittedAt: o.sub, closedAt: o.dec, tatStartedAt: o.recv, tatDeadline: new Date(+o.recv + 2 * 3600_000), tatEndedAt: o.tat ? o.sub : null, tatResult: o.tat ?? null } }); id[n] = x.id;
    if (o.status) quote[n] = (await prisma.bid.create({ data: { tenantId, ref: `BID-${n}`, rfqId: x.id, clientId: o.client, title: `Study ${n}`, category: o.cat ?? "b2c", status: o.status, currency: o.cur ?? "USD", ownerId: o.owner, workspaceId: o.team, quotedValue: o.quoted, awardedValue: o.awarded, submittedAt: o.sub, decidedAt: o.dec, outcome: o.outcome, outcomeReason: o.reason, createdAt: o.recv, countries: { create: o.countries.map((country) => ({ country })) }, ...(o.cost ? { costSheet: { create: { tenantId, currency: "USD", totalCost: o.cost, updatedById: o.owner } } } : {}) } })).id;
    return x.id;
  };
  await bid("1", { client: zen, owner: memId, team: t1, stage: "WON", status: "converted_to_project", recv: at("01-06T10:00"), sub: at("01-06T11:00"), dec: at("01-20T10:00"), quoted: "1000", awarded: "1000", countries: ["US"], method: "CAWI", outcome: { primary: "fast_turnaround" }, reason: "Fast turnaround", tat: "MET", cost: "600" });
  await bid("2", { client: zen, owner: memId, team: t1, stage: "LOST", status: "lost", recv: at("01-10T10:00"), sub: at("01-10T15:00"), dec: at("02-03T10:00"), cur: "EUR", quoted: "2000", countries: ["GB", "DE"], method: "CATI", cat: "b2b", outcome: { primary: "high_pricing", competitor: "Rival" }, reason: "High pricing", tat: "MISSED" });
  await bid("3", { client: nova, owner: mem2Id, team: t2, stage: "LOST", status: "lost", recv: at("02-11T10:00"), sub: at("02-11T11:00"), dec: at("02-25T10:00"), quoted: "500", countries: ["US"], method: "CAWI", tat: "MET" });
  await bid("4", { client: nova, owner: mem2Id, team: t2, stage: "SUBMITTED", status: "quotation_sent", recv: at("03-03T10:00"), sub: at("03-03T11:30"), quoted: "700", countries: ["FR"], method: "CAWI", tat: "MET" });
  await bid("5", { client: zen, owner: memId, team: t1, stage: "COSTING", status: "draft", recv: at("03-10T10:00"), countries: ["US"], method: "CATI" });
  await bid("6", { client: nova, owner: mem2Id, team: t2, stage: "CANCELLED", recv: at("03-12T10:00"), dec: at("03-13T10:00"), countries: ["US"], method: "CAWI" });
  // Received before the period and won inside it: must count as won, never as received.
  await bid("7", { client: nova, owner: mem2Id, team: t2, stage: "WON", status: "won", recv: new Date("2024-12-20T10:00Z"), sub: new Date("2024-12-20T12:00Z"), dec: at("01-10T10:00"), quoted: "3000", awarded: "3000", countries: ["US"], method: "CAWI" });
  const vr = await prisma.vendorRfq.create({ data: { tenantId, ref: "VRFQ-1", bidId: quote["1"], title: "Costing", brief: "x", requirements: [{ country: "US", sampleSize: 100 }], deadline: at("01-08T10:00"), status: "CLOSED", createdById: memId, sentAt: at("01-06T10:10") } });
  const inv = async (vendorId: string, n: string, o: { status: string; answered?: Date; cpi?: string }) => prisma.vendorInvite.create({ data: { tenantId, vendorRfqId: vr.id, vendorId, email: `${n}@v.example`, tokenHash: n, tokenEnc: n, status: o.status, sentAt: at("01-06T10:10"), respondedAt: o.answered, dueAt: at("01-06T10:40"), ...(o.cpi ? { quotes: { create: { tenantId, version: 1, currency: "USD", lines: [{ country: "US", cpi: o.cpi, feasible: 100 }], createdAt: o.answered } } } : {}) } });
  await inv(v1, "i1", { status: "SELECTED", answered: at("01-06T10:20"), cpi: "5" }); await inv(v2, "i2", { status: "SUBMITTED", answered: at("01-06T11:10"), cpi: "4" });
  await prisma.purchaseOrder.create({ data: { tenantId, ref: "PO-1", vendorId: v1, bidId: quote["1"], currency: "USD", lines: [], total: "500", status: "INVOICED", issuedById: supId, issuedAt: at("01-21T10:00"), invoices: { create: { tenantId, number: "I-1", amount: "550", currency: "USD" } } } as never });
  await prisma.projectTracking.create({ data: { tenantId, bidId: quote["1"], externalId: "T1", externalRef: "TRK-1", name: "Project 1", pushStatus: "PUSHED", state: "COMPLETED", projectManager: "Pat PM", startDate: at("01-22T00:00"), actualCompletion: at("02-20T00:00"), externalCreatedAt: at("01-21T12:00"), totalValue: "1000", paidAmount: "400", outstandingAmount: "600", currency: "USD", progress: 100 } });
  await prisma.rfqStageHistory.createMany({ data: [{ rfqId: id["1"], to: "REVIEW", at: at("01-06T10:00") }, { rfqId: id["1"], from: "REVIEW", to: "COSTING", at: at("01-06T10:20") }, { rfqId: id["1"], from: "COSTING", to: "SUBMITTED", at: at("01-06T11:00") }] });
}, 120_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("the figures", () => {
  it("counts every bid once, by the date of the event", async () => {
    const p = await page(sup, "overview"); for (const [k, v] of Object.entries({ received: 6, submitted: 4, won: 2, lost: 2, pending: 1, with_client: 1, cancelled: 1, processed: 5 })) expect(val(p, k), k).toBe(v);
    expect(val(p, "vendors")).toBe(2); expect(val(p, "r_sent")).toBe(2); expect(p.range.label).toContain("2025-01-01"); expect(p.hidden).toEqual([]);
    const f = chart(p, "funnel"); expect(f.rows.map((r) => r.values[0])).toEqual([6, 4, 1]);
  });
  it("never adds currencies without a rate and says what kind of money it shows", async () => {
    const p = await page(sup, "bids"); const k = kpis(p); expect(k.get("q_total")).toMatchObject({ value: 5200, kind: "quoted" }); expect(k.get("q_total")!.money!.by).toEqual([{ currency: "EUR", amount: "2000.00" }, { currency: "USD", amount: "2200.00" }]); expect(val(p, "w_total")).toBe(4000); expect(k.get("w_total")!.kind).toBe("confirmed"); expect(val(p, "l_total")).toBe(3500); expect(val(p, "q_high")).toBe(3000); expect(val(p, "q_low")).toBe(500);
    const eur = await page(sup, "bids", `${Q}&currency=EUR`); expect(eur.currency).toBe("EUR"); expect(val(eur, "q_total")).toBe(2000); expect(val(eur, "received")).toBe(1);
    await prisma.exchangeRate.deleteMany({ where: { tenantId } }); const m = await page(sup, "bids"); expect(val(m, "q_total")).toBe(2200); expect(m.ratesMissing).toEqual(["EUR"]); await prisma.exchangeRate.create({ data: { tenantId, base: "USD", currency: "EUR", rate: "1.5", effectiveDate: new Date("2024-01-01"), source: "MANUAL" } });
  });
  it("keeps estimated and realised profit apart", async () => {
    const p = await page(sup, "costing"); const k = [...kpis(p).values()]; expect(k.some((x) => x.kind === "estimated" && x.value === 400), "estimated 1000 - 600").toBe(true); expect(k.some((x) => x.kind === "actual" && x.value === 450), "actual 1000 - 550").toBe(true);
    const r = await page(sup, "revenue"); const m = [...kpis(r).values()]; expect(m.some((x) => x.kind === "collected" && x.value === 400)).toBe(true); expect(m.some((x) => x.kind === "outstanding" && x.value === 600)).toBe(true); expect(blocks(r).some((b) => b.type === "notice")).toBe(true); expect(m.some((x) => /invoiced|turnover/i.test(x.label) && x.value !== null)).toBe(false);
  });
  it("finds reasons, vendors, time, people, projects and clients", async () => {
    const o = await page(sup, "outcomes"); expect(chart(o, "lost_reasons").rows.map((r) => r.label).sort()).toEqual(["No reason recorded", "Price too high"]); expect(val(o, "no_reason")).toBe(1); expect(chart(o, "lost_comp").rows.some((r) => r.label === "Rival")).toBe(true);
    const t = await page(sup, "tat"); expect(val(t, "tat_rate")).toBe(75); const v = await page(sup, "vendors", `${Q}&least=1`); const tb = blocks(v).find((b) => b.key === "vendor_table") as BiTable; expect(tb.rows.map((r) => r.cells[0])).toContain("Panel One");
    const c = await page(sup, "clients"); expect(blocks(c).some((b) => b.type === "table" && b.rows.some((r) => r.cells.includes("Zenith")))).toBe(true); const pp = await page(sup, "people"); expect(blocks(pp).some((b) => b.type === "table" && b.rows.some((r) => r.cells.includes("Mia Member")))).toBe(true); const pr = await page(sup, "projects"); expect(val(pr, "p_created")).toBe(1);
  });
  it("opens exactly the records behind every number, bar and slice, on every page", async () => {
    let checked = 0; const bad: string[] = [];
    for (const key of PAGES) {
      const p = await page(sup, key, `${Q}&least=1`); const todo: [string, Drill, number | null][] = [...kpis(p).values()].filter((k) => k.drill && k.unit === "count").map((k) => [`${key}/${k.key}`, k.drill!, k.value]);
      for (const b of blocks(p)) if (b.type === "chart" && b.unit === "count") for (const r of b.rows) r.values.forEach((v, i) => { const d = r.drill?.[i]; if (d) todo.push([`${key}/${b.key}/${r.key}/${i}`, d, v ?? 0]); });
      const seen = new Map<string, number>(); for (const [name, d, v] of todo) { if (/^clients\/(active|new|repeat)/.test(name)) continue; // these count clients and open their bids
         const k = qs(d); if (!seen.has(k)) seen.set(k, (await list(sup, key, d, `${Q}&least=1`)).total); if (seen.get(k) !== v) bad.push(`${name}: shows ${v}, list has ${seen.get(k)} (${k})`); checked++; }
    }
    expect(bad).toEqual([]); expect(checked).toBeGreaterThan(200);
  }, 120_000);
  it("combines filters and answers every period", async () => {
    expect(val(await page(sup, "overview", `${Q}&clientId=${id.zen}&country=US`), "received")).toBe(2); expect(val(await page(sup, "overview", `${Q}&vendorId=${id.v1}`), "received")).toBe(1); expect(val(await page(sup, "overview", `${Q}&bidRef=BID-4`), "received")).toBe(1); expect(val(await page(sup, "overview", `${Q}&projectState=COMPLETED`), "received")).toBe(1); expect(val(await page(sup, "overview", `${Q}&financial=collected`), "received")).toBe(1); expect(val(await page(sup, "overview", `${Q}&tat=missed`), "received")).toBe(1); expect(val(await page(sup, "overview", `${Q}&executiveId=${mem2Id}`), "won")).toBe(1);
    for (const x of ["today", "yesterday", "last_7_days", "last_30_days", "this_month", "last_month", "this_quarter", "last_quarter", "this_year", "last_year", "all"]) await page(sup, "overview", `period=${x}`);
    for (const g of ["day", "week", "month", "quarter", "year"]) for (const k of ["bids", "revenue"]) expect((await page(sup, k, `${Q}&grain=${g}`)).grain).toBe(g); expect(REQUEST_SETS.sent).toBeTruthy();
  });
});

describe("who may see what", () => {
  it("limits a member to their own work and hides money, vendors and closed pages", async () => {
    const p = await page(mem, "bids"); expect(val(p, "received")).toBe(3); expect([...kpis(p).values()].some((k) => k.kind === "estimated" || k.kind === "actual")).toBe(false); expect((await mem.get(`/bi/pages/revenue?${Q}`)).status).toBe(403); expect((await mem.get(`/bi/pages/vendors?${Q}`)).status).toBe(403); expect((await mem.get(`/bi/pages/outcomes?${Q}`)).status).toBe(403);
    expect((await list(mem, "bids", { of: "requests", set: "sent" })).columns.map((c) => c.label)).not.toContain("Costing"); expect((await mem.get(`/bi/records?section=revenue&of=bids&set=won&${Q}`)).status).toBe(403); expect((await list(mem, "bids", { of: "bids", set: "received" })).total).toBe(3); expect((await list(mem2, "bids", { of: "bids", set: "received" })).total).toBe(3);
    const team = await page(mem, "people"); expect(JSON.stringify(team)).not.toContain("Moe Member"); expect(val(await page(admin, "overview"), "received")).toBe(3); expect(val(await page(other, "overview"), "received")).toBe(0); expect((await mem.get("/bi/sections")).body.map((s: { key: string }) => s.key)).not.toContain("revenue");
  });
  it("lets the Super Admin close money and exports for an Admin", async () => {
    const a = await prisma.user.findUniqueOrThrow({ where: { email: "ada@b1.example" } }); const set = (access: object) => sup.post("/org/users/access").send({ userIds: [a.id], access }); const off = { level: "none", visibility: "hidden" };
    expect((await set({ view_selling: off, view_costs: off, view_margins: off, dashboard_export: off })).status).toBeLessThan(300); const p = await page(admin, "overview"); expect([...kpis(p).values()].filter((k) => k.unit === "money")).toEqual([]); expect(p.hidden.length).toBeGreaterThan(0); expect(JSON.stringify(p)).not.toMatch(/\$|1,?000/); expect((await list(admin, "bids", { of: "bids", set: "won" })).columns.map((c) => c.label)).not.toContain("Quoted"); expect((await admin.get(`/bi/pages/overview/export?${Q}`)).status).toBe(403);
    expect((await set({ bi_people: off })).status).toBeLessThan(300); expect((await admin.get(`/bi/pages/people?${Q}`)).status).toBe(403);
  });
  it("rejects unknown sets, groups and periods", async () => { for (const x of ["of=bids&set=constructor", "of=bids&set=won&dim=toString&key=1", "of=bids&set=won&bucket=2025-99-99x", "of=people&set=won"]) expect((await sup.get(`/bi/records?section=bids&${x}&${Q}`)).status, x).toBe(400); });
});

describe("reasons, files and reports", () => {
  it("records and changes the reason of a lost bid", async () => {
    const b = quote["3"]; expect((await mem.patch(`/bi/bids/${b}/reason`).send({ primary: "high_pricing" })).status).toBe(404); expect((await sup.patch(`/bi/bids/${quote["4"]}/reason`).send({ primary: "high_pricing" })).status).toBe(403);
    const r = await sup.patch(`/bi/bids/${b}/reason`).send({ primary: "vendor_cost_high", competitor: "Rival" }); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(r.body.reason).toBe("Vendor costing too expensive"); expect(val(await page(sup, "outcomes"), "no_reason")).toBe(0); expect((await sup.patch(`/bi/bids/${b}/reason`).send({ primary: "incomplete_requirements" })).body.reason).toBe("Incomplete requirements");
    expect(await prisma.auditLog.count({ where: { tenantId, action: "bid.reason_changed", entityId: b } })).toBe(2);
  });
  it("makes Excel, PDF and CSV of every page and writes it to the activity log", async () => {
    const svc = app.get(BiService); expect(svc).toBeTruthy(); for (const key of PAGES) { const x = await sup.get(`/bi/pages/${key}/export?${Q}&format=pdf`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on("data", (d: Buffer) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); }); expect(x.status, key).toBe(200); expect((x.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-"); }
    const x = await sup.get(`/bi/pages/bids/export?${Q}&format=xlsx`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on("data", (d: Buffer) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); }); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.body as never); const ws = wb.getWorksheet("Key figures")!; let received: unknown; ws.eachRow((r) => { if (r.getCell(1).value === "Bids received") received = r.getCell(2).value; }); expect(received).toBe(6);
    const csv = await sup.get(`/bi/records/export?section=bids&of=bids&set=won&${Q}&format=csv`); expect(csv.status).toBe(200); expect(csv.text).toContain("BID-1"); expect(await prisma.auditLog.count({ where: { tenantId, action: "analytics.exported" } })).toBe(PAGES.length + 2); expect(await prisma.auditLog.count({ where: { tenantId, action: "analytics.viewed", entityId: "revenue" } })).toBe(1);
  }, 60_000);
  it("saves, shares, exports and schedules a page and narrows the other reports", async () => {
    const lib = (await sup.get("/reports/library")).body; expect(lib.pages).toHaveLength(10); const s = await sup.post("/reports/saved").send({ name: "Zenith quarter", source: "analytics", baseKey: "bi:overview", config: { bi: { period: "custom", from: "2025-01-01", to: "2025-03-31", clientId: id.zen } }, shared: true }); expect(s.status, JSON.stringify(s.body)).toBe(201);
    const wait = async (body: object) => { const e = await sup.post("/reports/exports").send(body); expect(e.status, JSON.stringify(e.body)).toBe(201); for (let i = 0; i < 60; i++) { const x = (await sup.get(`/reports/exports/${e.body.id}`)).body; if (["DONE", "FAILED"].includes(x.status)) return x; await new Promise((r) => setTimeout(r, 100)); } throw new Error("too slow"); };
    expect(await wait({ key: `saved:${s.body.id}`, format: "pdf" })).toMatchObject({ status: "DONE" }); expect(await wait({ key: "bi:revenue", params: { bi: { period: "last_year" } }, format: "xlsx" })).toMatchObject({ status: "DONE" }); expect((await sup.post("/reports/exports").send({ key: "bi:revenue", format: "zip" })).status).toBe(400);
    const sc = await sup.post("/reports/schedules").send({ name: "Weekly overview", reportKey: "bi:overview", params: { bi: { period: "last_7_days" } }, format: "pdf", frequency: "WEEKLY", weekday: 1, time: "08:00", timezone: "UTC", recipientIds: [supId] }); expect(sc.status, JSON.stringify(sc.body)).toBe(201); const ran = await sup.patch(`/reports/schedules/${sc.body.id}`).send({ action: "run_now" }); expect(ran.body.lastStatus, ran.body.lastError).toBe("OK");
    const run = async (params: object) => (await sup.post("/reports/run").send({ key: "custom", params: { source: "bids", ...params } })).body.total; expect(await run({})).toBe(6); expect(await run({ vendorIds: [id.v1] })).toBe(1); expect(await run({ projectState: ["COMPLETED"] })).toBe(1); expect(await run({ methodology: "CATI" })).toBe(2); expect(await run({ tat: "missed" })).toBe(1); expect(await run({ financial: "outstanding" })).toBe(1);
  }, 60_000);
});
export type { BiBlock };
