import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import ExcelJS from "exceljs";
import { VendorsAdapter } from "../src/imports/vendors.adapter";
import { agent, importFile, makeApp, resetDb, setupConsole, signIn } from "./helpers";

type A = ReturnType<typeof agent>;
type Check = { mapping: Record<string, number>; missing: string[]; before: { by: string } | null; summary: Record<string, number>; newValues: { list: string; values: string[] }[]; canAddValues: boolean; results: { row: number; state: string; notes: string[]; bad: string[]; match?: { code: string; reason: string }; sameAsRow?: number }[] };
const prisma = new PrismaClient(); let app: INestApplication, sup: A, admin: A, member: A, other: A, tenantId = "", adminId = "", memberId = "", feats: string[] = [], owner: A;
const ok = <T = never>(r: { status: number; body: unknown }, status = 200) => { expect(r.status, JSON.stringify(r.body).slice(0, 600)).toBe(status); return r.body as T; };
const file = (rows: string[][], name = "list.csv") => ({ name, dataBase64: Buffer.from(rows.map((r) => r.map((c) => `"${c.replace(/"/g, '""')}"`).join(",")).join("\n")).toString("base64") });
const check = async (kind: string, body: object, a = sup) => ok<Check>(await a.post(`/imports/${kind}/check`).send(body));
const vendor = (name: string) => prisma.company.findFirstOrThrow({ where: { tenantId, name }, include: { contacts: true } });
const give = async (id: string, access: Record<string, string>) => ok(await sup.post("/org/users/access").send({ userIds: [id], access: Object.fromEntries(Object.entries(access).map(([k, level]) => [k, { level, visibility: level === "none" ? "hidden" : "visible" }])) }));
const download = async (a: A, method: "get" | "post", path: string, body?: object) => { const r = await (method === "get" ? a.get(path) : a.post(path).send(body)).buffer(true).parse((x, cb) => { const d: Buffer[] = []; x.on("data", (c: Buffer) => d.push(c)); x.on("end", () => cb(null, Buffer.concat(d))); }); expect(r.status).toBe(200); return r.body as Buffer; };

beforeAll(async () => {
  await resetDb(); const r = await makeApp(); app = r.app; owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const mk = async (slug: string) => { const c = (await owner.post("/console/clients").send({ name: slug, slug, planId: plan.id, admin: { name: "Rita Admin", email: `rita@${slug}.example` } })).body; return { id: c.client.id as string, a: await signIn(app, c.admin.username, null) }; };
  const one = await mk("one"); tenantId = one.id; sup = one.a; other = (await mk("two")).a;
  const add = async (name: string, role: string) => (await sup.post("/org/users").send({ name, email: `${name.toLowerCase()}@one.example`, role })).body as { username: string };
  admin = await signIn(app, (await add("Ada", "ADMIN")).username, null); member = await signIn(app, (await add("Mo", "MEMBER")).username, null);
  adminId = (await prisma.user.findUniqueOrThrow({ where: { email: "ada@one.example" } })).id; memberId = (await prisma.user.findUniqueOrThrow({ where: { email: "mo@one.example" } })).id;
}, 60_000);
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

const HEAD = ["Vendor", "Email", "Vendor type", "Country", "State", "City", "Address", "Payment terms", "Methodology"];
const V = [HEAD, ["Fieldstar", "a@fieldstar.example", "Fieldwork agency", "India", "Maharashtra", "Pune", "1 Hill Road", "net 30", "Eye tracking"], ["Panelix", "b@panelix.example", "panel provider", "Germany", "", "", "", "Net 21", "CATI"], ["Broken", "nope", "", "Atlantis", "", "", "", "", ""]];

describe("Vendors", () => {
  it("checks a file, names the wrong fields and lists values that are new to Master Data", async () => {
    const r = await check("vendors", file(V));
    expect(r.mapping).toMatchObject({ name: 0, email: 1, services: 2, country: 3, state: 4, city: 5, registeredAddress: 6, paymentTerms: 7, methodologies: 8 });
    expect(r.summary).toMatchObject({ rows: 3, added: 2, failed: 1 }); expect(r.results[2].bad.sort()).toEqual(["country", "email"]);
    expect(r.newValues.find((x) => x.list === "paymentTerms")?.values).toEqual(["Net 21"]); expect(r.newValues.find((x) => x.list === "methodologies")?.values).toContain("Eye tracking"); expect(r.canAddValues).toBe(true);
    expect(await prisma.company.count({ where: { tenantId } })).toBe(0);
  });
  it("takes corrections, writes known spellings, and adds new values to Master Data for every form", async () => {
    const run = await importFile(sup, "vendors", { ...file(V), addValues: true, edits: { 4: { email: "c@broken.example", country: "France", website: "broken.example" } } });
    expect(run).toMatchObject({ status: "DONE", rows: 3, added: 3, failed: 0, progress: 3, by: "Rita Admin" });
    expect(await vendor("Fieldstar")).toMatchObject({ sources: ["IMPORT"], type: "VENDOR", services: ["Fieldwork agency"], country: "IN", state: "Maharashtra", city: "Pune", paymentTerms: "Net 30", methodologies: ["Eye tracking"] });
    expect((await vendor("Panelix")).services).toEqual(["Panel provider"]); expect(await vendor("Broken")).toMatchObject({ country: "FR", website: "broken.example" });
    const lists = ok<{ lists: { key: string; items: { value: string }[] }[] }>(await member.get("/master")).lists; expect(lists.find((l) => l.key === "paymentTerms")?.items.map((x) => x.value)).toContain("Net 21"); expect(lists.find((l) => l.key === "methodologies")?.items.map((x) => x.value)).toContain("Eye tracking");
    expect(await prisma.auditLog.findFirst({ where: { tenantId, action: "vendors.imported" } })).toMatchObject({ entityId: run.id });
  });
  it("does not import the same file twice by accident, also when two people press at once", async () => {
    expect((await check("vendors", file(V))).before).toMatchObject({ by: "Rita Admin" }); expect((await sup.post("/imports/vendors/run").send(file(V))).status).toBe(409);
    const f = file([HEAD.slice(0, 2), ["Twice", "t@twice.example"]]); const both = await Promise.all([1, 2, 3].map(() => sup.post("/imports/vendors/run").send(f))); expect(both.map((x) => x.status).sort()).toEqual([202, 409, 409]);
    await vi.waitFor(async () => expect(await prisma.importRun.count({ where: { tenantId, status: "RUNNING" } })).toBe(0)); expect(await prisma.company.count({ where: { tenantId, name: "Twice" } })).toBe(1);
  });
  it("replaces a value only when somebody chose that, and says which", async () => {
    const f = file([["Vendor", "Email", "City", "Phone", "Website"], ["Fieldstar", "a@fieldstar.example", "Mumbai", "1", "fieldstar.example"]]);
    expect((await check("vendors", f)).results[0]).toMatchObject({ state: "same", match: { reason: "Same email" } });
    const fill = (await check("vendors", { ...f, existing: "fill" })).results[0]; expect(fill).toMatchObject({ state: "fill", notes: ["Completes 1 empty field"] });
    const up = (await check("vendors", { ...f, existing: "update" })).results[0]; expect(up.notes).toEqual(["Completes 1 empty field", "City: Pune → Mumbai"]);
    await importFile(sup, "vendors", { ...f, existing: "fill" }); expect(await vendor("Fieldstar")).toMatchObject({ city: "Pune", website: "fieldstar.example" });
    await importFile(sup, "vendors", { ...f, existing: "update", again: true }); expect(await vendor("Fieldstar")).toMatchObject({ city: "Mumbai", state: "Maharashtra" });
  });
  it("lets people choose the rules that find duplicates, and asks about a client", async () => {
    const f = file([["Vendor", "Email"], ["Fieldstar Ltd", "new@else.example"]]); expect((await check("vendors", f)).results[0].match?.reason).toBe("Same name"); expect((await check("vendors", { ...f, rules: ["email", "code"] })).summary.added).toBe(1); expect((await sup.post("/imports/vendors/check").send({ ...f, rules: [] })).status).toBe(400);
    ok(await sup.post("/companies").send({ type: "CLIENT", name: "Both Sides", website: "both.example" }), 201); const g = file([["Vendor", "Email"], ["Both Sides", "x@both.example"]]);
    expect((await check("vendors", g)).results[0].state).toBe("check"); await importFile(sup, "vendors", { ...g, decisions: { 2: "fill" } }); const c = await vendor("Both Sides"); expect(c).toMatchObject({ type: "BOTH" }); expect(c.contacts).toHaveLength(1);
  });
  it("leaves nothing behind when it fails half way", async () => {
    const before = await prisma.company.count({ where: { tenantId } }), a = app.get(VendorsAdapter), real = a.plan.bind(a);
    const spy = vi.spyOn(a, "plan").mockImplementationOnce(async (i) => { const p = await real(i); return { ...p, save: async (tx, step) => { await p.save(tx, step); throw new Error("connection lost"); } }; });
    const run = await importFile(sup, "vendors", file([["Vendor", "Email"], ["Half", "h@half.example"], ["Way", "w@way.example"]])); spy.mockRestore();
    expect(run).toMatchObject({ status: "FAILED", added: 0, failed: 2 }); expect(run.error).toContain("Nothing was saved"); expect(run.error).not.toContain("connection lost"); expect(await prisma.company.count({ where: { tenantId } })).toBe(before);
    // A run that lost its server is closed as well
    const lost = await prisma.importRun.create({ data: { tenantId, kind: "vendors", fileName: "x.csv", status: "RUNNING", rows: 5, createdById: adminId } }); await prisma.$executeRaw`UPDATE "ImportRun" SET "updatedAt" = now() - interval '10 minutes' WHERE id = ${lost.id}`;
    expect(ok<{ status: string }>(await sup.get(`/imports/runs/${lost.id}`)).status).toBe("FAILED");
  });
  it("gives back a report that can be corrected and uploaded again", async () => {
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load((await download(sup, "post", "/imports/vendors/report?format=xlsx", file([HEAD, ["=cmd()", "bad mail", "", "India", "", "", "", "", ""], ["Good One", "g@good.example", "", "", "", "", "", "", ""]]))) as unknown as ArrayBuffer);
    const ws = wb.worksheets[0]; expect(ws.rowCount).toBe(2); expect((ws.getRow(1).values as string[]).slice(-3)).toEqual(["SampBidX row", "SampBidX result", "SampBidX explanation"]); expect(ws.getCell("A2").value).toBe("'=cmd()"); expect((ws.getCell("B2").fill as { fgColor: { argb: string } }).fgColor.argb).toBe("FFFECACA");
    ws.getCell("B2").value = "fixed@cmd.example"; ws.getCell("A2").value = "Cmd Research"; const again = { name: "fixed.xlsx", dataBase64: Buffer.from(await wb.xlsx.writeBuffer()).toString("base64") };
    const r = await check("vendors", again); expect(Object.keys(r.mapping)).toHaveLength(9); expect(r.summary).toMatchObject({ added: 1, failed: 0 });
  });
});

describe("Bids", () => {
  const f = file([["Title", "Client", "Countries", "Sample", "Methodology", "LOI", "IR", "Languages", "Deadline"], ["Coffee habits", "Both Sides", "India; Germany", "1,200", "CATI", "15 min", "60%", "Hindi, German", "2027-03-01"], ["Tea habits", "Unknown Client Co", "", "", "", "", "140", "", "2027-03-01"], ["Tea habits deep dive", "Unknown Client Co", "FR", "", "", "", "", "", ""]]);
  it("brings in the study details and keeps the label of the source", async () => {
    const r = await check("bids", f); expect(r.results.map((x) => x.state), JSON.stringify(r.results[0].notes)).toEqual(["new", "error", "new"]); expect(r.results[1].bad).toEqual(["ir"]); expect(r.results[2].notes[0]).toContain("not in your list");
    expect(await importFile(sup, "bids", f)).toMatchObject({ added: 2, failed: 1 });
    const b = await prisma.rfq.findFirstOrThrow({ where: { tenantId, title: "Coffee habits" } }); expect(b).toMatchObject({ source: "UPLOAD", countries: ["IN", "DE"], spec: { sampleSize: 1200, loi: 15, ir: 60, languages: "Hindi, German" } }); expect(b.ref).toMatch(/^BID-/); expect(b.clientId).toBeTruthy();
  });
  it("uses the same duplicate rule as every other way in", async () => {
    const same = { title: "Coffee habits", clientId: (await vendor("Both Sides")).id, countries: ["IN", "DE"] }; expect((await sup.post("/rfqs").send(same)).status).toBe(400);
    const g = file([["Title", "Client", "Countries"], ["Coffee habits", "Both Sides", "India, Germany"], ["Coffee habits", "Both Sides", "India, Germany"]]); const r = await check("bids", g); expect(r.results.map((x) => x.state)).toEqual(["check", "check"]); expect(r.results[0].match?.code).toMatch(/^BID-/); expect(r.results[1].sameAsRow).toBe(2);
    expect(await importFile(sup, "bids", { ...g, decisions: { 2: "new" } })).toMatchObject({ added: 1, skipped: 1 }); expect(await prisma.rfq.count({ where: { tenantId, title: "Coffee habits", duplicateOf: { not: null } } })).toBe(1);
  });
  it("adds 1,000 bids in one go", async () => {
    const t = Date.now(); expect(await importFile(other, "bids", file([["Title", "Client"], ...Array.from({ length: 1000 }, (_, i) => [`Tracker n${i} wave${i * 7} zone${i * 13}`, `Client ${i}`])], "big.csv"))).toMatchObject({ added: 1000, failed: 0 }); expect(Date.now() - t).toBeLessThan(40_000);
  }, 60_000);
});

describe("Master Data", () => {
  it("adds entries to one list, keeps other spellings, and asks before a removed one comes back", async () => {
    const ind = ok<{ lists: { key: string; items: { id: string; value: string }[] }[] }>(await sup.get("/master")).lists.find((l) => l.key === "industries")!.items; const gone = ind.find((x) => x.value === "Gaming")!; ok(await sup.patch(`/master/${gone.id}`).send({ active: false }));
    const f = { ...file([["Industry", "Note"], ["Space Tourism", "New"], ["space  tourism", ""], ["Food & Beverages", ""], ["Gaming", ""], ["", "x"]]), list: "industries" };
    expect((await check("master-data", f)).results.map((x) => x.state)).toEqual(["new", "same", "same", "check", "error"]); expect((await sup.post("/imports/master-data/check").send(file([["Name"], ["x"]]))).status).toBe(400);
    expect(await importFile(sup, "master-data", { ...f, decisions: { 5: "fill" } })).toMatchObject({ added: 1, updated: 1, failed: 1 }); expect(await prisma.masterItem.count({ where: { tenantId, list: "industries", active: true, value: { in: ["Space Tourism", "Gaming"] } } })).toBe(2);
    expect(await importFile(sup, "master-data", { ...file([["City", "State", "Country"], ["Pune", "Maharashtra", "India"], ["Newtown Example", "Maharashtra", "India"]]), list: "cities" })).toMatchObject({ added: 1, skipped: 1 });
    expect(ok<{ items: { value: string }[] }>(await sup.get("/master/cities/items?q=newtown%20example")).items[0].value).toBe("Newtown Example");
  }, 60_000);
  it("shows where an entry is in use", async () => {
    const x = await prisma.masterItem.findFirstOrThrow({ where: { tenantId, list: "methodologies", value: "Eye tracking" } }); expect(ok(await sup.get(`/master/usage/${x.id}`))).toMatchObject({ companies: 1, bids: 0, known: true });
    expect((await other.get(`/master/usage/${x.id}`)).status).toBe(404);
  });
});

describe("Who may import", () => {
  const f = file([["Company", "Email"], ["Rights Co", "r@rights.example"]]);
  it("has one right for each kind, given and taken by a Super Admin", async () => {
    for (const k of ["clients", "vendors", "bids", "master-data"]) { ok(await admin.get(`/imports/${k}/template?format=csv&list=industries`)); expect((await member.post(`/imports/${k}/check`).send({ ...f, list: "industries" })).status, k).toBe(403); }
    await give(adminId, { client_import: "none" }); expect((await admin.post("/imports/clients/check").send(f)).status).toBe(403); expect((await admin.post("/imports/vendors/check").send(f)).status).toBe(200);
    await give(memberId, { client_import: "edit" }); expect((await member.post("/imports/clients/run").send(f)).status).toBe(403); // still may not change clients
    await give(memberId, { clients: "edit" }); expect(await importFile(member, "clients", f)).toMatchObject({ added: 1 }); expect(ok<{ key: string; allowed: boolean }[]>(await member.get("/imports/kinds")).filter((x) => x.allowed).map((x) => x.key)).toEqual(["clients"]);
  });
  it("shows people their own files, and never those of another organisation", async () => {
    const mine = ok<{ total: number; items: { id: string }[] }>(await member.get("/imports")); expect(mine.total).toBe(1); expect(ok<{ total: number }>(await sup.get("/imports?kind=bids")).total).toBe(2); expect(ok<{ total: number }>(await admin.get("/imports?kind=bids")).total).toBe(0);
    expect((await other.get(`/imports/runs/${mine.items[0].id}`)).status).toBe(404); expect((await other.get(`/imports/runs/${mine.items[0].id}/report`)).status).toBe(404);
  });
  it("lets the right for Master Data decide who adds and who changes entries", async () => {
    const x = ok<{ id: string }>(await member.post("/master/industries").send({ value: "Member Made" }), 201); expect((await member.patch(`/master/${x.id}`).send({ active: false })).status).toBe(403);
    await give(memberId, { master_data: "view" }); expect((await member.post("/master/industries").send({ value: "Not Allowed" })).status).toBe(403); ok(await member.get("/master")); expect((await check("clients", file([["Company", "Industry"], ["Q1", "Brand New"]]), member)).canAddValues).toBe(false);
    expect((await member.post("/imports/clients/run").send({ ...file([["Company", "Industry"], ["Q1", "Brand New"]]), addValues: true })).status).toBe(403);
    await give(adminId, { master_data: "edit" }); expect((await admin.patch(`/master/${x.id}`).send({ value: "Changed" })).status).toBe(403); ok(await sup.patch(`/master/${x.id}`).send({ value: "Changed" }));
  });
});
