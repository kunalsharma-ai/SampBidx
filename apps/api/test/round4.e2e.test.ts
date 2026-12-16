import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { createServer as createHttp, Server as HttpServer } from "http";
import { createServer, Server, Socket, AddressInfo } from "net";
import { agent, makeApp, resetDb, signIn } from "./helpers";
import { InboxService } from "../src/inbox/inbox";
import { OAuthService } from "../src/smtp/oauth";

/** Currency conversion, reading client replies from a mailbox, and Gmail / Microsoft 365 sign-in for mail. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication;
let sup: A, mgr: A, ex: A, anon: A;
let tenantId = "", clientId = "", eurClientId = "", bidId = "", eurBid = "";
let smtp: Server; let smtpPort = 0;
let mock: HttpServer; let mockUrl = "";
const tokenCalls: URLSearchParams[] = [];

const ECB = `<?xml version="1.0"?><gesmes:Envelope><Cube><Cube time='2026-12-15'><Cube currency='USD' rate='1.1000'/><Cube currency='GBP' rate='0.8800'/><Cube currency='INR' rate='92.40'/><Cube currency='JPY' rate='161.20'/><Cube currency='CHF' rate='0.9400'/></Cube></Cube></gesmes:Envelope>`;
const jwt = (p: object) => `e30.${Buffer.from(JSON.stringify(p)).toString("base64url")}.sig`;

function startSmtp() {
  smtp = createServer((s: Socket) => {
    let data = false; let buf = "";
    s.write("220 test ESMTP\r\n");
    s.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      if (data) { const end = buf.indexOf("\r\n.\r\n"); if (end >= 0) { buf = buf.slice(end + 5); data = false; s.write("250 OK\r\n"); } return; }
      let i;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const cmd = buf.slice(0, 4).toUpperCase(); buf = buf.slice(i + 2);
        if (cmd === "EHLO" || cmd === "HELO") s.write("250-test\r\n250 OK\r\n");
        else if (cmd === "DATA") { data = true; s.write("354 go\r\n"); break; }
        else if (cmd === "QUIT") { s.write("221 bye\r\n"); s.end(); }
        else s.write("250 OK\r\n");
      }
    });
  });
  return new Promise<void>((r) => smtp.listen(0, "127.0.0.1", () => { smtpPort = (smtp.address() as AddressInfo).port; r(); }));
}

async function sentBid(title: string, client: string, to: string) {
  const id = (await mgr.post("/bids").send({ title, clientId: client, category: "quantitative", countries: ["IN"] })).body.id;
  const lines = [{ id: "q-in", label: "India completes", component: "quantitative", country: "IN", quantity: "100", method: "markup", value: "50", unitCost: "4.00" }];
  expect((await sup.put(`/bids/${id}/pricing`).send({ lines, discounts: [], charges: [], taxes: [] })).status).toBe(200);
  expect((await mgr.post(`/bids/${id}/submit`).send({})).status).toBe(201);
  expect((await sup.post(`/bids/${id}/approve`).send({ acknowledgeWarnings: true })).status).toBe(201);
  const s = await mgr.post(`/mailer/quotation/${id}/send`).send({ to: [to], subject: "Quote", blocks: [{ id: "a", type: "quote_tables" }] });
  expect(s.status, JSON.stringify(s.body)).toBe(201);
  return id;
}

beforeAll(async () => {
  await resetDb();
  process.env.SMTP_ALLOW_PLAINTEXT = "true";
  await startSmtp();
  mock = createHttp((req, res) => {
    let body = ""; req.on("data", (c) => (body += c));
    req.on("end", () => {
      if (req.url === "/ecb") { res.setHeader("Content-Type", "application/xml"); return res.end(ECB); }
      if (req.url === "/token") {
        const f = new URLSearchParams(body); tokenCalls.push(f);
        res.setHeader("Content-Type", "application/json");
        if (f.get("grant_type") === "authorization_code" && f.get("code") === "good-code") return res.end(JSON.stringify({ access_token: "at-1", refresh_token: "rt-secret-1", expires_in: 3600, id_token: jwt({ email: "Bids@R1.example" }) }));
        if (f.get("grant_type") === "refresh_token" && f.get("refresh_token") === "rt-secret-1") return res.end(JSON.stringify({ access_token: "at-2", expires_in: 3600 }));
        res.writeHead(400); return res.end(JSON.stringify({ error: "invalid_grant", error_description: "Bad code" }));
      }
      res.writeHead(404).end();
    });
  });
  await new Promise<void>((r) => mock.listen(0, "127.0.0.1", () => r()));
  mockUrl = `http://127.0.0.1:${(mock.address() as AddressInfo).port}`;
  process.env.ECB_RATES_URL = `${mockUrl}/ecb`;
  process.env.OAUTH_TOKEN_URL_GOOGLE = `${mockUrl}/token`;
  const r = await makeApp();
  app = r.app;
  const owner = await signIn(app, "bids@frequentresearch.com", r.ownerTempPassword as string, true, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { managerWorkspaces: 2, executiveWorkspaces: 4, users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Fx One", slug: "fx-one", planId: plan.id, admin: { name: "Fay Admin", email: "fay@r1.example" } })).body;
  tenantId = c.client.id;
  sup = await signIn(app, c.credentials.username, c.credentials.temporaryPassword);
  await sup.put("/workspace/settings").send({ settings: { defaultCurrency: "USD" } });
  const m = (await sup.post("/workspace/workspaces").send({ type: "MANAGER", name: "Ops" })).body;
  const e = (await sup.post("/workspace/workspaces").send({ type: "EXECUTIVE", name: "Desk", parentId: m.id })).body;
  const mk = async (name: string, email: string, ws: string) => { const u = (await sup.post("/workspace/users").send({ name, email, workspaceId: ws })).body; return signIn(app, u.username, u.temporaryPassword); };
  mgr = await mk("Mona Manager", "mona@r1.example", m.id);
  ex = await mk("Eddie Exec", "eddie@r1.example", e.id);
  anon = agent(app);
  await prisma.smtpConfig.create({ data: { tenantId, provider: "CUSTOM", host: "127.0.0.1", port: smtpPort, encryption: "STARTTLS", authEnabled: false, fromName: "Fx One", fromEmail: "bids@r1.example", status: "CONNECTED", timeoutSec: 5 } });
  clientId = (await mgr.post("/companies").send({ type: "CLIENT", name: "Orbit Foods", currency: "USD", contacts: [{ name: "Omar Ruiz", email: "omar@orbit.example", isPrimary: true }] })).body.id;
  eurClientId = (await mgr.post("/companies").send({ type: "CLIENT", name: "Euro Panels", currency: "EUR", contacts: [{ name: "Eva Berg", email: "eva@euro.example", isPrimary: true }] })).body.id;
  bidId = await sentBid("Orbit snacks study", clientId, "omar@orbit.example");
  eurBid = await sentBid("Euro study", eurClientId, "eva@euro.example");
}, 90_000);

afterAll(async () => { await app.close(); smtp.close(); mock.close(); await prisma.$disconnect(); });

describe("Currency conversion", () => {
  it("lets everyone read rates but only the Super Workspace change them", async () => {
    expect((await ex.get("/fx/rates")).body.base).toBe("USD");
    expect((await mgr.put("/fx/rates").send({ currency: "EUR", rate: "1.1", effectiveDate: "2026-12-01" })).status).toBe(403);
    expect((await sup.put("/fx/rates").send({ currency: "USD", rate: "1", effectiveDate: "2026-12-01" })).status).toBe(400);
    expect((await sup.put("/fx/rates").send({ currency: "EUR", rate: "-2", effectiveDate: "2026-12-01" })).status).toBe(400);
  });
  it("lists a currency without a rate instead of guessing", async () => {
    const d = (await sup.get("/dashboard")).body;
    expect(d.converted.base).toBe("USD");
    expect(d.converted.quoted.missing).toEqual(["EUR"]);
    expect(d.converted.quoted.complete).toBe(false);
  });
  it("converts with a rate entered by hand, in dashboards and reports", async () => {
    expect((await sup.put("/fx/rates").send({ currency: "eur", rate: "1.1", effectiveDate: "2026-12-01" })).status).toBe(200);
    const d = (await sup.get("/dashboard")).body;
    const usd = Number(d.values.quoted.USD), eur = Number(d.values.quoted.EUR);
    expect(d.converted.quoted.complete).toBe(true);
    expect(Number(d.converted.quoted.total)).toBeCloseTo(usd + eur * 1.1, 2);
    expect(d.converted.quoted.ratesAsOf).toBe("2026-12-01");
    const r = (await sup.post("/reports/run").send({ key: "bid_register", params: { columns: ["ref", "currency", "quotedValue", "quotedValueBase"] } })).body;
    const row = r.rows.find((x: { currency: string }) => x.currency === "EUR");
    expect(Number(row.quotedValueBase)).toBeCloseTo(Number(row.quotedValue) * 1.1, 2);
  });
  it("imports the ECB daily rates re-based to the reporting currency", async () => {
    const r = await sup.post("/fx/import-ecb");
    expect(r.status, JSON.stringify(r.body)).toBe(201);
    expect(r.body).toMatchObject({ date: "2026-12-15", base: "USD" });
    const t = (await sup.get("/fx/rates")).body;
    expect(Number(t.rates.EUR.rate)).toBeCloseTo(1.1, 6);
    expect(Number(t.rates.GBP.rate)).toBeCloseTo(1.1 / 0.88, 6);
    expect(t.rates.EUR.source).toBe("ECB");
    expect(t.rates.EUR.effectiveDate).toBe("2026-12-15");
  });
});

describe("Mailbox replies", () => {
  const msg = (o: Partial<Parameters<InboxService["ingest"]>[1][number]>) => ({ messageId: `<m-${Math.random()}@mail.example>`, fromEmail: "omar@orbit.example", fromName: "Omar Ruiz", subject: "Re: Quote", text: "Thanks", receivedAt: new Date(), ...o });
  it("only lets Super Workspace administrators manage the mailbox and keeps the password hidden", async () => {
    expect((await mgr.get("/inbox")).status).toBe(403);
    const s = await sup.put("/inbox").send({ authType: "PASSWORD", host: "127.0.0.1", port: 1, username: "bids@r1.example", password: "imap-secret" });
    expect(s.status, JSON.stringify(s.body)).toBe(200);
    expect(JSON.stringify(s.body)).not.toContain("imap-secret");
    expect(s.body.hasPassword).toBe(true);
    const t = (await sup.post("/inbox/test")).body;
    expect(t.ok).toBe(false);
    expect((await sup.get("/inbox")).body.config.status).toBe("ERROR");
  });
  it("matches a reply to the quotation e-mail it answers and records it on the bid", async () => {
    const log = await prisma.emailLog.findFirstOrThrow({ where: { tenantId, bidId, status: "SENT" } });
    expect(log.messageId).toBeTruthy();
    const svc = app.get(InboxService);
    const m = msg({ inReplyTo: log.messageId, text: "Your price is too high for our budget, can you reduce the price?\n\nOn Mon, Priya wrote:\n> quote attached" });
    expect(await svc.ingest(tenantId, [m])).toMatchObject({ matched: 1, unmatched: 0 });
    expect(await svc.ingest(tenantId, [m])).toMatchObject({ matched: 0 });
    const remark = await prisma.bidRemark.findFirstOrThrow({ where: { bidId, kind: "CLIENT_FEEDBACK" }, orderBy: { createdAt: "desc" } });
    expect(remark.tags).toContain("By e-mail");
    expect(remark.text).toContain("reduce the price");
    expect(remark.text).not.toContain("quote attached");
    const row = await prisma.inboundEmail.findFirstOrThrow({ where: { tenantId, bidId } });
    expect(row.matchedBy).toBe("IN_REPLY_TO");
  });
  it("matches by bid reference only when the sender belongs to the client", async () => {
    const ref = (await prisma.bid.findUniqueOrThrow({ where: { id: eurBid } })).ref;
    const svc = app.get(InboxService);
    expect(await svc.ingest(tenantId, [msg({ fromEmail: "eva@euro.example", subject: `Re: ${ref} accepted`, text: "We accept." })])).toMatchObject({ matched: 1 });
    expect(await svc.ingest(tenantId, [msg({ fromEmail: "stranger@else.example", subject: `About ${ref}`, text: "Hello" })])).toMatchObject({ unmatched: 1 });
    expect(await svc.ingest(tenantId, [msg({ fromEmail: "bids@r1.example", subject: `Re: ${ref}` }), msg({ autoReply: true, subject: "Out of office" })])).toMatchObject({ ignored: 2 });
    const list = (await sup.get("/inbox/messages?status=UNMATCHED")).body;
    expect(list.length).toBe(1);
    expect(list[0].note).toContain("not a contact");
    const a = await sup.post(`/inbox/messages/${list[0].id}/assign`).send({ bidId: eurBid });
    expect(a.status, JSON.stringify(a.body)).toBe(201);
    expect((await prisma.inboundEmail.findUniqueOrThrow({ where: { id: list[0].id } })).matchedBy).toBe("MANUAL");
    expect((await sup.post(`/inbox/messages/${list[0].id}/ignore`)).status).toBe(400);
  });
});

describe("Gmail and Microsoft 365 sign-in", () => {
  let state = "";
  it("stores the organisation's OAuth app with the secret encrypted", async () => {
    expect((await mgr.put("/smtp/oauth").send({ provider: "GOOGLE", clientId: "client-12345", clientSecret: "s3cret-app", fromName: "Fx One" })).status).toBe(403);
    const r = await sup.put("/smtp/oauth").send({ provider: "GOOGLE", clientId: "client-12345", clientSecret: "s3cret-app", fromName: "Fx One" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(JSON.stringify(r.body)).not.toContain("s3cret-app");
    expect(r.body).toMatchObject({ authType: "OAUTH2", host: "smtp.gmail.com", hasClientSecret: true, oauthSignedIn: false });
    const stored = await prisma.smtpConfig.findUniqueOrThrow({ where: { tenantId } });
    expect(stored.oauthClientSecretEnc).not.toContain("s3cret-app");
  });
  it("sends the person to Google with a one-time state", async () => {
    const s = (await sup.post("/smtp/oauth/start")).body;
    const u = new URL(s.url);
    expect(u.origin).toBe("https://accounts.google.com");
    expect(u.searchParams.get("client_id")).toBe("client-12345");
    expect(u.searchParams.get("access_type")).toBe("offline");
    expect(u.searchParams.get("redirect_uri")).toMatch(/\/api\/public\/oauth\/callback$/);
    state = u.searchParams.get("state") as string;
    expect(state.length).toBeGreaterThan(20);
  });
  it("rejects a bad state and finishes sign-in with a good one, once", async () => {
    const bad = await anon.get(`/public/oauth/callback?code=good-code&state=forged`);
    expect(bad.status).toBe(302);
    expect(bad.headers.location).toContain("oauth=error");
    const ok = await anon.get(`/public/oauth/callback?code=good-code&state=${state}`);
    expect(ok.headers.location).toContain("oauth=ok");
    const call = tokenCalls.find((c) => c.get("grant_type") === "authorization_code")!;
    expect(call.get("client_secret")).toBe("s3cret-app");
    const stored = await prisma.smtpConfig.findUniqueOrThrow({ where: { tenantId } });
    expect(stored.oauthAccount).toBe("bids@r1.example");
    expect(stored.oauthRefreshTokenEnc).not.toContain("rt-secret-1");
    expect(stored.status).toBe("NOT_TESTED");
    const again = await anon.get(`/public/oauth/callback?code=good-code&state=${state}`);
    expect(again.headers.location).toContain("oauth=error");
  });
  it("refreshes the access token and reuses the sign-in for the mailbox", async () => {
    const svc = app.get(OAuthService);
    svc.forget(tenantId);
    const cfg = await prisma.smtpConfig.findUniqueOrThrow({ where: { tenantId } });
    expect(await svc.accessToken(cfg)).toBe("at-2");
    expect(tokenCalls.some((c) => c.get("grant_type") === "refresh_token")).toBe(true);
    const r = await sup.put("/inbox").send({ authType: "OAUTH2", folder: "INBOX" });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect(r.body).toMatchObject({ host: "imap.gmail.com", port: 993, username: "bids@r1.example", hasPassword: false });
    const g = (await sup.get("/smtp")).body;
    expect(g.config.oauthSignedIn).toBe(true);
    expect(JSON.stringify(g)).not.toContain("rt-secret-1");
  });
});
