import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { NOTES_MAX, NOTE_MAX, noteDoc, type NoteNode } from "@sampbidx/core";
import { NotesJob } from "../src/notes/notes.job";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** My Notes: every signed-in person has notes, and nobody reads the notes of somebody else unless that person shared them. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication; let owner: A; let sup: A; let member: A; let mate: A; let admin: A; let far: A; let alien: A; let tenantId: string;
const who: Record<string, string> = {}; let clientId: string; let vendorId: string;
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const save = (a: A, id: string, text: string, base = 0, title = "", x: object = {}) => a.put(`/notes/${id}`).send({ title, doc: noteDoc(text), base, ...x });
const make = async (a: A, text: string, title = "", x: object = {}) => { const id = randomUUID(); const r = await save(a, id, text, 0, title, x); expect(r.status, JSON.stringify(r.body)).toBe(200); return id; };
const list = async (a: A, q = "") => (await a.get(`/notes?pageSize=100&${q}`)).body.notes as { id: string; title: string; snippet: string; mine: boolean; pinned: boolean; owner: { name: string } | null; links: { label: string }[] }[];
const ids = async (a: A, q = "") => (await list(a, q)).map((n) => n.id);

beforeAll(async () => {
  await resetDb();
  const r = await makeApp(); app = r.app;
  owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const plan = (await owner.post("/console/plans").send({ name: "Small", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: ["dashboard", "users", "clients", "vendors", "bids", "rfqs", "notifications"] })).body;
  const company = async (name: string, mail: string) => { const c = (await owner.post("/console/clients").send({ name, slug: name.toLowerCase(), planId: plan.id, admin: { name: `Rita ${name}`, email: mail } })).body; return signIn(app, c.admin.username, null); };
  sup = await company("Notes", "rita@n.example"); alien = await company("Other", "otto@o.example");
  const [t, t2] = [(await sup.post("/org/teams").send({ name: "Ops" })).body, (await sup.post("/org/teams").send({ name: "Lab" })).body];
  const person = async (key: string, name: string, role: string, workspaceId: string) => { const u = (await sup.post("/org/users").send({ name, email: `${key}@n.example`, workspaceId, role })).body; return signIn(app, u.username, null); };
  member = await person("eddie", "Eddie Exec", "MEMBER", t.id); mate = await person("mona", "Mona Mate", "MEMBER", t.id); admin = await person("adam", "Adam Admin", "ADMIN", t.id); far = await person("fara", "Fara Far", "MEMBER", t2.id);
  for (const u of await prisma.user.findMany()) who[u.email.split("@")[0]] = u.id;
  tenantId = (await prisma.user.findUniqueOrThrow({ where: { id: who.rita } })).tenantId as string;
  clientId = (await prisma.company.create({ data: { tenantId, code: "C1", type: "CLIENT", name: "Kantár Küche" } })).id; vendorId = (await prisma.company.create({ data: { tenantId, code: "V1", type: "VENDOR", name: "Field Force" } })).id;
}, 90_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("Saving", () => {
  it("is there for everybody who is signed in, whatever the plan, and for nobody else", async () => {
    for (const a of [owner, sup, member]) expect((await a.get("/notes")).body).toMatchObject({ notes: [], total: 0 });
    for (const url of ["/notes", "/notes/overview", `/notes/${randomUUID()}`]) expect((await agent(app).get(url)).status).toBe(401);
  });
  it("saves a new note once and every change after it, formatting included", async () => {
    const id = randomUUID(); const doc: NoteNode = { type: "doc", content: [{ type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Call Rita", marks: [{ type: "highlight", attrs: { color: "#fde68a" } }] }] }, { type: "taskList", content: [{ type: "taskItem", attrs: { checked: true }, content: [{ type: "paragraph", content: [{ type: "text", text: "राम, 日本 🙂" }] }] }] }] };
    for (let i = 0; i < 2; i++) expect((await member.put(`/notes/${id}`).send({ title: "", doc, base: 0 })).body).toMatchObject({ id, version: 1 });
    expect((await member.get(`/notes/${id}`)).body).toMatchObject({ doc, version: 1, mine: true, access: "OWN" });
    expect((await list(member))[0]).toMatchObject({ id, title: "Call Rita", tasksDone: 1, tasksAll: 1 });
    expect((await save(member, id, "x\0<b>y</b>", 1, " New  name ")).body).toMatchObject({ version: 2 }); expect((await member.get(`/notes/${id}`)).body).toMatchObject({ title: "New name", doc: noteDoc("x<b>y</b>") });
    // A note from before formatting, and a page that still sends plain words
    const old = randomUUID(); await prisma.quickNote.create({ data: { id: old, userId: who.eddie, tenantId, text: "one\ntwo" } }); expect((await member.get(`/notes/${old}`)).body.doc).toEqual(noteDoc("one\ntwo"));
    expect((await member.put(`/notes/${old}`).send({ text: "one\nthree", pinned: false, base: 1 })).body.version).toBe(2);
  });
  it("never overwrites a change made on another page", async () => {
    const id = await make(member, "one"); await save(member, id, "two", 1);
    const r = await save(member, id, "mine", 1); expect(r.status).toBe(409); expect(r.body).toMatchObject({ code: "NOTE_CHANGED", note: { doc: noteDoc("two"), version: 2 } });
    expect((await Promise.all([save(member, id, "A", 2), save(member, id, "B", 2)])).map((x) => x.status).sort()).toEqual([200, 409]);
    const fresh = randomUUID(); expect((await Promise.all([save(member, fresh, "same"), save(member, fresh, "same")])).map((x) => x.status)).toEqual([200, 200]);
    // Deleted elsewhere while somebody still writes in it: the note comes back
    await member.delete(`/notes/${id}`); expect((await save(member, id, "still writing", 3)).body.version).toBe(4); expect(await ids(member)).toContain(id);
  });
  it("refuses what is not a note, and more notes than there is room for", async () => {
    for (const bad of [{ doc: { type: "x" } }, { doc: undefined }, { base: -1 }, { title: "x".repeat(201) }, { doc: noteDoc("x".repeat(NOTE_MAX + 1)) }]) expect((await member.put(`/notes/${randomUUID()}`).send({ title: "", doc: noteDoc("x"), base: 0, ...bad })).status).toBe(400);
    expect((await save(member, "1", "x")).status).toBe(400);
    const evil = await make(member, "", "", { doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "a", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }] }, { type: "image", attrs: { src: "https://spy.example/x.png" } }] } }); expect((await member.get(`/notes/${evil}`)).body.doc).toEqual({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "a" }] }] });
    await prisma.quickNote.createMany({ data: Array.from({ length: NOTES_MAX }, () => ({ id: randomUUID(), userId: who.fara, tenantId, text: "n" })) });
    const r = await save(far, randomUUID(), "one more"); expect(r.status).toBe(400); expect(r.body.code).toBe("NOTES_FULL"); await prisma.quickNote.deleteMany({ where: { userId: who.fara } });
  });
  it("keeps earlier versions and brings one back", async () => {
    const id = await make(member, "first"); await save(member, id, "second", 1); await save(member, id, "third", 2);
    // The same writer within a few minutes: one version, the oldest state
    const v = (await member.get(`/notes/${id}/versions`)).body; expect(v.map((x: { title: string }) => x.title)).toEqual(["first"]); expect(v[0].by).toBe("Eddie Exec");
    expect((await member.get(`/notes/${id}/versions/${v[0].id}`)).body.doc).toEqual(noteDoc("first"));
    expect((await member.post(`/notes/${id}/versions/${v[0].id}/restore`).send({})).body).toMatchObject({ version: 4, doc: noteDoc("first") }); expect((await member.get(`/notes/${id}/versions`)).body.map((x: { title: string }) => x.title)).toEqual(["third", "first"]);
    expect((await member.get(`/notes/${id}/activity`)).body.map((x: { type: string }) => x.type)).toEqual(["version_restored", "created"]);
    expect((await sup.get(`/notes/${id}/versions/${v[0].id}`)).status).toBe(404);
  });
});

describe("Organising and finding", () => {
  it("folders, categories, tags, marks, colours, archive and recycle bin", async () => {
    const f = (await mate.post("/notes/folders").send({ name: " Clients ", icon: "briefcase", color: "blue" })).body, g = (await mate.post("/notes/folders").send({ name: "Lab" })).body; expect(f.name).toBe("Clients");
    const a = await make(mate, "Budget für Berlin", "", { start: { folderId: f.id, category: "meeting", color: "green" } }), b = await make(mate, "Second"), c = await make(mate, "Third");
    expect((await mate.patch(`/notes/${b}`).send({ pinned: true, priority: 4, tags: ["#UK", "uk", "Rates"], reviewAt: "2030-01-01T09:00:00Z" })).body).toMatchObject({ pinned: true, priority: 4, tags: ["UK", "Rates"] });
    expect((await mate.post("/notes/bulk").send({ ids: [a, c], patch: { starred: true, addTags: ["berlin"] } })).body).toEqual({ changed: 2 });
    expect(await ids(mate)).toEqual([b, c, a]); expect(await ids(mate, "view=starred")).toEqual([c, a]); expect(await ids(mate, `folder=${f.id}`)).toEqual([a]); expect(await ids(mate, "category=meeting&color=green")).toEqual([a]); expect(await ids(mate, "tag=UK")).toEqual([b]); expect(await ids(mate, "priority=4")).toEqual([b]);
    expect(await ids(mate, "sort=oldest")).toEqual([a, b, c]); expect(await ids(mate, "sort=title")).toEqual([a, b, c]); expect(await ids(mate, "q=BUDGET fur")).toEqual([a]); expect(await ids(mate, "q=rates")).toEqual([b]); expect(await ids(mate, "q=100%25")).toEqual([]);
    expect(await ids(mate, "createdFrom=2999-01-01")).toEqual([]); expect((await mate.get("/notes?pageSize=2&page=2")).body).toMatchObject({ total: 3, page: 2, notes: [{ id: a }] });
    // Own order: c between a and b, also when no room is left between the numbers
    await mate.put("/notes/order").send({ id: b, before: a }); await mate.put("/notes/order").send({ id: c, after: b, before: a }); expect(await ids(mate, "sort=custom")).toEqual([b, c, a]);
    await prisma.quickNote.updateMany({ where: { userId: who.mona }, data: { position: 5 } }); await mate.put("/notes/order").send({ id: a, after: b, before: c }); expect((await ids(mate, "sort=custom")).length).toBe(3);
    await mate.patch(`/notes/${a}`).send({ archived: true }); expect(await ids(mate)).toEqual([b, c]); expect(await ids(mate, "view=archived")).toEqual([a]);
    await mate.delete(`/notes/${c}`); expect(await ids(mate, "view=bin")).toEqual([c]);
    expect((await mate.get("/notes/overview")).body).toMatchObject({ counts: { all: 1, pinned: 1, starred: 0, archived: 1, bin: 1, shared: 0 }, folders: [{ id: f.id, notes: 0 }, { id: g.id, notes: 0 }], tags: [{ tag: "Rates", n: 1 }, { tag: "UK", n: 1 }] });
    // Only the recycle bin can be emptied
    expect((await mate.post("/notes/purge").send({ ids: [b] })).body).toEqual({ deleted: 0 }); expect((await sup.post("/notes/purge").send({ all: true })).body).toEqual({ deleted: 0 });
    await mate.patch(`/notes/${c}`).send({ deleted: false }); expect(await ids(mate)).toContain(c); await mate.delete(`/notes/${c}`); expect((await mate.post("/notes/purge").send({ all: true })).body).toEqual({ deleted: 1 }); expect((await mate.get(`/notes/${c}`)).status).toBe(404);
    // Folders of somebody else do not exist, and a deleted folder keeps its notes
    expect((await sup.patch(`/notes/${await make(sup, "x")}`).send({ folderId: f.id })).status).toBe(404); expect((await sup.put(`/notes/folders/${f.id}`).send({ name: "Mine" })).status).toBe(404); expect((await sup.delete(`/notes/folders/${f.id}`)).body).toEqual({ deleted: 0 });
    await mate.delete(`/notes/folders/${f.id}`); expect((await mate.get(`/notes/${a}`)).body.folderId).toBeNull();
  });
  it("links notes with records a person may open", async () => {
    expect((await sup.get("/notes/records?kind=client&q=kant")).body).toEqual([{ id: clientId, label: "Kantár Küche" }]); expect((await sup.get("/notes/records?kind=vendor&q=")).body.map((x: { id: string }) => x.id)).toEqual([vendorId]); expect((await alien.get("/notes/records?kind=client&q=kant")).body).toEqual([]);
    const id = await make(sup, "Prefers calls", "", { start: { links: [{ kind: "client", refId: clientId }] } }); expect((await list(sup, `link=client:${clientId}`))[0]).toMatchObject({ id, links: [{ label: "Kantár Küche" }] }); expect(await ids(sup, "q=kantar")).toEqual([id]);
    const n = (await sup.post(`/notes/${id}/links`).send({ kind: "vendor", refId: vendorId })).body; expect(n.links.map((l: { label: string }) => l.label)).toEqual(["Kantár Küche", "Field Force"]);
    expect((await sup.post(`/notes/${id}/links`).send({ kind: "client", refId: vendorId })).status).toBe(404); expect((await alien.post(`/notes/${await make(alien, "x")}/links`).send({ kind: "client", refId: clientId })).status).toBe(404);
    expect((await sup.delete(`/notes/${id}/links/${n.links[1].id}`)).body.links).toHaveLength(1);
  });
  it("duplicates a note with its files, and serves files only through the note", async () => {
    const id = await make(member, "with a picture"); const f = (await member.post(`/notes/${id}/files`).send({ name: "shot.png", mime: "image/png", dataBase64: PNG })).body; expect(f.url).toBe(`/api/notes/${id}/files/${f.id}`);
    await member.put(`/notes/${id}`).send({ title: "", doc: { type: "doc", content: [{ type: "image", attrs: { src: f.url } }] }, base: 1 });
    const r = await member.get(`/notes/${id}/files/${f.id}`); expect(r.status).toBe(200); expect(r.headers["content-disposition"]).toContain("inline");
    const html = (await member.post(`/notes/${id}/files`).send({ name: "x.html", mime: "text/html", dataBase64: "PGI+" })).body; expect((await member.get(`/notes/${id}/files/${html.id}?inline=1`)).headers["content-disposition"]).toContain("attachment");
    expect((await member.post(`/notes/${id}/files`).send({ name: "x.exe", mime: "", dataBase64: "PGI+" })).status).toBe(400);
    for (const a of [sup, mate, owner]) { expect((await a.get(`/notes/${id}/files/${f.id}`)).status).toBe(404); expect((await a.get(`/files/${f.id}`)).status).toBe(404); }
    const copy = (await member.post(`/notes/${id}/duplicate`).send({})).body.id; const c = (await member.get(`/notes/${copy}`)).body; expect(c.files).toHaveLength(2); expect(c.doc.content[0].attrs.src).toContain(copy); expect(c.doc.content[0].attrs.src).not.toContain(f.id);
    await member.delete(`/notes/${id}`); await member.post("/notes/purge").send({ ids: [id] }); expect(await prisma.attachment.count({ where: { id: f.id } })).toBe(0); expect((await member.get(c.doc.content[0].attrs.src.slice(4))).status).toBe(200);
  });
});

describe("Privacy and sharing", () => {
  it("is private: no role and no other organisation reads, changes or finds a note", async () => {
    const id = await make(member, "privatewords"); await member.post(`/notes/${id}/reminders`).send({ at: new Date(Date.now() + 9e6), timeZone: "UTC" });
    for (const a of [owner, sup, admin, mate, alien]) {
      expect(await ids(a, "q=privatewords")).toEqual([]);
      const tries = [await save(a, id, "changed", 1), await a.get(`/notes/${id}`), await a.patch(`/notes/${id}`).send({ pinned: true }), await a.delete(`/notes/${id}`), await a.post(`/notes/${id}/duplicate`).send({}), await a.get(`/notes/${id}/versions`), await a.get(`/notes/${id}/activity`), await a.post(`/notes/${id}/reminders`).send({ at: new Date(Date.now() + 9e6), timeZone: "UTC" }), await a.post(`/notes/${id}/files`).send({ name: "a.txt", mime: "text/plain", dataBase64: "YQ==" }), await a.post("/notes/bulk").send({ ids: [id], patch: { archived: true } })];
      for (const r of tries) { expect([403, 404]).toContain(r.status); expect(JSON.stringify(r.body)).not.toContain("privatewords"); }
      if (a !== owner) expect((await a.put(`/notes/${id}/shares/${who.adam}`).send({ access: "VIEW" })).status).toBe(404); expect((await a.delete(`/notes/${id}/shares/${who.eddie}`)).status).toBe(404);
    }
    expect((await member.get(`/notes/${id}`)).body).toMatchObject({ version: 1, doc: noteDoc("privatewords") });
    expect(await prisma.auditLog.count({ where: { OR: [{ action: { contains: "note" } }, { details: { string_contains: "privatewords" } }] } })).toBe(0);
  });
  it("offers colleagues a person knows, and nobody of another organisation", async () => {
    const names = async (a: A) => (await a.get("/notes/people")).body.map((p: { name: string }) => p.name); expect(await names(member)).toEqual(["Adam Admin", "Mona Mate", "Rita Notes"]); expect(await names(sup)).toEqual(["Adam Admin", "Eddie Exec", "Fara Far", "Mona Mate"]); expect((await owner.get("/notes/people")).body.length ?? 0).toBe(0);
    const id = await make(member, "x"); for (const p of [who.fara, who.otto, who.owner, who.eddie, "nobody"]) expect((await member.put(`/notes/${id}/shares/${p}`).send({ access: "VIEW" })).status).toBe(404);
  });
  it("shares to read or to edit, with marks of each person, and takes it back", async () => {
    const id = await make(member, "plan for Monday", "Shared plan", { start: { folderId: null, links: [] } });
    expect((await member.put(`/notes/${id}/shares/${who.mona}`).send({ access: "VIEW" })).body.shares).toMatchObject([{ name: "Mona Mate", access: "VIEW" }]);
    expect(await prisma.notification.findFirst({ where: { userId: who.mona, type: "note.shared" } })).toMatchObject({ link: `/notes/${id}`, params: { from: "Eddie Exec", title: "Shared plan" } });
    expect((await list(mate, "view=shared"))[0]).toMatchObject({ id, mine: false, owner: { name: "Eddie Exec" } }); expect(await ids(sup, "view=shared")).toEqual([]); expect(await ids(member, "view=sharing")).toEqual([id]);
    expect((await save(mate, id, "mine", 1)).status).toBe(403); for (const p of [{ deleted: true }, { archived: true }, { tags: ["x"] }, { title: "x" }]) expect((await mate.patch(`/notes/${id}`).send(p)).status).toBe(403); expect((await mate.put(`/notes/${id}/shares/${who.adam}`).send({ access: "VIEW" })).status).toBe(403);
    await mate.patch(`/notes/${id}`).send({ pinned: true }); expect((await member.get(`/notes/${id}`)).body.pinned).toBe(false); expect((await list(mate, "view=pinned")).some((n) => n.id === id)).toBe(true);
    await member.put(`/notes/${id}/shares/${who.mona}`).send({ access: "EDIT" }); expect((await save(mate, id, "plan for Tuesday", 1, "Shared plan")).body.version).toBe(2); expect((await member.get(`/notes/${id}`)).body).toMatchObject({ updatedBy: { name: "Mona Mate" }, doc: noteDoc("plan for Tuesday") });
    expect((await member.get(`/notes/${id}/versions`)).body).toHaveLength(1); expect((await member.get(`/notes/${id}/activity`)).body.map((x: { type: string }) => x.type)).toEqual(["edited", "access_changed", "shared", "created"]);
    // In the owner's recycle bin it is gone for everybody else
    await member.delete(`/notes/${id}`); expect((await mate.get(`/notes/${id}`)).status).toBe(404); expect((await save(mate, id, "x", 2)).status).toBe(404); await member.patch(`/notes/${id}`).send({ deleted: false }); expect((await mate.get(`/notes/${id}`)).status).toBe(200);
    // A person who does not have the right to shared notes, and an organisation without it
    const none = await sup.put(`/org/users/${who.mona}/access`).send({ access: { notes_share: { level: "none" } } }); if (none.status < 300) expect((await mate.get(`/notes/${id}`)).status).toBe(404); await prisma.user.update({ where: { id: who.mona }, data: { access: {} } });
    expect((await mate.get(`/notes/${id}`)).status).toBe(200); await member.delete(`/notes/${id}/shares/${who.mona}`); expect((await mate.get(`/notes/${id}`)).status).toBe(404); expect(await ids(mate, "view=shared")).toEqual([]);
    // Somebody may leave a shared note
    await member.put(`/notes/${id}/shares/${who.mona}`).send({ access: "VIEW" }); expect((await mate.delete(`/notes/${id}/shares/${who.mona}`)).body).toEqual({ removed: 1 }); expect((await member.get(`/notes/${id}`)).body.shares).toEqual([]);
  });
  it("shows linked records of a shared note only to readers who may open them", async () => {
    const id = await make(sup, "about the client", "", { start: { links: [{ kind: "client", refId: clientId }] } }); await sup.put(`/notes/${id}/shares/${who.eddie}`).send({ access: "VIEW" });
    const may = (await member.get("/companies?kind=clients")).status === 200; expect((await member.get(`/notes/${id}`)).body.links).toHaveLength(may ? 1 : 0);
    await prisma.quickNote.update({ where: { id }, data: { tenantId: "elsewhere" } }); expect((await member.get(`/notes/${id}`)).status).toBe(404); expect(await ids(member, "view=shared")).toEqual([]);
  });
});

describe("Reminders", () => {
  it("reach the person once through the notifications and repeat when asked", async () => {
    const id = await make(mate, "Send the proposal"); const job = app.get(NotesJob); const at = new Date(Math.ceil(Date.now() / 60_000) * 60_000 + 3600_000); const count = () => prisma.notification.count({ where: { userId: who.mona, link: `/notes/${id}` } });
    for (const bad of [{ at: "2020-01-01" }, { at, timeZone: "Moon/Base" }, { at, repeat: "hourly" }]) expect((await mate.post(`/notes/${id}/reminders`).send({ timeZone: "UTC", ...bad })).status).toBe(400);
    const n = (await mate.post(`/notes/${id}/reminders`).send({ at, timeZone: "Asia/Kolkata", repeat: "daily", kind: "follow_up" })).body; await mate.post(`/notes/${id}/reminders`).send({ at, timeZone: "UTC" }); expect((await mate.get("/notes/reminders")).body.next).toHaveLength(2); expect((await sup.get("/notes/reminders")).body.next).toHaveLength(0);
    await job.tick(); expect(await count()).toBe(0);
    const later = new Date(+at + 1000); await Promise.all([job.tick(later), job.tick(later)]); expect(await count()).toBe(2); expect(await prisma.notification.findFirst({ where: { userId: who.mona, type: "note.follow_up" } })).toMatchObject({ category: "notes", params: { title: "Send the proposal" } });
    const r = (await mate.get("/notes/reminders")).body; expect(r.next).toHaveLength(1); expect(new Date(r.next[0].nextAt)).toEqual(new Date(+at + 86400_000)); expect(r.past).toHaveLength(1); expect((await list(mate, `reminderFrom=${new Date().toISOString()}`)).map((x) => x.id)).toEqual([id]);
    expect((await sup.delete(`/notes/reminders/${n.reminders[0].id}`)).status).toBe(404); await mate.put(`/notes/reminders/${r.next[0].id}`).send({ at: new Date(+at + 7200_000), timeZone: "UTC", repeat: "none" }); await mate.delete(`/notes/${id}`); await job.tick(new Date(+at + 9e6)); expect(await count()).toBe(2);
    await mate.patch(`/notes/${id}`).send({ deleted: false }); await sup.post("/org/x").send({}); await prisma.user.update({ where: { id: who.mona }, data: { preferences: { notifications: { muted: ["notes"] } } } }); await job.tick(new Date(+at + 9e6)); expect(await count()).toBe(2); await prisma.user.update({ where: { id: who.mona }, data: { preferences: {} } });
    await mate.patch(`/notes/${id}`).send({ reviewAt: new Date(+at + 1e7), reviewKind: "EXPIRY" }); await job.tick(new Date(+at + 2e7)); await job.tick(new Date(+at + 2e7)); expect(await prisma.notification.count({ where: { userId: who.mona, type: "note.expired" } })).toBe(1);
  });
  it("stops with the feature: the Console closes files and sharing on their own", async () => {
    const id = await make(sup, "keep"); await owner.post("/console/control/apply").send({}); const f = (await sup.post(`/notes/${id}/files`).send({ name: "a.txt", mime: "text/plain", dataBase64: "YQ==" })).body; await sup.put(`/notes/${id}/shares/${who.adam}`).send({ access: "VIEW" });
    await prisma.tenant.update({ where: { id: tenantId }, data: { removedFeatures: ["notes_share", "notes_files"] } });
    expect((await sup.get(`/notes/${id}/files/${f.id}`)).status).toBe(403); expect((await admin.get(`/notes/${id}`)).status).toBe(404); expect((await sup.get("/notes/people")).status).toBe(403); expect((await sup.get(`/notes/${id}`)).status).toBe(200); expect((await sup.delete(`/notes/${id}/shares/${who.adam}`)).body).toEqual({ removed: 1 });
    await prisma.tenant.update({ where: { id: tenantId }, data: { removedFeatures: [] } }); expect((await sup.get(`/notes/${id}/files/${f.id}`)).status).toBe(200);
  });
});
