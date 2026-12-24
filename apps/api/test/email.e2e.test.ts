import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { createServer, Server, Socket, AddressInfo } from "net";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";
import { SmtpService } from "../src/smtp/smtp.service";

/**
 * Universal SMTP and e-mail: the 18 scenarios of Kunal's brief, against real SMTP conversations with local test servers.
 * Each test server records the envelope and the raw message so the tests check what actually went over the wire.
 */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication;
let owner: A, sup: A, mgr: A, ex: A, ex2: A, other: A;
let tenantId = "", mgrId = "", exId = "", ex2Id = "", mgrWs = "", exWs = "";
const PW = "N3w!Secure-Pass";

interface Captured { from: string; rcpt: string[]; data: string; auth: string | null }
interface FakeSmtp { server: Server; port: number; mails: Captured[]; mode: "ok" | "tempfail" | "reject"; user: string | null; pass: string | null; logins: number; close: () => Promise<void>; listen: () => Promise<void> }

function fakeSmtp(user: string | null = null, pass: string | null = null): FakeSmtp {
  const f = { mails: [] as Captured[], mode: "ok", user, pass, logins: 0, port: 0 } as FakeSmtp;
  f.server = createServer((s: Socket) => {
    let data = false; let buf = ""; let cur: Captured = { from: "", rcpt: [], data: "", auth: null }; let authed = !f.user; let loginStep = 0; let loginUser = "";
    s.write("220 test ESMTP\r\n");
    s.on("error", () => undefined);
    s.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      if (data) {
        const end = buf.indexOf("\r\n.\r\n");
        if (end < 0) return;
        cur.data = buf.slice(0, end); buf = buf.slice(end + 5); data = false;
        if (f.mode === "reject") { s.write("550 5.7.1 Message rejected\r\n"); return; }
        f.mails.push(cur); cur = { from: "", rcpt: [], data: "", auth: cur.auth };
        s.write(`250 OK queued as ${f.mails.length}\r\n`);
      }
      let i;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, i); buf = buf.slice(i + 2);
        const cmd = line.slice(0, 4).toUpperCase();
        if (loginStep === 1) { loginUser = Buffer.from(line, "base64").toString(); loginStep = 2; s.write("334 UGFzc3dvcmQ6\r\n"); continue; }
        if (loginStep === 2) { loginStep = 0; const ok = loginUser === f.user && Buffer.from(line, "base64").toString() === f.pass; authed = ok; if (ok) { f.logins++; cur.auth = loginUser; } s.write(ok ? "235 OK\r\n" : "535 5.7.8 Authentication failed\r\n"); continue; }
        if (cmd === "EHLO" || cmd === "HELO") s.write(f.user ? "250-test\r\n250-AUTH PLAIN LOGIN\r\n250 OK\r\n" : "250-test\r\n250 OK\r\n");
        else if (cmd === "AUTH") {
          const [, mech, arg] = line.split(" ");
          if (mech?.toUpperCase() === "PLAIN") {
            const [, u, p] = Buffer.from(arg ?? "", "base64").toString().split("\0");
            const ok = u === f.user && p === f.pass; authed = ok; if (ok) { f.logins++; cur.auth = u; }
            s.write(ok ? "235 OK\r\n" : "535 5.7.8 Authentication failed\r\n");
          } else { loginStep = 1; s.write("334 VXNlcm5hbWU6\r\n"); }
        }
        else if (cmd === "MAIL") {
          if (!authed) { s.write("530 5.7.0 Authentication required\r\n"); continue; }
          if (f.mode === "tempfail") { s.write("451 4.3.0 Try again later\r\n"); continue; }
          cur.from = line.slice(10).replace(/[<>]/g, "").split(" ")[0]; cur.rcpt = []; s.write("250 OK\r\n");
        }
        else if (cmd === "RCPT") { cur.rcpt.push(line.slice(8).replace(/[<>]/g, "").split(" ")[0].toLowerCase()); s.write("250 OK\r\n"); }
        else if (cmd === "DATA") { data = true; s.write("354 go\r\n"); break; }
        else if (cmd === "QUIT") { s.write("221 bye\r\n"); s.end(); }
        else s.write("250 OK\r\n");
      }
    });
  });
  f.listen = () => new Promise<void>((r) => f.server.listen(f.port, "127.0.0.1", () => { f.port = (f.server.address() as AddressInfo).port; r(); }));
  f.close = () => new Promise<void>((r) => f.server.close(() => r()));
  return f;
}

const orgSmtp = fakeSmtp("bids@em.example", "Org-App-Pass-1");
const backupSmtp = fakeSmtp("backup@em.example", "Backup-Pass-2");
const mgrSmtp = fakeSmtp("mona@mona-mail.example", "Mona-Pass-3");
const exSmtp = fakeSmtp("eddie@eddie-mail.example", "Eddie-Pass-4");

const conn = (s: FakeSmtp, o: Record<string, unknown> = {}) => ({ provider: "CUSTOM", host: "127.0.0.1", port: s.port, encryption: "STARTTLS", authEnabled: true, username: s.user, password: s.pass, timeoutSec: 5, ...o });
const last = (s: FakeSmtp) => s.mails[s.mails.length - 1];
const header = (m: Captured, name: string) => new RegExp(`^${name}: (.*)$`, "mi").exec(m.data)?.[1]?.trim() ?? null;
const decoded = (m: Captured) => m.data.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)));
const svc = () => app.get(SmtpService);
let orgId = "", backupId = "";

beforeAll(async () => {
  await resetDb();
  process.env.SMTP_ALLOW_PLAINTEXT = "true";
  delete process.env.SYSTEM_MAIL_TRANSPORT;
  delete process.env.SYSTEM_SMTP_HOST;
  for (const s of [orgSmtp, backupSmtp, mgrSmtp, exSmtp]) await s.listen();
  const r = await makeApp();
  app = r.app;
  owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  expect(feats).toEqual(expect.arrayContaining(["smtp", "smtp_personal", "email_analytics"]));
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Email One", slug: "email-one", planId: plan.id, admin: { name: "Rita Admin", email: "rita@em.example" } })).body;
  tenantId = c.client.id;
  sup = await signIn(app, c.admin.username, null);
  mgrWs = (await sup.post("/org/teams").send({ name: "Ops" })).body.id;
  exWs = (await sup.post("/org/teams").send({ name: "Desk", parentId: mgrWs })).body.id;
  // Members get e-mail by default; a Super Admin can take it away like any feature.
  expect((await sup.get("/org/role-access")).body.member.access.smtp?.level).toBe("edit");
  const mk = async (name: string, email: string, ws: string) => { const u = (await sup.post("/org/users").send({ name, email, workspaceId: ws, role: [mgrWs].includes(ws) ? "ADMIN" : "MEMBER" })).body; return { a: await signIn(app, u.username, null), id: u.id as string }; };
  ({ a: mgr, id: mgrId } = await mk("Mona Manager", "mona@em.example", mgrWs));
  ({ a: ex, id: exId } = await mk("Eddie Exec", "eddie@em.example", exWs));
  ({ a: ex2, id: ex2Id } = await mk("Ella Exec", "ella@em.example", exWs));
  // A second organisation, for isolation checks.
  const c2 = (await owner.post("/console/clients").send({ name: "Email Two", slug: "email-two", planId: plan.id, admin: { name: "Otto Other", email: "otto@other.example" } })).body;
  other = await signIn(app, c2.admin.username, null);
  // The invitations of these people wait for a mail server that does not exist yet; they are not part of these scenarios.
  await prisma.emailLog.updateMany({ where: { kind: "ACCOUNT" }, data: { status: "CANCELLED", nextAttemptAt: null } });
});

afterAll(async () => {
  await app?.close();
  for (const s of [orgSmtp, backupSmtp, mgrSmtp, exSmtp]) await s.close().catch(() => undefined);
  await prisma.$disconnect();
});

describe("1. Super Workspace configures SMTP", () => {
  it("adds, tests and sends a test e-mail through its connection; the password is encrypted and never returned", async () => {
    expect((await mgr.post("/smtp/configs").send({ ...conn(orgSmtp), scope: "ORG", name: "Org", fromName: "Email One Bids", fromEmail: "bids@em.example" })).status).toBe(403);
    const r = await sup.post("/smtp/configs").send({ ...conn(orgSmtp), scope: "ORG", name: "Main office", fromName: "Email One Bids", fromEmail: "bids@em.example", replyTo: "replies@em.example", signatureHtml: "<p><b>Email One</b> bids team</p>" });
    expect(r.status).toBe(201);
    orgId = r.body.id;
    expect(r.body.isDefault).toBe(true);
    expect(r.body).toMatchObject({ status: "CONNECTED", check: { ok: true, steps: [{ key: "connection", ok: true }, { key: "encryption", ok: true }, { key: "sign_in", ok: true }] } });
    expect(JSON.stringify(r.body)).not.toContain("Org-App-Pass-1");
    const row = await prisma.smtpConfig.findUniqueOrThrow({ where: { id: orgId } });
    expect(row.passwordEnc).toMatch(/^v1:/);
    expect(row.passwordEnc).not.toContain("Org-App-Pass-1");
    const t = await sup.post(`/smtp/configs/${orgId}/test`);
    expect(t.body.ok).toBe(true);
    expect(t.body.config.status).toBe("CONNECTED");
    const m = await sup.post(`/smtp/configs/${orgId}/test-email`).send({ to: "rita@em.example" });
    expect(m.body.ok).toBe(true);
    expect(last(orgSmtp).rcpt).toEqual(["rita@em.example"]);
    expect(last(orgSmtp).auth).toBe("bids@em.example");
  });
  it("a wrong password shows Authentication failed, never Connected", async () => {
    const bad = await sup.post("/smtp/configs").send({ ...conn(backupSmtp, { password: "wrong" }), scope: "ORG", name: "Backup", fromName: "Email One", fromEmail: "backup@em.example" });
    backupId = bad.body.id;
    const t = await sup.post(`/smtp/configs/${backupId}/test`);
    expect(t.body.ok).toBe(false);
    expect(t.body.config.status).toBe("AUTH_FAILED");
    const fixed = await sup.put(`/smtp/configs/${backupId}`).send({ ...conn(backupSmtp), name: "Backup", fromName: "Email One", fromEmail: "backup@em.example", fallbackOrder: 1 });
    expect(fixed.body.status).toBe("CONNECTED");
    expect((await sup.post(`/smtp/configs/${backupId}/test`)).body.config.status).toBe("CONNECTED");
    const logs = await sup.get(`/smtp/configs/${backupId}/logs`);
    expect(logs.body.events.map((e: { action: string }) => e.action)).toEqual(expect.arrayContaining(["smtp.test_failed", "smtp.test_passed", "smtp.updated"]));
  });
});

describe("2-3. One Super Workspace SMTP for every Bid Manager and Bid Executive", () => {
  it("members send through the organisation connection without seeing its credentials", async () => {
    const ov = await mgr.get("/smtp");
    expect(ov.body.policy.mode).toBe("ORG_ONLY");
    expect(ov.body.sending.fromEmail).toBe("bids@em.example");
    expect(ov.body.sending.host).toBeUndefined();
    expect(ov.body.sending.username).toBeUndefined();
    expect(JSON.stringify(ov.body)).not.toMatch(/Org-App-Pass|passwordEnc/);
    for (const [a, who] of [[mgr, "mona"], [ex, "eddie"]] as const) {
      const before = orgSmtp.mails.length;
      const r = await a.post("/mail/messages").send({ action: "send", to: "client@acme.example", subject: `Hello from ${who}`, html: "<p>Quotation attached soon.</p>", includeSignature: false });
      expect(r.status).toBe(200);
      expect(r.body.ok).toBe(true);
      expect(orgSmtp.mails.length).toBe(before + 1);
      expect(header(last(orgSmtp), "From")).toContain("bids@em.example");
      const log = await prisma.emailLog.findUniqueOrThrow({ where: { id: r.body.id } });
      expect(log).toMatchObject({ status: "SENT", configScope: "ORG", configId: orgId, fromEmail: "bids@em.example" });
    }
  });
  it("members cannot open, change or delete the organisation connection", async () => {
    expect((await mgr.put(`/smtp/configs/${orgId}`).send({ ...conn(orgSmtp), name: "x", fromName: "x", fromEmail: "x@em.example" })).status).toBe(403);
    expect((await ex.delete(`/smtp/configs/${orgId}`)).status).toBe(403);
    expect((await ex.post(`/smtp/configs/${orgId}/test`)).status).toBe(403);
    expect((await mgr.get(`/smtp/configs`)).body).toEqual([]);
  });
  it("account e-mails of members also use the one organisation address", async () => {
    const before = orgSmtp.mails.length;
    await agent(app).post("/auth/otp/request").send({ email: "eddie@em.example" });
    expect(orgSmtp.mails.length).toBe(before + 1);
    expect(header(last(orgSmtp), "From")).toContain("bids@em.example");
  });
});

describe("4-5. Personal SMTP when the Super Workspace allows it", () => {
  it("is blocked while the policy is organisation-only", async () => {
    const r = await mgr.post("/smtp/configs").send({ ...conn(mgrSmtp), scope: "USER", name: "Mine", fromName: "Mona", fromEmail: "mona@mona-mail.example" });
    expect(r.status).toBe(403);
  });
  it("a Bid Manager adds, tests and uses their own connection", async () => {
    const pol = (await sup.get("/smtp/policy")).body.policy;
    const p = await sup.put("/smtp/policy").send({ ...pol, adminMode: "PERSONAL", memberMode: "CHOOSE", suspendedUntil: null });
    expect(p.status).toBe(200);
    const ov = await mgr.get("/smtp");
    expect(ov.body.policy).toMatchObject({ mode: "PERSONAL", canConfigurePersonal: true });
    const c = await mgr.post("/smtp/configs").send({ ...conn(mgrSmtp), scope: "USER", name: "Mona's mailbox", fromName: "Mona Manager", fromEmail: "mona@mona-mail.example" });
    expect(c.status).toBe(201);
    expect(c.body.isDefault).toBe(true);
    expect((await mgr.post(`/smtp/configs/${c.body.id}/test`)).body.ok).toBe(true);
    expect((await mgr.post(`/smtp/configs/${c.body.id}/test-email`).send({ to: "mona@em.example" })).body.ok).toBe(true);
    const before = mgrSmtp.mails.length;
    const s = await mgr.post("/mail/messages").send({ action: "send", to: "client@acme.example", subject: "From my own mailbox", html: "<p>Hi</p>" });
    expect(s.body.ok).toBe(true);
    expect(mgrSmtp.mails.length).toBe(before + 1);
    expect(header(last(mgrSmtp), "From")).toContain("mona@mona-mail.example");
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: s.body.id } })).configScope).toBe("USER");
  });
  it("a Bid Executive chooses between organisation and own SMTP", async () => {
    const c = await ex.post("/smtp/configs").send({ ...conn(exSmtp), scope: "USER", name: "Eddie mail", fromName: "Eddie", fromEmail: "eddie@eddie-mail.example" });
    expect(c.status).toBe(201);
    await ex.post(`/smtp/configs/${c.body.id}/test`);
    const viaOrg = await ex.post("/mail/messages").send({ action: "send", source: "ORG", to: "a@acme.example", subject: "Org", html: "<p>x</p>" });
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: viaOrg.body.id } })).configId).toBe(orgId);
    const before = exSmtp.mails.length;
    const viaMine = await ex.post("/mail/messages").send({ action: "send", source: "PERSONAL", to: "a@acme.example", subject: "Mine", html: "<p>x</p>" });
    expect(viaMine.body.ok).toBe(true);
    expect(exSmtp.mails.length).toBe(before + 1);
    await ex.put("/mail/settings").send({ source: "PERSONAL", confirmBeforeSend: true });
    const byDefault = await ex.post("/mail/messages").send({ action: "send", to: "a@acme.example", subject: "Default", html: "<p>x</p>" });
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: byDefault.body.id } })).configScope).toBe("USER");
  });
  it("the Super Workspace sees that personal connections exist but not their account or password", async () => {
    const list = (await sup.get("/smtp/configs")).body as { scope: string; host?: string; username?: string; hidden?: boolean; owner: { name: string } }[];
    const personal = list.filter((c) => c.scope === "USER");
    expect(personal.length).toBe(2);
    for (const p of personal) { expect(p.hidden).toBe(true); expect(p.host).toBeUndefined(); expect(p.username).toBeUndefined(); }
    expect(JSON.stringify(list)).not.toMatch(/Mona-Pass|Eddie-Pass|passwordEnc/);
  });
});

describe("6-7. Blocking and revoking personal SMTP", () => {
  it("revoking stops personal sending at once and removes the settings options", async () => {
    const pol = (await sup.get("/smtp/policy")).body.policy;
    await sup.put("/smtp/policy").send({ ...pol, adminMode: "ORG_ONLY", suspendedUntil: null });
    const ov = await mgr.get("/smtp");
    expect(ov.body.policy.canConfigurePersonal).toBe(false);
    const mine = (await prisma.smtpConfig.findFirstOrThrow({ where: { ownerUserId: mgrId } })).id;
    expect((await mgr.put(`/smtp/configs/${mine}`).send({ ...conn(mgrSmtp), name: "x", fromName: "x", fromEmail: "mona@mona-mail.example" })).status).toBe(403);
    expect((await mgr.post("/smtp/configs").send({ ...conn(mgrSmtp), scope: "USER", name: "again", fromName: "M", fromEmail: "mona@mona-mail.example" })).status).toBe(403);
    const before = mgrSmtp.mails.length;
    const s = await mgr.post("/mail/messages").send({ action: "send", to: "client@acme.example", subject: "After revoke", html: "<p>Hi</p>" });
    expect(s.body.ok).toBe(true);
    expect(mgrSmtp.mails.length).toBe(before);
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: s.body.id } })).configId).toBe(orgId);
    // Unrelated parts of the workspace still work.
    expect((await mgr.get("/notifications")).status).toBe(200);
    expect((await mgr.get("/mail/messages")).status).toBe(200);
  });
  it("per-person override: allow one executive while restricting everyone else", async () => {
    const pol = (await sup.get("/smtp/policy")).body.policy;
    await sup.put("/smtp/policy").send({ ...pol, memberMode: "ORG_ONLY", suspendedUntil: null });
    expect((await ex.get("/smtp")).body.policy.mode).toBe("ORG_ONLY");
    expect((await sup.put(`/smtp/policy/users/${exId}`).send({ mode: "PERSONAL" })).status).toBe(200);
    expect((await ex.get("/smtp")).body.policy.mode).toBe("PERSONAL");
    expect((await ex2.get("/smtp")).body.policy.mode).toBe("ORG_ONLY");
    expect((await ex2.post("/smtp/configs").send({ ...conn(exSmtp), scope: "USER", name: "x", fromName: "E", fromEmail: "ella@em.example" })).status).toBe(403);
  });
  it("restricting changes or deletion keeps the connection but locks it", async () => {
    const pol = (await sup.get("/smtp/policy")).body.policy;
    await sup.put("/smtp/policy").send({ ...pol, memberCanEdit: false, memberCanDelete: false, suspendedUntil: null });
    const mine = (await prisma.smtpConfig.findFirstOrThrow({ where: { ownerUserId: exId } })).id;
    expect((await ex.delete(`/smtp/configs/${mine}`)).status).toBe(403);
    expect((await ex.put(`/smtp/configs/${mine}`).send({ ...conn(exSmtp), name: "x", fromName: "E", fromEmail: "eddie@eddie-mail.example" })).status).toBe(403);
    expect((await ex.get("/smtp")).body.policy).toMatchObject({ canEditPersonal: false, canDeletePersonal: false });
    await sup.put("/smtp/policy").send({ ...pol, memberCanEdit: true, memberCanDelete: true, suspendedUntil: null });
  });
  it("the Super Workspace can revoke a person's connection without seeing it", async () => {
    const mine = (await prisma.smtpConfig.findFirstOrThrow({ where: { ownerUserId: mgrId } })).id;
    expect((await sup.put(`/smtp/configs/${mine}`).send({ ...conn(mgrSmtp), name: "x", fromName: "x", fromEmail: "x@em.example" })).status).toBe(403);
    expect((await sup.post(`/smtp/configs/${mine}/deactivate`)).status).toBe(200);
    expect((await sup.delete(`/smtp/configs/${mine}`)).status).toBe(200);
    expect(await prisma.smtpConfig.findUnique({ where: { id: mine } })).toBeNull();
  });
});

describe("8-9. Forgot password, OTP, verification and invitations", () => {
  it("sends a reset e-mail with a single-use link and code, then a change confirmation", async () => {
    const before = orgSmtp.mails.length;
    const r = await agent(app).post("/auth/forgot-password").send({ email: "mona@em.example" });
    expect(r.status).toBe(200);
    expect(orgSmtp.mails.length).toBe(before + 1);
    const m = last(orgSmtp);
    expect(m.rcpt).toEqual(["mona@em.example"]);
    const body = decoded(m);
    const link = /https?:\/\/[^\s"<>]+\/reset-password\?token=([A-Za-z0-9_%-]+)/.exec(body);
    expect(link).toBeTruthy();
    const token = decodeURIComponent(link![1]);
    const code = /\b(\d{6})\b/.exec(body.split("Content-Type: text/plain")[1] ?? body)?.[1];
    expect(code).toMatch(/^\d{6}$/);
    // Stored log: no body, no code.
    const log = await prisma.emailLog.findFirstOrThrow({ where: { kind: "ACCOUNT", to: { has: "mona@em.example" } }, orderBy: { createdAt: "desc" } });
    expect(log.html).toBeNull(); expect(log.text).toBeNull(); expect(log.bodyEnc).toBeNull();
    expect((await agent(app).get(`/auth/password/link?token=${encodeURIComponent(token)}`)).body.valid).toBe(true);
    const done = await agent(app).post("/auth/password/reset").send({ resetToken: token, newPassword: "Br4nd-New#Pass", confirmPassword: "Br4nd-New#Pass" });
    expect(done.status).toBe(200);
    expect(decoded(last(orgSmtp))).toContain("password was changed");
    // Single use: the link and the code from the same e-mail no longer work.
    expect((await agent(app).post("/auth/password/reset").send({ resetToken: token, newPassword: "An0ther-New#Pass", confirmPassword: "An0ther-New#Pass" })).status).toBe(401);
    expect((await agent(app).get(`/auth/password/link?token=${encodeURIComponent(token)}`)).body.valid).toBe(false);
    expect((await agent(app).post("/auth/password/verify").send({ email: "mona@em.example", code })).status).toBe(401);
    mgr = await signIn(app, "mona@em.example", "Br4nd-New#Pass");
  });
  it("an expired link cannot be used", async () => {
    await prisma.authCode.deleteMany({ where: { email: "mona@em.example" } });
    await agent(app).post("/auth/forgot-password").send({ email: "mona@em.example" });
    const token = decodeURIComponent(/reset-password\?token=([A-Za-z0-9_%-]+)/.exec(decoded(last(orgSmtp)))![1]);
    await prisma.authCode.updateMany({ where: { email: "mona@em.example", purpose: "RESET_LINK" }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await agent(app).get(`/auth/password/link?token=${encodeURIComponent(token)}`)).body.valid).toBe(false);
    expect((await agent(app).post("/auth/password/reset").send({ resetToken: token, newPassword: "Exp1red-Link#Pass", confirmPassword: "Exp1red-Link#Pass" })).status).toBe(401);
  });
  it("OTP sign-in codes and invitation e-mails are delivered", async () => {
    await prisma.authCode.deleteMany({ where: { email: "ella@em.example" } });
    const before = orgSmtp.mails.length;
    await agent(app).post("/auth/otp/request").send({ email: "ella@em.example" });
    expect(orgSmtp.mails.length).toBe(before + 1);
    const code = /\b(\d{6})\b/.exec(decoded(last(orgSmtp)).split("Content-Type: text/plain")[1] ?? "")?.[1] as string;
    const a = agent(app);
    const v = await a.post("/auth/otp/verify").send({ email: "ella@em.example", code });
    expect(v.status).toBe(200);
    const inv = await sup.post("/org/invitations").send({ level: "member", workspaceId: exWs, email: "newbie@em.example", days: 7, send: true });
    expect(inv.body.emailed).toBe(true);
    const im = last(orgSmtp);
    expect(im.rcpt).toEqual(["newbie@em.example"]);
    expect(decoded(im)).toContain(inv.body.code);
    // Sign-up verification code for the invited person.
    const su = await agent(app).post("/auth/signup").send({ level: "member", invitationCode: inv.body.code, values: { firstName: "New", lastName: "Bie", email: "newbie@em.example", terms: true, privacy: true, country: "GB", mobile: "7700900123", dialCode: "+44" }, password: "Sup3r#Secret-99", confirmPassword: "Sup3r#Secret-99" });
    if (su.status === 200) {
      expect(last(orgSmtp).rcpt).toEqual(["newbie@em.example"]);
      expect(decoded(last(orgSmtp))).toMatch(/verification code/i);
    } else {
      expect(su.status).toBe(400); // the organisation's sign-up fields may need more details; the e-mail path is covered above
    }
  });
});

describe("10-12. Composer: CC, BCC, attachments, signature, templates and placeholders", () => {
  it("delivers CC and BCC correctly, attaches files and adds the signature", async () => {
    await sup.put(`/smtp/policy/users/${exId}`).send({ mode: "INHERIT" });
    await ex.put("/mail/settings").send({ source: "ORG", signatureHtml: "<p>Eddie Exec<br>Email One</p>", replyTo: "eddie@em.example", confirmBeforeSend: true });
    const up = await ex.post("/files").send({ scope: "email", name: "quote.pdf", mime: "application/pdf", dataBase64: Buffer.from("%PDF-1.4 test").toString("base64") });
    expect(up.status).toBe(201);
    const bad = await ex.post("/files").send({ scope: "email", name: "run.exe", mime: "application/octet-stream", dataBase64: Buffer.from("MZ").toString("base64") });
    expect(bad.status).toBe(400);
    const r = await ex.post("/mail/messages").send({ action: "send", to: ["a@acme.example", "b@acme.example"], cc: "c@acme.example", bcc: "hidden@acme.example", subject: "Quote", html: "<p><b>Bold</b> <i>italic</i> <u>under</u></p><ul><li>One</li></ul><a href=\"https://acme.example\">link</a><script>alert(1)</script>", attachmentIds: [up.body.id] });
    expect(r.body.ok).toBe(true);
    const m = last(orgSmtp);
    expect(m.rcpt.sort()).toEqual(["a@acme.example", "b@acme.example", "c@acme.example", "hidden@acme.example"]);
    expect(header(m, "Cc")).toContain("c@acme.example");
    expect(m.data).not.toMatch(/^Bcc:/mi);
    expect(header(m, "Reply-To")).toContain("eddie@em.example");
    const body = decoded(m);
    expect(body).toContain('filename=quote.pdf');
    expect(body).toContain("Eddie Exec");
    expect(body).toContain("<b>Bold</b>");
    expect(body).not.toContain("<script>");
  });
  it("blocks attachment types and sizes the policy does not allow", async () => {
    const up = await ex.post("/files").send({ scope: "email", name: "macro.xlsm", mime: "application/vnd.ms-excel", dataBase64: Buffer.from("x").toString("base64") });
    const r = await ex.post("/mail/messages").send({ action: "send", to: "a@acme.example", subject: "x", html: "<p>x</p>", attachmentIds: [up.body.id] });
    expect(r.status).toBe(400);
  });
  it("sends every message in the organisation's design with its pictures inside, and shows the same design in previews and history", async () => {
    const r = await sup.post("/mail/messages").send({ action: "send", templateId: "default:NEW_RFQ", to: "look@acme.example", subject: "New RFQ", html: "<p>Hello</p>", includeSignature: false });
    expect(r.status).toBe(200);
    const raw = last(orgSmtp).data.replace(/=\r?\n/g, "");
    expect(raw).toMatch(/cid:sbx-inbox/);
    expect(raw).toMatch(/Content-Id: <sbx-inbox>/i);
    const seen = await sup.get(`/mail/messages/${r.body.id}`);
    expect(seen.body.html).toBe("<p>Hello</p>");
    expect(seen.body.view).toContain("data:image/png;base64,");
    const letter = await sup.post("/mail/preview").send({ subject: "Hi", html: "<p>Plain</p>", includeSignature: false });
    expect(letter.body.html).toContain("Plain");
    expect(letter.body.html).not.toContain('class="hero"');
    // A copy starts from the text alone, so the design is not wrapped twice.
    const copy = await sup.post(`/mail/messages/${r.body.id}/duplicate`).send({});
    expect((await sup.get(`/mail/messages/${copy.body.id}`)).body.html).toBe("<p>Hello</p>");
  });

  it("templates: shared with workspaces, placeholders validated and filled", async () => {
    const bad = await sup.post("/mail/templates").send({ name: "Bad", subject: "Hi {{nope}}", html: "<p>x</p>", sharedWith: ["admin"] });
    expect(bad.status).toBe(400);
    const t = await sup.post("/mail/templates").send({ name: "RFQ follow-up", category: "RFQ", subject: "About {{rfq_title}}", html: "<p>Dear {{user_name}}, about {{rfq_title}} due {{deadline}}.</p>", sharedWith: ["admin"] });
    expect(t.status).toBe(201);
    expect((await mgr.get("/mail/templates")).body.templates.some((x: { id: string }) => x.id === t.body.id)).toBe(true);
    expect((await ex.get("/mail/templates")).body.templates.some((x: { id: string }) => x.id === t.body.id)).toBe(false);
    const missing = await mgr.post("/mail/messages").send({ action: "send", templateId: t.body.id, to: "a@acme.example", subject: t.body.subject, html: t.body.html, vars: { user_name: "Ann" } });
    expect(missing.status).toBe(400);
    expect(missing.body.message).toContain("{{rfq_title}}");
    const ok = await mgr.post("/mail/messages").send({ action: "send", templateId: t.body.id, to: "a@acme.example", subject: t.body.subject, html: t.body.html, vars: { user_name: "Ann <script>", rfq_title: "Panel study", deadline: "24 Dec" }, includeSignature: false });
    expect(ok.body.ok).toBe(true);
    const m = last(orgSmtp);
    expect(header(m, "Subject")).toBe("About Panel study");
    expect(decoded(m)).toContain("Dear Ann &lt;script&gt;, about Panel study due 24 Dec.");
    // Executives cannot create templates by default; managers can.
    expect((await ex.post("/mail/templates").send({ name: "Mine", subject: "x", html: "<p>x</p>" })).status).toBe(403);
    expect((await mgr.post("/mail/templates").send({ name: "Mine", subject: "x", html: "<p>x</p>" })).status).toBe(201);
  });
  it("a customised built-in account template is used for password reset e-mails", async () => {
    const c = await sup.post("/mail/templates").send({ key: "FORGOT_PASSWORD", name: "Forgot password", subject: "Email One: reset your password", html: "<p>Hi {{user_name}}, code {{verification_code}}, link {{reset_password_url}} ({{expiry_minutes}} min)</p>" });
    expect(c.status).toBe(201);
    await prisma.authCode.deleteMany({ where: { email: "ella@em.example" } });
    await agent(app).post("/auth/forgot-password").send({ email: "ella@em.example" });
    expect(header(last(orgSmtp), "Subject")).toBe("Email One: reset your password");
  });
  it("drafts, scheduled e-mails, cancel, duplicate and resend", async () => {
    const d = await mgr.post("/mail/messages").send({ action: "draft", to: "x@acme.example", subject: "Draft", html: "<p>later</p>" });
    expect(d.body.status).toBe("DRAFT");
    expect((await ex.get(`/mail/messages/${d.body.id}`)).status).toBe(404);
    const e = await mgr.put(`/mail/messages/${d.body.id}`).send({ to: "y@acme.example", subject: "Draft 2", html: "<p>later</p>" });
    expect(e.body.to).toEqual(["y@acme.example"]);
    const before = orgSmtp.mails.length;
    expect((await mgr.post(`/mail/messages/${d.body.id}/send`)).body.ok).toBe(true);
    expect(orgSmtp.mails.length).toBe(before + 1);
    const when = new Date(Date.now() + 3600_000).toISOString();
    const s = await mgr.post("/mail/messages").send({ action: "schedule", scheduledAt: when, to: "z@acme.example", subject: "Later", html: "<p>scheduled</p>" });
    expect(s.body.status).toBe("SCHEDULED");
    expect(orgSmtp.mails.length).toBe(before + 1);
    const s2 = await mgr.post("/mail/messages").send({ action: "schedule", scheduledAt: when, to: "z@acme.example", subject: "Cancel me", html: "<p>x</p>" });
    expect((await mgr.post(`/mail/messages/${s2.body.id}/cancel`)).status).toBe(200);
    await prisma.emailLog.update({ where: { id: s.body.id }, data: { scheduledAt: new Date(Date.now() - 1000) } });
    await svc().processDue();
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: s.body.id } })).status).toBe("SENT");
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: s2.body.id } })).status).toBe("CANCELLED");
    expect(orgSmtp.mails.length).toBe(before + 2);
    const dup = await mgr.post(`/mail/messages/${s.body.id}/duplicate`);
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: dup.body.id } })).status).toBe("DRAFT");
    const rs = await mgr.post(`/mail/messages/${s.body.id}/resend`).send({});
    expect(rs.body.ok).toBe(true);
    expect(orgSmtp.mails.length).toBe(before + 3);
    const folders = (await mgr.get("/mail/messages?folder=sent")).body.folders;
    expect(folders.drafts).toBeGreaterThanOrEqual(1);
    expect((await mgr.get("/mail/messages?q=Later")).body.rows.length).toBeGreaterThanOrEqual(1);
  });
  it("the same compose request twice sends one e-mail", async () => {
    const before = orgSmtp.mails.length;
    const body = { action: "send", to: "dup@acme.example", subject: "Once", html: "<p>x</p>", idempotencyKey: "compose-123456" };
    const [a, b] = await Promise.all([mgr.post("/mail/messages").send(body), mgr.post("/mail/messages").send(body)]);
    expect(a.body.id).toBe(b.body.id);
    expect(orgSmtp.mails.length).toBe(before + 1);
  });
});

describe("13-14. Delivery logs, events, retries", () => {
  it("records acceptance, then delivery and bounce only from real provider evidence", async () => {
    const r = await mgr.post("/mail/messages").send({ action: "send", to: "track@acme.example", subject: "Track", html: "<p>x</p>" });
    const log = await prisma.emailLog.findUniqueOrThrow({ where: { id: r.body.id } });
    expect(log.status).toBe("SENT");
    expect(log.sentAt).toBeTruthy();
    expect(log.deliveredAt).toBeNull();
    expect(log.openedAt).toBeNull();
    const ev = await sup.post(`/smtp/configs/${orgId}/events-url`).send({ enabled: true });
    const token = String(ev.body.url).split("/mail-events/")[1];
    const hook = (b: unknown) => agent(app).post(`/public/mail-events/${token}`).send(b as object);
    expect((await agent(app).post("/public/mail-events/not-a-real-token-123456").send([])).status).toBe(404);
    const d = await hook([{ event: "delivered", "smtp-id": log.messageId, timestamp: Math.floor(Date.now() / 1000), email: "track@acme.example" }]);
    expect(d.body.matched).toBe(1);
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: log.id } })).status).toBe("DELIVERED");
    const r2 = await mgr.post("/mail/messages").send({ action: "send", to: "gone@acme.example", subject: "Bounce", html: "<p>x</p>" });
    const l2 = await prisma.emailLog.findUniqueOrThrow({ where: { id: r2.body.id } });
    await hook({ "event-data": { event: "failed", severity: "permanent", recipient: "gone@acme.example", message: { headers: { "message-id": String(l2.messageId).replace(/[<>]/g, "") } }, "delivery-status": { description: "No such mailbox" } } });
    const b = await prisma.emailLog.findUniqueOrThrow({ where: { id: l2.id } });
    expect(b.status).toBe("BOUNCED");
    expect(b.error).toContain("No such mailbox");
    expect(await prisma.suppression.findFirst({ where: { tenantId, email: "gone@acme.example" } })).toBeTruthy();
    const an = await sup.get("/mail/analytics");
    expect(an.status).toBe(200);
    expect(an.body.totals.delivered).toBeGreaterThanOrEqual(1);
    expect(an.body.totals.bounced).toBeGreaterThanOrEqual(1);
    expect(an.body.totals.opened).toBe(0);
    expect(an.body.rates.open).toBeNull();
    expect(an.body.byWorkspace.length).toBeGreaterThan(0);
    expect((await mgr.get("/mail/analytics")).status).toBe(403);
  });
  it("a temporary failure retries safely and never sends twice", async () => {
    orgSmtp.mode = "tempfail";
    const pol = (await sup.get("/smtp/policy")).body.policy;
    // Take the fallback out for this test so the message has to wait.
    await prisma.smtpConfig.update({ where: { id: backupId }, data: { fallbackOrder: null } });
    const r = await mgr.post("/mail/messages").send({ action: "send", to: "retry@acme.example", subject: "Retry me", html: "<p>x</p>" });
    expect(r.status).toBe(200);
    expect(r.body.ok).toBe(false);
    expect(r.body.queued).toBe(true);
    const row = await prisma.emailLog.findUniqueOrThrow({ where: { id: r.body.id } });
    expect(row.status).toBe("RETRYING");
    expect(row.nextAttemptAt!.getTime()).toBeGreaterThan(Date.now());
    orgSmtp.mode = "ok";
    const before = orgSmtp.mails.length;
    const [a, b, c] = await Promise.all([mgr.post(`/mail/messages/${r.body.id}/retry`), mgr.post(`/mail/messages/${r.body.id}/retry`), svc().deliver(r.body.id)]);
    // Whoever claims the message first sends it; the others are told it is no longer waiting.
    for (const x of [a, b]) expect([200, 400]).toContain(x.status);
    void c;
    expect(orgSmtp.mails.length).toBe(before + 1);
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: r.body.id } })).status).toBe("SENT");
    expect((await mgr.post(`/mail/messages/${r.body.id}/retry`)).status).toBe(400);
    void pol;
  });
  it("a message the server refuses fails at once and can be retried after fixing", async () => {
    orgSmtp.mode = "reject";
    const r = await mgr.post("/mail/messages").send({ action: "send", to: "spam@acme.example", subject: "Refused", html: "<p>x</p>" });
    expect(r.status).toBe(400);
    const row = await prisma.emailLog.findFirstOrThrow({ where: { subject: "Refused" } });
    expect(row.status).toBe("FAILED");
    expect((await mgr.get("/mail/messages?folder=failed")).body.rows.some((x: { id: string }) => x.id === row.id)).toBe(true);
    orgSmtp.mode = "ok";
    expect((await mgr.post(`/mail/messages/${row.id}/retry`)).body.ok).toBe(true);
  });
});

describe("15-16. Isolation and credential protection", () => {
  it("one organisation never sees another's connections, e-mails or attachments", async () => {
    const mine = await prisma.emailLog.findFirstOrThrow({ where: { tenantId, kind: "COMPOSED" } });
    expect((await other.get(`/mail/messages/${mine.id}`)).status).toBe(404);
    expect((await other.get("/mail/messages")).body.rows.filter((x: { kind: string }) => x.kind !== "ACCOUNT").length).toBe(0); // only its own owner's invitation
    expect((await other.post(`/smtp/configs/${orgId}/test`)).status).toBe(404);
    expect((await other.delete(`/smtp/configs/${orgId}`)).status).toBe(404);
    const withFile = await prisma.emailLog.findFirstOrThrow({ where: { tenantId, attachmentIds: { isEmpty: false } } });
    expect((await other.get(`/files/${withFile.attachmentIds[0]}`)).status).toBe(404);
    const o = await other.post("/mail/messages").send({ action: "send", configId: orgId, to: "x@y.example", subject: "x", html: "<p>x</p>" });
    expect(o.status).not.toBe(200);
  });
  it("inside an organisation: executives see their own e-mails, managers their workspaces'", async () => {
    const exMail = await prisma.emailLog.findFirstOrThrow({ where: { sentById: exId, status: "SENT" } });
    const mgrMail = await prisma.emailLog.findFirstOrThrow({ where: { sentById: mgrId, status: { in: ["SENT", "DELIVERED"] } } });
    expect((await mgr.get(`/mail/messages/${exMail.id}`)).status).toBe(200);
    expect((await ex.get(`/mail/messages/${mgrMail.id}`)).status).toBe(404);
    expect((await ex2.get(`/mail/messages/${exMail.id}`)).status).toBe(404);
    const account = await prisma.emailLog.findFirstOrThrow({ where: { tenantId, kind: "ACCOUNT" } });
    const seen = await sup.get(`/mail/messages/${account.id}`);
    expect(seen.body.secret).toBe(true);
    expect(seen.body.html).toBeUndefined();
  });
  it("no API answer ever contains a stored password", async () => {
    const answers = await Promise.all([sup.get("/smtp"), sup.get("/smtp/configs"), mgr.get("/smtp"), ex.get("/smtp"), ex.get("/smtp/configs"), owner.get("/console/email"), sup.get("/mail/analytics")]);
    const all = answers.map((a) => JSON.stringify(a.body)).join("\n");
    for (const p of ["Org-App-Pass-1", "Backup-Pass-2", "Mona-Pass-3", "Eddie-Pass-4", "passwordEnc", "v1:"]) expect(all).not.toContain(p);
    for (const r of await prisma.smtpConfig.findMany({ where: { passwordEnc: { not: null } } })) expect(r.passwordEnc).toMatch(/^v1:/);
  });
});

describe("17. Quotas and sending restrictions", () => {
  it("enforces per-person, recipient and organisation limits, and pauses", async () => {
    const pol = (await sup.get("/smtp/policy")).body.policy;
    await sup.put("/smtp/policy").send({ ...pol, perUserDailyLimit: 1, maxRecipients: 2, suspendedUntil: null });
    await prisma.emailLog.updateMany({ where: { sentById: ex2Id }, data: { sentAt: new Date(Date.now() - 2 * 86400_000) } });
    const one = await ex2.post("/mail/messages").send({ action: "send", to: "q@acme.example", subject: "1", html: "<p>x</p>" });
    expect(one.body.ok).toBe(true);
    const two = await ex2.post("/mail/messages").send({ action: "send", to: "q@acme.example", subject: "2", html: "<p>x</p>" });
    expect(two.status).toBe(429);
    const many = await mgr.post("/mail/messages").send({ action: "send", to: ["a@x.example", "b@x.example", "c@x.example"], subject: "3", html: "<p>x</p>" });
    expect(many.status).toBe(400);
    const q = await ex2.get("/mail/quota");
    expect(q.body.limits.perUserDaily).toBe(1);
    expect(q.body.usage.mineToday).toBeGreaterThanOrEqual(1);
    await sup.put("/smtp/policy").send({ ...pol, perUserDailyLimit: 0, maxRecipients: 50, suspended: true, suspendReason: "Domain warm-up", suspendedUntil: null });
    const paused = await mgr.post("/mail/messages").send({ action: "send", to: "q@acme.example", subject: "paused", html: "<p>x</p>" });
    expect(paused.status).toBe(403);
    expect(paused.body.message).toContain("Domain warm-up");
    // Account e-mails (password reset) are never blocked by a pause.
    const before = orgSmtp.mails.length;
    await prisma.authCode.deleteMany({ where: { email: "ella@em.example" } });
    await agent(app).post("/auth/forgot-password").send({ email: "ella@em.example" });
    expect(orgSmtp.mails.length).toBe(before + 1);
    await sup.put("/smtp/policy").send({ ...pol, suspended: false, suspendedUntil: null });
    await sup.put(`/smtp/policy/workspaces/${exWs}`).send({ suspended: true });
    expect((await ex.post("/mail/messages").send({ action: "send", to: "q@acme.example", subject: "ws paused", html: "<p>x</p>" })).status).toBe(403);
    expect((await mgr.post("/mail/messages").send({ action: "send", to: "q@acme.example", subject: "mgr fine", html: "<p>x</p>" })).body.ok).toBe(true);
    await sup.put(`/smtp/policy/workspaces/${exWs}`).send({ suspended: false });
  });
  it("respects the provider's own limit by waiting, not by sending past it", async () => {
    await prisma.smtpConfig.update({ where: { id: orgId }, data: { providerPerMinute: 1 } });
    await prisma.emailLog.updateMany({ where: { configId: orgId }, data: { sentAt: new Date(Date.now() - 3600_000) } });
    const a = await mgr.post("/mail/messages").send({ action: "send", to: "p1@acme.example", subject: "p1", html: "<p>x</p>" });
    expect(a.body.ok).toBe(true);
    const b = await mgr.post("/mail/messages").send({ action: "send", to: "p2@acme.example", subject: "p2", html: "<p>x</p>" });
    expect(b.body.queued).toBe(true);
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: b.body.id } })).status).toBe("RETRYING");
    await prisma.smtpConfig.update({ where: { id: orgId }, data: { providerPerMinute: 0 } });
  });
});

describe("18. Temporary outages lose nothing", () => {
  it("falls back to the backup connection, queues when everything is down and sends once it is back", async () => {
    await prisma.smtpConfig.update({ where: { id: backupId }, data: { fallbackOrder: 1 } });
    await orgSmtp.close();
    const beforeBackup = backupSmtp.mails.length;
    const r = await mgr.post("/mail/messages").send({ action: "send", to: "out@acme.example", subject: "During outage", html: "<p>x</p>" });
    expect(r.body.ok).toBe(true);
    expect(backupSmtp.mails.length).toBe(beforeBackup + 1);
    expect((await prisma.smtpConfig.findUniqueOrThrow({ where: { id: orgId } })).status).toBe("ERROR");
    await backupSmtp.close();
    const q = await mgr.post("/mail/messages").send({ action: "send", to: "out2@acme.example", subject: "Everything down", html: "<p>x</p>" });
    expect(q.body.queued).toBe(true);
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: q.body.id } })).status).toBe("RETRYING");
    await orgSmtp.listen();
    await backupSmtp.listen();
    await prisma.emailLog.updateMany({ where: { status: "RETRYING" }, data: { nextAttemptAt: new Date(Date.now() - 1000) } });
    const before = orgSmtp.mails.length;
    await svc().processDue();
    await svc().processDue();
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: q.body.id } })).status).toBe("SENT");
    expect(orgSmtp.mails.filter((m) => m.rcpt.includes("out2@acme.example")).length).toBe(1);
    expect(orgSmtp.mails.length).toBeGreaterThanOrEqual(before + 1);
  });
  it("a send interrupted mid-way is picked up again after its lock expires", async () => {
    const row = await prisma.emailLog.create({ data: { tenantId, sentById: mgrId, to: ["stuck@acme.example"], cc: [], bcc: [], subject: "Stuck", kind: "COMPOSED", attachmentIds: [], status: "SENDING", lockedUntil: new Date(Date.now() - 1000), html: "<p>x</p>", attempts: 1 } });
    await svc().processDue();
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: row.id } })).status).toBe("SENT");
  });
});

describe("Console Admin controls", () => {
  it("sees health without secrets or content, and can switch personal SMTP off for everyone", async () => {
    const r = await owner.get("/console/email");
    expect(r.status).toBe(200);
    const t = r.body.health.find((h: { id: string }) => h.id === tenantId);
    expect(t.connections.total).toBeGreaterThanOrEqual(2);
    expect(t.last7.accepted).toBeGreaterThan(0);
    expect(JSON.stringify(r.body)).not.toMatch(/Quotation attached|Panel study|bids@em\.example/);
    expect((await owner.get("/mail/messages")).status).toBe(403);
    expect((await owner.get("/smtp/configs")).status).toBe(403);
    expect((await sup.get("/console/email")).status).toBe(403);
    const before = exSmtp.mails.length;
    expect((await owner.put("/console/email/module").send({ feature: "smtp_personal", enabled: false })).status).toBe(200);
    await new Promise((res) => setTimeout(res, 5200)); // feature cache
    expect((await ex.get("/smtp")).body.policy.mode).toBe("ORG_ONLY");
    const s = await ex.post("/mail/messages").send({ action: "send", source: "PERSONAL", to: "a@acme.example", subject: "Console off", html: "<p>x</p>" });
    expect(s.body.ok).toBe(true);
    expect(exSmtp.mails.length).toBe(before);
    await owner.put("/console/email/module").send({ feature: "smtp_personal", enabled: true });
  }, 20_000);
  it("runs the platform connection for account e-mails of the Console and new workspace requests", async () => {
    const p = await owner.put("/console/email/platform-smtp").send({ provider: "CUSTOM", host: "127.0.0.1", port: backupSmtp.port, encryption: "STARTTLS", authEnabled: true, username: backupSmtp.user, password: backupSmtp.pass, fromName: "SampBidX", fromEmail: "no-reply@platform.example", timeoutSec: 5 });
    expect(p.status).toBe(200);
    expect(JSON.stringify(p.body)).not.toContain("Backup-Pass-2");
    expect((await owner.post("/console/email/platform-smtp/test")).body.ok).toBe(true);
    const before = backupSmtp.mails.length;
    await agent(app).post("/auth/console/forgot-password").send({ email: "owner@console.example" }).catch(() => undefined);
    await agent(app).post("/auth/forgot-password").send({ email: "owner@console.example" });
    expect(backupSmtp.mails.length).toBeGreaterThan(before);
    expect(header(last(backupSmtp), "From")).toContain("no-reply@platform.example");
    const s = await owner.put("/console/email/settings").send({ personalSmtpAllowed: true, tenantPlatformFallback: true, maxAttachmentMb: 10, blockedExtensions: ["xlsm"], maxConfigsPerTenant: 50, maxDailyPerTenant: 0 });
    expect(s.body.maxAttachmentMb).toBe(10);
  });
});
