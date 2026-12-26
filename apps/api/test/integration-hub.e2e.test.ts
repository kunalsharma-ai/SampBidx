import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type IncomingMessage, type Server } from "http";
import type { AddressInfo } from "net";
import { createHmac } from "crypto";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";
import { client as clientForm, vendor as vendorForm } from "./fr-samples";
import { IntegrationJobs } from "../src/integrations/integration-jobs.service";
import { RfqIntakeService } from "../src/integrations/rfq-intake.service";

/** The Integrations hub from end to end, against simulated SampForce and SampTrek servers that behave as their documents say. */
type A = ReturnType<typeof agent>;
type Sent = { method: string; path: string; body: Record<string, any>; key: string | undefined };
const prisma = new PrismaClient(), PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF"), DAY = 86400_000;
let app: INestApplication, owner: A, sup: A, admin: A, member: A, other: A, tenantId = "", slug = "", sfUrl = "", trekUrl = "", jobs: IntegrationJobs, intake: RfqIntakeService;
const servers: Server[] = [];
const sf = { rfqs: [] as object[], clients: [] as object[], sent: [] as Sent[], token: "sbxk_good", hasStatus: true, fileOk: true, down: false, slow: 0, lists: 0 };
const trek = { projects: new Map<string, string>(), sent: [] as Sent[], fail: 0, down: false };
const ok = <T = any>(r: { status: number; body: unknown }, status = 200) => { expect(r.status, JSON.stringify(r.body).slice(0, 700)).toBe(status); return r.body as T; };
const read = async (req: IncomingMessage) => { const parts: Buffer[] = []; for await (const p of req) parts.push(p as Buffer); const t = Buffer.concat(parts).toString(); return t ? JSON.parse(t) : {}; };
const listen = async (fn: Parameters<typeof createServer>[1]) => { const s = createServer(fn as never); servers.push(s); await new Promise<void>((r) => s.listen(0, "127.0.0.1", () => r())); return `http://127.0.0.1:${(s.address() as AddressInfo).port}`; };
const sync = (body = {}) => sup.post("/integrations/sampforce/sync").send(body);
const rfqOf = (externalId: string) => prisma.rfq.findFirstOrThrow({ where: { tenantId, externalId }, include: { bids: true } });
const later = (ms: number) => new Date(Date.now() + ms);
let secret = "";
const hook = (provider: string, event: string, data: object, o: { id?: string; secret?: string } = {}) => {
  const body = JSON.stringify({ event, data }), ts = Math.floor(Date.now() / 1000);
  return request(app.getHttpServer()).post(`/api/hooks/${provider}/${slug}`).set("Content-Type", "application/json").set("X-Samp-Timestamp", String(ts)).set("X-Samp-Event-Id", o.id ?? `e-${Math.random()}`)
    .set("X-Samp-Signature", `sha256=${createHmac("sha256", o.secret ?? secret).update(`${ts}.${body}`).digest("hex")}`).send(body);
};
const rfq = (id: string, over: object = {}) => ({
  id, title: `Study ${id}`, reference_number: `RFQ-${id}`, client: { id: "C1", name: "Example Foods" }, contact: { name: "Ada Example", email: "ada@example.com", phone: "+49 30 000" }, sales_rep: { name: "Sam Seller", email: "sam@example.com" },
  received_at: "2026-12-20T09:00:00Z", due_at: later(10 * DAY).toISOString(), description: "Usage and attitudes", countries: ["Germany"], sample_size: 500, status: "RECEIVED", cost_centre: "CC-17", ...over,
});

beforeAll(async () => {
  await resetDb();
  process.env.INTEGRATIONS_ALLOW_PRIVATE = "true"; process.env.INTEGRATIONS_ALLOW_HTTP = "true";
  sfUrl = await listen(async (req, res) => {
    const path = (req.url ?? "").split("?")[0], body = await read(req), p = path.replace("/api/v1/sampbidx/", "");
    const say = (s: number, b: object) => { res.statusCode = s; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(b)); };
    if (path.startsWith("/files/")) { if (!sf.fileOk) return say(403, {}); res.setHeader("Content-Type", "application/pdf"); return res.end(PDF); }
    if (sf.down) return say(503, { error: { code: "DOWN", message: "Maintenance" } });
    if (req.headers.authorization !== `Bearer ${sf.token}`) return say(401, { error: { code: "UNAUTHORIZED", message: "The key is not valid" } });
    if (p === "health") return say(200, { status: "ok", service: "SampForce", organisation: { id: "o1", name: "Demo CRM" }, sandbox: true });
    if (req.method === "GET") { sf.lists++; if (sf.slow) await new Promise((r) => setTimeout(r, sf.slow)); return say(200, { data: p === "rfqs" ? sf.rfqs : p === "clients" ? sf.clients : [], next_cursor: null, has_more: false }); }
    if (/^rfqs\/.+\/status$/.test(p) && !sf.hasStatus) return say(404, { error: { code: "NOT_FOUND", message: "No such address" } });
    sf.sent.push({ method: req.method ?? "", path: p, body, key: req.headers["idempotency-key"] as string }); say(200, { id: `sf-${sf.sent.length}`, result: "created" });
  });
  trekUrl = await listen(async (req, res) => {
    const path = (req.url ?? "").split("?")[0], body = await read(req), key = req.headers["idempotency-key"] as string, say = (s: number, b: object) => { res.statusCode = s; res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify(b)); };
    if (trek.down) return say(503, { message: "Down" });
    if (req.method === "GET") return say(200, path.endsWith("health") ? { status: "ok" } : { data: [], next_cursor: null });
    trek.sent.push({ method: "POST", path, body, key });
    if (trek.fail) { trek.fail--; return say(500, { message: "Try later" }); }
    if (!trek.projects.has(key)) trek.projects.set(key, `TREK-${trek.projects.size + 1}`);
    say(201, { project_id: trek.projects.get(key), project_code: `P-${trek.projects.size}`, project_url: `https://samptrek.example/projects/${trek.projects.get(key)}` });
  });
  const r = await makeApp(); app = r.app; jobs = app.get(IntegrationJobs); intake = app.get(RfqIntakeService);
  owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const mk = async (s: string) => { const c = (await owner.post("/console/clients").send({ name: s, slug: s, planId: plan.id, admin: { name: "Rita Admin", email: `rita@${s}.example` } })).body; return { id: c.client.id as string, a: await signIn(app, c.admin.username, null) }; };
  const one = await mk("hub-one"); tenantId = one.id; slug = "hub-one"; sup = one.a; other = (await mk("hub-two")).a;
  const t = (await sup.post("/org/teams").send({ name: "Ops" })).body;
  const user = async (name: string, role: string) => signIn(app, (await sup.post("/org/users").send({ name, email: `${name.toLowerCase()}@hub.example`, workspaceId: t.id, role })).body.username, null);
  admin = await user("Alma", "ADMIN"); member = await user("Eddie", "MEMBER");
}, 60_000);
afterAll(async () => { await intake.idle(); await app.close(); servers.forEach((s) => s.close()); await prisma.$disconnect(); });

const overview = async (a = sup) => ok(await a.get("/integration-hub/overview")), card = async (key: string) => (await overview()).cards.find((c: { key: string }) => c.key === key);

describe("Connecting", () => {
  it("never says connected before a real answer", async () => {
    expect((await overview()).totals).toMatchObject({ connected: 0, errors: 0 });
    expect(await card("sampforce")).toMatchObject({ name: "SampForce", state: "NOT_CONNECTED", configured: false });
    ok(await sup.put("/integrations/sampforce").send({ baseUrl: sfUrl, authType: "BEARER", credentials: { token: "sbxk_wrong" } }));
    expect((await card("sampforce")).state).toBe("READY_TO_TEST");
    await sup.post("/integrations/sampforce/test"); expect(["EXPIRED", "ERROR"]).toContain((await card("sampforce")).state);
    ok(await sup.put("/integrations/sampforce").send({ baseUrl: sfUrl, authType: "BEARER", credentials: { token: "sbxk_good" } }));
    expect((await card("sampforce")).state).toBe("READY_TO_TEST");
    ok(await sup.post("/integrations/sampforce/test"), 201);
    expect(await card("sampforce")).toMatchObject({ state: "CONNECTED", organisation: "Demo CRM", sandbox: true });
    expect(JSON.stringify(await overview())).not.toContain("sbxk_");
    secret = (await sup.post("/integrations/sampforce/webhook-secret")).body.secret;
  });
  it("only a Super Admin configures, others see what they may see", async () => {
    expect((await overview(member)).canConfigure).toBe(false);
    for (const p of ["mapping/rfq", "keys"]) expect((await admin.get(`/integration-hub/${p}`)).status).toBe(403);
    expect((await owner.get("/integration-hub/overview")).status).toBe(403);
    expect((await overview(member)).cards.find((c: { key: string }) => c.key === "api")).toBeUndefined();
  });
});

describe("Workflow A: SampForce request to bid", () => {
  it("creates one bid with everything the request said, even when it arrives twice at once", async () => {
    const item = rfq("R1", { attachments: [{ name: "brief.pdf", url: `${sfUrl}/files/brief.pdf`, content_type: "application/pdf", size_bytes: PDF.length }], communication_history: [{ at: "2026-12-20T10:00:00Z", from: "Ada Example", channel: "email", text: "Please quote" }] });
    sf.rfqs = [item]; sf.clients = [{ id: "C1", name: "Example Foods", country: "Germany", tier_note: "Key account" }];
    const all = await Promise.all([hook("sampforce", "rfq.created", item), hook("sampforce", "rfq.created", item), sync()]); for (const r of all) expect([200, 201, 202, 409], JSON.stringify(r.body)).toContain(r.status);
    await intake.idle();
    expect(await prisma.rfq.count({ where: { tenantId, externalId: "R1" } })).toBe(1); expect(await prisma.company.count({ where: { tenantId, name: "Example Foods" } })).toBe(1);
    const r = await rfqOf("R1"); expect(r).toMatchObject({ title: "Study R1", source: "SAMPFORCE", contactEmail: "ada@example.com", countries: ["DE"] }); expect(r.ref).toMatch(/^BID-/); expect(r.clientId).toBeTruthy();
    const s = ok(await sup.get(`/integration-hub/bid-source/${r.id}`));
    expect(s.request).toMatchObject({ source: "SampForce", externalId: "R1", externalRef: "RFQ-R1", salesRep: "Sam Seller", messages: [{ from: "Ada Example", text: "Please quote" }], files: [{ name: "brief.pdf", state: "SAVED" }] });
    expect(s.request.extra).toContainEqual({ label: "Cost centre", value: "CC-17" }); expect(JSON.stringify(s)).not.toContain("/files/brief.pdf");
    expect(await prisma.attachment.count({ where: { tenantId, name: "brief.pdf" } })).toBe(1);
    expect((await member.get(`/integration-hub/bid-source/${r.id}`)).status).toBe(404); expect((await other.get(`/integration-hub/bid-source/${r.id}`)).status).toBe(404);
  });
  it("follows a change there, keeps what a person wrote and never moves the status", async () => {
    const before = await rfqOf("R1"); await prisma.rfq.update({ where: { id: before.id }, data: { contactName: "Written here" } });
    ok(await hook("sampforce", "rfq.updated", rfq("R1", { title: "Study R1 b", contact: { name: "Someone Else", email: "ada@example.com" }, status: "CLOSED" })));
    expect(await rfqOf("R1")).toMatchObject({ title: "Study R1 b", contactName: "Written here", stage: before.stage, status: before.status });
  });
  it("waits for a person when automatic intake is off; chosen requests become bids once", async () => {
    ok(await sup.put("/integrations/sampforce").send({ baseUrl: sfUrl, authType: "BEARER", options: { autoRfqs: false } }));
    for (const id of ["R2", "R3", "R4"]) ok(await hook("sampforce", "rfq.created", rfq(id)));
    expect(await prisma.rfq.count({ where: { tenantId, externalId: { in: ["R2", "R3", "R4"] } } })).toBe(0);
    const l = ok(await sup.get("/integration-hub/requests?state=WAITING")); expect(l.total).toBe(3); const id = (e: string) => l.items.find((x: { externalId: string }) => x.externalId === e).id;
    expect((await member.post("/integration-hub/requests/transfer").send({ ids: [id("R2")] })).status).toBe(403);
    expect((await other.post("/integration-hub/requests/transfer").send({ ids: [id("R2")] })).status).toBe(404);
    ok(await sup.post(`/integration-hub/requests/${id("R4")}/skip`));
    const both = await Promise.all([1, 2].map(() => sup.post("/integration-hub/requests/transfer").send({ ids: [id("R2"), id("R3")] }))); expect(both.reduce((n, r) => n + ok(r).created, 0)).toBe(2);
    expect(await prisma.rfq.count({ where: { tenantId, externalId: { in: ["R2", "R3"] } } })).toBe(2);
    ok(await hook("sampforce", "rfq.updated", rfq("R4", { title: "Changed" }))); expect(ok(await sup.get("/integration-hub/requests?state=SKIPPED")).total).toBe(1);
    ok(await sup.post(`/integration-hub/requests/${id("R4")}/restore`)); expect(ok(await sup.get("/integration-hub/requests?state=WAITING")).items[0].title).toBe("Changed");
    ok(await sup.put("/integrations/sampforce").send({ baseUrl: sfUrl, authType: "BEARER", options: { autoRfqs: true } }));
  });
  it("keeps an unusable request with the reason", async () => {
    await hook("sampforce", "rfq.created", rfq("R5", { title: "" }));
    const f = ok(await sup.get("/integration-hub/requests?state=FAILED")); expect(f.items).toHaveLength(1); expect(f.items[0].error).toContain("Project name is missing");
    expect((await card("sampforce")).state).toBe("ATTENTION");
    ok(await hook("sampforce", "rfq.updated", rfq("R5"))); expect(await prisma.rfq.count({ where: { tenantId, externalId: "R5" } })).toBe(1);
  });
  it("tries a document again", async () => {
    sf.fileOk = false; ok(await hook("sampforce", "rfq.created", rfq("R6", { attachments: [{ name: "late.pdf", url: `${sfUrl}/files/late.pdf` }] }))); await intake.idle();
    expect(await prisma.attachment.count({ where: { tenantId, name: "late.pdf" } })).toBe(0); sf.fileOk = true;
    await prisma.incomingRfq.updateMany({ where: { externalId: "R6" }, data: { filesNextAt: new Date() } }); await jobs.tick(); await intake.idle();
    expect(await prisma.attachment.count({ where: { tenantId, name: "late.pdf" } })).toBe(1);
  });
  it("tells SampForce the status, without a price, and once per change", async () => {
    await jobs.tick(); const first = sf.sent.filter((x) => x.path === "rfqs/R1/status"); expect(first).toHaveLength(1); expect(first[0].body).toMatchObject({ status: "RFQ_RECEIVED" }); expect(JSON.stringify(sf.sent)).not.toMatch(/total|price|value/i);
    const n = sf.sent.length; await jobs.tick(); expect(sf.sent.length).toBe(n);
    await prisma.rfq.update({ where: { id: (await rfqOf("R1")).id }, data: { stage: "SUBMITTED" } }); await jobs.tick(); expect(sf.sent.at(-1)).toMatchObject({ path: "rfqs/R1/status", body: { status: "BID_SUBMITTED" } });
  });
  it("runs one synchronization at a time", async () => {
    sf.slow = 300; const r = await Promise.all([sync(), sync()]); sf.slow = 0; expect(r.map((x) => x.status).sort()).toEqual([201, 409]);
  });
});

describe("Field mapping", () => {
  it("moves a field, keeps an own label, converts values and previews without storing", async () => {
    const m = ok(await sup.get("/integration-hub/mapping/rfq")); expect(m.paths.map((p: { path: string }) => p.path)).toContain("cost_centre");
    const body = { map: { cost_centre: "_extra:Kostenstelle", description: "instructions" }, rules: { priority: { default: "HIGH" } } }, before = await prisma.rfq.count();
    const p = ok(await sup.post("/integration-hub/mapping/rfq/preview").send(body)); expect(p.extra).toContainEqual(expect.objectContaining({ label: "Kostenstelle", value: "CC-17" })); expect(await prisma.rfq.count()).toBe(before);
    ok(await sup.put("/integration-hub/mapping/rfq").send(body)); ok(await hook("sampforce", "rfq.created", rfq("R7")));
    expect(await rfqOf("R7")).toMatchObject({ instructions: "Usage and attitudes" });
    expect((await sup.put("/integration-hub/mapping/rfq").send({ map: { a: "title", b: "title" }, rules: {} })).status).toBe(400); expect((await sup.put("/integration-hub/mapping/rfq").send({ map: { a: "nope" }, rules: {} })).status).toBe(400);
    ok(await sup.put("/integration-hub/mapping/rfq").send({ map: {}, rules: {} }));
    expect(ok(await sup.get("/integration-hub/mapping/client")).targets.length).toBeGreaterThan(5);
  });
  it("ignores an event that is switched off", async () => {
    ok(await sup.put("/integration-hub/connection/sampforce/events").send({ off: ["rfq.created"] })); await hook("sampforce", "rfq.created", rfq("R8")); expect(await prisma.incomingRfq.count({ where: { externalId: "R8" } })).toBe(0);
    ok(await sup.put("/integration-hub/connection/sampforce/events").send({ off: [] }));
  });
});

describe("Workflow B: won bid to SampTrek", () => {
  const won = async (externalId: string, approved = true) => { const r = await rfqOf(externalId), u = await prisma.user.findFirstOrThrow({ where: { tenantId, role: "SUPER_ADMIN" } }), w = await prisma.workspace.findFirstOrThrow({ where: { tenantId, parentId: { not: null } } }).catch(() => prisma.workspace.findFirstOrThrow({ where: { tenantId } }));
    const b = r.bids[0] ?? (await prisma.bid.create({ data: { tenantId, rfqId: r.id, ref: `${r.ref}-Q`, clientId: r.clientId as string, title: r.title, category: "quantitative", currency: "EUR", ownerId: u.id, workspaceId: w.id, status: "negotiation" } }));
    await prisma.bid.update({ where: { id: b.id }, data: { status: "negotiation", approvedAt: approved ? new Date() : null } });
    ok(await sup.post(`/bids/${b.id}/status`).send({ to: "won", awardedValue: "9000" }), 201); return b; };
  const row = (id: string) => prisma.projectTracking.findFirstOrThrow({ where: { tenantId, bidId: id } });
  it("sends an approved won bid once, linked to the SampForce request", async () => {
    ok(await sup.put("/integrations/samptrek").send({ baseUrl: trekUrl, authType: "BEARER", credentials: { token: "t" } })); ok(await sup.post("/integrations/samptrek/test"), 201);
    const b = await won("R1"); expect(await row(b.id)).toMatchObject({ pushStatus: "PUSHED", externalId: "TREK-1" });
    expect(trek.sent[0]).toMatchObject({ body: { sampbidx_bid_id: b.id, rfq_external_id: "R1" }, key: `sbx-project-${b.id}` });
    expect((await sup.post(`/integrations/samptrek/push/${b.id}`).send({})).status).toBe(409); await jobs.tick(); expect(trek.sent).toHaveLength(1);
    const h = ok(await sup.get("/integration-hub/handover")); expect(h.items[0]).toMatchObject({ state: "TRANSFERRED", projectId: expect.any(String), requestId: "RFQ-R1", approved: true, url: expect.stringContaining("samptrek.example") });
    expect(ok(await sup.get(`/integration-hub/bid-source/${(await rfqOf("R1")).id}`)).project).toMatchObject({ externalId: "TREK-1" });
  });
  it("does not send a bid nobody approved until a person decides", async () => {
    const n = trek.sent.length, b = await won("R2", false); await jobs.tick(); expect(trek.sent.length).toBe(n); expect(await row(b.id)).toMatchObject({ pushStatus: "PENDING_PUSH", releasedAt: null });
    ok(await sup.post(`/integrations/samptrek/push/${b.id}`).send({}), 201); expect((await row(b.id)).releasedById).toBeTruthy();
  });
  it("repeats a failed transfer with the same key and gets the same project", async () => {
    trek.fail = 1; const n = trek.sent.length, b = await won("R3"); expect(await row(b.id)).toMatchObject({ pushStatus: "PUSH_FAILED", externalId: null });
    await jobs.tick(); expect(trek.sent.length).toBe(n + 1); await prisma.projectTracking.updateMany({ where: { bidId: b.id }, data: { pushNextAt: new Date() } }); await jobs.tick();
    expect(trek.sent.slice(n).map((x) => x.key)).toEqual([`sbx-project-${b.id}`, `sbx-project-${b.id}`]); expect((await row(b.id)).pushStatus).toBe("PUSHED");
  });
  it("waits for a release when the organisation asks for one", async () => {
    ok(await sup.put("/integrations/samptrek").send({ baseUrl: trekUrl, authType: "BEARER", options: { needsRelease: true } })); const n = trek.sent.length, b = await won("R5"); await jobs.tick(); expect(trek.sent.length).toBe(n);
    ok(await sup.post(`/integrations/samptrek/push/${b.id}`).send({}), 201); expect(trek.sent.length).toBe(n + 1);
  });
});

describe("Workflows C and D: the two onboarding forms", () => {
  const post = (url: string, payload: object, o: { origin?: string; files?: [string, string, Buffer][]; header?: boolean } = {}) => {
    let r = request(app.getHttpServer()).post(new URL(url).pathname).set("Origin", o.origin ?? "https://forms.example"); if (o.header !== false) r = r.set("X-FR-Portal", "1");
    r = r.field("payload", JSON.stringify(payload), { contentType: "application/json" } as never); for (const [f, n, d] of o.files ?? []) r = r.attach(f, d, n); return r;
  };
  const connect = async (side: string) => { const c = ok(await sup.post(`/onboarding/${side}/connections`).send({ name: side, provider: "FR_PORTAL" }), 201); return ok(await sup.post(`/onboarding/${side}/connections/${c.id}/browser`).send({ enabled: true, origins: ["https://forms.example"] })); };
  let c: { id: string; browserUrl: string }, v: { id: string; browserUrl: string };
  beforeAll(async () => { for (const feature of ["client_onboarding", "vendor_onboarding"]) await owner.put(`/console/permissions/${tenantId}`).send({ feature, allowed: true }); c = await connect("clients"); v = await connect("vendors"); });
  it("have an address each and refuse strangers and mix-ups", async () => {
    expect(c.browserUrl).toContain("/client-form/"); expect(v.browserUrl).toContain("/vendor-form/");
    expect((await post(c.browserUrl, clientForm(), { origin: "https://evil.example" })).status).toBe(403); expect((await post(c.browserUrl, clientForm(), { header: false })).status).toBe(415);
    expect((await post(c.browserUrl, vendorForm())).status).toBe(422); expect((await post(c.browserUrl.replace("client-form", "vendor-form"), vendorForm())).status).toBe(404);
    const o = await request(app.getHttpServer()).options(new URL(c.browserUrl).pathname).set("Origin", "https://forms.example"); expect([o.status, o.headers["access-control-allow-origin"]]).toEqual([204, "https://forms.example"]);
    expect(await prisma.onboardingSubmission.count({ where: { tenantId } })).toBe(0);
  });
  it("client: submitted, reviewed, approved, in the client list, nothing lost and not twice", async () => {
    const r = await post(c.browserUrl, clientForm(), { files: [["agreement_MR", "msa.pdf", PDF], ["doc_gst", "gst.pdf", PDF]] }); ok(r); expect(r.body).toMatchObject({ ok: true, reference: expect.stringMatching(/^ONB-/) }); expect(r.headers["access-control-allow-origin"]).toBe("https://forms.example");
    ok(await post(c.browserUrl, clientForm(), { files: [["agreement_MR", "msa.pdf", PDF], ["doc_gst", "gst.pdf", PDF]] }));
    const all = await prisma.onboardingSubmission.findMany({ where: { tenantId, kind: "CLIENT" } }); expect(all).toHaveLength(1); const s = ok(await sup.get(`/onboarding/clients/submissions/${all[0].id}`));
    expect(s.profile).toMatchObject({ companyName: "Example Foods GmbH", contactName: "Ada Example" }); expect(s.documents.map((d: { category: string }) => d.category).sort()).toEqual(["AGREEMENT", "TAX"]); expect(JSON.stringify(s.extra)).toContain("Ref Ltd");
    expect((await sup.post(`/onboarding/clients/submissions/${s.id}/add`).send({})).status).toBe(400);
    for (const status of ["UNDER_REVIEW", "WAITING_INFO", "DUPLICATE", "APPROVED"]) { const x = await sup.patch(`/onboarding/clients/submissions/${s.id}`).send({ status }); if (status !== "WAITING_INFO" || x.status !== 400) ok(x); }
    const a = ok(await sup.post(`/onboarding/clients/submissions/${s.id}/add`).send({})); expect((await prisma.company.findUniqueOrThrow({ where: { id: a.companyId } })).sources).toContain("FORM");
    expect((await post(c.browserUrl, { ...clientForm(), company: { ...clientForm().company, legalName: "Someone Else" } })).status).toBe(409);
  });
  it("vendor: submitted, verified, approved, usable as a vendor", async () => {
    const f = vendorForm(); ok(await post(v.browserUrl, { ...f, company: { ...f.company, legalName: "Example Panels Ltd", tradeName: "", website: "panels.example" }, tax: { ...f.tax, taxId: "GB111" } })); const s = await prisma.onboardingSubmission.findFirstOrThrow({ where: { tenantId, kind: "VENDOR" } }); expect(JSON.stringify(s)).not.toContain("00112233");
    ok(await sup.patch(`/onboarding/vendors/submissions/${s.id}`).send({ status: "UNDER_REVIEW" })); ok(await sup.patch(`/onboarding/vendors/submissions/${s.id}`).send({ status: "APPROVED" })); const a = ok(await sup.post(`/onboarding/vendors/submissions/${s.id}/add`).send({}));
    expect(await prisma.company.findUniqueOrThrow({ where: { id: a.companyId } })).toMatchObject({ type: "VENDOR", sources: ["FORM"] });
    expect(JSON.stringify(ok(await sup.get("/companies?type=VENDOR&pageSize=50")))).toContain(a.name);
    expect((await overview()).cards.filter((x: { kind: string }) => x.kind === "form")).toMatchObject([{ key: "client_form", state: "CONNECTED", received: 1, synced: 1 }, { key: "vendor_form", state: "CONNECTED", received: 1, synced: 1 }]);
  });
  it("shows a preview with the organisation's own rules", async () => {
    const p = ok(await sup.post(`/onboarding/clients/connections/${c.id}/preview`).send({ fieldMap: { "commercial.notes": "_extra:Buying notes" }, fieldRules: {} })); expect(JSON.stringify(p.extra)).toContain("Buying notes");
  });
});

describe("Other applications with a key", () => {
  const call = (key: string) => ({ post: (p: string, b: object) => request(app.getHttpServer()).post(`/api/v1/in/${p}`).set("Authorization", `Bearer ${key}`).send(b), get: (p: string) => request(app.getHttpServer()).get(`/api/v1/in/${p}`).set("Authorization", `Bearer ${key}`) });
  it("send clients and requests that wait for a person", async () => {
    const k = ok(await sup.post("/integration-hub/keys").send({ name: "Website", scopes: ["clients", "rfqs"] }), 201), a = call(k.key); expect(JSON.stringify(ok(await sup.get("/integration-hub/keys")))).not.toContain(k.key); expect(JSON.stringify(await prisma.integrationApiKey.findMany())).not.toContain(k.key);
    expect((await call("sbx_in_wrongwrongwrongwrongwrong").get("health")).status).toBe(401); expect(ok(await a.get("health"))).toMatchObject({ status: "ok", key: { scopes: ["clients", "rfqs"] } }); expect((await a.post("vendors", { id: "1" })).status).toBe(403);
    expect((await a.post("clients", { company: { name: "No id" } })).status).toBe(422);
    const body = { id: "77", company: { name: "Api Client Ltd", website: "api-client.example" }, contacts: { primary: { name: "Ann", email: "ann@api-client.example" } }, extra: { colour: "Blue" } };
    expect(ok(await a.post("clients", body), 201)).toMatchObject({ result: "created", reference: expect.stringMatching(/^ONB/) }); expect(ok(await a.post("clients", body)).result).toBe("unchanged"); expect(await prisma.onboardingSubmission.count({ where: { tenantId, source: "API" } })).toBe(1);
    const q = ok(await a.post("rfqs", rfq("X1")), 202); expect(q).toMatchObject({ id: "X1", state: "waiting", bid_ref: null }); const w = ok(await sup.get("/integration-hub/requests?state=WAITING&q=X1")).items[0]; ok(await sup.post("/integration-hub/requests/transfer").send({ ids: [w.id] }));
    expect(ok(await a.get("rfqs/X1"))).toMatchObject({ state: "accepted", status: "RFQ_RECEIVED", bid_ref: expect.stringMatching(/^BID/) }); expect((await a.get("rfqs/R1")).status).toBe(404);
    // Another application may use the same number for a request of its own
    const k2 = ok(await sup.post("/integration-hub/keys").send({ name: "Second", scopes: ["rfqs"] }), 201); ok(await call(k2.key).post("rfqs", rfq("X1", { title: "Another study" })), 202); const w2 = ok(await sup.get("/integration-hub/requests?state=WAITING&q=X1")).items[0];
    expect(ok(await sup.post("/integration-hub/requests/transfer").send({ ids: [w2.id] }))).toMatchObject({ created: 1, failed: [] });
    ok(await sup.patch(`/integration-hub/keys/${k.id}`).send({ enabled: false })); expect((await a.get("health")).status).toBe(401); ok(await sup.patch(`/integration-hub/keys/${k.id}`).send({ enabled: true })); ok(await a.get("health")); ok(await sup.delete(`/integration-hub/keys/${k.id}`)); expect((await a.get("health")).status).toBe(401);
    expect(await prisma.onboardingSubmission.count({ where: { tenantId, source: "API" } })).toBe(1);
  });
});

describe("Logs, failures and ownership", () => {
  it("one list with filters, details without secrets, and a download", async () => {
    const l = ok(await sup.get("/integration-hub/logs")); expect(new Set(l.items.map((x: { app: string }) => x.app)).size).toBeGreaterThan(1);
    const v = ok(await sup.get("/integration-hub/logs?app=vendor_form&status=success")); expect(v.items.every((x: { app: string; status: string }) => x.app === "vendor_form" && x.status === "SUCCESS")).toBe(true);
    for (const x of l.items.slice(0, 8)) expect(JSON.stringify(ok(await sup.get(`/integration-hub/logs/${x.id}`)))).not.toContain("sbxk_");
    const csv = await sup.get("/integration-hub/logs/export?format=csv&app=sampforce"); expect(csv.status).toBe(200); expect(csv.text).toContain("SampForce"); expect(csv.text).not.toContain("SampTrek");
    expect((await other.get(`/integration-hub/logs/${l.items[0].id}`)).status).toBe(404); expect(ok(await other.get("/integration-hub/logs")).total).toBe(0);
    expect(ok(await sup.get("/integration-hub/ownership")).length).toBeGreaterThan(6);
  });
  it("a connection that stops working says so, and says when it works again", async () => {
    const old = () => prisma.integrationConnection.updateMany({ where: { provider: "sampforce", tenantId }, data: { lastTestedAt: new Date(Date.now() - 3600_000) } });
    sf.down = true; await old(); await jobs.tick(); expect((await card("sampforce")).state).toBe("ERROR"); sf.down = false; sf.token = "sbxk_new"; await old(); await jobs.tick(); expect((await card("sampforce")).state).toBe("EXPIRED");
    sf.token = "sbxk_good"; await old(); await jobs.tick(); expect(["CONNECTED", "SYNCED"]).toContain((await card("sampforce")).state);
  });
  it("a bid deleted for good takes its request along and does not come back", async () => {
    const item = rfq("GONE", { title: "To be deleted", attachments: [{ name: "gone.pdf", url: `${sfUrl}/files/gone.pdf`, content_type: "application/pdf" }] });
    ok(await hook("sampforce", "rfq.created", item)); await intake.idle(); const r = await rfqOf("GONE"); expect(r.attachmentIds).toHaveLength(1);
    await prisma.rfq.update({ where: { id: r.id }, data: { attachmentIds: [] } });
    ok(await sup.post("/records/archive").send({ kind: "bid", ids: [r.id], reason: "Test" }));
    const p = ok(await sup.post("/records/preview").send({ kind: "bid", ids: [r.id], action: "delete" }));
    ok(await sup.post("/records/delete").send({ kind: "bid", ids: [r.id], confirm: p.phrase, reason: "Test", password: "N3w!Secure-Pass" }));
    expect(await prisma.incomingRfq.count({ where: { tenantId, externalId: "GONE" } })).toBe(0); expect(await prisma.attachment.count({ where: { tenantId, name: "gone.pdf" } })).toBe(0);
    await hook("sampforce", "rfq.updated", item); await intake.idle();
    expect(await prisma.incomingRfq.count({ where: { tenantId, externalId: "GONE" } })).toBe(0); expect(await prisma.rfq.count({ where: { tenantId, externalId: "GONE" } })).toBe(0);
  });
  it("disconnecting keeps every record", async () => {
    const n = [await prisma.rfq.count(), await prisma.company.count(), await prisma.incomingRfq.count()]; ok(await sup.post("/integrations/sampforce/disconnect"), 201); expect((await card("sampforce")).state).toBe("DISCONNECTED");
    expect([await prisma.rfq.count(), await prisma.company.count(), await prisma.incomingRfq.count()]).toEqual(n); expect((await sync()).status).toBe(400);
  });
});
