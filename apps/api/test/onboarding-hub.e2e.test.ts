import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { createHash, createHmac } from "crypto";
import { createServer, type Server } from "http";
import type { AddressInfo } from "net";
import request from "supertest";
import ExcelJS from "exceljs";
import { agent, makeApp, resetDb, setupConsole, signIn } from "./helpers";
import { HubService } from "../src/onboarding/hub.service";
import { checkFile } from "../src/onboarding/filecheck";
import { isInternalAddress } from "../src/onboarding/safe-fetch";

type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication, hub: HubService;
let owner: A, sup: A, other: A, mgr: A, viewer: A, exec: A, exec2: A;
let tenantId = "", otherId = "", ids: Record<string, string> = {}, ws: Record<string, string> = {};
let conn: { id: string; secret: string; url: string }, vconn: { id: string; secret: string };

const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF");
const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const file = (field: string, name: string, data: Buffer, extra: object = {}) => ({ field, name, type: "application/octet-stream", size: data.length, sha256: createHash("sha256").update(data).digest("hex"), data: data.toString("base64"), ...extra });
const sub = (ref: string, over: Record<string, unknown> = {}) => ({
  ref, submittedAt: "2026-12-20T10:00:00Z", company: { name: `Company ${ref}`, website: `https://www.${ref.toLowerCase()}.example/home` }, address: { line1: "1 High St", city: "Leeds", country: "United Kingdom" },
  tax: { gst: "27ABCDE1234F1Z5" }, contacts: { primary: { name: "Ann Lee", email: `ann@${ref.toLowerCase()}.example`, phone: "+44 1" } }, commercial: { currency: "GBP" }, sign: { name: "Ann Lee" },
  extra: { howDidYouHear: "Event", servicesRequired: ["CATI", "Online"] }, agreements: { terms: true }, files: [], ...over,
});
const sign = (secret: string, body: string, t = Math.floor(Date.now() / 1000)) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;
const deliver = (c: { id: string; secret: string }, payload: unknown, o: { t?: number; secret?: string } = {}) => {
  const body = typeof payload === "string" ? payload : JSON.stringify(payload);
  return request(app.getHttpServer()).post(`/api/v1/hooks/onboarding/${c.id}`).set("content-type", "application/json").set("X-FR-Onboarding-Signature", sign(o.secret ?? c.secret, body, o.t)).send(body);
};
const byRef = (formRef: string) => prisma.onboardingSubmission.findFirstOrThrow({ where: { tenantId, formRef } });
const grants = async (id: string, set: Record<string, string>) => {
  const w = (await sup.get("/workspace/workspaces")).body.find((x: { id: string }) => x.id === id);
  const g = { ...(w?.grants ?? {}), ...Object.fromEntries(Object.entries(set).map(([k, level]) => [k, { level, visibility: "visible" }])) };
  await prisma.workspace.update({ where: { id }, data: { grants: g } });
};

beforeAll(async () => {
  await resetDb();
  const r = await makeApp();
  app = r.app; hub = app.get(HubService);
  owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const all = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const feats = all.filter((k: string) => !k.includes("onboarding"));
  const plan = (await owner.post("/console/plans").send({ name: "Base", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { managerWorkspaces: 3, executiveWorkspaces: 4, users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Org One", slug: "org-one", planId: plan.id, admin: { name: "Sue Admin", email: "sue@o1.example" } })).body;
  const c2 = (await owner.post("/console/clients").send({ name: "Org Two", slug: "org-two", planId: plan.id, admin: { name: "Ola Admin", email: "ola@o2.example" } })).body;
  tenantId = c.client.id; otherId = c2.client.id;
  sup = await signIn(app, c.credentials.username, c.credentials.temporaryPassword);
  other = await signIn(app, c2.credentials.username, c2.credentials.temporaryPassword);
  const mk = async (type: string, name: string, parentId?: string) => (await sup.post("/workspace/workspaces").send({ type, name, parentId })).body.id as string;
  ws.mgr = await mk("MANAGER", "Desk M"); ws.view = await mk("MANAGER", "Desk V"); ws.exec = await mk("EXECUTIVE", "Desk E", ws.mgr); ws.exec2 = await mk("EXECUTIVE", "Desk E2");
  const user = async (name: string, email: string, workspaceId: string) => { const u = (await sup.post("/workspace/users").send({ name, email, workspaceId })).body; const s = await signIn(app, u.username, u.temporaryPassword); ids[name.split(" ")[0]] = (await prisma.user.findUniqueOrThrow({ where: { email } })).id; return s; };
  mgr = await user("Max Manager", "max@o1.example", ws.mgr); viewer = await user("Vic Viewer", "vic@o1.example", ws.view); exec = await user("Ena Exec", "ena@o1.example", ws.exec); exec2 = await user("Eli Exec", "eli@o1.example", ws.exec2);
});
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe("Who gets the Hub", () => {
  it("is off until the Console approves a side, and each side is separate", async () => {
    expect((await sup.get("/onboarding/clients/submissions")).status).toBe(403);
    expect((await sup.get("/onboarding/access")).body.clients).toMatchObject({ state: "locked", reason: "New Client Onboarding is not approved for your organisation." });
    expect((await owner.put(`/console/permissions/${tenantId}`).send({ feature: "client_onboarding", allowed: true })).status).toBe(200);
    expect((await sup.get("/onboarding/clients/submissions")).status).toBe(200);
    expect((await sup.get("/onboarding/vendors/submissions")).status).toBe(403);
    const a = (await sup.get("/onboarding/access")).body;
    expect(a.clients).toMatchObject({ state: "active", canManage: true, canAdd: true });
    expect(a.vendors.state).toBe("locked");
  });
  it("the Console cannot open the pages, and unknown sides do not exist", async () => {
    for (const p of ["access", "clients/submissions", "clients/connections", "clients/logs", "clients/documents"]) expect((await owner.get(`/onboarding/${p}`)).status).toBe(403);
    expect((await sup.get("/onboarding/partners/submissions")).status).toBe(404);
  });
  it("Super hands a side to a Bid Manager but not to a Bid Executive", async () => {
    await grants(ws.mgr, { client_onboarding: "edit" }); await grants(ws.view, { client_onboarding: "view" });
    expect((await mgr.get("/onboarding/clients/submissions")).status).toBe(200);
    expect((await exec.get("/onboarding/clients/submissions")).status).toBe(403);
    expect((await exec.get("/onboarding/access")).body.clients.reason).toContain("has not been handed to your workspace");
    expect((await mgr.get("/onboarding/clients/connections")).status).toBe(403);
    expect((await mgr.get("/onboarding/access")).body.clients).toMatchObject({ canManage: false, canAdd: false });
  });
  it("only a workspace with the manage permission can open connections", async () => {
    await grants(ws.view, { onboarding_connections: "full" });
    expect((await viewer.get("/onboarding/clients/connections")).status).toBe(200);
    await grants(ws.view, { onboarding_connections: "none" });
    expect((await viewer.get("/onboarding/clients/connections")).status).toBe(403);
  });
});

describe("Connections", () => {
  it("shows the secret once and keeps it encrypted", async () => {
    await owner.put(`/console/permissions/${tenantId}`).send({ feature: "vendor_onboarding", allowed: true });
    const r = await sup.post("/onboarding/clients/connections").send({ name: "Website clients", provider: "FR_PORTAL" });
    expect(r.status).toBe(201);
    expect(r.body.secret).toMatch(/^obs_[0-9a-f]{64}$/);
    expect(r.body.url).toContain(`/api/v1/hooks/onboarding/${r.body.id}`);
    conn = r.body;
    const list = await sup.get("/onboarding/clients/connections");
    expect(JSON.stringify(list.body)).not.toContain(conn.secret);
    expect(list.body[0].secretLast4).toBe(conn.secret.slice(-4));
    expect(list.body[0].brief).toContain("X-FR-Onboarding-Signature");
    expect((await prisma.onboardingIntegration.findUniqueOrThrow({ where: { id: conn.id } })).secretEnc).not.toContain(conn.secret);
    expect((await sup.get("/onboarding/vendors/connections")).body).toEqual([]);
    vconn = (await sup.post("/onboarding/vendors/connections").send({ name: "Website vendors", provider: "FR_PORTAL" })).body;
  });
  it("a test is logged and not stored", async () => {
    expect((await sup.post(`/onboarding/clients/connections/${conn.id}/test`)).body).toMatchObject({ ok: true, status: 200 });
    expect((await sup.get("/onboarding/clients/logs?state=TEST")).body.total).toBe(1);
    expect(await prisma.onboardingSubmission.count({ where: { tenantId } })).toBe(0);
  });
});

describe("Intake", () => {
  it("stores a signed submission with its answers and documents", async () => {
    const r = await deliver(conn, sub("FR-MSA-1", { files: [file("gstCertificate", "gst.pdf", PDF), file("logo", "logo.png", PNG)] }));
    expect(r.status).toBe(201);
    expect(r.body.reference).toBe("ONB-000001");
    const s = await byRef("FR-MSA-1");
    expect(s).toMatchObject({ kind: "CLIENT", status: "NEW", source: "WEBHOOK", unread: true, country: "GB", services: ["CATI", "Online"], email: "ann@fr-msa-1.example" });
    expect(JSON.stringify(s)).not.toContain("27ABCDE1234F1Z5");
    const v = (await mgr.get(`/onboarding/clients/submissions/${s.id}`)).body;
    expect(v.documents.map((d: { category: string }) => d.category).sort()).toEqual(["LOGO", "TAX"]);
    expect(v.extra).toEqual([expect.objectContaining({ path: "extra.howDidYouHear", value: "Event" }), expect.objectContaining({ path: "agreements.terms", value: "Yes" })]);
    expect(v.original.find((a: { path: string }) => a.path === "company.name").value).toBe("Company FR-MSA-1");
    expect(v.profile.taxNumber).toMatch(/^•+F1Z5$/);
    expect(v.original.find((a: { path: string }) => a.path === "tax.gst").value).toMatch(/•/);
    expect(v.missing).toEqual(["Company registration document"]);
    const d = await prisma.onboardingDelivery.findFirstOrThrow({ where: { submissionId: s.id } });
    expect(d).toMatchObject({ state: "STORED", httpStatus: 201, fileCount: 2, payloadEnc: null });
  });
  it("the same submission again is a duplicate, even when sent at the same moment", async () => {
    const p = sub("FR-MSA-1", { files: [file("gstCertificate", "gst.pdf", PDF), file("logo", "logo.png", PNG)] });
    const r = await deliver(conn, p);
    expect([r.status, r.body.status]).toEqual([200, "duplicate"]);
    const q = sub("FR-MSA-RACE");
    const both = await Promise.all([deliver(conn, q), deliver(conn, q), deliver(conn, q)]);
    expect(both.map((x) => x.status).sort()).toEqual([200, 200, 201]);
    expect(await prisma.onboardingSubmission.count({ where: { tenantId, formRef: "FR-MSA-RACE" } })).toBe(1);
  });
  it("a changed submission updates the record and keeps what a person edited", async () => {
    const s = await byRef("FR-MSA-1");
    const e = await mgr.put(`/onboarding/clients/submissions/${s.id}/fields`).send({ fields: { companyName: "Edited Name Ltd", city: "Leeds" } });
    expect(e.body.edited.companyName).toMatchObject({ original: "Company FR-MSA-1", by: "Max Manager" });
    const PDF2 = Buffer.concat([PDF, Buffer.from("\n% v2")]);
    const r = await deliver(conn, sub("FR-MSA-1", { address: { line1: "9 New Rd", city: "York", country: "United Kingdom" }, files: [file("gstCertificate", "gst-new.pdf", PDF2), file("logo", "logo.png", PNG)] }));
    expect([r.status, r.body.status]).toEqual([200, "updated"]);
    const v = (await mgr.get(`/onboarding/clients/submissions/${s.id}`)).body;
    expect(v.profile).toMatchObject({ companyName: "Edited Name Ltd", city: "York", address1: "9 New Rd" });
    const tax = v.documents.filter((d: { category: string }) => d.category === "TAX");
    expect(tax.map((d: { version: number; current: boolean }) => [d.version, d.current]).sort()).toEqual([[1, false], [2, true]]);
    expect(v.documents.filter((d: { category: string }) => d.category === "LOGO")).toHaveLength(1);
  });
  it("refuses wrong, old and missing signatures and logs them", async () => {
    expect((await deliver(conn, sub("FR-MSA-9"), { secret: "obs_wrong" })).status).toBe(401);
    expect((await deliver(conn, sub("FR-MSA-9"), { t: Math.floor(Date.now() / 1000) - 400 })).status).toBe(401);
    expect((await request(app.getHttpServer()).post(`/api/v1/hooks/onboarding/${conn.id}`).send(sub("FR-MSA-9"))).status).toBe(401);
    const log = (await sup.get("/onboarding/clients/logs?state=REJECTED")).body;
    expect(log.items.filter((l: { httpStatus: number }) => l.httpStatus === 401)).toHaveLength(3);
    expect(await prisma.onboardingDelivery.count({ where: { state: "REJECTED", payloadEnc: { not: null } } })).toBe(0);
  });
  it("answers 404, 503, 413 and 422 where it should", async () => {
    expect((await deliver({ id: "11111111-1111-4111-8111-111111111111", secret: "x" }, sub("A"))).status).toBe(404);
    expect((await deliver({ id: "nonsense", secret: "x" }, sub("A"))).status).toBe(404);
    await sup.patch(`/onboarding/clients/connections/${conn.id}`).send({ enabled: false });
    expect((await deliver(conn, sub("FR-MSA-9"))).status).toBe(503);
    await sup.patch(`/onboarding/clients/connections/${conn.id}`).send({ enabled: true });
    const big = await new Promise<number>((resolve) => {
      const s = app.getHttpServer() as Server; if (!s.listening) s.listen(0);
      const req = require("http").request({ port: (s.address() as AddressInfo).port, path: `/api/v1/hooks/onboarding/${conn.id}`, method: "POST", headers: { "content-type": "application/json", "content-length": 120 * 1024 * 1024 } }, (res: { statusCode: number }) => { resolve(res.statusCode); req.destroy(); });
      req.on("error", () => undefined); req.write("{");
    });
    expect(big).toBe(413);
    expect((await deliver(conn, "not json")).status).toBe(422);
    expect((await deliver(conn, { hello: "x" })).status).toBe(422);
    expect((await deliver(conn, sub("FR-VEN-1"))).body.message).toContain("vendor reference");
    expect((await deliver(vconn, sub("FR-MSA-1"))).status).toBe(422);
    expect((await sup.get("/onboarding/clients/logs?state=REJECTED")).body.items.map((l: { httpStatus: number }) => l.httpStatus)).toEqual(expect.arrayContaining([413, 422]));
  });
  it("switching the side off in the Console stops intake and pages, and keeps the data", async () => {
    await owner.put(`/console/permissions/${tenantId}`).send({ feature: "client_onboarding", allowed: false });
    expect((await deliver(conn, sub("FR-MSA-9"))).status).toBe(503);
    expect((await sup.get("/onboarding/clients/submissions")).status).toBe(403);
    expect((await sup.get("/onboarding/vendors/connections")).status).toBe(200);
    await owner.put(`/console/permissions/${tenantId}`).send({ feature: "client_onboarding", allowed: true });
    expect((await sup.get("/onboarding/clients/submissions")).body.total).toBe(2);
  });
  it("never loses a delivery: storing fails, 202, then a retry stores it", async () => {
    const spy = vi.spyOn(hub, "store").mockRejectedValueOnce(new Error("database is away"));
    const r = await deliver(conn, sub("FR-MSA-RETRY"));
    spy.mockRestore();
    expect([r.status, r.body.status]).toEqual([202, "received"]);
    const d = await prisma.onboardingDelivery.findUniqueOrThrow({ where: { id: r.body.deliveryId } });
    expect(d.state).toBe("FAILED");
    expect(Buffer.from(d.payloadEnc as Uint8Array).toString("latin1")).not.toContain("FR-MSA-RETRY");
    expect((await sup.get("/notifications")).body.items.some((n: { type: string }) => n.type === "onboarding.delivery_failed")).toBe(true);
    expect((await sup.get("/onboarding/clients/logs?state=FAILED")).body.items[0].canRetry).toBe(true);
    await hub.tick(new Date(Date.now() + 5 * 60_000));
    expect((await prisma.onboardingDelivery.findUniqueOrThrow({ where: { id: d.id } }))).toMatchObject({ state: "STORED", attempts: 2, payloadEnc: null });
    expect((await byRef("FR-MSA-RETRY")).name).toBe("Company FR-MSA-RETRY");
    expect((await sup.post(`/onboarding/clients/logs/${d.id}/retry`)).status).toBe(409);
  });
  it("checks files by their content and lists what is missing", async () => {
    const r = await deliver(conn, sub("FR-MSA-FILES", { sign: { name: "Ann", signature: `data:image/png;base64,${Buffer.concat([PNG, Buffer.alloc(100)]).toString("base64")}` }, files: [
      file("brief", "brief.pdf", Buffer.from("MZ\x90\x00program")), file("other", "run.exe", PDF), file("page", "page.txt", Buffer.from("<html><script>x</script>")),
      { field: "deck", name: "huge.pptx", type: "application/zip", size: 40_000_000, sha256: "ab".repeat(32) }, file("broken", "b.pdf", PDF, { sha256: "00".repeat(32) }),
    ] }));
    expect(r.status).toBe(201);
    const docs = await prisma.onboardingDocument.findMany({ where: { submission: { formRef: "FR-MSA-FILES" } } });
    const why = Object.fromEntries(docs.map((d) => [d.name, d.missingWhy]));
    expect(why["brief.pdf"]).toContain("Refused"); expect(why["run.exe"]).toContain("Refused"); expect(why["page.txt"]).toContain("Refused");
    expect(why["b.pdf"]).toContain("checksum");
    expect(docs.find((d) => d.name === "huge.pptx")).toMatchObject({ missing: true, size: 40_000_000, sha256: "ab".repeat(32), attachmentId: null });
    expect(docs.find((d) => d.name === "sign-signature.png")).toMatchObject({ missing: false, category: "SIGNATURE" });
  });
  it("accepts other forms: body signature, token and form-encoded", async () => {
    const mk = async (authMode: string, signatureHeader?: string) => (await sup.post("/onboarding/clients/connections").send({ name: `Form ${authMode}`, provider: "GENERIC", authMode, signatureHeader })).body;
    const h = await mk("HMAC_BODY", "X-Sig"), t = await mk("TOKEN");
    const body = JSON.stringify({ id: 77, "Company name": "Generic One", email: "g@one.example", colour: "blue" });
    const post = (id: string) => request(app.getHttpServer()).post(`/api/v1/hooks/onboarding/${id}`);
    const mac = createHmac("sha256", h.secret).update(body);
    expect((await post(h.id).set("content-type", "application/json").set("X-Sig", `sha256=${mac.digest("hex")}`).send(body)).status).toBe(201);
    expect((await post(t.id).type("form").set("Authorization", `Bearer ${t.secret}`).send("company=Form+Co&email=f%40co.example&services%5B%5D=CATI&services%5B%5D=Online")).status).toBe(201);
    expect((await post(t.id).type("form").set("Authorization", "Bearer nope").send("company=Form+Co")).status).toBe(401);
    expect(await prisma.onboardingSubmission.findFirst({ where: { name: "Form Co" } })).toMatchObject({ services: ["CATI", "Online"], email: "f@co.example" });
    // Every answer path is remembered, and the mapping decides where it goes next time
    const seen = (await sup.get("/onboarding/clients/connections")).body.find((c: { id: string }) => c.id === h.id);
    expect(seen.seenPaths.map((p: { path: string }) => p.path)).toEqual(["Company name", "email", "colour"]);
    expect((await sup.patch(`/onboarding/clients/connections/${h.id}`).send({ fieldMap: { colour: "industry" } })).status).toBe(200);
    expect((await sup.patch(`/onboarding/clients/connections/${h.id}`).send({ fieldMap: { colour: "nope" } })).status).toBe(400);
    const b2 = JSON.stringify({ id: 78, "Company name": "Generic Two", colour: "red" });
    await post(h.id).set("content-type", "application/json").set("X-Sig", createHmac("sha256", h.secret).update(b2).digest("base64")).send(b2);
    expect((await byRef("78")).profile).toMatchObject({ industry: "red" });
  });
  it("a rotated secret replaces the old one at once", async () => {
    const r = await sup.post(`/onboarding/clients/connections/${conn.id}/rotate-secret`);
    expect((await deliver(conn, sub("FR-MSA-ROT"))).status).toBe(401);
    conn.secret = r.body.secret;
    expect((await deliver(conn, sub("FR-MSA-ROT"))).status).toBe(201);
  });
});

describe("Other ways in", () => {
  it("imports a JSON file, refuses the wrong side, and does not import twice", async () => {
    const list = [sub("FR-MSA-I1"), sub("FR-MSA-I2"), sub("FR-VEN-I3")];
    expect((await sup.post("/onboarding/clients/import").send({ json: list })).body).toMatchObject({ total: 3, added: 2, rejected: 1 });
    expect((await sup.post("/onboarding/clients/import").send({ json: { submissions: list } })).body).toMatchObject({ added: 0, duplicates: 2 });
    expect((await mgr.post("/onboarding/clients/import").send({ json: list })).status).toBe(403);
    expect((await request(app.getHttpServer()).post("/api/onboarding/clients/import").set("x-sbx-csrf", "1").send({ json: list })).status).toBe(401);
    expect((await byRef("FR-MSA-I1")).source).toBe("IMPORT");
  });
  it("adds one by hand", async () => {
    expect((await mgr.post("/onboarding/clients/submissions").send({ profile: { companyName: " " } })).status).toBe(400);
    expect((await viewer.post("/onboarding/clients/submissions").send({ profile: { companyName: "X" } })).status).toBe(403);
    const r = await mgr.post("/onboarding/clients/submissions").send({ profile: { companyName: "By Hand Co", email: "h@hand.example", servicesRequired: "CATI, FGD" } });
    expect(await prisma.onboardingSubmission.findUniqueOrThrow({ where: { id: r.body.id } })).toMatchObject({ source: "MANUAL", services: ["CATI", "FGD"], unread: false });
  });
  it("scheduled pull refuses private addresses and redirects, then reads a list", async () => {
    const url = `/onboarding/clients/connections/${conn.id}`;
    const cfg = (u: string, o: object = {}) => ({ pull: { enabled: true, url: u, intervalMinutes: 5, ...o } });
    for (const u of ["http://example.com/x", "https://127.0.0.1/x", "https://10.0.0.8/x", "https://[::1]/x", "https://[::ffff:10.0.0.1]/x", "https://localhost/x", "https://169.254.169.254/latest", "https://2130706433/x"]) expect([u, (await sup.patch(url).send(cfg(u))).status]).toEqual([u, 400]);
    expect((await sup.patch(url).send(cfg("https://example.com/x", { intervalMinutes: 1 }))).status).toBe(400);
    expect(isInternalAddress("8.8.8.8")).toBe(false);
    let hit: Record<string, unknown> = {};
    const items = [sub("FR-MSA-P1"), sub("FR-VEN-P2")];
    const srv = createServer((q, res) => { hit = q.headers; if (q.url === "/go") { res.writeHead(302, { location: "/list" }); return res.end(); } res.end(JSON.stringify({ out: { list: items } })); });
    await new Promise<void>((ok) => srv.listen(0, "127.0.0.1", ok));
    const base = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    try {
      process.env.INTEGRATIONS_ALLOW_PRIVATE = "true"; process.env.INTEGRATIONS_ALLOW_HTTP = "true";
      await sup.patch(url).send(cfg(`${base}/go`));
      const bad = await sup.post(`${url}/pull`);
      expect([bad.status, bad.body.message]).toEqual([400, "The address redirects elsewhere. Enter the final address."]);
      const saved = await sup.patch(url).send(cfg(`${base}/list`, { keyHeader: "X-Key", key: "topsecret1", itemsPath: "out.list" }));
      expect(JSON.stringify(saved.body)).not.toContain("topsecret1");
      await prisma.$executeRaw`UPDATE "OnboardingIntegration" SET pull = pull - 'lastRunAt' WHERE id = ${conn.id}`;
      await hub.tick();
      expect(hit["x-key"]).toBe("topsecret1");
      expect((await byRef("FR-MSA-P1")).source).toBe("PULL");
      expect(await prisma.onboardingSubmission.count({ where: { formRef: "FR-VEN-P2" } })).toBe(0);
      const logs = await prisma.onboardingDelivery.count();
      expect((await sup.post(`${url}/pull`)).body).toMatchObject({ added: 0, duplicates: 1, rejected: 1 });
      expect(await prisma.onboardingDelivery.count()).toBe(logs);
      // A key is never carried to another server
      expect((await sup.patch(url).send(cfg("https://elsewhere.example/list", { keyHeader: "X-Key" }))).body.pull.keyLast4).toBeUndefined();
      // The check also runs when connecting, so a name that points inside is refused then
      delete process.env.INTEGRATIONS_ALLOW_PRIVATE;
      await prisma.$executeRaw`UPDATE "OnboardingIntegration" SET pull = jsonb_set(pull, '{url}', ${JSON.stringify(`http://localtest.localhost:1/`)}::jsonb) WHERE id = ${conn.id}`;
      expect((await sup.post(`${url}/pull`)).status).toBe(400);
    } finally { delete process.env.INTEGRATIONS_ALLOW_PRIVATE; delete process.env.INTEGRATIONS_ALLOW_HTTP; srv.close(); }
    await sup.patch(url).send(cfg("", { enabled: false }));
  });
});

describe("Working on records", () => {
  it("lists with search, filters, sorting and pages", async () => {
    const all = (await mgr.get("/onboarding/clients/submissions")).body;
    expect(all.total).toBeGreaterThan(8);
    expect((await mgr.get("/onboarding/clients/submissions?q=by hand")).body.total).toBe(1);
    expect((await mgr.get("/onboarding/clients/submissions?country=GB&service=CATI&docs=with")).body.items.map((x: { formRef: string }) => x.formRef).sort()).toEqual(["FR-MSA-1", "FR-MSA-FILES"]);
    expect((await mgr.get("/onboarding/clients/submissions?from=2020-01-01&to=2020-02-01")).body.total).toBe(0);
    expect((await mgr.get("/onboarding/clients/submissions?sort=name&dir=asc")).body.items[0].name).toBe("By Hand Co");
    expect((await mgr.get("/onboarding/clients/submissions?sort=evil")).status).toBe(400);
  });
  it("opening marks a record read, and is written to the audit log", async () => {
    const s = await byRef("FR-MSA-I1");
    const before = (await mgr.get("/onboarding/access")).body.clients.unread;
    await mgr.get(`/onboarding/clients/submissions/${s.id}`);
    expect((await mgr.get("/onboarding/access")).body.clients.unread).toBe(before - 1);
    expect(await prisma.auditLog.count({ where: { action: "onboarding.viewed", entityId: s.id } })).toBe(1);
  });
  it("priority, follow-up, remarks and notes go into the history; a late follow-up notifies", async () => {
    const s = await byRef("FR-MSA-I1");
    const r = await mgr.patch(`/onboarding/clients/submissions/${s.id}`).send({ status: "INFO_REQUIRED", reason: "Need VAT", priority: "HIGH", followUpAt: "2026-01-01", pendingAction: "Call", remarks: "Nice", assigneeId: ids.Max });
    expect(r.body).toMatchObject({ status: "INFO_REQUIRED", priority: "HIGH", assignee: "Max Manager", pendingAction: "Call" });
    await mgr.post(`/onboarding/clients/submissions/${s.id}/notes`).send({ body: "<b>hello</b>" });
    const acts = (await mgr.get(`/onboarding/clients/submissions/${s.id}`)).body.activity.map((a: { action: string }) => a.action);
    expect(acts).toEqual(expect.arrayContaining(["status", "priority", "follow_up", "assignee", "pending_action", "remarks", "note", "received"]));
    await hub.tick(); await hub.tick();
    expect(await prisma.notification.count({ where: { userId: ids.Max, type: "onboarding.followup" } })).toBe(1);
    expect((await mgr.get("/onboarding/clients/submissions?followUpBy=2026-01-02")).body.total).toBe(1);
  });
  it("Bid Executives see only what is assigned to them, and only once the side is handed down", async () => {
    const s = await byRef("FR-MSA-I2");
    expect((await mgr.patch(`/onboarding/clients/submissions/${s.id}`).send({ assigneeId: ids.Ena })).status).toBe(400);
    await grants(ws.exec, { client_onboarding: "edit" }); await grants(ws.exec2, { client_onboarding: "edit" });
    expect((await exec.get("/onboarding/clients/submissions")).body.total).toBe(0);
    expect((await exec.get(`/onboarding/clients/submissions/${s.id}`)).status).toBe(404);
    expect((await mgr.patch(`/onboarding/clients/submissions/${s.id}`).send({ assigneeId: ids.Eli })).status).toBe(400); // another desk
    expect((await mgr.patch(`/onboarding/clients/submissions/${s.id}`).send({ assigneeId: ids.Ena })).status).toBe(200);
    expect((await exec.get("/onboarding/clients/submissions")).body.items.map((x: { id: string }) => x.id)).toEqual([s.id]);
    expect((await exec.get("/notifications")).body.items.some((n: { type: string }) => n.type === "onboarding.assigned")).toBe(true);
    expect((await exec2.get(`/onboarding/clients/submissions/${s.id}`)).status).toBe(404);
    expect((await exec.get("/onboarding/clients/dashboard")).body.total).toBe(1);
    expect((await exec.get("/onboarding/clients/documents")).body.total).toBe(0);
  });
  it("only full access approves or changes tax details; view cannot write", async () => {
    const s = await byRef("FR-MSA-1");
    expect((await mgr.patch(`/onboarding/clients/submissions/${s.id}`).send({ status: "APPROVED" })).status).toBe(403);
    expect((await mgr.put(`/onboarding/clients/submissions/${s.id}/fields`).send({ fields: { pan: "ZZZZZ9999Z" } })).status).toBe(403);
    expect((await mgr.put(`/onboarding/clients/submissions/${s.id}/fields`).send({ fields: { taxNumber: "••••F1Z5" } })).status).toBe(200);
    expect((await mgr.get(`/onboarding/clients/submissions/${s.id}?reveal=1`)).status).toBe(403);
    const v = (await sup.get(`/onboarding/clients/submissions/${s.id}?reveal=1`)).body;
    expect(v.profile.taxNumber).toBe("27ABCDE1234F1Z5");
    expect((await viewer.patch(`/onboarding/clients/submissions/${s.id}`).send({ status: "UNDER_REVIEW" })).status).toBe(403);
    expect((await sup.patch(`/onboarding/clients/submissions/${s.id}`).send({ status: "ADDED" })).status).toBe(400);
  });
  it("documents: upload, new version, category, safe download, access", async () => {
    const s = await byRef("FR-MSA-1"), url = `/onboarding/clients/submissions/${s.id}/documents`;
    expect((await mgr.post(url).send({ name: "x.pdf", dataBase64: Buffer.from("#!/bin/sh").toString("base64") })).status).toBe(400);
    expect((await mgr.post(url).send({ name: "x.svg", dataBase64: Buffer.from("<svg/>").toString("base64") })).status).toBe(400);
    const v = (await mgr.post(url).send({ name: "NDA “final”.pdf", dataBase64: PDF.toString("base64"), category: "NDA" })).body;
    const nda = v.documents.find((d: { category: string }) => d.category === "NDA");
    const v2 = (await mgr.post(url).send({ name: "nda2.pdf", dataBase64: PDF.toString("base64"), replaces: nda.id })).body.documents.filter((d: { category: string }) => d.category === "NDA");
    expect(v2.map((d: { version: number }) => d.version).sort()).toEqual([1, 2]);
    const f = await mgr.get(`/onboarding/clients/documents/${nda.id}/file?inline=1`);
    expect(f.status).toBe(200);
    expect(f.headers["content-disposition"]).toMatch(/^inline;/); expect(f.headers["content-security-policy"]).toContain("sandbox");
    expect((await mgr.get(`/onboarding/clients/documents/${nda.id}/file`)).headers["content-disposition"]).toMatch(/^attachment;/);
    expect(await prisma.auditLog.count({ where: { action: "onboarding.document_downloaded" } })).toBe(2);
    expect((await exec.get(`/onboarding/clients/documents/${nda.id}/file`)).status).toBe(404);
    expect((await sup.get(`/onboarding/vendors/documents/${nda.id}/file`)).status).toBe(404);
    const att = await prisma.onboardingDocument.findUniqueOrThrow({ where: { id: nda.id } });
    expect((await sup.get(`/files/${att.attachmentId}`)).status).toBe(404);
    await mgr.patch(`/onboarding/clients/documents/${nda.id}`).send({ category: "AGREEMENT" });
    expect((await mgr.get("/onboarding/clients/documents?category=AGREEMENT")).body.items[0]).toMatchObject({ version: 2, submission: { ref: "ONB-000001" } });
  });
  it("flags duplicates on both records and merges only with a reason", async () => {
    await deliver(conn, sub("FR-MSA-D1", { company: { name: "Twin Research Ltd", website: "https://twin.example" }, files: [file("nda", "nda.pdf", PDF)] }));
    await deliver(conn, sub("FR-MSA-D2", { company: { name: "TWIN RESEARCH", website: "http://www.twin.example/en" }, contacts: { primary: { name: "Bo", email: "bo@twin.example" } } }));
    const [a, b] = [await byRef("FR-MSA-D1"), await byRef("FR-MSA-D2")];
    const va = (await mgr.get(`/onboarding/clients/submissions/${a.id}`)).body, vb = (await mgr.get(`/onboarding/clients/submissions/${b.id}`)).body;
    const match = (v: { duplicates: { id: string; reasons: string[] }[] }, id: string) => v.duplicates.find((d) => d.id === id)?.reasons;
    expect(match(va, b.id)).toEqual(expect.arrayContaining(["Same website", "Same company name"]));
    expect(match(vb, a.id)).toEqual(expect.arrayContaining(["Same website", "Same company name"]));
    await mgr.post(`/onboarding/clients/submissions/${a.id}/notes`).send({ body: "From the first" });
    expect((await mgr.post(`/onboarding/clients/submissions/${a.id}/merge`).send({ intoId: b.id })).status).toBe(400);
    expect((await mgr.post(`/onboarding/clients/submissions/${a.id}/merge`).send({ intoId: b.id, reason: "Sent twice" })).status).toBe(200);
    const m = (await mgr.get(`/onboarding/clients/submissions/${b.id}`)).body;
    expect(m.documents.map((d: { name: string }) => d.name)).toEqual(["nda.pdf"]);
    expect(m.notes[0].body).toBe("From the first");
    expect(match(m, a.id)).toBeUndefined();
    expect((await mgr.get(`/onboarding/clients/submissions/${a.id}`)).body.mergedInto.id).toBe(b.id);
    expect((await mgr.patch(`/onboarding/clients/submissions/${a.id}`).send({ status: "UNDER_REVIEW" })).status).toBe(400);
  });
  it("exports lists and one workbook without formulas or tax details", async () => {
    await mgr.post("/onboarding/clients/submissions").send({ profile: { companyName: "=HYPERLINK(1)" } });
    const csv = await mgr.get("/onboarding/clients/export?format=csv&q=HYPERLINK");
    expect(csv.text).toContain(`"'=HYPERLINK(1)"`);
    const bin = (r: request.Test) => r.buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on("data", (x: Buffer) => c.push(x)); res.on("end", () => cb(null, Buffer.concat(c))); });
    const x = await bin(mgr.get("/onboarding/clients/export"));
    const wb = new ExcelJS.Workbook(); await wb.xlsx.load(x.body);
    expect(wb.worksheets[0].rowCount).toBe((await mgr.get("/onboarding/clients/submissions")).body.total + 1);
    const w = await bin(sup.get(`/onboarding/clients/submissions/${(await byRef("FR-MSA-1")).id}/workbook`));
    const one = new ExcelJS.Workbook(); await one.xlsx.load(w.body);
    expect(one.worksheets.map((s) => s.name)).toEqual(["Profile", "Additional information", "Original submission", "Documents", "Notes", "Activity"]);
    const text = JSON.stringify(one.worksheets.map((s) => s.getSheetValues()));
    expect(text).toContain("Edited Name Ltd"); expect(text).not.toContain("27ABCDE1234F1Z5");
  });
  it("the dashboard counts what is there", async () => {
    const d = (await sup.get("/onboarding/clients/dashboard")).body;
    expect(d.total).toBe((await sup.get("/onboarding/clients/submissions")).body.total);
    expect(d.trend).toHaveLength(12);
    expect(d.trend[11].received).toBe(d.total);
    expect(d.byCountry[0].key).toBe("GB");
    expect(d.connections.length).toBe(3);
    expect((await mgr.get("/onboarding/clients/dashboard")).body.connections).toBeNull();
  });
});

describe("Add to Clients and Vendors", () => {
  const approve = (side: string, id: string) => sup.patch(`/onboarding/${side}/submissions/${id}`).send({ status: "APPROVED", reason: "Fine" });
  it("creates the client through the Clients service, once", async () => {
    const s = await byRef("FR-MSA-P1"), url = `/onboarding/clients/submissions/${s.id}/add`;
    expect((await sup.post(url).send({})).status).toBe(400);
    await approve("clients", s.id);
    expect((await mgr.post(url).send({})).status).toBe(403);
    expect((await sup.get(`${url}-preview`)).body).toMatchObject({ ready: true, matches: [], company: { name: "Company FR-MSA-P1", country: "GB", currency: "GBP" }, contact: { name: "Ann Lee" } });
    const both = await Promise.all([sup.post(url).send({}), sup.post(url).send({})]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 409]);
    const r = both.find((x) => x.status === 200)!.body;
    expect(r).toMatchObject({ linked: false }); expect(r.code).toMatch(/^CL-/);
    expect((await sup.post(url).send({})).status).toBe(409);
    expect((await sup.get("/companies?kind=clients")).body.filter((c: { name: string }) => c.name === "Company FR-MSA-P1")).toHaveLength(1);
    const v = (await sup.get(`/onboarding/clients/submissions/${s.id}`)).body;
    expect(v).toMatchObject({ status: "ADDED", company: { id: r.companyId }, contactId: r.contactId });
    expect((await sup.patch(`/onboarding/clients/submissions/${s.id}`).send({ status: "NEW" })).status).toBe(400);
  });
  it("links an existing client by website and its contact by email", async () => {
    const s = await byRef("FR-MSA-ROT");
    const c = (await sup.post("/companies").send({ type: "CLIENT", name: "Old Friend GmbH", website: "fr-msa-rot.example", contacts: [{ name: "Ann L.", email: "ann@fr-msa-rot.example", isPrimary: true }] })).body;
    await approve("clients", s.id);
    const r = (await sup.post(`/onboarding/clients/submissions/${s.id}/add`).send({})).body;
    expect(r).toMatchObject({ companyId: c.id, linked: true, contactId: c.contacts[0].id, contactLinked: true });
    expect(await prisma.contact.count({ where: { companyId: c.id } })).toBe(1);
    expect((await prisma.company.findUniqueOrThrow({ where: { id: c.id } })).name).toBe("Old Friend GmbH");
  });
  it("a refused creation leaves the record approved", async () => {
    const r0 = (await sup.post("/onboarding/clients/submissions").send({ profile: { companyName: "Q" } })).body;
    await approve("clients", r0.id);
    expect((await sup.post(`/onboarding/clients/submissions/${r0.id}/add`).send({})).status).toBe(400);
    expect((await sup.get(`/onboarding/clients/submissions/${r0.id}`)).body.status).toBe("APPROVED");
  });
  it("a vendor with a client's tax number is linked, and the company becomes both", async () => {
    await deliver(vconn, sub("FR-VEN-B", { company: { name: "Trading Name", website: "https://trading.example" } }));
    const s = await byRef("FR-VEN-B");
    await approve("vendors", s.id);
    const a = (await sup.post(`/onboarding/vendors/submissions/${s.id}/add`).send({})).body;
    expect(a.linked).toBe(true);
    expect((await prisma.company.findUniqueOrThrow({ where: { id: a.companyId } })).type).toBe("BOTH");
  });
  it("vendors are numbered apart and join the vendors list", async () => {
    const r = await deliver(vconn, sub("FR-VEN-1", { tax: { gst: "29VENDR1234F1Z5" }, extra: { servicesOffered: ["Panel", "CATI"], countriesCovered: ["India", "Nepal"] } }));
    expect(r.body.reference).toBe("VEN-000002");
    const s = await byRef("FR-VEN-1");
    expect((await sup.get(`/onboarding/clients/submissions/${s.id}`)).status).toBe(404);
    expect((await sup.get(`/onboarding/vendors/submissions/${s.id}`)).status).toBe(200);
    await approve("vendors", s.id);
    const a = (await sup.post(`/onboarding/vendors/submissions/${s.id}/add`).send({})).body;
    expect(a.code).toMatch(/^VN-/);
    expect(await prisma.company.findUniqueOrThrow({ where: { id: a.companyId } })).toMatchObject({ type: "VENDOR", services: ["Panel", "CATI"], countriesCovered: ["IN", "NP"] });
  });
});

describe("Isolation", () => {
  it("another organisation can never read, change or retry anything", async () => {
    for (const f of ["client_onboarding", "vendor_onboarding"]) await owner.put(`/console/permissions/${otherId}`).send({ feature: f, allowed: true });
    const s = await byRef("FR-MSA-1"), d = await prisma.onboardingDocument.findFirstOrThrow({ where: { submissionId: s.id } }), l = await prisma.onboardingDelivery.findFirstOrThrow({ where: { tenantId } });
    expect((await other.get("/onboarding/clients/submissions")).body.total).toBe(0);
    expect((await other.get("/onboarding/clients/logs")).body.total).toBe(0);
    expect((await other.get("/onboarding/clients/documents")).body.total).toBe(0);
    expect((await other.get("/onboarding/clients/connections")).body).toEqual([]);
    const p = "/onboarding/clients";
    const calls = [other.get(`${p}/submissions/${s.id}`), other.get(`${p}/submissions/${s.id}/workbook`), other.put(`${p}/submissions/${s.id}/fields`).send({ fields: { city: "X" } }), other.patch(`${p}/submissions/${s.id}`).send({ priority: "LOW" }), other.post(`${p}/submissions/${s.id}/notes`).send({ body: "x" }), other.post(`${p}/submissions/${s.id}/merge`).send({ intoId: "11111111-1111-4111-8111-111111111111", reason: "xxx" }),
      other.post(`${p}/submissions/${s.id}/add`).send({}), other.get(`${p}/documents/${d.id}/file`), other.patch(`${p}/documents/${d.id}`).send({ category: "NDA" }), other.patch(`${p}/connections/${conn.id}`).send({ enabled: false }), other.post(`${p}/connections/${conn.id}/rotate-secret`), other.post(`${p}/connections/${conn.id}/test`), other.delete(`${p}/connections/${conn.id}`), other.post(`${p}/logs/${l.id}/retry`)];
    for (const [i, c] of calls.entries()) expect([i, (await c).status]).toEqual([i, 404]);
  });
  it("the same form reference can exist in two organisations", async () => {
    const c = (await other.post("/onboarding/clients/connections").send({ name: "Theirs", provider: "FR_PORTAL" })).body;
    const r = await deliver(c, sub("FR-MSA-1"));
    expect([r.status, r.body.reference]).toEqual([201, "ONB-000001"]);
    expect((await prisma.onboardingSubmission.findFirstOrThrow({ where: { tenantId: otherId } })).duplicates).toEqual([]);
  });
  it("deleting a connection keeps what it received", async () => {
    const n = (await sup.get("/onboarding/clients/submissions")).body.total;
    expect((await sup.delete(`/onboarding/clients/connections/${conn.id}`)).status).toBe(200);
    expect((await deliver(conn, sub("FR-MSA-Z"))).status).toBe(404);
    expect((await sup.get("/onboarding/clients/submissions")).body.total).toBe(n);
  });
});

describe("File recognition", () => {
  it("knows Office files, macros and archives by content", async () => {
    const wb = new ExcelJS.Workbook(); wb.addWorksheet("a").addRow([1]);
    const x = Buffer.from(await wb.xlsx.writeBuffer());
    expect(checkFile("a.bin", x)).toMatchObject({ ok: true, type: { ext: "xlsx" } });
    expect(checkFile("a.pdf", Buffer.from([0x7f, 0x45, 0x4c, 0x46]))).toMatchObject({ ok: false });
    expect(checkFile("a.csv", Buffer.from("a,b\n1,2"))).toMatchObject({ ok: true, type: { mime: "text/csv" } });
    expect(checkFile("a.zip", Buffer.from("PK\x03\x04broken", "latin1"))).toMatchObject({ ok: false });
  });
});
