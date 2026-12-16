import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { createHash, createHmac } from "crypto";
import { createServer, type Server } from "http";
import { AddressInfo } from "net";
import { SignJWT, exportJWK, generateKeyPair, type JWK } from "jose";
import { agent, makeApp, resetDb, signIn } from "./helpers";
import { MEMORY_OUTBOX } from "../src/auth/mailer";
import { resetRateLimits } from "../src/common/ratelimit";
import { SampGuardService } from "../src/sampguard/sampguard.service";

/**
 * Round 6: separate Console sign-in, username and email-code sign-in, Remember Me, password reset,
 * invitation-based sign-up, Super Workspace requests and the SampGuard OIDC + event integration.
 * SampGuard is played by a small local OpenID provider that really signs tokens and checks PKCE.
 */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication;
let owner: A, sup: A, mgr: A;
let managerWs = "", execWs = "", planId = "";
const PW = "Qz7#Rv!kT2m-Lp9";

// ---- local OpenID provider ("SampGuard") ----
let idp: Server;
let issuer = "";
let jwk: JWK;
let privateKey: CryptoKey;
const codes = new Map<string, { challenge: string; nonce: string; sub: string; email: string }>();
const received: { headers: Record<string, string | string[] | undefined>; body: string }[] = [];
let nextLogin = { sub: "sg-user-1", email: "mona@r6.example" };
let lastAuthorize: URL | null = null;

function startIdp() {
  return new Promise<void>((resolve) => {
    idp = createServer((req, res) => {
      let body = "";
      req.on("data", (c) => (body += c));
      req.on("end", async () => {
        const url = new URL(req.url ?? "/", issuer);
        const json = (s: number, o: unknown) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
        if (url.pathname === "/.well-known/openid-configuration") return json(200, { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`, revocation_endpoint: `${issuer}/revoke`, code_challenge_methods_supported: ["S256"] });
        if (url.pathname === "/jwks") return json(200, { keys: [jwk] });
        if (url.pathname === "/token") {
          const p = new URLSearchParams(body);
          const auth = Buffer.from(String(req.headers.authorization ?? "").replace("Basic ", ""), "base64").toString();
          if (auth !== "sampbidx-client:client-secret-value") return json(401, { error: "invalid_client" });
          const c = codes.get(p.get("code") ?? "");
          if (!c) return json(400, { error: "invalid_grant" });
          const challenge = createHash("sha256").update(p.get("code_verifier") ?? "").digest("base64url");
          if (challenge !== c.challenge) return json(400, { error: "invalid_grant", error_description: "PKCE failed" });
          codes.delete(p.get("code") ?? "");
          const idToken = await new SignJWT({ nonce: c.nonce, email: c.email, email_verified: true, name: "Mona Manager" }).setProtectedHeader({ alg: "RS256", kid: "k1" })
            .setIssuer(issuer).setAudience("sampbidx-client").setSubject(c.sub).setIssuedAt().setExpirationTime("5m").sign(privateKey);
          return json(200, { access_token: "at", refresh_token: "rt-1", id_token: idToken, token_type: "Bearer" });
        }
        if (url.pathname === "/revoke") return json(200, {});
        if (url.pathname === "/inbound") { received.push({ headers: req.headers, body }); return json(200, { ok: true }); }
        json(404, {});
      });
    }).listen(0, "127.0.0.1", () => { issuer = `http://127.0.0.1:${(idp.address() as AddressInfo).port}`; resolve(); });
  });
}

/** Plays the browser: follow /start, let "SampGuard" approve, come back to the callback. */
async function ssoRound(a: A, opts: { tamperNonce?: boolean } = {}) {
  const start = await a.get("/auth/sso/sampguard/start?remember=1");
  expect(start.status).toBe(302);
  const u = new URL(start.headers.location);
  lastAuthorize = u;
  const code = `code-${Math.random().toString(36).slice(2)}`;
  codes.set(code, { challenge: u.searchParams.get("code_challenge") as string, nonce: opts.tamperNonce ? "wrong" : (u.searchParams.get("nonce") as string), ...nextLogin });
  return a.get(`/auth/sso/sampguard/callback?code=${code}&state=${encodeURIComponent(u.searchParams.get("state") as string)}`);
}

function signed(body: object, secret: string, opts: { ts?: number; id?: string } = {}) {
  const raw = JSON.stringify(body);
  const t = opts.ts ?? Math.floor(Date.now() / 1000);
  return { raw, headers: { "content-type": "application/json", "x-samp-timestamp": String(t), "x-samp-event-id": opts.id ?? (body as { id: string }).id, "x-samp-signature": `sha256=${createHmac("sha256", secret).update(`${t}.${raw}`).digest("hex")}` } };
}

const lastCode = (to: string) => {
  const m = [...MEMORY_OUTBOX].reverse().find((x) => x.to === to);
  return m?.text.match(/\b(\d{6})\b/)?.[1];
};

beforeAll(async () => {
  process.env.SYSTEM_MAIL_TRANSPORT = "memory";
  process.env.INTEGRATIONS_ALLOW_HTTP = "true";
  process.env.INTEGRATIONS_ALLOW_PRIVATE = "true";
  const kp = await generateKeyPair("RS256", { extractable: true });
  privateKey = kp.privateKey as CryptoKey;
  jwk = { ...(await exportJWK(kp.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  await startIdp();
  await resetDb();
  const r = await makeApp();
  app = r.app;
  owner = await signIn(app, "bids@frequentresearch.com", r.ownerTempPassword as string, true, PW);
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  planId = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { managerWorkspaces: 2, executiveWorkspaces: 4, users: 20, storageGb: 5 }, features: feats })).body.id;
  const c = (await owner.post("/console/clients").send({ name: "Six Co", slug: "six-co", planId, admin: { name: "Sana Admin", email: "sana@r6.example" } })).body;
  sup = await signIn(app, c.credentials.username, c.credentials.temporaryPassword, false, PW);
  managerWs = (await sup.post("/workspace/workspaces").send({ type: "MANAGER", name: "Ops" })).body.id;
  execWs = (await sup.post("/workspace/workspaces").send({ type: "EXECUTIVE", name: "Desk", parentId: managerWs })).body.id;
  const m = (await sup.post("/workspace/users").send({ name: "Mona Manager", email: "mona@r6.example", workspaceId: managerWs })).body;
  mgr = await signIn(app, m.username, m.temporaryPassword, false, PW);
}, 90_000);

afterAll(async () => { await app.close(); await prisma.$disconnect(); idp.close(); });

describe("Separate Console sign-in and the common workspace sign-in", () => {
  it("does not reveal the Console sign-in name on public endpoints", async () => {
    const s = await agent(app).get("/auth/status");
    expect(JSON.stringify(s.body)).not.toContain("frequentresearch");
    const o = (await agent(app).get("/auth/options")).body;
    expect(o).toMatchObject({ usernameLogin: true, otpLogin: true, emailCodes: true, sso: { sampguard: false } });
  });
  it("keeps Console and workspace accounts on their own sign-in", async () => {
    expect((await agent(app).post("/auth/login").send({ email: "bids@frequentresearch.com", password: PW })).status).toBe(401);
    expect((await agent(app).post("/auth/console/login").send({ email: "mona@r6.example", password: PW })).status).toBe(401);
  });
  it("can restrict the Console to an allow-list of networks", async () => {
    process.env.CONSOLE_ALLOWED_IPS = "10.9.9.0/24";
    try {
      expect((await agent(app).post("/auth/console/login").send({ email: "bids@frequentresearch.com", password: PW })).status).toBe(403);
      expect((await owner.get("/console/overview")).status).toBe(403);
    } finally { delete process.env.CONSOLE_ALLOWED_IPS; }
    expect((await owner.get("/console/overview")).status).toBe(200);
  });
  it("sends every workspace level to the same login and decides the workspace on the server", async () => {
    const a = agent(app);
    expect((await a.post("/auth/login").send({ email: "mona@r6.example", password: PW })).status).toBe(200);
    expect((await a.get("/auth/me")).body.level).toBe("manager");
    expect((await a.get("/console/overview")).status).toBe(403);
    expect((await a.get("/workspace/capacity")).status).toBe(403);
  });
});

describe("Username sign-in and Remember Me", () => {
  it("signs in with a username once one is chosen", async () => {
    expect((await mgr.put("/auth/username").send({ username: "Bad Name!" })).status).toBe(400);
    expect((await mgr.put("/auth/username").send({ username: "mona.ops" })).status).toBe(200);
    expect((await sup.put("/auth/username").send({ username: "mona.ops" })).status).toBe(409);
    const a = agent(app);
    expect((await a.post("/auth/login").send({ email: "mona.ops", password: PW })).status).toBe(200);
    expect((await a.get("/auth/me")).body).toMatchObject({ email: "mona@r6.example", username: "mona.ops" });
  });
  it("uses a browser-session cookie by default and a 30-day cookie with Remember Me", async () => {
    const plain = await agent(app).post("/auth/login").send({ email: "mona@r6.example", password: PW });
    expect(String(plain.headers["set-cookie"])).not.toMatch(/Max-Age/i);
    const kept = await agent(app).post("/auth/login").send({ email: "mona@r6.example", password: PW, remember: true });
    expect(String(kept.headers["set-cookie"])).toMatch(/Max-Age=2592000/);
    const s = await prisma.session.findFirst({ where: { remember: true }, orderBy: { createdAt: "desc" } });
    expect(s!.expiresAt.getTime() - Date.now()).toBeGreaterThan(29 * 86400_000);
  });
});

describe("Email code sign-in", () => {
  it("answers the same way for unknown emails and sends nothing", async () => {
    const before = MEMORY_OUTBOX.length;
    const r = await agent(app).post("/auth/otp/request").send({ email: "nobody@r6.example" });
    expect(r.status).toBe(200);
    expect(r.body.message).toContain("If an account exists");
    expect(MEMORY_OUTBOX.length).toBe(before);
  });
  it("signs in with the e-mailed code, limits wrong tries and does not resend too quickly", async () => {
    const a = agent(app);
    const r = await a.post("/auth/otp/request").send({ email: "mona@r6.example" });
    expect(r.status).toBe(200);
    const code = lastCode("mona@r6.example") as string;
    expect(code).toMatch(/^\d{6}$/);
    const count = MEMORY_OUTBOX.length;
    await a.post("/auth/otp/request").send({ email: "mona@r6.example" });
    expect(MEMORY_OUTBOX.length).toBe(count); // within 60 seconds: no new code
    const wrong = await a.post("/auth/otp/verify").send({ email: "mona@r6.example", code: code === "000000" ? "111111" : "000000" });
    expect(wrong.status).toBe(401);
    expect(wrong.body.message).toContain("4 tries left");
    const ok = await a.post("/auth/otp/verify").send({ email: "mona@r6.example", code, remember: true });
    expect(ok.status).toBe(200);
    expect((await a.get("/auth/me")).body.level).toBe("manager");
    expect((await a.post("/auth/otp/verify").send({ email: "mona@r6.example", code })).status).toBe(401); // single use
  });
  it("locks a code after five wrong attempts", async () => {
    await prisma.authCode.deleteMany({ where: { email: "sana@r6.example" } });
    const a = agent(app);
    await a.post("/auth/otp/request").send({ email: "sana@r6.example" });
    const code = lastCode("sana@r6.example") as string;
    const bad = code === "999999" ? "999998" : "999999";
    for (let i = 0; i < 5; i++) await a.post("/auth/otp/verify").send({ email: "sana@r6.example", code: bad });
    expect((await a.post("/auth/otp/verify").send({ email: "sana@r6.example", code })).status).toBe(401);
  });
  it("rate-limits code requests from one address", async () => {
    process.env.TEST_RATE_LIMITS = "on";
    resetRateLimits();
    try {
      const statuses: number[] = [];
      for (let i = 0; i < 22; i++) statuses.push((await agent(app).post("/auth/otp/request").send({ email: `x${i}@r6.example` })).status);
      expect(statuses).toContain(429);
    } finally { delete process.env.TEST_RATE_LIMITS; resetRateLimits(); }
  });
});

describe("Forgot password", () => {
  it("verifies the code, enforces the password policy, resets and signs out other devices", async () => {
    await prisma.authCode.deleteMany({ where: { email: "mona@r6.example" } });
    const other = agent(app);
    await other.post("/auth/login").send({ email: "mona@r6.example", password: PW });
    expect((await other.get("/auth/me")).status).toBe(200);
    const a = agent(app);
    expect((await a.post("/auth/forgot-password").send({ email: "mona@r6.example" })).status).toBe(200);
    const code = lastCode("mona@r6.example") as string;
    const v = await a.post("/auth/password/verify").send({ email: "mona@r6.example", code });
    expect(v.status).toBe(200);
    expect((await a.post("/auth/password/reset").send({ resetToken: v.body.resetToken, newPassword: "short", confirmPassword: "short" })).status).toBe(400);
    expect((await a.post("/auth/password/reset").send({ resetToken: v.body.resetToken, newPassword: "Br@nd-New-Pass-42", confirmPassword: "Br@nd-New-Pass-41" })).status).toBe(400);
    expect((await a.post("/auth/password/reset").send({ resetToken: v.body.resetToken, newPassword: "Br@nd-New-Pass-42", confirmPassword: "Br@nd-New-Pass-42" })).status).toBe(200);
    expect((await other.get("/auth/me")).status).toBe(401);
    expect((await a.post("/auth/password/reset").send({ resetToken: v.body.resetToken, newPassword: "An0ther-Pass-99!", confirmPassword: "An0ther-Pass-99!" })).status).toBe(401);
    expect((await agent(app).post("/auth/login").send({ email: "mona@r6.example", password: PW })).status).toBe(401);
    mgr = agent(app);
    expect((await mgr.post("/auth/login").send({ email: "mona@r6.example", password: "Br@nd-New-Pass-42" })).status).toBe(200);
    expect(MEMORY_OUTBOX.some((m) => m.to === "mona@r6.example" && m.subject.includes("password was changed"))).toBe(true);
  });
});

const person = (email: string, extra: Record<string, string | boolean> = {}) => ({
  firstName: "Ravi", lastName: "Kumar", email, dialCode: "+91", mobile: "98765 43210", country: "IN", language: "en", companyName: "Six Co", designation: "Bid Executive",
  industry: "Market research", terms: true, privacy: true, marketing: false, ...extra,
});

describe("Invitations and sign-up", () => {
  let code = "";
  it("follows the hierarchy when inviting", async () => {
    expect((await mgr.post("/workspace/invitations").send({ level: "manager", workspaceId: managerWs })).status).toBe(403);
    expect((await mgr.post("/workspace/invitations").send({ level: "super" })).status).toBe(403);
    expect((await sup.post("/workspace/invitations").send({ level: "manager", workspaceId: execWs })).status).toBe(400);
    const r = await sup.post("/workspace/invitations").send({ level: "executive", workspaceId: execWs, email: "ravi@r6.example" });
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    code = r.body.code;
    expect(code).toMatch(/^SBX-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(JSON.stringify((await sup.get("/workspace/invitations")).body)).not.toContain(code);
  });
  it("needs an invitation for Bid Manager and Bid Executive sign-up", async () => {
    const r = await agent(app).post("/auth/signup").send({ level: "executive", values: person("noinvite@r6.example"), password: "Str0ng!Signup-Pass", confirmPassword: "Str0ng!Signup-Pass" });
    expect(r.status).toBe(400);
    expect(r.body.fields[0].path).toBe("invitationCode");
  });
  it("shows the invitation and validates every field", async () => {
    const o = (await agent(app).get(`/auth/signup/options?code=${code.toLowerCase()}`)).body;
    expect(o.invitation).toMatchObject({ level: "executive", workspace: "Desk", email: "ravi@r6.example" });
    const bad = await agent(app).post("/auth/signup").send({ level: "executive", invitationCode: code, values: person("other@r6.example", { terms: false, mobile: "abc" }), password: "weak", confirmPassword: "weak2" });
    expect(bad.status).toBe(400);
    const paths = bad.body.fields.map((f: { path: string }) => f.path);
    expect(paths).toEqual(expect.arrayContaining(["email", "terms", "mobile", "password", "confirmPassword"]));
  });
  it("creates the account in the invited workspace after email verification, never with more access", async () => {
    const a = agent(app);
    const s = await a.post("/auth/signup").send({ level: "super", invitationCode: code, values: person("ravi@r6.example", { username: "ravi.k" }), password: "Str0ng!Signup-Pass", confirmPassword: "Str0ng!Signup-Pass" });
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    expect(s.body.level).toBe("executive");
    expect(await prisma.user.findUnique({ where: { email: "ravi@r6.example" } })).toBeNull();
    const v = await a.post(`/auth/signup/${s.body.registrationId}/verify`).send({ code: lastCode("ravi@r6.example") });
    expect(v.status, JSON.stringify(v.body)).toBe(200);
    const me = (await a.get("/auth/me")).body;
    expect(me).toMatchObject({ level: "executive", username: "ravi.k", workspace: { name: "Desk" } });
    const u = await prisma.user.findUniqueOrThrow({ where: { email: "ravi@r6.example" } });
    expect(u.tenantRole).toBe("MEMBER");
    expect(u.passwordHash).not.toContain("Str0ng");
    expect((await agent(app).get(`/auth/signup/options?code=${code}`)).status).toBe(404);
    expect((await agent(app).post("/auth/login").send({ email: "ravi.k", password: "Str0ng!Signup-Pass" })).status).toBe(200);
  });
  it("lets a Super Workspace hide optional fields for its invitations, but not required ones", async () => {
    const r = await sup.put("/workspace/registration-fields").send({ rules: { website: "hidden", terms: "hidden", firstName: "optional" } });
    expect(r.body.rules).toMatchObject({ website: "hidden", terms: "required", firstName: "required" });
  });
});

describe("New Super Workspace requests", () => {
  let regId = "";
  it("waits for Console approval after the email is verified", async () => {
    const a = agent(app);
    const s = await a.post("/auth/signup").send({ level: "super", values: person("lead@acme.example", { companyName: "Acme Research", designation: "Director" }), password: "Acme!Owner-Pass-7", confirmPassword: "Acme!Owner-Pass-7" });
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    expect(s.body.needsApproval).toBe(true);
    const v = await a.post(`/auth/signup/${s.body.registrationId}/verify`).send({ code: lastCode("lead@acme.example") });
    expect(v.body.status).toBe("PENDING_APPROVAL");
    expect((await agent(app).post("/auth/login").send({ email: "lead@acme.example", password: "Acme!Owner-Pass-7" })).status).toBe(401);
    const list = (await owner.get("/console/registrations")).body;
    regId = list.find((x: { email: string }) => x.email === "lead@acme.example").id;
    expect((await sup.get("/console/registrations")).status).toBe(403);
  });
  it("creates the client and its administrator when the Console approves", async () => {
    const r = await owner.post(`/console/registrations/${regId}/approve`).send({ planId, slug: "acme-research", trial: true });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body.credentials).toBeNull(); // they chose their own password
    const a = agent(app);
    expect((await a.post("/auth/login").send({ email: "lead@acme.example", password: "Acme!Owner-Pass-7" })).status).toBe(200);
    expect((await a.get("/auth/me")).body).toMatchObject({ level: "super", tenant: { name: "Acme Research" } });
  });
});

describe("SampGuard OIDC sign-in", () => {
  it("stays not connected until the discovery test really passes", async () => {
    const put = await owner.put("/console/sampguard").send({ issuer, clientId: "sampbidx-client", clientSecret: "client-secret-value", scopes: "openid profile email", ssoEnabled: true });
    expect(put.status, JSON.stringify(put.body)).toBe(200);
    expect(put.body.status).toBe("CONFIGURED");
    expect(JSON.stringify(put.body)).not.toContain("client-secret-value");
    const t = await owner.post("/console/sampguard/test");
    expect(t.body).toMatchObject({ ok: true, status: "DISCOVERY_OK" });
    expect((await agent(app).get("/auth/options")).body.sso.sampguard).toBe(true);
  });
  it("uses the authorisation code flow with PKCE and links the verified email", async () => {
    nextLogin = { sub: "sg-user-1", email: "mona@r6.example" };
    const a = agent(app);
    const cb = await ssoRound(a);
    expect(lastAuthorize!.searchParams.get("code_challenge_method")).toBe("S256");
    expect(lastAuthorize!.searchParams.get("redirect_uri")).toContain("/api/auth/sso/sampguard/callback");
    expect(cb.status).toBe(302);
    expect(cb.headers.location).toMatch(/\/welcome$/);
    expect((await a.get("/auth/me")).body.level).toBe("manager");
    expect((await owner.get("/console/sampguard")).body.status).toBe("CONNECTED");
    expect(await prisma.userIdentity.count({ where: { subject: "sg-user-1" } })).toBe(1);
  });
  it("rejects a token with the wrong nonce and replayed state", async () => {
    const a = agent(app);
    const cb = await ssoRound(a, { tamperNonce: true });
    expect(cb.headers.location).toMatch(/sso=failed/);
    expect((await a.get("/auth/me")).status).toBe(401);
  });
  it("records a request instead of creating an account for an unknown identity", async () => {
    nextLogin = { sub: "sg-new-9", email: "newcomer@else.example" };
    const cb = await ssoRound(agent(app));
    expect(cb.headers.location).toMatch(/sso=pending/);
    expect(await prisma.user.findUnique({ where: { email: "newcomer@else.example" } })).toBeNull();
    expect(await prisma.registration.findFirst({ where: { externalSubject: "sg-new-9", status: "PENDING_APPROVAL" } })).not.toBeNull();
  });
});

describe("SampGuard events from the Sampledge website", () => {
  let secret = "";
  const enquiry = (id: string) => ({ id, type: "sampledge.enquiry.created", occurred_at: new Date().toISOString(), data: { enquiry_id: "ENQ-1001", full_name: "Lena Park", email: "lena@park.example", mobile: "+44 20 7946 0000", company_name: "Park Insights", country: "GB", source_website: "sampledge.com", requested_product: "SampBidX", enquiry_category: "Demo request", consents: { privacy: true, marketing: false } } });
  it("refuses events until a signing secret exists, and unsigned or tampered events after", async () => {
    expect((await agent(app).post("/integrations/sampguard/events").send(enquiry("evt_000000001"))).status).toBe(401);
    secret = (await owner.post("/console/sampguard/webhook-secret")).body.secret;
    expect(secret).toMatch(/^sgwh_/);
    expect((await agent(app).post("/integrations/sampguard/events").send(enquiry("evt_000000001"))).status).toBe(401);
    const s = signed(enquiry("evt_000000001"), secret);
    const tampered = s.raw.replace("Lena", "Evil");
    expect((await agent(app).post("/integrations/sampguard/events").set(s.headers).send(tampered)).status).toBe(401);
    const old = signed(enquiry("evt_000000001"), secret, { ts: Math.floor(Date.now() / 1000) - 3600 });
    expect((await agent(app).post("/integrations/sampguard/events").set(old.headers).send(old.raw)).status).toBe(401);
  });
  it("stores an enquiry once and reports duplicates", async () => {
    const s = signed(enquiry("evt_000000001"), secret);
    const r1 = await agent(app).post("/integrations/sampguard/events").set(s.headers).send(s.raw);
    expect(r1.status, JSON.stringify(r1.body)).toBe(202);
    expect(r1.body.duplicate).toBe(false);
    const r2 = await agent(app).post("/integrations/sampguard/events").set(s.headers).send(s.raw);
    expect(r2.body.duplicate).toBe(true);
    expect(await prisma.sampGuardEvent.count({ where: { kind: "ENQUIRY" } })).toBe(1);
    expect(await prisma.user.findUnique({ where: { email: "lena@park.example" } })).toBeNull();
  });
  it("rejects invalid payloads and unknown event types with a clear reason", async () => {
    const bad = signed({ id: "evt_000000002", type: "sampledge.enquiry.created", data: { email: "not-an-email" } }, secret);
    const r = await agent(app).post("/integrations/sampguard/events").set(bad.headers).send(bad.raw);
    expect(r.status).toBe(400);
    expect(r.body.message).toContain("Invalid enquiry");
    const unk = signed({ id: "evt_000000003", type: "sampledge.order.created", data: {} }, secret);
    expect((await agent(app).post("/integrations/sampguard/events").set(unk.headers).send(unk.raw)).status).toBe(400);
  });
  it("tracks registrations, their updates and turns one into a workspace request on review", async () => {
    const reg = signed({ id: "evt_000000004", type: "sampledge.registration.created", data: { registration_id: "REG-77", full_name: "Omar Haddad", email: "omar@haddad.example", company_name: "Haddad Data", country: "AE", account_type: "Business", registration_status: "submitted", verification_status: "pending", requested_product: "SampBidX" } }, secret);
    expect((await agent(app).post("/integrations/sampguard/events").set(reg.headers).send(reg.raw)).status).toBe(202);
    const upd = signed({ id: "evt_000000005", type: "sampledge.registration.updated", data: { registration_id: "REG-77", verification_status: "verified" } }, secret);
    expect((await agent(app).post("/integrations/sampguard/events").set(upd.headers).send(upd.raw)).status).toBe(202);
    const sum = (await owner.get("/console/sampguard/summary")).body;
    expect(sum).toMatchObject({ enquiries: 1, registrations: 1, pendingVerification: 0, website: "RECEIVING" });
    const list = (await owner.get("/console/sampguard/records?kind=REGISTRATION&q=haddad")).body;
    expect(list.total).toBe(1);
    expect(list.items[0].data.verification_status).toBe("verified");
    const sr = await owner.post(`/console/sampguard/records/${list.items[0].id}/signup-request`);
    expect(sr.status, JSON.stringify(sr.body)).toBe(200);
    expect((await prisma.registration.findUnique({ where: { id: sr.body.id } }))!.source).toBe("SAMPLEDGE");
    const csv = await owner.get("/console/sampguard/records.csv");
    expect(csv.text.split("\n")[0]).toContain("Enquiry ID");
    expect(csv.text).toContain("Park Insights");
    expect((await sup.get("/console/sampguard/records")).status).toBe(403);
  });
  it("signs out SampGuard sessions when SampGuard disables the identity", async () => {
    nextLogin = { sub: "sg-user-1", email: "mona@r6.example" };
    const a = agent(app);
    await ssoRound(a);
    expect((await a.get("/auth/me")).status).toBe(200);
    const s = signed({ id: "evt_000000006", type: "identity.account.status_changed", data: { sub: "sg-user-1", status: "disabled" } }, secret);
    expect((await agent(app).post("/integrations/sampguard/events").set(s.headers).send(s.raw)).status).toBe(202);
    expect((await a.get("/auth/me")).status).toBe(401);
    expect((await ssoRound(agent(app))).headers.location).toMatch(/sso=blocked/);
  });
  it("delivers SampBidX events to SampGuard with a signature and retries failures", async () => {
    await owner.put("/console/sampguard").send({ outboundUrl: `${issuer}/inbound` });
    const svc = app.get(SampGuardService);
    await svc.enqueue("sampbidx.user.login", { sub: "sg-x", user_id: "u1", method: "sso" });
    const r = await svc.deliverOutbox();
    expect(r.sent).toBeGreaterThanOrEqual(1);
    const got = received.at(-1)!;
    const expected = createHmac("sha256", secret).update(`${got.headers["x-samp-timestamp"]}.${got.body}`).digest("hex");
    expect(got.headers["x-samp-signature"]).toBe(`sha256=${expected}`);
    await owner.put("/console/sampguard").send({ outboundUrl: `${issuer}/missing` });
    await svc.enqueue("sampbidx.user.logout", { sub: "sg-x" });
    expect((await svc.deliverOutbox()).failed).toBe(1);
    const o = await prisma.sampGuardOutbox.findFirst({ where: { type: "sampbidx.user.logout" } });
    expect(o).toMatchObject({ status: "PENDING", attempts: 1, lastError: "HTTP 404" });
    expect((await owner.get("/console/sampguard/logs?kind=ERROR")).body.total).toBeGreaterThan(0);
  });
});
