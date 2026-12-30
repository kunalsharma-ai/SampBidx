import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { FREE_PLAN_FEATURES, type BidRecipients } from "@sampbidx/core";
import { agent, importFile, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** Several contacts per client, their history, and who the e-mails of a bid go to. */
type A = ReturnType<typeof agent>;
interface Person { id: string; name: string; email: string | null; category: string; status: string; isPrimary: boolean; defaultCc: boolean; bids: number; emails: number }
interface Directory { contacts: Person[]; rights: Record<string, boolean> }
interface History { bids: { id: string; line: string }[]; emails: { subject: string; line: string }[]; changes: { action: string; by: string | null; changes: { field: string; from: unknown; to: unknown }[] }[] }
const prisma = new PrismaClient();
let app: INestApplication; let sup: A; let member: A; let reader: A; let other: A; let tenantId = ""; let supId = ""; let clientId = ""; let bidId = "";
const ok = <T = Record<string, never>>(r: { status: number; body: unknown }, status = 200) => { expect(r.status, JSON.stringify(r.body)).toBe(status); return r.body as T; };
const at = (x = "") => `/companies/${clientId}/contacts${x}`;
const dir = async (a: A = sup) => ok<Directory>(await a.get(at()));
const who = async (name: string) => (await dir()).contacts.find((c) => c.name === name) as Person;
const to = (email: string, x: object = {}) => ({ email, ...x });
const recipients = async (a: A = sup, id = bidId) => ok<BidRecipients>(await a.get(`/bids/${id}/recipients`));
const newBid = (x: object = {}) => ({ title: `Study ${Math.random()}`, clientId, category: "quantitative", currency: "USD", specs: [], ...x });

beforeAll(async () => {
  await resetDb();
  const r = await makeApp(); app = r.app;
  const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "People", slug: "people", planId: plan.id, admin: { name: "Rita Admin", email: "rita@p.example" } })).body;
  const d = (await owner.post("/console/clients").send({ name: "Others", slug: "others", planId: plan.id, admin: { name: "Olaf Other", email: "olaf@o.example" } })).body;
  tenantId = c.client.id; sup = await signIn(app, c.admin.username, null); other = await signIn(app, d.admin.username, null);
  supId = (await prisma.user.findFirstOrThrow({ where: { tenantId, name: "Rita Admin" } })).id;
  const t = (await sup.post("/org/teams").send({ name: "Ops" })).body;
  const add = async (name: string, email: string) => (await sup.post("/org/users").send({ name, email, workspaceId: t.id, role: "MEMBER" })).body as { id: string; username: string };
  member = await signIn(app, (await add("Eddie Exec", "eddie@p.example")).username, null);
  const only = await add("Rosa Reader", "rosa@p.example"); reader = await signIn(app, only.username, null);
  ok(await sup.post("/org/users/access").send({ userIds: [only.id], access: { client_contacts: { level: "view", visibility: "visible" } } }));
  clientId = ok<{ id: string }>(await sup.post("/companies").send({ type: "CLIENT", name: "Orbit Foods", contacts: [{ name: "Ana Lead", email: "ana@orbit.example" }, { name: "Carl Copy", email: "carl@orbit.example", defaultCc: true }] }), 201).id;
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("the contact directory", () => {
  it("gives a new client one default primary contact and keeps the marks of older forms", async () => {
    expect((await dir()).contacts).toMatchObject([{ name: "Ana Lead", category: "PRIMARY", isPrimary: true }, { name: "Carl Copy", category: "CC", isPrimary: false, defaultCc: true }]);
    expect((await sup.post("/companies").send({ type: "CLIENT", name: "Twin Mails", contacts: [{ name: "A", email: "x@t.example" }, { name: "B", email: "X@t.example" }] })).status).toBe(400);
  });
  it("adds a person with every detail", async () => {
    const full = { name: "Nina New", designation: "Buyer", department: "Procurement", email: "Nina@Orbit.example", altEmail: "nina.home@orbit.example", phone: "+49 301234567", altPhone: "+49 301234568", whatsapp: "+49 1701234567", location: "Berlin", notes: "Prefers mornings", category: "REPRESENTATIVE" };
    expect(ok(await member.post(at()).send(full), 201)).toMatchObject({ ...full, email: "nina@orbit.example", isPrimary: false, status: "ACTIVE" });
  });
  it("refuses an address the client already has, and names the person", async () => {
    for (const mail of ["ANA@orbit.example", "nina.home@orbit.example"]) { const r = await sup.post(at()).send({ name: "Copy", email: mail }); expect(r.status).toBe(400); expect(r.body.message).toContain("already a contact"); expect(r.body.existing.name).toMatch(/Ana|Nina/); }
    expect((await sup.patch(at(`/${(await who("Nina New")).id}`)).send({ email: "ana@orbit.example" })).status).toBe(400);
    const same = await Promise.all([1, 2, 3].map(() => sup.post(at()).send({ name: "Race", email: "race@orbit.example" })));
    expect(same.map((r) => r.status).sort()).toEqual([201, 400, 400]); ok(await sup.delete(at(`/${(await who("Race")).id}`)));
  });
  it("lets each role do what it may", async () => {
    expect((await dir(sup)).rights).toEqual({ create: true, edit: true, manage: true, delete: true });
    expect((await dir(member)).rights).toEqual({ create: true, edit: false, manage: false, delete: false });
    expect((await dir(reader)).rights).toEqual({ create: false, edit: false, manage: false, delete: false });
    const ana = await who("Ana Lead"), nina = await who("Nina New");
    expect((await member.post(at()).send({ name: "Pia", email: "pia@orbit.example", category: "CC" })).status).toBe(403);
    expect((await member.patch(at(`/${ana.id}`)).send({ name: "X" })).status).toBe(403); expect((await member.post(at(`/${nina.id}/primary`)).send({})).status).toBe(403);
    expect((await member.post(at(`/${nina.id}/status`)).send({ active: false })).status).toBe(403); expect((await member.delete(at(`/${nina.id}`))).status).toBe(403);
    expect((await reader.post(at()).send({ name: "Pia", email: "pia@orbit.example" })).status).toBe(403); expect((await reader.post(`/bid-form/clients/${clientId}/contacts`).send({ name: "Pia", email: "pia@orbit.example" })).status).toBe(403);
  });
  it("keeps organisations apart", async () => {
    const ana = await who("Ana Lead");
    for (const r of [await other.get(at()), await other.post(at()).send({ name: "Spy", email: "spy@o.example" }), await other.get(at(`/${ana.id}/history`)), await other.patch(at(`/${ana.id}`)).send({ name: "Spy" }), await other.post(at(`/${ana.id}/status`)).send({ active: false }), await other.delete(at(`/${ana.id}`))]) expect(r.status).toBe(404);
  });
});

describe("the recipients of a bid", () => {
  it("suggests the default primary contact and the CC contacts", async () => {
    bidId = ok<{ id: string }>(await sup.post("/bids").send(newBid()), 201).id;
    expect(await recipients()).toMatchObject({ saved: false, editable: true, to: [{ email: "ana@orbit.example", source: "DIRECTORY" }], cc: [{ email: "carl@orbit.example" }], bcc: [], warnings: [] });
  });
  it("saves the lists of a new bid without changing the directory", async () => {
    const before = await dir();
    const made = ok<{ id: string; rfqId: string }>(await member.post("/bids").send(newBid({ recipients: { to: [to("nina@orbit.example"), to("guest@agency.example", { name: "Gus Guest", designation: "Advisor", phone: "+49 1" })], cc: [to("ana@orbit.example")], bcc: [to("archive@agency.example")] } })), 201);
    const r = await recipients(member, made.id);
    expect(r).toMatchObject({ saved: true, to: [{ email: "nina@orbit.example", name: "Nina New", source: "DIRECTORY" }, { email: "guest@agency.example", name: "Gus Guest", source: "BID_ONLY", contactId: null }], cc: [{ email: "ana@orbit.example" }], bcc: [{ email: "archive@agency.example", source: "TYPED" }], hiddenBcc: 0 });
    expect((await dir()).contacts.map((c) => c.name)).toEqual(before.contacts.map((c) => c.name));
    expect(await prisma.rfq.findUnique({ where: { id: made.rfqId } })).toMatchObject({ contactEmail: "nina@orbit.example", contactName: "Nina New" });
    // Somebody who can read the bid but does not work on it learns only that there is a blind copy.
    const seen = await reader.get(`/bids/${made.id}/recipients`); if (seen.status === 200) expect(seen.body).toMatchObject({ bcc: [], hiddenBcc: 1, editable: false });
  });
  it("changes, reorders and removes recipients, and keeps the contact person of the bid in step", async () => {
    ok(await sup.put(`/bids/${bidId}/recipients`).send({ to: [to("carl@orbit.example"), to("ana@orbit.example")], cc: [], bcc: [] }));
    expect(await recipients()).toMatchObject({ saved: true, to: [{ email: "carl@orbit.example" }, { email: "ana@orbit.example" }], cc: [] });
    const { rfqId } = await prisma.bid.findUniqueOrThrow({ where: { id: bidId } });
    expect((await prisma.rfq.findUniqueOrThrow({ where: { id: rfqId as string } })).contactEmail).toBe("carl@orbit.example");
    ok(await sup.patch(`/rfqs/${rfqId}`).send({ contactName: "Nina New", contactEmail: "nina@orbit.example" }));
    expect((await recipients()).to.map((x) => x.email)).toEqual(["nina@orbit.example", "ana@orbit.example"]);
  });
  it("refuses an address twice, a wrong address and too many", async () => {
    const put = (x: object) => sup.put(`/bids/${bidId}/recipients`).send({ to: [], cc: [], bcc: [], ...x });
    expect((await put({ to: [to("ana@orbit.example")], cc: [to("ANA@orbit.example")] })).status).toBe(400); expect((await put({ to: [to("nobody")] })).status).toBe(400);
    expect((await put({ to: Array.from({ length: 21 }, (_, n) => to(`p${n}@x.example`)) })).status).toBe(400);
    expect((await other.get(`/bids/${bidId}/recipients`)).status).toBe(404); expect([403, 404]).toContain((await other.put(`/bids/${bidId}/recipients`).send({ to: [] })).status);
  });
  it("needs the right to add contacts for an address outside the directory", async () => {
    const r = await reader.post("/bids").send(newBid({ recipients: { to: [to("ana@orbit.example")], cc: [to("someone@else.example")] } })); expect(r.status).toBe(403); expect(r.body.message).toContain("someone@else.example");
    ok(await reader.post("/bids").send(newBid({ recipients: { to: [to("ana@orbit.example")] } })), 201);
  });
});

describe("changing people", () => {
  it("makes somebody else primary for future e-mails only", async () => {
    await prisma.emailLog.create({ data: { tenantId, sentById: supId, bidId, to: ["ana@orbit.example"], cc: ["carl@orbit.example"], bcc: ["nina@orbit.example"], subject: "Our offer", status: "SENT", sentAt: new Date(), kind: "BID" } as never });
    const saved = (await recipients()).to.map((x) => x.email);
    ok(await sup.post(at(`/${(await who("Nina New")).id}/primary`)).send({}));
    expect((await dir()).contacts.filter((c) => c.isPrimary).map((c) => c.name)).toEqual(["Nina New"]); expect(await who("Ana Lead")).toMatchObject({ category: "PRIMARY", isPrimary: false });
    expect((await recipients()).to.map((x) => x.email)).toEqual(saved); expect((await prisma.emailLog.findFirstOrThrow({ where: { bidId } })).to).toEqual(["ana@orbit.example"]);
    const fresh = ok<{ id: string }>(await sup.post("/bids").send(newBid()), 201).id; expect((await recipients(sup, fresh)).to.map((x) => x.email)).toEqual(["nina@orbit.example"]);
  });
  it("shows bids, e-mails and changes of one person", async () => {
    const h = ok<History>(await sup.get(at(`/${(await who("Ana Lead")).id}/history`)));
    expect(h.emails).toMatchObject([{ subject: "Our offer", line: "TO" }]); expect(h.bids.map((b) => b.id)).toContain(bidId); expect(h.changes[0]).toMatchObject({ action: "PRIMARY", by: "Rita Admin", changes: [{ field: "isPrimary", from: true, to: false }] });
    const nina = (await who("Nina New")).id; expect(ok<History>(await sup.get(at(`/${nina}/history`))).emails).toMatchObject([{ line: "BCC" }]);
    expect(ok<History>(await member.get(at(`/${nina}/history`))).emails).toEqual([]);
  });
  it("deactivates without losing history, warns before use, and reactivates", async () => {
    const nina = await who("Nina New"), ana = await who("Ana Lead");
    const ask = await sup.post(at(`/${nina.id}/status`)).send({ active: false }); expect(ask.status).toBe(400); expect(ask.body.choosePrimary).toBe(true);
    ok(await sup.post(at(`/${nina.id}/status`)).send({ active: false, reason: "Left the company", newPrimaryId: ana.id }));
    expect(await who("Nina New")).toMatchObject({ status: "INACTIVE", isPrimary: false, emails: 1 }); expect((await who("Ana Lead")).isPrimary).toBe(true);
    expect((await recipients()).warnings).toMatchObject([{ email: "nina@orbit.example", code: "INACTIVE" }]);
    expect((await sup.post(at(`/${nina.id}/primary`)).send({})).status).toBe(400); expect((await sup.delete(at(`/${nina.id}`))).status).toBe(409);
    expect((await sup.post(at()).send({ name: "Nina again", email: "nina@orbit.example" })).body.existing).toMatchObject({ id: nina.id, status: "INACTIVE" });
    ok(await sup.post(at(`/${nina.id}/status`)).send({ active: true })); expect(await who("Nina New")).toMatchObject({ status: "ACTIVE", isPrimary: false, category: "PRIMARY" });
    expect(ok<History>(await sup.get(at(`/${nina.id}/history`))).changes.map((c) => c.action).slice(0, 2)).toEqual(["REACTIVATED", "DEACTIVATED"]);
  });
  it("keeps people with history when the client form takes them off", async () => {
    const list = (await dir()).contacts, kept = list.filter((c) => c.name !== "Carl Copy").map(({ id, name, email, isPrimary }) => ({ id, name, email, isPrimary }));
    ok(await sup.patch(`/companies/${clientId}`).send({ contacts: kept })); expect((await who("Carl Copy")).status).toBe("INACTIVE");
    expect((await who("Nina New")).category).toBe("PRIMARY");
    expect((await reader.patch(`/companies/${clientId}`).send({ contacts: [] })).status).toBe(403);
  });
  it("starts the recipients again when the bid gets another client", async () => {
    const next = ok<{ id: string }>(await sup.post("/companies").send({ type: "CLIENT", name: "Second Client", contacts: [{ name: "Sam", email: "sam@second.example" }] }), 201).id;
    const { rfqId } = await prisma.bid.findUniqueOrThrow({ where: { id: bidId } }); ok(await sup.patch(`/rfqs/${rfqId}`).send({ clientId: next, contactEmail: null, contactName: null }));
    expect(await recipients()).toMatchObject({ saved: false, to: [{ email: "sam@second.example" }], cc: [] });
  });
});

describe("client files", () => {
  it("reads the kind of contact and the other details", async () => {
    const h = ["Company name", "Contact person", "Contact email", "Contact type", "Alternative email", "WhatsApp"], rows = [["Import Co", "Cy Copy", "cy@import.example", "CC", "", ""], ["Import Co", "Pam Main", "pam@import.example", "Primary", "pam2@import.example", "+44 7700900000"], ["Import Co", "Pam Main", "pam2@import.example", "Primary", "", ""]];
    const dataBase64 = Buffer.from([h, ...rows].map((r) => r.join(",")).join("\n")).toString("base64");
    const run = await importFile(sup, "clients", { name: "c.csv", dataBase64 }); expect(run.error).toBeNull();
    const c = await prisma.company.findFirstOrThrow({ where: { tenantId, name: "Import Co" }, include: { contacts: { orderBy: { name: "asc" } } } });
    expect(c.contacts).toMatchObject([{ name: "Cy Copy", category: "CC", isPrimary: false, defaultCc: true }, { name: "Pam Main", category: "PRIMARY", isPrimary: true, altEmail: "pam2@import.example", whatsapp: "+44 7700900000" }]);
  });
});

describe("a plan that does not name Client Contacts, such as the Free plan", () => {
  const contacts = { type: "CLIENT", name: "Free Foods", contacts: [{ name: "Fay First", email: "fay@free.example" }] };
  it("takes a typed address on a new bid, and the Console can take the right away", async () => {
    const t = await prisma.tenant.findUniqueOrThrow({ where: { slug: "others" }, include: { plan: true } });
    const small = await prisma.plan.create({ data: { name: "Small", price: 0, features: FREE_PLAN_FEATURES, limits: { users: 5, storageGb: 1 } } });
    await prisma.tenant.update({ where: { id: t.id }, data: { planId: small.id } });
    const made = (await other.post("/org/users").send({ name: "Adam Admin", email: "adam@o.example", role: "ADMIN", manageScope: "ORG" })).body as { username: string }; const admin = await signIn(app, made.username, null);
    const id = ok<{ id: string }>(await other.post("/companies").send(contacts), 201).id;
    const bid = () => admin.post("/bids").send(newBid({ clientId: id, confirmDuplicate: true, recipients: { to: [to("name.surname+bid@else.example")], cc: [to("fay@free.example")] } }));
    const b = ok<{ id: string }>(await bid(), 201);
    expect(await recipients(admin, b.id)).toMatchObject({ saved: true, to: [{ email: "name.surname+bid@else.example", source: "TYPED" }], cc: [{ email: "fay@free.example", source: "DIRECTORY" }] });
    // The directory is not changed by an address for one bid.
    expect(ok<Directory>(await admin.get(`/companies/${id}/contacts`)).contacts.map((c) => c.name)).toEqual(["Fay First"]);
    await prisma.tenant.update({ where: { id: t.id }, data: { removedFeatures: ["client_contacts"] } });
    const no = await bid(); expect(no.status).toBe(403); expect(no.body.message).toContain("name.surname+bid@else.example is not a saved contact of this client");
    await prisma.tenant.update({ where: { id: t.id }, data: { planId: t.planId, removedFeatures: [] } });
  });
});
