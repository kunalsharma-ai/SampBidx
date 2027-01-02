import { generateKeyPairSync, type KeyObject } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agent, CONSOLE_EMAIL, makeApp, resetDb, setupConsole, signIn } from "./helpers";
import { LISTS, manifest } from "../src/masterconsole/manifest";
import { masterKeys } from "../src/masterconsole/masterconsole.guard";
import { signRequest } from "../src/masterconsole/signing";

process.env.SYSTEM_MAIL_TRANSPORT = "memory";
const BASE = "/api/master/v1", DAY = 86400_000, SECRET = "Zanzibar chocolate tracker";
const prisma = new PrismaClient();
const pair = () => generateKeyPairSync("ed25519");
const line = (k: KeyObject) => k.export({ type: "spki", format: "der" }).toString("base64");
const { privateKey, publicKey } = pair();
type Fields = Record<string, string | number | boolean | null>;
type Page = { items: { id: string; version: string; label: string; fields: Fields; commands: string[] }[]; next: string | null; total?: number };
let app: INestApplication, off: INestApplication, console_: ReturnType<typeof agent>, sup: ReturnType<typeof agent>, clientId: string;

const token = (path: string, scope: string, o: Partial<Parameters<typeof signRequest>[0]> = {}) => signRequest({ privateKey, keyId: "k_test", app: "sampbidx", actor: { id: "m1", name: "Olive Owner" }, scope, method: "GET", path: BASE + path, body: "", ...o });
const send = (path: string, bearer?: string, to = app) => { const r = request(to.getHttpServer()).get(BASE + path); return bearer ? r.set("authorization", `Bearer ${bearer}`) : r; };
const read = async <T = Page>(path: string, scope = LISTS.find((l) => l.resource === path.slice(1).split("?")[0])?.scope ?? "connection") => { const r = await send(path, token(path, scope)); expect(r.status, `${path}: ${JSON.stringify(r.body)}`).toBe(200); return r.body as T; };
const org = async (slug: string, planId: string, x: object = {}) => { const r = await console_.post("/console/clients").send({ name: `${slug} Research`, slug, planId, contactEmail: `office@${slug}.io`, country: "DE", admin: { name: `${slug} Owner`, email: `owner@${slug}.io` }, ...x }); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body.client.id as string; };

beforeAll(async () => {
  await resetDb();
  delete process.env.MASTER_CONSOLE_KEYS;
  const first = await makeApp(); off = first.app;
  process.env.MASTER_CONSOLE_KEYS = `k_old=${line(pair().publicKey)}, k_test=${line(publicKey)}`;
  app = (await makeApp()).app;
  // The second start made a new setup code and cancelled the first one
  const { ConsoleSetupService } = await import("../src/auth/console-setup.service");
  console_ = await setupConsole(app, (await app.get(ConsoleSetupService).issueCode()) as string, "C0nsole!Secure-Pass");
  const features = (await console_.get("/console/features")).body.map((f: { key: string }) => f.key);
  const planId = (await console_.post("/console/plans").send({ name: "Growth", price: "100", billingCycle: "ANNUAL", features, limits: { users: 20, storageGb: 5 } })).body.id;
  const in_ = (d: number) => new Date(Date.now() + d * DAY).toISOString();
  clientId = await org("alpha", planId, { validUntil: in_(300) });
  await org("beta", planId, { validUntil: in_(5) });
  await org("gamma", planId, { validUntil: in_(-400), subscriptionStart: in_(-800) });
  await org("delta", planId, { trial: true });
  await console_.patch(`/console/clients/${await org("epsilon", planId)}`).send({ status: "SUSPENDED" });
  await console_.post(`/console/clients/${await org("zeta", planId)}/archive`).send({ reason: "Left us" });
  sup = await signIn(app, "owner@alpha.io", null);
  const company = await sup.post("/companies").send({ name: "Hidden Buyer Ltd", type: "CLIENT" });
  expect(company.status, JSON.stringify(company.body)).toBe(201);
  const bid = await sup.post("/bids").send({ title: SECRET, clientId: company.body.id, category: "quantitative" });
  expect(bid.status, JSON.stringify(bid.body)).toBe(201);
  expect((await sup.post("/subscription/request").send({ kind: "QUOTATION" })).status).toBe(200);
  // Older help tickets are not account requests, and their text belongs to the client
  await prisma.supportTicket.create({ data: { tenantId: clientId, subject: "Old help ticket", createdById: "x" } });
  await prisma.siteEnquiry.createMany({ data: Array.from({ length: 30 }, (_, i) => ({ kind: "DEMO", name: `Visitor ${i}`, email: `v${i}@site.test`, subject: "Demo", message: "Please show me", country: "IN", createdAt: new Date(Date.now() - i * 1000) })) });
  await prisma.siteEnquiry.create({ data: { kind: "SALES", name: "Spammer", email: "s@site.test", subject: "Buy", message: "Buy", status: "SPAM" } });
  await prisma.registration.create({ data: { ref: "R-1", status: "PENDING_APPROVAL", requestedLevel: "super", email: "new@firm.test", name: "Nina New", companyName: "New Firm", passwordHash: "never-shown" } });
}, 90_000);
afterAll(async () => { delete process.env.MASTER_CONSOLE_KEYS; delete process.env.CONSOLE_ALLOWED_IPS; delete process.env.SYSTEM_MAIL_TRANSPORT; await off?.close(); await app?.close(); await prisma.$disconnect(); });

describe("Who gets in", () => {
  it("does not exist until a key is set", async () => {
    expect((await send("/manifest", undefined, off)).status).toBe(404);
    expect((await send("/manifest", token("/manifest", "connection"), off)).status).toBe(404);
  });

  it("refuses everything that is not signed for it, once, now", async () => {
    const path = "/manifest", refused = async (bearer?: string) => expect((await send(path, bearer)).status).toBe(401);
    await refused();
    await refused("not-a-token");
    await refused(token(path, "connection", { privateKey: pair().privateKey }));
    await refused(token(path, "connection", { keyId: "k_other" }));
    await refused(token(path, "connection", { app: "sampcrew" }));
    await refused(token("/health", "connection"));
    await refused(token(path, "connection", { now: Date.now() - 120_000 }));
    expect((await console_.get("/master/v1/manifest")).status).toBe(401);
    const once = token(path, "connection");
    expect((await send(path, once)).status).toBe(200);
    await refused(once);
    const twins = token(path, "connection");
    expect((await Promise.all([send(path, twins), send(path, twins)])).map((r) => r.status).sort()).toEqual([200, 401]);
  });

  it("opens only the list its scope covers, and nothing outside this API", async () => {
    for (const l of LISTS) expect((await send(`/${l.resource}`, token(`/${l.resource}`, "stats.read"))).status, l.resource).toBe(403);
    expect((await send("/stats", token("/stats", "clients.read"))).status).toBe(403);
    for (const p of ["/bids", "/rfqs", "/quotes", "/commands", "/launch", "/organisations/x/y", "/plans/x"]) expect((await send(p, token(p, "clients.read"))).status, p).toBe(404);
    for (const path of ["/api/console/clients", "/api/bids"]) expect((await request(app.getHttpServer()).get(path).set("authorization", `Bearer ${token("", "clients.read", { path })}`)).status).toBe(401);
    for (const method of ["post", "put", "patch", "delete"] as const) expect([401, 404], method).toContain((await request(app.getHttpServer())[method](`${BASE}/organisations`).set("x-sbx-csrf", "1").set("authorization", `Bearer ${token("/organisations", "clients.read", { method })}`).send({})).status);
  });

  it("keeps to the networks the Console is limited to", async () => {
    process.env.CONSOLE_ALLOWED_IPS = "203.0.113.7";
    expect((await send("/manifest", token("/manifest", "connection"))).status).toBe(403);
    delete process.env.CONSOLE_ALLOWED_IPS;
  });

  it("reads the setting strictly", () => {
    expect(masterKeys(undefined)).toEqual({});
    expect(Object.keys(masterKeys(process.env.MASTER_CONSOLE_KEYS))).toEqual(["k_old", "k_test"]);
    for (const bad of ["k_1", "k_1=%%%", `k_1=${generateKeyPairSync("rsa", { modulusLength: 2048 }).publicKey.export({ type: "spki", format: "der" }).toString("base64")}`]) expect(() => masterKeys(bad)).toThrow();
  });
});

describe("What it shows", () => {
  it("offers the sections and changes of the Console, and nothing about RFQs and bids", async () => {
    const m = await read<ReturnType<typeof manifest>>("/manifest");
    expect(m.application).toMatchObject({ key: "sampbidx", name: "SampBidX", environment: "test" });
    const scopes = new Map(m.scopes.map((x) => [x.key, x])), lists = new Map(m.resources.map((x) => [x.resource, x]));
    expect([scopes.size, lists.size, new Set(m.commands.map((c) => c.type)).size]).toEqual([m.scopes.length, LISTS.length, m.commands.length]);
    expect(m.resources.length).toBeLessThanOrEqual(80); expect(m.commands.length).toBeLessThanOrEqual(300); expect(m.modules.length).toBeLessThanOrEqual(200);
    for (const l of m.resources) { expect(scopes.get(l.scope)?.access, l.resource).toBe("read"); expect(l.resource).toMatch(/^[a-z][a-z0-9-]{0,39}$/); expect(l.columns.length, l.resource).toBeLessThanOrEqual(20); expect(l.label.length).toBeLessThanOrEqual(80); expect((l.description ?? "").length, l.resource).toBeLessThanOrEqual(300); }
    for (const c of m.commands) {
      expect(scopes.get(c.scope)?.access, c.type).toBe("write"); expect(c.type).toMatch(/^[a-z][a-z0-9_.:-]{0,63}$/);
      expect(lists.has((c.target ?? c.list)!), c.type).toBe(true); expect(!!c.target && !!c.list, c.type).toBe(false);
      expect(c.label.length).toBeLessThanOrEqual(120); expect((c.description ?? "").length, c.type).toBeLessThanOrEqual(400); expect(c.fields.length, c.type).toBeLessThanOrEqual(40);
      for (const f of c.fields) {
        expect(f.key, c.type).toMatch(/^[a-zA-Z][a-zA-Z0-9_]{0,63}$/); expect((f.help ?? "").length, `${c.type} ${f.key}`).toBeLessThanOrEqual(300);
        if (/select/.test(f.kind)) expect(!!f.options?.length || (f.kind === "select" && lists.has(f.source!)), `${c.type} ${f.key}`).toBe(true);
        for (const o of f.options ?? []) expect(o.value.length > 0 && o.value.length <= 200 && o.label.length > 0 && o.label.length <= 200, `${c.type} ${f.key} ${o.value}`).toBe(true);
      }
    }
    // Every scope is used, so a Master Owner is never asked to approve something that does nothing
    const used = new Set([...m.resources.map((l) => l.scope), ...m.commands.map((c) => c.scope), m.launch.scope, m.email.readScope, m.email.writeScope, ...Object.values(m.trial), ...Object.values(m.oidc), ...Object.values(m.plans), m.identity.readScope, m.identity.writeScope, "stats.read"]);
    expect([...scopes.keys()].filter((k) => !used.has(k))).toEqual([]);
    const words = [...m.scopes.map((x) => x.label), ...m.resources.flatMap((l) => [l.resource, l.label, l.description, ...l.columns.map((c) => c.label)]), ...m.commands.flatMap((c) => [c.type, c.label, ...c.fields.map((f) => f.key)])];
    expect(words.filter((w) => /\brfqs?\b|\bbids?\b/i.test(w ?? ""))).toEqual([]);
    expect(await read("/health")).toEqual({ status: "ok", checks: [{ name: "Database", ok: true }, { name: "Database updates", ok: true }, { name: "Outgoing e-mail", ok: true }] });
  });

  it("counts like the Console", async () => {
    const board = (await console_.get("/console/overview")).body, s = await read<Record<string, number>>("/stats", "stats.read");
    expect(s).toEqual({
      clientsTotal: 5, clientsActive: 3, clientsInactive: 0, clientsSuspended: 1, clientsTrial: 1, clientsPendingApproval: 1, usersTotal: 6,
      subscriptionsActive: 2, subscriptionsExpiringSoon: 2, subscriptionsExpired: 1, ticketsOpen: 1, ticketsResolved: 0, enquiriesNew: 30,
    });
    expect([s.clientsTotal, s.clientsActive, s.clientsTrial, s.clientsSuspended, s.subscriptionsExpired, s.usersTotal]).toEqual([board.clients.total, board.clients.active, board.clients.trial, board.clients.suspended, board.clients.expired, board.users.total]);
  });

  it("shows the records of the Console", async () => {
    const clients = await read("/organisations"), mine = (await console_.get("/console/clients")).body as { id: string }[];
    expect(clients.items.filter((c) => c.fields.status !== "Archived").map((c) => c.id)).toEqual(mine.map((c) => c.id));
    expect(clients.items.at(-1)!.label).toBe("zeta Research");
    expect(clients.items.find((c) => c.id === clientId)!.fields).toMatchObject({ name: "alpha Research", plan: "Growth", status: "Active", subscription: "Active", users: 1, capacity: 20, email: "office@alpha.io", country: "Germany" });
    expect(clients.items.find((c) => c.label === "gamma Research")!.fields.subscription).toBe("Expired, locked");
    expect((await read("/organisations?q=beta")).items.map((c) => c.label)).toEqual(["beta Research"]);

    expect((await read("/users?q=alpha")).items[0].fields).toMatchObject({ name: "alpha Owner", email: "owner@alpha.io", client: "alpha Research", role: "Primary Super Admin", status: "Active" });
    expect((await read("/admins")).items.map((a) => a.fields.email)).toEqual([CONSOLE_EMAIL]);
    expect((await read("/plans?q=growth")).items[0].fields).toMatchObject({ name: "Growth", price: "USD 100", billing: "Annual", users: 20, clients: 6 });
    expect((await read("/features?limit=100")).total).toBe((await console_.get("/console/features")).body.length);
    expect((await read("/registrations")).items[0].fields).toMatchObject({ ref: "R-1", company: "New Firm", email: "new@firm.test", status: "Pending approval" });
    const tickets = await read("/tickets");
    expect(tickets.total).toBe(1);
    expect(tickets.items[0].fields).toMatchObject({ client: "alpha Research", raisedBy: "alpha Owner", status: "Open" });
    const audit = await read("/audit?q=client%20archived");
    expect(audit.items[0].fields).toMatchObject({ what: "Client archived", who: CONSOLE_EMAIL, client: "zeta Research" });
  });

  it("pages through everything once", async () => {
    for (const [list, total] of [["enquiries", 30], ["users", 6], ["audit", await prisma.auditLog.count({ where: { action: { startsWith: "platform." } } })]] as const) {
      const seen: string[] = []; let after: string | null = null;
      do { const p: Page = await read(`/${list}?limit=4${after ? `&after=${after}` : ""}`); seen.push(...p.items.map((x) => x.id)); after = p.next; } while (after);
      expect(new Set(seen).size, list).toBe(total); expect(seen.length, list).toBe(total);
    }
    expect((await send("/users?after=x", token("/users?after=x", "users.read"))).status).toBe(400);
  });

  it("never shows a bid, its client or a secret, and writes nothing but the used request", async () => {
    const before = await prisma.auditLog.count(), m = await read<ReturnType<typeof manifest>>("/manifest"); let all = "";
    for (const l of LISTS) all += JSON.stringify(await read(`/${l.resource}?limit=100`));
    for (const l of LISTS) if (l.one) for (const x of (await read(`/${l.resource}?limit=5`)).items) all += JSON.stringify(await read(`/${l.resource}/${x.id}`, l.scope));
    expect(JSON.stringify(await read("/enquiries?limit=100"))).not.toContain("Spammer");
    for (const hidden of [SECRET, "Hidden Buyer", "never-shown", "passwordHash", "mfaSecret", "Old help ticket"]) expect(all).not.toContain(hidden);
    for (const l of LISTS) expect((await read(`/${l.resource}?q=${encodeURIComponent(SECRET)}`)).items, l.resource).toEqual([]);
    for (const l of LISTS) for (const x of (await read(`/${l.resource}`)).items) {
      // Besides the columns there is only what fills a form of this list
      const keys = Object.keys(x.fields), columns = l.columns.map((c) => c.key), forms = new Set(m.commands.filter((c) => c.target === l.resource).flatMap((c) => c.fields.map((f) => f.from)));
      expect(keys.filter((k) => !k.startsWith("f_")).sort(), l.resource).toEqual([...columns].sort());
      expect(keys.filter((k) => k.startsWith("f_") && !forms.has(k)), l.resource).toEqual([]);
      for (const t of x.commands) for (const f of m.commands.find((c) => c.type === t)?.fields ?? []) if (f.from) expect(keys, `${t} ${f.key}`).toContain(f.from);
    }
    expect(await prisma.auditLog.count()).toBe(before);
    expect(await prisma.masterRequest.count()).toBeGreaterThan(0);
  });
});
