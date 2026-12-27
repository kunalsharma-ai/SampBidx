import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import sharp, { type Create } from "sharp";
import { agent, importFile, makeApp, resetDb, signIn, setupConsole } from "./helpers";
import { LogosService } from "../src/logos/logos.service";
import { findLogo, type Get } from "../src/logos/find";
import { readPage, robotsAllow } from "../src/logos/page";
import { drawLogo } from "../src/logos/picture";
import { logoBytes } from "../src/documents/logo";
import { PrismaService } from "../src/common/prisma.service";
import { fetchPublic } from "../src/onboarding/safe-fetch";

/** Logos of clients and vendors, read from their own websites. No real website is asked: `web` holds the pages. */
type A = ReturnType<typeof agent>; type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any
const prisma = new PrismaClient(); let app: INestApplication, logos: LogosService, sup: A, member: A, other: A, tenantId = "";
const ok = (r: { status: number; body: unknown }, status = 200) => { expect(r.status, JSON.stringify(r.body).slice(0, 500)).toBe(status); return r.body as Any; };
const web = new Map<string, { status?: number; mime?: string; data: string | Buffer }>(); let asked: string[] = [];
const get: Get = async (url) => { asked.push(url); const p = web.get(url); if (!p) throw Object.assign(new Error("gone"), web.has(`${new URL(url).origin}/`) ? { status: 404 } : { code: "ENOTFOUND" }); if (p.status) throw Object.assign(new Error("no"), { status: p.status }); return { data: Buffer.from(p.data as string), mime: p.mime ?? "text/html", url }; };
const svg = (color: string, w = 240, h = 60) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect x="4" y="4" width="${h - 8}" height="${h - 8}" fill="${color}"/><circle cx="${w - h}" cy="${h / 2}" r="${h / 3}" fill="${color}"/></svg>`;
const site = (host: string, color: string, title = host) => { web.set(`https://${host}/`, { data: `<html><head><title>${title}</title></head><body><header><a href="/"><img src="/brand/logo.svg" alt="${title}"></a></header></body></html>` }); web.set(`https://${host}/brand/logo.svg`, { mime: "image/svg+xml", data: svg(color) }); };
const add = async (body: object, a = sup) => ok(await a.post("/companies").send({ type: "CLIENT", ...body }), 201).id as string;
const look = async (id: string, a = sup) => ok(await a.get(`/companies/${id}/logo`));
const run = () => logos.run();

beforeAll(async () => {
  await resetDb(); const r = await makeApp(); app = r.app; logos = app.get(LogosService); logos.get = () => get; const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: Any) => f.implemented).map((f: Any) => f.key); const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const mk = async (slug: string) => { const c = (await owner.post("/console/clients").send({ name: slug, slug, planId: plan.id, admin: { name: "Rita Admin", email: `rita@${slug}.example` } })).body; return { id: c.client.id as string, a: await signIn(app, c.admin.username, null) }; };
  const one = await mk("one"); tenantId = one.id; sup = one.a; other = (await mk("two")).a;
  const team = (await sup.post("/org/teams").send({ name: "Ops" })).body.id; const p = (await sup.post("/org/users").send({ name: "Eddie", email: "eddie@one.example", workspaceId: team, role: "MEMBER" })).body; member = await signIn(app, p.username, null);
}, 90_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("reading a page", () => {
  it("prefers the declared logo and leaves out logos of customers", () => {
    const f = readPage(`<head><title>Acme | Home</title><link rel="icon" href="/f.ico"><link rel="apple-touch-icon" sizes="180x180" href="touch.png"><meta property="og:image" content="/hero-photo.jpg">
      <script type="application/ld+json">{"@graph":[{"@type":"Organization","name":"Acme","logo":{"@type":"ImageObject","url":"https://cdn.example/acme.png"}}]}</script></head>
      <body><header><a href="/"><img data-src="/img/acme-logo.svg" src="data:image/gif;base64,R0lGOD"></a></header><section class="client-logos"><img src="/clients/bigco-logo.png"></section><footer><img src="/iso-logo.png"></footer></body>`, "https://acme.example/en/");
    expect(f.candidates.slice(0, 3).map((c) => c.url)).toEqual(["https://cdn.example/acme.png", "https://acme.example/img/acme-logo.svg", "https://acme.example/en/touch.png"]);
    expect(f.candidates.some((c) => /bigco|iso-logo|hero/.test(c.url))).toBe(false); expect(f.names).toEqual(["Acme | Home", "Acme"]);
  });
  it("follows robots.txt", () => {
    const t = "User-agent: *\nDisallow: /private\nAllow: /private/logo\n\nUser-agent: BadBot\nDisallow: /"; expect([robotsAllow(t, "/"), robotsAllow(t, "/private/x"), robotsAllow(t, "/private/logo.png")]).toEqual([true, false, true]);
    expect(robotsAllow("User-agent: a\nUser-agent: *\nDisallow: /", "/")).toBe(false); expect(robotsAllow("User-agent: *\nDisallow:", "/")).toBe(true); expect(robotsAllow("User-agent: *\nDisallow: /*.svg$", "/a/logo.svg")).toBe(false);
  });
});

describe("the picture", () => {
  const png = (o: Create, over?: string) => { const s = sharp({ create: o }); return (over ? s.composite([{ input: Buffer.from(over) }]) : s).png().toBuffer(); };
  it("becomes a small clean PNG, cut to its edges", async () => {
    const p = (await drawLogo(await png({ width: 1200, height: 900, channels: 4, background: "#ffffff" }, svg("#0a58ca", 400, 100))))!; expect(p.width).toBeLessThanOrEqual(480); expect(p.height).toBeLessThanOrEqual(160); expect(p.width / p.height).toBeGreaterThan(2.5); expect(p.png.length).toBeLessThan(300_000); expect(p.png.subarray(1, 4).toString()).toBe("PNG");
  });
  it("puts a white logo on a dark ground so that it can be read on paper", async () => { const p = (await drawLogo(Buffer.from(svg("#ffffff"))))!; expect(p.minus).toBeGreaterThan(0); const { data } = await sharp(p.png).raw().toBuffer({ resolveWithObject: true }); expect(data[0]).toBeLessThan(40); });
  it("refuses what is no logo", async () => {
    expect(await drawLogo(Buffer.from("<html>not a picture</html>"))).toBeNull(); expect(await drawLogo(await png({ width: 1, height: 1, channels: 4, background: "#000" }))).toBeNull(); expect(await drawLogo(await png({ width: 200, height: 80, channels: 3, background: "#336699" }))).toBeNull();
    expect(await drawLogo(Buffer.from(`<!DOCTYPE svg [<!ENTITY a "aaaa">]>${svg("#f00")}`))).toBeNull(); expect(await drawLogo(await png({ width: 1600, height: 60, channels: 3, background: "#fff" }, svg("#f00", 1600, 60)))).toBeNull();
  });
});

describe("companies get their logo by themselves", () => {
  let acme = "", vendor = "";
  it("from the website, and from a business e-mail when there is none", async () => {
    site("acme.example", "#c1121f"); site("fieldco.example", "#0f766e"); acme = await add({ name: "Acme Foods", website: "acme.example" }); vendor = await add({ type: "VENDOR", name: "Field Company", contacts: [{ name: "Vik", email: "vik@fieldco.example", isPrimary: true }] });
    expect(await look(acme)).toMatchObject({ state: "WAITING", looking: true }); await run();
    const a = await look(acme); expect(a).toMatchObject({ state: "FOUND", automatic: true, siteFrom: "WEBSITE", looking: false }); expect(await look(vendor)).toMatchObject({ state: "FOUND", siteFrom: "EMAIL", site: "https://fieldco.example/" });
    const pic = await sup.get(a.logoUrl.replace("/api", "")); expect(pic.headers["content-type"]).toBe("image/png"); expect((await logoBytes(app.get(PrismaService), tenantId, a.logoUrl))?.length, "quotation PDF").toBeGreaterThan(100); expect((await sup.get("/logos/map")).body).toMatchObject({ of: { [acme]: a.logoUrl }, names: { "acme foods": a.logoUrl } });
    expect(ok(await sup.get("/companies?kind=clients")).find((c: Any) => c.id === acme).logoUrl).toBe(a.logoUrl); expect(await prisma.auditLog.count({ where: { tenantId, action: "company.logo_fetched" } })).toBe(2);
  });
  it("also when the company was imported, without touching what people see as last changed", async () => {
    site("import.example", "#5b21b6"); const r = await importFile(sup, "clients", { name: "c.csv", dataBase64: Buffer.from("Company name,Website\nImport One,import.example\nImport Two,\n").toString("base64") }); expect(r.error).toBeNull();
    const c = await prisma.company.findFirstOrThrow({ where: { tenantId, name: "Import One" } }); await run(); const n = await prisma.company.findUniqueOrThrow({ where: { id: c.id } }); expect(n.logoUrl).toMatch(/^\/api\/public\/assets\//); expect(+n.updatedAt).toBe(+c.updatedAt);
    expect(await look((await prisma.company.findFirstOrThrow({ where: { tenantId, name: "Import Two" } })).id)).toMatchObject({ state: "NO_SITE" }); asked = []; await run(); expect(asked).toEqual([]);
  });
  it("never from a free mailbox, a shared page or our own domain", async () => {
    for (const [i, x] of [{ contacts: [{ name: "G", email: "someone@gmail.com" }] }, { website: "https://www.linkedin.com/company/x" }, { contacts: [{ name: "Own", email: "eddie@one.example" }] }].entries()) { asked = []; const id = await add({ name: `Žluť ${i} 株式`, ...x }); await run(); expect((await look(id)).state).toBe("NO_SITE"); expect(asked).toEqual([]); }
  });
  it("proposes a website by name, and uses it only after a person agrees", async () => {
    site("blueriver.com", "#1d4ed8", "Blue River | Welcome"); site("greenhill.com", "#15803d", "greenhill.com is for sale"); const id = await add({ name: "Blue River Pvt Ltd" }), no = await add({ name: "Green Hill" }); await run();
    expect(await look(no)).toMatchObject({ state: "NO_SITE" }); expect(await look(id)).toMatchObject({ state: "SUGGESTED", site: "https://blueriver.com", logoUrl: null }); expect((await sup.post(`/companies/${id}/logo/site`).send({ website: "linkedin.com/x" })).status).toBe(400);
    ok(await sup.post(`/companies/${id}/logo/site`).send({ website: "https://blueriver.com" })); await run(); expect(await look(id)).toMatchObject({ state: "FOUND", website: "https://blueriver.com" });
  });
  it("never replaces or brings back what a person decided", async () => {
    const mine = (await sharp({ create: { width: 60, height: 40, channels: 3, background: "#111" } }).png().toBuffer()).toString("base64"); const up = ok(await sup.put(`/companies/${acme}/logo`).send({ dataBase64: mine })).logoUrl;
    expect(await look(acme)).toMatchObject({ state: "UPLOADED", automatic: false }); ok(await sup.patch(`/companies/${acme}`).send({ notes: "x", website: "fieldco.example" })); await run(); expect((await look(acme)).logoUrl).toBe(up); expect((await sup.post(`/companies/${acme}/logo/fetch`)).status).toBe(400);
    ok(await sup.put(`/companies/${acme}/logo`).send({ dataBase64: null })); ok(await sup.patch(`/companies/${acme}`).send({ website: "acme.example" })); ok(await sup.post("/logos/clients/fetch")); await run(); expect(await look(acme)).toMatchObject({ state: "REMOVED", logoUrl: null });
    ok(await sup.post(`/companies/${acme}/logo/fetch`)); await run(); expect(await look(acme)).toMatchObject({ state: "FOUND" });
  });
  it("keeps an upload that arrives while the website is read", async () => {
    site("slow.example", "#b45309"); const id = await add({ name: "Slow Site", website: "slow.example" }); const mine = (await sharp({ create: { width: 60, height: 40, channels: 3, background: "#222" } }).png().toBuffer()).toString("base64"); let up = "";
    logos.get = () => async (u, a, m) => { if (u.endsWith("logo.svg")) up = ok(await sup.put(`/companies/${id}/logo`).send({ dataBase64: mine })).logoUrl; return get(u, a, m); }; await run(); logos.get = () => get; expect(up).toBeTruthy(); expect(await look(id)).toMatchObject({ logoUrl: up, state: "UPLOADED" });
  });
  it("follows a corrected website and drops the logo of the wrong one", async () => {
    const before = (await look(vendor)).logoUrl; ok(await sup.patch(`/companies/${vendor}`).send({ notes: "nothing about the site" })); asked = []; await run(); expect(asked).toEqual([]);
    site("rightco.example", "#7c2d12"); ok(await sup.patch(`/companies/${vendor}`).send({ website: "rightco.example" })); await run(); const now = await look(vendor); expect(now.site).toBe("https://rightco.example/"); expect(now.logoUrl).not.toBe(before);
    ok(await sup.patch(`/companies/${vendor}`).send({ website: "nowhere.example" })); await run(); const f = await look(vendor); expect(f).toMatchObject({ state: "FAILED", logoUrl: null, note: "The website address does not exist or cannot be found" }); expect(+new Date(f.nextAt)).toBeGreaterThan(Date.now());
  });
  it("tries again later, a few times only", async () => {
    for (let i = 0; i < 6; i++) { await prisma.companyLogo.updateMany({ where: { companyId: vendor, nextAt: { not: null } }, data: { nextAt: new Date(Date.now() - 1000) } }); await run(); }
    expect(await prisma.companyLogo.findUnique({ where: { companyId: vendor } })).toMatchObject({ state: "FAILED", attempts: 4, nextAt: null }); site("nowhere.example", "#be185d"); ok(await sup.post("/logos/vendors/fetch")); await run(); expect((await look(vendor)).state).toBe("FOUND");
  });
  it("keeps the logo when the same website is down for a moment", async () => { const had = (await look(vendor)).logoUrl; web.set("https://nowhere.example/", { status: 503, data: "" }); ok(await sup.post(`/companies/${vendor}/logo/fetch`)); await run(); expect(await look(vendor)).toMatchObject({ state: "FOUND", logoUrl: had }); });
});

describe("rights", () => {
  it("shows counts, keeps organisations apart and leaves changes to those who may edit", async () => {
    const o = ok(await sup.get("/logos/clients")); expect(o.withLogo).toBe(o.counts.FOUND + o.counts.UPLOADED); expect(o.items.every((x: Any) => !x.logoUrl)).toBe(true); const id = (await prisma.company.findFirstOrThrow({ where: { tenantId, type: "CLIENT" } })).id;
    expect((await other.get(`/companies/${id}/logo`)).status).toBe(404); expect((await other.post(`/companies/${id}/logo/fetch`)).status).toBe(404); expect(ok(await other.get("/logos/map"))).toEqual({ of: {}, names: {} }); expect((await sup.get("/logos/people")).status).toBe(404);
    const u = await prisma.user.findFirstOrThrow({ where: { email: "eddie@one.example" } }); const me = ok(await member.get("/auth/me")); expect(u.id).toBeTruthy(); const may = ["edit", "full"].includes(me.access.clients?.level); expect((await member.post("/logos/clients/fetch")).status).toBe(may ? 200 : 403);
  });
});

describe("safety", () => {
  let s: Server, port = 0; const until = () => Date.now() + 5000;
  beforeAll(async () => { s = createServer((q, r) => { if (q.url === "/away") { r.writeHead(302, { location: "http://169.254.169.254/latest" }); return r.end(); } if (q.url === "/loop") { r.writeHead(302, { location: "/loop" }); return r.end(); } if (q.url === "/big") { r.writeHead(200); return r.end(Buffer.alloc(200_000)); } if (q.url === "/slow") return; r.writeHead(200, { "content-type": "text/html" }); r.end("ok"); }); await new Promise<void>((d) => s.listen(0, "127.0.0.1", d)); port = (s.address() as AddressInfo).port; });
  afterAll(() => { s.closeAllConnections(); s.close(); delete process.env.INTEGRATIONS_ALLOW_PRIVATE; });
  it("never opens an address inside the network", async () => {
    for (const u of [`http://127.0.0.1:${port}/`, "http://localhost/", "http://2130706433/", "http://[::1]/", "http://[::ffff:10.0.0.1]/", "http://169.254.169.254/", "http://db.internal/", "file:///etc/passwd", "ftp://a.example/", "http://a:b@acme.example/"]) await expect(fetchPublic(u, { accept: "*/*", maxBytes: 1000, until: until() }), u).rejects.toThrow();
    const f = await findLogo("http://10.0.0.5/"); expect(f).toEqual({ state: "FAILED", note: "This address is not a public website" });
  });
  it("limits redirects, size and time", async () => {
    process.env.INTEGRATIONS_ALLOW_PRIVATE = "true"; const u = (p: string) => `http://127.0.0.1:${port}${p}`; const f = (p: string, o = {}) => fetchPublic(u(p), { accept: "*/*", maxBytes: 100_000, until: until(), ...o });
    expect((await f("/")).data.toString()).toBe("ok"); await expect(f("/loop")).rejects.toThrow(/too often/); await expect(f("/big")).rejects.toThrow(/too large/); await expect(f("/slow", { timeoutMs: 200 })).rejects.toThrow(/too long/);
  });
  it("checks every hop of a redirect", async () => {
    // The first hop is allowed for this one test, the second is not
    process.env.INTEGRATIONS_ALLOW_PRIVATE = "true"; const p = fetchPublic(`http://127.0.0.1:${port}/away`, { accept: "*/*", maxBytes: 1000, until: until() }); delete process.env.INTEGRATIONS_ALLOW_PRIVATE; await expect(p).rejects.toMatchObject({ message: expect.stringMatching(/Internal network/) });
  });
});
