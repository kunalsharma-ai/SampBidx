import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHmac } from "crypto";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import type { BiTable } from "@sampbidx/core";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";
import { SendersService } from "../src/performance/senders.service";
import { RfqIntakeService } from "../src/integrations/rfq-intake.service";

/** What Relationship Owners send from SampForce, against signed messages as its specification describes them. All names are invented. */
type A = ReturnType<typeof agent>; const prisma = new PrismaClient(); let app: INestApplication, sup: A, admin: A, mia: A, moe: A, other: A, tenantId = "", secret = ""; const own: Record<string, string> = {}, user: Record<string, string> = {};
const ok = async (r: PromiseLike<{ status: number; body: any }>, s = 200) => { const x = await r; expect(x.status, JSON.stringify(x.body).slice(0, 500)).toBe(s); return x.body; }; // eslint-disable-line @typescript-eslint/no-explicit-any
const hook = (event: string, data: object) => { const body = JSON.stringify({ event, data }), ts = Math.floor(Date.now() / 1000); return request(app.getHttpServer()).post("/api/hooks/sampforce/sf-one").set("Content-Type", "application/json").set("X-Samp-Timestamp", String(ts)).set("X-Samp-Event-Id", `e-${Math.random()}`).set("X-Samp-Signature", `sha256=${createHmac("sha256", secret).update(`${ts}.${body}`).digest("hex")}`).send(body); };
const ANN = { id: "u-1", name: "Ann Seller", email: "ann@crm.example" }, BEN = { id: "u-2", name: "Ben Seller", email: "ben@crm.example" };
const day = (n: number) => new Date(Date.now() - n * 86400_000).toISOString(); const rfq = (id: string, sales_rep: object | null, x: object = {}) => ({ id, title: `Study ${id}`, reference_number: `RFQ-${id}`, client: { id: `C-${id}`, name: `Client ${id}` }, ...(sales_rep ? { sales_rep } : {}), received_at: day(3), sent_at: day(2), countries: ["DE"], ...x });
const bidOf = (externalId: string) => prisma.rfq.findFirstOrThrow({ where: { tenantId, externalId }, include: { client: true } }); const accounts = async (a = sup) => ok(a.get("/performance/sampforce/accounts")); const account = async (name: string) => (await accounts()).items.find((x: { name: string }) => x.name === name); const page = (a: A, path = "", q = "period=all") => ok(a.get(`/performance/sampforce${path}?${q}`));

beforeAll(async () => {
  await resetDb(); process.env.INTEGRATIONS_ALLOW_PRIVATE = "true"; process.env.INTEGRATIONS_ALLOW_HTTP = "true"; const r = await makeApp(); app = r.app; const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9"); const features = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key); const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features })).body;
  const mk = async (slug: string) => (await owner.post("/console/clients").send({ name: slug, slug, planId: plan.id, admin: { name: "Rita Admin", email: `rita@${slug}.example` } })).body; const one = await mk("sf-one"), two = await mk("sf-two"); tenantId = one.client.id; sup = await signIn(app, one.admin.username, null); other = await signIn(app, two.admin.username, null);
  const team = (await sup.post("/org/teams").send({ name: "Ops" })).body.id; const person = async (name: string, email: string, role: string) => { const x = (await sup.post("/org/users").send({ name, email, workspaceId: team, role })).body; const a = await signIn(app, x.username, null); user[name] = (await prisma.user.findFirstOrThrow({ where: { tenantId, name } })).id; return a; };
  admin = await person("Ada", "ada@sf.example", "ADMIN"); mia = await person("Mia", "mia@sf.example", "MEMBER"); moe = await person("Moe", "moe@sf.example", "MEMBER");
  await ok(sup.put("/integrations/sampforce").send({ baseUrl: "http://127.0.0.1:9", authType: "BEARER", credentials: { token: "sbxk_x" } })); secret = (await ok(sup.post("/integrations/sampforce/webhook-secret"), 201)).secret;
  own.Mia = (await ok(sup.post("/performance/owners").send({ name: "Mia Member", userId: user.Mia, email: "ann@crm.example" }), 201)).id; own.Moe = (await ok(sup.post("/performance/owners").send({ name: "Moe Member", userId: user.Moe }), 201)).id;
}, 120_000);
afterAll(async () => { await app?.get(RfqIntakeService).idle(); await app?.close(); await prisma.$disconnect(); });

describe("SampForce accounts", () => {
  it("never guesses: an unknown sender waits, even when the client has an owner", async () => {
    await prisma.company.create({ data: { tenantId, name: "Client R1", type: "CLIENT", code: "C-1", relationshipOwnerId: own.Moe } });
    await ok(hook("rfq.created", rfq("R1", ANN))); await ok(hook("rfq.created", rfq("R2", { name: "Mia Member" }))); expect((await bidOf("R1")).relationshipOwnerId).toBeNull(); expect((await bidOf("R2")).relationshipOwnerId).toBeNull();
    const a = await account("Ann Seller"); expect(a).toMatchObject({ number: "u-1", email: "ann@crm.example", owner: null, requests: 1, waiting: 1, suggestion: { id: own.Mia } });
    // The same name as in the directory is no reason to propose anybody
    expect((await account("Mia Member")).suggestion).toBeNull(); expect((await page(sup)).unknown).toBe(2); expect((await page(sup)).people).toEqual([]);
    const news = await prisma.notification.findMany({ where: { tenantId } }); expect(JSON.stringify(news)).toContain("Ann Seller sent something from SampForce");
  });
  it("without any sender the client's owner gets the bid, as before", async () => {
    await prisma.company.create({ data: { tenantId, name: "Client R3", type: "CLIENT", code: "C-3", relationshipOwnerId: own.Moe } }); await ok(hook("rfq.created", rfq("R3", null))); expect((await bidOf("R3")).relationshipOwnerId).toBe(own.Moe);
  });
  it("links once, shows what waits and gives only what is chosen", async () => {
    const a = await account("Ann Seller"); expect(await ok(sup.put(`/performance/sampforce/accounts/${a.id}`).send({ ownerId: own.Mia }))).toMatchObject({ waiting: 1 });
    const w = await ok(sup.get(`/performance/sampforce/accounts/${a.id}/waiting`)); expect(w).toMatchObject({ owner: "Mia Member", items: [{ type: "DEAL", clientOwner: "Moe Member" }] }); expect((await bidOf("R1")).relationshipOwnerId).toBeNull();
    expect(await ok(sup.post(`/performance/sampforce/accounts/${a.id}/assign`).send({ ids: [w.items[0].id] }), 201)).toEqual({ done: 1 }); const b = await bidOf("R1"); expect(b.relationshipOwnerId).toBe(own.Mia); expect(b.client?.relationshipOwnerId).toBe(own.Moe);
    expect(await ok(sup.post(`/performance/sampforce/accounts/${a.id}/assign`).send({ ids: [w.items[0].id] }), 201)).toEqual({ done: 0 }); expect(await prisma.ownershipChange.count({ where: { entityId: b.id } })).toBe(1);
    expect(JSON.stringify((await prisma.auditLog.findMany({ where: { tenantId, action: { contains: "sampforce" } } })).map((x) => x.after))).toContain("Ann Seller");
  });
  it("credits a linked sender at once, with the client they bring", async () => {
    await ok(hook("rfq.created", rfq("R4", ANN, { sent_by: { id: "u-9", name: "Hal Helper" } }))); const b = await bidOf("R4"); expect(b.relationshipOwnerId).toBe(own.Mia); expect(b.client?.relationshipOwnerId).toBe(own.Mia);
    expect(await prisma.ownershipChange.findFirst({ where: { entityId: b.id } })).toMatchObject({ kind: "FIRST", shares: [{ ownerId: own.Mia, share: 100 }] }); expect((await page(mia, "/people/me")).items.find((x: { ref: string }) => x.ref === b.ref)).toMatchObject({ helper: "Hal Helper", href: `/rfqs/${b.id}` });
    expect(JSON.stringify(await prisma.notification.findMany({ where: { userId: user.Mia } }))).toContain("arrived from SampForce");
  });
  it("keeps the credit when SampForce names somebody else later, and asks a person", async () => {
    await ok(hook("rfq.updated", rfq("R4", BEN))); expect((await bidOf("R4")).relationshipOwnerId).toBe(own.Mia); const m = (await accounts()).moves; expect(m).toMatchObject([{ from: "Ann Seller", to: "Ben Seller", owner: "Mia Member" }]);
    await ok(sup.post(`/performance/sampforce/moves/${m[0].id}/keep`), 201); await ok(hook("rfq.updated", rfq("R4", BEN))); expect((await accounts()).moves).toEqual([]);
    await ok(hook("rfq.updated", rfq("R4", ANN))); await ok(hook("rfq.updated", rfq("R4", BEN))); expect((await accounts()).moves).toHaveLength(1); await ok(hook("rfq.updated", rfq("R4", ANN))); expect((await accounts()).moves).toEqual([]);
  });
  it("sets somebody aside, who then never holds up a bid", async () => {
    const b = await account("Ben Seller"); await ok(sup.put(`/performance/sampforce/accounts/${b.id}`).send({ ignored: true })); await prisma.company.create({ data: { tenantId, name: "Client R5", type: "CLIENT", code: "C-5", relationshipOwnerId: own.Moe } }); await ok(hook("rfq.created", rfq("R5", BEN))); expect((await bidOf("R5")).relationshipOwnerId).toBe(own.Moe);
    await ok(sup.put(`/performance/sampforce/accounts/${b.id}`).send({ ownerId: own.Mia, ignored: true }), 400); await ok(sup.put(`/performance/sampforce/accounts/${b.id}`).send({ ownerId: "00000000-0000-4000-8000-000000000000" }), 400);
  });
  it("knows a person again when SampForce starts to send a number", async () => {
    await ok(hook("rfq.created", rfq("R6", { name: "Cid Seller", email: "cid@crm.example" }))); const before = await account("Cid Seller"); await ok(sup.put(`/performance/sampforce/accounts/${before.id}`).send({ ownerId: own.Moe }));
    await ok(hook("rfq.created", rfq("R7", { id: "u-3", name: "Cid B. Seller", email: "cid@crm.example" }))); expect(await account("Cid B. Seller")).toMatchObject({ id: before.id, number: "u-3", requests: 2 }); expect((await bidOf("R7")).relationshipOwnerId).toBe(own.Moe);
    // Another number with the same address is another account
    await ok(hook("rfq.created", rfq("R8", { id: "u-4", name: "Cid Junior", email: "cid@crm.example" }))); expect((await account("Cid Junior")).owner).toBeNull(); expect((await bidOf("R8")).relationshipOwnerId).toBeNull();
  });
});

describe("what they send", () => {
  it("records clients, calls and notes once, corrects them and forgets deleted ones", async () => {
    await ok(hook("client.upserted", { id: "K1", name: "Fresh Foods", sales_rep: ANN })); await ok(hook("client.upserted", { id: "K1", name: "Fresh Foods", sales_rep: ANN, city: "Bonn" })); const c = await prisma.company.findFirstOrThrow({ where: { tenantId, externalId: "K1" } }); expect(c.relationshipOwnerId).toBe(own.Mia);
    await prisma.company.create({ data: { tenantId, name: "Old Friends", type: "CLIENT", code: "C-9" } }); await ok(hook("client.upserted", { id: "K2", name: "Old Friends", sales_rep: ANN })); expect((await prisma.company.findFirstOrThrow({ where: { tenantId, name: "Old Friends" } })).relationshipOwnerId).toBeNull();
    const call = { id: "a1", type: "call", title: "Budget call", text: "Wants two countries", sales_rep: ANN, rfq_id: "R4", client_id: "K1", at: day(1) }; await ok(hook("activity.upserted", call)); await ok(hook("activity.upserted", { ...call, type: "Meeting" })); await ok(hook("activity.upserted", { ...call, id: "a2", type: "note" })); await ok(hook("activity.upserted", { id: "a2", archived: true }));
    const l = await prisma.senderActivity.findMany({ where: { tenantId, kind: { notIn: ["REQUEST", "CLIENT"] } } }); expect(l).toHaveLength(1); expect(l[0]).toMatchObject({ kind: "MEETING", rfqId: (await bidOf("R4")).id, companyId: c.id }); expect((await hook("activity.upserted", { id: "a3", type: "note" })).status).toBe(400);
  });
  it("counts the way from the request to the money", async () => {
    const r = await bidOf("R4"), w = await prisma.workspace.findFirstOrThrow({ where: { tenantId, name: "Ops" } }); const b = await prisma.bid.create({ data: { tenantId, rfqId: r.id, ref: `${r.ref}-Q`, clientId: r.clientId as string, title: r.title, category: "quantitative", currency: "USD", ownerId: user.Ada, workspaceId: w.id, status: "negotiation", approvedAt: new Date(), submittedAt: new Date() } }); await prisma.rfq.update({ where: { id: r.id }, data: { workspaceId: w.id } });
    await ok(sup.post(`/bids/${b.id}/status`).send({ to: "won", awardedValue: "9000" }), 201); await ok(sup.post("/performance/revenue").send({ dealId: r.id, kind: "COLLECTED", day: new Date().toISOString().slice(0, 10), amount: "4000", currency: "USD" }), 201);
    const p = await page(sup), m = p.people.find((x: { id: string }) => x.id === own.Mia); expect(m).toMatchObject({ requests: 2, clients: 2, details: 1, bids: 2, submitted: 1, won: 1, conversion: 100, days: 2, awarded: 9000, collected: 4000 }); expect(p.total.requests).toBe(p.people.reduce((a: number, x: { requests: number }) => a + x.requests, 0));
    expect(p.months.at(-1).requests + p.months.at(-2).requests).toBe(p.total.requests); expect((await page(sup, "", "period=all&kind=MEETING")).items).toHaveLength(1);
    // The credit goes to somebody else: the work stays, the money does not
    await ok(sup.post("/performance/ownership").send({ type: "DEAL", ids: [r.id], shares: [{ ownerId: own.Moe, share: 100 }], way: "CORRECTION", reason: "Agreed" }), 201); const n = await page(sup, `/people/${own.Mia}`); expect(n.total).toMatchObject({ requests: 2, won: 1, collected: 0 }); expect(n.items.find((x: { title: string }) => x.title === "Study R4").elsewhere).toBe(true);
  });
  it("shows Members only themselves and Admins their teams", async () => {
    const m = await page(mia); expect(m.people.map((x: { id: string }) => x.id)).toEqual([own.Mia]); expect(m.own).toBe(true); await ok(mia.get(`/performance/sampforce/people/${own.Moe}`), 403); for (const p of ["accounts", `accounts/${(await account("Ann Seller")).id}/waiting`]) await ok(mia.get(`/performance/sampforce/${p}`), 403); await ok(mia.put(`/performance/sampforce/accounts/${(await account("Ben Seller")).id}`).send({ ownerId: own.Mia }), 403);
    // R4 belongs to somebody else now: Mia still sees that she sent it, without a way into the bid
    expect(m.items.find((x: { title: string }) => x.title === "Study R4").href).toBeNull(); expect((await page(moe, "/people/me")).own).toBe(true);
    const far = (await ok(sup.post("/org/teams").send({ name: "Far away" }), 201)).id; await prisma.rfq.update({ where: { id: (await bidOf("R1")).id }, data: { workspaceId: far } }); const a = await page(admin); expect(a.items.some((x: { title: string }) => x.title === "Study R1")).toBe(false); expect(a.items.filter((x: { kind: string }) => x.kind === "REQUEST").every((x: { href: string | null }) => x.href)).toBe(true); expect(a.total.requests).toBeLessThan((await page(sup)).total.requests);
    const o = await page(other); expect(o.items).toEqual([]); await ok(other.put(`/performance/sampforce/accounts/${(await account("Ben Seller")).id}`).send({ ownerId: null }), 404);
  });
  it("downloads exactly what the page shows", async () => {
    const r = await ok(sup.get("/performance/reports/sampforce?period=all")); const t = r.groups[0].blocks as BiTable[], p = await page(sup); expect(t[1].rows).toHaveLength(p.count); expect(t[0].rows.map((x) => x.cells[1]).sort()).toEqual(p.people.map((x: { requests: number }) => x.requests).sort());
    for (const f of ["xlsx", "csv", "pdf"]) expect((await sup.get(`/performance/reports/sampforce/export?period=all&format=${f}`)).status).toBe(200);
  });
  it("writes earlier requests down once and leaves their credit alone", async () => {
    const s = app.get(SendersService); await prisma.senderActivity.deleteMany({ where: { tenantId, kind: { in: ["REQUEST", "CLIENT"] } } }); const credits = await prisma.ownershipChange.count(); expect(await s.backfill(tenantId)).toBeGreaterThan(6); expect(await s.backfill(tenantId)).toBe(0); expect(await prisma.ownershipChange.count()).toBe(credits);
    expect((await account("Ann Seller")).requests).toBe(2);
  });
  it("goes away with a bid that is deleted for good", async () => {
    const r = await bidOf("R7"), of = { where: { tenantId, kind: "REQUEST", title: "Study R7" } }; expect(await prisma.senderActivity.count(of)).toBe(1); await ok(sup.post("/records/archive").send({ kind: "bid", ids: [r.id], reason: "Test" })); const p = await ok(sup.post("/records/preview").send({ kind: "bid", ids: [r.id], action: "delete" }));
    await ok(sup.post("/records/delete").send({ kind: "bid", ids: [r.id], confirm: p.phrase, reason: "Test", password: "N3w!Secure-Pass" })); expect(await prisma.senderActivity.count(of)).toBe(0); await hook("rfq.updated", rfq("R7", BEN)); expect(await prisma.senderActivity.count(of)).toBe(0);
  });
});
