import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { agent, makeApp, resetDb, signIn } from "./helpers";

/**
 * Phase 4: vendor procurement, the vendor portal, comparison, negotiation, purchase orders, invoices and rate cards.
 * Starts from an empty database.
 */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication;
let owner: A, sup: A, ex: A, other: A, vendorA: A, vendorB: A;
let execWs = "";
let clientId = "", v1 = "", v2 = "", bidId = "", rfqId = "", inv1 = "", inv2 = "", tok1 = "", tok2 = "", poId = "";

beforeAll(async () => {
  await resetDb();
  const r = await makeApp();
  app = r.app;
  owner = await signIn(app, "bids@frequentresearch.com", r.ownerTempPassword as string, true, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { managerWorkspaces: 2, executiveWorkspaces: 4, users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Proc One", slug: "proc-one", planId: plan.id, admin: { name: "Pat Admin", email: "pat@p1.example" } })).body;
  const c2 = (await owner.post("/console/clients").send({ name: "Proc Two", slug: "proc-two", planId: plan.id, admin: { name: "Quin Admin", email: "quin@p2.example" } })).body;
  sup = await signIn(app, c.credentials.username, c.credentials.temporaryPassword);
  other = await signIn(app, c2.credentials.username, c2.credentials.temporaryPassword);
  const e = (await sup.post("/workspace/workspaces").send({ type: "EXECUTIVE", name: "Desk P" })).body;
  execWs = e.id;
  const u = (await sup.post("/workspace/users").send({ name: "Ezra Exec", email: "ezra@p1.example", workspaceId: e.id })).body;
  ex = await signIn(app, u.username, u.temporaryPassword);
  vendorA = agent(app); vendorB = agent(app);

  clientId = (await sup.post("/companies").send({ type: "CLIENT", name: "Zenith Beverages", currency: "USD", contacts: [{ name: "Marta Lopez", email: "marta@zenith.example", isPrimary: true }] })).body.id;
  v1 = (await sup.post("/companies").send({ type: "VENDOR", name: "PanelWorks", currency: "USD", contacts: [{ name: "Raj", email: "raj@panelworks.example", isPrimary: true }] })).body.id;
  v2 = (await sup.post("/companies").send({ type: "VENDOR", name: "FieldNet", currency: "USD", contacts: [{ name: "Ana", email: "ana@fieldnet.example", isPrimary: true }] })).body.id;
  bidId = (await sup.post("/bids").send({ title: "Zenith soft drinks U&A", clientId, category: "quantitative" })).body.id;
  const put = await sup.put(`/bids/${bidId}/countries`).send({ countries: [
    { country: "IN", values: { sampleSize: 500, loi: 15, ir: 40, audience: "Adults 18-45" }, overridden: [], locked: false },
    { country: "GB", values: { sampleSize: 300, loi: 15, ir: 30, audience: "Adults 18-45" }, overridden: [], locked: false },
  ] });
  expect(put.status).toBe(200);
});

afterAll(async () => {
  await app.close();
  await prisma.$disconnect();
});

describe("Vendor request and sanitisation", () => {
  it("drafts a brief without client identity and re-sanitises on save", async () => {
    const d = await sup.post("/procurement/rfqs/draft").send({ bidId });
    expect(d.status).toBe(201);
    expect(d.body.requirements.map((x: { country: string }) => x.country).sort()).toEqual(["GB", "IN"]);
    const brief = "Zenith Beverages wants a U&A. Contact Marta Lopez at marta@zenith.example or +44 20 7946 0958, see https://zenith.example/brief";
    const r = await sup.post("/procurement/rfqs").send({ bidId, title: "Soft drinks study for Zenith Beverages", brief, requirements: d.body.requirements, deadline: new Date(Date.now() + 3 * 86400000).toISOString(), rankFeedback: true });
    expect(r.status).toBe(201);
    rfqId = r.body.id;
    expect(r.body.ref).toMatch(/^VRQ-/);
    for (const s of ["Zenith", "Marta", "marta@zenith.example", "7946", "https://"]) expect(r.body.brief + r.body.title).not.toContain(s);
    expect(r.body.removed.length).toBeGreaterThan(0);
    expect((await sup.get(`/bids/${bidId}`)).body.status).toBe("procurement_pending");
  });

  it("refuses past deadlines and keeps tenants apart", async () => {
    const bad = await sup.post("/procurement/rfqs").send({ bidId, title: "Past", requirements: [{ country: "IN", sampleSize: 1 }], deadline: new Date(Date.now() - 1000).toISOString() });
    expect(bad.status).toBe(400);
    expect((await other.get(`/procurement/rfqs/${rfqId}`)).status).toBe(404);
    expect((await other.post("/procurement/rfqs").send({ bidId, title: "Steal", requirements: [{ country: "IN", sampleSize: 1 }], deadline: new Date(Date.now() + 86400000).toISOString() })).status).toBe(404);
  });

  it("invites vendors, refuses sending twice, and gives each vendor a private link", async () => {
    expect((await sup.post(`/procurement/rfqs/${rfqId}/send`)).status).toBe(400); // no vendors yet
    const i = await sup.post(`/procurement/rfqs/${rfqId}/invite`).send({ vendors: [{ vendorId: v1 }, { vendorId: v2 }, { vendorId: clientId }] });
    expect(i.body.invited).toBe(2);
    expect(i.body.skipped).toContain(clientId); // clients cannot be invited as vendors
    const s = await sup.post(`/procurement/rfqs/${rfqId}/send`);
    expect(s.status).toBe(201);
    expect(s.body.emailed).toBe(0); // SMTP not connected: nothing claims to be e-mailed
    expect((await sup.post(`/procurement/rfqs/${rfqId}/send`)).status).toBe(400);
    const d = (await sup.get(`/procurement/rfqs/${rfqId}`)).body;
    inv1 = d.invites.find((x: { vendorId: string }) => x.vendorId === v1).id;
    inv2 = d.invites.find((x: { vendorId: string }) => x.vendorId === v2).id;
    tok1 = (await sup.get(`/procurement/invites/${inv1}/link`)).body.url.split("/v/")[1];
    tok2 = (await sup.get(`/procurement/invites/${inv2}/link`)).body.url.split("/v/")[1];
    expect(tok1).toMatch(/^vp_/);
    const stored = await prisma.vendorInvite.findUniqueOrThrow({ where: { id: inv1 } });
    expect(stored.tokenHash).not.toContain(tok1);
    expect(stored.tokenEnc).not.toContain(tok1);
  });
});

describe("Vendor portal", () => {
  it("shows the sanitised request only to a valid link and marks it viewed", async () => {
    expect((await vendorA.get("/public/vendor/vp_not-a-real-token")).status).toBe(404);
    const v = await vendorA.get(`/public/vendor/${tok1}`);
    expect(v.status).toBe(200);
    expect(v.body.vendor).toBe("PanelWorks");
    expect(v.body.open).toBe(true);
    expect(JSON.stringify(v.body)).not.toContain("Zenith");
    expect(JSON.stringify(v.body)).not.toContain("FieldNet");
    expect((await prisma.vendorInvite.findUniqueOrThrow({ where: { id: inv1 } })).status).toBe("VIEWED");
  });

  it("accepts quotations, versions revisions and shows only the vendor's own rank", async () => {
    expect((await vendorA.post(`/public/vendor/${tok1}/quote`).send({ currency: "USD", lines: [{ country: "IN", feasible: 500, cpi: "4.00" }, { country: "GB", feasible: 300, cpi: "9.00" }], timelineDays: 10 })).body.version).toBe(1);
    expect((await vendorB.post(`/public/vendor/${tok2}/quote`).send({ currency: "USD", lines: [{ country: "IN", feasible: 400, cpi: "3.50" }, { country: "GB", feasible: 300, cpi: "11.00" }], timelineDays: 14 })).body.version).toBe(1);
    expect((await vendorA.post(`/public/vendor/${tok1}/quote`).send({ currency: "USD", lines: [{ country: "IN", feasible: 500, cpi: "3.80" }, { country: "GB", feasible: 300, cpi: "9.00" }], timelineDays: 10 })).body.version).toBe(2);
    const v = (await vendorA.get(`/public/vendor/${tok1}`)).body;
    expect(v.quotes).toHaveLength(2);
    expect(v.rank.find((r: { country: string }) => r.country === "GB")).toEqual({ country: "GB", position: 1, of: 2 });
    expect(JSON.stringify(v)).not.toContain("11.00");
    expect(JSON.stringify(v)).not.toContain("3.5");
    const bad = await vendorA.post(`/public/vendor/${tok1}/quote`).send({ currency: "USD", lines: [] });
    expect(bad.status).toBe(400);
  });

  it("notifies the buyer and keeps vendor-visible negotiation separate", async () => {
    const notes = await prisma.notification.findMany({ where: { type: "procurement.vendor_update" } });
    expect(notes.length).toBeGreaterThan(0);
    expect((await sup.post(`/procurement/invites/${inv2}/negotiate`).send({ kind: "COUNTER", amount: "3.20", country: "IN", note: "Can you meet 3.20?" })).status).toBe(201);
    expect((await sup.post(`/procurement/invites/${inv2}/negotiate`).send({ kind: "NOTE", note: "Internal: they usually concede", visibleToVendor: false })).status).toBe(201);
    const v = (await vendorB.get(`/public/vendor/${tok2}`)).body;
    expect(v.negotiation.map((n: { kind: string }) => n.kind)).toEqual(["ORIGINAL", "COUNTER"]);
    expect(JSON.stringify(v.negotiation)).not.toContain("Internal");
  });
});

describe("Comparison, selection and cost visibility", () => {
  it("compares quotes with explained recommendations for cost viewers", async () => {
    const d = (await sup.get(`/procurement/rfqs/${rfqId}`)).body;
    expect(d.canSeeCosts).toBe(true);
    expect(d.comparison.length).toBe(2);
    const gb = d.comparison.find((c: { country: string }) => c.country === "GB");
    expect(gb.recommended).toBe(inv1);
    expect(gb.explanation).toBeTruthy();
  });

  it("never sends purchase costs to a user without cost access", async () => {
    const ws = (await sup.get("/workspace/workspaces")).body.find((w: { id: string }) => w.id === execWs);
    const grants = { ...ws.grants, bids: { level: "view", visibility: "visible" }, procurement: { level: "view", visibility: "visible" }, view_costs: { level: "none", visibility: "hidden" } };
    const pr = await sup.patch(`/workspace/workspaces/${execWs}`).send({ grants });
    expect(pr.status, JSON.stringify(pr.body)).toBe(200);
    const r = await ex.get(`/procurement/rfqs/${rfqId}`);
    if (r.status === 200) {
      expect(r.body.comparison).toBeNull();
      expect(r.body.canSeeCosts).toBe(false);
      for (const s of ["3.80", "9.00", "11.00", "3.20"]) expect(JSON.stringify(r.body)).not.toContain(s);
    } else expect(r.status).toBe(404); // not assigned to this bid
    expect((await ex.post(`/procurement/rfqs/${rfqId}/select`).send({ allocations: [{ country: "IN", inviteId: inv1 }] })).status).toBe(403);
    expect((await ex.get("/procurement/purchase-orders")).body.every((p: { total: unknown }) => p.total === null)).toBe(true);
  });

  it("selects vendors per country and applies the costs to the bid", async () => {
    const s = await sup.post(`/procurement/rfqs/${rfqId}/select`).send({ allocations: [{ country: "IN", inviteId: inv2, backupInviteId: inv1 }, { country: "GB", inviteId: inv1 }] });
    expect(s.status).toBe(201);
    expect(s.body.costs.find((c: { country: string }) => c.country === "IN").unitCost).toBe("3.5000");
    const a = await sup.post(`/bids/${bidId}/costs`).send({ costs: s.body.costs });
    expect(a.status).toBe(201);
    const bid = (await sup.get(`/bids/${bidId}`)).body;
    expect(bid.pricingInput.lines.find((l: { country: string }) => l.country === "GB").unitCost).toBe("9.0000");
    const r = (await sup.get(`/procurement/rfqs/${rfqId}`)).body;
    expect(r.status).toBe("AWARDED");
    // The portal closes once a decision is made
    expect((await vendorA.post(`/public/vendor/${tok1}/quote`).send({ currency: "USD", lines: [{ country: "GB", cpi: "1.00" }] })).status).toBe(400);
  });
});

describe("Purchase orders and invoices", () => {
  it("issues a PO, the vendor accepts, delivers and invoices within the total", async () => {
    expect((await sup.post("/procurement/purchase-orders").send({ inviteId: inv1, lines: [{ country: "GB", description: "GB n=300", quantity: 300, unitCost: "9.00" }] })).status).toBe(201);
    const pos = (await sup.get("/procurement/purchase-orders")).body;
    poId = pos[0].id;
    expect(pos[0].total).toBe("2700");
    expect((await vendorB.post(`/public/vendor/${tok2}/po/${poId}/respond`).send({ accept: true })).status).toBe(404); // another vendor's PO
    expect((await vendorA.post(`/public/vendor/${tok1}/po/${poId}/invoice`).send({ number: "INV-1", amount: "100" })).status).toBe(400);
    expect((await vendorA.post(`/public/vendor/${tok1}/po/${poId}/respond`).send({ accept: true })).status).toBe(201);
    expect((await vendorA.post(`/public/vendor/${tok1}/po/${poId}/delivery`).send({ delivered: 300, complete: true })).status).toBe(201);
    expect((await vendorA.post(`/public/vendor/${tok1}/po/${poId}/invoice`).send({ number: "INV-1", amount: "3000" })).status).toBe(400);
    expect((await vendorA.post(`/public/vendor/${tok1}/po/${poId}/invoice`).send({ number: "INV-1", amount: "2700" })).status).toBe(201);
  });

  it("approves and pays the invoice, which pays the PO", async () => {
    const iv = (await prisma.vendorInvoice.findFirstOrThrow({ where: { poId } })).id;
    expect((await sup.post(`/procurement/invoices/${iv}/decision`).send({ decision: "PAID" })).status).toBe(400);
    expect((await sup.post(`/procurement/invoices/${iv}/decision`).send({ decision: "APPROVE" })).status).toBe(201);
    expect((await sup.post(`/procurement/invoices/${iv}/decision`).send({ decision: "PAID", paymentRef: "TXN-9" })).status).toBe(201);
    expect((await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: poId } })).status).toBe("PAID");
    expect((await other.post(`/procurement/purchase-orders/${poId}/status`).send({ to: "CANCELLED" })).status).toBe(404);
  });
});

describe("Rate cards", () => {
  let cardId = "", vcardId = "";
  it("builds, flags conflicts, approves and versions a client rate card", async () => {
    const c = await sup.post("/rate-cards").send({ kind: "CLIENT", name: "Zenith 2027", scope: "INDIVIDUAL", companyId: clientId, currency: "USD", lines: [
      { id: "a", country: "IN", loiMin: 0, loiMax: 10, rate: "5" }, { id: "b", country: "IN", loiMin: 11, loiMax: 20, rate: "7" },
      { id: "c", country: "GB", loiMin: 0, loiMax: 20, rate: "14" }, { id: "d", country: "GB", loiMin: 0, loiMax: 20, rate: "15" },
    ] });
    expect(c.status).toBe(201);
    cardId = c.body.id;
    expect((await sup.post(`/rate-cards/${cardId}/submit`)).status).toBe(201);
    expect((await sup.post(`/rate-cards/${cardId}/approve`).send({})).status).toBe(400); // GB duplicate slab
    expect((await sup.put(`/rate-cards/${cardId}`).send({ lines: [{ id: "a", country: "IN", loiMin: 0, loiMax: 10, rate: "5" }, { id: "b", country: "IN", loiMin: 11, loiMax: 20, rate: "7" }, { id: "c", country: "GB", loiMin: 0, loiMax: 20, rate: "14" }] })).status).toBe(200);
    const ok = await sup.post(`/rate-cards/${cardId}/approve`).send({});
    expect(ok.status).toBe(201);
    expect(ok.body.status).toBe("APPROVED");
    const edit = await sup.put(`/rate-cards/${cardId}`).send({ lines: [{ id: "a", country: "IN", loiMin: 0, loiMax: 10, rate: "6" }, { id: "b", country: "IN", loiMin: 11, loiMax: 20, rate: "8" }, { id: "c", country: "GB", loiMin: 0, loiMax: 20, rate: "16" }] });
    expect(edit.body.status).toBe("DRAFT");
    expect(edit.body.version).toBe(2);
  });

  it("suggests selling rates from the approved version and costs from vendor cards", async () => {
    vcardId = (await sup.post("/rate-cards").send({ kind: "VENDOR", name: "PanelWorks rates", companyId: v1, currency: "USD", lines: [{ id: "x", country: "IN", rate: "3.10" }, { id: "y", country: "GB", rate: "8.50" }] })).body.id;
    await sup.post(`/rate-cards/${vcardId}/approve`).send({});
    const s = (await sup.get(`/rate-cards/suggest/${bidId}`)).body;
    const india = s.countries.find((c: { country: string }) => c.country === "IN");
    expect(Number(india.selling.rate)).toBe(7); // LOI 15 falls in the approved 11-20 slab of version 1
    expect(Number(india.cost.rate)).toBe(3.1);
    const ex2 = await ex.get(`/rate-cards/suggest/${bidId}`);
    if (ex2.status === 200) for (const c of ex2.body.countries) expect(c.cost).toBeNull();
    expect((await ex.get("/rate-cards?kind=VENDOR")).status).toBe(403);
  });

  it("imports CSV with validation and refuses formats it cannot read", async () => {
    const csv = "Country,LOI min,LOI max,Rate\nIN,0,10,5\nGB,0,20,abc\n";
    const r = await sup.post("/rate-cards/import").send({ kind: "CLIENT", name: "rates.csv", dataBase64: Buffer.from(csv).toString("base64") });
    expect(r.status).toBe(201);
    expect(r.body.lines).toHaveLength(1);
    expect(r.body.errors.length).toBe(1);
    expect((await sup.post("/rate-cards/import").send({ kind: "CLIENT", name: "rates.pdf", dataBase64: "JVBERi0=" })).status).toBe(400);
    const x = await sup.get(`/rate-cards/${cardId}/export.xlsx`);
    expect(x.status).toBe(200);
    expect(x.headers["content-type"]).toContain("spreadsheetml");
    expect((await other.get(`/rate-cards/${cardId}`)).status).toBe(404);
  });
});
