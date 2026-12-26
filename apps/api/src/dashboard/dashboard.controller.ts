import { seats } from "../common/organisation";
import { Controller, Get, Query } from "@nestjs/common";
import Decimal from "decimal.js";
import { BID_STATUS_LABELS, BidStatus, IMPORT_KINDS, QuoteResult, RFQ_STAGE_LABELS, convertTotals, type RfqStage } from "@sampbidx/core";
import { FxService } from "../fx/fx";
import { PrismaService } from "../common/prisma.service";
import { CatalogService } from "../common/catalog.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { bidWhere, rfqWhere, workspaceScope } from "../common/scope";
import { importScope, mayImport } from "../imports/imports.service";

const OPEN_BID = ["draft", "under_analysis", "procurement_pending", "quotation_prepared", "approval_pending", "approved", "scheduled", "revised"];
const SUBMITTED = ["quotation_sent", "awaiting_response", "negotiation"];
const OPEN_PROJECT = ["NEW", "IN_PROGRESS", "ON_HOLD", "AWAITING_ACTION"];
const NOTHING = { id: { in: [] as string[] } };
const OPEN_RFQ = ["NEW", "IN_REVIEW", "ASSIGNED", "IN_PROGRESS"];

/** Every figure here is computed from database records in the user's scope. */
@Controller("dashboard")
export class DashboardController {
  constructor(private prisma: PrismaService, private catalog: CatalogService, private fx: FxService) {}

  /** Sums gross profit per currency in the database, so large pricing documents are not loaded (performance, spec 77). */
  private async expectedProfit(ids: string[]) {
    if (!ids.length) return {};
    const rows = await this.prisma.$queryRaw<{ currency: string; total: string | null }[]>`
      SELECT currency, sum(("pricingResult"->'internal'->>'grossProfit')::numeric)::text AS total
      FROM "Bid" WHERE id = ANY(${ids}::text[]) AND "pricingResult"->'internal'->>'grossProfit' IS NOT NULL GROUP BY currency`;
    return Object.fromEntries(rows.filter((r) => r.total !== null).map((r) => [r.currency, Number(r.total).toFixed(2)]));
  }

  /** What happened lately to the bids somebody may open, newest first. Vendor answers need access to vendor requests; prices are never part of it. */
  @RequireFeature("dashboard", "view")
  @Get("activity")
  async activity(@CurrentUser() u: AuthUser, @Query("page") page?: string, @Query("kind") kind?: string) {
    // Both sources are read up to the end of the page asked for, so events saved in the same moment are never skipped.
    const n = Math.min(24, Math.max(0, Math.trunc(Number(page) || 0))); const size = 40; const take = (n + 1) * size + 1; const tenantId = u.tenantId as string;
    const vendors = can(u, "procurement"); const want = (k: string) => !kind || kind === k;
    const rfq = await rfqWhere(this.prisma, u, { archivedAt: null });
    const [stages, answers] = await Promise.all([
      can(u, "rfqs") && (want("received") || want("stage")) ? this.prisma.rfqStageHistory.findMany({ where: { rfq, ...(kind === "received" ? { from: null } : kind === "stage" ? { from: { not: null } } : {}) }, orderBy: [{ at: "desc" }, { id: "asc" }], take, include: { rfq: { select: { id: true, ref: true, title: true, bids: { where: { archivedAt: null }, select: { id: true }, take: 1 } } } } }) : [],
      vendors && want("vendor") ? this.prisma.vendorInvite.findMany({ where: { tenantId, respondedAt: { not: null }, vendorRfq: { archivedAt: null, ...(u.level === "super" ? {} : { bidId: { in: (await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u), select: { id: true } })).map((b) => b.id) } }) } }, orderBy: [{ respondedAt: "desc" }, { id: "asc" }], take, select: { id: true, vendorId: true, status: true, respondedAt: true, vendorRfq: { select: { id: true, ref: true, title: true } } } }) : [],
    ]);
    const people = new Map((await this.prisma.user.findMany({ where: { tenantId, id: { in: stages.flatMap((s) => s.byId ?? []) } }, select: { id: true, name: true } })).map((p) => [p.id, p.name]));
    const names = new Map((await this.prisma.company.findMany({ where: { tenantId, id: { in: answers.map((a) => a.vendorId) } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
    const items = [
      ...stages.map((s) => ({ id: s.id, kind: s.from ? "stage" : "received", at: s.at, ref: s.rfq.ref, title: s.rfq.title, link: s.rfq.bids[0] ? `/bids/${s.rfq.bids[0].id}` : `/rfqs/${s.rfq.id}`, text: RFQ_STAGE_LABELS[s.to as RfqStage] ?? s.to, by: s.byId ? people.get(s.byId) ?? null : null, note: s.note })),
      ...answers.map((a) => ({ id: a.id, kind: "vendor", at: a.respondedAt!, ref: a.vendorRfq.ref, title: a.vendorRfq.title, link: `/procurement/${a.vendorRfq.id}`, text: a.status === "DECLINED" ? "declined" : "answered", by: names.get(a.vendorId) ?? null, note: null })),
    ].sort((a, b) => +b.at - +a.at || a.id.localeCompare(b.id));
    return { items: items.slice(n * size, (n + 1) * size), vendors, more: items.length > (n + 1) * size && n < 24 };
  }

  /** The figures on the management tiles. A part the person has no right to is missing from the answer, not zero. */
  @RequireFeature("dashboard", "view")
  @Get("hub")
  async hub(@CurrentUser() u: AuthUser) {
    const tenantId = u.tenantId as string; const now = new Date(); const month = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
    const sees = { clients: can(u, "clients"), vendors: can(u, "vendors"), requests: can(u, "procurement"), projects: can(u, "pm_dashboard"), lists: can(u, "bids") || can(u, "rfqs") || can(u, "clients"), people: u.level !== "member" && can(u, "users"), imports: IMPORT_KINDS.some((k) => mayImport(u, k)) };
    const clients = { tenantId, archivedAt: null, type: { in: ["CLIENT" as const, "PROSPECT" as const, "PARTNER" as const, "BOTH" as const] } }, vendors = { tenantId, archivedAt: null, type: { in: ["VENDOR" as const, "BOTH" as const] } };
    // The same limits as on the pages behind the tiles: Super Admins see everything, others what belongs to their bids.
    const mine = u.level === "super" || !(sees.requests || sees.projects) ? null : (await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u), select: { id: true } })).map((b) => b.id);
    const asked = { tenantId, status: { in: ["INVITED", "VIEWED"] }, respondedAt: null, vendorRfq: { status: "SENT", archivedAt: null, ...(mine ? { bidId: { in: mine } } : {}) } };
    const projects = { AND: [{ tenantId, OR: [{ externalId: { not: null } }, { pushStatus: "PUSHED" }] }, mine && !can(u, "pm_dashboard", "full") ? { bidId: { in: mine } } : {}] };
    const teams = sees.people ? await workspaceScope(this.prisma, u) : null; const people = { tenantId, deletedAt: null, status: "ACTIVE" as const, ...(teams ? { workspaceId: { in: teams } } : {}) };
    const [c, cNew, last, v, waiting, running, late, lists, active, pending] = await Promise.all([
      sees.clients ? this.prisma.company.count({ where: clients }) : 0, sees.clients ? this.prisma.company.count({ where: { ...clients, createdAt: { gte: month } } }) : 0,
      sees.imports ? this.prisma.importRun.findFirst({ where: { AND: [importScope(u), { status: "DONE" }] }, orderBy: { createdAt: "desc" }, select: { createdAt: true, kind: true, added: true, rows: true, failed: true } }) : null,
      sees.vendors ? this.prisma.company.count({ where: vendors }) : 0, sees.requests ? this.prisma.vendorInvite.count({ where: asked }) : 0,
      sees.projects ? this.prisma.projectTracking.count({ where: { AND: [projects, { state: { in: OPEN_PROJECT } }] } }) : 0, sees.projects ? this.prisma.projectTracking.count({ where: { AND: [projects, { state: { in: OPEN_PROJECT }, expectedCompletion: { lt: new Date(+now - 86400_000) } }] } }) : 0,
      sees.lists ? this.prisma.masterItem.groupBy({ by: ["list"], where: { tenantId, active: true }, _count: true }) : [],
      sees.people ? this.prisma.user.count({ where: people }) : 0, sees.people ? this.prisma.user.count({ where: { ...people, activatedAt: null } }) : 0,
    ]);
    return {
      ...(sees.clients ? { clients: { total: c, addedThisMonth: cNew } } : {}), ...(sees.imports ? { imports: { last } } : {}), ...(sees.vendors ? { vendors: { total: v } } : {}), ...(sees.requests ? { requests: { waiting } } : {}),
      ...(sees.projects ? { projects: { active: running, late } } : {}), ...(sees.lists ? { masterData: { lists: lists.length, entries: lists.reduce((n, x) => n + x._count, 0) } } : {}), ...(sees.people ? { people: { active, pending } } : {}),
    };
  }

  @RequireFeature("dashboard", "view")
  @Get()
  async dashboard(@CurrentUser() u: AuthUser) {
    const now = new Date();
    const in14 = new Date(Date.now() + 14 * 86400_000);
    const scopeWhere = await bidWhere(this.prisma, u, { archivedAt: null });
    // A figure is only worked out from records the person may open: without the feature its part stays empty.
    const seeBids = can(u, "bids"), seeRfqs = can(u, "rfqs");
    const [bids, rfqs] = await Promise.all([
      this.prisma.bid.findMany({ where: seeBids ? scopeWhere : NOTHING, select: { id: true, ref: true, rfqId: true, title: true, status: true, category: true, currency: true, quotedValue: true, awardedValue: true, dueAt: true, createdAt: true, updatedAt: true, ownerId: true, workspaceId: true, client: { select: { id: true, name: true } } } }),
      this.prisma.rfq.findMany({ where: seeRfqs ? await rfqWhere(this.prisma, u, { archivedAt: null }) : NOTHING, select: { id: true, ref: true, title: true, status: true, priority: true, dueAt: true, createdAt: true, assigneeId: true, workspaceId: true } }),
    ]);
    const seeSelling = can(u, "view_selling");
    const seeMargins = can(u, "view_margins");
    const count = (s: string[]) => bids.filter((b) => s.includes(b.status)).length;
    const won = count(["won", "converted_to_project"]);
    const partial = count(["partially_won"]);
    const lost = count(["lost"]);
    const decided = won + partial + lost;
    const sumBy = (rows: typeof bids, f: (b: (typeof bids)[number]) => unknown) => {
      const out: Record<string, string> = {};
      for (const b of rows) {
        const v = f(b);
        if (v === null || v === undefined) continue;
        out[b.currency] = new Decimal(out[b.currency] ?? 0).add(String(v)).toFixed(2);
      }
      return out;
    };

    const months: { month: string; created: number; won: number; lost: number; submitted: number }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
      const end = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1));
      const inMonth = (x: Date) => x >= d && x < end;
      months.push({
        month: d.toISOString().slice(0, 7),
        created: bids.filter((b) => inMonth(b.createdAt)).length,
        won: bids.filter((b) => ["won", "partially_won", "converted_to_project"].includes(b.status) && inMonth(b.updatedAt)).length,
        lost: bids.filter((b) => b.status === "lost" && inMonth(b.updatedAt)).length,
        submitted: bids.filter((b) => SUBMITTED.includes(b.status) && inMonth(b.updatedAt)).length,
      });
    }

    const statusCounts = Object.entries(bids.reduce<Record<string, number>>((a, b) => ((a[b.status] = (a[b.status] ?? 0) + 1), a), {})).map(([status, n]) => ({ status, label: BID_STATUS_LABELS[status as BidStatus] ?? status, count: n }));
    const categories = ["quantitative", "qualitative", "mixed", "other"].map((c) => ({ category: c, count: bids.filter((b) => b.category === c).length, won: bids.filter((b) => b.category === c && ["won", "partially_won", "converted_to_project"].includes(b.status)).length }));
    const clientMap = new Map<string, { id: string; name: string; bids: number; won: number }>();
    for (const b of bids) {
      const c = clientMap.get(b.client.id) ?? { id: b.client.id, name: b.client.name, bids: 0, won: 0 };
      c.bids++;
      if (["won", "partially_won", "converted_to_project"].includes(b.status)) c.won++;
      clientMap.set(b.client.id, c);
    }

    const withBid = new Set(bids.map((b) => b.rfqId));
    const deadlines = [
      // A request that already has a bid is listed once, as the bid.
      ...rfqs.filter((r) => !withBid.has(r.id) && r.dueAt && OPEN_RFQ.includes(r.status) && r.dueAt <= in14).map((r) => ({ kind: "rfq", id: r.id, ref: r.ref, title: r.title, dueAt: r.dueAt!, overdue: r.dueAt! < now })),
      ...bids.filter((b) => b.dueAt && OPEN_BID.includes(b.status) && b.dueAt <= in14).map((b) => ({ kind: "bid", id: b.id, ref: b.ref, title: b.title, dueAt: b.dueAt!, overdue: b.dueAt! < now })),
    ].sort((a, b) => +a.dueAt - +b.dueAt).slice(0, 12);

    const history = await this.prisma.bidStatusHistory.findMany({ where: { bid: seeBids ? scopeWhere : NOTHING }, orderBy: { at: "desc" }, take: 15, include: { bid: { select: { ref: true, title: true } } } });
    const people = new Map((await this.prisma.user.findMany({ where: { tenantId: u.tenantId as string }, select: { id: true, name: true, workspaceId: true, title: true, role: true, status: true } })).map((p) => [p.id, p]));

    const base = {
      level: u.level,
      rfqs: {
        total: rfqs.length,
        new: rfqs.filter((r) => r.status === "NEW").length,
        underEvaluation: rfqs.filter((r) => ["IN_REVIEW", "ASSIGNED"].includes(r.status)).length,
        inProgress: rfqs.filter((r) => r.status === "IN_PROGRESS").length,
        quoted: rfqs.filter((r) => r.status === "QUOTED").length,
        awaitingQuotation: rfqs.filter((r) => OPEN_RFQ.includes(r.status)).length,
      },
      bids: {
        total: bids.length,
        active: count(OPEN_BID),
        drafts: count(["draft", "under_analysis", "procurement_pending"]),
        prepared: count(["quotation_prepared"]),
        awaitingApproval: count(["approval_pending"]),
        approved: count(["approved", "scheduled"]),
        submitted: count(SUBMITTED),
        negotiation: count(["negotiation"]),
        won, partiallyWon: partial, lost,
        onHold: count(["on_hold"]), noBid: count(["no_bid"]), expired: count(["expired"]),
        winRate: decided ? Math.round(((won + partial) / decided) * 1000) / 10 : null,
      },
      values: seeSelling ? {
        quoted: sumBy(bids.filter((b) => !["draft", "cancelled", "no_bid"].includes(b.status)), (b) => b.quotedValue),
        pipeline: sumBy(bids.filter((b) => [...OPEN_BID, ...SUBMITTED].includes(b.status)), (b) => b.quotedValue),
        awarded: sumBy(bids, (b) => b.awardedValue),
        expectedProfit: seeMargins ? await this.expectedProfit(bids.filter((b) => [...OPEN_BID, ...SUBMITTED].includes(b.status)).map((b) => b.id)) : null,
      } : null,
      statusCounts, categories, monthly: months,
      topClients: !can(u, "clients") ? [] : [...clientMap.values()].sort((a, b) => b.bids - a.bids).slice(0, 6),
      deadlines,
      recentActivity: history.map((h) => ({ at: h.at, ref: h.bid.ref, title: h.bid.title, bidId: h.bidId, from: h.from, to: h.to, toLabel: BID_STATUS_LABELS[h.to as BidStatus] ?? h.to, by: people.get(h.byId)?.name ?? "Someone", note: h.note })),
    };
    // One total in the reporting currency, only from stored exchange rates; currencies without a rate are listed, not guessed.
    const fx = base.values ? await this.fx.table(u.tenantId as string) : null;
    const converted = base.values && fx ? { base: fx.base, quoted: convertTotals(base.values.quoted, fx), pipeline: convertTotals(base.values.pipeline, fx), awarded: convertTotals(base.values.awarded, fx), expectedProfit: base.values.expectedProfit ? convertTotals(base.values.expectedProfit, fx) : null } : null;
    Object.assign(base, { converted });

    if (u.level === "super") {
      const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string }, include: { plan: true } });
      const workspaces = await this.prisma.workspace.findMany({ where: { tenantId: t.id, archivedAt: null }, include: { _count: { select: { users: { where: { status: "ACTIVE" } } } } } });
      const capacity = await seats(this.prisma, this.catalog, t);
      const roles = await this.prisma.user.groupBy({ by: ["role"], where: { tenantId: t.id, status: "ACTIVE" }, _count: true });
      const inRole = (r: string) => roles.find((x) => x.role === r)?._count ?? 0;
      const clients = await this.prisma.company.count({ where: { tenantId: t.id, type: { not: "VENDOR" }, archivedAt: null } });
      return {
        ...base,
        organisation: { name: t.name, plan: t.plan?.name ?? null, validUntil: t.validUntil, status: t.status, clients },
        capacity, people: { superAdmins: inRole("SUPER_ADMIN"), admins: inRole("ADMIN"), members: inRole("MEMBER"), teams: workspaces.length },
        workspacePerformance: workspaces.map((w) => ({
          id: w.id, name: w.name, kind: w.kind, users: w._count.users,
          rfqs: rfqs.filter((r) => r.workspaceId === w.id).length,
          bids: bids.filter((b) => b.workspaceId === w.id).length,
          won: bids.filter((b) => b.workspaceId === w.id && ["won", "partially_won", "converted_to_project"].includes(b.status)).length,
        })),
      };
    }

    if (u.level === "admin") {
      const scope = await workspaceScope(this.prisma, u);
      const team = [...people.values()].filter((p) => p.role === "MEMBER" && p.status === "ACTIVE" && (scope === null || (!!p.workspaceId && scope.includes(p.workspaceId))));
      return {
        ...base,
        teamWorkload: !can(u, "workload") && !can(u, "team_performance") ? [] : team.map((p) => ({
          id: p.id, name: p.name, title: p.title,
          openRfqs: rfqs.filter((r) => r.assigneeId === p.id && OPEN_RFQ.includes(r.status)).length,
          activeBids: bids.filter((b) => b.ownerId === p.id && OPEN_BID.includes(b.status)).length,
          submitted: bids.filter((b) => b.ownerId === p.id && SUBMITTED.includes(b.status)).length,
          won: bids.filter((b) => b.ownerId === p.id && ["won", "partially_won", "converted_to_project"].includes(b.status)).length,
        })),
        unassignedRfqs: rfqs.filter((r) => !r.assigneeId && OPEN_RFQ.includes(r.status)).map((r) => ({ id: r.id, ref: r.ref, title: r.title, priority: r.priority, dueAt: r.dueAt })),
        pendingApprovals: count(["approval_pending"]),
      };
    }

    // Member
    const mine = bids.filter((b) => b.ownerId === u.id);
    const startToday = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
    return {
      ...base,
      myWork: {
        assignedRfqs: rfqs.filter((r) => r.assigneeId === u.id && OPEN_RFQ.includes(r.status)).map((r) => ({ id: r.id, ref: r.ref, title: r.title, priority: r.priority, dueAt: r.dueAt, status: r.status })),
        newAssignments: rfqs.filter((r) => r.assigneeId === u.id && r.status === "ASSIGNED").length,
        preparing: mine.filter((b) => ["draft", "under_analysis", "procurement_pending", "quotation_prepared", "revised"].includes(b.status)).map((b) => ({ id: b.id, ref: b.ref, title: b.title, status: b.status, dueAt: b.dueAt })),
        pendingQuotations: mine.filter((b) => ["quotation_prepared", "approval_pending"].includes(b.status)).length,
        completed: mine.filter((b) => ["approved", "scheduled", ...SUBMITTED, "won", "partially_won", "lost"].includes(b.status)).length,
        dueToday: deadlines.filter((d) => d.dueAt < new Date(startToday.getTime() + 86400_000)).length,
        performance: { bids: mine.length, submitted: mine.filter((b) => SUBMITTED.includes(b.status)).length, won: mine.filter((b) => ["won", "partially_won", "converted_to_project"].includes(b.status)).length, lost: mine.filter((b) => b.status === "lost").length },
      },
    };
  }
}
