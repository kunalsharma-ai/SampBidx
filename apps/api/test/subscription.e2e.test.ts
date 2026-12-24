import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";
import { MEMORY_OUTBOX } from "../src/auth/mailer";
import { SubscriptionService } from "../src/subscription/subscription.service";
import { EventsService } from "../src/realtime/events.service";

process.env.SYSTEM_MAIL_TRANSPORT = "memory";
const prisma = new PrismaClient();
type A = ReturnType<typeof agent>;
type Org = { id: string; name: string; superEmail: string; memberEmail: string; sup: A; member: A };
let app: INestApplication, console_: A, svc: SubscriptionService, alpha: Org, beta: Org, planId: string;

const DAY = 86400_000;
const END = new Date("2027-03-31T00:00:00Z");
/** Moves the server clock. Nothing else in these tests decides what time it is. */
const clock = (t: Date | number) => vi.setSystemTime(t);
const daysFromEnd = (d: number, ms = 0) => clock(END.getTime() + d * DAY + ms);
const mails = (to: string) => MEMORY_OUTBOX.filter((m) => m.to === to).map((m) => m.subject);
const notes = async (email: string) => (await prisma.notification.findMany({ where: { type: "subscription.notice", userId: (await prisma.user.findUniqueOrThrow({ where: { email } })).id }, orderBy: { createdAt: "asc" } })).map((n) => (n.params as { title: string }).title);
const actions = async (id: string) => (await prisma.auditLog.findMany({ where: { tenantId: id, action: { startsWith: "platform.subscription_" } }, orderBy: { id: "asc" } })).map((a) => a.action.replace("platform.subscription_", ""));
const row = async (id: string) => (await console_.get("/console/subscriptions")).body.items.find((i: { id: string }) => i.id === id);

/** Session times come from the database clock, which these tests do not move. */
const keepSignedIn = () => prisma.session.updateMany({ data: { expiresAt: new Date("2030-01-01"), remember: true } });

async function makeOrg(slug: string): Promise<Org> {
  const c = await console_.post("/console/clients").send({ name: `${slug} Research`, slug, planId, validUntil: END.toISOString(), admin: { name: `${slug} Owner`, email: `owner@${slug}.io` } });
  expect(c.status).toBe(201);
  const id = c.body.client.id as string;
  const sup = await signIn(app, `owner@${slug}.io`, c.body.credentials.temporaryPassword);
  const ws = await prisma.workspace.create({ data: { tenantId: id, type: "EXECUTIVE", name: "Bids", grants: { rfqs: { level: "edit" }, bids: { level: "edit" }, dashboard: { level: "view" }, notifications: { level: "view" } } } });
  const owner = await prisma.user.findUniqueOrThrow({ where: { email: `owner@${slug}.io` } });
  await prisma.user.create({ data: { tenantId: id, email: `member@${slug}.io`, name: `${slug} Member`, passwordHash: owner.passwordHash, mustChangePassword: false, workspaceId: ws.id } });
  const member = await signIn(app, `member@${slug}.io`, "N3w!Secure-Pass");
  await keepSignedIn();
  return { id, name: `${slug} Research`, superEmail: `owner@${slug}.io`, memberEmail: `member@${slug}.io`, sup, member };
}

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  daysFromEnd(-60);
  await resetDb();
  const m = await makeApp();
  app = m.app;
  svc = app.get(SubscriptionService);
  console_ = await setupConsole(app, m.setupCode as string, "C0nsole!Secure-Pass");
  await keepSignedIn();
  const features = (await console_.get("/console/features")).body.map((f: { key: string }) => f.key);
  planId = (await console_.post("/console/plans").send({ name: "Growth", price: "100", billingCycle: "ANNUAL", features, limits: { managerWorkspaces: 3, executiveWorkspaces: 3, users: 20, storageGb: 5 } })).body.id;
  alpha = await makeOrg("alpha");
  beta = await makeOrg("beta");
  // Beta has its own rules: shorter grace, read-only lock, own wording
  const r = await console_.put(`/console/subscriptions/${beta.id}/rules`).send({ graceDays: 2, lockMode: "READ_ONLY", wording: { reminder: { title: "{plan} ends in {days}, {company}" } } });
  expect(r.status).toBe(200);
}, 60000);
afterAll(async () => { vi.useRealTimers(); await app?.close(); await prisma.$disconnect(); });

describe("before the end date", () => {
  it("says nothing outside the reminder window", async () => {
    daysFromEnd(-31);
    await svc.tick();
    expect((await alpha.sup.get("/subscription")).body).toMatchObject({ phase: "ACTIVE", text: null });
    expect(await notes(alpha.superEmail)).toEqual([]);
  });

  it("30 days before: one reminder per person, in each client's own wording, however often it runs", async () => {
    daysFromEnd(-30);
    await svc.tick(); await svc.tick();
    expect(await notes(alpha.superEmail)).toEqual(["Your Growth subscription ends in 30 days"]);
    expect(await notes(beta.superEmail)).toEqual(["Growth ends in 30 days, beta Research"]);
    expect(await notes(alpha.memberEmail)).toHaveLength(1);
    expect(mails(alpha.superEmail)).toContain("Your Growth subscription ends in 30 days");
    expect(mails(alpha.memberEmail)).toEqual([]); // team reminder e-mails are off by default
    const s = (await alpha.sup.get("/subscription")).body, m = (await alpha.member.get("/subscription")).body;
    expect(s).toMatchObject({ phase: "EXPIRING", reminderDay: 30, daysLeft: 30, audience: "super" });
    expect(new Date(s.serverNow).getTime()).toBe(END.getTime() - 30 * DAY);
    expect(m.text.body).toContain("Your Super Admin can renew");
  });

  it("1 day before: catches up with the current reminder only", async () => {
    daysFromEnd(-1);
    await svc.tick();
    expect(await notes(alpha.superEmail)).toEqual(["Your Growth subscription ends in 30 days", "Your Growth subscription ends in 1 day"]);
    expect((await alpha.sup.get("/super/organisation")).status).not.toBe(402);
  });
});

describe("expired, grace and locked", () => {
  it("opens the grace period at the exact second and tells everyone", async () => {
    daysFromEnd(0, -1);
    expect((await alpha.sup.get("/subscription")).body.phase).toBe("EXPIRING");
    daysFromEnd(0);
    const s = (await alpha.sup.get("/subscription")).body;
    expect(s).toMatchObject({ phase: "GRACE", graceDaysLeft: 7, text: { title: "Your Subscription Has Expired!" } });
    await svc.tick();
    expect(mails(alpha.memberEmail)).toEqual(["alpha Research: Your Subscription Has Expired!"]);
    expect((await alpha.member.get("/rfqs")).status).toBe(200);
    expect(await actions(alpha.id)).toContain("grace_started");
  });

  it("read-only lock: beta can read but not change anything, alpha still works", async () => {
    daysFromEnd(2);
    // No background run has happened yet: the lock comes from the server clock alone.
    expect((await beta.sup.get("/companies?kind=clients")).status).toBe(200);
    const w = await beta.sup.post("/companies").send({ name: "New", kind: "CLIENT" });
    expect(w.status).toBe(402);
    expect(w.body.subscription).toEqual({ phase: "LOCKED", lockMode: "READ_ONLY" });
    expect((await alpha.sup.get("/companies?kind=clients")).status).toBe(200);
    await svc.tick();
    expect((await row(beta.id)).phase).toBe("LOCKED");
    expect((await row(alpha.id)).phase).toBe("GRACE");
  });

  it("full lock: pages close; account, subscription and support stay reachable, also for a new sign-in", async () => {
    daysFromEnd(7, -1);
    expect((await alpha.member.get("/rfqs")).status).toBe(200);
    daysFromEnd(7);
    await svc.tick();
    for (const p of ["/rfqs", "/bids", "/dashboard"]) expect((await alpha.member.get(p)).status).toBe(402);
    expect((await alpha.member.get("/auth/me")).status).toBe(200);
    expect((await alpha.sup.get("/support/tickets")).status).toBe(200);
    const again = await signIn(app, alpha.superEmail, "N3w!Secure-Pass");
    expect((await again.get("/subscription")).body).toMatchObject({ phase: "LOCKED", lockMode: "FULL" });
    expect(await actions(alpha.id)).toContain("locked");
  });

  it("only the Super Admin can ask for renewal, and two taps make one request", async () => {
    expect((await alpha.member.post("/subscription/request").send({ kind: "RENEWAL" })).status).toBe(403);
    const [a, b] = await Promise.all([alpha.sup.post("/subscription/request").send({ kind: "RENEWAL" }), alpha.sup.post("/subscription/request").send({ kind: "RENEWAL" })]);
    expect(a.body.number).toBe(b.body.number);
    expect((await alpha.sup.post("/subscription/request").send({ kind: "QUOTATION" })).body.created).toBe(true);
    expect((await row(alpha.id)).renewalTicket).toBe(a.body.id);
    expect((await alpha.member.post("/subscription/ask").send({})).body).toEqual({ ok: true, already: false });
    await prisma.notification.updateMany({ where: { type: "subscription.asked" }, data: { createdAt: new Date() } }); // written with the database clock
    expect((await alpha.member.post("/subscription/ask").send({})).body.already).toBe(true);
  });
});

describe("Console Admin overrides", () => {
  it("unlocks for some days, locks again by itself, and locks by hand", async () => {
    expect((await console_.post(`/console/subscriptions/${alpha.id}/unlock`).send({ days: 3 })).status).toBe(200);
    expect((await alpha.member.get("/rfqs")).status).toBe(200);
    daysFromEnd(10);
    expect((await alpha.member.get("/rfqs")).status).toBe(402);
    await console_.post(`/console/subscriptions/${beta.id}/unlock`).send({ days: 5 });
    await console_.post(`/console/subscriptions/${beta.id}/lock`).send({});
    expect((await row(beta.id)).phase).toBe("LOCKED");
    expect((await alpha.sup.post(`/console/subscriptions/${alpha.id}/unlock`).send({ days: 3 })).status).toBe(402);
  });

  it("renews: opens at once, tells open pages, closes the request, celebrates, and counts one click once", async () => {
    const seen: string[] = [];
    const uid = (await prisma.user.findUniqueOrThrow({ where: { email: alpha.memberEmail } })).id;
    const sub = app.get(EventsService).stream(uid, () => {}, () => {}).subscribe((e) => seen.push(e.type));
    const [a, b] = await Promise.all([1, 2].map(() => console_.post(`/console/subscriptions/${alpha.id}/renew`).send({ seenEnd: END.toISOString() })));
    sub.unsubscribe();
    expect([a.status, b.status].sort()).toEqual([200, 409]);
    expect(new Date((a.status === 200 ? a : b).body.endsAt).getTime()).toBe(new Date("2028-04-10T00:00:00Z").getTime()); // a year from today, not from the past end date
    expect(seen).toContain("subscription");
    expect((await alpha.member.get("/rfqs")).status).toBe(200);
    expect((await alpha.member.get("/subscription")).body).toMatchObject({ phase: "ACTIVE", renewed: { title: "Welcome back!" } });
    expect(mails(alpha.memberEmail).at(-1)).toBe("Welcome back!");
    expect((await row(alpha.id)).renewalTicket).toBeNull();
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: beta.id } })).validUntil).toEqual(END); // the other client is untouched
  });

  it("the existing client page also reopens a client, and a new period announces itself again", async () => {
    const to = new Date(Date.now() + 15 * DAY);
    expect((await console_.patch(`/console/clients/${beta.id}`).send({ validUntil: to.toISOString() })).status).toBe(200);
    expect((await beta.sup.post("/companies").send({ name: "New", kind: "CLIENT" })).status).not.toBe(402);
    expect((await notes(beta.superEmail)).at(-1)).toBe("Welcome back!");
    await svc.tick();
    expect((await notes(beta.superEmail)).at(-1)).toBe("Growth ends in 15 days, beta Research");
  });

  it("extends, messages, and writes every action to the audit log", async () => {
    const before = await row(beta.id);
    const e = await console_.post(`/console/subscriptions/${beta.id}/extend`).send({ days: 10, seenEnd: before.endsAt, reason: "Goodwill" });
    expect(new Date(e.body.endsAt).getTime()).toBe(new Date(before.endsAt).getTime() + 10 * DAY);
    const n = await console_.post(`/console/subscriptions/${beta.id}/message`).send({ title: "About your plan", body: "Hello <there>" });
    expect(n.body).toMatchObject({ emails: 1, inApp: 1 });
    expect(MEMORY_OUTBOX.at(-1)?.html).toContain("Hello &lt;there&gt;");
    expect(await actions(beta.id)).toEqual(expect.arrayContaining(["client_rules_updated", "reminder_sent", "grace_started", "locked", "unlocked", "locked_by_hand", "reopened", "extended", "message_sent"]));
    expect((await console_.get("/console/subscriptions/log")).body[0]).toMatchObject({ action: "platform.subscription_message_sent", client: "beta Research" });
  });

  it("checks rules before saving and applies new defaults", async () => {
    expect((await console_.put("/console/subscriptions/rules").send({ graceDays: -1 })).status).toBe(400);
    expect((await console_.put("/console/subscriptions/rules").send({ supportChatUrl: "javascript:alert(1)" })).status).toBe(400);
    const r = await console_.put("/console/subscriptions/rules").send({ graceDays: 3, reminderDays: [5, 20], supportChatUrl: "https://connect.example.com/support" });
    expect(r.body).toMatchObject({ graceDays: 3, reminderDays: [20, 5] });
    expect((await alpha.sup.get("/subscription")).body.supportChatUrl).toBe("https://connect.example.com/support");
    expect((await alpha.sup.put("/console/subscriptions/rules").send({ graceDays: 300 })).status).toBe(403);
  });

  it("a trial ends the same way and becomes a paid subscription when renewed", async () => {
    await prisma.tenant.update({ where: { id: alpha.id }, data: { status: "TRIAL", trialEndsAt: new Date(Date.now() - 4 * DAY) } });
    await svc.tick();
    expect((await alpha.member.get("/rfqs")).status).toBe(402);
    await console_.post(`/console/subscriptions/${alpha.id}/renew`).send({});
    expect((await alpha.member.get("/rfqs")).status).toBe(200);
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: alpha.id } })).status).toBe("ACTIVE");
  });
});
