import { generateKeyPairSync, randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PlansStatus, PlanStatus, publicPlans } from "../src/common/public-plans";
import { signRequest } from "../src/masterconsole/signing";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";

process.env.SYSTEM_MAIL_TRANSPORT = "memory";
const BASE = "/api/master/v1", prisma = new PrismaClient();
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
let app: INestApplication, owner: ReturnType<typeof agent>, studio = "", yearly = "", own = "";
type Result = { outcome: string; message?: string; fields?: Record<string, string>; status: PlansStatus };

const call = (method: "GET" | "POST", path: string, scope: string, body?: object) => {
  const text = body ? JSON.stringify(body) : "", r = request(app.getHttpServer())[method === "GET" ? "get" : "post"](BASE + path);
  r.set("authorization", `Bearer ${signRequest({ privateKey, keyId: "k_test", app: "sampbidx", actor: { id: "m1", name: "Olive Owner" }, scope, method, path: BASE + path, body: text })}`);
  return body ? r.set("content-type", "application/json").send(text) : r;
};
const status = async () => { const r = await call("GET", "/plan-catalogue", "plans.read"); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body as PlansStatus; };
const save = async (change: object, baseVersion?: string) => { const r = await call("POST", "/plan-catalogue", "plans.write", { baseVersion: baseVersion ?? (await status()).version, change }); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body as Result; };
const edit = (id: string, plan: object) => save({ kind: "change", id, plan });
const plan = (s: PlansStatus, id: string): PlanStatus => s.plans.find((p) => p.id === id)!;
const open = async () => (await request(app.getHttpServer()).get("/api/public/site/plans")).body as ReturnType<typeof publicPlans>;
const site = async () => (await request(app.getHttpServer()).get("/api/public/site")).body as { plans: { id: string; name: string; price: number | null; priceText: string; points: string[]; discount: number; highlight: boolean }[]; settings: { pricing: object } };

beforeAll(async () => {
  await resetDb();
  process.env.MASTER_CONSOLE_KEYS = `k_test=${publicKey.export({ type: "spki", format: "der" }).toString("base64")}`;
  app = (await makeApp()).app;
  const { ConsoleSetupService } = await import("../src/auth/console-setup.service");
  owner = await setupConsole(app, (await app.get(ConsoleSetupService).issueCode()) as string, "C0nsole!Secure-Pass");
  const make = async (b: object) => (await owner.post("/console/plans").send({ currency: "USD", billingCycle: "MONTHLY", limits: { users: 10, storageGb: 5 }, features: ["rfqs", "bids", "view_selling", "rate_cards"], ...b })).body.id as string;
  studio = await make({ name: "Studio", price: 120, discountPercent: 25 }); yearly = await make({ name: "House", price: 900, billingCycle: "ANNUAL" });
  const t = await prisma.tenant.create({ data: { name: "Deal Co", slug: randomUUID(), status: "ACTIVE" } }); own = await make({ name: "Private deal", price: 7, listed: true }); await prisma.plan.update({ where: { id: own }, data: { forTenantId: t.id } });
});
afterAll(async () => { delete process.env.MASTER_CONSOLE_KEYS; await app?.close(); await prisma.$disconnect(); });

describe("Plans managed from the Master Console", () => {
  it("shows every plan as it is, what a client pays, and nothing about requests", async () => {
    const s = await status(); expect(s).toMatchObject({ canAdd: true, subscriptions: { on: true, canSwitch: false }, pricing: { single: true } });
    expect(plan(s, own)).toMatchObject({ public: false, locked: expect.any(String) }); expect(plan(s, studio)).toMatchObject({ public: false, active: true, features: expect.arrayContaining(["rfqs", "bids", "rate_cards"]), limits: { users: 10, storageGb: 5, clients: null }, subscribers: 0 });
    expect(JSON.stringify(s)).not.toContain("rfqsPerMonth"); expect(s.features.filter((f) => f.always).map((f) => f.key).sort()).toEqual(["company_setup", "permanent_delete", "users"]);
    const limits = s.limits.map((l) => l.key).sort(), keys = new Set(s.features.map((f) => f.key)); for (const p of s.plans) { expect(Object.keys(p.limits).sort()).toEqual(limits); expect(p.features.every((f) => keys.has(f))).toBe(true); }
    expect((await call("GET", "/plan-catalogue", "plans.write")).status).toBe(403); expect((await call("POST", "/plan-catalogue", "plans.read", {})).status).toBe(403); expect((await call("POST", "/plan-catalogue/x", "plans.write", {})).status).toBe(404);
  });
  it("makes a new plan that nobody sees until it is public, and then shows it on both websites", async () => {
    const before = await status(), r = await save({ kind: "add", plan: { name: "Team", text: "For growing teams", prices: [{ currency: "INR", every: "month", amount: 1499.5 }], features: ["rfqs", "bids"], limits: { users: 12 }, points: ["Help by e-mail"] } });
    expect(r.outcome, JSON.stringify(r)).toBe("applied"); const p = r.status.plans.at(-1)!; expect(p).toMatchObject({ name: "Team", public: false, active: true, prices: [{ currency: "INR", every: "month", amount: 1499.5 }], limits: { users: 12 }, points: ["Help by e-mail"] }); expect((await open()).plans.map((x) => x.name)).not.toContain("Team");
    expect(await save({ kind: "add", plan: { name: "Late" } }, before.version)).toMatchObject({ outcome: "conflict" }); expect(await prisma.plan.count({ where: { name: "Late" } })).toBe(0);
    const pub = await edit(p.id, { public: true, highlighted: true }); expect(plan(pub.status, p.id)).toMatchObject({ public: true, highlighted: true });
    const seen = (await open()).plans.find((x) => x.key === p.id)!; expect(seen).toMatchObject({ name: "Team", text: "For growing teams", highlighted: true, points: ["Help by e-mail"], prices: [{ currency: "INR", every: "month", amount: 1499.5 }] }); expect(seen.features.find((f) => f.name === seen.features[0].name)).toBeTruthy();
    expect((await site()).plans.find((x) => x.id === p.id)).toMatchObject({ price: 1499.5, highlight: true, points: ["Help by e-mail"] });
    const text = JSON.stringify(await open()); for (const w of ["Private deal", studio, "subscribers", own]) expect(text).not.toContain(w);
    expect(await prisma.auditLog.findFirst({ where: { action: "platform.plan_created", entityId: p.id } })).toMatchObject({ actorName: "Master Console: Olive Owner" }); await edit(p.id, { public: false });
  });
  it("changes only what was sent, from the Console as well", async () => {
    const before = await prisma.plan.findUniqueOrThrow({ where: { id: studio } }); expect((await owner.patch(`/console/plans/${studio}`).send({ status: "INACTIVE" })).status).toBe(200);
    expect(await prisma.plan.findUniqueOrThrow({ where: { id: studio } })).toEqual({ ...before, status: "INACTIVE", version: before.version + 1, updatedAt: expect.any(Date) }); await owner.patch(`/console/plans/${studio}`).send({ status: "ACTIVE" });
  });
  it("gives a new price everywhere: website, offer to clients, and the plan itself", async () => {
    const r = await edit(studio, { public: true, prices: [{ currency: "INR", every: "year", amount: 5000 }] }); expect(r.outcome, JSON.stringify(r)).toBe("applied");
    expect(await prisma.plan.findUniqueOrThrow({ where: { id: studio } })).toMatchObject({ billingCycle: "ANNUAL", currency: "INR", listed: true }); expect((await open()).plans.find((p) => p.key === studio)!.prices).toEqual([{ currency: "INR", every: "year", amount: 5000 }]); expect((await site()).plans.find((p) => p.id === studio)).toMatchObject({ price: 5000, discount: 0 });
    expect((await owner.get("/console/plans")).body.find((p: { id: string }) => p.id === studio)).toMatchObject({ price: "5000", currency: "INR" });
    expect(plan((await edit(studio, { priceText: "On request" })).status, studio).priceText).toBe("On request"); expect((await site()).plans.find((p) => p.id === studio)!.priceText).toBe("On request"); await edit(studio, { priceText: "" });
    expect(await edit(studio, { prices: [{ currency: "INR", every: "year", amount: 1 }, { currency: "INR", every: "month", amount: 1 }] })).toMatchObject({ outcome: "refused", fields: { prices: expect.any(String) } });
    expect(plan((await edit(studio, { prices: [] })).status, studio).prices).toEqual([]); expect((await site()).plans.find((p) => p.id === studio)!.price).toBeNull(); await edit(studio, { prices: [{ currency: "INR", every: "year", amount: 5000 }] });
  });
  it("really refuses a feature that is switched off, and a limit counts", async () => {
    const t = await prisma.tenant.create({ data: { name: "Real Co", slug: randomUUID(), status: "ACTIVE", planId: studio } }); await prisma.user.create({ data: { tenantId: t.id, email: "r@real.test", name: "R", role: "SUPER_ADMIN", passwordHash: "x", mustChangePassword: false, activatedAt: new Date() } });
    const a = await signIn(app, "r@real.test", null); expect((await a.get("/rate-cards")).status).toBe(200);
    const s = plan(await status(), studio); expect(s.subscribers).toBe(1); const r = await edit(studio, { features: s.features.filter((f) => f !== "rate_cards"), limits: { users: 1 } }); expect(r.outcome, JSON.stringify(r)).toBe("applied"); expect(plan(r.status, studio).limits).toMatchObject({ users: 1, storageGb: 5 });
    expect((await a.get("/rate-cards")).status).toBe(403); expect((await a.post("/org/users").send({ name: "Two", email: "two@real.test", role: "MEMBER" })).status).toBeGreaterThanOrEqual(400);
    expect(plan((await edit(studio, { active: false })).status, studio)).toMatchObject({ active: false }); expect((await open()).plans.map((p) => p.key)).not.toContain(studio); expect((await a.get("/auth/me")).status).toBe(200); await edit(studio, { active: true });
  });
  it("refuses what SampBidX does not allow, with a message for each input, and changes nothing", async () => {
    const s = await status(), r = await edit(studio, { features: ["mailer", "nothing"], limits: { users: null, other: 3 } }); expect(r.outcome).toBe("refused"); expect(Object.keys(r.fields!).sort()).toEqual(["features.mailer", "features.nothing", "limits.other", "limits.users"]);
    expect(await edit(studio, { name: "X" })).toMatchObject({ outcome: "refused", fields: { name: expect.any(String) } }); expect(await edit(studio, { limits: { clients: -2 } })).toMatchObject({ outcome: "refused", fields: { "limits.clients": expect.any(String) } });
    expect((await edit(own, { name: "Mine" })).outcome).toBe("refused"); expect((await edit(randomUUID(), { name: "Mine" })).outcome).toBe("refused"); expect((await save({ kind: "subscriptions", on: false })).outcome).toBe("refused"); expect((await save({ kind: "order", ids: [studio] })).outcome).toBe("refused"); expect(await status()).toEqual(s);
  });
  it("keeps a new order, on the website as well, and takes over an order from the Console", async () => {
    await edit(yearly, { public: true }); const ids = (await status()).plans.map((p) => p.id).reverse(), r = await save({ kind: "order", ids }); expect(r.status.plans.map((p) => p.id)).toEqual(ids);
    const shown = ids.filter((x) => plan(r.status, x).public); expect(shown.length).toBeGreaterThan(1); expect((await open()).plans.map((p) => p.key)).toEqual(shown); expect((await site()).plans.map((p) => p.id)).toEqual(shown);
    const pricing = (await owner.get("/console/site/settings")).body.pricing as { plans: string[] }; expect((await owner.put("/console/site/settings/pricing").send({ ...pricing, plans: [...pricing.plans].reverse() })).status).toBe(200);
    expect((await status()).plans.filter((p) => p.public).map((p) => p.id)).toEqual([...shown].reverse());
  });
  it("shows one price on a website that hid them all, and leaves the others hidden", async () => {
    const pricing = (await owner.get("/console/site/settings")).body.pricing; await owner.put("/console/site/settings/pricing").send({ ...pricing, prices: false }); expect(plan(await status(), yearly).prices).toEqual([]);
    const r = await edit(studio, { prices: [{ currency: "USD", every: "month", amount: 60 }] }); expect(r.outcome).toBe("applied"); expect(plan(r.status, studio).prices).toHaveLength(1); expect(plan(r.status, yearly).prices).toEqual([]); const s = await site(); expect([s.plans.find((p) => p.id === studio)!.price, s.plans.find((p) => p.id === yearly)!.price]).toEqual([60, null]);
  });
  it("hides the plan of new accounts when asked", async () => {
    const free = (await prisma.plan.findFirstOrThrow({ where: { name: "Free" } })).id; expect(plan(await status(), free).public).toBe(true); expect(plan((await edit(free, { public: false })).status, free).public).toBe(false); expect((await open()).plans.map((p) => p.key)).not.toContain(free);
  });
});
