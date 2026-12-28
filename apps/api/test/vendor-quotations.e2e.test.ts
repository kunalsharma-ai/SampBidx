import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { createServer, Server, Socket, type AddressInfo } from "net";
import { resetRateLimits } from "../src/common/ratelimit";
import { QuotesService } from "../src/quotes/quotes.service";
import { agent, giveTeam, makeApp, resetDb, setupConsole, signIn } from "./helpers";

/** From "Get Pricing from Vendors" to the selected vendor: links, codes, registration, the form, revisions, comparison and what vendors must never see. All companies and prices are invented. */
type A = ReturnType<typeof agent>; type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const prisma = new PrismaClient(); let app: INestApplication; let sup: A, ex: A, other: A, web: A; let tenantId = "", team = "", bidId = "", rfq = ""; const v: Record<string, string> = {}; let smtp: Server, port = 0; const sent: { mail: string; rcpt: string[] }[] = [];
const ok = <T = Obj>(r: { status: number; body: unknown }, status = 200) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body as T; };
const plain = (m: string) => m.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16))); const day = (n: number) => new Date(Date.now() + n * 86_400_000); const ymd = (n: number) => day(n).toISOString().slice(0, 10);
const mailsTo = (who: string) => sent.filter((m) => m.rcpt.some((r) => r.includes(who)));
function startSmtp() {
  smtp = createServer((s: Socket) => { let data = false, buf = "", rcpt: string[] = []; s.on("error", () => undefined); s.write("220 test ESMTP\r\n");
    s.on("data", (chunk) => { buf += chunk.toString("utf8"); for (;;) {
      if (data) { const end = buf.indexOf("\r\n.\r\n"); if (end < 0) return; sent.push({ mail: buf.slice(0, end), rcpt }); buf = buf.slice(end + 5); data = false; s.write("250 OK\r\n"); rcpt = []; continue; }
      const i = buf.indexOf("\r\n"); if (i < 0) return; const line = buf.slice(0, i); buf = buf.slice(i + 2); const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === "EHLO" || cmd === "HELO") s.write("250-test\r\n250 OK\r\n"); else if (cmd === "RCPT") { rcpt.push(/<([^>]+)>/.exec(line)![1]); s.write("250 OK\r\n"); } else if (cmd === "DATA") { data = true; s.write("354 go\r\n"); } else if (cmd === "QUIT") { s.write("221 bye\r\n"); s.end(); } else s.write("250 OK\r\n"); } });
  });
  return new Promise<void>((r) => smtp.listen(0, "127.0.0.1", () => { port = (smtp.address() as AddressInfo).port; r(); }));
}
const answer = (cpi: string, x: Obj = {}, fields: Obj = {}) => ({ currency: "USD", way: "COUNTRY", lines: [{ country: "GB", cpi }, { country: "DE", cpi }], fields: { totalDays: "14", feasibility: "FULL", sampleCapacity: "300", ...fields }, ...x });
const CODE = /Subject: (\d{6}) is your code/;
/** The code leaves through the organisation's own mail connection. It is taken out of the box, so that counting mails stays simple. */
const code = () => { const i = sent.map((m) => CODE.test(m.mail)).lastIndexOf(true); return CODE.exec(sent.splice(i, 1)[0].mail)![1]; };
const enter = async (link: string, email: string) => { ok(await web.post(`/public/quote/${link}/code`).send({ email })); return web.post(`/public/quote/${link}/verify`).send({ email, code: code() }); };
const confirm = (t: string, x: Obj = {}) => web.post(`/public/vendor/${t}/confirm`).send({ company: "Any Company", contact: "Any Person", email: "any@one.example", ...x });
const submit = (t: string, a: Obj, key = `key-${Math.random().toString(36).slice(2, 12)}`) => web.post(`/public/vendor/${t}/submit`).send({ answer: a, key });
const newBid = async (title = "Snack usage study") => { const clientId = v.client; const id = ok(await sup.post("/bids").send({ title, clientId, category: "quantitative", currency: "USD", specs: [["GB", 200], ["DE", 100]].map(([country, sampleSize]) => ({ country, values: { methodology: "Online survey (CAWI)", sampleSize, loi: 15, ir: 40, audience: "Adults 18-45" } })) }), 201).id as string; await prisma.bid.update({ where: { id }, data: { workspaceId: team } }); return id; };
const form = { fields: { totalDays: "required", feasibility: "required", sampleCapacity: "optional", discount: "optional", taxPercent: "optional", pmCost: "optional", advancePercent: "optional", validUntil: "optional", certifications: "optional" }, ways: ["COUNTRY", "LINES", "TOTAL"], documents: "optional" };
const request = async (bid: string, vendorIds: string[], x: Obj = {}) => ok(await sup.post(`/bids/${bid}/vendor-pricing/requests`).send({ vendorIds, title: "Snack usage study", brief: "Online study about snacks for Zenith Beverages.", requirements: [{ country: "GB", sampleSize: 200, loi: 15, ir: 40 }, { country: "DE", sampleSize: 100, loi: 15, ir: 40 }], deadline: day(5).toISOString(), form, ...x }), 201);
const personal = async (id: string, name: string) => { const d = ok(await sup.get(`/vendor-quotes/${id}`)); const row = d.rows.find((r: Obj) => r.vendor.name === name); return { id: row.id as string, token: (ok(await sup.post(`/vendor-quotes/${id}/invites/${row.id}/share`).send({ way: "WHATSAPP" })).url as string).split("/v/")[1] }; };

beforeAll(async () => {
  await resetDb(); process.env.SMTP_ALLOW_PLAINTEXT = "true"; await startSmtp(); const r = await makeApp(); app = r.app; const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9"); web = agent(app);
  const features = (await owner.get("/console/features")).body.filter((f: Obj) => f.implemented).map((f: Obj) => f.key); const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features })).body;
  const org = async (slug: string) => { const c = (await owner.post("/console/clients").send({ name: `${slug} Org`, slug, planId: plan.id, admin: { name: "Rita Admin", email: `rita@${slug}.example` } })).body; return { id: c.client.id as string, s: await signIn(app, c.admin.username, null) }; }; const a = await org("quote-org"); sup = a.s; tenantId = a.id; other = (await org("else-org")).s;
  await prisma.smtpConfig.create({ data: { tenantId, provider: "CUSTOM", host: "127.0.0.1", port, encryption: "STARTTLS", authEnabled: false, fromName: "Quote Org", fromEmail: "bids@quote.example", status: "CONNECTED", timeoutSec: 3 } });
  team = (await sup.post("/org/teams").send({ name: "Ops" })).body.id; ex = await signIn(app, (await sup.post("/org/users").send({ name: "Eddie Exec", email: "eddie@quote.example", workspaceId: team, role: "MEMBER" })).body.username, null); await prisma.workspace.update({ where: { id: team }, data: { shareRecords: true } });
  v.client = ok(await sup.post("/companies").send({ type: "CLIENT", name: "Zenith Beverages", currency: "USD", country: "GB", contacts: [{ name: "Marta Lopez", email: "marta@zenith.example", isPrimary: true }] }), 201).id;
  for (const name of ["PanelWorks", "FieldNet", "SurveyLand", "BlockedCo"]) v[name] = ok(await sup.post("/companies").send({ type: "VENDOR", name, country: "GB", city: "Leeds", currency: "USD", contacts: [{ name: `${name} Contact`, email: `sales@${name.toLowerCase()}.example`, phone: "+44 20 7946 0000", isPrimary: true }] }), 201).id;
  await prisma.company.update({ where: { id: v.BlockedCo }, data: { vendorStatus: "INACTIVE" } }); bidId = await newBid();
}, 90_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); smtp.close(); });

describe("Asking many vendors with one link", () => {
  let link = "", linkId = ""; const session: Record<string, string> = {};
  it("prepares a request without vendors and creates a public link only after a clear yes", async () => {
    const r = await request(bidId, [], { openToLinks: true, deliverables: "Tables for Zenith Beverages" }); rfq = r.requestId; expect((await sup.post(`/vendor-quotes/${rfq}/links`).send({ kind: "PUBLIC" })).body.message).toMatch(/anybody/i);
    const l = ok(await sup.post(`/vendor-quotes/${rfq}/links`).send({ kind: "PUBLIC", confirmPublic: true, maxVendors: 3 }), 201); expect(l.expiresAt).toBeTruthy(); linkId = l.id; link = (l.url as string).split("/quote/")[1]; expect(link).toMatch(/^ql_.{43}$/);
    const row = await prisma.quoteLink.findUniqueOrThrow({ where: { id: linkId } }); expect(JSON.stringify(row)).not.toContain(link);
  });
  it("shows a stranger who asks and until when, and nothing of the request", async () => {
    const p = ok(await web.get(`/public/quote/${link}`)); expect(p).toMatchObject({ open: true, newVendors: true }); expect(Object.keys(p).sort()).toEqual(["captcha", "deadline", "logoUrl", "newVendors", "open", "organisation", "ref", "title"]); expect((await web.get("/public/quote/ql_wrong")).status).toBe(404); expect((await web.get(`/public/vendor/${link}`)).status).toBe(404);
  });
  it("lets nobody in without the code, and gives five guesses", async () => {
    ok(await web.post(`/public/quote/${link}/code`).send({ email: "sales@panelworks.example" })); const good = code(); const bad = good === "111111" ? "222222" : "111111";
    for (let i = 0; i < 5; i++) expect((await web.post(`/public/quote/${link}/verify`).send({ email: "sales@panelworks.example", code: bad })).status).toBe(400); expect((await web.post(`/public/quote/${link}/verify`).send({ email: "sales@panelworks.example", code: good })).status).toBe(400);
  });
  it("knows a vendor of the directory and fills in the details without changing the record", async () => {
    const r = ok(await enter(link, "Sales@PanelWorks.example")); expect(r.known).toBe(true); session.panel = r.session; const p = ok(await web.get(`/public/vendor/${session.panel}`)); expect(p.profile).toMatchObject({ company: "PanelWorks", city: "Leeds", phone: "+44 20 7946 0000" }); expect(p.vendorCode).toBeTruthy(); expect(JSON.stringify(p)).not.toMatch(/zenith|marta/i);
    ok(await confirm(session.panel, { company: "PanelWorks Ltd", phone: "+44 20 7946 0999" })); expect((await prisma.company.findUniqueOrThrow({ where: { id: v.PanelWorks }, include: { contacts: true } }))).toMatchObject({ name: "PanelWorks", contacts: [{ phone: "+44 20 7946 0000" }] });
    const again = ok(await enter(link, "sales@panelworks.example")); expect(again.known).toBe(true); expect(await prisma.vendorInvite.count({ where: { vendorRfqId: rfq, vendorId: v.PanelWorks } })).toBe(1);
  });
  it("registers a new company that waits for approval and refuses a blocked one", async () => {
    const b = await enter(link, "sales@blockedco.example"); expect(b.status).toBe(403); expect(JSON.stringify(b.body)).not.toMatch(/inactive|blocked by/i);
    const r = ok(await enter(link, "hello@freshpanel.example")); expect(r.known).toBe(false); session.fresh = r.session; expect((await web.get(`/public/vendor/${r.session}`)).status).toBe(404);
    const data = { company: "Fresh Panel", contact: "Nora New", phone: "+49 30 1234567", country: "DE", city: "Berlin", took: 9000 }; expect((await web.post(`/public/quote-session/${r.session}/register`).send({ ...data, fax: "spam" })).status).toBe(400); expect((await web.post(`/public/quote-session/${r.session}/register`).send({ ...data, phone: "" })).status).toBe(400);
    const two = await Promise.all([1, 2].map(() => web.post(`/public/quote-session/${r.session}/register`).send(data))); expect(two.map((x) => x.status)).toEqual([201, 201]); const made = await prisma.company.findMany({ where: { name: "Fresh Panel" } }); expect(made).toHaveLength(1); expect(made[0]).toMatchObject({ vendorStatus: "PENDING", verifiedAt: null });
    expect(ok(await web.get(`/public/vendor/${r.session}`))).toMatchObject({ pendingApproval: true, vendor: "Fresh Panel" });
  });
  it("takes no more companies than the link allows", async () => { const s = ok(await enter(link, "sales@fieldnet.example")); expect(s.known).toBe(true); session.field = s.session; expect((await enter(link, "sales@surveyland.example")).status).toBe(400); });

  it("keeps drafts, checks the answers on the server and works the total out itself", async () => {
    ok(await web.post(`/public/vendor/${session.panel}/seen`)); ok(await web.put(`/public/vendor/${session.panel}/draft`).send({ answer: answer("4") })); expect(ok(await web.get(`/public/vendor/${session.panel}`)).draft.lines[0].cpi).toBe("4"); let d = ok(await sup.get(`/vendor-quotes/${rfq}`)); expect(d.rows.find((r: Obj) => r.vendor.name === "PanelWorks").stage).toBe("IN_PROGRESS"); expect(d.rows.find((r: Obj) => r.vendor.name === "FieldNet").stage).toBe("INVITED");
    const bad = await submit(session.panel, answer("4", {}, { totalDays: "", taxPercent: "300" })); expect(bad.status).toBe(400); expect(bad.body.fields.map((f: Obj) => f.path).sort()).toEqual(["fields.taxPercent", "fields.totalDays"]); expect((await submit(session.panel, answer("4", { lines: [{ country: "FR", cpi: "1" }] }))).status).toBe(400);
    const q = ok(await submit(session.panel, answer("4", {}, { pmCost: "200", discount: "100", taxPercent: "20", paymentTerms: "not asked", validUntil: ymd(30) }), "same-key-1"), 201); expect(q.code).toMatch(/^VQ-\d{4}-0001$/); expect(q.version).toBe(1); d = ok(await sup.get(`/vendor-quotes/${rfq}`)); const p = d.rows.find((r: Obj) => r.vendor.name === "PanelWorks").versions[0];
    expect([p.net, p.additional, p.tax, p.gross, p.netInBid, p.perUnit]).toEqual(["1100.00", "200.00", "260.00", "1560.00", 1300, 4.33]); expect(p.fields.paymentTerms).toBeUndefined();
    await expect.poll(() => mailsTo("panelworks").length).toBe(1); expect(plain(mailsTo("panelworks")[0].mail)).toContain(q.code);
  });
  it("makes one quotation of one submission and locks it", async () => {
    expect(ok(await submit(session.panel, answer("1"), "same-key-1"), 201).version).toBe(1); expect((await submit(session.panel, answer("3"))).body.message).toMatch(/locked/i); expect(await prisma.vendorQuote.count()).toBe(1);
    ok(await confirm(session.field)); const all = await Promise.all([1, 2, 3].map(() => submit(session.field, answer("3.5", {}, { advancePercent: "50", totalDays: "21", sampleCapacity: "150" }), "double-click"))); expect(all.map((r) => r.body.version)).toEqual([1, 1, 1]); const race = await Promise.all([submit(session.fresh, answer("5")), submit(session.fresh, answer("6"))]); expect(race.map((r) => r.status).sort()).toEqual([201, 400]); expect(await prisma.vendorQuote.count()).toBe(3);
  });
  it("shows a vendor only its own things", async () => {
    const p = JSON.stringify(ok(await web.get(`/public/vendor/${session.panel}`))); for (const s of ["FieldNet", "Fresh Panel", "SurveyLand", "Zenith", "score", "verdict", "enteredById", "tenantId"]) expect(p, s).not.toContain(s);
    const f = ok(await web.post(`/public/vendor/${session.field}/files`).send({ name: "offer.pdf", mime: "application/pdf", dataBase64: Buffer.from("%PDF-1.4 x").toString("base64") }), 201); expect((await web.get(`/public/vendor/${session.panel}/files/${f.id}`)).status).toBe(404); expect((await web.get(`/public/vendor/${session.field}/files/${f.id}`)).status).toBe(200);
    for (const [name, data] of [["run.exe", "MZ"], ["fake.pdf", "MZ no pdf"], ["page.html", "<script>"], ["pic.svg", "<svg/>"]]) expect((await web.post(`/public/vendor/${session.field}/files`).send({ name, mime: "application/pdf", dataBase64: Buffer.from(data).toString("base64") })).status, name).toBe(400);
  });
  it("closes the link at once, also for people who are inside, while the personal link stays", async () => {
    const mine = await personal(rfq, "PanelWorks"); ok(await sup.patch(`/vendor-quotes/${rfq}/links/${linkId}`).send({ expiresAt: day(2).toISOString() })); await prisma.quoteLink.update({ where: { id: linkId }, data: { expiresAt: new Date(Date.now() - 1000) } }); expect((await web.get(`/public/quote/${link}`)).status).toBe(404); expect((await web.get(`/public/vendor/${session.panel}`)).status).toBe(404);
    await prisma.quoteLink.update({ where: { id: linkId }, data: { expiresAt: day(2) } }); expect((await web.get(`/public/vendor/${session.panel}`)).status).toBe(200); const next = ok(await sup.post(`/vendor-quotes/${rfq}/links`).send({ kind: "PUBLIC", confirmPublic: true }), 201); expect((await web.get(`/public/quote/${link}`)).status).toBe(404); expect((await web.get(`/public/vendor/${session.panel}`)).status).toBe(404); expect((await web.get(`/public/vendor/${mine.token}`)).status).toBe(200);
    ok(await sup.delete(`/vendor-quotes/${rfq}/links/${next.id}`)); expect((await web.get(`/public/quote/${next.url.split("/quote/")[1]}`)).status).toBe(404);
  });
});

describe("Comparing, deciding, revising", () => {
  const get = async () => ok(await sup.get(`/vendor-quotes/${rfq}`)); const row = (d: Obj, n: string) => d.rows.find((r: Obj) => r.vendor.name === n);
  it("puts every quotation in one place, with differences, score and reasons", async () => {
    const d = await get(); expect(d.stats).toMatchObject({ invited: 3, received: 3, lowest: 1050, highest: expect.any(Number), waiting: 1 }); expect(row(d, "PanelWorks").fromLowest).toEqual({ amount: 250, percent: 23.8 }); expect(row(d, "FieldNet").fromLowest.amount).toBe(0); expect(row(d, "FieldNet").verdict.verdict).toBe("CHECK"); expect(row(d, "FieldNet").verdict.points.map((p: Obj) => p.text).join(" ")).toMatch(/only 50% of the sample/);
    // The lowest price is not simply the recommendation, and nothing is selected by itself.
    expect(d.stats.recommended.vendor).toBe("PanelWorks"); expect(d.stats.selected).toBeNull(); expect(row(d, "PanelWorks").score.parts.find((p: Obj) => p.key === "commercial").reason).toMatch(/23.8% above/);
    const manual = await request(bidId, [v.SurveyLand]); const i = manual.inviteIds[0]; await sup.post(`/bids/${bidId}/vendor-pricing/invites/${i}/quote`).send({ currency: "USD", lines: [], totalCost: "900", channel: "PHONE" }); const e = await get(); expect(row(e, "SurveyLand").versions[0]).toMatchObject({ source: "MANUAL", channel: "PHONE", netInBid: 900 }); expect(e.stats.lowest).toBe(900); ok(await sup.post(`/bids/${bidId}/vendor-pricing/invites/${i}/status`).send({ action: "CANCELLED" }), 201);
  });
  it("warns when a price leaves too little of what the client pays", async () => {
    await prisma.bid.update({ where: { id: bidId }, data: { pricingResult: { grandTotal: "1200.00", taxTotal: "0.00" } } }); const d = await get(); expect(row(d, "PanelWorks").verdict).toMatchObject({ verdict: "STOP", margin: -8.3 }); expect(row(d, "FieldNet").verdict.margin).toBe(12.5);
  });
  it("converts other currencies only with a stored rate", async () => { const q = await prisma.vendorQuote.findFirstOrThrow({ where: { invite: { vendorId: v.FieldNet } } }); await prisma.vendorQuote.update({ where: { id: q.id }, data: { currency: "EUR" } }); let d = await get(); expect(row(d, "FieldNet").versions[0].netInBid).toBeNull(); expect(d.stats.withoutRate).toBe(1); expect(row(d, "FieldNet").verdict.verdict).toBe("STOP"); await prisma.vendorQuote.update({ where: { id: q.id }, data: { currency: "USD" } }); d = await get(); expect(row(d, "FieldNet").versions[0].netInBid).toBe(1050); });
  it("takes marks of the team and own weights into the score", async () => {
    const d0 = await get(); const f = row(d0, "FieldNet"); const d = ok(await sup.post(`/vendor-quotes/${rfq}/invites/${f.id}/evaluate`).send({ kind: "SCORE", scores: { quality: 100 } })); expect(row(d, "FieldNet").score.parts.find((p: Obj) => p.key === "quality")).toMatchObject({ value: 100, byHand: true });
    const zero = Object.fromEntries(["quality", "feasibility", "timeline", "performance", "experience", "compliance", "payment"].map((k) => [k, 0])); const w = ok(await sup.patch(`/vendor-quotes/${rfq}`).send({ scoring: { name: "Only price", weights: { commercial: 100, ...zero } } })); expect(w.stats.recommended.vendor).toBe("FieldNet"); expect((await sup.patch(`/vendor-quotes/${rfq}`).send({ scoring: { name: "x", weights: { commercial: 0, ...zero } } })).status).toBe(400); ok(await sup.patch(`/vendor-quotes/${rfq}`).send({ scoring: null }));
    ok(await sup.post("/vendor-quotes/templates").send({ name: "House", weights: { commercial: 50, ...zero, quality: 50 }, isDefault: true }), 201); expect((await get()).scoring.name).toBe("House"); await prisma.evaluationTemplate.deleteMany();
  });
  it("opens a quotation for one revision and keeps both versions", async () => {
    const d = await get(); const f = row(d, "FieldNet"), p = row(d, "PanelWorks"); ok(await sup.post(`/vendor-quotes/${rfq}/invites/${f.id}/evaluate`).send({ kind: "SHORTLISTED" })); ok(await sup.post(`/vendor-quotes/${rfq}/invites/${p.id}/evaluate`).send({ kind: "UNDER_EVALUATION" })); const me = await personal(rfq, "FieldNet");
    ok(await web.post(`/public/vendor/${me.token}/ask-revision`).send({ note: "We can do more" })); const a = ok(await sup.post(`/vendor-quotes/${rfq}/invites/${f.id}/revision`).send({ note: "Please cover the whole sample", until: day(1).toISOString() })); expect(row(a, "FieldNet").stage).toBe("REVISION_REQUESTED"); expect(row(a, "PanelWorks").stage).toBe("EVALUATION"); expect(a.mailed).toBe(true);
    expect(ok(await web.get(`/public/vendor/${me.token}`)).revision).toBeTruthy(); expect(ok(await submit(me.token, answer("3.8")), 201).version).toBe(2); const b = await get(); expect(row(b, "FieldNet")).toMatchObject({ stage: "REVISED" }); expect(row(b, "FieldNet").versions.map((x: Obj) => x.version)).toEqual([2, 1]); expect((await submit(me.token, answer("3"))).status).toBe(400);
  });
  it("keeps clarifications between the buyer and one vendor", async () => {
    const d = await get(); const p = await personal(rfq, "PanelWorks"), f = await personal(rfq, "FieldNet"); ok(await web.post(`/public/vendor/${p.token}/message`).send({ note: "Is the panel mixed?" }), 201); ok(await sup.post(`/vendor-quotes/${rfq}/messages`).send({ inviteIds: [row(d, "PanelWorks").id], note: "Yes, mixed is fine" })); expect((await sup.post(`/vendor-quotes/${rfq}/messages`).send({ inviteIds: [p.id], note: "Zenith Beverages wants it" })).status).toBe(400);
    ok(await sup.post(`/vendor-quotes/${rfq}/invites/${p.id}/evaluate`).send({ kind: "NOTE", text: "Internal: strong team" })); const mine = JSON.stringify(ok(await web.get(`/public/vendor/${p.token}`))), theirs = JSON.stringify(ok(await web.get(`/public/vendor/${f.token}`))); expect(mine).toContain("mixed is fine"); expect(mine).not.toContain("strong team"); expect(theirs).not.toContain("mixed is fine"); expect(theirs).not.toContain("Is the panel mixed");
  });
  it("selects only an approved vendor, by a person with a reason, and leaves the costing alone", async () => {
    let d = await get(); const fresh = row(d, "Fresh Panel"), panel = row(d, "PanelWorks"), field = row(d, "FieldNet"); const pick = (x: Obj, more: Obj = {}) => sup.post(`/vendor-quotes/${rfq}/select`).send({ quoteId: x.versions[0].id, reason: "Best mix of price and coverage", ...more });
    expect((await pick(fresh)).body.message).toMatch(/approve this new vendor/i); d = ok(await sup.post(`/vendor-quotes/${rfq}/invites/${fresh.id}/registration`).send({ decision: "APPROVE" })); expect(row(d, "Fresh Panel").vendor).toMatchObject({ status: "ACTIVE", verified: true }); expect((await sup.post(`/vendor-quotes/${rfq}/select`).send({ quoteId: panel.versions[0].id, reason: "" })).status).toBe(400); expect((await sup.post(`/vendor-quotes/${rfq}/select`).send({ quoteId: field.versions[1].id, reason: "older one" })).status).toBe(409);
    const before = await prisma.bid.findUniqueOrThrow({ where: { id: bidId } }); const both = await Promise.all([pick(panel, { tellVendor: true }), pick(field)]); expect(both.map((r) => r.status).sort()).toEqual([200, 409]); const won = await prisma.vendorSelection.findFirstOrThrow({ where: { vendorRfqId: rfq, cancelledAt: null } }); expect(JSON.stringify(won.snapshot)).toContain("PanelWorks"); const after = await prisma.bid.findUniqueOrThrow({ where: { id: bidId } }); expect([after.pricingInput, after.pricingResult, after.quotedValue]).toEqual([before.pricingInput, before.pricingResult, before.quotedValue]); expect(await prisma.costSheet.count({ where: { bidId } })).toBe(0);
    d = await get(); expect(d.rows.filter((r: Obj) => r.stage === "SELECTED")).toHaveLength(1); expect(d.rows.filter((r: Obj) => r.versions.length)).toHaveLength(4); d = ok(await sup.post(`/vendor-quotes/${rfq}/unselect`).send({ reason: "Client changed the scope" })); expect(d.status).toBe("SENT"); expect(d.selections[0].cancelReason).toMatch(/scope/); expect(row(d, "FieldNet").stage).toBe("REVISED"); ok(await pick(panel)); expect((await web.post(`/public/vendor/${(await personal(rfq, "FieldNet")).token}/submit`).send({ answer: answer("1"), key: "after-award" })).status).toBe(400);
  });
  it("exports Excel, CSV and PDF", async () => { for (const [f, type] of [["xlsx", "spreadsheetml"], ["csv", "text/csv"], ["pdf", "pdf"]]) { const r = await sup.get(`/vendor-quotes/${rfq}/export?format=${f}`); expect(r.status).toBe(200); expect(r.headers["content-type"]).toContain(type); if (f === "csv") expect(r.text).not.toContain("Zenith"); } });
  it("lists all requests with their figures", async () => { const l = ok(await sup.get("/vendor-quotes")); const x = l.items.find((i: Obj) => i.id === rfq); expect(x.stats).toMatchObject({ received: 3, selected: "PanelWorks" }); expect(l.totals.requests).toBe(2); });
});

describe("Selected vendors, e-mail and reminders", () => {
  let id = "", bid = "";
  it("lets only invited vendors through the link for selected vendors", async () => {
    bid = await newBid("Second study"); const r = await request(bid, [v.PanelWorks, v.FieldNet]); id = r.requestId; const l = ok(await sup.post(`/vendor-quotes/${id}/links`).send({ kind: "SELECTED" }), 201); const t = l.url.split("/quote/")[1]; expect(ok(await enter(t, "sales@fieldnet.example")).known).toBe(true); expect((await enter(t, "sales@surveyland.example")).status).toBe(403); expect((await enter(t, "nobody@new.example")).status).toBe(403); expect(await prisma.vendorInvite.count({ where: { vendorRfqId: id } })).toBe(2);
  });
  it("writes to many at once: each alone, with the right link, never twice", async () => {
    const pub = ok(await sup.post(`/vendor-quotes/${id}/links`).send({ kind: "PUBLIC", confirmPublic: true }), 201).url as string; sent.length = 0; const body = { vendorIds: [v.PanelWorks, v.SurveyLand, v.BlockedCo], emails: ["buyer@newvendor.example"], subject: "Quote for {{reference}}", message: "Dear {{name}},\n\nPlease quote.", key: "bulk-key-1" };
    expect((await sup.post(`/vendor-quotes/${id}/email`).send({ ...body, message: "For Zenith Beverages" })).body.leaks).toBeTruthy(); expect((await sup.post(`/vendor-quotes/${id}/email`).send({ ...body, emails: ["marta@zenith.example"] })).status).toBe(400); const r = ok(await sup.post(`/vendor-quotes/${id}/email`).send(body)); expect(r).toMatchObject({ sent: 3, failed: [] }); expect(r.skipped).toEqual(["BlockedCo (inactive)"]);
    expect(sent.every((m) => m.rcpt.length === 1)).toBe(true); expect(plain(mailsTo("newvendor")[0].mail)).toContain(pub); const p = plain(mailsTo("panelworks")[0].mail); expect(p).toContain("/v/vp_"); expect(p).toContain("PanelWorks Contact"); expect(p).not.toMatch(/SurveyLand|newvendor/); ok(await sup.post(`/vendor-quotes/${id}/email`).send(body)); expect(sent).toHaveLength(3);
  });
  it("reminds only vendors who still owe a quotation, once for each step", async () => {
    const q = app.get(QuotesService); const me = await personal(id, "PanelWorks"); ok(await confirm(me.token)); ok(await submit(me.token, answer("4")), 201); await expect.poll(() => mailsTo("panelworks").length).toBe(2); sent.length = 0; await prisma.vendorInvite.updateMany({ where: { vendorRfqId: id, emailedAt: { not: null } }, data: { emailedAt: day(-3) } });
    expect((await q.runReminders()).sent).toBe(1); expect(mailsTo("surveyland")).toHaveLength(1); expect((await q.runReminders()).sent).toBe(0); expect(sent).toHaveLength(1);
    await prisma.vendorRfq.update({ where: { id }, data: { deadline: new Date(Date.now() - 60_000) } }); await q.runReminders(); await q.runReminders(); expect(await prisma.quoteEvent.count({ where: { vendorRfqId: id, kind: "DEADLINE_PASSED" } })).toBe(1); expect(sent).toHaveLength(1); const d = ok(await sup.get(`/vendor-quotes/${id}`)); expect(d.rows.find((r: Obj) => r.vendor.name === "SurveyLand").stage).toBe("EXPIRED"); const s = await personal(id, "SurveyLand"); ok(await confirm(s.token)); expect((await submit(s.token, answer("4"))).body.message).toMatch(/deadline has passed/);
  });
  it("joins a new company with the vendor it really is", async () => {
    ok(await sup.patch(`/vendor-quotes/${id}`).send({ deadline: day(4).toISOString() })); const l = ok(await sup.post(`/vendor-quotes/${id}/links`).send({ kind: "PUBLIC", confirmPublic: true }), 201).url.split("/quote/")[1]; const s = ok(await enter(l, "team@freshpanel.example")).session; ok(await web.post(`/public/quote-session/${s}/register`).send({ company: "Fresh Panel GmbH", contact: "Olaf", phone: "+49 30 999999", country: "DE", city: "Berlin", took: 5000 }), 201);
    const d = ok(await sup.get(`/vendor-quotes/${id}`)); const x = d.rows.find((r: Obj) => r.vendor.name === "Fresh Panel GmbH"); const t = ok<Obj[]>(await sup.get(`/vendor-quotes/${id}/invites/${x.id}/twins`)); expect(t.map((y) => y.name)).toEqual(["Fresh Panel"]); const a = ok(await sup.post(`/vendor-quotes/${id}/invites/${x.id}/registration`).send({ decision: "MERGE", into: t[0].id })); expect(a.rows.find((r: Obj) => r.id === x.id).vendor.name).toBe("Fresh Panel"); expect((await web.get(`/public/vendor/${s}`)).status).toBe(200);
  });
});

describe("Who may do what", () => {
  it("keeps organisations apart and follows the rights of a person", async () => {
    expect((await other.get(`/vendor-quotes/${rfq}`)).status).toBe(404); expect((await other.post(`/vendor-quotes/${rfq}/links`).send({ kind: "SELECTED" })).status).toBe(404); expect(ok(await other.get("/vendor-quotes")).items).toEqual([]); expect((await web.get(`/vendor-quotes/${rfq}`)).status).toBe(401);
    expect((await ex.get(`/vendor-quotes/${rfq}`)).status).toBe(403); ok(await giveTeam(sup, team, { bids: "edit", vendors: "view", view_costs: "view", vendor_pricing: "view", vendor_compare: "none", vendor_links: "none" })); const d = ok(await ex.get(`/vendor-quotes/${rfq}`)); expect(d.stats.lowest).toBeNull(); expect(d.rows.every((r: Obj) => r.score === null && r.verdict === null)).toBe(true); expect(d.links).toEqual([]); expect(d.reviews).toEqual([]);
    const inv = d.rows[0].id; for (const [u, b] of [[`/vendor-quotes/${rfq}/links`, { kind: "SELECTED" }], [`/vendor-quotes/${rfq}/select`, {}], [`/vendor-quotes/${rfq}/invites/${inv}/evaluate`, { kind: "NOTE", text: "x" }], [`/vendor-quotes/${rfq}/invites/${inv}/share`, { way: "COPY" }], [`/vendor-quotes/${rfq}/invites/${inv}/registration`, { decision: "APPROVE" }]] as const) expect((await ex.post(u).send(b)).status, u).toBe(403); expect((await ex.get(`/vendor-quotes/${rfq}/export`)).status).toBe(403);
  });
  it("adds vendors to a running request and counts a shared personal link as sent", async () => {
    const id = (await request(await newBid("Added later"), [v.PanelWorks], { openToLinks: true })).requestId; ok(await sup.post(`/vendor-quotes/${id}/links`).send({ kind: "SELECTED" }), 201); const add = (ids: string[]) => sup.post(`/vendor-quotes/${id}/vendors`).send({ vendorIds: ids }); const a = await add([v.PanelWorks, v.FieldNet]); expect(a.status).toBeLessThan(300); expect(a.body.inviteIds).toHaveLength(1);
    let d = ok(await sup.get(`/vendor-quotes/${id}`)); expect(d.rows).toHaveLength(2); expect(d.rows.find((r: Obj) => r.vendor.name === "FieldNet")).toMatchObject({ stage: "PREPARED", times: { sent: null } }); await personal(id, "FieldNet"); d = ok(await sup.get(`/vendor-quotes/${id}`)); expect(d.rows.find((r: Obj) => r.vendor.name === "FieldNet").stage).toBe("INVITED"); expect((await add([])).status).toBe(400); expect((await other.post(`/vendor-quotes/${id}/vendors`).send({ vendorIds: [v.FieldNet] })).status).toBe(404);
  });
  it("shows the margin only to people who may see it", async () => { ok(await giveTeam(sup, team, { vendor_compare: "view", view_margins: "none" })); const d = ok(await ex.get(`/vendor-quotes/${rfq}`)); expect(d.stats.lowest).not.toBeNull(); expect(d.clientPrice).toBeUndefined(); expect(d.rows.every((r: Obj) => !r.verdict || r.verdict.margin === null)).toBe(true); });
  it("slows down guessing", async () => { process.env.TEST_RATE_LIMITS = "on"; resetRateLimits(); try { const all: number[] = []; for (let i = 0; i < 14; i++) all.push((await web.post("/public/quote/ql_x/code").send({ email: "a@b.example" })).status); expect(all.slice(0, 12).every((s) => s === 404)).toBe(true); expect(all.slice(12)).toEqual([429, 429]); } finally { delete process.env.TEST_RATE_LIMITS; resetRateLimits(); } });
});
