import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { DEFAULT_WELCOME, type WelcomePlan, type WelcomeSettings } from "@sampbidx/core";
import sharp from "sharp";
import { agent, giveTeam, makeApp, resetDb, setupConsole, signIn } from "./helpers";

/** The welcome after signing in: the Console decides, the server cuts it to what a person may see, people choose only when allowed. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication, owner: A, sup: A, mem: A, teamId = "", tenantId = "";
const plan = async (a: A): Promise<WelcomePlan> => { const r = await a.get("/auth/me"); expect(r.status).toBe(200); return r.body.welcome; };
const publish = async (p: Partial<WelcomeSettings>) => { const r = await owner.post("/console/welcome/publish").send({ settings: { ...DEFAULT_WELCOME, ...p } }); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body; };
const picture = (w: number, h: number) => sharp({ create: { width: w, height: h, channels: 4, background: "#f97316" } }).png().toBuffer().then((b) => b.toString("base64"));

beforeAll(async () => {
  await resetDb(); const r = await makeApp(); app = r.app; owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const features = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const p = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features })).body;
  const c = (await owner.post("/console/clients").send({ name: "Welcome One", slug: "welcome-one", planId: p.id, admin: { name: "Sue Super", email: "sue@w1.example" } })).body;
  sup = await signIn(app, c.admin.username, null); tenantId = (await sup.get("/auth/me")).body.tenant.id;
  teamId = (await sup.post("/org/teams").send({ name: "Team A" })).body.id;
  mem = await signIn(app, (await sup.post("/org/users").send({ name: "Mia Member", email: "mia@w1.example", workspaceId: teamId, role: "MEMBER" })).body.username, null);
});
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("What a person gets", () => {
  it("fits the role, and never names the steps of another workspace", async () => {
    expect((await plan(sup)).stages).toEqual([]); // the way of a bid is off until the Console switches it on
    await publish({ elements: { ...DEFAULT_WELCOME.elements, story: true } });
    expect((await plan(owner)).stages.map((s) => s.key)).toEqual(["c_clients", "c_plans", "c_access", "c_health"]);
    const s = await plan(sup), m = await plan(mem); expect(s.stages).toHaveLength(7); expect(m.stages.map((x) => x.key)).not.toContain("approval"); expect(m.messages.map((x) => x.id)).not.toContain("s_control"); expect(m.on).toBe(true);
  });
  it("loses a step the moment the right is taken away", async () => {
    await giveTeam(sup, teamId, { clients: "none", vendors: "none" }); const m = await plan(mem); expect(m.stages.map((x) => x.key)).not.toContain("partners"); expect(JSON.stringify(m)).not.toMatch(/vendor/i);
    await giveTeam(sup, teamId, { clients: "view", vendors: "view" }); expect((await plan(mem)).stages.map((x) => x.key)).toContain("partners");
  });
  it("ends with the feature and with the look of the organisation", async () => {
    await giveTeam(sup, teamId, { welcome_experience: "none" }); expect((await plan(mem)).on).toBe(false); expect((await mem.put("/auth/preferences/welcome").send({ mode: "full" })).status).toBe(403);
    await giveTeam(sup, teamId, { welcome_experience: "view" }); expect(await plan(mem)).toMatchObject({ on: true, mayChoose: false }); expect((await mem.put("/auth/preferences/welcome").send({ mode: "off" })).status).toBe(403);
    await giveTeam(sup, teamId, { welcome_experience: "edit" }); expect(await plan(mem)).toMatchObject({ on: true, mayChoose: true });
  });
  it("is off while the subscription has ended and the workspace is locked", async () => {
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } });
    await prisma.tenant.update({ where: { id: tenantId }, data: { trialEndsAt: new Date(Date.now() - 400 * 86400_000), validUntil: new Date(Date.now() - 400 * 86400_000) } });
    expect((await plan(sup)).on).toBe(false);
    await prisma.tenant.update({ where: { id: tenantId }, data: { trialEndsAt: t.trialEndsAt, validUntil: t.validUntil } }); expect((await plan(sup)).on).toBe(true);
  });
});

describe("Console Admin", () => {
  it("is the only one who can open or change the settings", async () => {
    for (const a of [sup, mem, agent(app)]) for (const r of [await a.get("/console/welcome"), await a.put("/console/welcome/draft").send({ settings: {} }), await a.post("/console/welcome/publish").send({ settings: {} }), await a.post("/console/welcome/media/background").send({ dataBase64: "AA==" })]) expect([401, 403]).toContain(r.status);
  });
  it("tries a draft that nobody sees, then publishes it", async () => {
    const d = await owner.put("/console/welcome/draft").send({ settings: { ...DEFAULT_WELCOME, tagline: "Only a draft" } }); expect(d.body.draft.tagline).toBe("Only a draft"); expect((await plan(mem)).tagline).toBe(DEFAULT_WELCOME.tagline);
    expect((await owner.delete("/console/welcome/draft")).body.draft).toBeNull();
    const v = await publish({ tagline: "Now for everybody", seconds: 6 }); expect(v).toMatchObject({ version: 2, draft: null, publishedBy: "Console Owner" }); expect(await plan(mem)).toMatchObject({ tagline: "Now for everybody", seconds: 6 });
    expect(await prisma.auditLog.count({ where: { action: "platform.welcome_published" } })).toBe(2);
  });
  it("gets a clear answer for an empty message or an unknown placeholder", async () => {
    const m = { ...DEFAULT_WELCOME.messages[0], text: " " }; const a = await owner.post("/console/welcome/publish").send({ settings: { ...DEFAULT_WELCOME, messages: [m] } }); expect(a.status).toBe(400); expect(JSON.stringify(a.body)).toContain("Message 1 is empty");
    const b = await owner.post("/console/welcome/publish").send({ settings: { ...DEFAULT_WELCOME, headlines: { ...DEFAULT_WELCOME.headlines, morning: ["Hello {company}"] } } }); expect(b.status).toBe(400);
  });
  it("switches one workspace off and leaves the others", async () => {
    await publish({ workspaces: { ...DEFAULT_WELCOME.workspaces, member: { ...DEFAULT_WELCOME.workspaces.member, on: false } } }); expect((await plan(mem)).on).toBe(false); expect((await plan(sup)).on).toBe(true); await publish({});
  });
  it("keeps the other platform settings, also when another page saves", async () => {
    const before = (await owner.get("/console/auth-settings")).body; await publish({ seconds: 7 }); expect((await owner.get("/console/auth-settings")).body).toEqual(before);
    expect((await owner.put("/console/auth-settings").send({ otpLogin: before.otpLogin })).status).toBe(200); expect((await plan(mem)).seconds).toBe(7);
  });
});

describe("Own choice", () => {
  it("counts for that person only, survives other preferences, and ends when the Console says so", async () => {
    expect((await mem.put("/auth/preferences/welcome").send({ mode: "short" })).body).toEqual({ mode: "short" }); expect(await plan(mem)).toMatchObject({ mode: "short", choice: "short" }); expect((await plan(sup)).mode).toBe("full");
    const prefs = (await mem.get("/auth/me")).body.preferences; await mem.put("/auth/preferences").send({ ...prefs, colorMode: "dark", welcome: "off" }); expect((await plan(mem)).mode).toBe("short");
    await publish({ allowOwn: false }); expect(await plan(mem)).toMatchObject({ mode: "full", mayChoose: false }); expect((await mem.put("/auth/preferences/welcome").send({ mode: "off" })).status).toBe(403);
    await publish({}); expect((await plan(mem)).mode).toBe("short"); await mem.put("/auth/preferences/welcome").send({ mode: null }); expect((await plan(mem)).mode).toBe("full"); expect((await mem.put("/auth/preferences/welcome").send({ mode: "loud" })).status).toBe(400);
  });
});

describe("Pictures", () => {
  it("are drawn again, and reach people only once published", async () => {
    const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 100"><script>alert(1)</script><rect width="400" height="100" fill="#f97316"/></svg>`).toString("base64");
    const up = await owner.post("/console/welcome/media/logoLight").send({ dataBase64: svg }); expect(up.status, JSON.stringify(up.body)).toBe(201);
    const file = await owner.get(`/auth/welcome/media/${up.body.id}`); expect(file.status).toBe(200); expect(file.headers["content-type"]).toBe("image/webp"); expect((await mem.get(`/auth/welcome/media/${up.body.id}`)).status).toBe(404);
    await publish({ media: { ...DEFAULT_WELCOME.media, logoLight: up.body.id } }); expect((await plan(mem)).media.logoLight).toBe(up.body.id); expect((await mem.get(`/auth/welcome/media/${up.body.id}`)).status).toBe(200); expect((await agent(app).get(`/auth/welcome/media/${up.body.id}`)).status).toBe(401);
  });
  it("are refused when they are too small, no picture, or some other file of the platform", async () => {
    expect((await owner.post("/console/welcome/media/background").send({ dataBase64: await picture(300, 200) })).status).toBe(400); expect((await owner.post("/console/welcome/media/logoDark").send({ dataBase64: Buffer.from("%PDF-1.4").toString("base64") })).status).toBe(400); expect((await owner.post("/console/welcome/media/anything").send({ dataBase64: await picture(300, 200) })).status).toBe(400);
    const u = await prisma.user.findFirstOrThrow(); const other = await prisma.attachment.create({ data: { tenantId: null, ownerId: u.id, scope: "support", name: "x.png", mime: "image/png", size: 1, data: new Uint8Array([1]) } });
    expect((await owner.post("/console/welcome/publish").send({ settings: { ...DEFAULT_WELCOME, media: { ...DEFAULT_WELCOME.media, background: other.id } } })).status).toBe(400); expect((await owner.get(`/auth/welcome/media/${other.id}`)).status).toBe(404);
  });
});
