import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { CONSOLE_EMAIL, agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";
import { MEMORY_OUTBOX, SystemMailer } from "../src/auth/mailer";
import { resetRateLimits } from "../src/common/ratelimit";
import { SubscriptionService } from "../src/subscription/subscription.service";
import { checkHuman } from "../src/auth/human-check";

/** The two sign-in pages and free accounts that open by themselves. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
const PW = "Qz7#Rv!kT2m-Lp9", OWN = "Vx4!Harbor-Lantern";
const DAY = 86400_000;
let app: INestApplication, owner: A, planId = "";

const lastMail = (to: string, has = "") => [...MEMORY_OUTBOX].reverse().find((m) => m.to === to && (m.subject + m.text).includes(has));
const lastCode = (to: string) => /\b(\d{6})\b/.exec(lastMail(to, "verification code")?.subject ?? "")?.[1] ?? "";
const person = (email: string, x: Record<string, unknown> = {}) => ({ username: email.replace("@", ".").replace(/[^a-z0-9.]/g, ""), fullName: "Priya Nair", email, dialCode: "+91", mobile: "98765 43210", country: "IN", state: "Karnataka", city: "Bengaluru", companyName: "Lotus Insight", industry: "Market research", businessType: "Partnership", terms: true, privacy: true, ...x });
const start = (a: A, values: object, x: object = {}) => a.post("/auth/signup").send({ level: "super", values, password: OWN, confirmPassword: OWN, ...x });
async function signUp(email: string, x: Record<string, unknown> = {}) {
  const a = agent(app); const s = await start(a, person(email, x));
  expect(s.status, JSON.stringify(s.body)).toBe(200);
  const v = await a.post(`/auth/signup/${s.body.registrationId}/verify`).send({ code: lastCode(email) });
  return { a, s: s.body, v };
}

beforeAll(async () => {
  process.env.SYSTEM_MAIL_TRANSPORT = "memory";
  await resetDb();
  const m = await makeApp(); app = m.app;
  owner = await setupConsole(app, m.setupCode as string, PW);
  const features = (await owner.get("/console/features")).body.map((f: { key: string }) => f.key);
  planId = (await owner.post("/console/plans").send({ name: "Growth", price: 99, features, limits: { users: 20, storageGb: 5 } })).body.id;
  await owner.post("/console/clients").send({ name: "Existing Client", slug: "existing", planId, admin: { name: "Omar Holt", email: "omar@existing.example" } });
  await signIn(app, "omar@existing.example", null, false, OWN);
});
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("signing in works the first time", () => {
  beforeEach(() => { process.env.TEST_RATE_LIMITS = "on"; resetRateLimits(); });
  afterEach(() => { delete process.env.TEST_RATE_LIMITS; resetRateLimits(); });
  const consoleLogin = (password = PW) => agent(app).post("/auth/console/login").send({ email: CONSOLE_EMAIL, password });

  it("never counts correct sign-ins as attempts", async () => {
    for (let i = 0; i < 14; i++) expect((await consoleLogin()).status).toBe(200);
  });
  it("still stops guessing", async () => {
    const seen: number[] = [];
    for (let i = 0; i < 12; i++) seen.push((await agent(app).post("/auth/console/login").send({ email: `nobody${i}@x.example`, password: "wrong" })).status);
    expect(seen.slice(0, 10).every((s) => s === 401)).toBe(true); expect(seen.slice(10)).toEqual([429, 429]);
  });
  it("keeps the Console and an organisation signed in side by side in one browser", async () => {
    const b = agent(app);
    expect((await b.post("/auth/console/login").send({ email: CONSOLE_EMAIL, password: PW })).status).toBe(200);
    expect((await b.post("/auth/login").send({ email: "omar@existing.example", password: OWN })).status).toBe(200);
    expect((await b.get("/console/overview")).status).toBe(200);
    expect((await b.get("/auth/me").set("x-sbx-portal", "console")).body.level).toBe("console");
    expect((await b.get("/auth/me").set("referer", "http://localhost:3000/console/clients")).body.level).toBe("console");
    expect((await b.get("/auth/me").set("x-sbx-portal", "app")).body.level).toBe("super");
    // Signing out of one leaves the other alone.
    expect((await b.post("/auth/logout").set("x-sbx-portal", "app")).status).toBe(200);
    expect((await b.get("/console/overview")).status).toBe(200);
  });
  it("gives an organisation's session no way into the Console, whatever the header says", async () => {
    const b = agent(app); await b.post("/auth/login").send({ email: "omar@existing.example", password: OWN });
    expect((await b.get("/console/overview").set("x-sbx-portal", "console")).status).toBe(403);
    expect((await b.get("/auth/me").set("x-sbx-portal", "console")).body.level).toBe("super");
  });
  it("accepts a Console session from before the cookies were separate", async () => {
    const r = await agent(app).post("/auth/console/login").send({ email: CONSOLE_EMAIL, password: PW });
    const token = /sbx_console=([^;]+)/.exec(String(r.headers["set-cookie"]))![1];
    expect((await request(app.getHttpServer()).get("/api/console/overview").set("cookie", `sbx_session=${token}`)).status).toBe(200);
  });
  it("lets the Console Admin choose a username and keeps each account on its own page", async () => {
    expect((await owner.put("/auth/username").send({ username: "chief.owner" })).body.username).toBe("chief.owner");
    const r = await agent(app).post("/auth/console/login").send({ email: "Chief.Owner", password: PW, remember: true });
    expect(r.status).toBe(200); expect(String(r.headers["set-cookie"])).toMatch(/Max-Age=604800/);
    const wrong = await consoleLogin("not it"); expect(wrong.status).toBe(401); expect(wrong.body.message).toBe("The username or password is not correct.");
    expect((await agent(app).post("/auth/login").send({ email: "chief.owner", password: PW })).status).toBe(401);
    expect((await agent(app).post("/auth/console/login").send({ email: "omar@existing.example", password: OWN })).status).toBe(401);
  });
});

describe("free accounts", () => {
  it("offers the Free plan with 15 days until the Console changes it", async () => {
    expect((await agent(app).get("/auth/signup/options")).body.free).toEqual({ plan: "Free", trialDays: 15 });
    expect(await prisma.plan.count({ where: { name: "Free" } })).toBe(1);
  });
  it("opens organisation, plan and trial once the address is confirmed, and not before", async () => {
    const a = agent(app), email = "priya@lotus.example"; const before = await prisma.tenant.count();
    const s = await start(a, person(email, { username: "priya.nair", isPlatform: true, role: "OWNER" }), { trialDays: 900, trialEndsAt: "2099-01-01" });
    expect(s.body).toMatchObject({ needsApproval: false });
    expect(await prisma.tenant.count()).toBe(before);
    expect((await a.post("/auth/login").send({ email, password: OWN })).status).toBe(401);
    expect((await a.post(`/auth/signup/${s.body.registrationId}/verify`).send({ code: "000000" })).status).toBe(401);
    // Pressed twice: exactly one organisation.
    const code = lastCode(email); const url = `/auth/signup/${s.body.registrationId}/verify`;
    const both = await Promise.all([a.post(url).send({ code }), agent(app).post(url).send({ code })]);
    expect(both.map((r) => r.status).filter((x) => x === 200)).toHaveLength(1);
    const v = both.find((r) => r.status === 200)!;
    expect(v.body).toMatchObject({ status: "ACTIVE", welcomeEmail: "accepted", account: { workspace: "Lotus Insight", username: "priya.nair", plan: "Free" } });
    expect(JSON.stringify(v.body)).not.toContain("token");

    const t = await prisma.tenant.findUniqueOrThrow({ where: { slug: "lotus-insight" }, include: { plan: true, users: true } });
    expect(t).toMatchObject({ status: "TRIAL", plan: { name: "Free" }, contactEmail: email });
    expect(+t.trialEndsAt! - +t.subscriptionStart).toBe(15 * DAY); expect(Math.abs(+t.subscriptionStart - Date.now())).toBeLessThan(20_000);
    expect(t.users).toHaveLength(1);
    expect(t.users[0]).toMatchObject({ id: t.primaryAdminId, isPlatform: false, platformRole: null, role: "SUPER_ADMIN", name: "Priya Nair", username: "priya.nair" });
    const me = agent(app); expect((await me.post("/auth/login").send({ email: "priya.nair", password: OWN })).status).toBe(200);
    expect((await me.get("/auth/me")).body).toMatchObject({ level: "super", tenant: { name: "Lotus Insight" } });
    expect((await me.get("/console/overview")).status).toBe(403);
    expect((await me.get("/subscription")).body).toMatchObject({ trial: true, plan: "Free", daysLeft: 15 });
  });
  it("shows the account in the Console straight away", async () => {
    const reg = (await owner.get("/console/registrations?status=APPROVED")).body.find((r: { email: string }) => r.email === "priya@lotus.example");
    expect(reg).toMatchObject({ automatic: true, client: { status: "TRIAL", plan: "Free" } });
    expect((await owner.get("/console/clients")).body.some((c: { slug: string }) => c.slug === "lotus-insight")).toBe(true);
    expect((await owner.get("/console/subscriptions")).body.items.find((c: { name: string }) => c.name === "Lotus Insight")).toMatchObject({ status: "TRIAL", plan: { name: "Free" } });
    expect(await prisma.notification.count({ where: { type: "account.free_signup" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "platform.client_self_registered" } })).toBe(1);
  });
  it("welcomes with username, workspace, plan and dates, never a password, and a link that works once", async () => {
    const m = lastMail("priya@lotus.example", "Free trial ends")!; const text = m.text + m.html;
    for (const x of ["priya.nair", "priya@lotus.example", "Lotus Insight", "/w/lotus-insight", "/login", "15 days", "Free"]) expect(text).toContain(x);
    expect(text).not.toContain(OWN); expect(text).not.toContain("{{");
    const token = decodeURIComponent(/activate\?token=([^"&\s<)]+)/.exec(text)![1]); const next = "Wm8!Copper-Meadow";
    const use = () => agent(app).post("/auth/activation/complete").send({ token, password: next, confirmPassword: next });
    expect((await use()).status).toBe(200); expect((await use()).status).toBeGreaterThanOrEqual(400);
    expect((await agent(app).post("/auth/login").send({ email: "priya@lotus.example", password: next })).status).toBe(200);
    const old = MEMORY_OUTBOX.length; await app.get(SubscriptionService).tick();
    expect(MEMORY_OUTBOX.slice(old).filter((x) => x.to === "priya@lotus.example")).toHaveLength(0); // no "15 days left" on the first day
  });
  it("finds a free address and username when the wished ones are taken, and refuses a second account", async () => {
    const { v } = await signUp("second@lotus.example"); expect(v.body.account.address).toMatch(/lotus-insight-2$/);
    const again = await start(agent(app), person("second@lotus.example")); expect(again.status).toBe(409);
    expect((await start(agent(app), person("third@lotus.example", { username: "priya.nair" }))).status).toBe(409);
    expect((await agent(app).get("/auth/signup/username?u=priya.nair")).body).toEqual({ valid: true, available: false, suggestion: "priya.nair2" });
  });
  it("refuses throw-away mailboxes, programs and missing consent", async () => {
    expect((await start(agent(app), person("x@sub.mailinator.com"))).body.fields[0].path).toBe("email");
    expect((await start(agent(app), person("bot@ok.example"), { website2: "http://spam" })).status).toBe(400);
    expect((await start(agent(app), person("no@ok.example", { terms: false }))).body.fields[0].path).toBe("terms");
  });
  it("lets only the Console change the length of the trial, for new accounts only", async () => {
    const put = (b: object) => owner.put("/console/auth-settings").send(b);
    for (const trialDays of [0, -3, 2.5, 999]) expect((await put({ trialDays })).status).toBe(400);
    expect((await put({ trialDays: 30 })).body).toMatchObject({ trialDays: 30, trialEnabled: true, autoApprove: true });
    const { v } = await signUp("long@trial.example", { companyName: "Long Trial" });
    expect(+new Date(v.body.account.trialEndsAt) - +new Date(v.body.account.trialStartsAt)).toBe(30 * DAY);
    expect(await prisma.tenant.findUniqueOrThrow({ where: { slug: "lotus-insight" } }).then((t) => +t.trialEndsAt! - +t.subscriptionStart)).toBe(15 * DAY);
    await put({ trialEnabled: false });
    const free = await signUp("noend@trial.example", { companyName: "No End" });
    expect(free.v.body.account.trialEndsAt).toBeNull();
    expect(await prisma.tenant.findUniqueOrThrow({ where: { slug: "no-end" } })).toMatchObject({ status: "ACTIVE", trialEndsAt: null });
    expect(lastMail("noend@trial.example", "No end date")).toBeTruthy();
    await put({ trialEnabled: true, trialDays: 15 });
    const log = await prisma.auditLog.findFirst({ where: { action: "platform.auth_settings_changed" }, orderBy: { at: "asc" } });
    expect(log).toMatchObject({ before: { trialDays: 15 }, after: { trialDays: 30 } });
  });
  it("lets the Console shorten or lengthen one trial, with a record", async () => {
    const t = await prisma.tenant.findUniqueOrThrow({ where: { slug: "long-trial" } });
    const set = (days: number) => owner.post(`/console/subscriptions/${t.id}/trial`).send({ days, reason: "Agreed on the phone" });
    for (const days of [5, 60]) { expect((await set(days)).status).toBe(200); const n = await prisma.tenant.findUniqueOrThrow({ where: { id: t.id } }); expect(Math.round((+n.trialEndsAt! - Date.now()) / DAY)).toBe(days); }
    expect((await set(0)).status).toBe(400);
    expect(await prisma.auditLog.count({ where: { action: "platform.subscription_trial_changed", tenantId: t.id } })).toBe(2);
    const a = await signIn(app, "long@trial.example", OWN); expect((await a.post(`/console/subscriptions/${t.id}/trial`).send({ days: 300 })).status).toBe(403);
    const paid = await prisma.tenant.findUniqueOrThrow({ where: { slug: "existing" } }); expect((await owner.post(`/console/subscriptions/${paid.id}/trial`).send({ days: 5 })).status).toBe(400);
  });
  it("says so when the welcome e-mail fails, keeps the account, and can send it again", async () => {
    const mailer = app.get(SystemMailer), real = mailer.sendTemplate.bind(mailer);
    mailer.sendTemplate = (async (k: string, ...r: unknown[]) => (k === "WELCOME_FREE" ? { ok: false, error: "535 refused" } : (real as (...x: unknown[]) => unknown)(k, ...r))) as typeof mailer.sendTemplate;
    try { const { v } = await signUp("mailfail@trial.example", { companyName: "Mail Fail" }); expect(v.body).toMatchObject({ status: "ACTIVE", welcomeEmail: "failed" }); } finally { mailer.sendTemplate = real; }
    expect(await prisma.auditLog.count({ where: { action: "platform.welcome_email_failed" } })).toBe(1);
    const reg = await prisma.registration.findFirstOrThrow({ where: { email: "mailfail@trial.example" } });
    await prisma.activationLink.updateMany({ where: { userId: reg.userId! }, data: { createdAt: new Date(Date.now() - 120_000) } });
    expect((await owner.post(`/console/registrations/${reg.id}/welcome`)).body).toMatchObject({ state: "accepted" });
  });
  it("loses nobody when opening fails: the request waits in the Console and nothing is half created", async () => {
    const { freePlanId } = (await owner.get("/console/auth-settings")).body; const a = agent(app), email = "wait@trial.example";
    const s = await start(a, person(email, { companyName: "Waiting Room" }));
    await prisma.plan.update({ where: { id: freePlanId }, data: { status: "INACTIVE" } });
    const v = await a.post(`/auth/signup/${s.body.registrationId}/verify`).send({ code: lastCode(email) });
    expect(v.body.status).toBe("PENDING_APPROVAL");
    expect(await prisma.user.count({ where: { email } })).toBe(0); expect(await prisma.tenant.count({ where: { name: "Waiting Room" } })).toBe(0);
    expect((await owner.get("/console/registrations?status=PENDING_APPROVAL")).body[0].decisionNote).toMatch(/Automatic opening did not finish/);
    await prisma.plan.update({ where: { id: freePlanId }, data: { status: "ACTIVE" } });
  });
  it("offers states and cities, and checks the optional human test", async () => {
    expect((await agent(app).get("/auth/signup/places?list=cities&country=IN&state=Karnataka&q=benga")).body.items).toContain("Bengaluru");
    expect((await agent(app).get("/auth/signup/places?list=users&country=IN")).status).toBe(400);
    await checkHuman(undefined); // off by default
    Object.assign(process.env, { SIGNUP_CAPTCHA_PROVIDER: "turnstile", SIGNUP_CAPTCHA_SITE_KEY: "site", SIGNUP_CAPTCHA_SECRET: "secret" });
    const says = (success: boolean) => (async () => new Response(JSON.stringify({ success }))) as typeof fetch;
    try { await expect(checkHuman(undefined)).rejects.toThrow(); await expect(checkHuman("x", says(false))).rejects.toThrow(); await checkHuman("x", says(true)); }
    finally { for (const k of ["PROVIDER", "SITE_KEY", "SECRET"]) delete process.env[`SIGNUP_CAPTCHA_${k}`]; }
  }, 60_000);
});
