import { BadRequestException, NotFoundException } from "@nestjs/common";
import { statusOf } from "../../access/access.service";
import type { MasterDesk } from "../desk";
import { change, cols, edit, mailed, only, options, pick, pieces, row, text, whole, why, words, type Ask, type Command, type List, type Planned, type Row, type Values } from "../kit";

const ROLE: Record<string, string> = { SUPER_ADMIN: "Super Admin", ADMIN: "Admin", MEMBER: "Member" }, ROLES = options(ROLE), OWNER = "Primary Super Admin";
const person = async (d: MasterDesk, id: string) => {
  const x = await d.prisma.user.findFirst({ where: { id, isPlatform: false, deletedAt: null, tenantId: { not: null } }, include: { tenant: { select: { id: true, name: true, primaryAdminId: true } } } });
  if (!x?.tenant) throw new NotFoundException("User not found");
  return { ...x, tenant: x.tenant };
};
const details = (x: { name: string; title: string | null; department: string | null; phone: string | null; employeeCode: string | null }): Values => ({ name: x.name, title: x.title, department: x.department, phone: x.phone, employeeCode: x.employeeCode });
const DETAILS = [text("name", "Name", { required: true }), text("title", "Job title"), text("department", "Department"), text("phone", "Phone"), text("employeeCode", "Employee number")];

const users: List = {
  resource: "users", label: "Users", group: "People and access", scope: "users.read", description: "Everybody at every client",
  columns: cols({ name: ["Name"], email: ["Email"], client: ["Client"], role: ["Role"], status: ["Status", "status"], twoStep: ["Two-step sign-in", "boolean"], lastLoginAt: ["Last sign-in", "date"], createdAt: ["Added", "date"] }),
  page: (d, q) => pieces(q, 100, (page) => d.access.users({ ...(q.q ? { q: q.q.slice(0, 120) } : {}), page: String(page), pageSize: "100" }), async (l): Promise<Row[]> => {
    const more = new Map((await d.prisma.user.findMany({ where: { id: { in: l.map((u) => u.id) } }, select: { id: true, name: true, title: true, department: true, phone: true, employeeCode: true, role: true } })).map((x) => [x.id, x]));
    return l.map((u) => row(u.id, u.name, { name: u.name, email: u.email, client: u.client?.name, role: u.primary ? OWNER : ROLE[u.role ?? ""], status: u.pending && u.status === "ACTIVE" ? "Invited" : words(u.status), twoStep: u.mfaEnabled, lastLoginAt: u.lastLoginAt, createdAt: u.createdAt }, { ...details(more.get(u.id)!), role: u.role }));
  }),
};
/** The existing Console Admins. They are shown, never changed from here. */
const admins: List = {
  resource: "admins", label: "Console Admin", group: "People and access", scope: "admins.read", description: "Who signs in to the SampBidX console",
  columns: cols({ name: ["Name"], email: ["Email"], status: ["Status", "status"], twoStep: ["Two-step sign-in", "boolean"], lastLoginAt: ["Last sign-in", "date"] }),
  async page(d, q) {
    const rows = await d.prisma.user.findMany({ where: { isPlatform: true }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, email: true, status: true, suspendedAt: true, mfaEnabled: true, lastLoginAt: true } });
    return whole(rows.map((a) => row(a.id, a.name, { name: a.name, email: a.email, status: words(statusOf(a)), twoStep: a.mfaEnabled, lastLoginAt: a.lastLoginAt })), q);
  },
};

const live = (r: Values) => r.status !== "Archived";
type Who = Awaited<ReturnType<typeof person>>;
const act = (type: string, label: string, x: Pick<Command, "description" | "when" | "sensitive"> & { fields?: Command["fields"]; plan: (a: Ask, w: Who) => Promise<Omit<Planned, "label" | "client">> }): Command => ({
  ...x, type: `user.${type}`, label, scope: "users.write", target: "users", fields: x.fields ?? [],
  async plan(a) { const w = await person(a.d, a.id); return { label: w.name, client: { id: w.tenant.id, name: w.tenant.name }, ...(await x.plan(a, w)) }; },
});
type Op = { kind: "status"; status: string } | { kind: "role"; role: string } | { kind: "signout" };
/** SampBidX works such a change out first, with every rule about seats, roles and the last Super Admin. */
async function worked({ d, u, id, p }: Ask, w: Who, op: Op, changes: Planned["changes"]): Promise<Omit<Planned, "label" | "client">> {
  const body = { userIds: [id], op }, [x] = (await d.access.plan(u, w.tenant.id, body)).people;
  if (!x?.ok) throw new BadRequestException(x?.problem ?? "This change is not possible");
  const lost = x.changes.length ? [`Access changes in ${x.changes.length} ${x.changes.length === 1 ? "feature" : "features"}.`] : [];
  return { basis: [x.role, x.status, x.toRole, x.toStatus], changes, warnings: [...x.notes, ...lost], run: async () => { const [y] = (await d.access.apply(u, w.tenant.id, { ...body, reason: p.reason })).people; if (y && !y.ok) throw new BadRequestException(y.problem ?? "This change is not possible"); } };
}
const STATUS = options(["ACTIVE", "SUSPENDED", "INACTIVE", "ARCHIVED"]);

const commands: Command[] = [
  { type: "user.create", label: "Add a user", description: "Adds somebody to a client and sends the invitation. Teams are chosen by the client.", scope: "users.write", target: null, list: "users",
    fields: [pick("client", "Client", { required: true, source: "organisations" }), text("name", "Name", { required: true }), text("email", "Email", { required: true, help: "Gets the invitation" }), pick("role", "Role", { required: true, options: ROLES }), text("title", "Job title"), text("department", "Department"), text("phone", "Phone"), text("employeeCode", "Employee number")],
    async plan({ d, u, p }) {
      const { client: id, ...b } = p, t = await d.prisma.tenant.findUnique({ where: { id: String(id) } }); if (!t) throw new NotFoundException("Client not found");
      if (await d.prisma.user.findUnique({ where: { email: String(p.email).trim().toLowerCase() } })) throw new BadRequestException("Someone already uses this email");
      return { label: String(p.name), client: { id: t.id, name: t.name }, basis: null, changes: [change("name", "Name", null, p.name), change("email", "Invitation goes to", null, p.email), change("role", "Role", null, ROLE[String(p.role)])], run: async () => { const r = await d.access.create(u, t.id, b); return `${p.name} was added. ${mailed((r as { invitation?: { delivery: string } }).invitation, "The invitation was handed to the mail server.")}`; } };
    } },
  edit({ type: "user.update", label: "Edit details", scope: "users.write", target: "users", when: live, fields: DETAILS, read: async (d, id) => { const w = await person(d, id); return { label: w.name, client: { id: w.tenant.id, name: w.tenant.name }, now: details(w) }; },
    save: async ({ d, u, id }, n, c) => { const w = await person(d, id); await d.access.update(u, w.tenant.id, id, only(n, c)); } }),
  act("status", "Change status", { description: "Suspend, deactivate, archive or activate", sensitive: true, fields: [pick("status", "New status", { required: true, options: STATUS }), why()],
    plan: (a, w) => { const now = statusOf(w); if (now === a.p.status) throw new BadRequestException("The user has this status already"); return worked(a, w, { kind: "status", status: String(a.p.status) }, [change("status", "Status", words(now), words(String(a.p.status)))]); } }),
  act("role", "Change role", { sensitive: true, when: (r) => live(r) && r.role !== OWNER, fields: [{ ...pick("role", "New role", { required: true, options: ROLES }), from: "f_role" }, why()],
    plan: (a, w) => { if (w.role === a.p.role) throw new BadRequestException("The user has this role already"); return worked(a, w, { kind: "role", role: String(a.p.role) }, [change("role", "Role", ROLE[w.role ?? ""], ROLE[String(a.p.role)])]); } }),
  act("sign-out", "Sign out everywhere", { when: live, fields: [why()], plan: (a, w) => worked(a, w, { kind: "signout" }, [change("sessions", "Signed in on", null, "No device")]) }),
  act("unlock", "Unlock sign-in", { description: "After too many wrong passwords", when: live, plan: async ({ d, u, id }, w) => ({ basis: w.lockedUntil, changes: [change("locked", "Sign-in", w.lockedUntil && w.lockedUntil > new Date() ? "Locked" : "Open", "Open")], run: async () => { await d.access.unlock(u, w.tenant.id, id); } }) }),
  act("reset-password", "Send a password link", { description: "The user gets a link to choose a new password", sensitive: true, when: live, plan: async ({ d, u, id }, w) => ({ basis: w.id, changes: [change("email", "Link goes to", null, w.email)], run: async () => mailed((await d.access.resetPassword(u, w.tenant.id, id)).link) }) }),
  act("invite", "Send the invitation again", { when: (r) => r.status === "Invited", plan: async ({ d, u, id }, w) => { if (w.activatedAt) throw new BadRequestException("The user has activated the account already"); return { basis: null, changes: [change("email", "Invitation goes to", null, w.email)], run: async () => mailed(await d.access.resend(u, w.tenant.id, id), "The invitation was handed to the mail server.") }; } }),
  act("make-owner", "Make primary Super Admin", { description: "Hands the company over to this Super Admin", sensitive: true, when: (r) => r.role === ROLE.SUPER_ADMIN && r.status === "Active", fields: [why(true)],
    async plan({ d, u, id, p }, w) { if (w.role !== "SUPER_ADMIN" || w.status !== "ACTIVE" || !w.activatedAt || w.tenant.primaryAdminId === id) throw new BadRequestException("Choose another active Super Admin of this organisation"); const was = w.tenant.primaryAdminId ? await d.prisma.user.findUnique({ where: { id: w.tenant.primaryAdminId }, select: { name: true } }) : null; return { basis: w.tenant.primaryAdminId, changes: [change("owner", OWNER, was?.name, w.name)], run: async () => { await d.access.owner(u, w.tenant.id, { userId: id, reason: p.reason }); } }; } }),
];
export const PEOPLE_LISTS = [users, admins];
export const PEOPLE_COMMANDS = commands;
