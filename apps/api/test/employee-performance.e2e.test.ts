import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { DEFAULT_PRODUCTIVITY } from "@sampbidx/core";
import { ProductivityJobs } from "../src/productivity/perf.jobs";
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

const over = async (a: A, q = "") => ok(await a.get(`/productivity/overview${q}`));
const me = async (key: string, a = sup, q = "") => ok(await a.get(`/productivity/people/${ids[key]}${q}`));
const PDF = (r: { status: number; headers: Record<string, string>; body: unknown }) => { expect(r.status).toBe(200); expect(r.headers["content-type"]).toContain("pdf"); expect(Number(r.headers["content-length"])).toBeGreaterThan(3000); };
describe("Figures", () => {
  it("does not finish a task because a status changed", async () => {
    const id = await given("Status only"); const before = (await me("ex1")).figures; expect(before.pending).toBeGreaterThan(0);
    // An outcome without a recorded sending: neither completed nor late, and marked on the bid.
    await prisma.$transaction([prisma.rfq.update({ where: { id }, data: { stage: "WON", closedAt: new Date() } }), prisma.rfqStageHistory.create({ data: { rfqId: id, from: "ASSIGNED", to: "WON", byId: ids.mgr } as never })]);
    const after = (await me("ex1")).figures; expect(after.completed).toBe(before.completed); expect(after.pending).toBe(before.pending - 1); expect(after.cancelled).toBe(before.cancelled + 1); expect((await part(mgr, id)).unproven).toBe(true);
  });
  it("counts a sent quotation once for the person and once for the team", async () => {
    const x = await priced("Coffee study"); ok(await ex1.post(`/bids/${x.bidId}/submit`).send({}), 201); ok(await mgr.post(`/bids/${x.bidId}/approve`).send({ acknowledgeWarnings: true }), 201); const was = await me("ex1");
    await prisma.bidSubmission.create({ data: { tenantId, bidId: x.bidId, revision: 1, snapshotHash: "x", method: "PORTAL", recipient: "Client portal", submittedById: ids.ex1, submittedAt: new Date() } as never }); const p = await me("ex1"); expect(p.figures).toMatchObject({ completed: was.figures.completed + 1, submitted: was.figures.submitted + 1, quotesSubmitted: 1, alone: 1 }); expect(p.bids.find((b: Body) => b.id === x.rfqId)).toMatchObject({ state: "DONE", delay: "NONE" }); expect(p.bids.find((b: Body) => b.id === x.rfqId).approved).toBeTruthy();
    const o = await over(sup); expect(o.team.figures.completed).toBe(1); expect(o.people.find((y: Body) => y.id === ids.ex1).figures.completed).toBe(1);
    // With one case there is no score, and the page says why.
    expect(p.score.overall).toBeNull(); expect(p.score.why).toContain("Fewer than 3 parameters"); expect(p.months).toHaveLength(6); expect(p.weeks).toHaveLength(8);
  });
  it("gives a score that can be checked by hand", async () => {
    for (let i = 0; i < 4; i++) { const x = await priced(`Batch ${i}`, ex2, "ex2"); const row = await prisma.rfqAssignment.findFirstOrThrow({ where: { rfqId: x.rfqId, role: "OWNER" } }); await prisma.rfqAssignment.update({ where: { id: row.id }, data: { assignedAt: ago(20), deadline: ago(i ? -10 : 5) } }); await prisma.bidSubmission.create({ data: { tenantId, bidId: x.bidId, revision: 1, snapshotHash: "x", method: "PORTAL", recipient: "Client portal", submittedById: ids.ex2, submittedAt: new Date() } as never }); }
    const q = `?kind=CUSTOM&from=${ago(72).toISOString().slice(0, 10)}&to=${soon(1).slice(0, 10)}`, p = await me("ex2", sup, q); expect(p.figures).toMatchObject({ completed: 4, tasksLate: 1 }); const of = (k: string) => p.score.params.find((x: Body) => x.key === k); expect(of("deadline").cases).toBeGreaterThanOrEqual(4); expect(of("deadline").value).toBeLessThan(100); expect(p.score.overall).not.toBeNull();
    expect(p.score.params.reduce((a: number, x: Body) => a + x.used, 0)).toBeCloseTo(100, 0); expect(p.score.params.reduce((a: number, x: Body) => a + x.gives, 0)).toBeCloseTo(p.score.overall, 0);
  });
  it("shows people only to those who may see them", async () => {
    const mine = await over(ex1); expect(mine.own).toBe(true); expect(mine.people.map((p: Body) => p.id)).toEqual([ids.ex1]); expect((await me("ex1", ex1)).own).toBe(true); refused(await ex1.get(`/productivity/people/${ids.ex2}`), 404); refused(await mgrB.get(`/productivity/people/${ids.ex1}`), 404); refused(await other.get(`/productivity/people/${ids.ex1}`), 404); expect((await over(mgrB)).people.map((p: Body) => p.id)).toEqual([ids.mgrB]);
    for (const x of ["/productivity/compare", "/productivity/report", "/productivity/report/export"]) refused(await ex1.get(x), 403); PDF(await ex1.get("/productivity/me/export?format=pdf")); expect((ok(await ex1.get("/productivity/people/me"))).person.id).toBe(ids.ex1);
  });
  it("compares, filters and exports", async () => {
    const c = ok(await mgr.get("/productivity/compare")); expect(c.rows.map((x: Body) => x.id)).toEqual(expect.arrayContaining([ids.ex1, ids.ex2])); expect(c.rows.find((x: Body) => x.id === ids.ex1).rank).toBeNull(); expect(c.byTeam[0].people).toBe(3);
    ok(await mgr.get("/productivity/report/filters")); const all = ok(await mgr.get("/productivity/report")); expect(all.groups.map((g: Body) => g.title)).toEqual(expect.arrayContaining(["Scorecards", "By client", "By assignment owner", "By Business Relationship Owner"]));
    const none = ok(await mgr.get(`/productivity/report?status=LOST`)); expect(none.top.find((k: Body) => k.key === "completed").value).toBe(0); for (const q of [`relationshipId=${rosa}`, `clientId=${clientId}`, `assignerId=${ids.mgr}`]) expect(ok(await mgr.get(`/productivity/report?${q}`)).top.find((k: Body) => k.key === "completed").value).toBe(5);
    PDF(await mgr.get("/productivity/report/export?format=pdf")); PDF(await mgr.get(`/productivity/report/export?format=pdf&userId=${ids.ex1}`)); expect((await mgr.get("/productivity/report/export?format=xlsx")).headers["content-type"]).toContain("sheet"); refused(await mgr.get("/productivity/report/export?format=exe"), 400); refused(await mgr.get("/productivity/overview?kind=CUSTOM&from=2026-02-01&to=2026-01-01"), 400);
  });
});

describe("Alerts", () => {
  it("finds delays, tells them once and ends them by itself", async () => {
    const jobs = app.get(ProductivityJobs); await jobs.check(tenantId, true); expect(await prisma.notification.count({ where: { type: { startsWith: "perf.alert" } } })).toBe(0);
    const id = await given("Forgotten study"); await prisma.rfqAssignment.updateMany({ where: { rfqId: id }, data: { assignedAt: ago(9), deadline: soon(3) } }); const list = ok(await ex1.get("/productivity/alerts?kind=not_started")); expect(list.rows.some((x: Body) => x.dealId === id && x.value >= 8.9)).toBe(true); expect(ok(await mgrB.get("/productivity/alerts")).total).toBe(0);
    expect(await jobs.check(tenantId, true)).toBeGreaterThan(0); expect(await jobs.check(tenantId, true)).toBe(0); expect(await prisma.notification.count({ where: { type: "perf.alert_own", userId: ids.ex1 } })).toBe(1); expect(await prisma.notification.count({ where: { type: "perf.alert_team", userId: ids.mgr } })).toBe(1); expect(await prisma.notification.count({ where: { type: { startsWith: "perf.alert" }, userId: ids.mgrB } })).toBe(0);
    const b = ok(await ex1.post("/bids").send({ title: "Forgotten study", clientId, category: "quantitative", rfqId: id }), 201); expect(b.id).toBeTruthy(); await jobs.check(tenantId, true); expect(await prisma.performanceAlert.count({ where: { kind: "not_started", dealId: id, endedAt: null } })).toBe(0);
  });
  it("lets Super Admins set the limits only while the Console allows it", async () => {
    const { alerts } = ok(await sup.get("/productivity/alerts/settings")); refused(await mgr.put("/productivity/alerts/settings").send({ alerts }), 403); refused(await sup.put("/productivity/alerts/settings").send({ alerts: { ...alerts, inactive: { ...alerts.inactive, after: 0 } } }), 400);
    ok(await sup.put("/productivity/alerts/settings").send({ alerts: { ...alerts, inactive: { ...alerts.inactive, after: 40 } } })); expect(ok(await mgr.get("/productivity/alerts/settings")).alerts.inactive.after).toBe(40);
    ok(await owner.put(`/console/employee-performance/${tenantId}`).send({ policy: { ...DEFAULT_PRODUCTIVITY, ownAlerts: false } })); refused(await sup.put("/productivity/alerts/settings").send({ alerts }), 403); expect(ok(await sup.get("/productivity/alerts/settings"))).toMatchObject({ canEdit: false, byConsole: true, alerts: { inactive: { after: 24 } } }); ok(await owner.put(`/console/employee-performance/${tenantId}`).send({ policy: null }));
  });
});

describe("Console rules", () => {
  it("changes weights and visibility for one organisation, and refuses wrong weights", async () => {
    refused(await sup.get("/console/employee-performance"), 403); const w = DEFAULT_PRODUCTIVITY.weights; refused(await owner.put("/console/employee-performance").send({ policy: { ...DEFAULT_PRODUCTIVITY, weights: { ...w, deadline: 21 } } }), 400);
    ok(await owner.put(`/console/employee-performance/${tenantId}`).send({ policy: { ...DEFAULT_PRODUCTIVITY, weights: { ...w, deadline: 30, completion: 10 }, show: { ownScore: false, ranking: false, managerPeople: false } } }));
    expect((await over(sup)).rules.weights.deadline).toBe(30); expect((await me("ex1", ex1)).score).toBeNull(); refused(await mgr.get(`/productivity/people/${ids.ex1}`), 404); const team = await over(mgr); expect(team.people.map((p: Body) => p.id)).toEqual([ids.mgr]); expect(team.team.figures.completed).toBe(5); expect(ok(await mgr.get("/productivity/compare")).rows).toEqual([]); expect((await over(other)).rules.weights.deadline).toBe(20);
    ok(await owner.put(`/console/employee-performance/${tenantId}`).send({ policy: null })); expect((await over(sup)).rules.weights.deadline).toBe(20); expect(await prisma.auditLog.count({ where: { action: "platform.performance_rules_changed" } })).toBeGreaterThanOrEqual(4);
  });
});

describe("Appraisals and history", () => {
  let id = ""; const answers = { achievements: "Four studies sent", challenges: "Late sample sizes" };
  it("goes from the self-evaluation to a closed appraisal", async () => {
    const today = new Date().toISOString().slice(0, 10), start = { userIds: [ids.ex2], kind: "MONTH", day: today }; refused(await ex1.post("/productivity/appraisals").send(start), 403); refused(await mgrB.post("/productivity/appraisals").send(start), 403); refused(await mgr.post("/productivity/appraisals").send({ ...start, userIds: [ids.mgr] }), 400);
    id = ok(await mgr.post("/productivity/appraisals").send(start), 201).id; refused(await mgr.post("/productivity/appraisals").send(start), 409); for (const a of [ex1, mgrB, other]) refused(await a.get(`/productivity/appraisals/${id}`), 404);
    ok(await ex2.put(`/productivity/appraisals/${id}/self`).send({ answers })); expect(ok(await mgr.get(`/productivity/appraisals/${id}`)).self).toEqual({}); refused(await mgr.put(`/productivity/appraisals/${id}/self`).send({ answers }), 403); ok(await ex2.put(`/productivity/appraisals/${id}/self`).send({ answers, rating: 4, submit: true })); refused(await ex2.put(`/productivity/appraisals/${id}/self`).send({ answers }), 409);
    expect(ok(await mgr.get(`/productivity/appraisals/${id}`))).toMatchObject({ self: answers, selfRating: 4, status: "REVIEW" }); refused(await mgr.put(`/productivity/appraisals/${id}/review`).send({ answers: {}, share: true }), 400);
    ok(await mgr.put(`/productivity/appraisals/${id}/review`).send({ answers: { summary: "Reliable work" }, rating: 4 })); ok(await mgr.post(`/productivity/appraisals/${id}/confidential`).send({ text: "Candidate for promotion" }), 201); ok(await mgr.post(`/productivity/appraisals/${id}/notes`).send({ text: "Good client contact" }), 201);
    const hidden = ok(await ex2.get(`/productivity/appraisals/${id}`)); expect(hidden).toMatchObject({ review: {}, rating: null, notes: [] }); refused(await ex2.get(`/productivity/appraisals/${id}/export`), 409); expect(ok(await ex2.get("/productivity/appraisals")).rows[0].rating).toBeNull();
    ok(await mgr.put(`/productivity/appraisals/${id}/review`).send({ answers: { summary: "Reliable work", strengths: "Prices" }, rating: 4, share: true })); const s = ok(await ex2.get(`/productivity/appraisals/${id}`)); expect(s).toMatchObject({ rating: 4, frozen: true, review: { summary: "Reliable work" } }); expect(s.notes.map((n: Body) => n.text)).toEqual(["Good client contact"]); expect(JSON.stringify(s)).not.toContain("promotion");
    expect(ok(await mgr.get(`/productivity/appraisals/${id}`)).notes).toHaveLength(2); refused(await ex2.post(`/productivity/appraisals/${id}/confidential`).send({ text: "Let me see" }), 403); refused(await mgr.post(`/productivity/appraisals/${id}/answer`).send({}), 403); ok(await ex2.post(`/productivity/appraisals/${id}/answer`).send({ text: "Thank you" }), 201); PDF(await ex2.get(`/productivity/appraisals/${id}/export?format=pdf`));
    ok(await mgr.post(`/productivity/appraisals/${id}/close`).send({}), 201); refused(await mgr.put(`/productivity/appraisals/${id}/review`).send({ answers: { summary: "Changed" }, rating: 1, share: true }), 409); refused(await mgr.post(`/productivity/appraisals/${id}/cancel`).send({ reason: "Changed my mind" }), 409);
  });
  it("keeps the figures of a finished period with the rules of that day", async () => {
    const jobs = app.get(ProductivityJobs); await prisma.rfqAssignment.updateMany({ where: { userId: ids.ex1 }, data: { assignedAt: ago(24 * 40) } }); (jobs as unknown as { kept: Set<string> }).kept.clear(); expect(await jobs.keep(tenantId)).toBeGreaterThan(0); expect(await jobs.keep(tenantId)).toBe(0);
    const h = ok(await ex1.get("/productivity/history?kind=MONTH")); expect(h.rows.length).toBe(1); expect(h.rows[0].person.id).toBe(ids.ex1); refused(await ex2.get(`/productivity/history/${h.rows[0].id}`), 404); refused(await mgrB.get(`/productivity/history/${h.rows[0].id}`), 404); const d = ok(await mgr.get(`/productivity/history/${h.rows[0].id}`)); expect(d.rules.weights.deadline).toBe(20); expect(d.figures.pending).toBeGreaterThan(0); PDF(await mgr.get(`/productivity/history/${h.rows[0].id}/export?format=pdf`));
    // Somebody who left keeps the history.
    await prisma.user.update({ where: { id: ids.ex1 }, data: { status: "INACTIVE" } }); expect(ok(await sup.get(`/productivity/history?userId=${ids.ex1}`)).total).toBeGreaterThan(0); await prisma.user.update({ where: { id: ids.ex1 }, data: { status: "ACTIVE" } });
  });
});
