import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** Drafts of new bids, the client's logo from the bid form, and no dates in the past. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication; let sup: A; let member: A; let clientId = "";
const ok = <T = Record<string, never>>(r: { status: number; body: unknown }, status = 200) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body as T; };
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString();
const bid = (x: object = {}) => ({ title: `Study ${Math.random()}`, clientId, category: "quantitative", currency: "USD", specs: [], ...x });

beforeAll(async () => {
  await resetDb();
  const r = await makeApp(); app = r.app;
  const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Drafts", slug: "drafts", planId: plan.id, admin: { name: "Rita Admin", email: "rita@d.example" } })).body;
  sup = await signIn(app, c.admin.username, null);
  await prisma.smtpConfig.create({ data: { tenantId: c.client.id, provider: "CUSTOM", host: "127.0.0.1", port: 1, encryption: "STARTTLS", authEnabled: false, fromName: "D", fromEmail: "bids@d.example", status: "CONNECTED", timeoutSec: 1 } });
  const t = (await sup.post("/org/teams").send({ name: "Ops" })).body;
  member = await signIn(app, (await sup.post("/org/users").send({ name: "Eddie Exec", email: "eddie@d.example", workspaceId: t.id, role: "MEMBER" })).body.username, null);
  clientId = ok<{ id: string }>(await sup.post("/bid-form/clients").send({ name: "Orbit Foods", country: "DE", currency: "USD" }), 201).id;
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("drafts of new bids", () => {
  const id = randomUUID(); const data = { f: { title: "Coffee study" }, rows: [{ country: "DE" }] };
  it("saves, updates and opens a draft", async () => {
    ok(await member.put(`/bid-form/drafts/${id}`).send({ title: "Coffee", client: "Orbit Foods", data: {} }));
    ok(await member.put(`/bid-form/drafts/${id}`).send({ title: "Coffee study", client: null, data }));
    expect(ok(await member.get("/bid-form/drafts"))).toMatchObject([{ id, title: "Coffee study", client: null }]);
    expect(ok(await member.get(`/bid-form/drafts/${id}`))).toMatchObject({ id, data });
  });
  it("makes one draft when the first save arrives twice", async () => {
    const twice = randomUUID();
    const r = await Promise.all([1, 2].map(() => member.put(`/bid-form/drafts/${twice}`).send({ title: "Twice", data })));
    expect(r.map((x) => x.status)).toEqual([200, 200]); expect(ok<{ id: string }[]>(await member.get("/bid-form/drafts")).filter((d) => d.id === twice)).toHaveLength(1);
    expect(ok(await member.delete(`/bid-form/drafts/${twice}`))).toEqual({ deleted: 1 });
  });
  it("keeps drafts private, even from a Super Admin", async () => {
    expect(ok(await sup.get("/bid-form/drafts"))).toEqual([]); expect((await sup.get(`/bid-form/drafts/${id}`)).status).toBe(404);
    expect((await sup.put(`/bid-form/drafts/${id}`).send({ title: "Mine", data: {} })).status).toBe(404);
    expect(ok(await sup.delete(`/bid-form/drafts/${id}`))).toEqual({ deleted: 0 });
    expect(ok(await member.get(`/bid-form/drafts/${id}`))).toMatchObject({ data });
  });
  it("refuses what is not a draft", async () => {
    expect((await member.put("/bid-form/drafts/abc").send({ data: {} })).status).toBe(400);
    expect((await member.put(`/bid-form/drafts/${randomUUID()}`).send({ data: { x: "a".repeat(700_000) } })).status).toBeGreaterThanOrEqual(400);
  });
  it("is gone once its bid is created, and stays when that fails", async () => {
    expect((await member.post("/bids").send(bid({ draftId: id, dueAt: day(-3) }))).status).toBe(400);
    expect((await member.get(`/bid-form/drafts/${id}`)).status).toBe(200);
    ok(await sup.post("/bids").send(bid({ draftId: id })), 201); expect((await member.get(`/bid-form/drafts/${id}`)).status).toBe(200);
    ok(await member.post("/bids").send(bid({ draftId: id })), 201); expect((await member.get(`/bid-form/drafts/${id}`)).status).toBe(404);
  });
});

describe("client logo from the bid form", () => {
  it("adds a missing logo, and leaves replacing it to people who may change clients", async () => {
    const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="; const path = `/bid-form/clients/${clientId}/logo`;
    const { logoUrl } = ok<{ logoUrl: string }>(await member.put(path).send({ dataBase64: png })); expect(logoUrl).toBeTruthy();
    expect(ok(await member.get(`/bid-form/clients/${clientId}`))).toMatchObject({ logoUrl });
    const mayEdit = (await member.patch(`/companies/${clientId}`).send({})).status !== 403;
    expect((await member.put(path).send({ dataBase64: null })).status).toBe(mayEdit ? 200 : 403);
    ok(await sup.put(path).send({ dataBase64: png })); expect((await sup.put(path).send({ dataBase64: Buffer.from("no picture").toString("base64") })).status).toBe(400);
  });
});

describe("no dates in the past", () => {
  it("refuses them for new bids and changes, and leaves saved dates alone", async () => {
    for (const x of [{ dueAt: day(-2) }, { request: { receivedAt: day(-2) } }]) { const r = await sup.post("/bids").send(bid(x)); expect(r.status, JSON.stringify(r.body)).toBe(400); expect(r.body.message).toMatch(/cannot be in the past/); }
    const b = ok<{ id: string }>(await sup.post("/bids").send(bid({ dueAt: day(0), request: { receivedAt: day(0) } })), 201);
    expect((await sup.patch(`/bids/${b.id}`).send({ dueAt: day(-2) })).status).toBe(400);
    const old = new Date(day(-30)); await prisma.bid.update({ where: { id: b.id }, data: { dueAt: old } });
    ok(await sup.patch(`/bids/${b.id}`).send({ dueAt: old.toISOString(), title: "Renamed study" }));
  });
  it("changes a client and its contacts without losing somebody a colleague added", async () => {
    const id = (await sup.post("/companies").send({ type: "CLIENT", name: "Edit Me Foods", contacts: [{ name: "Ana", email: "ana@edit.example", isPrimary: true }, { name: "Ben", email: "ben@edit.example" }] })).body.id;
    const c = (await sup.get(`/companies/${id}`)).body; const [ana, ben] = c.contacts;
    expect((await sup.post(`/bid-form/clients/${id}/contacts`).send({ name: "Cleo", email: "cleo@edit.example" })).status).toBe(201);
    const r = await sup.patch(`/companies/${id}`).send({ name: "Edited Foods", taxId: "T-1", contacts: [{ ...ana, phone: "+49 30 1" }, { name: "Dan", email: "dan@edit.example" }], removedContactIds: [ben.id] });
    expect(r.status, JSON.stringify(r.body)).toBe(200); expect(r.body).toMatchObject({ name: "Edited Foods", taxId: "T-1" });
    expect(r.body.contacts.map((x: { name: string }) => x.name)).toEqual(["Ana", "Cleo", "Dan"]); expect(r.body.contacts[0]).toMatchObject({ id: ana.id, phone: "+49 30 1", isPrimary: true });
    expect((await sup.patch(`/companies/${id}`).send({ contacts: [{ name: "Eve", email: "not-an-email" }] })).status).toBe(400);
  });
});
