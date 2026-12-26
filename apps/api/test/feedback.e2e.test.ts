import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { DEFAULT_FEEDBACK, type FeedbackConfig } from "@sampbidx/core";
import { MEMORY_OUTBOX } from "../src/auth/mailer";
import { FeedbackJobs } from "../src/feedback/feedback.jobs";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** Feedback & Suggestions Centre: from the form to the answer, and who may see what. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient(); const PASS = "Qz7#Rv!kT2m-Lp9";
let app: INestApplication, owner: A, sup: A, admin: A, eddie: A, mia: A, other: A; let tenantId = "", planId = ""; const id: Record<string, string> = {};
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").toString("base64");
const body = (x: object = {}) => ({ submitKey: randomUUID(), category: "general", title: "The new menu", description: "The new menu is easy to read.", ...x });
const send = async (a: A, x: object = {}) => { const r = await a.post("/feedback").send(body(x)); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body as { id: string; ref: string; hidden: boolean }; };
const see = async (i: string) => (await owner.get(`/console/feedback/items/${i}`)).body; const move = async (i: string, x: object, a = owner, base = "/console/feedback") => a.patch(`${base}/items/${i}`).send({ version: (await a.get(`${base}/items/${i}`)).body.version, ...x });
const notes = async (who: string, type: string) => { for (let i = 0; i < 40; i++) { const n = await prisma.notification.findMany({ where: { userId: id[who], type }, orderBy: { createdAt: "desc" } }); if (n.length) return n; await new Promise((r) => setTimeout(r, 50)); } return []; };
const save = async (f: (x: FeedbackConfig) => void) => { const s = (await owner.get("/console/feedback/settings")).body; f(s.config); return owner.put("/console/feedback/settings").send({ version: s.version, config: s.config }); };

beforeAll(async () => {
  process.env.SYSTEM_MAIL_TRANSPORT = "memory"; await resetDb(); const r = await makeApp(); app = r.app; owner = await setupConsole(app, r.setupCode as string, PASS);
  // The plan does not name the Feedback Centre: it is part of every organisation
  planId = (await owner.post("/console/plans").send({ name: "Small", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: ["dashboard", "users", "notifications"] })).body.id;
  const c = (await owner.post("/console/clients").send({ name: "Panel One", slug: "one", planId, admin: { name: "Rita Super", email: "rita@one.example" } })).body; tenantId = c.id ?? c.client?.id ?? (await prisma.tenant.findFirstOrThrow({ where: { slug: "one" } })).id; sup = await signIn(app, c.admin.username, null);
  const team = async (n: string) => (await sup.post("/org/teams").send({ name: n })).body.id; const [ops, sales] = [await team("Ops"), await team("Sales")]; const add = async (name: string, email: string, workspaceId: string, role: string) => signIn(app, (await sup.post("/org/users").send({ name, email, workspaceId, role })).body.username, null);
  admin = await add("Adam Admin", "adam@one.example", ops, "ADMIN"); eddie = await add("Eddie Member", "eddie@one.example", ops, "MEMBER"); mia = await add("Mia Member", "mia@one.example", sales, "MEMBER");
  const d = (await owner.post("/console/clients").send({ name: "Panel Two", slug: "two", planId, admin: { name: "Olga Other", email: "olga@two.example" } })).body; other = await signIn(app, d.admin.username, null);
  for (const u of await prisma.user.findMany()) id[u.email.split("@")[0]] = u.id;
}, 90_000);
afterAll(async () => { delete process.env.SYSTEM_MAIL_TRANSPORT; await app.close(); await prisma.$disconnect(); });

describe("sending feedback", () => {
  it("offers the form to everybody in an organisation, with their own details", async () => {
    const s = (await eddie.get("/feedback/setup")).body; expect(s.me).toEqual({ name: "Eddie Member", email: "eddie@one.example", company: "Panel One", workspace: "Ops", role: "member" }); expect(s.categories).toHaveLength(9); expect(s).toMatchObject({ anonymous: false, companyReads: false, may: { send: true } }); expect(JSON.stringify(s)).not.toContain("retention");
    expect((await agent(app).get("/feedback/setup")).status).toBe(401); expect((await owner.get("/feedback/setup")).status).toBe(403);
  });
  it("saves it once, with a reference, and tells the person and the Console", async () => {
    const b = body({ context: { browser: "Chrome 140", route: "/app/bids?token=abc" }, rating: 5 }); const [x, y] = await Promise.all([eddie.post("/feedback").send(b), eddie.post("/feedback").send(b)]); expect([x.status, y.status]).toEqual([201, 201]); expect(x.body.ref).toMatch(/^FB-\d{4}-0001$/); expect(y.body.id).toBe(x.body.id); expect(await prisma.feedback.count()).toBe(1);
    const mine = (await eddie.get("/feedback")).body; expect(mine).toMatchObject({ total: 1, counts: { all: 1, submitted: 1, resolved: 0 } }); const f = await see(x.body.id); expect(f).toMatchObject({ author: { name: "Eddie Member", email: "eddie@one.example", role: "member" }, workspace: "Ops", company: { name: "Panel One" }, context: { browser: "Chrome 140", route: "/app/bids" } });
    expect((await notes("eddie", "feedback.submitted"))[0].link).toBe(`/feedback/${x.body.id}`); expect((await notes("owner", "feedback.received"))[0].params).toMatchObject({ ref: x.body.ref }); expect(MEMORY_OUTBOX.some((m) => m.to === "eddie@one.example" && m.subject.includes(x.body.ref))).toBe(true);
  });
  it("names what is missing, for each category", async () => {
    const r = await eddie.post("/feedback").send(body({ category: "bug", title: "", description: "" })); expect(r.status).toBe(400); const q = await eddie.post("/feedback").send(body({ category: "bug", title: "", module: "Moon", priority: "NOW" })); expect(q.body.fields.map((f: { path: string }) => f.path).sort()).toEqual(["answers.steps", "module", "priority", "title"]);
    expect((await eddie.post("/feedback").send(body({ category: "nothing" }))).status).toBe(400); expect((await eddie.post("/feedback").send(body({ anonymous: true }))).body.fields[0].path).toBe("anonymous"); expect(await prisma.feedback.count()).toBe(1);
  });
  it("keeps the answers of the category and takes secrets out", async () => {
    const r = await send(eddie, { category: "bug", title: "Export stops", description: "It stops. password: Hunter2!x", priority: "CRITICAL", module: "Vendors", answers: { steps: "Open vendors, export", unknown: "x" } }); expect(r.hidden).toBe(true); const f = await see(r.id); expect(f.description).toBe("It stops. password: [removed]"); expect(f.answers).toEqual([{ key: "steps", label: "Steps to reproduce", value: "Open vendors, export" }]); id.bug = r.id;
  });
  it("takes only files that are what they say, and shows them to the right people", async () => {
    const up = (a: A, x: object) => a.post("/feedback/files").send({ name: "a.png", mime: "image/png", dataBase64: PNG, ...x }); expect((await up(eddie, { name: "a.exe" })).status).toBe(400); expect((await up(eddie, { name: "a.svg" })).status).toBe(400); expect((await up(eddie, { name: "a.pdf" })).status).toBe(400); expect((await up(eddie, { dataBase64: Buffer.concat([Buffer.from("89504e47", "hex"), Buffer.alloc(8 * 1024 * 1024)]).toString("base64") })).status).toBe(400);
    const file = (await up(eddie, {})).body.id; expect((await mia.post("/feedback").send(body({ fileIds: [file] }))).status).toBe(400); const f = await send(eddie, { fileIds: [file] }); expect((await eddie.post("/feedback").send(body({ fileIds: [file] }))).status).toBe(400); expect((await see(f.id)).files).toHaveLength(1);
    expect((await eddie.get(`/files/${file}`)).status).toBe(200); expect((await owner.get(`/files/${file}`)).status).toBe(200); for (const a of [mia, sup, admin, other]) expect((await a.get(`/files/${file}`)).status).toBe(404);
  });
  it("never shows somebody else's feedback", async () => {
    for (const a of [mia, sup, admin, other]) { expect((await a.get(`/feedback/${id.bug}`)).status).toBe(404); expect((await a.post(`/feedback/${id.bug}/reply`).send({ text: "Hello" })).status).toBe(404); expect((await a.post(`/feedback/${id.bug}/withdraw`).send({})).status).toBe(404); expect((await a.get("/feedback-desk/items")).status).toBe(403); expect((await a.get("/console/feedback/items")).status).toBe(403); }
  });
});

describe("the workflow", () => {
  it("needs a real answer before it says so", async () => {
    const q = await send(eddie, { category: "question", title: "How do I export?" }); id.q = q.id; for (const [status, path] of [["RESOLVED", "message"], ["REJECTED", "message"], ["AWAITING_USER", "message"], ["CLOSED", "message"], ["SUBMITTED", "status"], ["WITHDRAWN", "status"]]) { const r = await move(q.id, { status }); expect(r.status, status).toBe(400); }
    expect((await see(q.id)).status).toBe("SUBMITTED"); expect((await owner.get("/console/feedback/overview")).body.totals.questions).toBe(1);
  });
  it("assigns, asks, hears the answer and goes on where it was", async () => {
    const people = (await owner.get(`/console/feedback/items/${id.q}/people`)).body; const v = (await see(id.q)).version; const r = await owner.post(`/console/feedback/items/${id.q}/assign`).send({ version: v, assignee: people[0].key }); expect(r.body).toMatchObject({ status: "ASSIGNED", assignee: { name: "Console Owner" } });
    expect((await owner.post(`/console/feedback/items/${id.q}/assign`).send({ version: v, assignee: null })).status).toBe(409); expect((await move(id.q, { status: "IN_PROGRESS" })).body.status).toBe("IN_PROGRESS");
    await owner.post(`/console/feedback/items/${id.q}/messages`).send({ text: "Which list do you mean?", ask: true }); expect((await eddie.get(`/feedback/${id.q}`)).body).toMatchObject({ status: "AWAITING_USER", may: { waiting: true, reply: true } }); expect(await notes("eddie", "feedback.info")).toHaveLength(1);
    const key = randomUUID(); for (let i = 0; i < 2; i++) expect((await eddie.post(`/feedback/${id.q}/reply`).send({ text: "The bid list", key })).status).toBe(201); const f = await see(id.q); expect(f.status).toBe("IN_PROGRESS"); expect(f.entries.filter((e: { text: string }) => e.text === "The bid list")).toHaveLength(1); expect(await notes("owner", "feedback.answered")).toHaveLength(1);
  });
  it("keeps internal notes, names and planned work away from the person", async () => {
    await owner.post(`/console/feedback/items/${id.q}/notes`).send({ text: "SECRET-NOTE" }); const t = (await owner.post("/console/feedback/topics").send({ kind: "FIX", title: "SECRET-TASK", state: "PLANNED", feedbackIds: [id.q] })).body; expect((await see(id.q)).topic.id).toBe(t.id);
    const mine = await eddie.get(`/feedback/${id.q}`), list = await eddie.get("/feedback"); for (const x of [mine, list]) { expect(x.text).not.toContain("SECRET"); expect(x.text).not.toContain("Console Owner"); } expect(await prisma.auditLog.count({ where: { tenantId, action: { in: ["feedback.note_added", "feedback.assigned", "feedback.linked"] } } })).toBe(0);
  });
  it("resolves, lets the person reopen, and closes", async () => {
    expect((await move(id.q, { status: "RESOLVED", message: "Use the export button above the list." })).body).toMatchObject({ status: "RESOLVED", resolvedBy: "Console Owner", resolution: "Use the export button above the list." }); const m = (await eddie.get(`/feedback/${id.q}`)).body; expect(m).toMatchObject({ resolution: "Use the export button above the list.", may: { reply: false, reopen: true, withdraw: false } });
    expect((await eddie.post(`/feedback/${id.q}/reopen`).send({ text: "" })).status).toBe(400); expect((await eddie.post(`/feedback/${id.q}/reopen`).send({ text: "It is not there" })).status).toBe(201); expect(await see(id.q)).toMatchObject({ status: "UNDER_REVIEW", resolvedAt: null, reopened: 1 }); expect((await eddie.post(`/feedback/${id.q}/reopen`).send({ text: "Again" })).status).toBe(403);
    await move(id.q, { status: "RESOLVED", message: "It is there now." }); expect((await move(id.q, { status: "CLOSED" })).body.status).toBe("CLOSED"); const o = (await owner.get("/console/feedback/overview")).body; expect(o.totals.questions).toBe(0); expect(o.speed.resolvedCount).toBe(1); expect(o.satisfaction).toMatchObject({ average: 5, count: 1 }); expect(o.totals.critical).toBe(1);
  });
  it("can be withdrawn until work begins", async () => {
    const a = await send(mia), b = await send(mia); expect((await mia.post(`/feedback/${a.id}/withdraw`).send({ text: "Done" })).status).toBe(201); expect((await mia.get("/feedback?filter=closed")).body.rows[0]).toMatchObject({ id: a.id, status: "WITHDRAWN" }); await move(b.id, { status: "IN_PROGRESS" }); expect((await mia.post(`/feedback/${b.id}/withdraw`).send({})).status).toBe(403); expect((await owner.post(`/console/feedback/items/${a.id}/messages`).send({ text: "Hello" })).status).toBe(409);
  });
  it("finds submissions by every filter", async () => {
    const find = async (q: string) => (await owner.get(`/console/feedback/items?${q}`)).body.total; expect(await find("q=eddie@one.example")).toBe(4); expect(await find("q=Mia")).toBe(2); expect(await find(`company=${tenantId}`)).toBe(6); expect(await find("workspace=ops")).toBe(4); expect(await find("category=bug&priority=CRITICAL&module=Vendors")).toBe(1); expect(await find("critical=1")).toBe(1); expect(await find("stage=closed")).toBe(1); expect(await find("to=2020-01-01")).toBe(0); expect(await find("assignee=none")).toBe(5); expect((await owner.get("/console/feedback/items?sort=priority")).body.rows[0].id).toBe(id.bug);
    expect((await owner.get("/console/feedback/items?from=yesterday")).status).toBe(400);
  });
  it("downloads Excel and PDF", async () => {
    for (const p of ["export", "insights/export"]) for (const [f, start] of [["xlsx", "PK"], ["pdf", "%PDF"]]) { const r = await owner.get(`/console/feedback/${p}?format=${f}`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on("data", (d: Buffer) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); }); expect(r.status).toBe(200); expect((r.body as Buffer).subarray(0, start.length).toString()).toBe(start); }
  });
  it("groups similar submissions without touching them", async () => {
    const a = await send(eddie, { category: "feature", title: "Dark theme for quotation PDF" }), b = await send(other, { category: "feature", title: "Quotation PDF with dark theme" }); const g = (await owner.get("/console/feedback/insights")).body.requests[0]; expect(g).toMatchObject({ count: 2, companies: 2, suggested: true }); expect((await owner.get(`/console/feedback/items/${a.id}/similar`)).body[0].id).toBe(b.id); expect(await prisma.feedback.count({ where: { id: { in: [a.id, b.id] }, status: "SUBMITTED", topicId: null } })).toBe(2);
  });
});

describe("what the Console decides", () => {
  it("changes categories, fields and texts for everybody at once, and refuses what would break", async () => {
    expect((await save((x) => { x.categories.find((c) => c.key === "general")!.active = false; x.fields.push({ key: "budget", label: "Budget", help: "", type: "number", options: [], required: true, active: true, categories: ["other"] }); x.texts.headline = "Tell us"; x.events.reply.text = "News about {reference}"; })).status).toBe(200); const s = (await eddie.get("/feedback/setup")).body; expect(s.texts.headline).toBe("Tell us"); expect(s.categories).toHaveLength(8);
    expect((await eddie.post("/feedback").send(body())).status).toBe(400); expect((await eddie.post("/feedback").send(body({ category: "other" }))).body.fields[0].path).toBe("answers.budget"); await send(eddie, { category: "other", answers: { budget: "5" } });
    expect((await save((x) => { x.categories = x.categories.filter((c) => c.key !== "bug"); x.quick = []; })).body.message).toContain("still used"); expect((await owner.put("/console/feedback/settings").send({ version: 0, config: DEFAULT_FEEDBACK })).status).toBe(409); for (const a of [sup, eddie]) expect((await a.put("/console/feedback/settings").send({})).status).toBe(403);
    await owner.post(`/console/feedback/items/${id.bug}/messages`).send({ text: "We look into it" }); expect((await notes("eddie", "feedback.note"))[0].params).toEqual({ text: expect.stringMatching(/^News about FB-/) });
  });
  it("keeps anonymous feedback anonymous, everywhere", async () => {
    await save((x) => { x.anonymous = true; }); const mails = MEMORY_OUTBOX.length; const f = await send(mia, { category: "ui", title: "Small letters", anonymous: true, context: { browser: "Safari" } }); await notes("mia", "feedback.submitted"); const r = await owner.get(`/console/feedback/items/${f.id}`); for (const s of ["Mia", "mia@", "Sales", id.mia]) expect(r.text).not.toContain(s); expect(r.body).toMatchObject({ anonymous: true, author: null, workspace: null, context: {} });
    expect((await owner.get("/console/feedback/items?q=Mia")).body.total).toBe(2); expect(MEMORY_OUTBOX.slice(mails).some((m) => m.to.startsWith("mia"))).toBe(false); expect(await prisma.auditLog.count({ where: { entityId: f.id, actorId: id.mia } })).toBe(0); expect(await prisma.auditLog.count({ where: { entityId: f.id, tenantId } })).toBe(0);
    await owner.post(`/console/feedback/items/${f.id}/messages`).send({ text: "Which page?", ask: true }); expect((await mia.get(`/feedback/${f.id}`)).body.may.waiting).toBe(true); await mia.post(`/feedback/${f.id}/reply`).send({ text: "All" }); expect((await owner.get(`/console/feedback/items/${f.id}`)).text).not.toContain("Mia");
  });
  it("gives a company its own desk, within its own limits", async () => {
    expect((await owner.patch(`/console/clients/${tenantId}`).send({ features: ["dashboard", "users", "notifications", "feedback_manage"] })).status, "client").toBeLessThan(300); if ((await sup.get("/feedback-desk/items")).status !== 200) await prisma.plan.update({ where: { id: planId }, data: { features: ["dashboard", "users", "notifications", "feedback_manage"] } });
    const all = (await sup.get("/feedback-desk/items?size=50")).body; expect(all.total).toBeGreaterThan(5); expect(new Set(all.rows.map((r: { company: { id: string } }) => r.company.id))).toEqual(new Set([tenantId])); expect((await sup.get(`/feedback-desk/items/${id.q}`)).text).not.toMatch(/SECRET|Console Owner/); expect((await eddie.get("/feedback-desk/items")).status).toBe(403); expect((await other.get(`/feedback-desk/items/${id.q}`)).status).not.toBe(200); expect((await eddie.get("/feedback/setup")).body.companyReads).toBe(true);
    // An Admin sees the teams they look after, never anonymous ones: the team would give a hint
    const own = await send(sup, { category: "other", answers: { budget: 1 } }); expect((await sup.get(`/feedback-desk/items/${own.id}`)).status).toBe(404); expect((await sup.get(`/feedback/${own.id}`)).status).toBe(200);
    expect((await sup.post(`/feedback-desk/items/${id.bug}/notes`).send({ text: "COMPANY-NOTE" })).status).toBe(201); expect((await eddie.get(`/feedback/${id.bug}`)).text).not.toContain("COMPANY-NOTE"); expect((await see(id.bug)).entries.some((e: { text: string }) => e.text === "COMPANY-NOTE")).toBe(true); expect((await sup.delete(`/console/feedback/items/${id.bug}`).send({})).status).toBe(403);
    await save((x) => { x.dashboard.company = false; }); expect((await sup.get("/feedback-desk/overview")).status).toBe(403); expect((await sup.get("/feedback-desk/items")).status).toBe(200);
  });
  it("switches the Feedback Centre off on the server, and keeps the records", async () => {
    expect((await owner.patch("/console/features/feedback").send({ enabled: false })).status).toBe(200); for (const a of [eddie, sup]) { expect((await a.get("/feedback")).status).toBe(403); expect((await a.post("/feedback").send(body())).status).toBe(403); } expect((await sup.get("/feedback-desk/items")).status).toBe(403); expect((await owner.get("/console/feedback/items")).body.total).toBeGreaterThan(5); await owner.patch("/console/features/feedback").send({ enabled: true }); expect((await eddie.get("/feedback")).status).toBe(200);
    await owner.patch("/console/features/feedback_files").send({ enabled: false }); expect((await eddie.post("/feedback/files").send({ name: "a.png", mime: "", dataBase64: PNG })).status).toBe(403); expect((await eddie.get("/feedback/setup")).body.files).toBeNull(); await owner.patch("/console/features/feedback_files").send({ enabled: true });
  });
  it("archives, deletes and keeps to the time it promised", async () => {
    expect((await owner.post(`/console/feedback/items/${id.bug}/archive`)).status).toBe(409); await owner.post(`/console/feedback/items/${id.q}/archive`); expect((await owner.get("/console/feedback/items?archived=1")).body.total).toBe(1); expect((await eddie.get(`/feedback/${id.q}`)).status).toBe(200); const ref = (await see(id.q)).ref; expect((await owner.delete(`/console/feedback/items/${id.q}`).send({ ref: "x", reason: "Asked for it" })).status).toBe(400); expect((await owner.delete(`/console/feedback/items/${id.q}`).send({ ref, reason: "Asked for it" })).status).toBe(200); expect(await prisma.feedback.count({ where: { id: id.q } })).toBe(0);
    const old = new Date(Date.now() - 200 * 86400_000), jobs = app.get(FeedbackJobs); await prisma.feedback.updateMany({ data: { updatedAt: old } }); const before = await prisma.feedback.count(); expect(await jobs.run()).toMatchObject({ submissions: 0, files: 0 }); await save((x) => { x.retention.months = 6; }); await jobs.run(); expect(await prisma.feedback.count()).toBe(before - 1); expect(await prisma.feedback.count({ where: { status: "WITHDRAWN" } })).toBe(0);
    await prisma.attachment.create({ data: { ownerId: id.eddie, tenantId, scope: "feedback", name: "x.png", mime: "image/png", size: 1, data: Buffer.from("x"), createdAt: old } }); expect((await jobs.run()).unused).toBe(1);
  });
});
