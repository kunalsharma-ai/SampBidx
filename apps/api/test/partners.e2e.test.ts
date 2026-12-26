import { readFileSync } from "fs";
import { join } from "path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import ExcelJS from "exceljs";
import { agent, giveTeam, makeApp, resetDb, signIn, setupConsole } from "./helpers";
import { PartnersJob } from "../src/partners/partners.job";

/** Classes of clients and vendors, worked out from real records, with rights, history and exports. */
type A = ReturnType<typeof agent>; type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const prisma = new PrismaClient(); const DAY = 86400_000; const ago = (d: number) => new Date(Date.now() - d * DAY);
let app: INestApplication, sup: A, admin: A, member: A, other: A, tenantId = "", supId = "", memberId = "", ownerId = "", team = ""; const C: Record<string, string> = {}, V: Record<string, string> = {}; let seq = 0;
const ok = (r: { status: number; body: unknown }, status = 200) => { expect(r.status, JSON.stringify(r.body).slice(0, 500)).toBe(status); return r.body as Any; };
const company = async (name: string, type: "CLIENT" | "VENDOR", o: object = {}) => (await prisma.company.create({ data: { tenantId, code: `X-${++seq}`, type, name, createdAt: ago(600), ...o } })).id;
async function request(clientId: string, d: number, o: { stage?: string; value?: number; awarded?: number; currency?: string; project?: { total: number; paid: number; open: number } } = {}) {
  const n = ++seq, won = o.stage === "WON", decided = won || o.stage === "LOST"; const r = await prisma.rfq.create({ data: { tenantId, ref: `R-${n}`, title: `Study ${n}`, clientId, stage: o.stage ?? "REGISTERED", receivedAt: ago(d), submittedAt: o.value ? ago(d - 1) : null, closedAt: decided ? ago(d - 2) : null, createdById: supId } });
  if (!o.value) return r.id; const b = await prisma.bid.create({ data: { tenantId, ref: `B-${n}`, rfqId: r.id, clientId, title: r.title, category: "quantitative", currency: o.currency ?? "USD", ownerId: supId, status: won ? "won" : o.stage === "LOST" ? "lost" : "submitted", quotedValue: o.value, awardedValue: won ? o.awarded ?? o.value : null, submittedAt: ago(d - 1), decidedAt: decided ? ago(d - 2) : null } });
  if (o.project) await prisma.projectTracking.create({ data: { tenantId, bidId: b.id, externalId: `P-${n}`, name: r.title, pushStatus: "PUSHED", state: "IN_PROGRESS", totalValue: o.project.total, paidAmount: o.project.paid, outstandingAmount: o.project.open, currency: "USD" } }); return b.id;
}
async function ask(d: number, answers: { id: string; hours?: number; total?: number; currency?: string }[]) {
  const n = ++seq, bid = await prisma.bid.findFirstOrThrow({ where: { tenantId } }); const r = await prisma.vendorRfq.create({ data: { tenantId, ref: `VR-${n}`, bidId: bid.id, title: `Request ${n}`, brief: "-", deadline: ago(d - 5), status: "SENT", createdById: supId, sentAt: ago(d) } });
  for (const a of answers) await prisma.vendorInvite.create({ data: { tenantId, vendorRfqId: r.id, vendorId: a.id, email: "v@v.example", tokenHash: `t${++seq}`, tokenEnc: "x", sentAt: ago(d), status: a.total ? "QUOTED" : "INVITED", respondedAt: a.hours ? new Date(+ago(d) + a.hours * 3600_000) : null, ...(a.total ? { quotes: { create: { tenantId, version: 1, currency: a.currency ?? "USD", lines: [], totalCost: a.total, createdAt: new Date(+ago(d) + (a.hours ?? 1) * 3600_000) } } } : {}) } });
}
const order = (vendorId: string, d: number, late = 0, status = "DELIVERED") => prisma.purchaseOrder.create({ data: { tenantId, ref: `PO-${++seq}`, vendorId, currency: "USD", lines: [], total: 1000, issuedById: supId, issuedAt: ago(d), dueDate: ago(d - 10), status, history: status === "DELIVERED" ? [{ at: ago(d - 9 - late).toISOString(), from: "ACCEPTED", to: "DELIVERED" }] : [] } });
const cls = async (side: "clients" | "vendors", id: string, a = sup) => ok(await a.get(`/partners/${side}/${id}`));

beforeAll(async () => {
  await resetDb(); const r = await makeApp(); app = r.app; const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: Any) => f.implemented).map((f: Any) => f.key); const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const mk = async (slug: string) => { const c = (await owner.post("/console/clients").send({ name: slug, slug, planId: plan.id, admin: { name: "Rita Admin", email: `rita@${slug}.example` } })).body; return { id: c.client.id as string, a: await signIn(app, c.admin.username, null) }; };
  const one = await mk("one"); tenantId = one.id; sup = one.a; other = (await mk("two")).a; supId = (await prisma.user.findFirstOrThrow({ where: { tenantId } })).id;
  team = (await sup.post("/org/teams").send({ name: "Ops" })).body.id; const person = async (name: string, role: string) => { const p = (await sup.post("/org/users").send({ name, email: `${name.toLowerCase()}@one.example`, workspaceId: team, role })).body; return { id: p.id as string, a: await signIn(app, p.username, null) }; };
  admin = (await person("Anna", "ADMIN")).a; const m = await person("Eddie", "MEMBER"); member = m.a; memberId = m.id; ownerId = (await prisma.relationshipOwner.create({ data: { tenantId, name: "Eddie", nameKey: "eddie", userId: memberId } })).id;

  C.big = await company("Big Buyer", "CLIENT", { country: "DE", industry: "Healthcare", clientCategory: "B2B" }); for (const d of [20, 60, 100, 150, 220]) await request(C.big, d, { stage: "WON", value: 60000, ...(d === 20 ? { project: { total: 60000, paid: 45000, open: 15000 } } : {}) });
  C.asker = await company("Only Asking", "CLIENT", { country: "US" }); for (let i = 0; i < 20; i++) await request(C.asker, 5 + i * 9, i % 4 ? {} : { stage: "LOST", value: 5000 });
  C.quiet = await company("Quiet Corp", "CLIENT"); await request(C.quiet, 400, { stage: "WON", value: 90000 }); C.fresh = await company("Fresh Start", "CLIENT", { createdAt: ago(3) }); C.old = await company("Never Asked", "CLIENT");
  C.euro = await company("Euro Client", "CLIENT"); await request(C.euro, 200); await request(C.euro, 30, { stage: "WON", value: 20000, currency: "EUR" });
  V.elite = await company("Elite Fieldwork", "VENDOR", { services: ["CATI"] }); V.cheap = await company("Cheap Panel", "VENDOR"); V.unused = await company("Unused Vendor", "VENDOR"); V.off = await company("Switched Off", "VENDOR", { vendorStatus: "INACTIVE" });
  for (const d of [15, 45, 75, 105]) await ask(d, [{ id: V.elite, hours: 10, total: 1100 }, { id: V.cheap, hours: 60, total: 1000 }]); for (const d of [20, 45, 70, 95, 120]) await order(V.elite, d);
}, 90_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("classes from real records", () => {
  it("gives clients the class their business deserves, and explains it", async () => {
    const big = await cls("clients", C.big); expect(big).toMatchObject({ classKey: "platinum", byHand: false, currency: "USD" }); expect(big.figures).toMatchObject({ won: 5, awardedValue: 300000, confirmedRevenue: 60000, collectedValue: 45000, pendingValue: 15000, invoicedValue: null, collectionRate: 75 }); expect(big.reasons.find((r: Any) => r.metric === "awardedValue")).toMatchObject({ value: 250000, actual: 300000, ok: true });
    const asker = await cls("clients", C.asker); expect(asker.classKey).toBe("active"); expect(asker.figures).toMatchObject({ requests: 20, won: 0 }); expect(asker.next.missing.some((r: Any) => r.metric === "won")).toBe(true);
    expect([(await cls("clients", C.quiet)).classKey, (await cls("clients", C.fresh)).classKey, (await cls("clients", C.old)).classKey]).toEqual(["dormant", "new", null]);
  });
  it("never guesses an exchange rate", async () => {
    const e = await cls("clients", C.euro); expect(e.missing).toEqual(["EUR"]); expect(e.figures).toMatchObject({ won: 1, awardedValue: null }); expect(["platinum", "strategic", "gold", "silver"]).not.toContain(e.classKey);
    await prisma.exchangeRate.create({ data: { tenantId, base: "USD", currency: "EUR", rate: 1.1, effectiveDate: ago(1), source: "MANUAL", createdById: supId } }); const n = await cls("clients", C.euro); expect(n.missing).toEqual([]); expect(n.figures.awardedValue).toBe(22000); expect(n.classKey).toBe("silver");
  });
  it("scores vendors only from recorded data", async () => {
    const e = await cls("vendors", V.elite); expect(e.figures).toMatchObject({ delivery: 100, response: 100, quality: null, completed: 5, requests: 4 }); expect(e.scoreDetail).toMatchObject({ coverage: 75, missing: null }); expect(e.classKey).toBe("preferred");
    const c = await cls("vendors", V.cheap); expect(c.score).toBeNull(); expect(c.scoreDetail.missing).toBe("coverage"); expect(c.figures.cost).toBe(100); expect(c.classKey).toBe("competitive");
    expect([(await cls("vendors", V.unused)).classKey, (await cls("vendors", V.off)).classKey]).toEqual(["evaluation", "inactive"]);
  });
  it("counts an evaluation only after somebody with the right approved it", async () => {
    const r = ok(await member.post(`/partners/vendors/${V.elite}/evaluations`).send({ quality: 5, communication: 5, comment: "Very clean data" }), 201); expect(r.status).toBe("PENDING"); expect((await cls("vendors", V.elite)).figures.quality).toBeNull();
    expect((await member.post(`/partners/evaluations/${r.id}/decide`).send({ approve: true })).status).toBe(403); expect(ok(await admin.get("/partners/evaluations")).items).toHaveLength(1);
    expect((await admin.post(`/partners/evaluations/${r.id}/decide`).send({ approve: false })).status).toBe(400); ok(await admin.post(`/partners/evaluations/${r.id}/decide`).send({ approve: true })); expect((await admin.post(`/partners/evaluations/${r.id}/decide`).send({ approve: true })).status).toBe(409);
    const e = await cls("vendors", V.elite); expect(e.figures.quality).toBe(100); expect(e.classKey).toBe("elite"); expect(e.moved).toBe("UP"); expect(e.fresh).toBe(true); expect((await member.post(`/partners/vendors/${V.elite}/evaluations`).send({ comment: "nothing rated" })).status).toBe(400);
    expect(await prisma.notification.count({ where: { userId: supId, type: "partner.up" } })).toBeGreaterThan(0);
  });
  it("moves a client up when business is won, once, and tells the owner", async () => {
    ok(await sup.put(`/partners/clients/${C.asker}/owner`).send({ ownerId })); const before = await prisma.partnerEvent.count({ where: { companyId: C.asker, kind: "CLASS" } }); for (const d of [12, 9, 6]) await request(C.asker, d, { stage: "WON", value: 15000 });
    const [a, b] = await Promise.all([cls("clients", C.asker), cls("clients", C.asker)]); expect([a.classKey, b.classKey]).toEqual(["gold", "gold"]); expect(await prisma.partnerEvent.count({ where: { companyId: C.asker, kind: "CLASS" } })).toBe(before + 1);
    expect(await prisma.notification.count({ where: { userId: memberId, type: "partner.up" } })).toBe(1); expect(a.history[0]).toMatchObject({ kind: "CLASS", from: "active", to: "gold", moved: "UP" });
  });
  it("lets a class fall only after the waiting time, but dormant at its own limit", async () => {
    const id = await company("Falling Client", "CLIENT"); for (const d of [300, 290, 280]) await request(id, d, { stage: "WON", value: 20000 }); await request(id, 10); expect((await cls("clients", id)).classKey).toBe("gold");
    await prisma.bid.updateMany({ where: { clientId: id, awardedValue: { gt: 0 } }, data: { awardedValue: 5000, quotedValue: 5000 } }); const w = await cls("clients", id); expect(w.classKey).toBe("gold"); expect(w.pending.key).toBe("silver");
    await prisma.partnerStanding.updateMany({ where: { companyId: id }, data: { pendingSince: ago(15) } }); await app.get(PartnersJob).run(); const d = await cls("clients", id); expect(d).toMatchObject({ classKey: "silver", moved: "DOWN", pending: null }); await prisma.company.update({ where: { id }, data: { archivedAt: new Date() } }); expect((await sup.get(`/partners/clients/${id}`)).status).toBe(404);
  });
});

describe("changes by a person", () => {
  it("needs a right and a reason, and stays until it is returned to automatic", async () => {
    expect((await member.put(`/partners/clients/${C.quiet}/class`).send({ key: "strategic", reason: "Framework contract" })).status).toBe(403); expect((await sup.put(`/partners/clients/${C.quiet}/class`).send({ key: "strategic", reason: "" })).status).toBe(400); expect((await sup.put(`/partners/clients/${C.quiet}/class`).send({ key: "nothing", reason: "Framework contract" })).status).toBe(400);
    const s = ok(await admin.put(`/partners/clients/${C.quiet}/class`).send({ key: "strategic", reason: "Framework contract" })); expect(s).toMatchObject({ classKey: "strategic", autoKey: "dormant", byHand: true, override: { by: "Anna", reason: "Framework contract" } }); await app.get(PartnersJob).run(); expect((await cls("clients", C.quiet)).classKey).toBe("strategic");
    const back = ok(await admin.put(`/partners/clients/${C.quiet}/class`).send({ key: null, reason: "Contract ended" })); expect(back).toMatchObject({ classKey: "dormant", byHand: false }); expect(back.history.slice(0, 2).map((h: Any) => [h.kind, h.by, h.reason])).toEqual([["RELEASE", "Anna", "Contract ended"], ["OVERRIDE", "Anna", "Framework contract"]]);
    expect(await prisma.auditLog.count({ where: { tenantId, action: { in: ["client.class_set", "client.class_released"] }, entityId: C.quiet } })).toBe(2);
  });
  it("adjusts a score with a reason, only where a score exists", async () => {
    const e = ok(await sup.put(`/partners/vendors/${V.elite}/adjust`).send({ points: -10, reason: "Two late reports" })); expect(e.score).toBe(e.scoreDetail.base - 10); expect((await sup.put(`/partners/vendors/${V.elite}/adjust`).send({ points: 30, reason: "Too many points" })).status).toBe(400); expect((await sup.put(`/partners/vendors/${V.cheap}/adjust`).send({ points: 5, reason: "We like them" })).status).toBe(400); expect((await member.put(`/partners/vendors/${V.elite}/adjust`).send({ points: 1, reason: "Friends" })).status).toBe(403); ok(await sup.put(`/partners/vendors/${V.elite}/adjust`).send({ points: 0, reason: "Settled again" }));
  });
  it("records who looks after a client and which vendor was checked", async () => {
    expect((await member.put(`/partners/clients/${C.big}/owner`).send({ ownerId })).status).toBe(403); expect(ok(await admin.post("/partners/clients/owner").send({ ids: [C.big, C.fresh], ownerId, reason: "New region" })).changed).toBe(2); expect((await cls("clients", C.big)).owner.name).toBe("Eddie"); expect((await admin.put(`/partners/clients/${C.big}/owner`).send({ ownerId: "00000000-0000-4000-8000-000000000000" })).status).toBe(400);
    expect((await member.put(`/partners/vendors/${V.elite}/verify`).send({ verified: true })).status).toBe(403); expect(ok(await admin.put(`/partners/vendors/${V.elite}/verify`).send({ verified: true })).verifiedBy).toBe("Anna"); expect(ok(await sup.get("/partners/vendors/list?group=approved")).items.map((x: Any) => x.name)).toEqual(["Elite Fieldwork"]);
  });
});

describe("rules", () => {
  it("can be changed by the right people, with a preview, and refuse rewards for requests alone", async () => {
    const r = ok(await sup.get("/partners/clients/rules")); expect(r.canEdit).toBe(true); expect(ok(await admin.get("/partners/clients/rules")).canEdit).toBe(false); expect((await member.get("/partners/clients/rules")).status).toBe(403); expect((await admin.put("/partners/clients/rules").send(r.rules)).status).toBe(403);
    const change = (key: string, o: object) => ({ ...r.rules, classes: r.rules.classes.map((c: Any) => (c.key === key ? { ...c, ...o } : c)) });
    const bad = await sup.put("/partners/clients/rules").send(change("platinum", { when: [{ metric: "requests", op: "min", value: 20 }] })); expect(bad.status).toBe(400); expect(bad.body.message).toContain("number of requests alone");
    const next = change("platinum", { label: "Diamond Partner", when: [{ metric: "awardedValue", op: "min", value: 400000 }, { metric: "won", op: "min", value: 5 }] }); const p = ok(await sup.post("/partners/clients/rules/preview").send(next)); expect(p.changes).toContainEqual(expect.objectContaining({ id: C.big, from: "platinum", to: "strategic" })); expect((await cls("clients", C.big)).classKey).toBe("platinum");
    const told = await prisma.notification.count({ where: { userId: supId } }); ok(await sup.put("/partners/clients/rules").send(next)); expect((await cls("clients", C.big)).classKey).toBe("strategic"); expect(await prisma.notification.count({ where: { userId: supId } })).toBe(told); expect(ok(await sup.get("/partners/badges")).CLIENT.classes.find((c: Any) => c.key === "platinum").label).toBe("Diamond Partner");
    ok(await sup.put("/partners/clients/rules").send(r.defaults)); expect((await cls("clients", C.big)).classKey).toBe("platinum"); expect(await prisma.auditLog.count({ where: { tenantId, action: "client.rules_changed" } })).toBe(2);
    const v = ok(await sup.get("/partners/vendors/rules")).rules; expect((await sup.put("/partners/vendors/rules").send({ ...v, score: { ...v.score, weights: { ...v.score.weights, quality: 50 } } })).status).toBe(400);
  });
});

describe("lists, dashboards, comparison and exports", () => {
  it("opens exactly the records a figure counted", async () => {
    for (const side of ["clients", "vendors"] as const) { const o = ok(await sup.get(`/partners/${side}/overview`)); for (const [g, n] of Object.entries(o.groups)) expect(ok(await sup.get(`/partners/${side}/list?group=${g}`)).total, `${side} ${g}`).toBe(n); for (const c of o.classes) expect(ok(await sup.get(`/partners/${side}/list?class=${c.key}`)).total, c.key).toBe(c.count); expect(o.months).toHaveLength(12); }
    const o = ok(await sup.get("/partners/clients/overview")); expect(o.totals.awardedValue).toBe(300000 + 90000 + 22000 + 45000); expect(o.topBusiness[0].name).toBe("Big Buyer"); expect(ok(await sup.get("/partners/vendors/overview")).topScore[0].name).toBe("Elite Fieldwork");
  });
  it("filters the client list and the vendor directory by class, owner, requests and value", async () => {
    const n = async (q: string, a = sup) => (ok(await a.get(`/clients?pageSize=100&${q}`)).items as Any[]).map((x) => x.name).sort(); expect(await n("class=platinum")).toEqual(["Big Buyer"]); expect(await n(`owner=${ownerId}`)).toEqual(["Big Buyer", "Fresh Start", "Only Asking"]); expect(await n("minRequests=10")).toEqual(["Only Asking"]); expect(await n("minValue=80000")).toEqual(["Big Buyer", "Quiet Corp"]); expect(await n("class=none")).toEqual(["Never Asked"]);
    const s = ok(await sup.get("/clients?sort=awardedValue&pageSize=2")); expect(s.items.map((x: Any) => x.name)).toEqual(["Big Buyer", "Quiet Corp"]); expect(s.total).toBe(6); expect((await member.get("/clients?minValue=1")).status).toBe(403);
    expect(ok(await sup.get("/desk/vendors?class=elite")).items.map((x: Any) => x.name)).toEqual(["Elite Fieldwork"]); expect(ok(await sup.get("/desk/vendors?minScore=80")).total).toBe(1);
  });
  it("compares two to four records", async () => { const c = ok(await sup.get(`/partners/clients/compare?ids=${C.big},${C.asker}`)); expect(c.items.map((x: Any) => x.name)).toEqual(["Big Buyer", "Only Asking"]); expect(c.items[0].series).toHaveLength(12); expect((await sup.get(`/partners/clients/compare?ids=${C.big}`)).status).toBe(400); expect(ok(await sup.get(`/partners/vendors/compare?ids=${V.elite},${V.cheap}`)).items[1].score).toBeNull(); });
  it("exports the chosen columns and group as Excel, CSV and PDF, and records it", async () => {
    const csv = await sup.get("/partners/clients/export/file?format=csv&group=no_recent&columns=name,class,requests,awardedValue"); expect(csv.status).toBe(200); expect(csv.text.split("\r\n")[0]).toContain('"Client","Classification","Total requests","Awarded value (USD)"'); expect(csv.text).toContain("Quiet Corp"); expect(csv.text).not.toContain("Big Buyer");
    const x = await sup.get(`/partners/clients/export/file?format=xlsx&history=1&from=${ago(30).toISOString().slice(0, 10)}`).buffer(true).parse((r, cb) => { const l: Buffer[] = []; r.on("data", (d: Buffer) => l.push(d)); r.on("end", () => cb(null, Buffer.concat(l))); }); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.body); expect(wb.worksheets.map((w) => w.name)).toHaveLength(2); expect(wb.worksheets[1].name).toBe("Bidding history"); expect(String(wb.worksheets[0].getRow(1).values)).toContain("Requests in the chosen dates");
    const pdf = await sup.get("/partners/vendors/export/file?format=pdf&group=high"); expect(pdf.headers["content-type"]).toContain("pdf"); expect((await sup.get(`/partners/vendors/export/file?format=pdf&columns=${ok(await sup.get("/partners/vendors/export/columns")).columns.map((c: Any) => c.k).join(",")}`)).status).toBe(400);
    expect(await prisma.auditLog.count({ where: { tenantId, action: { in: ["clients.exported", "vendors.exported"] } } })).toBe(3); expect((await member.get("/partners/clients/export/file?format=csv")).status).toBe(403);
  });
});

describe("rights", () => {
  it("hides money from people without the right, on the server", async () => {
    const m = await cls("clients", C.big, member); expect(m.money).toBe(false); expect(m.figures).not.toHaveProperty("awardedValue"); expect(m.figures).not.toHaveProperty("contribution"); expect(m.figures.won).toBe(5); expect(JSON.stringify(m)).not.toContain("300000"); expect(JSON.stringify(m)).not.toContain("250000"); expect(m.reasons.find((r: Any) => r.metric === "awardedValue")).toMatchObject({ hidden: true, value: null, actual: null });
    const o = ok(await member.get("/partners/clients/overview")); expect(o.totals).not.toHaveProperty("awardedValue"); expect(o.topBusiness).toEqual([]); expect(o.classes[0].value).toBeNull(); expect((await member.get("/partners/clients/list?sort=awardedValue")).status).toBe(403); expect(ok(await member.get("/clients")).items.find((x: Any) => x.name === "Big Buyer").facts.awardedValue).toBeNull();
  });
  it("closes everything when the right is taken away, and keeps organisations apart", async () => {
    ok(await giveTeam(sup, team, { client_intelligence: "none", vendor_performance: "none" }));
    for (const p of ["/partners/clients/overview", "/partners/vendors/overview", "/partners/clients/list", `/partners/clients/${C.big}`, "/partners/evaluations", "/clients?class=platinum", "/desk/vendors?class=elite"]) expect((await member.get(p)).status, p).toBe(403);
    expect(ok(await member.get("/partners/badges"))).toEqual({ CLIENT: null, VENDOR: null }); expect(ok(await member.get("/clients")).items[0].facts).toBeNull(); expect(ok(await member.get("/desk/vendors")).items.every((x: Any) => x.score === null)).toBe(true);
    expect((await other.get(`/partners/clients/${C.big}`)).status).toBe(404); expect(ok(await other.get("/partners/clients/overview")).total).toBe(0); expect((await other.put(`/partners/clients/${C.big}/class`).send({ key: "gold", reason: "Not mine" })).status).toBe(404); expect((await agent(app).get("/partners/badges")).status).toBe(401);
  });
});

describe("one Relationship Owner for a client", () => {
  it("is the person of the directory everywhere, with one history", async () => {
    const c = await prisma.company.findUniqueOrThrow({ where: { id: C.big } }); expect(c.relationshipOwnerId).toBe(ownerId); expect(await prisma.ownershipChange.count({ where: { entityType: "CLIENT", entityId: C.big } })).toBe(1);
    expect((await sup.put(`/partners/clients/${C.big}/owner`).send({ ownerId: memberId, reason: "An account is not a person of the directory" })).status).toBe(400);
    const next = (await prisma.relationshipOwner.create({ data: { tenantId, name: "Nadia", nameKey: "nadia" } })).id; expect((await sup.put(`/partners/clients/${C.big}/owner`).send({ ownerId: next })).status).toBe(400);
    expect((await sup.post("/performance/ownership").send({ type: "CLIENT", ids: [C.big], shares: [{ ownerId: next, share: 100 }], way: "HANDOVER", reason: "New region", bids: "NONE" })).body).toEqual({ changed: 1 }); const v = await cls("clients", C.big); expect(v.owner).toEqual({ id: next, name: "Nadia" }); expect(v.history.find((h: Any) => h.kind === "OWNER").details).toEqual({ from: "Eddie", to: "Nadia" });
  });
  it("takes over accounts that clients named before", async () => {
    const old = await prisma.company.create({ data: { tenantId, type: "CLIENT", code: "C-OLD-OWNER", name: "Named Before", currency: "USD", salesOwnerId: supId } }); const kept = await prisma.company.findUniqueOrThrow({ where: { id: C.fresh } }); await prisma.company.update({ where: { id: C.fresh }, data: { salesOwnerId: supId } });
    const sql = readFileSync(join(__dirname, "../prisma/migrations/20261228100000_one_relationship_owner/migration.sql"), "utf8"); for (let i = 0; i < 2; i++) for (const q of sql.split(/;\s*\n/).filter((x) => x.trim())) await prisma.$executeRawUnsafe(q);
    const person = await prisma.relationshipOwner.findFirstOrThrow({ where: { tenantId, userId: supId } }); expect((await prisma.company.findUniqueOrThrow({ where: { id: old.id } })).relationshipOwnerId).toBe(person.id); expect((await prisma.company.findUniqueOrThrow({ where: { id: C.fresh } })).relationshipOwnerId).toBe(kept.relationshipOwnerId); expect(await prisma.ownershipChange.count({ where: { entityId: old.id } })).toBe(1);
  });
});
