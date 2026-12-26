import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** QuickCalc: every signed-in person has a calculator, and nobody sees the calculations of somebody else. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication; let owner: A; let sup: A; let member: A;
const entry = (x: object = {}) => ({ id: randomUUID(), tool: "calc", expression: "12×3", result: "36", full: "36", ...x });
const history = async (a: A) => (await a.get("/calculator")).body.history as { id: string; expression: string }[];

beforeAll(async () => {
  await resetDb();
  const r = await makeApp(); app = r.app;
  owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const plan = (await owner.post("/console/plans").send({ name: "Small", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 5, storageGb: 5 }, features: ["dashboard", "users"] })).body;
  const c = (await owner.post("/console/clients").send({ name: "Calc", slug: "calc", planId: plan.id, admin: { name: "Rita Admin", email: "rita@c.example" } })).body;
  sup = await signIn(app, c.admin.username, null);
  const t = (await sup.post("/org/teams").send({ name: "Ops" })).body;
  member = await signIn(app, (await sup.post("/org/users").send({ name: "Eddie Exec", email: "eddie@c.example", workspaceId: t.id, role: "MEMBER" })).body.username, null);
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("QuickCalc", () => {
  it("is there for everybody who is signed in, and for nobody else", async () => {
    for (const a of [owner, sup, member]) expect((await a.get("/calculator")).body).toEqual({ settings: expect.objectContaining({ keepHistory: true, layout: "compact" }), history: [] });
    expect((await agent(app).get("/calculator")).status).toBe(401);
  });
  it("keeps a private history, newest first, and saves a repeated request once", async () => {
    const e = entry();
    for (let i = 0; i < 2; i++) expect((await member.post("/calculator/history").send(e)).body).toEqual({ saved: true });
    await member.post("/calculator/history").send(entry({ tool: "gst", expression: "1000 + 18%", result: "1180.00", full: "1180.00" }));
    expect((await history(member)).map((x) => x.expression)).toEqual(["1000 + 18%", "12×3"]);
    expect(await history(sup)).toEqual([]);
    // Somebody else's entry can be neither deleted nor overwritten
    expect((await sup.delete(`/calculator/history/${e.id}`)).body).toEqual({ deleted: 0 });
    await sup.post("/calculator/history").send({ ...e, expression: "9+9" });
    expect((await sup.delete("/calculator/history")).body).toEqual({ deleted: 0 });
    expect((await history(member)).map((x) => x.expression)).toEqual(["1000 + 18%", "12×3"]);
    expect((await member.delete(`/calculator/history/${e.id}`)).body).toEqual({ deleted: 1 });
    expect(await history(member)).toHaveLength(1);
  });
  it("refuses what is not a calculation", async () => {
    for (const bad of [{ result: "<b>" }, { tool: "other" }, { expression: "" }, { id: "1" }, { expression: "1".repeat(601) }]) expect((await member.post("/calculator/history").send(entry(bad))).status).toBe(400);
  });
  it("keeps the newest hundred", async () => {
    const me = await prisma.user.findFirstOrThrow({ where: { email: "eddie@c.example" } });
    await prisma.calculatorEntry.createMany({ data: Array.from({ length: 100 }, (_, i) => ({ ...entry({ expression: `${i}+1` }), userId: me.id, createdAt: new Date(Date.now() - 1000 * (200 - i)) })) });
    await member.post("/calculator/history").send(entry({ expression: "newest" }));
    const h = await history(member);
    expect(h).toHaveLength(100); expect(h[0].expression).toBe("newest");
  });
  it("saves the settings, and switching the history off deletes it", async () => {
    const s = (await member.put("/calculator/settings").send({ keepHistory: false, layout: "expanded", mode: "dark", decimals: 2, grouping: "indian", extra: 1 })).body;
    expect(s).toEqual({ keepHistory: false, layout: "expanded", mode: "dark", colours: "quickcalc", decimals: 2, grouping: "indian" });
    expect((await member.post("/calculator/history").send(entry())).body).toEqual({ saved: false });
    expect((await member.get("/calculator")).body).toEqual({ settings: s, history: [] });
  });
});
