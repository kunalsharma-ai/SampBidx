import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import ExcelJS from "exceljs";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";
import { OpsJobs } from "../src/ops/jobs";

/** Bid Manager and Bid Executive workspaces: from a received RFQ to Won or Lost, with permissions, locks and isolation. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication;
let sup: A, mgr: A, ex1: A, ex2: A, mgrB: A, other: A;
let mgrId = "", ex1Id = "", ex2Id = "", tenantId = "", clientId = "", execWs = "", vendorId = "";
const day = (n: number) => new Date(Date.now() + n * 86400_000).toISOString();
const ok = (r: { status: number; body: unknown }, s = 201) => { expect(r.status, JSON.stringify(r.body)).toBe(s); return r.body as never as Record<string, any>; };
const rfq = async (who: A, title: string, extra: object = {}) => ok(await who.post("/rfqs").send({ title, clientId, dueAt: day(5), countries: ["US"], projectCategory: "Online Surveys", ...extra }));
const LINES = (cpi = "20") => ({ lines: [{ id: "us", label: "US completes", component: "quantitative", country: "US", quantity: "500", method: "manual", value: cpi }], discounts: [], charges: [], taxes: [{ label: "VAT", rate: "10" }] });
/** Bid ready for approval, prepared by an executive. */
async function prepared(title: string, cpi = "20", who: A = ex1, id = ex1Id) {
  const r = await rfq(mgr, title);
  ok(await mgr.post(`/rfqs/${r.id}/assign`).send({ assigneeId: id }));
  const b = ok(await who.post("/bids").send({ title, clientId, category: "quantitative", rfqId: r.id }));
  ok(await who.put(`/bids/${b.id}/pricing`).send(LINES(cpi)), 200);
  return { rfqId: r.id as string, bidId: b.id as string, ref: r.ref as string };
}

beforeAll(async () => {
  await resetDb();
  const r = await makeApp(); app = r.app;
  const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = ok(await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { managerWorkspaces: 3, executiveWorkspaces: 5, users: 30, storageGb: 5 }, features: feats }));
  const c = ok(await owner.post("/console/clients").send({ name: "Ops Co", slug: "ops-co", planId: plan.id, admin: { name: "Sia Super", email: "sia@ops.example" } }));
  tenantId = c.client.id; sup = await signIn(app, c.credentials.username, c.credentials.temporaryPassword);
  await sup.put("/workspace/settings").send({ settings: { defaultCurrency: "USD" } });
  const m = ok(await sup.post("/workspace/workspaces").send({ type: "MANAGER", name: "Bid Desk" }));
  const e = ok(await sup.post("/workspace/workspaces").send({ type: "EXECUTIVE", name: "Exec Desk", parentId: m.id })); execWs = e.id;
  const m2 = ok(await sup.post("/workspace/workspaces").send({ type: "MANAGER", name: "Other Desk" }));
  const mk = async (name: string, email: string, ws: string) => { const u = ok(await sup.post("/workspace/users").send({ name, email, workspaceId: ws })); return { a: await signIn(app, u.username, u.temporaryPassword), id: u.id as string }; };
  const a = await mk("Mia Manager", "mia@ops.example", m.id); mgr = a.a; mgrId = a.id;
  const b = await mk("Eli Exec", "eli@ops.example", e.id); ex1 = b.a; ex1Id = b.id;
  const d = await mk("Ora Exec", "ora@ops.example", e.id); ex2 = d.a; ex2Id = d.id;
  mgrB = (await mk("Ben Otherdesk", "ben@ops.example", m2.id)).a;
  clientId = ok(await mgr.post("/companies").send({ type: "CLIENT", name: "Orbit Foods", currency: "USD", contacts: [{ name: "Omar Ruiz", email: "omar@orbit.example", isPrimary: true }] })).id;
  vendorId = ok(await mgr.post("/companies").send({ type: "VENDOR", name: "Panel One", currency: "USD" })).id;
  const c2 = ok(await owner.post("/console/clients").send({ name: "Rival Co", slug: "rival-co", planId: plan.id, admin: { name: "Ria Rival", email: "ria@rival.example" } }));
  other = await signIn(app, c2.credentials.username, c2.credentials.temporaryPassword);
}, 90_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("RFQ intake", () => {
  it("transfers a pasted e-mail with its details and original text", async () => {
    const text = "From: Omar Ruiz <omar@orbit.example>\nSent: Monday, December 21, 2026 10:00 AM\nTo: bids@ops.example\nSubject: Snack usage study US\n\nHi,\nPlease quote n=500 completes in the United States, LOI 15 minutes, IR 30%.\nOmar";
    const p = ok(await mgr.post("/ops/rfqs/parse-email").send({ text }));
    expect(p).toMatchObject({ subject: "Snack usage study US", senderEmail: "omar@orbit.example", senderName: "Omar Ruiz", client: { id: clientId, name: "Orbit Foods" }, sampleSize: 500 });
    const r = await rfq(mgr, p.subject, { source: "PASTE", sourceText: text, senderEmail: p.senderEmail, senderName: p.senderName, emailSubject: p.subject, receivedAt: p.receivedAt, spec: { sampleSize: 500 } });
    expect(r.ref).toMatch(/^RFQ-\d{4}-\d{4}$/); expect(r.sourceText).toBe(text); expect(r.stage).toBe("REGISTERED"); expect(r.receivedAt.slice(0, 10)).toBe("2026-12-21");
    const w = ok(await mgr.get(`/ops/rfqs/${r.id}/workspace`), 200); expect(w.createdBy).toBe("Mia Manager"); expect(w.stageHistory.map((h: any) => h.to)).toEqual(["RFQ registered", "RFQ received"]);
    const again = await mgr.post("/rfqs").send({ title: "Something else", clientId, sourceText: text });
    expect(again.status).toBe(400); expect(again.body.duplicates[0]).toMatchObject({ ref: r.ref, score: 100 });
  });
  it("keeps a country once when it is entered twice, so the RFQ can become a bid", async () => {
    const r = await rfq(mgr, "Doubled country study", { countries: ["CH", "ch", "AT"] }); expect(r.countries).toEqual(["CH", "AT"]);
    ok(await mgr.post("/bids").send({ title: "Doubled country study", clientId, category: "quantitative", rfqId: r.id, countries: ["CH", "CH"] }));
  });
  it("reads an .eml file with its attachment", async () => {
    const eml = ["From: Omar Ruiz <omar@orbit.example>", "To: bids@ops.example", "Subject: Healthcare IDIs", "Date: Mon, 21 Dec 2026 09:00:00 +0000", "MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="x"', "", "--x", "Content-Type: text/plain", "", "12 interviews with doctors in Germany please.", "--x", 'Content-Type: text/plain; name="guide.txt"', 'Content-Disposition: attachment; filename="guide.txt"', "", "Discussion guide", "--x--", ""].join("\r\n");
    const p = ok(await mgr.post("/ops/rfqs/parse-email").send({ emlBase64: Buffer.from(eml).toString("base64") }));
    expect(p.subject).toBe("Healthcare IDIs"); expect(p.attachments).toHaveLength(1);
    const r = await rfq(mgr, p.subject, { attachmentIds: p.attachments.map((a: any) => a.id), countries: ["DE"], confirmDuplicate: true });
    expect(ok(await mgr.get(`/ops/rfqs/${r.id}/workspace`), 200).attachments[0].name).toBe("guide.txt");
  });
  it("catches the same request entered by two people at the same moment", async () => {
    const send = (a: A) => a.post("/rfqs").send({ title: "Race condition tracker", clientId, countries: ["FR"] });
    const res = await Promise.all([send(mgr), send(ex1), send(ex2)]);
    expect(res.map((r) => r.status).sort()).toEqual([201, 400, 400]);
  });
  it("imports a spreadsheet, shows errors and duplicates, and never overwrites", async () => {
    const csv = "Title,Client,Country,Priority,Deadline,Sample size,Category\nBulk alpha,Orbit Foods,United States,Critical,2027-02-01,300,CATI\nBulk beta,Orbit Foods,Atlantis,High,05/06/2027,x,CATI\nBulk alpha,Orbit Foods,US,High,2027-02-01,300,CATI\n,Orbit Foods,US,,,,\n";
    const body = { name: "rfqs.csv", dataBase64: Buffer.from(csv).toString("base64") };
    const dry = ok(await mgr.post("/ops/rfqs/import").send(body));
    expect(dry.summary).toMatchObject({ ready: 1, errors: 2, duplicates: 1, created: 0 }); expect(dry.results[1].errors.join(" ")).toMatch(/Atlantis.*two ways|two ways.*Atlantis/s);
    const before = await prisma.rfq.count({ where: { tenantId } });
    const done = ok(await mgr.post("/ops/rfqs/import").send({ ...body, dryRun: false })); expect(done.summary).toMatchObject({ created: 1, skipped: 1, errors: 2 });
    expect(await prisma.rfq.count({ where: { tenantId } })).toBe(before + 1);
    expect(ok(await mgr.post("/ops/rfqs/import").send(body)).summary).toMatchObject({ ready: 0, duplicates: 2 });
    expect((await prisma.rfq.findFirstOrThrow({ where: { title: "Bulk alpha" } })).priority).toBe("URGENT");
    expect((await ex1.post("/ops/rfqs/import").send(body)).status).toBe(403);
    const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("x"); ws.addRow(["RFQ title", "Client", "Country"]); for (let i = 0; i < 60; i++) ws.addRow([`Workbook ${["alpha", "bravo", "cargo", "delta", "echo", "fox"][i % 6]} ${i} ${i * 7}`, `Client ${i}`, "DE"]);
    const x = ok(await mgr.post("/ops/rfqs/import").send({ name: "b.xlsx", dataBase64: Buffer.from(await wb.xlsx.writeBuffer()).toString("base64"), dryRun: false }));
    expect(x.summary.created).toBe(60);
  });
});

describe("Assignment, sharing and isolation", () => {
  let id = "", ref = "";
  it("assigns with deadline and instructions, notifies, and moves the RFQ into the lifecycle", async () => {
    const r = await rfq(mgr, "Assigned study"); id = r.id; ref = r.ref;
    expect(ok(await mgr.get("/ops/rfqs?metric=unassigned&pageSize=200"), 200).items.some((x: any) => x.id === id)).toBe(true);
    const a = ok(await mgr.post(`/rfqs/${id}/assign`).send({ assigneeId: ex1Id, deadline: day(3), priority: "HIGH", instructions: "Check IR first" }));
    expect(a).toMatchObject({ stage: "ASSIGNED", status: "ASSIGNED", assigneeId: ex1Id, priority: "HIGH", instructions: "Check IR first" });
    expect(ok(await ex1.get("/notifications"), 200)).toBeTruthy();
    expect(await prisma.notification.count({ where: { userId: ex1Id, type: "rfq.assigned", link: `/rfqs/${id}` } })).toBe(1);
  });
  it("hides it from another executive, another manager's desk and another organisation, everywhere", async () => {
    for (const who of [ex2, mgrB, other]) {
      for (const p of [`/rfqs/${id}`, `/ops/rfqs/${id}/workspace`, `/ops/rfqs/${id}/vendors`, `/ops/rfqs/${id}/audit`, `/ops/rfqs/${id}/lock`]) expect((await who.get(p)).status, p).toBe(404);
      expect((await who.patch(`/rfqs/${id}`).send({ title: "Hijacked" })).status).toBe(404);
      expect((await who.post(`/ops/rfqs/${id}/lock`).send({})).status).toBe(404);
      expect((await who.post(`/ops/rfqs/${id}/notes`).send({ text: "hi" })).status).toBe(404);
      expect(ok(await who.get(`/ops/rfqs?q=${ref}`), 200).total).toBe(0);
    }
    expect((await ex1.post(`/rfqs/${id}/assign`).send({ assigneeId: ex2Id })).status).toBe(403);
  });
  it("shares with a colleague by role and takes it away again", async () => {
    ok(await mgr.put(`/ops/rfqs/${id}/team`).send({ members: [{ userId: ex2Id, role: "VIEWER" }] }), 200);
    ok(await ex2.get(`/rfqs/${id}`), 200);
    expect((await ex2.patch(`/rfqs/${id}`).send({ title: "Viewer change" })).status).toBe(403);
    ok(await ex2.post(`/ops/rfqs/${id}/notes`).send({ text: "A viewer can comment" }));
    ok(await mgr.put(`/ops/rfqs/${id}/team`).send({ members: [{ userId: ex2Id, role: "COLLABORATOR" }] }), 200);
    ok(await ex2.patch(`/rfqs/${id}`).send({ industry: "Food" }), 200);
    ok(await mgr.put(`/ops/rfqs/${id}/team`).send({ members: [] }), 200);
    expect((await ex2.get(`/rfqs/${id}`)).status).toBe(404);
    expect(await prisma.rfqAssignment.count({ where: { rfqId: id, userId: ex2Id } })).toBe(2);
  });
  it("needs a reason to reassign, keeps the history and moves the open bid", async () => {
    const b = ok(await ex1.post("/bids").send({ title: "Assigned study", clientId, category: "quantitative", rfqId: id }));
    expect((await mgr.post(`/rfqs/${id}/assign`).send({ assigneeId: ex2Id })).status).toBe(400);
    ok(await mgr.post(`/rfqs/${id}/assign`).send({ assigneeId: ex2Id, reason: "Eli is on leave" }));
    expect((await ex1.get(`/bids/${b.id}`)).status).toBe(404); expect((await ex1.get(`/rfqs/${id}`)).status).toBe(404);
    ok(await ex2.get(`/bids/${b.id}`), 200);
    const h = ok(await mgr.get(`/ops/rfqs/${id}/workspace`), 200).assignments.filter((x: any) => x.role === "OWNER");
    expect(h.map((x: any) => [x.user, x.endedAt ? "ended" : "current"])).toEqual([["Ora Exec", "current"], ["Eli Exec", "ended"]]); expect(h[1].endReason).toBe("Eli is on leave");
  });
  it("lets only one executive take an unassigned RFQ", async () => {
    const r = await rfq(mgr, "Open pool study"); ok(await mgr.post(`/rfqs/${r.id}/assign`).send({ workspaceId: execWs }));
    expect((await ex1.patch(`/rfqs/${r.id}`).send({ title: "Not mine yet" })).status).toBe(403);
    const res = await Promise.all([ex1.post(`/ops/rfqs/${r.id}/claim`).send({}), ex2.post(`/ops/rfqs/${r.id}/claim`).send({})]);
    expect(res.filter((x) => x.status === 201)).toHaveLength(1);
    expect(await prisma.rfqAssignment.count({ where: { rfqId: r.id, role: "OWNER", endedAt: null } })).toBe(1);
  });
  it("shows executives the whole desk only when the Super Workspace turns sharing on", async () => {
    const total = ok(await ex2.get("/ops/rfqs"), 200).total;
    expect((await mgr.put("/ops/settings").send({ sharing: [{ id: execWs, shareRecords: true }] })).status).toBe(403);
    ok(await sup.put("/ops/settings").send({ sharing: [{ id: execWs, shareRecords: true }] }), 200);
    expect(ok(await ex2.get("/ops/rfqs"), 200).total).toBeGreaterThan(total);
    ok(await sup.put("/ops/settings").send({ sharing: [{ id: execWs, shareRecords: false }] }), 200);
    expect(ok(await ex2.get("/ops/rfqs"), 200).total).toBe(total);
  });
  it("assigns in bulk and reports each row", async () => {
    const a = await rfq(mgr, "Bulk assign Oslo"), b = await rfq(mgr, "Bulk assign Lima", { countries: ["PE"] });
    const r = ok(await mgr.post("/ops/rfqs/bulk").send({ ids: [a.id, b.id, "00000000-0000-4000-8000-000000000000"], action: "assign", assigneeId: ex1Id }));
    expect(r.changed).toBe(2); expect(r.results[2]).toMatchObject({ ok: false, message: "RFQ not found" });
  });
});

describe("Editing lock", () => {
  let x: { rfqId: string; bidId: string };
  it("gives the lock to one person and covers the RFQ and its bid", async () => {
    x = await prepared("Lock study");
    ok(await mgr.put(`/ops/rfqs/${x.rfqId}/team`).send({ members: [{ userId: ex2Id, role: "COLLABORATOR" }] }), 200);
    const res = await Promise.all([ex1.post(`/ops/rfqs/${x.rfqId}/lock`).send({}), ex2.post(`/ops/bids/${x.bidId}/lock`).send({})]);
    expect(res.filter((r) => r.body.mine)).toHaveLength(1);
    await prisma.workLock.deleteMany(); expect(ok(await ex1.post(`/ops/rfqs/${x.rfqId}/lock`).send({})).mine).toBe(true);
    for (const r of [await ex2.put(`/bids/${x.bidId}/pricing`).send(LINES("1")), await ex2.post(`/bids/${x.bidId}/submit`).send({}), await ex2.patch(`/rfqs/${x.rfqId}`).send({ title: "Other title" }), await mgr.patch(`/bids/${x.bidId}`).send({ title: "Manager title" })]) { expect(r.status).toBe(423); expect(r.body.lockedBy).toBe("Eli Exec"); }
    ok(await ex2.post(`/ops/rfqs/${x.rfqId}/notes`).send({ text: "Comments stay open" }));
    ok(await ex1.patch(`/rfqs/${x.rfqId}`).send({ industry: "Snacks" }), 200);
  });
  it("lets a manager take over with a reason, records it and stops the first editor", async () => {
    expect((await ex2.post(`/ops/rfqs/${x.rfqId}/lock/override`).send({ reason: "I want it" })).status).toBe(403);
    expect((await mgr.post(`/ops/rfqs/${x.rfqId}/lock/override`).send({})).status).toBe(400);
    ok(await mgr.post(`/ops/rfqs/${x.rfqId}/lock/override`).send({ reason: "Client waits" }));
    expect((await ex1.put(`/bids/${x.bidId}/pricing`).send(LINES("9"))).status).toBe(423);
    expect(await prisma.auditLog.findFirst({ where: { action: "rfq.lock_taken_over", rfqId: x.rfqId } })).toMatchObject({ actorName: "Mia Manager", actorRole: "manager", before: { editor: "Eli Exec" }, details: { reason: "Client waits" } });
    expect(await prisma.notification.count({ where: { userId: ex1Id, type: "rfq.lock_taken" } })).toBe(1);
  });
  it("frees itself when the editor disappears", async () => {
    await prisma.workLock.updateMany({ data: { expiresAt: new Date(Date.now() - 1000) } });
    ok(await ex1.patch(`/rfqs/${x.rfqId}`).send({ industry: "Snacks and drinks" }), 200);
    expect(ok(await ex1.post(`/ops/rfqs/${x.rfqId}/lock`).send({})).mine).toBe(true); ok(await ex1.delete(`/ops/rfqs/${x.rfqId}/lock`), 200);
    expect(ok(await ex2.get(`/ops/rfqs/${x.rfqId}/lock`), 200).by).toBeNull();
  });
  it("cannot be skipped with an unusual address", async () => {
    ok(await ex1.post(`/ops/rfqs/${x.rfqId}/lock`).send({}));
    const odd = x.bidId.replace(/^./, (c) => `%${c.charCodeAt(0).toString(16)}`);
    expect((await ex2.patch(`/bids/${odd}`).send({ title: "Sneaky title" })).status).toBe(423);
    expect((await ex2.patch(`/Bids/${x.bidId}/`).send({ title: "Sneaky title" })).status).toBe(423);
    ok(await ex1.delete(`/ops/rfqs/${x.rfqId}/lock`), 200);
  });
  it("refuses a save over newer data and a second bid by accident", async () => {
    const r = ok(await ex1.get(`/rfqs/${x.rfqId}`), 200);
    ok(await ex1.patch(`/rfqs/${x.rfqId}`).send({ industry: "A", version: r.version }), 200);
    expect((await ex2.patch(`/rfqs/${x.rfqId}`).send({ industry: "B", version: r.version })).status).toBe(409);
    const again = await ex1.post("/bids").send({ title: "Second", clientId, category: "quantitative", rfqId: x.rfqId });
    expect(again.status).toBe(409); expect(again.body.existingBid.id).toBe(x.bidId);
  });
});

describe("From RFQ to Won", () => {
  let rfqId = "", bidId = "";
  it("reviews requirements, coordinates vendors and compares prices", async () => {
    const r = await rfq(mgr, "End to end study", { spec: { sampleSize: 500 } }); rfqId = r.id;
    ok(await mgr.post(`/ops/rfqs/${rfqId}/stage`).send({ to: "INITIAL_REVIEW" })); ok(await mgr.post(`/ops/rfqs/${rfqId}/stage`).send({ to: "UNASSIGNED" }));
    ok(await mgr.post(`/rfqs/${rfqId}/assign`).send({ assigneeId: ex1Id }));
    expect((await ex1.post(`/ops/rfqs/${rfqId}/stage`).send({ to: "COSTING" })).status).toBe(409);
    expect((await ex1.post(`/ops/rfqs/${rfqId}/stage`).send({ to: "WON" })).status).toBe(409);
    ok(await ex1.post(`/ops/rfqs/${rfqId}/stage`).send({ to: "REQUIREMENT_ANALYSIS" }));
    ok(await ex1.put(`/ops/rfqs/${rfqId}/review`).send({ understood: "PARTLY", missingInfo: "Quotas", technicalFeasibility: "FEASIBLE", complexity: "MEDIUM" }), 200);
    const v1 = ok(await ex1.post(`/ops/rfqs/${rfqId}/vendors`).send({ company: "Panel One", companyId: vendorId, country: "US", targetSample: 500, cpi: "8", currency: "USD", status: "AWAITING_RESPONSE" }));
    expect((await prisma.rfq.findUniqueOrThrow({ where: { id: rfqId } })).stage).toBe("AWAITING_VENDOR");
    ok(await ex1.post(`/ops/rfqs/${rfqId}/vendors`).send({ company: "Panel Two", country: "US", targetSample: 500, cpi: "9.5", currency: "USD", status: "QUOTATION_RECEIVED" }));
    const list = ok(await ex1.get(`/ops/rfqs/${rfqId}/vendors`), 200); expect(list.items.find((i: any) => i.cheapest).company).toBe("Panel One"); expect(list.items[0].totalCost).toBe("4000.00");
    ok(await ex1.patch(`/ops/rfqs/${rfqId}/vendors/${v1.id}`).send({ status: "SELECTED" }), 200);
  });
  it("costs the project and shows profit and margin", async () => {
    bidId = ok(await ex1.post("/bids").send({ title: "End to end study", clientId, category: "quantitative", rfqId })).id;
    ok(await ex1.put(`/bids/${bidId}/pricing`).send(LINES()), 200);
    const c = ok(await ex1.get(`/ops/bids/${bidId}/costing`), 200); expect(c.selectedVendors[0]).toMatchObject({ company: "Panel One", unitCost: "8", quantity: "500" });
    const missing = ok(await ex1.put(`/ops/bids/${bidId}/costing`).send({ items: [{ id: "a", kind: "VENDOR", label: "Panel One", quantity: "500", unitCost: "8", currency: "EUR" }] }), 200); expect(missing.missingRates).toEqual(["EUR"]); expect(missing.totalCost).toBeNull();
    const s = ok(await ex1.put(`/ops/bids/${bidId}/costing`).send({ items: [{ id: "a", kind: "VENDOR", label: "Panel One", quantity: "500", unitCost: "8", currency: "USD" }, { id: "b", kind: "PROGRAMMING", label: "Script", quantity: "1", unitCost: "1000", currency: "USD" }], contingencyPercent: "10" }), 200);
    // Net price 10,000 before 10% tax; cost 5,000 + 10%.
    expect(s).toMatchObject({ totalCost: "5500.00", quotedNet: "10000.00", grossProfit: "4500.00", marginPercent: "45.00" });
    ok(await ex1.put(`/ops/bids/${bidId}/quotation`).send({ scope: "Online survey, 15 minutes", timeline: "3 weeks", paymentTerms: "50/50" }), 200);
  });
  it("makes the executive go through a manager's approval", async () => {
    for (const [p, b] of [[`/bids/${bidId}/approve`, {}], [`/bids/${bidId}/return`, { comment: "abc" }], [`/ops/bids/${bidId}/escalate`, { comment: "abc" }]] as const) expect((await ex1.post(p).send(b)).status, p).toBe(403);
    expect((await ex1.post(`/ops/bids/${bidId}/submissions`).send({ method: "EMAIL" })).status).toBe(409);
    expect((await ex1.post(`/bids/${bidId}/status`).send({ to: "quotation_sent" })).status).toBeGreaterThanOrEqual(400);
    ok(await ex1.post(`/bids/${bidId}/submit`).send({ note: "Please check" }));
    expect((await prisma.rfq.findUniqueOrThrow({ where: { id: rfqId } })).stage).toBe("AWAITING_APPROVAL");
    const centre = ok(await mgr.get("/ops/approval-center"), 200); expect(centre.quotations.find((q: any) => q.id === bidId)).toMatchObject({ margin: "45", requestedBy: "Eli Exec", level: "MANAGER" });
    expect((await ex1.put(`/ops/bids/${bidId}/costing`).send({ items: [] })).status).toBe(409);
    ok(await mgr.post(`/bids/${bidId}/return`).send({ comment: "Add the translation cost" }));
    const t = ok(await ex1.get("/ops/tasks"), 200) as any; expect(t.find((x: any) => x.bidId === bidId)).toMatchObject({ kind: "RETURNED", action: "Add the translation cost" });
    ok(await ex1.post(`/bids/${bidId}/submit`).send({}));
    const both = await Promise.all([mgr.post(`/bids/${bidId}/approve`).send({ acknowledgeWarnings: true }), sup.post(`/bids/${bidId}/approve`).send({ acknowledgeWarnings: true })]);
    expect(both.filter((x) => x.status === 201)).toHaveLength(1);
  });
  it("never changes approved values silently and submits only the approved version, once", async () => {
    const c = await ex1.put(`/ops/bids/${bidId}/quotation`).send({ scope: "Changed" }); expect(c.status).toBe(409); expect(c.body.needsConfirmation).toBe(true);
    const f = ok(await ex1.post("/files").send({ scope: "submission", name: "proof.pdf", mime: "application/pdf", dataBase64: Buffer.from("%PDF-1.4 proof").toString("base64") }));
    const res = await Promise.all([1, 2].map(() => ex1.post(`/ops/bids/${bidId}/submissions`).send({ method: "CLIENT_PORTAL", confirmationRef: "PO-77", attachmentIds: [f.id] })));
    expect(res.map((r) => r.status).sort()).toEqual([201, 409]);
    const r = await prisma.rfq.findUniqueOrThrow({ where: { id: rfqId } }); expect(r.stage).toBe("SUBMITTED"); expect(r.status).toBe("QUOTED"); expect(r.submittedAt).toBeTruthy();
    const s = ok(await mgr.get(`/ops/bids/${bidId}/submissions`), 200); expect(s.items[0]).toMatchObject({ methodLabel: "Client portal", confirmationRef: "PO-77", submittedBy: "Eli Exec", revision: 1 });
    ok(await mgr.get(`/files/${f.id}?inline=1`), 200); expect((await ex2.get(`/files/${f.id}`)).status).toBe(404);
    const v = ok(await ex1.get(`/ops/bids/${bidId}/quotation`), 200); expect(v.versions.map((x: any) => x.event)).toEqual(["SUBMITTED", "APPROVED", "SUBMITTED_FOR_APPROVAL", "SUBMITTED_FOR_APPROVAL"]); expect(v.approvalHistory.map((x: any) => x.action)).toEqual(["APPROVED", "REQUESTED", "RETURNED", "REQUESTED"]);
  });
  it("follows the client through negotiation, a revision with new approval, and Won", async () => {
    ok(await ex1.post(`/bids/${bidId}/status`).send({ to: "awaiting_response" })); ok(await ex1.post(`/bids/${bidId}/status`).send({ to: "negotiation" })); ok(await ex1.post(`/bids/${bidId}/status`).send({ to: "revised", note: "Client asks for 5% less" }));
    ok(await ex1.post(`/bids/${bidId}/status`).send({ to: "quotation_prepared" })); ok(await ex1.put(`/bids/${bidId}/pricing`).send(LINES("19")), 200);
    ok(await ex1.post(`/bids/${bidId}/submit`).send({})); ok(await mgr.post(`/bids/${bidId}/approve`).send({ acknowledgeWarnings: true }));
    ok(await ex1.post(`/ops/bids/${bidId}/submissions`).send({ method: "EMAIL", recipient: "omar@orbit.example" }));
    ok(await ex1.post(`/bids/${bidId}/status`).send({ to: "won", awardedValue: "10450" }));
    const w = ok(await mgr.get(`/ops/rfqs/${rfqId}/workspace`), 200); expect(w.stageLabel).toBe("Won"); expect(w.nextStages).toEqual([]);
    expect([...w.stageHistory].reverse().map((h: any) => h.to)).toEqual(["RFQ received", "RFQ registered", "Under initial review", "Unassigned", "Assigned to executive", "Requirement analysis", "Vendor coordination", "Awaiting vendor quotation", "Quotation preparation", "Awaiting manager approval", "Quotation preparation", "Awaiting manager approval", "Approved for submission", "Bid submitted", "Awaiting client response", "Negotiation", "Quotation preparation", "Awaiting manager approval", "Approved for submission", "Bid submitted", "Won"]);
    expect((await mgr.post(`/ops/rfqs/${rfqId}/stage`).send({ to: "CANCELLED", note: "no" })).status).toBe(409);
  });
  it("records a lost bid and explains losses", async () => {
    const x = await prepared("Losing study"); ok(await ex1.post(`/bids/${x.bidId}/submit`).send({})); ok(await mgr.post(`/bids/${x.bidId}/approve`).send({ acknowledgeWarnings: true })); ok(await ex1.post(`/ops/bids/${x.bidId}/submissions`).send({ method: "EMAIL" }));
    ok(await ex1.post(`/bids/${x.bidId}/status`).send({ to: "lost", outcome: { primary: "high_pricing", competitor: "Panel X" } }));
    const l = ok(await mgr.get("/ops/lost-analysis?period=this_month"), 200); expect(l).toMatchObject({ total: 1, won: 1, winRate: 50, priceRelated: 1 }); expect(l.reasons[0].label).toBe("High pricing"); expect(l.competitors[0].label).toBe("Panel X"); expect(l.countries[0]).toMatchObject({ label: "US", won: 1, lost: 1 });
    expect((await ex1.get("/ops/lost-analysis")).status).toBe(403);
  });
});

describe("Approval policy", () => {
  const set = async (approval: object) => ok(await sup.put("/ops/settings").send({ approval: { mode: "ALWAYS", autoApproveUpTo: null, managerLimit: null, requireCostSheet: false, ...approval } }), 200);
  it("sends large quotations to the Super Workspace", async () => {
    await set({ managerLimit: 5000 }); const x = await prepared("Large quotation"); ok(await ex1.post(`/bids/${x.bidId}/submit`).send({}));
    expect((await mgr.post(`/bids/${x.bidId}/approve`).send({ acknowledgeWarnings: true })).status).toBe(403);
    ok(await sup.post(`/bids/${x.bidId}/approve`).send({ acknowledgeWarnings: true }));
  });
  it("approves small quotations by rule only without exceptions, and records it", async () => {
    await set({ mode: "OVER_LIMIT", autoApproveUpTo: 5000 }); const x = await prepared("Small quotation", "2");
    const costs = ok(await sup.put(`/bids/${x.bidId}/pricing`).send({ ...LINES("2"), lines: [{ ...LINES("2").lines[0], unitCost: "1" }] }), 200); expect(costs.warnings.filter((w: any) => w.requiresApproval)).toEqual([]);
    ok(await ex1.post(`/bids/${x.bidId}/submit`).send({}));
    expect((await prisma.bid.findUniqueOrThrow({ where: { id: x.bidId } })).status).toBe("approved"); expect(await prisma.approvalEvent.count({ where: { bidId: x.bidId, action: "AUTO_APPROVED", byId: null } })).toBe(1);
    const y = await prepared("Loss making", "2"); ok(await sup.put(`/bids/${y.bidId}/pricing`).send({ ...LINES("2"), lines: [{ ...LINES("2").lines[0], unitCost: "3" }] }), 200); ok(await ex1.post(`/bids/${y.bidId}/submit`).send({}));
    expect((await prisma.bid.findUniqueOrThrow({ where: { id: y.bidId } })).status).toBe("approval_pending"); await set({});
  });
  it("escalates, requests changes and keeps decisions unchangeable", async () => {
    const x = await prepared("Review study");
    const r = ok(await ex1.post("/ops/reviews").send({ rfqId: x.rfqId, kind: "FEASIBILITY", summary: "Can we reach IR 5%?" })); expect((await ex1.post("/ops/reviews").send({ rfqId: x.rfqId, kind: "FEASIBILITY", summary: "Again" })).status).toBe(409);
    expect((await ex1.post(`/ops/reviews/${r.id}/decide`).send({ action: "APPROVE" })).status).toBe(403); expect((await mgrB.post(`/ops/reviews/${r.id}/decide`).send({ action: "APPROVE" })).status).toBe(404);
    ok(await mgr.post(`/ops/reviews/${r.id}/decide`).send({ action: "ESCALATE", comment: "Unusual" })); expect((await mgr.post(`/ops/reviews/${r.id}/decide`).send({ action: "APPROVE" })).status).toBe(403);
    ok(await sup.post(`/ops/reviews/${r.id}/decide`).send({ action: "REQUEST_CHANGES", comment: "Add a second panel" }));
    expect((ok(await ex1.get("/ops/tasks"), 200) as any).some((t: any) => t.kind === "REVIEW" && t.action === "Add a second panel")).toBe(true);
    const e = await prisma.approvalEvent.findFirstOrThrow({ where: { reviewId: r.id } });
    await expect(prisma.approvalEvent.update({ where: { id: e.id }, data: { action: "APPROVED" } })).rejects.toThrow(/append-only/); await expect(prisma.rfqStageHistory.deleteMany()).rejects.toThrow(/append-only/); await expect(prisma.auditLog.updateMany({ data: { action: "x" } })).rejects.toThrow(/append-only/);
    ok(await ex1.post(`/bids/${x.bidId}/submit`).send({})); ok(await mgr.post(`/ops/bids/${x.bidId}/escalate`).send({ comment: "Strategic client" })); expect((await mgr.post(`/bids/${x.bidId}/approve`).send({ acknowledgeWarnings: true })).status).toBe(403);
  });
});

describe("Notes, follow-ups and files", () => {
  let x: { rfqId: string; bidId: string };
  it("keeps management notes away from executives", async () => {
    x = await prepared("Notes study"); ok(await mgr.post(`/ops/rfqs/${x.rfqId}/notes`).send({ kind: "MANAGEMENT", text: "Margin floor is 20%" }));
    expect((await ex1.post(`/ops/rfqs/${x.rfqId}/notes`).send({ kind: "MANAGEMENT", text: "x" })).status).toBe(403);
    expect(JSON.stringify([(await ex1.get(`/ops/rfqs/${x.rfqId}/workspace`)).body, (await ex1.get(`/rfqs/${x.rfqId}`)).body, (await ex1.get(`/ops/rfqs/${x.rfqId}/audit`)).body])).not.toMatch(/Margin floor|management_note/);
    const q = ok(await ex1.post(`/ops/rfqs/${x.rfqId}/notes`).send({ kind: "CLARIFICATION", text: "Which age group?" })); expect(q.recipientIds).toContain(mgrId);
    ok(await mgr.post(`/ops/rfqs/${x.rfqId}/notes`).send({ text: "18 to 65", parentId: q.id })); ok(await mgr.post(`/ops/rfqs/${x.rfqId}/notes/${q.id}/resolve`).send({}));
  });
  it("tracks follow-ups with overdue, reschedule and team view", async () => {
    const f = ok(await ex1.post("/ops/follow-ups").send({ rfqId: x.rfqId, type: "QUOTATION", dueAt: day(-1), nextAction: "Call Omar", contactName: "Omar" })); expect((await ex2.post("/ops/follow-ups").send({ rfqId: x.rfqId, type: "FINAL", dueAt: day(1), nextAction: "Hi there" })).status).toBe(404);
    expect(ok(await ex1.get("/ops/follow-ups?metric=followups_overdue"), 200).items.map((i: any) => i.state)).toEqual(["OVERDUE"]);
    expect(ok(await mgr.get("/ops/follow-ups"), 200).total).toBe(1); expect(ok(await mgrB.get("/ops/follow-ups"), 200).total).toBe(0); expect(ok(await ex2.get("/ops/follow-ups"), 200).total).toBe(0);
    expect((await ex2.patch(`/ops/follow-ups/${f.id}`).send({ action: "complete" })).status).toBe(404);
    ok(await ex1.patch(`/ops/follow-ups/${f.id}`).send({ action: "reschedule", dueAt: day(2) }), 200); ok(await ex1.patch(`/ops/follow-ups/${f.id}`).send({ action: "complete", outcome: "Client will decide Friday" }), 200); expect((await ex1.patch(`/ops/follow-ups/${f.id}`).send({ action: "cancel" })).status).toBe(409);
  });
  it("stores an 8 MB file, refuses more, blocks programs and other people's files", async () => {
    const big = (n: number) => Buffer.alloc(n, 65).toString("base64");
    const f = ok(await ex1.post("/files").send({ scope: "rfq", name: "brief.pdf", mime: "application/pdf", dataBase64: big(8 * 1024 * 1024) })); expect((await ex1.post("/files").send({ scope: "rfq", name: "big.pdf", mime: "application/pdf", dataBase64: big(8 * 1024 * 1024 + 1) })).status).toBe(400); expect((await ex1.post("/files").send({ scope: "rfq", name: "run.exe", mime: "application/pdf", dataBase64: "QQ==" })).status).toBe(400);
    expect((await mgr.post(`/ops/rfqs/${x.rfqId}/attachments`).send({ ids: [f.id] })).status).toBe(400); ok(await ex1.post(`/ops/rfqs/${x.rfqId}/attachments`).send({ ids: [f.id] }));
    const g = await mgr.get(`/files/${f.id}?inline=1`); expect(g.status).toBe(200); expect(g.headers["content-disposition"]).toMatch(/^inline/); expect((await ex2.get(`/files/${f.id}`)).status).toBe(404); expect((await other.get(`/files/${f.id}`)).status).toBe(404);
    const h = ok(await ex1.post("/files").send({ scope: "rfq", name: "page.html", mime: "text/html", dataBase64: "PGI+" })); expect((await ex1.get(`/files/${h.id}?inline=1`)).headers["content-disposition"]).toMatch(/^attachment/);
  });
  it("sends each reminder once a day", async () => {
    const late = await rfq(mgr, "Overdue study", { dueAt: day(-1), countries: ["JP"] }); ok(await mgr.post(`/rfqs/${late.id}/assign`).send({ assigneeId: ex2Id }));
    const jobs = app.get(OpsJobs); await jobs.tick(); await jobs.tick(); expect(await prisma.notification.count({ where: { userId: ex2Id, type: "deadline.rfq_overdue", link: `/rfqs/${late.id}` } })).toBe(1); expect(await prisma.notification.count({ where: { userId: mgrId, type: "deadline.rfq_overdue", link: `/rfqs/${late.id}` } })).toBe(1);
  });
  it("asks for a reason when a deadline or priority changes", async () => {
    expect((await mgr.patch(`/rfqs/${x.rfqId}`).send({ dueAt: day(9) })).status).toBe(400); ok(await mgr.patch(`/rfqs/${x.rfqId}`).send({ dueAt: day(9), priority: "URGENT", reason: "Client moved it" }), 200); expect((await ex1.patch(`/rfqs/${x.rfqId}`).send({ priority: "LOW", reason: "x" })).status).toBe(403);
    expect((await prisma.auditLog.findFirstOrThrow({ where: { rfqId: x.rfqId, action: "rfq.updated" }, orderBy: { id: "desc" } })).after).toMatchObject({ priority: "URGENT" });
  });
});

describe("Dashboards, lists and analytics", () => {
  it("shows numbers that equal the list behind each of them, for every role and filter", async () => {
    for (const [who, name] of [[mgr, "manager"], [ex1, "executive"], [sup, "super"], [mgrB, "empty desk"]] as const) for (const q of ["period=this_month", "period=last_7_days&country=US", `period=all&executiveId=${ex1Id}`, "period=today&priority=HIGH,URGENT", "period=yesterday"]) {
      const d = ok(await who.get(`/ops/dashboard?${q}`), 200);
      for (const [k, m] of Object.entries(d.metrics as Record<string, { value: number; on: string }>)) { const mine = d.level === "executive" ? `&executiveId=${ex1Id}` : ""; const path = m.on === "rfq" ? "/ops/rfqs" : m.on === "bid" ? "/ops/submissions" : "/ops/follow-ups"; expect(ok(await who.get(`${path}?${q.replace(/&executiveId=[^&]+/, mine ? "" : "$&")}${mine}&metric=${k}`), 200).total, `${name} ${q} ${k}`).toBe(m.value); }
    }
    const d = ok(await mgr.get("/ops/dashboard?period=this_month"), 200); expect(d.winRate).toBe(50); expect(d.metrics.won.value).toBe(1); expect(d.wonValue.total).toBe("10450.00"); expect(d.team.find((p: any) => p.id === ex1Id)).toMatchObject({ won: 1, lost: 1, winRate: 50 });
  });
  it("never shows an executive someone else's figures", async () => {
    const a = ok(await ex2.get(`/ops/analytics?period=all&executiveId=${ex1Id}`), 200); expect(a.totals).toMatchObject({ won: 0, lost: 0 }); expect(a.executives.map((e: any) => e.id)).toEqual([ex2Id]);
    for (const p of ["/ops/team", `/ops/team/${ex1Id}`, "/ops/workload", "/ops/settings", "/ops/approval-center", "/ops/rfqs/export"]) expect((await ex1.get(p)).status, p).toBe(403);
    const m = ok(await mgr.get("/ops/analytics?period=this_month"), 200); expect(m.totals).toMatchObject({ won: 1, lost: 1, winRate: 50 }); expect(m.countries.find((c: any) => c.key === "US")).toMatchObject({ won: 1, lost: 1 });
  });
  it("searches, filters, sorts, pages and saves filters", async () => {
    const q = async (s: string) => ok(await mgr.get(`/ops/rfqs?${s}`), 200);
    expect((await q("q=Orbit&pageSize=5")).items).toHaveLength(5); expect((await q("q=Panel%20Two")).total).toBe(1); expect((await q("q=Eli%20Exec")).total).toBeGreaterThan(3); expect((await q("projectCategory=CATI")).total).toBe(1); expect((await q("minValue=9000&maxValue=99999&stage=WON")).total).toBe(1);
    const p1 = await q("sort=priority&dir=desc&pageSize=3"), p2 = await q("sort=priority&dir=desc&pageSize=3&page=2"); expect(p1.items[0].priority).toBe("URGENT"); expect(new Set([...p1.items, ...p2.items].map((r: any) => r.id)).size).toBe(6);
    const s = ok(await mgr.post("/ops/saved-filters").send({ name: "Critical US", query: { priority: "URGENT", country: "US" } })); expect((ok(await ex1.get("/ops/saved-filters"), 200) as any)).toHaveLength(0); expect((await ex1.delete(`/ops/saved-filters/${s.id}`)).status).toBe(404); ok(await mgr.delete(`/ops/saved-filters/${s.id}`), 200);
    expect((await mgr.get("/ops/rfqs?sort=passwordHash")).status).toBe(200); expect((await mgr.get("/ops/rfqs?pageSize=9999")).status).toBe(400);
  });
  it("exports without letting cell text run as a formula", async () => {
    await rfq(mgr, "=HYPERLINK(1)", { countries: ["CL"], confirmDuplicate: true }); const r = await mgr.get("/ops/rfqs/export?format=csv&country=CL"); expect(r.status).toBe(200); expect(r.text).toContain("\"'=HYPERLINK(1)\""); expect((await mgr.get("/ops/analytics/export?table=executives&period=all")).status).toBe(200);
  });
  it("balances work and keeps team profiles", async () => {
    const w = ok(await mgr.get("/ops/workload"), 200); expect(w.people.map((p: any) => p.id).sort()).toEqual([ex1Id, ex2Id].sort()); expect(w.unassigned.every((r: any) => r.suggestion?.reasons.length)).toBe(true);
    ok(await mgr.patch(`/ops/team/${ex2Id}`).send({ department: "Qual", employeeCode: "E-2", projectCategories: ["CATI"], capacity: 5 }), 200); expect((await mgr.patch(`/ops/team/${ex1Id}`).send({ employeeCode: "E-2" })).status).toBe(400); expect((await mgrB.patch(`/ops/team/${ex2Id}`).send({ department: "X" })).status).toBe(404); expect((await ex1.patch(`/ops/team/${ex1Id}`).send({ capacity: 1 })).status).toBe(403);
    expect(ok(await mgr.get(`/ops/team/${ex2Id}`), 200).person).toMatchObject({ department: "Qual", employeeCode: "E-2", manager: "Mia Manager" });
  });
  it("shows client and vendor history within each person's rights", async () => {
    const h = ok(await mgr.get(`/ops/clients/${clientId}/history`), 200); expect(h.totals).toMatchObject({ won: 1, lost: 1, winRate: 50 }); expect(h.rates.length).toBeGreaterThan(0);
    const e = ok(await ex2.get(`/ops/clients/${clientId}/history`), 200); expect(e.bids.some((b: any) => b.title === "End to end study")).toBe(false); expect((await other.get(`/ops/clients/${clientId}/history`)).status).toBe(404);
    const v = ok(await sup.get("/ops/vendor-rates?country=US&compare=10%20USD"), 200); expect(v.summary.map((s: any) => s.vendor).sort()).toEqual(["Panel One", "Panel Two"]); expect(v.comparison.differencePercent).toBeCloseTo(14.3, 1); expect((await ex1.get("/ops/vendor-rates")).status).toBe(403);
  });
});

describe("Permissions and sessions", () => {
  it("follows the Super Workspace's settings at once", async () => {
    const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: execWs } }); const grants = ws.grants as Record<string, { level: string; visibility: string }>; const x = await prepared("Grant study");
    ok(await sup.patch(`/workspace/workspaces/${execWs}`).send({ grants: { ...grants, costing: { level: "none", visibility: "hidden" }, vendor_coordination: { level: "none", visibility: "hidden" } } }), 200);
    expect((await ex1.get(`/ops/bids/${x.bidId}/costing`)).status).toBe(403); expect((await ex1.get(`/ops/rfqs/${x.rfqId}/vendors`)).status).toBe(403); ok(await sup.patch(`/workspace/workspaces/${execWs}`).send({ grants }), 200); ok(await ex1.get(`/ops/bids/${x.bidId}/costing`), 200);
    expect((await sup.patch(`/workspace/workspaces/${execWs}`).send({ grants: { ...grants, approvals: { level: "full", visibility: "visible" } } })).status).toBe(400);
  });
  it("validates settings and stage configuration", async () => {
    expect((await sup.put("/ops/settings").send({ stages: { APPROVED: { enabled: false } } })).status).toBe(400); expect((await sup.put("/ops/settings").send({ approval: { mode: "OVER_LIMIT", autoApproveUpTo: null, managerLimit: null, requireCostSheet: false } })).status).toBe(400);
    ok(await sup.put("/ops/settings").send({ stages: { VENDOR_COORDINATION: { label: "Panel sourcing", slaHours: 24 } }, departments: ["Quant", "Qual"] }), 200); expect(ok(await ex1.get("/ops/lookups"), 200).stages.find((s: any) => s.key === "VENDOR_COORDINATION").label).toBe("Panel sourcing");
  });
  it("saves nothing after the session ends", async () => {
    const u = ok(await sup.post("/workspace/users").send({ name: "Tim Temp", email: "tim@ops.example", workspaceId: execWs })); const tim = await signIn(app, u.username, u.temporaryPassword); const r = await rfq(tim, "Session study", { countries: ["NO"] });
    await prisma.session.updateMany({ where: { userId: u.id }, data: { expiresAt: new Date(Date.now() - 1000) } }); expect((await tim.patch(`/rfqs/${r.id}`).send({ title: "After expiry" })).status).toBe(401); expect((await prisma.rfq.findUniqueOrThrow({ where: { id: r.id } })).title).toBe("Session study");
  });
});
