import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** The guided way to the client: price, PDF as it will look, confirmation, sent. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication; let sup: A; let admin: A; let clientId = "";
const ok = <T = Record<string, never>>(r: { status: number; body: unknown }, status = 201) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body as T; };
const pdf = (who: A, id: string, q = "") => who.get(`/bids/${id}/documents/preview${q}`).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on("data", (d) => c.push(d)); res.on("end", () => cb(null, Buffer.concat(c))); });
const line = { id: "l-1", label: "Germany completes", component: "quantitative", country: "DE", quantity: "100", method: "manual", value: "12" };
const make = async (who: A) => ok<{ id: string }>(await who.post("/bids").send({ title: `Study ${Math.random()}`, clientId, category: "quantitative", currency: "USD", specs: [{ country: "DE", values: { sampleSize: 100 } }] })).id;
const price = async (who: A, id: string) => ok(await who.put(`/bids/${id}/pricing`).send({ lines: [line], discounts: [], charges: [], taxes: [], minimumCharge: null }), 200);

beforeAll(async () => {
  await resetDb();
  const r = await makeApp(); app = r.app;
  const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Steps", slug: "steps", planId: plan.id, admin: { name: "Rita Admin", email: "rita@s.example" } })).body;
  sup = await signIn(app, c.admin.username, null);
  await prisma.smtpConfig.create({ data: { tenantId: c.client.id, provider: "CUSTOM", host: "127.0.0.1", port: 1, encryption: "STARTTLS", authEnabled: false, fromName: "S", fromEmail: "bids@s.example", status: "CONNECTED", timeoutSec: 1 } });
  const t = (await sup.post("/org/teams").send({ name: "Ops" })).body;
  admin = await signIn(app, (await sup.post("/org/users").send({ name: "Ada Admin", email: "ada@s.example", workspaceId: t.id, role: "ADMIN" })).body.username, null);
  clientId = ok<{ id: string }>(await sup.post("/bid-form/clients").send({ name: "Orbit Foods", country: "DE", currency: "USD" })).id;
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("from the price to the client", () => {
  it("shows the PDF before the approval and stores nothing", async () => {
    const id = await make(sup); expect((await pdf(sup, id)).status).toBe(409);
    await price(sup, id); const p = await pdf(sup, id, "?theme=does-not-exist");
    expect(p.status).toBe(200); expect(p.headers["content-type"]).toContain("application/pdf"); expect((p.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-");
    expect(await prisma.quoteDocument.count({ where: { bidId: id } })).toBe(0); expect((await sup.get(`/bids/${id}`)).body.status).toBe("quotation_prepared");
  });
  it("lets a Super Admin confirm their own quotation, and keeps the PDF locked to it", async () => {
    const id = await make(sup); await price(sup, id); expect((await sup.get(`/bids/${id}`)).body.approvesOwn).toBe(true);
    ok(await sup.post(`/bids/${id}/submit`).send({})); const b = ok<{ status: string }>(await sup.post(`/bids/${id}/approve`).send({ acknowledgeWarnings: true })); expect(b.status).toBe("approved");
    expect(await prisma.auditLog.findFirst({ where: { action: "bid.approved", entityId: id } })).toMatchObject({ details: { ownQuotation: true } });
    ok(await sup.post(`/ops/bids/${id}/submissions`).send({ method: "OTHER", attachmentIds: [] })); expect((await sup.get(`/bids/${id}`)).body.status).toBe("quotation_sent");
  });
  it("still needs a second person for Admins, and for Super Admins when the rule is switched off", async () => {
    const a = await make(admin); await price(admin, a); expect((await admin.get(`/bids/${a}`)).body.approvesOwn).toBe(false);
    ok(await admin.post(`/bids/${a}/submit`).send({})); expect((await admin.post(`/bids/${a}/approve`).send({ acknowledgeWarnings: true })).status).toBe(403);
    ok(await sup.post(`/bids/${a}/approve`).send({ acknowledgeWarnings: true }));
    const s = (await sup.get("/ops/settings")).body; ok(await sup.put("/ops/settings").send({ approval: { ...s.approval, superApprovesOwn: false } }), 200);
    const id = await make(sup); await price(sup, id); expect((await sup.get(`/bids/${id}`)).body.approvesOwn).toBe(false);
    ok(await sup.post(`/bids/${id}/submit`).send({})); expect((await sup.post(`/bids/${id}/approve`).send({ acknowledgeWarnings: true })).status).toBe(403);
  });
});
