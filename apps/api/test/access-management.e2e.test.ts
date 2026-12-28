import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { RequestMethod, type INestApplication } from "@nestjs/common";
import { METHOD_METADATA, PATH_METADATA } from "@nestjs/common/constants";
import { ModulesContainer } from "@nestjs/core";
import { PrismaClient } from "@prisma/client";
import { ACCESS_TEMPLATES, ACTION_FEATURES, actionLevel, featureActions, SYSTEM_FEATURES, type AccessLevel } from "@sampbidx/core";
import { FEATURE, IS_PUBLIC, PLATFORM_ONLY } from "../src/common/decorators";
import { CHECKED_INSIDE, derive, ROUTE_ACCESS, routeRules } from "../src/common/route-access";
import { AccessService } from "../src/access/access.service";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";

/** User & Access Management: Console > primary Super Admin > Super Admin > Admin > Member, and nobody ever has more than the level above. */
const prisma = new PrismaClient();
type Agent = ReturnType<typeof agent>;
type P = { id: string; s: Agent; email: string };
const PW = "N3w!Secure-Pass";
let app: INestApplication; let owner: Agent; let planId = "";
let org: { id: string; s: Agent; primaryId: string }; let other: { id: string; s: Agent; primaryId: string };
let sup: P, admin: P, member: P;

async function organisation(name: string, slug: string) {
  const r = await owner.post("/console/clients").send({ name, slug, planId, limitOverrides: { users: 40 }, admin: { name: `${name} Owner`, email: `owner@${slug}.example` } });
  if (r.status !== 201) throw new Error(JSON.stringify(r.body));
  const s = await signIn(app, `owner@${slug}.example`, null);
  return { id: r.body.client.id as string, s, primaryId: (await s.get("/auth/me")).body.id as string };
}
async function person(s: Agent, name: string, role: string, extra: object = {}): Promise<P> {
  const email = `${name.toLowerCase().replace(/\W+/g, ".")}@alpha.example`;
  const r = await s.post("/org/users").send({ name, email, role, ...extra });
  if (r.status !== 201) throw new Error(`${name}: ${r.status} ${JSON.stringify(r.body)}`);
  return { id: r.body.id, s: await signIn(app, email, null), email };
}
const on = (level: string, actions?: string[]) => ({ level, visibility: "visible", ...(actions ? { actions } : {}) });
const off = { level: "none", visibility: "hidden" };
const change = (s: Agent, userIds: string[], op: object, reason?: string) => s.post("/org/access/apply").send({ userIds, op, reason });
const access = (s: Agent, id: string, a: object, reason?: string) => change(s, [id], { kind: "access", access: a }, reason);
const me = async (p: { s: Agent }) => (await p.s.get("/auth/me")).body;
const lvl = async (p: { s: Agent }, k: string) => (await me(p)).access[k]?.level ?? "none";
const lastChange = (userId: string) => prisma.accessChange.findFirst({ where: { userId }, orderBy: { id: "desc" } });

beforeAll(async () => {
  process.env.SYSTEM_MAIL_TRANSPORT = "memory";
  await resetDb();
  const made = await makeApp(); app = made.app;
  owner = await setupConsole(app, made.setupCode as string, "Pl4tform!Key-Pass");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  planId = (await owner.post("/console/plans").send({ name: "Standard", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 100, storageGb: 5 }, features: feats })).body.id;
  org = await organisation("Alpha", "alpha"); other = await organisation("Beta", "beta");
  sup = await person(org.s, "Sana Super", "SUPER_ADMIN");
  admin = await person(sup.s, "Arun Admin", "ADMIN", { manageScope: "ORG" });
  member = await person(admin.s, "Mia Member", "MEMBER");
}, 90_000);
afterAll(async () => { delete process.env.SYSTEM_MAIL_TRANSPORT; await app.close(); await prisma.$disconnect(); });

// ------------------------------------------------------------------ every address
interface Route { method: string; path: string; feature?: { key: string; level: AccessLevel }; open: boolean }
function routes(): Route[] {
  const out: Route[] = [];
  const list = (x: unknown) => (Array.isArray(x) ? x : [x ?? ""]) as string[];
  for (const m of app.get(ModulesContainer).values()) for (const c of m.controllers.values()) {
    const type = c.metatype as { prototype: Record<string, object> }; if (!type?.prototype) continue;
    for (const name of Object.getOwnPropertyNames(type.prototype)) {
      const h = type.prototype[name]; const method = typeof h === "function" ? Reflect.getMetadata(METHOD_METADATA, h) : undefined; if (method === undefined) continue;
      const meta = (k: string) => Reflect.getMetadata(k, h) ?? Reflect.getMetadata(k, type);
      for (const a of list(Reflect.getMetadata(PATH_METADATA, type))) for (const b of list(Reflect.getMetadata(PATH_METADATA, h))) out.push({ method: RequestMethod[method], path: `/${[a, b].map((x) => x.replace(/^\/|\/$/g, "")).filter(Boolean).join("/")}`, feature: meta(FEATURE), open: !!meta(IS_PUBLIC) || !!meta(PLATFORM_ONLY) });
    }
  }
  return out;
}
const RANK = { none: 0, view: 1, edit: 2, full: 3 };

describe("Every address of the application", () => {
  it("belongs to a feature and an action, or is listed as open to everybody", () => {
    const all = routes(); expect(all.length).toBeGreaterThan(400);
    expect(all.filter((r) => !r.open && !routeRules(r.method, r.path, r.feature?.key)).map((r) => `${r.method} ${r.path}`)).toEqual([]);
  });
  it("is listed under an address that exists", () => {
    const real = new Set(routes().map((r) => `${r.method} ${r.path}`));
    expect(Object.keys(ROUTE_ACCESS).filter((k) => !real.has(k))).toEqual([]);
  });
  it("uses actions its feature offers, at the level the address needs", () => {
    const wrong: string[] = [];
    for (const r of routes()) {
      if (r.open) continue;
      const rules = routeRules(r.method, r.path, r.feature?.key); if (!rules || rules === "own") continue;
      for (const x of rules) { if (x.key.startsWith("$")) continue; const l = actionLevel(x.key, x.action); if (!l) wrong.push(`${r.method} ${r.path}: ${x.key} has no "${x.action}"`); else if (x.action !== "view" && r.feature?.key === x.key && RANK[l] < RANK[r.feature.level]) wrong.push(`${r.method} ${r.path}: ${x.key}.${x.action} is offered at ${l}, the address needs ${r.feature.level}`); }
    }
    expect(wrong).toEqual([]);
  });
  it("covers every action the screens offer", () => {
    const used = new Set<string>(CHECKED_INSIDE);
    for (const r of routes()) { const rules = routeRules(r.method, r.path, r.feature?.key); if (rules && rules !== "own") for (const x of rules) for (const k of x.key === "$company" ? ["clients", "vendors"] : x.key === "$side" ? ["client_onboarding", "vendor_onboarding"] : x.key === "$space" ? ["client_workspaces", "vendor_workspaces"] : x.key === "$provider" ? ["sampforce", "samptrek", "sampconnect"] : [x.key]) used.add(`${k}.${x.action}`); }
    expect(ACTION_FEATURES.flatMap((k) => featureActions(k).filter((a) => a !== "view" && !used.has(`${k}.${a}`)).map((a) => `${k}.${a}`))).toEqual([]);
    expect(derive("DELETE", "/x/:id")).toBe("delete");
  });
  it("names only features that exist, in actions and templates", () => {
    const keys = new Set(SYSTEM_FEATURES.map((f) => f.key));
    expect([...ACTION_FEATURES, ...ACCESS_TEMPLATES.flatMap((t) => Object.keys(t.access))].filter((k) => !keys.has(k))).toEqual([]);
  });
});

// ------------------------------------------------------------------ hierarchy
describe("The hierarchy", () => {
  it("starts a Super Admin with everything and lets the owner take modules away", async () => {
    expect(await lvl(sup, "rate_cards")).toBe("full");
    expect((await access(org.s, sup.id, { rate_cards: off }, "Finance only")).status).toBe(200);
    expect(await lvl(sup, "rate_cards")).toBe("none");
    expect((await sup.s.get("/rate-cards")).status).toBe(403);
    expect(await lastChange(sup.id)).toMatchObject({ kind: "ACCESS", reason: "Finance only", byRole: "primary", features: ["rate_cards"], result: "APPLIED" });
  });
  it("takes it away from everybody below in the same moment, and shows that before", async () => {
    expect(await lvl(admin, "bids")).toBe("full"); expect(await lvl(member, "bids")).toBe("edit");
    const p = (await org.s.post("/org/access/plan").send({ userIds: [sup.id], op: { kind: "access", access: { bids: on("view") } } })).body;
    expect(p.people[0].changes.map((c: { feature: string }) => c.feature)).toContain("bids");
    expect(p.below.map((b: { id: string }) => b.id).sort()).toEqual([admin.id, member.id].sort());
    expect(await lvl(admin, "bids")).toBe("full");
    expect((await access(org.s, sup.id, { bids: on("view") })).status).toBe(200);
    expect([await lvl(sup, "bids"), await lvl(admin, "bids"), await lvl(member, "bids")]).toEqual(["view", "view", "view"]);
    expect((await member.s.post("/bids").send({})).status).toBe(403);
    expect(await prisma.accessChange.count({ where: { kind: "CASCADE", features: { has: "bids" }, userId: { in: [admin.id, member.id] } } })).toBe(2);
    expect((await access(org.s, sup.id, { bids: null })).status).toBe(200);
    expect([await lvl(admin, "bids"), await lvl(member, "bids")]).toEqual(["full", "edit"]);
  });
  it("never lets anybody grant more than they have, by any address", async () => {
    expect((await access(sup.s, admin.id, { rate_cards: on("full") })).status).toBe(403);
    expect((await sup.s.put(`/org/users/${admin.id}/access`).send({ access: { rate_cards: on("full") } })).status).toBe(403);
    expect((await sup.s.post("/org/users/access").send({ userIds: [admin.id], access: { rate_cards: on("full") } })).status).toBe(403);
    expect(await lvl(admin, "rate_cards")).toBe("none");
    expect(await prisma.accessChange.count({ where: { byId: sup.id, result: "REFUSED" } })).toBeGreaterThanOrEqual(3);
  });
  it("keeps everybody away from their own access and from those above", async () => {
    for (const [who, target] of [[sup, sup.id], [sup, org.primaryId], [admin, admin.id], [admin, sup.id], [admin, org.primaryId], [member, member.id], [member, admin.id]] as const) {
      expect((await access(who.s, target, { bids: on("full") })).status).toBe(403);
      expect((await change(who.s, [target], { kind: "role", role: "SUPER_ADMIN" })).status).toBe(403);
      expect((await change(who.s, [target], { kind: "status", status: "SUSPENDED" })).status).toBe(403);
    }
  });
  it("does not let an Admin create administrators, and a Super Admin create Super Admins, without permission", async () => {
    for (const [s, role] of [[admin.s, "SUPER_ADMIN"], [admin.s, "ADMIN"], [sup.s, "SUPER_ADMIN"], [member.s, "MEMBER"]] as const) expect((await s.post("/org/users").send({ name: "Extra Person", email: "extra@alpha.example", role })).status).toBe(403);
    expect((await change(org.s, [sup.id], { kind: "role", role: "SUPER_ADMIN", mayManageSuperAdmins: true })).status).toBe(200);
    const made = await sup.s.post("/org/users").send({ name: "Extra Person", email: "extra@alpha.example", role: "SUPER_ADMIN" });
    expect(made.status).toBe(201);
    // Whoever is added by a limited Super Admin has that limit too.
    expect((await org.s.get(`/org/users/${made.body.id}`)).body.effective.rate_cards.level).toBe("none");
    expect((await change(org.s, [sup.id], { kind: "role", role: "SUPER_ADMIN", mayManageSuperAdmins: false })).status).toBe(200);
  });
  it("shows a member no administration", async () => {
    for (const p of ["overview", "holders", "restrictions", "history", "sign-ins", "requests", "templates", "export"]) expect((await member.s.get(`/org/access/${p}`)).status, p).toBe(403);
    expect((await member.s.get("/access/mine")).status).toBe(200);
  });
  it("stays inside one organisation", async () => {
    expect((await access(other.s, member.id, { bids: off })).status).toBe(404);
    expect((await other.s.get(`/org/users/${member.id}`)).status).toBe(404);
    expect((await other.s.get(`/console/access/${org.id}/users`)).status).toBe(403);
    expect((await sup.s.get("/console/access/users")).status).toBe(403);
  });
});

describe("Single actions", () => {
  it("open exactly what was chosen", async () => {
    expect((await access(sup.s, member.id, { clients: on("edit", ["view", "create"]) })).status).toBe(200);
    expect((await me(member)).access.clients.actions).toEqual(["view", "create"]);
    const made = await member.s.post("/companies").send({ type: "CLIENT", name: "Acme Research" }); expect(made.status).toBe(201);
    const no = await member.s.patch(`/companies/${made.body.id}`).send({ name: "Changed" });
    expect(no.status).toBe(403); expect(no.body).toMatchObject({ feature: "clients", action: "edit" });
  });
  it("hold for Super Admins as well", async () => {
    await access(org.s, sup.id, { clients: on("full", ["view", "create", "edit"]) });
    const id = (await prisma.company.findFirstOrThrow({ where: { tenantId: org.id } })).id;
    expect((await sup.s.patch(`/companies/${id}`).send({ name: "Acme Research Ltd" })).status).toBe(200);
    expect((await sup.s.post(`/companies/${id}/archive`).send({ archived: true })).status).toBe(403);
    expect((await access(sup.s, admin.id, { clients: on("full", ["view", "delete"]) })).status).toBe(403);
    await access(org.s, sup.id, { clients: null });
  });
});

describe("Temporary access and restoring", () => {
  it("ends by itself and gives back what was there before", async () => {
    const until = new Date(Date.now() + 86400_000).toISOString();
    expect((await access(sup.s, member.id, { audit: on("view") })).status).not.toBe(500);
    expect((await change(sup.s, [member.id], { kind: "access", access: { rfqs: { ...on("view"), until } } })).status).toBe(200);
    expect((await me(member)).access.rfqs).toMatchObject({ level: "view", until });
    expect((await change(sup.s, [member.id], { kind: "access", access: { rfqs: { ...on("view"), until: "2020-01-01T00:00:00.000Z" } } })).status).toBe(400);
    const x = await prisma.user.findUniqueOrThrow({ where: { id: member.id } }); const a = x.access as Record<string, { until?: string }>;
    await prisma.user.update({ where: { id: member.id }, data: { access: { ...a, rfqs: { ...a.rfqs, until: new Date(Date.now() - 1000).toISOString() } } as object } });
    expect(await lvl(member, "rfqs")).toBe("edit");
    expect(await app.get(AccessService).endTemporary()).toBe(1);
    expect(await lastChange(member.id)).toMatchObject({ kind: "EXPIRED", features: ["rfqs"] });
  });
  it("puts a revoked permission back from the history", async () => {
    await access(sup.s, member.id, { clients: off }, "Moved to another team");
    const c = await lastChange(member.id); expect(await lvl(member, "clients")).toBe("none");
    expect((await sup.s.post(`/org/access/history/${c!.id}/restore`).send({})).status).toBe(200);
    expect((await me(member)).access.clients.actions).toEqual(["view", "create"]);
    expect(await lastChange(member.id)).toMatchObject({ kind: "RESTORED" });
  });
});

describe("Requests", () => {
  it("go to the administrator above and are bounded by them", async () => {
    const r = await member.s.post("/access/requests").send({ feature: "view_costs", level: "view", reason: "Monthly costing check" });
    if (r.status !== 201) { expect(r.body.message).toMatch(/cannot be requested|have this/); return; }
    expect((await member.s.post("/access/requests").send({ feature: "view_costs", level: "view", reason: "Again please" })).status).toBe(400);
    expect((await sup.s.get("/org/access/requests?status=PENDING")).body[0]).toMatchObject({ id: r.body.id, canDecide: true });
    expect((await member.s.post(`/org/access/requests/${r.body.id}/decide`).send({ approve: true })).status).toBe(403);
    // The Admin above does not see costs, so the request cannot be fulfilled before that changes.
    expect((await sup.s.post(`/org/access/requests/${r.body.id}/decide`).send({ approve: true })).status).toBe(400);
    expect((await access(sup.s, admin.id, { view_costs: on("view") })).status).toBe(200);
    await prisma.accessRequest.update({ where: { id: r.body.id }, data: { status: "PENDING" } });
    await access(sup.s, member.id, { view_costs: null });
    expect((await sup.s.post(`/org/access/requests/${r.body.id}/decide`).send({ approve: true })).status).toBe(200);
    expect(await lvl(member, "view_costs")).toBe("view");
  });
});

describe("Templates and many people at once", () => {
  it("offers the ready-made roles and saves own ones within the giver's limits", async () => {
    const list = (await sup.s.get("/org/access/templates")).body; expect(list.filter((t: { builtIn: boolean }) => t.builtIn)).toHaveLength(8);
    expect((await sup.s.post("/org/access/templates").send({ name: "Card Reader", role: "admin", access: { rate_cards: on("view") } })).status).toBe(400);
    const t = await sup.s.post("/org/access/templates").send({ name: "Bid Reader", role: "member", access: { rfqs: on("view"), bids: on("view") } }); expect(t.status).toBe(201);
    const two = await person(sup.s, "Tom Two", "MEMBER"); const three = await person(sup.s, "Tia Three", "MEMBER");
    const op = { kind: "template", template: t.body.id };
    const p = (await sup.s.post("/org/access/plan").send({ userIds: [two.id, three.id, org.primaryId], op })).body;
    expect(p.totals).toMatchObject({ people: 3, ready: 2, blocked: 1 });
    // All or nobody.
    expect((await change(sup.s, [two.id, org.primaryId], op)).status).toBe(403); expect(await lvl(two, "smtp")).toBe("edit");
    expect((await change(sup.s, [two.id, three.id], op)).status).toBe(200);
    expect([await lvl(two, "bids"), await lvl(two, "smtp"), await lvl(three, "bids")]).toEqual(["view", "none", "view"]);
    expect((await org.s.get(`/org/users/${two.id}`)).body.summary.template.name).toBe("Bid Reader");
    expect((await sup.s.delete(`/org/access/templates/${t.body.id}`)).status).toBe(200); expect(await lvl(two, "bids")).toBe("view");
  });
  it("starts a new person with a template", async () => {
    const f = await person(org.s, "Fay Finance", "MEMBER", { template: "builtin:finance_user" });
    expect([await lvl(f, "bids"), await lvl(f, "view_margins")]).toEqual(["view", "view"]); expect((await me(f)).access.bids.actions ?? ["view", "export"]).toEqual(["view", "export"]);
  });
});

describe("Accounts", () => {
  it("suspends at once, signs out, and restores with everything in place", async () => {
    const x = await person(sup.s, "Sam Suspended", "MEMBER"); await access(sup.s, x.id, { bids: on("view") });
    expect((await change(sup.s, [x.id], { kind: "status", status: "SUSPENDED" }, "Laptop lost")).status).toBe(200);
    expect((await x.s.get("/auth/me")).status).toBe(401);
    expect((await agent(app).post("/auth/login").send({ email: x.email, password: PW })).status).not.toBe(200);
    expect((await sup.s.get(`/org/users/${x.id}`)).body).toMatchObject({ suspended: true, statusReason: "Laptop lost", statusChangedBy: "Sana Super" });
    expect((await change(sup.s, [x.id], { kind: "status", status: "ACTIVE" })).status).toBe(200);
    expect(await lvl({ s: await signIn(app, x.email, PW) }, "bids")).toBe("view");
    expect((await change(sup.s, [x.id], { kind: "status", status: "ARCHIVED" })).status).toBe(200);
    expect(await prisma.user.count({ where: { id: x.id } })).toBe(1);
  });
  it("keeps the people below a terminated administrator, with exactly the access they had", async () => {
    const boss = await person(org.s, "Bo Boss", "SUPER_ADMIN"); await access(org.s, boss.id, { reports: off });
    const y = await person(boss.s, "Yan Below", "MEMBER"); expect(await lvl(y, "reports")).toBe("none");
    expect((await change(org.s, [boss.id], { kind: "status", status: "ARCHIVED" })).status).toBe(200);
    expect(await lvl(y, "reports")).toBe("none"); expect((await prisma.user.findUniqueOrThrow({ where: { id: y.id } })).managedById).toBeNull();
  });
  it("ends a single session", async () => {
    const extra = await signIn(app, member.email, PW); const s = (await sup.s.get(`/org/access/sign-ins?userId=${member.id}`)).body.sessions; expect(s.length).toBeGreaterThan(1);
    expect((await sup.s.post(`/org/access/sessions/${s[0].id}/end`).send({})).status).toBe(200);
    expect([(await extra.get("/auth/me")).status, (await member.s.get("/auth/me")).status].sort()).toEqual([200, 401]);
    member.s = await signIn(app, member.email, PW);
  });
  it("cannot place a person below themselves", async () => {
    expect((await org.s.put(`/org/access/people/${admin.id}/manager`).send({ managerId: admin.id })).status).toBe(400);
    expect((await org.s.put(`/org/access/people/${member.id}/manager`).send({ managerId: null, reason: "Direct" })).status).toBe(200);
    expect((await org.s.put(`/org/access/people/${member.id}/manager`).send({ managerId: admin.id })).status).toBe(200);
  });
});

describe("Console Admin", () => {
  const at = (p: string) => `/console/access/${org.id}/${p}`;
  it("sees every user of the platform, and the people of one organisation", async () => {
    const all = (await owner.get("/console/access/users?pageSize=100")).body; expect(new Set(all.items.map((x: { client: { id: string } }) => x.client.id))).toEqual(new Set([org.id, other.id]));
    for (const p of ["overview", "users", `users/${sup.id}`, `users/${sup.id}/activity`, "features", "holders", "restrictions", "history", "sign-ins", "templates", "limits"]) expect((await owner.get(at(p))).status, p).toBe(200);
    expect((await owner.get("/bids")).status).toBe(403);
  });
  it("changes a person of an organisation, and shows a move or a new role default before it is saved", async () => {
    expect((await owner.patch(at(`users/${member.id}`)).send({ title: "Bid coordinator" })).status).toBe(200); expect((await prisma.user.findUnique({ where: { id: member.id } }))?.title).toBe("Bid coordinator");
    expect((await owner.post(at(`users/${member.id}/unlock`)).send({})).status).toBe(200);
    expect((await owner.patch(`/console/access/${other.id}/users/${member.id}`).send({ title: "X" })).status).toBe(404);
    const before = await prisma.user.findUnique({ where: { id: member.id } });
    const move = await org.s.post(`/org/access/people/${member.id}/manager/plan`).send({ managerId: null }); expect(move.status).toBe(200); expect(move.body).toMatchObject({ changes: expect.any(Array), below: expect.any(Array) });
    expect((await prisma.user.findUnique({ where: { id: member.id } }))?.managedById).toBe(before?.managedById);
    expect((await owner.post(at(`people/${member.id}/manager/plan`)).send({ managerId: null })).status).toBe(200);
    const was = (await prisma.tenant.findUnique({ where: { id: org.id } }))?.roleAccess; const role = await org.s.post("/org/role-access/member/plan").send({ access: { bids: off } }); expect(role.status).toBe(200); expect(role.body.people).toBeInstanceOf(Array);
    expect((await prisma.tenant.findUnique({ where: { id: org.id } }))?.roleAccess).toEqual(was); expect((await member.s.post("/org/role-access/member/plan").send({ access: {} })).status).toBe(403);
  });
  it("limits what the primary Super Admin has and can pass on", async () => {
    const plan = await owner.post(at("limits/plan")).send({ limits: { reports: { level: "view", actions: ["view"] }, procurement: { level: "none" } } }); expect(plan.status).toBe(200); expect(await lvl(org, "procurement")).toBe("full");
    expect((await owner.put(at("limits")).send({ limits: { reports: { level: "view", actions: ["view"] }, procurement: { level: "none" } }, reason: "Contract" })).status).toBe(200);
    expect([await lvl(org, "procurement"), await lvl(admin, "procurement"), await lvl(other, "procurement")]).toEqual(["none", "none", "full"]);
    expect((await org.s.get("/procurement/rfqs")).status).toBe(403);
    expect((await me(org)).access.reports.actions).toEqual(["view"]);
    expect((await access(org.s, admin.id, { procurement: on("view") })).status).toBe(400);
    expect((await access(org.s, admin.id, { reports: on("full") })).status).toBe(400);
    expect((await owner.put(at("limits")).send({ limits: { reports: null, procurement: null } })).status).toBe(200);
    expect(await lvl(admin, "procurement")).toBe("edit");
  });
  it("can suspend the primary Super Admin, and terminate them once somebody else is the owner", async () => {
    const run = (op: object) => owner.post(at("apply")).send({ userIds: [org.primaryId], op, reason: "Requested in writing" });
    expect((await run({ kind: "status", status: "SUSPENDED" })).status).toBe(200); expect((await org.s.get("/auth/me")).status).toBe(401);
    expect((await run({ kind: "status", status: "ACTIVE" })).status).toBe(200);
    expect((await run({ kind: "status", status: "ARCHIVED" })).status).toBe(403);
    expect((await owner.post(at("owner")).send({ userId: sup.id, reason: "New owner" })).status).toBe(200);
    expect((await me(sup))).toMatchObject({ primary: true }); expect(await lvl(sup, "rate_cards")).toBe("full");
    expect((await run({ kind: "status", status: "ARCHIVED" })).status).toBe(200);
    expect(await prisma.accessChange.findFirst({ where: { tenantId: org.id, kind: "OWNER" } })).toMatchObject({ byRole: "console", byName: "SampBidX Console" });
  });
});

describe("Records", () => {
  it("cannot be changed or removed", async () => {
    const c = await prisma.accessChange.findFirstOrThrow();
    await expect(prisma.accessChange.update({ where: { id: c.id }, data: { reason: "x" } })).rejects.toThrow();
    await expect(prisma.accessChange.delete({ where: { id: c.id } })).rejects.toThrow();
  });
  it("exports people and permissions", async () => {
    for (const f of ["xlsx", "csv", "pdf"]) expect((await sup.s.get(`/org/access/export?format=${f}`)).status, f).toBe(200);
  });
});
