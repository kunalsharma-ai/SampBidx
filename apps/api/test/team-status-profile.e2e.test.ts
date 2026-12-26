import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { deflateSync } from "zlib";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";
import { MEMORY_OUTBOX } from "../src/auth/mailer";
import { EventsService } from "../src/realtime/events.service";
import { PresenceService } from "../src/people/presence.service";

/** Team Status and My Profile: who is there, who may see it, and that private details stay private. */
type A = ReturnType<typeof agent>;
type Row = { id: string; name: string; status: string; mood: string | null; message: string | null; lastActiveAt: string | null; role: string; photo: string | null };
const prisma = new PrismaClient();
const PW = "N3w!Secure-Pass";
let app: INestApplication, presence: PresenceService;
let owner: A, sup: A, adm: A, mem: A, mate: A, far: A, other: A;
const ids: Record<string, string> = {}, logins: Record<string, string> = {};
let tenantId = "", otherTenant = "";

const ok = async <T,>(p: Promise<{ status: number; body: T }>, status = 200) => { const r = await p; expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body; };
const board = async (a: A) => (await ok(a.get("/team-status") as never)) as { people: Row[]; settings: object; mayChange: boolean };
const see = async (a: A, who: string) => (await board(a)).people.find((x) => x.id === ids[who]);
const status = async (who: string, by = sup) => (await see(by, who))?.status;
/** Moves the heartbeats of a person into the past. */
const age = async (who: string, f: { beat?: number; active?: number }) => prisma.session.updateMany({ where: { userId: ids[who], beatAt: { not: null } }, data: { ...(f.beat !== undefined ? { beatAt: new Date(Date.now() - f.beat * 1000) } : {}), ...(f.active !== undefined ? { activeAt: new Date(Date.now() - f.active * 1000) } : {}) } });

/** A valid PNG of any size. */
function png(w: number, h: number) {
  const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcT[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (t: string, d: Buffer) => { const x = Buffer.concat([Buffer.from(t), d]), l = Buffer.alloc(4), c = Buffer.alloc(4); l.writeUInt32BE(d.length); c.writeUInt32BE(crc(x)); return Buffer.concat([l, x, c]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.alloc((w * 3 + 1) * h))), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}

beforeAll(async () => {
  process.env.SYSTEM_MAIL_TRANSPORT = "memory";
  await resetDb();
  const r = await makeApp(); app = r.app; presence = app.get(PresenceService);
  owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const mk = async (name: string, slug: string, email: string) => (await ok(owner.post("/console/clients").send({ name, slug, planId: plan.id, admin: { name: `${name} Super`, email } }) as never, 201)) as { client: { id: string }; admin: { username: string } };
  const c = await mk("Team One", "team-one", "sue@t1.example"), c2 = await mk("Team Two", "team-two", "ola@t2.example");
  tenantId = c.client.id; otherTenant = c2.client.id;
  sup = await signIn(app, c.admin.username, null); other = await signIn(app, c2.admin.username, null);
  const t = (await sup.post("/org/teams").send({ name: "Alpha" })).body, t2 = (await sup.post("/org/teams").send({ name: "Beta" })).body;
  const person = async (key: string, name: string, role: string, workspaceId: string | null) => {
    const b = (await sup.post("/org/users").send({ name, email: `${key}@t1.example`, workspaceId, role })).body; ids[key] = b.id; logins[key] = b.username; return signIn(app, b.username, null);
  };
  adm = await person("adm", "Ada Admin", "ADMIN", t.id); mem = await person("mem", "Mia Member", "MEMBER", t.id); mate = await person("mate", "Max Mate", "MEMBER", t.id); far = await person("far", "Fay Far", "MEMBER", t2.id);
  ids.sup = (await sup.get("/auth/me")).body.id; ids.other = (await other.get("/auth/me")).body.id;
}, 90_000);
afterAll(async () => { delete process.env.SYSTEM_MAIL_TRANSPORT; await app.close(); await prisma.$disconnect(); });

describe("Live status", () => {
  it("signing in alone does not make anyone Online; an open page does", async () => {
    expect((await board(sup)).people.every((x) => x.status === "OFFLINE")).toBe(true);
    expect(await ok(mem.post("/presence/beat").send({ idle: 0 }) as never)).toMatchObject({ status: "ONLINE", manual: null });
    expect(await status("mem")).toBe("ONLINE"); expect(await status("mate")).toBe("OFFLINE");
  });
  it("turns Away without activity, and Offline when the heartbeats stop", async () => {
    await age("mem", { active: 11 * 60 }); expect(await status("mem")).toBe("AWAY");
    await ok(mem.post("/presence/beat").send({ idle: 700 }) as never); expect(await status("mem")).toBe("AWAY");
    await ok(mem.post("/presence/beat").send({ idle: 0 }) as never); expect(await status("mem")).toBe("ONLINE");
    await age("mem", { beat: 130 }); expect(await status("mem")).toBe("OFFLINE");
    await presence.sweep(); expect((await prisma.presence.findUniqueOrThrow({ where: { userId: ids.mem } })).shown).toBe("OFFLINE");
  });
  it("counts several sessions as one person who is there until the last one ends", async () => {
    const second = await signIn(app, logins.mem, PW);
    await age("mem", { active: 1300 }); await mem.post("/presence/beat").send({ idle: 1200 }); expect(await status("mem")).toBe("AWAY");
    await second.post("/presence/beat").send({ idle: 0 }); expect(await status("mem")).toBe("ONLINE");
    expect((await board(sup)).people.filter((x) => x.id === ids.mem)).toHaveLength(1);
    await second.post("/auth/logout"); expect(await status("mem")).toBe("AWAY");
    await mem.post("/presence/leave"); expect(await status("mem")).toBe("AWAY"); // a reload is not a departure
    await prisma.session.updateMany({ where: { userId: ids.mem, beatAt: { not: null } }, data: { beatAt: new Date(Date.now() - 121_000) } }); expect(await status("mem")).toBe("OFFLINE");
  });
  it("goes Offline at once after signing out", async () => {
    const a = await signIn(app, logins.mate, PW); await a.post("/presence/beat").send({}); expect(await status("mate")).toBe("ONLINE");
    await a.post("/auth/logout"); expect((await prisma.presence.findUniqueOrThrow({ where: { userId: ids.mate } })).shown).toBe("OFFLINE");
  });
  it("keeps a chosen status whatever the activity says, until its time is over", async () => {
    await mem.post("/presence/beat").send({ idle: 0 });
    for (const s of ["BUSY", "DND", "MEETING", "AWAY", "ONLINE"]) { await ok(mem.put("/presence/me").send({ status: s }) as never); expect(await status("mem")).toBe(s); }
    await ok(mem.put("/presence/me").send({ status: "MEETING", minutes: 30, message: "Client call", mood: "focused" }) as never);
    await mem.post("/presence/beat").send({ idle: 3000 }); expect(await see(sup, "mem")).toMatchObject({ status: "MEETING", message: "Client call", mood: "focused" });
    await prisma.presence.update({ where: { userId: ids.mem }, data: { until: new Date(Date.now() - 1000) } });
    await mem.post("/presence/beat").send({ idle: 0 }); expect(await see(sup, "mem")).toMatchObject({ status: "ONLINE", message: null, mood: "focused" });
  });
  it("lets a person look Offline without giving them away", async () => {
    await ok(mem.put("/presence/me").send({ status: "OFFLINE" }) as never); await new Promise((r) => setTimeout(r, 30)); await mem.post("/presence/beat").send({ idle: 0 });
    const before = await see(sup, "mem"); expect(before!.status).toBe("OFFLINE");
    await new Promise((r) => setTimeout(r, 50)); await mem.post("/presence/beat").send({ idle: 0 });
    expect((await see(sup, "mem"))!.lastActiveAt).toBe(before!.lastActiveAt);
    await ok(mem.put("/presence/me").send({ status: null }) as never); expect(await status("mem")).toBe("ONLINE");
  });
  it("shows mood and message only to the chosen audience", async () => {
    const put = (b: object) => ok(mem.put("/presence/me").send({ message: "Back at 3", mood: "happy", ...b }) as never);
    const reads = async () => { const m = [] as string[]; for (const [k, a] of [["sup", sup], ["mate", mate], ["far", far], ["mem", mem]] as const) if ((await see(a, "mem"))!.message) m.push(k); return m; };
    await put({ audience: "ORG" }); expect(await reads()).toEqual(["sup", "mate", "far", "mem"]);
    await put({ audience: "TEAM" }); expect(await reads()).toEqual(["sup", "mate", "mem"]);
    await put({ audience: "PEOPLE", audienceIds: [ids.far, ids.other] }); expect(await reads()).toEqual(["far", "mem"]);
    expect((await prisma.presence.findUniqueOrThrow({ where: { userId: ids.mem } })).audienceIds).toEqual([ids.far]);
    await put({ audience: "ME" }); expect(await reads()).toEqual(["mem"]);
    expect((await mem.put("/presence/me").send({ audience: "PEOPLE", audienceIds: [ids.other] })).status).toBe(400);
  });
  it("refuses impossible values", async () => {
    for (const b of [{ status: "SLEEPING" }, { mood: "nope" }, { message: "x".repeat(121) }, { status: "BUSY", minutes: 0 }]) expect((await mem.put("/presence/me").send(b)).status).toBe(400);
    expect((await agent(app).post("/presence/beat").send({})).status).toBe(401);
  });
});

describe("Who sees whom", () => {
  it("never crosses organisations", async () => {
    await other.post("/presence/beat").send({});
    expect((await board(sup)).people.map((x) => x.id).sort()).toEqual([ids.sup, ids.adm, ids.mem, ids.mate, ids.far].sort());
    expect((await board(other)).people.map((x) => x.id)).toEqual([ids.other]);
    expect((await other.get(`/profile/people/${ids.mem}`)).status).toBe(404); expect((await owner.get(`/profile/people/${ids.mem}`)).status).toBe(404);
    expect(JSON.stringify((await other.get("/profile/faces")).body)).not.toContain(ids.mem);
  });
  it("can be limited to own teams by a Super Admin only, and the change is logged", async () => {
    const v = { timeoutSeconds: 180, awayMinutes: 5, scope: "TEAMS" };
    expect((await adm.put("/team-status/settings").send(v)).status).toBe(403); expect((await sup.put("/team-status/settings").send({ ...v, timeoutSeconds: 5 })).status).toBe(400);
    await ok(sup.put("/team-status/settings").send(v) as never);
    expect((await board(mem)).people.map((x) => x.id).sort()).toEqual([ids.sup, ids.adm, ids.mem, ids.mate].sort());
    expect((await mem.get(`/profile/people/${ids.far}`)).status).toBe(404); expect((await board(sup)).people).toHaveLength(5);
    await age("mem", { active: 6 * 60 }); expect(await status("mem")).toBe("AWAY");
    expect(await prisma.auditLog.count({ where: { tenantId, action: "team_status.settings_changed" } })).toBe(1);
    await ok(sup.put("/team-status/settings").send({ timeoutSeconds: 120, awayMinutes: 10, scope: "ORG" }) as never);
  });
  it("can be switched off per person", async () => {
    await sup.post("/org/users/access").send({ userIds: [ids.far], access: { team_status: { level: "none", visibility: "hidden" }, team_profiles: { level: "none", visibility: "hidden" } } });
    expect((await far.get("/team-status")).status).toBe(403); expect((await far.get(`/profile/people/${ids.mem}`)).status).toBe(404);
    expect((await far.get("/profile/faces")).body.people.find((x: Row) => x.id === ids.mem).status).toBeUndefined();
    expect((await far.get("/profile")).status).toBe(200); expect((await far.put("/presence/me").send({ status: "BUSY" })).status).toBe(200);
    await sup.post("/org/users/access").send({ userIds: [ids.far], access: { team_status: { level: "view", visibility: "visible" }, team_profiles: { level: "view", visibility: "visible" } } });
    expect((await far.get("/team-status")).status).toBe(200);
  });
  it("gives the Console its own people and numbers per organisation, no names of clients' people", async () => {
    await owner.post("/presence/beat").send({}); await mem.post("/presence/beat").send({ idle: 0 });
    const r = await ok(owner.get("/console/team-status") as never) as { people: Row[]; organisations: { id: string; total: number; live: number }[] };
    expect(r.people.map((x) => x.status)).toEqual(["ONLINE"]); expect(r.organisations.find((o) => o.id === tenantId)).toMatchObject({ total: 5 }); expect(r.organisations.find((o) => o.id === otherTenant)).toMatchObject({ total: 1, live: 1 });
    expect(JSON.stringify(r)).not.toMatch(/Mia|Ada|t1\.example/); expect((await sup.get("/console/team-status")).status).toBe(403);
  });
  it("sends each change once, only to people of the same organisation who may follow it", async () => {
    const ev = app.get(EventsService), got: Record<string, string[]> = { sup: [], other: [] };
    const subs = [["sup", ids.sup, tenantId], ["other", ids.other, otherTenant]].map(([k, id, t]) => ev.stream(id, () => {}, () => {}, async () => `presence:${t}`).subscribe((e) => { if (e.type === "presence") got[k].push(e.data); }));
    await new Promise((r) => setTimeout(r, 20));
    await mem.put("/presence/me").send({ status: "BUSY" }); await mem.post("/presence/beat").send({ idle: 0 }); await presence.sweep();
    subs.forEach((s) => s.unsubscribe());
    expect(got.sup.map((x) => JSON.parse(x))).toEqual([{ id: ids.mem, status: "BUSY", since: expect.any(String) }]); expect(got.other).toEqual([]);
    await mem.put("/presence/me").send({ status: null });
    const u = (id: string, level: string, isPlatform = false) => ({ id, tenantId, isPlatform, level, sessionId: "x", stage: "FULL" }) as never;
    expect(await presence.follows(u(ids.mem, "member"))).toBe(`presence:${tenantId}`);
  });
});

describe("Profile", () => {
  let version = 0;
  const profile = { displayName: "Mia M.", headline: "Fieldwork lead", dob: "1994-02-10", gender: "Woman", altPhone: "+49 30 555", country: "DE", city: "Berlin", about: { intro: '<p onclick="x()">Hello <b>all</b><script>alert(1)</script><img src=x onerror=1></p>' }, skills: [{ id: "a", name: "Market Research", category: "Research", level: 5, years: 6, top: true }] };
  const save = (b: object = {}, a = mem) => a.put("/profile").send({ version, name: "Mia Member", title: "Executive", department: "Bids", profile, ...b });
  const personal = async (a: A) => (await ok(a.get(`/profile/people/${ids.mem}`) as never)) as { name: string; personal: Record<string, string>; about: { intro: string }; skills: object[]; sharing?: object };

  it("saves everything, cleans the text and works out completion", async () => {
    const r = await ok(save() as never) as { version: number; profile: typeof profile; completion: { percent: number } }; version = r.version;
    expect(r.profile).toMatchObject({ displayName: "Mia M.", dob: "1994-02-10", city: "Berlin" }); expect(r.profile.about.intro).toBe("<p>Hello <b>all</b></p>"); expect(r.completion.percent).toBeGreaterThan(30);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ids.mem } })).title).toBe("Executive"); expect(await prisma.user.count({ where: { email: "mem@t1.example" } })).toBe(1);
    const row = await prisma.profile.findUniqueOrThrow({ where: { userId: ids.mem } }); expect(JSON.stringify(row)).not.toMatch(/1994-02-10|Berlin|\+49/);
  });
  it("keeps personal details private until they are shared", async () => {
    for (const a of [sup, adm, mate, far]) { const v = await personal(a); expect(v.personal).toEqual({}); expect(v.sharing).toBeUndefined(); expect(v.skills).toHaveLength(1); }
    expect(JSON.stringify((await board(sup)).people)).not.toMatch(/1994|Woman|Berlin|@t1\.example/);
    const r = await ok(save({ profile: { ...profile, visibility: { age: "ORG", dob: "TEAM", city: "TEAM" } } }) as never) as { version: number }; version = r.version;
    expect(Object.keys((await personal(far)).personal)).toEqual(["age"]); expect(Object.keys((await personal(mate)).personal).sort()).toEqual(["age", "city", "dob"]);
    expect(Object.keys(((await mem.get(`/profile/people/${ids.mem}?as=ORG`)).body as { personal: object }).personal)).toEqual(["age"]);
    expect(Object.keys((await personal(mem)).personal)).toContain("gender");
  });
  it("refuses impossible dates, long texts and changes made on top of an older version", async () => {
    for (const dob of ["2999-01-01", "2024-01-01", "1994-02-31"]) expect((await save({ profile: { ...profile, dob } })).body.fields[0].path).toBe("dob");
    expect((await save({ profile: { ...profile, about: { intro: `<p>${"a".repeat(601)}</p>` } } })).body.fields[0].path).toBe("about.intro");
    expect((await save({ version: version - 1 })).status).toBe(409);
  });
  it("logs what changed without the private values", async () => {
    const rows = await prisma.auditLog.findMany({ where: { tenantId, action: "profile.updated" } }); expect(rows.length).toBeGreaterThan(1); expect(JSON.stringify(rows.map((x) => [x.details, x.before, x.after]))).not.toMatch(/1994|Berlin|Woman/);
  });
  it("tells a person when an administrator changes their details", async () => {
    await ok(sup.patch(`/org/users/${ids.mem}`).send({ title: "Senior Executive" }) as never);
    const n = await prisma.notification.findFirstOrThrow({ where: { userId: ids.mem, type: "profile.changed" } }); expect(n.params).toMatchObject({ what: "designation" });
  });
  it("takes pictures by their content and shows them to the same organisation only", async () => {
    const put = (kind: string, dataBase64: string) => mem.put(`/profile/picture/${kind}`).send({ dataBase64 });
    const first = (await ok(put("photo", png(200, 200)) as never) as { id: string }).id, second = (await ok(put("photo", png(300, 300)) as never) as { id: string }).id;
    await ok(put("banner", png(1200, 300)) as never);
    expect((await mate.get(`/profile/picture/${second}`)).headers["content-type"]).toBe("image/png"); expect((await other.get(`/profile/picture/${second}`)).status).toBe(404); expect((await owner.get(`/profile/picture/${second}`)).status).toBe(404); expect((await mem.get(`/profile/picture/${first}`)).status).toBe(404);
    expect((await mate.get(`/files/${second}`)).status).not.toBe(200);
    for (const bad of [Buffer.from("<svg xmlns='http://www.w3.org/2000/svg' onload='x()'/>").toString("base64"), png(20, 20), Buffer.from("MZ not a picture").toString("base64"), png(5000, 100)]) expect((await put("photo", bad)).status).toBe(400);
    expect((await mem.get("/auth/me")).body.photo).toBe(second); expect((await see(sup, "mem"))!.photo).toBe(second); expect((await sup.get("/profile/faces")).body.people.find((x: Row) => x.id === ids.mem).photo).toBe(second);
    await ok(mem.delete("/profile/picture/photo") as never); expect((await see(sup, "mem"))!.photo).toBeNull(); expect(await prisma.attachment.count({ where: { scope: "profile_photo", ownerId: ids.mem } })).toBe(0);
  });
  it("lets somebody upload a first picture in the middle of editing", async () => {
    const before = (await far.get("/profile")).body as { version: number; profile: object };
    await ok(far.put("/profile/picture/photo").send({ dataBase64: png(200, 200) }) as never);
    await ok(far.put("/profile").send({ version: before.version, name: "Fay Far", profile: before.profile }) as never);
  });
  it("opens a certificate only for those who see the skill it belongs to", async () => {
    const f = await ok(mem.post("/profile/certificates").send({ name: "cert.pdf", dataBase64: Buffer.from("%PDF-1.4\n%%EOF").toString("base64") }) as never, 201) as { id: string; name: string };
    expect((await mate.get(`/profile/certificates/${f.id}`)).status).toBe(404); expect((await mem.get(`/profile/certificates/${f.id}`)).status).toBe(200);
    const skills = [{ ...profile.skills[0], file: f }];
    version = (await ok(save({ profile: { ...profile, skills, visibility: { skills: "TEAM" } } }) as never) as { version: number }).version;
    expect((await mate.get(`/profile/certificates/${f.id}`)).status).toBe(200); expect((await far.get(`/profile/certificates/${f.id}`)).status).toBe(404); expect((await other.get(`/profile/certificates/${f.id}`)).status).toBe(404);
    expect((await save({ profile: { ...profile, skills } }, mate)).status).toBeGreaterThanOrEqual(400); // someone else's file
    version = (await ok(save() as never) as { version: number }).version; expect(await prisma.attachment.count({ where: { id: f.id } })).toBe(0);
    expect((await mem.post("/profile/certificates").send({ name: "x.exe", dataBase64: Buffer.from("MZ").toString("base64") })).status).toBe(400);
  });
  it("changes the phone with the password, and administrators cannot replace it afterwards", async () => {
    expect((await mem.put("/profile/phone").send({ phone: "+49 170 1234567", password: "wrong" })).body.fields[0].path).toBe("password");
    await ok(mem.put("/profile/phone").send({ phone: "+49 170 1234567", password: PW }) as never);
    await sup.patch(`/org/users/${ids.mem}`).send({ phone: "+1 111 111 1111" }); expect((await prisma.user.findUniqueOrThrow({ where: { id: ids.mem } })).phone).toBe("+49 170 1234567");
    const seen = JSON.stringify((await sup.get("/org/users?pageSize=100")).body); expect(seen).not.toContain("1234567"); expect(seen).toContain('"phonePrivate":true');
  });
  it("changes the e-mail address only with password and the code sent to the new address", async () => {
    const start = (b: object) => mem.post("/profile/email/start").send({ email: "mia.new@t1.example", password: PW, ...b });
    expect((await start({ password: "nope" })).status).toBe(400); expect((await start({ email: "mate@t1.example" })).status).toBe(409);
    const second = await signIn(app, logins.mem, PW);
    await ok(start({}) as never);
    const mail = MEMORY_OUTBOX.filter((m) => JSON.stringify(m).includes("mia.new@t1.example")).pop()!; const code = /\b(\d{6})\b/.exec(mail.subject)![1];
    expect((await mate.post("/profile/email/confirm").send({ email: "mia.new@t1.example", code })).status).toBe(400);
    expect((await mem.post("/profile/email/confirm").send({ email: "mia.new@t1.example", code: code === "000000" ? "111111" : "000000" })).status).toBe(400);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ids.mem } })).email).toBe("mem@t1.example");
    await ok(mem.post("/profile/email/confirm").send({ email: "mia.new@t1.example", code }) as never);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: ids.mem } })).email).toBe("mia.new@t1.example"); expect((await mem.get("/auth/me")).status).toBe(200); expect((await second.get("/auth/me")).status).toBe(401);
    await signIn(app, "mia.new@t1.example", PW);
  });
  it("erases profile, pictures and status when the account is deleted for good", async () => {
    await ok(mate.put("/profile/picture/photo").send({ dataBase64: png(200, 200) }) as never); await ok(mate.put("/presence/me").send({ status: "BUSY", mood: null, message: "Private words" }) as never);
    const left = async () => [await prisma.profile.count({ where: { userId: ids.mate } }), await prisma.presence.count({ where: { userId: ids.mate } }), await prisma.attachment.count({ where: { ownerId: ids.mate, scope: { startsWith: "profile_" } } })];
    expect(await left()).toEqual([1, 1, 1]); const what = { kind: "user", ids: [ids.mate] };
    await ok(sup.post("/records/archive").send({ ...what, reason: "Left" }) as never); const p = await ok(sup.post("/records/preview").send({ ...what, action: "delete" }) as never) as { phrase: string };
    await ok(sup.post("/records/delete").send({ ...what, confirm: p.phrase, reason: "Asked for it", password: PW }) as never);
    expect(await left()).toEqual([0, 0, 0]); expect(await see(sup, "mate")).toBeUndefined();
  });
});
