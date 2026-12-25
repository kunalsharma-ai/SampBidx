import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { execFileSync } from "child_process";
import { mkdtempSync, readFileSync, rmSync } from "fs";
import type { AddressInfo } from "net";
import { tmpdir } from "os";
import { join } from "path";
import * as tls from "tls";
import { SMTPServer } from "smtp-server";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";
import { ActivationService } from "../src/auth/activation.service";
import { SmtpService } from "../src/smtp/smtp.service";
import { SystemMailer } from "../src/auth/mailer";

/**
 * Invitations and account e-mails end to end, over real SMTP conversations: one mail server that is encrypted from the
 * first byte (as on port 465) and one that switches with STARTTLS (as on port 587), both with a sign-in.
 */
type Agent = ReturnType<typeof agent>;
interface Mail { to: string[]; from: string; raw: string; secure: boolean; hello: string }
const prisma = new PrismaClient();
const PW = "Str0ng!Own-Words";
const SMTP_PW = "Mail-Server-Pass-77";
const ODD_PW = `p@$$ "w\\\\%:#&+ö€ rd'<`;
const dir = mkdtempSync(join(tmpdir(), "sbx-mail-"));
let app: INestApplication;
let owner: Agent;
let planId = "";
const mails: Mail[] = [];
let mode: "ok" | "busy" | "refuse" = "ok";
const servers: SMTPServer[] = [];
const ports = { implicit: 0, starttls: 0, plain: 0 };

function mailServer(o: { secure?: boolean; noTls?: boolean }) {
  const s = new SMTPServer({
    secure: !!o.secure, key: readFileSync(join(dir, "server.key")), cert: readFileSync(join(dir, "server.crt")), hideSTARTTLS: !!o.noTls, disabledCommands: o.noTls ? ["STARTTLS"] : [], authOptional: false, logger: false,
    onAuth: (a, session, cb) => ((a.username === "mailer@platform.example" && a.password === SMTP_PW) || (a.username === "odd@platform.example" && a.password === ODD_PW) ? cb(null, { user: a.username }) : cb(Object.assign(new Error("5.7.8 Username and Password not accepted"), { responseCode: 535 }))),
    onRcptTo: (to, session, cb) => (mode === "refuse" ? cb(Object.assign(new Error("5.1.1 Mailbox does not exist"), { responseCode: 550 })) : mode === "busy" ? cb(Object.assign(new Error("4.7.1 Try again later"), { responseCode: 451 })) : cb()),
    onData: (stream, session, cb) => {
      const parts: Buffer[] = [];
      stream.on("data", (c: Buffer) => parts.push(c));
      stream.on("end", () => { mails.push({ to: session.envelope.rcptTo.map((r) => r.address), from: (session.envelope.mailFrom as { address: string }).address, raw: Buffer.concat(parts).toString("utf8"), secure: session.secure, hello: session.clientHostname + "|" + session.hostNameAppearsAs }); cb(); });
    },
  });
  s.on("error", () => undefined);
  servers.push(s);
  return new Promise<number>((r) => s.listen(0, "127.0.0.1", () => r((s.server.address() as AddressInfo).port)));
}

const text = (m: Mail) => m.raw.replace(/=\r?\n/g, "").replace(/((?:=[0-9A-F]{2})+)/g, (h) => Buffer.from(h.replace(/=/g, ""), "hex").toString("utf8"));
const to = (email: string) => mails.filter((m) => m.to.includes(email));
const last = (email: string) => { const l = to(email); if (!l.length) throw new Error(`no e-mail for ${email}`); return l[l.length - 1]; };
const subject = (m: Mail) => /^Subject: (.*(?:\r?\n[ \t].*)*)/m.exec(m.raw)![1].replace(/\r?\n[ \t]/g, "").replace(/=\?UTF-8\?Q\?(.*?)\?=/gi, (_, q: string) => q.replace(/_/g, " ").replace(/=([0-9A-F]{2})/g, (__, h: string) => String.fromCharCode(parseInt(h, 16))));
const tokenIn = (m: Mail) => decodeURIComponent(/\/activate\?token=([^"&\s<)]+)/.exec(text(m))![1]);
const choose = (token: string, password = PW) => agent(app).post("/auth/activation/complete").send({ token, password, confirmPassword: password });
const look = async (token: string) => (await agent(app).post("/auth/activation/check").send({ token })).body;
const platform = (port: number, encryption: string, extra: object = {}) => owner.put("/console/email/platform-smtp").send({ provider: "CUSTOM", host: "localhost", port, encryption, authEnabled: true, username: "mailer@platform.example", password: SMTP_PW, fromName: "SampBidX", fromEmail: "mailer@platform.example", replyTo: "help@platform.example", timeoutSec: 5, ...extra });
async function accept(email: string) { const r = await choose(tokenIn(last(email))); expect(r.status).toBe(200); return signIn(app, email, PW); }
const logOf = async (email: string) => prisma.emailLog.findFirstOrThrow({ where: { to: { has: email } }, orderBy: { createdAt: "desc" } });

beforeAll(async () => {
  delete process.env.SYSTEM_MAIL_TRANSPORT;
  delete process.env.SYSTEM_SMTP_HOST;
  const ssl = (...a: string[]) => execFileSync("openssl", a, { cwd: dir, stdio: "ignore" });
  ssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", "server.key", "-out", "server.crt", "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost");
  // The API checks certificates as it does in production; the test only adds its own authority to the trusted ones.
  (tls as unknown as { setDefaultCACertificates(c: string[]): void }).setDefaultCACertificates([...tls.rootCertificates, readFileSync(join(dir, "server.crt"), "utf8")]);
  [ports.implicit, ports.starttls, ports.plain] = await Promise.all([mailServer({ secure: true }), mailServer({}), mailServer({ noTls: true })]);
  await resetDb();
  const made = await makeApp(); app = made.app;
  owner = await setupConsole(app, made.setupCode as string, "Pl4tform!Key-Pass");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  planId = (await owner.post("/console/plans").send({ name: "Standard", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 6, storageGb: 5 }, features: feats })).body.id;
}, 90_000);
afterAll(async () => { await app?.close(); await prisma.$disconnect(); await Promise.all(servers.map((s) => new Promise<void>((r) => s.close(() => r())))); rmSync(dir, { recursive: true, force: true }); });

describe("platform mail connection", () => {
  it("says what is wrong instead of Connected", async () => {
    const wrong = (await platform(ports.implicit, "SSL", { password: "nope" })).body;
    expect(wrong).toMatchObject({ status: "AUTH_FAILED", check: { ok: false, steps: [{ key: "connection", ok: true }, { key: "encryption", ok: true }, { key: "sign_in", ok: false }] } });
    expect(wrong.check.error).toMatch(/rejected the username or password/);
    const mode1 = (await platform(ports.starttls, "SSL")).body;
    expect(mode1.status).toBe("ERROR");
    expect(mode1.check.error).toMatch(/SSL\/TLS with port 465, or STARTTLS with port 587/);
    const plain = (await platform(ports.plain, "STARTTLS")).body;
    expect(plain.status).toBe("ERROR");
    expect(plain.check.error).toMatch(/does not offer STARTTLS/);
    const closed = (await platform(1, "SSL")).body;
    expect(closed.check.error).toMatch(/Connection refused/);
    expect(mails.length).toBe(0);
  });
  it("corrects an encryption setting that cannot work on a well-known port", async () => {
    await platform(587, "TLS", { host: "127.0.0.1" });
    expect((await prisma.smtpConfig.findFirstOrThrow({ where: { scope: "PLATFORM" } })).encryption).toBe("STARTTLS");
  });
  it.each([["SSL/TLS from the start", "implicit", "SSL"], ["STARTTLS", "starttls", "STARTTLS"]] as const)("connects, signs in and sends with %s", async (_n, server, encryption) => {
    const r = (await platform(ports[server], encryption)).body;
    expect(r).toMatchObject({ status: "CONNECTED", check: { ok: true } });
    expect(JSON.stringify(r)).not.toContain(SMTP_PW);
    const t = (await owner.post("/console/email/platform-smtp/test-email").send({ to: `${server}@inbox.example` })).body;
    expect(t.ok).toBe(true);
    expect(last(`${server}@inbox.example`).secure).toBe(true);
    const o = (await owner.get("/console/email")).body.platformConnection;
    expect(o.lastAcceptedAt).toBeTruthy();
    expect(JSON.stringify(o)).not.toMatch(/passwordEnc|Mail-Server-Pass/);
  });
  it("signs in with exactly the password that was entered, also with unusual characters", async () => {
    expect((await platform(ports.implicit, "SSL", { username: "odd@platform.example", password: ODD_PW })).body).toMatchObject({ status: "CONNECTED", check: { ok: true } });
  });
  it("ignores blanks and invisible characters pasted around the username and password", async () => {
    expect((await platform(ports.implicit, "SSL", { username: "\u200bmailer@platform.example ", password: ` ${SMTP_PW}\u200b\n` })).body).toMatchObject({ status: "CONNECTED", username: "mailer@platform.example" });
  });
  it("keeps the saved password when the password field is left empty or blank", async () => {
    for (const password of ["", "  ", null]) expect((await platform(ports.implicit, "SSL", { password, name: "Renamed" })).body).toMatchObject({ status: "CONNECTED", check: { ok: true } });
  });
  it("explains a password that can no longer be read", async () => {
    const c = await prisma.smtpConfig.findFirstOrThrow({ where: { scope: "PLATFORM" } });
    await prisma.smtpConfig.update({ where: { id: c.id }, data: { passwordEnc: "v1:AAAA:BBBB:CCCC" } });
    expect((await owner.post("/console/email/platform-smtp/test")).body.error).toMatch(/encryption key changed/);
    await prisma.smtpConfig.update({ where: { id: c.id }, data: { passwordEnc: c.passwordEnc } });
    expect((await owner.post("/console/email/platform-smtp/test")).body.ok).toBe(true);
  });
});

describe("every new account gets an invitation", () => {
  let orgId = "", primary: Agent, admin: Agent, memberId = "";
  it("the first Super Admin, when the Console Admin creates an organisation", async () => {
    const r = await owner.post("/console/clients").send({ name: "Northwind Research", slug: "northwind", planId, admin: { name: "Asha Verma", email: "asha@northwind.example" } });
    expect(r.status).toBe(201);
    orgId = r.body.client.id;
    expect(r.body.invitation).toMatchObject({ state: "waiting", delivery: "accepted" });
    const m = last("asha@northwind.example");
    const body = text(m);
    expect(subject(m)).toBe("Set up Northwind Research on SampBidX");
    for (const x of ["Asha Verma", "Northwind Research", "SampBidX", "Super Admin", "asha@northwind.example", "/activate?token=", "/login", "How to get started", "Link valid until", "Contact"]) expect(body).toContain(x);
    expect(body).not.toMatch(/temporary password|\{\{/i);
    // Neither the answer nor the database holds the secret.
    const token = tokenIn(m);
    expect(JSON.stringify(r.body)).not.toContain(token);
    expect(await prisma.activationLink.count({ where: { tokenHash: token } })).toBe(0);
    expect((await logOf("asha@northwind.example"))).toMatchObject({ status: "SENT", templateKey: "INVITE_PRIMARY_ADMIN", tenantId: orgId, bodyEnc: null, html: null, attempts: 1 });
  });
  it("nobody can sign in before activating; the link works once", async () => {
    const email = "asha@northwind.example";
    const token = tokenIn(last(email));
    expect(await look(token)).toMatchObject({ valid: true, email, role: "Super Admin", organisation: "Northwind Research" });
    expect((await agent(app).post("/auth/login").send({ email, password: PW })).status).toBe(401);
    expect((await choose(token, "short")).status).toBe(400);
    const both = await Promise.all([choose(token), choose(token)]);
    expect(both.map((x) => x.status).sort()).toEqual([200, 401]);
    expect(await look(token)).toEqual({ valid: false, reason: "used" });
    primary = await signIn(app, email, PW);
    expect((await primary.get("/auth/me")).body).toMatchObject({ level: "super", primary: true });
    const u = await prisma.user.findUniqueOrThrow({ where: { email } });
    expect(u.activatedAt && u.emailVerifiedAt).toBeTruthy();
    await app.get(SmtpService).processDue();
    expect(subject(last(email))).toBe("Your SampBidX account is active");
  });
  it("a further Super Admin, an Admin and a Member, each with their own text", async () => {
    const add = async (name: string, email: string, role: string) => { const r = await primary.post("/org/users").send({ name, email, role }); expect(r.status).toBe(201); expect(r.body.invitation.delivery).toBe("accepted"); expect(r.body).not.toHaveProperty("temporaryPassword"); return r.body.id as string; };
    await add("Sam Second", "sam@northwind.example", "SUPER_ADMIN");
    const adminId = await add("Ada Admin", "ada@northwind.example", "ADMIN");
    memberId = await add("Max Member", "max@northwind.example", "MEMBER");
    expect(subject(last("sam@northwind.example"))).toContain("Super Admin of Northwind Research");
    expect(subject(last("ada@northwind.example"))).toContain("Admin of Northwind Research");
    expect(text(last("max@northwind.example"))).toContain("as a <b>Member</b>");
    for (const e of ["sam", "ada", "max"]) expect(text(last(`${e}@northwind.example`))).toContain("Asha Verma (asha@northwind.example)");
    await prisma.user.update({ where: { id: adminId }, data: { manageScope: "ORG" } });
    admin = await accept("ada@northwind.example");
    expect((await admin.get("/auth/me")).body.level).toBe("admin");
    const dir1 = (await primary.get("/org/users?view=invited")).body;
    expect(dir1.items.map((x: { email: string }) => x.email).sort()).toEqual(["max@northwind.example", "sam@northwind.example"]);
    expect(dir1.items[0].invitation).toMatchObject({ state: "waiting", delivery: "accepted" });
  });
  it("a Member added by an Admin", async () => {
    const r = await admin.post("/org/users").send({ name: "Mia Member", email: "mia@northwind.example", role: "MEMBER" });
    expect(r.status).toBe(201);
    expect(text(last("mia@northwind.example"))).toContain("Ada Admin added you");
    const mia = await accept("mia@northwind.example");
    expect((await mia.get("/auth/me")).body.level).toBe("member");
    expect((await mia.post("/org/users").send({ name: "No Way", email: "no@northwind.example", role: "MEMBER" })).status).toBe(403);
  });
  it("two clicks create one account and send one e-mail", async () => {
    const send = () => primary.post("/org/users").send({ name: "Dora Double", email: "dora@northwind.example", role: "MEMBER" });
    const r = await Promise.all([send(), send(), send()]);
    expect(r.map((x) => x.status).sort()).toEqual([201, 400, 400]);
    expect(to("dora@northwind.example").length).toBe(1);
  });
  it("sending again replaces the link; two clicks send once", async () => {
    const old = tokenIn(last("max@northwind.example"));
    const again = () => primary.post(`/org/users/${memberId}/invitation/resend`);
    expect((await again()).status).toBe(429);
    await prisma.activationLink.updateMany({ where: { userId: memberId }, data: { createdAt: new Date(Date.now() - 120_000) } });
    const r = await Promise.all([again(), again()]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 429]);
    expect(to("max@northwind.example").length).toBe(2);
    expect(subject(last("max@northwind.example"))).toMatch(/new invitation/);
    expect(await look(old)).toEqual({ valid: false, reason: "replaced" });
    expect((await look(tokenIn(last("max@northwind.example")))).valid).toBe(true);
  });
  it("an expired link is refused, and the person is told once", async () => {
    const token = tokenIn(last("max@northwind.example"));
    await prisma.activationLink.updateMany({ where: { userId: memberId, revokedAt: null }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await look(token)).toEqual({ valid: false, reason: "expired" });
    expect((await choose(token)).status).toBe(401);
    const svc = app.get(ActivationService);
    expect(await svc.tellExpired()).toBe(1);
    expect(await svc.tellExpired()).toBe(0);
    await app.get(SmtpService).processDue();
    expect(subject(last("max@northwind.example"))).toBe("Your invitation to Northwind Research has expired");
    expect((await primary.get(`/org/users/${memberId}`)).body.invitation.state).toBe("expired");
  });
  it("withdrawing stops the link and frees the place", async () => {
    await prisma.activationLink.updateMany({ where: { userId: memberId }, data: { createdAt: new Date(Date.now() - 120_000) } });
    await primary.post(`/org/users/${memberId}/invitation/resend`);
    const token = tokenIn(last("max@northwind.example"));
    const before = (await primary.get("/org/capacity")).body.seats.active;
    expect((await primary.post(`/org/users/${memberId}/invitation/revoke`)).status).toBe(200);
    expect(await look(token)).toEqual({ valid: false, reason: "replaced" });
    expect((await primary.get("/org/capacity")).body.seats.active).toBe(before - 1);
    // Forgot password must not bring a withdrawn invitation back.
    const n = to("max@northwind.example").length;
    await agent(app).post("/auth/otp/request").send({ email: "max@northwind.example" });
    await agent(app).post("/auth/forgot-password").send({ email: "max@northwind.example" });
    expect(to("max@northwind.example").length).toBe(n);
    expect(await prisma.auditLog.count({ where: { tenantId: orgId, entityId: memberId, action: { in: ["user.created", "user.invited", "user.invitation_resent", "user.invitation_expired", "user.invitation_revoked"] } } })).toBe(6);
  });
  it("suspending and reactivating tells the person", async () => {
    const mia = await prisma.user.findUniqueOrThrow({ where: { email: "mia@northwind.example" } });
    await primary.post(`/org/users/${mia.id}/status`).send({ active: false });
    await app.get(SmtpService).processDue();
    expect(subject(last(mia.email))).toBe("Your SampBidX account is suspended");
    await primary.post(`/org/users/${mia.id}/status`).send({ active: true });
    await app.get(SmtpService).processDue();
    expect(subject(last(mia.email))).toBe("Your SampBidX account is active again");
    await signIn(app, mia.email, PW);
  });
  it("an administrator's password reset sends a link and ends the old password", async () => {
    const mia = await prisma.user.findUniqueOrThrow({ where: { email: "mia@northwind.example" } });
    const r = await primary.post(`/org/users/${mia.id}/reset-password`);
    expect(r.body.link.delivery).toBe("accepted");
    expect((await agent(app).post("/auth/login").send({ email: mia.email, password: PW })).status).toBe(401);
    expect(subject(last(mia.email))).toBe("Choose a new password for SampBidX");
    expect((await choose(tokenIn(last(mia.email)), "An0ther!Own-Words")).body).toEqual({ email: mia.email, activated: false });
    await signIn(app, mia.email, "An0ther!Own-Words");
  });
  it("forgot password works by e-mail", async () => {
    await agent(app).post("/auth/forgot-password").send({ email: "ada@northwind.example" });
    const body = text(last("ada@northwind.example"));
    const token = decodeURIComponent(/reset-password\?token=([^"&\s<)]+)/.exec(body)![1]);
    expect((await agent(app).post("/auth/password/reset").send({ resetToken: token, newPassword: "N3wer!Own-Words", confirmPassword: "N3wer!Own-Words" })).status).toBe(200);
    await signIn(app, "ada@northwind.example", "N3wer!Own-Words");
  });
});

describe("when the mail server fails", () => {
  let id = "";
  it("the account is still created and the reason is shown", async () => {
    mode = "refuse";
    const r = await owner.post("/console/clients").send({ name: "Contoso", slug: "contoso", planId, admin: { name: "Cora Contoso", email: "cora@contoso.example" } });
    id = r.body.client.id;
    expect(r.status).toBe(201);
    expect(r.body.invitation).toMatchObject({ state: "waiting", delivery: "failed" });
    expect(r.body.invitation.error).toMatch(/refused the recipient/);
    const log = (await owner.get("/console/email/messages?status=failed")).body;
    expect(log.items[0]).toMatchObject({ to: ["cora@contoso.example"], from: "mailer@platform.example", organisation: "Contoso", category: "New Super Admin invitation", status: "FAILED", retry: true, attempts: 1 });
    expect(log.items[0].smtpResponse).toMatch(/550/);
    // A refused recipient says nothing about the connection.
    expect((await owner.get("/console/email")).body.platformConnection.status).toBe("CONNECTED");
  });
  it("Retry sends a new link that works", async () => {
    mode = "ok";
    const f = (await owner.get("/console/email/messages?status=failed")).body.items[0];
    expect((await owner.post(`/console/email/messages/${f.id}/retry`)).body.ok).toBe(true);
    expect((await look(tokenIn(last("cora@contoso.example")))).valid).toBe(true);
    expect((await owner.get(`/console/clients/${id}`)).body.primaryAdmin.invitation).toMatchObject({ delivery: "accepted", resends: 1 });
  });
  it("a busy server is tried again by itself, without a second copy", async () => {
    mode = "busy";
    const r = await owner.post("/console/clients").send({ name: "Fabrikam", slug: "fabrikam", planId, admin: { name: "Finn Fabrikam", email: "finn@fabrikam.example" } });
    expect(r.body.invitation.delivery).toBe("pending");
    mode = "ok";
    await prisma.emailLog.updateMany({ where: { to: { has: "finn@fabrikam.example" } }, data: { nextAttemptAt: new Date(0) } });
    await app.get(SmtpService).processDue(); await app.get(SmtpService).processDue();
    expect(to("finn@fabrikam.example").length).toBe(1);
    expect((await logOf("finn@fabrikam.example"))).toMatchObject({ status: "SENT", attempts: 2 });
  });
  it("an earlier failure does not stop later password e-mails", async () => {
    await prisma.smtpConfig.updateMany({ where: { scope: "PLATFORM" }, data: { status: "ERROR", lastError: "old" } });
    expect(await app.get(SystemMailer).platformConfigured()).toBe(true);
    const n = to("asha@northwind.example").length;
    await agent(app).post("/auth/forgot-password").send({ email: "asha@northwind.example" });
    expect(to("asha@northwind.example").length).toBe(n + 1);
    expect((await owner.get("/console/email")).body.platformConnection.status).toBe("CONNECTED");
  });
  it("without any connection the old password keeps working and the state says so", async () => {
    await owner.delete("/console/email/platform-smtp");
    const r = await owner.post(`/console/clients/${(await prisma.tenant.findFirstOrThrow({ where: { slug: "northwind" } })).id}/primary-admin/reset-password`);
    expect(r.status).toBe(400);
    await signIn(app, "asha@northwind.example", PW);
    const c = await owner.post("/console/clients").send({ name: "Tailspin", slug: "tailspin", planId, admin: { name: "Tess Tailspin", email: "tess@tailspin.example" } });
    expect(c.body.invitation.error).toMatch(/No mail server|not configured/);
  });
  it("only the Console sees the platform's delivery log", async () => {
    const asha = await signIn(app, "asha@northwind.example", PW);
    expect((await asha.get("/console/email/messages")).status).toBe(403);
    expect((await agent(app).get("/console/email/messages")).status).toBe(401);
  });
});
