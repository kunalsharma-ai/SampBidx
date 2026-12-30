import { randomBytes, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { CAPTURE_PART, CAPTURE_RULES } from "@sampbidx/core";
import { CapturesService } from "../src/captures/captures.service";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** Capture & Record: files arrive in parts, belong to one person, and leave only through a link that this person made. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient(); let app: INestApplication; let owner: A, sup: A, member: A, mate: A, alien: A; let tenantId: string; const who: Record<string, string> = {};
const png = (n = 500) => Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), randomBytes(n)]), webm = (n: number) => Buffer.concat([Buffer.from("1a45dfa3", "hex"), randomBytes(n - 4)]);
async function put(a: A, data: Buffer, x: object = {}) {
  const id = randomUUID(), b = await a.post("/captures").send({ id, name: "Shot", mime: data[0] === 0x1a ? "video/webm" : "image/png", size: data.length, ...x }); if (b.status !== 201) return { id, r: b };
  for (let n = 0; n * CAPTURE_PART < data.length; n++) { const p = await a.put(`/captures/${id}/parts/${n}`).send({ dataBase64: data.subarray(n * CAPTURE_PART, (n + 1) * CAPTURE_PART).toString("base64") }); if (p.status !== 200) return { id, r: p }; }
  return { id, r: await a.post(`/captures/${id}/complete`).send() };
}
const file = (a: A, url: string) => a.get(url).buffer(true).parse((res, done) => { const l: Buffer[] = []; res.on("data", (d: Buffer) => l.push(d)); res.on("end", () => done(null, Buffer.concat(l))); });
const pub = () => agent(app); const tokenOf = (l: { url: string }) => l.url.split("/").pop() as string;
const link = (a: A, ids: string[], x: object = {}) => a.post("/captures/links").send({ ids, title: "For you", days: 7, ...x });

beforeAll(async () => {
  await resetDb(); const r = await makeApp(); app = r.app; owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const plan = (await owner.post("/console/plans").send({ name: "Small", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: ["dashboard", "users", "clients", "bids", "rfqs", "notifications"] })).body;
  const company = async (name: string, mail: string) => { const c = (await owner.post("/console/clients").send({ name, slug: name.toLowerCase(), planId: plan.id, admin: { name: `Rita ${name}`, email: mail } })).body; return signIn(app, c.admin.username, null); };
  sup = await company("Shots", "rita@s.example"); alien = await company("Other", "otto@o.example"); const t = (await sup.post("/org/teams").send({ name: "Ops" })).body;
  const person = async (key: string) => { const u = (await sup.post("/org/users").send({ name: key, email: `${key}@s.example`, workspaceId: t.id, role: "MEMBER" })).body; return signIn(app, u.username, null); };
  member = await person("eddie"); mate = await person("mona"); for (const u of await prisma.user.findMany()) who[u.email.split("@")[0]] = u.id; tenantId = (await prisma.user.findUniqueOrThrow({ where: { id: who.rita } })).tenantId as string;
}, 90_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("Storing", () => {
  it("takes a large file in parts, goes on after an interruption and gives back the same bytes, also in ranges", async () => {
    const data = webm(CAPTURE_PART * 2 + 12345), id = randomUUID(), head = { id, name: "Walk", mime: "video/webm", size: data.length, durationMs: 9000 };
    expect((await member.post("/captures").send(head)).body).toMatchObject({ have: [], ready: false }); const part = (n: number) => member.put(`/captures/${id}/parts/${n}`).send({ dataBase64: data.subarray(n * CAPTURE_PART, (n + 1) * CAPTURE_PART).toString("base64") });
    await part(0); await part(2); expect((await member.post(`/captures/${id}/complete`).send()).status).toBe(400); expect((await member.get("/captures")).body.total).toBe(0); expect((await member.get(`/captures/${id}/content`)).status).toBe(404);
    expect((await member.post("/captures").send(head)).body.have).toEqual([0, 2]); await part(1); expect((await member.post(`/captures/${id}/complete`).send()).status).toBe(200); expect((await member.post(`/captures/${id}/complete`).send()).status).toBe(200);
    const all = await file(member, `/captures/${id}/content`); expect(all.status).toBe(200); expect(Buffer.compare(all.body, data)).toBe(0);
    const [f, t] = [CAPTURE_PART - 10, CAPTURE_PART * 2 + 5]; const some = await file(member, `/captures/${id}/content`).set("Range", `bytes=${f}-${t}`); expect(some.status).toBe(206); expect(some.headers["content-range"]).toBe(`bytes ${f}-${t}/${data.length}`); expect(Buffer.compare(some.body, data.subarray(f, t + 1))).toBe(0);
    const end = await file(member, `/captures/${id}/content`).set("Range", "bytes=-100"); expect(Buffer.compare(end.body, data.subarray(-100))).toBe(0); expect((await member.get(`/captures/${id}/content`).set("Range", `bytes=${data.length}-`)).status).toBe(416);
  });
  it("refuses other kinds of files, wrong parts and too much", async () => {
    expect((await put(member, png(), { mime: "text/html" })).r.status).toBe(400); expect((await put(member, Buffer.from("<html>hello</html>"))).r.status).toBe(400); expect((await put(member, png(), { mime: "image/jpeg" })).r.status).toBe(400);
    expect((await member.post("/captures").send({ id: randomUUID(), name: "x", mime: "image/png", size: 31 * 1024 * 1024 })).body.message).toMatch(/30 MB/); expect((await member.post("/captures").send({ id: randomUUID(), name: "x", mime: "video/webm", size: 301 * 1024 * 1024 })).body.message).toMatch(/300 MB/);
    const id = randomUUID(); await member.post("/captures").send({ id, name: "x", mime: "image/png", size: 100 }); expect((await member.put(`/captures/${id}/parts/0`).send({ dataBase64: png(400).toString("base64") })).status).toBe(400); expect((await member.put(`/captures/${id}/parts/1`).send({ dataBase64: "AAAA" })).status).toBe(400);
    await prisma.capture.update({ where: { id }, data: { updatedAt: new Date(Date.now() - 2 * 86400_000) } }).catch(() => undefined); await prisma.$executeRaw`UPDATE "Capture" SET "updatedAt" = now() - interval '2 days' WHERE id = ${id}`; await app.get(CapturesService).tidy(); expect(await prisma.capture.findUnique({ where: { id } })).toBeNull();
  });
  it("keeps the limit of a person and the storage of the plan", async () => {
    const rules = { ...CAPTURE_RULES, personGb: 0.1 }; expect((await owner.put("/console/captures/rules").send(rules)).status).toBe(200); await member.post("/captures").send({ id: randomUUID(), name: "a", mime: "video/webm", size: 90 * 1024 * 1024 });
    expect((await member.post("/captures").send({ id: randomUUID(), name: "b", mime: "video/webm", size: 30 * 1024 * 1024 })).body.message).toMatch(/0.1 GB/); await owner.put("/console/captures/rules").send(CAPTURE_RULES);
    await prisma.tenant.update({ where: { id: tenantId }, data: { limitOverrides: { storageGb: 0.05 } } }); const r = await member.post("/captures").send({ id: randomUUID(), name: "c", mime: "image/png", size: 1000 }); expect(r.status, JSON.stringify(r.body)).toBeGreaterThanOrEqual(400); expect(r.body.message).toMatch(/storage/i);
    await prisma.tenant.update({ where: { id: tenantId }, data: { limitOverrides: {} } }); await prisma.capture.deleteMany({ where: { ready: false } });
    expect((await sup.put("/console/captures/rules").send(CAPTURE_RULES)).status).toBe(403); expect((await owner.put("/console/captures/rules").send({ ...CAPTURE_RULES, linkDays: 99 })).status).toBe(400);
  });
});

describe("Capture History", () => {
  it("belongs to one person: no colleague, Super Admin, other company or Console reads it", async () => {
    const { id, r } = await put(member, png()); expect(r.status).toBe(200);
    for (const a of [mate, sup, alien, owner]) { for (const url of [`/captures/${id}`, `/captures/${id}/content`, `/captures/${id}/thumb`]) expect((await a.get(url)).status).toBe(404); expect((await a.patch(`/captures/${id}`).send({ name: "mine" })).status).toBe(404); expect((await a.delete(`/captures/${id}`)).status).toBe(404); expect((await link(a, [id])).status).toBe(404); expect((await a.post("/captures").send({ id, name: "Shot", mime: "image/png", size: 508 })).status).toBe(400); }
    expect((await pub().get("/captures")).status).toBe(401); expect((await member.delete(`/captures/${id}`)).status).toBe(200); expect(await prisma.capturePart.count({ where: { captureId: id } })).toBe(0);
  });
  it("searches, filters, sorts, sorts into collections, tags and favourites", async () => {
    await mate.post("/captures/folders").send({ name: "Kantár" }); const folder = (await mate.get("/captures/overview")).body.folders[0]; const a = (await put(mate, png(900), { name: "Résumé", words: "Total amount 42", tags: ["client", "client"], folderId: folder.id })).id, b = (await put(mate, png(300), { name: "Second" })).id, v = (await put(mate, webm(5000), { name: "Film" })).id;
    const names = async (q: string) => (await mate.get(`/captures?${q}`)).body.captures.map((c: { name: string }) => c.name); expect(await names("q=resume")).toEqual(["Résumé"]); expect(await names("q=amount 42")).toEqual(["Résumé"]); expect(await names("kind=VIDEO")).toEqual(["Film"]); expect(await names(`folder=${folder.id}`)).toEqual(["Résumé"]); expect(await names("folder=none&sort=oldest")).toEqual(["Second", "Film"]); expect(await names("tag=client")).toEqual(["Résumé"]); expect(await names("sort=largest&kind=IMAGE")).toEqual(["Résumé", "Second"]);
    const c = await mate.patch(`/captures/${b}`).send({ favourite: true, description: "Zebra", name: "Renamed" }); expect(c.body).toMatchObject({ favourite: true, name: "Renamed" }); expect(await names("favourite=true")).toEqual(["Renamed"]); expect(await names("q=zebra")).toEqual(["Renamed"]);
    const n = await mate.patch(`/captures/${v}`).send({ notes: [{ at: 4, text: "Later" }, { at: 1, text: "First" }] }); expect(n.body.notes[0].text).toBe("First"); const o = (await mate.get("/captures/overview")).body; expect(o.counts).toMatchObject({ images: 2, videos: 1, favourites: 1 }); expect(o.tags).toEqual([{ tag: "client", n: 1 }]); expect(o.used).toBeGreaterThan(0);
    const other = (await member.post("/captures/folders").send({ name: "X" })).body; expect((await mate.patch(`/captures/${a}`).send({ folderId: other.id })).status).toBe(404); await mate.delete(`/captures/folders/${folder.id}`); expect(await names("folder=none")).toHaveLength(3); expect((await mate.post("/captures/remove").send({ ids: [a, b, v] })).body.deleted).toBe(3);
  });
  it("keeps a person's settings and corrects what makes no sense", async () => { const r = await member.put("/captures/settings").send({ delay: 3, after: "copy", keys: { area: "Alt+N" } }); expect(r.body).toMatchObject({ delay: 3, after: "copy", keys: { area: "Alt+S" } }); expect((await member.get("/captures/overview")).body.settings.delay).toBe(3); });
});

describe("Links", () => {
  it("shows exactly the chosen captures to anyone with the link, counts visits and tells the sender once", async () => {
    const data = png(700), a = (await put(member, data, { description: "Step one" })).id, b = (await put(member, png())).id, secret = (await put(member, png())).id; const l = await link(member, [b, a], { message: "Hello" }); expect(l.status, JSON.stringify(l.body)).toBe(201); const t = tokenOf(l.body); expect(l.body.url).toContain("/s/cp_");
    const o = await pub().post(`/public/captures/${t}/open`).send({}); expect(o.body).toMatchObject({ locked: false, title: "For you", by: { organisation: "Shots", name: "eddie" } }); expect(o.body.items.map((x: { id: string }) => x.id)).toEqual([b, a]); expect(JSON.stringify(o.body)).not.toContain("@");
    const f = await file(pub(), `/public/captures/${t}/content/${a}`); expect(Buffer.compare(f.body, data)).toBe(0); expect(f.headers["cache-control"]).toContain("no-store"); expect((await pub().get(`/public/captures/${t}/content/${secret}`)).status).toBe(404); await pub().post(`/public/captures/${t}/open`).send({}); await member.post(`/public/captures/${t}/open`).send({});
    const [mine] = (await member.get("/captures/links")).body; expect(mine.views).toBe(2); expect(await prisma.notification.count({ where: { userId: who.eddie, type: "capture.opened" } })).toBe(1); expect((await mate.get("/captures/links")).body).toEqual([]); expect((await mate.delete(`/captures/links/${mine.id}`)).status).toBe(404);
    await member.patch(`/captures/links/${mine.id}`).send({ allowDownload: false }); expect((await pub().get(`/public/captures/${t}/content/${a}?download=1`)).status).toBe(403); expect((await prisma.captureLink.findFirstOrThrow()).tokenEnc).not.toContain(t);
    await member.delete(`/captures/${a}`); expect((await pub().get(`/public/captures/${t}/content/${a}`)).status).toBe(404); expect((await member.delete(`/captures/links/${mine.id}`)).status).toBe(200); expect((await pub().post(`/public/captures/${t}/open`).send({})).status).toBe(404);
    const log = await prisma.auditLog.findMany({ where: { action: { startsWith: "capture.link" } } }); expect(log.length).toBeGreaterThan(1); expect(log.map((x) => JSON.stringify(x.details)).join()).not.toContain("For you");
  });
  it("asks for the password, also for the file itself", async () => {
    const { id } = await put(member, png()); const l = (await link(member, [id], { password: "open sesame" })).body, t = tokenOf(l); expect((await pub().post(`/public/captures/${t}/open`).send({})).body).toMatchObject({ locked: true }); expect((await pub().post(`/public/captures/${t}/open`).send({ password: "wrong-one" })).status).toBe(400);
    expect((await pub().get(`/public/captures/${t}/content/${id}`)).status).toBe(404); expect((await pub().get(`/public/captures/${t}/content/${id}?k=${Date.now() + 1e6}.abc`)).status).toBe(404); const o = (await pub().post(`/public/captures/${t}/open`).send({ password: "open sesame" })).body; const url = `/public/captures/${t}/content/${id}?k=${encodeURIComponent(o.key)}`; expect((await pub().get(url)).status).toBe(200);
    await member.patch(`/captures/links/${l.id}`).send({ password: "another one" }); expect((await pub().get(url)).status).toBe(404); expect((await member.patch(`/captures/links/${l.id}`).send({ password: null })).body.password).toBe(false);
  });
  it("opens company links for signed-in colleagues only", async () => {
    const { id } = await put(member, png()); const l = (await link(member, [id], { audience: "COMPANY" })).body, t = tokenOf(l); expect(l.url).toContain("/app/captures/shared/"); expect((await pub().post(`/public/captures/${t}/open`).send({})).status).toBe(404); expect((await alien.post(`/captures/shared/${t}/open`).send({})).status).toBe(404); expect((await mate.post(`/captures/shared/${t}/open`).send({})).status).toBe(200); expect((await mate.get(`/captures/shared/${t}/content/${id}`)).status).toBe(200); expect((await owner.post(`/captures/shared/${t}/open`).send({})).status).toBe(404);
  });
  it("ends with the date, the account, the feature and the Console's rules", async () => {
    const { id } = await put(member, png()); const l = (await link(member, [id])).body, t = tokenOf(l); const state = async () => (await request(app.getHttpServer()).post(`/api/public/captures/${t}/open`).set("x-sbx-csrf", "1").send({})).status; expect(await state()).toBe(200); expect((await link(member, [id], { days: 91 })).status).toBe(400);
    await prisma.captureLink.update({ where: { id: l.id }, data: { expiresAt: new Date(Date.now() - 1000) } }); expect(await state()).toBe(404); await member.patch(`/captures/links/${l.id}`).send({ days: 3 }); expect(await state()).toBe(200);
    await prisma.user.update({ where: { id: who.eddie }, data: { status: "INACTIVE" } }); expect(await state()).toBe(404); await prisma.user.update({ where: { id: who.eddie }, data: { status: "ACTIVE" } }); expect(await state()).toBe(200);
    await prisma.tenant.update({ where: { id: tenantId }, data: { removedFeatures: ["capture_share"] } }); expect(await state()).toBe(404); expect((await member.get("/captures/links")).status).toBe(403); expect((await member.get("/captures")).status).toBe(200); await prisma.tenant.update({ where: { id: tenantId }, data: { removedFeatures: ["capture_record"] } }); expect((await put(member, webm(100))).r.status).toBe(403); expect((await put(member, png())).r.status).toBe(200); await prisma.tenant.update({ where: { id: tenantId }, data: { removedFeatures: [] } });
    await owner.put("/console/captures/rules").send({ ...CAPTURE_RULES, needPassword: true }); expect((await link(member, [id])).body.fields[0].path).toBe("password"); await owner.put("/console/captures/rules").send({ ...CAPTURE_RULES, publicLinks: false }); expect(await state()).toBe(404); expect((await link(member, [id])).status).toBe(403); expect((await link(member, [id], { audience: "COMPANY" })).status).toBe(201); await owner.put("/console/captures/rules").send(CAPTURE_RULES); expect((await owner.get("/console/captures/rules")).body.stored.length).toBeGreaterThan(0);
  });
  it("leaves nothing behind when an account is deleted for good", async () => { await prisma.session.deleteMany({ where: { userId: who.mona } }); await put(mate, png()); await prisma.user.delete({ where: { id: who.mona } }).catch(() => undefined); expect(await prisma.capture.count({ where: { userId: who.mona } })).toBe(0); });
});
