import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { createServer, Server } from "http";
import { AddressInfo } from "net";
import { createHmac } from "crypto";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/**
 * SAMPCONNECT: connection test, record chats, user sync and webhooks.
 * The stand-in answers like SAMPCONNECT's own module API (paths, bodies, errors and rules read from its code, main 268710e).
 */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
const KEY = "sk_sampbidx_right", TREK_KEY = "sk_samptrek_other", SECRET = "whsec_0123456789abcdefghijklmnop";
let app: INestApplication, sup: A, mgr: A, ex1: A, ex2: A, other: A;
let tenantId: string, url = "", mock: Server;
const ids: Record<string, string> = {};

const sc = {
  org: "sc-org-1", keyOk: true, launchBase: "https://connect.example.com", down: false,
  accounts: new Map([["sue@t1.example", "sc-sue"], ["ena@t1.example", "sc-ena"], ["max@t1.example", "sc-max"]]),
  links: new Map<string, string>(), chats: new Map<string, { id: string; members: Set<string>; title: string; url?: string; topic?: string }>(),
  hits: [] as { method: string; path: string; key: string; body: Record<string, any> }[],
};
const hits = (path: string) => sc.hits.filter((h) => h.path === `/api/v1/integration/${path}`);

beforeAll(async () => {
  await resetDb();
  process.env.INTEGRATIONS_ALLOW_PRIVATE = "true";
  process.env.INTEGRATIONS_ALLOW_HTTP = "true";
  process.env.WEB_ORIGIN = "https://bids.example.com";
  mock = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const path = (req.url ?? "").split("?")[0], body = raw ? JSON.parse(raw) : {};
      sc.hits.push({ method: req.method ?? "", path, key: String(req.headers["idempotency-key"]), body });
      const send = (status: number, x: unknown) => { res.writeHead(status, { "content-type": "application/json" }); res.end(JSON.stringify(x)); };
      const fail = (status: number, code: string, message: string, details?: unknown) => send(status, { error: { code, message, details } });
      if (sc.down) return fail(503, "INTERNAL", "down");
      if (path === "/api/health/ready") return send(200, { status: "ok" });
      if (path === "/api/v1/projects") return send(200, { project_id: "TREK-1" });
      const auth = req.headers.authorization;
      if (auth === `Bearer ${TREK_KEY}` && path === "/api/v1/integration/me") return send(200, { module: "samptrek", moduleName: "Samptrek", tenantId: sc.org, tenantName: "Northwind Connect", signingSecretSet: false });
      if (auth !== `Bearer ${KEY}` || !sc.keyOk) return fail(401, "UNAUTHENTICATED", "Invalid or revoked Connect API key");
      const link = (id: string | undefined, email: string | undefined) => {
        const u = (id && sc.links.get(id)) || sc.accounts.get(String(email).toLowerCase());
        if (u && id) sc.links.set(id, u);
        return u;
      };
      if (req.method === "GET" && path === "/api/v1/integration/me") return send(200, { module: "sampbidx", moduleName: "SampBidX", tenantId: sc.org, tenantName: "Northwind Connect", signingSecretSet: false });
      if (req.method === "PUT" && path === "/api/v1/integration/identities") {
        const u = sc.accounts.get(body.email);
        if (!u) return fail(404, "NOT_FOUND", "Connect user not found");
        sc.links.set(body.externalUserId, u);
        return send(200, { module: "sampbidx", externalUserId: body.externalUserId, userId: u, email: body.email, matchedBy: "email", createdAt: new Date().toISOString() });
      }
      if (req.method === "PUT" && path === "/api/v1/integration/records") {
        // Zod's flattened error is an object, not a list
        if (!/^[a-z][a-z0-9_]{1,39}$/.test(body.record?.type ?? "") || body.record.title.length > 160) return fail(400, "VALIDATION_FAILED", "Request validation failed", { formErrors: [], fieldErrors: { record: ["Invalid"] } });
        const k = `${body.record.type}:${body.record.id}`;
        const chat = sc.chats.get(k) ?? { id: `conv-${sc.chats.size + 1}`, members: new Set<string>(), title: "" };
        Object.assign(chat, { title: body.record.title, url: body.record.url, topic: body.topic });
        for (const m of body.members) { const u = link(m.externalUserId, m.email); if (u) chat.members.add(u); }
        sc.chats.set(k, chat);
        return send(200, { linkId: "l1", module: "sampbidx", recordType: body.record.type, externalId: body.record.id, conversationId: chat.id });
      }
      if (req.method === "POST" && path === "/api/v1/integration/launch") {
        const u = sc.links.get(body.user.externalUserId);
        if (!u) return fail(404, "NOT_FOUND", "Connect user for this person not found");
        if (![...sc.chats.values()].some((c) => c.id === body.conversationId && c.members.has(u))) return fail(404, "NOT_FOUND", "Conversation not found");
        return send(201, { code: "one-use-code", expiresAt: new Date(Date.now() + 60_000).toISOString(), userId: u, url: `${sc.launchBase}/launch#code=one-use-code&u=${u}&c=${body.conversationId}` });
      }
      fail(404, "NOT_FOUND", "Cannot find it");
    });
  });
  await new Promise<void>((r) => mock.listen(0, "127.0.0.1", () => r()));
  url = `http://127.0.0.1:${(mock.address() as AddressInfo).port}`;

  const made = await makeApp();
  app = made.app;
  const owner = await setupConsole(app, made.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { managerWorkspaces: 2, executiveWorkspaces: 4, users: 20, storageGb: 5 }, features: feats })).body;
  const c1 = (await owner.post("/console/clients").send({ name: "Tenant One", slug: "tenant-one", planId: plan.id, admin: { name: "Sue Admin", email: "sue@t1.example" } })).body;
  const c2 = (await owner.post("/console/clients").send({ name: "Tenant Two", slug: "tenant-two", planId: plan.id, admin: { name: "Ola Admin", email: "ola@t2.example" } })).body;
  tenantId = c1.client.id;
  sup = await signIn(app, c1.credentials.username, c1.credentials.temporaryPassword);
  other = await signIn(app, c2.credentials.username, c2.credentials.temporaryPassword);
  const m = (await sup.post("/workspace/workspaces").send({ type: "MANAGER", name: "Mgr Desk" })).body;
  const e1 = (await sup.post("/workspace/workspaces").send({ type: "EXECUTIVE", name: "Desk A", parentId: m.id })).body;
  const e2 = (await sup.post("/workspace/workspaces").send({ type: "EXECUTIVE", name: "Desk B", parentId: m.id })).body;
  const mk = async (name: string, email: string, workspaceId: string) => { const u = (await sup.post("/workspace/users").send({ name, email, workspaceId })).body; return signIn(app, u.username, u.temporaryPassword); };
  mgr = await mk("Max Manager", "max@t1.example", m.id);
  ex1 = await mk("Ena Exec", "ena@t1.example", e1.id);
  ex2 = await mk("Eli Exec", "eli@t1.example", e2.id);
  for (const u of await prisma.user.findMany({ where: { tenantId } })) ids[u.name.split(" ")[0]] = u.id;
  // The Super Workspace decides who may use the integration
  for (const w of await prisma.workspace.findMany({ where: { id: { in: [m.id, e1.id, e2.id] } } })) {
    const r = await sup.patch(`/workspace/workspaces/${w.id}`).send({ grants: { ...(w.grants as object), sampconnect: { level: "edit", visibility: "visible" } } });
    if (r.status !== 200) throw new Error(JSON.stringify(r.body));
  }
  const client = await prisma.company.create({ data: { tenantId, code: "CL-1", type: "CLIENT", name: "Acme Foods" } });
  const vendor = await prisma.company.create({ data: { tenantId, code: "VE-1", type: "VENDOR", name: "Panel Co" } });
  const rfq = await prisma.rfq.create({ data: { tenantId, ref: "RFQ-1", title: "Shopper study", source: "MANUAL", clientId: client.id, assigneeId: ids.Ena, workspaceId: e1.id } });
  const bid = await prisma.bid.create({ data: { tenantId, ref: "BID-1", title: "Shopper study ".repeat(20), category: "CATI", currency: "USD", clientId: client.id, ownerId: ids.Ena, workspaceId: e1.id } });
  Object.assign(ids, { client: client.id, vendor: vendor.id, rfq: rfq.id, bid: bid.id });
});

afterAll(async () => {
  await app.close();
  mock.close();
  await prisma.$disconnect();
});

const save = (more: object = {}) => sup.put("/integrations/sampconnect").send({ baseUrl: url, authType: "BEARER", ...more });
const test = async () => (await sup.post("/integrations/sampconnect/test")).body as { status: string; lastError: string | null; health: any; chatReady: boolean };
const open = (who: A, type: string, id: string) => who.post("/integrations/sampconnect/open").send({ type, id });

describe("Connection", () => {
  it("needs a Bearer key, and saving alone is not connected", async () => {
    expect((await save({ authType: "API_KEY", credentials: { apiKey: KEY } })).status).toBe(400);
    const r = await save({ credentials: { token: "sk_sampbidx_wrong" } });
    expect(r.status).toBe(200);
    expect(r.body.status).toBe("CONFIGURATION_REQUIRED");
  });
  it("a wrong key never shows Connected, not even with an address that always answers", async () => {
    const bad = await test();
    expect(bad.status).toBe("CONNECTION_ERROR");
    expect(bad.lastError).toContain("Invalid or revoked Connect API key");
    await save({ endpoints: { health: "/api/health/ready" } });
    const ready = await test();
    expect(ready.status).toBe("CONNECTION_ERROR");
    expect(ready.lastError).toContain("not as the SAMPCONNECT integration API");
  });
  it("a key of another Sampledge application is refused by name", async () => {
    await save({ credentials: { token: TREK_KEY } });
    const r = await test();
    expect(r.status).toBe("CONNECTION_ERROR");
    expect(r.lastError).toContain("This key belongs to Samptrek");
  });
  it("the right key connects and names the organisation", async () => {
    await save({ credentials: { token: KEY } });
    const r = await test();
    expect(r.status).toBe("CONNECTED");
    expect(r.health.organisation).toEqual({ id: "sc-org-1", name: "Northwind Connect" });
    expect(hits("me").at(-1)?.method).toBe("GET");
    expect(JSON.stringify(r)).not.toContain(KEY);
  });
});

describe("Record chats", () => {
  it("stay off until private channels are confirmed", async () => {
    expect((await sup.get("/integrations/sampconnect")).body.chatReady).toBe(false);
    const r = await open(sup, "bid", ids.bid);
    expect(r.status).toBe(400);
    expect(r.body.message).toContain("private");
    expect(hits("records")).toHaveLength(0);
    const s = await save({ options: { privateChats: true } });
    expect(s.body).toMatchObject({ status: "CONNECTED", chatReady: true, health: { organisation: { name: "Northwind Connect" } } });
    expect(s.body.config.options).toEqual({ privateChats: true });
    expect((await ex1.get("/integrations/sampconnect")).body).toMatchObject({ chatReady: true });
  });
  it("the bid owner gets a one-time address for their own account", async () => {
    const r = await open(ex1, "bid", ids.bid);
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ url: "https://connect.example.com/launch#code=one-use-code&u=sc-ena&c=conv-1" });
    const sent = hits("records").at(-1)!.body;
    expect(sent.record).toMatchObject({ type: "bid", id: ids.bid, url: `https://bids.example.com/bids/${ids.bid}` });
    expect(sent.record.title.startsWith("BID-1 Shopper study")).toBe(true);
    expect(sent.record.title.length).toBeLessThanOrEqual(160);
    expect(sent.topic).toBe("SampBidX bid BID-1");
    expect(hits("launch").at(-1)!.body).toEqual({ user: { externalUserId: ids.Ena }, conversationId: "conv-1", view: "tab", deviceName: "SampBidX" });
  });
  it("the manager joins the same chat and the owner stays in it", async () => {
    expect((await open(mgr, "bid", ids.bid)).body.url).toContain("c=conv-1");
    expect([...sc.chats.get(`bid:${ids.bid}`)!.members].sort()).toEqual(["sc-ena", "sc-max"]);
  });
  it("RFQs and clients have their own chat; a vendor has none", async () => {
    expect((await open(ex1, "rfq", ids.rfq)).body.url).toContain("c=conv-2");
    expect((await open(mgr, "client", ids.client)).body.url).toContain("c=conv-3");
    expect((await open(mgr, "client", ids.vendor)).status).toBe(404);
    expect((await open(mgr, "company", ids.client)).status).toBe(400);
  });
  it("someone who cannot see the record gets not found, and SAMPCONNECT is not called", async () => {
    const before = sc.hits.length;
    expect((await open(ex2, "bid", ids.bid)).status).toBe(404);
    expect((await open(ex2, "rfq", ids.rfq)).status).toBe(404);
    expect((await open(other, "bid", ids.bid)).status).toBe(400); // their organisation has no connection
    expect(sc.hits.length).toBe(before);
  });
  it("a workspace without the integration, or with view only, cannot open chats", async () => {
    const w = await prisma.workspace.findFirstOrThrow({ where: { tenantId, name: "Desk A" } }), was = w.grants as object;
    await prisma.workspace.update({ where: { id: w.id }, data: { grants: { ...was, sampconnect: { level: "view", visibility: "visible" } } } });
    expect((await open(ex1, "bid", ids.bid)).status).toBe(403);
    await prisma.workspace.update({ where: { id: w.id }, data: { grants: { ...was, sampconnect: { level: "none", visibility: "hidden" } } } });
    expect((await open(ex1, "bid", ids.bid)).status).toBe(404);
    await prisma.workspace.update({ where: { id: w.id }, data: { grants: was } });
  });
  it("without a SAMPCONNECT account the person is told, and no chat is made", async () => {
    await prisma.bid.create({ data: { id: "bid-eli", tenantId, ref: "BID-2", title: "Second", category: "CATI", currency: "USD", clientId: ids.client, ownerId: ids.Eli } });
    const chats = sc.chats.size;
    const r = await open(ex2, "bid", "bid-eli");
    expect(r.status).toBe(400);
    expect(r.body.message).toContain("no active account for eli@t1.example");
    expect(sc.chats.size).toBe(chats);
    expect((await sup.get("/integrations/sampconnect")).body.lastError).toBeNull();
  });
  it("costs, margins and the one-time code are never sent or stored", async () => {
    const logs = await prisma.integrationLog.findMany({ where: { tenantId, provider: "sampconnect" } });
    const audit = await prisma.auditLog.findMany({ where: { tenantId, action: "integration.chat_opened" } });
    expect(audit.length).toBeGreaterThanOrEqual(4);
    expect(JSON.stringify([logs, audit], (_, v) => (typeof v === "bigint" ? String(v) : v))).not.toMatch(/one-use-code/);
    expect(JSON.stringify(hits("records").map((h) => h.body))).not.toMatch(/margin|cost|price|quoted/i);
  });
  it("an unsafe launch address is refused", async () => {
    sc.launchBase = "javascript:alert(1)//";
    expect((await open(ex1, "bid", ids.bid)).status).toBe(400);
    sc.launchBase = ""; // SAMPCONNECT without a public web address
    expect((await open(ex1, "bid", ids.bid)).body.message).toContain("public web address");
    sc.launchBase = "https://connect.example.com";
  });
  it("a revoked key ends Connected and hides the chats", async () => {
    sc.keyOk = false;
    expect((await open(ex1, "bid", ids.bid)).status).toBe(400);
    sc.keyOk = true;
    expect((await sup.get("/integrations/sampconnect")).body).toMatchObject({ status: "CONNECTION_ERROR", chatReady: false });
    expect((await test()).status).toBe("CONNECTED");
  });
});

describe("User sync", () => {
  it("links by email and lists the people without an account", async () => {
    const r = await sup.post("/integrations/sampconnect/sync-users").send({});
    expect(r.body).toEqual({ linked: 3, noAccount: 1, remaining: 0 });
    const people = (await sup.get("/integrations/sampconnect/people")).body as { name: string; status: string }[];
    expect(Object.fromEntries(people.map((p) => [p.name, p.status]))).toEqual({ "Sue Admin": "LINKED", "Max Manager": "LINKED", "Ena Exec": "LINKED", "Eli Exec": "NO_ACCOUNT" });
    // Each new link is logged once, however often the sync runs
    await sup.post("/integrations/sampconnect/sync-users").send({});
    expect(await prisma.integrationLog.count({ where: { tenantId, action: "user_linked" } })).toBe(3);
    expect(await prisma.integrationLog.count({ where: { tenantId, action: "link_user", status: "FAILED", message: { contains: "404" } } })).toBe(0);
  });
  it("is for the Super Workspace only", async () => {
    expect((await mgr.post("/integrations/sampconnect/sync-users").send({})).status).toBe(403);
    expect((await mgr.get("/integrations/sampconnect/people")).status).toBe(403);
  });
  it("another SAMPCONNECT organisation starts without the old links, and private channels must be confirmed again", async () => {
    sc.org = "sc-org-2";
    await save({ credentials: { token: KEY }, options: { privateChats: true } });
    expect(await test()).toMatchObject({ status: "CONNECTED", chatReady: false });
    const people = (await sup.get("/integrations/sampconnect/people")).body as { status: string }[];
    expect(new Set(people.map((p) => p.status))).toEqual(new Set(["NOT_CHECKED"]));
    sc.org = "sc-org-1";
    await test();
    expect((await save({ options: { privateChats: true } })).body.chatReady).toBe(true);
  });
});

describe("Webhooks", () => {
  const send = (body: object, o: { secret?: string; at?: number; header?: string } = {}) => {
    const raw = JSON.stringify(body), t = Math.floor((o.at ?? Date.now()) / 1000);
    const v1 = createHmac("sha256", o.secret ?? SECRET).update(`${t}.${raw}`).digest("hex");
    return request(app.getHttpServer()).post("/api/hooks/sampconnect/tenant-one").set("content-type", "application/json").set("sampledge-event", "message.created").set("sampledge-delivery", "d-1").set("sampledge-signature", o.header ?? `t=${t},v1=${v1}`).send(raw);
  };
  const event = (id: string, over: object = {}, data: object = {}) => ({ id, type: "message.created", tenantId: "sc-org-1", createdAt: new Date().toISOString(), data: { message: { messageId: "m1", senderId: "sc-ena", content: { text: "TOP SECRET WORDS" } }, record: { module: "sampbidx", recordType: "bid", externalId: ids.bid, title: "BID-1" }, ...data }, ...over });
  const last = () => prisma.integrationLog.findFirstOrThrow({ where: { tenantId, direction: "INBOUND" }, orderBy: { createdAt: "desc" } });

  it("the secret comes from SAMPCONNECT and is never shown again", async () => {
    expect((await send(event("e0"))).status).toBe(404); // no secret yet
    expect((await sup.post("/integrations/sampconnect/webhook-secret")).status).toBe(400);
    expect((await sup.put("/integrations/samptrek/webhook-secret").send({ secret: SECRET })).status).toBe(400);
    expect((await mgr.put("/integrations/sampconnect/webhook-secret").send({ secret: SECRET })).status).toBe(403);
    const r = await sup.put("/integrations/sampconnect/webhook-secret").send({ secret: SECRET });
    expect(r.body.config.hasWebhookSecret).toBe(true);
    expect(JSON.stringify(r.body)).not.toContain(SECRET);
  });
  it("logs a new message against its bid, once, without the text", async () => {
    expect((await send(event("e1"))).body).toEqual({ ok: true });
    expect(await last()).toMatchObject({ status: "SUCCESS", action: "webhook:message.created", entityType: "Bid", entityId: ids.bid, payload: { ref: "BID-1" } });
    expect((await send(event("e1"))).body).toEqual({ ok: true, duplicate: true });
    expect(await prisma.integrationLog.count({ where: { tenantId, externalId: "e1" } })).toBe(1);
  });
  it("rejects a wrong secret, an old signature, a changed body and the headers of other applications", async () => {
    expect((await send(event("e2"), { secret: "whsec_wrong_wrong_wrong" })).status).toBe(403);
    expect((await send(event("e2"), { at: Date.now() - 6 * 60_000 })).status).toBe(403);
    expect((await send(event("e2"), { header: "" })).status).toBe(403);
    const t = Math.floor(Date.now() / 1000);
    expect((await send(event("e2"), { header: `t=${t},v1=${createHmac("sha256", SECRET).update(`${t}.{}`).digest("hex")}` })).status).toBe(403);
    expect(await prisma.integrationLog.count({ where: { tenantId, externalId: "e2" } })).toBe(0);
  });
  it("skips other organisations, unknown records and other events, and accepts the test message", async () => {
    await send(event("e3", { tenantId: "sc-org-9" })); expect((await last()).status).toBe("SKIPPED");
    await send(event("e4", {}, { record: { module: "sampbidx", recordType: "bid", externalId: "nope" } })); expect((await last()).status).toBe("SKIPPED");
    await send(event("e5", {}, { record: { module: "samptrek", recordType: "bid", externalId: ids.bid } })); expect((await last()).status).toBe("SKIPPED");
    await send(event("e6", { type: "task.created" })); expect((await last()).status).toBe("SKIPPED");
    await send({ ...event("e7"), data: { test: true, message: "Test delivery from SampConnect" } }); expect(await last()).toMatchObject({ status: "SUCCESS", entityId: null });
    expect(JSON.stringify(await prisma.integrationLog.findMany({ where: { tenantId } }))).not.toContain("TOP SECRET");
  });
});

describe("Retry from the log", () => {
  it("sends the original Idempotency-Key again, also after a second failure", async () => {
    await sup.put("/integrations/samptrek").send({ baseUrl: url, authType: "BEARER", credentials: { token: "t" } });
    await prisma.integrationConnection.update({ where: { tenantId_provider: { tenantId, provider: "samptrek" } }, data: { status: "CONNECTED" } });
    await prisma.bid.update({ where: { id: ids.bid }, data: { status: "won" } });
    const failed = () => prisma.integrationLog.findFirstOrThrow({ where: { tenantId, provider: "samptrek", status: "FAILED", retriedAt: null }, orderBy: { createdAt: "desc" } });
    const calls = () => sc.hits.filter((h) => h.path === "/api/v1/projects");
    sc.down = true;
    expect((await sup.post(`/integrations/samptrek/push/${ids.bid}`).send({})).status).toBe(400);
    expect((await sup.post(`/integrations/logs/${(await failed()).id}/retry`).send({})).status).toBe(400);
    sc.down = false;
    expect((await sup.post(`/integrations/logs/${(await failed()).id}/retry`).send({})).status).toBe(201);
    expect(calls()).toHaveLength(3);
    expect(new Set(calls().map((h) => h.key)).size).toBe(1);
  });
});

describe("Disconnect", () => {
  it("removes the key, the secret and the links, and chats stop", async () => {
    expect((await sup.post("/integrations/sampconnect/disconnect")).body).toMatchObject({ status: "NOT_CONNECTED", chatReady: false });
    expect(await prisma.integrationUserLink.count({ where: { tenantId } })).toBe(0);
    expect((await open(ex1, "bid", ids.bid)).status).toBe(400);
  });
});
