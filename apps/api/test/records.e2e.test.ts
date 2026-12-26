import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { RECORD_KINDS } from "@sampbidx/core";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";
import { ClientIntakeService } from "../src/directory/client-intake.service";
import { IntegrationsService } from "../src/integrations/integrations.service";
import { HubService } from "../src/onboarding/hub.service";
import { DocumentsService } from "../src/documents/documents.service";

/** Archive first, restore at any time, permanent deletion only from the archive: the same for every kind of record. */
type A = ReturnType<typeof agent>;
type Bid = { id: string; rfqId: string; ref: string };
type Preview = { items: { id: string; problem: string | null }[]; allowed: number; phrase: string; password: boolean; bids: number; problem: string | null; impact: { removed: { what: string; count: number }[]; kept: { what: string; count: number }[]; notes: string[] } };
const PW = "N3w!Secure-Pass";
const prisma = new PrismaClient();
let app: INestApplication, sup: A, sup2: A, admin: A, member: A, other: A, tenantId = "", otherTenant = "", teamId = "", uid: Record<string, string> = {};
const ok = <T = never>(r: { status: number; body: unknown }, status = 200) => { expect(r.status, JSON.stringify(r.body).slice(0, 700)).toBe(status); return r.body as T; };
const client = async (name: string, type = "CLIENT", a = sup) => ok<{ id: string; name: string }>(await a.post("/companies").send({ type, name, currency: "USD", contacts: [{ name: "Ann", email: `ann@${name.toLowerCase().replace(/\W/g, "")}.example`, isPrimary: true }] }), 201);
const bid = async (clientId: string, title: string, a = sup) => { const b = ok<{ id: string }>(await a.post("/bids").send({ title, clientId, category: "mixed", countries: ["IN", "GB"] }), 201); return prisma.bid.findUniqueOrThrow({ where: { id: b.id }, select: { id: true, rfqId: true, ref: true } }) as Promise<Bid>; };
const archive = async (kind: string, ids: string[], a = sup) => ok<{ done: number; results: { ok: boolean; message?: string }[] }>(await a.post("/records/archive").send({ kind, ids, reason: "Test data" }));
const preview = async (kind: string, ids: string[], a = sup, action = "delete", o: object = {}) => ok<Preview>(await a.post("/records/preview").send({ kind, ids, action, ...o }));
const del = (kind: string, ids: string[], o: object, a = sup) => a.post("/records/delete").send({ kind, ids, reason: "Created by mistake", password: PW, ...o });
const purge = async (kind: string, ids: string[], o: object = {}) => { await archive(kind, ids); const p = await preview(kind, ids, sup, "delete", o); expect(p.problem).toBeNull(); const r = ok<{ deleted: number; impact: Preview["impact"] }>(await del(kind, ids, { confirm: p.phrase, ...o })); expect(r.impact).toEqual(p.impact); return r.impact; };
const n = (i: Preview["impact"], side: "removed" | "kept", what: string) => i[side].find((l) => l.what === what)?.count ?? 0;
const file = (scope: string) => prisma.attachment.create({ data: { tenantId, ownerId: uid.sue, scope, name: `${scope}.txt`, mime: "text/plain", size: 1, data: Buffer.from("x") } }).then((f) => f.id);

/** Every place in the database that still names one of these ids. History that must survive is left out. */
async function leftovers(ids: string[]) {
  const cols = await prisma.$queryRaw<{ t: string; c: string }[]>`SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public' AND data_type IN ('text', 'ARRAY', 'jsonb', 'json') AND table_name NOT IN ('AuditLog', 'DeletedRecord', 'TermsChange', '_prisma_migrations')`;
  const hits: string[] = [];
  const byTable = new Map<string, string[]>(); for (const x of cols) byTable.set(x.t, [...(byTable.get(x.t) ?? []), x.c]);
  for (const [t, cs] of byTable) for (const id of ids) {
    const r = await prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM "${t}" WHERE ${cs.map((c) => `position($1 in "${c}"::text) > 0`).join(" OR ")}`, id);
    if (Number(r[0].n)) hits.push(`${t}: ${id}`);
  }
  return hits;
}

beforeAll(async () => {
  await resetDb();
  const r = await makeApp(); app = r.app;
  const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  // The plan does not name the new right: every organisation has it.
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 30, storageGb: 5 }, features: feats.filter((k: string) => k !== "permanent_delete") })).body;
  const mk = async (slug: string) => { const c = (await owner.post("/console/clients").send({ name: slug, slug, planId: plan.id, admin: { name: "Sue Super", email: `sue@${slug}.example` } })).body; return { id: c.client.id as string, a: await signIn(app, c.admin.username, null) }; };
  const one = await mk("one"), two = await mk("two"); tenantId = one.id; otherTenant = two.id; sup = one.a; other = two.a;
  teamId = ok<{ id: string }>(await sup.post("/org/teams").send({ name: "Ops" }), 201).id;
  for (const [name, role] of [["Sam", "SUPER_ADMIN"], ["Ada", "ADMIN"], ["Mia", "MEMBER"], ["Leo", "MEMBER"], ["Zoe", "MEMBER"]]) ok(await sup.post("/org/users").send({ name, email: `${name.toLowerCase()}@one.example`, role, ...(role === "SUPER_ADMIN" ? {} : { workspaceId: teamId }) }), 201);
  for (const u of await prisma.user.findMany({ where: { tenantId } })) uid[u.name.split(" ")[0].toLowerCase()] = u.id;
  sup2 = await signIn(app, "sam@one.example", null); admin = await signIn(app, "ada@one.example", null); member = await signIn(app, "mia@one.example", null);
}, 90_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("archive and restore", () => {
  it("moves a bid out of every list, stops what it would send, and brings it back", async () => {
    const c = await client("Northwind"), b = await bid(c.id, "Archive me");
    await prisma.scheduledSend.create({ data: { tenantId, bidId: b.id, to: ["a@b.example"], cc: [], bcc: [], subject: "Quote", visual: "modern_corporate", snapshotHash: "h", blocks: [], sendAt: new Date(Date.now() - 1000), createdById: uid.sue } as never });
    const total = async () => ok<{ total: number }>(await sup.get("/ops/rfqs?q=Archive")).total;
    expect(await total()).toBe(1);
    expect((await archive("bid", [b.id])).done).toBe(1);
    expect(await total()).toBe(0);
    expect((await prisma.scheduledSend.findFirstOrThrow({ where: { bidId: b.id } })).status).toBe("PAUSED");
    await prisma.scheduledSend.updateMany({ where: { bidId: b.id }, data: { status: "SCHEDULED" } }); await app.get(DocumentsService).runDue();
    expect((await prisma.scheduledSend.findFirstOrThrow({ where: { bidId: b.id } })).status).toBe("PAUSED");
    expect((await sup.patch(`/bids/${b.id}`).send({ title: "Changed" })).status).toBe(409);
    const list = ok<{ items: { id: string; reason: string; archivedBy: string; canDelete: boolean }[] }>(await sup.get("/records/archived?kind=bid"));
    expect(list.items).toEqual([expect.objectContaining({ id: b.rfqId, reason: "Test data", archivedBy: "Sue Super", canDelete: true })]);
    expect(ok<Record<string, number>>(await sup.get("/records/archived/counts?kinds=bid,client,nonsense"))).toEqual({ bid: 1, client: 0 });
    expect(ok<{ done: number }>(await sup.post("/records/restore").send({ kind: "bid", ids: [b.rfqId] })).done).toBe(1);
    expect(await total()).toBe(1); expect((await prisma.scheduledSend.findFirstOrThrow({ where: { bidId: b.id } })).status).toBe("PAUSED");
    expect(await prisma.auditLog.findMany({ where: { tenantId, entityId: b.rfqId, action: { in: ["bid.archived", "bid.restored"] } } })).toHaveLength(2);
  });
  it("lets people read what is in the archive, and change it only after a restore", async () => {
    const c = await client("Readable"), b = await bid(c.id, "Read me"); const form = await prisma.onboardingSubmission.create({ data: { tenantId, kind: "CLIENT", ref: "ONB-R", status: "NEW", name: "Form", services: [], dupKeys: [], attachmentIds: [] } });
    const vr = await prisma.vendorRfq.create({ data: { tenantId, bidId: b.id, createdById: uid.sue, ref: "VR-R", title: "Panel", brief: "x", attachmentIds: [], deadline: new Date(Date.now() + 1e8), status: "DRAFT" } });
    await archive("vendor_request", [vr.id]); expect(ok<{ canEdit: boolean }>(await sup.get(`/procurement/rfqs/${vr.id}`)).canEdit).toBe(false);
    await archive("bid", [b.id]); expect(ok<{ archivedAt: string; bids: unknown[] }>(await sup.get(`/rfqs/${b.rfqId}`))).toMatchObject({ archivedAt: expect.any(String), bids: [{ id: b.id }] }); expect(ok<{ archivedAt: string }>(await sup.get(`/bids/${b.id}`)).archivedAt).toBeTruthy();
    ok(await sup.post(`/rfqs/${b.rfqId}/archive`).send({ archived: false }), 201); expect((await prisma.bid.findUniqueOrThrow({ where: { id: b.id } })).archivedAt).toBeNull();
    await archive("client_onboarding", [form.id]); expect(ok<{ archivedAt: string; can: object }>(await sup.get(`/onboarding/clients/submissions/${form.id}`))).toMatchObject({ archivedAt: expect.any(String), can: { edit: false, work: false, decide: false, add: false } });
    expect((await sup.patch(`/onboarding/clients/submissions/${form.id}`).send({ status: "APPROVED" })).status).toBe(404);
  });
  it("keeps the archive buttons that were there before, with who and why", async () => {
    const c = await client("Old Button"); ok(await sup.post(`/companies/${c.id}/archive`).send({ archived: true, reason: "Closed" }), 201);
    expect(ok<{ items: object[] }>(await sup.get("/records/archived?kind=client&q=old")).items).toEqual([expect.objectContaining({ id: c.id, reason: "Closed", archivedBy: "Sue Super" })]);
    ok(await sup.post(`/companies/${c.id}/archive`).send({ archived: false }), 201); expect(await prisma.recordArchive.count({ where: { entityId: c.id } })).toBe(0);
  });
  it("answers for every kind", async () => { for (const k of Object.keys(RECORD_KINDS)) expect((await sup.get(`/records/archived?kind=${k}`)).status, k).toBe(200); expect((await sup.get("/records/archived?kind=tenant")).status).toBe(400); });
});

describe("permanent deletion", () => {
  it("only from the archive, with the exact name, a reason and the password", async () => {
    const c = await client("Strict Ltd");
    expect((await preview("client", [c.id])).items[0].problem).toBe("Archive it first");
    expect((await del("client", [c.id], { confirm: "Strict Ltd" })).status).toBe(409);
    await archive("client", [c.id]);
    expect((await del("client", [c.id], { confirm: "Strict" })).status).toBe(400);
    expect((await del("client", [c.id], { confirm: "Strict Ltd", reason: "" })).status).toBe(400);
    expect((await del("client", [c.id], { confirm: "Strict Ltd", password: "wrong" })).status).toBe(400);
    expect((await del("client", [c.id], { confirm: "Strict Ltd", password: undefined })).status).toBe(400);
    expect(await prisma.company.count({ where: { id: c.id } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { tenantId, action: "record.delete_refused", entityId: c.id } })).toBe(2);
    ok(await del("client", [c.id], { confirm: " strict  ltd" }));
    expect(await leftovers([c.id])).toEqual([]);
    expect(await prisma.auditLog.findFirstOrThrow({ where: { tenantId, action: "company.deleted_permanently", entityId: c.id } })).toMatchObject({ actorId: uid.sue, details: { name: "Strict Ltd", reason: "Created by mistake" } });
    await expect(prisma.deletedRecord.deleteMany({ where: { entityId: c.id } })).rejects.toThrow();
  });
  it("needs the right of its own: an Admin archives but does not delete until a Super Admin allows it", async () => {
    const c = await client("Admin Case"), b = await bid(c.id, "Admin bid", admin);
    await archive("bid", [b.id], admin);
    expect(ok<{ mayDelete: boolean }>(await admin.get("/records/archived?kind=bid")).mayDelete).toBe(false);
    expect((await del("bid", [b.rfqId], { confirm: b.ref }, admin)).status).toBe(403);
    expect((await archive("client", [c.id], admin)).results[0].ok).toBe(false);
    const u = await prisma.user.findUniqueOrThrow({ where: { id: uid.ada } });
    await prisma.user.update({ where: { id: uid.ada }, data: { access: { ...(u.access as object), permanent_delete: { level: "view", visibility: "visible" } } } });
    expect((await preview("bid", [b.rfqId], admin)).allowed).toBe(1);
    ok(await del("bid", [b.rfqId], { confirm: b.ref }, admin)); expect(await leftovers([b.id, b.rfqId])).toEqual([]);
    await prisma.user.update({ where: { id: uid.ada }, data: { access: u.access as object } });
  });
  it("gives a member nothing and another organisation nothing", async () => {
    const c = await client("Private Co"); const b = await bid(c.id, "Private bid"); await archive("bid", [b.id]); await archive("client", [c.id]);
    for (const a of [member, other]) for (const [kind, id, name] of [["client", c.id, "Private Co"], ["bid", b.rfqId, b.ref]]) expect([403, 404]).toContain((await del(kind, [id], { confirm: name }, a)).status);
    for (const kind of ["client", "bid"]) expect((await other.post("/records/restore").send({ kind, ids: [c.id, b.rfqId] })).status).toBe(404);
    expect((await agent(app).get("/records/archived?kind=client")).status).toBe(401);
    expect(await prisma.company.count({ where: { id: c.id } })).toBe(1);
  });
  it("shows exactly what goes with a bid and leaves no trace of it, while others keep what is theirs", async () => {
    const c = await client("Full House"), v = await client("Panel Co", "VENDOR"), b = await bid(c.id, "Everything"), twin = await bid(c.id, "Twin");
    const [f1, f2, f3, shared] = await Promise.all(["rfq", "documents", "procurement", "remark"].map(file)); const T = { tenantId }, B = { ...T, bidId: b.id }, by = { createdById: uid.sue };
    await prisma.rfq.update({ where: { id: b.rfqId }, data: { attachmentIds: [f1, shared] } }); await prisma.rfq.update({ where: { id: twin.rfqId }, data: { duplicateOf: b.rfqId } });
    await prisma.bidRemark.create({ data: { ...T, bidId: twin.id, kind: "GENERAL", text: "x", tags: [], mentions: [], attachmentIds: [shared], byId: uid.sue } }); await prisma.bidRemark.create({ data: { ...B, kind: "GENERAL", text: "x", tags: [], mentions: [], attachmentIds: [], byId: uid.sue } });
    await prisma.quoteDocument.create({ data: { ...B, ...by, ref: "Q-1", type: "QUOTE", theme: "x", layout: "x", version: 1, snapshotHash: "h", attachmentId: f2, sections: [] } });
    const vr = await prisma.vendorRfq.create({ data: { ...B, ...by, ref: "VR-1", title: "Panel", brief: "x", attachmentIds: [f3], deadline: new Date(Date.now() + 1e8), status: "SENT", invites: { create: { ...T, vendorId: v.id, email: "p@panel.example", tokenHash: "th1", tokenEnc: "te", countries: ["IN"], quotes: { create: { ...T, version: 1, currency: "USD", lines: [], attachmentIds: [] } } } } }, include: { invites: true } }); const inv = vr.invites[0].id;
    const po = await prisma.purchaseOrder.create({ data: { ...B, ref: "PO-1", vendorId: v.id, vendorRfqId: vr.id, inviteId: inv, currency: "USD", lines: [], total: 10, issuedById: uid.sue } });
    await prisma.vendorActivity.create({ data: { ...T, vendorId: v.id, kind: "INVITED", bidId: b.id, inviteId: inv } }); await prisma.negotiationEntry.create({ data: { ...T, scope: "VENDOR", inviteId: inv, kind: "NOTE" } });
    await prisma.rfqVendor.create({ data: { ...T, ...by, rfqId: b.rfqId, companyId: v.id, company: "Panel Co", attachmentIds: [] } });
    await prisma.costSheet.create({ data: { ...B, currency: "USD", updatedById: uid.sue } }); await prisma.changeOrder.create({ data: { ...B, number: 1, title: "x", reason: "x", changes: "x", baseSnapshot: {}, requestedById: uid.sue } });
    const link = await prisma.portalLink.create({ data: { ...T, ...by, kind: "QUOTE", clientId: c.id, bidId: b.id, tokenHash: "ph1", tokenEnc: "x", expiresAt: new Date(Date.now() + 1e8) } }); await prisma.portalAction.create({ data: { ...T, linkId: link.id, kind: "VIEW", name: "A", email: "a@a.example", attachmentIds: [] } });
    const talk = await prisma.conversation.create({ data: { ...B, ...by, kind: "BID" } }); await prisma.chatMessage.create({ data: { ...T, conversationId: talk.id, authorId: uid.sue, body: "hi", attachmentIds: [] } as never });
    const seq = await prisma.followUpSequence.create({ data: { ...B, ...by, recipients: [] } }); await prisma.followUpTask.create({ data: { ...B, ...by, rfqId: b.rfqId, type: "CALL", dueAt: new Date(), nextAction: "Call", assigneeId: uid.sue } });
    await prisma.reviewRequest.create({ data: { ...B, rfqId: b.rfqId, kind: "X", summary: "x", requestedById: uid.sue } }); await prisma.approvalEvent.create({ data: { ...B, rfqId: b.rfqId, kind: "X", action: "x" } });
    await prisma.rateCard.create({ data: { ...T, ...by, kind: "CLIENT", name: "Project card", scope: "PROJECT", bidId: b.id, currency: "USD" } }); await prisma.workLock.create({ data: { key: `rfq:${b.rfqId}`, ...T, userId: uid.sue, userName: "Sue", expiresAt: new Date(0) } });
    const mail = await prisma.emailLog.create({ data: { ...B, to: ["x@x.example"], cc: [], bcc: [], subject: "Sent", status: "SENT", attachmentIds: [] } }); await prisma.inboundEmail.create({ data: { ...B, messageId: "m1", fromEmail: "x@x.example", subject: "Re", text: "x", receivedAt: new Date(), status: "MATCHED" } });
    await prisma.notification.create({ data: { ...T, userId: uid.sam, category: "x", type: "x", link: `/bids/${b.id}` } });
    const live = await prisma.projectTracking.create({ data: { ...B, name: "Live", pushStatus: "PUSHED", externalId: "P1", externalKey: "P1" } });
    await prisma.auditLog.create({ data: { ...T, action: "bid.created", entityType: "bid", entityId: b.id } });

    const before = await prisma.rfq.count({ where: { tenantId } });
    await archive("bid", [b.id]); await preview("bid", [b.id]); // the preview only counts
    expect(await prisma.bid.count({ where: { id: b.id } })).toBe(1); expect(await prisma.vendorInvite.count({ where: { id: inv } })).toBe(1); expect(await prisma.attachment.count({ where: { id: f1 } })).toBe(1);
    const i = await purge("bid", [b.id]);
    for (const w of ["vendor requests", "vendor invitations", "vendor quotations", "quotation PDFs and documents", "client portal links", "chats", "automatic follow-ups", "follow-up tasks", "remarks and replies", "rate cards", "vendor prices"]) expect(n(i, "removed", w), w).toBe(1);
    expect(n(i, "removed", "files")).toBe(3); expect(n(i, "kept", "purchase orders")).toBe(1); expect(n(i, "kept", "projects in SampTrek")).toBe(1); expect(n(i, "kept", "sent e-mails")).toBe(1);
    expect(await leftovers([b.id, b.rfqId, vr.id, inv, seq.id, talk.id, link.id])).toEqual([]);
    expect(await prisma.rfq.count({ where: { tenantId } })).toBe(before - 1);
    expect(await prisma.attachment.count({ where: { id: shared } })).toBe(1);
    expect(await prisma.purchaseOrder.findUniqueOrThrow({ where: { id: po.id } })).toMatchObject({ vendorId: v.id, bidId: null }); expect(await prisma.emailLog.count({ where: { id: mail.id } })).toBe(1);
    expect(await prisma.projectTracking.findUniqueOrThrow({ where: { id: live.id } })).toMatchObject({ bidId: null, bidRef: b.ref, clientName: "Full House" });
    expect(await prisma.auditLog.count({ where: { tenantId, entityId: b.id, action: "bid.created" } })).toBe(2);
    expect(await prisma.deletedRecord.findFirstOrThrow({ where: { entityId: b.rfqId } })).toMatchObject({ kind: "bid", ref: b.ref, deletedByName: "Sue Super" });
    await expect(prisma.rfqStageHistory.deleteMany({ where: { rfqId: twin.rfqId } })).rejects.toThrow();
    for (const p of ["/desk/bids/summary", "/ops/rfqs", "/desk/vendors", "/procurement/orders", "/integrations/projects", "/mail/history"]) expect((await sup.get(p)).status, p).not.toBe(500);
  });
  it("asks before the bids of a client go too", async () => {
    const c = await client("Two Bids"), keep = await client("Neighbour"); const b1 = await bid(c.id, "One"), b2 = await bid(c.id, "Two"), b3 = await bid(keep.id, "Three");
    const t = await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } }); await prisma.tenant.update({ where: { id: tenantId }, data: { settings: { ...(t.settings as object), tat: { rules: [{ id: "a", match: { clientId: c.id } }, { id: "b", match: {} }] } } } });
    await prisma.template.create({ data: { tenantId, kind: "EMAIL", name: "Theirs", style: "x", clientId: c.id, createdById: uid.sue, favoriteBy: [] } });
    const form = await prisma.onboardingSubmission.create({ data: { tenantId, kind: "CLIENT", ref: "ONB-9", status: "ADDED", name: "Two Bids", companyId: c.id, services: [], dupKeys: [], attachmentIds: [] } });
    await archive("client", [c.id]); const p = await preview("client", [c.id]); expect(p.bids).toBe(2);
    expect((await del("client", [c.id], { confirm: p.phrase })).status).toBe(403); expect(await prisma.bid.count({ where: { clientId: c.id } })).toBe(2);
    ok(await del("client", [c.id], { confirm: p.phrase, withBids: true }));
    expect(await leftovers([c.id, b1.id, b1.rfqId, b2.id, b2.rfqId])).toEqual([]); expect(await prisma.bid.count({ where: { id: b3.id } })).toBe(1);
    expect(await prisma.deletedRecord.count({ where: { tenantId, entityId: { in: [c.id, b1.rfqId, b2.rfqId] } } })).toBe(3);
    expect(((await prisma.tenant.findUniqueOrThrow({ where: { id: tenantId } })).settings as { tat: { rules: { id: string }[] } }).tat.rules.map((r) => r.id)).toEqual(["b"]);
    expect(await prisma.onboardingSubmission.findUniqueOrThrow({ where: { id: form.id } })).toMatchObject({ status: "APPROVED", companyId: null });
    await prisma.tenant.update({ where: { id: tenantId }, data: { settings: t.settings as object } });
  });
  it("deletes a vendor with its orders, and the bids stay", async () => {
    const v = await client("Gone Panels", "VENDOR"), c = await client("Stays"), b = await bid(c.id, "Stays too");
    const vr = await prisma.vendorRfq.create({ data: { tenantId, bidId: b.id, createdById: uid.sue, ref: "VR-2", title: "P", brief: "x", attachmentIds: [], deadline: new Date(), invites: { create: { tenantId, vendorId: v.id, email: "g@g.example", tokenHash: "th2", tokenEnc: "x", countries: [] } } }, include: { invites: true } });
    const inv = await file("procurement"); await prisma.purchaseOrder.create({ data: { tenantId, ref: "PO-2", vendorId: v.id, currency: "USD", lines: [], total: 5, issuedById: uid.sue, invoices: { create: { tenantId, number: "I1", amount: 5, currency: "USD", attachmentIds: [inv] } } } });
    await prisma.rfqVendor.create({ data: { tenantId, rfqId: b.rfqId, companyId: v.id, company: "Gone Panels", createdById: uid.sue, attachmentIds: [] } }); await prisma.rateCard.create({ data: { tenantId, kind: "VENDOR", name: "V", companyId: v.id, currency: "USD", createdById: uid.sue } });
    const i = await purge("vendor", [v.id]);
    expect(n(i, "removed", "purchase orders")).toBe(1); expect(n(i, "removed", "vendor invoices")).toBe(1); expect(n(i, "removed", "files")).toBe(1); expect(n(i, "kept", "vendor prices on bids")).toBe(1);
    expect(await leftovers([v.id, vr.invites[0].id])).toEqual([]); expect(await prisma.vendorRfq.count({ where: { id: vr.id } })).toBe(1); expect(await prisma.bid.count({ where: { id: b.id } })).toBe(1);
  });
  it("does many at once: everything on the list or nothing", async () => {
    const ids = (await Promise.all(["Bulk A", "Bulk B", "Bulk C"].map((x) => client(x)))).map((c) => c.id);
    expect((await preview("client", ids, sup, "archive")).allowed).toBe(3); expect((await archive("client", ids)).done).toBe(3);
    const p = await preview("client", ids); expect(p.phrase).toBe("delete 3 clients");
    ok(await sup.post("/records/restore").send({ kind: "client", ids: [ids[2]] }));
    expect((await del("client", ids, { confirm: p.phrase })).status).toBe(409); expect(await prisma.company.count({ where: { id: { in: ids } } })).toBe(3);
    expect((await del("client", [...ids.slice(0, 2), otherTenant], { confirm: p.phrase })).status).toBe(409);
    ok(await del("client", ids.slice(0, 2), { confirm: "delete 2 clients" })); expect(await prisma.company.findMany({ where: { id: { in: ids } }, select: { name: true } })).toEqual([{ name: "Bulk C" }]);
    expect((await sup.post("/records/archive").send({ kind: "client", ids: Array(201).fill("x") })).status).toBe(400);
  });
  it("handles the smaller kinds the same way", async () => {
    const T = { tenantId, createdById: uid.sue };
    const card = await prisma.rateCard.create({ data: { ...T, kind: "CLIENT", name: "Card", currency: "USD" } }); await prisma.contract.create({ data: { tenantId, ref: "C-0", type: "MSA", title: "Uses card", ownerId: uid.sue, rateCardId: card.id, attachmentIds: [] } });
    const theme = await prisma.appTheme.create({ data: { ...T, name: "Theme", baseKey: "x", spec: {}, archivedAt: new Date() } }); await prisma.designVersion.create({ data: { tenantId, entity: "THEME", entityId: theme.id, version: 1, name: "x", action: "CREATED", data: {} } });
    const made: [string, string, boolean][] = [
      ["rate_card", card.id, true], ["template", (await prisma.template.create({ data: { ...T, kind: "EMAIL", name: "Mail", style: "x", favoriteBy: [] } })).id, true], ["terms", (await prisma.termsDoc.create({ data: { ...T, category: "GENERAL", title: "Clause", body: "x" } })).id, true],
      ["contract", (await prisma.contract.create({ data: { tenantId, ref: "C-1", type: "MSA", title: "Contract", ownerId: uid.sue, attachmentIds: [] } })).id, true], ["purchase_order", (await prisma.purchaseOrder.create({ data: { tenantId, ref: "PO-9", vendorId: "gone", currency: "USD", lines: [], total: 1, issuedById: uid.sue } })).id, true],
      ["client_onboarding", (await prisma.onboardingSubmission.create({ data: { tenantId, kind: "CLIENT", ref: "ONB-1", name: "Form", services: [], dupKeys: [], attachmentIds: [] } })).id, true], ["workflow", (await prisma.workflow.create({ data: { ...T, name: "Flow", trigger: "x" } })).id, true],
      ["report", (await prisma.savedReport.create({ data: { tenantId, ownerId: uid.sue, name: "Report", source: "bids" } })).id, true], ["theme", theme.id, false],
      ["email_template", (await prisma.mailTemplate.create({ data: { ...T, name: "Design", subject: "x", html: "x", status: "ARCHIVED" } })).id, false], ["design_document", (await prisma.designDocument.create({ data: { ...T, kind: "QUOTE", name: "Doc", spec: {}, status: "ARCHIVED" } })).id, false],
      ["component", (await prisma.designComponent.create({ data: { ...T, kind: "BADGE", name: "Badge", data: {}, archivedAt: new Date() } })).id, false], ["master", (await prisma.masterItem.create({ data: { tenantId, list: "industries", value: "Mine", valueKey: "mine", active: false } })).id, false],
    ];
    for (const [kind, id, here] of made) {
      if (here) expect((await archive(kind, [id])).done, kind).toBe(1); else expect((await sup.post("/records/archive").send({ kind, ids: [id] })).status).toBe(400);
      expect(ok<{ done: number }>(await sup.post("/records/restore").send({ kind, ids: [id] })).done, kind).toBe(1);
      expect((await preview(kind, [id])).items[0].problem, kind).toBe("Archive it first");
      if (here) await archive(kind, [id]); else if (["theme", "component"].includes(kind)) await (prisma[kind === "theme" ? "appTheme" : "designComponent"] as typeof prisma.appTheme).update({ where: { id }, data: { archivedAt: new Date() } });
      else if (kind === "master") await prisma.masterItem.update({ where: { id }, data: { active: false } }); else await (prisma[kind === "email_template" ? "mailTemplate" : "designDocument"] as typeof prisma.designDocument).update({ where: { id }, data: { status: "ARCHIVED" } });
      const p = await preview(kind, [id]); expect(p.password, kind).toBe(false); ok(await del(kind, [id], { confirm: p.phrase, password: undefined })); expect(await leftovers([id]), kind).toEqual([]);
    }
    const fixed = await prisma.masterItem.create({ data: { tenantId, list: "industries", value: "Built in", valueKey: "built in", active: false, origin: "PREDEFINED" } }); expect((await del("master", [fixed.id], { confirm: "Built in" })).status).toBe(403);
  });
});

describe("people and teams", () => {
  it("protects the owner, oneself and anyone higher", async () => {
    for (const [a, id] of [[sup, uid.sue], [sup2, uid.sue], [sup2, uid.sam], [admin, uid.sam], [admin, uid.sue], [member, uid.leo]] as [A, string][]) {
      const r = await a.post("/records/archive").send({ kind: "user", ids: [id] }); expect(r.status >= 403 || r.body.done === 0, JSON.stringify(r.body)).toBe(true);
      expect([403, 404]).toContain((await del("user", [id], { confirm: "Sue Super" }, a)).status);
    }
  });
  it("erases an account, hands over open work and frees the address", async () => {
    const c = await client("Work Co"), b = await bid(c.id, "Leo's bid"); await prisma.rfq.update({ where: { id: b.rfqId }, data: { assigneeId: uid.leo } }); await prisma.bid.update({ where: { id: b.id }, data: { ownerId: uid.leo } });
    await prisma.rfqAssignment.updateMany({ where: { rfqId: b.rfqId }, data: { endedAt: new Date() } }); await prisma.rfqAssignment.create({ data: { tenantId, rfqId: b.rfqId, userId: uid.leo, role: "OWNER", assignedById: uid.sue } }); await prisma.bidDraft.create({ data: { id: "d1", tenantId, userId: uid.leo, data: {} } });
    const rule = await prisma.escalationRule.create({ data: { tenantId, name: "R", trigger: "RFQ_UNASSIGNED", afterHours: 1, notify: "USERS", userIds: [uid.leo, uid.sue], createdById: uid.sue } });
    const leo = await signIn(app, "leo@one.example", null); await archive("user", [uid.leo]); expect((await leo.get("/auth/me")).status).toBe(401);
    expect((await del("user", [uid.leo], { confirm: "Leo", handOverTo: uid.leo })).status).toBe(403);
    const i = await purge("user", [uid.leo], { handOverTo: uid.mia }); expect(n(i, "kept", "open bids handed over")).toBe(1); expect(i.notes).toContain("Open work goes to Mia.");
    const gone = await prisma.user.findUniqueOrThrow({ where: { id: uid.leo } });
    expect(gone).toMatchObject({ name: "Leo", status: "ARCHIVED", username: null, phone: null, workspaceId: null, access: {}, profile: {} }); expect(gone.deletedAt).not.toBeNull(); expect(gone.email).not.toContain("leo");
    expect(await prisma.bid.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({ ownerId: uid.mia }); expect(await prisma.rfq.findUniqueOrThrow({ where: { id: b.rfqId } })).toMatchObject({ assigneeId: uid.mia });
    expect(await prisma.rfqAssignment.findMany({ where: { rfqId: b.rfqId, endedAt: null }, select: { userId: true } })).toEqual([{ userId: uid.mia }]);
    expect(await prisma.bidDraft.count({ where: { userId: uid.leo } })).toBe(0); expect((await prisma.escalationRule.findUniqueOrThrow({ where: { id: rule.id } })).userIds).toEqual([uid.sue]); expect(await prisma.loginEvent.count({ where: { email: "leo@one.example" } })).toBe(0);
    for (const v of ["all", "archived"]) expect(ok<{ items: { id: string }[] }>(await sup.get(`/org/users?view=${v}`)).items.some((x) => x.id === uid.leo), v).toBe(false);
    expect((await sup.post(`/org/users/${uid.leo}/archive`).send({ archived: false })).status).toBe(404); expect((await sup.post("/records/restore").send({ kind: "user", ids: [uid.leo] })).status).toBe(404);
    await expect(prisma.user.update({ where: { id: uid.leo }, data: { status: "ACTIVE" } })).rejects.toThrow();
    ok(await sup.post("/org/users").send({ name: "Leo", email: "leo@one.example", role: "MEMBER", workspaceId: teamId }), 201);
  });
  it("lets a Super Admin go, and gives unassigned work back to the pool without a successor", async () => {
    const c = await client("Pool Co"), b = await bid(c.id, "Pool"); await prisma.rfq.update({ where: { id: b.rfqId }, data: { assigneeId: uid.sam } }); await prisma.bid.update({ where: { id: b.id }, data: { ownerId: uid.sam } });
    await purge("user", [uid.sam]); expect(await prisma.rfq.findUniqueOrThrow({ where: { id: b.rfqId } })).toMatchObject({ assigneeId: null }); expect(await prisma.bid.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({ ownerId: uid.sue });
    expect((await sup2.get("/auth/me")).status).toBe(401);
  });
  it("deletes a team but not its people, bids or sub-teams", async () => {
    const up = ok<{ id: string }>(await sup.post("/org/teams").send({ name: "Up" }), 201).id, mid = ok<{ id: string }>(await sup.post("/org/teams").send({ name: "Mid", parentId: up }), 201).id, low = ok<{ id: string }>(await sup.post("/org/teams").send({ name: "Low", parentId: mid }), 201).id;
    await prisma.user.update({ where: { id: uid.zoe }, data: { workspaceId: mid } }); await prisma.user.update({ where: { id: uid.ada }, data: { managedTeamIds: [mid, teamId] } }); const c = await client("Team Co"), b = await bid(c.id, "Team bid"); await prisma.bid.update({ where: { id: b.id }, data: { workspaceId: mid } }); await prisma.rfq.update({ where: { id: b.rfqId }, data: { workspaceId: mid } });
    const i = await purge("team", [mid]); expect(n(i, "kept", "people without this team")).toBe(1); expect(await leftovers([mid])).toEqual([]);
    expect(await prisma.workspace.findUniqueOrThrow({ where: { id: low } })).toMatchObject({ parentId: up }); expect(await prisma.rfq.findUniqueOrThrow({ where: { id: b.rfqId } })).toMatchObject({ workspaceId: up }); expect((await prisma.user.findUniqueOrThrow({ where: { id: uid.zoe } })).workspaceId).toBeNull();
  });
});

describe("what comes from other applications", () => {
  it("does not come back by itself", async () => {
    const intake = app.get(ClientIntakeService), svc = app.get(IntegrationsService), hub = app.get(HubService);
    const item = { id: "S1", name: "Synced Ltd" }, req = { id: "R1", title: "Synced study", client: item };
    expect((await intake.fromSampforce(tenantId, null, item, false)).result).toBe("created"); expect(await svc.upsertRfq(tenantId, null, req, null)).toBe("created");
    const c = await prisma.company.findFirstOrThrow({ where: { tenantId, name: "Synced Ltd" } }); await purge("client", [c.id], { withBids: true });
    expect((await intake.fromSampforce(tenantId, null, item, false)).result).toBe("deleted"); expect(await svc.upsertRfq(tenantId, null, req, null)).toBe("deleted"); expect(await prisma.company.count({ where: { tenantId, name: "Synced Ltd" } })).toBe(0);
    // Another request from the same client is new business.
    expect(await svc.upsertRfq(tenantId, null, { ...req, id: "R2", title: "New study" }, null)).toBe("created"); expect(await prisma.company.count({ where: { tenantId, name: "Synced Ltd" } })).toBe(1);
    // The same for a form that a connection sends again.
    const form = { submissionId: "F-77", company_name: "Form Co", email: "f@form.example" }, pull = () => hub.storeMany({ tenantId, kind: "CLIENT" }, null, [form], "pull");
    expect(await pull()).toMatchObject({ added: 1 }); const f = await prisma.onboardingSubmission.findFirstOrThrow({ where: { tenantId, formRef: "F-77" } }); await purge("client_onboarding", [f.id]);
    expect(await pull()).toMatchObject({ added: 0, duplicates: 1 }); expect(await prisma.onboardingSubmission.count({ where: { tenantId, formRef: "F-77" } })).toBe(0);
  });
});

describe("together with User & Access Management", () => {
  const person = async (name: string, role: string, a = sup, extra: object = {}) => { ok(await a.post("/org/users").send({ name, email: `${name.toLowerCase()}@one.example`, role, ...(role === "SUPER_ADMIN" ? {} : { workspaceId: teamId }), ...extra }), 201); return (await prisma.user.findFirstOrThrow({ where: { tenantId, name } })).id; };
  it("refuses everybody whose single actions leave out Delete, whatever the kind and the level", async () => {
    const id = await person("Vera", "ADMIN", sup, { manageScope: "ORG" }); const vera = await signIn(app, "vera@one.example", null); const c = await client("Guarded"), v = await client("Guarded Vendor", "VENDOR"), b = await bid(c.id, "Guarded");
    const grant = (over: object) => prisma.user.update({ where: { id }, data: { access: { ...Object.fromEntries(["clients", "vendors", "bids", "rfqs"].map((k) => [k, { level: "full", visibility: "visible" }])), permanent_delete: { level: "view", visibility: "visible" }, ...over } as object } });
    await grant({}); const free = await preview("client", [c.id], vera, "archive"); expect(free.allowed).toBe(1);
    const limited = { level: "full", visibility: "visible", actions: ["view", "create", "edit", "approve", "configure", "manage"] };
    await grant({ clients: { ...limited, actions: ["view", "create", "edit"] }, vendors: limited, bids: limited });
    for (const [kind, x] of [["client", c.id], ["vendor", v.id], ["bid", b.rfqId]] as const) {
      expect((await preview(kind, [x], vera, "archive")).allowed, kind).toBe(0);
      const r = await vera.post("/records/archive").send({ kind, ids: [x] }); expect(r.body.done ?? 0, kind).toBe(0);
    }
    expect((await vera.post(`/companies/${c.id}/archive`).send({ archived: true })).status).toBe(403);
    expect((await prisma.company.findUniqueOrThrow({ where: { id: c.id } })).archivedAt).toBeNull();
    // The same for the right to delete for good
    await archive("client", [c.id]); await grant({ clients: { ...limited, actions: ["view", "edit"] } });
    expect((await del("client", [c.id], { confirm: "Guarded", withBids: true }, vera)).status).toBe(403);
  });
  it("moves the people below one step up without giving them more, both when an administrator is archived and when they are deleted", async () => {
    const boss = await person("Bea", "ADMIN"), low = await person("Lou", "MEMBER");
    await prisma.user.update({ where: { id: low }, data: { managedById: boss } }); await prisma.user.update({ where: { id: boss }, data: { access: { clients: { level: "none", visibility: "hidden" } } } });
    const lou = await signIn(app, "lou@one.example", null); expect((await lou.get("/clients")).status).toBe(403);
    await archive("user", [boss]);
    expect(await prisma.recordArchive.findFirst({ where: { kind: "user", entityId: boss } })).toMatchObject({ reason: "Test data", archivedById: uid.sue });
    expect(await prisma.accessChange.count({ where: { userId: boss, kind: "STATUS" } })).toBe(1);
    expect((await prisma.user.findUniqueOrThrow({ where: { id: low } })).managedById).not.toBe(boss); expect((await lou.get("/clients")).status).toBe(403);
    // Somebody who hangs below an archived account all the same
    await prisma.user.update({ where: { id: low }, data: { managedById: boss, access: {} } }); const before = (await lou.get("/auth/me")).body.access;
    const p = await preview("user", [boss]); ok(await del("user", [boss], { confirm: p.phrase }));
    expect((await prisma.user.findUniqueOrThrow({ where: { id: low } })).managedById).toBeNull(); const after = (await lou.get("/auth/me")).body.access;
    for (const k of Object.keys(after)) if (after[k].level !== "none") expect(["view", "edit", "full"].indexOf(after[k].level), k).toBeLessThanOrEqual(["view", "edit", "full"].indexOf(before[k]?.level));
    expect((await lou.get("/clients")).status).toBe(403);
  });
  it("keeps deleted people out of the directory, the archive tab and every count", async () => {
    const id = await person("Gil", "MEMBER"); await archive("user", [id]);
    const tab = async () => ok<{ total: number; counts: { archived: number }; items: { id: string }[] }>(await sup.get("/org/users?view=archived")); expect((await tab()).items.map((x) => x.id)).toContain(id);
    const was = await tab(); const p = await preview("user", [id]); ok(await del("user", [id], { confirm: p.phrase }));
    const now = await tab(); expect(now.items.map((x) => x.id)).not.toContain(id); expect(now.counts.archived).toBe(was.counts.archived - 1);
    expect((await sup.get(`/org/users/${id}`)).status).toBe(404); expect((await sup.post("/org/access/apply").send({ userIds: [id], op: { kind: "status", status: "ACTIVE" } })).status).toBe(404);
  });
});
