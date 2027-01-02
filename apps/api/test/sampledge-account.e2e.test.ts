import { createHash, generateKeyPairSync, randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import { authenticator } from "otplib";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { MEMORY_OUTBOX } from "../src/auth/mailer";
import { encryptSecret } from "../src/common/crypto";
import { hashPassword } from "../src/common/users";
import { signRequest } from "../src/masterconsole/signing";
import { agent, makeApp, resetDb, setupConsole } from "./helpers";

/** One Sampledge account for every Samp application, against a small local OpenID provider that really signs its tokens. */
process.env.SYSTEM_MAIL_TRANSPORT = "memory";
process.env.INTEGRATIONS_ALLOW_HTTP = "true"; process.env.INTEGRATIONS_ALLOW_PRIVATE = "true";
process.env.SAMPLEDGE_REGISTER_URL = "https://www.sampledge.test/register?product=sampbidx";
const BASE = "/api/master/v1", PW = "Qz7#Rv!kT2m-Lp9", SECRET = "client+secret/value", EVENT = "http://schemas.openid.net/event/backchannel-logout", prisma = new PrismaClient();
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
type A = ReturnType<typeof agent>;
type Who = { sub: string; email: string; verified?: boolean; sid?: string };
let app: INestApplication, owner: A, planId: string, idp: Server, issuer = "", jwk: JWK, key: CryptoKey, other: CryptoKey;
const codes = new Map<string, Who & { challenge: string; nonce: string }>();

const startIdp = () => new Promise<void>((ready) => {
  idp = createServer((req, res) => {
    let body = ""; req.on("data", (c) => (body += c));
    req.on("end", async () => {
      const path = new URL(req.url ?? "/", issuer).pathname, json = (s: number, o: unknown) => { res.writeHead(s, { "content-type": "application/json" }); res.end(JSON.stringify(o)); };
      if (path === "/.well-known/openid-configuration") return json(200, { issuer, authorization_endpoint: `${issuer}/authorize`, token_endpoint: `${issuer}/token`, jwks_uri: `${issuer}/jwks`, end_session_endpoint: `${issuer}/logout`, code_challenge_methods_supported: ["S256"] });
      if (path === "/jwks") return json(200, { keys: [jwk] });
      if (path !== "/token") return json(404, {});
      const p = new URLSearchParams(body), [id, secret] = Buffer.from(String(req.headers.authorization).replace("Basic ", ""), "base64").toString().split(":").map(decodeURIComponent);
      if (id !== "sampbidx" || secret !== SECRET) return json(401, { error: "invalid_client" });
      const c = codes.get(p.get("code") ?? "");
      if (!c || createHash("sha256").update(p.get("code_verifier") ?? "").digest("base64url") !== c.challenge) return json(400, { error: "invalid_grant" });
      codes.delete(p.get("code")!);
      json(200, { token_type: "Bearer", access_token: "at", id_token: await new SignJWT({ nonce: c.nonce, email: c.email, email_verified: c.verified !== false, name: "Anna", ...(c.sid ? { sid: c.sid } : {}) }).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer(issuer).setAudience("sampbidx").setSubject(c.sub).setIssuedAt().setExpirationTime("5m").sign(key) });
    });
  }).listen(0, "127.0.0.1", () => { issuer = `http://127.0.0.1:${(idp.address() as AddressInfo).port}`; ready(); });
});
const call = async (method: "GET" | "POST", path: string, scope: string, body?: object) => {
  const text = body ? JSON.stringify(body) : "", r = request(app.getHttpServer())[method === "GET" ? "get" : "post"](BASE + path);
  r.set("authorization", `Bearer ${signRequest({ privateKey, keyId: "k_test", app: "sampbidx", actor: { id: "m1", name: "Olive Owner" }, scope, method, path: BASE + path, body: text })}`);
  return body ? r.set("content-type", "application/json").send(text) : r;
};
const answer = (at: string, who: Who) => { const u = new URL(at), code = randomUUID(); codes.set(code, { ...who, challenge: u.searchParams.get("code_challenge")!, nonce: u.searchParams.get("nonce")! }); return `/auth/sso/sampguard/callback?code=${code}&state=${encodeURIComponent(u.searchParams.get("state")!)}`; };
/** Plays the browser: start, the identity server says yes, and back. Gives the page it ends on. */
const come = async (a: A, who: Who, query = "") => { const s = await a.get(`/auth/sso/sampguard/start${query}`); expect(s.status).toBe(302); const r = await a.get(answer(s.headers.location, who)); expect(r.status).toBe(302); return new URL(r.headers.location); };
const page = (u: URL) => u.pathname + u.search;
const person = async (email: string, x: object = {}) => {
  const t = await prisma.tenant.create({ data: { name: `Org ${email}`, slug: randomUUID(), status: "ACTIVE", planId } });
  return prisma.user.create({ data: { tenantId: t.id, email, name: email.split("@")[0], role: "SUPER_ADMIN", passwordHash: await hashPassword(PW), mustChangePassword: false, passwordChangedAt: new Date(), activatedAt: new Date(), emailVerifiedAt: new Date(), ...x } });
};
const login = (email: string) => agent(app).post("/auth/login").send({ email, password: PW });
const me = async (a: A) => (await a.get("/auth/me")).status;
const state = (sub: string, active: boolean, at = new Date()) => call("POST", "/identity/state", "identity.write", { issuer, sub, active, at: at.toISOString() });
const links = (userId: string) => prisma.userIdentity.findMany({ where: { userId } });

beforeAll(async () => {
  const k = await generateKeyPair("RS256", { extractable: true }); key = k.privateKey; other = (await generateKeyPair("RS256")).privateKey; jwk = { ...(await exportJWK(k.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
  await startIdp(); await resetDb();
  process.env.MASTER_CONSOLE_KEYS = `k_test=${publicKey.export({ type: "spki", format: "der" }).toString("base64")}`;
  app = (await makeApp()).app;
  const { ConsoleSetupService } = await import("../src/auth/console-setup.service");
  owner = await setupConsole(app, (await app.get(ConsoleSetupService).issueCode()) as string, "C0nsole!Secure-Pass");
  planId = (await prisma.plan.findFirstOrThrow({ where: { name: "Free" } })).id;
});
beforeEach(() => { MEMORY_OUTBOX.length = 0; });
afterAll(async () => { delete process.env.MASTER_CONSOLE_KEYS; delete process.env.SAMPLEDGE_REGISTER_URL; await app?.close(); idp?.close(); await prisma.$disconnect(); });

describe("Setting it up from the Master Console", () => {
  const settings = (x: object = {}) => ({ enabled: true, issuer, clientId: "sampbidx", clientSecret: SECRET, buttons: [{ id: "google", name: "Google" }], newAccounts: "off", ...x });
  const save = async (s: object, baseVersion?: string) => (await call("POST", "/oidc", "oidc.write", { baseVersion: baseVersion ?? (await call("GET", "/oidc", "oidc.read")).body.version, settings: s })).body;
  it("is off at first, saves, reads the server by itself and never shows the secret", async () => {
    const s = (await call("GET", "/oidc", "oidc.read")).body; expect(s).toMatchObject({ live: false, enabled: false, source: "none", hasSecret: false, lastTest: null, newAccounts: "approval" }); expect(s.redirectUris[0]).toMatch(/\/api\/auth\/sso\/sampguard\/callback$/);
    expect((await agent(app).get("/auth/options")).body.sso).toEqual({ sampguard: false, name: "SampGuard", buttons: [], registerUrl: null });
    expect(await save(settings({ clientSecret: undefined }))).toMatchObject({ outcome: "refused", fields: { clientSecret: expect.any(String) } });
    expect(await save(settings({ newAccounts: "create" }))).toMatchObject({ outcome: "refused", fields: { newAccounts: expect.any(String) } });
    const r = await save(settings({ clientSecret: "wrong" })); expect(r).toMatchObject({ outcome: "applied", status: { enabled: true, live: false, hasSecret: true, lastTest: { ok: false, message: expect.stringMatching(/does not accept/) } } });
    expect(await save(settings(), s.version)).toMatchObject({ outcome: "conflict" });
    expect(await save(settings())).toMatchObject({ outcome: "applied", status: { live: true, newAccounts: "off", lastTest: { ok: true } } });
    expect((await call("POST", "/oidc/test", "oidc.write", {})).body).toMatchObject({ ok: true, message: expect.stringMatching(/accepts the client/) });
    expect(await save(settings({ clientSecret: undefined, issuer: "http://127.0.0.1:1" }))).toMatchObject({ outcome: "refused", fields: { clientSecret: expect.any(String) } });
    expect(await save(settings({ clientSecret: undefined }))).toMatchObject({ outcome: "applied", status: { live: true } });
    expect((await call("GET", "/oidc", "oidc.write")).status).toBe(403); expect((await call("POST", "/oidc", "oidc.read", {})).status).toBe(403);
    const everything = JSON.stringify([await prisma.auditLog.findMany(), await prisma.sampGuardLog.findMany(), (await call("GET", "/oidc", "oidc.read")).body, (await owner.get("/console/sampguard")).body], (_, v) => (typeof v === "bigint" ? String(v) : v)); expect(everything).not.toContain(SECRET);
    expect((await agent(app).get("/auth/options")).body.sso).toEqual({ sampguard: true, name: "Sampledge account", buttons: [{ id: "google", name: "Google" }], registerUrl: process.env.SAMPLEDGE_REGISTER_URL });
  });
  it("passes on the address and the chosen provider, and nothing it does not know", async () => {
    const go = async (q: string) => new URL((await agent(app).get(`/auth/sso/sampguard/start?${q}`)).headers.location).searchParams;
    const a = await go("login_hint=anna%40one.test&provider=google"); expect([a.get("login_hint"), a.get("kc_idp_hint")]).toEqual(["anna@one.test", "google"]);
    const b = await go("login_hint=nothing&provider=evil"); expect([b.get("login_hint"), b.get("kc_idp_hint")]).toEqual([null, null]);
    expect((await call("GET", "/manifest", "connection")).body).toMatchObject({ identity: { readScope: "identity.read", writeScope: "identity.write", startUrl: expect.stringMatching(/\/api\/auth\/sso\/sampguard\/start$/), backchannelUrl: expect.stringMatching(/backchannel-logout$/) }, oidc: { readScope: "oidc.read", writeScope: "oidc.write" } });
  });
});

describe("Coming with a Sampledge account", () => {
  it("connects the account with the same confirmed address, tells its owner, and keeps its password", async () => {
    const u = await person("anna@one.test"), a = agent(app);
    expect(page(await come(a, { sub: "s-anna", email: "Anna@One.test" }, "?return=/app/account"))).toBe("/welcome?to=%2Fapp%2Faccount"); expect(await me(a)).toBe(200);
    expect(await links(u.id)).toMatchObject([{ issuer, subject: "s-anna" }]); expect(MEMORY_OUTBOX.filter((m) => m.to === u.email && /Sampledge account is connected/.test(m.subject))).toHaveLength(1);
    expect(await prisma.auditLog.count({ where: { action: "sampguard.identity_linked", entityId: u.id } })).toBe(1); expect((await login(u.email)).status).toBe(200);
    // Later the person is the number on the identity server, whatever their address there is
    expect(page(await come(agent(app), { sub: "s-anna", email: "new@address.test" }))).toBe("/welcome"); expect(await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).toMatchObject({ email: "anna@one.test", name: "anna", role: "SUPER_ADMIN" });
    expect(page(await come(agent(app), { sub: "s-thief", email: "anna@one.test" }))).toBe("/login/no-access"); expect(await links(u.id)).toHaveLength(1);
  });
  it.each(["https://evil.test", "//evil.test", "/\\evil.test", "/app/../console", "/app?x=https://evil.test", "/console", "javascript:alert(1)"])("never leads to %s", async (to) => {
    expect(page(await come(agent(app), { sub: "s-anna", email: "anna@one.test" }, `?return=${encodeURIComponent(to)}`))).toBe("/welcome");
  });
  it("asks once for the password when the address was never confirmed here", async () => {
    const u = await person("uma@one.test", { emailVerifiedAt: null }), a = agent(app), who = { sub: "s-uma", email: u.email };
    expect(page(await come(a, who, "?return=/app/account"))).toBe("/login/connect"); expect(await links(u.id)).toHaveLength(0); expect(await me(a)).toBe(401);
    expect((await a.get("/auth/sso/sampguard/pending")).body).toEqual({ email: u.email }); expect((await agent(app).get("/auth/sso/sampguard/pending")).body).toEqual({ email: null });
    expect((await agent(app).post("/auth/sso/sampguard/confirm").send({ password: PW })).status).toBe(401); expect((await a.post("/auth/sso/sampguard/confirm").send({ password: "wrong" })).status).toBe(400); expect(await links(u.id)).toHaveLength(0);
    const ok = await a.post("/auth/sso/sampguard/confirm").send({ password: PW }); expect(ok.body).toEqual({ stage: "FULL", returnTo: "/app/account" }); expect(await me(a)).toBe(200); expect(await links(u.id)).toHaveLength(1);
    expect((await a.post("/auth/sso/sampguard/confirm").send({ password: PW })).status).toBe(401); expect(page(await come(agent(app), who))).toBe("/welcome");
  });
  it("connects nothing when the identity server has not confirmed the address", async () => {
    const u = await person("vic@one.test"); expect(page(await come(agent(app), { sub: "s-vic", email: u.email, verified: false }))).toBe("/login/no-access"); expect(await links(u.id)).toHaveLength(0);
  });
  it("creates nothing for somebody without an account, and never touches a Console Admin", async () => {
    const admin = await prisma.user.findFirstOrThrow({ where: { isPlatform: true } }), before = [await prisma.user.count(), await prisma.tenant.count(), await prisma.registration.count()];
    for (const email of ["nobody@one.test", admin.email]) expect(page(await come(agent(app), { sub: `s-${email}`, email }))).toBe("/login/no-access");
    // Even a link that should not be there opens nothing
    await prisma.userIdentity.create({ data: { userId: admin.id, provider: "SAMPGUARD", issuer, subject: "s-admin" } }); expect(page(await come(agent(app), { sub: "s-admin", email: "x@one.test" }))).toBe("/login/no-access");
    expect((await call("POST", "/identity/find", "identity.read", { issuer, sub: "s-admin", email: admin.email })).body).toEqual({ accounts: [] }); await prisma.userIdentity.deleteMany({ where: { userId: admin.id } });
    expect([await prisma.user.count(), await prisma.tenant.count(), await prisma.registration.count()]).toEqual(before);
  });
  it("keeps suspended accounts and organisations out, and does not connect them", async () => {
    const u = await person("sus@one.test", { status: "INACTIVE" }), o = await person("org@one.test"); await prisma.tenant.update({ where: { id: o.tenantId! }, data: { status: "SUSPENDED" } });
    for (const x of [u, o]) { expect(page(await come(agent(app), { sub: `s-${x.email}`, email: x.email }))).toBe("/login?sso=blocked"); expect(await links(x.id)).toHaveLength(0); }
  });
  it("activates an invited person without a password", async () => {
    const u = await person("inv@one.test", { activatedAt: null, emailVerifiedAt: null, passwordChangedAt: null }), a = agent(app); expect(page(await come(a, { sub: "s-inv", email: u.email }))).toBe("/welcome");
    expect((await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).activatedAt).not.toBeNull(); expect((await a.delete("/auth/sso/sampguard/link")).status).toBe(400); expect(await links(u.id)).toHaveLength(1);
  });
  it("gives one link when two tabs arrive at once", async () => {
    const u = await person("tab@one.test"), a = agent(app), s = [await a.get("/auth/sso/sampguard/start"), await a.get("/auth/sso/sampguard/start")], who = { sub: "s-tab", email: u.email };
    const r = await Promise.all(s.map((x) => a.get(answer(x.headers.location, who)))); for (const x of r) expect(new URL(x.headers.location).pathname).toBe("/welcome"); expect(await links(u.id)).toHaveLength(1);
  });
  it("still asks for the second step of SampBidx", async () => {
    const secret = authenticator.generateSecret(), u = await person("two@one.test", { mfaEnabled: true, mfaSecretEnc: encryptSecret(secret) }), a = agent(app);
    expect(page(await come(a, { sub: "s-two", email: u.email }, "?return=/app/account"))).toBe("/welcome?to=%2Fapp%2Faccount&stage=MFA"); expect((await a.get("/notifications")).status).toBe(403);
    expect((await a.post("/auth/mfa/verify").send({ code: authenticator.generate(secret) })).status).toBe(200); expect((await a.get("/notifications")).status).toBe(200);
  });
  it("refuses another browser and a second use", async () => {
    const a = agent(app), s = await a.get("/auth/sso/sampguard/start"), back = answer(s.headers.location, { sub: "s-anna", email: "anna@one.test" });
    expect(page(new URL((await agent(app).get(back)).headers.location))).toBe("/login?sso=failed"); expect(page(new URL((await a.get(back)).headers.location))).toBe("/login?sso=failed"); expect(await me(a)).toBe(401);
    const t = await a.get("/auth/sso/sampguard/start"), again = answer(t.headers.location, { sub: "s-anna", email: "anna@one.test" }); expect(new URL((await a.get(again)).headers.location).pathname).toBe("/welcome"); expect(page(new URL((await a.get(again)).headers.location))).toBe("/login?sso=failed");
  });
});

describe("My account", () => {
  it("connects an account with another address, and disconnects it again", async () => {
    const u = await person("zoe@one.test"), a = agent(app); await a.post("/auth/login").send({ email: u.email, password: PW });
    expect((await a.get("/auth/sso/sampguard/link")).body).toMatchObject({ available: true, linked: false, hasPassword: true });
    const link = async (who: Who) => page(new URL((await a.get(answer((await a.post("/auth/sso/sampguard/link")).body.url, who))).headers.location));
    expect(await link({ sub: "s-anna", email: "anna@one.test" })).toBe("/app/account?sampledge=taken"); expect(await link({ sub: "s-zoe", email: "private@zoe.test" })).toBe("/app/account?sampledge=linked");
    expect(page(await come(agent(app), { sub: "s-zoe", email: "private@zoe.test" }))).toBe("/welcome"); expect((await a.delete("/auth/sso/sampguard/link")).status).toBe(200); expect(await links(u.id)).toHaveLength(0);
    expect(page(await come(agent(app), { sub: "s-zoe", email: "private@zoe.test" }))).toBe("/login/no-access"); expect((await login(u.email)).status).toBe(200);
    expect(await prisma.auditLog.count({ where: { action: "sampguard.identity_unlinked", entityId: u.id } })).toBe(1);
  });
  it("is not for Console Admins", async () => { expect((await owner.post("/auth/sso/sampguard/link")).status).toBeGreaterThanOrEqual(400); });
  it("signs out at the identity server as well, and only for who came from there", async () => {
    const a = agent(app); await come(a, { sub: "s-anna", email: "anna@one.test", sid: "sid-out" }); const next = new URL((await a.post("/auth/logout")).body.next);
    expect(next.origin + next.pathname).toBe(`${issuer}/logout`); expect(next.searchParams.get("post_logout_redirect_uri")).toMatch(/\/login$/); expect(next.searchParams.get("id_token_hint")).toMatch(/^ey/); expect(await me(a)).toBe(401);
    const b = agent(app); await b.post("/auth/login").send({ email: "anna@one.test", password: PW }); expect((await b.post("/auth/logout")).body).toEqual({ ok: true, next: null });
  });
});

describe("Suspending a person everywhere", () => {
  it("finds accounts without changing anything", async () => {
    const find = async (sub: string, email: string | null) => (await call("POST", "/identity/find", "identity.read", { issuer, sub, email })).body.accounts, vic = await prisma.user.findUniqueOrThrow({ where: { email: "vic@one.test" } });
    expect(await find("s-anna", null)).toMatchObject([{ linked: true, status: "active", client: { name: "Org anna@one.test" } }]); expect(await find("s-vic", "vic@one.test")).toMatchObject([{ id: vic.id, linked: false }]); expect(await links(vic.id)).toHaveLength(0);
    expect(await find("s-vic", null)).toEqual([]); expect(await find("s-else", "anna@one.test")).toEqual([]); expect((await call("POST", "/identity/find", "identity.read", { issuer: "https://other.test", sub: "s-anna", email: null })).status).toBe(400);
    expect((await call("POST", "/identity/state", "identity.read", {})).status).toBe(403);
  });
  it("ends every session and both ways of signing in, and gives back what was there", async () => {
    const a = agent(app), b = agent(app), who = { sub: "s-anna", email: "anna@one.test" }; await come(a, who); await b.post("/auth/login").send({ email: who.email, password: PW }); expect([await me(a), await me(b)]).toEqual([200, 200]);
    const t = Date.now(); expect((await state("s-anna", false, new Date(t))).body).toEqual({ ok: true, accounts: 1 }); expect([await me(a), await me(b)]).toEqual([401, 401]);
    expect(page(await come(agent(app), who))).toBe("/login?sso=blocked"); expect((await login(who.email)).status).toBe(401);
    await state("s-anna", true, new Date(t - 5000)); expect((await login(who.email)).status).toBe(401);
    await state("s-anna", true, new Date(t + 5000)); expect((await login(who.email)).status).toBe(200); expect(page(await come(agent(app), who))).toBe("/welcome");
  });
  it("remembers it for somebody without an account, and leaves suspensions of SampBidx alone", async () => {
    expect((await state("s-vic", false)).body).toEqual({ ok: true, accounts: 0 }); const vic = await prisma.user.findUniqueOrThrow({ where: { email: "vic@one.test" } });
    expect(page(await come(agent(app), { sub: "s-vic", email: vic.email }))).toBe("/login?sso=blocked"); expect(await links(vic.id)).toHaveLength(0);
    const tab = await prisma.user.update({ where: { email: "tab@one.test" }, data: { status: "INACTIVE" } }); await state("s-tab", false, new Date(Date.now() - 1000)); await state("s-tab", true); expect((await prisma.user.findUniqueOrThrow({ where: { id: tab.id } })).status).toBe("INACTIVE"); expect((await login(tab.email)).status).toBe(401);
  });
});

describe("Signing out at the identity server", () => {
  const token = (x: { sid?: string; sub?: string; aud?: string; events?: object; nonce?: string; jti?: string; age?: number; by?: CryptoKey; iss?: string }) => { const t = new SignJWT({ events: x.events ?? { [EVENT]: {} }, ...(x.sid ? { sid: x.sid } : {}), ...(x.nonce ? { nonce: x.nonce } : {}) }).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer(x.iss ?? issuer).setAudience(x.aud ?? "sampbidx").setIssuedAt(Math.floor(Date.now() / 1000) - (x.age ?? 0)).setJti(x.jti ?? randomUUID()); if (x.sub) t.setSubject(x.sub); return t.sign(x.by ?? key); };
  const send = (t: string) => request(app.getHttpServer()).post("/api/auth/sso/sampguard/backchannel-logout").type("form").send({ logout_token: t });
  const who = { sub: "s-anna", email: "anna@one.test" };
  it("ends the one session, or all that came from there, but none with the own password", async () => {
    const [a, b, c] = [agent(app), agent(app), agent(app)]; await come(a, { ...who, sid: "one" }); await come(b, { ...who, sid: "two" }); await c.post("/auth/login").send({ email: who.email, password: PW });
    expect((await send(await token({ sid: "one", sub: who.sub }))).status).toBe(200); expect([await me(a), await me(b), await me(c)]).toEqual([401, 200, 200]);
    expect((await send(await token({ sub: who.sub }))).status).toBe(200); expect([await me(b), await me(c)]).toEqual([401, 200]);
  });
  it("believes no message that is old, used twice, for another application, or signed by somebody else", async () => {
    const a = agent(app); await come(a, { ...who, sid: "safe" }); const x = { sid: "safe", sub: who.sub }, jti = randomUUID();
    for (const t of [{ ...x, age: 300 }, { ...x, aud: "samptrek" }, { ...x, by: other }, { ...x, nonce: "n" }, { ...x, events: {} }, { ...x, iss: "https://other.test" }, {}]) expect((await send(await token(t))).status).toBe(400);
    expect((await send("nonsense")).status).toBe(400); expect((await send(await token({ sid: "nobody", sub: who.sub, jti }))).status).toBe(200); expect((await send(await token({ ...x, jti }))).status).toBe(400); expect(await me(a)).toBe(200);
  });
});

describe("A trial for somebody with a Sampledge account", () => {
  const ask = (email: string, x: object = {}) => ({ id: randomUUID(), company: "Visit Research", name: "Vera Visit", email, phone: null, country: "IN", source: "www.sampledge.test", ...x });
  const start = async (b: object) => (await call("POST", "/trial/start", "trial.start", b)).body;
  it("opens without choosing a password, and keeps the answers that belong here", async () => {
    const r = await start(ask("vera@visit.test", { identity: { issuer, sub: "s-vera" }, answers: { website: "https://visit.test", city: "Pune", designation: "Head of Bids", usage: "Everything", terms: true } })); expect(r.outcome).toBe("started");
    const mail = MEMORY_OUTBOX.filter((m) => m.to === "vera@visit.test"); expect(mail).toHaveLength(1); expect(mail[0].text + (mail[0].html ?? "")).toContain("/api/auth/sso/sampguard/start?login_hint=vera%40visit.test"); expect(mail[0].text + (mail[0].html ?? "")).not.toContain("/activate?token=");
    expect(await prisma.tenant.findUniqueOrThrow({ where: { id: r.client.id } })).toMatchObject({ website: "https://visit.test", address: "Pune", status: "TRIAL" });
    const a = agent(app); expect(page(await come(a, { sub: "s-vera", email: "vera@visit.test" }))).toBe("/welcome"); expect((await a.get("/auth/me")).body).toMatchObject({ email: "vera@visit.test", level: "super" });
    expect((await start(ask("vera2@visit.test", { identity: { issuer, sub: "s-vera" } }))).outcome).toBe("exists");
  });
  it("still asks for a password without one, and refuses a strange server or a suspended person", async () => {
    expect((await start(ask("plain@visit.test"))).outcome).toBe("started"); expect(MEMORY_OUTBOX.find((m) => m.to === "plain@visit.test")!.text).toContain("/activate?token=");
    const n = await prisma.tenant.count(); expect((await start(ask("x@visit.test", { identity: { issuer: "https://other.test", sub: "s-x" } }))).outcome).toBe("refused"); expect((await start(ask("vic2@visit.test", { identity: { issuer, sub: "s-vic" } }))).outcome).toBe("refused"); expect(await prisma.tenant.count()).toBe(n);
  });
});

describe("Switching it off", () => {
  it("removes the button, stops a sign-in under way, and leaves passwords alone", async () => {
    const a = agent(app), s = await a.get("/auth/sso/sampguard/start"); await owner.put("/console/sampguard").send({ ssoEnabled: false });
    expect(page(new URL((await a.get(answer(s.headers.location, { sub: "s-anna", email: "anna@one.test" }))).headers.location))).toBe("/login?sso=failed");
    expect((await agent(app).get("/auth/options")).body.sso).toMatchObject({ sampguard: false, buttons: [], registerUrl: null }); expect(page(new URL((await agent(app).get("/auth/sso/sampguard/start")).headers.location))).toBe("/login?sso=unavailable"); expect((await login("anna@one.test")).status).toBe(200);
  });
});
