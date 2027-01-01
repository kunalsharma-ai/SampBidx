import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { createHash } from "crypto";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";
import { codeOf, startStandIn } from "./sampconnect-standin";
import { SampConnectService } from "../src/sampconnect/sampconnect.service";
import { resetRateLimits } from "../src/common/ratelimit";
import { decryptSecret } from "../src/common/crypto";

/** SampConnect as the chat of every client: automatic organisations and people, opening signed in, Console settings. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication, sc: SampConnectService, con: A, sue: A, max: A, ola: A;
let mock: Awaited<ReturnType<typeof startStandIn>>;
let t1 = "", t2 = "", team = "", planId = "";
const ids: Record<string, string> = {};
const env = { ...process.env };

const state = (tenantId: string) => prisma.sampConnectState.findUniqueOrThrow({ where: { tenantId } });
const link = (tenantId: string, userId: string) => prisma.sampConnectLink.findUnique({ where: { tenantId_userId: { tenantId, userId } } });
const launch = (who: A, body: object = {}) => who.post("/sampconnect/chat/launch").send({ view: "embed", ...body });
const status = async (who: A) => (await who.get("/sampconnect/chat/status")).body;
/** One look of the worker, as if a minute had passed */
const tick = async () => { await prisma.sampConnectState.updateMany({ data: { peopleCheckedAt: null } }); await sc.tick(); };
const client = async (name: string, slug: string, email: string) => (await con.post("/console/clients").send({ name, slug, planId, admin: { name: `${name} Admin`, email } })).body;

beforeAll(async () => {
  await resetDb();
  Object.assign(process.env, { INTEGRATIONS_ALLOW_PRIVATE: "true", INTEGRATIONS_ALLOW_HTTP: "true", WEB_ORIGIN: "https://bids.example.com" });
  mock = await startStandIn();
  const made = await makeApp();
  app = made.app;
  sc = app.get(SampConnectService);
  con = await setupConsole(app, made.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  // A plan without the SampConnect feature: the chat must work without it
  planId = (await con.post("/console/plans").send({ name: "Pro", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 300, storageGb: 5 }, features: ["dashboard", "notifications"] })).body.id;
  const c1 = await client("Acme Research", "acme", "sue@acme.example"), c2 = await client("Beta Insights", "beta", "ola@beta.example");
  t1 = c1.client.id; t2 = c2.client.id;
  sue = await signIn(app, c1.admin.username, null);
  ola = await signIn(app, c2.admin.username, null);
  team = (await sue.post("/org/teams").send({ name: "Europe" })).body.id;
  const u = (await sue.post("/org/users").send({ name: "Max Shah", email: "max@acme.example", role: "ADMIN", workspaceId: team, title: "Bid Manager" })).body;
  max = await signIn(app, u.username, null);
  await sue.post("/org/users").send({ name: "Ena Roy", email: "ena@acme.example", role: "MEMBER", workspaceId: team });
  for (const x of await prisma.user.findMany()) ids[x.name.split(" ")[0]] = x.id;
  ids.Sue = c1.admin.id ?? (await prisma.user.findUniqueOrThrow({ where: { email: "sue@acme.example" } })).id;
  ids.Ola = (await prisma.user.findUniqueOrThrow({ where: { email: "ola@beta.example" } })).id;
});

afterAll(async () => {
  await app.close();
  await mock.stop();
  await prisma.$disconnect();
  for (const k of ["INTEGRATIONS_ALLOW_PRIVATE", "INTEGRATIONS_ALLOW_HTTP", "WEB_ORIGIN"]) if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k];
});

describe("Before the Console sets it up", () => {
  it("is off everywhere", async () => {
    expect(await status(max)).toMatchObject({ state: "OFF" });
    const r = await launch(max);
    expect([r.status, r.body.code]).toEqual([503, "SAMPCONNECT_OFF"]);
    expect((await agent(app).get("/public/sampconnect-frame")).body).toEqual({ origin: null });
    await sc.tick();
    expect(mock.hits).toHaveLength(0);
  });
});

describe("Console settings", () => {
  it("accepts only a SampBidx partner key and only from the Console", async () => {
    expect((await sue.get("/console/sampconnect")).status).toBe(403);
    expect((await sue.put("/console/sampconnect").send({ enabled: false })).status).toBe(403);
    expect((await con.put("/console/sampconnect").send({ url: mock.url })).status).toBe(400);
    expect((await con.put("/console/sampconnect").send({ url: mock.url, key: "sk_sampbidx_0123456789" })).status).toBe(400);
  });

  it("shows a wrong key, then finds the API under /api, and never shows the key again", async () => {
    const bad = await con.put("/console/sampconnect").send({ url: mock.url, key: "pk_sampbidx_wrongwrong" });
    expect(bad.body).toMatchObject({ status: "ERROR", hasKey: true });
    const r = await con.put("/console/sampconnect").send({ url: `${mock.url}/`, key: mock.partnerKey });
    expect(r.body).toMatchObject({ status: "CONNECTED", url: mock.base, webOrigin: mock.url, warning: null, lastError: null, ourOrigin: "https://bids.example.com" });
    expect(JSON.stringify(r.body)).not.toContain("pk_");
    const cfg = await prisma.sampConnectConfig.findUniqueOrThrow({ where: { id: 1 } });
    expect(cfg.partnerKeyEnc).not.toContain("pk_");
    expect(JSON.stringify(await prisma.auditLog.findMany({ where: { action: { startsWith: "sampconnect" } }, select: { details: true } }))).not.toContain("pk_");
  });

  it("warns when SampConnect does not list our address, and refuses another product's key", async () => {
    mock.origins = []; mock.originsRoute = false;
    expect((await con.post("/console/sampconnect/test")).body).toMatchObject({ status: "CONNECTED", warning: expect.stringContaining("https://bids.example.com") });
    mock.origins = ["https://bids.example.com/"]; mock.product = "sampforce";
    expect((await con.post("/console/sampconnect/test")).body).toMatchObject({ status: "ERROR", lastError: expect.stringContaining("another Sampledge product") });
    mock.product = "sampbidx"; mock.originsRoute = true;
    expect((await con.post("/console/sampconnect/test")).body.status).toBe("CONNECTED");
  });

  it("gives the web server the frame address, asks at most every five minutes and fails closed", async () => {
    const asks = () => mock.of(/partner\/me$/).length;
    const ask = async () => (await agent(app).get("/public/sampconnect-frame")).body.origin;
    const before = asks();
    expect([await ask(), await ask(), await ask()]).toEqual([mock.url, mock.url, mock.url]);
    expect(asks()).toBe(before + 1);
    const real = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(real + 5 * 60_000 + 1000);
    mock.down = { status: 500, code: "INTERNAL", message: "down" };
    expect(await ask()).toBeNull();
    expect(asks()).toBe(before + 2);
    clock.mockRestore();
    mock.down = null;
    await con.post("/console/sampconnect/test");
    expect(await ask()).toBe(mock.url);
  });
});

describe("Connection code", () => {
  const paste = (code: string) => con.put("/console/sampconnect").send({ code });
  const cfg = () => prisma.sampConnectConfig.findUniqueOrThrow({ where: { id: 1 } });

  it("fills address and key at once, sealed, and tells SampConnect our address", async () => {
    mock.origins = [];
    const r = await paste(` ${codeOf(mock.base, mock.partnerKey)} `);
    expect(r.body).toMatchObject({ status: "CONNECTED", url: mock.base, warning: null, partnerName: "SampBidx", ourOrigin: "https://bids.example.com" });
    expect(mock.origins).toEqual(["https://bids.example.com"]);
    expect(mock.of(/partner\/me/).slice(-3).map((h) => [h.method, h.path, h.body])).toEqual([["GET", "/api/v1/partner/me", {}], ["PUT", "/api/v1/partner/me/origins", { origins: ["https://bids.example.com"] }], ["PUT", "/api/v1/partner/me/open", { openUrl: "https://bids.example.com/sampconnect/open" }]]);
    expect(decryptSecret((await cfg()).partnerKeyEnc!)).toBe(mock.partnerKey);
    const written = JSON.stringify([r.body, await cfg(), await prisma.auditLog.findMany({ where: { action: { startsWith: "sampconnect" } }, select: { details: true } })]);
    expect(written).not.toMatch(/pk_|scc1_/);
  });

  it("refuses an incomplete code or the code of another app and keeps what is stored", async () => {
    const before = await cfg(), good = codeOf(mock.base, mock.partnerKey);
    for (const bad of [good.slice(0, -12), "scc1_", "scc1_%%%", mock.partnerKey, codeOf(mock.base, "sk_sampbidx_0123456789"), codeOf("javascript:alert(1)", mock.partnerKey), codeOf(undefined, mock.partnerKey), codeOf(mock.base, null), `scc1_${Buffer.from("null").toString("base64url")}`]) {
      const r = await paste(bad);
      expect([bad, r.status, r.body.message]).toEqual([bad, 400, "This connection code is incomplete. Copy it again from SampConnect Console > Connected apps."]);
    }
    expect((await paste(codeOf(mock.base, "pk_sampforce_0123456789"))).body.message).toContain("belongs to another app");
    expect(await cfg()).toEqual(before);
    expect((await sue.put("/console/sampconnect").send({ code: good })).status).toBe(403);
  });

  it("asks for a new code when SampConnect refuses it, and says so only in the Console", async () => {
    const r = await paste(codeOf(mock.base, "pk_sampbidx_replaced000"));
    expect(r.body).toMatchObject({ status: "ERROR", lastError: "SampConnect refused this connection code. Paste a new one from SampConnect Console > Connected apps." });
    const x = await launch(sue);
    expect(x.status).toBe(503);
    expect(x.body.message).toBe("SampConnect cannot be opened right now. Please try again later.");
    expect((await status(sue)).message ?? "").not.toContain("Paste");
    expect((await paste(codeOf(mock.base, mock.partnerKey))).body.status).toBe("CONNECTED");
  });

  it("still connects with an older SampConnect and names the address to add by hand", async () => {
    mock.originsRoute = false; mock.origins = [];
    expect((await con.post("/console/sampconnect/test")).body).toMatchObject({ status: "CONNECTED", warning: "Add https://bids.example.com in SampConnect Console > Connected apps > SampBidx > More." });
    mock.origins = ["https://bids.example.com"];
    expect((await con.post("/console/sampconnect/test")).body).toMatchObject({ status: "CONNECTED", warning: null });
    mock.originsRoute = true;
  });
});

describe("Organisations", () => {
  it("opens at the first click, before the worker has run", async () => {
    expect(await status(max)).toMatchObject({ state: "PENDING", account: "NONE" });
    const r = await launch(max);
    expect(r.status).toBe(200);
    expect(r.body.origin).toBe(mock.url);
    expect(r.body.url).toMatch(/\/launch#code=.*&embed=1&app=sampbidx$/);
    expect(Object.keys(r.body).sort()).toEqual(["origin", "url"]);
    const body = mock.of(/integration\/launch$/).at(-1)!.body;
    expect(body).toMatchObject({ user: { externalUserId: ids.Max }, view: "embed", mode: "communication" });
    expect(await status(max)).toMatchObject({ state: "READY", account: "READY", message: null });
    const org = mock.orgs.get(t1)!;
    expect(org).toMatchObject({ name: "Acme Research", status: "active", owner: ids.Sue });
    // Only the person who clicked so far
    expect([...org.people.keys()]).toEqual([ids.Max]);
  });

  it("keeps the client's key sealed as its connection and never sends it out", async () => {
    const c = await prisma.integrationConnection.findUniqueOrThrow({ where: { tenantId_provider: { tenantId: t1, provider: "sampconnect" } } });
    expect(JSON.stringify(c)).not.toContain("sk_");
    expect(JSON.parse(decryptSecret(c.credentialsEnc!)).token).toBe(mock.orgs.get(t1)!.key);
    expect(c).toMatchObject({ status: "CONNECTED", baseUrl: mock.base, options: { preparedBy: "SampBidX (automatic)" } });
  });

  it("the worker makes the others and does nothing the second time", async () => {
    await tick();
    expect(mock.orgs.get(t2)).toMatchObject({ name: "Beta Insights", owner: ids.Ola });
    expect((await state(t2)).provisionStatus).toBe("READY");
    const n = mock.hits.length;
    await tick();
    expect(mock.hits.length).toBe(n);
  });

  it("sends a new name, and nothing else", async () => {
    await prisma.tenant.update({ where: { id: t1 }, data: { name: "Acme Global" } });
    const n = mock.hits.length;
    await tick();
    expect(mock.hits.slice(n).map((h) => h.path)).toEqual([`/api/v1/partner/orgs/${t1}`]);
    expect(mock.orgs.get(t1)!.name).toBe("Acme Global");
    await prisma.tenant.update({ where: { id: t1 }, data: { name: "Acme Research" } });
    await tick();
  });

  it("two clicks at the same moment make one organisation", async () => {
    const c = await client("Gamma", "gamma", "gil@gamma.example"), gil = await signIn(app, c.admin.username, null);
    const all = await Promise.all([launch(gil), launch(gil), launch(gil)]);
    expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
    expect(mock.of(new RegExp(`orgs/${c.client.id}$`), "PUT")).toHaveLength(1);
    ids.gamma = c.client.id;
  });

  it("asks for a new key when the first answer was lost", async () => {
    const c = await client("Delta", "delta", "dee@delta.example");
    mock.loseKeyOnce = true;
    await tick();
    expect(await state(c.client.id)).toMatchObject({ provisionStatus: "FAILED", provisionAttempts: 1 });
    await prisma.sampConnectState.update({ where: { tenantId: c.client.id }, data: { provisionNextAt: new Date(0) } });
    await tick();
    expect((await state(c.client.id)).provisionStatus).toBe("READY");
    expect(mock.of(new RegExp(`orgs/${c.client.id}$`)).at(-1)!.body.issueModuleKey).toBe(true);
    expect((await launch(await signIn(app, c.admin.username, null))).status).toBe(200);
  });

  it("waits longer after each failure, up to an hour, and the Console can try again at once", async () => {
    const c = await client("Epsilon", "epsilon", "eve@eps.example"), id = c.client.id;
    mock.orgProblem = { status: 500, code: "INTERNAL", message: "SampConnect has a problem" };
    const waits: number[] = [];
    for (let i = 0; i < 8; i++) {
      await prisma.sampConnectState.updateMany({ where: { tenantId: id }, data: { provisionNextAt: new Date(0) } });
      const now = Date.now();
      await sc.tick();
      waits.push(Math.round(((await state(id)).provisionNextAt!.getTime() - now) / 60_000));
    }
    expect(waits).toEqual([1, 2, 4, 8, 16, 32, 60, 60]);
    const n = mock.hits.length;
    await sc.tick();
    expect(mock.hits.length).toBe(n);
    // The same problem is written down once
    expect(await prisma.sampConnectLog.count({ where: { tenantId: id, status: "FAILED" } })).toBe(1);
    const o = (await con.get("/console/sampconnect")).body;
    expect(o.counts.clients.failed).toBe(1);
    expect(o.clients.find((x: { id: string }) => x.id === id)).toMatchObject({ state: "FAILED", error: "SampConnect has a problem" });
    const eve = await signIn(app, c.admin.username, null), r = await launch(eve);
    expect([r.status, r.body.code, r.body.message]).toEqual([503, "SAMPCONNECT_NOT_READY", "SampConnect has a problem"]);
    expect(await status(eve)).toMatchObject({ state: "FAILED", message: "SampConnect has a problem" });
    mock.orgProblem = null;
    expect((await con.post(`/console/sampconnect/${id}/retry`)).body.clients.find((x: { id: string }) => x.id === id).state).toBe("READY");
    ids.epsilon = id;
  });

  it("stops trying when SampConnect's Console closed the organisation", async () => {
    const c = await client("Zeta", "zeta", "zed@zeta.example"), id = c.client.id;
    mock.orgProblem = { status: 409, code: "CONFLICT", message: "This organization was closed by SampConnect.", details: { reason: "closed_by_sampconnect" } };
    await tick();
    expect(await state(id)).toMatchObject({ provisionStatus: "FAILED", provisionNextAt: null, provisionError: "This organization was closed by SampConnect." });
    mock.orgProblem = null;
    const n = mock.hits.length;
    await sc.tick();
    expect(mock.hits.length).toBe(n);
  });

  it("says plainly when there is no owner", async () => {
    const t = await prisma.tenant.create({ data: { name: "Empty", slug: "empty", planId } });
    await tick();
    expect((await state(t.id)).provisionError).toBe("The organisation has no owner yet.");
  });

  it("pauses for every client when the partner key is refused", async () => {
    mock.partnerKey = "pk_sampbidx_replaced000";
    await prisma.tenant.update({ where: { id: t1 }, data: { name: "Acme X" } });
    await prisma.tenant.update({ where: { id: t2 }, data: { name: "Beta X" } });
    await tick();
    expect((await con.get("/console/sampconnect")).body.status).toBe("ERROR");
    const n = mock.hits.length;
    await tick();
    expect(mock.hits.length).toBe(n);
    // People who already have an account can still open it
    expect((await launch(max)).status).toBe(200);
    mock.partnerKey = "pk_sampbidx_0123456789";
    await prisma.tenant.update({ where: { id: t1 }, data: { name: "Acme Research" } });
    await prisma.tenant.update({ where: { id: t2 }, data: { name: "Beta Insights" } });
    await con.post("/console/sampconnect/test");
    await tick();
    expect((await state(t1)).lastError).toBeNull();
  });

  it("gets a new client key by itself when SampConnect no longer accepts the old one", async () => {
    const org = mock.orgs.get(t1)!;
    org.key = "sk_sampbidx_changed_there";
    expect((await launch(max)).status).toBe(200);
    expect(org.key).not.toBe("sk_sampbidx_changed_there");
  });
});

describe("People", () => {
  it("sends role, title with team, and a phone number only in the international form", async () => {
    await prisma.user.update({ where: { id: ids.Max }, data: { phone: "+91 98123-45678" } });
    await prisma.user.update({ where: { id: ids.Ena }, data: { phone: "0123" } });
    await tick();
    const p = mock.orgs.get(t1)!.people;
    expect(p.get(ids.Sue)).toMatchObject({ role: "admin", status: "active" });
    expect(p.get(ids.Max)).toMatchObject({ role: "member", title: "Bid Manager · Europe", phone: "+919812345678" });
    expect(p.get(ids.Ena)).toMatchObject({ role: "member", title: "Member · Europe", phone: null });
  });

  it("keeps a phone number the person entered in My Profile until everyone may see it", async () => {
    const own = (visibility: object) => prisma.profile.upsert({ where: { userId: ids.Max }, create: { userId: ids.Max, ownPhone: true, data: { visibility } }, update: { data: { visibility } } });
    const sent = () => mock.orgs.get(t1)!.people.get(ids.Max)?.phone;
    await own({}); await tick(); expect(sent()).toBeNull();
    await own({ phone: "ORG" }); await tick(); expect(sent()).toBe("+919812345678");
    await prisma.profile.delete({ where: { userId: ids.Max } });
  });

  it("sends new people in lists of at most 100, and only what changed", async () => {
    await prisma.user.createMany({ data: Array.from({ length: 230 }, (_, i) => ({ tenantId: t1, name: `Person ${i}`, email: `p${i}@acme.example`, passwordHash: "x", role: "MEMBER" as const })) });
    const n = mock.hits.length;
    await tick();
    expect(mock.hits.slice(n).filter((h) => /people$/.test(h.path)).map((h) => h.body.people.length)).toEqual([100, 100, 30]);
    const one = await prisma.user.findFirstOrThrow({ where: { email: "p7@acme.example" } });
    await prisma.user.update({ where: { id: one.id }, data: { name: "Priya New" } });
    const m = mock.hits.length;
    await tick();
    expect(mock.hits.slice(m).map((h) => h.body.people?.map((x: { name: string }) => x.name))).toEqual([["Priya New"]]);
  });

  it("someone who leaves is removed, someone inactive is deactivated, a deleted account is removed", async () => {
    const [a, b, c] = await prisma.user.findMany({ where: { email: { in: ["p1@acme.example", "p2@acme.example", "p3@acme.example"] } }, orderBy: { email: "asc" } });
    await prisma.user.update({ where: { id: a.id }, data: { status: "ARCHIVED" } });
    await prisma.user.update({ where: { id: b.id }, data: { status: "INACTIVE" } });
    await prisma.user.delete({ where: { id: c.id } });
    const never = await prisma.user.create({ data: { tenantId: t1, name: "Never Active", email: "never@acme.example", passwordHash: "x", role: "MEMBER", status: "INACTIVE" } });
    await tick();
    const p = mock.orgs.get(t1)!.people;
    expect([p.get(a.id)!.status, p.get(b.id)!.status, p.get(c.id)!.status, p.has(never.id)]).toEqual(["removed", "deactivated", "removed", false]);
    const n = mock.hits.length;
    await tick();
    expect(mock.hits.length).toBe(n);
  });

  it("keeps the reason when one person fails, shows it to them, and tries again later", async () => {
    mock.unverified.add("ena@acme.example");
    await prisma.user.update({ where: { id: ids.Ena }, data: { name: "Ena Roy-Das" } });
    await tick();
    expect(await link(t1, ids.Ena)).toMatchObject({ status: "ERROR", error: expect.stringContaining("not verified yet") });
    const ena = await signIn(app, "ena@acme.example", null);
    // Signing in for the first time proved the address; here it stays unproved
    await prisma.user.update({ where: { id: ids.Ena }, data: { emailVerifiedAt: null } });
    const r = await launch(ena);
    expect([r.status, r.body.code]).toEqual([503, "SAMPCONNECT_ACCOUNT_FAILED"]);
    expect(r.body.message).toContain("not verified yet");
    expect(await status(ena)).toMatchObject({ state: "READY", account: "FAILED", message: expect.stringContaining("not verified") });
    const n = mock.hits.length;
    await tick();
    expect(mock.hits.length).toBe(n);
    mock.unverified.clear();
    await prisma.$executeRaw`UPDATE "SampConnectLink" SET "updatedAt" = now() - interval '11 minutes' WHERE "userId" = ${ids.Ena}`;
    await tick();
    expect((await link(t1, ids.Ena))!.status).toBe("LINKED");
  });

  it("one wrong entry does not stop the others", async () => {
    const [bad, good] = await Promise.all(["not-an-address", "fine@acme.example"].map((email) => prisma.user.create({ data: { tenantId: t1, name: `X ${email}`, email, passwordHash: "x", role: "MEMBER" } })));
    await tick();
    expect((await link(t1, bad.id))!.status).toBe("ERROR");
    expect((await link(t1, good.id))!.status).toBe("LINKED");
    await prisma.user.delete({ where: { id: bad.id } });
  });

  it("the Console Admin is a guest with a ready chat with the Super Admins, and is not counted", async () => {
    const op = await prisma.user.findFirstOrThrow({ where: { isPlatform: true } });
    const guest = mock.orgs.get(t1)!.people.get(`operator:${op.id}`)!;
    expect(guest).toMatchObject({ role: "guest", status: "active", name: "Console Owner (SampBidx Console)", title: "SampBidx Console", dmWith: [ids.Sue] });
    const mine = (await con.get("/console/sampconnect")).body.clients.find((c: { id: string }) => c.id === t2);
    expect(mine.accounts).toBe(1);
    const second = await prisma.user.create({ data: { isPlatform: true, platformRole: "ADMIN", name: "Ravi", email: "ravi@console.example", passwordHash: "x" } });
    await tick();
    expect(mock.orgs.get(t2)!.people.get(`operator:${second.id}`)!.status).toBe("active");
    await prisma.user.update({ where: { id: second.id }, data: { status: "INACTIVE" } });
    await tick();
    expect(mock.orgs.get(t2)!.people.get(`operator:${second.id}`)!.status).toBe("deactivated");
  });
});

describe("One e-mail, one account", () => {
  const owner = (id: string) => mock.of(new RegExp(`orgs/${id}$`), "PUT").at(-1)!.body.owner;

  it("says that an address is proved only when SampBidx proved it", async () => {
    // Sue and Max opened their invitation link, Ena signed in later, this person never did
    const p = mock.orgs.get(t1)!.people;
    expect([ids.Sue, ids.Max].map((id) => p.get(id)!.emailProved)).toEqual([true, true]);
    const typed = await prisma.user.findFirstOrThrow({ where: { email: "p9@acme.example" } });
    expect(p.get(typed.id)!.emailProved).toBe(false);
    expect([...p.values()].filter((x) => x.role === "guest").every((x) => x.emailProved === false)).toBe(true);
    expect(owner(t1)).toMatchObject({ externalUserId: ids.Sue, emailProved: true });
  });

  it("uses the account that exists, and links an unproved one as soon as the person proves the address", async () => {
    mock.unverified.add("kim@acme.example"); mock.existing.add("kim@acme.example");
    const kim = await prisma.user.create({ data: { tenantId: t1, name: "Kim Old", email: "kim@acme.example", passwordHash: "x", role: "MEMBER" } });
    await tick();
    expect(await link(t1, kim.id)).toMatchObject({ status: "ERROR", error: expect.stringContaining("not verified yet") });
    expect((await con.get("/console/sampconnect")).body.clients.find((c: { id: string }) => c.id === t1).failed).toBeGreaterThan(0);
    await signIn(app, "kim@acme.example", null);
    await tick();
    expect(await link(t1, kim.id)).toMatchObject({ status: "LINKED", error: null });
  });

  it("does not call an owner proved whose link left through the organisation's own mail server", async () => {
    const c = await client("Kappa", "kappa", "tia@kappa.example"), u = await prisma.user.findUniqueOrThrow({ where: { email: "tia@kappa.example" } });
    const mail = await prisma.emailLog.create({ data: { tenantId: c.client.id, userId: u.id, to: [u.email], subject: "x", kind: "ACCOUNT", status: "SENT", configScope: "ORG" } });
    await signIn(app, u.email, null);
    await tick();
    expect(owner(c.client.id).emailProved).toBe(false);
    await prisma.emailLog.update({ where: { id: mail.id }, data: { configScope: "PLATFORM" } });
    await tick();
    expect(owner(c.client.id).emailProved).toBe(true);
  });

  it("every organisation is sent once more after this release", async () => {
    const h = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex");
    const { emailProved: _, ...old } = owner(t2);
    await prisma.sampConnectState.update({ where: { tenantId: t2 }, data: { provisionHash: h([mock.base, { name: "Beta Insights", owner: old, status: "active" }]) } });
    const n = mock.of(new RegExp(`orgs/${t2}$`)).length;
    await tick(); await tick();
    expect(mock.of(new RegExp(`orgs/${t2}$`)).length).toBe(n + 1);
  });

  it("keeps its key when the company is put together with the organisation it already had", async () => {
    const key = mock.orgs.get(t2)!.key, where = { tenantId_provider: { tenantId: t2, provider: "sampconnect" } };
    await prisma.integrationConnection.update({ where, data: { options: { preparedBy: "SampBidX (automatic)", organisationId: "old", privateChats: true } } });
    mock.companies.set("ola@beta.example", "sc-before");
    await prisma.sampConnectState.update({ where: { tenantId: t2 }, data: { provisionHash: null } });
    const n = mock.hits.length;
    await tick();
    const sent = mock.hits.slice(n);
    expect(sent.some((x) => x.body.issueModuleKey)).toBe(false);
    expect(mock.orgs.get(t2)!.key).toBe(key);
    expect((await state(t2)).connectTenantId).toBe("sc-before");
    // Private channels were confirmed for the other organisation
    expect((await prisma.integrationConnection.findUniqueOrThrow({ where })).options).toEqual({ preparedBy: "SampBidX (automatic)", organisationId: "sc-before" });
    expect(sent.filter((x) => /people$/.test(x.path)).flatMap((x) => x.body.people.map((p: { externalUserId: string }) => p.externalUserId))).toContain(ids.Ola);
    expect(sent.some((x) => /plan$/.test(x.path))).toBe(true);
    mock.companies.clear();
    expect((await launch(ola)).status).toBe(200);
  });

  it("the Console turns a connection made by hand into an automatic one", async () => {
    const c = await client("Lambda", "lambda", "ivy@lambda.example"), id = c.client.id;
    expect((await con.post(`/console/sampconnect/${id}/automatic`)).status).toBe(409);
    await prisma.integrationConnection.create({ data: { tenantId: id, provider: "sampconnect", baseUrl: mock.base, authType: "BEARER", status: "CONNECTED", credentialsEnc: "own", options: {} } });
    await tick();
    expect((await state(id)).provisionStatus).toBe("MANUAL");
    expect((await sue.post(`/console/sampconnect/${id}/automatic`)).status).toBe(403);
    const r = await con.post(`/console/sampconnect/${id}/automatic`);
    expect(r.body.clients.find((x: { id: string }) => x.id === id)).toMatchObject({ state: "READY" });
    expect(mock.orgs.has(id)).toBe(true);
  });
});

describe("Opening", () => {
  it("opens the chat with a colleague, never with someone of another organisation or oneself", async () => {
    const r = await launch(max, { withUserId: ids.Sue });
    expect(r.status).toBe(200);
    expect(mock.of(/launch$/).at(-1)!.body.withUser).toEqual({ externalUserId: ids.Sue });
    for (const id of [ids.Ola, ids.Max, "nobody"]) {
      const x = await launch(max, { withUserId: id });
      expect([x.status, x.body.code]).toEqual([403, "SAMPCONNECT_PERSON_UNAVAILABLE"]);
    }
    expect((await launch(max, { withUserId: ids.Sue, conversationId: "c1" })).status).toBe(400);
  });

  it("opens the full app without the communication mode, and works with an older SampConnect", async () => {
    await launch(max, { view: "tab" });
    expect(mock.of(/launch$/).at(-1)!.body).not.toHaveProperty("mode");
    mock.knowsMode = false;
    expect((await launch(max)).status).toBe(200);
    expect(mock.of(/launch$/).slice(-2).map((h) => h.body.mode)).toEqual(["communication", undefined]);
    mock.knowsMode = true;
  });

  it("is limited to 30 a minute for each person", async () => {
    process.env.TEST_RATE_LIMITS = "on";
    resetRateLimits();
    try {
      const all: number[] = [];
      for (let i = 0; i < 31; i++) all.push((await launch(max)).status);
      expect(all.filter((x) => x === 200)).toHaveLength(30);
      expect(all.at(-1)).toBe(429);
      expect((await launch(sue)).status).toBe(200);
    } finally { delete process.env.TEST_RATE_LIMITS; resetRateLimits(); }
  });

  it("needs a signed-in person, and the Console opens it from a client only", async () => {
    expect((await launch(agent(app))).status).toBe(401);
    expect((await launch(con)).status).toBe(403);
  });

  it("signing out of SampBidX ends the sessions opened from here, once", async () => {
    const again = await signIn(app, "max@acme.example", "N3w!Secure-Pass");
    await launch(again);
    await again.post("/auth/logout");
    await vi.waitFor(() => expect(mock.signedOut).toContain(ids.Max));
    await vi.waitFor(async () => expect((await link(t1, ids.Max))!.lastLaunchAt).toBeNull());
  });
});

describe("Switches", () => {
  it("a Super Admin turns one person or a team off and on again", async () => {
    expect((await max.get("/sampconnect/access")).status).toBe(403);
    expect((await sue.put("/sampconnect/access").send({ off: true, userIds: [ids.Ola] })).status).toBe(400);
    const r = await sue.put("/sampconnect/access").send({ off: true, teamId: team });
    expect(r.body.find((x: { id: string }) => x.id === ids.Max)).toMatchObject({ off: true, account: "OFF" });
    expect(mock.orgs.get(t1)!.people.get(ids.Max)!.status).toBe("deactivated");
    expect(await status(max)).toMatchObject({ state: "OFF", message: "Your Super Admin has turned SampConnect off for you." });
    const x = await launch(max);
    expect([x.status, x.body.code]).toEqual([403, "SAMPCONNECT_OFF_FOR_YOU"]);
    expect((await launch(sue, { withUserId: ids.Max })).body.code).toBe("SAMPCONNECT_PERSON_UNAVAILABLE");
    await sue.put("/sampconnect/access").send({ off: false, userIds: [ids.Max, ids.Ena] });
    expect(mock.orgs.get(t1)!.people.get(ids.Max)!.status).toBe("active");
    expect((await launch(max)).status).toBe(200);
  });

  it("the Console takes a client away and gives it back", async () => {
    await con.put(`/console/sampconnect/${t1}`).send({ given: false });
    expect(mock.orgs.get(t1)!.status).toBe("suspended");
    expect(await status(max)).toMatchObject({ state: "OFF" });
    expect((await launch(max)).body.code).toBe("SAMPCONNECT_NOT_GIVEN");
    expect((await con.post(`/console/sampconnect/${t1}/chat`)).body.code).toBe("SAMPCONNECT_NOT_GIVEN");
    await con.put(`/console/sampconnect/${t1}`).send({ given: true });
    expect(mock.orgs.get(t1)!.status).toBe("active");
    expect((await launch(max)).status).toBe(200);
  });

  it("never touches a client that was not given SampConnect", async () => {
    const c = await client("Eta", "eta", "eta@eta.example");
    await con.put(`/console/sampconnect/${c.client.id}`).send({ given: false });
    await tick();
    expect(mock.orgs.has(c.client.id)).toBe(false);
  });

  it("suspends the organisation of a closed client and opens it again", async () => {
    await prisma.tenant.update({ where: { id: ids.epsilon }, data: { status: "SUSPENDED" } });
    await tick();
    expect(mock.orgs.get(ids.epsilon)!.status).toBe("suspended");
    await prisma.tenant.update({ where: { id: ids.epsilon }, data: { status: "ACTIVE" } });
    await tick();
    expect(mock.orgs.get(ids.epsilon)!.status).toBe("active");
  });

  it("the switch for everyone stops all calls and changes nothing in SampConnect", async () => {
    await con.put("/console/sampconnect").send({ enabled: false });
    const n = mock.hits.length;
    await tick();
    expect(await status(max)).toMatchObject({ state: "OFF" });
    expect((await launch(max)).body.code).toBe("SAMPCONNECT_OFF");
    expect((await agent(app).get("/public/sampconnect-frame")).body.origin).toBeNull();
    expect(mock.hits.length).toBe(n);
    await con.put("/console/sampconnect").send({ enabled: true });
    expect((await status(max)).state).toBe("READY");
  });
});

describe("Console chat", () => {
  it("opens as a guest in a new tab and is written down", async () => {
    const op = await prisma.user.findFirstOrThrow({ where: { isPlatform: true, status: "ACTIVE" } });
    const r = await con.post(`/console/sampconnect/${t1}/chat`);
    expect(r.status).toBe(200);
    expect(mock.of(/launch$/).at(-1)!.body).toMatchObject({ user: { externalUserId: `operator:${op.id}` }, view: "tab" });
    expect(await prisma.auditLog.count({ where: { action: "sampconnect.console_chat_opened", tenantId: t1 } })).toBe(1);
    expect((await sue.post(`/console/sampconnect/${t1}/chat`)).status).toBe(403);
  });

  it("the overview has counts and errors, never keys or messages", async () => {
    const o = (await con.get("/console/sampconnect")).body;
    expect(Object.keys(o).sort()).toEqual(["clients", "counts", "enabled", "errors", "hasKey", "lastError", "lastTestedAt", "ourOrigin", "status", "url", "warning", "webOrigin"]);
    expect(o.errors.length).toBeGreaterThan(0);
    expect(o.errors.length).toBeLessThanOrEqual(30);
    expect(JSON.stringify(o)).not.toMatch(/sk_|pk_|code=/);
  });
});

describe("Plan dates", () => {
  it("sends name, end and grace, and sends them again when they change", async () => {
    expect(mock.orgs.get(t1)!.plan).toEqual({ planName: "Pro", endsAt: null });
    const end = new Date(Date.now() + 40 * 86_400_000);
    await prisma.tenant.update({ where: { id: t1 }, data: { validUntil: end } });
    await tick();
    expect(mock.orgs.get(t1)!.plan).toEqual({ planName: "Pro", endsAt: end.toISOString(), graceEndsAt: new Date(end.getTime() + 7 * 86_400_000).toISOString() });
    const n = mock.hits.length;
    await tick();
    expect(mock.hits.length).toBe(n);
  });

  it("carries on when SampConnect does not know plan dates yet", async () => {
    mock.planRoute = false;
    await prisma.tenant.update({ where: { id: t2 }, data: { validUntil: new Date(Date.now() + 5 * 86_400_000) } });
    await tick();
    const n = mock.hits.length;
    await tick();
    expect(mock.hits.length).toBe(n);
    expect(await state(t2)).toMatchObject({ provisionStatus: "READY", lastError: null });
    expect(await prisma.sampConnectLog.count({ where: { tenantId: t2, action: "plan", status: "SKIPPED" } })).toBe(1);
    mock.planRoute = true;
  });

  it("the chat stays open while the workspace is locked", async () => {
    await prisma.tenant.update({ where: { id: t2 }, data: { validUntil: new Date(Date.now() - 30 * 86_400_000) } });
    expect((await ola.get("/org/users")).status).toBe(402);
    expect((await status(ola)).state).toBe("READY");
    expect((await launch(ola)).status).toBe(200);
    await prisma.tenant.update({ where: { id: t2 }, data: { validUntil: null } });
  });
});

describe("Help and support", () => {
  const chat = () => mock.orgs.get(t1)!.support!;
  const info = async (who: A) => (await who.get("/support/chat")).body;
  const look = async () => { await prisma.sampConnectState.updateMany({ data: { supportCheckedAt: null } }); await tick(); };
  let op = "";

  it("a Super Admin opens one chat with the SampBidx team; other people are not in it", async () => {
    op = (await prisma.user.findFirstOrThrow({ where: { isPlatform: true, status: "ACTIVE" } })).id;
    expect(await info(max)).toMatchObject({ allowed: false, canAdd: false, people: [], oldTickets: 0 });
    const no = await launch(max, { support: true });
    expect([no.status, no.body.code]).toEqual([403, "SUPPORT_NOT_INVITED"]);
    expect(mock.orgs.get(t1)!.support).toBeUndefined();
    const both = await Promise.all([launch(sue, { support: true }), launch(sue, { support: true })]);
    expect(both.map((r) => r.status)).toEqual([200, 200]);
    expect(chat()).toMatchObject({ title: "SampBidx Support · Acme Research", owner: ids.Sue });
    expect([...chat().members].sort()).toEqual([ids.Sue, `operator:${op}`].sort());
    expect(mock.of(/launch$/).at(-1)!.body).toMatchObject({ user: { externalUserId: ids.Sue }, view: "embed", conversationId: chat().id });
    expect((await launch(sue, { support: true, withUserId: ids.Max })).status).toBe(400);
  });

  it("the Super Admin adds an Admin, who then can open it; nobody else can add", async () => {
    expect((await max.post("/support/chat/people").send({ userIds: [ids.Max] })).status).toBe(403);
    expect((await sue.get("/support/chat/candidates")).body.map((p: { id: string }) => p.id)).toContain(ids.Max);
    expect((await sue.post("/support/chat/people").send({ userIds: [ids.Ola] })).status).toBe(400);
    const r = await sue.post("/support/chat/people").send({ userIds: [ids.Max] });
    expect(r.body.people.map((p: { id: string }) => p.id).sort()).toEqual([ids.Max, ids.Sue].sort());
    expect(chat().members.has(ids.Max)).toBe(true);
    expect(await prisma.notification.count({ where: { userId: ids.Max, type: "support.added" } })).toBe(1);
    expect(await info(max)).toMatchObject({ allowed: true, canAdd: false });
    expect((await launch(max, { support: true })).status).toBe(200);
  });

  it("opens the full app on the same chat, and passes the address on unchanged", async () => {
    const chat = (await sue.post("/sampconnect/chat/launch").send({ support: true })).body.url.match(/&c=([^&]+)/)[1];
    const r = await launch(sue, { view: "tab", conversationId: chat });
    expect(mock.of(/launch$/).at(-1)!.body).toMatchObject({ view: "tab", conversationId: chat });
    expect(r.body.url).toMatch(new RegExp(`/launch#code=c\\d+&u=u&with=.*&c=${chat}&app=sampbidx$`));
    // The chat of another app is not one of ours
    const x = await launch(sue, { view: "tab", conversationId: "chat-of-sampforce" });
    expect([x.status, x.body.message]).toEqual([503, "Conversation not found"]);
  });

  it("does not put back somebody who was removed in SampConnect, and a removed person cannot open it", async () => {
    chat().members.delete(ids.Max);
    await launch(sue, { support: true });
    await look();
    expect(chat().members.has(ids.Max)).toBe(false);
    expect((await sue.delete(`/support/chat/people/${ids.Max}`)).status).toBe(200);
    expect((await launch(max, { support: true })).body.code).toBe("SUPPORT_NOT_INVITED");
    await sue.post("/support/chat/people").send({ userIds: [ids.Max] });
    expect(chat().members.has(ids.Max)).toBe(true);
  });

  it("the Console sees who is waiting, hears it once, and opens the same chat", async () => {
    const heard = () => prisma.notification.count({ where: { userId: op, type: "support.waiting" } });
    chat().unread[`operator:${op}`] = 2;
    await look(); await look();
    expect(await heard()).toBe(1);
    const row = async () => (await con.get("/console/support/chats")).body.clients.find((c: { id: string }) => c.id === t1);
    expect(await row()).toMatchObject({ unread: 2, started: true, added: 1, state: "READY" });
    expect((await con.post(`/console/support/${t1}/open`)).status).toBe(200);
    expect(mock.of(/launch$/).at(-1)!.body).toMatchObject({ user: { externalUserId: `operator:${op}` }, view: "tab", conversationId: chat().id });
    expect((await row()).unread).toBe(0);
    expect((await sue.get("/console/support/chats")).status).toBe(403);
    expect((await sue.post(`/console/support/${t1}/open`)).status).toBe(403);
  });

  it("works while the workspace is locked, and a renewal request is written into it", async () => {
    await prisma.tenant.update({ where: { id: t2 }, data: { validUntil: new Date(Date.now() - 30 * 86_400_000) } });
    expect((await ola.get("/org/users")).status).toBe(402);
    expect((await ola.get("/subscription")).body.helpDesk).toBe(true);
    expect((await ola.post("/subscription/request").send({ kind: "QUOTATION" })).status).toBe(200);
    await vi.waitFor(() => expect(mock.orgs.get(t2)!.support?.messages).toHaveLength(1));
    const m = mock.orgs.get(t2)!.support!.messages[0];
    expect(m).toMatchObject({ externalUserId: ids.Ola, text: expect.stringContaining("asks for a quotation") });
    expect((await launch(ola, { support: true })).status).toBe(200);
    expect((await con.post(`/console/subscriptions/requests/${m.clientMessageId}/done`)).status).toBe(200);
    expect((await con.post(`/console/subscriptions/requests/${m.clientMessageId}/done`)).status).toBe(404);
    expect((await ola.get("/subscription")).body.quotation).toBeNull();
    await prisma.tenant.update({ where: { id: t2 }, data: { validUntil: null } });
  });

  it("a company that another Samp app may already have waits for a yes", async () => {
    mock.orgProblem = { status: 409, code: "CONFLICT", message: "hold", details: { reason: "company_confirmation" } };
    const c = await client("Iota", "iota", "io@iota.example"), id = c.client.id;
    await tick();
    const row = async () => (await con.get("/console/sampconnect")).body.clients.find((x: { id: string }) => x.id === id);
    expect(await row()).toMatchObject({ state: "CONFIRM", error: expect.stringContaining("Same company?") });
    mock.orgProblem = null;
    await prisma.sampConnectState.update({ where: { tenantId: id }, data: { provisionNextAt: new Date() } });
    await tick();
    expect((await row()).state).toBe("READY");
  });
});

describe("Connections made by hand", () => {
  it("are never replaced", async () => {
    const c = await client("Theta", "theta", "tea@theta.example"), id = c.client.id;
    await prisma.integrationConnection.create({ data: { tenantId: id, provider: "sampconnect", baseUrl: "https://own.example.com", authType: "BEARER", credentialsEnc: "v1:own", status: "CONNECTED", options: { organisationId: "own" } } });
    await tick();
    expect((await state(id)).provisionStatus).toBe("MANUAL");
    expect(mock.orgs.has(id)).toBe(false);
    expect((await prisma.integrationConnection.findFirstOrThrow({ where: { tenantId: id } })).credentialsEnc).toBe("v1:own");
    const tea = await signIn(app, c.admin.username, null);
    expect(await status(tea)).toMatchObject({ state: "MANUAL" });
    expect((await launch(tea)).body.code).toBe("SAMPCONNECT_OTHER_ADDRESS");
    // Once the client removes it, the platform takes over
    await prisma.integrationConnection.updateMany({ where: { tenantId: id }, data: { credentialsEnc: null } });
    await tick();
    expect((await state(id)).provisionStatus).toBe("READY");
  });

  it("an automatic connection cannot be changed or removed by the client", async () => {
    const all = (await con.get("/console/features")).body.map((f: { key: string }) => f.key);
    await prisma.tenant.update({ where: { id: t1 }, data: { extraFeatures: all.filter((k: string) => k === "sampconnect") } });
    const i = (await sue.get("/integrations/sampconnect")).body;
    expect(i).toMatchObject({ prepared: true, canConfigure: false, canSetPrivate: true });
    expect(i.config).toBeUndefined();
    expect(JSON.stringify(i)).not.toContain(mock.base);
    expect((await sue.post("/integrations/sampconnect/test")).status).toBe(403);
    expect((await sue.get("/integration-hub/overview")).body.cards.find((c: { key: string }) => c.key === "sampconnect")).toMatchObject({ canConfigure: false, canSync: false });
    expect((await sue.post("/integrations/sampconnect/disconnect")).body.code).toBe("SAMPCONNECT_CONSOLE_ONLY");
    const put = (more: object) => sue.put("/integrations/sampconnect").send({ baseUrl: mock.base, authType: "BEARER", ...more });
    expect((await put({ credentials: { token: "sk_sampbidx_other" } })).status).toBe(403);
    expect((await put({ baseUrl: "https://other.example.com" })).status).toBe(403);
    expect((await max.put("/integrations/sampconnect/private-chats").send({ on: true })).status).toBe(403);
    expect((await sue.put("/integrations/sampconnect/private-chats").send({ on: true })).body).toMatchObject({ prepared: true, chatReady: true });
    await tick();
    expect((await state(t1)).provisionStatus).toBe("READY");
  });
});
