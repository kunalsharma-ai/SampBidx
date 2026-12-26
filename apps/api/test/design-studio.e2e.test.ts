import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { INestApplication } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { createServer, type AddressInfo, type Server } from "net";
import JSZip from "jszip";
import { APP_THEMES, EMAIL_DESIGNS, FESTIVALS, addDay } from "@sampbidx/core";
import { DesignJob } from "../src/design/design.job";
import { DesignService } from "../src/design/design.service";
import { SmtpService } from "../src/smtp/smtp.service";
import { agent, makeApp, resetDb, signIn, setupConsole } from "./helpers";

/** Templates & Design Studio: templates, themes, events, schedules, automatic e-mails, documents, rights and history. */
type A = ReturnType<typeof agent>;
const prisma = new PrismaClient(); let app: INestApplication; let sup: A, mem: A, adm: A, other: A, visitor: A; let tenantId = "", memId = "", teamId = "", clientId = "", bidId = "";
const mails: { to: string[]; data: string }[] = []; let smtp: Server; let refuse = false;
const text = (i = mails.length - 1) => mails[i].data.replace(/=\r\n/g, "").replace(/(?:=[0-9A-F]{2})+/g, (m) => Buffer.from(m.replace(/=/g, ""), "hex").toString("utf8"));
const ok = <T extends { status: number; body: any }>(r: T, code = 200) => { expect(r.status, JSON.stringify(r.body)).toBe(code); return r.body; };
const DAY = 86400_000; const today = () => new Date().toISOString().slice(0, 10);

beforeAll(async () => {
  await resetDb(); process.env.SMTP_ALLOW_PLAINTEXT = "true"; delete process.env.SYSTEM_MAIL_TRANSPORT; delete process.env.SYSTEM_SMTP_HOST;
  smtp = createServer((s) => { let buf = "", data = false, to: string[] = []; s.on("error", () => undefined); s.write("220 test\r\n"); s.on("data", (c) => { buf += c.toString("utf8"); for (;;) { if (data) { const e = buf.indexOf("\r\n.\r\n"); if (e < 0) return; mails.push({ to, data: buf.slice(0, e) }); buf = buf.slice(e + 5); data = false; to = []; s.write("250 OK\r\n"); continue; } const i = buf.indexOf("\r\n"); if (i < 0) return; const l = buf.slice(0, i); buf = buf.slice(i + 2); const cmd = l.slice(0, 4).toUpperCase(); if (cmd === "RCPT") { if (refuse) { s.write("550 5.1.1 No such person\r\n"); continue; } to.push(l.slice(8).replace(/[<>]/g, "").split(" ")[0]); } if (cmd === "DATA") { data = true; s.write("354 go\r\n"); continue; } if (cmd === "QUIT") { s.end("221 bye\r\n"); return; } s.write("250 OK\r\n"); } }); });
  await new Promise<void>((r) => smtp.listen(0, "127.0.0.1", () => r()));
  const r = await makeApp(); app = r.app; const owner = await setupConsole(app, r.setupCode as string, "Qz7#Rv!kT2m-Lp9");
  const feats = (await owner.get("/console/features")).body.filter((f: { implemented: boolean }) => f.implemented).map((f: { key: string }) => f.key); expect(feats).toContain("design_studio");
  const plan = (await owner.post("/console/plans").send({ name: "All", price: 1, currency: "USD", billingCycle: "MONTHLY", limits: { users: 20, storageGb: 5 }, features: feats })).body;
  const mk = async (name: string, slug: string, email: string) => (await owner.post("/console/clients").send({ name, slug, planId: plan.id, admin: { name: `${name} Admin`, email } })).body; const c = await mk("Studio One", "studio-one", "sue@s1.example"), c2 = await mk("Studio Two", "studio-two", "ola@s2.example");
  tenantId = c.client.id; sup = await signIn(app, c.admin.username, null); other = await signIn(app, c2.admin.username, null); teamId = (await sup.post("/org/teams").send({ name: "Team A" })).body.id;
  const person = async (name: string, email: string, role: string) => signIn(app, (await sup.post("/org/users").send({ name, email, workspaceId: teamId, role })).body.username, null); mem = await person("Mia Member", "mia@s1.example", "MEMBER"); adm = await person("Ada Admin", "ada@s1.example", "ADMIN"); memId = (await prisma.user.findUniqueOrThrow({ where: { email: "mia@s1.example" } })).id; visitor = agent(app);
  clientId = (await sup.post("/companies").send({ type: "CLIENT", name: "Zenith Beverages", currency: "USD", contacts: [{ name: "Marta Lopez", email: "marta@zenith.example", isPrimary: true }] })).body.id;
  bidId = ok(await sup.post("/bids").send({ title: "Soft drinks U&A", clientId, category: "quantitative", countries: ["GB"] }), 201).id;
}, 60_000);
afterAll(async () => { await app.close(); smtp.close(); await prisma.$disconnect(); });

const create = async (activity: string, design = "corporate", a = sup, more = {}) => ok(await a.post("/design/emails").send({ activity, design, ...more }), 201).id as string;
const publish = async (id: string) => ok(await sup.post(`/design/emails/${id}/status`).send({ action: "publish", untested: true }));

describe("e-mail templates", () => {
  let id = "";
  it("makes a complete, different e-mail for every design", async () => {
    const seen = new Set<string>(); for (const d of EMAIL_DESIGNS) { const t = ok(await sup.get(`/design/emails/${await create("QUOTE_SUBMIT", d.key)}`)); expect(t.html).toMatch(/^<html/); expect(t.status).toBe("DRAFT"); expect(t.problems.errors).toEqual([]); seen.add(t.html); } expect(seen.size).toBe(EMAIL_DESIGNS.length);
  });
  it("does not say that a test was sent when there is no mail server", async () => { id = await create("MEETING_REQUEST", "luxury"); const r = await sup.post(`/design/emails/${id}/test`).send({}); expect(r.status).toBe(400); expect(r.body.message).toMatch(/was not sent/); expect(ok(await sup.get(`/design/emails/${id}`)).status).toBe("DRAFT"); });
  it("asks for a test before publishing and sends it through the organisation's SMTP", async () => {
    ok(await sup.post("/smtp/configs").send({ provider: "CUSTOM", host: "127.0.0.1", port: (smtp.address() as AddressInfo).port, encryption: "STARTTLS", authEnabled: false, timeoutSec: 5, scope: "ORG", name: "Office", fromName: "Studio One", fromEmail: "bids@s1.example" }), 201);
    const no = await sup.post(`/design/emails/${id}/status`).send({ action: "publish" }); expect(no.status).toBe(400); expect(no.body.message).toMatch(/test/);
    ok(await sup.post(`/design/emails/${id}/test`).send({ bidId })); expect(mails.at(-1)!.to).toEqual(["sue@s1.example"]); expect(text()).toContain("[Test]"); expect(text()).toContain("Soft drinks U&amp;A"); expect(text()).not.toContain("{{");
    expect(ok(await sup.get(`/design/emails/${id}`)).status).toBe("TESTING"); expect(ok(await sup.post(`/design/emails/${id}/status`).send({ action: "publish" })).status).toBe("PUBLISHED");
  });
  it("keeps the published version until changes are published, and can go back", async () => {
    const t = ok(await sup.get(`/design/emails/${id}`)); const body = { name: t.name, subject: "Changed subject", doc: t.doc, updatedAt: t.updatedAt }; expect(ok(await sup.put(`/design/emails/${id}`).send(body)).hasDraft).toBe(true); expect(ok(await sup.get(`/design/emails/${id}`)).subject).toBe(t.subject);
    expect((await sup.put(`/design/emails/${id}`).send(body)).status).toBe(409); await publish(id); expect(ok(await sup.get(`/design/emails/${id}`)).subject).toBe("Changed subject");
    const h = ok(await sup.get(`/design/history?entity=EMAIL&entityId=${id}`)).rows; const first = h.at(-1); expect(first.action).toBe("CREATED"); ok(await sup.post(`/design/history/${first.id}/restore`)); const back = ok(await sup.get(`/design/emails/${id}`)); expect(back.subject).toBe(t.subject); expect(back.status).toBe("PUBLISHED"); expect(back.version).toBeGreaterThan(t.version);
  });
  it("refuses unknown placeholders, unclosed conditions and unsafe links", async () => {
    const x = await create("FOLLOW_UP"); const t = ok(await sup.get(`/design/emails/${x}`)); const doc = { ...t.doc, blocks: [...t.doc.blocks, { id: "z1", kind: "text", data: { html: 'Hi {{nobody_knows}} {{#if country}}a <img src=x onerror="alert(1)"><script>alert(1)</script>' } }, { id: "z2", kind: "button", data: { label: "Go", url: "javascript:alert(1)" } }] };
    const r = ok(await sup.put(`/design/emails/${x}`).send({ name: t.name, subject: t.subject, doc })); expect(r.problems.errors.join(" ")).toMatch(/nobody_knows/); const p = await sup.post(`/design/emails/${x}/status`).send({ action: "publish", untested: true }); expect(p.status).toBe(400); const html = ok(await sup.get(`/design/emails/${x}`)).html; expect(html).not.toMatch(/<script|onerror|javascript:/i);
  });
  it("accepts own HTML only as a whole e-mail and cleans it", async () => { const x = await create("FOLLOW_UP"); expect((await sup.put(`/design/emails/${x}`).send({ name: "Own", subject: "S", html: "<p>part</p>" })).status).toBe(400); ok(await sup.put(`/design/emails/${x}`).send({ name: "Own", subject: "Hello {{client_name}}", html: "<html><body><p>Hi {{recipient_name}}</p><script>1</script></body></html>" })); const t = ok(await sup.get(`/design/emails/${x}`)); expect(t.doc).toBeNull(); expect(t.html).not.toContain("script"); await publish(x); });
  it("sends a designed template from the composer with the values of the bid, and stops when one is missing", async () => {
    const t = ok(await sup.get(`/design/emails/${id}`)); const base = { to: ["marta@zenith.example"], subject: t.subject, html: t.html, templateId: id, bidId, includeSignature: true, action: "send" }; const n = mails.length;
    const no = await sup.post("/mail/messages").send(base); if (no.status !== 200) { expect(no.status).toBe(400); expect(no.body.missing.length).toBeGreaterThan(0); expect(mails.length).toBe(n); ok(await sup.post("/mail/messages").send({ ...base, vars: Object.fromEntries(no.body.missing.map((k: string) => [k, "Friday 10:00"])) })); }
    expect(mails.length).toBe(n + 1); expect(mails.at(-1)!.to).toEqual(["marta@zenith.example"]); expect(text()).toContain("Marta Lopez"); expect(text()).not.toContain("{{"); expect((text().match(/<html/g) ?? []).length).toBe(1); expect(ok(await sup.get(`/design/emails/${id}`)).sent).toBe(1);
  });
  it("lists designed templates in the composer only when they are published", async () => { const rows = ok(await sup.get("/mail/templates")).templates; expect(rows.some((t: { id: string }) => t.id === id)).toBe(true); expect(rows.filter((t: { designed?: boolean; status?: string }) => t.designed && t.status !== "PUBLISHED")).toEqual([]); expect((await sup.delete(`/mail/templates/${id}`)).status).toBe(400); });
  it("replaces an account e-mail but never loses its link", async () => {
    const x = await create("SYS_RESET", "gradient"); await publish(x); ok(await sup.post(`/design/emails/${x}/default`).send({ activity: "SYS_RESET" })); expect((await agent(app).post("/auth/forgot-password").send({ email: "mia@s1.example" })).status).toBe(200); await app.get(SmtpService).processDue(); const m = mails.findIndex((k, i) => k.to.includes("mia@s1.example") && text(i).includes("reset-password?token=")); expect(m).toBeGreaterThan(-1); expect(await prisma.emailLog.count({ where: { tenantId, templateId: x } })).toBe(1);
    const t = ok(await sup.get(`/design/emails/${x}`)); ok(await sup.put(`/design/emails/${x}`).send({ name: t.name, subject: t.subject, doc: { ...t.doc, blocks: [{ id: "a", kind: "text", data: { html: "No link" } }] } })); const p = await sup.post(`/design/emails/${x}/status`).send({ action: "publish", untested: true }); expect(p.status).toBe(400); expect(p.body.message).toMatch(/needs one of these/);
  });
  it("publishes by itself at the planned time", async () => { const x = await create("BID_WON"); expect(ok(await sup.post(`/design/emails/${x}/status`).send({ action: "schedule", publishAt: new Date(Date.now() + DAY).toISOString(), untested: true })).status).toBe("SCHEDULED"); await app.get(DesignJob).tick(); expect(ok(await sup.get(`/design/emails/${x}`)).status).toBe("SCHEDULED"); await app.get(DesignJob).tick(new Date(Date.now() + 2 * DAY)); expect(ok(await sup.get(`/design/emails/${x}`)).status).toBe("PUBLISHED"); });
  it("keeps organisations apart", async () => { expect((await other.get(`/design/emails/${id}`)).status).toBe(404); expect((await other.post(`/design/emails/${id}/duplicate`).send({})).status).toBe(404); expect(ok(await other.get("/design/emails")).rows).toEqual([]); });
});

describe("shared parts and branding", () => {
  it("updates linked templates, keeps own versions, and follows the branding", async () => {
    const block = (label: string) => ({ block: { kind: "button", data: { label, url: "https://one.example" }, style: {} } }); const c = ok(await sup.post("/design/components").send({ kind: "CTA", name: "Call", data: block("First label") }), 201).id; const mk = async (detached: boolean) => { const x = await create("FOLLOW_UP"); const t = ok(await sup.get(`/design/emails/${x}`)); ok(await sup.put(`/design/emails/${x}`).send({ name: t.name, subject: t.subject, doc: { ...t.doc, blocks: [...t.doc.blocks, { id: "c1", ...block("First label").block, component: c, detached }] } })); await publish(x); return x; };
    const linked = await mk(false), own = await mk(true); expect(ok(await sup.put(`/design/components/${c}`).send({ name: "Call", data: block("Second label") })).updated).toBe(1); expect(ok(await sup.get(`/design/emails/${linked}`)).html).toContain("Second label"); expect(ok(await sup.get(`/design/emails/${own}`)).html).toContain("First label");
    ok(await sup.put("/org/settings").send({ branding: { accent: "#0f766e", secondary: "#7c3aed", social: [{ network: "linkedin", url: "https://linkedin.com/company/one" }] } })); expect(ok(await sup.get(`/design/emails/${linked}`)).html).toMatch(/#0f766e/i); ok(await sup.put("/org/settings").send({ branding: { accent: "#b91c1c" } })); const h = ok(await sup.get("/design/history?entity=BRANDING")).rows; ok(await sup.post(`/design/history/${h[1].id}/restore`)); expect(ok(await sup.get("/org/settings")).branding.accent).toBe("#0f766e");
    ok(await sup.delete(`/design/components/${c}`)); expect(ok(await sup.get(`/design/emails/${linked}`)).doc.blocks.at(-1).data.label).toBe("Second label"); expect((await mem.post("/design/components").send({ kind: "CTA", name: "Mine", data: block("x") })).status).toBe(403);
  });
  it("lets people change only the opened fields of the standard signature", async () => {
    const id = ok(await sup.post("/design/components").send({ kind: "SIGNATURE", name: "Standard", data: { layout: "classic", color: "#0f766e", fields: { company: "Studio One Ltd", disclaimer: "Confidential" }, allowed: ["name", "phone"], isDefault: true } }), 201).id; expect(ok(await mem.get("/design/signature")).chosen).toBe(id);
    const html = ok(await mem.put("/design/signature").send({ id, fields: { name: "Mia M.", phone: "+44 1", company: "Evil Corp" } })).html; expect(html).toContain("Mia M."); expect(html).toContain("Studio One Ltd"); expect(html).not.toContain("Evil Corp");
    ok(await mem.put("/auth/preferences").send({ mode: "dark" })); expect(ok(await mem.get("/design/signature")).fields.name).toBe("Mia M.");
  });
});

describe("themes", () => {
  it("starts with the known look and lets a person choose", async () => { expect(ok(await mem.get("/auth/me")).look).toMatchObject({ theme: null, event: null, mayChoose: true }); expect(ok(await mem.post("/design/themes/apply").send({ ref: APP_THEMES[3].key })).theme.ref).toBe(APP_THEMES[3].key); expect(ok(await sup.get("/auth/me")).look.theme).toBeNull(); expect(ok(await mem.post("/design/themes/reset")).theme).toBeNull(); });
  it("obeys the organisation, the team and the plan", async () => {
    ok(await mem.post("/design/themes/apply").send({ ref: "midnight_navy" })); ok(await sup.post("/design/themes/apply").send({ ref: "emerald_green", scope: "ORG" })); expect(ok(await mem.get("/design/look")).theme.ref).toBe("midnight_navy");
    ok(await sup.put("/design/settings").send({ theme: { mode: "ORG" } })); expect(ok(await mem.get("/design/look")).theme.ref).toBe("emerald_green"); expect((await mem.post("/design/themes/apply").send({ ref: "midnight_navy" })).status).toBe(403); expect((await mem.post("/design/themes/apply").send({ ref: "midnight_navy", scope: "ORG" })).status).toBe(403); expect((await adm.put("/design/settings").send({ theme: { mode: "PERSONAL" } })).status).toBe(403);
    ok(await sup.post("/design/themes/apply").send({ ref: "royal_blue", scope: "TEAM", teamId })); expect(ok(await mem.get("/design/look")).theme.ref).toBe("royal_blue"); expect(ok(await sup.get("/design/look")).theme.ref).toBe("emerald_green");
    const s = { kind: "THEME", name: "Launch week", targetId: "deep_space", startsAt: new Date(Date.now() - DAY).toISOString(), endsAt: new Date(Date.now() + DAY).toISOString() }; const ref = APP_THEMES.some((t) => t.key === s.targetId) ? s.targetId : APP_THEMES[15].key; const sid = ok(await sup.post("/design/schedules").send({ ...s, targetId: ref }), 201).id; expect(ok(await mem.get("/design/look")).theme.ref).toBe(ref); const clash = await sup.post("/design/schedules").send({ ...s, name: "Second", targetId: ref }); expect(clash.status).toBe(400); expect(clash.body.message).toMatch(/overlaps/); ok(await sup.delete(`/design/schedules/${sid}`)); expect(ok(await mem.get("/design/look")).theme.ref).toBe("royal_blue");
  });
  it("refuses unreadable colours and keeps own themes private", async () => {
    const spec = structuredClone(APP_THEMES[0].spec) as any; const bad = structuredClone(spec); bad.colors.text = bad.colors.surface; expect((await sup.post("/design/themes").send({ name: "Unreadable", spec: bad })).status).toBe(400); ok(await sup.put("/design/settings").send({ theme: { mode: "PERSONAL" } })); const id = ok(await mem.post("/design/themes").send({ name: "Mine", spec }), 201).id; expect(ok(await mem.post("/design/themes/apply").send({ ref: id })).theme.name).toBe("Mine"); expect(ok(await sup.get("/design/themes")).own.some((t: { id: string }) => t.id === id)).toBe(false); expect((await sup.put(`/design/themes/${id}`).send({ name: "Taken", spec })).status).toBe(404); ok(await mem.delete(`/design/themes/${id}`)); expect(ok(await mem.get("/design/look")).theme.ref).toBe("emerald_green");
  });
});

describe("festivals and events", () => {
  let own = "";
  it("shows nothing until a Super Admin wants it", async () => { const r = ok(await sup.get("/design/events")); expect(r.rows.filter((e: { library: boolean }) => e.library).length).toBe(FESTIVALS.length); expect(r.rows.some((e: { enabled: boolean }) => e.enabled)).toBe(false); expect(r.seasonal.on).toBe(false); expect((await mem.post("/design/events").send({ name: "Mine", category: "ORGANISATION", dates: {} })).status).toBe(403); });
  it("starts and ends an event by itself and brings the normal look back", async () => {
    const y = today().slice(0, 4); own = ok(await sup.post("/design/events").send({ name: "Founders Day", category: "ORGANISATION", dates: { [y]: today() }, enabled: true }), 201).id; expect(ok(await sup.get("/design/look")).event).toBeNull(); ok(await sup.post("/design/events/normal").send({ calendar: true })); const l = ok(await mem.get("/design/look")); expect(l.event.name).toBe("Founders Day"); expect(l.theme.ref).toBe("emerald_green"); expect(+new Date(l.nextChangeAt)).toBeGreaterThan(Date.now()); const pub = ok(await visitor.get("/meta/workspace-brand?slug=studio-one")); expect(pub.look.event.name).toBe("Founders Day"); expect(JSON.stringify(pub)).not.toContain("sue@");
    const d = app.get(DesignService); expect((await d.look(tenantId, null, new Date(Date.now() + 3 * DAY))).event).toBeNull(); await app.get(DesignJob).seasons(new Date()); await app.get(DesignJob).seasons(new Date(Date.now() + 3 * DAY)); const acts = (await prisma.designVersion.findMany({ where: { tenantId, entityId: own }, orderBy: { at: "asc" } })).map((v) => v.action); expect(acts).toEqual(expect.arrayContaining(["CREATED", "STARTED", "ENDED"]));
  });
  it("never blends two events: the higher priority wins and clashes are named", async () => {
    const y = today().slice(0, 4); const r = ok(await sup.post("/design/events").send({ name: "Harvest", category: "REGIONAL", region: "IN", dates: { [y]: today() }, enabled: true }), 201); expect(r.clashes[0].with).toBe("Founders Day"); expect(ok(await sup.get("/design/look")).event.name).toBe("Founders Day"); ok(await sup.put(`/design/events/${r.id}`).send({ priority: 900 })); expect(ok(await sup.get("/design/look")).event.name).toBe("Harvest"); ok(await sup.delete(`/design/events/${r.id}`));
  });
  it("can be shown by hand, without movement, and ended at once", async () => {
    const e = ok(await sup.get("/design/events")).rows.find((x: { key: string }) => x.key === "DIWALI"); ok(await sup.post(`/design/events/${e.id}/activate`).send({ until: new Date(Date.now() + DAY).toISOString() })); expect(ok(await sup.get("/design/look")).event.key).toBe("DIWALI"); ok(await sup.put("/design/settings").send({ seasonal: { effects: false } })); const l = ok(await sup.get("/design/look")); expect(l.seasonalEffects).toBe(false); expect(l.event.look.colors.length).toBeGreaterThan(1); ok(await sup.post("/design/events/normal").send({})); expect(ok(await sup.get("/design/look")).event).toBeNull(); expect(ok(await sup.get("/design/look")).theme.ref).toBe("emerald_green");
  });
  it("goes back to the calendar after an event that was shown by hand, without switching that event on", async () => {
    const rows = ok(await sup.get("/design/events")).rows; const e = rows.find((x: { key: string }) => x.key === "HOLI"); const was = e.enabled; ok(await sup.post("/design/events/normal").send({ calendar: true })); const before = ok(await sup.get("/design/look")).event?.key ?? null;
    ok(await sup.post(`/design/events/${e.id}/activate`).send({ until: new Date(Date.now() + 1500).toISOString() })); expect(ok(await sup.get("/design/look")).event.key).toBe("HOLI"); expect(ok(await sup.get("/design/events")).rows.find((x: { id: string }) => x.id === e.id).enabled).toBe(was);
    await new Promise((r) => setTimeout(r, 1700)); const now = ok(await sup.get("/design/events")); expect(now.current?.key ?? null).toBe(before); expect(now.seasonal.follow).toBe(true); ok(await sup.post("/design/events/normal").send({}));
  });
  it("takes entered dates before the library and refuses wrong ones", async () => { const e = ok(await sup.get("/design/events")).rows.find((x: { key: string }) => x.key === "HOLI"); expect((await sup.put(`/design/events/${e.id}`).send({ dates: { "2030": "2031-03-01" } })).status).toBe(400); const day = addDay(today(), 40), y = day.slice(0, 4); ok(await sup.put(`/design/events/${e.id}`).send({ dates: { [y]: day } })); expect(ok(await sup.get("/design/events")).rows.find((x: { key: string }) => x.key === "HOLI").next).toMatchObject({ day, source: "entered" }); expect(ok(await sup.delete(`/design/events/${e.id}`)).reset).toBe(true); });
});

describe("rights of members", () => {
  it("follows what the organisation allows", async () => {
    expect((await mem.post("/design/emails").send({ activity: "FOLLOW_UP" })).status).toBe(403); ok(await sup.put("/design/settings").send({ rights: { member: { createPersonal: true } }, designs: ["minimal"] })); expect((await mem.post("/design/emails").send({ activity: "FOLLOW_UP", design: "luxury" })).status).toBe(403); const id = await create("FOLLOW_UP", "minimal", mem); expect(ok(await mem.get(`/design/emails/${id}`)).scope).toBe("USER"); expect((await sup.get(`/design/emails/${id}`)).status).toBe(404); expect((await mem.post(`/design/emails/${id}/test`).send({})).status).toBe(403); expect((await mem.post("/design/emails").send({ activity: "SYS_RESET", design: "minimal" })).status).toBe(403);
    const org = await create("FOLLOW_UP"); await publish(org); const t = ok(await mem.get(`/design/emails/${org}`)); expect(t.canEdit).toBe(false); expect((await mem.put(`/design/emails/${org}`).send({ name: "X x", subject: "x", doc: t.doc })).status).toBe(403);
    const cur = ok(await sup.get(`/design/emails/${org}`)); ok(await sup.put(`/design/emails/${org}`).send({ name: cur.name, subject: cur.subject, doc: cur.doc, editorIds: [memId] })); ok(await mem.put(`/design/emails/${org}`).send({ name: "By Mia", subject: "By Mia", doc: t.doc })); expect(ok(await sup.get(`/design/emails/${org}`)).name).toBe(cur.name); expect((await mem.post(`/design/emails/${org}/status`).send({ action: "publish", untested: true })).status).toBe(403); expect((await mem.post(`/design/emails/${org}/default`).send({ activity: "FOLLOW_UP" })).status).toBe(403);
    ok(await sup.put("/design/settings").send({ rights: { member: { view: false } }, designs: null })); expect((await mem.get("/design/emails")).status).toBe(403); ok(await sup.put("/design/settings").send({ rights: { member: { view: true } } })); expect((await mem.get("/design/automations")).status).toBe(403);
  });
});

describe("automatic e-mails", () => {
  it("send only when switched on, once, to the right person, and never with holes", async () => {
    const t = await create("BID_ASSIGNED"); await publish(t); const rule = { name: "Thanks", trigger: "bid.assigned", templateId: t, recipient: "OWNER", conditions: [{ field: "currency", op: "equals", value: "USD" }], active: false }; const id = ok(await sup.post("/design/automations").send(rule), 201).id; const n = mails.length;
    ok(await sup.post(`/bids/${bidId}/assign`).send({ ownerId: memId }), 201); expect(mails.length).toBe(n); expect((await sup.put(`/design/automations/${id}`).send({ ...rule, recipient: "CLIENT" })).status).toBe(400);
    ok(await sup.put(`/design/automations/${id}`).send({ ...rule, active: true })); const admId = (await prisma.user.findUniqueOrThrow({ where: { email: "ada@s1.example" } })).id; ok(await sup.post(`/bids/${bidId}/assign`).send({ ownerId: admId }), 201); let runs = ok(await sup.get("/design/automations")).runs; expect(runs.length).toBe(1);
    if (runs[0].status === "SENT") { expect(mails.at(-1)!.to).toEqual(["ada@s1.example"]); expect(text()).not.toContain("{{"); } else { expect(runs[0].detail).toMatch(/no value for/); expect(mails.length).toBe(n); }
    const first = runs[0].status; ok(await sup.post(`/bids/${bidId}/assign`).send({ ownerId: memId }), 201); runs = ok(await sup.get("/design/automations")).runs; if (first === "SENT") expect(runs.length).toBe(1);
    ok(await sup.put(`/design/automations/${id}`).send({ ...rule, active: true, once: false, conditions: [{ field: "currency", op: "equals", value: "EUR" }] })); ok(await sup.post(`/bids/${bidId}/assign`).send({ ownerId: admId }), 201); expect(ok(await sup.get("/design/automations")).runs[0]).toMatchObject({ status: "SKIPPED" }); expect((await sup.post(`/design/emails/${t}/status`).send({ action: "archive" })).status).toBe(400);
  });
  it("reports a refused message as failed", async () => {
    const x = await create("FOLLOW_UP"); const c = ok(await sup.get(`/design/emails/${x}`)); ok(await sup.put(`/design/emails/${x}`).send({ name: "Simple", subject: "About {{bid_title}}", doc: { ...c.doc, blocks: [{ id: "a", kind: "text", data: { html: "Hello {{recipient_name|colleagues}}, about {{bid_title}} for {{client_name}}." } }] } })); await publish(x); const rule = { name: "Simple", trigger: "bid.assigned", templateId: x, recipient: "CLIENT", active: true, once: false }; expect((await sup.post("/design/automations").send(rule)).status).toBe(400);
    const id = ok(await sup.post("/design/automations").send({ ...rule, recipient: "ADDRESS", address: "desk@s1.example" }), 201).id; const before = mails.length; ok(await sup.post(`/bids/${bidId}/assign`).send({ ownerId: memId }), 201); let run = ok(await sup.get("/design/automations")).runs.find((r: { automationId: string }) => r.automationId === id); expect(run).toMatchObject({ status: "SENT", recipient: "desk@s1.example" }); expect(mails.length).toBe(before + 1); expect(text()).toContain("Zenith Beverages");
    refuse = true; await sup.post(`/bids/${bidId}/assign`).send({ ownerId: (await prisma.user.findUniqueOrThrow({ where: { email: "ada@s1.example" } })).id }); refuse = false; run = ok(await sup.get("/design/automations")).runs.find((r: { automationId: string }) => r.automationId === id); expect(run.status).toBe("FAILED"); expect(run.detail).toMatch(/desk@s1.example/);
  });
});

describe("documents", () => {
  it("fills every document from the bid and writes PDF and Word", async () => {
    const { DOC_KINDS } = await import("@sampbidx/core"); for (const [i, k] of DOC_KINDS.entries()) {
      const id = ok(await sup.post("/design/documents").send({ kind: k.key, design: ["corporate", "aurora", "ocean"][i % 3] }), 201).id; const d = ok(await sup.get(`/design/documents/${id}`)); const p = ok(await sup.post("/design/documents/preview").send({ spec: d.spec, kind: k.key, bidId })); expect(JSON.stringify(p.spec)).not.toContain("{{"); if (k.audience === "vendor") expect(JSON.stringify(p.spec)).not.toContain("Zenith");
      const get = (format: string) => sup.post("/design/documents/file").send({ id, bidId, format }).buffer(true).parse((res, cb) => { const c: Buffer[] = []; res.on("data", (x: Buffer) => c.push(x)); res.on("end", () => cb(null, Buffer.concat(c))); }); const pdf = await get("pdf"); expect(pdf.status).toBe(200); expect((pdf.body as Buffer).subarray(0, 5).toString()).toBe("%PDF-"); const zip = await JSZip.loadAsync((await get("docx")).body as Buffer); const xml = await zip.file("word/document.xml")!.async("string"); expect(xml).toContain("<w:tbl>"); expect(xml).not.toContain("{{");
    }
  });
  it("keeps drafts from members and unknown placeholders out", async () => { expect(ok(await mem.get("/design/documents")).rows).toEqual([]); const [d] = ok(await sup.get("/design/documents")).rows; expect((await sup.put(`/design/documents/${d.id}`).send({ name: d.name, spec: { ...d.spec, title: "{{whatever}}" } })).status).toBe(400); ok(await sup.post(`/design/documents/${d.id}/status`).send({ status: "PUBLISHED" })); expect(ok(await mem.get("/design/documents")).rows.length).toBe(1); expect((await mem.post(`/design/documents/${d.id}/status`).send({ status: "ARCHIVED" })).status).toBe(403); });
});

it("shows true numbers on the landing page", async () => { const o = ok(await sup.get("/design/overview")); expect(o.counts.templates).toBe((await prisma.mailTemplate.count({ where: { tenantId, status: { not: "ARCHIVED" }, scope: "ORG" } })) + (await prisma.designDocument.count({ where: { tenantId, status: { not: "ARCHIVED" }, ownerId: null } }))); expect(o.recent.length).toBe(5); expect(o.mostUsed[0].uses).toBeGreaterThan(0); expect(ok(await other.get("/design/overview")).counts.templates).toBe(0); expect((await visitor.get("/design/overview")).status).toBe(401); });
