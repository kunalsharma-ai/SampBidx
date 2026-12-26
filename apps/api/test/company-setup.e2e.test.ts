import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { deflateSync } from "node:zlib";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";
import { CompanyService } from "../src/company/company.service";

process.env.SYSTEM_MAIL_TRANSPORT = "memory";
const prisma = new PrismaClient();
type A = ReturnType<typeof agent>;
let app: INestApplication, owner: A, sup: A, admin: A, member: A, other: A, svc: CompanyService, id: string, otherId: string, planId: string, bigPlan: string;
const PASS = "N3w!Secure-Pass";
const b64 = (s: string) => Buffer.from(s).toString("base64");
const kinds = async (email: string) => (await prisma.notification.findMany({ where: { user: { email }, category: "company" } as never, orderBy: { createdAt: "asc" } }).catch(async () => prisma.notification.findMany({ where: { userId: (await prisma.user.findUniqueOrThrow({ where: { email } })).id, category: "company" }, orderBy: { createdAt: "asc" } }))).map((n) => n.type);
const meterOf = async (a: A, key: string) => (await a.get("/company/usage")).body.meters.find((m: { key: string }) => m.key === key);
/** A small valid PNG */
function png(w = 8, h = 8) {
  const crc = (b: Buffer) => { let c = ~0; for (const x of b) { c ^= x; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const chunk = (t: string, d: Buffer) => { const b = Buffer.concat([Buffer.from(t), d]); const l = Buffer.alloc(4), e = Buffer.alloc(4); l.writeUInt32BE(d.length); e.writeUInt32BE(crc(b)); return Buffer.concat([l, b, e]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from("89504e470d0a1a0a", "hex"), chunk("IHDR", head), chunk("IDAT", deflateSync(Buffer.alloc((w * 3 + 1) * h, 120))), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}
async function person(tenantId: string, email: string, role: "SUPER_ADMIN" | "ADMIN" | "MEMBER", extra: object = {}) {
  const o = await prisma.user.findFirstOrThrow({ where: { tenantId, role: "SUPER_ADMIN" } });
  return prisma.user.create({ data: { tenantId, email, name: email.split("@")[0], role, passwordHash: o.passwordHash, mustChangePassword: false, activatedAt: new Date(), ...extra } });
}
const setLimits = (l: object) => owner.put(`/console/companies/${id}/limits`).send(l);
const REGION = { country: "IN", timeZone: "Asia/Kolkata", currency: "INR", dateFormat: "DD-MM-YYYY", timeFormat: "12", numberFormat: "en-IN", weekStart: 0, dialCode: "+91", language: "hi", financialYearStart: 4, workingDays: [1, 2, 3, 4, 5, 6], start: "09:30", end: "18:30", holidays: ["2027-01-26"] };

beforeAll(async () => {
  await resetDb(); const m = await makeApp(); app = m.app; svc = app.get(CompanyService);
  owner = await setupConsole(app, m.setupCode as string, "C0nsole!Secure-Pass");
  const all = (await owner.get("/console/features")).body.map((f: { key: string }) => f.key) as string[];
  planId = (await owner.post("/console/plans").send({ name: "Growth", category: "Business", price: "1200", currency: "USD", billingCycle: "ANNUAL", discountPercent: 10, features: all.filter((k) => k !== "contracts" && k !== "workflows"), limits: { users: 8, storageGb: 5 } })).body.id;
  bigPlan = (await owner.post("/console/plans").send({ name: "Scale", price: "2400", billingCycle: "ANNUAL", listed: true, features: all, limits: { users: 50, storageGb: 50 } })).body.id;
  await owner.post("/console/plans").send({ name: "Secret", price: "1", billingCycle: "ANNUAL", features: all, limits: { users: 50, storageGb: 50 } });
  const make = async (slug: string) => { const c = await owner.post("/console/clients").send({ name: `${slug} Research`, slug, planId, country: "IN", contactName: "Asha", contactEmail: `hello@${slug}.io`, validUntil: new Date(Date.now() + 200 * 86400_000).toISOString(), admin: { name: `${slug} Owner`, email: `owner@${slug}.io` } }); expect(c.status).toBe(201); return c.body.client.id as string; };
  id = await make("alpha"); otherId = await make("beta");
  sup = await signIn(app, "owner@alpha.io", null); other = await signIn(app, "owner@beta.io", null);
  await person(id, "admin@alpha.io", "ADMIN", { manageScope: "ORG" }); await person(id, "member@alpha.io", "MEMBER");
  admin = await signIn(app, "admin@alpha.io", PASS); member = await signIn(app, "member@alpha.io", PASS);
}, 90000);
afterAll(async () => { await app?.close(); await prisma.$disconnect(); });

describe("who may do what", () => {
  it("lets Admins look, Members not, and hides amounts from both", async () => {
    expect((await member.get("/company")).status).toBe(403);
    const a = await admin.get("/company"); expect(a.status).toBe(200); expect(a.body).toMatchObject({ canEdit: false, canConfigure: false }); expect(a.body.plan.price).toBeUndefined();
    const p = await admin.get("/company/plan"); expect(p.body.payments).toBeUndefined(); expect(p.body.price).toBeUndefined(); expect(JSON.stringify(p.body)).not.toContain("1080");
    for (const r of [admin.put("/company/profile").send({ name: "X Corp" }), admin.put("/company/regional").send(REGION), admin.put("/company/setup").send({ confirm: "company" }), admin.get("/company/history"), admin.post("/company/request").send({ kind: "QUESTION", text: "Hello there" })]) expect((await r).status).toBe(403);
    expect((await owner.get("/company")).status).toBe(403); expect((await sup.get("/console/companies")).status).toBe(403); expect((await sup.put(`/console/companies/${id}/limits`).send({ admins: 99 })).status).toBe(403);
  });
  it("gives an Admin with Edit the profile but not plan, regional settings or invoices", async () => {
    const u = await prisma.user.findUniqueOrThrow({ where: { email: "admin@alpha.io" } });
    expect((await sup.put(`/org/users/${u.id}/access`).send({ access: { company_setup: { level: "edit", visibility: "visible" } } })).status).toBe(200);
    expect((await admin.put("/company/profile").send({ industry: "Technology" })).status).toBe(200); expect((await admin.put("/company/regional").send(REGION)).status).toBe(403);
  });
});

describe("profile", () => {
  it("saves every detail once, where quotations and the Console read it", async () => {
    const r = await sup.put("/company/profile").send({ name: "Alpha Insights Pvt Ltd", displayName: "Alpha", website: "alpha.io", email: "Office@alpha.io", phone: "+91 98765 43210", altPhone: "+91 11 4000 1234", taxId: "07AAACA1234A1Z5", registrationNo: "U72200", country: "in", industry: "Healthcare", description: "Research", established: 2009, companySize: "51-200", employees: 84, contactName: "Asha Rao", contactEmail: "asha@alpha.io", repName: "Ravi Rao", repTitle: "Director", social: [{ network: "LinkedIn", url: "https://linkedin.com/company/alpha" }] });
    expect(r.status).toBe(200); expect(r.body).toMatchObject({ name: "Alpha Insights Pvt Ltd", email: "office@alpha.io", taxId: "07AAACA1234A1Z5", established: 2009 });
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id } }); expect(t).toMatchObject({ name: "Alpha Insights Pvt Ltd", contactName: "Asha Rao", country: "IN", taxId: "07AAACA1234A1Z5" }); expect(t.branding).toMatchObject({ displayName: "Alpha", website: "alpha.io", email: "office@alpha.io" });
    expect(await prisma.companyProfile.count({ where: { tenantId: id } })).toBe(1); expect((await owner.get(`/console/companies/${id}`)).body.profile.registrationNo).toBe("U72200");
    expect((await other.get("/company/profile")).body).toMatchObject({ name: "beta Research", registrationNo: "" });
    const again = await sup.put("/company/profile").send({ employees: 85 }); expect(again.body).toMatchObject({ employees: 85, industry: "Healthcare", displayName: "Alpha" });
  });
  it("names the field that is wrong and refuses what it does not know", async () => {
    for (const [b, path] of [[{ email: "x" }, "email"], [{ website: "not a site" }, "website"], [{ established: 3000 }, "established"], [{ country: "XX" }, "country"], [{ phone: "abc" }, "phone"], [{ name: " " }, "name"]] as const) { const r = await sup.put("/company/profile").send(b); expect(r.status).toBe(400); expect(r.body.fields[0].path).toBe(path); }
    expect((await sup.put("/company/profile").send({ planId: bigPlan })).status).toBe(400); expect((await sup.put("/company/profile").send({ social: [{ network: "X", url: "javascript:alert(1)" }] })).status).toBe(400);
  });
  it("keeps one registered office and prints its address, and leaves other companies alone", async () => {
    const reg = await sup.post("/company/offices").send({ kind: "REGISTERED", name: "Head office", address: "12 MG Road", city: "Delhi", state: "Delhi", postal: "110001", country: "IN" }); expect(reg.status).toBe(201);
    expect(((await sup.get("/org/settings")).body.branding as { address: string }).address).toBe("12 MG Road, 110001 Delhi, Delhi, India");
    expect((await sup.post("/company/offices").send({ kind: "REGISTERED", name: "Second", address: "Somewhere 1" })).status).toBe(400);
    const op = await sup.post("/company/offices").send({ kind: "OPERATIONAL", name: "Operations", address: "Tower B", city: "Gurugram", country: "IN" }); expect(op.status).toBe(201);
    expect((await other.patch(`/company/offices/${op.body.id}`).send({ name: "Mine" })).status).toBe(404); expect((await other.post(`/company/offices/${op.body.id}/remove`)).status).toBe(404);
    await sup.put("/org/settings").send({ branding: { address: "Own text on quotations" } }); await sup.patch(`/company/offices/${reg.body.id}`).send({ address: "14 MG Road" });
    expect(((await sup.get("/org/settings")).body.branding as { address: string }).address).toBe("Own text on quotations");
    expect((await sup.get("/company/profile")).body.offices.map((o: { kind: string }) => o.kind)).toEqual(["REGISTERED", "OPERATIONAL"]);
  });
  it("stores logo, banner and papers, private to the company", async () => {
    const logo = await sup.put("/org/logo").send({ dataBase64: png() }); expect(logo.status).toBe(200); const cover = await sup.put("/company/cover").send({ dataBase64: png(16, 4) }); expect(cover.status).toBe(200); expect((await sup.put("/company/cover").send({ dataBase64: b64("<svg/>") })).status).toBe(400);
    const p = (await sup.get("/company/profile")).body; expect(p).toMatchObject({ logoUrl: logo.body.logoUrl, coverUrl: cover.body.coverUrl });
    expect((await sup.post("/company/files").send({ kind: "Tax registration", title: "GST certificate", name: "gst.exe", mime: "application/pdf", dataBase64: b64("x") })).status).toBe(400);
    expect((await sup.post("/company/files").send({ kind: "Tax registration", title: "GST certificate", name: "gst.pdf", mime: "application/pdf", dataBase64: b64("%PDF-1.4 test") })).status).toBe(201);
    const [f] = (await sup.get("/company/files")).body; expect((await sup.get(`/files/${f.file.id}`)).status).toBe(200); expect((await admin.get(`/files/${f.file.id}`)).status).toBe(200);
    for (const a of [member, other, owner]) expect((await a.get(`/files/${f.file.id}`)).status).toBe(404);
    expect((await other.post(`/company/files/${f.id}/remove`)).status).toBe(404); expect((await sup.post(`/company/files/${f.id}/remove`)).status).toBe(200); expect(await prisma.attachment.count({ where: { id: f.file.id } })).toBe(0);
  });
});

describe("regional settings", () => {
  it("are one truth for calendar, turnaround time, quotations and every page", async () => {
    expect((await sup.get("/auth/me")).body.tenant.regional).toBeNull();
    expect((await sup.put("/company/regional").send({ ...REGION, timeZone: "Mars/Base" })).status).toBe(400); expect((await sup.put("/company/regional").send({ ...REGION, end: "08:00" })).status).toBe(400); expect((await sup.put("/company/regional").send({ ...REGION, holidays: ["2027-02-30"] })).status).toBe(400);
    const r = await sup.put("/company/regional").send(REGION); expect(r.status).toBe(200); expect(r.body).toMatchObject({ ...REGION, configured: true });
    expect((await sup.get("/schedule/rules")).body).toMatchObject({ timezone: "Asia/Kolkata", workingDays: [1, 2, 3, 4, 5, 6], startHour: 9, endHour: 19, holidays: ["2027-01-26"] });
    expect((await sup.get("/tat/settings")).body).toMatchObject({ timezone: "Asia/Kolkata", start: "09:30", end: "18:30" }); expect((await sup.get("/tat/settings")).body.rules.length).toBeGreaterThan(3);
    expect((await sup.get("/org/settings")).body.settings).toMatchObject({ defaultCurrency: "INR", financialYearStart: 4 });
    const me = (await member.get("/auth/me")).body; expect(me.tenant.regional).toEqual({ timeZone: "Asia/Kolkata", dateFormat: "DD-MM-YYYY", timeFormat: "12", numberFormat: "en-IN", weekStart: 0, currency: "INR" }); expect(me.preferences.language).toBe("hi");
    expect((await other.get("/auth/me")).body.tenant.regional).toBeNull();
  });
  it("lets a person's own language win and keeps one zone when the calendar is changed elsewhere", async () => {
    const me = (await member.get("/auth/me")).body; await member.put("/auth/preferences").send({ ...me.preferences, language: "fr" }); expect((await member.get("/auth/me")).body.preferences.language).toBe("fr");
    const rules = (await sup.get("/schedule/rules")).body; expect((await sup.put("/schedule/rules").send({ ...rules, timezone: "Asia/Dubai" })).status).toBe(200); expect((await sup.get("/company/regional")).body.timeZone).toBe("Asia/Dubai"); expect((await sup.get("/tat/settings")).body.timezone).toBe("Asia/Dubai");
    await sup.put("/company/regional").send(REGION);
  });
  it("never converts amounts or moves moments that exist", async () => {
    const c = await prisma.company.create({ data: { tenantId: id, code: "C-1", type: "CLIENT", name: "Old Client", currency: "EUR" } }); const at = new Date("2026-03-01T10:00:00Z");
    const rfq = await prisma.rfq.create({ data: { tenantId: id, ref: "RFQ-T-1", title: "Old", clientId: c.id, dueAt: at } });
    await sup.put("/company/regional").send({ ...REGION, currency: "USD", timeZone: "America/New_York" });
    expect((await prisma.company.findUniqueOrThrow({ where: { id: c.id } })).currency).toBe("EUR"); expect((await prisma.rfq.findUniqueOrThrow({ where: { id: rfq.id } })).dueAt).toEqual(at);
    await sup.put("/company/regional").send(REGION);
  });
  it("writes downloads in the clock of the company", async () => {
    await prisma.rfq.updateMany({ where: { tenantId: id, ref: "RFQ-T-1" }, data: { receivedAt: new Date("2026-12-31T20:15:00Z") } });
    const csv = await sup.get("/ops/rfqs/export?format=csv"); expect(csv.status).toBe(200); expect(csv.text).toContain("01-01-2027, 1:45 AM");
  });
});

describe("limits", () => {
  it("has no limit per role until the Console sets one, then keeps it in every way in", async () => {
    expect((await meterOf(sup, "admins")).limit).toBeNull();
    expect((await setLimits({ admins: 1, superAdmins: 0 })).status).toBe(400); expect((await setLimits({ admins: 1, superAdmins: 1 })).status).toBe(200);
    const add = await sup.post("/org/users").send({ name: "Second Admin", email: "admin2@alpha.io", role: "ADMIN", manageScope: "ORG" }); expect(add.status).toBe(403); expect(add.body).toMatchObject({ code: "limit_reached", limit: "admins", most: 1 }); expect(add.body.message).toContain("1 active Admin");
    const m = await prisma.user.findUniqueOrThrow({ where: { email: "member@alpha.io" } });
    expect((await sup.put(`/org/users/${m.id}/role`).send({ role: "SUPER_ADMIN" })).status).toBe(403); expect((await sup.put(`/org/users/${m.id}/role`).send({ role: "ADMIN", manageScope: "ORG" })).status).toBe(403); expect((await prisma.user.findUniqueOrThrow({ where: { id: m.id } })).role).toBe("MEMBER");
    // The total number of users set by the older form stays, and the older form keeps the new limits.
    await owner.patch(`/console/clients/${id}`).send({ limitOverrides: { users: 9 } }); const l = (await owner.get(`/console/companies/${id}`)).body.limits.now; expect(l).toMatchObject({ users: 9, admins: 1, superAdmins: 1 });
    await setLimits({ admins: null }); expect((await sup.post("/org/users").send({ name: "Second Admin", email: "admin2@alpha.io", role: "ADMIN", manageScope: "ORG" })).status).toBe(201); expect((await owner.get(`/console/companies/${id}`)).body.limits.now.users).toBe(9);
  });
  it("never throws anybody out when a limit is lowered", async () => {
    await setLimits({ admins: 1 }); expect(await prisma.user.count({ where: { tenantId: id, role: "ADMIN", status: "ACTIVE" } })).toBe(2);
    const a2 = await prisma.user.findUniqueOrThrow({ where: { email: "admin2@alpha.io" } }); await prisma.user.update({ where: { id: a2.id }, data: { title: "Lead" } });
    const p = (await sup.get("/company/people")).body; expect(p.roles.admins).toMatchObject({ active: 1, pending: 1 }); expect(p.free.admins).toBe(0); await setLimits({});
  });
  it("counts clients, vendors and requests, two at once included", async () => {
    await setLimits({ clients: 2, vendors: 0 }); const mk = (name: string, type = "CLIENT") => sup.post("/companies").send({ name, type, currency: "INR", country: "IN" });
    const two = await Promise.all([mk("Parallel One"), mk("Parallel Two")]); expect(two.map((r) => r.status).sort()).toEqual([201, 403]); expect((await mk("Vendor One", "VENDOR")).body.limit).toBe("vendors");
    const used = await meterOf(sup, "clients"); expect(used).toMatchObject({ used: 2, limit: 2, level: "reached" });
    const c = await prisma.company.findFirstOrThrow({ where: { tenantId: id, name: { startsWith: "Parallel" } } }); await prisma.company.update({ where: { id: c.id }, data: { archivedAt: new Date() } }); expect((await mk("Third")).status).toBe(201);
    await expect(prisma.company.update({ where: { id: c.id }, data: { archivedAt: null } })).rejects.toThrow(/sbx_limit:clients:2/);
    const n = (await meterOf(sup, "rfqsPerMonth")).used; await setLimits({ rfqsPerMonth: n + 1 }); const rfq = (t: string) => prisma.rfq.create({ data: { tenantId: id, ref: t, title: t } }); const r1 = await rfq("R-1"); await prisma.rfq.delete({ where: { id: r1.id } });
    await expect(rfq("R-2")).rejects.toThrow(/sbx_limit:rfqsPerMonth/); await expect(prisma.rfq.create({ data: { tenantId: otherId, ref: "R-1", title: "Other company" } })).resolves.toBeTruthy(); await setLimits({});
  });
  it("stops downloads and uploads when the month or the storage is used up", async () => {
    const used = (await meterOf(sup, "exportsPerMonth")).used; expect(used).toBeGreaterThan(0); await setLimits({ exportsPerMonth: used + 1, uploadsPerMonth: 0 });
    expect((await sup.get("/ops/rfqs/export?format=csv")).status).toBe(200); const no = await sup.get("/ops/rfqs/export?format=csv"); expect(no.status).toBe(403); expect(no.body.limit).toBe("exportsPerMonth"); expect((await sup.get("/rate-cards/template.xlsx")).status).toBe(200);
    const up = () => sup.post("/company/files").send({ kind: "Other", title: "Paper", name: "a.pdf", mime: "application/pdf", dataBase64: b64("abc") }); expect((await up()).body.limit).toBe("uploadsPerMonth"); await setLimits({}); expect((await up()).status).toBe(201);
    await prisma.attachment.create({ data: { tenantId: id, ownerId: "x", scope: "documents", name: "big.pdf", mime: "application/pdf", size: 2_000_000_000, data: Buffer.from("x") } }); await owner.patch(`/console/clients/${id}`).send({ limitOverrides: { users: 9, storageGb: 1 } });
    expect((await up()).body).toMatchObject({ limit: "storageGb", most: 1 }); expect((await sup.get("/storage")).body).toMatchObject({ limitBytes: 1024 ** 3 });
    // The logo and the PDF of a quotation are never held back.
    expect((await sup.put("/org/logo").send({ dataBase64: png() })).status).toBe(200); await prisma.attachment.deleteMany({ where: { tenantId: id, name: "big.pdf" } }); await owner.patch(`/console/clients/${id}`).send({ limitOverrides: { users: 9 , storageGb: 5} });
  });
  it("follows the upload rules of the company", async () => {
    const prefs = { startPage: { super: "company", admin: "home", member: "bids" }, uploads: { maxMb: 1, kinds: ["documents"] }, companyNotices: { email: true, admins: false } }; expect((await sup.put("/company/preferences").send(prefs)).status).toBe(200); expect((await sup.get("/auth/me")).body.tenant.startPage).toBe("company"); expect((await member.get("/auth/me")).body.tenant.startPage).toBe("bids");
    const up = (name: string, size = 10) => sup.post("/company/files").send({ kind: "Other", title: "Paper", name, mime: "application/octet-stream", dataBase64: Buffer.alloc(size, 65).toString("base64") });
    expect((await up("a.xlsx")).status).toBe(400); expect((await up("a.pdf", 1_200_000)).body.message).toContain("1 MB"); expect((await up("a.pdf")).status).toBe(201); await sup.put("/company/preferences").send({ ...prefs, uploads: { maxMb: 8, kinds: ["documents", "sheets", "images", "archives", "other"] } });
  });
});

describe("plan, features and payments", () => {
  it("shows the plan, its price after discount and only offers the Console released", async () => {
    const p = (await sup.get("/company/plan")).body; expect(p).toMatchObject({ name: "Growth", category: "Business", status: "active", price: { amount: "1080.00", currency: "USD", own: false }, money: true }); expect(p.offers.map((o: { name: string }) => o.name)).toEqual(["Scale"]); expect(p.offers[0].gains).toContain("Contract Management");
    const f = (await sup.get("/company/features")).body.items as { key: string; state: string; upgradeIn: string[] }[]; const of = (k: string) => f.find((x) => x.key === k)!; expect(of("contracts")).toMatchObject({ state: "upgrade", upgradeIn: ["Scale"] }); expect(of("rfqs").state).toBe("included"); expect(of("company_setup").state).toBe("included");
  });
  it("tells the Super Admins about changes of the Console at once", async () => {
    await owner.patch(`/console/clients/${id}`).send({ extraFeatures: ["contracts"], removedFeatures: ["reports"] });
    const f = (await sup.get("/company/features")).body.items as { key: string; state: string }[]; expect(f.find((x) => x.key === "contracts")!.state).toBe("additional"); expect(f.find((x) => x.key === "reports")!.state).toBe("restricted"); expect((await sup.get("/reports/library")).status).toBe(403);
    await owner.patch(`/console/clients/${id}`).send({ planId: bigPlan }); const got = await kinds("owner@alpha.io"); for (const k of ["company.features_added", "company.features_removed", "company.plan_changed", "company.limits_changed", "company.limit_reached"]) expect(got).toContain(k); expect(await kinds("member@alpha.io")).toEqual([]);
    expect((await sup.get("/company/plan")).body.name).toBe("Scale"); await owner.patch(`/console/clients/${id}`).send({ planId, extraFeatures: [], removedFeatures: [] });
  });
  it("keeps an own price, invoices and receipts, for the right people only", async () => {
    expect((await owner.put(`/console/companies/${id}/commercial`).send({ price: "950.50", currency: null, note: "", purchasedAt: null })).status).toBe(400);
    expect((await owner.put(`/console/companies/${id}/commercial`).send({ price: "950.50", currency: "EUR", note: "Founding client", purchasedAt: "2026-01-05" })).status).toBe(200); expect((await sup.get("/company/plan")).body).toMatchObject({ price: { amount: "950.50", currency: "EUR", own: true }, agreement: "Founding client" });
    const pay = await owner.post(`/console/companies/${id}/payments`).send({ planName: "Growth", amount: "950.50", taxLabel: "GST 18%", taxAmount: "171.09", currency: "EUR", dueAt: "2020-01-01" }); expect(pay.status).toBe(201); expect(pay.body).toMatchObject({ total: "1121.59", status: "DUE" }); const path = `/company/payments/${pay.body.id}`;
    const pdf = await sup.get(`${path}/invoice`); expect(pdf.status).toBe(200); expect(pdf.headers["content-type"]).toBe("application/pdf"); expect(pdf.body.subarray(0, 4).toString()).toBe("%PDF"); expect((await sup.get(`${path}/receipt`)).status).toBe(400);
    for (const a of [other, admin, member]) expect([403, 404]).toContain((await a.get(`${path}/invoice`)).status); expect((await owner.get("/console/companies")).body.companies.find((c: { id: string }) => c.id === id)).toMatchObject({ due: 1, overdue: 1 });
    const set = (status: string) => owner.patch(`/console/companies/${id}/payments/${pay.body.id}`).send({ status, method: "Bank transfer" }); expect((await set("REFUNDED")).status).toBe(400); expect((await set("PAID")).status).toBe(200); expect((await sup.get(`${path}/receipt`)).status).toBe(200); expect((await owner.patch(`/console/companies/${otherId}/payments/${pay.body.id}`).send({ status: "DUE" })).status).toBe(404);
    expect((await kinds("owner@alpha.io")).filter((k) => k.startsWith("company.payment"))).toEqual(["company.payment_due", "company.payment_paid"]);
  });
  it("sends a request to the SampBidx team and brings the answer back", async () => {
    const r = await sup.post("/company/request").send({ kind: "UPGRADE", about: bigPlan, text: "We need contracts." }); expect(r.status).toBe(200); expect((await sup.get("/company/plan")).body.requests).toHaveLength(1);
    const k = (await owner.get(`/console/companies/${id}`)).body.requests[0]; expect(k.messages[0].body).toBe("Scale: We need contracts."); expect((await owner.post(`/console/companies/${otherId}/requests/${k.id}/answer`).send({ text: "Hello" })).status).toBe(404);
    expect((await owner.post(`/console/companies/${id}/requests/${k.id}/answer`).send({ text: "Done from Monday." })).status).toBe(200); expect((await sup.get("/company/plan")).body.requests).toHaveLength(0); expect((await sup.get("/company/notices?kind=answers")).body.items[0].params.text).toBe("Done from Monday.");
  });
});

describe("people, notices and setup", () => {
  it("counts real people, each in one state only", async () => {
    await person(id, "s1@alpha.io", "MEMBER", { status: "INACTIVE", suspendedAt: new Date() }); await person(id, "s2@alpha.io", "MEMBER", { status: "INACTIVE" }); await person(id, "s3@alpha.io", "MEMBER", { status: "ARCHIVED" });
    const p = (await sup.get("/company/people")).body; const rows = await prisma.user.findMany({ where: { tenantId: id } }); expect(p).toMatchObject({ total: rows.length - 1, archived: 1, suspended: 1, deactivated: 1, inactive: 2, seats: rows.filter((x) => x.status === "ACTIVE").length }); expect(p.free.users).toBe(9 - p.seats); expect(p.roles.members.suspended).toBe(1);
  });
  it("warns once per level and starts again after the usage fell", async () => {
    await prisma.notification.deleteMany({ where: { tenantId: id } }); await prisma.usageNotice.deleteMany({ where: { tenantId: id } }); await prisma.company.deleteMany({ where: { tenantId: id, name: "Third" } });
    const used = (await meterOf(sup, "clients")).used; const count = async () => (await prisma.notification.findMany({ where: { tenantId: id, type: { in: ["company.usage", "company.limit_reached"] }, params: { path: ["key"], equals: "clients" } } })).length;
    const only = async (clients: number) => { await prisma.tenant.update({ where: { id }, data: { limitOverrides: { users: 100, clients } } }); await svc.watchUsage(id); return count(); };
    expect(await only(used)).toBe(1); await svc.watchUsage(id); expect(await count()).toBe(1); expect(await only(used * 100)).toBe(1); expect(await only(used)).toBe(2);
    expect((await owner.put("/console/companies/rules").send({ thresholds: { info: 80, warning: 70, critical: 90 } })).status).toBe(400); expect((await owner.put("/console/companies/rules").send({ thresholds: { info: 50, warning: 60, critical: 90 } })).status).toBe(200); expect((await sup.get("/company/usage")).body.thresholds).toEqual({ info: 50, warning: 60, critical: 90 }); await setLimits({});
  });
  it("continues the setup where it was left and finishes only when the facts are there", async () => {
    const s0 = (await other.get("/company/setup")).body; expect(s0).toMatchObject({ percent: 0, finished: false }); await other.put("/company/setup").send({ confirm: "company", current: "branding" });
    expect((await other.get("/company/setup")).body.steps[0].status).toBe("completed"); const early = await other.put("/company/setup").send({ finish: true }); expect(early.status).toBe(400); expect(early.body.step).toBe("regional");
    await other.put("/company/regional").send({ ...REGION, language: "" }); const done = await other.put("/company/setup").send({ finish: true }); expect(done.body).toMatchObject({ finished: true, percent: 100 }); expect((await other.put("/company/setup").send({ confirm: "nothing" })).status).toBe(400); expect((await sup.get("/company/setup")).body.finished).toBe(false);
  });
  it("keeps the history without the internal notes of the Console", async () => {
    await owner.patch(`/console/clients/${id}`).send({ phone: "+91 1", reason: "INTERNAL-NOTE" }); const h = await sup.get("/company/history"); expect(h.status).toBe(200); expect(JSON.stringify(h.body)).not.toContain("INTERNAL-NOTE"); const acts = h.body.map((x: { action: string }) => x.action); for (const a of ["company.profile_updated", "company.regional_updated", "platform.company_limits_updated", "platform.company_payment_added"]) expect(acts).toContain(a);
    const log = await prisma.auditLog.findFirstOrThrow({ where: { tenantId: id, action: "company.regional_updated" }, orderBy: { id: "asc" } }); expect(log.before).toMatchObject({ configured: false }); expect(log.after).toMatchObject({ timeZone: "Asia/Kolkata" });
  });
  it("still shows the plan after the end of the subscription, and goes away with the company", async () => {
    await owner.patch(`/console/clients/${id}`).send({ validUntil: "2025-01-01" }); expect((await sup.get("/company/plan")).body.status).toBe("expired"); expect((await sup.post("/company/request").send({ kind: "QUESTION", text: "Please renew" })).status).toBe(200); expect((await sup.put("/company/profile").send({ employees: 1 })).status).toBeGreaterThanOrEqual(400);
    const cols = await prisma.$queryRaw<{ t: string }[]>`SELECT table_name AS t FROM information_schema.columns WHERE table_schema = 'public' AND column_name = 'tenantId' AND table_name IN ('CompanyProfile','CompanyOffice','CompanyFile','SubscriptionPayment','UsageCounter','UsageNotice')`; expect(cols).toHaveLength(6);
  });
});
