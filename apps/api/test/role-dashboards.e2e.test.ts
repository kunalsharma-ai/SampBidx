import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, giveTeam, makeApp, resetDb, setupConsole, signIn } from "./helpers";

/** The figures behind each role's own dashboard: a part a person has no right to never leaves the server. Starts from an empty database. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication;
let owner: A, sup: A, mem: A, other: A;
let teamId = "";

const get = async (a: A, url: string) => { const r = await a.get(url); expect(r.status, `${url} ${JSON.stringify(r.body)}`).toBe(200); return r.body; };

beforeAll(async () => {
  await resetDb();
  const r = await makeApp(); app = r.app;
  owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const features = (await get(owner, "/console/features")).filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features })).body;
  const client = async (name: string, slug: string, email: string) => (await owner.post("/console/clients").send({ name, slug, planId: plan.id, admin: { name: `${name} Admin`, email } })).body;
  const one = await client("Role One", "role-one", "sue@r1.example"), two = await client("Role Two", "role-two", "ola@r2.example");
  sup = await signIn(app, one.admin.username, null); other = await signIn(app, two.admin.username, null);
  teamId = (await sup.post("/org/teams").send({ name: "Team A" })).body.id;
  mem = await signIn(app, (await sup.post("/org/users").send({ name: "Mia Member", email: "mia@r1.example", workspaceId: teamId, role: "MEMBER" })).body.username, null);
  const clientId = (await sup.post("/companies").send({ type: "CLIENT", name: "Zenith", currency: "USD" })).body.id;
  await sup.post("/companies").send({ type: "VENDOR", name: "Fieldwork Ltd", currency: "USD" });
  const b = await mem.post("/bids").send({ title: "Soft drinks", clientId, category: "quantitative" }); expect(b.status, JSON.stringify(b.body)).toBe(201);
});
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("Dashboard tiles", () => {
  it("count only the own organisation", async () => {
    const a = await get(sup, "/dashboard/hub"), b = await get(other, "/dashboard/hub");
    expect(a.clients).toEqual({ total: 1, addedThisMonth: 1 }); expect(a.vendors).toEqual({ total: 1 }); expect(a.people.active).toBe(2);
    expect(b.clients.total).toBe(0); expect(b.vendors.total).toBe(0); expect(b.people.active).toBe(1);
  });
  it("tell a Member nothing about the people of the organisation", async () => {
    expect(await get(mem, "/dashboard/hub")).not.toHaveProperty("people");
  });
  it("lose a part the moment its right is taken away, and get it back", async () => {
    await giveTeam(sup, teamId, { clients: "view", vendors: "view", procurement: "view", pm_dashboard: "view" });
    expect(Object.keys(await get(mem, "/dashboard/hub"))).toEqual(expect.arrayContaining(["clients", "vendors", "requests", "projects"]));
    await giveTeam(sup, teamId, { clients: "none", vendors: "none", procurement: "none", pm_dashboard: "none" });
    const less = await get(mem, "/dashboard/hub"); for (const k of ["clients", "vendors", "requests", "projects"]) expect(less).not.toHaveProperty(k);
    await giveTeam(sup, teamId, { clients: "view" }); expect(await get(mem, "/dashboard/hub")).toHaveProperty("clients");
  });
  it("show the last import only to those who may import", async () => {
    expect((await get(sup, "/dashboard/hub")).imports).toEqual({ last: null });
    await giveTeam(sup, teamId, { client_import: "none", vendor_import: "none", bid_import: "none", master_import: "none" }); expect(await get(mem, "/dashboard/hub")).not.toHaveProperty("imports");
  });
  it("are closed without the dashboard right", async () => {
    await giveTeam(sup, teamId, { dashboard: "none" }); expect((await mem.get("/dashboard/hub")).status).toBe(403); await giveTeam(sup, teamId, { dashboard: "view" });
  });
});

describe("Bid figures", () => {
  it("are empty without the right to bids and requests", async () => {
    expect((await get(mem, "/dashboard")).bids.total).toBe(1);
    await giveTeam(sup, teamId, { bids: "none", rfqs: "none" });
    const d = await get(mem, "/dashboard"); expect(d.bids.total).toBe(0); expect(JSON.stringify(d)).not.toMatch(/Soft drinks|Zenith/);
    const o = await mem.get("/ops/dashboard?period=this_month"); if (o.status === 200) { expect(o.body).toMatchObject({ stages: [], monthly: [], upcoming: [], activity: [], team: [] }); expect(JSON.stringify(o.body)).not.toMatch(/Soft drinks|Zenith/); } else expect(o.status).toBe(403);
    await giveTeam(sup, teamId, { bids: "edit", rfqs: "edit" }); expect((await get(mem, "/dashboard")).bids.total).toBe(1);
  });
});

describe("Console overview", () => {
  it("adds up roles, sign-ins and capacity without naming anybody", async () => {
    const o = await get(owner, "/console/overview");
    expect(o.roles).toEqual({ superAdmins: 2, admins: 0, members: 1 }); expect(o.usage).toHaveLength(2); expect(o.usage.find((x: { name: string }) => x.name === "Role One")).toMatchObject({ active: 2, capacity: 20 });
    expect(o.signIns).toHaveLength(14); expect(o.security.people).toBe(3); expect(JSON.stringify(o)).not.toMatch(/Mia Member|mia@r1/);
  });
  it("is closed to organisations", async () => { for (const a of [sup, mem]) expect([401, 403]).toContain((await a.get("/console/overview")).status); });
});

describe("Own layout", () => {
  it("is kept per person, cleaned, and never opens anything", async () => {
    const before = (await get(mem, "/auth/me")).preferences;
    const put = await mem.put("/auth/preferences").send({ ...before, dashboard: { member: { order: ["clients", "tasks", "<b>"], hidden: ["trend"], arrangement: "columns", spans: { tasks: "full", trend: "huge" } }, root: { order: ["x"] } } });
    expect(put.status, JSON.stringify(put.body)).toBeLessThan(300);
    expect((await get(mem, "/auth/me")).preferences.dashboard).toEqual({ member: { order: ["clients", "tasks"], hidden: ["trend"], arrangement: "columns", spans: { tasks: "full" } } });
    expect((await get(sup, "/auth/me")).preferences.dashboard).toBeUndefined();
    await giveTeam(sup, teamId, { clients: "none" }); expect(await get(mem, "/dashboard/hub")).not.toHaveProperty("clients"); expect((await mem.get("/companies?type=CLIENT")).status).toBe(403);
  });
});
