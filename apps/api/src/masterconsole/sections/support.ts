import { BadRequestException, NotFoundException } from "@nestjs/common";
import type { Prisma, SupportTicket } from "@prisma/client";
import { countryName } from "@sampbidx/core";
import { COMPANY_REQUESTS } from "../../company/company.controller";
import { QUOTATION_SUBJECT, RENEWAL_SUBJECT } from "../../subscription/subscription.service";
import type { MasterDesk } from "../desk";
import { area, change, cols, edit, facts, messages, options, paged, pick, pieces, row, text, whole, words, yes, type Command, type List, type Values } from "../kit";
import { clientNames } from "./clients";

// ---------------------------------------------------------------- what clients ask about their account
const OFFERS = [RENEWAL_SUBJECT, QUOTATION_SUBJECT], ASKED: string[] = Object.values(COMPANY_REQUESTS);
/** What clients ask the SampBidX team about their account. Their support chats live in SampConnect, older tickets only in the download of the Console. */
export const REQUESTS: Prisma.SupportTicketWhereInput = { category: "BILLING", subject: { in: [...OFFERS, ...ASKED] } };
export const DONE = ["RESOLVED", "CLOSED"];
async function ticketRows(d: MasterDesk, rows: SupportTicket[]) {
  const [tenants, people] = await Promise.all([clientNames(d, rows.map((t) => t.tenantId)), d.prisma.user.findMany({ where: { id: { in: rows.map((t) => t.createdById) } }, select: { id: true, name: true } })]);
  return rows.map((t) => row(t.id, `${t.number} ${t.subject}`, { number: t.number, subject: t.subject, client: tenants.get(t.tenantId) ?? "Removed client", raisedBy: people.find((p) => p.id === t.createdById)?.name ?? "Former user", priority: words(t.priority), status: words(t.status), createdAt: t.createdAt, lastMessageAt: t.lastMessageAt, resolvedAt: t.resolvedAt }));
}
const ticket = async (d: MasterDesk, id: string) => { const t = await d.prisma.supportTicket.findFirst({ where: { AND: [{ id }, REQUESTS] } }); if (!t) throw new NotFoundException("Request not found"); return t; };
const tickets: List = {
  resource: "tickets", label: "Account requests", group: "Support", scope: "tickets.read", description: "What clients ask about plans, limits, renewals and quotations. Support chats are in SampConnect.",
  columns: cols({ number: ["Number", "number"], subject: ["Subject"], client: ["Client"], raisedBy: ["From"], priority: ["Priority"], status: ["Status", "status"], createdAt: ["Sent", "date"], lastMessageAt: ["Last message", "date"], resolvedAt: ["Resolved", "date"] }),
  async page(d, q) {
    const c = q.q ? { contains: q.q, mode: "insensitive" as const } : null, clients = c ? (await d.prisma.tenant.findMany({ where: { name: c }, select: { id: true } })).map((t) => t.id) : [];
    const where: Prisma.SupportTicketWhereInput = { AND: [REQUESTS, c ? { OR: [{ subject: c }, { tenantId: { in: clients } }] } : {}] };
    return paged(q, () => d.prisma.supportTicket.count({ where }), (x) => d.prisma.supportTicket.findMany({ where, orderBy: { number: "desc" }, ...x }), (l) => ticketRows(d, l));
  },
  async one(d, id) {
    const t = await ticket(d, id), [[r], m] = await Promise.all([ticketRows(d, [t]), d.prisma.supportMessage.findMany({ where: { ticketId: id, system: false, NOT: { body: { startsWith: "status:" } } }, orderBy: { createdAt: "asc" } })]);
    return { row: r, sections: [messages("Messages", m.map((x) => ({ who: x.fromConsole ? "SampBidX team" : String(r.fields.raisedBy), at: x.createdAt, text: x.body })))] };
  },
};
const openTicket = (r: Values) => !DONE.map(words).includes(String(r.status));
const ticketCommands: Command[] = [
  { type: "ticket.answer", label: "Answer", description: "Sends the answer and closes the request", scope: "tickets.write", target: "tickets", when: (r) => ASKED.includes(String(r.subject)), fields: [area("text", "Answer", { required: true })],
    async plan({ d, u, id, p }) { const t = await ticket(d, id); if (!ASKED.includes(t.subject)) throw new BadRequestException("Renew the subscription or mark the request as done"); return { label: `${t.number} ${t.subject}`, basis: t.updatedAt, changes: [change("text", "Answer", null, p.text), change("status", "Status", words(t.status), "Resolved")], run: async () => { await d.companies.answer(u, t.tenantId, id, p); } }; } },
  { type: "ticket.done", label: "Mark as done", description: "For renewals and quotations. A renewal also closes by itself when you renew.", scope: "tickets.write", target: "tickets", when: (r) => OFFERS.includes(String(r.subject)) && openTicket(r), fields: [],
    async plan({ d, u, id }) { const t = await ticket(d, id); return { label: `${t.number} ${t.subject}`, basis: t.updatedAt, changes: [change("status", "Status", words(t.status), "Resolved")], run: async () => { await d.subscriptions.done(u, id); } }; } },
];

// ---------------------------------------------------------------- website enquiries
type Enquiry = Awaited<ReturnType<MasterDesk["site"]["listEnquiries"]>>["items"][number];
const STATUS = options(["NEW", "OPEN", "DONE", "SPAM"]);
const enquiryRow = (e: Enquiry) => row(e.id, `${e.ref} ${e.name}`, { ref: e.ref, name: e.name, company: e.company, email: e.email, phone: e.phone, country: e.country && countryName(e.country), kind: words(e.kind), subject: e.subject, message: e.message, status: words(e.status), source: e.source, createdAt: e.createdAt }, { status: e.status, note: e.note });
const enquiryColumns = cols({ ref: ["Number"], name: ["Name"], company: ["Company"], email: ["Email"], phone: ["Phone"], country: ["Country"], kind: ["Kind"], subject: ["Subject"], message: ["Message"], status: ["Status", "status"], source: ["Came from"], createdAt: ["Received", "date"] });
const enquiryList = (resource: string, label: string, description: string, status?: string): List => ({ resource, label, description, group: "Support", scope: "enquiries.read", columns: enquiryColumns, page: (d, q) => pieces(q, 25, (page) => d.site.listEnquiries({ status, q: q.q, page: String(page) }), (l) => l.map(enquiryRow)) });
const enquiry = async (d: MasterDesk, id: string) => { const e = await d.prisma.siteEnquiry.findUnique({ where: { id } }); if (!e) throw new NotFoundException("This enquiry was not found"); return e; };
const enquiryCommands = ["enquiries", "spam"].flatMap((target): Command[] => {
  const t = target === "spam" ? "spam" : "enquiry";
  return [
    edit({ type: `${t}.update`, label: "Change status or note", scope: "enquiries.write", target, fields: [pick("status", "Status", { required: true, options: STATUS }), area("note", "Note", { help: "Only for the team" })], read: async (d, id) => { const e = await enquiry(d, id); return { label: e.name, now: { status: e.status, note: e.note } }; }, save: async ({ d, u, id }, n, c) => { await d.site.handle(u, id, { ...(c.includes("status") ? { status: n.status } : {}), ...(c.includes("note") ? { note: n.note ?? "" } : {}) }); } }),
    ...(target === "spam" ? [] : [{ type: "enquiry.send", label: "Send to the support address again", scope: "enquiries.write", target, fields: [], plan: async ({ d, u, id }) => { const e = await enquiry(d, id); return { label: e.name, basis: null, changes: [change("email", "E-mail", null, "To the support address")], run: async () => { await d.site.sendAgain(u, id); } }; } } satisfies Command]),
    { type: `${t}.delete`, label: "Delete", scope: "enquiries.write", target, sensitive: true, fields: [], async plan({ d, u, id }) { const e = await enquiry(d, id); return { label: e.name, basis: e.status, changes: [change("name", "Enquiry", e.name, null)], warnings: ["The enquiry and its files are deleted and cannot be brought back."], run: async () => { await d.site.dropEnquiry(u, id); } }; } },
  ];
});

// ---------------------------------------------------------------- feedback
const names = async (d: MasterDesk) => { const { config: x } = await d.feedback.read(), of = (l: { key: string; name: string }[]) => (k: string | null) => (k ? l.find((i) => i.key === k)?.name ?? words(k) : null); return { status: of(x.statuses), priority: of(x.priorities), category: of(x.categories) }; };
type Said = Awaited<ReturnType<MasterDesk["feedback"]["list"]>>["rows"][number];
const feedbackRow = (f: Said, n: Awaited<ReturnType<typeof names>>) => row(f.id, `${f.ref} ${f.title}`, { ref: f.ref, title: f.title, client: f.company.name, author: f.author?.name ?? "Anonymous", category: n.category(f.category), priority: n.priority(f.priority), rating: f.rating, status: n.status(f.status), assignee: f.assignee?.name, topic: f.topic?.title, createdAt: f.createdAt }, { status: f.status, priority: f.priority, topicId: f.topic?.id ?? null });
const feedbackList = (resource: string, label: string, description: string, archived: boolean): List => ({
  resource, label, description, group: "Support", scope: "feedback.read",
  columns: cols({ ref: ["Number"], title: ["Title"], client: ["Client"], author: ["From"], category: ["Category"], priority: ["Priority"], rating: ["Rating", "number"], status: ["Status", "status"], assignee: ["Looked after by"], topic: ["Topic"], createdAt: ["Received", "date"] }),
  async page(d, q, u) { const n = await names(d); return pieces(q, 100, async (page) => { const r = await d.feedback.list(u, { ...(q.q ? { q: q.q } : {}), ...(archived ? { archived: "1" } : {}), page: String(page), size: "100" }); return { total: r.total, items: r.rows }; }, (l) => l.map((f) => feedbackRow(f, n))); },
  async one(d, id, u) {
    const [f, n] = await Promise.all([d.feedback.one(u, id), names(d)]), answers = (Array.isArray(f.answers) ? f.answers : []) as { label?: string; value?: unknown }[];
    return { row: feedbackRow(f, n), sections: [
      facts("Feedback", [["About", f.subject], ["Module", f.module], ["Text", f.description], ["Workspace", f.workspace], ["Email", f.author?.email], ["Answer", f.resolution], ["Solved", f.resolvedAt], ["Files", f.files.length || null]]),
      facts("Answers in the form", answers.filter((a) => a.label).map((a) => [String(a.label), Array.isArray(a.value) ? a.value.join(", ") : String(a.value ?? "")])),
      messages("History", f.entries.map((e) => { const x = e.details as { to?: string | null }; return { who: e.by ?? (e.side === "TEAM" ? "SampBidX team" : "User"), at: e.at, text: e.text || (e.kind === "STATUS" ? `Status: ${n.status(x.to ?? null)}` : e.kind === "PRIORITY" ? `Priority: ${n.priority(x.to ?? null) ?? "none"}` : words(e.kind)), note: e.internal }; })),
    ] };
  },
});
const said = async (d: MasterDesk, id: string) => { const f = await d.prisma.feedback.findUnique({ where: { id }, include: { topic: true } }); if (!f) throw new NotFoundException("This feedback was not found"); return { f, label: `${f.ref} ${f.title}` }; };
const shelf = (type: string, label: string, on: boolean): Command => ({ type: `feedback.${type}`, label, scope: "feedback.write", target: on ? "feedback" : "feedback-archive", fields: [], async plan({ d, u, id }) { const { f, label: l } = await said(d, id); return { label: l, basis: f.version, changes: [change("archived", "Archived", !!f.archivedAt, on)], run: async () => { await (on ? d.feedback.archive(u, id) : d.feedback.restore(u, id)); } }; } });
const feedbackCommands: Command[] = [
  edit({ type: "feedback.update", label: "Change priority", scope: "feedback.write", target: "feedback", fields: (c) => [pick("priority", "Priority", { options: c.feedbackPriorities })],
    read: async (d, id) => { const { f, label } = await said(d, id); return { label, basis: f.version, now: { priority: f.priority } }; }, save: async ({ d, u, id }, n) => { const { f } = await said(d, id); await d.feedback.change(u, id, { version: f.version, priority: n.priority || null }); } }),
  { type: "feedback.status", label: "Change status", description: "The person hears about it. To solve, reject or ask something, write a message too.", scope: "feedback.write", target: "feedback", fields: (c) => [pick("status", "New status", { required: true, options: c.feedbackStatuses }), area("message", "Message to the person")],
    async plan({ d, u, id, p }) { const { f, label } = await said(d, id), n = await names(d); if (f.status === p.status) throw new BadRequestException("It has this status already"); return { label, basis: f.version, changes: [change("status", "Status", n.status(f.status), n.status(String(p.status))), ...(p.message ? [change("message", "Message", null, p.message)] : [])], run: async () => { await d.feedback.change(u, id, { version: f.version, status: p.status, message: p.message ?? "" }); } }; } },
  { type: "feedback.message", label: "Write to the person", scope: "feedback.write", target: "feedback", fields: [area("text", "Message", { required: true }), yes("ask", "Ask for an answer", { help: "The feedback waits until the person replies" })], async plan({ d, u, id, p }) { const { label } = await said(d, id); return { label, basis: null, changes: [change("text", "Message", null, p.text)], run: async () => { await d.feedback.message(u, id, p); } }; } },
  { type: "feedback.note", label: "Add a note", description: "Only for the team", scope: "feedback.write", target: "feedback", fields: [area("text", "Note", { required: true })], async plan({ d, u, id, p }) { const { label } = await said(d, id); return { label, basis: null, changes: [change("text", "Note", null, p.text)], run: async () => { await d.feedback.note(u, id, p); } }; } },
  edit({ type: "feedback.topic", label: "Put under a topic", scope: "feedback.write", target: "feedback", fields: (c) => [pick("topicId", "Topic", { options: c.feedbackTopics })], read: async (d, id) => { const { f, label } = await said(d, id); return { label, now: { topicId: f.topicId } }; }, save: async ({ d, u, id }, n) => { await d.feedback.link(u, id, { topicId: n.topicId ? String(n.topicId) : null }); } }),
  shelf("archive", "Archive", true), shelf("restore", "Take out of the archive", false),
];

// ---------------------------------------------------------------- topics
const KIND = options({ IMPROVEMENT: "Improvement", FIX: "Repair", GROUP: "Group" }), STATE = options(["OPEN", "PLANNED", "IN_PROGRESS", "DONE", "DROPPED"]), label = (o: typeof KIND, v: string) => o.find((x) => x.value === v)?.label ?? v;
const TOPIC = [text("title", "Title", { required: true }), pick("kind", "Kind", { required: true, options: KIND }), pick("state", "State", { required: true, options: STATE }), area("text", "Text"), text("link", "Link"), text("targetVersion", "Planned for version")];
type Topic = { title: string; kind: string; state: string; text: string | null; link: string | null; targetVersion: string | null };
const topicForm = (t: Topic): Values => ({ title: t.title, kind: t.kind, state: t.state, text: t.text, link: t.link, targetVersion: t.targetVersion });
const topic = async (d: MasterDesk, id: string) => { const t = await d.prisma.feedbackTopic.findUnique({ where: { id } }); if (!t) throw new NotFoundException("This entry was not found"); return t; };
const topics: List = {
  resource: "feedback-topics", label: "Feedback topics", group: "Support", scope: "feedback.read", description: "Improvements and repairs that several people ask for",
  columns: cols({ title: ["Topic"], kind: ["Kind"], state: ["State", "status"], count: ["Feedback", "number"], open: ["Still open", "number"], clients: ["Clients", "number"], version: ["Planned for"], updatedAt: ["Changed", "date"] }),
  page: async (d, q) => whole((await d.feedback.topics()).map((t) => row(t.id, t.title, { title: t.title, kind: label(KIND, t.kind), state: label(STATE, t.state), count: t.count, open: t.open, clients: t.companies, version: t.targetVersion, updatedAt: t.updatedAt }, topicForm(t))), q),
};
const topicCommands: Command[] = [
  { type: "feedback-topic.create", label: "Add a topic", scope: "feedback.write", target: null, list: "feedback-topics", fields: TOPIC, plan: async ({ d, u, p }) => ({ label: String(p.title), basis: null, changes: [change("title", "Topic", null, p.title)], run: async () => { await d.feedback.addTopic(u, p); } }) },
  edit({ type: "feedback-topic.update", label: "Edit topic", scope: "feedback.write", target: "feedback-topics", fields: TOPIC, read: async (d, id) => { const t = await topic(d, id); return { label: t.title, now: topicForm(t) }; }, save: async ({ d, u, id }, n) => { await d.feedback.changeTopic(u, id, n); } }),
  { type: "feedback-topic.delete", label: "Delete", description: "The feedback under it stays", scope: "feedback.write", target: "feedback-topics", sensitive: true, fields: [], async plan({ d, u, id }) { const t = await topic(d, id); return { label: t.title, basis: t.updatedAt, changes: [change("title", "Topic", t.title, null)], run: async () => { await d.feedback.dropTopic(u, id); } }; } },
];
export const SUPPORT_LISTS = [tickets, enquiryList("enquiries", "Website enquiries", "Without what was sorted out as spam"), enquiryList("spam", "Spam", "What was sorted out. Change the status to bring an enquiry back.", "SPAM"),
  feedbackList("feedback", "Feedback", "Ideas, problems and ratings from the people who use SampBidX", false), feedbackList("feedback-archive", "Feedback archive", "Finished feedback that was put away", true), topics];
export const SUPPORT_COMMANDS = [...ticketCommands, ...enquiryCommands, ...feedbackCommands, ...topicCommands];
