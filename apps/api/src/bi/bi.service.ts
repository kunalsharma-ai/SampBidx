import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { BI_SECTIONS, BI_STATES, BID_DIMS, BID_SETS, biFormat, biSection, biState, bucketLabel, bucketOf, countryByCode, grainOf, isBucket, PROJECT_DIMS, PROJECT_SETS, PROJECT_STATES, REQUEST_DIMS, REQUEST_SETS, STUDY_TYPES, VENDOR_SETS, vendorResponse, VENDOR_RESPONSES, type BiBid, type BiColumn, type BiPage, type BiProject, type BiRequest, type BiSet, type BiState, localDay } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { can, type AuthUser } from "../common/context";
import { workspaceScope } from "../common/scope";
import { BiFacts, type Facts } from "./bi.facts";
import { Build, col, minutes, type Cell } from "./bi.build";
import * as pages from "./bi.pages";
import type { People, Steps } from "./bi.pages";
import { pageFile } from "./bi.file";

export interface RecordList { title: string; def: string; columns: BiColumn[]; rows: { id: string; href: string | null; cells: Cell[]; bidId?: string | null; reason?: string | null; canReason?: boolean }[]; total: number; page: number; pageSize: number; currency: string }
/** Pages whose opening is written to the activity log, because they show money or people. */
const SENSITIVE = ["costing", "revenue", "people", "vendors"];

@Injectable()
export class BiService {
  constructor(private prisma: PrismaService, private audit: AuditService, private facts: BiFacts) {}

  allowed(u: AuthUser) { return BI_SECTIONS.filter((s) => can(u, s.feature) && can(u, "bi")); }
  check(u: AuthUser, key: string) {
    const s = biSection(key); if (!s || s.key === "reports") throw new NotFoundException("There is no such page"); if (!can(u, "bi") || !can(u, s.feature)) throw new ForbiddenException(`You do not have access to ${s.name}`); return s;
  }

  async page(u: AuthUser, key: string, query: Record<string, unknown>): Promise<BiPage> {
    const s = this.check(u, key); const d = await this.facts.load(u, query); const b = new Build(d);
    const made = key === "overview" ? pages.overview(b) : key === "bids" ? pages.bids(b) : key === "outcomes" ? pages.outcomes(b) : key === "vendors" ? pages.vendors(b) : key === "costing" ? pages.costing(b) : key === "revenue" ? pages.revenue(b) : key === "projects" ? pages.projects(b) : key === "tat" ? pages.tat(b, await this.steps(d)) : key === "people" ? pages.people(b, await this.follow(d)) : pages.clients(b, ...(await this.clientBase(u, d)));
    const day = (x: Date | null) => x?.toISOString() ?? null; const last = d.span.to && d.span.to <= d.now ? new Date(+d.span.to - 1) : d.now;
    return { key: s.key, name: s.name, currency: d.x.currency, reportingCurrency: d.reporting, currencies: d.currencies, ratesMissing: [...d.x.missing].sort(), range: { from: day(d.span.from), to: day(d.span.to), first: d.span.from && localDay(d.span.from, d.tz), last: localDay(last, d.tz), label: d.label, before: d.before ? `${day(d.before.from)!.slice(0, 10)}` : null }, grain: b.grain, top: made.top, findings: b.findings.slice(0, 6), groups: made.groups.filter((g) => g.kpis.length || g.blocks.length), hidden: [...b.hidden], extra: made.extra };
  }

  /** Opening a page with money or people is recorded, at most once an hour for each page and person. */
  async seen(u: AuthUser, key: string) {
    if (!SENSITIVE.includes(key)) return; const since = new Date(Date.now() - 3600_000);
    if (await this.prisma.auditLog.findFirst({ where: { tenantId: u.tenantId, actorId: u.id, action: "analytics.viewed", entityId: key, at: { gte: since } }, select: { id: true } })) return;
    await this.audit.log(u, "analytics.viewed", { entityType: "analytics", entityId: key, details: { page: biSection(key)!.name } });
  }

  // ---------------------------------------------------------------- Extra data of single pages
  /** Real minutes each bid spent in each group of steps. A bid that returns to a step adds to it. */
  private async steps(d: Facts): Promise<Steps> {
    const ids = d.bidsIn("submitted").map((b) => b.rfqId).filter(Boolean) as string[]; const of: Steps["of"] = new Map(); const end = new Map(d.bids.map((b) => [b.id, b.submittedAt]));
    for (let i = 0; i < ids.length; i += 5000) {
      const rows = await this.prisma.rfqStageHistory.findMany({ where: { rfqId: { in: ids.slice(i, i + 5000) } }, select: { rfqId: true, to: true, at: true }, orderBy: [{ rfqId: "asc" }, { at: "asc" }] });
      rows.forEach((r, n) => { const stop = end.get(r.rfqId); if (!stop) return; const next = rows[n + 1]; const until = next?.rfqId === r.rfqId && next.at < stop ? next.at : stop; const m = minutes(r.at, until); const s: BiState = biState(r.to); if (m === null || ["submitted", "won", "lost", "rejected", "cancelled"].includes(s)) return; const t = of.get(r.rfqId) ?? {}; t[s] = (t[s] ?? 0) + m; of.set(r.rfqId, t); });
    }
    return { of };
  }
  private async follow(d: Facts): Promise<People> {
    const ids = d.bids.map((b) => b.rfqId).filter(Boolean) as string[]; const rows = await this.prisma.followUpTask.findMany({ where: { tenantId: d.u.tenantId as string, ...(d.u.level === "member" ? { assigneeId: d.u.id } : {}), ...(d.span.from || d.span.to ? { dueAt: { ...(d.span.from ? { gte: d.span.from } : {}), ...(d.span.to ? { lt: d.span.to } : {}) } } : {}) }, select: { assigneeId: true, rfqId: true, createdAt: true, dueAt: true, completedAt: true, status: true } });
    const seen = new Set(ids); return { follow: rows.filter((r) => !r.rfqId || seen.has(r.rfqId)).map((r) => ({ userId: r.assigneeId, createdAt: r.createdAt, dueAt: r.dueAt, completedAt: r.completedAt, status: r.status })) };
  }
  /** The first request of every client, looked up without the date filter: a client is new only once. */
  private async clientBase(u: AuthUser, d: Facts): Promise<[Map<string, Date>, number]> {
    const seen = new Set(d.bids.map((b) => b.client.id)); const g = await this.prisma.rfq.groupBy({ by: ["clientId"], where: { tenantId: u.tenantId as string, archivedAt: null, clientId: { not: null } }, _min: { receivedAt: true } });
    const first = new Map(g.filter((x) => seen.has(x.clientId!)).map((x) => [x.clientId!, x._min.receivedAt!])); for (const b of d.bids) if (!first.has(b.client.id) || b.receivedAt < first.get(b.client.id)!) first.set(b.client.id, b.receivedAt);
    const all = (await workspaceScope(this.prisma, u)) === null && u.level !== "member"; const total = all ? await this.prisma.company.count({ where: { tenantId: u.tenantId as string, type: { in: ["CLIENT", "BOTH"] }, archivedAt: null, ...(d.f.clientId?.length ? { id: { in: d.f.clientId } } : {}) } }) : seen.size; return [first, total];
  }

  // ---------------------------------------------------------------- The records behind a figure
  /** Uses the same sets as the figures, so a list always has as many entries as the number that opened it. */
  async records(u: AuthUser, query: Record<string, string>, everything = false): Promise<RecordList> {
    const { of = "bids", set = "", dim, key, dim2, key2, bucket, rp, ...filters } = query; if (!can(u, "bi")) throw new ForbiddenException("You do not have access to analytics");
    const d = await this.facts.load(u, filters); const page = Math.max(1, Number(rp) || 1), size = everything ? 100_000 : 25; const cut = <T>(l: T[]) => l.slice((page - 1) * size, page * size);
    if (bucket !== undefined && !isBucket(bucket)) throw new BadRequestException("Unknown period");
    const choose = <T>(load: () => T[], sets: Record<string, BiSet<T>>, dims: Record<string, { label: string; of: (r: T) => [string, string][] }>) => {
      const s = Object.hasOwn(sets, set) ? sets[set] : undefined; if (!s) throw new BadRequestException("Unknown figure"); const labels: string[] = []; let l = load();
      for (const [g, want] of [[dim, key], [dim2, key2]]) { if (!g || want === undefined) continue; if (!Object.hasOwn(dims, g)) throw new BadRequestException("Unknown group"); let label = want; l = l.filter((r) => { const hit = dims[g].of(r).find(([k]) => k === want); if (hit) label = hit[1]; return !!hit; }); labels.push(label); }
      if (bucket) l = l.filter((r) => { const at = s.on(r); return !!at && bucketOf(at, grainOf(bucket), d.tz) === bucket; });
      return { rows: l, title: [s.label, ...labels, bucket ? bucketLabel(bucket, true) : ""].filter(Boolean).join(" · "), def: s.def };
    };
    // A chart may look beyond the chosen dates (this year against last year); its list then does the same.
    const wide = { from: null, to: null }; const span = bucket && query.wide === "1" ? wide : d.span; const day = (x: Date | null) => x?.toISOString() ?? null; const last = d.span.to && d.span.to <= d.now ? new Date(+d.span.to - 1) : d.now; const money = (v: string | null, c: string | null) => (v === null ? null : biFormat(Number(v), "money", c ?? ""));
    if (of === "bids") {
      if (!can(u, "rfqs") && !can(u, "bids")) throw new ForbiddenException("You cannot open bids"); const r = choose<BiBid>(() => d.bidsIn(set, span), BID_SETS, BID_DIMS); r.rows.sort((a, b) => +(BID_SETS[set].on(b) ?? 0) - +(BID_SETS[set].on(a) ?? 0)); const lost = r.rows.some((b) => ["won", "lost"].includes(b.state)), sell = d.see.sell, cost = d.see.cost;
      return { title: r.title, def: r.def, currency: d.x.currency, total: r.rows.length, page, pageSize: size, columns: [col("ref", "Bid", "text"), col("t", "Title", "text"), col("c", "Client", "text"), col("co", "Countries", "text"), col("m", "Methodology", "text"), col("st", "Study type", "text"), col("o", "Bid Executive", "text"), col("s", "Status", "text"), col("rec", "Received", "text"), col("sub", "Submitted", "text"), col("dec", "Decided", "text"), ...(sell ? [col("q", "Quoted", "text"), col("a", "Awarded", "text")] : []), ...(cost ? [col("e", "Estimated cost", "text")] : []), ...(lost ? [col("r", "Reason", "text")] : [])],
        rows: cut(r.rows).map((b) => ({ id: b.id, href: b.bidId ? `/bids/${b.bidId}` : b.rfqId ? `/rfqs/${b.rfqId}` : null, bidId: b.bidId, reason: b.reason?.label ?? null, canReason: !!b.bidId && ["won", "lost"].includes(b.state) && can(u, "bids", "edit"), cells: [b.ref, b.title, b.client.name, b.countries.map((c) => countryByCode(c)?.name ?? c).join(", "), b.methodologies.join(", ") || null, b.studyType ? STUDY_TYPES[b.studyType] ?? b.studyType : null, b.owner?.name ?? null, BI_STATES[b.state], day(b.receivedAt), day(b.submittedAt), day(b.decidedAt), ...(sell ? [money(b.quoted, b.currency), money(b.awarded, b.currency)] : []), ...(cost ? [money(b.cost, b.costCurrency)] : []), ...(lost ? [["won", "lost"].includes(b.state) ? b.reason?.label ?? "Not recorded" : null] : [])] })) };
    }
    if (of === "requests") {
      if (!d.see.vendors) throw new ForbiddenException("You cannot see vendors"); const r = choose<BiRequest>(() => d.requestsIn(set, span), REQUEST_SETS, REQUEST_DIMS); r.rows.sort((a, b) => +b.sentAt - +a.sentAt); const cost = d.see.cost;
      return { title: r.title, def: r.def, currency: d.x.currency, total: r.rows.length, page, pageSize: size, columns: [col("ref", "Request", "text"), col("v", "Vendor", "text"), col("b", "Bid", "text"), col("co", "Countries", "text"), col("m", "Methodology", "text"), col("s", "Status", "text"), col("at", "Sent", "text"), col("due", "Deadline", "text"), col("an", "Answered", "text"), col("t", "Response time", "minutes"), ...(cost ? [col("p", "Costing", "text")] : [])],
        rows: cut(r.rows).map((x) => ({ id: x.id, href: `/dashboards/vendors/${x.vendor.id}`, cells: [x.ref, x.vendor.name, x.bidRef || null, x.countries.map((c) => countryByCode(c)?.name ?? c).join(", "), x.methodology, VENDOR_RESPONSES[vendorResponse({ status: x.status, quoted: x.quoted, dueAt: x.dueAt }, x.closed ? "CLOSED" : "SENT", d.now)], day(x.sentAt), day(x.dueAt), day(x.answeredAt), minutes(x.sentAt, x.answeredAt), ...(cost ? [money(x.total, x.currency)] : [])] })) };
    }
    if (of === "projects") {
      if (!d.see.projects) throw new ForbiddenException("You cannot see projects"); const r = choose<BiProject>(() => d.projectsIn(set, span), PROJECT_SETS, PROJECT_DIMS); r.rows.sort((a, b) => +b.createdAt - +a.createdAt); const sell = d.see.sell;
      return { title: r.title, def: r.def, currency: d.x.currency, total: r.rows.length, page, pageSize: size, columns: [col("id", "Project ID", "text"), col("n", "Project", "text"), col("b", "Bid", "text"), col("c", "Client", "text"), col("m", "Project Manager", "text"), col("s", "Status", "text"), col("p", "Progress", "percent"), col("st", "Start", "text"), col("e", "Expected", "text"), col("d", "Completed", "text"), ...(sell ? [col("v", "Project value", "text"), col("pd", "Collected", "text"), col("o", "Outstanding", "text")] : [])],
        rows: cut(r.rows).map((p) => ({ id: p.id, href: can(u, "pm_dashboard") ? `/dashboards/projects?q=${encodeURIComponent(p.ref || p.name)}` : null, cells: [p.ref || null, p.name, p.bidRef, p.client, p.manager, PROJECT_STATES[p.state as keyof typeof PROJECT_STATES] ?? p.state, p.progress, day(p.startDate), day(p.expectedCompletion), day(p.doneAt), ...(sell ? [money(p.value, p.currency), money(p.paid, p.currency), money(p.outstanding, p.currency)] : [])] })) };
    }
    if (of === "vendors") {
      if (!d.see.vendors) throw new ForbiddenException("You cannot see vendors"); const s = Object.hasOwn(VENDOR_SETS, set) ? VENDOR_SETS[set] : undefined; if (!s) throw new BadRequestException("Unknown figure"); const l = d.vendors.filter(s.test).sort((a, b) => (a.priority ?? 9) - (b.priority ?? 9) || a.name.localeCompare(b.name));
      return { title: s.label, def: s.def, currency: d.x.currency, total: l.length, page, pageSize: size, columns: [col("c", "Vendor ID", "text"), col("n", "Vendor", "text"), col("co", "Country", "text"), col("s", "Status", "text"), col("p", "Priority"), col("q", "Quality score", "score")], rows: cut(l).map((v) => ({ id: v.id, href: `/dashboards/vendors/${v.id}`, cells: [v.code, v.name, v.country ? countryByCode(v.country)?.name ?? v.country : null, v.status === "ACTIVE" ? "Active" : "Inactive", v.priority, v.quality] })) };
    }
    throw new BadRequestException("Unknown list");
  }

  // ---------------------------------------------------------------- Choices for the filters
  async options(u: AuthUser) {
    if (!can(u, "bi") && !can(u, "reports")) throw new ForbiddenException("You do not have access to analytics"); const d = await this.facts.load(u, { period: "all" }); const uniq = (l: [string, string][]) => [...new Map(l.filter(([k]) => k && k !== "-")).entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)); const by = (dim: string) => uniq(d.bids.flatMap(BID_DIMS[dim].of));
    return { clients: by("client").filter((c) => !c.value.startsWith("name:")), countries: by("country"), methodologies: by("methodology"), studyTypes: Object.entries(STUDY_TYPES).map(([value, label]) => ({ value, label })), projectTypes: by("projectType"), people: u.level === "member" ? [] : by("owner"), managers: u.level === "member" ? [] : by("manager"), teams: u.level === "member" ? [] : by("team"), vendors: d.vendors.map((v) => ({ value: v.id, label: v.name })).sort((a, b) => a.label.localeCompare(b.label)), projectStates: d.see.projects ? Object.entries(PROJECT_STATES).map(([value, label]) => ({ value, label })) : [], currencies: d.currencies, pages: this.allowed(u).map((s) => s.key) };
  }

  /** A whole page as Excel, PDF or CSV, with the rights of the person it is made for. */
  async file(u: AuthUser, key: string, query: Record<string, unknown>, format: string, company: string) { return pageFile(await this.page(u, key, query), format, { company, by: u.name, at: new Date() }); }
}
