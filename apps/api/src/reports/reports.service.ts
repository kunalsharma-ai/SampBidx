import { companyClock, dayText, fileDay, stamp } from "../company/clock";
import { companyFormat } from "../company/limits";
import { reasonOf } from "../company/limits";
import { closedTenantIds } from "../common/organisation";
import { hasIndustry } from "../ops/query";
import { backgroundJobs } from "../common/jobs";
import { BadRequestException, ForbiddenException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { createHash, randomBytes } from "crypto";
import { join } from "path";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { applyCalculated, bidMetrics, BID_STATUS_LABELS, BidStatus, CATEGORY_KEYS, CATEGORY_LABEL, ColumnDef, countryByCode, groupRows, localParts, LOST_REASONS, WON_REASONS, type Outcome, PERIODS, Period, QuoteResult, REPORTS, resolvePeriod, daySpan, localToday, Row, sortRows, Source, SOURCE_COLUMNS, zonedTime, toBase, type CalcField, type DateBasis, type ReportDef, escapeHtml, mailButton, mailFacts, mailSmall } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { FxService } from "../fx/fx";
import { can, type AuthUser } from "../common/context";
import { bidWhere, rfqWhere, workspaceScope } from "../common/scope";
import { AuditService } from "../common/audit.service";
import { NotifyService } from "../notifications/notify.service";
import { SmtpService } from "../smtp/smtp.service";
import { DocumentsService } from "../documents/documents.service";
import { zip } from "../common/zip";
import { BiFacts, type FINANCIAL } from "../bi/bi.facts";
import { BiService } from "../bi/bi.service";

const FONTS = join(__dirname, "..", "..", "assets", "fonts");
const DECIDED = ["won", "lost", "partially_won", "converted_to_project", "cancelled", "no_bid", "expired"];
const LINK_DAYS = 7;

export interface ReportParams {
  period?: Period; from?: string | null; to?: string | null; basis?: DateBasis; compare?: boolean;
  status?: string[]; category?: string[]; clientIds?: string[]; clientGroup?: string; ownerIds?: string[]; workspaceIds?: string[];
  industry?: string; country?: string; search?: string;
  /** These narrow every report to the bids that match, whatever the report lists */
  vendorIds?: string[]; bidRef?: string; methodology?: string; projectState?: string[]; financial?: (typeof FINANCIAL)[number]; tat?: string;
  /** The filters of an Analytics page, as in its address */
  bi?: Record<string, string>;
  sentBefore?: string; minRevision?: string; hasDiscount?: string;
  columns?: string[]; groupBy?: string | null; sort?: { key: string; dir: "asc" | "desc" }[]; calculated?: CalcField[];
}
export interface ReportConfig { key: string; name: string; source: Source; params: ReportParams; def?: ReportDef; /** Set when the report is a page of Analytics */ page?: string }

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
/** The recorded choice decides the wording, so one reason never appears twice after a label was reworded. */
const reasonText = (o: Outcome | null, text: string | null, won: boolean) => (o?.primary && o.primary !== "custom" ? ((won ? WON_REASONS : LOST_REASONS) as Record<string, string>)[o.primary] ?? text : text);
const num = (v: unknown) => (v == null || v === "" ? null : String(v));

@Injectable()
export class ReportsService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Reports");
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private audit: AuditService, private notify: NotifyService, private smtp: SmtpService, private docs: DocumentsService, private fx: FxService, private facts: BiFacts, private bi: BiService) {}

  onModuleInit() {
    if (!backgroundJobs()) return;
    this.timer = setInterval(() => this.tick().catch((e) => this.log.warn(String(e))), 60_000);
  }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Which sensitive columns this person may receive. Removed values never leave the server. */
  allowed(u: AuthUser) { return { selling: can(u, "view_selling"), cost: can(u, "view_costs"), margin: can(u, "view_margins") }; }
  sourceAllowed(u: AuthUser, s: Source) {
    switch (s) {
      case "vendor_quotes": case "purchase_orders": return can(u, "procurement") && can(u, "view_costs");
      case "audit": return can(u, "audit");
      case "schedules": return can(u, "scheduling");
      case "followups": return can(u, "follow_ups");
      case "rfqs": return can(u, "rfqs");
      default: return can(u, "bids");
    }
  }
  visibleColumns(u: AuthUser, source: Source) {
    const a = this.allowed(u);
    return SOURCE_COLUMNS[source].filter((c) => !c.sensitivity || a[c.sensitivity]);
  }

  /** Resolves a library key or a saved report to a config the person can run. */
  async resolve(u: AuthUser, key: string, params: ReportParams = {}): Promise<ReportConfig> {
    if (key.startsWith("saved:")) {
      const id = key.slice(6);
      const s = await this.prisma.savedReport.findFirst({ where: { id, tenantId: u.tenantId as string, archivedAt: null, OR: [{ ownerId: u.id }, { shared: true }] } });
      if (!s) throw new NotFoundException("Saved report not found");
      const cfg = s.config as ReportParams;
      if (s.source === "analytics") { this.bi.check(u, (s.baseKey ?? "").slice(3)); return { key, name: s.name, source: "bids", page: s.baseKey!.slice(3), params: { bi: { ...cfg.bi, ...params.bi } } }; }
      return { key, name: s.name, source: s.source as Source, params: { ...cfg, ...this.clean(params) } };
    }
    if (key.startsWith("bi:")) { const page = this.bi.check(u, key.slice(3)); return { key, name: page.name, source: "bids", page: page.key, params: { bi: params.bi ?? {} } }; }
    if (key === "custom") {
      const src = (params as { source?: Source }).source;
      if (!src || !SOURCE_COLUMNS[src]) throw new BadRequestException("Choose a data source");
      return { key, name: "Custom report", source: src, params };
    }
    const def = REPORTS.find((r) => r.key === key);
    if (!def) throw new NotFoundException("Report not found");
    const preset: ReportParams = {};
    for (const [k, v] of Object.entries(def.preset ?? {})) (preset as Record<string, unknown>)[k] = v;
    return { key, name: def.name, source: def.source, def, params: { basis: def.basis, groupBy: def.groupBy ?? null, columns: def.columns, ...preset, ...this.clean(params) } };
  }
  private clean(p: ReportParams) { return Object.fromEntries(Object.entries(p).filter(([, v]) => v !== undefined && v !== null && v !== "" && !(Array.isArray(v) && !v.length))) as ReportParams; }

  /** Runs a report with the person's own scope and permissions. */
  async run(u: AuthUser, cfg: ReportConfig, opts: { limit?: number } = {}) {
    if (cfg.page) throw new BadRequestException("Open this page in Analytics");
    if (!this.sourceAllowed(u, cfg.source)) throw new ForbiddenException("You do not have access to this report's data");
    const a = this.allowed(u);
    if (cfg.def?.needs?.some((n) => !a[n])) throw new ForbiddenException("This report needs commercial access you do not have");
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string } });
    const fy = Number((t.settings as { financialYearStart?: number }).financialYearStart ?? 4);
    const p = cfg.params;
    const period = PERIODS.includes(p.period as Period) ? (p.period as Period) : "all";
    // Once the company has chosen its time zone, a day starts and ends there; before that it is a UTC day.
    const own = companyFormat(t.settings); const days = resolvePeriod(period, own ? localToday(new Date(), own.timeZone) : new Date(), fy, { from: p.from, to: p.to }, own?.weekStart ?? 1);
    const range = own ? { ...daySpan(days.from, days.to, own.timeZone), previous: days.previous ? (daySpan(days.previous.from, days.previous.to, own.timeZone) as { from: Date; to: Date }) : null } : days;
    let rows = await this.dataset(u, cfg.source, p, range);
    const cols = this.visibleColumns(u, cfg.source);
    const calc = (p.calculated ?? []).filter((c) => /^[a-z]\w{0,30}$/i.test(c.key) && !cols.some((x) => x.key === c.key)).slice(0, 10);
    // Calculated fields only see columns the person is allowed to see.
    rows = applyCalculated(rows, calc);
    const allCols: ColumnDef[] = [...cols, ...calc.map((c) => ({ key: c.key, label: c.label || c.key, type: "number" as const }))];
    const wanted = p.columns?.length ? allCols.filter((c) => p.columns!.includes(c.key) || calc.some((x) => x.key === c.key)) : allCols;
    const columns = wanted.length ? wanted : allCols;
    rows = sortRows(rows, (p.sort ?? []).filter((s) => allCols.some((c) => c.key === s.key)));
    const groupBy = p.groupBy && allCols.some((c) => c.key === p.groupBy) ? p.groupBy : null;
    const groups = groupBy ? groupRows(rows, groupBy, columns) : null;
    let metrics: ReturnType<ReportsService["metrics"]> | null = null;
    let previous: ReturnType<ReportsService["metrics"]> | null = null;
    if (cfg.source === "bids") {
      metrics = this.metrics(u, rows);
      if (p.compare && range.previous) previous = this.metrics(u, await this.dataset(u, "bids", p, { from: range.previous.from, to: range.previous.to }));
    }
    const total = rows.length;
    const out = opts.limit ? rows.slice(0, opts.limit) : rows;
    return {
      key: cfg.key, name: cfg.name, source: cfg.source, period, range: { from: iso(range.from), to: iso(range.to), previous: range.previous ? { from: iso(range.previous.from), to: iso(range.previous.to) } : null },
      columns, availableColumns: allCols, groupBy, groups, metrics, previous, total, truncated: total > out.length, rows: out.map((r) => Object.fromEntries([...columns.map((c) => [c.key, r[c.key] ?? null]), ...(r.category !== undefined ? [["category", r.category]] : []), ...(r.currency !== undefined ? [["currency", r.currency]] : [])])) as Row[],
      hiddenSensitive: SOURCE_COLUMNS[cfg.source].filter((c) => c.sensitivity && !a[c.sensitivity]).map((c) => c.label),
    };
  }

  metrics(u: AuthUser, rows: Row[]) {
    const m = bidMetrics(rows.map((r) => ({ status: String(r.status), currency: String(r.currency ?? ""), quotedValue: r.quotedValue as string | null, awardedValue: r.awardedValue as string | null, turnaroundHours: r.turnaroundHours as number | null, sent: !!r.sentAt, projectConverted: r.projectConverted === "Yes" })));
    if (!can(u, "view_selling")) return { ...m, quoted: null, awarded: null, lostValue: null };
    return m;
  }

  // ------------------------------------------------------------------ Data sources
  /** The bids that match the filters which hang on other records, found the same way as in Analytics. Null means no such filter. */
  private async matching(u: AuthUser, p: ReportParams) {
    if (!p.vendorIds?.length && !p.bidRef && !p.methodology && !p.projectState?.length && !p.financial && !p.tat) return null;
    const d = await this.facts.load(u, { period: "all", vendorId: p.vendorIds?.join(","), bidRef: p.bidRef, methodology: p.methodology, projectState: p.projectState?.join(","), financial: p.financial, tat: p.tat }); return d.bids.map((b) => b.id);
  }
  async dataset(u: AuthUser, source: Source, p: ReportParams, range: { from: Date | null; to: Date | null }): Promise<Row[]> {
    const tid = u.tenantId as string;
    const inRange = (d: Date | null | undefined) => !range.from || (!!d && d >= range.from && (!range.to || d < range.to));
    const a = this.allowed(u);
    const people = new Map((await this.prisma.user.findMany({ where: { tenantId: tid }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const wsNames = new Map((await this.prisma.workspace.findMany({ where: { tenantId: tid }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    const only = await this.matching(u, p); const mine = only ? { OR: [{ rfqId: { in: only } }, { id: { in: only } }] } : {};
    const scopeBids = async () => this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { archivedAt: null, AND: [mine] }), select: { id: true, ref: true, clientId: true, client: { select: { name: true } } } });

    if (source === "bids" || source === "components") {
      const where = await bidWhere(this.prisma, u, {
        archivedAt: null,
        ...(p.status?.length ? { status: { in: p.status } } : {}),
        ...(p.category?.length ? { category: { in: p.category } } : {}),
        ...(p.clientIds?.length ? { clientId: { in: p.clientIds } } : {}),
        ...(p.ownerIds?.length ? { ownerId: { in: p.ownerIds } } : {}),
        ...(p.workspaceIds?.length ? { workspaceId: { in: p.workspaceIds } } : {}),
        // Under AND, because OR already limits the bids to those the person may see.
        AND: [mine, ...(p.industry ? [{ OR: hasIndustry([p.industry]) }] : []), ...(p.search ? [{ OR: [{ ref: { contains: p.search, mode: "insensitive" as const } }, { title: { contains: p.search, mode: "insensitive" as const } }] }] : [])],
        ...(p.clientGroup ? { client: { clientGroup: p.clientGroup } } : {}),
        ...(p.country ? { countries: { some: { country: p.country } } } : {}),
        ...(p.minRevision ? { revision: { gte: Number(p.minRevision) || 1 } } : {}),
      });
      const fx = await this.fx.table(tid);
      const bids = await this.prisma.bid.findMany({
        where, orderBy: { createdAt: "desc" },
        select: { id: true, ref: true, title: true, category: true, industry: true, status: true, currency: true, ownerId: true, workspaceId: true, revision: true, quotedValue: true, awardedValue: true, outcome: true, outcomeReason: true, pricingResult: true, createdAt: true,
          client: { select: { name: true, clientGroup: true } }, rfq: { select: { createdAt: true } }, countries: { select: { country: true } }, history: { select: { to: true, at: true }, orderBy: { at: "asc" } } },
      });
      const ids = bids.map((b) => b.id);
      const [pos, remarks, fups, projects] = await Promise.all([
        a.cost ? this.prisma.purchaseOrder.findMany({ where: { tenantId: tid, bidId: { in: ids }, status: { not: "CANCELLED" } }, select: { bidId: true, total: true, currency: true } }) : [],
        this.prisma.bidRemark.findMany({ where: { tenantId: tid, bidId: { in: ids } }, orderBy: { createdAt: "desc" }, select: { bidId: true, text: true, kind: true } }),
        this.prisma.followUpEvent.groupBy({ by: ["sequenceId"], where: { tenantId: tid, kind: "SENT", sequence: { bidId: { in: ids } } }, _count: true }),
        this.prisma.projectTracking.findMany({ where: { tenantId: tid, bidId: { in: ids } }, select: { bidId: true } }),
      ]);
      const seqs = fups.length ? await this.prisma.followUpSequence.findMany({ where: { id: { in: fups.map((f) => f.sequenceId) } }, select: { id: true, bidId: true } }) : [];
      const fupByBid = new Map<string, number>();
      for (const f of fups) { const b = seqs.find((s) => s.id === f.sequenceId)?.bidId; if (b) fupByBid.set(b, (fupByBid.get(b) ?? 0) + f._count); }
      const lastRemark = new Map<string, string>();
      for (const r of remarks) if (!lastRemark.has(r.bidId)) lastRemark.set(r.bidId, r.text.slice(0, 200));
      const replied = new Set(remarks.filter((r) => r.kind === "CLIENT_FEEDBACK").map((r) => r.bidId));
      const projectSet = new Set(projects.map((x) => x.bidId));
      const now = Date.now();
      const rows: Row[] = [];
      for (const b of bids) {
        const sent = b.history.find((h) => h.to === "quotation_sent")?.at ?? null;
        const decided = [...b.history].reverse().find((h) => DECIDED.includes(h.to))?.at ?? null;
        const received = b.rfq?.createdAt ?? b.createdAt;
        const basisDate = { received, created: b.createdAt, sent, decided }[p.basis ?? "created"];
        if (!inRange(basisDate)) continue;
        if (p.sentBefore && (!sent || now - sent.getTime() < Number(p.sentBefore) * 86400_000)) continue;
        const r = b.pricingResult as QuoteResult | null;
        if (p.hasDiscount && !(r && Number(r.discountTotal) > 0)) continue;
        const quoted = num(b.quotedValue ?? r?.grandTotal);
        const lostValue = b.status === "lost" ? quoted : b.status === "partially_won" && quoted && b.awardedValue ? (Number(quoted) - Number(b.awardedValue)).toFixed(2) : null;
        const poCost = pos.filter((x) => x.bidId === b.id && x.currency === b.currency).reduce((s, x) => s + Number(x.total), 0);
        const outcome = ["won", "converted_to_project"].includes(b.status) ? "Won" : b.status === "partially_won" ? "Partially won" : b.status === "lost" ? "Lost" : DECIDED.includes(b.status) ? "Closed" : "Open";
        const base: Row = {
          ref: b.ref, title: b.title, client: b.client.name, clientGroup: b.client.clientGroup, category: b.category, industry: b.industry, countries: b.countries.map((c) => countryByCode(c.country)?.name ?? c.country).join(", "),
          countryCount: b.countries.length, owner: people.get(b.ownerId) ?? null, workspace: b.workspaceId ? wsNames.get(b.workspaceId) ?? null : null,
          status: b.status, statusLabel: BID_STATUS_LABELS[b.status as BidStatus] ?? b.status, outcome, revision: b.revision, currency: b.currency,
          receivedAt: iso(received), createdAt: iso(b.createdAt), sentAt: iso(sent), decidedAt: iso(decided),
          turnaroundHours: sent ? Math.round(((sent.getTime() - received.getTime()) / 3600_000) * 10) / 10 : null,
          responseDays: sent && decided ? Math.round((decided.getTime() - sent.getTime()) / 86400_000) : null,
          reason: reasonText(b.outcome as Outcome | null, b.outcomeReason, outcome.includes("on")), followUps: fupByBid.get(b.id) ?? 0, lastRemark: lastRemark.get(b.id) ?? null, projectConverted: projectSet.has(b.id) || b.status === "converted_to_project" ? "Yes" : "No",
          responded: replied.has(b.id) ? 1 : 0,
        };
        if (a.selling) Object.assign(base, { quotedValueBase: toBase(quoted, b.currency, fx), awardedValueBase: toBase(num(b.awardedValue ?? (["won", "converted_to_project"].includes(b.status) ? quoted : null)), b.currency, fx) });
        if (a.selling) Object.assign(base, { quotedValue: quoted, awardedValue: num(b.awardedValue ?? (["won", "converted_to_project"].includes(b.status) ? quoted : null)), lostValue, discount: r && Number(r.discountTotal) > 0 ? r.discountTotal : null });
        if (a.cost) Object.assign(base, { cost: r?.internal?.totalCost ?? null, procurementCost: poCost ? poCost.toFixed(2) : null });
        if (a.margin) Object.assign(base, { profit: r?.internal?.grossProfit ?? null, marginPct: r?.internal?.grossMarginPercent ?? null });
        if (source === "components") {
          for (const c of r?.components ?? []) rows.push({ ref: b.ref, client: b.client.name, masterCategory: b.category, component: c.component, status: b.status, currency: b.currency, ...(a.selling ? { subtotal: c.subtotal, net: c.net } : {}) });
        } else rows.push(base);
      }
      return source === "components" && p.category?.length === undefined ? rows.filter((r) => r.masterCategory === "mixed") : rows;
    }

    if (source === "rfqs") {
      const rfqs = await this.prisma.rfq.findMany({
        where: await rfqWhere(this.prisma, u, { archivedAt: null, ...(only ? { id: { in: only } } : {}), ...(p.clientIds?.length ? { clientId: { in: p.clientIds } } : {}), ...(p.status?.length ? { status: { in: p.status } } : {}) }),
        orderBy: { createdAt: "desc" }, select: { id: true, ref: true, title: true, source: true, priority: true, status: true, assigneeId: true, workspaceId: true, createdAt: true, dueAt: true, client: { select: { name: true } }, bids: { select: { history: { where: { to: "quotation_sent" }, select: { at: true }, orderBy: { at: "asc" }, take: 1 } } } },
      });
      return rfqs.filter((r) => inRange(r.createdAt)).map((r) => {
        const first = r.bids.flatMap((b) => b.history.map((h) => h.at)).sort((x, y) => +x - +y)[0];
        return { ref: r.ref, title: r.title, client: r.client?.name ?? null, source: r.source, priority: r.priority, status: r.status, assignee: r.assigneeId ? people.get(r.assigneeId) ?? null : null, workspace: r.workspaceId ? wsNames.get(r.workspaceId) ?? null : null, receivedAt: iso(r.createdAt), dueAt: iso(r.dueAt), bids: r.bids.length, responseHours: first ? Math.round(((first.getTime() - r.createdAt.getTime()) / 3600_000) * 10) / 10 : null };
      });
    }

    const bidList = await scopeBids();
    const bidMap = new Map(bidList.map((b) => [b.id, b]));
    const bidIds = [...bidMap.keys()];
    if (source === "vendor_quotes") {
      const vendors = new Map((await this.prisma.company.findMany({ where: { tenantId: tid, type: "VENDOR" }, select: { id: true, name: true } })).map((v) => [v.id, v.name]));
      const invites = await this.prisma.vendorInvite.findMany({ where: { tenantId: tid, ...(p.vendorIds?.length ? { vendorId: { in: p.vendorIds } } : {}), vendorRfq: { bidId: { in: bidIds } } }, include: { vendorRfq: { select: { ref: true, bidId: true, sentAt: true } }, quotes: { orderBy: { version: "desc" }, take: 1 } } });
      const rows: Row[] = [];
      for (const i of invites) {
        const q = i.quotes[0];
        if (!inRange(q?.createdAt ?? i.sentAt)) continue;
        const lines = (q?.lines ?? [{}]) as { country?: string; cpi?: string; feasible?: number }[];
        for (const l of lines.length ? lines : [{}]) rows.push({ rfq: i.vendorRfq.ref, bid: bidMap.get(i.vendorRfq.bidId)?.ref ?? null, vendor: vendors.get(i.vendorId) ?? null, country: l.country ?? null, status: i.status, version: q?.version ?? null, currency: q?.currency ?? null, cpi: num(l.cpi), feasible: l.feasible ?? null, responseHours: i.respondedAt ? Math.round(((i.respondedAt.getTime() - i.sentAt.getTime()) / 3600_000) * 10) / 10 : null, submittedAt: iso(q?.createdAt) });
      }
      return rows;
    }
    if (source === "purchase_orders") {
      const vendors = new Map((await this.prisma.company.findMany({ where: { tenantId: tid, type: "VENDOR" }, select: { id: true, name: true } })).map((v) => [v.id, v.name]));
      const pos = await this.prisma.purchaseOrder.findMany({ where: { tenantId: tid, OR: [{ bidId: { in: bidIds } }, ...(u.level === "super" ? [{ bidId: null }] : [])] }, include: { invoices: true }, orderBy: { issuedAt: "desc" } });
      return pos.filter((x) => inRange(x.issuedAt)).map((x) => ({
        ref: x.ref, vendor: vendors.get(x.vendorId) ?? null, bid: x.bidId ? bidMap.get(x.bidId)?.ref ?? null : null, status: x.status, currency: x.currency, total: x.total.toFixed(2),
        invoiced: x.invoices.filter((i) => i.status !== "REJECTED").reduce((s, i) => s + Number(i.amount), 0).toFixed(2), paid: x.invoices.filter((i) => i.paidAt).reduce((s, i) => s + Number(i.amount), 0).toFixed(2),
        issuedAt: iso(x.issuedAt), delivered: (x.deliveries as { delivered?: number }[]).reduce((s, d) => s + (Number(d.delivered) || 0), 0),
      }));
    }
    if (source === "negotiations") {
      const vendors = new Map((await this.prisma.company.findMany({ where: { tenantId: tid, type: "VENDOR" }, select: { id: true, name: true } })).map((v) => [v.id, v.name]));
      const invites = new Map((await this.prisma.vendorInvite.findMany({ where: { tenantId: tid, vendorRfq: { bidId: { in: bidIds } } }, select: { id: true, vendorId: true, vendorRfq: { select: { bidId: true } } } })).map((i) => [i.id, i]));
      const entries = await this.prisma.negotiationEntry.findMany({ where: { tenantId: tid, OR: [{ bidId: { in: bidIds } }, { inviteId: { in: [...invites.keys()] } }] }, orderBy: { createdAt: "desc" } });
      return entries.filter((e) => inRange(e.createdAt)).map((e) => {
        const inv = e.inviteId ? invites.get(e.inviteId) : null;
        const bidId = e.bidId ?? inv?.vendorRfq.bidId;
        const amountOk = e.scope === "VENDOR" ? a.cost : a.selling;
        return { bid: bidId ? bidMap.get(bidId)?.ref ?? null : null, scope: e.scope === "VENDOR" ? "Vendor" : "Client", party: e.scope === "VENDOR" ? (inv ? vendors.get(inv.vendorId) ?? null : null) : bidId ? bidMap.get(bidId)?.client.name ?? null : null, kind: e.kind, country: e.country, currency: e.currency, amount: amountOk ? num(e.amount) : null, note: e.note, createdAt: iso(e.createdAt) };
      });
    }
    if (source === "schedules") {
      const s = await this.prisma.scheduledSend.findMany({ where: { tenantId: tid, bidId: { in: bidIds } }, orderBy: { sendAt: "desc" } });
      return s.filter((x) => inRange(x.sendAt)).map((x) => ({ bid: bidMap.get(x.bidId)?.ref ?? null, client: bidMap.get(x.bidId)?.client.name ?? null, subject: x.subject, status: x.status, sendAt: iso(x.sendAt), sentAt: iso(x.sentAt), lastError: x.lastError }));
    }
    if (source === "followups") {
      const seqs = await this.prisma.followUpSequence.findMany({ where: { tenantId: tid, bidId: { in: bidIds } }, include: { events: { orderBy: { at: "asc" } } } });
      const rows: Row[] = [];
      for (const s of seqs) {
        const replied = s.events.some((e) => e.kind === "REPLY");
        const sends = s.events.filter((e) => ["SENT", "REMINDER"].includes(e.kind));
        if (!sends.length && inRange(s.createdAt)) rows.push({ bid: bidMap.get(s.bidId!)?.ref ?? null, client: bidMap.get(s.bidId!)?.client.name ?? null, step: null, status: s.status, dueAt: iso(s.nextAt), sentAt: null, responded: replied ? "Yes" : "No" });
        sends.forEach((e, i) => { if (inRange(e.at)) rows.push({ bid: bidMap.get(s.bidId!)?.ref ?? null, client: bidMap.get(s.bidId!)?.client.name ?? null, step: (e.step ?? i) + 1, status: e.kind === "SENT" ? "Sent" : "Reminder", dueAt: null, sentAt: iso(e.at), responded: replied ? "Yes" : "No" }); });
      }
      return rows;
    }
    if (source === "remarks") {
      const r = await this.prisma.bidRemark.findMany({ where: { tenantId: tid, bidId: { in: bidIds } }, orderBy: { createdAt: "desc" } });
      return r.filter((x) => inRange(x.createdAt)).map((x) => ({ bid: bidMap.get(x.bidId)?.ref ?? null, client: bidMap.get(x.bidId)?.client.name ?? null, kind: x.kind, text: x.text, by: people.get(x.byId) ?? null, at: iso(x.createdAt) }));
    }
    if (source === "audit") {
      const ws = await workspaceScope(this.prisma, u);
      const actorIds = ws ? (await this.prisma.user.findMany({ where: { tenantId: tid, workspaceId: { in: ws } }, select: { id: true } })).map((x) => x.id) : null;
      const logs = await this.prisma.auditLog.findMany({ where: { tenantId: tid, ...(actorIds ? { actorId: { in: actorIds } } : {}), ...(range.from ? { at: { gte: range.from, ...(range.to ? { lt: range.to } : {}) } } : {}) }, orderBy: { at: "desc" }, take: 20000 });
      return logs.map((l) => ({ at: iso(l.at), user: (l.actorId && people.get(l.actorId)) || l.actorEmail, action: l.action, entity: [l.entityType, l.entityId].filter(Boolean).join(" "), ip: l.ip }));
    }
    return [];
  }

  // ------------------------------------------------------------------ Exports
  async createExport(u: AuthUser, key: string, params: ReportParams, format: string, structure = "SHEETS", scheduleId?: string) {
    if (!["xlsx", "csv", "pdf", "html", "json", "zip"].includes(format)) throw new BadRequestException("Unsupported format");
    const cfg = await this.resolve(u, key, params);
    if (cfg.page) { if (!can(u, "dashboard_export")) throw new ForbiddenException("You cannot download analytics"); if (!["xlsx", "csv", "pdf"].includes(format)) throw new BadRequestException("Analytics pages can be downloaded as Excel, PDF or CSV"); }
    else if (!this.sourceAllowed(u, cfg.source)) throw new ForbiddenException("You do not have access to this report's data");
    const ex = await this.prisma.reportExport.create({ data: { tenantId: u.tenantId as string, userId: u.id, reportKey: key, name: cfg.name, format, structure: ["SHEETS", "COMBINED", "FILES"].includes(structure) ? structure : "SHEETS", params: params as object, scheduleId } });
    await this.audit.log(u, "report.export", { entityType: "report", entityId: ex.id, details: { report: key, format, structure } });
    return ex;
  }

  /** Builds the file in the background with the requester's permissions as they are now. */
  async process(id: string) {
    const ex = await this.prisma.reportExport.findUnique({ where: { id } });
    const t = ex && (await this.prisma.tenant.findUnique({ where: { id: ex.tenantId }, select: { settings: true } }));
    return companyClock.run(companyFormat(t?.settings), () => this.build(id));
  }
  private async build(id: string) {
    const ex = await this.prisma.reportExport.findUnique({ where: { id } });
    if (!ex || ex.status !== "QUEUED") return null;
    await this.prisma.reportExport.update({ where: { id }, data: { status: "RUNNING", progress: 10 } });
    try {
      const u = await this.docs.actingUser(ex.userId);
      if (!u || !can(u, "reports")) throw new ForbiddenException("The requester no longer has access to reports");
      const cfg = await this.resolve(u, ex.reportKey, ex.params as ReportParams);
      const res = cfg.page ? null : await this.run(u, cfg);
      await this.prisma.reportExport.update({ where: { id }, data: { progress: 60 } });
      const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: ex.tenantId } });
      const company = (t.branding as { displayName?: string }).displayName || t.name;
      const file = res ? await this.render(res, ex.format, ex.structure, { company, by: u.name, at: new Date() }) : await this.bi.file(u, cfg.page!, cfg.params.bi ?? {}, ex.format, company);
      const att = await this.prisma.attachment.create({ data: { tenantId: ex.tenantId, ownerId: ex.userId, scope: "report", name: file.name, mime: file.mime, size: file.data.length, data: new Uint8Array(file.data) } });
      const token = randomBytes(24).toString("base64url");
      const done = await this.prisma.reportExport.update({ where: { id }, data: { status: "DONE", progress: 100, rows: res?.total ?? null, attachmentId: att.id, tokenHash: createHash("sha256").update(token).digest("hex"), expiresAt: new Date(Date.now() + LINK_DAYS * 86400_000), finishedAt: new Date() } });
      if (!ex.scheduleId) await this.notify.send([ex.userId], { category: "announcement", type: "report.ready", params: { name: ex.name, format: ex.format.toUpperCase() }, link: "/analytics/reports?tab=exports", tenantId: ex.tenantId });
      return { ...done, token, attachment: att };
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await this.prisma.reportExport.update({ where: { id }, data: { status: "FAILED", error: msg.slice(0, 500), finishedAt: new Date() } });
      return null;
    }
  }

  private fmt(v: unknown, c: ColumnDef) {
    if (v == null || v === "") return "";
    if (c.type === "date") return /T.*Z$/.test(String(v)) ? dayText(new Date(String(v))) : String(v).slice(0, 10);
    if (c.key === "status" && typeof v === "string") return BID_STATUS_LABELS[v as BidStatus] ?? v;
    if (c.key === "category" || c.key === "masterCategory") return CATEGORY_LABEL[String(v)] ?? String(v);
    return String(v);
  }
  private csv(cols: ColumnDef[], rows: Row[]) {
    const esc = (s: string) => (/[",\n\r]/.test(s) || /^[=+\-@]/.test(s) ? `"${(/^[=+\-@]/.test(s) ? "'" : "") + s.replace(/"/g, '""')}"` : s);
    return "﻿" + [cols.map((c) => esc(c.label)).join(","), ...rows.map((r) => cols.map((c) => esc(this.fmt(r[c.key], c))).join(","))].join("\r\n");
  }
  private metricRows(res: Awaited<ReturnType<ReportsService["run"]>>) {
    const m = res.metrics;
    if (!m) return [] as [string, string][];
    const money = (x: Record<string, string> | null) => (x === null ? "Hidden (no access)" : Object.entries(x).map(([k, v]) => `${k} ${v}`).join(" · ") || "0");
    const out: [string, string][] = [
      ["Bids in period", String(m.total)], ["Quotations sent", String(m.sent)], ["Won", String(m.won)], ["Partially won", String(m.partiallyWon)], ["Lost", String(m.lost)], ["Pending", String(m.pending)],
      ["Win rate (won + partial) / decided", m.winRate == null ? "n/a" : `${m.winRate}%`], ["Loss rate", m.lossRate == null ? "n/a" : `${m.lossRate}%`], ["Client response rate", m.responseRate == null ? "n/a" : `${m.responseRate}%`],
      ["Average turnaround (hours)", m.avgTurnaroundHours == null ? "n/a" : String(m.avgTurnaroundHours)], ["Quoted value", money(m.quoted)], ["Awarded value", money(m.awarded)], ["Lost opportunity value", money(m.lostValue)],
    ];
    if (res.previous) out.push(["Previous period: bids", String(res.previous.total)], ["Previous period: win rate", res.previous.winRate == null ? "n/a" : `${res.previous.winRate}%`]);
    return out;
  }

  async render(res: Awaited<ReturnType<ReportsService["run"]>>, format: string, structure: string, meta: { company: string; by: string; at: Date }): Promise<{ name: string; mime: string; data: Buffer }> {
    const base = `${res.name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-")}-${fileDay(meta.at)}`;
    const cols = res.columns;
    const byCat = res.source === "bids" ? CATEGORY_KEYS.map((k) => ({ key: k, label: CATEGORY_LABEL[k], rows: res.rows.filter((r) => r.category === k) })).filter((c) => c.rows.length) : [];
    const groupCols: ColumnDef[] = res.groupBy ? [{ key: res.groupBy, label: cols.find((c) => c.key === res.groupBy)?.label ?? res.groupBy, type: "text" }, { key: "count", label: "Count", type: "number" }, ...(res.groups?.[0] && "winRate" in res.groups[0] ? [{ key: "won", label: "Won", type: "number" as const }, { key: "lost", label: "Lost", type: "number" as const }, { key: "winRate", label: "Win rate %", type: "percent" as const }] : []), ...cols.filter((c) => ["money", "number", "hours"].includes(c.type) && c.key !== res.groupBy)] : [];
    if (format === "json") return { name: `${base}.json`, mime: "application/json", data: Buffer.from(JSON.stringify({ report: res.name, generatedAt: meta.at, period: res.range, metrics: res.metrics, columns: cols, rows: res.rows, groups: res.groups }, null, 2)) };
    if (format === "csv") return { name: `${base}.csv`, mime: "text/csv", data: Buffer.from(this.csv(cols, res.rows)) };
    if (format === "html") {
      const e = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
      const table = (cs: ColumnDef[], rs: Row[]) => `<table><thead><tr>${cs.map((c) => `<th>${e(c.label)}</th>`).join("")}</tr></thead><tbody>${rs.map((r) => `<tr>${cs.map((c) => `<td>${e(this.fmt(r[c.key], c))}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
      const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${e(res.name)}</title><style>body{font-family:system-ui,sans-serif;margin:32px;color:#0f172a}h1{font-size:22px}table{border-collapse:collapse;width:100%;font-size:12px;margin:12px 0 28px}th,td{border:1px solid #e2e8f0;padding:6px 8px;text-align:left}th{background:#0f172a;color:#fff}.m td:first-child{font-weight:600;width:280px}</style></head><body><h1>${e(res.name)}</h1><p>${e(meta.company)} · generated ${e(meta.at.toISOString().slice(0, 16).replace("T", " "))} UTC by ${e(meta.by)} · ${res.total} rows</p>${res.metrics ? `<h2>Summary</h2><table class="m">${this.metricRows(res).map(([k, v]) => `<tr><td>${e(k)}</td><td>${e(v)}</td></tr>`).join("")}</table>` : ""}${res.groups ? `<h2>By ${e(groupCols[0].label)}</h2>${table(groupCols, res.groups)}` : ""}<h2>Detail</h2>${table(cols, res.rows)}</body></html>`;
      return { name: `${base}.html`, mime: "text/html", data: Buffer.from(html) };
    }
    if (format === "pdf") return { name: `${base}.pdf`, mime: "application/pdf", data: await this.pdf(res, cols, groupCols, meta) };
    const xlsx = async (rows: Row[], cats: typeof byCat, withSummary = true) => {
      const wb = new ExcelJS.Workbook();
      wb.creator = meta.company; wb.created = meta.at;
      const sheet = (name: string, cs: ColumnDef[], rs: Row[]) => {
        const ws = wb.addWorksheet(name.slice(0, 31).replace(/[\\/?*[\]:]/g, " "), { views: [{ state: "frozen", ySplit: 1 }] });
        ws.columns = cs.map((c) => ({ header: c.label, key: c.key, width: Math.min(40, Math.max(10, c.label.length + 2)) }));
        for (const r of rs) ws.addRow(Object.fromEntries(cs.map((c) => [c.key, ["money", "number", "percent", "hours"].includes(c.type) && r[c.key] != null && r[c.key] !== "" && !isNaN(Number(r[c.key])) ? Number(r[c.key]) : this.fmt(r[c.key], c)])));
        ws.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
        ws.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } };
        ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: Math.max(1, cs.length) } };
        return ws;
      };
      if (withSummary && (res.metrics || res.groups)) {
        const ws = wb.addWorksheet("Executive Summary");
        ws.addRow([res.name]).font = { bold: true, size: 14 };
        ws.addRow([`${meta.company} · generated ${stamp(meta.at)} by ${meta.by}`]);
        ws.addRow([`Period: ${res.range.from ? dayText(new Date(res.range.from)) : "start"} to ${res.range.to ? dayText(new Date(res.range.to)) : "today"}`]);
        ws.addRow([]);
        for (const [k, v] of this.metricRows(res)) ws.addRow([k, v]);
        ws.getColumn(1).width = 40; ws.getColumn(2).width = 40;
        if (res.hiddenSensitive.length) { ws.addRow([]); ws.addRow([`Not included for your access level: ${res.hiddenSensitive.join(", ")}`]); }
      }
      sheet("Master Register", cols, rows);
      if (res.groups) sheet(`By ${groupCols[0].label}`, groupCols, res.groups);
      for (const c of cats) {
        const m = this.metrics({ access: {} } as unknown as AuthUser, c.rows);
        const ws = wb.addWorksheet(`${c.label} Summary`.slice(0, 31));
        ws.addRows([["Bids", c.rows.length], ["Won", m.won], ["Partially won", m.partiallyWon], ["Lost", m.lost], ["Pending", m.pending], ["Win rate %", m.winRate ?? "n/a"]]);
        ws.getColumn(1).width = 24;
        sheet(`${c.label} Detail`, cols, c.rows);
      }
      return Buffer.from(await wb.xlsx.writeBuffer());
    };
    if (format === "zip" || structure === "FILES") {
      const files = [{ name: `${base}-all.csv`, data: Buffer.from(this.csv(cols, res.rows)) }, { name: `${base}-all.xlsx`, data: await xlsx(res.rows, []) }];
      for (const c of byCat) files.push({ name: `${base}-${c.key}.csv`, data: Buffer.from(this.csv(cols, c.rows)) });
      return { name: `${base}.zip`, mime: "application/zip", data: zip(files) };
    }
    return { name: `${base}.xlsx`, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data: await xlsx(res.rows, structure === "COMBINED" ? [] : byCat) };
  }

  private async pdf(res: Awaited<ReturnType<ReportsService["run"]>>, cols: ColumnDef[], groupCols: ColumnDef[], meta: { company: string; by: string; at: Date }) {
    const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 36, bufferPages: true, info: { Title: res.name, Author: meta.company } });
    doc.registerFont("body", join(FONTS, "DejaVuSans.ttf"));
    doc.registerFont("bold", join(FONTS, "DejaVuSans-Bold.ttf"));
    const chunks: Buffer[] = [];
    doc.on("data", (c: Buffer) => chunks.push(c));
    const end = new Promise<void>((r) => doc.on("end", () => r()));
    const W = doc.page.width - 72;
    doc.rect(0, 0, doc.page.width, 70).fill("#0F172A");
    doc.fillColor("#FFFFFF").font("bold").fontSize(18).text(res.name, 36, 22);
    doc.font("body").fontSize(9).text(`${meta.company} · ${stamp(meta.at)} · ${meta.by} · ${res.total} rows`, 36, 46);
    doc.fillColor("#0F172A").moveDown(2);
    doc.y = 90;
    const table = (cs: ColumnDef[], rs: Row[]) => {
      const show = cs.slice(0, 12);
      const w = W / show.length;
      const head = () => { doc.rect(36, doc.y, W, 16).fill("#1E293B"); const y = doc.y + 4; show.forEach((c, i) => doc.fillColor("#FFFFFF").font("bold").fontSize(7).text(c.label, 38 + i * w, y, { width: w - 4, lineBreak: false, ellipsis: true })); doc.y = y + 14; };
      head();
      rs.forEach((r, n) => {
        if (doc.y > doc.page.height - 50) { doc.addPage(); doc.y = 36; head(); }
        const y = doc.y;
        if (n % 2) doc.rect(36, y - 1, W, 13).fill("#F1F5F9");
        show.forEach((c, i) => doc.fillColor("#0F172A").font("body").fontSize(7).text(this.fmt(r[c.key], c), 38 + i * w, y + 1, { width: w - 4, lineBreak: false, ellipsis: true }));
        doc.y = y + 13;
      });
      doc.y += 10;
      if (cs.length > show.length) { doc.font("body").fontSize(7).fillColor("#64748B").text(`${cs.length - show.length} more columns are in the Excel and CSV exports.`, 36); doc.y += 6; }
    };
    const mr = this.metricRows(res);
    if (mr.length) {
      doc.font("bold").fontSize(11).fillColor("#0F172A").text("Summary", 36); doc.y += 4;
      const half = Math.ceil(mr.length / 2);
      const y0 = doc.y;
      mr.forEach(([k, v], i) => { const col = i < half ? 0 : 1; const y = y0 + (i % half) * 14; doc.font("body").fontSize(8).fillColor("#475569").text(k, 36 + col * (W / 2), y, { width: W / 4 }); doc.font("bold").fillColor("#0F172A").text(v, 36 + col * (W / 2) + W / 4, y, { width: W / 4 - 8 }); });
      doc.y = y0 + half * 14 + 12;
    }
    if (res.groups) { doc.font("bold").fontSize(11).fillColor("#0F172A").text(`By ${groupCols[0].label}`, 36); doc.y += 4; table(groupCols, res.groups); }
    doc.font("bold").fontSize(11).fillColor("#0F172A").text("Detail", 36); doc.y += 4;
    table(cols, res.rows);
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) { doc.switchToPage(i); doc.font("body").fontSize(7).fillColor("#94A3B8").text(`SampBidX report · page ${i + 1} of ${range.count}`, 36, doc.page.height - 24, { width: W, align: "right", lineBreak: false }); }
    doc.end();
    await end;
    return Buffer.concat(chunks);
  }

  async downloadByToken(token: string) {
    const ex = await this.prisma.reportExport.findUnique({ where: { tokenHash: createHash("sha256").update(token).digest("hex") } });
    if (!ex || ex.status !== "DONE" || !ex.attachmentId) throw new NotFoundException("This link is not valid");
    if (!ex.expiresAt || ex.expiresAt < new Date()) throw new NotFoundException("This link has expired");
    // The link only works while the person who requested it still has report access.
    const u = await this.docs.actingUser(ex.userId);
    if (!u || !can(u, "reports")) throw new NotFoundException("This link is no longer valid");
    await this.prisma.reportExport.update({ where: { id: ex.id }, data: { downloads: { increment: 1 } } });
    return this.prisma.attachment.findUniqueOrThrow({ where: { id: ex.attachmentId } });
  }

  // ------------------------------------------------------------------ Schedules
  nextRun(s: { frequency: string; weekday: number | null; monthDay: number | null; time: string; timezone: string }, after = new Date()) {
    const [hh, mm] = s.time.split(":").map(Number);
    const tz = s.timezone || "UTC";
    for (let d = 0; d < 400; d++) {
      const day = new Date(after.getTime() + d * 86400_000);
      const p = localParts(day, tz);
      const dom = Number(p.date.slice(8, 10)), mon = Number(p.date.slice(5, 7));
      const ok = s.frequency === "DAILY" || (s.frequency === "WEEKLY" && p.weekday === (s.weekday ?? 1)) || (s.frequency === "MONTHLY" && dom === (s.monthDay ?? 1)) || (s.frequency === "QUARTERLY" && dom === (s.monthDay ?? 1) && [1, 4, 7, 10].includes(mon));
      if (!ok) continue;
      const at = zonedTime(p.date, hh || 0, mm || 0, tz);
      if (at > after) return at;
    }
    return null;
  }

  async tick(now = new Date()) {
    const queued = await this.prisma.reportExport.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma, "reports") }, status: "QUEUED", createdAt: { lt: new Date(now.getTime() - 30_000) } }, take: 5 });
    for (const q of queued) await this.process(q.id);
    const due = await this.prisma.reportSchedule.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma, "reports") }, status: "ACTIVE", nextRunAt: { lte: now } }, take: 20 });
    for (const s of due) await this.runSchedule(s.id, now);
  }

  /** Generates one export per recipient with that recipient's own permissions, so nobody receives values they cannot see. */
  async runSchedule(id: string, now = new Date()) {
    const s = await this.prisma.reportSchedule.findUnique({ where: { id } });
    if (!s) return;
    const results: string[] = [];
    let failed = false;
    const owner = await this.docs.actingUser(s.ownerId);
    if (!owner || !can(owner, "reports")) {
      await this.prisma.reportSchedule.update({ where: { id }, data: { status: "PAUSED", lastRunAt: now, lastStatus: "FAILED", lastError: "The owner no longer has report access", nextRunAt: null } });
      return;
    }
    for (const rid of [...new Set([s.ownerId, ...s.recipientIds])]) {
      const r = await this.docs.actingUser(rid);
      if (!r || r.tenantId !== s.tenantId || !can(r, "reports")) { results.push(`${rid}: skipped (no report access)`); continue; }
      try {
        const ex = await this.createExport(r, s.reportKey, s.params as ReportParams, s.format, s.structure, s.id);
        const done = await this.process(ex.id);
        if (!done) { failed = true; results.push(`${r.name}: failed`); continue; }
        const link = `${process.env.WEB_ORIGIN ?? "http://localhost:3000"}/api/public/reports/${done.token}`;
        let emailed = false;
        const user = await this.prisma.user.findUniqueOrThrow({ where: { id: rid } });
        const subject = `${s.name}: ${done.name}`;
        const text = s.delivery === "EMAIL" ? `Your scheduled report "${s.name}" is attached.\n\nIt was generated with your own access level.` : `Your scheduled report "${s.name}" is ready.\n\nDownload (valid for ${LINK_DAYS} days): ${link}`;
        const html = `<p>Hello ${escapeHtml(user.name)},</p>${s.delivery === "EMAIL" ? "<p>Your scheduled report is attached to this e-mail.</p>" : "<p>Your scheduled report is ready to download.</p>"}${mailFacts([["Report", escapeHtml(s.name)], ["Contents", escapeHtml(done.name)], ["Format", escapeHtml(s.format.toUpperCase())], ...(s.delivery === "EMAIL" ? [] : [["Link valid for", `${LINK_DAYS} days`] as [string, string]])])}${s.delivery === "EMAIL" ? "" : mailButton(escapeHtml(link), "Download the report")}${mailSmall("It was generated with your own access level.")}`;
        const sent = await this.smtp.send(s.tenantId, s.ownerId, { to: [user.email], subject, text, html, attachments: s.delivery === "EMAIL" ? [{ filename: done.attachment.name, content: Buffer.from(done.attachment.data), contentType: done.attachment.mime }] : undefined }, { kind: "REPORT" });
        emailed = sent.ok;
        await this.notify.send([rid], { category: "announcement", type: "report.ready", params: { name: s.name, format: s.format.toUpperCase() }, link: "/analytics/reports?tab=exports", tenantId: s.tenantId });
        results.push(`${r.name}: ${emailed ? "emailed" : "in-app link (email not sent)"}`);
      } catch (e) { failed = true; results.push(`${rid}: ${reasonOf(e)}`); }
    }
    await this.prisma.reportSchedule.update({ where: { id }, data: { lastRunAt: now, lastStatus: failed ? "PARTIAL" : "OK", lastError: results.join("; ").slice(0, 1000), nextRunAt: this.nextRun(s, now) } });
  }
}
