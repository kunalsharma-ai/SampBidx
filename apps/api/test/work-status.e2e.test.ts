import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { DEFAULT_WORK } from "@sampbidx/core";
import { WorkJobs } from "../src/work/work.jobs";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";

/** Employee Work Status: every figure comes from recorded work, is counted once, and is seen only by those who may. */
type A = ReturnType<typeof agent>; type Body = Record<string, any>;
const prisma = new PrismaClient(), DAY = 86400_000;
let app: INestApplication, jobs: WorkJobs;
let owner: A, sup: A, mgr: A, ex1: A, ex2: A, mgrB: A, other: A;
const ids: Record<string, string> = {}; let tenantId = "", otherTenant = "", clientId = "", deskId = "", otherDesk = "";
const ok = (r: { status: number; body: unknown }, s = 200) => { expect(r.status, JSON.stringify(r.body)).toBe(s); return r.body as Body; };
const soon = (n: number) => new Date(Date.now() + n * DAY).toISOString();
const LINES = (cpi = "20") => ({ lines: [{ id: "us", label: "US completes", component: "quantitative", country: "US", quantity: "500", method: "manual", value: cpi }], discounts: [], charges: [], taxes: [] });
const live = async (a: A, q = "") => ok(await a.get(`/work/live${q}`));
const row = async (a: A, who: string) => (await live(a)).people.find((p: Body) => p.id === ids[who]);
const counts = async (who: string, a = sup) => (await row(a, who)).counts as Record<string, number>;
const mail = (o: object) => prisma.emailLog.create({ data: { tenantId, to: ["omar@orbit.example"], cc: [], bcc: [], attachmentIds: [], subject: "x", kind: "FOLLOW_UP", status: "SENT", sentAt: new Date(), sentById: ids.ex1, ...o } as never });
let first: { rfqId: string; bidId: string };

/** A request entered by the Bid Manager, given to an executive, with a priced quotation. */
async function priced(title: string, who = ex1, key = "ex1") {
  const r = ok(await mgr.post("/rfqs").send({ title, clientId, dueAt: soon(5), countries: ["US"], projectCategory: "Online Surveys" }), 201); ok(await mgr.post(`/rfqs/${r.id}/assign`).send({ assigneeId: ids[key] }), 201);
  const b = ok(await who.post("/bids").send({ title, clientId, category: "quantitative", rfqId: r.id }), 201); ok(await who.put(`/bids/${b.id}/pricing`).send(LINES())); return { rfqId: r.id as string, bidId: b.id as string };
}

beforeAll(async () => {
  await resetDb(); const r = await makeApp(); app = r.app; jobs = app.get(WorkJobs);
  owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: Body) => f.implemented).map((f: Body) => f.key); expect(feats).toContain("work_status");
  const plan = ok(await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 30, storageGb: 5 }, features: feats }), 201);
  const c = ok(await owner.post("/console/clients").send({ name: "Ops Co", slug: "ops-co", planId: plan.id, admin: { name: "Sia Super", email: "sia@ops.example" } }), 201), c2 = ok(await owner.post("/console/clients").send({ name: "Rival Co", slug: "rival-co", planId: plan.id, admin: { name: "Ria Rival", email: "ria@rival.example" } }), 201);
  tenantId = c.client.id; otherTenant = c2.client.id; sup = await signIn(app, c.admin.username, null); other = await signIn(app, c2.admin.username, null);
  await sup.put("/org/settings").send({ settings: { defaultCurrency: "USD" } });
  // Working hours around the clock, so that the test gives the same answer on every day and at every hour.
  const { canEdit, ...tat } = ok(await sup.get("/tat/settings")); expect(canEdit).toBe(true); ok(await sup.put("/tat/settings").send({ ...tat, timezone: "Asia/Kolkata", workingDays: [0, 1, 2, 3, 4, 5, 6], start: "00:00", end: "24:00", holidays: [] }));
  deskId = ok(await sup.post("/org/teams").send({ name: "Bid Desk" }), 201).id; const execs = ok(await sup.post("/org/teams").send({ name: "Exec Desk", parentId: deskId }), 201).id; otherDesk = ok(await sup.post("/org/teams").send({ name: "Other Desk" }), 201).id;
  const mk = async (key: string, name: string, workspaceId: string, role: string) => { const u = ok(await sup.post("/org/users").send({ name, email: `${key}@ops.example`, workspaceId, role }), 201); ids[key] = u.id; return signIn(app, u.username, null); };
  mgr = await mk("mgr", "Mia Manager", deskId, "ADMIN"); ex1 = await mk("ex1", "Eli Exec", execs, "MEMBER"); ex2 = await mk("ex2", "Ora Exec", execs, "MEMBER"); mgrB = await mk("mgrB", "Ben Otherdesk", otherDesk, "ADMIN");
  ids.sup = (await sup.get("/auth/me")).body.id; ids.other = (await other.get("/auth/me")).body.id;
  clientId = ok(await mgr.post("/companies").send({ type: "CLIENT", name: "Orbit Foods", currency: "USD", contacts: [{ name: "Omar Ruiz", email: "omar@orbit.example", isPrimary: true }] }), 201).id;
}, 90_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("Counting", () => {
  it("starts at zero and never invents work", async () => {
    const l = await live(sup); expect(l.totals.activities).toBe(0); expect(l.people).toHaveLength(5); expect(Object.values((await row(sup, "ex1")).counts).every((n) => n === 0)).toBe(true); expect(l.rates).toEqual({ completion: null, onTime: null, firstTime: null, revision: null, balance: null });
  });
  it("follows one bid through all of its steps and counts it once", async () => {
    first = await priced("Snack study"); let c = await counts("ex1");
    expect(c).toMatchObject({ rfq_assigned: 1, bid_created: 1, cost_prepared: 1, cost_completed: 0, bid_submitted: 0, bid_pending: 1, cost_progress: 1, cost_pending: 0, activities: 0 }); expect(await counts("mgr")).toMatchObject({ bid_created: 1, cost_prepared: 0 });
    // Two people worked on it, but it is one bid for the organisation.
    expect((await live(sup)).totals.bid_created).toBe(1);
    ok(await ex1.put(`/bids/${first.bidId}/pricing`).send(LINES("21"))); ok(await ex1.put(`/bids/${first.bidId}/pricing`).send(LINES("22"))); expect((await counts("ex1")).cost_prepared).toBe(1); expect((await counts("ex1")).cost_revised).toBe(0);
    ok(await ex1.post(`/bids/${first.bidId}/submit`).send({}), 201); expect(await counts("ex1")).toMatchObject({ cost_completed: 1, cost_waiting: 1, activities: 1 });
    ok(await mgr.post(`/bids/${first.bidId}/return`).send({ comment: "Please check the sample price", reason: "Please check the sample price" }), 201); expect(await counts("ex1")).toMatchObject({ cost_rejected: 1, cost_approved: 0 }); expect(await counts("mgr")).toMatchObject({ reviews: 1, cost_rejected: 0 });
    ok(await ex1.put(`/bids/${first.bidId}/pricing`).send(LINES("19"))); ok(await ex1.put(`/bids/${first.bidId}/pricing`).send(LINES("18"))); expect(await counts("ex1")).toMatchObject({ cost_prepared: 1, cost_revised: 1 });
    ok(await ex1.post(`/bids/${first.bidId}/submit`).send({}), 201); ok(await mgr.post(`/bids/${first.bidId}/approve`).send({ acknowledgeWarnings: true }), 201); expect(await counts("ex1")).toMatchObject({ cost_completed: 1, cost_approved: 1, cost_rejected: 1 });
    ok(await ex1.post(`/ops/bids/${first.bidId}/submissions`).send({ method: "EMAIL" }), 201); c = await counts("ex1"); expect(c).toMatchObject({ bid_submitted: 1, rfq_processed: 1, bid_completed: 0, bid_client: 1, bid_pending: 0, activities: 2 });
    ok(await mgr.post(`/bids/${first.bidId}/status`).send({ to: "won", awardedValue: "9000", comment: "Signed", reason: "Signed" }), 201); expect(await counts("ex1")).toMatchObject({ bid_submitted: 1, rfq_processed: 1, bid_completed: 1, bid_won: 1, bid_client: 0, activities: 2 });
  });
  it("gives the figure and the list behind it the same number", async () => {
    await priced("Second study"); const c = await counts("ex1");
    for (const [k, n] of Object.entries(c)) { if (k === "late") continue; const l = ok(await sup.get(`/work/records?figure=${k}&userId=${ids.ex1}&period=today`)); expect(l.rows.length, k).toBe(n); }
    const l = ok(await sup.get(`/work/records?figure=bid_submitted&userId=${ids.ex1}`)); expect(l.rows[0]).toMatchObject({ title: "Snack study", link: `/bids/${first.bidId}`, person: { name: "Eli Exec" } });
  });
  it("counts only follow-ups that were really sent, and automatic ones apart", async () => {
    await mail({ bidId: first.bidId }); await mail({ automatic: true }); await mail({ status: "FAILED", sentAt: null }); await mail({ status: "QUEUED", sentAt: null }); await mail({ status: "SCHEDULED", sentAt: null }); await mail({ kind: "VENDOR_REMINDER" }); await mail({ kind: "COMPOSED" });
    expect(await counts("ex1")).toMatchObject({ fu_client: 1, fu_auto: 1, fu_failed: 1, fu_vendor: 1, fu_manual: 0, followups: 2 });
    const task = async (o: object) => prisma.followUpTask.create({ data: { tenantId, assigneeId: ids.ex1, createdById: ids.ex1, type: "CLIENT_RESPONSE", nextAction: "Call the client", /* Overdue, and still today right after midnight */ dueAt: new Date(Date.now() - 1000), ...o } as never });
    // The task for the e-mail above is the same follow-up; a phone call about another bid is one more.
    await task({ bidId: first.bidId, status: "COMPLETED", completedAt: new Date() }); const b = await prisma.bid.findFirstOrThrow({ where: { title: "Second study" } }); await task({ bidId: b.id, rfqId: b.rfqId, status: "COMPLETED", completedAt: new Date() }); await task({ bidId: b.id, status: "PENDING" });
    const c = await counts("ex1"); expect(c).toMatchObject({ fu_manual: 1, followups: 3, fu_pending: 1, fu_overdue: 1 });
  });
  it("credits work to the person who did it, and archived bids to nobody", async () => {
    const x = await priced("Withdrawn study", ex2, "ex2"); expect(await counts("ex2")).toMatchObject({ cost_prepared: 1, bid_created: 1, rfq_assigned: 1 }); expect((await counts("mgr")).cost_prepared).toBe(0);
    await prisma.rfq.update({ where: { id: x.rfqId }, data: { archivedAt: new Date() } }); expect(await counts("ex2")).toMatchObject({ cost_prepared: 0, bid_created: 0, bid_pending: 0 });
  });
  it("uses the day of the organisation, not the day of the server", async () => {
    const now = Date.now(); const local = new Date(now + 5.5 * 3600_000).toISOString().slice(0, 10), start = +new Date(`${local}T00:00:00+05:30`);
    const before = (await counts("ex2")).fu_client; await mail({ sentById: ids.ex2, sentAt: new Date(start - 60_000) }); expect((await counts("ex2")).fu_client).toBe(before); await mail({ sentById: ids.ex2, sentAt: new Date(start + 1000) }); expect((await counts("ex2")).fu_client).toBe(before + 1);
    const p = ok(await sup.get(`/work/people/${ids.ex2}?period=last_7_days`)); expect(p.days.at(-1)).toMatchObject({ day: local, followups: before + 1 }); expect(p.days.at(-2)).toMatchObject({ followups: 1 });
  });
});

describe("Live status and time", () => {
  it("shows who is working, on what, and never counts more time than has passed", async () => {
    expect((await row(sup, "ex2")).status).not.toBe("PROGRESS"); const x = await prisma.bid.findFirstOrThrow({ where: { title: "Second study" } }); ok(await ex1.post("/presence/beat").send({ idle: 0 }), 200);
    await prisma.workLock.deleteMany({}); await prisma.workLock.create({ data: { tenantId, key: `bid:${x.id}`, userId: ids.ex1, userName: "Eli Exec", acquiredAt: new Date(), expiresAt: new Date(Date.now() + 60_000) } as never });
    expect(await row(sup, "ex1")).toMatchObject({ status: "PROGRESS", current: { text: "Working on", link: `/bids/${x.id}` } }); await prisma.workLock.deleteMany({}); expect((await row(sup, "ex1")).status).toBe("BUSY");
    await prisma.workDay.updateMany({ where: { userId: ids.ex1 }, data: { lastAt: new Date(Date.now() - 30_000), activeSeconds: 100 } }); ok(await ex1.post("/presence/beat").send({ idle: 0 })); ok(await ex1.post("/presence/beat").send({ idle: 0 })); const d = await prisma.workDay.findFirstOrThrow({ where: { userId: ids.ex1 } }); expect(d.activeSeconds).toBeGreaterThanOrEqual(129); expect(d.activeSeconds).toBeLessThan(135);
    // A night with a closed computer adds nothing.
    await prisma.workDay.updateMany({ where: { userId: ids.ex1 }, data: { lastAt: new Date(Date.now() - 5 * 3600_000) } }); ok(await ex1.post("/presence/beat").send({ idle: 0 })); expect((await prisma.workDay.findFirstOrThrow({ where: { userId: ids.ex1 } })).activeSeconds).toBeLessThan(135);
  });
  it("counts no time for someone who chose to appear offline", async () => {
    ok(await ex2.post("/presence/beat").send({ idle: 0 })); const before = await prisma.workDay.findFirst({ where: { userId: ids.ex2 } }); await prisma.presence.update({ where: { userId: ids.ex2 }, data: { manual: "OFFLINE" } });
    await prisma.workDay.updateMany({ where: { userId: ids.ex2 }, data: { lastAt: new Date(Date.now() - 20_000) } }); ok(await ex2.post("/presence/beat").send({ idle: 0 })); expect((await prisma.workDay.findFirst({ where: { userId: ids.ex2 } }))?.activeSeconds).toBe(before?.activeSeconds); await prisma.presence.update({ where: { userId: ids.ex2 }, data: { manual: null } });
  });
  it("lets people enter their own leave and managers that of their team, and stops there", async () => {
    const today = (await live(sup)).today; const a = ok(await ex2.post("/work/absences").send({ kind: "LEAVE", fromDay: today, note: "Family" }), 201); expect((await row(sup, "ex2")).status).toBe("LEAVE"); expect((await row(sup, "ex2")).absence).toMatchObject({ kind: "LEAVE" });
    expect((await ex2.post("/work/absences").send({ kind: "LEAVE", fromDay: today })).status).toBe(400); expect((await ex1.post("/work/absences").send({ kind: "LEAVE", userId: ids.ex2, fromDay: today })).status).toBe(403); expect((await mgrB.post("/work/absences").send({ kind: "LEAVE", userId: ids.ex1, fromDay: today })).status).toBe(404); expect((await ex1.delete(`/work/absences/${a.id}`)).status).toBe(403);
    // Times without a zone are read on the clock of the organisation, here India.
    const visit = ok(await ex2.post("/work/absences").send({ kind: "MEETING", fromAt: `${today}T23:00`, toAt: `${today}T23:30` }), 201); expect((await prisma.absence.findUniqueOrThrow({ where: { id: visit.id } })).fromAt.toISOString()).toBe(`${today}T17:30:00.000Z`); expect((await ex2.post("/work/absences").send({ kind: "MEETING", fromAt: "soon", toAt: "later" })).status).toBe(400); await prisma.absence.delete({ where: { id: visit.id } });
    ok(await mgr.delete(`/work/absences/${a.id}`)); expect((await row(sup, "ex2")).status).not.toBe("LEAVE"); const m = ok(await mgr.post("/work/absences").send({ kind: "OFFSITE", userId: ids.ex2, fromAt: new Date(Date.now() - 60_000).toISOString(), toAt: soon(0.1) }), 201); expect((await row(sup, "ex2")).status).toBe("BUSY"); ok(await mgr.delete(`/work/absences/${m.id}`));
  });
});

describe("Who sees whom", () => {
  it("shows executives only themselves, managers their team, Super Admins everyone and other organisations nothing", async () => {
    const names = async (a: A) => (await live(a)).people.map((p: Body) => p.name).sort(); expect(await names(ex1)).toEqual(["Eli Exec"]); expect(await names(mgr)).toEqual(["Eli Exec", "Mia Manager", "Ora Exec"]); expect(await names(mgrB)).toEqual(["Ben Otherdesk"]); expect(await names(sup)).toHaveLength(5); expect(await names(other)).toEqual(["Ria Rival"]);
    for (const [a, who] of [[ex1, "ex2"], [ex1, "mgr"], [mgrB, "ex1"], [other, "ex1"], [mgr, "sup"]] as const) {
      expect((await a.get(`/work/people/${ids[who]}`)).status, who).toBe(404); expect(ok(await a.get(`/work/timeline?userId=${ids[who]}&period=this_month`)).rows).toEqual([]); expect(ok(await a.get(`/work/records?figure=bid_submitted&userId=${ids[who]}`)).rows).toEqual([]); expect(ok(await a.get(`/work/compare?userId=${ids[who]}`)).rows).toEqual([]);
    }
    expect((await live(ex1)).totals.bid_submitted).toBe(1); expect((await live(ex2)).totals.bid_submitted).toBe(0); expect(JSON.stringify(await live(other))).not.toMatch(/Orbit|Snack|Eli/);
  });
  it("filters the board without changing the figures above it", async () => {
    const all = await live(sup), one = await live(sup, "?q=eli"); expect(one.people.map((p: Body) => p.name)).toEqual(["Eli Exec"]); expect(one.totals).toEqual(all.totals); expect(one.headcount).toBe(5); expect(Object.values(all.status as Record<string, number>).reduce((a, b) => a + b, 0)).toBe(5);
    const page = await live(sup, "?pageSize=2&page=3&sort=name"); expect(page.total).toBe(5); expect(page.people).toHaveLength(1); expect((await live(sup, "?doing=costing")).people.map((p: Body) => p.name)).toEqual(["Eli Exec"]); expect((await live(sup, `?teamId=${otherDesk}`)).headcount).toBe(1);
  });
  it("keeps targets, rules and downloads to those who may", async () => {
    const t = { scope: "USER", scopeId: ids.ex1, metric: "bid_submitted", period: "DAY", value: 2 }; expect((await ex1.post("/work/targets").send(t)).status).toBe(403); expect((await mgrB.post("/work/targets").send(t)).status).toBe(400); expect((await mgr.post("/work/targets").send({ ...t, scope: "ORG", scopeId: null })).status).toBe(403); expect((await mgr.post("/work/targets").send({ ...t, scopeId: ids.mgr })).status).toBe(403);
    expect((await mgr.put("/work/settings").send(DEFAULT_WORK)).status).toBe(403); expect((await ex1.put("/work/settings").send(DEFAULT_WORK)).status).toBe(403); expect((await owner.get("/work/live")).status).toBe(403); for (const a of [sup, mgr, ex1]) expect((await a.get("/console/work-status")).status).toBe(403);
    expect((await ex1.get("/work/report/export?type=daily&format=xlsx")).status).toBe(200); expect(ok(await ex1.get("/work/report?type=daily")).groups.find((g: Body) => g.key === "bidding").blocks[0].rows).toHaveLength(1);
  });
  it("answers nothing without the right", async () => {
    ok(await sup.post("/org/users/access").send({ userIds: [ids.ex2], access: { work_status: { level: "none", visibility: "hidden" } } })); for (const p of ["live", "timeline", "compare", "report", "targets", "absences", "alerts", "settings"]) expect((await ex2.get(`/work/${p}`)).status, p).toBe(403);
    ok(await sup.post("/org/users/access").send({ userIds: [ids.ex2], access: { work_status: { level: "view", visibility: "visible" } } })); expect((await ex2.get("/work/live")).status).toBe(200);
  });
});

describe("Timeline and comparison", () => {
  it("lists recorded steps with their bid, newest first, and filters them", async () => {
    const l = ok(await sup.get(`/work/timeline?userId=${ids.ex1}&period=today`)); expect(l.rows.length).toBeGreaterThan(5); const at = l.rows.map((x: Body) => +new Date(x.at)); expect(at).toEqual([...at].sort((a, b) => b - a)); expect(l.rows.some((x: Body) => x.ref && x.link === `/bids/${first.bidId}`)).toBe(true);
    const c = ok(await sup.get(`/work/timeline?userId=${ids.ex1}&period=today&category=costing`)); expect(c.rows.length).toBeGreaterThan(0); expect(new Set(c.rows.map((x: Body) => x.category))).toEqual(new Set(["costing"]));
    expect(JSON.stringify(l.rows)).not.toMatch(/password|margin|unitPrice/i); const all = ok(await sup.get("/work/timeline?period=today")); if (all.next) { const more = ok(await sup.get(`/work/timeline?period=today&before=${all.next}`)); const seen = new Set(all.rows.map((x: Body) => x.id)); expect(more.rows.some((x: Body) => seen.has(x.id))).toBe(false); }
  });
  it("sorts by name, not by volume, and shows rates only with cases behind them", async () => {
    const c = ok(await sup.get("/work/compare?period=today")); expect(c.rows.map((r: Body) => r.name)).toEqual([...c.rows.map((r: Body) => r.name)].sort()); const e = c.rows.find((r: Body) => r.id === ids.ex1); expect(e.counts.bid_submitted).toBe(1); expect(e.rates.firstTime).toBe(50); expect(e.due.due).toBeGreaterThanOrEqual(3); expect(c.rows.find((r: Body) => r.id === ids.sup).rates.balance).toBeNull();
    // A bid that a manager entered and an executive started is one bid in the total.
    expect(c.totals.bid_created).toBe((await live(sup)).totals.bid_created); expect(c.totals.bid_created).toBeLessThan(c.rows.reduce((a: number, r: Body) => a + r.counts.bid_created, 0));
    expect(ok(await sup.get(`/work/compare?period=today&teamId=${otherDesk}`)).rows).toHaveLength(1); expect((await sup.get("/work/compare?period=custom")).status).toBe(400); expect((await sup.get("/work/compare?period=custom&from=2020-01-01&to=2026-01-01")).status).toBe(400);
  });
});

describe("Targets and alerts", () => {
  it("shows progress, replaces a target once and keeps the history", async () => {
    const set = (a: A, o: object) => a.post("/work/targets").send({ scope: "ORG", metric: "bid_submitted", period: "DAY", value: 4, ...o }); ok(await set(sup, {}), 201); ok(await set(mgr, { scope: "USER", scopeId: ids.ex1, value: 1 }), 201); ok(await set(mgr, { scope: "TEAM_TOTAL", scopeId: deskId, metric: "followups", value: 10 }), 201);
    expect((await row(sup, "ex1")).targets).toMatchObject([{ metric: "bid_submitted", value: 1, done: 1, scope: "USER" }]); expect((await row(sup, "ex2")).targets).toMatchObject([{ value: 4, done: 0, scope: "ORG" }]); expect((await live(sup)).teamTargets).toMatchObject([{ value: 10, done: 4, team: { name: "Bid Desk" } }]);
    ok(await set(sup, { value: 5 }), 201); expect(await prisma.workTarget.count({ where: { tenantId, scope: "ORG", metric: "bid_submitted", endedAt: null } })).toBe(1); expect(await prisma.workTarget.count({ where: { tenantId, scope: "ORG", endedAt: { not: null } } })).toBe(1);
    const org = await prisma.workTarget.findFirstOrThrow({ where: { tenantId, scope: "ORG", endedAt: null } }); expect((await mgr.delete(`/work/targets/${org.id}`)).status).toBe(403); expect((await other.delete(`/work/targets/${org.id}`)).status).toBe(404); expect((await set(sup, { metric: "completion", value: 101 })).status).toBe(400);
  });
  it("tells everyone once a day, follows the rules and leaves people on leave alone", async () => {
    const s = ok(await sup.get("/work/settings")); expect(s.canChange).toBe(true); const on = { ...s.settings, alerts: { ...s.settings.alerts, followups_missed: { on: true, at: 1, person: true, managers: true, supers: false }, target_reached: { on: true, at: 100, person: true, managers: false, supers: false } } }; expect((await sup.put("/work/settings").send({ ...on, busyMinutes: 0 })).status).toBe(400); ok(await sup.put("/work/settings").send(on));
    const today = (await live(sup)).today; const leave = ok(await sup.post("/work/absences").send({ kind: "LEAVE", userId: ids.ex1, fromDay: today }), 201); await jobs.check(tenantId, null); expect(await prisma.workAlert.count({ where: { userId: ids.ex1 } })).toBe(0); ok(await sup.delete(`/work/absences/${leave.id}`));
    await Promise.all([jobs.check(tenantId, null), jobs.check(tenantId, null)]); await jobs.check(tenantId, null); const a = await prisma.workAlert.findMany({ where: { userId: ids.ex1 } }); expect(a.map((x) => x.kind).sort()).toEqual(["followups_missed", "target_reached"]);
    const notes = async (who: string) => (await prisma.notification.findMany({ where: { userId: ids[who], type: { startsWith: "work." } } })).map((n) => n.type).sort(); expect(await notes("ex1")).toEqual(["work.own_followups_missed", "work.own_target_reached"]); expect(await notes("mgr")).toEqual(["work.team_alert"]); expect(await notes("mgrB")).toEqual([]); expect(await notes("other")).toEqual([]);
    const l = ok(await mgr.get("/work/alerts")); expect(l.rows).toHaveLength(2); expect(ok(await mgrB.get("/work/alerts")).rows).toEqual([]); expect((await mgrB.post(`/work/alerts/${l.rows[0].id}/seen`).send({})).status).toBe(404); ok(await mgr.post(`/work/alerts/${l.rows[0].id}/seen`).send({}), 201); expect(ok(await mgr.get("/work/alerts?open=true")).rows).toHaveLength(1);
  });
});

describe("Reports and Console", () => {
  it("gives the same figures on screen, in Excel and in the PDF", async () => {
    for (const type of ["daily", "weekly", "monthly"]) { const r = ok(await sup.get(`/work/report?type=${type}`)); expect(r.top.find((k: Body) => k.key === "bid_submitted").value).toBe(1); expect(r.currency).toBe(""); const b = r.groups.find((g: Body) => g.key === "bidding").blocks[0], i = b.columns.findIndex((c: Body) => c.key === "bid_submitted"); expect(b.rows.find((x: Body) => x.key === ids.ex1).cells[i]).toBe(1); }
    const get = async (f: string) => sup.get(`/work/report/export?type=daily&format=${f}`).buffer(true).parse((res, cb) => { const p: Buffer[] = []; res.on("data", (d: Buffer) => p.push(d)); res.on("end", () => cb(null, Buffer.concat(p))); });
    const x = await get("xlsx"), p = await get("pdf"); expect([x.status, p.status]).toEqual([200, 200]); expect((p.body as Buffer).subarray(0, 4).toString()).toBe("%PDF"); const { default: ExcelJS } = await import("exceljs"); const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.body as never); const text = JSON.stringify(wb.worksheets.map((w) => w.getSheetValues())); expect(text).toContain("Eli Exec"); expect(text).not.toContain("Amounts in"); expect((await sup.get("/work/report/export?format=exe")).status).toBe(400);
    expect(await prisma.auditLog.count({ where: { tenantId, action: "work_status.exported" } })).toBeGreaterThanOrEqual(3);
  });
  it("shows the Console numbers without people or bids, and its switch stops keeping time", async () => {
    const c = ok(await owner.get("/console/work-status")), o = c.organisations.find((x: Body) => x.id === tenantId); expect(o).toMatchObject({ people: 5, included: true, today: { bid_submitted: 1 } }); expect(JSON.stringify(c)).not.toMatch(/Eli|Snack|Orbit|Mia/);
    ok(await owner.put(`/console/work-status/${tenantId}`).send({ activeTimeOff: true })); await prisma.workDay.deleteMany({}); ok(await ex1.post("/presence/beat").send({ idle: 0 })); expect(await prisma.workDay.count()).toBe(0); expect(ok(await sup.get("/work/settings")).activeTimeAllowed).toBe(false);
    ok(await owner.put(`/console/work-status/${tenantId}`).send({ activeTimeOff: false })); ok(await ex1.post("/presence/beat").send({ idle: 0 })); expect(await prisma.workDay.count()).toBe(1); ok(await owner.put("/console/work-status/settings").send({ activeTime: false })); await prisma.workDay.deleteMany({}); ok(await ex1.post("/presence/beat").send({ idle: 0 })); expect(await prisma.workDay.count()).toBe(0); expect(otherTenant).not.toBe(tenantId);
  });
});
