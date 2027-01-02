import { BadRequestException, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { countryName } from "@sampbidx/core";
import type { MasterDesk } from "../desk";
import { area, change, cols, day, edit, options, pick, pieces, row, text, whole, words, yes, type Command, type List } from "../kit";
import { clientNames } from "./clients";

const MB = 1048576, mb = (n: number | null) => (n === null ? null : Math.round((n / MB) * 10) / 10);
const client = async (d: MasterDesk, id: string) => { const t = await d.prisma.tenant.findUnique({ where: { id }, select: { id: true, name: true, settings: true } }); if (!t) throw new NotFoundException("Client not found"); return { label: t.name, client: { id, name: t.name }, t }; };

// ---------------------------------------------------------------- announcements
const announcements: List = {
  resource: "announcements", label: "Announcements", group: "Clients", scope: "announcements.read", description: "The last 50 messages to everybody or to one client",
  columns: cols({ title: ["Title"], body: ["Text"], audience: ["To"], createdAt: ["Sent", "date"] }),
  page: async (d, q) => whole((await d.extras.announcements()).map((a) => row(a.id, a.title, { title: a.title, body: a.body, audience: a.audience.join(", "), createdAt: a.createdAt })), q),
};
const announce: Command = { type: "announcement.send", label: "Send an announcement", description: "Everybody who is active sees it in SampBidX", scope: "announcements.write", target: null, list: "announcements", sensitive: true, fields: [text("title", "Title", { required: true }), area("body", "Text", { required: true }), pick("client", "Only to this client", { source: "organisations", help: "Empty: to every client" })],
  async plan({ d, u, p }) { const c = p.client ? await client(d, String(p.client)) : null; return { label: String(p.title), client: c?.client, basis: null, changes: [change("title", "Title", null, p.title), change("body", "Text", null, p.body), change("client", "To", null, c?.label ?? "Every client")], warnings: ["It cannot be taken back."], run: async () => `It was sent to ${(await d.extras.announce(u, { title: p.title, body: p.body, tenantIds: c ? [c.client.id] : [] })).recipients} people.` }; } };

// ---------------------------------------------------------------- people at work
const team: List = {
  resource: "team-status", label: "Who is online", group: "People and access", scope: "people.read", description: "How many people of each client are signed in now",
  columns: cols({ client: ["Client"], people: ["People", "number"], online: ["Online", "number"], supers: ["Super Admins online", "number"], admins: ["Admins online", "number"], members: ["Members online", "number"] }),
  page: async (d, q, u) => whole((await d.team.overview(u)).organisations.map((o) => row(o.id, o.name, { client: o.name, people: o.total, online: o.live, supers: o.roles.SUPER_ADMIN?.live ?? 0, admins: o.roles.ADMIN?.live ?? 0, members: o.roles.MEMBER?.live ?? 0 })), q),
};
/** Only who was there and whether time is kept. The Console also counts finished work; that is the business of the client and stays out. */
const work: List = {
  resource: "work-status", label: "Working time per client", group: "People and access", scope: "people.read",
  columns: cols({ client: ["Client"], people: ["People", "number"], here: ["Here now", "number"], worked: ["Active in 7 days", "number"], included: ["Has the feature", "boolean"], kept: ["Active time may be kept", "boolean"] }),
  page: async (d, q) => whole((await d.work.overview()).organisations.map((o) => row(o.id, o.name, { client: o.name, people: o.people, here: o.here, worked: o.worked, included: o.included, kept: !o.activeTimeOff }, { activeTimeOff: o.activeTimeOff })), q),
};
const workCommand = edit({ type: "work-status.update", label: "Change", scope: "settings.write", target: "work-status", fields: [yes("activeTimeOff", "Never keep active time for this client")], read: async (d, id) => { const c = await client(d, id); return { label: c.label, client: c.client, now: { activeTimeOff: (c.t.settings as { workPlatform?: { activeTimeOff?: boolean } } | null)?.workPlatform?.activeTimeOff === true } }; }, save: async ({ d, u, id }, n) => { await d.work.organisation(u, id, n); } });

// ---------------------------------------------------------------- e-mails of the platform
type Mail = Awaited<ReturnType<MasterDesk["email"]["messages"]>>["items"][number];
const mailRow = (m: Mail) => row(m.id, `${m.category}: ${m.to.join(", ")}`, { createdAt: m.createdAt, category: m.category, to: m.to.join(", "), client: m.organisation, status: words(m.status), attempts: m.attempts, sentAt: m.sentAt, again: m.retry });
const mails: List = {
  resource: "email-messages", label: "E-mails sent", group: "System", scope: "email.read", description: "Invitations, password links and other e-mails SampBidX sends itself. Never their text, a code or a link.",
  columns: cols({ createdAt: ["When", "date"], category: ["What"], to: ["To"], client: ["Client"], status: ["Status", "status"], attempts: ["Attempts", "number"], sentAt: ["Sent", "date"], again: ["Can be sent again", "boolean"] }),
  page: (d, q) => pieces(q, 25, (page) => d.email.messages({ ...(q.q ? { q: q.q.slice(0, 120) } : {}), page: String(page) }), (l) => l.map(mailRow)),
};
const retryMail: Command = { type: "email-message.retry", label: "Send again", description: "Invitations and password links go out with a new link", scope: "email.write", target: "email-messages", fields: [], when: (r) => r.again === true,
  async plan({ d, u, id }) { const m = await d.prisma.emailLog.findUnique({ where: { id }, select: { to: true, status: true, updatedAt: true } }); if (!m) throw new NotFoundException("E-mail not found"); return { label: m.to.join(", "), basis: m.updatedAt, changes: [change("status", "Status", words(m.status), "Sent again")], run: async () => { const r = await d.email.retry(u, id); if (!r.ok) throw new BadRequestException("The e-mail could not be sent. Check the mail settings of SampBidX."); return r.queued ? "The e-mail is waiting to be sent." : "The e-mail was handed to the mail server."; } }; } };

// ---------------------------------------------------------------- SampGuard
const REVIEW = options(["NEW", "IN_REVIEW", "APPROVED", "REJECTED", "CLOSED"]);
const guard: List = {
  resource: "sampguard", label: "SampGuard records", group: "Integrations", scope: "integrations.read", description: "Enquiries and registrations that arrived from Sampledge",
  columns: cols({ receivedAt: ["Received", "date"], kind: ["Kind"], name: ["Name"], email: ["Email"], company: ["Company"], country: ["Country"], product: ["Product"], review: ["Review", "status"], processing: ["Processing", "status"], request: ["Workspace request", "boolean"] }),
  page: (d, q) => pieces(q, 25, (page) => d.sampguard.records({ ...(q.q ? { q: q.q } : {}), page: String(page) }), (l) => l.map((r) => row(r.id, r.name ?? r.company ?? r.type, { receivedAt: r.receivedAt, kind: words(r.kind), name: r.name, email: r.email, company: r.company, country: r.country && countryName(r.country), product: r.product, review: words(r.reviewStatus), processing: words(r.status), request: !!r.signupId }, { reviewStatus: r.reviewStatus, note: r.reviewNote }))),
};
const event = async (d: MasterDesk, id: string) => { const e = await d.prisma.sampGuardEvent.findUnique({ where: { id } }); if (!e) throw new NotFoundException("Record not found"); return e; };
const guardCommands: Command[] = [
  edit({ type: "sampguard.review", label: "Review", description: "A decision about a registration is passed on to Sampledge", scope: "integrations.write", target: "sampguard", fields: [pick("reviewStatus", "Review", { required: true, options: REVIEW }), text("note", "Note")], read: async (d, id) => { const e = await event(d, id); return { label: e.name ?? e.type, now: { reviewStatus: e.reviewStatus, note: e.reviewNote } }; }, save: async ({ d, u, id }, n) => { await d.sampguard.review(u, id, { reviewStatus: n.reviewStatus, note: n.note ?? "" }); } }),
  { type: "sampguard.request", label: "Turn into a company request", description: "It then waits under New company requests", scope: "integrations.write", target: "sampguard", fields: [], when: (r) => r.kind === "Registration" && !r.request && !!r.email, async plan({ d, u, id }) { const e = await event(d, id); if (e.signupId) throw new BadRequestException("A workspace request already exists for this registration"); return { label: e.name ?? e.type, basis: e.signupId, changes: [change("request", "Company request", null, e.company ?? e.name)], run: async () => `${(await d.sampguard.toSignup(u, id)).ref} was added to New company requests.` }; } },
  { type: "sampguard.deliver", label: "Deliver waiting messages now", scope: "integrations.write", target: null, list: "sampguard", fields: [], async plan({ d }) { const n = await d.prisma.sampGuardOutbox.count({ where: { status: "PENDING" } }); return { label: null, basis: null, changes: [change("waiting", "Waiting messages", n, "Delivered")], run: async () => { await d.sampguard.deliver(); } }; } },
  { type: "sampguard.test", label: "Test the connection", scope: "integrations.write", target: null, list: "sampguard", fields: [], plan: async ({ d, u }) => ({ label: null, basis: null, changes: [], run: async () => { await d.sampguard.test(u); return "SampGuard answered."; } }) },
];

// ---------------------------------------------------------------- SampConnect
const CONNECT: Record<string, string> = { READY: "Ready", MANUAL: "Connected by hand", PENDING: "Waiting", CONFIRM: "Waits for the client", FAILED: "Failed", OFF: "Off" };
const connect: List = {
  resource: "sampconnect", label: "SampConnect", group: "Integrations", scope: "integrations.read", description: "Which clients have SampConnect from SampBidX, and how many accounts are linked",
  columns: cols({ client: ["Client"], given: ["Given", "boolean"], state: ["Connection", "status"], accounts: ["Accounts", "number"], failed: ["Failed accounts", "number"], nextTryAt: ["Next attempt", "date"] }),
  page: async (d, q) => whole((await d.sampconnect.overview()).clients.map((c) => row(c.id, c.name, { client: c.name, given: c.given, state: CONNECT[c.state] ?? words(c.state), accounts: c.accounts, failed: c.failed, nextTryAt: c.nextTryAt })), q),
};
const link = (type: string, label: string, x: Pick<Command, "description" | "when" | "sensitive">, to: string, run: (d: MasterDesk, u: Parameters<Command["plan"]>[0]["u"], id: string) => Promise<unknown>): Command => ({ ...x, type: `sampconnect.${type}`, label, scope: "integrations.write", target: "sampconnect", fields: [], async plan({ d, u, id }) { const c = await client(d, id), now = (await d.sampconnect.overview()).clients.find((k) => k.id === id); if (!now) throw new NotFoundException("Client not found"); return { label: c.label, client: c.client, basis: [now.given, now.state], changes: [change("state", "SampConnect", CONNECT[now.state] ?? words(now.state), to)], run: async () => { await run(d, u, id); } }; } });
const connectCommands: Command[] = [
  link("give", "Give SampConnect", { when: (r) => r.given === false }, "Given", (d, u, id) => d.sampconnect.give(u, id, { given: true })), link("take", "Take SampConnect away", { sensitive: true, when: (r) => r.given === true }, "Off", (d, u, id) => d.sampconnect.give(u, id, { given: false })),
  link("retry", "Try again", { when: (r) => r.state === "Failed" || r.state === "Waiting" || Number(r.failed) > 0 }, "Tried again", (d, u, id) => d.sampconnect.retry(u, id)), link("automatic", "Let SampBidX look after it", { description: "Ends a connection the client once made by hand", sensitive: true, when: (r) => ["Connected by hand", "Waits for the client"].includes(String(r.state)) }, "Looked after by SampBidX", (d, u, id) => d.sampconnect.automatic(u, id)),
  { type: "sampconnect.test", label: "Test the connection", scope: "integrations.write", target: null, list: "sampconnect", fields: [], plan: async ({ d, u }) => ({ label: null, basis: null, changes: [], run: async () => { const r = await d.sampconnect.test(u); if (r.status !== "CONNECTED") throw new BadRequestException("SampConnect did not accept the connection. Open the SampBidX console to see why."); return "SampConnect answered."; } }) },
];

// ---------------------------------------------------------------- what clients connected
const integrations: List = {
  resource: "integrations", label: "Connections of clients", group: "Integrations", scope: "integrations.read", description: "State only. Keys and contents are never shown.",
  columns: cols({ client: ["Client"], name: ["Connection"], status: ["Status", "status"], syncedAt: ["Last exchange", "date"], testedAt: ["Last test", "date"], failures: ["Failures in 7 days", "number"] }),
  page: async (d, q) => whole((await d.extras.integrations()).flatMap((t) => [...t.providers.map((p) => row(`${t.id}:${p.provider}`, `${t.name}: ${p.name}`, { client: t.name, name: p.name, status: words(p.status), syncedAt: p.lastSyncAt, testedAt: p.lastTestedAt, failures: p.failures7d })), row(`${t.id}:smtp`, `${t.name}: E-mail`, { client: t.name, name: "E-mail", status: t.smtp.allowed ? words(t.smtp.status) : "Not included", syncedAt: null, testedAt: t.smtp.lastTestedAt, failures: null })]), q),
};
const integrationLog: List = {
  resource: "integration-log", label: "Exchange log", group: "Integrations", scope: "integrations.read", description: "The last 300 exchanges, without contents",
  columns: cols({ at: ["When", "date"], client: ["Client"], provider: ["Connection"], direction: ["Direction"], status: ["Status", "status"] }),
  page: async (d, q) => whole((await d.extras.logs()).map((l) => row(l.id, `${l.provider} ${day(l.createdAt)}`, { at: l.createdAt, client: l.tenant ?? "Removed client", provider: words(l.provider), direction: l.direction === "INBOUND" ? "In" : "Out", status: words(l.status) })), q),
};

// ---------------------------------------------------------------- backups and storage
const backups: List = {
  resource: "backups", label: "Backups", group: "System", scope: "system.read", description: "The last 100. Their settings are under Settings.",
  columns: cols({ startedAt: ["Started", "date"], kind: ["Kind"], status: ["Status", "status"], size: ["Size, MB", "number"], tables: ["Tables", "number"], verifiedAt: ["Checked", "date"], intact: ["Intact", "boolean"], deletedAt: ["Deleted", "date"] }),
  page: async (d, q) => { const { runs } = await d.backups.list(), list = runs as unknown as { id: string; startedAt: Date; kind: string; status: string; sizeBytes: number | null; tables: number | null; verifiedAt: Date | null; verifyOk: boolean | null; deletedAt: Date | null }[]; return whole(list.map((r) => row(r.id, `${words(r.kind)} ${day(r.startedAt)}`, { startedAt: r.startedAt, kind: words(r.kind), status: r.status === "OK" ? "Done" : words(r.status), size: mb(r.sizeBytes), tables: r.tables, verifiedAt: r.verifiedAt, intact: r.verifyOk, deletedAt: r.deletedAt })), q); },
};
const backupCommands: Command[] = [
  // A backup can take longer than the Master Console waits, so it runs on and its row shows how it ended.
  { type: "backup.run", label: "Make a backup now", scope: "system.write", target: null, list: "backups", fields: [], async plan({ d, u }) { if (await d.prisma.backupRun.count({ where: { status: "RUNNING", startedAt: { gt: new Date(Date.now() - 3600_000) } } })) throw new BadRequestException("A backup is running already"); return { label: null, basis: null, changes: [change("backup", "Backup", null, "Started now")], run: async () => { await started(d.backups.runNow(u)); return "The backup was started. Its row shows when it is done."; } }; } },
  { type: "backup.verify", label: "Check this backup", description: "Reads the whole file and compares it", scope: "system.write", target: "backups", fields: [], when: (r) => r.status === "Done" && !r.deletedAt, async plan({ d, id }) { const r = await d.prisma.backupRun.findUnique({ where: { id } }); if (!r || r.status !== "OK" || r.deletedAt) throw new NotFoundException("Backup not found"); return { label: `${words(r.kind)} ${day(r.startedAt)}`, basis: r.verifiedAt, changes: [change("verified", "Checked", r.verifiedAt && day(r.verifiedAt), "Checked now")], run: async () => { await started(d.backups.verify(id)); return "The check was started. The row shows the result."; } }; } },
  { type: "backup.prune", label: "Delete old backups", description: "Follows the rules in the settings", scope: "system.write", target: null, list: "backups", sensitive: true, fields: [], async plan({ d }) { const { retentionDays, keepAtLeast } = (await d.backups.list()).settings; return { label: null, basis: [retentionDays, keepAtLeast], changes: [change("old", "Backups older than", null, `${retentionDays} days`)], warnings: [`The last ${keepAtLeast} always stay.`], run: async () => `${(await d.backups.prune()).removed} were deleted.` }; } },
];
/** Waits a moment, so that what fails at once is still told, and lets the rest go on. */
const started = (work: Promise<unknown>) => { work.catch(() => undefined); return Promise.race([work, new Promise((r) => setTimeout(r, 3000).unref())]); };
const storage: List = {
  resource: "storage", label: "Storage", group: "System", scope: "system.read", description: "What each client stores",
  columns: cols({ client: ["Client"], files: ["Files, MB", "number"], archive: ["Archived logs, MB", "number"], logs: ["Log entries", "number"], limit: ["Limit, GB", "number"] }),
  page: async (d, q) => whole((await d.storage.get()).tenants.map((t) => row(t.id, t.name, { client: t.name, files: mb(t.fileBytes), archive: mb(t.archiveBytes), logs: t.activeLogs, limit: t.limitGb })), q),
};

// ---------------------------------------------------------------- logs
/** The rule of the Console's audit page: only what was done to the platform. What people of a client do stays with the client. */
const audit: List = {
  resource: "audit", label: "Console audit log", group: "System", scope: "audit.read", description: "What was done in the SampBidX console and from here",
  columns: cols({ at: ["When", "date"], who: ["Who"], what: ["What"], client: ["Client"], ip: ["IP address"] }),
  async page(d, q) {
    const c = q.q ? { contains: q.q, mode: "insensitive" as const } : null, where: Prisma.AuditLogWhereInput = { action: { startsWith: "platform." }, ...(q.after ? { id: { lt: BigInt(q.after) } } : {}), ...(c ? { OR: [{ action: { contains: q.q?.replace(/ /g, "_"), mode: "insensitive" } }, { actorEmail: c }] } : {}) };
    const rows = await d.prisma.auditLog.findMany({ where, orderBy: { id: "desc" }, take: q.limit + 1, select: { id: true, at: true, actorEmail: true, action: true, tenantId: true, ip: true } }), items = rows.slice(0, q.limit), tenants = await clientNames(d, items.map((a) => a.tenantId));
    return { items: items.map((a) => { const what = words(a.action.slice("platform.".length)); return row(String(a.id), what, { at: a.at, who: a.actorEmail, what, client: a.tenantId && (tenants.get(a.tenantId) ?? "Removed client"), ip: a.ip }); }), next: rows.length > q.limit ? String(items[items.length - 1].id) : null };
  },
};
const signIns: List = {
  resource: "sign-ins", label: "Console sign-ins", group: "System", scope: "audit.read", description: "The last 100 attempts to sign in to the SampBidX console",
  columns: cols({ at: ["When", "date"], email: ["Email"], success: ["Signed in", "boolean"], reason: ["Reason"], ip: ["IP address"], device: ["Device"] }),
  page: async (d, q) => whole((await d.console.logins()).map((l) => row(l.id, l.email, { at: l.at, email: l.email, success: l.success, reason: l.reason && words(l.reason), ip: l.ip, device: l.userAgent })), q),
};
export const SYSTEM_LISTS = [announcements, team, work, guard, connect, integrations, integrationLog, mails, backups, storage, audit, signIns];
export const SYSTEM_COMMANDS: Command[] = [announce, workCommand, retryMail, ...guardCommands, ...connectCommands, ...backupCommands];
