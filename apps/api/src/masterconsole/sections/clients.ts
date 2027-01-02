import { BadRequestException, NotFoundException } from "@nestjs/common";
import type { Plan, Prisma, Tenant } from "@prisma/client";
import { COUNTRIES, countryName, LIMITS, PAYMENT_STATUSES, type LimitKey } from "@sampbidx/core";
import type { MasterDesk } from "../desk";
import { area, change, cols, date, day, edit, facts, list, mailed, many, num, only, options, paged, part, pick, row, table, text, whole, why, words, yes, type Command, type Field, type List, type Planned, type Row, type Values } from "../kit";

type Org = Tenant & { plan: Plan | null };
export const PHASE: Record<string, string> = { NONE: "No end date", ACTIVE: "Active", EXPIRING: "Expiring", GRACE: "Expired, still open", LOCKED: "Expired, locked" };
const ENDED = ["Expired, still open", "Expired, locked"];
export const countries = COUNTRIES.map((c) => ({ value: c.code, label: c.name }));
const country = (c: string | null | undefined) => (c ? countryName(c) : null);

export async function org(d: MasterDesk, id: string): Promise<Org> {
  const t = await d.prisma.tenant.findUnique({ where: { id }, include: { plan: true } });
  if (!t) throw new NotFoundException("Client not found");
  return t;
}
export const clientNames = async (d: MasterDesk, ids: (string | null)[]) => new Map((await d.prisma.tenant.findMany({ where: { id: { in: ids.filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
const at = (t: Org) => ({ label: t.name, client: { id: t.id, name: t.name } });

// ---------------------------------------------------------------- what the forms show
const details = (t: Org): Values => ({ name: t.name, contactName: t.contactName, contactEmail: t.contactEmail, phone: t.phone, country: t.country, address: t.address });
const DETAILS: Field[] = [text("name", "Company", { required: true }), text("contactName", "Contact person"), text("contactEmail", "Contact email"), text("phone", "Phone"), pick("country", "Country", { options: countries }), area("address", "Address")];
/** What a client may have of each. Requests are left out: their limit stays as the SampBidX console set it. */
const AMOUNTS = LIMITS.filter((l) => l.key !== "rfqsPerMonth"), OPTIONAL = AMOUNTS.filter((l) => l.key !== "users" && l.key !== "storageGb");
const limits = (t: Org): Values => { const own = t.limitOverrides as Partial<Record<LimitKey, number | null>>; return { ...Object.fromEntries(AMOUNTS.map((l) => [l.key, own[l.key] ?? null])), open: OPTIONAL.filter((l) => own[l.key] === null).map((l) => l.key).join(",") }; };
const features = (d: MasterDesk, t: Org): Values => ({ features: d.catalog.booked(t).join(",") });
const agreement = async (d: MasterDesk, id: string): Promise<Values> => { const c = (await d.company.row(id)).commercial; return { price: c.price ?? null, currency: c.currency ?? null, note: c.note ?? null, purchasedAt: day(c.purchasedAt) }; };
const dates = (t: Org): Values => ({ validUntil: day(t.validUntil), trialEndsAt: day(t.trialEndsAt) });

async function clientRows(d: MasterDesk, ids: string[]): Promise<Row[]> {
  const [found, subs] = await Promise.all([d.prisma.tenant.findMany({ where: { id: { in: ids } }, include: { plan: true, _count: { select: { users: { where: { status: "ACTIVE" } } } } } }), d.subscriptions.list()]);
  return Promise.all(ids.map((id) => found.find((t) => t.id === id)).filter((t) => !!t).map(async (t) => {
    const s = subs.items.find((x) => x.id === t.id);
    return row(t.id, t.name, { name: t.name, plan: t.plan?.name, status: words(t.status), subscription: PHASE[s?.phase ?? ""], endsAt: s?.endsAt, users: t._count.users, capacity: d.catalog.limits(t).users, email: t.contactEmail, country: country(t.country), createdAt: t.createdAt },
      { ...details(t), ...limits(t), ...features(d, t), ...(await agreement(d, t.id)), ...dates(t), planId: t.planId });
  }));
}

/** The clients of the Console's list; archived ones, which it keeps on a page of their own, come last. */
const organisations: List = {
  resource: "organisations", label: "Clients", group: "Clients", scope: "clients.read", description: "Every company on SampBidX",
  columns: cols({ name: ["Company"], plan: ["Plan"], status: ["Status", "status"], subscription: ["Subscription", "status"], endsAt: ["Ends", "date"], users: ["Active users", "number"], capacity: ["Users in the plan", "number"], email: ["Contact email"], country: ["Country"], createdAt: ["Registered", "date"] }),
  page: async (d, q) => part([...(await d.console.clients(q.q)), ...(await d.console.clients(q.q, "ARCHIVED"))], q, (x) => clientRows(d, x.map((c) => c.id))),
  async one(d, id) {
    const [c, one, [r]] = await Promise.all([d.console.client(id), d.companies.one(id), clientRows(d, [id])]), a = c.primaryAdmin;
    const invited = a?.invitation ? ({ waiting: "Waiting for an answer", expired: "Expired", withdrawn: "Withdrawn", none: "None" } as Record<string, string>)[a.invitation.state] : null;
    return { row: r, sections: [
      facts("Company", [["Web address", c.slug], ["Contact person", c.contactName], ["Contact email", c.contactEmail], ["Phone", c.phone], ["Country", country(c.country)], ["Address", c.address], ["Tax number", c.taxId], ["Website", c.website], ["Archived", c.archivedAt], ["Archived by", c.archivedBy], ["Reason", c.archiveReason]]),
      facts("Primary Super Admin", [["Name", a?.name], ["Email", a?.email], ["Status", a && words(a.status), "status"], ["Activated", a?.activatedAt], ["Last sign-in", a?.lastLoginAt], ["Invitation", invited, "status"], ["Invitation sent", a?.invitation?.sentAt], ["Sign-ins in 30 days", c.loginsLast30d]]),
      table("Usage", cols({ what: ["What"], used: ["Used", "number"], limit: ["Limit", "number"], percent: ["Used, %", "number"] }), one.meters.filter((m) => m.key !== "rfqsPerMonth").map((m) => ({ what: LIMITS.find((l) => l.key === m.key)?.label ?? m.key, used: Math.round(m.used * 100) / 100, limit: m.limit, percent: m.percent }))),
      facts("Agreement", [["Price", one.commercial.price && `${one.commercial.currency} ${one.commercial.price}`], ["Bought", one.commercial.purchasedAt, "date"], ["Note", one.commercial.note], ["Setup done, %", one.progress.percent]]),
      table("Activity", cols({ at: ["When", "date"], who: ["Who"], what: ["What"] }), c.activity.map((x) => ({ at: x.at, who: x.actorEmail, what: words(x.action.replace("platform.", "")) }))),
    ] };
  },
};

const client = (t: string, label: string, x: Omit<Command, "type" | "label" | "scope" | "target" | "plan" | "fields"> & { fields?: Command["fields"]; scope?: string; plan: (x: Parameters<Command["plan"]>[0], t: Org) => Promise<Omit<Planned, "label" | "client">> }): Command => ({
  ...x, type: `organisation.${t}`, label, scope: x.scope ?? "clients.write", target: "organisations", fields: x.fields ?? [],
  async plan(a) { const o = await org(a.d, a.id); return { ...at(o), ...(await x.plan(a, o)) }; },
});
const open = (r: Values) => r.status !== "Archived";
const STATUS = options(["TRIAL", "ACTIVE", "INACTIVE", "SUSPENDED"]);
const nowEnds = async (d: MasterDesk, t: Org) => (await d.subscription.read(t)).view;
/** A subscription changes only while it still is what the preview showed. */
const subscription = (type: string, label: string, x: { description?: string; sensitive?: boolean; fields: Field[]; when?: Command["when"]; changes: (p: Values, end: Date | null) => Planned["changes"]; warnings?: string[]; run: (a: Parameters<Command["plan"]>[0], end: Date | null) => Promise<unknown> }): Command[] => ["organisations", "subscriptions"].map((target) => ({
  type: target === "organisations" ? `organisation.${type}` : `subscription.${type}`, label, description: x.description, sensitive: x.sensitive, scope: "subscriptions.write", target, fields: x.fields, when: (r) => open(r) && (x.when?.(r, "") ?? true),
  async plan(a) { const t = await org(a.d, a.id), v = await nowEnds(a.d, t); return { ...at(t), basis: [t.status, v.endsAt, v.phase, v.locksAt], changes: x.changes(a.p, v.endsAt), warnings: x.warnings, run: () => x.run(a, v.endsAt) }; },
}));
const ended = (r: Values) => ENDED.includes(String(r.subscription ?? r.phase));
const days = (label: string) => num("days", label, { required: true, min: 1, max: 3650 });

const clientCommands: Command[] = [
  {
    type: "organisation.create", label: "Add a client", description: "Opens the company on a plan and invites its first Super Admin by e-mail", scope: "clients.write", target: null, list: "organisations",
    fields: [text("name", "Company", { required: true }), text("slug", "Web address", { required: true, help: "2 to 40 lowercase letters, numbers or dashes" }), pick("planId", "Plan", { required: true, source: "plans" }), yes("trial", "Start with a trial"), date("validUntil", "Subscription ends", { help: "Leave empty for no end date" }),
      text("adminName", "Super Admin: name", { required: true }), text("adminEmail", "Super Admin: email", { required: true, help: "Gets the invitation" }), text("contactName", "Contact person"), text("contactEmail", "Contact email"), text("phone", "Phone"), pick("country", "Country", { options: countries }), area("address", "Address"), text("taxId", "Tax number"), text("website", "Website")],
    async plan({ d, u, p }) {
      const { adminName, adminEmail, ...b } = p, slug = String(p.slug).toLowerCase(), plan = await d.prisma.plan.findUnique({ where: { id: String(p.planId) } });
      if (!plan || plan.status !== "ACTIVE") throw new BadRequestException("Choose an active plan");
      if (await d.prisma.tenant.findUnique({ where: { slug } })) throw new BadRequestException("This web address is taken");
      if (await d.prisma.user.findUnique({ where: { email: String(adminEmail).trim().toLowerCase() } })) throw new BadRequestException("Someone already uses the Super Admin's email");
      return {
        label: String(p.name), basis: plan.version, changes: [change("name", "Company", null, p.name), change("slug", "Web address", null, slug), change("planId", "Plan", null, plan.name), change("trial", "Trial", null, p.trial ?? false), change("adminEmail", "Invitation goes to", null, adminEmail)],
        async run() { const r = await d.console.createClient(u, { ...b, admin: { name: adminName, email: adminEmail } }); return { client: { id: r.client.id, name: r.client.name }, message: `${r.client.name} was added. ${mailed(r.invitation, "The invitation was handed to the mail server.")}` }; },
      };
    },
  },
  edit({ type: "organisation.update", label: "Edit details", scope: "clients.write", target: "organisations", when: open, fields: DETAILS, read: async (d, id) => { const t = await org(d, id); return { ...at(t), now: details(t) }; },
    save: ({ d, u, id }, next, c) => { const b = only(next, c); return d.console.updateClient(u, id, "country" in b ? { ...b, country: b.country || "" } : b); } }),
  client("status", "Change status", { description: "Suspending or deactivating signs everybody out. Nothing is deleted.", sensitive: true, when: open, fields: [pick("status", "New status", { required: true, options: STATUS }), why()],
    async plan({ d, u, id, p }, t) { if (t.status === p.status) throw new BadRequestException("The client has this status already"); return { basis: t.status, changes: [change("status", "Status", words(t.status), words(String(p.status)))], warnings: ["SUSPENDED", "INACTIVE"].includes(String(p.status)) ? ["Everybody of this client is signed out and cannot sign in until it is active again."] : [], run: () => d.console.updateClient(u, id, p) }; } }),
  client("change-plan", "Change plan", { scope: "subscriptions.write", sensitive: true, when: open, fields: [{ ...pick("planId", "Plan", { required: true, source: "plans" }), from: "f_planId" }, why()],
    async plan({ d, u, id, p }, t) {
      const plan = await d.prisma.plan.findUnique({ where: { id: String(p.planId) } }); if (!plan || plan.status === "ARCHIVED") throw new BadRequestException("Choose an available plan"); if (plan.id === t.planId) throw new BadRequestException("The client has this plan already");
      const all = new Map((await d.catalog.features()).map((f) => [f.key, f.name])), had = d.catalog.booked(t), has = d.catalog.booked({ ...t, plan }), names = (k: string[]) => k.map((x) => all.get(x) ?? x).join(", ").slice(0, 400), lost = had.filter((k) => !has.includes(k)), won = has.filter((k) => !had.includes(k));
      return { basis: [t.planId, plan.version], changes: [change("planId", "Plan", t.plan?.name, plan.name)], warnings: [...(lost.length ? [`No longer included: ${names(lost)}`] : []), ...(won.length ? [`New: ${names(won)}`] : [])], run: () => d.console.updateClient(u, id, p) };
    } }),
  edit({ type: "organisation.dates", label: "Set end dates", description: "Sets the dates exactly. To add time, use Extend or Renew.", scope: "subscriptions.write", target: "organisations", when: open, fields: [date("validUntil", "Subscription ends"), date("trialEndsAt", "Trial ends")], extra: [why()],
    read: async (d, id) => { const t = await org(d, id); return { ...at(t), now: dates(t) }; }, save: ({ d, u, id, p }, next, c) => d.console.updateClient(u, id, { ...only(next, c), reason: p.reason }) }),
  edit({ type: "organisation.features", label: "Choose features", description: "What this client has on top of its plan, or without it", scope: "features.write", target: "organisations", sensitive: true, when: open, fields: (c) => [many("features", "Features", { options: c.features })], extra: [why()],
    read: async (d, id) => { const t = await org(d, id); return { ...at(t), now: features(d, t) }; },
    async save({ d, u, id, p }, next) { const t = await org(d, id), want = list(next.features), plan = t.plan?.features ?? [], had = d.catalog.booked(t); return d.console.updateClient(u, id, { extraFeatures: [...new Set([...t.extraFeatures.filter((k) => want.includes(k)), ...want.filter((k) => !plan.includes(k) && !had.includes(k))])], removedFeatures: [...new Set([...t.removedFeatures.filter((k) => !want.includes(k)), ...had.filter((k) => !want.includes(k))])], reason: p.reason }); },
    warn: (_x, next) => (list(next.features).includes("users") ? [] : ["Managing its own people is part of every company and stays."]) }),
  edit({ type: "organisation.limits", label: "Set limits", description: "An empty field follows the plan", scope: "subscriptions.write", target: "organisations", when: open,
    fields: [...AMOUNTS.map((l) => num(l.key, l.label, { help: l.hint?.slice(0, 300), min: l.key === "users" || l.key === "superAdmins" ? 1 : 0 })), many("open", "Without a limit", { options: OPTIONAL.map((l) => ({ value: l.key, label: l.label })), help: "Also lifts the limit of the plan" })],
    read: async (d, id) => { const t = await org(d, id); return { ...at(t), now: limits(t) }; },
    async save({ d, u, id }, next, c) {
      const own = (await org(d, id)).limitOverrides as Record<string, number | null>, free = list(next.open);
      if (c.some((k) => k === "users" || k === "storageGb")) await d.console.updateClient(u, id, { limitOverrides: Object.fromEntries(["users", "storageGb"].filter((k) => next[k] !== null).map((k) => [k, next[k]])) });
      if (c.some((k) => k !== "users" && k !== "storageGb")) await d.companies.limits(u, id, { ...("rfqsPerMonth" in own ? { rfqsPerMonth: own.rfqsPerMonth } : {}), ...Object.fromEntries(OPTIONAL.filter((l) => free.includes(l.key) || next[l.key] !== null).map((l) => [l.key, free.includes(l.key) ? null : next[l.key]])) });
    } }),
  edit({ type: "organisation.agreement", label: "Edit agreement", description: "Price, purchase date and the note the company can read", scope: "subscriptions.write", target: "organisations", fields: [text("price", "Price", { help: "Empty: the price of the plan" }), text("currency", "Currency", { help: "Three letters, such as USD" }), date("purchasedAt", "Bought on"), area("note", "Agreement")],
    read: async (d, id) => ({ ...at(await org(d, id)), now: await agreement(d, id) }), save: ({ d, u, id }, n) => d.companies.commercial(u, id, { price: n.price || null, currency: n.currency || null, note: n.note ?? "", purchasedAt: n.purchasedAt || null }) }),
  client("invite", "Send the invitation again", { description: "A new link for the primary Super Admin. The old one stops working.", when: open,
    async plan({ d, u, id }, t) { const a = t.primaryAdminId ? await d.prisma.user.findUnique({ where: { id: t.primaryAdminId } }) : null; if (!a) throw new BadRequestException("This client has no primary Super Admin"); if (a.activatedAt) throw new BadRequestException("The Super Admin has activated the account already"); return { basis: a.updatedAt, changes: [change("email", "Invitation goes to", null, a.email)], run: async () => mailed(await d.console.resendPrimaryInvitation(u, id), "The invitation was handed to the mail server.") }; } }),
  client("reset-password", "Send a password link", { description: "The primary Super Admin gets a link to choose a new password", sensitive: true, when: open,
    async plan({ d, u, id }, t) { const a = t.primaryAdminId ? await d.prisma.user.findUnique({ where: { id: t.primaryAdminId } }) : null; if (!a) throw new BadRequestException("This client has no primary Super Admin"); return { basis: a.id, changes: [change("email", "Link goes to", null, a.email)], run: async () => mailed((await d.console.resetPrimaryPassword(u, id)).link) }; } }),
  client("message", "Send a message", { description: "In SampBidX and by e-mail", fields: [text("title", "Title", { required: true }), area("body", "Message", { required: true }), yes("everyone", "To everybody of the company", { help: "Otherwise only to its Super Admins" })],
    plan: async ({ d, u, id, p }) => ({ basis: null, changes: [change("title", "Title", null, p.title), change("body", "Message", null, p.body), change("everyone", "To", null, p.everyone ? "Everybody" : "Super Admins")], run: async () => { await d.subscriptions.message(u, id, p); } }) }),
  client("archive", "Archive", { description: "Nobody can sign in any more. Everything is kept and can be restored.", sensitive: true, when: open, fields: [why(true)], plan: async ({ d, u, id, p }, t) => ({ basis: t.status, changes: [change("status", "Status", words(t.status), "Archived")], warnings: ["Everybody of this client is signed out. Nothing is deleted."], run: async () => { await d.console.archiveClient(u, id, p); } }) }),
  client("restore", "Restore", { sensitive: true, when: (r) => !open(r), plan: async ({ d, u, id }, t) => { if (t.status !== "ARCHIVED") throw new BadRequestException("This client is not archived"); return { basis: t.status, changes: [change("status", "Status", "Archived", words(t.statusBeforeArchive ?? "ACTIVE"))], run: async () => { await d.console.restoreClient(u, id); } }; } }),
  ...subscription("extend", "Extend", { description: "Adds days to the end date", fields: [days("Days to add"), why()], when: (r) => !!r.endsAt, changes: (p, end) => [change("endsAt", "Ends", day(end), end && day(new Date(Math.max(+end, Date.now()) + Number(p.days) * 86400_000)))], run: ({ d, u, id, p }, seenEnd) => d.subscriptions.extend(u, id, { ...p, seenEnd }) }),
  ...subscription("renew", "Renew", { description: "One more period of the plan, or up to a date. A trial becomes a paid subscription.", sensitive: true, fields: [date("until", "New end date", { help: "Empty: one more period of the plan" }), why()], changes: (p, end) => [change("endsAt", "Ends", day(end), p.until ?? "One more period of the plan")], run: ({ d, u, id, p }, seenEnd) => d.subscriptions.renew(u, id, { ...p, seenEnd }) }),
  ...subscription("trial", "Change the trial", { description: "How long the trial still runs, counted from today", when: (r) => r.status === "Trial", fields: [days("Days from today"), why()], changes: (p, end) => [change("endsAt", "Trial ends", day(end), day(new Date(Date.now() + Number(p.days) * 86400_000)))], run: ({ d, u, id, p }, seenEnd) => d.subscriptions.trial(u, id, { ...p, seenEnd }) }),
  ...subscription("unlock", "Open for some days", { description: "Opens an ended subscription without changing its end date", when: ended, fields: [num("days", "Days", { required: true, min: 1, max: 365 }), why()], changes: (p) => [change("locksAt", "Locks on", null, day(new Date(Date.now() + Number(p.days) * 86400_000)))], run: ({ d, u, id, p }) => d.subscriptions.unlock(u, id, p) }),
  ...subscription("lock", "Lock now", { description: "Ends the days of grace", sensitive: true, when: (r) => (r.subscription ?? r.phase) === "Expired, still open", fields: [why()], changes: () => [change("locksAt", "Workspaces", "Open", "Locked")], warnings: ["The people of this client can no longer work until the subscription is renewed."], run: ({ d, u, id, p }) => d.subscriptions.lock(u, id, p) }),
];

// ---------------------------------------------------------------- subscriptions
type Rules = { reminderDays?: number[]; graceDays?: number; lockMode?: string; email?: boolean; inApp?: boolean; emailTeamReminders?: boolean; supportChatUrl?: string; wording?: object };
const YES = [{ value: "yes", label: "Yes" }, { value: "no", label: "No" }], tri = (v: boolean | undefined) => (v === undefined ? null : v ? "yes" : "no");
const LOCK = [{ value: "READ_ONLY", label: "People can still read" }, { value: "FULL", label: "Closed completely" }];
const ownRules = (o: Rules): Values => ({ reminderDays: o.reminderDays?.join(", ") ?? null, graceDays: o.graceDays ?? null, lockMode: o.lockMode ?? null, email: tri(o.email), inApp: tri(o.inApp), emailTeamReminders: tri(o.emailTeamReminders), supportChatUrl: o.supportChatUrl ?? null });
export const numbers = (v: unknown) => String(v ?? "").split(/[\s,;]+/).filter(Boolean).map((x) => { if (!/^\d+$/.test(x)) throw new BadRequestException("Enter whole numbers, separated by commas"); return Number(x); });
const subscriptions: List = {
  resource: "subscriptions", label: "Subscriptions", group: "Clients", scope: "subscriptions.read", description: "End dates, trials and locks, the next one to end first",
  columns: cols({ client: ["Client"], plan: ["Plan"], status: ["Status", "status"], phase: ["Subscription", "status"], endsAt: ["Ends", "date"], daysLeft: ["Days left", "number"], locksAt: ["Locks", "date"], own: ["Own rules", "boolean"], request: ["Asked for"], notice: ["Last notice", "date"] }),
  page: async (d, q) => whole((await d.subscriptions.list()).items.filter((t) => t.status !== "ARCHIVED").map((t) => row(t.id, t.name, { client: t.name, plan: t.plan?.name, status: words(t.status), phase: PHASE[t.phase], endsAt: t.endsAt, daysLeft: t.daysLeft, locksAt: t.locksAt, own: Object.keys(t.overrides).length > 0, request: t.renewalTicket ? "Renewal" : t.quotationTicket ? "Quotation" : null, notice: t.lastNotice?.at }, ownRules(t.overrides as Rules))), q),
};
const clientRules = edit({ type: "subscription.client-rules", label: "Own rules of this client", description: "An empty field follows the rules for everybody", scope: "subscriptions.write", target: "subscriptions",
  fields: [text("reminderDays", "Remind this many days before", { help: "Separated by commas, such as 30, 14, 7, 1" }), num("graceDays", "Days of grace", { min: 0, max: 365 }), pick("lockMode", "After that", { options: LOCK }), pick("email", "Notices by e-mail", { options: YES }), pick("inApp", "Notices in SampBidX", { options: YES }), pick("emailTeamReminders", "Reminders to the whole team by e-mail", { options: YES }), text("supportChatUrl", "Address of the support chat")],
  async read(d, id) { const t = await org(d, id), o = ((await d.subscription.read(t)).state?.overrides ?? {}) as Rules; return { ...at(t), basis: o, now: ownRules(o) }; },
  async save({ d, u, id }, n) { const { wording } = ((await d.subscription.read(await org(d, id))).state?.overrides ?? {}) as Rules, b = (k: string) => (n[k] ? { [k]: n[k] === "yes" } : {}); return d.subscriptions.setClientRules(u, id, { ...(wording ? { wording } : {}), ...(n.reminderDays ? { reminderDays: numbers(n.reminderDays) } : {}), ...(n.graceDays !== null ? { graceDays: n.graceDays } : {}), ...(n.lockMode ? { lockMode: n.lockMode } : {}), ...b("email"), ...b("inApp"), ...b("emailTeamReminders"), ...(n.supportChatUrl ? { supportChatUrl: n.supportChatUrl } : {}) }); } });

// ---------------------------------------------------------------- payments
const PAID = options(PAYMENT_STATUSES);
const payments: List = {
  resource: "payments", label: "Payments", group: "Clients", scope: "subscriptions.read", description: "Invoices of the SampBidX subscriptions",
  columns: cols({ number: ["Number"], client: ["Client"], plan: ["For"], total: ["Total"], status: ["Status", "status"], issuedAt: ["Issued", "date"], dueAt: ["Due", "date"], paidAt: ["Paid", "date"], method: ["Method"], reference: ["Reference"] }),
  async page(d, q) {
    const c = q.q ? { contains: q.q, mode: "insensitive" as const } : null, of = c ? (await d.prisma.tenant.findMany({ where: { name: c }, select: { id: true } })).map((t) => t.id) : [], where: Prisma.SubscriptionPaymentWhereInput = c ? { OR: [{ number: c }, { planName: c }, { reference: c }, { tenantId: { in: of } }] } : {};
    return paged(q, () => d.prisma.subscriptionPayment.count({ where }), (x) => d.prisma.subscriptionPayment.findMany({ where, orderBy: [{ issuedAt: "desc" }, { id: "asc" }], ...x }), async (l) => { const names = await clientNames(d, l.map((p) => p.tenantId)); return l.map((p) => row(p.id, p.number, { number: p.number, client: names.get(p.tenantId) ?? "Removed client", plan: p.planName, total: `${p.currency} ${p.total.toFixed(2)}`, status: words(p.status), issuedAt: p.issuedAt, dueAt: p.dueAt, paidAt: p.paidAt, method: p.method, reference: p.reference }, { status: p.status, paidAt: day(p.paidAt), method: p.method, reference: p.reference })); });
  },
};
const paymentCommands: Command[] = [
  { type: "payment.create", label: "Add a payment", description: "Writes an invoice and tells the Super Admins of the client", scope: "subscriptions.write", target: null, list: "payments", sensitive: true,
    fields: [pick("client", "Client", { required: true, source: "organisations" }), text("planName", "What is paid for", { required: true }), text("amount", "Amount", { required: true, help: "Such as 499 or 499.00" }), text("currency", "Currency", { required: true, help: "Three letters, such as USD" }), text("taxLabel", "Name of the tax"), text("taxAmount", "Tax"), date("periodFrom", "Period from"), date("periodTo", "Period to"), date("issuedAt", "Issued on"), date("dueAt", "Due on"), yes("paid", "Paid already"), date("paidAt", "Paid on"), text("method", "Method"), text("reference", "Reference"), area("description", "Description")],
    async plan({ d, u, p }) { const { client: id, ...b } = p, t = await org(d, String(id)); return { ...at(t), basis: null, changes: [change("client", "Client", null, t.name), change("planName", "For", null, p.planName), change("amount", "Amount", null, `${p.currency} ${p.amount}`), change("paid", "Paid", null, p.paid ?? false)], run: async () => `Payment ${(await d.companies.addPayment(u, t.id, b)).number} was added.` }; } },
  edit({ type: "payment.status", label: "Change payment", description: "Amounts never change afterwards: cancel the invoice and write a new one", scope: "subscriptions.write", target: "payments", sensitive: true, fields: [pick("status", "Status", { required: true, options: PAID }), date("paidAt", "Paid on"), text("method", "Method"), text("reference", "Reference")],
    async read(d, id) { const p = await d.prisma.subscriptionPayment.findUnique({ where: { id } }); if (!p) throw new NotFoundException("Payment not found"); const name = (await clientNames(d, [p.tenantId])).get(p.tenantId); return { label: p.number, client: name ? { id: p.tenantId, name } : null, now: { status: p.status, paidAt: day(p.paidAt), method: p.method, reference: p.reference } }; },
    save: async ({ d, u, id }, n) => { const p = await d.prisma.subscriptionPayment.findUniqueOrThrow({ where: { id } }); await d.companies.setPayment(u, p.tenantId, id, { status: n.status, paidAt: n.paidAt || null, method: n.method || null, reference: n.reference || null }); } }),
];

// ---------------------------------------------------------------- requests for new companies
const registrations: List = {
  resource: "registrations", label: "New company requests", group: "Clients", scope: "registrations.read", description: "The newest 200, as in the SampBidX console",
  columns: cols({ ref: ["Number"], company: ["Company"], name: ["Name"], email: ["Email"], phone: ["Phone"], country: ["Country"], status: ["Status", "status"], source: ["Came from"], createdAt: ["Received", "date"], decidedAt: ["Decided", "date"] }),
  page: async (d, q) => whole((await d.registrations.list(undefined, q.q)).map(registration), q, false),
  async one(d, id) {
    const r = (await d.registrations.list()).find((x) => x.id === id); if (!r) throw new NotFoundException("Request not found");
    const said = Object.entries((r.data ?? {}) as Record<string, unknown>).filter(([k, v]) => ["string", "number", "boolean"].includes(typeof v) && !/pass|secret|token|code|sub$/i.test(k)).map(([k, v]) => [words(k.replace(/([A-Z])/g, " $1")), v as string] as [string, string]);
    return { row: registration(r), sections: [facts("Request", [["Email confirmed", r.emailVerifiedAt], ["Opened by itself", r.automatic], ["Decision note", r.decisionNote], ["Plan", r.client?.plan], ["Client status", r.client && words(r.client.status), "status"], ["Trial ends", r.client?.trialEndsAt], ["Welcome e-mail", r.welcomeEmail && words(r.welcomeEmail.status), "status"]]), facts("Answers in the form", said)] };
  },
};
const registration = (r: Awaited<ReturnType<MasterDesk["registrations"]["list"]>>[number]) => row(r.id, `${r.ref} ${r.companyName ?? r.name}`, { ref: r.ref, company: r.companyName, name: r.name, email: r.email, phone: r.phone, country: country(r.country), status: words(r.status), source: words(r.source), createdAt: r.createdAt, decidedAt: r.decidedAt });
const request = async (d: MasterDesk, id: string, waiting = true) => { const r = await d.prisma.registration.findUnique({ where: { id } }); if (!r || (waiting && r.status !== "PENDING_APPROVAL")) throw new NotFoundException("This request is not waiting for approval"); return r; };
const waits = (r: Values) => r.status === "Pending approval";
const registrationCommands: Command[] = [
  { type: "registration.approve", label: "Approve", description: "Opens the company on a plan and tells the person by e-mail", scope: "registrations.write", target: "registrations", sensitive: true, when: waits, fields: [pick("planId", "Plan", { required: true, source: "plans" }), text("slug", "Web address", { required: true, help: "2 to 40 lowercase letters, numbers or dashes" }), yes("trial", "Start with a trial"), text("note", "Note")],
    async plan({ d, u, id, p }) { const r = await request(d, id), plan = await d.prisma.plan.findUnique({ where: { id: String(p.planId) } }); if (!plan || plan.status !== "ACTIVE") throw new BadRequestException("Choose an active plan"); if (await d.prisma.tenant.findUnique({ where: { slug: String(p.slug).toLowerCase() } })) throw new BadRequestException("This web address is taken"); return { label: r.ref, basis: r.status, changes: [change("status", "Status", "Pending approval", "Approved"), change("planId", "Plan", null, plan.name), change("trial", "Trial", null, p.trial ?? false), change("email", "E-mail goes to", null, r.email)], run: async () => { const x = await d.registrations.approve(u, id, { ...p, trial: p.trial ?? false }); return { client: { id: x.client.id, name: x.client.name }, message: `${x.client.name} was opened. ${x.emailed ? "The e-mail was handed to the mail server." : "The e-mail could not be sent. Check the mail settings of SampBidX, then send the invitation again."}` }; } }; } },
  { type: "registration.reject", label: "Reject", scope: "registrations.write", target: "registrations", sensitive: true, when: waits, fields: [text("note", "Reason", { required: true })], async plan({ d, u, id, p }) { const r = await request(d, id); return { label: r.ref, basis: r.status, changes: [change("status", "Status", "Pending approval", "Rejected")], run: async () => { await d.registrations.reject(u, id, p); } }; } },
  { type: "registration.welcome", label: "Send the welcome e-mail again", description: "For free accounts that opened by themselves", scope: "registrations.write", target: "registrations", when: (r) => r.status === "Approved", fields: [], async plan({ d, u, id }) { const r = await request(d, id, false); if (r.status !== "APPROVED" || !r.userId || r.decidedById || r.invitationId) throw new BadRequestException("This is not a free account that opened by itself"); return { label: r.ref, basis: r.status, changes: [change("email", "E-mail goes to", null, r.email)], run: async () => { await d.registrations.welcomeAgain(u, id); } }; } },
];

export const CLIENT_LISTS: List[] = [organisations, subscriptions, payments, registrations];
export const CLIENT_COMMANDS: Command[] = [...clientCommands, clientRules, ...paymentCommands, ...registrationCommands];
