import { Injectable } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { countryName } from "@sampbidx/core";
import { ConsoleAccessController } from "../access/access.controller";
import { statusOf } from "../access/access.service";
import { ConsoleRegistrationsController } from "../auth/registrations.controller";
import { PrismaService } from "../common/prisma.service";
import { COMPANY_REQUESTS } from "../company/company.controller";
import { ConsoleController } from "../console/console.controller";
import { ConsoleSiteController } from "../site/console-site.controller";
import { ConsoleSubscriptionsController } from "../subscription/subscription.controller";
import { QUOTATION_SUBJECT, RENEWAL_SUBJECT } from "../subscription/subscription.service";
import { manifest, type ListKey } from "./manifest";

type Field = string | number | boolean | Date | null | undefined;
interface ListQuery { q?: string; after?: string; limit: number }

const words = (s: string) => { const t = s.toLowerCase().replace(/[_.]/g, " "); return t.charAt(0).toUpperCase() + t.slice(1); };
const ROLE: Record<string, string> = { SUPER_ADMIN: "Super Admin", ADMIN: "Admin", MEMBER: "Member" };
const PHASE: Record<string, string> = { NONE: "No end date", ACTIVE: "Active", EXPIRING: "Expiring", GRACE: "Expired, still open", LOCKED: "Expired, locked" };
const ENDED = ["GRACE", "LOCKED"];
/** What clients ask the SampBidx team about their account. Their support chats live in SampConnect, older tickets only in the download of the Console. */
const REQUESTS: Prisma.SupportTicketWhereInput = { category: "BILLING", subject: { in: [RENEWAL_SUBJECT, QUOTATION_SUBJECT, ...Object.values(COMPANY_REQUESTS)] } };
const DONE = ["RESOLVED", "CLOSED"];

/** One record for the Master Console. The version changes whenever a field shown here changes. */
function row(id: string, label: string, input: Record<string, Field>) {
  const fields = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, v instanceof Date ? v.toISOString() : typeof v === "string" ? v.slice(0, 4000) : v ?? null]));
  return { id, version: createHash("sha256").update(JSON.stringify(fields)).digest("base64url").slice(0, 22), label: label.slice(0, 300), fields };
}
type Row = ReturnType<typeof row>;
interface Page { items: Row[]; next: string | null; total?: number }

/**
 * Reads for the Master Samp Console. The lists come from the same Console pages the Console Admin uses, so both show the same
 * records, and fields are named one by one, so nothing new slips out. Nothing here writes, and nothing here reads RFQs or bids.
 */
@Injectable()
export class MasterConsoleService {
  constructor(private prisma: PrismaService, private console: ConsoleController, private access: ConsoleAccessController, private subscriptions: ConsoleSubscriptionsController, private registrations: ConsoleRegistrationsController, private site: ConsoleSiteController) {}

  async manifest() { return manifest((await this.console.modules()).map((m) => ({ key: m.key, label: m.name }))); }

  /** Asked every minute, so only quick questions. */
  async health() {
    const late = new Date(Date.now() - 10 * 60_000);
    const [broken, mail] = await Promise.all([
      this.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "_prisma_migrations" WHERE finished_at IS NULL AND rolled_back_at IS NULL`,
      // The mail queue runs every 15 seconds, so an e-mail that is ten minutes late means background work stands still.
      this.prisma.emailLog.count({ where: { status: "QUEUED", createdAt: { lt: late }, OR: [{ nextAttemptAt: null }, { nextAttemptAt: { lt: late } }], AND: { OR: [{ scheduledAt: null }, { scheduledAt: { lt: late } }] } } }),
    ]);
    const n = broken[0]?.n ?? 0;
    const checks = [
      { name: "Database", ok: true },
      { name: "Database updates", ok: n === 0, detail: n ? `${n} not finished` : undefined },
      { name: "Outgoing e-mail", ok: mail === 0, detail: mail ? `${mail} waiting for more than 10 minutes` : undefined },
    ];
    return { status: checks.every((c) => c.ok) ? "ok" : "degraded", checks };
  }

  /** The counting rules of the Console dashboard: archived clients are left out, and trials are not counted as active clients. */
  async stats() {
    const [subs, usersTotal, clientsPendingApproval, ticketsOpen, ticketsResolved, enquiriesNew] = await Promise.all([
      this.subscriptions.list(), this.prisma.user.count({ where: { isPlatform: false, deletedAt: null } }),
      this.prisma.registration.count({ where: { status: "PENDING_APPROVAL", requestedLevel: "super" } }),
      this.prisma.supportTicket.count({ where: { ...REQUESTS, status: { notIn: DONE } } }), this.prisma.supportTicket.count({ where: { ...REQUESTS, status: { in: DONE } } }),
      this.prisma.siteEnquiry.count({ where: { status: "NEW" } }),
    ]);
    const clients = subs.items.filter((t) => t.status !== "ARCHIVED"), having = (s: string) => clients.filter((t) => t.status === s).length;
    return {
      clientsTotal: clients.length, clientsActive: having("ACTIVE"), clientsInactive: having("INACTIVE"), clientsSuspended: having("SUSPENDED"), clientsTrial: having("TRIAL"), clientsPendingApproval, usersTotal,
      subscriptionsActive: clients.filter((t) => t.status === "ACTIVE" && t.plan && !ENDED.includes(t.phase)).length,
      subscriptionsExpiringSoon: clients.filter((t) => t.phase === "EXPIRING").length, subscriptionsExpired: clients.filter((t) => ENDED.includes(t.phase)).length,
      ticketsOpen, ticketsResolved, enquiriesNew,
    };
  }

  list(resource: ListKey, q: ListQuery): Promise<Page> {
    const lists: Record<ListKey, () => Promise<Page>> = {
      organisations: () => this.clientPage(q), registrations: () => this.registrationPage(q), users: () => this.userPage(q), admins: () => this.adminPage(q), plans: () => this.planPage(q),
      features: () => this.featurePage(q), tickets: () => this.ticketPage(q), enquiries: () => this.enquiryPage(q), audit: () => this.auditPage(q),
    };
    return lists[resource]();
  }

  private page(items: Row[], from: number, limit: number, total: number): Page { return { items, next: from + limit < total ? String(from + limit) : null, total }; }
  private from = (q: ListQuery) => Math.min(Number(q.after ?? 0), 10_000_000);
  /** For lists the Console loads whole: paging, and search where the Console has none, happen here. */
  private whole(rows: Row[], q: ListQuery, search = true): Page {
    const needle = search ? q.q?.toLowerCase() : undefined, from = this.from(q);
    const found = needle ? rows.filter((r) => Object.values(r.fields).join("\n").toLowerCase().includes(needle)) : rows;
    return this.page(found.slice(from, from + q.limit), from, q.limit, found.length);
  }
  /** For lists the Console pages by a fixed size: one page here may need parts of several there. */
  private async pieces<T>(q: ListQuery, size: number, read: (page: number) => Promise<{ total: number; items: T[] }>, show: (x: T) => Row): Promise<Page> {
    const from = this.from(q), skip = from % size, found: T[] = [];
    let n = Math.floor(from / size) + 1, total = 0;
    do { const r = await read(n); total = r.total; found.push(...r.items); n++; } while (found.length < skip + q.limit && (n - 1) * size < total);
    return this.page(found.slice(skip, skip + q.limit).map(show), from, q.limit, total);
  }

  private async clientPage(q: ListQuery) {
    const [clients, subs] = await Promise.all([this.console.clients(q.q), this.subscriptions.list()]);
    const sub = new Map(subs.items.map((s) => [s.id, s]));
    return this.whole(clients.map((c) => row(c.id, c.name, {
      name: c.name, plan: c.plan?.name, status: words(c.status), subscription: PHASE[sub.get(c.id)?.phase ?? ""], endsAt: sub.get(c.id)?.endsAt, users: c.usage.active, capacity: c.limits.users,
      email: c.contactEmail, country: c.country && countryName(c.country), createdAt: c.createdAt,
    })), q, false);
  }

  /** The newest 200, as on the page of the Console. */
  private async registrationPage(q: ListQuery) {
    const rows = await this.registrations.list(undefined, q.q);
    return this.whole(rows.map((r) => row(r.id, `${r.ref} ${r.companyName ?? r.name}`, {
      ref: r.ref, company: r.companyName, name: r.name, email: r.email, phone: r.phone, country: r.country && countryName(r.country), status: words(r.status), source: words(r.source), createdAt: r.createdAt, decidedAt: r.decidedAt,
    })), q, false);
  }

  private userPage(q: ListQuery) {
    return this.pieces(q, 100, (page) => this.access.users({ ...(q.q ? { q: q.q.slice(0, 120) } : {}), page: String(page), pageSize: "100" }), (u) => row(u.id, u.name, {
      name: u.name, email: u.email, client: u.client?.name, role: u.primary ? "Primary Super Admin" : ROLE[u.role ?? ""], status: u.pending && u.status === "ACTIVE" ? "Invited" : words(u.status), twoStep: u.mfaEnabled, lastLoginAt: u.lastLoginAt, createdAt: u.createdAt,
    }));
  }

  private async adminPage(q: ListQuery) {
    const rows = await this.prisma.user.findMany({ where: { isPlatform: true }, orderBy: { createdAt: "asc" }, select: { id: true, name: true, email: true, status: true, suspendedAt: true, mfaEnabled: true, lastLoginAt: true } });
    return this.whole(rows.map((a) => row(a.id, a.name, { name: a.name, email: a.email, status: words(statusOf(a)), twoStep: a.mfaEnabled, lastLoginAt: a.lastLoginAt })), q);
  }

  private async planPage(q: ListQuery) {
    const rows = await this.console.plans();
    return this.whole(rows.map((p) => row(p.id, p.name, {
      name: p.name, status: words(p.status), price: `${p.currency} ${p.price}`, billing: p.billingCycle === "CUSTOM" ? `Every ${p.customCycleDays ?? 30} days` : words(p.billingCycle), discount: Number(p.discountPercent), trialDays: p.trialDays,
      users: (p.limits as { users?: number }).users, features: p.features.length, clients: p.clients, custom: !!p.forTenantId,
    })), q);
  }

  private async featurePage(q: ListQuery) {
    const [rows, modules] = await Promise.all([this.console.features(), this.console.modules()]);
    const names = new Map(modules.map((m) => [m.key, m.name]));
    return this.whole(rows.map((f) => row(f.key, f.name, { name: f.name, module: names.get(f.module), status: !f.enabled ? "Off" : f.locked ? "Locked" : "On", clients: f.clients })), q);
  }

  private async ticketPage(q: ListQuery) {
    const c = q.q ? { contains: q.q, mode: "insensitive" as const } : null, from = this.from(q);
    const clients = c ? (await this.prisma.tenant.findMany({ where: { name: c }, select: { id: true } })).map((t) => t.id) : [];
    const where: Prisma.SupportTicketWhereInput = { AND: [REQUESTS, c ? { OR: [{ subject: c }, { tenantId: { in: clients } }] } : {}] };
    const [total, rows] = await Promise.all([this.prisma.supportTicket.count({ where }), this.prisma.supportTicket.findMany({ where, orderBy: { number: "desc" }, skip: from, take: q.limit })]);
    const [tenants, people] = await Promise.all([this.clientNames(rows), this.prisma.user.findMany({ where: { id: { in: rows.map((t) => t.createdById) } }, select: { id: true, name: true } })]);
    return this.page(rows.map((t) => row(t.id, `${t.number} ${t.subject}`, {
      number: t.number, subject: t.subject, client: tenants.get(t.tenantId) ?? "Removed client", raisedBy: people.find((p) => p.id === t.createdById)?.name ?? "Former user", priority: words(t.priority), status: words(t.status), createdAt: t.createdAt, lastMessageAt: t.lastMessageAt, resolvedAt: t.resolvedAt,
    })), from, q.limit, total);
  }

  /** Without what the Console sorted out as spam, like the Console's own list. */
  private enquiryPage(q: ListQuery) {
    return this.pieces(q, 25, (page) => this.site.listEnquiries({ q: q.q, page: String(page) }), (e) => row(e.id, `${e.ref} ${e.name}`, {
      ref: e.ref, name: e.name, company: e.company, email: e.email, phone: e.phone, country: e.country && countryName(e.country), kind: words(e.kind), subject: e.subject, message: e.message, status: words(e.status), source: e.source, createdAt: e.createdAt,
    }));
  }

  /** The rule of the Console's audit page: only what was done to the platform. What people of a client do stays with the client. */
  private async auditPage(q: ListQuery): Promise<Page> {
    const c = q.q ? { contains: q.q, mode: "insensitive" as const } : null;
    const rows = await this.prisma.auditLog.findMany({
      where: { action: { startsWith: "platform." }, ...(q.after ? { id: { lt: BigInt(q.after) } } : {}), ...(c ? { OR: [{ action: { contains: q.q?.replace(/ /g, "_"), mode: "insensitive" } }, { actorEmail: c }] } : {}) },
      orderBy: { id: "desc" }, take: q.limit + 1, select: { id: true, at: true, actorEmail: true, action: true, tenantId: true, ip: true },
    });
    const items = rows.slice(0, q.limit), tenants = await this.clientNames(items);
    return {
      items: items.map((a) => { const what = words(a.action.slice("platform.".length)); return row(String(a.id), what, { at: a.at, who: a.actorEmail, what, client: a.tenantId && (tenants.get(a.tenantId) ?? "Removed client"), ip: a.ip }); }),
      next: rows.length > q.limit ? String(items[items.length - 1].id) : null,
    };
  }

  private async clientNames(rows: { tenantId: string | null }[]) {
    return new Map((await this.prisma.tenant.findMany({ where: { id: { in: rows.map((r) => r.tenantId).filter((x): x is string => !!x) } }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
  }
}
