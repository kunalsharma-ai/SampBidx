import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { createServer, Server, Socket, type AddressInfo } from "net";
import { agent, giveTeam, makeApp, resetDb, setupConsole, signIn } from "./helpers";

/**
 * Pricing inside the bid: Manual Pricing (from rate cards) and Vendor-Assisted Pricing, up to approval. Every price here is
 * invented. A small SMTP server takes the e-mails, so what is checked is what really left the application.
 */
type A = ReturnType<typeof agent>; type Obj = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const prisma = new PrismaClient(); let app: INestApplication; let sup: A, ex: A; let clientId = "", tenantId = "", team = "", v1 = "", v2 = ""; let smtp: Server, port = 0, refuse = ""; const sent: { mail: string; rcpt: string[] }[] = [];
const ok = <T = Obj>(r: { status: number; body: unknown }, status = 200) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body as T; };
const plain = (m: string) => m.replace(/=\r\n/g, "").replace(/=([0-9A-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

function startSmtp() {
  smtp = createServer((s: Socket) => { let data = false, buf = "", rcpt: string[] = []; s.on("error", () => undefined); s.write("220 test ESMTP\r\n");
    s.on("data", (chunk) => { buf += chunk.toString("utf8"); for (;;) {
      if (data) { const end = buf.indexOf("\r\n.\r\n"); if (end < 0) return; const mail = buf.slice(0, end); buf = buf.slice(end + 5); data = false; if (rcpt.some((r) => /panelworks|fieldnet|surveyland/.test(r))) sent.push({ mail, rcpt }); s.write("250 OK queued\r\n"); rcpt = []; continue; }
      const i = buf.indexOf("\r\n"); if (i < 0) return; const line = buf.slice(0, i); buf = buf.slice(i + 2); const cmd = line.slice(0, 4).toUpperCase();
      if (cmd === "EHLO" || cmd === "HELO") s.write("250-test\r\n250 OK\r\n"); else if (cmd === "RCPT") { const to = /<([^>]+)>/.exec(line)![1]; if (refuse && to.includes(refuse)) s.write("550 5.1.1 No such user\r\n"); else { rcpt.push(to); s.write("250 OK\r\n"); } }
      else if (cmd === "DATA") { data = true; s.write("354 go\r\n"); } else if (cmd === "QUIT") { s.write("221 bye\r\n"); s.end(); } else s.write("250 OK\r\n"); } });
  });
  return new Promise<void>((r) => smtp.listen(0, "127.0.0.1", () => { port = (smtp.address() as AddressInfo).port; r(); }));
}
const survey = (country: string, sampleSize: number, x: object = {}) => ({ country, values: { methodology: "Online survey (CAWI)", sampleSize, loi: 15, ir: 40, audience: "Adults 18-45", ...x } });
const bid = async (specs: object[], x: object = {}) => { const id = ok(await sup.post("/bids").send({ title: "Snack usage study", clientId, category: "quantitative", currency: "USD", specs, ...x }), 201).id as string; await prisma.bid.update({ where: { id }, data: { workspaceId: team } }); return id; };
const card = async (name: string, rates: [string, string][], x: object = {}) => { const c = ok(await sup.post("/rate-cards").send({ kind: "CLIENT", name, scope: "MASTER", currency: "USD", basis: "COST", lines: rates.map(([country, rate], i) => ({ id: `l${i}`, country, rate, loiMin: 1, loiMax: 20, irMin: 20, irMax: 100 })), ...x }), 201); ok(await sup.post(`/rate-cards/${c.id}/approve`).send({}), 201); return c.id as string; };
const calc = async (id: string, method: string, plan: object = {}, by = sup) => ok(await by.post(`/bids/${id}/costing/calculate`).send({ method, plan }));

beforeAll(async () => {
  await resetDb(); process.env.SMTP_ALLOW_PLAINTEXT = "true"; await startSmtp(); const r = await makeApp(); app = r.app; const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const features = (await owner.get("/console/features")).body.filter((f: Obj) => f.implemented).map((f: Obj) => f.key); const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features })).body;
  const c = (await owner.post("/console/clients").send({ name: "Cost Org", slug: "cost-org", planId: plan.id, admin: { name: "Rita Admin", email: "rita@cost.example" } })).body; tenantId = c.client.id; sup = await signIn(app, c.admin.username, null);
  await prisma.smtpConfig.create({ data: { tenantId, provider: "CUSTOM", host: "127.0.0.1", port, encryption: "STARTTLS", authEnabled: false, fromName: "Cost Org", fromEmail: "bids@cost.example", status: "CONNECTED", timeoutSec: 3 } });
  team = (await sup.post("/org/teams").send({ name: "Ops" })).body.id; ex = await signIn(app, (await sup.post("/org/users").send({ name: "Eddie Exec", email: "eddie@cost.example", workspaceId: team, role: "MEMBER" })).body.username, null); await prisma.workspace.update({ where: { id: team }, data: { shareRecords: true } });
  clientId = ok(await sup.post("/companies").send({ type: "CLIENT", name: "Zenith Beverages", currency: "USD", country: "GB", clientCategory: "Brand", contacts: [{ name: "Marta Lopez", email: "marta@zenith.example", isPrimary: true }] }), 201).id;
  for (const [name, email] of [["PanelWorks", "raj@panelworks.example"], ["FieldNet", "ana@fieldnet.example"]]) { const id = ok(await sup.post("/companies").send({ type: "VENDOR", name, website: `https://${name.toLowerCase()}.example`, currency: "USD", contacts: [{ name: name === "PanelWorks" ? "Raj" : "Ana", email, isPrimary: true }] }), 201).id; if (name === "PanelWorks") v1 = id; else v2 = id; }
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); smtp.close(); });

describe("Manual Pricing from rate cards", () => {
  let id = "", general = "", special = "";
  it("names what is missing instead of inventing a price", async () => {
    id = await bid([survey("GB", 200), survey("DE", 100)]); const r = await calc(id, "MANUAL"); expect(r.calc).toBeNull(); expect(r.problems.map((p: Obj) => p.code)).toEqual(["NO_CARD", "NO_CARD"]); expect(r.problems[0].text).toMatch(/no applicable rate card found/i);
    expect(ok(await sup.post(`/bids/${id}/costing/request-card`).send({ note: "Online panel" })).ok).toBe(true); expect((await sup.post(`/bids/${id}/costing/apply`).send({ method: "MANUAL" })).status).toBe(400);
  });
  it("chooses the best card by itself and shows why", async () => {
    general = await card("General 2027", [["GB", "5"], ["DE", "6"]]); special = await card("Brands UK 2027", [["GB", "4"]], { match: { countries: ["GB"], clientCategories: ["Brand"] } }); await card("Agencies", [["GB", "1"], ["DE", "1"]], { match: { clientCategories: ["Agency"] }, priority: 100 }); const off = await card("Old", [["GB", "1"]], { priority: 90 }); ok(await sup.post(`/rate-cards/${off}/active`).send({ active: false }), 201);
    await card("Expired", [["GB", "1"]], { priority: 99, validTo: "2020-01-01" });
    const r = await calc(id, "MANUAL"); expect(r.problems).toEqual([]); expect(r.calc.rows.map((x: Obj) => [x.country, x.source.card, x.rate, x.total])).toEqual([["DE", "General 2027", "6", "600.00"], ["GB", "Brands UK 2027", "4", "800.00"]]); expect(r.calc.base).toBe("1400.00");
    const gb = r.parts.find((p: Obj) => p.key === "GB"); expect(gb.cards[0]).toMatchObject({ id: special, fits: true }); expect(gb.cards.find((x: Obj) => x.name === "Agencies").reasons.find((x: Obj) => x.criterion === "clientCategory")).toMatchObject({ state: "no" }); expect(gb.cards.some((x: Obj) => ["Old", "Expired"].includes(x.name))).toBe(false);
    expect((await calc(id, "MANUAL", { cards: { "*": general } })).calc.rows.map((x: Obj) => x.source.card)).toEqual(["General 2027", "General 2027"]);
    // Cards with the own cost never become a client's price by themselves.
    expect((await sup.get(`/bids/${id}`)).body.pricingInput).toBeNull();
  });
  it("applies the price, keeps the version for good and protects its lines", async () => {
    const plan = { expenses: [{ id: "e1", kind: "PROJECT_MANAGEMENT", label: "Project management", amount: "100" }], markup: { type: "markup", value: "40" }, adjustments: [{ key: "DE", field: "rate", value: "7", reason: "Harder target group" }] };
    ok(await sup.put(`/bids/${id}/costing`).send({ method: "MANUAL", plan })); const p = await calc(id, "MANUAL"); expect([p.calc.base, p.calc.costBase, p.calc.markup.amount, p.calc.price]).toEqual(["1500.00", "1600.00", "640.00", "2240.00"]);
    expect((await sup.post(`/bids/${id}/costing/apply`).send({ method: "MANUAL", price: "1" })).status).toBe(409); const a = ok(await sup.post(`/bids/${id}/costing/apply`).send({ method: "MANUAL", price: p.calc.price }), 201); expect(a.number).toBe(1); expect(Number(a.result.subtotal ?? a.result.grandTotal)).toBe(2240);
    const b = (await sup.get(`/bids/${id}`)).body; expect(b.status).toBe("quotation_prepared"); expect(b.pricingInput.costing).toMatchObject({ number: 1, method: "MANUAL" }); expect(await prisma.costSheet.findUniqueOrThrow({ where: { bidId: id } })).toMatchObject({ method: "MANUAL" }); expect(Number((await prisma.costSheet.findUniqueOrThrow({ where: { bidId: id } })).totalCost)).toBe(1600);
    // Discount, tax and advance stay on the bid; the price of a costing line does not change there.
    const lines = b.pricingInput.lines; const taxes = [{ label: "VAT", rate: "20" }]; ok(await sup.put(`/bids/${id}/pricing`).send({ lines, taxes })); expect((await sup.get(`/bids/${id}`)).body.pricingInput.costing.number).toBe(1); expect((await sup.put(`/bids/${id}/pricing`).send({ lines: lines.map((l: Obj, n: number) => (n ? l : { ...l, value: "1" })) })).status).toBe(409); expect((await sup.put(`/bids/${id}/pricing`).send({ lines: lines.slice(1) })).status).toBe(409);
  });
  it("tells about a newer card and never changes a price by itself", async () => {
    ok(await sup.put(`/rate-cards/${general}`).send({ lines: [{ id: "l0", country: "GB", rate: "5" }, { id: "l1", country: "DE", rate: "9" }] })); expect(ok(await sup.get(`/bids/${id}/costing`)).newer).toBeNull(); ok(await sup.post(`/rate-cards/${general}/approve`).send({}), 201);
    ok(await sup.put(`/bids/${id}/costing`).send({ method: "MANUAL", plan: { adjustments: [] } })); const s = ok(await sup.get(`/bids/${id}/costing`)); expect(s.newer.rows).toHaveLength(1); expect(s.newer.rows[0]).toMatchObject({ key: "DE", before: { rate: "7" }, after: { rate: "9" } }); expect((await sup.get(`/bids/${id}`)).body.pricingInput.costing.number).toBe(1); expect(s.versions[0].price).toMatch(/^2240/);
    const old = ok(await sup.get(`/bids/${id}/costing/versions/1`)); expect(old.calc.rows[0]).toMatchObject({ rate: "7", sourceRate: "6", source: { version: 1 } }); expect(old.calc.rows[0].changed[0]).toMatchObject({ original: "6", value: "7", reason: "Harder target group", by: "Rita Admin" });
    const d = ok(await sup.get(`/rate-cards/${general}/compare?from=1&to=2`)); expect(d.rows.find((x: Obj) => x.what.startsWith("Germany") && x.after === "9")).toBeTruthy(); ok(await sup.post(`/bids/${id}/costing/apply`).send({ method: "MANUAL" }), 201);
  });
  it("needs a new look when the specification changes, and stays fixed after submission", async () => {
    ok(await sup.put(`/bids/${id}/countries`).send({ countries: [survey("GB", 300), survey("DE", 100)] })); expect(ok(await sup.get(`/bids/${id}/costing`)).applied.stale).toBe(true); const r = await sup.post(`/bids/${id}/submit`).send({}); expect(r.status).toBe(409); expect(r.body.message).toMatch(/changed after this price/);
    ok(await sup.post(`/bids/${id}/costing/apply`).send({ method: "MANUAL" }), 201); ok(await sup.post(`/bids/${id}/submit`).send({}), 201); expect((await sup.post(`/bids/${id}/costing/apply`).send({ method: "MANUAL" })).status).toBe(409); expect((await sup.put(`/bids/${id}/costing`).send({ method: "MANUAL", plan: { single: true } })).status).toBe(409);
  });
  it("uses charges, the minimum of a card and rates by hand with a limit", async () => {
    const x = await bid([survey("FR", 10)]); await card("France", [["FR", "10"]], { match: { countries: ["FR"] }, minimumCharge: "500", rules: [{ id: "r1", label: "Set-up", kind: "CHARGE", per: "PROJECT", amount: "150" }] }); const r = await calc(x, "MANUAL"); expect(r.calc.charges.map((c: Obj) => [c.label, c.amount])).toEqual([["Set-up", "150.00"], ["Minimum charge of the rate card", "250.00"]]); expect(r.calc.base).toBe("500.00");
    ok(await sup.put("/ops/settings").send({ costing: { maxRateChange: "10", approveChanges: false, cardOrder: [] } })); const c = await calc(x, "MANUAL", { markup: { type: "margin", value: "50" }, adjustments: [{ key: "FR", field: "rate", value: "20", reason: "Rush" }] }); expect(c.exceptions).toHaveLength(1); expect(c.exceptions[0]).toMatch(/\+100%/);
    ok(await sup.post(`/bids/${x}/costing/apply`).send({ method: "MANUAL", plan: { markup: { type: "margin", value: "50" }, adjustments: [{ key: "FR", field: "rate", value: "20", reason: "Rush" }] } }), 201); expect((await sup.get(`/bids/${x}`)).body.pricingResult.warnings.map((w: Obj) => w.code)).toContain("COSTING_EXCEPTION");
    const y = await bid([survey("IT", 50)]); const none = await calc(y, "MANUAL"); expect(none.problems[0].code).toMatch(/NO_/); const hand = await calc(y, "MANUAL", { adjustments: [{ key: "IT", field: "rate", value: "8", reason: "Agreed by phone" }] }); expect(hand.problems).toEqual([]); expect(hand.calc.rows[0]).toMatchObject({ rate: "8", total: "400.00", source: { type: "HAND" } });
  });
  it("hides costs and refuses decisions without the permission", async () => {
    await giveTeam(sup, team, { bids: "edit", view_selling: "view", rate_card_pricing: "view" }); const x = await bid([survey("GB", 100)]); await prisma.bid.update({ where: { id: x }, data: { ownerId: (await prisma.user.findFirstOrThrow({ where: { name: "Eddie Exec" } })).id } }); ok(await sup.put(`/bids/${x}/costing`).send({ method: "MANUAL", plan: { markup: { type: "markup", value: "50" } } }));
    const r = await calc(x, "MANUAL", {}, ex); expect(r.calc.rows[0].rate).toBeNull(); expect(r.calc.costBase).toBeNull(); expect(r.calc.markup).toBeNull(); expect(r.plan.markup).toBeUndefined(); expect(r.calc.price).toBe("600.00"); expect(JSON.stringify(r)).not.toMatch(/400\.00/);
    for (const plan of [{ markup: { type: "markup", value: "1" } }, { adjustments: [{ key: "GB", field: "rate", value: "1", reason: "cheap" }] }]) expect((await ex.post(`/bids/${x}/costing/calculate`).send({ method: "MANUAL", plan })).status).toBe(403); expect((await ex.post(`/bids/${x}/costing/calculate`).send({ method: "VENDOR" })).status).toBe(403); expect((await ex.get(`/bids/${x}/vendor-pricing`)).status).toBe(403);
  });
});

describe("Vendor-Assisted Pricing", () => {
  let id = "", i1 = "", i2 = "", request = ""; const html = "<p>Dear {{recipient_name}},</p><p>Please quote for {{project_name}} until {{vendor_deadline}}.</p><p>{{portal_link}}</p>";
  const mail = (o: object) => sup.post(`/bids/${id}/vendor-pricing/mail`).send({ inviteIds: [i1, i2], subject: "Request {{vendor_reference}}", html, signature: false, key: "first-request-1", ...o }); const state = async () => ok(await sup.get(`/bids/${id}/vendor-pricing`));
  it("adds a vendor from the bid and finds twins first", async () => {
    id = await bid([survey("GB", 100), survey("DE", 100)], { title: "Zenith Beverages tracker" }); const same = await sup.post(`/bids/${id}/vendor-pricing/vendors`).send({ name: "PanelWorks", contact: { name: "Raj", email: "new@panelworks.example" } }); expect(same.status).toBe(400); expect(same.body.duplicates[0].id).toBe(v1); expect((await sup.post(`/bids/${id}/vendor-pricing/vendors`).send({ name: "Another", contact: { name: "Raj", email: "raj@panelworks.example" } })).body.duplicates[0].id).toBe(v1);
    const v = ok(await sup.post(`/bids/${id}/vendor-pricing/vendors`).send({ name: "Surveyland", website: "https://surveyland.example", country: "GB", contact: { name: "Sue", email: "sue@surveyland.example" }, services: ["Recruitment"] }), 201); expect(v.code).toBeTruthy(); const l = ok(await sup.get(`/bids/${id}/vendor-pricing/vendors?q=survey`)); expect(l.items.map((x: Obj) => x.name)).toEqual(["Surveyland"]); expect(ok(await sup.get(`/bids/${id}/vendor-pricing/vendors/${v1}`)).name).toBe("PanelWorks");
  });
  it("prepares one request for several vendors without the client in it", async () => {
    const d = ok(await sup.get(`/bids/${id}/vendor-pricing/draft`)); expect(JSON.stringify(d)).not.toMatch(/Zenith/); const body = { vendorIds: [v1, v2, v1], title: d.title, brief: `${d.brief} For Zenith Beverages`, requirements: d.requirements, deadline: d.deadline, methodology: d.methodology };
    const r = ok(await sup.post(`/bids/${id}/vendor-pricing/requests`).send(body), 201); expect(r.inviteIds).toHaveLength(2); request = r.requestId; const s = await state(); expect(s.invites.map((x: Obj) => x.state)).toEqual(["READY", "READY"]); expect(s.requests[0].brief).not.toMatch(/Zenith/); i1 = s.invites.find((x: Obj) => x.vendor.id === v1).id; i2 = s.invites.find((x: Obj) => x.vendor.id === v2).id;
    expect((await sup.post(`/bids/${id}/vendor-pricing/requests`).send(body)).status).toBe(409);
  });
  it("sends one e-mail to each vendor, once, and never names the client or another vendor", async () => {
    const pre = ok(await sup.post(`/bids/${id}/vendor-pricing/mail/preview`).send({ inviteIds: [i1], subject: "x", html })); expect(pre.html).toContain("Dear Raj"); expect(pre.missing).toEqual([]);
    expect((await mail({ html: "<p>For Zenith Beverages</p>" })).body.leaks).toEqual(["Zenith Beverages"]); expect((await mail({ inviteIds: [i1], html: "<p>FieldNet is cheaper</p>" })).body.leaks).toEqual(["FieldNet"]); expect((await mail({ cc: "marta@zenith.example" })).status).toBe(400); expect((await mail({ html: "<p>{{message}}</p>" })).body.missing).toEqual(["message"]); expect(sent).toHaveLength(0);
    refuse = "fieldnet"; const a = ok(await mail({})); expect([a.sent, a.failed]).toEqual([1, 1]); let s = await state(); expect(s.invites.map((x: Obj) => [x.id === i1, x.state])).toEqual(expect.arrayContaining([[true, "SENT"], [false, "FAILED"]])); refuse = "";
    ok(await mail({})); expect(sent).toHaveLength(1); ok(await mail({ inviteIds: [i2], key: "second-try-22" })); expect(sent.map((x) => x.rcpt)).toEqual([["raj@panelworks.example"], ["ana@fieldnet.example"]]); s = await state(); expect(s.invites.map((x: Obj) => x.state)).toEqual(["SENT", "SENT"]); for (const m of sent) expect(plain(m.mail)).not.toMatch(/Zenith|Marta/); expect(plain(sent[0].mail)).not.toMatch(/FieldNet/); expect(sent[0].mail).toContain("/v/vp_".slice(0, 3)); expect((await sup.get(`/bids/${id}`)).body.status).toBe("procurement_pending");
  });
  it("leaves out logo and colours on request", async () => { ok(await mail({ inviteIds: [i1], kind: "REMINDER", key: "plain-one-1", branding: false })); const m = plain(sent[sent.length - 1].mail); expect(m).toContain("Dear Raj"); expect(m).not.toContain("Sent by Cost Org"); });
  it("records answers and every version of a quotation", async () => {
    ok(await sup.post(`/bids/${id}/vendor-pricing/invites/${i1}/status`).send({ action: "REPLY", note: "We will answer tomorrow", messageId: "<a1@panelworks.example>" }), 201); expect((await sup.post(`/bids/${id}/vendor-pricing/invites/${i1}/status`).send({ action: "REPLY", note: "again", messageId: "<a1@panelworks.example>" })).status).toBe(409); expect((await state()).invites.find((x: Obj) => x.id === i1).state).toBe("RESPONDED");
    const q = (inv: string, b: object) => sup.post(`/bids/${id}/vendor-pricing/invites/${inv}/quote`).send(b); expect((await q(i1, { currency: "USD" })).status).toBe(400); ok(await q(i1, { currency: "USD", reference: "PW-77", channel: "EMAIL", items: [{ id: "a", service: "Recruitment by PanelWorks", quantity: "200", unitRate: "400" }, { id: "b", service: "Data processing", quantity: "1", unitRate: "15000" }], additionalCharges: "10000", taxPercent: "18", paymentTerms: "30 days" }), 201);
    let s = await state(); let v = s.invites.find((x: Obj) => x.id === i1); expect(v.state).toBe("QUOTED"); expect(v.quotes[0]).toMatchObject({ net: "95000.00", additional: "10000.00", tax: "18900.00", gross: "123900.00" }); ok(await q(i1, { currency: "USD", reference: "PW-77b", channel: "PHONE", items: [{ id: "a", service: "Recruitment by PanelWorks", quantity: "200", unitRate: "400" }, { id: "b", service: "Data processing", quantity: "1", unitRate: "10000" }], additionalCharges: "10000", taxPercent: "18", paymentTerms: "30 days" }), 201); ok(await q(i2, { currency: "USD", totalCost: "118000", taxIncluded: true, taxPercent: "18", channel: "WHATSAPP" }), 201);
    s = await state(); v = s.invites.find((x: Obj) => x.id === i1); expect(v.state).toBe("REVISED"); expect(v.quotes.map((x: Obj) => x.version)).toEqual([2, 1]); expect(v.quotes[1].reference).toBe("PW-77"); expect(s.invites.find((x: Obj) => x.id === i2).quotes[0]).toMatchObject({ net: "100000.00", tax: "18000.00", gross: "118000.00" }); expect(s.invites.some((x: Obj) => x.chosen)).toBe(false);
  });
  it("prices the bid with the chosen quotation: 100,000 + 10,000 + 20% = 132,000", async () => {
    const quoteId = (await state()).invites.find((x: Obj) => x.id === i1).quotes[0].id; const plan = { quotes: [{ quoteId }], expenses: [{ id: "e", kind: "OPERATIONS", label: "Own work", amount: "10000" }], markup: { type: "markup", value: "20" }, scenarios: [{ id: "s", name: "Sharp", markup: { type: "margin", value: "10" } }] };
    const c = await calc(id, "VENDOR", plan); expect([c.calc.base, c.calc.costBase, c.calc.markup.amount, c.calc.price]).toEqual(["100000.00", "110000.00", "22000.00", "132000.00"]); expect(c.scenarios[0].price).toBe("122222.22"); const a = ok(await sup.post(`/bids/${id}/costing/apply`).send({ method: "VENDOR", plan }), 201); expect(Number(a.result.grandTotal)).toBe(132000);
    const s = await state(); expect(s.invites.find((x: Obj) => x.id === i1).state).toBe("ACCEPTED"); expect(s.invites.find((x: Obj) => x.id === i2).state).toBe("QUOTED"); expect((await sup.post(`/bids/${id}/vendor-pricing/invites/${i1}/status`).send({ action: "CANCELLED" })).status).toBe(409);
    // Nothing the client reads names a vendor, a cost or a profit.
    const quotation = JSON.stringify(ok(await sup.get(`/bids/${id}/quotation`))); expect(quotation).not.toMatch(/PanelWorks|FieldNet|unitCost|markup|margin|110000|100000/i); const v = ok(await sup.get(`/bids/${id}/costing/versions/1`)); expect(v.calc.rows[0].source).toMatchObject({ vendor: "PanelWorks", reference: "PW-77b", version: 2 }); expect(await prisma.auditLog.count({ where: { action: "costing.applied", entityId: id } })).toBe(1);
  });
  it("shows vendor requests in the history of the bid, and never as e-mails to the client", async () => {
    const log = ok(await sup.get(`/bids/${id}/360/activity?pageSize=100`)).items as Obj[]; expect(log.filter((x) => x.group === "vendor").map((x) => x.what)).toEqual(expect.arrayContaining(["Quotation requested", "Vendor quotation received", "Vendor quotation, version 2"])); expect(log.some((x) => x.what === "Costing used for the price")).toBe(true); expect(log.filter((x) => x.group === "email" && /PanelWorks|panelworks/.test(x.detail ?? ""))).toEqual([]);
  });
  it("cancels an approval when the price changes, and only then", async () => {
    ok(await sup.post(`/bids/${id}/submit`).send({}), 201); if ((await sup.get(`/bids/${id}`)).body.status === "approval_pending") ok(await sup.post(`/bids/${id}/approve`).send({ acknowledgeWarnings: true }), 201);
    const s = ok(await sup.get(`/bids/${id}/costing`)); expect(s.status).toBe("approved"); expect(s.canEdit).toBe(true); const plan = s.now.plan; ok(await sup.put(`/bids/${id}/costing`).send({ method: "VENDOR", plan })); expect((await sup.get(`/bids/${id}`)).body.status).toBe("approved");
    ok(await sup.post(`/bids/${id}/costing/apply`).send({ method: "VENDOR", plan }), 201); const b = await prisma.bid.findUniqueOrThrow({ where: { id } }); expect([b.status, b.approvedSnapshot]).toEqual(["quotation_prepared", null]);
  });
  it("asks before one method replaces the other and keeps both", async () => {
    const r = await sup.post(`/bids/${id}/costing/apply`).send({ method: "MANUAL", plan: { markup: { type: "markup", value: "30" } } }); expect(r.status).toBe(409); expect(r.body.confirm).toBe(true); ok(await sup.post(`/bids/${id}/costing/apply`).send({ method: "MANUAL", plan: { markup: { type: "markup", value: "30" } }, confirm: true }), 201);
    expect((await state()).invites.find((x: Obj) => x.id === i1).state).toBe("REVISED"); const s = ok(await sup.get(`/bids/${id}/costing`)); expect(s.versions.map((x: Obj) => x.method)).toEqual(["MANUAL", "VENDOR", "VENDOR"]); expect((await calc(id, "VENDOR")).calc.price).toBe("132000.00");
    ok(await sup.post(`/bids/${id}/costing/release`).send({}), 201); const b = (await sup.get(`/bids/${id}`)).body; expect(b.pricingInput.costing).toBeUndefined(); expect(b.pricingInput.lines.length).toBe(2); expect(request).toBeTruthy();
  });
  it("lets a person with one permission do that one thing", async () => {
    await giveTeam(sup, team, { bids: "edit", view_selling: "view", view_costs: "view", vendors: "view", vendor_pricing: "view", vendor_compare: "none", bid_markup: "none" }); expect((await ex.get(`/bids/${id}/vendor-pricing`)).status).toBe(200); expect((await ex.post(`/bids/${id}/vendor-pricing/requests`).send({})).status).toBe(403); expect((await ex.post(`/bids/${id}/vendor-pricing/mail`).send({})).status).toBe(403); expect((await ex.post(`/bids/${id}/vendor-pricing/vendors`).send({ name: "Nope" })).status).toBe(403);
    const quoteId = (await state()).invites.find((x: Obj) => x.id === i2).quotes[0].id; expect((await ex.post(`/bids/${id}/costing/calculate`).send({ method: "VENDOR", plan: { quotes: [{ quoteId }] } })).status).toBe(403); expect((await ex.post(`/bids/${id}/vendor-pricing/invites/${i2}/status`).send({ action: "REJECTED" })).status).toBe(403);
  });
});
