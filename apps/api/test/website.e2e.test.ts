import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { DEMO_INDUSTRIES, DEMO_TIMES, SITE_KINDS, SITE_SETTINGS, cleanSite, siteKind, type SiteBundle, type SiteData, type SeoReport, type SiteHit } from "@sampbidx/core";
import { resetRateLimits } from "../src/common/ratelimit";
import { BUILT_IN, SiteService } from "../src/site/site.service";
import { SITE_DEFAULTS } from "../src/site/content-pages";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";

/** The public website: what visitors can and cannot see, the support form, and the Console's control over all of it. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication; let owner: A; let sup: A; let guest: A; let planId = "";
const ok = <T = Record<string, never>>(r: { status: number; body: unknown }, status = 200) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body as T; };
interface Entry { id: string; key: string; title: string; status: string; changed: boolean; hidden: boolean; edited: boolean; data: SiteData; updatedAt: string }
const site = async (a: A = guest) => ok<SiteBundle>(await a.get("/public/site"));
const entries = async (kind: string) => ok<Entry[]>(await owner.get(`/console/site/entries?kind=${kind}`));
const find = async (kind: string, key: string) => ok<Entry>(await owner.get(`/console/site/entries/${(await entries(kind)).find((e) => e.key === key)!.id}`));
const act = (id: string, what: string) => owner.post(`/console/site/entries/${id}/${what}`);
const ask = (x: object = {}) => ({ kind: "SUPPORT", name: "Vera Visitor", email: "vera@visitor.example", subject: "Import of clients", message: `Can I import my client list from Excel? ${Math.random()}`, took: 9000, ...x });
const DAY = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
const demo = (x: object = {}) => ask({ kind: "DEMO", company: "Visitor Ltd", phone: "+44 20 7946 0000", country: "GB", industry: DEMO_INDUSTRIES[0], wishDate: DAY, wishTime: DEMO_TIMES[0], timeZone: "Europe/London", ...x });
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex").toString("base64");

beforeAll(async () => {
  await resetDb();
  const r = await makeApp(); app = r.app; guest = agent(app);
  owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const plan = ok<{ id: string }>(await owner.post("/console/plans").send({ name: "Studio", description: "For growing teams", price: 120, currency: "USD", billingCycle: "MONTHLY", limits: { users: 25, storageGb: 20 }, features: ["bids", "rfqs", "clients"] }), 201);
  planId = plan.id;
  const c = ok<{ admin: { username: string } }>(await owner.post("/console/clients").send({ name: "Secret Client Ltd", slug: "secret", planId, admin: { name: "Sara Super", email: "sara@secret.example" } }), 201);
  sup = await signIn(app, c.admin.username, null);
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("content that ships with SampBidx", () => {
  it("passes the same checks as content written in the Console", () => {
    for (const b of BUILT_IN) { const r = cleanSite(siteKind(b.kind)!.fields, b.data); expect(r.problems, `${b.key}: ${JSON.stringify(r.problems)}`).toEqual([]); for (const [k, v] of Object.entries(b.data)) if (v !== "" && !(Array.isArray(v) && !v.length)) expect(r.data[k], `${b.key}.${k}`).toEqual(v); }
    for (const g of SITE_SETTINGS) expect(cleanSite(g.fields, SITE_DEFAULTS[g.key]).problems, g.key).toEqual([]);
  });
  it("points only to entries, features and pages that exist", async () => {
    const keys = new Set(BUILT_IN.map((b) => b.key)), features = new Set((await prisma.feature.findMany()).map((f) => f.key));
    expect(keys.size).toBe(BUILT_IN.length);
    const slugs = new Set(BUILT_IN.map((b) => b.data.slug).filter(Boolean));
    const pages = /^\/(features|solutions|about|security|book-a-demo|how-it-works|product-tour|pricing|faq|help|knowledge-base|updates|contact|login|signup(\/invite)?|privacy-policy|terms)?([?#].*)?$/;
    for (const b of BUILT_IN) {
      for (const f of siteKind(b.kind)!.fields) {
        const v = b.data[f.key];
        if (f.type === "refs") for (const k of [v].flat().filter(Boolean)) { expect(keys.has(String(k)), `${b.key} refers to ${String(k)}`).toBe(true); expect(BUILT_IN.find((x) => x.key === k)!.kind).toBe(f.of); }
        if (f.type === "features") for (const k of (v as string[] | undefined) ?? []) expect(features.has(k), `${b.key} needs ${k}`).toBe(true);
      }
      for (const m of JSON.stringify(b.data).matchAll(/\]\((\/[^)]*)\)|"href":"(\/[^"]*)"/g)) { const h = m[1] ?? m[2]; expect(pages.test(h) || slugs.has(h.split("/").pop()), `${b.key} links to ${h}`).toBe(true); }
    }
  });
});

describe("what a visitor sees", () => {
  it("opens without an account and gives nothing internal away", async () => {
    const b = await site();
    expect(b.on).toBe(true); expect(b.entries.SECTION.length).toBeGreaterThan(8); expect(b.entries.FAQ.length).toBeGreaterThan(30); expect(b.entries.ARTICLE.length).toBeGreaterThan(20);
    const all = JSON.stringify(b);
    for (const word of ["Secret Client", "sara@", "owner@console", "salesEmail", "\"needs\"", "updatedByName"]) expect(all).not.toContain(word);
    expect(all).not.toMatch(/\{\{\w+\}\}/);
    expect(b.settings.support).not.toHaveProperty("email");
  });
  it("shows only plans the Console chose, and no plan of a single client", async () => {
    let b = await site(); expect(b.plans.map((p) => p.signup)).toEqual([true]); expect(b.plans[0].price).toBe(0);
    const pricing = ok<Record<string, SiteData>>(await owner.get("/console/site/settings")).pricing;
    const own = ok<{ id: string }>(await owner.post("/console/plans").send({ name: "Private deal", price: 9, currency: "USD", billingCycle: "MONTHLY", limits: { users: 5, storageGb: 1 }, features: ["bids"] }), 201);
    await prisma.plan.update({ where: { id: own.id }, data: { forTenantId: (await prisma.tenant.findFirstOrThrow()).id } });
    ok(await owner.put("/console/site/settings/pricing").send({ ...pricing, plans: [planId, own.id], highlight: planId }));
    b = await site(); expect(b.plans.map((p) => p.name)).toEqual(["Free", "Studio"]); expect(b.plans[1]).toMatchObject({ price: 120, users: 25, highlight: true, signup: false }); expect(b.modules.flatMap((m) => m.features.map((f) => f.key))).toContain("bids");
    ok(await owner.put("/console/site/settings/pricing").send({ ...pricing, plans: [planId], prices: false }));
    expect((await site()).plans[1].price).toBeNull();
    ok(await owner.patch(`/console/plans/${planId}`).send({ status: "INACTIVE" })); app.get(SiteService).invalidate();
    expect((await site()).plans.map((p) => p.name)).toEqual(["Free"]);
  });
  it("leaves out a feature as soon as it is switched off for the platform", async () => {
    const has = async () => (await site()).entries.FEATURE.some((f) => f.key === "feature-tat"); expect(await has()).toBe(true);
    await prisma.feature.update({ where: { key: "tat" }, data: { enabled: false } });
    const { CatalogService } = await import("../src/common/catalog.service"); app.get(CatalogService).invalidate(); app.get(SiteService).invalidate();
    expect(await has()).toBe(false); expect((await entries("FEATURE")).find((e) => e.key === "feature-tat")!.hidden).toBe(true);
    await prisma.feature.update({ where: { key: "tat" }, data: { enabled: true } }); app.get(CatalogService).invalidate(); app.get(SiteService).invalidate(); expect(await has()).toBe(true);
  });
  it("answers questions with the right entry, and says nothing when it does not know", async () => {
    const q = async (t: string) => ok<SiteHit[]>(await guest.get(`/public/site/search?q=${encodeURIComponent(t)}`));
    const first = { "how do i reset my password": "faq-password", "What happens when my subscription expires?": "faq-expiry", "import vendors": "faq-vendors", "create a new bid": "faq-new-bid", "forgot password": "faq-password", "upgrade plan": "faq-upgrade", "dark mode": "faq-look" };
    for (const [t, key] of Object.entries(first)) expect((await q(t)).slice(0, 3).map((h) => h.key), t).toContain(key);
    expect(await q("best pizza in Naples")).toEqual([]); expect(await q("the and")).toEqual([]);
  });
  it("opens articles and pages, and counts one opinion per reader", async () => {
    const a = ok<{ data: { steps: unknown[] } }>(await guest.get("/public/site/articles/create-a-bid")); expect(a.data.steps.length).toBe(6);
    await guest.get("/public/site/articles/nothing").expect(404);
    ok(await guest.post("/public/site/articles/create-a-bid/feedback").send({ helpful: false, comment: "Too short" })); ok(await guest.post("/public/site/articles/create-a-bid/feedback").send({ helpful: true }));
    const e = (await entries("ARTICLE")).find((x) => x.key === "article-create-bid") as Entry & { yes: number; no: number }; expect([e.yes, e.no]).toEqual([1, 0]);
  });
  it("has one version of the legal texts for the website and the sign-up form", async () => {
    const legal = async () => ok<{ terms: string; privacy: string }>(await guest.get("/auth/legal")); expect((await legal()).terms).toContain("Your account"); expect((await legal()).terms).not.toMatch(/\]\(|###/);
    ok(await owner.patch("/console/settings").send({ termsText: "Our own terms." }));
    expect((await legal()).terms).toBe("Our own terms."); expect(ok<{ data: SiteData }>(await guest.get("/public/site/pages/terms")).data.body).toBe("Our own terms.");
    ok(await owner.patch("/console/settings").send({ termsText: "" }));
  });
});

describe("Console control", () => {
  it("is closed to visitors and to organisations", async () => {
    for (const p of ["", "/entries?kind=FAQ", "/settings", "/enquiries", "/enquiries/export", "/media", "/options", "/preview", "/seo"]) { expect((await guest.get(`/console/site${p}`)).status, p).toBe(401); expect((await sup.get(`/console/site${p}`)).status, p).toBe(403); }
    expect((await sup.post("/console/site/entries").send({ kind: "FAQ", data: {} })).status).toBe(403); expect((await sup.put("/console/site/settings/pages").send({ on: false })).status).toBe(403);
  });
  it("keeps a change private until it is published, and shows it in the preview", async () => {
    const e = await find("SECTION", "front-hero"), title = "A new promise", live = async (a = guest) => (await site(a)).entries.SECTION.find((s) => s.key === "front-hero")!.data.title;
    const s = ok<Entry>(await owner.put(`/console/site/entries/${e.id}`).send({ data: { ...e.data, title }, updatedAt: e.updatedAt })); expect(s.changed).toBe(true); expect(await live()).toBe("Smarter Bidding. Stronger Business Decisions.");
    const { url } = ok<{ url: string }>(await owner.get("/console/site/preview")), eye = agent(app); const o = await eye.get(url.split("/api")[1]); expect(o.status).toBe(302); expect(await live(eye)).toBe(title); expect((await site(eye)).preview).toBe(true);
    await eye.get("/public/site/preview?token=no"); expect(await live(eye)).not.toBe(title);
    const forged = agent(app); await forged.get(`/public/site/preview?token=${Date.now() + 9e6}.abc`); expect((await site(forged)).preview).toBe(false);
    expect((await guest.get("/public/site/preview?to=//evil.example")).headers.location).not.toContain("evil");
    expect((await owner.put(`/console/site/entries/${e.id}`).send({ data: e.data, updatedAt: e.updatedAt })).status).toBe(409);
    ok(await act(e.id, "publish"), 201); expect(await live()).toBe(title);
    await app.get(SiteService).seed(); expect(await live()).toBe(title); // a new start of the application never overwrites the Console
    ok(await act(e.id, "reset"), 201); expect(await live()).toContain("Smarter Bidding.");
  });
  it("adds, orders, hides, archives, restores and deletes", async () => {
    const list = async () => (await site()).entries.FAQ.map((f) => f.key);
    expect((await owner.post("/console/site/entries").send({ kind: "FAQ", data: { title: "Half a question" }, publish: true })).status).toBe(400);
    const e = ok<Entry>(await owner.post("/console/site/entries").send({ kind: "FAQ", data: { title: "Do you have an office?", text: "Yes.", category: "faqs-start" }, publish: true }), 201); expect((await list()).at(-1)).toBe(e.key);
    const ids = (await entries("FAQ")).map((x) => x.id); ok(await owner.put("/console/site/order").send({ kind: "FAQ", ids: [e.id, ...ids.filter((i) => i !== e.id)] })); expect((await list())[0]).toBe(e.key);
    ok(await act(e.id, "unpublish"), 201); expect(await list()).not.toContain(e.key);
    expect((await owner.delete(`/console/site/entries/${e.id}`)).status).toBe(400);
    ok(await act(e.id, "archive"), 201); expect((await act(e.id, "publish")).status).toBe(409); ok(await act(e.id, "restore"), 201); ok(await act(e.id, "publish"), 201); expect(await list()).toContain(e.key);
    const copy = ok<Entry>(await act(e.id, "duplicate"), 201); expect(copy).toMatchObject({ status: "DRAFT", title: "Do you have an office? (copy)" });
    ok(await act(e.id, "archive"), 201); ok(await owner.delete(`/console/site/entries/${e.id}`)); expect((await owner.get(`/console/site/entries/${e.id}`)).status).toBe(404);
    const own = await find("FAQ", "faq-what"); ok(await act(own.id, "archive"), 201); expect((await owner.delete(`/console/site/entries/${own.id}`)).status).toBe(400); await app.get(SiteService).seed(); expect(await list()).not.toContain("faq-what"); ok(await act(own.id, "restore"), 201); ok(await act(own.id, "publish"), 201);
  });
  it("refuses dangerous addresses and pictures from elsewhere", async () => {
    const link = (href: string) => owner.post("/console/site/entries").send({ kind: "LINK", data: { title: "X", place: "menu", href }, publish: true });
    for (const h of ["javascript:alert(1)", "//evil.example", "data:text/html,x", "ftp://x"]) expect((await link(h)).status, h).toBe(400);
    const p = await find("SCREEN", "screen-clients"); expect((await owner.put(`/console/site/entries/${p.id}`).send({ data: { ...p.data, image: "https://evil.example/a.png" }, publish: true })).status).toBe(400);
  });
  it("gives every article its own address", async () => {
    const a = await find("ARTICLE", "article-create-bid"), b = await find("ARTICLE", "article-assign-bid");
    expect((await owner.put(`/console/site/entries/${b.id}`).send({ data: { ...b.data, slug: a.data.slug }, publish: true })).status).toBe(400);
  });
  it("shows the workspaces of the organisation and of clients and vendors, none for a Bid Manager or Bid Executive, and drops a portal that is switched off", async () => {
    const names = async () => (await site()).entries.WORKSPACE.map((x) => x.data.title); expect(await names()).toEqual(["The workspace of your organisation", "Client Workspace", "Vendor Workspace"]);
    const { CatalogService } = await import("../src/common/catalog.service"), set = async (enabled: boolean) => { await prisma.feature.update({ where: { key: "client_workspaces" }, data: { enabled } }); app.get(CatalogService).invalidate(); app.get(SiteService).invalidate(); };
    await set(false); expect(await names()).not.toContain("Client Workspace"); await set(true); expect(await names()).toContain("Client Workspace");
  });
  it("leaves a redirect when a page gets another address, and takes it away when the address is used again", async () => {
    const to = async (from: string) => (await site()).entries.REDIRECT?.find((x) => x.data.from === from)?.data.to;
    const move = async (slug: string) => { const e = await find("ARTICLE", "article-create-bid"); ok(await owner.put(`/console/site/entries/${e.id}`).send({ data: { ...e.data, slug }, updatedAt: e.updatedAt, publish: true })); };
    await move("new-bid-guide"); expect(await to("/knowledge-base/create-a-bid")).toBe("/knowledge-base/new-bid-guide");
    await move("create-a-bid"); expect(await to("/knowledge-base/create-a-bid")).toBeUndefined(); expect(await to("/knowledge-base/new-bid-guide")).toBe("/knowledge-base/create-a-bid");
  });
  it("finds no mistake for search engines in the built-in website, and checks the codes of analytics", async () => {
    const r = ok<SeoReport>(await owner.get("/console/site/seo")); expect(r.pages.length).toBeGreaterThan(30);
    expect(r.pages.flatMap((x) => x.problems.filter((y) => y.level === "bad").map((y) => `${x.path}: ${y.text}`))).toEqual([]); expect(r.redirects.filter((x) => x.level === "bad")).toEqual([]);
    const t = ok<Record<string, SiteData>>(await owner.get("/console/site/settings")).tracking;
    for (const x of [{ ga: "UA-1" }, { ga: "G-AB12');alert(1)" }, { gtm: "G-AB12CD34" }]) expect((await owner.put("/console/site/settings/tracking").send({ ...t, ...x })).status, JSON.stringify(x)).toBe(400);
  });
  it("moves the entries of the earlier design to the archive once, and never again", async () => {
    const old = await prisma.siteEntry.create({ data: { kind: "SECTION", key: "home-hero", sort: 0, status: "PUBLISHED", builtin: true, edited: true, draft: { title: "Ours" }, live: { title: "Ours" } } });
    await prisma.siteSetting.deleteMany({ where: { key: "_design" } }); await app.get(SiteService).seed();
    expect(await prisma.siteEntry.findUniqueOrThrow({ where: { id: old.id } })).toMatchObject({ status: "ARCHIVED", draft: { title: "Ours" } }); expect((await site()).entries.SECTION[0].key).toBe("front-hero");
    await prisma.siteEntry.update({ where: { id: old.id }, data: { status: "PUBLISHED" } }); await app.get(SiteService).seed(); expect((await prisma.siteEntry.findUniqueOrThrow({ where: { id: old.id } })).status).toBe("PUBLISHED");
    await prisma.siteEntry.delete({ where: { id: old.id } }); app.get(SiteService).invalidate();
  });
  it("archives the dropped workspaces of Bid Managers and Bid Executives on a website that already runs, and keeps its order", async () => {
    const old = await prisma.siteEntry.create({ data: { kind: "WORKSPACE", key: "workspace-manager", sort: 10, status: "PUBLISHED", builtin: true, draft: { title: "Bid Manager Workspace" }, live: { title: "Bid Manager Workspace" } } });
    const hero = await prisma.siteEntry.findFirstOrThrow({ where: { key: "front-hero" } }); await prisma.siteEntry.update({ where: { id: hero.id }, data: { sort: 77 } });
    await prisma.siteSetting.update({ where: { key: "_design" }, data: { data: { version: 2 } } }); await app.get(SiteService).seed();
    expect((await prisma.siteEntry.findUniqueOrThrow({ where: { id: old.id } })).status).toBe("ARCHIVED"); expect((await prisma.siteEntry.findUniqueOrThrow({ where: { id: hero.id } })).sort).toBe(77);
    await prisma.siteEntry.update({ where: { id: hero.id }, data: { sort: hero.sort } }); await prisma.siteEntry.delete({ where: { id: old.id } }); app.get(SiteService).invalidate();
    expect(JSON.stringify((await site()).entries)).not.toMatch(/(Super( Admin)?|Bid (Manager|Executive))s? workspace/i);
  });
  it("keeps uploaded pictures, serves them safely and protects the ones in use", async () => {
    expect((await owner.post("/console/site/media").send({ name: "a.png", mime: "image/png", dataBase64: Buffer.from("<html>").toString("base64") })).status).toBe(400);
    const m = ok<{ id: string; url: string }>(await owner.post("/console/site/media").send({ name: "a.png", mime: "image/png", dataBase64: PNG }), 201), r = await guest.get(m.url.slice(4)); expect(r.status).toBe(200); expect(r.headers["content-security-policy"]).toContain("sandbox");
    const brand = ok<Record<string, SiteData>>(await owner.get("/console/site/settings")).brand; ok(await owner.put("/console/site/settings/brand").send({ ...brand, logoLight: m.url })); expect((await owner.delete(`/console/site/media/${m.id}`)).status).toBe(409);
    ok(await owner.put("/console/site/settings/brand").send(brand)); ok(await owner.delete(`/console/site/media/${m.id}`)); expect((await guest.get(m.url.slice(4))).status).toBe(404);
    const priv = await prisma.attachment.create({ data: { ownerId: "x", scope: "email", name: "secret.png", mime: "image/png", size: 3, data: Buffer.from("abc") } }); expect((await guest.get(`/public/site/media/${priv.id}`)).status).toBe(404);
  });
  it("writes every change into the activity log", async () => {
    const seen = new Set((await prisma.auditLog.findMany({ where: { action: { startsWith: "platform.website_" } } })).map((l) => l.action));
    for (const a of ["published", "changed", "archived", "restored", "deleted", "order", "settings", "reset", "picture_added"]) expect(seen.has(`platform.website_${a}`), a).toBe(true);
  });
});

describe("support enquiries", () => {
  const rows = () => prisma.siteEnquiry.findMany({ orderBy: { number: "asc" } });
  it("stores a question even without an address or mail server, and says so in the Console", async () => {
    const r = ok<{ ref: string }>(await guest.post("/public/site/enquiries").send(ask())); expect(r.ref).toBe("W-0001");
    const [e] = await rows(); expect(e.mailProblem).toContain("No support e-mail"); expect(JSON.stringify(r)).not.toContain("mail server");
    expect(ok<{ address: null; enquiries: { NEW: number } }>(await owner.get("/console/site"))).toMatchObject({ address: null, enquiries: { NEW: 1 } });
    expect(await prisma.notification.count({ where: { type: "site.enquiry" } })).toBe(1);
  });
  it("sends it to the configured address with the visitor as the reply address", async () => {
    ok(await owner.patch("/console/settings").send({ supportEmail: "help@sampbidx.example" }));
    const { SmtpService } = await import("../src/smtp/smtp.service"), smtp = app.get(SmtpService), was = smtp.canDeliverAccountMail.bind(smtp); smtp.canDeliverAccountMail = () => Promise.resolve(true);
    ok(await guest.post("/public/site/enquiries").send(ask({ subject: "Hello\r\nBcc: all@x.example", files: [{ name: "shot.png", mime: "image/png", dataBase64: PNG }] })));
    const e = (await rows()).at(-1)!, m = await prisma.emailLog.findUniqueOrThrow({ where: { id: e.mailLogId! } });
    expect(m).toMatchObject({ to: ["help@sampbidx.example"], replyTo: "vera@visitor.example", kind: "WEBSITE", tenantId: null, attachmentIds: e.attachmentIds }); expect(m.subject).toBe("[W-0002] Support: Hello Bcc: all@x.example");
    const support = ok<Record<string, SiteData>>(await owner.get("/console/site/settings")).support; ok(await owner.put("/console/site/settings/support").send({ ...support, salesEmail: "sales@sampbidx.example" }));
    ok(await guest.post("/public/site/enquiries").send(demo())); expect((await rows()).at(-1)!.sentTo).toBe("sales@sampbidx.example");
    smtp.canDeliverAccountMail = was;
    expect((await guest.get(`/files/${e.attachmentIds[0]}`)).status).toBe(401); expect((await sup.get(`/files/${e.attachmentIds[0]}`)).status).toBe(404); expect((await owner.get(`/files/${e.attachmentIds[0]}`)).status).toBe(200);
  });
  it("uses the address of the deployment until the Console saves another one", async () => {
    const saved = await prisma.siteSetting.findUnique({ where: { key: "support" } }); await prisma.siteSetting.deleteMany({ where: { key: "support" } });
    process.env.SITE_SUPPORT_EMAIL = "Desk@sampbidx.example";
    try {
      const address = async () => ok<{ address: string }>(await owner.get("/console/site")).address;
      const { support } = ok<Record<string, SiteData>>(await owner.get("/console/site/settings"));
      expect(support.email).toBe("desk@sampbidx.example"); expect(await address()).toBe("desk@sampbidx.example");
      expect(JSON.stringify(ok(await guest.get("/public/site")))).not.toContain("desk@sampbidx.example");
      ok(await owner.put("/console/site/settings/support").send({ ...support, email: "other@sampbidx.example" })); expect(await address()).toBe("other@sampbidx.example");
    } finally {
      delete process.env.SITE_SUPPORT_EMAIL; await prisma.siteSetting.deleteMany({ where: { key: "support" } });
      if (saved) await prisma.siteSetting.create({ data: { key: "support", data: saved.data as object } });
    }
  });
  it("keeps machines and wrong files out", async () => {
    const n = (await rows()).length;
    ok(await guest.post("/public/site/enquiries").send(ask({ website: "http://spam.example" })));
    for (const x of [{ took: 100 }, { email: "nobody" }, { message: "short" }, { files: [{ name: "a.exe", mime: "x/x", dataBase64: PNG }] }, { files: [{ name: "a.pdf", mime: "application/pdf", dataBase64: PNG }] }, { files: Array(4).fill({ name: "a.png", mime: "image/png", dataBase64: PNG }) }]) expect((await guest.post("/public/site/enquiries").send(ask(x))).status, JSON.stringify(x).slice(0, 60)).toBe(400);
    expect((await rows()).length).toBe(n);
    ok(await guest.post("/public/site/enquiries").send(ask({ message: "https://a.example ".repeat(9) }))); expect((await rows()).at(-1)).toMatchObject({ status: "SPAM", mailLogId: null });
    const twice = ask(); ok(await guest.post("/public/site/enquiries").send(twice)); ok(await guest.post("/public/site/enquiries").send(twice)); expect((await rows()).length).toBe(n + 2);
  });
  it("books a demo only with everything the team needs, and keeps the wish for the Console", async () => {
    for (const x of [{ company: "" }, { phone: "12" }, { country: "ZZ" }, { industry: "Made up" }, { wishDate: "2020-01-01" }, { wishDate: "soon" }, { wishTime: "3 am" }]) expect((await guest.post("/public/site/enquiries").send(demo(x))).status, JSON.stringify(x)).toBe(400);
    ok(await guest.post("/public/site/enquiries").send(demo({ landing: "/solutions/construction", source: "search.example" })));
    expect((await rows()).at(-1)).toMatchObject({ kind: "DEMO", company: "Visitor Ltd", country: "GB", industry: DEMO_INDUSTRIES[0], wishDate: DAY, wishTime: DEMO_TIMES[0], timeZone: "Europe/London", landing: "/solutions/construction", source: "search.example" });
    expect((await owner.get("/console/site/enquiries/export")).text).toContain(DAY);
    expect(ok<{ enquiries: { landing: string; demo: number }[] }>(await owner.get("/console/site/seo")).enquiries.find((e) => e.landing === "/solutions/construction")?.demo).toBe(1);
  });
  it("limits how often one visitor can write", async () => {
    process.env.TEST_RATE_LIMITS = "on"; resetRateLimits(); const s: number[] = [];
    for (let i = 0; i < 7; i++) s.push((await guest.post("/public/site/enquiries").send(ask({ email: `v${i}@visitor.example` }))).status);
    process.env.TEST_RATE_LIMITS = "off"; resetRateLimits(); expect(s).toEqual([200, 200, 200, 200, 200, 429, 429]);
  });
  it("can be handled, exported, closed as a form and deleted", async () => {
    const l = ok<{ total: number; items: { id: string; ref: string }[] }>(await owner.get("/console/site/enquiries?q=W-0002")); expect(l.items.map((x) => x.ref)).toEqual(["W-0002"]); expect(JSON.stringify(l)).not.toContain("visitor\"");
    ok(await owner.patch(`/console/site/enquiries/${l.items[0].id}`).send({ status: "DONE", note: "Answered" })); expect((await owner.get("/console/site/enquiries?status=DONE")).body.total).toBe(1);
    expect((await owner.get("/console/site/enquiries/export")).text).toContain("Vera Visitor");
    ok(await owner.delete(`/console/site/enquiries/${l.items[0].id}`)); expect(await prisma.attachment.count({ where: { scope: "site_enquiry" } })).toBe(0);
    const forms = ok<Record<string, SiteData>>(await owner.get("/console/site/settings")).forms; ok(await owner.put("/console/site/settings/forms").send({ ...forms, support: false })); expect((await guest.post("/public/site/enquiries").send(ask())).status).toBe(400);
  });
});

it("takes links to a closed page out of the texts", async () => {
  const pages = ok<Record<string, SiteData>>(await owner.get("/console/site/settings")).pages, faq = async () => JSON.stringify(ok<{ entries: object }>(await guest.get("/public/site")).entries);
  expect(await faq()).toContain("](/pricing)"); ok(await owner.put("/console/site/settings/pages").send({ ...pages, pricing: false }));
  expect(await faq()).not.toContain("](/pricing"); expect(await faq()).toContain("The pricing page shows"); ok(await owner.put("/console/site/settings/pages").send(pages));
});
it("knows a page for every kind of entry", () => { for (const k of SITE_KINDS) expect(k.fields.some((f) => f.key === k.title), k.key).toBe(true); });
