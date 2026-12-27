import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { createServer, Server, Socket, type AddressInfo } from "net";
import { simpleParser, type ParsedMail } from "mailparser";
import { agent, giveTeam, makeApp, resetDb, setupConsole, signIn } from "./helpers";
import { SmtpService } from "../src/smtp/smtp.service";
import { FollowUpsService } from "../src/followups/followups.service";

/**
 * Follow-Up Center and e-mail chains, from the client's request to the answer. A small SMTP server takes the mails, so
 * the headers and recipients checked here are the ones that really left the application.
 */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient();
let app: INestApplication; let sup: A, mgr: A, ex: A, ex2: A, far: A; let supId = "", mgrId = "", exId = "", ex2Id = "";
let tenantId = "", clientId = "", desk = ""; let smtp: Server, port = 0; let refuse: "" | "temporary" | "permanent" = "";
const raw: { mail: string; rcpt: string[] }[] = [];

function startSmtp() {
  smtp = createServer((s: Socket) => {
    let data = false, buf = "", rcpt: string[] = []; s.on("error", () => undefined); s.write("220 test ESMTP\r\n");
    s.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      for (;;) {
        if (data) { const end = buf.indexOf("\r\n.\r\n"); if (end < 0) return; const mail = buf.slice(0, end); buf = buf.slice(end + 5); data = false; if (refuse === "temporary") s.write("451 4.3.0 Try later\r\n"); else { if (rcpt.some((r) => r.endsWith("@orbit.example"))) raw.push({ mail, rcpt }); // only mail to the client; notifications to colleagues go out here too
             s.write("250 OK queued\r\n"); } rcpt = []; continue; }
        const i = buf.indexOf("\r\n"); if (i < 0) return; const line = buf.slice(0, i); buf = buf.slice(i + 2); const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO" || cmd === "HELO") s.write("250-test\r\n250 OK\r\n");
        else if (cmd === "RCPT") { if (refuse === "permanent") s.write("550 5.1.1 No such user\r\n"); else { rcpt.push(/<([^>]+)>/.exec(line)![1]); s.write("250 OK\r\n"); } }
        else if (cmd === "DATA") { data = true; s.write("354 go\r\n"); } else if (cmd === "QUIT") { s.write("221 bye\r\n"); s.end(); } else s.write("250 OK\r\n");
      }
    });
  });
  return new Promise<void>((r) => smtp.listen(0, "127.0.0.1", () => { port = (smtp.address() as AddressInfo).port; r(); }));
}
const last = async (): Promise<ParsedMail & { rcpt: string[] }> => { const m = raw[raw.length - 1]; return Object.assign(await simpleParser(m.mail), { rcpt: m.rcpt }); };
const refs = (m: ParsedMail) => [m.references ?? []].flat();
const bid = async (title: string, by: A = ex, extra: object = {}) => { const r = await by.post("/bids").send({ title, clientId, category: "mixed", countries: ["IN"], ...extra }); expect(r.status, JSON.stringify(r.body)).toBe(201); return r.body as { id: string; ref: string }; };
const mail = (bidId: string | null, o: object = {}) => ({ action: "send", to: ["asha@orbit.example"], subject: "Our bid", html: "<p>Dear Asha, please find our bid.</p>", bidId, purpose: bidId ? "INITIAL_BID" : undefined, includeSignature: false, ...o });
const send = async (by: A, bidId: string | null, o: object = {}) => { const r = await by.post("/mail/messages").send(mail(bidId, o)); expect(r.status, JSON.stringify(r.body)).toBe(200); return r.body as { id: string; status: string }; };
const items = async (by: A, q = "") => (await by.get(`/follow-up-center/items?${q}`)).body as { counts: Record<string, number>; items: { id: string; status: string; number: number; dueAt: string; assignee: { id: string }; plan: { status: string; done: number } | null; can: Record<string, boolean> }[] };
const openTasks = (bidId: string) => prisma.followUpTask.findMany({ where: { bidId, status: { in: ["PENDING", "RESCHEDULED", "PAUSED"] } } });
const day = (d: Date | string) => new Date(d).toISOString().slice(0, 10);

beforeAll(async () => {
  await resetDb(); process.env.SMTP_ALLOW_PLAINTEXT = "true"; await startSmtp();
  const r = await makeApp(); app = r.app; const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key);
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const c = (await owner.post("/console/clients").send({ name: "Follow One", slug: "follow-one", planId: plan.id, admin: { name: "Rita Super", email: "rita@follow.example" } })).body; tenantId = c.client.id;
  sup = await signIn(app, c.admin.username, null);
  const ops = (await sup.post("/org/teams").send({ name: "Ops" })).body; desk = (await sup.post("/org/teams").send({ name: "Desk", parentId: ops.id })).body.id;
  const mk = async (name: string, email: string, ws: string, role: string) => { const u = (await sup.post("/org/users").send({ name, email, workspaceId: ws, role })).body; return [await signIn(app, u.username, null), u.id] as const; };
  [mgr, mgrId] = await mk("Mona Manager", "mona@follow.example", ops.id, "ADMIN"); [ex, exId] = await mk("Eddie Exec", "eddie@follow.example", desk, "MEMBER"); [ex2, ex2Id] = await mk("Erin Exec", "erin@follow.example", desk, "MEMBER");
  const away = (await sup.post("/org/teams").send({ name: "Elsewhere" })).body.id; [far] = await mk("Fay Far", "fay@follow.example", away, "MEMBER");
  supId = (await prisma.user.findFirstOrThrow({ where: { tenantId, role: "SUPER_ADMIN" } })).id;
  clientId = (await mgr.post("/companies").send({ type: "CLIENT", name: "Orbit Foods", currency: "USD", contacts: [{ name: "Asha Verma", email: "asha@orbit.example", isPrimary: true }] })).body.id;
  await mgr.post("/companies").send({ type: "VENDOR", name: "Meridian Fieldwork", contacts: [{ name: "Vic", email: "vic@meridian.example", isPrimary: true }] });
  await prisma.smtpConfig.create({ data: { tenantId, provider: "CUSTOM", host: "127.0.0.1", port, encryption: "STARTTLS", authEnabled: false, fromName: "Follow One", fromEmail: "bids@follow.example", status: "CONNECTED", timeoutSec: 5 } });
});
afterAll(async () => { await app.close(); smtp.close(); await prisma.$disconnect(); });

describe("A bid mail plans its follow-ups", () => {
  let b = { id: "", ref: "" };
  it("creates one follow-up for the responsible person, by the company policy", async () => {
    b = await bid("Snack tracker"); const info = (await ex.get(`/bids/${b.id}/compose?purpose=INITIAL_BID`)).body;
    expect(info).toMatchObject({ conversation: null, recipients: { fresh: { to: ["asha@orbit.example"] } }, followUp: { on: true, mode: "REMIND", max: 4, open: null } });
    const m = await send(ex, b.id); const open = await openTasks(b.id); expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ number: 1, assigneeId: exId, category: "BID", clientId, status: "PENDING" }); expect(+open[0].dueAt).toBe(+new Date(info.followUp.next)); expect(open[0].dueAt.getUTCHours()).toBe(10);
    const list = await items(ex); expect(list.counts).toMatchObject({ total: 1, overdue: 0 }); expect(list.items[0]).toMatchObject({ status: "SCHEDULED", assignee: { id: exId } });
    expect((await items(mgr)).counts.total).toBe(1); expect((await items(ex2)).counts.total).toBe(0);
    // The hook and the background job may both see the message: still one follow-up.
    await app.get(FollowUpsService).runDue(); await app.get(SmtpService).processDue(); expect(await openTasks(b.id)).toHaveLength(1);
    expect((await prisma.emailLog.findUniqueOrThrow({ where: { id: m.id } })).followUpAt).toBeTruthy();
  });
  it("answers the bid mail with every follow-up: In-Reply-To, References and the same subject", async () => {
    const first = await last(); expect(first.subject).toBe("Our bid"); expect(first.inReplyTo).toBeUndefined();
    const t = (await openTasks(b.id))[0]; expect((await ex.patch(`/follow-up-center/items/${t.id}`).send({ action: "send" })).body).toEqual({ ok: true });
    const f1 = await last(); expect(f1.subject).toBe("Re: Our bid"); expect(f1.inReplyTo).toBe(first.messageId); expect(refs(f1)).toEqual([first.messageId]); expect(f1.text).toContain(b.ref); expect(f1.text).not.toContain("{{");
    // The next one, written by hand with another subject, still goes into the chain and moves the plan on.
    await send(ex, b.id, { purpose: "FOLLOW_UP", subject: "Something else" }); const f2 = await last();
    expect(f2.subject).toBe("Re: Our bid"); expect(f2.inReplyTo).toBe(f1.messageId); expect(refs(f2)).toEqual([first.messageId, f1.messageId]);
    const open = await openTasks(b.id); expect(open).toHaveLength(1); expect(open[0].number).toBe(3);
    const list = await items(ex, `bidId=${b.id}`); expect(list.counts).toMatchObject({ total: 3, completed: 2, pending: 1 }); expect(list.items.map((x) => x.status).sort()).toEqual(["AWAITING", "SCHEDULED", "SENT"]);
  });
  it("stops when the client answered, until a person goes on", async () => {
    const t = (await openTasks(b.id))[0]; const r = await ex.patch(`/follow-up-center/items/${t.id}`).send({ action: "replied", reply: "under_review", note: "We decide next week" }); expect(r.status, JSON.stringify(r.body)).toBe(200);
    expect((await openTasks(b.id))[0].status).toBe("PAUSED"); const list = await items(ex, `bidId=${b.id}`); expect(list.counts).toMatchObject({ responses: 1, paused: 1, pending: 0 });
    const n = raw.length; await prisma.followUpSequence.updateMany({ where: { bidId: b.id }, data: { mode: "AUTO" } }); await app.get(FollowUpsService).runDue(new Date(Date.now() + 40 * 86400_000)); expect(raw.length).toBe(n);
    expect((await ex.patch(`/follow-up-center/items/${t.id}`).send({ action: "resume" })).status).toBe(200); const open = await openTasks(b.id); expect(open).toHaveLength(1); expect(open[0].status).not.toBe("PAUSED");
    await prisma.followUpSequence.updateMany({ where: { bidId: b.id }, data: { mode: "MANUAL" } });
  });
  it("starts again after a revised quotation and ends with the bid", async () => {
    await send(ex, b.id, { purpose: "REVISED_QUOTATION" }); const open = await openTasks(b.id); expect(open).toHaveLength(1); expect(open[0]).toMatchObject({ number: 1, category: "QUOTATION" });
    expect(await prisma.followUpSequence.count({ where: { bidId: b.id, status: { in: ["ACTIVE", "PAUSED", "AWAITING_APPROVAL"] } } })).toBe(1);
    const st = await mgr.post(`/bids/${b.id}/status`).send({ to: "cancelled", note: "No budget", reason: "No budget" }); expect(st.status, JSON.stringify(st.body)).toBeLessThan(300);
    expect(await openTasks(b.id)).toHaveLength(0); expect((await items(ex, `bidId=${b.id}`)).counts.cancelled).toBeGreaterThan(0);
    await send(ex, b.id, { purpose: "FOLLOW_UP" }); expect(await openTasks(b.id)).toHaveLength(0);
  });
  it("makes nothing for a failed mail, a mail without a bid, or one to a colleague or vendor", async () => {
    const x = await bid("Quiet study"); refuse = "permanent"; const bad = await ex.post("/mail/messages").send(mail(x.id)); refuse = ""; expect(bad.status).toBe(400); expect(await openTasks(x.id)).toHaveLength(0);
    await send(ex, null); await send(ex, x.id, { to: ["mona@follow.example"], purpose: null }); expect(await openTasks(x.id)).toHaveLength(0);
    expect((await ex.post("/mail/messages").send(mail(x.id, { to: ["vic@meridian.example"] }))).status).toBe(400);
    expect((await ex.post("/mail/messages").send(mail(null, { followUp: { on: true } }))).status).toBe(400);
  });
  it("plans only once a delayed mail was really sent, and never sends it twice", async () => {
    const x = await bid("Slow server study"); refuse = "temporary"; const r = await ex.post("/mail/messages").send(mail(x.id)); expect(r.body).toMatchObject({ queued: true, status: "RETRYING" }); expect(await openTasks(x.id)).toHaveLength(0);
    refuse = ""; const n = raw.length; await prisma.emailLog.update({ where: { id: r.body.id }, data: { nextAttemptAt: new Date() } }); await Promise.all([app.get(SmtpService).processDue(), app.get(SmtpService).deliver(r.body.id)]);
    expect(raw.length).toBe(n + 1); expect(await openTasks(x.id)).toHaveLength(1);
    // An automatic follow-up that meets a temporary failure is tried again by its plan only.
    await prisma.followUpSequence.updateMany({ where: { bidId: x.id }, data: { mode: "AUTO", nextAt: new Date(Date.now() - 1000) } }); refuse = "temporary"; await app.get(FollowUpsService).runDue(); refuse = "";
    await prisma.emailLog.updateMany({ where: { status: "RETRYING" }, data: { nextAttemptAt: new Date() } }); await app.get(SmtpService).processDue(); expect(raw.length).toBe(n + 1);
    await prisma.followUpSequence.updateMany({ where: { bidId: x.id }, data: { nextAt: new Date(Date.now() - 1000) } }); await app.get(FollowUpsService).runDue(); expect(raw.length).toBe(n + 2); expect((await openTasks(x.id))[0].number).toBe(2);
  });
  it("lets the sender switch it off, choose the date and hand it over only with the right", async () => {
    const x = await bid("Choice study"); await send(ex, x.id, { followUp: { on: false } }); expect(await openTasks(x.id)).toHaveLength(0);
    const at = new Date(Date.now() + 5 * 86400_000).toISOString(); await send(ex, x.id, { followUp: { on: true, at } }); expect((await openTasks(x.id))[0].dueAt.toISOString()).toBe(at);
    const y = await bid("Other study"); expect((await ex.post("/mail/messages").send(mail(y.id, { followUp: { on: true, at: new Date(Date.now() + 90 * 86400_000).toISOString() } }))).status).toBe(403);
    expect((await ex.post("/mail/messages").send(mail(y.id, { followUp: { on: true, assigneeId: ex2Id } }))).status).toBe(403); expect((await mgr.post("/mail/messages").send(mail(y.id, { followUp: { on: true, assigneeId: ex2Id } }))).status).toBe(200); expect((await openTasks(y.id))[0].assigneeId).toBe(ex2Id);
  });
  it("keeps a scheduled mail's choices until it goes out", async () => {
    const x = await bid("Scheduled study"); const r = await ex.post("/mail/messages").send(mail(x.id, { action: "schedule", scheduledAt: new Date(Date.now() + 3600_000).toISOString(), purpose: "TECHNICAL_PROPOSAL" })); expect(r.body.status).toBe("SCHEDULED"); expect(await openTasks(x.id)).toHaveLength(0);
    await prisma.emailLog.update({ where: { id: r.body.id }, data: { scheduledAt: new Date(Date.now() - 1000) } }); await app.get(SmtpService).processDue(); expect((await openTasks(x.id))[0]).toMatchObject({ category: "TECHNICAL" });
  });
});

describe("The chain with the client", () => {
  const eml = (id: string, subject: string) => Buffer.from([`Message-ID: <${id}@orbit.example>`, "References: <older@orbit.example>", "From: Asha Verma <asha@orbit.example>", "To: Eddie <eddie@follow.example>", "Cc: Lena <lena@orbit.example>, bids@follow.example", `Subject: ${subject}`, "Date: Mon, 14 Dec 2026 09:00:00 +0000", "Content-Type: text/plain", "", "Please quote for 500 completes in India."].join("\r\n")).toString("base64");
  let b = { id: "", ref: "" };
  it("answers the client's own request when a bid is made from its .eml file", async () => {
    const read = (await ex.post("/bid-form/read").send({ emlBase64: eml("rfq-1", "RFQ: brand study India") })).body; expect(read.chain).toMatchObject({ messageId: "<rfq-1@orbit.example>", subject: "RFQ: brand study India" });
    b = await bid("Brand study India", ex, { request: { source: "EMAIL", chain: read.chain } }); const info = (await ex.get(`/bids/${b.id}/compose`)).body;
    expect(info.conversation).toMatchObject({ replySubject: "Re: RFQ: brand study India", source: "EML" }); expect(info.recipients.chain).toEqual({ to: ["asha@orbit.example"], cc: ["lena@orbit.example"] });
    await send(ex, b.id, { subject: "ignored", cc: ["lena@orbit.example"] }); const m = await last(); expect(m.subject).toBe("Re: RFQ: brand study India"); expect(m.inReplyTo).toBe("<rfq-1@orbit.example>"); expect(refs(m)).toEqual(["<older@orbit.example>", "<rfq-1@orbit.example>"]);
    const t = (await openTasks(b.id))[0]; await ex.patch(`/follow-up-center/items/${t.id}`).send({ action: "send" }); const f = await last(); expect(f.inReplyTo).toBe(m.messageId); expect(f.rcpt.sort()).toEqual(["asha@orbit.example", "lena@orbit.example"]);
  });
  it("starts a new conversation on request, and later follow-ups continue that one", async () => {
    await send(ex, b.id, { chain: "new", purpose: "COMMERCIAL_PROPOSAL", subject: "A fresh start" }); const fresh = await last(); expect(fresh.subject).toBe("A fresh start"); expect(fresh.inReplyTo).toBeUndefined(); expect(refs(fresh)).toEqual([]);
    const t = (await openTasks(b.id))[0]; await ex.patch(`/follow-up-center/items/${t.id}`).send({ action: "send" }); const f = await last(); expect(f.subject).toBe("Re: A fresh start"); expect(f.inReplyTo).toBe(fresh.messageId);
    const info = (await ex.get(`/bids/${b.id}/compose`)).body; expect(info.conversations).toHaveLength(2); const old = info.conversations.find((c: { active: boolean }) => !c.active);
    expect((await ex.put(`/bids/${b.id}/conversation`).send({ conversationId: old.id })).status).toBe(200); await send(ex, b.id, { purpose: "NEGOTIATION" }); expect((await last()).subject).toBe("Re: RFQ: brand study India");
  });
  it("shows the chain and the history of client, request and bid, with separate requests apart", async () => {
    const other = await bid("Second request"); const added = await ex.post("/conversations").send({ bidId: other.id, headers: "Message-ID: <rfq-2@orbit.example>\nSubject: RFQ: second\nFrom: asha@orbit.example" }); expect(added.status, JSON.stringify(added.body)).toBe(201);
    expect((await ex.post("/conversations").send({ bidId: other.id, headers: "no headers here" })).status).toBe(400); expect((await ex.post("/conversations").send({ bidId: other.id, headers: "x9@orbit.example" })).status).toBe(400);
    await send(ex, other.id, { bcc: ["boss@orbit.example"] }); const info = (await ex.get(`/bids/${b.id}/compose`)).body; const view = (await ex.get(`/conversations/${info.conversation.id}`)).body;
    expect(view.items[0]).toMatchObject({ direction: "in", original: true, text: expect.stringContaining("500 completes") }); expect(view.items.map((i: { subject: string }) => i.subject)).not.toContain("Re: RFQ: second"); expect(view.items.length).toBeGreaterThan(3);
    const h = (await mgr.get(`/communication?clientId=${clientId}`)).body; expect(h.conversations.length).toBeGreaterThanOrEqual(3); expect((await mgr.get(`/communication?bidId=${other.id}`)).body.items).toHaveLength(1);
    expect((await ex.get(`/communication?bidId=${other.id}`)).body.items[0].bcc).toEqual(["boss@orbit.example"]); expect((await far.get(`/conversations/${added.body.id}`)).status).toBe(404); expect((await far.get(`/communication?bidId=${other.id}`)).body.items).toHaveLength(0);
  });
  it("never puts a vendor into it", async () => {
    const n = raw.length; expect((await ex.post("/mail/messages").send(mail(b.id, { cc: ["vic@meridian.example"] }))).status).toBe(403); expect(raw.length).toBe(n);
  });
  it("sends a copy to the sender when asked, invisible to the client", async () => {
    await ex.put("/mail/settings").send({ source: "ORG", confirmBeforeSend: true, copyToMe: true }); await send(ex, b.id, { purpose: "GENERAL" }); const m = await last(); expect(m.rcpt).toContain("eddie@follow.example"); expect(raw[raw.length - 1].mail).not.toMatch(/^bcc:/im);
    await ex.put("/mail/settings").send({ source: "ORG", confirmBeforeSend: true, copyToMe: false });
  });
  it("connects a mail to a bid afterwards, and stars and archives for one person only", async () => {
    const x = await bid("Late link"); const m = await send(ex, null, { subject: "Sent before" }); expect((await ex.patch(`/mail/messages/${m.id}`).send({ bidId: x.id, purpose: "INITIAL_BID", startFollowUps: true })).status).toBe(200); expect(await openTasks(x.id)).toHaveLength(1);
    await ex.patch(`/mail/messages/${m.id}`).send({ starred: true, archived: true }); expect((await ex.get("/mail/messages?folder=starred")).body.rows.map((r: { id: string }) => r.id)).toEqual([m.id]); expect((await ex.get("/mail/messages?folder=sent")).body.rows.some((r: { id: string }) => r.id === m.id)).toBe(false); expect((await sup.get("/mail/messages?folder=sent")).body.rows.some((r: { id: string }) => r.id === m.id)).toBe(true);
    expect((await ex.get("/mail/messages?folder=followups")).body.rows.length).toBeGreaterThan(2);
  });
});

describe("The company policy", () => {
  const read = async (by: A) => (await by.get("/follow-up-center/policy")).body;
  it("is changed by Super Admins, keeps its history and leaves planned follow-ups alone", async () => {
    const x = await bid("Policy study"); await send(ex, x.id); const before = (await openTasks(x.id))[0]; const p = await read(sup); expect(p).toMatchObject({ version: 0, view: true, rights: { settings: true, intervals: true, rules: true, escalation: true } });
    const data = { ...p.data, time: "14:30", stages: [{ after: 3, unit: "days", template: "FU_CHECK_STATUS" }], max: 2 };
    expect((await ex.put("/follow-up-center/policy").send({ data, baseVersion: 0, existing: "KEEP" })).status).toBe(403); expect((await mgr.put("/follow-up-center/policy").send({ data, baseVersion: 0, existing: "KEEP" })).status).toBe(403);
    const s = await sup.put("/follow-up-center/policy").send({ data, baseVersion: 0, existing: "KEEP", note: "Slower" }); expect(s.body, JSON.stringify(s.body)).toMatchObject({ version: 1, recalculated: 0 }); expect((await openTasks(x.id))[0].dueAt).toEqual(before.dueAt);
    expect((await sup.put("/follow-up-center/policy").send({ data: { ...data, max: 3 }, baseVersion: 0, existing: "KEEP" })).status).toBe(409);
    const s2 = await sup.put("/follow-up-center/policy").send({ data: { ...data, max: 3 }, baseVersion: 1, existing: "RECALCULATE" }); expect(s2.body.recalculated).toBeGreaterThan(0); const now = (await openTasks(x.id))[0]; expect(now.id).toBe(before.id); expect(now.dueAt.toISOString()).toMatch(/T14:30/);
    const h = await read(sup); expect(h.history.map((v: { version: number; state: string }) => [v.version, v.state])).toEqual([[2, "CURRENT"], [1, "EARLIER"]]); expect(h.history[1].changed.sort()).toEqual(["intervals", "settings"]); expect((await sup.put("/follow-up-center/policy").send({ data: { ...data, time: "9:00" }, baseVersion: 2, existing: "KEEP" })).status).toBe(400);
  });
  it("can start later, and a version that has not started can be taken back", async () => {
    const p = await read(sup); const from = new Date(Date.now() + 3 * 86400_000).toISOString(); expect((await sup.put("/follow-up-center/policy").send({ data: { ...p.data, max: 5 }, baseVersion: 2, existing: "KEEP", effectiveFrom: from })).body.version).toBe(3);
    expect((await read(sup)).data.max).toBe(3); expect((await sup.delete("/follow-up-center/policy/3")).status).toBe(200); expect((await sup.delete("/follow-up-center/policy/2")).status).toBe(409);
  });
  it("is delegated right by right", async () => {
    const give = (actions: string[]) => sup.post("/org/users/access").send({ userIds: [mgrId], access: { follow_up_policy: { level: "full", visibility: "visible", actions } } }); expect((await give(["view", "configure"])).status).toBeLessThan(300);
    const p = await read(mgr); expect(p.rights).toMatchObject({ intervals: true, settings: false, rules: false }); expect((await mgr.put("/follow-up-center/policy").send({ data: { ...p.data, max: 4 }, baseVersion: p.version, existing: "KEEP" })).status).toBe(200);
    const q = await read(mgr); expect((await mgr.put("/follow-up-center/policy").send({ data: { ...q.data, time: "11:00" }, baseVersion: q.version, existing: "KEEP" })).status).toBe(403);
  });
  it("uses the first matching rule", async () => {
    const p = await read(sup); const rule = (name: string, when: object, then: object) => ({ id: name, name, active: true, when: { purposes: [], bidCategories: [], priorities: [], clientIds: [], clientGroups: [], minAmount: null, maxAmount: null, currency: null, ...when }, then: { off: false, stages: null, repeat: null, max: null, mode: null, priority: null, category: null, ...then } });
    const s = await sup.put("/follow-up-center/policy").send({ data: { ...p.data, rules: [rule("Orbit negotiations", { purposes: ["NEGOTIATION"], clientIds: [clientId] }, { stages: [{ after: 1, unit: "days", template: null }], max: 1, priority: "HIGH" }), rule("No technical", { purposes: ["TECHNICAL_PROPOSAL"] }, { off: true })] }, baseVersion: p.version, existing: "KEEP" }); expect(s.status, JSON.stringify(s.body)).toBe(200);
    const x = await bid("Rule study"); await send(ex, x.id, { purpose: "TECHNICAL_PROPOSAL" }); expect(await openTasks(x.id)).toHaveLength(0); await send(ex, x.id, { purpose: "NEGOTIATION" }); expect((await openTasks(x.id))[0]).toMatchObject({ priority: "HIGH", category: "NEGOTIATION" });
    const t = (await openTasks(x.id))[0]; await ex.patch(`/follow-up-center/items/${t.id}`).send({ action: "complete", note: "Called" }); expect(await openTasks(x.id)).toHaveLength(0);
  });
});

describe("Working with follow-ups", () => {
  let id = "", bidId = "";
  it("moves, pauses and hands over with the right to do so", async () => {
    const x = await bid("Team study"); bidId = x.id; await send(ex, x.id); id = (await openTasks(x.id))[0].id; const at = new Date(Date.now() + 6 * 86400_000).toISOString();
    expect((await ex2.patch(`/follow-up-center/items/${id}`).send({ action: "pause" })).status).toBe(404); expect((await ex.patch(`/follow-up-center/items/${id}`).send({ action: "reschedule", dueAt: at })).status).toBe(200);
    expect((await openTasks(x.id))[0].dueAt.toISOString()).toBe(at); expect((await prisma.followUpSequence.findFirstOrThrow({ where: { bidId: x.id } })).nextAt?.toISOString()).toBe(at);
    expect((await ex.patch(`/follow-up-center/items/${id}`).send({ action: "reschedule", dueAt: new Date(Date.now() + 200 * 86400_000).toISOString() })).status).toBe(403); expect((await ex.patch(`/follow-up-center/items/${id}`).send({ action: "reassign", assigneeId: ex2Id })).status).toBe(403);
    expect((await mgr.patch(`/follow-up-center/items/${id}`).send({ action: "reassign", assigneeId: ex2Id })).status).toBe(200); expect((await items(ex2)).items.some((i) => i.id === id)).toBe(true); expect((await mgr.patch(`/follow-up-center/items/${id}`).send({ action: "send" })).status).toBe(403);
    expect((await mgr.patch(`/follow-up-center/items/${id}`).send({ action: "pause" })).status).toBe(200); expect((await openTasks(x.id))[0].status).toBe("PAUSED"); expect((await mgr.patch(`/follow-up-center/items/${id}`).send({ action: "resume" })).status).toBe(200);
  });
  it("does not plan a second one beside it by accident", async () => {
    const f = { bidId, type: "PROPOSAL", nextAction: "Write to Asha", dueAt: new Date(Date.now() + 86400_000).toISOString() }; const r = await mgr.post("/ops/follow-ups").send(f); expect(r.status).toBe(409); expect((await mgr.post("/ops/follow-ups").send({ ...f, alongside: true })).status).toBe(201);
    const o = await mgr.patch(`/ops/follow-ups/${id}`).send({ action: "cancel" }); expect(o.status, JSON.stringify(o.body)).toBe(200); expect((await prisma.followUpSequence.findFirstOrThrow({ where: { bidId } })).status).toBe("STOPPED");
  });
  it("sees the plan also when only the request is named, shows sent ones on the day they went out, and previews with the bid's own values", async () => {
    const x = await bid("Request only"); await send(ex, x.id); const t = (await openTasks(x.id))[0]; const row = await prisma.bid.findUniqueOrThrow({ where: { id: x.id } }); const tomorrow = new Date(Date.now() + 86400_000).toISOString();
    expect((await mgr.post("/ops/follow-ups").send({ rfqId: row.rfqId, type: "PROPOSAL", nextAction: "Write to Asha", dueAt: tomorrow })).status).toBe(409);
    const far = new Date(Date.now() + 9 * 86400_000); await prisma.followUpTask.update({ where: { id: t.id }, data: { dueAt: far } }); expect((await ex.patch(`/follow-up-center/items/${t.id}`).send({ action: "send" })).status).toBe(200);
    const on = async (from: Date, to: Date) => (await ex.get(`/follow-up-center/items?from=${day(from)}&to=${day(to)}`)).body.items.some((i: { id: string }) => i.id === t.id); const ago = (n: number) => new Date(Date.now() + n * 86400_000);
    expect(await on(ago(-1), ago(1))).toBe(true); expect(await on(ago(8), ago(10))).toBe(false);
    const p = (await ex.post("/mail/preview").send({ subject: "S", html: "<p>{{Project_Name}} {{Employee_Name}} {{Company_Contact_Details|no phone}}</p>", bidId: x.id })).body; expect(p.html).toContain("Request only"); expect(p.html).not.toContain("UK brand tracker"); expect(p.missing).toEqual([]); expect(p.html).toContain("no phone");
  });
  it("reminds the person once and reports a late one to the people above", async () => {
    const x = await bid("Late study"); await send(ex, x.id); const t = (await openTasks(x.id))[0]; const late = new Date(+t.dueAt + 3 * 86400_000); const count = (userId: string, type: string) => prisma.notification.count({ where: { userId, type } });
    const [a, b] = [await count(exId, "followup.due"), await count(mgrId, "followup.escalated")]; await app.get(FollowUpsService).runDue(late); await app.get(FollowUpsService).runDue(late); expect(await count(exId, "followup.due")).toBeGreaterThan(a); expect(await prisma.followUpEvent.count({ where: { sequenceId: t.sequenceId as string, kind: "REMINDER" } })).toBe(1); expect(await count(mgrId, "followup.escalated")).toBeGreaterThan(b);
    // Reminding is the default: nothing left the application by itself.
    expect(await prisma.emailLog.count({ where: { bidId: x.id } })).toBe(1);
  });
  it("writes to the people chosen on the bid, and never by itself to somebody who left or opted out", async () => {
    const add = (name: string, email: string) => prisma.contact.create({ data: { tenantId, companyId: clientId, name, email } }); const lena = await add("Lena Left", "lena@orbit.example"), nico = await add("Nico New", "nico@orbit.example");
    const x = await bid("Changing people"); expect((await ex.put(`/bids/${x.id}/recipients`).send({ to: [{ email: lena.email }], cc: [{ email: nico.email }], bcc: [] })).status).toBe(200);
    const compose = async () => (await ex.get(`/bids/${x.id}/compose?purpose=INITIAL_BID`)).body; expect((await compose()).recipients.fresh).toEqual({ to: ["lena@orbit.example"], cc: ["nico@orbit.example"], bcc: [] });
    await send(ex, x.id, { to: ["lena@orbit.example"], cc: ["nico@orbit.example"] }); const seq = await prisma.followUpSequence.findFirstOrThrow({ where: { bidId: x.id } }); await prisma.followUpSequence.update({ where: { id: seq.id }, data: { mode: "AUTO" } });
    // Lena leaves: nobody is written to, the plan waits and its owner is told.
    await prisma.contact.update({ where: { id: lena.id }, data: { status: "INACTIVE" } }); const info = await compose(); expect(info.recipients.fresh.to).toEqual([]); expect(info.warnings.map((w: { code: string }) => w.code)).toEqual(["INACTIVE"]);
    const before = raw.length, t = (await openTasks(x.id))[0]; expect((await ex.patch(`/follow-up-center/items/${t.id}`).send({ action: "send" })).status).toBe(409);
    await prisma.followUpSequence.update({ where: { id: seq.id }, data: { nextAt: new Date(Date.now() - 1000) } }); await app.get(FollowUpsService).runDue(); expect(raw.length).toBe(before);
    const held = await prisma.followUpSequence.findUniqueOrThrow({ where: { id: seq.id } }); expect(held.status).toBe("PAUSED"); expect(held.stopReason).toContain("Lena Left"); expect(await prisma.notification.count({ where: { userId: exId, link: "/follow-up-center" } })).toBeGreaterThan(0);
    // Another person is chosen on the bid: the next one goes there, in the same chain, and Lena is not in copy.
    expect((await ex.put(`/bids/${x.id}/recipients`).send({ to: [{ email: nico.email }], cc: [], bcc: [] })).status).toBe(200); expect((await ex.patch(`/follow-up-center/items/${t.id}`).send({ action: "resume" })).status).toBe(200);
    const sent = await ex.patch(`/follow-up-center/items/${(await openTasks(x.id))[0].id}`).send({ action: "send" }); expect(sent.status, JSON.stringify(sent.body)).toBe(200); expect((await last()).rcpt).toEqual(["nico@orbit.example"]);
    // An address that must not be e-mailed is refused in the composer too.
    await prisma.suppression.create({ data: { tenantId, email: "nico@orbit.example", reason: "Opted out" } }); expect((await ex.post("/mail/messages").send(mail(x.id, { to: ["nico@orbit.example"] }))).status).toBe(409); expect((await ex.post("/mail/messages").send(mail(x.id, { to: ["nico@orbit.example"], action: "draft" }))).status).toBe(200);
  });
  it("counts what was really sent, per person", async () => {
    const p = (await mgr.get("/follow-up-center/performance")).body; const e = p.rows.find((r: { id: string }) => r.id === exId); const sent = await prisma.emailLog.count({ where: { sentById: exId, status: "SENT" } }); expect(e.sent).toBe(sent); expect(e.failed).toBeGreaterThan(0); expect(e.delivered).toBe(0); expect(e.followUp).toBeGreaterThan(2);
    expect((await ex.get("/follow-up-center/performance")).body.rows.map((r: { id: string }) => r.id)).toEqual([exId]); expect((await sup.get("/follow-up-center/performance")).body.rows.some((r: { id: string }) => r.id === supId)).toBe(true);
  });
  it("has 30 ready templates that a company changes, adds and switches off by right", async () => {
    const l = (await ex.get("/follow-up-center/templates")).body; expect(l.templates).toHaveLength(30); expect(l.rights).toEqual({ create: false, edit: false, activate: false, remove: false }); const t = { name: "Own first", stage: "FIRST", subject: "About {{Bid_ID}}", html: "<p>Dear {{Client_Name}}, how is it going?</p>" };
    expect((await ex.post("/follow-up-center/templates").send(t)).status).toBe(403); const made = await mgr.post("/follow-up-center/templates").send(t); expect(made.status).toBe(201); expect((await mgr.post("/follow-up-center/templates").send({ ...t, html: "<p>{{Wrong_Name}}</p>" })).status).toBe(400);
    expect((await mgr.delete(`/follow-up-center/templates/${made.body.id}`)).status).toBe(403); await mgr.put(`/follow-up-center/templates/${made.body.id}`).send({ ...t, active: false }); expect((await ex.get("/follow-up-center/templates")).body.templates).toHaveLength(30); expect((await sup.delete(`/follow-up-center/templates/${made.body.id}`)).status).toBe(200);
    const own = await sup.post("/follow-up-center/templates").send({ ...t, key: "FU_CONFIRM_RECEIPT", html: "<p>Our own words about {{Project_Name}}</p>" }); expect(own.status).toBe(201); const x = await bid("Own words"); await send(ex, x.id); const p = (await openTasks(x.id))[0]; await prisma.followUpSequence.updateMany({ where: { bidId: x.id }, data: { steps: [{ after: 1, unit: "days", template: "FU_CONFIRM_RECEIPT" }] } }); await ex.patch(`/follow-up-center/items/${p.id}`).send({ action: "send" }); expect((await last()).text).toContain("Our own words about Own words");
    expect((await sup.delete(`/follow-up-center/templates/${own.body.id}`)).body).toEqual({ ok: true, restored: true });
  });
  it("disappears with its rights", async () => { await giveTeam(sup, desk, { follow_ups: "none" }); expect((await ex.get("/follow-up-center/items")).status).toBe(403); expect(day(new Date())).toMatch(/^\d{4}/); });
});
