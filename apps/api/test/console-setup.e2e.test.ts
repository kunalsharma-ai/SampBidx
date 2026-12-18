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
    expect(s.body).toEqual({ required: true, consoleEmails: [CONSOLE_EMAIL] });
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

  it("checks the form: matching passwords, Console email, strong password", async () => {
    expect((await agent(app).post("/auth/console/setup").send(body({ confirmPassword: "x" }))).status).toBe(400);
    const e = await agent(app).post("/auth/console/setup").send(body({ email: "someone@example.com" }));
    expect(e.status).toBe(400);
    expect(e.body.fields[0].path).toBe("email");
    expect((await agent(app).post("/auth/console/setup").send(body({ password: "weakpass", confirmPassword: "weakpass" }))).status).toBe(400);
    expect(await prisma.user.count({ where: { isPlatform: true } })).toBe(0);
  });

  it("creates the Console Admin, writes an audit entry and asks for two-step first", async () => {
    const a = agent(app);
    // Codes are accepted without dashes and in lower case too.
    const r = await a.post("/auth/console/setup").send(body({ code: code.toLowerCase().replace(/-/g, " ") }));
    expect(r.status).toBe(200);
    expect(r.body.stage).toBe("MFA_SETUP");
    const st = await prisma.systemState.findUniqueOrThrow({ where: { id: 1 } });
    expect(st.setupCodeUsedAt).toBeTruthy();
    expect(st.setupCodeHash).toBeNull();
    expect(st.setupCompleted).toBe(false);
    expect(await prisma.auditLog.count({ where: { action: "platform.console_admin_created" } })).toBe(1);

    expect((await a.get("/console/overview")).status).toBe(403);
    expect((await a.get("/auth/me")).body.stage).toBe("MFA_SETUP");
    const s = await a.post("/auth/mfa/setup").send({});
    expect(s.body.otpauthUrl).toContain("otpauth://");
    expect((await a.post("/auth/mfa/confirm").send({ code: "000000" })).status).toBe(400);
    const c = await a.post("/auth/mfa/confirm").send({ code: authenticator.generate(s.body.secret) });
    expect(c.body).toEqual({ mfaEnabled: true, stage: "FULL" });
    secret = s.body.secret;
    expect((await a.get("/console/overview")).status).toBe(200);
    expect((await prisma.systemState.findUniqueOrThrow({ where: { id: 1 } })).setupCompleted).toBe(true);
    // Two-step cannot be switched off for the Console.
    expect((await a.post("/auth/mfa/disable").send({ password: PW })).status).toBe(403);
  });

  it("closes setup for good", async () => {
    expect((await agent(app).get("/auth/console/setup")).body).toEqual({ required: false });
    expect((await agent(app).post("/auth/console/setup").send(body())).status).toBe(410);
    expect(await app.get(ConsoleSetupService).issueCode()).toBeNull();
  });
});

describe("Console sign-in: two-step, Remember me, Forgot password", () => {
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

  it("the Console account still cannot use the workspace sign-in", async () => {
    await expect(signIn(app, CONSOLE_EMAIL, "Fresh!Console-Pass-27")).rejects.toThrow(/401/);
  });
});
