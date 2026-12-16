import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, makeApp, resetDb, signIn } from "./helpers";

const OWNER = "bids@frequentresearch.com";
let app: INestApplication;
let ownerTemp: string;
let owner: ReturnType<typeof agent>;
const prisma = new PrismaClient();

// Shared state across the scenario
let planId: string;
let tenantA: { id: string; admin: { username: string; temporaryPassword: string } };
let tenantB: { id: string; admin: { username: string; temporaryPassword: string } };
let superA: ReturnType<typeof agent>;
let superB: ReturnType<typeof agent>;
let managerWs: string;
let execWs: string;
let manager: ReturnType<typeof agent>;
let exec: ReturnType<typeof agent>;
let managerUserId: string;
let execUserId: string;

beforeAll(async () => {
  await resetDb();
  const r = await makeApp();
  app = r.app;
  ownerTemp = r.ownerTempPassword as string;
});
afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("Scenario 1: secure Console Admin setup", () => {
  it("creates the owner with a temporary password and no default credentials", async () => {
    expect(ownerTemp).toMatch(/^.{16}$/);
    const u = await prisma.user.findUnique({ where: { email: OWNER } });
    expect(u?.mustChangePassword).toBe(true);
    expect(u?.passwordHash).not.toContain(ownerTemp);
  });

  it("only bids@frequentresearch.com can sign in to the console", async () => {
    const a = agent(app);
    const r = await a.post("/auth/console/login").send({ email: "someone@frequentresearch.com", password: ownerTemp });
    expect(r.status).toBe(401);
  });

  it("rejects requests without the CSRF header", async () => {
    const r = await (await import("supertest")).default(app.getHttpServer()).post("/api/auth/console/login").send({ email: OWNER, password: ownerTemp });
    expect(r.status).toBe(403);
  });

  it("forces the owner to create a password before anything else", async () => {
    const a = agent(app);
    const r = await a.post("/auth/console/login").send({ email: OWNER, password: ownerTemp });
    expect(r.body.stage).toBe("PASSWORD_CHANGE");
    expect((await a.get("/console/overview")).status).toBe(403);
    expect((await a.post("/auth/change-password").send({ currentPassword: ownerTemp, newPassword: "weak" })).status).toBe(400);
    expect((await a.post("/auth/change-password").send({ currentPassword: ownerTemp, newPassword: "Kunal!Console-2026" })).status).toBe(200);
    expect((await a.get("/console/overview")).status).toBe(200);
    expect((await a.get("/auth/status")).body.setupCompleted).toBe(true);
    owner = a;
  });

  it("the temporary password no longer works", async () => {
    const r = await agent(app).post("/auth/console/login").send({ email: OWNER, password: ownerTemp });
    expect(r.status).toBe(401);
  });
});

describe("Console Admin: features, plans and clients", () => {
  it("renames a feature and creates a custom one", async () => {
    const r = await owner.patch("/console/features/rfqs").send({ name: "Smart RFQ Inbox", icon: "inbox" });
    expect(r.status).toBe(200);
    expect(r.body.name).toBe("Smart RFQ Inbox");
    const c = await owner.post("/console/features").send({ key: "tender_watch", module: "rfq", name: "Tender Watch", description: "Monitor public tenders" });
    expect(c.status).toBe(201);
    expect(c.body.implemented).toBe(false);
    const bad = await owner.patch("/console/features/rfqs").send({ dependsOn: ["bids"] });
    expect(bad.status).toBe(400); // bids depends on rfqs: loop
  });

  it("needs the key typed to delete a feature", async () => {
    expect((await owner.post("/console/features/tender_watch/delete").send({ confirmKey: "nope" })).status).toBe(400);
    expect((await owner.post("/console/features/tender_watch/delete").send({ confirmKey: "tender_watch" })).status).toBe(201);
  });

  it("creates a plan with capacity limits", async () => {
    const r = await owner.post("/console/plans").send({
      name: "Growth", price: "499.00", currency: "USD", billingCycle: "MONTHLY",
      features: ["dashboard", "rfqs", "rfq_assignment", "bids", "approvals", "clients", "vendors", "view_selling", "view_costs", "view_margins", "users", "team_performance", "audit", "branding"],
      limits: { managerWorkspaces: 1, executiveWorkspaces: 2, users: 5, storageGb: 10 },
    });
    expect(r.status).toBe(201);
    planId = r.body.id;
  });

  it("creates two clients and returns their credentials once", async () => {
    const a = await owner.post("/console/clients").send({ name: "Acme Research", slug: "acme", planId, admin: { name: "Asha Admin", email: "asha@acme.test" } });
    expect(a.status).toBe(201);
    expect(a.body.credentials.loginUrl).toContain("/w/acme");
    tenantA = { id: a.body.client.id, admin: a.body.credentials };
    const b = await owner.post("/console/clients").send({ name: "Beta Insights", slug: "beta", planId, admin: { name: "Bo Admin", email: "bo@beta.test" } });
    tenantB = { id: b.body.client.id, admin: b.body.credentials };
    superA = await signIn(app, tenantA.admin.username, tenantA.admin.temporaryPassword);
    superB = await signIn(app, tenantB.admin.username, tenantB.admin.temporaryPassword);
    expect((await superA.get("/auth/me")).body.level).toBe("super");
  });

  it("client accounts cannot use the console and the console cannot read client data", async () => {
    expect((await superA.get("/console/overview")).status).toBe(403);
    expect((await agent(app).post("/auth/console/login").send({ email: "asha@acme.test", password: "N3w!Secure-Pass" })).status).toBe(401);
    expect((await owner.get("/bids")).status).toBe(403);
    expect((await owner.get("/companies")).status).toBe(403);
  });

  it("overview counts real records", async () => {
    const r = await owner.get("/console/overview");
    expect(r.body.clients.total).toBe(2);
    expect(r.body.mrr.USD).toBe("998.00");
  });
});

describe("Super Workspace: capacity and feature distribution", () => {
  it("creates workspaces only within the plan's capacity", async () => {
    const m = await superA.post("/workspace/workspaces").send({ type: "MANAGER", name: "Bidding Leads" });
    expect(m.status).toBe(201);
    managerWs = m.body.id;
    expect((await superA.post("/workspace/workspaces").send({ type: "MANAGER", name: "Second" })).status).toBe(403);
    const e = await superA.post("/workspace/workspaces").send({ type: "EXECUTIVE", name: "Bid Desk", parentId: managerWs });
    expect(e.status).toBe(201);
    execWs = e.body.id;
    const cap = await superA.get("/workspace/capacity");
    expect(cap.body.remaining).toMatchObject({ managerWorkspaces: 0, executiveWorkspaces: 1 });
  });

  it("cannot give features outside the plan or the workspace level", async () => {
    const r = await superA.patch(`/workspace/workspaces/${execWs}`).send({ grants: { users: { level: "full", visibility: "visible" }, reports: { level: "view", visibility: "visible" } } });
    expect(r.status).toBe(400);
    expect(r.body.problems.join("|")).toMatch(/cannot be given/);
    expect(r.body.problems.join("|")).toMatch(/not in your plan/);
  });

  it("creates people in workspaces with temporary passwords", async () => {
    const m = await superA.post("/workspace/users").send({ name: "Maya Manager", email: "maya@acme.test", workspaceId: managerWs });
    expect(m.status).toBe(201);
    managerUserId = m.body.id;
    const e = await superA.post("/workspace/users").send({ name: "Eli Exec", email: "eli@acme.test", workspaceId: execWs });
    execUserId = e.body.id;
    manager = await signIn(app, "maya@acme.test", m.body.temporaryPassword);
    exec = await signIn(app, "eli@acme.test", e.body.temporaryPassword);
    expect((await manager.get("/auth/me")).body.level).toBe("manager");
    expect((await exec.get("/auth/me")).body.level).toBe("executive");
  });

  it("enforces the user limit", async () => {
    await superA.post("/workspace/users").send({ name: "Fourth Person", email: "p4@acme.test", workspaceId: execWs });
    expect((await superA.post("/workspace/users").send({ name: "Fifth Person", email: "p5@acme.test", workspaceId: execWs })).status).toBe(201);
    const r = await superA.post("/workspace/users").send({ name: "Sixth Person", email: "p6@acme.test", workspaceId: execWs });
    expect(r.status).toBe(403);
  });
});

describe("Bidding flow with permissions, isolation and approvals", () => {
  let clientId: string;
  let rfqId: string;
  let bidId: string;

  it("executives cannot reach management features through the API", async () => {
    expect((await exec.get("/bids/approvals/pending")).status).toBe(403);
    expect((await exec.get("/workspace/users")).status).toBe(403);
    expect((await exec.post("/workspace/workspaces").send({ type: "EXECUTIVE", name: "x" })).status).toBe(403);
  });

  it("manager creates a client and an RFQ with extraction, then assigns it", async () => {
    const c = await manager.post("/companies").send({ type: "CLIENT", name: "Globex Corp", currency: "EUR", contacts: [{ name: "Gina", email: "gina@globex.test", isPrimary: true }] });
    expect(c.status).toBe(201);
    clientId = c.body.id;
    const dup = await manager.post("/companies").send({ type: "CLIENT", name: "Globex Corp." });
    expect(dup.status).toBe(400);
    const r = await manager.post("/rfqs").send({ title: "EU5 brand tracker", clientId, sourceText: "Online survey (CAWI) in EU5. n=400 per market, LOI 12 min, IR 35%. Audience: adults 18-65." });
    expect(r.status).toBe(201);
    rfqId = r.body.id;
    expect(r.body.extracted.loiMinutes.value).toBe(12);
    const a = await manager.post(`/rfqs/${rfqId}/assign`).send({ workspaceId: execWs, assigneeId: execUserId });
    expect(a.status).toBe(201);
  });

  it("executive sees the assigned RFQ and creates a multi-country bid from it", async () => {
    const list = await exec.get("/rfqs");
    expect(list.body.map((x: { id: string }) => x.id)).toContain(rfqId);
    const b = await exec.post("/bids").send({ title: "EU5 tracker wave 1", clientId, category: "quantitative", rfqId });
    expect(b.status).toBe(201);
    bidId = b.body.id;
    const bid = await exec.get(`/bids/${bidId}`);
    expect(bid.body.countries).toHaveLength(5);
    expect(bid.body.currency).toBe("EUR");
    expect(bid.body.countries[0].values.loi).toBe(12);
  });

  it("applies master specs, respects locks and can undo", async () => {
    const bid = (await exec.get(`/bids/${bidId}`)).body;
    const countries = bid.countries.map((c: { country: string; values: object }) => ({ country: c.country, values: c.values, overridden: [], locked: c.country === "DE" }));
    expect((await exec.put(`/bids/${bidId}/countries`).send({ countries })).status).toBe(200);
    const r = await exec.post(`/bids/${bidId}/countries/apply`).send({ master: { loi: 15, cpi: 9 }, mode: "all" });
    expect(r.body.skippedLocked).toEqual(["DE"]);
    const after = r.body.bid.countries;
    expect(after.find((c: { country: string }) => c.country === "GB").values).toMatchObject({ loi: 15 });
    expect(after.find((c: { country: string }) => c.country === "GB").values.cpi).toBeUndefined();
    expect(after.find((c: { country: string }) => c.country === "DE").values.loi).toBe(12);
    const u = await exec.post(`/bids/${bidId}/countries/undo`).send({});
    expect(u.body.countries.find((c: { country: string }) => c.country === "GB").values.loi).toBe(12);
  });

  it("executive cannot set costs; manager prices with costs; executive never receives costs or margins", async () => {
    const lines = [{ id: "gb", label: "GB n=400", country: "GB", component: "quantitative", quantity: 400, unitCost: "3.00", method: "margin", value: 40 }];
    expect((await exec.put(`/bids/${bidId}/pricing`).send({ lines })).status).toBe(403);
    // Managers do not see costs until the Super Workspace grants it
    expect((await manager.put(`/bids/${bidId}/pricing`).send({ lines })).status).toBe(403);
    const ws = (await superA.get("/workspace/workspaces")).body.find((w: { id: string }) => w.id === managerWs);
    expect((await superA.patch(`/workspace/workspaces/${managerWs}`).send({ grants: { ...ws.grants, view_costs: { level: "view", visibility: "visible" } } })).status).toBe(200);
    const m = await manager.put(`/bids/${bidId}/pricing`).send({ lines, taxes: [{ label: "VAT", rate: 20 }] });
    expect(m.status).toBe(200);
    expect(m.body.internal.totalCost).toBe("1200.00");
    const e = await exec.get(`/bids/${bidId}`);
    expect(e.body.pricingResult.internal.totalCost).toBeNull();
    expect(e.body.pricingResult.internal.grossMarginPercent).toBeNull();
    expect(e.body.pricingInput.lines[0].unitCost).toBe("hidden");
    expect(JSON.stringify(e.body.pricingResult)).not.toContain("1200.00");
  });

  it("requires approval by someone else and invalidates it when pricing changes", async () => {
    expect((await exec.post(`/bids/${bidId}/status`).send({ to: "quotation_sent" })).status).toBe(409);
    expect((await exec.post(`/bids/${bidId}/submit`).send({})).status).toBe(201);
    expect((await exec.post(`/bids/${bidId}/approve`).send({})).status).toBe(403); // no approvals feature
    const ok = await manager.post(`/bids/${bidId}/approve`).send({ comment: "Fine" });
    expect(ok.status).toBe(201);
    expect(ok.body.status).toBe("approved");
    // material change cancels approval
    const lines = [{ id: "gb", label: "GB n=400", country: "GB", component: "quantitative", quantity: 400, method: "manual", value: "6.00" }];
    await manager.put(`/bids/${bidId}/pricing`).send({ lines });
    const again = await manager.get(`/bids/${bidId}`);
    expect(again.body.status).toBe("quotation_prepared");
    expect(again.body.approvals[0].status).toBe("INVALIDATED");
  });

  it("manager cannot approve their own submission", async () => {
    await manager.post(`/bids/${bidId}/submit`).send({});
    expect((await manager.post(`/bids/${bidId}/approve`).send({})).status).toBe(403);
    expect((await superA.post(`/bids/${bidId}/approve`).send({ acknowledgeWarnings: true })).status).toBe(201);
  });

  it("other tenants cannot see anything", async () => {
    expect((await superB.get(`/bids/${bidId}`)).status).toBe(404);
    expect((await superB.get(`/rfqs/${rfqId}`)).status).toBe(404);
    expect((await superB.get(`/companies/${clientId}`)).status).toBe(404);
    expect((await superB.get("/bids")).body).toHaveLength(0);
    expect((await superB.get("/dashboard")).body.bids.total).toBe(0);
  });

  it("dashboards show real numbers per level", async () => {
    const s = (await superA.get("/dashboard")).body;
    expect(s.bids.total).toBe(1);
    expect(s.capacity.managerWorkspaces).toEqual({ allocated: 1, used: 1 });
    const m = (await manager.get("/dashboard")).body;
    expect(m.teamWorkload.map((t: { name: string }) => t.name)).toContain("Eli Exec");
    const e = (await exec.get("/dashboard")).body;
    expect(e.myWork.assignedRfqs).toHaveLength(1);
    expect(e.values.expectedProfit).toBeNull();
  });
});

describe("Inheritance: switching things off higher up", () => {
  it("console disabling a feature removes it from every workspace at once", async () => {
    await owner.patch("/console/features/rfqs").send({ enabled: false });
    expect((await exec.get("/rfqs")).status).toBe(403);
    expect((await superA.get("/rfqs")).status).toBe(403);
    await owner.patch("/console/features/rfqs").send({ enabled: true });
    await new Promise((r) => setTimeout(r, 10));
  });

  it("super workspace locking a feature blocks the executive", async () => {
    const ws = (await superA.get("/workspace/workspaces")).body.find((w: { id: string }) => w.id === execWs);
    const grants = { ...ws.grants, bids: { level: "edit", visibility: "locked" } };
    expect((await superA.patch(`/workspace/workspaces/${execWs}`).send({ grants })).status).toBe(200);
    const r = await exec.get("/bids");
    expect(r.status).toBe(403);
    expect(r.body.message).toMatch(/Locked by your Super Workspace/);
  });

  it("suspending a client signs everyone out", async () => {
    await owner.patch(`/console/clients/${tenantB.id}`).send({ status: "SUSPENDED", reason: "test" });
    expect((await superB.get("/auth/me")).status).toBe(401);
  });
});

describe("Security basics", () => {
  it("locks an account after repeated failures", async () => {
    const a = agent(app);
    for (let i = 0; i < 5; i++) await a.post("/auth/login").send({ email: "maya@acme.test", password: "wrong" });
    const r = await a.post("/auth/login").send({ email: "maya@acme.test", password: "N3w!Secure-Pass" });
    expect(r.status).toBe(401);
    expect(r.body.message).toMatch(/Too many failed attempts/);
    expect((await superA.post(`/workspace/users/${managerUserId}/unlock`).send({})).status).toBe(201);
  });

  it("audit records cannot be changed or deleted", async () => {
    await expect(prisma.$executeRawUnsafe(`DELETE FROM "AuditLog"`)).rejects.toThrow(/append-only/);
    await expect(prisma.$executeRawUnsafe(`UPDATE "AuditLog" SET action = 'x'`)).rejects.toThrow(/append-only/);
  });

  it("MFA setup requires a valid code", async () => {
    const s = await manager.post("/auth/mfa/setup").send({});
    expect(s.body.otpauthUrl).toContain("otpauth://");
    expect((await manager.post("/auth/mfa/confirm").send({ code: "000000" })).status).toBe(400);
  });
});
