import { Injectable, NotFoundException } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { CLIENT_ANSWERS, countryByCode, EXT_FEATURE, EXT_MFA, EXT_MODULES, EXT_PERMISSIONS, EXT_PRESETS, EXT_STATE_LABEL, extState, projectState, quoteFigures, VENDOR_STATES, type ExtSide, type ExtState } from "@sampbidx/core";
import { can, type AuthUser } from "../common/context";
import { PrismaService } from "../common/prisma.service";
import { bidWhere, rfqWhere } from "../common/scope";
import { parse, z } from "../common/zod";
import { describeAgent } from "../auth/auth.service";
import { ExternalAccounts } from "./accounts.service";
import { workspaceUrl } from "./context";
import { inviteWork, needsOf, openQuestions, SENT, stateOf } from "./vendor.service";

const STATES = Object.keys(EXT_STATE_LABEL) as [ExtState, ...ExtState[]];
const LIST = z.object({ q: z.string().trim().max(200).default(""), state: z.enum(STATES).optional().or(z.literal("").transform(() => undefined)), managerId: z.string().max(40).default(""), country: z.string().max(3).default(""), sort: z.enum(["name", "newest", "active", "work", "state"]).default("newest"), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(5).max(100).default(20) });
const APPROVED = ["won", "partially_won", "converted_to_project"];
type Work = { requests: number; quotations: number; decided: number; open: number };

/** What people inside see of the workspaces: figures, lists, history. Requests and quotations always follow the rights for the bids behind them. */
@Injectable()
export class ExternalAdmin {
  constructor(private prisma: PrismaService, private accounts: ExternalAccounts) {}

  private workspaces(tenantId: string, side: ExtSide) { return this.prisma.externalWorkspace.findMany({ where: { tenantId, side }, include: { company: { select: { id: true, name: true, code: true, logoUrl: true, country: true, city: true, industry: true, specializations: true, archivedAt: true } }, users: { where: { status: { not: "REMOVED" } }, select: { activatedAt: true, lastLoginAt: true } } } }); }
  private async names(ids: (string | null)[]) { return new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(ids.filter((x): x is string => !!x))] } }, select: { id: true, name: true } })).map((u) => [u.id, u.name])); }

  /** Requests, released quotations and vendor requests this person may see, per workspace. */
  private async work(u: AuthUser, side: ExtSide): Promise<Map<string, Work>> {
    const tenantId = u.tenantId as string, out = new Map<string, Work>(), of = (id: string) => { let w = out.get(id); if (!w) out.set(id, (w = { requests: 0, quotations: 0, decided: 0, open: 0 })); return w; };
    if (side === "CLIENT") {
      const [rfqs, rel] = await Promise.all([this.prisma.rfq.groupBy({ by: ["extWorkspaceId"], where: await rfqWhere(this.prisma, u, { extWorkspaceId: { not: null }, archivedAt: null }), _count: true }), this.prisma.externalRelease.findMany({ where: { tenantId, kind: "QUOTATION", status: "RELEASED", bid: await bidWhere(this.prisma, u, { archivedAt: null }) }, select: { workspaceId: true, response: true, validUntil: true } })]), now = new Date();
      for (const r of rfqs) of(r.extWorkspaceId!).requests = r._count; for (const r of rel) { const w = of(r.workspaceId); w.quotations++; if (r.response === "ACCEPTED") w.decided++; if (!r.response && !(r.validUntil && r.validUntil < now)) w.open++; } return out;
    }
    const spaces = new Map((await this.prisma.externalWorkspace.findMany({ where: { tenantId, side }, select: { id: true, companyId: true } })).map((w) => [w.companyId, w.id])), bids = (await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { archivedAt: null }), select: { id: true } })).map((b) => b.id);
    for (const i of await this.prisma.vendorInvite.findMany({ where: { AND: [SENT, { tenantId, vendorId: { in: [...spaces.keys()] }, vendorRfq: { bidId: { in: bids } } }] }, select: { vendorId: true, status: true, _count: { select: { quotes: true } }, externalAwards: { where: { status: { not: "CANCELLED" } }, select: { id: true } }, vendorRfq: { select: { status: true } } } })) { const w = of(spaces.get(i.vendorId)!); w.requests++; if (i._count.quotes) w.quotations++; else if (["INVITED", "VIEWED"].includes(i.status) && i.vendorRfq.status === "SENT") w.open++; if (i.externalAwards.length) w.decided++; }
    return out;
  }

  async overview(u: AuthUser) {
    const tenantId = u.tenantId as string, now = new Date(), one = async (side: ExtSide) => {
      if (!can(u, EXT_FEATURE[side])) return null; const list = (await this.workspaces(tenantId, side)).filter((w) => !w.company.archivedAt), states = list.map((w) => extState(w, now)), n = (...s: ExtState[]) => states.filter((x) => s.includes(x)).length, work = [...(await this.work(u, side)).values()], sum = (k: keyof Work) => work.reduce((a, w) => a + w[k], 0);
      return { total: list.length, active: n("ACTIVE"), suspended: n("SUSPENDED"), pending: n("PENDING"), expired: n("EXPIRED", "REVOKED"), expiring: list.filter((w) => w.expiresAt && +w.expiresAt > +now && +w.expiresAt < +now + 30 * 86_400_000).length, requests: sum("requests"), quotations: sum("quotations"), decided: sum("decided"), open: sum("open") };
    };
    const [clients, vendors] = await Promise.all([one("CLIENT"), one("VENDOR")]), bids = await bidWhere(this.prisma, u, { archivedAt: null });
    let completed = 0, shortlisted = 0, approved = 0;
    if (clients) { const won = (await this.prisma.externalRelease.findMany({ where: { tenantId, kind: "QUOTATION", status: "RELEASED", bid: { AND: [bids, { status: { in: APPROVED as never } }] } }, select: { bidId: true } })).map((r) => r.bidId); completed = (await this.prisma.projectTracking.findMany({ where: { tenantId, bidId: { in: won } } })).filter((p) => ["COMPLETED", "CLOSED"].includes(projectState(p.projectStatus, { closed: !!p.closedAt, progress: p.progress }))).length; }
    if (vendors) { const companies = (await this.prisma.externalWorkspace.findMany({ where: { tenantId, side: "VENDOR" }, select: { companyId: true } })).map((w) => w.companyId), ids = (await this.prisma.bid.findMany({ where: bids, select: { id: true } })).map((b) => b.id), rows = await this.prisma.vendorInvite.findMany({ where: { AND: [SENT, { tenantId, vendorId: { in: companies }, vendorRfq: { bidId: { in: ids } } }] }, select: { vendorId: true, status: true, evalStatus: true } }); shortlisted = rows.filter((r) => ["SHORTLISTED", "PREFERRED"].includes(r.evalStatus ?? "") && !["SELECTED", "NOT_SELECTED", "DECLINED"].includes(r.status)).length; approved = new Set(rows.filter((r) => r.status === "SELECTED").map((r) => r.vendorId)).size; }
    const waiting = can(u, "external_release") ? await this.prisma.externalRelease.count({ where: { tenantId, status: "PENDING", bid: bids } }) : 0;
    const audit = await this.prisma.auditLog.findMany({ where: { tenantId, entityType: "external_workspace", ...(clients && vendors ? {} : { entityId: { in: (await this.prisma.externalWorkspace.findMany({ where: { tenantId, side: clients ? "CLIENT" : "VENDOR" }, select: { id: true } })).map((w) => w.id) } }) }, orderBy: { at: "desc" }, take: 60 });
    return { clients: clients && { ...clients, completed }, vendors: vendors && { ...vendors, shortlisted, approved }, waiting, recent: (await this.visible(u, audit)).slice(0, 10) };
  }

  /** History entries about a request show only to people who may open that request. */
  private async visible(u: AuthUser, rows: Prisma.AuditLogGetPayload<object>[]) {
    const ids = [...new Set(rows.map((r) => r.rfqId).filter((x): x is string => !!x))], seen = new Set(ids.length ? (await this.prisma.rfq.findMany({ where: await rfqWhere(this.prisma, u, { id: { in: ids } }), select: { id: true } })).map((r) => r.id) : []), sell = can(u, "view_selling");
    const spaces = new Map((await this.prisma.externalWorkspace.findMany({ where: { id: { in: rows.map((r) => r.entityId).filter((x): x is string => !!x) } }, select: { id: true, side: true, company: { select: { name: true } } } })).map((w) => [w.id, w]));
    return rows.filter((r) => !r.rfqId || seen.has(r.rfqId)).map((r) => { const { total, ...d } = (r.details ?? {}) as Record<string, unknown>, w = spaces.get(r.entityId ?? ""); return { id: String(r.id), at: r.at, action: r.action, by: r.actorName ?? r.actorEmail, outside: r.actorRole === "external", details: sell ? { total, ...d } : d, workspace: w ? { id: w.id, side: w.side, company: w.company.name } : null }; });
  }

  async list(u: AuthUser, side: ExtSide, query: unknown, all = false) {
    const f = parse(LIST, query), now = new Date(), [rows, work] = await Promise.all([this.workspaces(u.tenantId as string, side), this.work(u, side)]), names = await this.names(rows.map((r) => r.managerId)), q = f.q.toLowerCase();
    const items = rows.map((w) => ({ id: w.id, code: w.code, name: w.name, company: { id: w.company.id, name: w.company.name, code: w.company.code, logoUrl: w.company.logoUrl }, country: w.company.country, countryName: w.company.country ? countryByCode(w.company.country)?.name ?? w.company.country : null, industry: side === "CLIENT" ? w.company.industry : w.company.specializations.join(", ") || w.company.industry, contact: w.contactName, email: w.contactEmail, managerId: w.managerId, manager: w.managerId ? names.get(w.managerId) ?? null : null, state: w.company.archivedAt ? ("REVOKED" as ExtState) : extState(w, now), people: w.users.length, maxUsers: w.maxUsers, expiresAt: w.expiresAt, createdAt: w.createdAt, lastLoginAt: w.users.reduce<Date | null>((a, x) => (x.lastLoginAt && (!a || x.lastLoginAt > a) ? x.lastLoginAt : a), null), url: workspaceUrl(w), work: work.get(w.id) ?? { requests: 0, quotations: 0, decided: 0, open: 0 } }))
      .filter((w) => (!q || [w.code, w.name, w.company.name, w.company.code, w.contact, w.email, w.industry, w.countryName].some((x) => x?.toLowerCase().includes(q))) && (!f.managerId || w.managerId === f.managerId) && (!f.country || w.country === f.country));
    const states = Object.fromEntries(STATES.map((s) => [s, items.filter((w) => w.state === s).length])), hit = items.filter((w) => !f.state || w.state === f.state);
    hit.sort((a, b) => (f.sort === "name" ? a.company.name.localeCompare(b.company.name) : f.sort === "active" ? +(b.lastLoginAt ?? 0) - +(a.lastLoginAt ?? 0) : f.sort === "work" ? b.work.requests - a.work.requests : f.sort === "state" ? STATES.indexOf(a.state) - STATES.indexOf(b.state) : 0) || +b.createdAt - +a.createdAt);
    return { total: hit.length, page: f.page, pageSize: f.pageSize, states, managers: [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)), countries: [...new Map(rows.filter((w) => w.company.country).map((w) => [w.company.country!, countryByCode(w.company.country!)?.name ?? w.company.country!]))].map(([code, name]) => ({ code, name })).sort((a, b) => a.name.localeCompare(b.name)), items: all ? hit : hit.slice((f.page - 1) * f.pageSize, f.page * f.pageSize) };
  }

  async choices(u: AuthUser, side: ExtSide) {
    const tenantId = u.tenantId as string, sees = can(u, side === "CLIENT" ? "clients" : "vendors"), [companies, managers] = await Promise.all([
      sees ? this.prisma.company.findMany({ where: { tenantId, archivedAt: null, type: { in: side === "CLIENT" ? ["CLIENT", "BOTH"] : ["VENDOR", "BOTH"] }, externalWorkspaces: { none: { side } } }, select: { id: true, name: true, code: true, country: true, city: true, registeredAddress: true, industry: true, specializations: true, contacts: { where: { status: "ACTIVE" }, orderBy: { isPrimary: "desc" }, take: 1, select: { name: true, email: true, phone: true } } }, orderBy: { name: "asc" }, take: 5000 }) : [],
      this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE" }, select: { id: true, name: true, title: true }, orderBy: { name: "asc" } }),
    ]);
    return { companies: companies.map(({ contacts, ...c }) => ({ ...c, contact: contacts[0] ?? null })), managers, ...this.sets(side) };
  }
  sets(side: ExtSide) { return { modules: EXT_MODULES[side], permissions: EXT_PERMISSIONS[side], presets: EXT_PRESETS.map((p) => ({ key: p.key, name: p.name, permissions: p.permissions[side] })), mfa: EXT_MFA }; }

  async detail(u: AuthUser, side: ExtSide, id: string) {
    const w = await this.accounts.load(u, side, id), [people, work, names] = await Promise.all([this.accounts.people(id), this.work(u, side), this.names([w.managerId, w.createdById])]), managers = await this.prisma.user.findMany({ where: { tenantId: w.tenantId, status: "ACTIVE" }, select: { id: true, name: true, title: true }, orderBy: { name: "asc" } });
    return {
      id: w.id, code: w.code, side, name: w.name, url: workspaceUrl(w), state: extState(w), status: w.status, statusReason: w.statusReason, company: { id: w.company.id, name: w.company.name, code: w.company.code, logoUrl: w.company.logoUrl, country: w.company.country, city: w.company.city, address: w.company.registeredAddress, industry: w.company.industry, specializations: w.company.specializations }, contactName: w.contactName, contactEmail: w.contactEmail, contactPhone: w.contactPhone, managerId: w.managerId, manager: w.managerId ? names.get(w.managerId) ?? null : null,
      startsAt: w.startsAt, expiresAt: w.expiresAt, modules: w.modules, needsApproval: w.needsApproval, maxUsers: w.maxUsers, mfa: w.mfa, activatedAt: w.activatedAt, lastActiveAt: w.lastActiveAt, createdAt: w.createdAt, createdBy: names.get(w.createdById) ?? null, people, work: work.get(id) ?? { requests: 0, quotations: 0, decided: 0, open: 0 }, sets: this.sets(side), managers,
      unread: can(u, "external_messages") ? await this.prisma.externalMessage.count({ where: { workspaceId: id, fromUs: false, readAt: null } }) : 0,
    };
  }

  /** Requests and quotations of one workspace that this person may open. */
  async records(u: AuthUser, side: ExtSide, id: string) {
    const w = await this.accounts.load(u, side, id), sell = can(u, "view_selling"), costs = can(u, "view_costs");
    if (side === "CLIENT") {
      const [rfqs, rel] = await Promise.all([this.prisma.rfq.findMany({ where: await rfqWhere(this.prisma, u, { extWorkspaceId: id, archivedAt: null }), include: { bids: { where: { archivedAt: null }, take: 1, orderBy: { createdAt: "desc" }, select: { id: true, status: true, ownerId: true } } }, orderBy: { receivedAt: "desc" }, take: 500 }), this.prisma.externalRelease.findMany({ where: { workspaceId: id, kind: "QUOTATION", bid: await bidWhere(this.prisma, u, { archivedAt: null }) }, include: { bid: { select: { id: true, ref: true, title: true } } }, orderBy: { requestedAt: "desc" }, take: 500 })]), names = await this.names(rfqs.flatMap((r) => [r.bids[0]?.ownerId ?? null, r.ownerId]));
      return { requests: rfqs.map((r) => ({ id: r.id, ref: r.ref, title: r.title, at: r.receivedAt, by: r.contactName, dueAt: r.dueAt, stage: r.stage, bidId: r.bids[0]?.id ?? null, bidStatus: r.bids[0]?.status ?? null, owner: names.get(r.bids[0]?.ownerId ?? r.ownerId ?? "") ?? null })), quotations: rel.map((r) => { const d = r.data as { currency?: string; quote?: { grandTotal: string } } | null; return { id: r.id, bid: r.bid, number: r.number, status: r.status, at: r.decidedAt ?? r.requestedAt, total: sell ? d?.quote?.grandTotal ?? null : null, currency: d?.currency ?? null, viewedAt: r.firstViewedAt, response: r.response, responseLabel: r.response ? CLIENT_ANSWERS[r.response as keyof typeof CLIENT_ANSWERS] : null, respondedAt: r.respondedAt, respondedBy: r.respondedName, note: r.responseNote }; }) };
    }
    if (!can(u, "vendor_pricing") && !can(u, "procurement")) return { requests: [], quotations: [], awards: [], closed: "You do not have access to vendor requests" };
    const bids = new Map((await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { archivedAt: null }), select: { id: true, ref: true } })).map((b) => [b.id, b.ref])), rows = await this.prisma.vendorInvite.findMany({ where: { AND: [SENT, { tenantId: w.tenantId, vendorId: w.companyId, vendorRfq: { bidId: { in: [...bids.keys()] } } }] }, include: inviteWork, orderBy: { sentAt: "desc" }, take: 500 }), asked = await openQuestions(this.prisma, w.tenantId, rows), awards = await this.prisma.externalAward.findMany({ where: { workspaceId: id, bidId: { in: [...bids.keys()] } }, include: { vendorRfq: { select: { ref: true, title: true } } }, orderBy: { awardedAt: "desc" } }), names = await this.names(awards.map((a) => a.awardedById));
    return {
      requests: rows.map((i) => { const s = stateOf(i, asked.has(i.id)); return { id: i.id, requestId: i.vendorRfqId, ref: i.vendorRfq.ref, title: i.vendorRfq.title, bidId: i.vendorRfq.bidId, bidRef: bids.get(i.vendorRfq.bidId) ?? null, at: i.emailedAt ?? i.sentAt, dueAt: i.dueAt ?? i.vendorRfq.deadline, state: s, stateLabel: VENDOR_STATES[s], own: Object.keys(i.vendorRfq.form as object).length > 0 }; }),
      quotations: rows.flatMap((i) => i.quotes.map((q, n) => ({ id: q.id, inviteId: i.id, requestId: i.vendorRfqId, ref: i.vendorRfq.ref, title: i.vendorRfq.title, code: q.code, version: q.version, latest: !n, at: q.createdAt, currency: q.currency, total: costs ? quoteFigures(q as never, needsOf(i))?.gross ?? null : null, validUntil: q.validUntil }))).sort((a, b) => +b.at - +a.at),
      awards: awards.map((a) => ({ id: a.id, ref: a.ref, status: a.status, requestId: a.vendorRfqId, request: a.vendorRfq, at: a.awardedAt, by: names.get(a.awardedById) ?? null, ackAt: a.ackAt, ackName: a.ackName, ackNote: a.ackNote, cancelledAt: a.cancelledAt, cancelReason: a.cancelReason })),
    };
  }

  async activity(u: AuthUser, side: ExtSide, id: string) { await this.accounts.load(u, side, id); return this.visible(u, await this.prisma.auditLog.findMany({ where: { tenantId: u.tenantId as string, entityType: "external_workspace", entityId: id }, orderBy: { at: "desc" }, take: 300 })); }
  async logins(u: AuthUser, side: ExtSide, id: string) {
    await this.accounts.load(u, side, id); const [l, s] = await Promise.all([this.prisma.externalLogin.findMany({ where: { workspaceId: id, tenantId: u.tenantId as string }, include: { user: { select: { name: true } } }, orderBy: { at: "desc" }, take: 200 }), this.prisma.externalSession.findMany({ where: { user: { workspaceId: id }, revokedAt: null, expiresAt: { gt: new Date() } }, include: { user: { select: { id: true, name: true } } }, orderBy: { lastSeenAt: "desc" }, take: 200 })]);
    return { logins: l.map((x) => ({ id: String(x.id), name: x.user?.name ?? null, username: x.username, success: x.success, reason: x.reason, ip: x.ip, device: describeAgent(x.userAgent), at: x.at })), sessions: s.map((x) => ({ id: x.id, personId: x.user.id, name: x.user.name, ip: x.ip, device: describeAgent(x.userAgent), at: x.createdAt, lastSeenAt: x.lastSeenAt })) };
  }
  async endSession(u: AuthUser, side: ExtSide, id: string, session: string) { const w = await this.accounts.load(u, side, id), r = await this.prisma.externalSession.updateMany({ where: { id: session, user: { workspaceId: id }, revokedAt: null }, data: { revokedAt: new Date() } }); if (!r.count) throw new NotFoundException("Session not found"); await this.accounts.log({ us: u }, w, "external.sessions_ended", { session }); return { ok: true }; }
}
