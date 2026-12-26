import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";

/** Employee productivity and performance: three kinds of ownership, fair time, scores that can be checked, and access. All people are invented. */
type A = ReturnType<typeof agent>; type Body = Record<string, any>;
const prisma = new PrismaClient(), HOUR = 3600_000, DAY = 24 * HOUR;
let app: INestApplication;
let owner: A, sup: A, mgr: A, ex1: A, ex2: A, mgrB: A, other: A;
const ids: Record<string, string> = {}; let tenantId = "", clientId = "", rosa = "";
const ok = (r: { status: number; body: unknown }, s = 200) => { expect(r.status, JSON.stringify(r.body)).toBe(s); return r.body as Body; };
const refused = (r: { status: number; body: unknown }, ...s: number[]) => expect(s, JSON.stringify(r.body)).toContain(r.status);
const soon = (n: number) => new Date(Date.now() + n * DAY).toISOString(), ago = (h: number) => new Date(Date.now() - h * HOUR);
const LINES = (cpi = "20") => ({ lines: [{ id: "us", label: "US completes", component: "quantitative", country: "US", quantity: "500", method: "manual", value: cpi }], discounts: [], charges: [], taxes: [] });
const part = async (a: A, id: string) => ok(await a.get(`/productivity/bids/${id}/contribution`));
let first: { rfqId: string; bidId: string };
async function given(title: string, key = "ex1", o: object = {}) { const r = ok(await mgr.post("/rfqs").send({ title, clientId, dueAt: soon(5), countries: ["US"], projectCategory: "Online Surveys", relationshipOwnerId: rosa }), 201); ok(await mgr.post(`/rfqs/${r.id}/assign`).send({ assigneeId: ids[key], ...o }), 201); return r.id as string; }
async function priced(title: string, who = ex1, key = "ex1") { const rfqId = await given(title, key); const b = ok(await who.post("/bids").send({ title, clientId, category: "quantitative", rfqId }), 201); ok(await who.put(`/bids/${b.id}/pricing`).send(LINES())); return { rfqId, bidId: b.id as string }; }

beforeAll(async () => {
  await resetDb(); const r = await makeApp(); app = r.app; owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: Body) => f.implemented).map((f: Body) => f.key); expect(feats).toEqual(expect.arrayContaining(["emp_perf", "emp_contribution", "emp_appraisals"]));
  const plan = ok(await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 30, storageGb: 5 }, features: feats }), 201);
  const mkOrg = async (name: string, slug: string, admin: string) => ok(await owner.post("/console/clients").send({ name, slug, planId: plan.id, admin: { name: admin, email: `admin@${slug}.example` } }), 201);
  const c = await mkOrg("Ops Co", "ops-co", "Sia Super"), c2 = await mkOrg("Rival Co", "rival-co", "Ria Rival"); tenantId = c.client.id; sup = await signIn(app, c.admin.username, null); other = await signIn(app, c2.admin.username, null);
  await sup.put("/org/settings").send({ settings: { defaultCurrency: "USD" } });
  const { canEdit: _, ...tat } = ok(await sup.get("/tat/settings")); ok(await sup.put("/tat/settings").send({ ...tat, timezone: "Asia/Kolkata", workingDays: [0, 1, 2, 3, 4, 5, 6], start: "00:00", end: "24:00", holidays: [] }));
  const desk = ok(await sup.post("/org/teams").send({ name: "Bid Desk" }), 201).id, second = ok(await sup.post("/org/teams").send({ name: "Other Desk" }), 201).id;
  const mk = async (key: string, name: string, workspaceId: string, role: string) => { const u = ok(await sup.post("/org/users").send({ name, email: `${key}@ops.example`, workspaceId, role }), 201); ids[key] = u.id; return signIn(app, u.username, null); };
  mgr = await mk("mgr", "Mia Manager", desk, "ADMIN"); ex1 = await mk("ex1", "Eli Exec", desk, "MEMBER"); ex2 = await mk("ex2", "Ora Exec", desk, "MEMBER"); mgrB = await mk("mgrB", "Ben Otherdesk", second, "ADMIN"); ids.sup = (await sup.get("/auth/me")).body.id;
  rosa = ok(await sup.post("/performance/owners").send({ name: "Rosa Relationship" }), 201).id; clientId = ok(await mgr.post("/companies").send({ type: "CLIENT", name: "Orbit Foods", currency: "USD", contacts: [{ name: "Omar Ruiz", email: "omar@orbit.example", isPrimary: true }] }), 201).id;
}, 90_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("Who did what on a bid", () => {
  it("keeps the three kinds of ownership apart", async () => {
    first = await priced("Snack study");
    const d = await part(mgr, first.bidId); expect(d.relationship).toMatchObject({ name: "Rosa Relationship" }); expect(d.assignments).toHaveLength(1); expect(d.assignments[0]).toMatchObject({ by: "Mia Manager", own: false, person: { name: "Eli Exec" }, endedAt: null });
    expect(d.people.map((p: Body) => p.person.name)).toEqual(["Eli Exec"]); expect(d.people[0].roles).toEqual(["Execution owner"]); expect(d.people[0].startedAt).toBeTruthy(); expect((await part(mgr, first.rfqId)).id).toBe(d.id);
    const quote = d.execution.find((x: Body) => x.duty === "QUOTE"); expect(quote.people).toEqual([]); expect(quote.recorded[0].person.name).toBe("Eli Exec");
  });
  it("records responsibilities one by one and gives access to the bid", async () => {
    refused(await ex2.get(`/productivity/bids/${first.bidId}/contribution`), 404); const url = `/productivity/bids/${first.bidId}/duties`;
    refused(await ex1.post(url).send({ duty: "REVIEW", userId: ids.ex2 }), 403); refused(await mgr.post(url).send({ duty: "FOLLOW_UP", userId: ids.sup }), 400); refused(await mgr.post(url).send({ duty: "FOLLOW_UP", userId: ids.ex2, dueAt: soon(-1) }), 400);
    const x = ok(await mgr.post(url).send({ duty: "FOLLOW_UP", userId: ids.ex2, dueAt: soon(2), note: "Calls the client" }), 201); refused(await mgr.post(url).send({ duty: "FOLLOW_UP", userId: ids.ex2 }), 409); ok(await mgr.post(url).send({ duty: "APPROVE", userId: ids.sup }), 201);
    const d = await part(ex2, first.bidId); expect(d.execution.find((y: Body) => y.duty === "FOLLOW_UP").people[0]).toMatchObject({ note: "Calls the client", by: "Mia Manager", mine: true }); expect(d.can.duties).toBe(false); expect(d.can.done).toEqual([x.id]);
    // A colleague sees who does what, but not whether the other one was late.
    expect(d.people.find((p: Body) => p.person.id === ids.ex1).result).toBeNull();
    ok(await ex2.post(`/productivity/duties/${x.id}/done`), 201); refused(await ex2.post(`/productivity/duties/${x.id}/done`), 409); refused(await mgr.post(`/productivity/duties/${x.id}/end`).send({}), 400); ok(await mgr.post(`/productivity/duties/${x.id}/end`).send({ reason: "Handed over to sales" }), 201);
    const after = (await part(mgr, first.bidId)).execution.find((y: Body) => y.duty === "FOLLOW_UP"); expect(after.people).toEqual([]); expect(after.earlier[0]).toMatchObject({ endReason: "Handed over to sales", person: { id: ids.ex2 } }); expect(after.earlier[0].completedAt).toBeTruthy();
    expect(await prisma.auditLog.count({ where: { tenantId, action: { in: ["bid.duty_given", "bid.duty_done", "bid.duty_ended"] } } })).toBe(4);
  });
  it("never overwrites an assignment", async () => {
    const id = await given("Tea study", "ex1", { instructions: "Check the quota first", priority: "HIGH" }); ok(await mgr.post(`/rfqs/${id}/assign`).send({ assigneeId: ids.ex2, reason: "Eli is on leave" }), 201);
    const d = await part(mgr, id); expect(d.assignments.map((a: Body) => a.person.name)).toEqual(["Eli Exec", "Ora Exec"]); expect(d.assignments[0]).toMatchObject({ instructions: "Check the quota first", priority: "HIGH", movedTo: "Ora Exec", movedBy: "Mia Manager", reason: "Eli is on leave" }); expect(d.assignments[0].endedAt).toBeTruthy();
    expect(d.people.find((p: Body) => p.person.id === ids.ex1).result).toMatchObject({ state: "MOVED" }); expect(d.people.find((p: Body) => p.person.id === ids.ex2).startedAt).toBeNull();
  });
  it("shows a bid only to people who may open it", async () => { refused(await mgrB.get(`/productivity/bids/${first.bidId}/contribution`), 404); refused(await other.get(`/productivity/bids/${first.bidId}/contribution`), 404); refused(await mgrB.post(`/productivity/bids/${first.bidId}/duties`).send({ duty: "QUOTE", userId: ids.ex1 }), 404); });
});

describe("Reasons for delays", () => {
  it("counts a reason only after somebody else accepted it", async () => {
    const id = await given("Late study"); const row = await prisma.rfqAssignment.findFirstOrThrow({ where: { rfqId: id, endedAt: null } }); await prisma.rfqAssignment.update({ where: { id: row.id }, data: { assignedAt: ago(48), deadline: ago(10) } });
    const mine = async () => (await part(mgr, id)).people.find((p: Body) => p.person.id === ids.ex1).result; expect(await mine()).toMatchObject({ state: "OPEN", delay: "OWN" });
    const say = { dealId: id, cause: "CLIENT_INFO", comment: "The client sends the sample size on Monday", from: ago(20) }; refused(await ex2.post("/productivity/delays").send(say), 404, 403); refused(await ex1.post("/productivity/delays").send({ ...say, cause: "LEAVE" }), 400); refused(await ex1.post("/productivity/delays").send({ ...say, from: soon(1) }), 400);
    const x = ok(await ex1.post("/productivity/delays").send(say), 201); refused(await ex1.post("/productivity/delays").send(say), 409); expect(await mine()).toMatchObject({ delay: "OWN" });
    refused(await ex1.post(`/productivity/delays/${x.id}/decide`).send({ accept: true }), 403); refused(await mgrB.post(`/productivity/delays/${x.id}/decide`).send({ accept: true }), 404); refused(await mgr.post(`/productivity/delays/${x.id}/decide`).send({ accept: false }), 400);
    expect((ok(await mgr.get("/productivity/delays"))).rows[0]).toMatchObject({ canDecide: true, external: true }); expect(ok(await mgrB.get("/productivity/delays")).total).toBe(0); ok(await mgr.post(`/productivity/delays/${x.id}/decide`).send({ accept: true }), 201); refused(await sup.post(`/productivity/delays/${x.id}/decide`).send({ accept: true }), 409);
    expect(await mine()).toMatchObject({ state: "OPEN", delay: "EXTERNAL", lateMinutes: 0 });
  });
});
