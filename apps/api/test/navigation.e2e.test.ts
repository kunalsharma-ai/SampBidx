import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";

/** Figures behind the menu: the RFQ Management list and Recent activity. Starts from an empty database. */
type A = ReturnType<typeof agent>;
type Item = { id: string; kind: string; ref: string; text: string; by: string | null; link: string; at: string };
const prisma = new PrismaClient();
let app: INestApplication;
let sup: A, mem: A, mem2: A, other: A;
let tenantId = "", clientId = "", vendorId = "";
let bid: { id: string; ref: string; rfqId: string };

const activity = async (a: A, q = "") => { const r = await a.get(`/dashboard/activity${q}`); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body as { items: Item[]; vendors: boolean; more: boolean }; };

beforeAll(async () => {
  await resetDb();
  const r = await makeApp(); app = r.app;
  const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const mk = async (name: string, slug: string, email: string) => (await owner.post("/console/clients").send({ name, slug, planId: plan.id, admin: { name: `${name} Admin`, email } })).body;
  const c = await mk("Menu One", "menu-one", "sue@m1.example"), c2 = await mk("Menu Two", "menu-two", "ola@m2.example");
  tenantId = c.client.id; sup = await signIn(app, c.admin.username, null); other = await signIn(app, c2.admin.username, null);
  const t = (await sup.post("/org/teams").send({ name: "Team A" })).body, t2 = (await sup.post("/org/teams").send({ name: "Team B" })).body;
  const person = async (name: string, email: string, workspaceId: string) => signIn(app, (await sup.post("/org/users").send({ name, email, workspaceId, role: "MEMBER" })).body.username, null);
  mem = await person("Mia Member", "mia@m1.example", t.id); mem2 = await person("Moe Member", "moe@m1.example", t2.id);
  clientId = (await sup.post("/companies").send({ type: "CLIENT", name: "Zenith", currency: "USD" })).body.id;
  vendorId = (await sup.post("/companies").send({ type: "VENDOR", name: "Fieldwork Ltd", currency: "USD" })).body.id;
  const b = await mem.post("/bids").send({ title: "Soft drinks", clientId, category: "quantitative" }); expect(b.status, JSON.stringify(b.body)).toBe(201);
  bid = await prisma.bid.findUniqueOrThrow({ where: { id: b.body.id }, select: { id: true, ref: true, rfqId: true } }) as typeof bid;
});
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("RFQ Management", () => {
  it("lists only requests nobody has quoted yet", async () => {
    const total = async (a: A) => { const r = await a.get("/ops/rfqs?metric=requests"); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body.total as number; };
    expect(await total(sup)).toBe(0);
    await prisma.bid.update({ where: { id: bid.id }, data: { archivedAt: new Date() } }); expect(await total(sup)).toBe(1); expect(await total(other)).toBe(0);
    await prisma.bid.update({ where: { id: bid.id }, data: { archivedAt: null } }); expect(await total(sup)).toBe(0);
  });
});

describe("Recent activity", () => {
  it("shows the bids a person may open, and no others", async () => {
    const seen = (await activity(mem)).items; expect(seen.length).toBeGreaterThan(0); expect(seen.every((x) => x.link === `/bids/${bid.id}`)).toBe(true);
    expect((await activity(sup)).items.map((x) => x.id)).toEqual(expect.arrayContaining(seen.map((x) => x.id)));
    expect((await activity(mem2)).items).toEqual([]); expect((await activity(other)).items).toEqual([]);
  });
  it("shows vendor answers without prices, only for bids a person may open", async () => {
    const v = await prisma.vendorRfq.create({ data: { tenantId, bidId: bid.id, ref: "VR-1", title: "Panel UK", brief: "Panel", deadline: new Date(), createdById: (await prisma.user.findFirstOrThrow({ where: { tenantId } })).id } });
    await prisma.vendorInvite.create({ data: { tenantId, vendorRfqId: v.id, vendorId, email: "v@field.example", tokenHash: "x", tokenEnc: "x", status: "SUBMITTED", respondedAt: new Date() } });
    const got = await activity(sup, "?kind=vendor"); expect(got.items).toHaveLength(1); expect(got.items[0]).toMatchObject({ kind: "vendor", by: "Fieldwork Ltd", text: "answered", link: `/procurement/${v.id}` });
    expect(JSON.stringify(got)).not.toMatch(/price|amount|cost/i);
    const m = await activity(mem2); expect(m.items.some((x) => x.kind === "vendor")).toBe(false); expect((await activity(other)).items).toEqual([]);
  });
  it("pages through everything once, also when many changes share one moment", async () => {
    const at = new Date(Date.now() - 60_000);
    await prisma.rfqStageHistory.createMany({ data: Array.from({ length: 90 }, () => ({ rfqId: bid.rfqId, from: "RECEIVED", to: "REGISTERED", at })) });
    const ids: string[] = []; let page = 0, more = true;
    while (more) { const r = await activity(sup, `?page=${page++}&kind=stage`); ids.push(...r.items.map((x) => x.id)); more = r.more; }
    expect(new Set(ids).size).toBe(ids.length); expect(ids.length).toBe(await prisma.rfqStageHistory.count({ where: { rfqId: bid.rfqId, from: { not: null } } }));
  });
});

describe("Own order of the menu", () => {
  const menu = { sections: ["menu.admin", "menu.overview"], entries: { "menu.admin": ["menu.tat", "menu.users"] } };
  const mine = async (a: A) => (await a.get("/auth/me")).body as { preferences: Record<string, unknown>; access: object };
  it("is kept per person and changes no rights", async () => {
    const before = await mine(mem); expect(before.preferences.menu).toBeUndefined();
    const r = await mem.put("/auth/preferences/menu").send({ menu }); expect(r.status, JSON.stringify(r.body)).toBe(200); expect(r.body.menu).toEqual(menu);
    const after = await mine(mem); expect(after.preferences.menu).toEqual(menu); expect(after.access).toEqual(before.access);
    expect((await mine(mem2)).preferences.menu).toBeUndefined(); expect((await mine(sup)).preferences.menu).toBeUndefined();
  });
  it("survives other settings, also from a page that was opened earlier", async () => {
    const { preferences } = await mine(mem); const { menu: _, ...old } = preferences;
    expect((await mem.put("/auth/preferences").send({ ...old, colorMode: "dark" })).body).toMatchObject({ colorMode: "dark", menu });
    await mem.put("/auth/preferences").send({ ...old, menu: { sections: ["menu.bidding"], entries: {} } }); expect((await mine(mem)).preferences.menu).toEqual(menu);
  });
  it("refuses anything else, and goes back to the usual order", async () => {
    const preferencesBefore = (await mine(mem)).preferences;
    expect((await mem.put("/auth/preferences/menu").send({ menu: { sections: ["<script>"] } })).status).toBe(400); expect((await mine(mem)).preferences.menu).toEqual(menu);
    expect((await mem.put("/auth/preferences/menu").send({ menu: null })).status).toBe(200); const p = (await mine(mem)).preferences; expect(p.menu).toBeUndefined(); expect(p.colorMode).toBe(preferencesBefore.colorMode);
  });
});
