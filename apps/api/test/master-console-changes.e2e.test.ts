import { createHash, generateKeyPairSync, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createServer, type Server } from "node:net";
import type { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { agent, CONSOLE_EMAIL, makeApp, resetDb, setupConsole, signIn } from "./helpers";
import { FreeSignupService } from "../src/auth/free-signup.service";
import { MEMORY_OUTBOX } from "../src/auth/mailer";
import { COMPANY_REQUESTS } from "../src/company/company.controller";
import type { Field, Scalar, Values } from "../src/masterconsole/kit";
import { LISTS, type manifest } from "../src/masterconsole/manifest";
import type { Result } from "../src/masterconsole/masterconsole.service";
import { signRequest } from "../src/masterconsole/signing";

process.env.SYSTEM_MAIL_TRANSPORT = "memory";
const BASE = "/api/master/v1", WHO = "Master Console: Olive Owner", DAY = 86400_000;
const prisma = new PrismaClient();
const { privateKey, publicKey } = generateKeyPairSync("ed25519");
type Row = { id: string; version: string; label: string; fields: Values; commands: string[] };
type Manifest = ReturnType<typeof manifest>;
let app: INestApplication, console_: ReturnType<typeof agent>, m: Manifest, alpha: string, adminId: string;

const call = (method: "GET" | "POST", path: string, scope: string, body?: object, signed = body) => {
  const text = body ? JSON.stringify(body) : "", r = request(app.getHttpServer())[method === "GET" ? "get" : "post"](BASE + path);
  r.set("authorization", `Bearer ${signRequest({ privateKey, keyId: "k_test", app: "sampbidx", actor: { id: "m1", name: "Olive Owner" }, scope, method, path: BASE + path, body: signed ? JSON.stringify(signed) : "" })}`);
  return body ? r.set("content-type", "application/json").send(text) : r;
};
const rows = async (resource: string) => {
  const all: Row[] = []; let after: string | null = null;
  do { const r = await call("GET", `/${resource}?limit=100${after ? `&after=${after}` : ""}`, LISTS.find((l) => l.resource === resource)!.scope); expect(r.status, `${resource}: ${JSON.stringify(r.body)}`).toBe(200); all.push(...r.body.items); after = r.body.next; } while (after);
  return all;
};
const find = async (resource: string, label: string) => { const x = (await rows(resource)).find((r) => r.label.includes(label)); expect(x, `${label} in ${resource}`).toBeTruthy(); return x!; };
const def = (type: string) => { const c = m.commands.find((x) => x.type === type); expect(c, type).toBeTruthy(); return c!; };
const send = (mode: string, type: string, targetId: string | null, params: Values, baseVersion: string | null = null, id = randomUUID()) => call("POST", "/commands", def(type).scope, { id, mode, type, targetId, params, baseVersion });
const preview = async (type: string, targetId: string | null, params: Values = {}) => { const r = await send("preview", type, targetId, params); expect(r.status, `${type}: ${JSON.stringify(r.body)}`).toBe(200); return r.body as Result; };
const make = async (type: string, targetId: string | null, params: Values = {}) => {
  const p = await preview(type, targetId, params); if (p.outcome !== "preview") return p;
  const r = await send("execute", type, targetId, params, p.version); expect(r.status, `${type}: ${JSON.stringify(r.body)}`).toBe(200); return r.body as Result;
};
/** The form as it opens in the Master Console. */
const form = (type: string, row?: Row): Values => Object.fromEntries(def(type).fields.flatMap((f) => { const v = f.from ? row?.fields[f.from] : undefined; return v === undefined || v === null || v === "" ? [] : [[f.key, v]]; }));
const PASSWORD = "Mail-Secret-4711";

beforeAll(async () => {
  await resetDb();
  process.env.MASTER_CONSOLE_KEYS = `k_test=${publicKey.export({ type: "spki", format: "der" }).toString("base64")}`;
  app = (await makeApp()).app;
  const { ConsoleSetupService } = await import("../src/auth/console-setup.service");
  console_ = await setupConsole(app, (await app.get(ConsoleSetupService).issueCode()) as string, "C0nsole!Secure-Pass");
  const keys = (await console_.get("/console/features")).body.map((f: { key: string }) => f.key);
  const planId = (await console_.post("/console/plans").send({ name: "Growth", price: "100", billingCycle: "ANNUAL", features: keys, limits: { users: 20, storageGb: 5 } })).body.id;
  const org = async (slug: string, x: object = {}) => { const r = await console_.post("/console/clients").send({ name: `${slug} Research`, slug, planId, contactEmail: `office@${slug}.io`, country: "DE", admin: { name: `${slug} Owner`, email: `owner@${slug}.io` }, ...x }); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body.client.id as string; };
  alpha = await org("alpha", { validUntil: new Date(Date.now() + 300 * DAY).toISOString() });
  for (const s of ["beta", "gamma", "delta"]) await org(s);
  const sup = await signIn(app, "owner@alpha.io", null);
  expect((await sup.post("/subscription/request").send({ kind: "QUOTATION" })).status).toBe(200);
  await prisma.siteEnquiry.createMany({ data: [1, 2, 3].map((i) => ({ kind: "DEMO", name: `Visitor ${i}`, email: `v${i}@site.test`, subject: "Demo", message: "Please show me", country: "IN" })) });
  await prisma.siteEnquiry.create({ data: { kind: "SALES", name: "Spammer", email: "s@site.test", subject: "Buy", message: "Buy", status: "SPAM" } });
  await org("closing", { validUntil: new Date(Date.now() - 2 * DAY).toISOString(), subscriptionStart: new Date(Date.now() - 400 * DAY).toISOString() });
  await org("trying", { trial: true });
  const category = (await console_.get("/console/feedback/settings")).body.config?.categories?.[0]?.key ?? "general";
  for (const n of [1, 2]) expect((await sup.post("/feedback").send({ submitKey: randomUUID(), category, title: `The menu ${n}`, description: "The new menu is easy to read." })).status).toBe(201);
  for (const email of ["second@alpha.io", "third@alpha.io"]) { const r = await sup.post("/org/users").send({ name: email.split("@")[0], email, role: email === "second@alpha.io" ? "SUPER_ADMIN" : "MEMBER" }); expect(r.status, JSON.stringify(r.body)).toBe(201); }
  await signIn(app, "second@alpha.io", null);
  await prisma.registration.createMany({ data: [1, 2].map((i) => ({ ref: `R-${i}`, status: "PENDING_APPROVAL", requestedLevel: "super", email: `new${i}@firm.test`, name: "Nina New", companyName: `New Firm ${i}`, passwordHash: "never-shown" })) });
  await prisma.supportTicket.create({ data: { tenantId: alpha, subject: Object.values(COMPANY_REQUESTS)[0], category: "BILLING", createdById: (await prisma.user.findUniqueOrThrow({ where: { email: "owner@alpha.io" } })).id } });
  await prisma.activationLink.updateMany({ data: { createdAt: new Date(Date.now() - 3600_000) } });
  await prisma.tenant.update({ where: { id: alpha }, data: { masterSeededAt: new Date() } }); // as after the first look at its lists
  adminId = (await prisma.user.findFirstOrThrow({ where: { isPlatform: true } })).id;
  m = (await call("GET", "/manifest", "connection")).body;
}, 90_000);
afterAll(async () => { for (const k of ["MASTER_CONSOLE_KEYS", "CONSOLE_ALLOWED_IPS", "SYSTEM_MAIL_TRANSPORT", "CONSOLE_HOST"]) delete process.env[k]; await app?.close(); await prisma.$disconnect(); });

describe("Changes", () => {
  it("shows a change first, makes it once, and names who made it", async () => {
    const row = await find("organisations", "alpha"), params = { ...form("organisation.update", row), phone: "+49 30 1234" };
    const p = await preview("organisation.update", alpha, params);
    expect(p).toMatchObject({ outcome: "preview", changes: [{ field: "phone", from: null, to: "+49 30 1234" }], client: { id: alpha, name: "alpha Research" }, targetLabel: "alpha Research" });
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: alpha } })).phone).toBeNull();
    const id = randomUUID(), again = () => send("execute", "organisation.update", alpha, params, p.version, id);
    const both = await Promise.all([again(), again()]);
    expect(both.map((r) => r.status).sort().every((s) => [200, 503].includes(s))).toBe(true);
    expect(both.some((r) => r.body.outcome === "applied")).toBe(true);
    expect((await again()).body.outcome).toBe("applied");
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: alpha } })).phone).toBe("+49 30 1234");
    expect(await prisma.auditLog.count({ where: { actorEmail: WHO, tenantId: alpha } })).toBe(1);
    expect((await rows("audit")).some((a) => a.fields.who === WHO)).toBe(true);
    expect((await send("execute", "organisation.update", alpha, { ...params, phone: "1" }, p.version, id)).body).toMatchObject({ outcome: "refused" });
    // The same form once more, from what was shown before: somebody else was faster
    expect((await send("execute", "organisation.update", alpha, { ...params, phone: "+49 99" }, p.version)).body).toMatchObject({ outcome: "conflict", changes: [] });
    expect((await prisma.tenant.findUniqueOrThrow({ where: { id: alpha } })).phone).toBe("+49 30 1234");
  });

  it("does not repeat a change whose end is unknown", async () => {
    const row = await find("organisations", "alpha"), params = { ...form("organisation.update", row), phone: "+49 5" }, p = await preview("organisation.update", alpha, params), id = randomUUID();
    await send("execute", "organisation.update", alpha, params, p.version, id);
    await prisma.masterCommand.update({ where: { id }, data: { result: undefined, finishedAt: null } }); await prisma.$executeRaw`UPDATE "MasterCommand" SET "result" = NULL WHERE "id" = ${id}`;
    expect((await send("execute", "organisation.update", alpha, params, p.version, id)).status).toBe(503);
  });

  it("refuses what the scope, the form or SampBidX does not allow", async () => {
    const body = { id: randomUUID(), mode: "preview", type: "organisation.update", targetId: alpha, params: {}, baseVersion: null };
    expect((await call("POST", "/commands", "clients.read", body)).status).toBe(403);
    expect((await call("POST", "/commands", "clients.write", { ...body, targetId: "other" }, body)).status).toBe(401);
    expect((await call("POST", "/commands", "clients.write", { ...body, type: "organisation.destroy" })).status).toBe(404);
    expect(await preview("organisation.update", alpha, { secret: "x" })).toMatchObject({ outcome: "refused" });
    expect(await preview("organisation.update", "00000000-0000-4000-8000-000000000000", { name: "x" })).toMatchObject({ outcome: "refused" });
    expect(await preview("organisation.update", alpha, form("organisation.update", await find("organisations", "alpha")))).toMatchObject({ outcome: "refused", message: "Nothing was changed" });
  });

  const today = (n: number) => new Date(Date.now() + n * DAY).toISOString().slice(0, 10);
  const applied = async (type: string, id: string | null, p: Values = {}) => { const r = await make(type, id, p); expect(r, `${type}: ${r.message}`).toMatchObject({ outcome: "applied" }); return r; };
  const again = async () => { m = (await call("GET", "/manifest", "connection")).body; };

  it("looks after trials, ended subscriptions and plans", async () => {
    const closing = await find("organisations", "closing"), trying = await find("organisations", "trying");
    expect(closing.fields.subscription).toBe("Expired, still open");
    expect(closing.commands).toContain("organisation.lock"); expect(trying.commands).toContain("organisation.trial"); expect(trying.commands).not.toContain("organisation.lock");
    await applied("organisation.lock", closing.id); expect((await find("organisations", "closing")).fields.subscription).toBe("Expired, locked");
    await applied("organisation.unlock", closing.id, { days: 5 }); expect((await find("organisations", "closing")).fields.subscription).toBe("Expired, still open");
    await applied("subscription.lock", closing.id); await applied("subscription.unlock", closing.id, { days: 6 });
    await applied("organisation.trial", trying.id, { days: 40 }); expect(String((await find("organisations", "trying")).fields.endsAt).slice(0, 10)).toBe(today(40));
  });

  it("creates a client that gets the invitation of SampBidX, once", async () => {
    MEMORY_OUTBOX.length = 0;
    const plan = (await rows("plans"))[0].id, f = { name: "Fresh Panel", slug: "fresh", planId: plan, adminName: "Fia Fresh", adminEmail: "fia@fresh.test", contactEmail: "office@fresh.test" };
    const fields = new Set(def("organisation.create").fields.map((x) => x.key)), p = Object.fromEntries(Object.entries(f).filter(([k]) => fields.has(k)));
    const r = await applied("organisation.create", null, p);
    expect(r.client).toMatchObject({ name: "Fresh Panel" });
    expect(MEMORY_OUTBOX.filter((x) => x.to === "fia@fresh.test")).toHaveLength(1); expect(MEMORY_OUTBOX).toHaveLength(1);
  });

  it("keeps the catalogue and the lists to choose from", async () => {
    await applied("catalogue.add-industry", null, { name: "Research" }); await again();
    const industry = (await find("catalogue", "Research")).id;
    await applied("catalogue.add-category", null, { name: "Panels", industryKeys: industry }); await applied("catalogue.add-product", null, { name: "Online survey", industryKeys: industry }); await applied("catalogue.add-service", null, { name: "Fieldwork", industryKeys: industry });
    const service = await find("catalogue", "Fieldwork"); await applied("catalogue.add-subservice", null, { name: "Recruiting", parentKey: service.id });
    await applied("catalogue.edit-service", service.id, { ...form("catalogue.edit-service", service), description: "In the field" });
    await applied("catalogue.edit-product", (await find("catalogue", "Online survey")).id, { ...form("catalogue.edit-product", await find("catalogue", "Online survey")), name: "Web survey" });
    const list = (await rows("value-lists"))[0].id, entries = async () => JSON.stringify((await call("GET", `/value-lists/${list}`, "control.read")).body.sections);
    await applied("value-list.add", list, Object.fromEntries(def("value-list.add").fields.filter((x) => x.required).map((x) => [x.key, "Our entry"])));
    expect(await entries()).toContain("Our entry");
    await applied("value-list.rename", list, { entry: "Our entry", value: "New entry" }); expect(await entries()).toContain("New entry");
    await applied("value-list.off", list, { entry: "New entry" }); await applied("value-list.on", list, { entry: "New entry" });
  });

  it("takes feedback from the first answer to the archive, and deletes spam and own website entries", async () => {
    const f = await find("feedback", "The menu 1"), status = m.commands.find((c) => c.type === "feedback.status")!.fields[0].options!;
    expect(JSON.stringify((await call("GET", `/feedback/${f.id}`, "feedback.read")).body)).toContain("easy to read");
    await applied("feedback.note", f.id, { text: "For us only" }); await applied("feedback.status", f.id, { status: status.find((s) => /solved|resolved|done|implemented|completed/i.test(s.label))!.value, message: "Done, thank you" });
    await applied("feedback.archive", f.id); expect((await rows("feedback")).some((x) => x.id === f.id)).toBe(false); await applied("feedback.restore", f.id);
    const note = (await call("GET", `/feedback/${f.id}`, "feedback.read")).body.sections.flatMap((x: { messages?: object[] }) => x.messages ?? []).find((x: { text: string }) => x.text === "For us only");
    expect(note).toMatchObject({ note: "Internal note" });
    await applied("spam.delete", (await find("spam", "Spammer")).id);
    for (const [kind, title] of [["BANNER", "Hello"], ["REDIRECT", "/old-page"]]) {
      await applied("website.add", null, { kind, title }); const e = await find("website", title);
      const t = e.commands.find((c) => c.startsWith("website.edit-"))!, field = def(t).fields.find((x) => ["text", "textarea"].includes(x.kind) && x.from && !form(t, e)[x.key])!;
      await applied(t, e.id, { ...form(t, e), [field.key]: kind === "REDIRECT" ? "/new-page" : "More" });
      await applied("website.archive", e.id); await applied("website.delete", e.id);
    }
  });

  it("sorts feedback under a topic, and handles what came through SampGuard or from a client", async () => {
    await applied("feedback-topic.create", null, { title: "Menus", ...Object.fromEntries(def("feedback-topic.create").fields.filter((x) => x.options).map((x) => [x.key, x.options![0].value])) }); await again();
    const f = await find("feedback", "The menu 2"), topic = (await find("feedback-topics", "Menus")).id;
    await applied("feedback.topic", f.id, { topicId: topic }); expect((await prisma.feedback.findUniqueOrThrow({ where: { id: f.id } })).topicId).toBe(topic);
    await prisma.sampGuardEvent.create({ data: { eventId: "evt-sweep-1", type: "sampledge.registration.created", kind: "REGISTRATION", registrationId: "REG-9", email: "omar@web.test", name: "Omar Web", company: "Web Panel", data: {} } });
    const e = await find("sampguard", "Omar Web");
    await applied("sampguard.review", e.id, { reviewStatus: "APPROVED" }); await applied("sampguard.request", e.id); expect((await rows("registrations")).some((r) => r.fields.email === "omar@web.test")).toBe(true);
    const industry = (await find("catalogue", "Research")).id;
    await prisma.catalogueEntry.create({ data: { key: "own-service", kind: "SERVICE", name: "Own service", industryKeys: [industry], ownerTenantId: alpha, data: {} } });
    await applied("catalogue.publish", "own-service"); expect((await prisma.catalogueEntry.findUniqueOrThrow({ where: { key: "own-service" } })).ownerTenantId).toBeNull();
  });

  it("sends links again, switches people off and on, and changes banners, redirects and spam", async () => {
    /** As if the last link had been sent a while ago */
    const later = () => prisma.activationLink.updateMany({ data: { createdAt: new Date(Date.now() - 600_000) } });
    const to = async (email: string, run: () => Promise<unknown>) => { await later(); MEMORY_OUTBOX.length = 0; await run(); expect(MEMORY_OUTBOX.map((x) => x.to)).toEqual([email]); };
    const active = (await prisma.user.findFirstOrThrow({ where: { email: "owner@alpha.io" } })), waiting = await prisma.user.findFirstOrThrow({ where: { email: "owner@beta.io" } });
    await to(active.email, () => applied("organisation.reset-password", alpha)); await to(active.email, () => applied("user.reset-password", active.id)); await to(waiting.email, () => applied("user.invite", waiting.id));
    const member = await prisma.user.create({ data: { tenantId: alpha, email: "mia@alpha.io", name: "Mia Member", role: "MEMBER", passwordHash: "x", activatedAt: new Date() } });
    for (const status of ["SUSPENDED", "ACTIVE"]) { await applied("user.status", member.id, { status }); expect((await find("users", "Mia Member")).fields.status).toBe(status === "ACTIVE" ? "Active" : "Suspended"); }
    await prisma.siteEnquiry.create({ data: { kind: "CONTACT", name: "Sorted Out", email: "sorted@site.test", subject: "Hello", message: "Hello there", country: "IN", status: "SPAM" } });
    await applied("spam.update", (await find("spam", "Sorted Out")).id, { status: "NEW" }); expect((await rows("enquiries")).some((r) => r.label.includes("Sorted Out"))).toBe(true);
    const reg = await prisma.registration.create({ data: { ref: "R-self", requestedLevel: "super", email: "sela@self.test", name: "Sela Self", companyName: "Self Research", passwordHash: "x" } }); await app.get(FreeSignupService).open(reg);
    await to("sela@self.test", () => applied("registration.welcome", reg.id));
    for (const [kind, title] of [["banner", "Spring news"], ["redirect", "/old-page"]]) {
      const pick = def("website.add").fields.find((x) => x.key === "kind")!.options!.find((o) => o.value.toLowerCase().startsWith(kind))!.value; await applied("website.add", null, { kind: pick, title });
      const e = await find("website", title), type = e.commands.find((c) => c.startsWith("website.edit-"))!; expect(type).toBe(`website.edit-${kind}`);
      const text = def(type).fields.find((x) => x.kind === "text" && x.key !== "title" && !form(type, e)[x.key])!; await applied(type, e.id, { ...form(type, e), [text.key]: "/new-page" }); expect(JSON.stringify(await find("website", title))).toContain("/new-page");
    }
  });

  /**
   * Every change of every section, with a form filled in as somebody would: each must be made or be refused with a reason,
   * and none may end in an error. MASTER_SWEEP=<file> writes down what came back.
   */
  it("carries out every change that is offered, or says why not", async () => {
    await again();
    const last = /delete|remove|archive|reject|decline|suspend|terminate|cancel|purge|clean|reset|restore|retire|off$/, order = [...m.commands].sort((a, b) => +last.test(a.type) - +last.test(b.type) || +!!a.target - +!!b.target);
    const got: Record<string, string[]> = {}, failed: string[] = []; let n = 0;
    const typed = async (f: Field, now: Scalar | undefined, round: number): Promise<Scalar> => {
      n++;
      if (f.kind === "boolean") return now === undefined ? true : !now;
      if (f.kind === "number") { const v = typeof now === "number" ? now + 1 : Math.max(f.min ?? 1, 1) + round; return f.max !== undefined && v > f.max ? f.max : v; }
      if (f.kind === "date") return new Date(Date.now() + (30 + n) * DAY).toISOString().slice(0, 10);
      if (/select/.test(f.kind)) { const o = f.options ?? (await rows(f.source!)).map((r) => ({ value: r.id })); return (o.find((x) => x.value !== now) ?? o[0])?.value ?? null; }
      const k = `${f.key} ${f.label}`.toLowerCase();
      return /mail/.test(k) ? `person${n}@sweep.test` : /colou?r/.test(k) ? "#336699" : /url|link|address on the web|website/.test(k) ? "https://sweep.test/page" : /phone/.test(k) ? "+49 30 555" : /slug|key$|web name/.test(k) ? `sweep-${n}` : /currency/.test(k) ? "EUR" : /price|amount/.test(k) ? "120" : `Sweep ${n}`;
    };
    const special: Record<string, (t?: Row) => Values | Promise<Values>> = {
      "feature.create": () => ({ key: "sweep_feature" }), "module.create": () => ({ key: "sweep_module" }), "feature.delete": (t) => ({ confirmKey: t!.id }),
      "user.status": (t) => ({ status: t!.fields.status === "Active" ? "SUSPENDED" : "ACTIVE" }), "catalogue.add-field": () => ({ type: "text" }),
      ...Object.fromEntries(["rename", "on", "off"].map((x) => [`value-list.${x}`, async (t?: Row) => { const d = (await call("GET", `/value-lists/${t!.id}`, "control.read")).body, e = d.sections.flatMap((z: { rows?: Values[] }) => z.rows ?? [])[0]; return e ? { entry: Object.values(e)[0] } : {}; }])),
    };
    // Twice: what was switched off, archived or removed the first time can be switched on or deleted the second time
    for (const c of [...order, ...order]) {
      const out = (got[c.type] ??= []); if (out.some((x) => x.startsWith("applied"))) continue;
      const targets = c.target ? (await rows(c.target)).filter((r) => r.commands.includes(c.type)).slice(0, 4) : [undefined];
      if (!targets.length) out.push("no record for it");
      for (const [round, t] of targets.entries()) {
        const now = form(c.type, t), base = { ...now };
        for (const f of c.fields.filter((f) => !f.from)) if (f.required || /industries|parent|service$/i.test(f.key) || round === 1) base[f.key] = await typed(f, undefined, round);
        for (const f of c.fields) if (f.from && base[f.key] === undefined && (f.required || /industries|parent/.test(f.key))) base[f.key] = await typed(f, undefined, round);
        Object.assign(base, await special[c.type]?.(t));
        // Everything that is filled already with one value changed, then the next one
        const own = c.fields.filter((f) => f.from), weights = own.filter((f) => f.key.startsWith("weight_"));
        for (const f of own.length ? own : [null]) {
          const p = { ...base }; if (f) p[f.key] = await typed(f, now[f.key], round);
          if (weights.length > 1 && f === weights[0]) p[weights[1].key] = Number(now[weights[1].key]) - 1; // they add up to 100
          const r = await make(c.type, t?.id ?? null, p).catch((e: Error): Result => { failed.push(`${c.type}: ${e.message}`); return { outcome: "refused", message: `ERROR ${e.message}` } as Result; });
          out.push(`${r.outcome}${f ? ` [${f.key}]` : ""}${r.message ? `: ${r.message}` : ""}`);
          if (r.outcome === "applied") break;
        }
        if (out.some((x) => x.startsWith("applied"))) break;
      }
    }
    if (process.env.MASTER_SWEEP) writeFileSync(process.env.MASTER_SWEEP, Object.entries(got).map(([k, v]) => `${v.some((x) => x.startsWith("applied")) ? "OK  " : "----"} ${k}\n${v.map((x) => `        ${x}`).join("\n")}`).join("\n"));
    expect(failed).toEqual([]);
    expect(await prisma.masterCommand.count({ where: { finishedAt: null } })).toBe(1); // the one made unfinished above
  }, 240_000);
});

describe("One sign-in", () => {
  const launch = async (admin = adminId) => { const r = await call("POST", "/launch", "console.open", { admin }); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body as { outcome: string; url: string; message: string }; };
  const open = (code: unknown) => request(app.getHttpServer()).post("/api/auth/console/open").set("x-sbx-csrf", "1").send({ code });
  const codeOf = (url: string) => new URL(url).hash.slice(1);
  const WRONG = { statusCode: 401, error: "Unauthorized", message: "This link no longer works. Open the console from the Master Console again." };

  it("opens the Console as the linked admin, once, and writes both steps down", async () => {
    expect((await rows("admins")).map((a) => [a.id, a.fields.email, a.fields.status])).toEqual([[adminId, CONSOLE_EMAIL, "Active"]]);
    await prisma.user.update({ where: { id: adminId }, data: { mfaEnabled: true } });
    const users = await prisma.user.count(), r = await launch(), code = codeOf(r.url);
    expect(r.outcome).toBe("ready"); expect(r.url).toBe(`http://localhost:3000/console/open#${code}`); expect(Buffer.from(code, "base64url").length).toBeGreaterThanOrEqual(32);
    const kept = await prisma.masterLaunch.findMany(); expect(kept).toHaveLength(1); expect(JSON.stringify(kept)).not.toContain(code); expect(kept[0].codeHash).toBe(createHash("sha256").update(code).digest("hex"));
    const both = await Promise.all([open(code), open(code)]), ok = both.find((x) => x.status === 200)!;
    expect(both.map((x) => x.status).sort()).toEqual([200, 401]); expect(both.find((x) => x.status === 401)!.body).toEqual(WRONG);
    expect(ok.body).toEqual({ stage: "FULL" });
    const cookie = [ok.headers["set-cookie"]].flat().join(";"), me = await request(app.getHttpServer()).get("/api/auth/me").set("cookie", cookie.split(";")[0]).set("x-sbx-portal", "console");
    expect(me.body).toMatchObject({ id: adminId, email: CONSOLE_EMAIL, level: "console" }); expect(cookie).toMatch(/HttpOnly/i);
    expect((await request(app.getHttpServer()).get("/api/bids").set("cookie", cookie.split(";")[0]).set("x-sbx-portal", "console")).status).toBe(403);
    const said = (await prisma.auditLog.findMany({ where: { action: { startsWith: "platform.console_open" } }, orderBy: { id: "asc" } })).map((a) => [a.actorEmail, a.action, (a.details as { text: string }).text]);
    expect(said).toEqual([[WHO, "platform.console_opening_asked", `${WHO} asked to open the console as ${CONSOLE_EMAIL}`], [WHO, "platform.console_opened", `${WHO} opened the console as ${CONSOLE_EMAIL}`]]);
    expect(await prisma.user.count()).toBe(users);
    await prisma.user.update({ where: { id: adminId }, data: { mfaEnabled: false } });
  });

  it("answers every bad code the same, and nobody gets in with an old one or a disabled account", async () => {
    const late = codeOf((await launch()).url); await prisma.masterLaunch.updateMany({ data: { expiresAt: new Date(Date.now() - 1) } });
    const soon = codeOf((await launch()).url);
    await prisma.user.update({ where: { id: adminId }, data: { status: "INACTIVE" } });
    try {
      for (const c of [late, soon, "x".repeat(43), "", undefined, { a: 1 }, 5]) { const r = await open(c); expect([r.status, r.body]).toEqual([401, WRONG]); }
      expect(await launch()).toMatchObject({ outcome: "refused", message: "This Console Admin account is not active in SampBidX." });
    } finally { await prisma.user.update({ where: { id: adminId }, data: { status: "ACTIVE" } }); }
    const client = (await prisma.user.findUniqueOrThrow({ where: { email: "owner@alpha.io" } })).id;
    for (const id of [client, "nobody"]) expect((await launch(id)).outcome).toBe("refused");
    expect((await call("POST", "/launch", "admins.read", { admin: adminId })).status).toBe(403);
  });

  it("limits attempts and keeps to the networks and the address of the Console", async () => {
    process.env.CONSOLE_HOST = "console.sampbidx.test"; expect((await launch()).url).toMatch(/^http:\/\/console\.sampbidx\.test\/console\/open#/);
    process.env.CONSOLE_ALLOWED_IPS = "203.0.113.7"; expect((await open("x")).status).toBe(403); delete process.env.CONSOLE_ALLOWED_IPS; delete process.env.CONSOLE_HOST;
    process.env.TEST_RATE_LIMITS = "on"; const all: number[] = []; for (let i = 0; i < 11; i++) all.push((await open("x")).status); delete process.env.TEST_RATE_LIMITS;
    expect(all).toEqual([...Array(10).fill(401), 429]);
  });
});

describe("E-mail setup", () => {
  type Status = { version: string; configured: boolean; source: string; hasPassword: boolean; host: string | null; lastTest: { ok: boolean; message: string } | null; automatic: object[]; recent: { to: string; status: string }[] };
  const status = async () => { const r = await call("GET", "/email", "email.read"); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body as Status; };
  const settings = { host: "smtp.sweep.invalid", port: 587, security: "starttls", username: "post@sweep.test", password: PASSWORD, fromName: "SampBidX", fromEmail: "post@sweep.test", replyTo: null, automatic: { "client.invitation": false } };
  const save = async (x: object, baseVersion?: string) => { const r = await call("POST", "/email", "email.write", { baseVersion: baseVersion ?? (await status()).version, settings: { ...settings, ...x } }); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body as { outcome: string; fields?: Record<string, string>; status: Status }; };

  it("changes the connection the Console uses, and never shows the password", async () => {
    await prisma.smtpConfig.deleteMany({ where: { scope: "PLATFORM" } });
    expect(await status()).toMatchObject({ version: "0", configured: false, source: "none", hasPassword: false });
    expect(await save({ password: undefined })).toMatchObject({ outcome: "refused", fields: { password: expect.any(String) } });
    expect(await save({ port: 465 })).toMatchObject({ outcome: "refused", fields: { security: expect.any(String) } });
    const r = await save({});
    expect(r).toMatchObject({ outcome: "applied", status: { configured: true, source: "saved", hasPassword: true, host: "smtp.sweep.invalid", automatic: [{ key: "client.invitation", enabled: true, fixed: true }] } });
    const own = (await console_.get("/console/email")).body.platformConnection; expect(own).toMatchObject({ host: "smtp.sweep.invalid", username: "post@sweep.test" });
    expect(await prisma.smtpConfig.count({ where: { scope: "PLATFORM" } })).toBe(1);
    expect(await save({ password: undefined, host: "smtp.evil.invalid" })).toMatchObject({ outcome: "refused", fields: { password: expect.any(String) } });
    expect(await save({ password: undefined, username: "other" })).toMatchObject({ outcome: "refused" });
    const before = (await prisma.smtpConfig.findFirstOrThrow({ where: { scope: "PLATFORM" } })).passwordEnc;
    expect(await save({ password: undefined, fromName: "SampBidX Team" })).toMatchObject({ outcome: "applied" });
    expect((await prisma.smtpConfig.findFirstOrThrow({ where: { scope: "PLATFORM" } }))).toMatchObject({ passwordEnc: before, fromName: "SampBidX Team" });
    expect(await save({}, r.status.version)).toMatchObject({ outcome: "conflict" });
    const t = await call("POST", "/email/test", "email.write", { to: "me@sweep.test" }); expect(t.status).toBe(200); expect(t.body).toMatchObject({ ok: false, status: { lastTest: { ok: false } } });
    expect((await call("POST", "/email", "email.read", { baseVersion: "0", settings })).status).toBe(403);
    for (const all of [r, t.body, await status(), await prisma.auditLog.findMany({ select: { details: true, before: true, after: true } }), await prisma.emailLog.findMany(), await prisma.masterCommand.findMany()]) expect(JSON.stringify(all)).not.toContain(PASSWORD);
  }, 60_000);

  describe("with a mail server", () => {
    let server: Server, port = 0; const got: string[] = [];
    beforeAll(async () => {
      // Takes every message and every password, without encryption, which only the tests allow
      server = createServer((s) => {
        let data = false, text = ""; s.on("error", () => undefined); s.write("220 test\r\n");
        s.on("data", (b) => { text += b.toString(); for (let i = text.indexOf("\r\n"); i >= 0; i = text.indexOf("\r\n")) { const l = text.slice(0, i); text = text.slice(i + 2); if (data) { if (l === ".") { data = false; s.write("250 ok\r\n"); } continue; } const c = l.slice(0, 4).toUpperCase(); if (c === "RCPT") got.push(/<([^>]+)>/.exec(l)![1]); if (c === "DATA") { data = true; s.write("354 go\r\n"); } else if (c === "EHLO") s.write("250-test\r\n250 AUTH PLAIN\r\n"); else if (c === "AUTH") s.write("235 ok\r\n"); else if (c === "QUIT") s.end("221 bye\r\n"); else s.write("250 ok\r\n"); } });
      });
      await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok)); port = (server.address() as { port: number }).port;
      process.env.SMTP_ALLOW_PLAINTEXT = "true"; delete process.env.SYSTEM_MAIL_TRANSPORT;
    });
    afterAll(() => { server.close(); delete process.env.SMTP_ALLOW_PLAINTEXT; process.env.SYSTEM_MAIL_TRANSPORT = "memory"; });
    const create = async (slug: string) => { const plan = (await rows("plans")).find((x) => x.commands.length && x.fields.status === "Active")!.id; const r = await make("organisation.create", null, { name: `${slug} Panel`, slug, planId: plan, adminName: "Mo", adminEmail: `mo@${slug}.test` }); expect(r, r.message).toMatchObject({ outcome: "applied" }); };

    it("sends a test, and one invitation to each new client only", async () => {
      await new Promise((r) => setTimeout(r, 200));
      await prisma.emailLog.updateMany({ where: { status: { in: ["QUEUED", "RETRYING", "SENDING"] } }, data: { status: "CANCELLED" } });
      expect(await save({ host: "127.0.0.1", port })).toMatchObject({ outcome: "applied", status: { configured: true, lastTest: { ok: true, message: "Accepted by 127.0.0.1" } } });
      expect((await call("POST", "/email/test", "email.write", { to: "me@sweep.test" })).body).toMatchObject({ ok: true, message: "Accepted by 127.0.0.1" });
      expect(got).toEqual(["me@sweep.test"]);
      await create("mailed"); for (let i = 0; i < 40 && got.length < 2; i++) await new Promise((r) => setTimeout(r, 100));
      expect(got).toEqual(["me@sweep.test", "mo@mailed.test"]);
      expect((await status()).recent[0]).toMatchObject({ to: "mo@mailed.test", status: "sent" });
      const visitor = await prisma.siteEnquiry.create({ data: { kind: "DEMO", name: "Late Visitor", email: "late@site.test", subject: "Demo", message: "Please show me", country: "IN" } });
      expect(await make("enquiry.send", visitor.id)).toMatchObject({ outcome: "applied" });
      await prisma.emailLog.updateMany({ where: { to: { has: "mo@mailed.test" } }, data: { status: "FAILED", error: "x" } });
      const failed = (await rows("email-messages")).find((x) => x.commands.includes("email-message.retry"))!; expect(await make("email-message.retry", failed.id)).toMatchObject({ outcome: "applied" });
    }, 30_000);

    it("still creates the client when the mail server is down", async () => {
      await new Promise<void>((ok) => { server.close(() => ok()); });
      await create("quiet");
      expect(await prisma.tenant.count({ where: { slug: "quiet" } })).toBe(1); expect((await status()).recent[0]).toMatchObject({ to: "mo@quiet.test", status: expect.stringMatching(/queued|failed/) });
    }, 30_000);
  });
});
