import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { createServer, Server } from "http";
import { AddressInfo } from "net";
import { createHmac } from "crypto";
import { agent, makeApp, resetDb, signIn, setupConsole, giveTeam } from "./helpers";
import { encryptSecret } from "../src/common/crypto";
import { IntegrationsService } from "../src/integrations/integrations.service";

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
  sessions: new Map<string, string>(), ended: [] as string[], dms: new Map<string, string>(), dmRefused: false,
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
      // A person's own session: SAMPCONNECT's ordinary API, which knows no module keys
      if (path === "/api/v1/conversations" || path === "/api/v1/auth/logout") {
        const token = (auth ?? "").slice(7), who = sc.sessions.get(token);
        if (!who) return fail(401, "UNAUTHENTICATED", "Session revoked");
        if (path.endsWith("logout")) { sc.sessions.delete(token); sc.ended.push(who); res.writeHead(204); return res.end(); }
        if (sc.dmRefused) return fail(403, "FORBIDDEN", "You do not have permission to do this");
        if (body.kind !== "dm" || body.memberIds?.length !== 1 || body.memberIds[0] === who) return fail(400, "VALIDATION_FAILED", "A direct message needs exactly one other person");
        const pair = [who, body.memberIds[0]].sort().join(":");
        if (!sc.dms.has(pair)) sc.dms.set(pair, `dm-${sc.dms.size + 1}`);
        return send(201, { conversationId: sc.dms.get(pair), kind: "dm" });
      }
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
      if (req.method === "POST" && path === "/api/v1/integration/widget-sessions") {
        const u = link(body.user.externalUserId, body.user.email);
        if (!u) return fail(404, "NOT_FOUND", "Connect user for this person not found");
        const accessToken = `session-of-${u}-${sc.hits.length}`;
        sc.sessions.set(accessToken, u);
        return send(201, { accessToken, refreshToken: "refresh-secret", sessionId: "s", deviceId: "d", userId: u, tenantId: sc.org, conversationId: null });
      }
      if (req.method === "GET" && path.startsWith("/api/v1/integration/records/")) {
        const [type, id] = path.split("/").slice(-2), chat = sc.chats.get(`${type}:${id}`);
        return chat ? send(200, { conversationId: chat.id }) : fail(404, "NOT_FOUND", "Record not found");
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
        if (![...sc.chats.values()].some((c) => c.id === body.conversationId && c.members.has(u)) && ![...sc.dms].some(([pair, id]) => id === body.conversationId && pair.split(":").includes(u))) return fail(404, "NOT_FOUND", "Conversation not found");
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
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const c1 = (await owner.post("/console/clients").send({ name: "Tenant One", slug: "tenant-one", planId: plan.id, admin: { name: "Sue Admin", email: "sue@t1.example" } })).body;
  const c2 = (await owner.post("/console/clients").send({ name: "Tenant Two", slug: "tenant-two", planId: plan.id, admin: { name: "Ola Admin", email: "ola@t2.example" } })).body;
  tenantId = c1.client.id;
  sup = await signIn(app, c1.admin.username, null);
  other = await signIn(app, c2.admin.username, null);
  const m = (await sup.post("/org/teams").send({ name: "Mgr Desk" })).body;
  const e1 = (await sup.post("/org/teams").send({ name: "Desk A", parentId: m.id })).body;
  const e2 = (await sup.post("/org/teams").send({ name: "Desk B", parentId: m.id })).body;
  const mk = async (name: string, email: string, workspaceId: string) => { const u = (await sup.post("/org/users").send({ name, email, workspaceId, role: [m.id].includes(workspaceId) ? "ADMIN" : "MEMBER" })).body; return signIn(app, u.username, null); };
  mgr = await mk("Max Manager", "max@t1.example", m.id);
  ex1 = await mk("Ena Exec", "ena@t1.example", e1.id);
  ex2 = await mk("Eli Exec", "eli@t1.example", e2.id);
  for (const u of await prisma.user.findMany({ where: { tenantId } })) ids[u.name.split(" ")[0]] = u.id;
  // The Super Admin decides who may use the integration
  for (const w of await prisma.workspace.findMany({ where: { id: { in: [m.id, e1.id, e2.id] } } })) {
    const r = await giveTeam(sup, w.id, { sampconnect: "edit" });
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

/** A connection an organisation made by hand in an earlier version: nobody in it can enter or change one any more. */
const save = async (more: { credentials?: object; endpoints?: object; options?: object } = {}) => {
  const where = { tenantId_provider: { tenantId, provider: "sampconnect" } }, was = await prisma.integrationConnection.findUnique({ where });
  const data = { baseUrl: url, authType: "BEARER", enabled: true, endpoints: more.endpoints ?? {}, options: { ...(was?.options as object), ...more.options }, ...(more.credentials ? { status: "CONFIGURED", credentialsEnc: encryptSecret(JSON.stringify(more.credentials)) } : {}) };
  await prisma.integrationConnection.upsert({ where, create: { tenantId, provider: "sampconnect", ...data }, update: data });
  return sup.get("/integrations/sampconnect");
};
const test = async () => {
  const svc = app.get(IntegrationsService);
  await svc.test((await svc.conn(tenantId, "sampconnect"))!);
  return (await sup.get("/integrations/sampconnect")).body as { status: string; lastError: string | null; health: any; chatReady: boolean };
};
const confirmPrivate = () => sup.put("/integrations/sampconnect/private-chats").send({ on: true });
const open = (who: A, type: string, id: string) => who.post("/integrations/sampconnect/open").send({ type, id });

describe("Connection", () => {
  it("no route of an organisation can enter, test or remove a key", async () => {
    const all = [
      await sup.put("/integrations/sampconnect").send({ baseUrl: url, authType: "BEARER", credentials: { token: KEY } }), await sup.post("/integrations/sampconnect/test"), await sup.post("/integrations/sampconnect/disconnect"),
      await sup.post("/integrations/sampconnect/webhook-secret"), await sup.put("/integrations/sampconnect/webhook-secret").send({ secret: SECRET }),
    ];
    expect(all.map((r) => [r.status, r.body.code])).toEqual(all.map(() => [403, "SAMPCONNECT_CONSOLE_ONLY"]));
    expect(await prisma.integrationConnection.count({ where: { tenantId, provider: "sampconnect" } })).toBe(0);
    expect((await sup.get("/integrations/sampconnect")).body).not.toHaveProperty("config");
    const card = (await sup.get("/integration-hub/overview")).body.cards.find((c: { key: string }) => c.key === "sampconnect");
    expect(card).toMatchObject({ canConfigure: false, canSync: false });
    expect((await confirmPrivate()).status).toBe(400);
  });
  it("a saved key alone is not connected", async () => {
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
    expect(ready.lastError).toContain("not as the SampConnect integration API");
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
    expect((await mgr.put("/integrations/sampconnect/private-chats").send({ on: true })).status).toBe(403);
    const s = await confirmPrivate();
    expect(s.body).toMatchObject({ status: "CONNECTED", chatReady: true, health: { organisation: { name: "Northwind Connect" } } });
    expect(s.body).toMatchObject({ privateChats: true, canSetPrivate: true });
    expect((await ex1.get("/integrations/sampconnect")).body.canSetPrivate).toBe(false);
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
    expect(sent.topic).toBe("SampBidx bid BID-1");
    expect(hits("launch").at(-1)!.body).toEqual({ user: { externalUserId: ids.Ena }, conversationId: "conv-1", view: "tab", deviceName: "SampBidx" });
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
    const w = await prisma.workspace.findFirstOrThrow({ where: { tenantId, name: "Desk A" } });
    expect((await giveTeam(sup, w.id, { sampconnect: "view" })).status).toBe(200);
    expect((await open(ex1, "bid", ids.bid)).status).toBe(403);
    expect((await giveTeam(sup, w.id, { sampconnect: "none" })).status).toBe(200);
    expect((await open(ex1, "bid", ids.bid)).status).toBe(404);
    expect((await giveTeam(sup, w.id, { sampconnect: "edit" })).status).toBe(200);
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
    expect((await confirmPrivate()).body.chatReady).toBe(true);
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

  it("nothing is accepted before there is a secret, and nobody in the organisation enters one", async () => {
    expect((await send(event("e0"))).status).toBe(404); // no secret yet
    expect((await sup.put("/integrations/samptrek/webhook-secret").send({ secret: SECRET })).status).toBe(400);
    expect((await mgr.put("/integrations/sampconnect/webhook-secret").send({ secret: SECRET })).status).toBe(403);
    expect((await sup.put("/integrations/sampconnect/webhook-secret").send({ secret: SECRET })).body.code).toBe("SAMPCONNECT_CONSOLE_ONLY");
    await prisma.integrationConnection.updateMany({ where: { tenantId, provider: "sampconnect" }, data: { webhookSecretEnc: encryptSecret(SECRET) } });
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

describe("Chat directory", () => {
  const list = async (who: A) => (await who.get("/integrations/sampconnect/directory")).body as { connected: boolean; groupsReady: boolean; canOpen: boolean; people: { id: string; name: string; role: string; team: string | null; account: string }[]; groups: { kind: string; id: string | null; name: string; people: number }[] };
  const chat = (who: A, body: object) => who.post("/integrations/sampconnect/directory/open").send(body);
  const names = async (who: A) => (await list(who)).people.map((p) => p.name).sort();
  const team = async (name: string) => (await prisma.workspace.findFirstOrThrow({ where: { tenantId, name } })).id;
  const policy = (p: object) => sup.put("/chat/policy").send({ memberCanMessageSuper: true, crossTeamMembers: false, ...p });

  it("lists people by role, as far as each person may reach", async () => {
    await sup.post("/integrations/sampconnect/sync-users").send({});
    const d = await list(sup);
    expect(d).toMatchObject({ connected: true, groupsReady: true, canOpen: true });
    expect(Object.fromEntries(d.people.map((p) => [p.name, p.role]))).toEqual({ "Max Manager": "ADMIN", "Ena Exec": "MEMBER", "Eli Exec": "MEMBER" });
    expect(d.people.find((p) => p.name === "Eli Exec")).toMatchObject({ team: "Desk B", account: "NO_ACCOUNT" });
    expect(await names(mgr)).toEqual(["Eli Exec", "Ena Exec", "Sue Admin"]);
    expect(await names(ex1)).toEqual(["Max Manager", "Sue Admin"]);
    expect(await names(other)).toEqual([]);
    expect(JSON.stringify(d)).not.toContain("@t1.example");
  });
  it("offers each role its own groups", async () => {
    const kinds = async (who: A) => (await list(who)).groups.map((g) => (g.kind === "team" ? g.name : g.kind));
    expect(await kinds(sup)).toEqual(["organisation", "admins", "Desk A", "Desk B", "Mgr Desk"]);
    expect(await kinds(mgr)).toEqual(["organisation", "admins", "Desk A", "Desk B", "Mgr Desk"]);
    expect(await kinds(ex1)).toEqual(["organisation", "Desk A"]);
  });
  it("opens SAMPCONNECT's own one-to-one chat, the same one from both sides, and ends the session it used", async () => {
    const r = await chat(ex1, { kind: "person", id: ids.Max });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ url: "https://connect.example.com/launch#code=one-use-code&u=sc-ena&c=dm-1" });
    expect((await chat(mgr, { kind: "person", id: ids.Ena })).body.url).toContain("u=sc-max&c=dm-1");
    expect([...sc.dms.keys()]).toEqual(["sc-ena:sc-max"]);
    expect(sc.sessions.size).toBe(0);
    expect(sc.ended).toEqual(["sc-ena", "sc-max"]);
  });
  it("one-to-one chats do not wait for the private channel setting; group chats do", async () => {
    await save({ options: { privateChats: false } });
    expect((await chat(sup, { kind: "person", id: ids.Max })).status).toBe(200);
    const before = hits("records").length;
    expect((await chat(sup, { kind: "organisation" })).body.message).toContain("private");
    expect(hits("records").length).toBe(before);
    await save({ options: { privateChats: true } });
  });
  it("nobody reaches another organisation or a person outside the rules, and SAMPCONNECT is not called", async () => {
    const stranger = await prisma.user.findFirstOrThrow({ where: { email: "ola@t2.example" } });
    const before = sc.hits.length;
    expect((await chat(sup, { kind: "person", id: stranger.id })).status).toBe(404);
    expect((await chat(ex1, { kind: "person", id: ids.Eli })).status).toBe(404);
    expect((await chat(ex1, { kind: "person", id: ids.Ena })).status).toBe(404);
    expect((await chat(ex1, { kind: "team", id: await team("Desk B") })).status).toBe(404);
    expect((await chat(ex1, { kind: "admins" })).status).toBe(403);
    expect((await chat(other, { kind: "team", id: await team("Desk A") })).status).toBe(400); // not connected there
    expect((await chat(sup, { kind: "bid", id: ids.bid })).status).toBe(400);
    expect(sc.hits.length).toBe(before);
  });
  it("follows the chat rules of the Super Admin", async () => {
    await policy({ memberCanMessageSuper: false, crossTeamMembers: true });
    expect(await names(ex1)).toEqual(["Eli Exec", "Max Manager"]);
    expect((await chat(ex1, { kind: "person", id: ids.Sue })).status).toBe(404);
    await policy({});
  });
  it("a Super Admin starts the organisation chat; afterwards everybody can open it", async () => {
    expect((await chat(ex1, { kind: "organisation" })).body.message).toContain("A Super Admin starts it");
    expect(sc.chats.has(`organisation:${tenantId}`)).toBe(false);
    expect((await chat(sup, { kind: "organisation" })).status).toBe(200);
    expect([...sc.chats.get(`organisation:${tenantId}`)!.members].sort()).toEqual(["sc-ena", "sc-max", "sc-sue"]);
    expect((await chat(ex1, { kind: "organisation" })).body.url).toContain("u=sc-ena");
  });
  it("the admins' chat and the team chats hold the right people only", async () => {
    expect((await chat(mgr, { kind: "admins" })).status).toBe(200);
    expect([...sc.chats.get(`admins:${tenantId}`)!.members].sort()).toEqual(["sc-max", "sc-sue"]);
    const desk = await team("Desk A");
    expect((await chat(ex1, { kind: "team", id: desk })).status).toBe(200);
    expect([...sc.chats.get(`team:${desk}`)!.members].sort()).toEqual(["sc-ena", "sc-max"]);
    expect(hits("records").at(-1)!.body.record).toEqual({ type: "team", id: desk, title: "Team Desk A", url: "https://bids.example.com/app/chat-directory" });
  });
  it("sends large groups in parts of 100", async () => {
    const at = new Date();
    await prisma.user.createMany({ data: Array.from({ length: 120 }, (_, n) => ({ tenantId, email: `bulk${n}@t1.example`, name: `Bulk ${n}`, passwordHash: "x", role: "ADMIN" as const, activatedAt: at, access: { sampconnect: { level: "edit", visibility: "visible" } } })) });
    const before = hits("records").length;
    expect((await chat(sup, { kind: "admins" })).status).toBe(200);
    expect(hits("records").slice(before).map((h) => h.body.members.length)).toEqual([100, 22]);
    expect(hits("records")[before].body.members[0].externalUserId).toBe(ids.Sue);
    await prisma.user.deleteMany({ where: { email: { startsWith: "bulk" } } });
  });
  it("people without access or an activated account are shown but cannot be messaged or added", async () => {
    const desk = await team("Desk A");
    await giveTeam(sup, desk, { sampconnect: "view" });
    expect((await list(sup)).people.find((p) => p.name === "Ena Exec")!.account).toBe("NO_ACCESS");
    expect((await chat(sup, { kind: "person", id: ids.Ena })).status).toBe(400);
    expect((await list(ex1)).canOpen).toBe(false);
    expect((await chat(ex1, { kind: "person", id: ids.Max })).status).toBe(403);
    await giveTeam(sup, desk, { sampconnect: "none" });
    expect((await ex1.get("/integrations/sampconnect/directory")).status).toBe(404);
    await giveTeam(sup, desk, { sampconnect: "edit" });
    const made = (await sup.post("/org/users").send({ name: "Ivy Invited", email: "ivy@t1.example", role: "ADMIN" })).body;
    expect((await list(sup)).people.find((p) => p.name === "Ivy Invited")!.account).toBe("NOT_ACTIVATED");
    const ivy = await prisma.user.findUniqueOrThrow({ where: { email: made.username } });
    expect((await chat(sup, { kind: "person", id: ivy.id })).body.message).toContain("not activated");
    await prisma.user.update({ where: { id: ivy.id }, data: { status: "INACTIVE" } });
    expect(await names(sup)).not.toContain("Ivy Invited");
  });
  it("tells who has no SAMPCONNECT account, and a refusal there does not break the connection", async () => {
    expect((await chat(sup, { kind: "person", id: ids.Eli })).body.message).toContain("Eli Exec has no active SampConnect account");
    sc.dmRefused = true;
    expect((await chat(sup, { kind: "person", id: ids.Max })).status).toBe(400);
    sc.dmRefused = false;
    expect(sc.sessions.size).toBe(0);
    expect((await sup.get("/integrations/sampconnect")).body).toMatchObject({ status: "CONNECTED", lastError: null });
  });
  it("keeps no session, one-time address or message", async () => {
    const all = JSON.stringify([await prisma.integrationLog.findMany({ where: { tenantId } }), await prisma.auditLog.findMany({ where: { tenantId, action: "integration.chat_opened" } })], (_, v) => (typeof v === "bigint" ? String(v) : v));
    expect(all).not.toMatch(/session-of-|refresh-secret|one-use-code/);
    expect(all).toContain('"kind":"person"');
  });
});

describe("Without a key", () => {
  it("chats stop", async () => {
    await prisma.integrationConnection.updateMany({ where: { tenantId, provider: "sampconnect" }, data: { status: "NOT_CONFIGURED", credentialsEnc: null, options: {} } });
    expect((await open(ex1, "bid", ids.bid)).status).toBe(400);
  });
});
