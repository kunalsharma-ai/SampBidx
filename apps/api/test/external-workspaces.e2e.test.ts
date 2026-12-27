import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { sha256 } from "../src/common/crypto";
import { resetRateLimits } from "../src/common/ratelimit";
import { agent, giveTeam, makeApp, resetDb, setupConsole, signIn } from "./helpers";

/** Client and Vendor Workspaces from the first account to the confirmed award, and everything one workspace must never see of another. All names and prices are invented. */
type A = ReturnType<typeof agent>; type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const prisma = new PrismaClient(); let app: INestApplication, sup: A, ex: A, member: A, other: A, owner: A, tenantId = "", team = "", exId = "";
const ok = <T = Obj>(r: { status: number; body: unknown }, status = 200) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body as T; };
const day = (n: number) => new Date(Date.now() + n * 86_400_000), ymd = (n: number) => day(n).toISOString().slice(0, 10);
const FIRST = "Kx7#vRq2!mTz9-Lw", NEXT = "Wd4&hYs8?pBn3-Jc", CLIENT_MODULES = ["rfqs", "quotations", "projects", "messages", "team"], VENDOR_MODULES = ["rfqs", "quotations", "awards", "messages", "team"];
type Space = { id: string; code: string; url: string; slug: string; personId: string; username: string };
const open = async (side: "clients" | "vendors", company: string, x: Obj = {}, by = sup): Promise<Space> => {
  const { person, ...rest } = x, r = ok(await by.post(`/external/${side}/workspaces`).send({ name: `${company} workspace`, contactName: `${company} Lead`, contactEmail: `lead@${company.toLowerCase().replace(/\W/g, "")}.example`, company: { name: company, country: "GB", industry: "Beverages" }, modules: side === "clients" ? CLIENT_MODULES : VENDOR_MODULES, person: { username: "lead.person", preset: "OWNER", password: FIRST, ...person }, ...rest }), 201);
  return { ...(r as Space), slug: (r.url as string).split("/").pop()! };
};
/** Signs in and chooses the own password when that is asked for. */
const enter = async (slug: string, username = "lead.person", password = FIRST, next = NEXT) => { const a = agent(app), r = ok(await a.post(`/ext/${slug}/login`).send({ username, password })); if (r.stage === "PASSWORD_CHANGE") ok(await a.post(`/ext/${slug}/password`).send({ currentPassword: password, newPassword: next })); return a; };
const LINES = { lines: [{ id: "l-1", label: "Completes", component: "quantitative", country: "GB", quantity: "200", method: "manual", value: "10" }], discounts: [], charges: [], taxes: [] };
const request = (x: Obj = {}) => ({ title: "Snack habits study", description: "Who eats which snacks, and when", countries: ["GB"], sampleSize: 200, loi: 12, ir: 40, budget: "9000", currency: "USD", quoteBy: ymd(5), deliveryBy: ymd(40), ...x });
let zen: Space, orb: Space, pan: Space, fie: Space, z: A, o: A, p: A, f: A, rfqId = "", bidId = "", vbid = "", vrq = "";
const base = (s: Space, side: "client" | "vendor") => `/ext/${s.slug}/${side}`;

beforeAll(async () => {
  await resetDb(); const r = await makeApp(); app = r.app; owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const features = (await owner.get("/console/features")).body.filter((x: Obj) => x.implemented).map((x: Obj) => x.key), plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features })).body;
  const org = async (slug: string) => { const c = (await owner.post("/console/clients").send({ name: `${slug} Org`, slug, planId: plan.id, admin: { name: "Rita Admin", email: `rita@${slug}.example` } })).body; return { id: c.client.id as string, s: await signIn(app, c.admin.username, null) }; };
  const a = await org("space-org"); sup = a.s; tenantId = a.id; other = (await org("else-org")).s; team = (await sup.post("/org/teams").send({ name: "Ops" })).body.id;
  const person = async (name: string) => { const c = (await sup.post("/org/users").send({ name, email: `${name.split(" ")[0].toLowerCase()}@space.example`, workspaceId: team, role: "MEMBER" })).body; return { id: c.id ?? (await prisma.user.findFirstOrThrow({ where: { name, tenantId } })).id, a: await signIn(app, c.username, null) }; };
  const e = await person("Eddie Exec"); ex = e.a; exId = e.id; member = (await person("Mona Member")).a;
  await giveTeam(sup, team, { client_workspaces: { level: "view", visibility: "visible" }, vendor_workspaces: { level: "view", visibility: "visible" }, external_release: { level: "edit", visibility: "visible" }, bids: { level: "edit", visibility: "visible" }, vendors: { level: "view", visibility: "visible" }, view_costs: { level: "view", visibility: "visible" }, vendor_pricing: { level: "edit", visibility: "visible" }, view_selling: { level: "view", visibility: "visible" } }).then((x) => { if (x.status >= 300) throw new Error(JSON.stringify(x.body)); });
}, 90_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("Workspaces and credentials", () => {
  it("opens workspaces with their own ID, address and account, and checks the form", async () => {
    expect((await sup.post("/external/clients/workspaces").send({ name: "X", modules: [] })).status).toBe(400);
    expect((await sup.post("/external/clients/workspaces").send({ name: "Weak", contactName: "Any Person", contactEmail: "any@weak.example", company: { name: "Weak Co" }, modules: ["rfqs"], person: { username: "any.one", password: "short" } })).status).toBe(400); expect(await prisma.company.count({ where: { name: "Weak Co" } })).toBe(0);
    zen = await open("clients", "Zenith Beverages", { managerId: exId }); orb = await open("clients", "Orbit Foods", { managerId: exId }); pan = await open("vendors", "PanelWorks"); fie = await open("vendors", "FieldNet");
    expect(zen.code).toMatch(/^CW-\d{4}-0001$/); expect(pan.code).toMatch(/^VW-\d{4}-0001$/); expect(zen.url).toMatch(/\/client-workspace\/zenith-beverages-[a-z0-9]{10}$/); expect(zen.slug).not.toBe(orb.slug);
    const c = await prisma.externalWorkspace.findUniqueOrThrow({ where: { id: zen.id } }); expect((await sup.post("/external/clients/workspaces").send({ name: "Again", contactName: "Any Person", contactEmail: "any@zen.example", companyId: c.companyId, modules: ["rfqs"], person: { username: "any.one", password: FIRST } })).status).toBe(409);
  });
  it("never stores or shows a password again", async () => {
    const u = await prisma.externalUser.findFirstOrThrow({ where: { workspaceId: zen.id } }); expect(u.passwordHash).toMatch(/^\$argon2/); expect(JSON.stringify([ok(await sup.get(`/external/clients/workspaces/${zen.id}`)), ok(await sup.get(`/external/clients/workspaces/${zen.id}/activity`))])).not.toMatch(/argon2|Kx7#|passwordHash|SecretEnc/);
    const made = ok(await sup.post(`/external/clients/people/${orb.personId}/password`).send({ generate: true })); expect(made.password.length).toBeGreaterThan(11); expect(JSON.stringify(await prisma.auditLog.findMany({ where: { entityId: orb.id } }), (_, v) => (typeof v === "bigint" ? String(v) : v))).not.toContain(made.password);
    ok(await sup.post(`/external/clients/people/${orb.personId}/password`).send({ password: FIRST }));
  });
  it("asks for an own password at the first sign-in and lets nothing else happen before", async () => {
    const a = agent(app); expect((await a.post(`/ext/${zen.slug}/login`).send({ username: "lead.person", password: "wrong" })).status).toBe(401);
    expect(ok(await a.post(`/ext/${zen.slug}/login`).send({ username: "lead.person", password: FIRST })).stage).toBe("PASSWORD_CHANGE"); expect((await a.get(`${base(zen, "client")}/overview`)).status).toBe(403);
    expect((await a.post(`/ext/${zen.slug}/password`).send({ currentPassword: FIRST, newPassword: FIRST })).status).toBe(400); ok(await a.post(`/ext/${zen.slug}/password`).send({ currentPassword: FIRST, newPassword: NEXT })); ok(await a.get(`${base(zen, "client")}/overview`)); z = a;
    [o, p, f] = await Promise.all([enter(orb.slug), enter(pan.slug), enter(fie.slug)]); const me = ok(await z.get(`/ext/${zen.slug}/me`)); expect(me).toMatchObject({ company: { name: "Zenith Beverages" }, workspace: { code: zen.code }, manager: { name: "Eddie Exec" } });
  });
  it("keeps the door closed for the organisation's own accounts, and the organisation's doors closed for workspaces", async () => {
    expect((await sup.get(`${base(zen, "client")}/overview`)).status).toBe(401); for (const path of ["/bids", "/rfqs", "/org/users", "/external/overview", "/vendor-quotes", "/auth/me"]) for (const a of [z, p]) expect((await a.get(path)).status, path).toBe(401);
  });
  it("sends a forgotten password a link that works once", async () => {
    const u = await prisma.externalUser.findFirstOrThrow({ where: { workspaceId: orb.id } }), token = "wt_test-token-for-orbit-0001"; await prisma.externalToken.create({ data: { userId: u.id, kind: "RESET", tokenHash: sha256(token), expiresAt: day(1) } }); const a = agent(app);
    ok(await a.post(`/ext/${orb.slug}/password/forgot`).send({ username: "nobody.here" })); expect((await a.post(`/ext/${zen.slug}/password/open`).send({ token })).status).not.toBe(200); ok(await a.post(`/ext/${orb.slug}/password/open`).send({ token })); ok(await a.post(`/ext/${orb.slug}/password/choose`).send({ token, newPassword: "Nm5%kLe7!gTr2-Vx" }));
    expect((await a.post(`/ext/${orb.slug}/password/choose`).send({ token, newPassword: "Nm5%kLe7!gTr2-Vy" })).status).toBeGreaterThanOrEqual(400); expect((await o.get(`/ext/${orb.slug}/me`)).status).toBe(401); o = await enter(orb.slug, "lead.person", "Nm5%kLe7!gTr2-Vx");
  });
  it("pauses an account after many wrong passwords", async () => {
    ok(await sup.post(`/external/clients/workspaces/${orb.id}/people`).send({ name: "Guess Me", email: "guess@orbit.example", username: "guess.me", preset: "VIEWER", password: FIRST }), 201); const a = agent(app); for (let i = 0; i < 5; i++) await a.post(`/ext/${orb.slug}/login`).send({ username: "guess.me", password: "nope" }); const r = await a.post(`/ext/${orb.slug}/login`).send({ username: "guess.me", password: FIRST }); expect(r.status).toBe(401); expect(r.body.message).toMatch(/Too many/);
    const l = ok(await sup.get(`/external/clients/workspaces/${orb.id}/logins`)); expect(l.logins.filter((x: Obj) => !x.success).length).toBeGreaterThan(4); resetRateLimits();
  });
});

describe("Several people of one company", () => {
  let fin: A, finId = "";
  it("gives each person an own account and no more than the giver has", async () => {
    const r = ok(await z.post(`/ext/${zen.slug}/team`).send({ name: "Fiona Finance", email: "fiona@zenith.example", username: "fiona", preset: "FINANCE", password: FIRST }), 201); finId = r.id; fin = await enter(zen.slug, "fiona");
    expect((await fin.get(`${base(zen, "client")}/requests`)).status).toBe(403); expect((await fin.get(`/ext/${zen.slug}/team`)).status).toBe(403); ok(await fin.get(`${base(zen, "client")}/quotations`)); expect((await fin.post(`${base(zen, "client")}/requests`).send(request())).status).toBe(403);
    const mgr = ok(await z.post(`/ext/${zen.slug}/team`).send({ name: "Tina Team", email: "tina@zenith.example", username: "tina", preset: "VIEWER", permissions: ["rfq.view", "team.manage"], password: FIRST }), 201); expect(mgr.id).toBeTruthy(); const t = await enter(zen.slug, "tina");
    expect((await t.post(`/ext/${zen.slug}/team`).send({ name: "Too Much", email: "too@zenith.example", username: "too.much", preset: "OWNER", password: FIRST })).status).toBe(403); expect((await t.post(`/ext/${zen.slug}/team/${zen.personId}/password`).send({ generate: true })).status).toBe(403); expect((await t.put(`/ext/${zen.slug}/team/${zen.personId}`).send({ name: "Lead", email: "evil@else.example", username: "lead.person", permissions: [] })).status).toBe(403);
  });
  it("does not reach people of another workspace", async () => { for (const r of [await z.post(`/ext/${zen.slug}/team/${orb.personId}/lock`).send({}), await z.put(`/ext/${zen.slug}/team/${orb.personId}`).send({ name: "Any One", email: "a@b.example", username: "any.one" }), await other.post(`/external/clients/people/${zen.personId}/password`).send({ generate: true }), await sup.post(`/external/vendors/people/${zen.personId}/lock`).send({})]) expect(r.status).toBe(404); });
  it("locks, unlocks and removes an account at once", async () => {
    ok(await z.post(`/ext/${zen.slug}/team/${finId}/lock`).send({})); expect((await fin.get(`/ext/${zen.slug}/me`)).status).toBe(401); expect((await agent(app).post(`/ext/${zen.slug}/login`).send({ username: "fiona", password: NEXT })).status).toBe(401); ok(await sup.post(`/external/clients/people/${finId}/unlock`).send({})); fin = await enter(zen.slug, "fiona", NEXT); ok(await z.post(`/ext/${zen.slug}/team/${finId}/remove`).send({})); expect((await fin.get(`/ext/${zen.slug}/me`)).status).toBe(401);
  });
});

describe("A request of a client becomes a bid", () => {
  it("keeps an incomplete draft and refuses an incomplete request", async () => {
    const d = ok(await z.post(`${base(zen, "client")}/drafts`).send({ title: "Half a request" }), 201); expect(ok(await z.get(`${base(zen, "client")}/drafts/${d.id}`)).data.title).toBe("Half a request"); expect((await o.get(`${base(orb, "client")}/drafts/${d.id}`)).status).toBe(404); expect((await z.post(`${base(zen, "client")}/requests`).send({ title: "Half a request" })).body.fields.length).toBeGreaterThan(1);
    expect((await z.post(`${base(zen, "client")}/requests`).send(request({ quoteBy: ymd(-3) }))).status).toBe(400); const r = ok(await z.post(`${base(zen, "client")}/requests`).send(request({ draftId: d.id })), 201); rfqId = r.id; expect(r.ref).toMatch(/^BID-/); expect((await z.post(`${base(zen, "client")}/requests`).send(request({ draftId: d.id }))).status).toBe(409);
  });
  it("shows it inside, to the account manager, with the source and a notice", async () => {
    const r = await prisma.rfq.findUniqueOrThrow({ where: { id: rfqId }, include: { bids: true } }); expect(r).toMatchObject({ source: "CLIENT_WORKSPACE", extWorkspaceId: zen.id, assigneeId: exId }); expect(await prisma.rfq.count({ where: { tenantId, title: "Snack habits study" } })).toBe(1); expect(JSON.stringify(ok(await ex.get(`/rfqs/${rfqId}`)))).toContain("Snack habits study");
    expect(await prisma.notification.count({ where: { userId: exId, type: "external.rfq" } })).toBe(1); ok(await o.post(`${base(orb, "client")}/requests`).send(request({ title: "Orbit's own study" })), 201);
  });
  it("shows it to nobody of another client", async () => {
    expect((await o.get(`${base(orb, "client")}/requests/${rfqId}`)).status).toBe(404); expect(JSON.stringify(ok(await o.get(`${base(orb, "client")}/requests`)))).not.toContain("Snack habits"); expect((await o.get(`/ext/${zen.slug}/client/requests`)).status).toBe(401); expect((await z.get(`${base(zen, "client").replace("/client", "/vendor")}/requests`)).status).toBe(404);
    const cookie = (await prisma.externalSession.findFirst({ where: { user: { workspaceId: orb.id }, revokedAt: null } }))!; expect(cookie).toBeTruthy();
  });
  it("carries files, and only within the workspace", async () => {
    const file = ok(await z.post(`/ext/${zen.slug}/files`).send({ name: "brief.txt", mime: "text/plain", dataBase64: Buffer.from("secret brief").toString("base64") }), 201), r = ok(await z.post(`${base(zen, "client")}/requests`).send(request({ title: "Study with a file", documents: [{ id: file.id, name: "brief.txt", kind: "brief" }] })), 201);
    ok(await z.get(`/ext/${zen.slug}/files/${file.id}`)); expect((await o.get(`/ext/${orb.slug}/files/${file.id}`)).status).toBe(404); expect((await p.get(`/ext/${pan.slug}/files/${file.id}`)).status).toBe(404); ok(await ex.get(`/files/${file.id}`)); expect((await other.get(`/files/${file.id}`)).status).toBeGreaterThanOrEqual(403); expect((await o.post(`${base(orb, "client")}/requests`).send(request({ title: "Stolen file", documents: [{ id: file.id, name: "x", kind: "brief" }] }))).status).toBe(400);
    expect(ok(await z.get(`${base(zen, "client")}/requests/${r.id}`)).files).toHaveLength(1);
  });
  it("talks in both directions and closes open questions", async () => {
    ok(await ex.post(`/external/clients/workspaces/${zen.id}/messages`).send({ text: "Which age group?", rfqId, needsAnswer: true }), 201); expect(ok(await z.get(`${base(zen, "client")}/requests/${rfqId}`)).state).toBe("CLARIFY"); ok(await z.post(`/ext/${zen.slug}/messages`).send({ text: "18 to 45", rfqId }), 201); expect(ok(await z.get(`${base(zen, "client")}/requests/${rfqId}`)).state).not.toBe("CLARIFY"); expect(ok<Obj[]>(await ex.get(`/external/clients/workspaces/${zen.id}/messages`)).length).toBe(2);
    expect(ok<Obj[]>(await o.get(`/ext/${orb.slug}/messages`))).toHaveLength(0); expect((await o.post(`/ext/${orb.slug}/messages`).send({ text: "Hello", rfqId })).status).toBe(404);
  });
});

describe("A quotation reaches the client only when it is released", () => {
  let first = "";
  const approve = async (again = false) => { ok(await ex.put(`/bids/${bidId}/pricing`).send(LINES)); if (again) ok(await ex.post(`/bids/${bidId}/status`).send({ to: "quotation_prepared" }), 201); ok(await ex.post(`/bids/${bidId}/submit`).send({}), 201); if ((await sup.get(`/bids/${bidId}`)).body.status === "approval_pending") ok(await sup.post(`/bids/${bidId}/approve`).send({ acknowledgeWarnings: true }), 201); };
  it("prepares and approves it inside", async () => {
    const b = await prisma.bid.findFirst({ where: { rfqId } }); bidId = b?.id ?? ok(await ex.post("/bids").send({ title: "Snack habits study", clientId: (await prisma.externalWorkspace.findUniqueOrThrow({ where: { id: zen.id } })).companyId, category: "quantitative", currency: "USD", rfqId, countries: ["GB"] }), 201).id; await prisma.bid.update({ where: { id: bidId }, data: { currency: "USD", validUntil: day(30) } }); await approve();
    expect(ok<Obj[]>(await z.get(`${base(zen, "client")}/quotations`))).toHaveLength(0);
  });
  it("waits for a Bid Manager when a Bid Executive sends it and nobody approved these prices", async () => {
    await prisma.approval.updateMany({ where: { bidId }, data: { decidedById: null } }); const r = ok(await ex.post(`/external/bids/${bidId}/release`).send({ note: "As discussed", assumptions: "Adults only" })); expect(r.status).toBe("PENDING"); expect(ok<Obj[]>(await z.get(`${base(zen, "client")}/quotations`))).toHaveLength(0);
    const [w] = ok<Obj[]>(await sup.get("/external/releases?status=PENDING")); expect((await ex.post(`/external/releases/${w.id}/approve`).send({})).status).toBe(403); ok(await sup.post(`/external/releases/${w.id}/return`).send({ note: "Say who pays the taxes" })); ok(await ex.post(`/external/bids/${bidId}/release`).send({ assumptions: "Adults only", exclusions: "Taxes" })); const [again] = ok<Obj[]>(await sup.get("/external/releases?status=PENDING")); ok(await sup.post(`/external/releases/${again.id}/approve`).send({}));
    expect((await prisma.bid.findUniqueOrThrow({ where: { id: bidId } })).status).toBe("quotation_sent");
  });
  it("shows the client prices and terms, and nothing of the inside", async () => {
    const [q] = ok<Obj[]>(await z.get(`${base(zen, "client")}/quotations`)); first = q.id; const d = await z.get(`${base(zen, "client")}/quotations/${q.id}`); expect(d.status).toBe(200); expect(JSON.stringify(d.body)).not.toMatch(/margin|markup|unitCost|vendorId|costing/i); expect(d.body.can).toMatchObject({ decide: true }); const pdf = await z.get(`${base(zen, "client")}/quotations/${q.id}/pdf`); expect(pdf.headers["content-type"]).toContain("pdf");
    expect((await o.get(`${base(orb, "client")}/quotations/${q.id}`)).status).toBe(404); expect((await o.post(`${base(orb, "client")}/quotations/${q.id}/answer`).send({ answer: "ACCEPT", agree: true, number: d.body.number })).status).toBe(404);
  });
  it("records a hold, a revision and a new version, and refuses the old one", async () => {
    const n = ok(await z.get(`${base(zen, "client")}/quotations/${first}`)).number; ok(await z.post(`${base(zen, "client")}/quotations/${first}/answer`).send({ answer: "HOLD", number: n })); expect((await prisma.bid.findUniqueOrThrow({ where: { id: bidId } })).status).toBe("on_hold");
    expect((await z.post(`${base(zen, "client")}/quotations/${first}/answer`).send({ answer: "REVISION", number: n })).status).toBe(400); ok(await z.post(`${base(zen, "client")}/quotations/${first}/answer`).send({ answer: "REVISION", note: "Please add 50 completes", number: n })); expect((await prisma.bid.findUniqueOrThrow({ where: { id: bidId } })).status).toBe("negotiation"); expect(ok(await z.get(`${base(zen, "client")}/requests/${rfqId}`)).state).toBe("REVISING");
    LINES.lines[0].quantity = "250"; const st = await ex.post(`/bids/${bidId}/status`).send({ to: "revised", note: "More completes" }); expect(st.status, JSON.stringify(st.body)).toBeLessThan(300); await approve(true); ok(await sup.post(`/external/bids/${bidId}/release`).send({})); const [q] = ok<Obj[]>(await z.get(`${base(zen, "client")}/quotations`)); expect(q.id).not.toBe(first); expect(q.number).toBeGreaterThan(n); expect((await z.post(`${base(zen, "client")}/quotations/${first}/answer`).send({ answer: "ACCEPT", agree: true, number: n })).status).toBe(409); first = q.id;
  });
  it("records who accepted, when and what, and moves the bid", async () => {
    const q = ok(await z.get(`${base(zen, "client")}/quotations/${first}`)); expect((await z.post(`${base(zen, "client")}/quotations/${first}/answer`).send({ answer: "ACCEPT", number: q.number })).status).toBe(400); ok(await z.post(`${base(zen, "client")}/quotations/${first}/answer`).send({ answer: "ACCEPT", agree: true, number: q.number }));
    const r = await prisma.externalRelease.findUniqueOrThrow({ where: { id: first } }); expect(r).toMatchObject({ response: "ACCEPTED", respondedName: "Zenith Beverages Lead" }); expect(r.respondedAt).toBeTruthy(); expect((await prisma.bid.findUniqueOrThrow({ where: { id: bidId } })).status).toMatch(/won|converted/); expect(ok<Obj[]>(await z.get(`${base(zen, "client")}/projects`))).toHaveLength(1);
    expect((await z.post(`${base(zen, "client")}/quotations/${first}/answer`).send({ answer: "REJECT", note: "No", number: q.number })).status).toBe(409); expect(ok(await z.get(`${base(zen, "client")}/overview`)).counts).toMatchObject({ received: 1, waiting: 0 });
  });
});

describe("Vendors quote in their workspace", () => {
  const inv: Record<string, string> = {}, form = { fields: { totalDays: "optional", feasibility: "optional" }, ways: ["COUNTRY", "LINES", "TOTAL"], documents: "optional" }, answer = (cpi: string) => ({ answer: { currency: "USD", way: "COUNTRY", lines: [{ country: "GB", cpi }], fields: {} }, key: `key-${Math.random().toString(36).slice(2, 12)}` });
  const quote = async (a: A, s: Space, id: string, cpi: string) => { await a.post(`${base(s, "vendor")}/requests/${id}/confirm`).send({ company: "Any Company", contact: "Any Person", email: "any@vendor.example" }); return ok(await a.post(`${base(s, "vendor")}/requests/${id}/submit`).send(answer(cpi))); };
  it("sends a request to workspaces, after approval when an Executive asks", async () => {
    const c = (await prisma.externalWorkspace.findUniqueOrThrow({ where: { id: zen.id } })).companyId; vbid = ok(await ex.post("/bids").send({ title: "Second snack study", clientId: c, category: "quantitative", currency: "USD", countries: ["GB"] }), 201).id;
    vrq = ok(await sup.post(`/bids/${vbid}/vendor-pricing/requests`).send({ vendorIds: [], openToLinks: true, title: "Snack study fieldwork", brief: "Online interviews about snacks", requirements: [{ country: "GB", sampleSize: 200, loi: 12, ir: 40 }], deadline: day(6).toISOString(), form }), 201).requestId;
    expect(ok<Obj[]>(await p.get(`${base(pan, "vendor")}/requests`))).toHaveLength(0); const all = ok(await sup.get(`/external/requests/${vrq}`)); expect(all.items).toHaveLength(2);
    expect((await sup.post(`/external/requests/${vrq}/send`).send({ workspaceIds: [pan.id], note: "For Zenith Beverages" })).status).toBe(400);
    const asked = ok(await ex.post(`/external/requests/${vrq}/send`).send({ workspaceIds: [pan.id] })); expect(asked).toMatchObject({ sent: 0, waiting: 1 }); expect(ok<Obj[]>(await p.get(`${base(pan, "vendor")}/requests`))).toHaveLength(0); const w = ok<Obj[]>(await sup.get("/external/releases?status=PENDING")).find((x) => x.kind === "VENDOR_RFQ")!; ok(await sup.post(`/external/releases/${w.id}/approve`).send({}));
    expect(ok(await sup.post(`/external/requests/${vrq}/send`).send({ workspaceIds: [pan.id, fie.id] }))).toMatchObject({ sent: 1, skipped: ["PanelWorks"] }); const [a] = ok<Obj[]>(await p.get(`${base(pan, "vendor")}/requests`)), [b] = ok<Obj[]>(await f.get(`${base(fie, "vendor")}/requests`)); expect(a.state).toBe("NEW"); inv.pan = a.id; inv.fie = b.id; expect(a.id).not.toBe(b.id);
    expect(ok(await p.get(`${base(pan, "vendor")}/overview`)).counts).toMatchObject({ received: 1, fresh: 1 }); expect(await prisma.externalNotice.count({ where: { user: { workspaceId: pan.id }, kind: "request" } })).toBe(1);
  });
  it("tells the vendor nothing about the client or other vendors, and opens only own requests", async () => {
    const r = await p.get(`${base(pan, "vendor")}/requests/${inv.pan}`); ok(r); expect(JSON.stringify(r.body)).not.toMatch(/Zenith|FieldNet|"rank"|score|evalStatus/i); for (const x of [await p.get(`${base(pan, "vendor")}/requests/${inv.fie}`), await p.post(`${base(pan, "vendor")}/requests/${inv.fie}/submit`).send(answer("1")), await p.post(`${base(pan, "vendor")}/requests/${inv.fie}/decline`).send({ reason: "Not ours" })]) expect(x.status).toBe(404);
  });
  it("accepts, saves a draft, sends and revises a quotation, and keeps every version", async () => {
    ok(await p.post(`${base(pan, "vendor")}/requests/${inv.pan}/acknowledge`).send({})); expect(ok(await p.get(`${base(pan, "vendor")}/requests/${inv.pan}`)).state).toBe("CONSIDERING"); ok(await p.put(`${base(pan, "vendor")}/requests/${inv.pan}/draft`).send({ answer: answer("5").answer })); expect(ok(await p.get(`${base(pan, "vendor")}/requests/${inv.pan}`)).state).toBe("DRAFTING");
    expect((await quote(p, pan, inv.pan, "5.50")).code).toMatch(/^VQ-/); ok(await sup.post(`/vendor-quotes/${vrq}/invites/${inv.pan}/revision`).send({ note: "Please check your price again", until: day(4) })); expect(ok(await p.get(`${base(pan, "vendor")}/requests/${inv.pan}`)).state).toBe("REVISION"); expect((await quote(p, pan, inv.pan, "5.10")).version).toBe(2); await quote(f, fie, inv.fie, "4.80"); const q = ok<Obj[]>(await p.get(`${base(pan, "vendor")}/quotations`)); expect(q[0].all).toHaveLength(2); expect(q[0].state).toBe("REVISED"); expect(JSON.stringify(q)).not.toContain("4.80");
  });
  it("shortlists, asks and awards; the others are marked and keep their quotation", async () => {
    ok(await sup.post(`/vendor-quotes/${vrq}/invites/${inv.pan}/evaluate`).send({ kind: "SHORTLISTED" })); expect(ok(await p.get(`${base(pan, "vendor")}/requests/${inv.pan}`)).state).toBe("SHORTLISTED"); ok(await sup.post(`/vendor-quotes/${vrq}/messages`).send({ inviteIds: [inv.pan], note: "Can you start in May?" })); expect(ok(await p.get(`${base(pan, "vendor")}/overview`)).counts.clarifications).toBe(1); ok(await p.post(`${base(pan, "vendor")}/requests/${inv.pan}/message`).send({ note: "Yes" }));
    const mine = ok(await sup.get(`/external/requests/${vrq}`)).items.find((x: Obj) => x.id === pan.id), body = { quoteId: mine.quotation.id, reason: "Best experience", terms: "50% in advance", instructions: "Start on Monday", startAt: day(10), deliveryAt: day(30) };
    expect((await ex.post(`/external/invites/${inv.pan}/award`).send(body)).status).toBe(403); expect((await sup.post(`/external/invites/${inv.pan}/award`).send({ ...body, terms: "Zenith pays" })).status).toBe(400); const a = ok(await sup.post(`/external/invites/${inv.pan}/award`).send(body)); expect(a.ref).toMatch(/^AWD-\d{4}-0001$/); expect((await sup.post(`/external/invites/${inv.pan}/award`).send(body)).status).toBe(409);
    const [w] = ok<Obj[]>(await p.get(`${base(pan, "vendor")}/awards`)); expect(w.data).toMatchObject({ terms: "50% in advance", quote: { version: 2 } }); expect((await p.post(`${base(pan, "vendor")}/awards/${w.id}/acknowledge`).send({})).status).toBe(400); expect((await f.post(`${base(fie, "vendor")}/awards/${w.id}/acknowledge`).send({ agree: true })).status).toBe(404); ok(await p.post(`${base(pan, "vendor")}/awards/${w.id}/acknowledge`).send({ agree: true })); expect(ok(await p.get(`${base(pan, "vendor")}/requests/${inv.pan}`)).state).toBe("AWARDED");
    const lost = ok(await f.get(`${base(fie, "vendor")}/requests/${inv.fie}`)); expect(lost.state).toBe("REJECTED"); expect(lost.quotes).toHaveLength(1); expect(JSON.stringify(lost)).not.toMatch(/PanelWorks|AWD-/); expect(ok<Obj[]>(await f.get(`${base(fie, "vendor")}/awards`))).toHaveLength(0);
  });
  it("takes the award back with the selection", async () => {
    ok(await sup.post(`/vendor-quotes/${vrq}/unselect`).send({ reason: "Client changed the plan" })); expect((await prisma.externalAward.findFirstOrThrow({ where: { workspaceId: pan.id } })).status).toBe("CANCELLED"); expect(ok(await p.get(`${base(pan, "vendor")}/requests/${inv.pan}`)).state).not.toBe("AWARDED");
  });
});

describe("Control", () => {
  it("lists, filters, sorts, counts and exports", async () => {
    expect(ok(await sup.get("/external/clients/workspaces?q=zenith")).items.map((x: Obj) => x.code)).toEqual([zen.code]); expect(ok(await sup.get("/external/vendors/workspaces?sort=name&pageSize=5&page=1")).items[0].company.name).toBe("FieldNet"); const r = await sup.get("/external/clients/export?format=csv"); expect(r.text).toContain(zen.code); const v = ok(await sup.get("/external/overview")); expect(v.clients).toMatchObject({ total: 2, active: 2, decided: 1 }); expect(v.vendors).toMatchObject({ total: 2, requests: 2, quotations: 2 }); ok(await sup.get(`/external/clients/workspaces/${zen.id}/records`)); ok(await sup.get(`/external/vendors/workspaces/${pan.id}/records`));
  });
  it("holds people inside to their rights, and other organisations out", async () => {
    expect((await ex.post("/external/clients/workspaces").send({ name: "No right" })).status).toBe(403); expect((await member.post(`/external/clients/people/${zen.personId}/password`).send({ generate: true })).status).toBe(403); expect((await member.post(`/external/clients/workspaces/${zen.id}/revoke`).send({ reason: "Just because" })).status).toBe(403); expect((await other.get(`/external/clients/workspaces/${zen.id}`)).status).toBe(404); expect(ok(await other.get("/external/clients/workspaces")).total).toBe(0); expect((await owner.get("/external/clients/workspaces")).status).toBe(403);
    expect(JSON.stringify(ok(await member.get(`/external/clients/workspaces/${zen.id}/records`)))).not.toContain("9000");
  });
  it("suspends, expires, starts later and revokes; every session ends", async () => {
    ok(await sup.post(`/external/clients/workspaces/${orb.id}/status`).send({ status: "SUSPENDED", reason: "Unpaid" })); expect((await o.get(`/ext/${orb.slug}/me`)).status).toBe(401); const a = agent(app), wrong = await a.post(`/ext/${orb.slug}/login`).send({ username: "lead.person", password: "bad" }); expect(wrong.body.message).not.toMatch(/paused/); expect((await a.post(`/ext/${orb.slug}/login`).send({ username: "lead.person", password: "Nm5%kLe7!gTr2-Vx" })).body.message).toMatch(/paused/); ok(await sup.post(`/external/clients/workspaces/${orb.id}/status`).send({ status: "ACTIVE" })); o = await enter(orb.slug, "lead.person", "Nm5%kLe7!gTr2-Vx");
    await prisma.externalWorkspace.update({ where: { id: orb.id }, data: { expiresAt: day(-1) } }); expect((await o.get(`/ext/${orb.slug}/me`)).body.message).toMatch(/expired/); await prisma.externalWorkspace.update({ where: { id: orb.id }, data: { expiresAt: null, startsAt: day(3) } }); expect((await a.post(`/ext/${orb.slug}/login`).send({ username: "lead.person", password: "Nm5%kLe7!gTr2-Vx" })).status).toBe(401); await prisma.externalWorkspace.update({ where: { id: orb.id }, data: { startsAt: null } });
    ok(await sup.post(`/external/clients/workspaces/${orb.id}/revoke`).send({ reason: "Contract ended" })); expect((await o.get(`/ext/${orb.slug}/me`)).status).toBe(401);
  });
  it("closes a module for everybody at once", async () => {
    const d = ok(await sup.get(`/external/clients/workspaces/${zen.id}`)), keep = { name: d.name, contactName: d.contactName, contactEmail: d.contactEmail, managerId: d.managerId, needsApproval: true, maxUsers: d.maxUsers, mfa: "OPTIONAL" }; ok(await sup.put(`/external/clients/workspaces/${zen.id}`).send({ ...keep, modules: ["rfqs", "messages", "team"] })); expect((await z.get(`${base(zen, "client")}/quotations`)).status).toBe(403); ok(await z.get(`${base(zen, "client")}/requests`)); ok(await sup.put(`/external/clients/workspaces/${zen.id}`).send({ ...keep, modules: CLIENT_MODULES }));
  });
  it("closes all workspaces when the Console switches the feature off", async () => {
    await prisma.tenant.update({ where: { id: tenantId }, data: { removedFeatures: ["client_workspaces"] } }); expect((await z.get(`/ext/${zen.slug}/me`)).status).toBe(401); expect((await agent(app).get(`/ext/${zen.slug}/brand?side=client`)).status).toBe(404); expect((await sup.get("/external/clients/workspaces")).status).toBe(403); ok(await p.get(`/ext/${pan.slug}/me`)); await prisma.tenant.update({ where: { id: tenantId }, data: { removedFeatures: [] } }); ok(await z.get(`/ext/${zen.slug}/me`));
  });
  it("writes everything down", async () => {
    const seen = new Set((await prisma.auditLog.findMany({ where: { tenantId, entityType: "external_workspace" }, select: { action: true } })).map((x) => x.action));
    for (const x of ["external.workspace_created", "external.password_set", "external.request_sent", "external.quotation_released", "external.quotation_accepted", "external.quotation_held", "external.quotation_submitted", "external.quotation_revised", "external.request_released", "external.project_awarded", "external.award_acknowledged", "external.workspace_suspended", "external.workspace_revoked", "external.person_locked", "external.person_added"]) expect([...seen]).toContain(x);
  });
  it("refuses in the database what the application should never try", async () => {
    const w = await prisma.externalWorkspace.findUniqueOrThrow({ where: { id: orb.id } }); await expect(prisma.externalRelease.create({ data: { tenantId, workspaceId: w.id, bidId, number: 99, status: "PENDING", hash: "x", requestedById: exId } })).rejects.toThrow(/another client/);
  });
});
