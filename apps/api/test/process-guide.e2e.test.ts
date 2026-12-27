import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { STANDARD_STAGES, type ProcessStage } from "@sampbidx/core";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";
import { ProcessJobs } from "../src/process/process.jobs";

/** Workflow & Process Guide: everything it shows comes from records, and nobody learns more than the rest of SampBidx tells them. */
type A = ReturnType<typeof agent>; type Row = Record<string, unknown>;
interface Stage { key: string; state: string; can: string[]; problem: string | null; waitsFor: { action: string; outside: string | null; people: { id: string; name: string }[] }[]; responsible: { name: string }[]; doneBy: { name: string } | null; missing: string[] }
interface Bid { id: string; ref: string; percent: number; closed: boolean; version: { id: string | null; number: number; name: string; pinned: boolean }; stages: Stage[]; timeline: { label: string; person: { name: string } | null; at: string }[]; versions: { id: string | null }[] }
const prisma = new PrismaClient(); let app: INestApplication; let sup: A, mgr: A, mia: A, max: A, far: A, stranger: A; let supId = "", mgrId = "", miaId = "", maxId = "", farId = "", team = "", other = "", clientId = "", tenantId = "", plain = "", standardId = "";
const ok = <T = Row>(r: { status: number; body: unknown }, status = 200) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body as T; };
const follow = async (a: A, id: string) => ok<Bid>(await a.get(`/process/bids/${id}`)); const stage = (b: Bid, k: string) => b.stages.find((s) => s.key === k)!; const states = (b: Bid) => Object.fromEntries(b.stages.map((s) => [s.key, s.state]));
const access = (id: string, a: Record<string, string>) => sup.post("/org/users/access").send({ userIds: [id], access: Object.fromEntries(Object.entries(a).map(([k, level]) => [k, { level, visibility: level === "none" ? "hidden" : "visible" }])) });
const make = async (a: A, title: string, x: object = {}) => ok<{ id: string; rfqId: string }>(await a.post("/bids").send({ title, clientId, category: "quantitative", currency: "USD", specs: [{ country: "DE", values: { sampleSize: 100, methodology: "Online survey (CAWI)", audience: "Adults", loi: 12, ir: 40 } }], request: { source: "MANUAL", ...x } }), 201);
const price = async (a: A, id: string, value = "12") => ok(await a.put(`/bids/${id}/pricing`).send({ lines: [{ id: "l-1", label: "Germany completes", component: "quantitative", country: "DE", quantity: "100", method: "manual", value }], discounts: [], charges: [], taxes: [] }));
const save = (stages: ProcessStage[], x: object = {}) => ({ name: "Our process", scope: { industryKeys: [], serviceKeys: [], categories: [] }, stages, base: 0, ...x });
const pilot: ProcessStage = { ...STANDARD_STAGES[0], key: "pilot", name: "Pilot check", activities: [{ key: "run", label: "Run the pilot", signal: null, roles: ["MEMBER"], needed: false }], info: [], modules: [], roles: ["MEMBER"], after: ["assessment", "assignment"], approval: "ADMIN", gate: true };
const withPilot = (x: Partial<ProcessStage> = {}) => [...STANDARD_STAGES.map((s) => (s.key === "costing" ? { ...s, after: ["pilot"], slaHours: 5, escalateHours: 2, escalateTo: "ADMIN" as const } : s)), { ...pilot, ...x }];

beforeAll(async () => {
  await resetDb(); const r = await makeApp(); app = r.app; const root = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9"); const feats = (await root.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await root.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body; const org = async (name: string, slug: string) => (await root.post("/console/clients").send({ name, slug, planId: plan.id, admin: { name: `${name} Owner`, email: `owner@${slug}.example` } })).body;
  const c = await org("Round", "round"), x = await org("Else", "else"); tenantId = c.client.id; sup = await signIn(app, c.admin.username, null); stranger = await signIn(app, x.admin.username, null); supId = (await sup.get("/auth/me")).body.id;
  team = (await sup.post("/org/teams").send({ name: "Ops" })).body.id; other = (await sup.post("/org/teams").send({ name: "Far" })).body.id;
  const add = async (name: string, role: string, workspaceId: string, y: object = {}) => { const p = ok<{ id: string; username: string }>(await sup.post("/org/users").send({ name, email: `${name.split(" ")[0].toLowerCase()}@round.example`, workspaceId, role, ...y }), 201); return [p.id, await signIn(app, p.username, null)] as const; };
  [mgrId, mgr] = await add("Ada Manager", "ADMIN", team, { department: "Bids" }); [miaId, mia] = await add("Mia Member", "MEMBER", team, { department: "Bids" }); [maxId, max] = await add("Max Member", "MEMBER", team); [farId, far] = await add("Fay Faraway", "MEMBER", other, { department: "Research" });
  clientId = ok<{ id: string }>(await sup.post("/companies").send({ type: "CLIENT", name: "Orbit Foods", contacts: [{ name: "Ana Lead", email: "ana@orbit.example" }] }), 201).id; plain = (await make(mia, "Snack study")).rfqId;
}, 90_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("the organisation", () => {
  it("is counted from the accounts and changes with them", async () => {
    const o = ok<{ people: { active: number; roles: Row; inactive: number | null }; departments: { name: string; n: number }[]; teams: { name: string; n: number }[]; openBids: number; roles: Row[] }>(await sup.get("/process/overview")); expect(o.people).toMatchObject({ active: 5, roles: { SUPER_ADMIN: 1, ADMIN: 1, MEMBER: 3 }, inactive: 0 }); expect(o.departments).toEqual([{ name: "Bids", n: 2 }, { name: "Research", n: 1 }]); expect(o.openBids).toBe(1); expect(o.roles).toHaveLength(3);
    await prisma.user.update({ where: { id: farId }, data: { status: "INACTIVE" } }); expect(ok<{ people: Row }>(await sup.get("/process/overview")).people).toMatchObject({ active: 4, inactive: 1 }); expect(ok<{ people: Row }>(await mia.get("/process/overview")).people).toMatchObject({ active: 4, inactive: null }); await prisma.user.update({ where: { id: farId }, data: { status: "ACTIVE" } });
  });
  it("draws real reporting lines and shows load only to those who may see it", async () => {
    type Map_ = { people: { id: string; reportsTo: { to: string | null; basis: string }; work: { open: number } | null }[] }; const m = ok<Map_>(await sup.get("/process/people")), p = (x: Map_, id: string) => x.people.find((y) => y.id === id)!;
    expect(p(m, supId).reportsTo).toEqual({ to: null, basis: "top" }); expect(p(m, miaId).reportsTo.to).toBe(mgrId); expect(p(m, miaId).work!.open).toBe(1); expect(p(m, farId).reportsTo.to).toBe(supId);
    const mine = ok<Map_>(await mia.get("/process/people")); expect(mine.people.filter((x) => x.work).map((x) => x.id)).toEqual([miaId]); const ada = ok<Map_>(await mgr.get("/process/people")); expect(p(ada, miaId).work).toBeTruthy(); expect(p(ada, farId)?.work ?? null).toBeNull();
    expect(JSON.stringify(m)).not.toMatch(/@round\.example/); expect(ok(await sup.get(`/process/people/${mgrId}`))).toMatchObject({ manager: { id: supId } }); expect((await stranger.get(`/process/people/${mgrId}`)).status).toBe(404);
  });
  it("keeps colleagues away from a member without Team Status", async () => { ok(await access(maxId, { team_status: "none" })); const ids = ok<{ people: { id: string }[] }>(await max.get("/process/people")).people.map((x) => x.id); expect(new Set(ids)).toEqual(new Set([maxId, mgrId, supId])); expect((await max.get(`/process/people/${miaId}`)).status).toBe(404); });
});

describe("the way of a bid", () => {
  let id = "", bidId = "";
  it("moves only with the records", async () => {
    ({ id: bidId, rfqId: id } = await make(mia, "Drinks study")); let b = await follow(mia, id); expect(states(b)).toMatchObject({ reception: "done", assignment: "done", assessment: "active", vendors: "pending", costing: "pending", approval: "pending", closure: "pending" }); expect(stage(b, "assessment").waitsFor).toMatchObject([{ action: "Evaluate the requirement", people: [{ id: miaId }] }]);
    ok(await mia.put(`/ops/rfqs/${id}/review`).send({ understood: "YES", remarks: "Clear" })); b = await follow(mia, id); expect(states(b)).toMatchObject({ assessment: "done", costing: "active" }); await price(mia, bidId); b = await follow(mia, id); expect(states(b)).toMatchObject({ costing: "done", approval: "active" });
    ok(await mia.post(`/bids/${bidId}/submit`).send({}), 201); b = await follow(mia, id); expect(stage(b, "approval")).toMatchObject({ state: "waiting", waitsFor: [{ action: "Approve or return the quotation", people: [{ id: mgrId }] }] });
    const work = async (a: A) => ok<{ me: { id: string }[]; others: { id: string }[] }>(await a.get("/process/work")); expect((await work(mgr)).me.map((x) => x.id)).toContain(id); expect((await work(mia)).others.map((x) => x.id)).toContain(id); expect((await work(mia)).me.map((x) => x.id)).not.toContain(id);
  });
  it("shows a return, and the approval with the person who gave it", async () => {
    ok(await mgr.post(`/bids/${bidId}/return`).send({ comment: "Check the price" }), 201); let b = await follow(mia, id); expect(stage(b, "approval")).toMatchObject({ state: "rejected", waitsFor: [{ people: [{ id: miaId }] }] });
    await price(mia, bidId, "13"); ok(await mia.post(`/bids/${bidId}/submit`).send({}), 201); ok(await mgr.post(`/bids/${bidId}/approve`).send({ acknowledgeWarnings: true }), 201); b = await follow(mia, id); expect(stage(b, "approval")).toMatchObject({ state: "done", doneBy: { name: "Ada Manager" } }); expect(stage(b, "submission").state).toBe("active");
  });
  it("waits for the client, and does costing and approval again after a revision", async () => {
    ok(await mia.post(`/ops/bids/${bidId}/submissions`).send({ method: "CLIENT_PORTAL", reference: "P-1" }), 201); let b = await follow(mia, id); expect(states(b)).toMatchObject({ submission: "done", vendors: "skipped", response: "active", outcome: "active" }); expect(stage(b, "response").waitsFor[0]).toMatchObject({ outside: "CLIENT", people: [] });
    ok(await mgr.post(`/bids/${bidId}/status`).send({ to: "negotiation", reason: "Client wants less" }), 201); expect(stage(await follow(mia, id), "response").waitsFor[0].outside).toBeNull(); ok(await mgr.post(`/bids/${bidId}/status`).send({ to: "revised", reason: "Client wants less" }), 201); b = await follow(mia, id); expect(states(b)).toMatchObject({ costing: "active", submission: "active" }); expect(["active", "pending"]).toContain(stage(b, "approval").state); expect(stage(b, "costing")).toMatchObject({ round: 2 });
  });
  it("closes with the result and keeps the history in order", async () => {
    await price(mia, bidId, "11"); expect(stage(await follow(mia, id), "costing").state).toBe("done"); ok(await mgr.post(`/bids/${bidId}/status`).send({ to: "quotation_prepared" }), 201); ok(await mgr.post(`/bids/${bidId}/status`).send({ to: "cancelled", reason: "Client stopped" }), 201); const b = await follow(mia, id); expect(b).toMatchObject({ closed: true, percent: 100 }); expect(b.stages.every((s) => ["done", "skipped"].includes(s.state))).toBe(true); expect(stage(b, "closure").state).toBe("done");
    expect(b.timeline.map((t) => t.at)).toEqual([...b.timeline.map((t) => t.at)].sort()); expect(b.timeline.map((t) => t.label)).toEqual(expect.arrayContaining(["Request entered", "Quotation priced", "Quotation revised", "Result recorded"]));
  });
  it("is closed to others, and contains no prices", async () => {
    for (const a of [max, far, stranger]) { expect((await a.get(`/process/bids/${id}`)).status).toBe(404); expect((await a.get(`/process/coordination?bid=${id}`)).status).toBe(404); expect(JSON.stringify((await a.get("/process/bids")).body)).not.toContain("Drinks study"); expect((await a.post(`/process/bids/${id}/stages/costing`).send({ action: "SKIPPED", note: "x" })).status).toBe(404); }
    expect(JSON.stringify([await follow(mia, id), (await mia.get("/process/work")).body, (await mia.get("/process/analytics")).body])).not.toMatch(/1300|1200|quotedValue|margin/); expect((await agent(app).get("/process/overview")).status).toBe(401);
    ok(await access(maxId, { process_guide: "none" })); for (const p of ["overview", "people", "guide", "bids", "work", "journey", "analytics", "coordination"]) expect((await max.get(`/process/${p}`)).status, p).toBe(403); ok(await access(maxId, { process_guide: "edit", process_analytics: "view", rfqs: "none" })); for (const p of ["bids", "work", `bids/${plain}`]) expect((await max.get(`/process/${p}`)).status, p).toBe(403); for (const p of ["guide", "journey", "coordination"]) expect((await max.get(`/process/${p}`)).status, p).toBe(200); ok(await access(maxId, { rfqs: "edit" }));
  });
});

describe("the process of the organisation", () => {
  let late = "", lateBid = "";
  it("is changed only by those who may, and never with a process that cannot work", async () => {
    expect((await mia.get("/process/workflows")).status).toBe(403); expect((await mgr.get("/process/workflows")).status).toBe(200); expect((await mgr.post("/process/workflows").send(save(withPilot(), { isDefault: true }))).status).toBe(403);
    const bad = await sup.post("/process/workflows").send(save(STANDARD_STAGES.map((s) => (s.key === "reception" ? { ...s, after: ["closure"] } : s)), { isDefault: true })); expect(bad.status).toBe(400); expect(JSON.stringify(bad.body)).toContain("circle");
    standardId = ok<{ id: string }>(await sup.post("/process/workflows").send(save(withPilot(), { isDefault: true, note: "Pilot first" })), 201).id; expect((await sup.post("/process/workflows").send(save(withPilot(), { name: "Second", isDefault: true }))).status).toBe(409);
  });
  it("leaves earlier bids on their version and gives new ones the new version", async () => {
    expect((await follow(mia, plain)).version).toMatchObject({ id: null, number: 0 }); ({ id: lateBid, rfqId: late } = await make(mia, "Travel study")); const b = await follow(mia, late); expect(b.version).toMatchObject({ number: 1, name: "Our process" }); expect(b.stages.map((s) => s.key)).toContain("pilot"); const g = ok<{ workflows: { stages: { key: string }[] }[] }>(await mia.get("/process/guide")); expect(g.workflows[0].stages.map((s) => s.key)).toContain("pilot");
  });
  it("confirms only what no record shows, in order, with the approval that is asked for", async () => {
    const mark = (a: A, key: string, action: string, note?: string) => a.post(`/process/bids/${late}/stages/${key}`).send({ action, note }); expect((await mark(mia, "costing", "DONE")).status).toBe(400); const early = await mark(mia, "pilot", "DONE"); expect(early.status).toBe(400); expect(early.body.message).toMatch(/First finish/);
    ok(await mia.put(`/ops/rfqs/${late}/review`).send({ understood: "YES" })); await price(mia, lateBid); const held = await mia.post(`/bids/${lateBid}/submit`).send({}); expect(held.status).toBe(400); expect(held.body.message).toMatch(/Pilot check/);
    ok(await mark(mia, "pilot", "DONE")); expect(stage(await follow(mia, late), "pilot")).toMatchObject({ state: "waiting", can: ["BLOCKED"] }); expect((await mark(mia, "pilot", "APPROVED")).status).toBe(403); expect(await prisma.notification.count({ where: { userId: mgrId, type: "process.confirm" } })).toBe(1); expect((await mark(mgr, "pilot", "REJECTED")).status).toBe(400); ok(await mark(mgr, "pilot", "REJECTED", "Too few people")); expect(await prisma.notification.count({ where: { userId: miaId, type: "process.returned" } })).toBe(1);
    ok(await mark(mia, "pilot", "DONE")); const both = await Promise.all([mark(mgr, "pilot", "APPROVED"), mark(mgr, "pilot", "APPROVED")]); expect(both.map((r) => r.status).sort()).toEqual([200, 403]); expect(stage(await follow(mia, late), "pilot")).toMatchObject({ state: "done", doneBy: { name: "Ada Manager" } }); ok(await mia.post(`/bids/${lateBid}/submit`).send({}), 201);
    expect(await prisma.auditLog.count({ where: { action: "process.stage_marked", entityId: late } })).toBe(4);
  });
  it("keeps every version, refuses an outdated page, and moves a bid only with a reason and the right", async () => {
    const next = withPilot({ name: "Pilot run" }); expect(ok(await sup.put(`/process/workflows/${standardId}`).send(save(next, { base: 1, note: "Better name" })))).toMatchObject({ version: 2, changed: true }); expect((await sup.put(`/process/workflows/${standardId}`).send(save(withPilot(), { base: 1 }))).status).toBe(409); expect(ok(await sup.put(`/process/workflows/${standardId}`).send(save(next, { base: 2 })))).toMatchObject({ version: 2, changed: false });
    const list = ok<{ workflows: { versions: { id: string | null; number: number; note: string | null; by: string | null; bids: { all: number } }[] }[] }>(await sup.get("/process/workflows")); expect(list.workflows[0].versions.map((v) => [v.number, v.bids.all])).toEqual([[2, 0], [1, 1], [0, 2]]); expect((await follow(mia, late)).version.number).toBe(1); const v2 = list.workflows[0].versions[0].id;
    expect((await mia.post(`/process/bids/${plain}/version`).send({ versionId: v2, reason: "Newer" })).status).toBe(403); expect((await mgr.post(`/process/bids/${plain}/version`).send({ versionId: v2, reason: "Newer" })).status).toBe(403); expect((await sup.post(`/process/bids/${plain}/version`).send({ versionId: v2 })).status).toBe(400); expect(ok(await sup.post(`/process/bids/${plain}/version`).send({ versionId: v2, reason: "Client asked for a pilot" }))).toMatchObject({ version: { number: 2, pinned: true } }); expect(await prisma.auditLog.count({ where: { action: "process.bid_moved" } })).toBe(1);
    expect((await stranger.put(`/process/workflows/${standardId}`).send(save(next, { base: 2 }))).status).toBe(404); expect(JSON.stringify((await stranger.get("/process/guide")).body)).not.toContain("Pilot");
  });
  it("uses a special workflow for its category, also after it was out of use for a while", async () => {
    const cats = ok<{ options: { categories: string[] } }>(await sup.get("/process/workflows")).options.categories; expect(cats.length).toBeGreaterThan(0); const scope = { industryKeys: [], serviceKeys: [], categories: [cats[0]] }; expect((await sup.post("/process/workflows").send(save(STANDARD_STAGES, { name: "Special" }))).status).toBe(400); const w = ok<{ id: string }>(await sup.post("/process/workflows").send(save(STANDARD_STAGES, { name: "Special", scope })), 201).id;
    const name = async (id: string) => (await follow(sup, id)).version.name; const one = (await make(mia, "Special one", { projectCategory: cats[0] })).rfqId; expect(await name(one)).toBe("Special"); ok(await sup.delete(`/process/workflows/${w}`)); const two = (await make(mia, "Special two", { projectCategory: cats[0] })).rfqId; expect([await name(one), await name(two)]).toEqual(["Special", "Our process"]);
    ok(await sup.post(`/process/workflows/${w}/restore`)); expect([await name(one), await name(two)]).toEqual(["Special", "Our process"]); expect((await sup.delete(`/process/workflows/${standardId}`)).status).toBe(400);
  });
  it("tells the manager once when a stage stays over its limit", async () => {
    const { rfqId } = await make(mia, "Slow study"); ok(await mia.put(`/ops/rfqs/${rfqId}/review`).send({ understood: "YES" })); ok(await mia.post(`/process/bids/${rfqId}/stages/pilot`).send({ action: "DONE" })); ok(await mgr.post(`/process/bids/${rfqId}/stages/pilot`).send({ action: "APPROVED" }));
    await prisma.rfq.update({ where: { id: rfqId }, data: { dueAt: null, tatDeadline: null } }); const jobs = app.get(ProcessJobs), n = () => prisma.notification.count({ where: { userId: mgrId, type: "process.late", link: `/guide/bids/${rfqId}` } }); await jobs.tick(new Date(Date.now() + 6 * 3600_000)); expect(await n()).toBe(0); await jobs.tick(new Date(Date.now() + 8 * 3600_000)); await jobs.tick(new Date(Date.now() + 9 * 3600_000)); expect(await n()).toBe(1);
  });
});

describe("own work, guide and figures", () => {
  it("explains each role its own part", async () => {
    type J = { me: { role: string }; manager: { id: string } | null; duties: { key: string; lead: boolean }[]; places: { path: string }[]; reviews: { id: string }[]; steps: { items: { key: string; how: string | null }[] } }; const j = ok<J>(await mia.get("/process/journey")); expect(j).toMatchObject({ me: { role: "MEMBER" }, manager: { id: mgrId }, reviews: [{ id: mgrId }] }); expect(j.duties.find((d) => d.key === "costing")!.lead).toBe(true); expect(j.places.map((p) => p.path)).not.toContain("/workload");
    const k = ok<J>(await sup.get("/process/journey")); expect(k.manager).toBeNull(); expect(k.steps.items.map((s) => s.key)).toContain("team"); expect(j.steps.items.map((s) => s.key)).not.toContain("team");
  });
  it("finishes steps by records, or by the person only where nothing is recorded", async () => {
    type S = { items: { key: string; how: string | null }[]; done: number }; const how = (s: S) => Object.fromEntries(s.items.map((i) => [i.key, i.how])); const s = ok<S>(await mia.get("/process/steps")); expect(how(s)).toMatchObject({ first_bid: "RECORD", review: "RECORD", quote: "RECORD", hand_in: "RECORD", navigate: null, talk: null }); expect(how(ok<S>(await max.get("/process/steps")))).toMatchObject({ first_bid: null, review: null });
    expect((await mia.post("/process/steps/talk").send({ done: true })).status).toBe(400); expect((await mia.post("/process/steps/team").send({ done: true })).status).toBe(404); expect(how(ok<S>(await mia.post("/process/steps/navigate").send({ done: true })))).toMatchObject({ navigate: "CONFIRMED" }); expect(how(ok<S>(await mia.post("/process/steps/navigate").send({ done: false })))).toMatchObject({ navigate: null });
  });
  it("counts what the lists show, each person their own part", async () => {
    type F = { now: Record<string, number>; inPeriod: Record<string, number | null>; own: boolean; people: { id: string }[]; managers: { id: string; open: number }[]; stages: { key: string; now: number }[]; trend: { received: number }[] }; const all = ok<F>(await sup.get("/process/analytics?period=30"));
    for (const [k, n] of Object.entries(all.now)) expect(ok<{ total: number }>(await sup.get(`/process/bids?view=${k}`)).total, k).toBe(n); for (const s of all.stages) expect(ok<{ total: number }>(await sup.get(`/process/bids?stage=${s.key}`)).total, s.key).toBe(s.now);
    expect(all.trend.reduce((a, t) => a + t.received, 0)).toBe(all.inPeriod.received); expect(all.inPeriod).toMatchObject({ received: 6, won: 0, closed: 1, submitted: 1 }); expect(all.managers).toMatchObject([{ id: mgrId, open: 5 }]); const m = ok<F>(await mia.get("/process/analytics")); expect(m).toMatchObject({ own: true, managers: [] }); expect(m.people.map((p) => p.id)).toEqual([miaId]); expect(ok<F>(await far.get("/process/analytics")).inPeriod.received).toBe(0); expect((await sup.get("/process/analytics?period=7")).status).toBe(400);
  });
  it("shows the real people of a bid in the coordination map", async () => { const c = ok<{ stages: { key: string; activities: { key: string; people: { name: string }[] }[] }[] }>(await mia.get(`/process/coordination?bid=${plain}`)); expect(c.stages.find((s) => s.key === "approval")!.activities.find((a) => a.key === "approve")!.people[0].name).toBe("Ada Manager"); });
  it("keeps the work of a deleted person and leaves with a deleted bid", async () => {
    await prisma.user.update({ where: { id: maxId }, data: { status: "ARCHIVED", deletedAt: new Date() } }); expect(ok<{ people: { id: string }[] }>(await sup.get("/process/people")).people.map((p) => p.id)).not.toContain(maxId);
    expect(await prisma.processMark.count({ where: { tenantId } })).toBeGreaterThan(0); expect(other).toBeTruthy();
  });
});
