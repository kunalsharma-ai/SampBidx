import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { authenticator } from "otplib";
import request from "supertest";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";
import { codeOf, startStandIn } from "./sampconnect-standin";
import { SampConnectService } from "../src/sampconnect/sampconnect.service";
import { resetRateLimits } from "../src/common/ratelimit";

/** One-click opening from SampConnect, against a stand-in that gives out and exchanges the one-time codes. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
const OURS = "https://bids.example.com", PASSWORD = "N3w!Secure-Pass";
let app: INestApplication, sc: SampConnectService, con: A, mock: Awaited<ReturnType<typeof startStandIn>>;
let acme = "", beta = "";
const ids: Record<string, string> = {}, mail: Record<string, string> = {};
const env = { ...process.env };

/** A browser: keeps its cookies, sends the Lax ones with its own GET requests only, and follows our redirects. */
class Browser {
  cookies: Record<string, string> = {};
  raw: string[] = [];
  private async send(method: "get" | "post", path: string, o: { origin?: string | null; form?: object; json?: object; lax?: boolean } = {}) {
    let r = request(app.getHttpServer())[method](`/api${path}`).set("User-Agent", "Mozilla/5.0 (X11; Linux x86_64) Chrome/140.0");
    if (o.lax !== false) r = r.set("Cookie", Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join("; "));
    if (o.origin) r = r.set("Origin", o.origin);
    const res = await (o.form ? r.type("form").send(o.form) : o.json ? r.set("x-sbx-csrf", "1").send(o.json) : r);
    for (const c of (res.headers["set-cookie"] as unknown as string[] | undefined) ?? []) { this.raw.push(c); const [, k, v] = /^([^=]+)=([^;]*)/.exec(c)!; if (v && !/Expires=Thu, 01 Jan 1970/.test(c)) this.cookies[k] = v; else delete this.cookies[k]; }
    return res;
  }
  post(code: string | undefined, origin: string | null = mock.url) { return this.send("post", "/sampconnect/open", { origin, form: code === undefined ? {} : { code }, lax: false }); }
  finish() { return this.send("get", "/sampconnect/open/finish"); }
  /** The whole click. Returns what the last page is called with. */
  async open(code: string | undefined, origin?: string | null) {
    const r = await this.post(code, origin);
    expect(r.status).toBe(303);
    if (r.headers.location !== "/sampconnect/open/finish") return r.headers.location;
    return (await this.finish()).headers.location as string;
  }
  get(path: string) { return this.send("get", path); }
  answer(yes: boolean) { return this.send("post", "/sampconnect/open/answer", { json: { yes } }); }
  async me() { const r = await this.get("/auth/me"); return r.status === 200 ? { id: r.body.id, tenant: r.body.tenant?.id, stage: r.body.stage } : r.status; }
  async signIn(email: string) { const r = await this.send("post", "/auth/login", { json: { email, password: PASSWORD } }); expect(r.status).toBe(200); return this; }
}
const problem = (p: string) => `/sampconnect?problem=${p}`;
const lastAudit = () => prisma.auditLog.findFirstOrThrow({ where: { action: { startsWith: "sampconnect.open" } }, orderBy: { at: "desc" } });
const sessions = (userId?: string) => prisma.session.count({ where: { revokedAt: null, ...(userId ? { userId } : {}) } });
const exchanges = () => mock.of(/open\/exchange$/).length;

beforeAll(async () => {
  await resetDb();
  Object.assign(process.env, { INTEGRATIONS_ALLOW_PRIVATE: "true", INTEGRATIONS_ALLOW_HTTP: "true", WEB_ORIGIN: OURS });
  mock = await startStandIn();
  const made = await makeApp();
  app = made.app; sc = app.get(SampConnectService);
  con = await setupConsole(app, made.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const planId = (await con.post("/console/plans").send({ name: "Pro", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 300, storageGb: 5 }, features: ["dashboard", "notifications"] })).body.id;
  const client = async (name: string, slug: string, email: string) => (await con.post("/console/clients").send({ name, slug, planId, admin: { name: "Alex Kim", email } })).body;
  // The two owners have the same name. An e-mail address exists only once in SampBidx, so SampConnect reports the same one for both below.
  const a = await client("Acme Research", "acme", "alex@acme.example"), b = await client("Beta Insights", "beta", "alex@beta.example");
  acme = a.client.id; beta = b.client.id;
  const sue = await signIn(app, a.admin.username, null);
  await signIn(app, b.admin.username, null);
  for (const n of ["max", "ena", "ivo", "ron", "new"]) {
    const u = (await sue.post("/org/users").send({ name: `${n} Shah`, email: `${n}@acme.example`, role: "MEMBER" })).body;
    if (n !== "new") await signIn(app, u.username, null);
  }
  for (const u of await prisma.user.findMany()) { const k = u.isPlatform ? "console" : u.email === "alex@beta.example" ? "alexB" : u.email === "alex@acme.example" ? "alexA" : u.email.split("@")[0]; ids[k] = u.id; mail[k] = u.email; }
  await prisma.user.update({ where: { id: ids.ivo }, data: { status: "INACTIVE" } });
  await prisma.user.update({ where: { id: ids.ron }, data: { status: "ARCHIVED", deletedAt: new Date() } });
});
beforeEach(() => { Object.assign(mock, { down: null, exchangeStatus: 200, hang: false }); });
afterAll(async () => {
  await app.close(); await mock.stop(); await prisma.$disconnect();
  for (const k of ["INTEGRATIONS_ALLOW_PRIVATE", "INTEGRATIONS_ALLOW_HTTP", "WEB_ORIGIN"]) if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k];
});

describe("Telling SampConnect that SampBidx is ready", () => {
  it("does nothing before the Console connected it, and no click works", async () => {
    await sc.tick();
    expect(await new Browser().open("x")).toBe(problem("unreachable"));
    expect(mock.hits).toHaveLength(0);
  });
  it("an older SampConnect does not break the connection, and is asked again later", async () => {
    mock.openRoute = false;
    expect((await con.put("/console/sampconnect").send({ code: codeOf(mock.base, mock.partnerKey) })).body).toMatchObject({ status: "CONNECTED", lastError: null });
    const asked = () => mock.of(/me\/open$/).length, before = asked();
    await sc.tick();
    expect(asked()).toBe(before);
    mock.openRoute = true;
    const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61 * 60_000);
    await sc.tick(); clock.mockRestore();
    expect(mock.openUrl).toBe(`${OURS}/sampconnect/open`);
    const done = asked(); await sc.tick();
    expect(asked()).toBe(done);
  });
  it("says it again at a test and after a restart", async () => {
    mock.openUrl = null;
    await con.post("/console/sampconnect/test");
    expect(mock.openUrl).toBe(`${OURS}/sampconnect/open`);
    mock.openUrl = null;
    const again = await makeApp();
    await again.app.get(SampConnectService).tick();
    await again.app.close();
    expect(mock.openUrl).toBe(`${OURS}/sampconnect/open`);
  });
});

describe("Everybody lands in their own account", () => {
  it("two people, each from their own SampConnect", async () => {
    for (const who of ["max", "ena"]) {
      const b = new Browser();
      expect(await b.open(mock.click(acme, ids[who]))).toBe("/sampconnect?in=new");
      expect(await b.me()).toEqual({ id: ids[who], tenant: acme, stage: "FULL" });
      expect(b.cookies.sbx_sc_open).toBeUndefined();
      const s = await prisma.session.findFirstOrThrow({ where: { userId: ids[who] }, orderBy: { createdAt: "desc" } });
      expect(s).toMatchObject({ method: "sampconnect", remember: false, userAgent: expect.stringContaining("Chrome") });
      expect(Math.round((+s.expiresAt - +s.createdAt) / 3600_000)).toBe(12);
      expect(await lastAudit()).toMatchObject({ action: "sampconnect.opened", tenantId: acme, actorId: ids[who], details: { reason: "signed_in" } });
    }
  });
  it("two companies with a person of the same name and, in SampConnect, the same e-mail", async () => {
    for (const [org, who] of [[acme, "alexA"], [beta, "alexB"]]) {
      const b = new Browser();
      await b.open(mock.click(org, ids[who], { email: "alex@same.example" }));
      expect(await b.me()).toEqual({ id: ids[who], tenant: org, stage: "FULL" });
    }
  });
  it("an e-mail that matches somebody else does not change which account opens", async () => {
    const b = new Browser();
    await b.open(mock.click(acme, ids.max, { email: mail.ena }));
    expect(await b.me()).toMatchObject({ id: ids.max });
  });
  it("keeps the code out of addresses, cookies, the database and the log", async () => {
    const b = new Browser(), code = mock.click(acme, ids.max), r = await b.post(code);
    expect(r.headers).toMatchObject({ location: "/sampconnect/open/finish", "cache-control": "no-store", "referrer-policy": "no-referrer" });
    const f = await b.finish();
    expect(f.headers).toMatchObject({ "cache-control": "no-store", "referrer-policy": "no-referrer" });
    expect(b.raw.find((c) => c.startsWith("sbx_sc_open="))).toMatch(/HttpOnly; Secure; SameSite=Lax/);
    await new Browser().open("oc_never_given_out");
    const kept = JSON.stringify([b.raw, r.headers, f.headers, await prisma.auditLog.findMany(), await prisma.loginEvent.findMany(), await prisma.sampConnectOpening.findMany(), await prisma.sampConnectLog.findMany()], (_, v) => (typeof v === "bigint" ? String(v) : v));
    expect(kept).not.toContain(code); expect(kept).not.toContain("oc_never_given_out"); expect(kept).not.toContain("pk_sampbidx_");
  });
  it("ignores an address in the request", async () => {
    const b = new Browser();
    const r = await request(app.getHttpServer()).post("/api/sampconnect/open?next=https://evil.example").set("Origin", mock.url).type("form").send({ code: mock.click(acme, ids.max), next: "https://evil.example", redirect: "//evil.example" });
    expect(r.headers.location).toBe("/sampconnect/open/finish");
    expect((await b.get("/sampconnect/open")).headers.location).toBe(problem("expired"));
  });
});

describe("Refused codes", () => {
  it("used, expired, made up, missing, and for another app", async () => {
    const used = mock.click(acme, ids.max);
    await new Browser().open(used);
    for (const code of [used, mock.click(acme, ids.max, {}, { ms: -1 }), "made-up", mock.click(acme, ids.max, {}, { app: "sampforce" }), undefined]) {
      const b = new Browser();
      expect(await b.open(code)).toBe(problem("expired"));
      expect([await b.me(), b.cookies]).toEqual([401, {}]);
    }
    expect(await lastAudit()).toMatchObject({ action: "sampconnect.open_refused", details: { reason: "no_code" } });
  });
  it("a wrong, missing or hidden origin, without asking SampConnect", async () => {
    const before = exchanges(), code = mock.click(acme, ids.max);
    for (const origin of ["https://evil.example", OURS, "null", null, `${mock.url}.evil.example`]) expect(await new Browser().open(code, origin)).toBe(problem("expired"));
    expect(exchanges()).toBe(before);
    expect(await lastAudit()).toMatchObject({ details: { reason: "wrong_origin" } });
    expect(await new Browser().open(code)).toBe("/sampconnect?in=new");
  });
  it("the reference works once, for 60 seconds, and only in the browser that has it", async () => {
    const a = new Browser(); await a.post(mock.click(acme, ids.max));
    expect((await new Browser().finish()).headers.location).toBe(problem("expired"));
    const copy = new Browser(); copy.cookies = { ...a.cookies };
    expect((await a.finish()).headers.location).toBe("/sampconnect?in=new");
    expect((await copy.finish()).headers.location).toBe(problem("expired"));
    const late = new Browser(); await late.post(mock.click(acme, ids.max));
    expect(+(await prisma.sampConnectOpening.findFirstOrThrow()).expiresAt - Date.now()).toBeLessThanOrEqual(60_000);
    await prisma.sampConnectOpening.updateMany({ data: { expiresAt: new Date(Date.now() - 1) } });
    expect((await late.finish()).headers.location).toBe(problem("expired"));
    expect(await late.me()).toBe(401);
  });
  it("SampConnect down, silent or strange: nobody is signed in, and the exchange is never repeated", async () => {
    const before = await sessions();
    await con.post("/console/sampconnect/test");
    await new Browser().open(mock.click(acme, ids.max)); // its web address is known now
    for (const set of [{ down: { status: 500, code: "INTERNAL", message: "down" } }, { down: { status: 401, code: "UNAUTHENTICATED", message: "key off" } }, { exchangeStatus: 201 }, { exchangeStatus: 202 }]) {
      Object.assign(mock, { down: null, exchangeStatus: 200 }, set);
      const n = exchanges();
      expect(await new Browser().open(mock.click(acme, ids.max))).toBe(problem("unreachable"));
      expect(exchanges()).toBe(n + 1);
    }
    Object.assign(mock, { down: null, exchangeStatus: 200 });
    for (const bad of [{ twoStep: "yes" }, { externalUserId: "" }, { externalOrgId: 7 }]) expect(await new Browser().open(mock.click(acme, ids.max, bad))).toBe(problem("unreachable"));
    mock.hang = true;
    const n = exchanges(), from = Date.now();
    expect(await new Browser().open(mock.click(acme, ids.max))).toBe(problem("unreachable"));
    expect(Date.now() - from).toBeLessThan(12_000); expect(exchanges()).toBe(n + 1);
    expect(await sessions()).toBe(before + 1);
    // One refused exchange must not stop the chat connection
    expect((await prisma.sampConnectConfig.findUniqueOrThrow({ where: { id: 1 } })).status).toBe("CONNECTED");
  });
  it("switched off in the Console", async () => {
    await con.put("/console/sampconnect").send({ enabled: false });
    expect(await new Browser().open(mock.click(acme, ids.max))).toBe(problem("unreachable"));
    await con.put("/console/sampconnect").send({ enabled: true });
    expect(await new Browser().open(mock.click(acme, ids.max))).toBe("/sampconnect?in=new");
  });
  it("too many failed attempts from one address; successful ones do not count", async () => {
    process.env.TEST_RATE_LIMITS = "on"; resetRateLimits();
    try {
      for (let i = 0; i < 20; i++) expect(await new Browser().open(mock.click(acme, ids.max))).toBe("/sampconnect?in=new");
      const before = exchanges();
      for (let i = 0; i < 32; i++) await new Browser().post("made-up");
      expect(exchanges() - before).toBe(30);
      expect(await new Browser().open(mock.click(acme, ids.max))).toBe(problem("unreachable"));
    } finally { delete process.env.TEST_RATE_LIMITS; resetRateLimits(); }
  });
});

describe("Refused accounts", () => {
  const refused = async (org: string, person: string, p: string, reason: string) => {
    const b = new Browser(), before = [await prisma.user.count(), await prisma.tenant.count(), await sessions()];
    expect(await b.open(mock.click(org, person, { email: mail.max }))).toBe(problem(p));
    expect([await prisma.user.count(), await prisma.tenant.count(), await sessions()]).toEqual(before);
    expect(await b.me()).toBe(401);
    expect(await lastAudit()).toMatchObject({ action: "sampconnect.open_refused", details: { reason } });
  };
  it("inactive, not activated and removed people", async () => {
    await refused(acme, ids.ivo, "inactive", "person_inactive");
    await refused(acme, ids.new, "inactive", "not_activated");
    await refused(acme, ids.ron, "unknown", "person_not_found");
    expect(await prisma.loginEvent.findFirst({ where: { userId: ids.ivo, success: false } })).toMatchObject({ reason: "sampconnect:person_inactive" });
  });
  it("never makes an account for somebody unknown, or for the right person in the wrong company", async () => {
    await refused(acme, "nobody-here", "unknown", "person_not_found");
    await refused("no-such-company", ids.max, "unknown", "company_not_found");
    await refused(beta, ids.max, "unknown", "person_not_found");
  });
  it("Console accounts, in every spelling", async () => {
    await refused(acme, `operator:${ids.console}`, "unknown", "console_account");
    await refused(acme, ids.console, "unknown", "console_account");
    await refused(`operator:${acme}`, ids.max, "unknown", "console_account");
  });
  it("an inactive company", async () => {
    for (const status of ["SUSPENDED", "INACTIVE", "ARCHIVED"] as const) {
      await prisma.tenant.update({ where: { id: beta }, data: { status } });
      await refused(beta, ids.alexB, "inactive", "company_inactive");
    }
    await prisma.tenant.update({ where: { id: beta }, data: { status: "ACTIVE" } });
  });
  it("checks again when the browser comes back", async () => {
    const b = new Browser(); await b.post(mock.click(acme, ids.ena));
    await prisma.user.update({ where: { id: ids.ena }, data: { status: "INACTIVE" } });
    expect((await b.finish()).headers.location).toBe(problem("inactive"));
    await prisma.user.update({ where: { id: ids.ena }, data: { status: "ACTIVE" } });
  });
});

describe("Somebody is signed in already", () => {
  it("the same person keeps the session", async () => {
    const b = await new Browser().signIn(mail.max), token = b.cookies.sbx_session, n = await sessions(ids.max);
    expect(await b.open(mock.click(acme, ids.max))).toBe("/sampconnect?in=kept");
    expect([b.cookies.sbx_session, await sessions(ids.max)]).toEqual([token, n]);
  });
  it("a different person is asked, and nothing changes until Yes", async () => {
    const b = await new Browser().signIn(mail.max), token = b.cookies.sbx_session, n = [await sessions(ids.max), await sessions(ids.ena)];
    expect(await b.open(mock.click(acme, ids.ena))).toBe("/sampconnect?ask=1");
    for (let i = 0; i < 2; i++) expect((await b.get("/sampconnect/open/question")).body).toEqual({ current: { name: "max Shah", email: mail.max }, next: { name: "ena Shah", email: mail.ena } });
    expect([await sessions(ids.max), await sessions(ids.ena)]).toEqual(n);
    expect(await b.me()).toMatchObject({ id: ids.max });
    // Without our header, as from another website, the button does nothing
    const forged = await request(app.getHttpServer()).post("/api/sampconnect/open/answer").set("Cookie", Object.entries(b.cookies).map(([k, v]) => `${k}=${v}`).join("; ")).type("form").send({ yes: true });
    expect(forged.status).toBe(403);
    expect(await b.me()).toMatchObject({ id: ids.max });
    expect((await b.answer(true)).body).toEqual({ in: "new" });
    expect(await b.me()).toMatchObject({ id: ids.ena });
    expect(b.cookies.sbx_session).not.toBe(token);
    const old = new Browser(); old.cookies = { sbx_session: token };
    expect(await old.me()).toBe(401);
    expect((await b.answer(true)).status).toBe(410);
  });
  it("No keeps everything and uses the question up", async () => {
    const b = await new Browser().signIn(mail.max), token = b.cookies.sbx_session;
    await b.open(mock.click(acme, ids.ena));
    const ref = b.cookies.sbx_sc_open;
    expect((await b.answer(false)).body).toEqual({ in: "kept" });
    expect(b.cookies).toEqual({ sbx_session: token });
    b.cookies.sbx_sc_open = ref;
    expect((await b.answer(true)).status).toBe(410);
    expect(await b.me()).toMatchObject({ id: ids.max });
  });
  it("a third person who signed in meanwhile is not signed out, and the question cannot be skipped", async () => {
    const b = await new Browser().signIn(mail.max); await b.open(mock.click(acme, ids.ena));
    const ref = b.cookies.sbx_sc_open, c = await new Browser().signIn(mail.alexA);
    c.cookies.sbx_sc_open = ref;
    expect((await c.get("/sampconnect/open/question")).status).toBe(410);
    expect((await c.answer(true)).status).toBe(410);
    expect(await c.me()).toMatchObject({ id: ids.alexA });
    const d = await new Browser().signIn(mail.max); await d.open(mock.click(acme, ids.ena));
    expect((await d.finish()).headers.location).toBe(problem("expired"));
    expect(await d.me()).toMatchObject({ id: ids.max });
  });
  it("a session that has ended does not count", async () => {
    const b = await new Browser().signIn(mail.max);
    await prisma.session.updateMany({ where: { userId: ids.max }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect(await b.open(mock.click(acme, ids.ena))).toBe("/sampconnect?in=new");
    expect(await b.me()).toMatchObject({ id: ids.ena });
  });
});

describe("Two-step verification", () => {
  let secret = "";
  beforeAll(async () => {
    const a = await signIn(app, mail.alexB, PASSWORD);
    secret = (await a.post("/auth/mfa/setup")).body.secret;
    expect((await a.post("/auth/mfa/confirm").send({ code: authenticator.generate(secret) })).status).toBe(200);
  });
  it("asks for our own code when SampConnect did not ask for one", async () => {
    const b = new Browser();
    await b.open(mock.click(beta, ids.alexB, { twoStep: false }));
    expect(await b.me()).toMatchObject({ id: ids.alexB, stage: "MFA" });
    expect((await b.get("/notifications")).status).toBe(403);
    const r = await request(app.getHttpServer()).post("/api/auth/mfa/verify").set("x-sbx-csrf", "1").set("Cookie", `sbx_session=${b.cookies.sbx_session}`).send({ code: authenticator.generate(secret) });
    expect(r.status).toBe(200);
    expect(await b.me()).toMatchObject({ stage: "FULL" });
  });
  it("does not ask again when SampConnect did", async () => {
    const b = new Browser();
    await b.open(mock.click(beta, ids.alexB, { twoStep: true }));
    expect(await b.me()).toMatchObject({ id: ids.alexB, stage: "FULL" });
  });
  it("still asks after the question, and after an unfinished sign-in", async () => {
    const b = await new Browser().signIn(mail.max);
    await b.open(mock.click(beta, ids.alexB)); await b.answer(true);
    expect(await b.me()).toMatchObject({ id: ids.alexB, stage: "MFA" });
    await b.open(mock.click(beta, ids.alexB));
    expect(await b.me()).toMatchObject({ id: ids.alexB, stage: "MFA" });
  });
});

describe("What was there before", () => {
  it("the normal login, and every other address still needs the CSRF header", async () => {
    const b = await new Browser().signIn(mail.max);
    expect(await b.me()).toEqual({ id: ids.max, tenant: acme, stage: "FULL" });
    expect((await request(app.getHttpServer()).post("/api/auth/login").set("Origin", mock.url).type("form").send({ email: mail.max, password: PASSWORD })).status).toBe(403);
    const a = agent(app);
    expect((await a.post("/auth/login").send({ email: mail.max, password: "wrong" })).status).toBe(401);
  });
});
