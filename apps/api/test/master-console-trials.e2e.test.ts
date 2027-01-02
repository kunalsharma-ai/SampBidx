import { generateKeyPairSync, randomUUID } from "node:crypto";
import type { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ActivationService } from "../src/auth/activation.service";
import { MEMORY_OUTBOX, SystemMailer } from "../src/auth/mailer";
import { signRequest } from "../src/masterconsole/signing";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";

process.env.SYSTEM_MAIL_TRANSPORT = "memory";
const BASE = "/api/master/v1", DAY = 86400_000, prisma = new PrismaClient();
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
type Item = { key: string; included: boolean; fixed: boolean; value: number | null };
type Status = { version: string; blocked: string | null; appliesTo: string; days: number; plan: string | null; plans: { value: string; label: string }[]; features: Item[]; limits: Item[] };
let app: INestApplication, console_: ReturnType<typeof agent>, small: string, big: string;

const call = (method: "GET" | "POST", path: string, scope: string, body?: object) => {
  const text = body ? JSON.stringify(body) : "", r = request(app.getHttpServer())[method === "GET" ? "get" : "post"](BASE + path);
  r.set("authorization", `Bearer ${signRequest({ privateKey, keyId: "k_test", app: "sampbidx", actor: { id: "m1", name: "Olive Owner" }, scope, method, path: BASE + path, body: text })}`);
  return body ? r.set("content-type", "application/json").send(text) : r;
};
const status = async () => { const r = await call("GET", "/trial", "trial.read"); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body as Status; };
const save = async (x: object, baseVersion?: string) => { const s = await status(); const r = await call("POST", "/trial", "trial.write", { baseVersion: baseVersion ?? s.version, settings: { days: s.days, plan: s.plan, features: {}, limits: {}, ...x } }); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body as { outcome: string; message?: string; fields?: Record<string, string>; status: Status }; };
const ask = (email: string, x: object = {}) => ({ id: randomUUID(), company: "Visit Research", name: "Vera Visit", email, phone: "+49 30 5550", country: "DE", source: "www.sampledge.test", ...x });
const start = async (b: object) => { const r = await call("POST", "/trial/start", "trial.start", b); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body as { outcome: string; message?: string; client: { id: string; name: string }; endsAt: string }; };
const item = (l: Item[], key: string) => l.find((x) => x.key === key)!;
const mails = (to: string) => MEMORY_OUTBOX.filter((m) => m.to === to);
const counts = async () => [await prisma.tenant.count(), await prisma.user.count(), await prisma.masterTrial.count(), await prisma.activationLink.count(), MEMORY_OUTBOX.length];

beforeAll(async () => {
  await resetDb();
  process.env.MASTER_CONSOLE_KEYS = `k_test=${publicKey.export({ type: "spki", format: "der" }).toString("base64")}`;
  app = (await makeApp()).app;
  const { ConsoleSetupService } = await import("../src/auth/console-setup.service");
  console_ = await setupConsole(app, (await app.get(ConsoleSetupService).issueCode()) as string, "C0nsole!Secure-Pass");
  const keys = (await console_.get("/console/features")).body.map((f: { key: string }) => f.key) as string[];
  const plan = async (name: string, features: string[], users: number) => (await console_.post("/console/plans").send({ name, price: "100", billingCycle: "ANNUAL", trialDays: 3, features, limits: { users, storageGb: 5 } })).body.id as string;
  small = await plan("Small", ["rfqs", "bids", "templates", "view_selling"], 5); big = await plan("Big", keys, 20);
});
beforeEach(() => { MEMORY_OUTBOX.length = 0; });
afterAll(async () => { vi.restoreAllMocks(); delete process.env.MASTER_CONSOLE_KEYS; await app.close(); await prisma.$disconnect(); });

describe("What a trial includes", () => {
  it("starts like a free account of SampBidX, and needs its own scopes", async () => {
    const s = await status(), free = await prisma.plan.findFirstOrThrow({ where: { name: "Free" } });
    expect(s).toMatchObject({ blocked: null, appliesTo: "new", days: 15, plan: free.id }); expect(s.plans.map((p) => p.label)).toEqual(expect.arrayContaining(["Free", "Small", "Big"]));
    expect(item(s.features, "users")).toMatchObject({ included: true, fixed: true }); expect(s.limits.map((l) => l.key)).not.toContain("rfqsPerMonth");
    expect((await call("GET", "/trial", "trial.write")).status).toBe(403); expect((await call("POST", "/trial/start", "trial.write", ask("no@visit.test"))).status).toBe(403); expect((await call("POST", "/trial/other", "trial.start", {})).status).toBe(404);
  });

  it("keeps its own length, plan, features and limits, apart from the sign-up page", async () => {
    const before = (await console_.get("/console/auth-settings")).body, old = (await status()).version;
    const r = await save({ plan: small, days: 21, features: { templates: false, rate_cards: true }, limits: { users: 7, clients: 30 } });
    expect(r).toMatchObject({ outcome: "applied", status: { days: 21, plan: small } });
    expect(item(r.status.features, "templates").included).toBe(false); expect(item(r.status.features, "rate_cards").included).toBe(true); expect(item(r.status.features, "rfqs").included).toBe(true);
    expect([item(r.status.limits, "users").value, item(r.status.limits, "storageGb").value, item(r.status.limits, "clients").value]).toEqual([7, 5, 30]);
    expect((await console_.get("/console/auth-settings")).body).toEqual(before);
    expect(await save({ days: 9 }, old)).toMatchObject({ outcome: "conflict", status: { days: 21 } });
    expect(await prisma.auditLog.findFirst({ where: { action: "platform.trial_offer_changed" } })).toMatchObject({ actorName: "Master Console: Olive Owner" });
  });

  it("refuses what SampBidX does not allow, and changes nothing then", async () => {
    const s = await status(), r = await save({ plan: randomUUID(), days: 5, features: { users: false, nothing_like_this: true }, limits: { users: null, clients: -1, superAdmins: 0 } });
    expect(r.outcome).toBe("refused"); expect(Object.keys(r.fields!).sort()).toEqual(["clients", "nothing_like_this", "plan", "superAdmins", "users"]); expect(await status()).toEqual(s);
    expect(await save({ plan: small, features: { mailer: true, approvals: false } })).toMatchObject({ outcome: "refused", fields: { mailer: expect.stringMatching(/ needs /) }, message: expect.stringMatching(/ needs / ) }); expect(await status()).toEqual(s);
    expect((await call("POST", "/trial", "trial.write", { baseVersion: s.version, settings: { days: 0, plan: small, features: {}, limits: {} } })).status).toBe(400);
  });

  it("lets what was not touched follow a newly chosen plan, as the form sends it", async () => {
    const s = await status(), shown = Object.fromEntries(s.limits.map((l) => [l.key, l.value]));
    const r = await save({ plan: big, limits: shown }); expect([item(r.status.limits, "users").value, item(r.status.features, "templates").included, item(r.status.features, "vendors").included]).toEqual([7, false, true]);
    const back = await save({ limits: { ...shown, users: 20, clients: null } }); expect(item(back.status.limits, "users").value).toBe(20);
    expect((await prisma.masterTrialOffer.findUniqueOrThrow({ where: { id: 1 } })).limits).toEqual({});
    await save({ plan: small, limits: { users: 7 } });
  });
});

describe("Starting a trial", () => {
  it("opens the company with the chosen contents, which are enforced, and sends one invitation", async () => {
    const r = await start(ask("vera@visit.test"));
    expect(r).toMatchObject({ outcome: "started", client: { name: "Visit Research" } }); expect(Math.round((new Date(r.endsAt).getTime() - Date.now()) / DAY)).toBe(21);
    expect(mails("vera@visit.test")).toHaveLength(1);
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: r.client.id } }), u = await prisma.user.findUniqueOrThrow({ where: { email: "vera@visit.test" } });
    expect(t).toMatchObject({ status: "TRIAL", planId: small, slug: "visit-research", country: "DE", phone: "+49 30 5550", primaryAdminId: u.id, limitOverrides: { users: 7 } }); expect(u).toMatchObject({ role: "SUPER_ADMIN", activatedAt: null, isPlatform: false });
    expect(await prisma.auditLog.findFirst({ where: { action: "platform.trial_started", tenantId: t.id } })).toMatchObject({ actorName: "Master Console: Olive Owner", details: { source: "www.sampledge.test", trialDays: 21 } });
    const a = await signIn(app, "vera@visit.test", null);
    const open = await a.get("/rate-cards"); expect(open.status, JSON.stringify(open.body)).toBe(200); expect((await a.get("/templates")).status).toBe(403);
    const invite = (n: number) => a.post("/org/users").send({ name: `Person ${n}`, email: `p${n}@visit.test`, role: "MEMBER" });
    let made = 1, last = 0; for (let n = 1; n <= 8; n++) { last = (await invite(n)).status; if (last < 300) made++; }
    expect(made).toBe(7); expect(last).toBeGreaterThanOrEqual(400);
    const list = await call("GET", "/organisations?q=Visit", "clients.read"); expect(list.body.items.map((x: { id: string }) => x.id)).toContain(t.id);
  });

  it("gives one client and one e-mail for one id, also at the same moment", async () => {
    const b = ask("twice@visit.test"), all = await Promise.all([1, 2, 3].map(() => start(b)));
    for (const r of [...all, await start(b)]) expect(r).toEqual(all[0]);
    expect(all[0].outcome).toBe("started"); expect(await prisma.tenant.count({ where: { contactEmail: "twice@visit.test" } })).toBe(1); expect(mails("twice@visit.test")).toHaveLength(1);
  });

  it("gives one client when the same person asks twice at once, and each company its own address", async () => {
    const two = await Promise.all([start(ask("same@visit.test")), start(ask("same@visit.test"))]);
    expect(two.map((r) => r.outcome).sort()).toEqual(["exists", "started"]); expect(mails("same@visit.test")).toHaveLength(1);
    const slugs = (await prisma.tenant.findMany({ where: { name: "Visit Research" }, select: { slug: true } })).map((t) => t.slug); expect(new Set(slugs).size).toBe(slugs.length); expect(slugs).toContain("visit-research-2");
  });

  it("leaves an account that exists as it is", async () => {
    const u = await prisma.user.findUniqueOrThrow({ where: { email: "vera@visit.test" } }), before = await counts();
    expect((await start(ask("Vera@Visit.test"))).outcome).toBe("exists"); expect(await counts()).toEqual(before); expect(await prisma.user.findUniqueOrThrow({ where: { id: u.id } })).toEqual(u);
  });

  it("refuses without working e-mail, and temporary mailboxes, and a plan that was archived", async () => {
    const before = await counts(), mail = vi.spyOn(app.get(SystemMailer), "canDeliver").mockResolvedValue(false);
    expect((await status()).blocked).toMatch(/Email is not set up/); expect(await start(ask("none@visit.test"))).toMatchObject({ outcome: "refused" }); mail.mockRestore();
    expect(await start(ask("x@mailinator.com"))).toMatchObject({ outcome: "refused", message: expect.stringMatching(/temporary/) });
    await prisma.plan.update({ where: { id: small }, data: { status: "ARCHIVED" } }); expect(await status()).toMatchObject({ plan: null, blocked: expect.stringMatching(/plan/) }); expect((await start(ask("none@visit.test"))).outcome).toBe("refused");
    await prisma.plan.update({ where: { id: small }, data: { status: "ACTIVE" } }); expect(await counts()).toEqual(before);
  });

  it("leaves nothing behind when it fails halfway, and then works with the same id", async () => {
    const before = await counts(), b = ask("half@visit.test");
    await prisma.$executeRawUnsafe(`CREATE FUNCTION trial_fail() RETURNS trigger AS $$ BEGIN IF NEW.action = 'platform.trial_started' THEN RAISE EXCEPTION 'stopped'; END IF; RETURN NEW; END $$ LANGUAGE plpgsql`);
    await prisma.$executeRawUnsafe(`CREATE TRIGGER trial_fail BEFORE INSERT ON "AuditLog" FOR EACH ROW EXECUTE FUNCTION trial_fail()`);
    try { expect((await call("POST", "/trial/start", "trial.start", b)).status).toBe(500); } finally { await prisma.$executeRawUnsafe(`DROP TRIGGER trial_fail ON "AuditLog"`); await prisma.$executeRawUnsafe(`DROP FUNCTION trial_fail`); }
    expect(await counts()).toEqual(before); expect((await start(b)).outcome).toBe("started"); expect(mails("half@visit.test")).toHaveLength(1);
  });

  it("sends the invitation later when SampBidX stopped before it went out", async () => {
    const b = ask("later@visit.test"), stop = vi.spyOn(app.get(ActivationService), "invite").mockRejectedValueOnce(new Error("stopped"));
    const first = await start(b); stop.mockRestore(); expect(first.outcome).toBe("started"); expect(mails("later@visit.test")).toHaveLength(0);
    await prisma.masterTrial.update({ where: { id: b.id }, data: { invitingSince: new Date(Date.now() - 5 * 60_000) } });
    expect(await start(b)).toEqual(first); expect(mails("later@visit.test")).toHaveLength(1); await start(b); expect(mails("later@visit.test")).toHaveLength(1);
  });

  it("does not change running trials, nor those SampBidX starts itself", async () => {
    const t = await prisma.tenant.findFirstOrThrow({ where: { contactEmail: "vera@visit.test" } }); await save({ days: 40, features: { rate_cards: false } });
    expect(await prisma.tenant.findUniqueOrThrow({ where: { id: t.id } })).toEqual(t);
    const own = await console_.post("/console/clients").send({ name: "Own Research", slug: "own", planId: small, trial: true, admin: { name: "Olga Own", email: "olga@own.test" } }); expect(own.status).toBe(201);
    const o = await prisma.tenant.findUniqueOrThrow({ where: { slug: "own" } }); expect(Math.round((o.trialEndsAt!.getTime() - Date.now()) / DAY)).toBe(3); expect(o.limitOverrides).toEqual({});
  });
});
