import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { authenticator } from "otplib";
import { MEMORY_OUTBOX } from "../src/auth/mailer";
import { ConsoleSetupService } from "../src/auth/console-setup.service";
import { CONSOLE_EMAIL, agent, makeApp, resetDb, signIn } from "./helpers";

const PW = "Qz7#Rv!kT2m-Lp9";
let app: INestApplication;
let code: string;
let secret: string;
const prisma = new PrismaClient();
const body = (o: Partial<{ code: string; name: string; email: string; password: string; confirmPassword: string }> = {}) => ({ code, name: "Kunal Sharma", email: CONSOLE_EMAIL, password: PW, confirmPassword: PW, ...o });
const lastCode = (to: string) => [...MEMORY_OUTBOX].reverse().find((x) => x.to === to)?.text.match(/\b(\d{6})\b/)?.[1];

beforeAll(async () => {
  process.env.SYSTEM_MAIL_TRANSPORT = "memory";
  await resetDb();
  const r = await makeApp();
  app = r.app;
  code = r.setupCode as string;
});
afterAll(async () => {
  delete process.env.SYSTEM_MAIL_TRANSPORT;
  await app.close();
  await prisma.$disconnect();
});

describe("First-run Console Admin setup", () => {
  it("stores only a hash of the one-time code and reports that setup is needed", async () => {
    const st = await prisma.systemState.findUniqueOrThrow({ where: { id: 1 } });
    expect(st.setupCodeHash).toBeTruthy();
    expect(st.setupCodeHash).not.toContain(code.slice(6, 10));
    const s = await agent(app).get("/auth/console/setup");
    expect(s.body).toEqual({ required: true }); // setup never reveals any Console email
  });

  it("a restart issues a new code and cancels the old one", async () => {
    const svc = app.get(ConsoleSetupService);
    const fresh = (await svc.issueCode()) as string;
    expect(fresh).not.toBe(code);
    expect((await agent(app).post("/auth/console/setup").send(body())).status).toBe(401);
    code = fresh;
  });

  it("rejects a wrong code and counts the attempt", async () => {
    const r = await agent(app).post("/auth/console/setup").send(body({ code: "SETUP-AAAA-BBBB-CCCC-DDDD" }));
    expect(r.status).toBe(401);
    expect(r.body.fields[0].path).toBe("code");
    expect((await prisma.systemState.findUniqueOrThrow({ where: { id: 1 } })).setupCodeAttempts).toBe(2); // the cancelled code above counted too
  });

  it("checks the form: a valid email, matching passwords, strong password", async () => {
    const { email: _e, ...noEmail } = body();
    expect((await agent(app).post("/auth/console/setup").send(noEmail)).status).toBe(400);
    const bad = await agent(app).post("/auth/console/setup").send(body({ email: "not-an-email" }));
    expect(bad.status).toBe(400);
    expect(bad.body.fields[0].path).toBe("email");
    expect((await agent(app).post("/auth/console/setup").send(body({ confirmPassword: "x" }))).status).toBe(400);
    expect((await agent(app).post("/auth/console/setup").send(body({ password: "weakpass", confirmPassword: "weakpass" }))).status).toBe(400);
    expect(await prisma.user.count({ where: { isPlatform: true } })).toBe(0);
  });

  it("creates the Console Admin, writes an audit entry and signs them straight in", async () => {
    const a = agent(app);
    // Codes are accepted without dashes and in lower case too.
    const r = await a.post("/auth/console/setup").send(body({ code: code.toLowerCase().replace(/-/g, " ") }));
    expect(r.status).toBe(200);
    expect(r.body.stage).toBe("FULL");
    // The Console Admin is created on the email they entered, nothing built in.
    expect((await prisma.user.findMany({ where: { isPlatform: true }, select: { email: true } })).map((u) => u.email)).toEqual([CONSOLE_EMAIL]);
    const st = await prisma.systemState.findUniqueOrThrow({ where: { id: 1 } });
    expect(st.setupCodeUsedAt).toBeTruthy();
    expect(st.setupCodeHash).toBeNull();
    expect(st.setupCompleted).toBe(true);
    expect(await prisma.auditLog.count({ where: { action: "platform.console_admin_created" } })).toBe(1);
    expect((await a.get("/console/overview")).status).toBe(200);
    // Two-step is off until the admin turns it on in settings.
    expect((await a.get("/auth/me")).body.mfaEnabled).toBe(false);
    const again = await agent(app).post("/auth/console/login").send({ email: CONSOLE_EMAIL, password: PW });
    expect(again.body.stage).toBe("FULL");
  });

  it("sessions left at the old 'turn on two-step' stage simply continue", async () => {
    const a = agent(app);
    await a.post("/auth/console/login").send({ email: CONSOLE_EMAIL, password: PW });
    const s = await prisma.session.findFirstOrThrow({ where: { user: { email: CONSOLE_EMAIL } }, orderBy: { createdAt: "desc" } });
    await prisma.session.update({ where: { id: s.id }, data: { stage: "MFA_SETUP" } });
    expect((await a.get("/console/overview")).status).toBe(200);
    expect((await prisma.session.findUniqueOrThrow({ where: { id: s.id } })).stage).toBe("FULL");
  });

  it("two-step can be turned on later from settings, and the key stays the same until a new one is asked for", async () => {
    const a = agent(app);
    await a.post("/auth/console/login").send({ email: CONSOLE_EMAIL, password: PW });
    const first = await a.post("/auth/mfa/setup").send({});
    expect(first.body.otpauthUrl).toContain("otpauth://");
    // Reloading the page shows the same key, so the app that scanned it keeps working.
    expect((await a.post("/auth/mfa/setup").send({})).body.secret).toBe(first.body.secret);
    // "Show a new QR code" replaces the key on purpose.
    const second = await a.post("/auth/mfa/setup").send({ reset: true });
    expect(second.body.secret).not.toBe(first.body.secret);
    expect((await a.post("/auth/mfa/setup").send({})).body.secret).toBe(second.body.secret);

    expect((await a.post("/auth/mfa/confirm").send({ code: "000000" })).status).toBe(400);
    // A code from a phone whose clock is 5 minutes ahead is refused with an explanation.
    const ahead = authenticator.clone({ epoch: Date.now() + 5 * 60_000 }).generate(second.body.secret);
    const d = await a.post("/auth/mfa/confirm").send({ code: ahead });
    expect(d.status).toBe(400);
    expect(d.body.message).toMatch(/5 minutes ahead/);
    // The code from the previous 30-second step still works.
    const c = await a.post("/auth/mfa/confirm").send({ code: authenticator.clone({ epoch: Date.now() - 30_000 }).generate(second.body.secret) });
    expect(c.status).toBe(200);
    secret = second.body.secret;
  });

  it("closes setup for good", async () => {
    expect((await agent(app).get("/auth/console/setup")).body).toEqual({ required: false });
    expect((await agent(app).post("/auth/console/setup").send(body())).status).toBe(410);
    expect(await app.get(ConsoleSetupService).issueCode()).toBeNull();
  });
});

describe("Console sign-in with two-step on: Remember me, Forgot password", () => {
  it("asks for the authenticator code at every sign-in", async () => {
    const a = agent(app);
    const r = await a.post("/auth/console/login").send({ email: CONSOLE_EMAIL, password: PW });
    expect(r.body.stage).toBe("MFA");
    expect((await a.get("/console/overview")).status).toBe(403);
    // otplib accepts the current window; wait for a fresh step is not needed for verify.
    expect((await a.post("/auth/mfa/verify").send({ code: authenticator.generate(secret) })).status).toBe(200);
    expect((await a.get("/console/overview")).status).toBe(200);
  });

  it("Remember me keeps the Console session after the browser closes; otherwise it is a browser-session cookie", async () => {
    const plain = await agent(app).post("/auth/console/login").send({ email: CONSOLE_EMAIL, password: PW });
    expect(String(plain.headers["set-cookie"])).not.toMatch(/Expires=/i);
    const kept = await agent(app).post("/auth/console/login").send({ email: CONSOLE_EMAIL, password: PW, remember: true });
    expect(String(kept.headers["set-cookie"])).toMatch(/Expires=/i);
    const s = await prisma.session.findFirstOrThrow({ where: { remember: true, user: { email: CONSOLE_EMAIL } } });
    const days = (s.expiresAt.getTime() - s.createdAt.getTime()) / 86400_000;
    expect(Math.round(days)).toBe(7);
  });

  it("resets the Console password by e-mail code; two-step is still asked afterwards", async () => {
    const a = agent(app);
    expect((await a.post("/auth/forgot-password").send({ email: CONSOLE_EMAIL })).status).toBe(200);
    const c = lastCode(CONSOLE_EMAIL);
    expect(c).toMatch(/^\d{6}$/);
    const v = await a.post("/auth/password/verify").send({ email: CONSOLE_EMAIL, code: c });
    expect(v.status).toBe(200);
    const NEW = "Fresh!Console-Pass-27";
    expect((await a.post("/auth/password/reset").send({ resetToken: v.body.resetToken, newPassword: NEW, confirmPassword: NEW })).status).toBe(200);
    expect((await agent(app).post("/auth/console/login").send({ email: CONSOLE_EMAIL, password: PW })).status).toBe(401);
    expect((await agent(app).post("/auth/console/login").send({ email: CONSOLE_EMAIL, password: NEW })).body.stage).toBe("MFA");
  });

  it("does not send a Console reset code from a network the Console does not accept", async () => {
    process.env.CONSOLE_ALLOWED_IPS = "10.9.9.0/24";
    try {
      const before = MEMORY_OUTBOX.length;
      await prisma.authCode.deleteMany({ where: { email: CONSOLE_EMAIL } }); // so the resend wait cannot be the reason nothing is sent
      const r = await agent(app).post("/auth/forgot-password").send({ email: CONSOLE_EMAIL });
      expect(r.status).toBe(200); // same answer as always, but nothing is sent
      expect(MEMORY_OUTBOX.length).toBe(before);
    } finally { delete process.env.CONSOLE_ALLOWED_IPS; }
  });

  it("two-step can be turned off again with the password", async () => {
    const a = agent(app);
    const r = await a.post("/auth/console/login").send({ email: CONSOLE_EMAIL, password: "Fresh!Console-Pass-27" });
    expect(r.body.stage).toBe("MFA");
    await a.post("/auth/mfa/verify").send({ code: authenticator.generate(secret) });
    expect((await a.post("/auth/mfa/disable").send({ password: "Fresh!Console-Pass-27" })).status).toBe(200);
    expect((await agent(app).post("/auth/console/login").send({ email: CONSOLE_EMAIL, password: "Fresh!Console-Pass-27" })).body.stage).toBe("FULL");
  });

  it("the Console account still cannot use the workspace sign-in", async () => {
    await expect(signIn(app, CONSOLE_EMAIL, "Fresh!Console-Pass-27")).rejects.toThrow(/401/);
  });
});

describe("Fresh start: Console reset", () => {
  const NEW_EMAIL = "Kunal.Personal@Mail.Example";
  const NEW_PW = "Brand!New-Console-41";

  it("an email that belongs to a workspace account cannot become the Console Admin", async () => {
    const svc = app.get(ConsoleSetupService);
    await svc.resetConsole("cli");
    const fresh = (await svc.issueCode()) as string;
    await prisma.user.create({ data: { email: "worker@ws.example", name: "Wanda Worker", passwordHash: "x", isPlatform: false, role: "MEMBER" } });
    const r = await agent(app).post("/auth/console/setup").send(body({ code: fresh, email: "worker@ws.example" }));
    expect(r.status).toBe(400);
    expect(r.body.fields[0].path).toBe("email");
    code = fresh;
  });

  it("removes the old Console Admin, its sessions and Console sign-in history, and reopens setup", async () => {
    // Set up an admin, then reset it away.
    const a = agent(app);
    expect((await a.post("/auth/console/setup").send(body())).status).toBe(200);
    expect((await a.get("/console/overview")).status).toBe(200);
    const svc = app.get(ConsoleSetupService);
    const r = await svc.resetConsole("cli");
    expect(r.removed).toEqual([CONSOLE_EMAIL]);
    expect(r.code).toMatch(/^SETUP-/);
    expect(await prisma.user.count({ where: { isPlatform: true } })).toBe(0);
    expect(await prisma.session.count({ where: { user: { isPlatform: true } } })).toBe(0);
    expect(await prisma.loginEvent.count({ where: { console: true } })).toBe(0);
    expect(await prisma.authCode.count({ where: { email: CONSOLE_EMAIL } })).toBe(0);
    // Workspace accounts are not touched.
    expect(await prisma.user.count({ where: { email: "worker@ws.example" } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: "platform.console_reset" } })).toBeGreaterThan(0);
    // The old session and old sign-in are gone; setup is open again.
    expect((await a.get("/console/overview")).status).toBe(401);
    expect((await agent(app).post("/auth/console/login").send({ email: CONSOLE_EMAIL, password: PW })).status).toBe(401);
    expect((await agent(app).get("/auth/console/setup")).body).toEqual({ required: true });
    expect((await prisma.systemState.findUniqueOrThrow({ where: { id: 1 } })).setupCompleted).toBe(false);
    code = r.code;
  });

  it("the new Console Admin signs in directly with their own email", async () => {
    const r = await agent(app).post("/auth/console/setup").send(body({ name: "Kunal Sharma", email: NEW_EMAIL, password: NEW_PW, confirmPassword: NEW_PW }));
    expect(r.status).toBe(200);
    const login = await agent(app).post("/auth/console/login").send({ email: NEW_EMAIL.toLowerCase(), password: NEW_PW });
    expect(login.status).toBe(200);
    expect(login.body.stage).toBe("FULL");
    // Typed with different capitals works too; the old email does not.
    expect((await agent(app).post("/auth/console/login").send({ email: NEW_EMAIL, password: NEW_PW })).status).toBe(200);
    expect((await agent(app).post("/auth/console/login").send({ email: CONSOLE_EMAIL, password: NEW_PW })).status).toBe(401);
    expect((await agent(app).get("/auth/console/setup")).body).toEqual({ required: false });
  });

  it("CONSOLE_RESET_TOKEN resets once per value, so leaving it set is safe", async () => {
    const svc = app.get(ConsoleSetupService);
    process.env.CONSOLE_RESET_TOKEN = "2026-12-19";
    try {
      const first = await svc.resetFromEnvIfRequested();
      expect(first?.removed).toEqual([NEW_EMAIL.toLowerCase()]);
      expect(await prisma.user.count({ where: { isPlatform: true } })).toBe(0);
      // Create a new admin; a restart with the same token value must not remove it.
      code = first!.code;
      expect((await agent(app).post("/auth/console/setup").send(body())).status).toBe(200);
      expect(await svc.resetFromEnvIfRequested()).toBeNull();
      expect(await prisma.user.count({ where: { isPlatform: true } })).toBe(1);
      process.env.CONSOLE_RESET_TOKEN = "second-reset";
      expect((await svc.resetFromEnvIfRequested())?.removed).toEqual([CONSOLE_EMAIL]);
    } finally { delete process.env.CONSOLE_RESET_TOKEN; }
    expect(await svc.resetFromEnvIfRequested()).toBeNull();
  });
});
