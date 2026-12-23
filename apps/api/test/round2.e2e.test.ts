import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { createServer, Server } from "http";
import { AddressInfo } from "net";
import { createHmac } from "crypto";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/**
 * Round 2: notifications, Help & Support, Workspace Chat, SMTP, integrations, onboarding and Console authorisation.
 * Starts from an empty database so it does not depend on the other scenario file.
 */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication;
let owner: A, sup: A, mgr: A, ex1: A, ex2: A, other: A;
let tenantId: string, otherTenantId: string, slug: string;
let ids: Record<string, string> = {};
let mock: Server; let mockUrl = "";
const mockHits: { method: string; url: string; headers: Record<string, unknown>; body: string }[] = [];
let mockMode: "ok" | "fail" = "ok";
let sfWrongService = false, sfRateLimitOnce = false;
const sfSeenKeys = new Set<string>();

beforeAll(async () => {
  await resetDb();
  process.env.INTEGRATIONS_ALLOW_PRIVATE = "true";
  process.env.INTEGRATIONS_ALLOW_HTTP = "true";
  mock = createServer((req, res) => {
    let body = "";
    req.on("data", (c) => (body += c));
    req.on("end", () => {
      mockHits.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body });
      if (mockMode === "fail") { res.writeHead(503).end("down"); return; }
      res.setHeader("Content-Type", "application/json");
      res.setHeader("X-RateLimit-Limit", "120"); res.setHeader("X-RateLimit-Remaining", "119");
      if (req.url?.startsWith("/api/v1/sampbidx/health")) return res.end(JSON.stringify(sfWrongService ? { ok: true } : { status: "ok", service: "SampForce", api_version: "1.0", organisation: { id: "org-1", name: "Northwind CRM" }, sandbox: true, key: { name: "SampBidX sandbox", prefix: "sbxk_ab12" }, server_time: new Date().toISOString() }));
      if (req.url?.startsWith("/api/v1/health")) return res.end(JSON.stringify({ ok: true }));
      if (req.url?.startsWith("/api/v1/sampbidx/rfqs")) {
        if (!req.url.includes("cursor=")) return res.end(JSON.stringify({ data: [{ id: "SF-RFQ-1", title: "Shopper study India", reference_number: "RFQ-SBX-0001", client: { id: "SF-C-9", name: "Acme Foods" }, due_at: new Date(Date.now() + 5 * 86400000).toISOString(), countries: ["IN"] }], next_cursor: "page2", has_more: true }));
        return res.end(JSON.stringify({ data: [{ id: "SF-RFQ-3", title: "Shopper study India", reference_number: "RFQ-SBX-0003", client: { id: "SF-C-9", name: "Acme Foods" } }], next_cursor: null, has_more: false }));
      }
      if (req.url?.startsWith("/api/v1/sampbidx/clients") && req.method === "GET") return res.end(JSON.stringify({ data: [{ id: "SF-C-9", name: "Acme Foods", code: "L-0009", relationship: "RFQ", country: "IN", contact_person: "R. Iyer", email: "r@acme.example" }], next_cursor: null, has_more: false }));
      if (req.url?.startsWith("/api/v1/sampbidx/company-profiles") && req.method === "GET") return res.end(JSON.stringify({ data: [], next_cursor: null, has_more: false }));
      if (req.url?.startsWith("/api/v1/sampbidx/clients") && req.method === "POST") {
        if (sfRateLimitOnce) { sfRateLimitOnce = false; res.setHeader("Retry-After", "0"); res.writeHead(429); return res.end(JSON.stringify({ error: { code: "RATE_LIMITED", message: "Too many requests", requestId: "r-1" } })); }
        const k = String(req.headers["idempotency-key"]);
        if (sfSeenKeys.has(k)) res.setHeader("Idempotent-Replayed", "true");
        sfSeenKeys.add(k);
        return res.end(JSON.stringify({ id: "SF-C-NEW", created: false, matched_by: "NAME", filled: ["industry"], kept: [{ field: "website", sampforce: "https://acme.example", sampbidx: "https://other.example" }], contacts_added: 1 }));
      }
      if (req.url?.startsWith("/api/v1/sampbidx/bids")) return res.end(JSON.stringify({ id: "SF-BID-1", created: true, client_id: null, rfq_id: null, quotation_id: null }));
      if (req.url?.startsWith("/api/v1/sampbidx/")) { res.writeHead(400); return res.end(JSON.stringify({ error: { code: "VALIDATION_FAILED", message: "The request contains invalid fields.", requestId: "r-2", details: [{ path: "type", message: "type must be CLIENT, VENDOR or BOTH." }] } })); }
      if (req.url?.startsWith("/api/v1/projects")) return res.end(JSON.stringify({ project_id: "TREK-77" }));
      res.end(JSON.stringify({ id: "X-1" }));
    });
  });
  await new Promise<void>((r) => mock.listen(0, "127.0.0.1", () => r()));
  mockUrl = `http://127.0.0.1:${(mock.address() as AddressInfo).port}`;

  const r = await makeApp();
  app = r.app;
  owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { managerWorkspaces: 2, executiveWorkspaces: 4, users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Tenant One", slug: "tenant-one", planId: plan.id, admin: { name: "Sue Admin", email: "sue@t1.example" } })).body;
  const c2 = (await owner.post("/console/clients").send({ name: "Tenant Two", slug: "tenant-two", planId: plan.id, admin: { name: "Ola Admin", email: "ola@t2.example" } })).body;
  tenantId = c.client.id; otherTenantId = c2.client.id; slug = "tenant-one";
  sup = await signIn(app, c.credentials.username, c.credentials.temporaryPassword);
  other = await signIn(app, c2.credentials.username, c2.credentials.temporaryPassword);
  const m = (await sup.post("/workspace/workspaces").send({ type: "MANAGER", name: "Mgr Desk" })).body;
  const e1 = (await sup.post("/workspace/workspaces").send({ type: "EXECUTIVE", name: "Desk A", parentId: m.id })).body;
  const e2 = (await sup.post("/workspace/workspaces").send({ type: "EXECUTIVE", name: "Desk B" })).body;
  const mk = async (name: string, email: string, workspaceId: string) => { const u = (await sup.post("/workspace/users").send({ name, email, workspaceId })).body; ids[email] = u.id ?? u.user?.id; return signIn(app, u.username, u.temporaryPassword); };
  mgr = await mk("Max Manager", "max@t1.example", m.id);
  ex1 = await mk("Ena Exec", "ena@t1.example", e1.id);
  ex2 = await mk("Eli Exec", "eli@t1.example", e2.id);
  for (const [email] of Object.entries(ids)) ids[email] = (await prisma.user.findUnique({ where: { email } }))!.id;
  ids.sue = (await prisma.user.findUnique({ where: { email: "sue@t1.example" } }))!.id;
  ids.mgrWs = m.id;
});

afterAll(async () => {
  await app.close();
  mock.close();
  await prisma.$disconnect();
});

describe("Console authorisation of the new features", () => {
  it("lists the governed features and allocation per client", async () => {
    const r = await owner.get("/console/permissions");
    expect(r.status).toBe(200);
    expect(r.body.features.map((f: { key: string }) => f.key)).toEqual(expect.arrayContaining(["smtp", "sampforce", "samptrek", "sampconnect", "support_chat", "workspace_chat", "client_onboarding"]));
    expect(r.body.tenants.find((t: { id: string }) => t.id === tenantId).features.sampforce.allowed).toBe(true);
  });

  it("blocking SAMPFORCE for a client hides it completely from that Super Workspace", async () => {
    expect((await owner.put(`/console/permissions/${otherTenantId}`).send({ feature: "sampforce", allowed: false })).status).toBe(200);
    expect((await other.get("/integrations/sampforce")).status).toBe(404);
    expect((await other.get("/integrations")).body.map((x: { provider: string }) => x.provider)).not.toContain("sampforce");
    expect((await sup.get("/integrations")).body.map((x: { provider: string }) => x.provider)).toContain("sampforce");
  });

  it("appearance policy limits palettes and is applied to preferences", async () => {
    expect((await owner.put("/console/appearance").send({ allowCustomization: true, allowCustomTheme: false, palettes: ["signature", "ocean", "emerald"], languages: ["en", "ar", "hi"], defaultLanguage: "en" })).status).toBe(200);
    const p = await sup.put("/auth/preferences").send({ theme: "crimson", colorMode: "dark", language: "ar", custom: { primary: "#ff0000" } });
    expect(p.body.theme).toBe("signature");
    expect(p.body.language).toBe("ar");
    expect(p.body.custom).toEqual({});
    expect((await sup.put("/auth/preferences").send({ theme: "ocean", language: "de" })).body).toMatchObject({ theme: "ocean", language: "en" });
  });

  it("console accounts cannot read client business data through the new modules", async () => {
    expect((await owner.get("/chat/conversations")).status).toBe(403);
    expect((await owner.get("/smtp")).status).toBe(403);
    expect((await owner.get("/onboarding/clients/submissions")).status).toBe(403);
  });
});

describe("Help & Support (Console <-> Super only)", () => {
  let ticketId = "";
  it("Super Workspace opens a ticket and the Console is notified", async () => {
    const r = await sup.post("/support/tickets").send({ subject: "Cannot export", priority: "HIGH", body: "Export button fails" });
    expect(r.status).toBe(201);
    ticketId = r.body.id;
    expect(r.body.number).toBeGreaterThan(0);
    const n = await owner.get("/notifications");
    expect(n.body.items.some((x: { type: string }) => x.type === "support.ticket")).toBe(true);
  });
  it("managers and executives have no access", async () => {
    expect((await mgr.get("/support/tickets")).status).toBe(403);
    expect((await ex1.post("/support/tickets").send({ subject: "x x x", body: "y" })).status).toBe(403);
  });
  it("console replies, assigns and resolves; client sees read receipt and can reopen", async () => {
    expect((await owner.post(`/console/support/tickets/${ticketId}/messages`).send({ body: "Looking into it" })).status).toBe(201);
    const t = await sup.get(`/support/tickets/${ticketId}`);
    expect(t.body.status).toBe("IN_PROGRESS");
    expect(t.body.messages.at(-1).author).toBe("SampBidX Support");
    expect(t.body.seenByConsoleAt).toBeTruthy();
    expect((await owner.patch(`/console/support/tickets/${ticketId}`).send({ status: "RESOLVED" })).body.status).toBe("RESOLVED");
    expect((await sup.post(`/support/tickets/${ticketId}/status`).send({ status: "OPEN" })).status).toBe(201);
    expect((await prisma.auditLog.count({ where: { action: "support.ticket_reopened" } }))).toBe(1);
  });
  it("other tenants cannot see the ticket", async () => {
    expect((await other.get(`/support/tickets/${ticketId}`)).status).toBe(404);
  });
});

describe("Workspace Chat", () => {
  let convId = "";
  it("executive can message their manager but not an unrelated desk", async () => {
    const contacts = (await ex1.get("/chat/contacts")).body.map((c: { id: string }) => c.id);
    expect(contacts).toContain(ids["max@t1.example"]);
    expect(contacts).not.toContain(ids["eli@t1.example"]);
    expect((await ex1.post("/chat/conversations").send({ kind: "DIRECT", userId: ids["eli@t1.example"] })).status).toBe(403);
    const c = await ex1.post("/chat/conversations").send({ kind: "DIRECT", userId: ids["max@t1.example"] });
    expect(c.status).toBe(201);
    convId = c.body.id;
  });
  it("sends, replies, marks read and searches", async () => {
    const m1 = await ex1.post(`/chat/conversations/${convId}/messages`).send({ body: "Need help with the India quote" });
    expect(m1.status).toBe(201);
    const list = await mgr.get("/chat/conversations");
    expect(list.body[0].unread).toBe(1);
    await mgr.post(`/chat/conversations/${convId}/messages`).send({ body: "Sure, sending margins", replyToId: m1.body.id });
    expect((await mgr.post(`/chat/conversations/${convId}/read`)).status).toBe(201);
    const msgs = await ex1.get(`/chat/conversations/${convId}/messages`);
    expect(msgs.body.messages[1].replyTo.id).toBe(m1.body.id);
    expect(msgs.body.conversation.members.find((x: { id: string }) => x.id === ids["max@t1.example"]).lastReadAt).toBeTruthy();
    expect((await ex1.get("/chat/search?q=india")).body.length).toBe(1);
    expect((await ex2.get(`/chat/conversations/${convId}/messages`)).status).toBe(404);
  });
  it("Super Workspace policy controls group creation", async () => {
    expect((await ex1.post("/chat/conversations").send({ kind: "GROUP", title: "Team", userIds: [ids["max@t1.example"]] })).status).toBe(403);
    await sup.put("/chat/policy").send({ execCanMessageSuper: false, execCanCreateGroups: true, managerCanCreateGroups: true, crossDeskExecutives: false });
    expect((await ex1.post("/chat/conversations").send({ kind: "GROUP", title: "Team", userIds: [ids["max@t1.example"]] })).status).toBe(201);
    expect((await ex1.get("/chat/contacts")).body.map((c: { id: string }) => c.id)).not.toContain(ids.sue);
  });
});

describe("SMTP", () => {
  it("only Super Workspace configures; password is encrypted and never returned", async () => {
    const cfg = { provider: "CUSTOM", host: "smtp.invalid", port: 587, encryption: "STARTTLS", authEnabled: true, username: "bids@t1.example", password: "S3cret-app-pw", fromName: "T1 Bids", fromEmail: "bids@t1.example", timeoutSec: 5 };
    expect((await mgr.put("/smtp").send(cfg)).status).toBe(403);
    const r = await sup.put("/smtp").send(cfg);
    expect(r.status).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain("S3cret");
    expect(r.body.hasPassword).toBe(true);
    const row = await prisma.smtpConfig.findFirst({ where: { tenantId } });
    expect(row?.passwordEnc).not.toContain("S3cret");
  });
  it("a failed connection test is reported as an error, never as connected", async () => {
    const t = await sup.post("/smtp/test-connection");
    expect(t.body.ok).toBe(false);
    expect(t.body.config.status).toBe("ERROR");
    const n = await sup.get("/notifications");
    expect(n.body.items.some((x: { category: string }) => x.category === "smtp_failure")).toBe(true);
  });
  it("composer refuses to pretend: an unreachable server is never reported as sent; the e-mail waits in the retry queue", async () => {
    const r = await mgr.post("/mail/send").send({ to: ["client@x.example"], subject: "Hi", body: "Hello" });
    expect(r.status).toBe(201);
    expect(r.body.queued).toBe(true);
    const log = await prisma.emailLog.findFirstOrThrow({ where: { id: r.body.id } });
    expect(log.status).toBe("RETRYING");
    expect(log.sentAt).toBeNull();
    expect(log.error).toBeTruthy();
  });
});

describe("Integrations", () => {
  it("starts as not connected and refuses to sync", async () => {
    const r = await sup.get("/integrations/sampforce");
    expect(r.body.status).toBe("NOT_CONNECTED");
    expect((await sup.post("/integrations/sampforce/sync").send({})).status).toBe(400);
  });
  it("managers cannot configure", async () => {
    expect((await mgr.put("/integrations/sampforce").send({ baseUrl: mockUrl, authType: "API_KEY", credentials: { apiKey: "k" } })).status).toBe(403);
  });
  it("saved settings show configuration required until a real test passes", async () => {
    const s = await sup.put("/integrations/sampforce").send({ baseUrl: mockUrl, authType: "API_KEY", credentials: { apiKey: "sf-key-123" } });
    expect(s.status).toBe(200);
    expect(s.body.status).toBe("CONFIGURATION_REQUIRED");
    expect(JSON.stringify(s.body)).not.toContain("sf-key-123");
    mockMode = "fail";
    expect((await sup.post("/integrations/sampforce/test")).body.status).toBe("CONNECTION_ERROR");
    mockMode = "ok";
    sfWrongService = true;
    const w = await sup.post("/integrations/sampforce/test");
    expect(w.body.status).toBe("CONNECTION_ERROR");
    expect(w.body.lastError).toContain("SampForce");
    sfWrongService = false;
    const t = await sup.post("/integrations/sampforce/test");
    expect(t.body.status).toBe("CONNECTED");
    expect(mockHits.at(-1)?.url).toBe("/api/v1/sampbidx/health");
    expect(mockHits.at(-1)?.headers["x-api-key"]).toBe("sf-key-123");
    const conn = await prisma.integrationConnection.findFirstOrThrow({ where: { tenantId, provider: "sampforce" } });
    expect((conn.options as { health: { sandbox: boolean; organisation: { name: string } } }).health).toMatchObject({ sandbox: true, organisation: { name: "Northwind CRM" } });
  });
  it("pulls RFQs and clients with duplicate-safe external ids", async () => {
    const r = await sup.post("/integrations/sampforce/sync").send({});
    expect(r.status).toBe(201);
    expect(r.body.created).toBeGreaterThanOrEqual(2);
    const again = await sup.post("/integrations/sampforce/sync").send({});
    expect(again.body.created).toBe(0);
    // Two pages: the second was fetched with the same updated_since and the cursor
    const pages = mockHits.filter((h) => h.url.startsWith("/api/v1/sampbidx/rfqs"));
    expect(pages.some((h) => h.url.includes("cursor=page2") && h.url.includes("updated_since=1970-01-01"))).toBe(true);
    expect(await prisma.rfq.count({ where: { tenantId, externalSource: "SAMPFORCE" } })).toBe(2);
    expect((await prisma.rfq.findFirstOrThrow({ where: { tenantId, externalId: "SF-RFQ-3" } })).duplicateOf).not.toBeNull();
    const co = await prisma.company.findFirstOrThrow({ where: { tenantId, externalId: "SF-C-9" } });
    expect(co.customFields).toMatchObject({ sampforceCode: "L-0009", sampforceRelationship: "RFQ" });
    expect(await prisma.company.count({ where: { tenantId, externalId: "SF-C-9" } })).toBe(1);
  });
  it("sends a client idempotently, waits out a 429 and shows values SAMPFORCE kept", async () => {
    const co = await prisma.company.findFirstOrThrow({ where: { tenantId, externalId: "SF-C-9" } });
    sfRateLimitOnce = true;
    const r = await sup.post("/integrations/sampforce/push").send({ kind: "client", id: co.id });
    expect(r.status).toBe(201);
    expect(r.body).toMatchObject({ externalId: "SF-C-NEW", matchedBy: "NAME", filled: ["industry"] });
    expect(r.body.kept[0].field).toBe("website");
    const posts = mockHits.filter((h) => h.method === "POST" && h.url === "/api/v1/sampbidx/clients");
    expect(posts.length).toBe(2);
    expect(posts[0].headers["idempotency-key"]).toBe(posts[1].headers["idempotency-key"]);
    expect(posts[0].headers["authorization"]).toBeUndefined();
    const again = await sup.post("/integrations/sampforce/push").send({ kind: "client", id: co.id });
    expect(again.body.replayed).toBe(true);
    expect(await prisma.integrationLog.count({ where: { tenantId, provider: "sampforce", status: "KEPT" } })).toBeGreaterThan(0);
  });
  it("turns SampForce error bodies into readable messages", async () => {
    const co = await prisma.company.findFirstOrThrow({ where: { tenantId, externalId: "SF-C-NEW" } });
    const r = await sup.post("/integrations/sampforce/push").send({ kind: "profile", id: co.id });
    expect(r.status).toBe(400);
    expect(r.body.message).toContain("VALIDATION_FAILED");
    expect(r.body.message).toContain("type must be CLIENT, VENDOR or BOTH");
  });
  it("verifies webhook signatures and ignores replays", async () => {
    const secret = (await sup.post("/integrations/sampforce/webhook-secret")).body.secret as string;
    const body = JSON.stringify({ event: "rfq.created", data: { id: "SF-RFQ-2", title: "Brand tracker Brazil" } });
    const ts = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex");
    const send = (s: string) => request(app.getHttpServer()).post(`/api/hooks/sampforce/${slug}`).set("Content-Type", "application/json").set("X-Samp-Timestamp", String(ts)).set("X-Samp-Event-Id", "evt-1").set("X-Samp-Signature", `sha256=${s}`).send(body);
    expect((await send("00".repeat(32))).status).toBe(403);
    expect((await send(sig)).status).toBe(200);
    expect((await send(sig)).body.duplicate).toBe(true);
    expect(await prisma.rfq.count({ where: { tenantId, externalId: "SF-RFQ-2" } })).toBe(1);
    const ping = JSON.stringify({ event: "sampforce.ping", data: {} });
    const psig = createHmac("sha256", secret).update(`${ts}.${ping}`).digest("hex");
    const p = await request(app.getHttpServer()).post(`/api/hooks/sampforce/${slug}`).set("Content-Type", "application/json").set("X-Samp-Timestamp", String(ts)).set("X-Samp-Event-Id", "evt-ping").set("X-Samp-Signature", `sha256=${psig}`).send(ping);
    expect(p.status).toBe(200);
    expect(p.body).toEqual({ ignored: true });
  });
  it("won bid creates SAMPTREK tracking and SAMPTREK updates flow back", async () => {
    await sup.put("/integrations/samptrek").send({ baseUrl: mockUrl, authType: "BEARER", credentials: { token: "trek-tok" }, options: { autoPushWonBids: true } });
    expect((await sup.post("/integrations/samptrek/test")).body.status).toBe("CONNECTED");
    const client = await prisma.company.findFirstOrThrow({ where: { tenantId } });
    const bid = await prisma.bid.create({ data: { tenantId, ref: "BID-T-1", clientId: client.id, title: "Won study", category: "quantitative", currency: "USD", ownerId: ids["max@t1.example"], workspaceId: ids.mgrWs, status: "negotiation" } });
    const w = await mgr.post(`/bids/${bid.id}/status`).send({ to: "won", awardedValue: "12000" });
    expect(w.status).toBe(201);
    const t = await prisma.projectTracking.findFirst({ where: { bidId: bid.id } });
    expect(t?.pushStatus).toBe("PUSHED");
    expect(t?.externalId).toBe("TREK-77");
    const secret = (await sup.post("/integrations/samptrek/webhook-secret")).body.secret as string;
    const body = JSON.stringify({ event: "project.payment_updated", data: { project_id: "TREK-77", payment_status: "partial", total_project_value: 12000, amount_received: 6000, outstanding_amount: 6000 } });
    const ts = Math.floor(Date.now() / 1000);
    const r = await request(app.getHttpServer()).post(`/api/hooks/samptrek/${slug}`).set("Content-Type", "application/json").set("X-Samp-Timestamp", String(ts)).set("X-Samp-Event-Id", "p-1").set("X-Samp-Signature", `sha256=${createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex")}`).send(body);
    expect(r.status).toBe(200);
    const list = await mgr.get("/projects");
    expect(list.body.kpis.transferred).toBe(1);
    expect(list.body.kpis.paymentPending).toBe(1);
    expect(list.body.items[0].paymentStatus).toBe("partial");
  });
  it("every integration change is audited", async () => {
    expect(await prisma.auditLog.count({ where: { tenantId, action: { startsWith: "integration." } } })).toBeGreaterThan(4);
  });
});

describe("Onboarding", () => {
  let subId = "";
  it("validates and saves a vendor with encrypted bank details", async () => {
    const bad = await mgr.post("/onboarding/submissions").send({ kind: "VENDOR", submit: true, data: { companyName: "Fieldcraft" } });
    expect(bad.status).toBe(400);
    const r = await mgr.post("/onboarding/submissions").send({ kind: "VENDOR", submit: true, data: {
      companyName: "Fieldcraft Pvt Ltd", vendorType: "Fieldwork agency", businessCategory: "Fieldwork", registeredAddress: "1 MG Road", country: "IN", city: "Pune",
      contactName: "Anil", officialEmail: "anil@fieldcraft.example", mobile: "+91 98200 00000", servicesOffered: "CATI, F2F", geographicalCoverage: "IN, LK", currency: "INR",
      pan: "ABCDE1234F", bankAccountNumber: "001122334455", bankIfscSwift: "HDFC0001234",
    } });
    expect(r.status).toBe(201);
    subId = r.body.id;
    const row = await prisma.onboardingSubmission.findUnique({ where: { id: subId } });
    expect(JSON.stringify(row?.data)).not.toContain("001122334455");
    expect(row?.sensitiveEnc).toBeTruthy();
  });
  it("masks bank details and only full access can reveal them", async () => {
    const m = await mgr.get(`/onboarding/submissions/${subId}`);
    expect(m.body.sensitive.bankAccountNumber).toMatch(/•+4455$/);
    const s = await sup.get(`/onboarding/submissions/${subId}?reveal=1`);
    expect(s.body.sensitive.bankAccountNumber).toBe("001122334455");
    expect((await mgr.get(`/onboarding/submissions/${subId}?reveal=1`)).status).toBe(403);
  });
  it("approval creates the vendor with an automatic ID", async () => {
    expect((await sup.patch(`/onboarding/vendors/submissions/${subId}`).send({ status: "APPROVED" })).body.status).toBe("APPROVED");
    const r = await sup.post(`/onboarding/vendors/submissions/${subId}/add`).send({});
    expect(r.status).toBe(200);
    expect(r.body.code).toMatch(/^VN-\d{4}-\d{4}$/);
  });
  it("shareable link works only when enabled, and detects duplicates", async () => {
    const forms = (await sup.get("/onboarding/forms")).body;
    const token = forms.find((f: { kind: string }) => f.kind === "VENDOR").url.split("/f/")[1];
    expect((await agent(app).get(`/public/onboarding/${token}`)).status).toBe(404);
    await sup.put("/onboarding/forms/VENDOR").send({ enabled: true });
    expect((await agent(app).get(`/public/onboarding/${token}`)).body.organisation).toBe("Tenant One");
    const r = await agent(app).post(`/public/onboarding/${token}`).send({ data: { companyName: "Fieldcraft Pvt Ltd", vendorType: "Fieldwork agency", businessCategory: "Fieldwork", registeredAddress: "x", country: "IN", city: "Pune", contactName: "A", officialEmail: "a@b.example", mobile: "+91 98200 00001", servicesOffered: "CATI", geographicalCoverage: "IN", currency: "INR", pan: "ABCDE1234F" } });
    expect(r.status).toBe(201);
    const sub = await prisma.onboardingSubmission.findFirst({ where: { tenantId, source: "LINK" } });
    expect(sub?.duplicateOfCompanyId).toBeTruthy();
  });
  it("other tenants cannot open the record", async () => {
    expect((await other.get(`/onboarding/submissions/${subId}`)).status).toBe(404);
  });
});

describe("Notifications", () => {
  it("bell lists, counts and marks read", async () => {
    const n = await sup.get("/notifications");
    expect(n.body.unread).toBeGreaterThan(0);
    await sup.post(`/notifications/${n.body.items[0].id}/read`);
    expect((await sup.get("/notifications/unread-count")).body.unread).toBe(n.body.unread - 1);
    await sup.post("/notifications/read").send({ all: true });
    expect((await sup.get("/notifications/unread-count")).body.unread).toBe(0);
  });
  it("console announcement reaches client users", async () => {
    const r = await owner.post("/console/announcements").send({ title: "Maintenance window", body: "Sunday 02:00 UTC" });
    expect(r.body.recipients).toBeGreaterThan(3);
    expect((await ex2.get("/notifications")).body.items.some((x: { type: string }) => x.type === "announcement")).toBe(true);
  });
});
