import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, giveTeam, makeApp, resetDb, setupConsole, signIn } from "./helpers";

/**
 * One hierarchy for every organisation: Console Admin, Super Admin, Admin, Member. Three client organisations with
 * different shapes run side by side; the only number the Console sets is the total of active users.
 */
const prisma = new PrismaClient();
type Agent = ReturnType<typeof agent>;
const PW = "N3w!Secure-Pass";
const CPW = "Pl4tform!Key-Pass";
let app: INestApplication;
let owner: Agent;
interface Org { id: string; slug: string; primary: Agent; primaryId: string; email: string }
let a: Org, b: Org, c: Org;
let planId = "";

const cap = async (s: Agent) => (await s.get("/org/capacity")).body.seats;
const add = (s: Agent, name: string, email: string, role: string, extra: object = {}) => s.post("/org/users").send({ name, email, role, ...extra });
async function person(s: Agent, name: string, email: string, role: string, extra: object = {}) {
  const r = await add(s, name, email, role, extra);
  if (r.status !== 201) throw new Error(`${name}: ${r.status} ${JSON.stringify(r.body)}`);
  return { id: r.body.id as string, s: await signIn(app, r.body.username, null) };
}
async function organisation(name: string, slug: string, users: number): Promise<Org> {
  const email = `owner@${slug}.example`;
  const r = await owner.post("/console/clients").send({ name, slug, planId, limitOverrides: { users }, admin: { name: `${name} Owner`, email } });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  const primary = await signIn(app, email, null);
  return { id: r.body.client.id, slug, primary, email, primaryId: (await primary.get("/auth/me")).body.id };
}
const auditOf = (tenantId: string, action: string, entityId?: string) => prisma.auditLog.findFirst({ where: { tenantId, action, ...(entityId ? { entityId } : {}) }, orderBy: { at: "desc" } });

beforeAll(async () => {
  process.env.SYSTEM_MAIL_TRANSPORT = "memory";
  await resetDb();
  const made = await makeApp(); app = made.app;
  owner = await setupConsole(app, made.setupCode as string, CPW);
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key).filter((k: string) => k !== "onboarding");
  planId = (await owner.post("/console/plans").send({ name: "Standard", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 100, storageGb: 5 }, features: feats })).body.id;
  a = await organisation("Alpha", "alpha", 100);
  b = await organisation("Beta", "beta", 4);
  c = await organisation("Gamma", "gamma", 10);
}, 90_000);
afterAll(async () => { delete process.env.SYSTEM_MAIL_TRANSPORT; await app.close(); await prisma.$disconnect(); });

describe("Console Admin: subscription, capacity and capabilities only", () => {
  it("creates an organisation with its primary Super Admin", async () => {
    const me = (await a.primary.get("/auth/me")).body;
    expect(me).toMatchObject({ level: "super", role: "SUPER_ADMIN", primary: true });
    expect((await owner.get(`/console/clients/${a.id}`)).body.primaryAdmin.email).toBe(a.email);
  });
  it("has one capacity number and no limits per role or team", async () => {
    const plan = (await owner.get("/console/plans")).body[0];
    expect(Object.keys(plan.limits).sort()).toEqual(["storageGb", "users"]);
    const r = await owner.patch(`/console/clients/${a.id}`).send({ limitOverrides: { users: 100, managerWorkspaces: 1, admins: 1 } });
    expect(r.status).toBe(200);
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: a.id } })).limitOverrides).toEqual({ users: 100 });
  });
  it("cannot reach a client's people, teams or access", async () => {
    for (const p of ["/org/users", "/org/teams", "/org/role-access", "/org/capacity", "/org/invitations", "/org/audit"]) expect((await owner.get(p)).status, p).toBe(403);
    expect((await add(owner, "Placed By Console", "x@alpha.example", "ADMIN")).status).toBe(403);
    expect((await owner.post(`/console/clients/${a.id}/admins`).send({ name: "Second", email: "s@alpha.example" })).status).toBe(404);
  });
  it("sees totals, not how a client distributes roles", async () => {
    const d = JSON.stringify((await owner.get(`/console/clients/${a.id}`)).body);
    expect(d).not.toMatch(/superAdmins|"admins"|"members"|"teams"|"workspaces"|roleAccess/);
  });
});

describe("Super Admin: decides the whole structure", () => {
  it("creates Super Admins, Admins and Members in any mix, with or without teams", async () => {
    for (let i = 1; i <= 3; i++) expect((await add(a.primary, `Super ${i}`, `s${i}@alpha.example`, "SUPER_ADMIN")).status).toBe(201);
    for (let i = 1; i <= 4; i++) expect((await add(a.primary, `Admin ${i}`, `a${i}@alpha.example`, "ADMIN")).status).toBe(201);
    for (let i = 1; i <= 2; i++) expect((await add(a.primary, `Member ${i}`, `m${i}@alpha.example`, "MEMBER")).status).toBe(201);
    expect((await a.primary.get("/org/capacity")).body.roles).toEqual({ superAdmins: 4, admins: 4, members: 2 });
    expect((await a.primary.get("/org/teams")).body).toEqual([]);
  });
  it("builds departments, teams and work areas at any depth, without circles", async () => {
    const mk = async (name: string, kind: string, parentId?: string) => (await a.primary.post("/org/teams").send({ name, kind, parentId })).body;
    const d = await mk("Sales", "DEPARTMENT"); const t = await mk("Sales EU", "TEAM", d.id); const w = await mk("Sales EU Key", "WORKSPACE", t.id);
    expect((await a.primary.patch(`/org/teams/${d.id}`).send({ parentId: w.id })).status).toBe(400);
    expect((await a.primary.patch(`/org/teams/${d.id}`).send({ description: "x" })).body.kind).toBe("DEPARTMENT");
    expect((await a.primary.post("/org/teams").send({ name: "sales" })).status).toBe(400);
  });
  it("promotes and demotes; the change works in the open session at once", async () => {
    const p = await person(a.primary, "Petra Promoted", "petra@alpha.example", "MEMBER");
    expect((await p.s.get("/org/users")).status).toBe(403);
    expect((await a.primary.put(`/org/users/${p.id}/role`).send({ role: "ADMIN", manageScope: "ORG" })).status).toBe(200);
    expect((await p.s.get("/auth/me")).body.level).toBe("admin");
    expect((await p.s.get("/org/users")).status).toBe(200);
    expect((await a.primary.put(`/org/users/${p.id}/role`).send({ role: "MEMBER" })).status).toBe(200);
    expect((await p.s.get("/org/users")).status).toBe(403);
    expect(await auditOf(a.id, "user.role_changed", p.id)).toMatchObject({ before: { role: "ADMIN" }, after: { role: "MEMBER", manageScope: "TEAMS" } });
  });
  it("sets access per role, per person and for several people together", async () => {
    const x = await person(a.primary, "Xena", "xena@alpha.example", "MEMBER"), y = await person(a.primary, "Yuri", "yuri@alpha.example", "MEMBER");
    const lv = async (s: Agent) => (await s.get("/auth/me")).body.access.clients?.level ?? "none";
    expect((await a.primary.put("/org/role-access/member").send({ access: { ...(await a.primary.get("/org/role-access")).body.member.access, clients: { level: "full", visibility: "visible" } } })).status).toBe(200);
    expect([await lv(x.s), await lv(y.s)]).toEqual(["full", "full"]);
    expect((await a.primary.put(`/org/users/${x.id}/access`).send({ access: { clients: { level: "view", visibility: "visible" } } })).status).toBe(200);
    expect([await lv(x.s), await lv(y.s)]).toEqual(["view", "full"]);
    expect((await a.primary.post("/org/users/access").send({ userIds: [x.id, y.id], access: { clients: { level: "none", visibility: "hidden" } } })).body.updated).toBe(2);
    expect((await x.s.post("/companies").send({ type: "CLIENT", name: "Not Allowed" })).status).toBe(403);
    expect((await a.primary.put(`/org/users/${x.id}/access`).send({ access: {} })).status).toBe(200);
    expect(await lv(x.s)).toBe("full");
  });
});

describe("One capacity for everyone", () => {
  it("counts active accounts only, whatever the role", async () => {
    expect(await cap(b.primary)).toMatchObject({ capacity: 4, active: 1, available: 3, inactive: 0, invited: 0, archived: 0 });
    await add(b.primary, "Second Super", "s2@beta.example", "SUPER_ADMIN"); await add(b.primary, "Bea Admin", "bea@beta.example", "ADMIN");
    const last = await add(b.primary, "Max Member", "max@beta.example", "MEMBER");
    expect(await cap(b.primary)).toMatchObject({ active: 4, available: 0 });
    for (const role of ["SUPER_ADMIN", "ADMIN", "MEMBER"]) { const r = await add(b.primary, "One Too Many", "n5@beta.example", role); expect(r.status).toBe(403); expect(r.body.code).toBe("capacity_reached"); }
    expect((await b.primary.post("/org/invitations").send({ level: "member" })).body.code).toBe("capacity_reached");
    // Inactive frees the seat; coming back needs one.
    expect((await b.primary.post(`/org/users/${last.body.id}/status`).send({ active: false })).status).toBe(200);
    expect(await cap(b.primary)).toMatchObject({ active: 3, available: 1, inactive: 1 });
    const n5 = await add(b.primary, "Fifth", "n5@beta.example", "MEMBER"); expect(n5.status).toBe(201);
    expect((await b.primary.post(`/org/users/${last.body.id}/status`).send({ active: true })).status).toBe(403);
    // Archived frees it too; restoring needs one.
    expect((await b.primary.post(`/org/users/${n5.body.id}/archive`).send({ archived: true, reason: "Left" })).status).toBe(200);
    expect(await cap(b.primary)).toMatchObject({ active: 3, inactive: 1, archived: 1 });
    expect((await b.primary.post(`/org/users/${last.body.id}/status`).send({ active: true })).status).toBe(200);
    expect((await b.primary.post(`/org/users/${n5.body.id}/archive`).send({ archived: false })).status).toBe(403);
  });
  it("gives the last seat to one of two people added at the same moment", async () => {
    await owner.patch(`/console/clients/${b.id}`).send({ limitOverrides: { users: 5 } });
    const r = await Promise.all([1, 2, 3, 4].map((i) => add(b.primary, `Racer ${i}`, `r${i}@beta.example`, "MEMBER")));
    expect(r.map((x) => x.status).sort()).toEqual([201, 403, 403, 403]);
    expect(await cap(b.primary)).toMatchObject({ active: 5, available: 0, overCapacity: false });
  });
  it("a smaller plan deactivates nobody and only stops new active users", async () => {
    await owner.patch(`/console/clients/${b.id}`).send({ limitOverrides: { users: 2 } });
    expect(await cap(b.primary)).toMatchObject({ capacity: 2, active: 5, available: 0, overCapacity: true });
    expect((await add(b.primary, "Nope", "nope@beta.example", "MEMBER")).status).toBe(403);
    await owner.patch(`/console/clients/${b.id}`).send({ limitOverrides: { users: 20 } });
    expect((await add(b.primary, "Now Fine", "fine@beta.example", "MEMBER")).status).toBe(201);
  });
  it("an invitation holds no seat and is checked again when it is used", async () => {
    const inv = await c.primary.post("/org/invitations").send({ level: "member", email: "inv@gamma.example" });
    expect(inv.status).toBe(201);
    expect(await cap(c.primary)).toMatchObject({ active: 1, invited: 1 });
    await owner.patch(`/console/clients/${c.id}`).send({ limitOverrides: { users: 1 } });
    const s = agent(app);
    const su = await s.post("/auth/signup").send({ level: "member", invitationCode: inv.body.code, password: "Str0ng!Signup-Pass", confirmPassword: "Str0ng!Signup-Pass", values: { firstName: "In", lastName: "Vited", email: "inv@gamma.example", dialCode: "+44", mobile: "7700900123", country: "GB", terms: true, privacy: true } });
    const status = su.status === 200 ? (await s.post(`/auth/signup/${su.body.registrationId}/verify`).send({ code: "000000" })).status : su.status;
    expect(status).toBeGreaterThanOrEqual(400);
    expect(await prisma.user.count({ where: { tenantId: c.id } })).toBe(1);
    await owner.patch(`/console/clients/${c.id}`).send({ limitOverrides: { users: 10 } });
  });
});

describe("Admin: manages what a Super Admin assigned", () => {
  let north = "", south = "", ada: { id: string; s: Agent }, nora: { id: string; s: Agent }, sid: { id: string; s: Agent };
  beforeAll(async () => {
    north = (await c.primary.post("/org/teams").send({ name: "North" })).body.id; south = (await c.primary.post("/org/teams").send({ name: "South" })).body.id;
    ada = await person(c.primary, "Ada Admin", "ada@gamma.example", "ADMIN", { workspaceId: north });
    nora = await person(c.primary, "Nora North", "nora@gamma.example", "MEMBER", { workspaceId: north });
    sid = await person(c.primary, "Sid South", "sid@gamma.example", "MEMBER", { workspaceId: south });
  });
  it("sees and manages people in the assigned teams only", async () => {
    expect((await ada.s.get("/org/users")).body.items.map((x: { name: string }) => x.name)).toEqual(["Ada Admin", "Nora North"]);
    expect((await ada.s.get(`/org/users/${sid.id}`)).status).toBe(404);
    expect((await ada.s.post(`/org/users/${sid.id}/reset-password`).send({})).status).toBe(403);
    expect((await ada.s.patch(`/org/users/${nora.id}`).send({ title: "Researcher" })).status).toBe(200);
    expect((await add(ada.s, "New North", "nn@gamma.example", "MEMBER", { workspaceId: north })).status).toBe(201);
    expect((await add(ada.s, "New South", "ns@gamma.example", "MEMBER", { workspaceId: south })).status).toBe(403);
    expect((await ada.s.patch(`/org/users/${nora.id}`).send({ workspaceId: south })).status).toBe(403);
  });
  it("cannot create or promote to Admin or Super Admin unless a Super Admin allows it", async () => {
    for (const role of ["ADMIN", "SUPER_ADMIN"]) {
      expect((await add(ada.s, "Escalated", "esc@gamma.example", role, { workspaceId: north })).status).toBe(403);
      expect((await ada.s.put(`/org/users/${nora.id}/role`).send({ role, workspaceId: north })).status).toBe(403);
    }
    expect((await ada.s.post("/org/invitations").send({ level: "admin", workspaceId: north })).status).toBe(403);
    expect((await ada.s.post("/org/invitations").send({ level: "super" })).status).toBe(403);
    expect((await ada.s.put(`/org/users/${ada.id}/role`).send({ role: "ADMIN", mayManageAdmins: true })).status).toBe(403);
    expect((await c.primary.put(`/org/users/${ada.id}/role`).send({ role: "ADMIN", mayManageAdmins: true })).status).toBe(200);
    const n = await add(ada.s, "Second Admin", "adb@gamma.example", "ADMIN", { workspaceId: north }); expect(n.status).toBe(201);
    expect((await ada.s.put(`/org/users/${n.body.id}/role`).send({ role: "ADMIN", mayManageSuperAdmins: true })).status).toBe(403);
    expect((await ada.s.put(`/org/users/${n.body.id}/role`).send({ role: "ADMIN", manageScope: "ORG" })).status).toBe(403);
    expect((await add(ada.s, "Boss", "boss@gamma.example", "SUPER_ADMIN")).status).toBe(403);
  });
  it("cannot give more access than their own, directly or through a new person", async () => {
    expect((await giveTeam(c.primary, north, { vendors: "none" })).status).toBe(200);
    expect((await c.primary.put(`/org/users/${ada.id}/access`).send({ access: { vendors: { level: "view", visibility: "visible" }, clients: { level: "view", visibility: "visible" } } })).status).toBe(200);
    expect((await ada.s.put(`/org/users/${nora.id}/access`).send({ access: { vendors: { level: "edit", visibility: "visible" } } })).status).toBe(403);
    expect((await ada.s.put(`/org/users/${nora.id}/access`).send({ access: { vendors: { level: "view", visibility: "visible" } } })).status).toBe(200);
    await c.primary.put("/org/role-access/member").send({ access: { ...(await c.primary.get("/org/role-access")).body.member.access, clients: { level: "full", visibility: "visible" } } });
    const n = await person(ada.s, "Nia New", "nia@gamma.example", "MEMBER", { workspaceId: north });
    expect((await n.s.get("/auth/me")).body.access.clients.level).toBe("view");
  });
  it("cannot change role access, teams, settings or ownership", async () => {
    expect((await ada.s.put("/org/role-access/member").send({ access: {} })).status).toBe(403);
    expect((await ada.s.post("/org/teams").send({ name: "Mine" })).status).toBe(403);
    expect((await ada.s.post("/org/ownership/transfer").send({ userId: nora.id, password: PW })).status).toBe(403);
    expect((await ada.s.get("/console/clients")).status).toBe(403);
  });
  it("looks after sub-teams and extra teams, and everyone when given the whole organisation", async () => {
    await c.primary.put(`/org/users/${ada.id}/role`).send({ role: "ADMIN", managedTeamIds: [south] });
    expect((await ada.s.get(`/org/users/${sid.id}`)).status).toBe(200);
    await c.primary.put(`/org/users/${ada.id}/role`).send({ role: "ADMIN", managedTeamIds: [], manageScope: "ORG" });
    expect((await ada.s.get(`/org/users/${sid.id}`)).status).toBe(200);
    expect((await ada.s.post(`/org/users/${c.primaryId}/status`).send({ active: false })).status).toBe(403);
    await c.primary.put(`/org/users/${ada.id}/role`).send({ role: "ADMIN", manageScope: "TEAMS" });
    expect((await ada.s.get(`/org/users/${sid.id}`)).status).toBe(404);
  });
  it("Member: own work and profile, no administration", async () => {
    for (const p of ["/org/users", "/org/teams", "/org/capacity", "/org/role-access", "/org/invitations", "/org/audit", "/console/overview"]) expect((await nora.s.get(p)).status, p).toBe(403);
    expect((await add(nora.s, "By Member", "bm@gamma.example", "MEMBER", { workspaceId: north })).status).toBe(403);
    expect((await nora.s.put(`/org/users/${nora.id}/role`).send({ role: "SUPER_ADMIN" })).status).toBe(403);
    expect((await nora.s.get("/auth/me")).status).toBe(200);
    expect((await nora.s.get("/dashboard")).status).toBe(200);
    // Not even when someone tries to hand a Member user management.
    expect((await c.primary.put(`/org/users/${nora.id}/access`).send({ access: { users: { level: "full", visibility: "visible" } } })).status).toBe(400);
  });
});

describe("Primary Super Admin", () => {
  let two: { id: string; s: Agent };
  beforeAll(async () => { two = await person(c.primary, "Tess Two", "tess@gamma.example", "SUPER_ADMIN"); });
  it("cannot be demoted, deactivated, archived, signed out or reset by another Super Admin", async () => {
    const p = `/org/users/${c.primaryId}`;
    expect((await two.s.put(`${p}/role`).send({ role: "MEMBER" })).status).toBe(403);
    expect((await two.s.post(`${p}/status`).send({ active: false })).status).toBe(403);
    expect((await two.s.post(`${p}/archive`).send({ archived: true })).status).toBe(403);
    expect((await two.s.post(`${p}/reset-password`).send({})).status).toBe(403);
    expect((await two.s.post(`${p}/revoke-sessions`).send({})).status).toBe(403);
    expect((await c.primary.post(`${p}/archive`).send({ archived: true })).status).toBe(403);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: c.primaryId } }))).toMatchObject({ role: "SUPER_ADMIN", status: "ACTIVE" });
  });
  it("hands over ownership with the password only", async () => {
    expect((await two.s.post("/org/ownership/transfer").send({ userId: two.id, password: PW })).status).toBe(403);
    expect((await c.primary.post("/org/ownership/transfer").send({ userId: two.id, password: "wrong" })).status).toBe(400);
    expect((await c.primary.post("/org/ownership/transfer").send({ userId: two.id, password: PW })).status).toBe(200);
    expect((await two.s.get("/auth/me")).body.primary).toBe(true);
    expect((await c.primary.post(`/org/users/${two.id}/status`).send({ active: false })).status).toBe(403);
    expect((await two.s.post("/org/ownership/transfer").send({ userId: c.primaryId, password: PW })).status).toBe(200);
  });
  it("can be recovered by the Console, which can reset nobody else", async () => {
    const r = await owner.post(`/console/clients/${c.id}/primary-admin/reset-password`).send({});
    expect(r.body.username).toBe(c.email);
    expect((await c.primary.get("/auth/me")).status).toBe(401);
    c.primary = await signIn(app, c.email, null, false, "An0ther!Secure-Pass");
    expect(await auditOf(c.id, "platform.client_primary_admin_password_reset")).toBeTruthy();
  });
});

describe("Capabilities come from the Console", () => {
  it("removing one takes it from every role at once, and nobody inside can bring it back", async () => {
    const m = await person(c.primary, "Cap Member", "capm@gamma.example", "MEMBER");
    expect((await m.s.get("/companies")).status).toBe(200);
    await owner.patch(`/console/clients/${c.id}`).send({ removedFeatures: ["clients"] });
    expect((await c.primary.get("/auth/me")).body.access.clients.level).toBe("none");
    expect((await m.s.get("/auth/me")).body.access.clients.level).toBe("none");
    expect((await c.primary.put(`/org/users/${m.id}/access`).send({ access: { clients: { level: "view", visibility: "visible" } } })).status).toBe(400);
    expect((await c.primary.get("/org/features")).body.features.some((f: { key: string }) => f.key === "clients")).toBe(false);
    await owner.patch(`/console/clients/${c.id}`).send({ removedFeatures: [] });
    expect((await m.s.get("/companies")).status).toBe(200);
  });
});

describe("Organisations never touch each other", () => {
  it("refuses every way into another organisation's people, teams and records", async () => {
    const target = (await prisma.user.findFirstOrThrow({ where: { email: "sid@gamma.example" } })).id;
    const team = (await prisma.workspace.findFirstOrThrow({ where: { tenantId: c.id } })).id;
    const co = (await c.primary.post("/companies").send({ type: "CLIENT", name: "Gamma Client" })).body;
    for (const p of [`/org/users/${target}`, `/org/users/${target}/activity`, `/companies/${co.id}`]) expect((await a.primary.get(p)).status, p).toBe(404);
    expect((await a.primary.put(`/org/users/${target}/role`).send({ role: "SUPER_ADMIN" })).status).toBe(404);
    expect((await a.primary.put(`/org/users/${target}/access`).send({ access: {} })).status).toBe(404);
    expect((await a.primary.post("/org/users/access").send({ userIds: [target], access: {} })).status).toBe(404);
    for (const x of ["status", "archive", "reset-password", "revoke-sessions", "unlock"]) expect((await a.primary.post(`/org/users/${target}/${x}`).send({ active: false, archived: true })).status, x).toBe(404);
    expect((await a.primary.patch(`/org/teams/${team}`).send({ name: "Taken" })).status).toBe(404);
    expect((await add(a.primary, "Foreign Team", "ft@alpha.example", "MEMBER", { workspaceId: team })).status).toBe(400);
    expect((await add(a.primary, "Foreign Reach", "fr@alpha.example", "ADMIN", { managedTeamIds: [team] })).status).toBe(400);
    expect((await a.primary.post("/org/ownership/transfer").send({ userId: target, password: PW })).status).toBe(400);
    expect((await a.primary.get("/org/users?q=gamma")).body.total).toBe(0);
    expect(JSON.stringify((await a.primary.get("/org/audit")).body)).not.toContain("gamma.example");
    expect((await add(a.primary, "Same Email", "sid@gamma.example", "MEMBER")).status).toBe(400);
  });
});

describe("User directory", () => {
  it("has every tab, search, sorting, paging and a history per person", async () => {
    const d = (await b.primary.get("/org/users")).body;
    expect(d.counts).toEqual({ all: d.total, super_admins: 2, admins: 1, members: d.total - 3, active: 1, invited: 5, inactive: 0, archived: 1 });
    expect((await b.primary.get("/org/users?view=archived")).body.items.map((x: { name: string }) => x.name)).toEqual(["Fifth"]);
    expect((await b.primary.get("/org/users?q=bea")).body.items).toHaveLength(1);
    const names = (await b.primary.get("/org/users?sort=name&dir=desc&pageSize=2")).body.items.map((x: { name: string }) => x.name);
    expect(names).toEqual([...names].sort().reverse()); expect(names).toHaveLength(2);
    const numbers = (await b.primary.get("/org/users?sort=number")).body.items.map((x: { number: number }) => x.number);
    expect(new Set(numbers).size).toBe(numbers.length); // a number per person, unique in the organisation
    const fifth = (await b.primary.get("/org/users?view=archived")).body.items[0];
    expect((await b.primary.get(`/org/users/${fifth.id}/activity`)).body.events.map((e: { action: string }) => e.action)).toEqual(expect.arrayContaining(["user.created", "user.archived"]));
    expect((await b.primary.get(`/org/users/${fifth.id}`)).body).toMatchObject({ status: "ARCHIVED", archivedBy: "Beta Owner" });
    expect((await agent(app).post("/auth/login").send({ email: "n5@beta.example", password: PW })).status).toBe(401);
  });
});

describe("Archive, restore and permanent deletion of an organisation", () => {
  const counts = async (id: string) => ({ users: await prisma.user.count({ where: { tenantId: id } }), teams: await prisma.workspace.count({ where: { tenantId: id } }), companies: await prisma.company.count({ where: { tenantId: id } }), audit: await prisma.auditLog.count({ where: { tenantId: id, action: { not: { startsWith: "platform." } } } }) });
  let before: Awaited<ReturnType<typeof counts>>;
  it("archiving closes every sign-in and keeps everything", async () => {
    before = await counts(c.id);
    expect((await owner.post(`/console/clients/${c.id}/archive`).send({})).status).toBe(400);
    expect((await owner.post(`/console/clients/${c.id}/archive`).send({ reason: "Contract ended" })).status).toBe(200);
    expect((await c.primary.get("/auth/me")).status).toBe(401);
    expect((await agent(app).post("/auth/login").send({ email: c.email, password: "An0ther!Secure-Pass" })).status).toBe(401);
    expect((await agent(app).post("/auth/login").send({ email: "sid@gamma.example", password: PW })).status).toBe(401);
    expect((await owner.get("/console/clients")).body.some((x: { id: string }) => x.id === c.id)).toBe(false);
    const listed = (await owner.get("/console/clients?status=ARCHIVED")).body.find((x: { id: string }) => x.id === c.id); expect(listed).toBeTruthy();
    expect((await owner.get(`/console/clients/${c.id}`)).body).toMatchObject({ status: "ARCHIVED", archivedBy: "Console Owner", archiveReason: "Contract ended" });
    expect(await counts(c.id)).toEqual(before);
    expect((await owner.patch(`/console/clients/${c.id}`).send({ status: "ACTIVE" })).status).toBe(400);
  });
  it("restoring brings back the same people, plan and data", async () => {
    expect((await owner.post(`/console/clients/${c.id}/restore`).send({})).body).toMatchObject({ status: "ACTIVE", restoredBy: "Console Owner" });
    c.primary = await signIn(app, c.email, "An0ther!Secure-Pass");
    expect((await counts(c.id))).toMatchObject({ users: before.users, teams: before.teams, companies: before.companies });
    expect((await owner.get(`/console/clients/${c.id}`)).body.planId).toBe(planId);
    expect(await auditOf(c.id, "platform.client_archived")).toMatchObject({ details: { reason: "Contract ended" } });
    expect(await auditOf(c.id, "platform.client_restored")).toBeTruthy();
  });
  it("permanent deletion needs the archive, the address, the password and a reason", async () => {
    const del = (body: object) => owner.post(`/console/clients/${c.id}/delete-permanently`).send(body);
    const good = { slug: "gamma", password: CPW, reason: "Client asked for erasure" };
    expect((await del(good)).status).toBe(409);
    await owner.post(`/console/clients/${c.id}/archive`).send({ reason: "Erasure" });
    expect((await del({ ...good, slug: "alpha" })).status).toBe(400);
    expect((await del({ ...good, password: "wrong" })).status).toBe(401);
    expect((await del({ ...good, reason: "" })).status).toBe(400);
    expect((await a.primary.post(`/console/clients/${c.id}/delete-permanently`).send(good)).status).toBe(403);
    expect(await prisma.tenant.count({ where: { id: c.id } })).toBe(1);
    const others = [await counts(a.id), await counts(b.id)];
    const r = await del(good); expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(await prisma.tenant.count({ where: { id: c.id } })).toBe(0);
    expect(await counts(c.id)).toEqual({ users: 0, teams: 0, companies: 0, audit: 0 });
    expect([await counts(a.id), await counts(b.id)]).toEqual(others);
    expect(await auditOf(c.id, "platform.client_deleted_permanently")).toMatchObject({ details: { slug: "gamma", reason: "Client asked for erasure" } });
    // The history of everyone else still cannot be deleted.
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "AuditLog"`)).rejects.toThrow(/append-only/);
  });
});
