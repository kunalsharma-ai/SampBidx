import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { Prisma } from "@prisma/client";
import {
  companyKey, countryByCode, domainOf, formatMinutes, guessVendorColumns, MANUAL_AFTER_QUOTE, MANUAL_BEFORE_QUOTE, OPEN_RESPONSES, priceSpread, reliability, EMPTY_STATS, vendorResponse, VENDOR_CHANNELS, VENDOR_COLUMNS, VENDOR_PRIORITIES, VENDOR_RESPONSES, VENDOR_STATUSES,
  type VendorResponse, PERIODS, resolvePeriod, type Period,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { rateLimit } from "../common/ratelimit";
import { readTable, sendTable } from "../common/table";
import { archivedBids, bidWhere } from "../common/scope";
import { nextRef } from "../common/counters";
import { CompaniesService } from "../directory/companies.service";
import { NotifyService } from "../notifications/notify.service";
import { OwnershipService } from "../ops/ownership.guard";
import { ProcurementController } from "../procurement/procurement.controller";
import { lineTotal, VendorDeskService, type StatsFilter } from "./vendor-desk.service";

const csv = z.string().max(4000).transform((v) => v.split(",").map((x) => x.trim()).filter(Boolean)).optional();
const LIST = z.object({
  q: z.string().trim().max(200).optional(), country: csv, methodology: csv, industry: csv, audience: csv, priority: csv, status: z.enum(["ACTIVE", "INACTIVE"]).optional(), availability: csv, vendorId: csv, group: z.enum(["new", "priority", "active_bids", "waiting", "locked", "unranked"]).optional(), basedIn: csv, minQuality: z.coerce.number().int().min(0).max(100).optional(),
  period: z.enum(PERIODS as unknown as [Period, ...Period[]]).default("all"), from: z.string().max(30).optional(), to: z.string().max(30).optional(),
  sort: z.enum(["name", "code", "priority", "score", "response", "speed", "sent", "quoted", "selected", "completed", "last", "created", "country"]).default("priority"), dir: z.enum(["asc", "desc"]).default("asc"), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(25),
});
type ListFilter = z.infer<typeof LIST>;
const VENDOR_TYPES = { in: ["VENDOR", "BOTH"] as ("VENDOR" | "BOTH")[] };
const priority = z.number().int().min(1).max(4).nullable();
const TO = z.object({ mode: z.enum(["ids", "all", "priority"]), ids: z.array(z.string().uuid()).max(2000).optional(), priorities: z.array(z.number().int().min(1).max(4)).max(4).optional(), filter: z.record(z.string(), z.string().max(2000)).optional() });
const NEW_DAYS = 30; const DAY = 86400_000;
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
const clean = (q: Record<string, string>) => Object.fromEntries(Object.entries(q ?? {}).filter(([, v]) => v !== "" && v !== undefined));
/** Countries as people write them: names, codes and a few usual short forms. */
const byName = (() => { const m = new Map<string, string>([["uk", "GB"], ["england", "GB"], ["usa", "US"], ["united states of america", "US"], ["uae", "AE"], ["south korea", "KR"], ["korea", "KR"], ["russia", "RU"], ["vietnam", "VN"], ["czech republic", "CZ"], ["turkey", "TR"]]); const names = new Intl.DisplayNames(["en"], { type: "region" }); for (let a = 65; a < 91; a++) for (let c = 65; c < 91; c++) { const code = String.fromCharCode(a, c); const x = countryByCode(code); if (x) { m.set(code.toLowerCase(), code); m.set(x.name.toLowerCase(), code); const n = names.of(code); if (n) m.set(n.toLowerCase(), code); } } return m; })();

/** The Vendor Dashboard. It works on the same vendors, requests, quotations and orders as every other screen. */
@RequireFeature("vendor_dashboard", "view")
@Controller("desk/vendors")
export class VendorDeskController {
  constructor(private prisma: PrismaService, private audit: AuditService, private companies: CompaniesService, private desk: VendorDeskService, private procurement: ProcurementController, private notify: NotifyService, private own: OwnershipService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }
  private need(u: AuthUser, key: string, level: "view" | "edit" | "full", text: string) { if (!can(u, "vendor_dashboard") || !can(u, key, level)) throw new ForbiddenException(text); }
  private seen(u: AuthUser) { this.need(u, "vendors", "view", "You cannot open vendors"); }

  private async statsFilter(u: AuthUser, f: Pick<ListFilter, "period" | "from" | "to" | "methodology" | "country">): Promise<StatsFilter> {
    const p = resolvePeriod(f.period, new Date(), 4, { from: f.from ?? null, to: f.to ?? null });
    return { from: p.from ?? undefined, to: p.to ?? undefined, methodology: f.methodology?.[0], country: f.country?.length === 1 ? f.country[0].toUpperCase() : undefined };
  }
  private where(u: AuthUser, f: ListFilter): Prisma.CompanyWhereInput {
    const and: Prisma.CompanyWhereInput[] = []; const c = f.q ? { contains: f.q, mode: "insensitive" as const } : null;
    if (c) and.push({ OR: [{ name: c }, { code: c }, { city: c }, { contacts: { some: { OR: [{ name: c }, { email: c }] } } }, ...(byName.has(f.q!.toLowerCase()) ? [{ countriesCovered: { has: byName.get(f.q!.toLowerCase())! } }] : [])] });
    const codes = f.country?.map((x) => x.toUpperCase());
    if (codes?.length) and.push({ OR: [{ countriesCovered: { hasSome: codes } }, { countriesCovered: { isEmpty: true }, country: { in: codes } }] });
    if (f.basedIn?.length) and.push({ country: { in: f.basedIn.map((x) => x.toUpperCase()) } });
    if (f.methodology?.length) and.push({ methodologies: { hasSome: f.methodology } });
    if (f.industry?.length) and.push({ OR: [{ specializations: { hasSome: f.industry } }, { industry: { in: f.industry } }] });
    if (f.audience?.length) and.push({ audiences: { hasSome: f.audience } });
    if (f.priority?.length) and.push({ OR: [{ vendorPriority: { in: f.priority.map(Number).filter((n) => n >= 1 && n <= 4) } }, ...(f.priority.includes("0") ? [{ vendorPriority: null }] : [])] });
    if (f.availability?.length) and.push({ availability: { in: f.availability } });
    if (f.vendorId?.length) and.push({ id: { in: f.vendorId } });
    if (f.minQuality) and.push({ qualityScore: { gte: f.minQuality } });
    if (f.status) and.push({ vendorStatus: f.status });
    if (f.group === "new") and.push({ createdAt: { gte: new Date(Date.now() - NEW_DAYS * DAY) } });
    if (f.group === "priority") and.push({ vendorPriority: { in: [1, 2] } });
    if (f.group === "locked") and.push({ priorityLocked: true });
    if (f.group === "unranked") and.push({ vendorPriority: null });
    return { tenantId: this.tid(u), type: VENDOR_TYPES, archivedAt: null, AND: and };
  }
  /** Requests at vendors that belong to bids this person may open. */
  private async inviteScope(u: AuthUser): Promise<Prisma.VendorInviteWhereInput> {
    if (u.level === "super") return { tenantId: this.tid(u), vendorRfq: { archivedAt: null, bidId: { notIn: (await archivedBids(this.prisma, this.tid(u))).bids } } };
    const bids = await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { archivedAt: null }), select: { id: true } });
    return { tenantId: this.tid(u), vendorRfq: { archivedAt: null, bidId: { in: bids.map((b) => b.id) } } };
  }

  // ---------------------------------------------------------------- Overview
  @Get("summary")
  async summary(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    this.seen(u); const f = parse(LIST, clean(query)); const tenantId = this.tid(u); const now = new Date(); const proc = can(u, "procurement");
    const range = await this.statsFilter(u, f); const ranking = await this.desk.ranking(tenantId);
    const [vendors, stats, activeInvites] = await Promise.all([
      this.prisma.company.findMany({ where: this.where(u, { ...f, group: undefined, status: undefined }), select: { id: true, code: true, name: true, logoUrl: true, vendorStatus: true, vendorPriority: true, priorityLocked: true, createdAt: true, qualityScore: true, countriesCovered: true, country: true, methodologies: true, specializations: true, availability: true } }),
      this.desk.stats(tenantId, range),
      this.prisma.vendorInvite.findMany({ where: { tenantId, vendorRfq: { status: { in: ["SENT", "CLOSED", "AWARDED"] } } }, select: { vendorId: true, status: true, phase: true, sentAt: true, viewedAt: true, respondedAt: true, dueAt: true, countries: true, vendorRfq: { select: { status: true, deadline: true, bidId: true, methodology: true, requirements: true } } }, take: 100_000 }),
    ]);
    const ids = new Set(vendors.map((v) => v.id)); const inRange = (d: Date) => (!range.from || d >= range.from) && (!range.to || d < range.to);
    const inv = activeInvites.filter((i) => ids.has(i.vendorId) && inRange(i.sentAt) && (!range.methodology || (i.vendorRfq.methodology ?? "").toLowerCase().includes(range.methodology.toLowerCase())) && (!range.country || ((i.vendorRfq.requirements as { country: string }[]).some((r) => r.country === range.country) && (!i.countries.length || i.countries.includes(range.country)))));
    const openBids = new Set((await this.prisma.bid.findMany({ where: { tenantId, id: { in: [...new Set(inv.map((i) => i.vendorRfq.bidId))] }, archivedAt: null, status: { notIn: ["won", "partially_won", "converted_to_project", "lost", "cancelled", "no_bid"] } }, select: { id: true } })).map((b) => b.id));
    const due = (i: (typeof inv)[number]) => i.dueAt ?? i.vendorRfq.deadline; const waiting = inv.filter((i) => i.vendorRfq.status === "SENT" && ["INVITED", "VIEWED"].includes(i.status));
    const rows = vendors.map((v) => { const s = stats.get(v.id) ?? { ...EMPTY_STATS, lastAt: null }; const r = reliability(s, v.qualityScore, ranking); return { ...v, stats: s, score: r.score, responseRate: pct(s.answered, s.sent) }; });
    const used = rows.filter((r) => r.stats.sent > 0); const sum = (k: "sent" | "answered" | "quoted" | "declined" | "selected" | "orders" | "completed" | "cancelledOrders") => used.concat(rows.filter((r) => !r.stats.sent && r.stats.orders)).reduce((a, r) => a + r.stats[k], 0);
    const brief = (r: (typeof rows)[number]) => ({ id: r.id, code: r.code, name: r.name, logoUrl: r.logoUrl, priority: r.vendorPriority, score: r.score, responseRate: r.responseRate, sent: r.stats.sent, quoted: r.stats.quoted, selected: r.stats.selected, completed: r.stats.completed, avgResponseMinutes: r.stats.avgResponseMinutes });
    const answered = inv.filter((i) => i.respondedAt); const minutes = answered.map((i) => (+i.respondedAt! - +i.sentAt) / 60_000);
    const group = (keys: (i: (typeof inv)[number]) => [string, string][]) => { const m = new Map<string, { key: string; label: string; sent: number; answered: number; quoted: number; minutes: number }>(); for (const i of inv) for (const [key, label] of keys(i)) { const g = m.get(key) ?? { key, label, sent: 0, answered: 0, quoted: 0, minutes: 0 }; g.sent++; if (i.respondedAt) { g.answered++; g.minutes += (+i.respondedAt - +i.sentAt) / 60_000; } if (["QUOTED", "SELECTED"].includes(i.status) || (i.status === "NOT_SELECTED" && i.respondedAt)) g.quoted++; m.set(key, g); } return [...m.values()].map(({ minutes: x, ...g }) => ({ ...g, responseRate: pct(g.answered, g.sent), quoteRate: pct(g.quoted, g.sent), avgMinutes: g.answered ? Math.round(x / g.answered) : null })).sort((a, b) => b.sent - a.sent); };
    const prio = new Map(vendors.map((v) => [v.id, v.vendorPriority])); const months = Array.from({ length: 12 }, (_, i) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 11 + i, 1)).toISOString().slice(0, 7));
    return {
      figures: {
        total: vendors.length, active: vendors.filter((v) => v.vendorStatus === "ACTIVE").length, inactive: vendors.filter((v) => v.vendorStatus !== "ACTIVE").length, new: vendors.filter((v) => +v.createdAt > +now - NEW_DAYS * DAY).length, priority: vendors.filter((v) => v.vendorPriority && v.vendorPriority <= 2).length,
        ...(proc ? { waiting: new Set(waiting.map((i) => i.vendorId)).size, sent: sum("sent"), received: sum("quoted"), pending: waiting.length, declined: sum("declined"), delayed: waiting.filter((i) => due(i) < now).length, activeBids: new Set(inv.filter((i) => openBids.has(i.vendorRfq.bidId) && i.status !== "DECLINED").map((i) => i.vendorId)).size } : {}),
      },
      rates: proc ? { response: pct(sum("answered"), sum("sent")), costing: pct(sum("quoted"), sum("sent")), acceptance: pct(sum("sent") - sum("declined") - inv.filter((i) => !i.respondedAt && (i.vendorRfq.status !== "SENT" || due(i) < now)).length, sum("sent")), avgMinutes: minutes.length ? Math.round(minutes.reduce((a, b) => a + b, 0) / minutes.length) : null, completion: pct(sum("completed"), sum("completed") + sum("cancelledOrders")) } : null,
      topResponse: proc ? used.filter((r) => r.stats.sent >= Math.min(ranking.minRequests, 3)).sort((a, b) => (b.responseRate ?? 0) - (a.responseRate ?? 0) || b.stats.sent - a.stats.sent).slice(0, 5).map(brief) : [],
      topOverall: proc ? rows.filter((r) => r.score !== null).sort((a, b) => b.score! - a.score! || b.stats.sent - a.stats.sent).slice(0, 5).map(brief) : [],
      priorities: [1, 2, 3, 4, 0].map((p) => { const g = rows.filter((r) => (r.vendorPriority ?? 0) === p); const scored = g.filter((r) => r.score !== null); const t = g.reduce((a, r) => ({ sent: a.sent + r.stats.sent, answered: a.answered + r.stats.answered, quoted: a.quoted + r.stats.quoted }), { sent: 0, answered: 0, quoted: 0 }); return { priority: p, vendors: g.length, score: scored.length ? Math.round(scored.reduce((a, r) => a + r.score!, 0) / scored.length) : null, responseRate: pct(t.answered, t.sent), quoteRate: pct(t.quoted, t.sent) }; }),
      byCountry: proc ? group((i) => (i.countries.length ? i.countries : [...new Set((i.vendorRfq.requirements as { country: string }[]).map((r) => r.country))]).map((c) => [c, countryByCode(c)?.name ?? c])).slice(0, 12) : [], byMethodology: proc ? group((i) => { const m = (i.vendorRfq.methodology ?? "").split(", ").filter(Boolean); return m.length ? m.map((x) => [x, x]) : [["-", "Not set"]]; }).slice(0, 12) : [],
      trend: proc ? months.map((m) => { const x = inv.filter((i) => i.sentAt.toISOString().startsWith(m)); const a = x.filter((i) => i.respondedAt); return { month: m, sent: x.length, answered: a.length, responseRate: pct(a.length, x.length), onTime: pct(a.filter((i) => i.respondedAt! <= due(i)).length, x.length) }; }) : [], waitingByPriority: proc ? [1, 2, 3, 4, 0].map((p) => ({ priority: p, count: waiting.filter((i) => (prio.get(i.vendorId) ?? 0) === p).length })) : [],
    };
  }

  // ---------------------------------------------------------------- List
  private async rows(u: AuthUser, f: ListFilter) {
    const tenantId = this.tid(u); const ranking = await this.desk.ranking(tenantId); const range = await this.statsFilter(u, { ...f, methodology: undefined, country: undefined });
    const [vendors, stats] = await Promise.all([this.prisma.company.findMany({ where: this.where(u, f), include: { contacts: { orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }], take: 1 } } }), this.desk.stats(tenantId, range)]);
    let rows = vendors.map((v) => { const s = stats.get(v.id) ?? { ...EMPTY_STATS, lastAt: null }; const c = v.contacts[0]; return {
      id: v.id, code: v.code, name: v.name, logoUrl: v.logoUrl, website: v.website, status: v.vendorStatus, priority: v.vendorPriority, locked: v.priorityLocked, country: v.country, city: v.city, countriesCovered: v.countriesCovered, methodologies: v.methodologies, specializations: v.specializations.length ? v.specializations : v.industry ? [v.industry] : [], audiences: v.audiences, panelSize: v.panelSize, sampleCapabilities: v.sampleCapabilities,
      preferredChannel: v.preferredChannel, paymentTerms: v.paymentTerms, currency: v.currency, availability: v.availability, qualityScore: v.qualityScore, deliveryScore: v.deliveryScore, riskLevel: v.riskLevel, notes: v.notes, createdAt: v.createdAt, contact: c ? { name: c.name, email: c.email, phone: c.phone } : null,
      stats: s, score: reliability(s, v.qualityScore, ranking).score, responseRate: pct(s.answered, s.sent),
    }; });
    if (f.group === "waiting" || f.group === "active_bids") {
      const now = new Set((await this.prisma.vendorInvite.findMany({ where: f.group === "waiting" ? { tenantId, status: { in: ["INVITED", "VIEWED"] }, vendorRfq: { status: "SENT", archivedAt: null } } : { tenantId, status: { not: "DECLINED" }, vendorRfq: { status: { not: "DRAFT" }, bidId: { in: (await this.prisma.bid.findMany({ where: { tenantId, archivedAt: null, status: { notIn: ["won", "partially_won", "converted_to_project", "lost", "cancelled", "no_bid"] } }, select: { id: true } })).map((b) => b.id) } } }, select: { vendorId: true } })).map((i) => i.vendorId));
      rows = rows.filter((r) => now.has(r.id));
    }
    const val: Record<ListFilter["sort"], (r: (typeof rows)[number]) => string | number | null> = { name: (r) => r.name.toLowerCase(), code: (r) => r.code, priority: (r) => r.priority, score: (r) => r.score, response: (r) => r.responseRate, speed: (r) => r.stats.avgResponseMinutes, sent: (r) => r.stats.sent, quoted: (r) => r.stats.quoted, selected: (r) => r.stats.selected, completed: (r) => r.stats.completed, last: (r) => (r.stats.lastAt ? +r.stats.lastAt : null), created: (r) => +r.createdAt, country: (r) => (r.country ? countryByCode(r.country)?.name ?? r.country : null) };
    const d = f.dir === "asc" ? 1 : -1; const of = val[f.sort];
    // Vendors without a value come last, whichever way the list is sorted.
    return rows.sort((a, b) => { const x = of(a), y = of(b); if (x === null || y === null) return x === y ? a.name.localeCompare(b.name) : x === null ? 1 : -1; return (x < y ? -1 : x > y ? 1 : 0) * d || (b.score ?? -1) - (a.score ?? -1) || a.name.localeCompare(b.name); });
  }

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    this.seen(u); const f = parse(LIST, clean(query)); const rows = await this.rows(u, f); const proc = can(u, "procurement");
    return { total: rows.length, page: f.page, pageSize: f.pageSize, items: rows.slice((f.page - 1) * f.pageSize, f.page * f.pageSize).map((r) => (proc ? r : { ...r, stats: null, score: null, responseRate: null })) };
  }

  @RequireFeature("dashboard_export", "view")
  @Get("export")
  async export(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>, @Res() res: Response) {
    this.seen(u); rateLimit(`desk-export:${u.id}`, 30, 10 * 60_000, "Too many exports. Please wait a few minutes.");
    const { format = "xlsx", report = "database", ...rest } = clean(query); const rows = await this.rows(u, parse(LIST, rest)); const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: this.tid(u) }, select: { name: true } });
    if (report === "performance") this.need(u, "procurement", "view", "You cannot open vendor performance");
    await this.audit.log(u, "vendors.exported", { entityType: "company", details: { report, format, rows: rows.length, filters: rest } });
    const day = new Date().toISOString().slice(0, 10); const names = (c: string[]) => c.map((x) => countryByCode(x)?.name ?? x).join(", "); const prio = (p: number | null) => (p ? `${p} ${VENDOR_PRIORITIES[p].name}` : "");
    if (report === "performance") return sendTable(res, format, `Vendor performance ${day}`, ["Vendor ID", "Vendor", "Priority", "Reliability score", "Requests received", "Answered", "Response rate", "Average response", "In time", "Costings", "Declined", "Selected", "Orders", "Completed", "Open issues", "Last interaction"],
      rows.map((r) => [r.code, r.name, prio(r.priority), r.score ?? "", r.stats.sent, r.stats.answered, r.responseRate === null ? "" : `${r.responseRate}%`, r.stats.avgResponseMinutes === null ? "" : formatMinutes(r.stats.avgResponseMinutes), r.stats.onTime, r.stats.quoted, r.stats.declined, r.stats.selected, r.stats.orders, r.stats.completed, r.stats.issues, r.stats.lastAt ?? ""]), [], { company: t.name, by: u.name });
    // The same columns as the import, so an exported list can be changed and read back in.
    const cell = (r: (typeof rows)[number], k: string): unknown => ({ code: r.code, name: r.name, contactName: r.contact?.name, email: r.contact?.email, phone: r.contact?.phone, country: r.country ? names([r.country]) : "", city: r.city, website: r.website, countriesCovered: names(r.countriesCovered), methodologies: r.methodologies.join(", "), specializations: r.specializations.join(", "), audiences: r.audiences.join(", "), panelSize: r.panelSize ?? "", sampleCapabilities: r.sampleCapabilities, preferredChannel: r.preferredChannel ? VENDOR_CHANNELS[r.preferredChannel as keyof typeof VENDOR_CHANNELS] : "", paymentTerms: r.paymentTerms, currency: r.currency, status: VENDOR_STATUSES[r.status as keyof typeof VENDOR_STATUSES] ?? r.status, priority: r.priority ?? "", notes: r.notes })[k];
    const cols = format === "pdf" ? VENDOR_COLUMNS.filter((c) => !["website", "sampleCapabilities", "notes", "panelSize", "preferredChannel"].includes(c.k)) : VENDOR_COLUMNS;
    return sendTable(res, format, `Vendors ${day}`, cols.map((c) => c.label), rows.map((r) => cols.map((c) => cell(r, c.k))), [], { company: t.name, by: u.name });
  }

  @Get("template")
  async template(@CurrentUser() u: AuthUser, @Query("format") format = "xlsx", @Res() res: Response) {
    this.need(u, "vendor_import", "edit", "You cannot import vendors");
    return sendTable(res, format === "csv" ? "csv" : "xlsx", "Vendor import template", VENDOR_COLUMNS.map((c) => c.label), [VENDOR_COLUMNS.map((c) => c.example)], [{ name: "How to fill it in", header: ["Column", "Needed", "How to write it"], rows: VENDOR_COLUMNS.map((c) => [c.label, c.required ? "Yes" : "No", c.k === "code" ? "Leave empty for new vendors. An existing Vendor ID updates that vendor." : c.k === "audiences" ? "B2B, B2C, HCP" : c.k === "priority" ? "1 Strategic, 2 Preferred, 3 Regular, 4 Backup" : c.k === "status" ? "Active or Inactive" : c.k === "currency" ? "Three letters, such as USD" : c.k === "preferredChannel" ? Object.values(VENDOR_CHANNELS).join(", ") : c.many ? "Several entries separated by commas" : c.k === "country" ? "Name or two-letter code" : ""]) }]);
  }

  // ---------------------------------------------------------------- Import
  /**
   * Reads a list with thousands of rows in one go. A dry run checks every row and saves nothing.
   * Known vendors (same ID, e-mail, web address or name) are skipped or, when the person chooses so, updated. No row can create a second one.
   */
  @RequireFeature("vendor_import", "edit")
  @Post("import")
  async import(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.need(u, "vendors", "edit", "You cannot add vendors"); rateLimit(`vendor-import:${u.id}`, 40, 10 * 60_000, "Too many imports. Please wait a few minutes.");
    const b = parse(z.object({ name: z.string().max(200), dataBase64: z.string().min(1).max(11_500_000), mapping: z.record(z.string(), z.number().int().min(-1).max(100)).optional(), dryRun: z.boolean().default(true), existing: z.enum(["skip", "update"]).default("skip") }), body);
    const all = (await readTable(b.name, b.dataBase64)).filter((r) => r.some((c) => c.trim()));
    if (all.length < 2) throw new BadRequestException("The file needs a header row and at least one vendor");
    if (all.length > 10_001) throw new BadRequestException("Import at most 10,000 vendors at a time");
    const headers = all[0].map((h) => h.trim()); const map = Object.fromEntries(Object.entries(b.mapping ?? guessVendorColumns(headers)).filter(([k, i]) => i >= 0 && i < headers.length && VENDOR_COLUMNS.some((c) => c.k === k)));
    const unmapped = VENDOR_COLUMNS.filter((c) => c.required && map[c.k] === undefined).map((c) => c.label);
    const columns = VENDOR_COLUMNS.map((c) => ({ k: c.k, label: c.label, required: !!c.required }));
    if (unmapped.length) { if (!b.dryRun) throw new BadRequestException(`Choose the column for: ${unmapped.join(", ")}`); return { headers, columns, mapping: map, unmapped, sample: all.slice(1, 4), summary: null, results: [] }; }
    const tenantId = this.tid(u);
    const known = await this.prisma.company.findMany({ where: { tenantId, archivedAt: null }, select: { id: true, code: true, name: true, website: true, type: true, contacts: { select: { email: true } } } });
    const byCode = new Map(known.map((k) => [k.code.toLowerCase(), k])), byKey = new Map(known.map((k) => [companyKey(k.name), k])), byDomain = new Map(known.filter((k) => domainOf(k.website)).map((k) => [domainOf(k.website)!, k])), byMail = new Map(known.flatMap((k) => k.contacts.filter((c) => c.email).map((c) => [c.email!.toLowerCase(), k] as const)));
    const inFile = new Map<string, number>(); type Known = (typeof known)[number];
    const channels = new Map(Object.entries(VENDOR_CHANNELS).flatMap(([k, v]) => [[k.toLowerCase(), k], [v.toLowerCase(), k], [v.toLowerCase().replace("-", ""), k]]));
    const mail = z.string().email();
    type Result = { row: number; name: string; email: string; status: "ready" | "update" | "duplicate" | "error" | "created" | "updated"; errors: string[]; duplicate?: string };
    const results: Result[] = []; const fresh: { at: Result; data: Omit<Prisma.CompanyCreateManyInput, "code" | "tenantId">; contact: { name: string; email: string; phone: string | null } }[] = []; const changes: { at: Result; id: string; data: Prisma.CompanyUpdateInput; contact: { name: string; email: string; phone: string | null } }[] = [];
    for (let i = 1; i < all.length; i++) {
      const cell = (k: string) => (map[k] === undefined ? "" : (all[i][map[k]] ?? "").replace(/^'(?=[=+\-@])/, "").trim()); const many = (k: string) => [...new Set(cell(k).split(/[,;|\n]/).map((x) => x.trim()).filter(Boolean))];
      const errors: string[] = []; const name = cell("name"), email = cell("email").toLowerCase();
      if (name.length < 2) errors.push("Company name is missing"); else if (name.length > 200) errors.push("Company name is longer than 200 characters");
      if (!email) errors.push("E-mail is missing"); else if (!mail.safeParse(email).success) errors.push(`"${email}" is not a valid e-mail address`);
      const country = (v: string) => { const c = byName.get(v.toLowerCase()); if (!c) errors.push(`Unknown country "${v}"`); return c; };
      const home = cell("country") ? country(cell("country")) : undefined; const covers = many("countriesCovered").map(country).filter((x): x is string => !!x);
      const aud = many("audiences").flatMap((x) => x.split("/")).map((x) => x.trim().toUpperCase()).map((x) => (["HEALTHCARE", "HEALTHCARE PROFESSIONALS", "PHYSICIANS"].includes(x) ? "HCP" : x)); aud.filter((x) => !["B2B", "B2C", "HCP"].includes(x)).forEach((x) => errors.push(`Unknown audience "${x}". Use B2B, B2C or HCP`));
      const cur = cell("currency").toUpperCase(); if (cur && !/^[A-Z]{3}$/.test(cur)) errors.push(`Currency "${cell("currency")}" is not a three-letter code`);
      const pr = cell("priority").match(/^[pP]?(?:riority\s*)?([1-4])\b/)?.[1] ?? Object.entries(VENDOR_PRIORITIES).find(([, v]) => v.name.toLowerCase() === cell("priority").toLowerCase())?.[0]; if (cell("priority") && !pr) errors.push(`Priority "${cell("priority")}" is not 1 to 4`);
      const st = cell("status").toLowerCase(); const active = !st || ["active", "yes", "1", "true"].includes(st) ? "ACTIVE" : ["inactive", "no", "0", "false"].includes(st) ? "INACTIVE" : null; if (!active) errors.push(`Status "${cell("status")}" is not Active or Inactive`);
      const panel = cell("panelSize").replace(/[, ]/g, ""); if (panel && !/^\d{1,9}$/.test(panel)) errors.push(`Panel size "${cell("panelSize")}" is not a whole number`);
      const ch = cell("preferredChannel") ? channels.get(cell("preferredChannel").toLowerCase()) : null; if (ch === undefined) errors.push(`Unknown way of communication "${cell("preferredChannel")}"`);
      const at: Result = { row: i + 1, name, email, status: "ready", errors }; results.push(at);
      if (errors.length) { at.status = "error"; continue; }
      const web = domainOf(cell("website")); const ids = [`n:${companyKey(name) || name.toLowerCase()}`, `m:${email}`, ...(web ? [`w:${web}`] : [])];
      const code = cell("code").toLowerCase(); const hit: Known | undefined = (code ? byCode.get(code) : undefined) ?? byMail.get(email) ?? (web ? byDomain.get(web) : undefined) ?? byKey.get(companyKey(name) || "-");
      const twin = ids.map((k) => inFile.get(k)).find(Boolean); ids.forEach((k) => { if (!inFile.has(k)) inFile.set(k, i + 1); });
      if (twin) { at.status = "duplicate"; at.duplicate = `Row ${twin} of this file`; continue; }
      const vendorHit = hit && ["VENDOR", "BOTH"].includes(hit.type);
      if (hit && (b.existing === "skip" || !vendorHit)) { at.status = "duplicate"; at.duplicate = `${hit.code} ${hit.name}${vendorHit ? "" : " (a client)"}`; continue; }
      const opt = <T,>(k: string, v: T) => (cell(k) ? { [k]: v } : {}); // an empty cell never wipes what is already known
      const data = { name, ...opt("website", cell("website").slice(0, 300)), ...(home ? { country: home } : {}), ...opt("city", cell("city").slice(0, 120)), ...opt("countriesCovered", [...new Set(covers)]), ...opt("methodologies", many("methodologies").map((x) => x.slice(0, 80))), ...opt("specializations", many("specializations").map((x) => x.slice(0, 120))), ...opt("audiences", [...new Set(aud)]), ...(panel ? { panelSize: Number(panel) } : {}), ...opt("sampleCapabilities", cell("sampleCapabilities").slice(0, 2000)), ...(ch ? { preferredChannel: ch } : {}), ...opt("paymentTerms", cell("paymentTerms").slice(0, 200)), ...(cur ? { currency: cur } : {}), ...(st ? { vendorStatus: active! } : {}), ...opt("notes", cell("notes").slice(0, 5000)) };
      const contact = { name: cell("contactName").slice(0, 120) || name.slice(0, 120), email, phone: cell("phone").slice(0, 40) || null };
      if (vendorHit) { at.status = "update"; at.duplicate = `${hit.code} ${hit.name}`; changes.push({ at, id: hit.id, data: { ...data, ...(pr ? { vendorPriority: Number(pr) } : {}) }, contact }); }
      else fresh.push({ at, data: { type: "VENDOR", ...data, vendorPriority: pr ? Number(pr) : 3, createdById: u.id }, contact });
    }
    if (!b.dryRun) {
      // In portions, so one long transaction never blocks the others who are working.
      for (let i = 0; i < fresh.length; i += 500) {
        const part = fresh.slice(i, i + 500);
        await this.prisma.$transaction(async (tx) => {
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`vendor-import:${tenantId}`}))`;
          // Another import may have finished in the meantime.
          const taken = new Set((await tx.contact.findMany({ where: { tenantId, email: { in: part.map((p) => p.contact.email) }, company: { archivedAt: null, type: VENDOR_TYPES } }, select: { email: true } })).map((c) => c.email!.toLowerCase()));
          const ok = part.filter((p) => { if (!taken.has(p.contact.email)) return true; p.at.status = "duplicate"; p.at.duplicate = "Added by somebody else in the meantime"; return false; }); if (!ok.length) return;
          const codes = await this.codes(tx, tenantId, ok.length);
          const made = await tx.company.createManyAndReturn({ data: ok.map((p, n) => ({ ...p.data, tenantId, code: codes[n] })), select: { id: true, code: true } }); const id = new Map(made.map((m) => [m.code, m.id]));
          await tx.contact.createMany({ data: ok.map((p, n) => ({ ...p.contact, tenantId, companyId: id.get(codes[n])!, isPrimary: true })) });
          await tx.vendorActivity.createMany({ data: ok.map((_, n) => ({ tenantId, vendorId: id.get(codes[n])!, kind: "REGISTERED", text: `Imported from ${b.name}`, byId: u.id })) });
          ok.forEach((p) => { p.at.status = "created"; });
        }, { timeout: 60_000 });
      }
      for (const c of changes) try {
        await this.prisma.$transaction(async (tx) => {
          const old = await tx.company.findFirstOrThrow({ where: { id: c.id, tenantId }, select: { vendorPriority: true, priorityLocked: true, contacts: { select: { email: true } } } }); if (old.priorityLocked) delete c.data.vendorPriority;
          await tx.company.update({ where: { id: c.id }, data: c.data });
          if (!old.contacts.some((x) => x.email?.toLowerCase() === c.contact.email)) await tx.contact.create({ data: { ...c.contact, tenantId, companyId: c.id, isPrimary: !old.contacts.length } });
          await tx.vendorActivity.create({ data: { tenantId, vendorId: c.id, kind: "UPDATED", text: `Updated from ${b.name}`, details: { fields: Object.keys(c.data) }, byId: u.id } });
        }); c.at.status = "updated";
      } catch (e) { c.at.status = "error"; c.at.errors = [(e as Error).message.slice(0, 200)]; }
    }
    const count = (k: Result["status"]) => results.filter((r) => r.status === k).length;
    const summary = { rows: results.length, ready: count("ready"), update: count("update"), duplicates: count("duplicate"), errors: count("error"), created: count("created"), updated: count("updated") };
    if (!b.dryRun) await this.audit.log(u, "vendors.imported", { entityType: "company", details: { file: b.name, ...summary } });
    // Problems first; the screen shows a part of a long list and offers the whole report as a file.
    const order = { error: 0, duplicate: 1, update: 2, ready: 3, created: 4, updated: 5 } as const;
    return { headers, columns, mapping: map, unmapped, sample: all.slice(1, 4), summary, results: results.sort((a, z2) => order[a.status] - order[z2.status] || a.row - z2.row).slice(0, 10_000) };
  }
  private async codes(tx: Prisma.TransactionClient, tenantId: string, n: number) {
    const out: string[] = []; const used = new Set((await tx.company.findMany({ where: { tenantId, code: { startsWith: "VN" } }, select: { code: true } })).map((c) => c.code));
    while (out.length < n) { const c = await nextRef(tx, tenantId, "company", "VN"); if (!used.has(c)) out.push(c); }
    return out;
  }

  // ---------------------------------------------------------------- Changes to many vendors
  @RequireFeature("vendor_import", "edit")
  @Post("bulk")
  async bulk(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.need(u, "vendors", "edit", "You cannot change vendors"); const tenantId = this.tid(u);
    const words = z.array(z.string().trim().min(1).max(120)).max(100).optional();
    const b = parse(z.object({
      ids: z.array(z.string().uuid()).max(10_000).optional(), /** Everything the present filters show */ filter: z.record(z.string(), z.string().max(4000)).optional(),
      set: z.object({ vendorStatus: z.enum(["ACTIVE", "INACTIVE"]).optional(), priority: priority.optional(), locked: z.boolean().optional(), availability: z.enum(["AVAILABLE", "LIMITED", "UNAVAILABLE"]).optional(), currency: z.string().length(3).toUpperCase().optional(), paymentTerms: z.string().trim().max(200).optional(), preferredChannel: z.enum(["EMAIL", "PHONE", "WHATSAPP", "PORTAL", "OTHER"]).optional(), addMethodologies: words, addSpecializations: words, addCountries: z.array(z.string().length(2).toUpperCase()).max(250).optional() }).refine((v) => Object.values(v).some((x) => x !== undefined), "Choose what to change"),
    }).refine((v) => !!v.ids?.length || !!v.filter, "Choose at least one vendor"), body);
    const ids = b.ids?.length ? b.ids : (await this.rows(u, parse(LIST, clean(b.filter!)))).map((r) => r.id);
    const list = await this.prisma.company.findMany({ where: { tenantId, id: { in: ids }, type: VENDOR_TYPES, archivedAt: null }, select: { id: true, vendorStatus: true, vendorPriority: true, priorityLocked: true, methodologies: true, specializations: true, countriesCovered: true } });
    if (!list.length) throw new BadRequestException("Choose at least one vendor");
    const s = b.set; const same: Prisma.CompanyUpdateManyMutationInput = { vendorStatus: s.vendorStatus, vendorPriority: s.priority, priorityLocked: s.locked ?? (s.priority !== undefined ? true : undefined), availability: s.availability, currency: s.currency, paymentTerms: s.paymentTerms, preferredChannel: s.preferredChannel };
    const plus = (old: string[], add?: string[]) => (add?.length ? { set: [...new Set([...old, ...add])] } : undefined);
    await this.prisma.$transaction(async (tx) => {
      if (Object.values(same).some((v) => v !== undefined)) await tx.company.updateMany({ where: { id: { in: list.map((v) => v.id) } }, data: same });
      if (s.addMethodologies?.length || s.addSpecializations?.length || s.addCountries?.length) for (const v of list) await tx.company.update({ where: { id: v.id }, data: { methodologies: plus(v.methodologies, s.addMethodologies), specializations: plus(v.specializations, s.addSpecializations), countriesCovered: plus(v.countriesCovered, s.addCountries) } });
      const rest = Object.keys(s).filter((k) => !["vendorStatus", "priority", "locked"].includes(k) && s[k as keyof typeof s] !== undefined);
      await tx.vendorActivity.createMany({ data: list.flatMap((v) => [
        ...(s.vendorStatus && s.vendorStatus !== v.vendorStatus ? [{ tenantId, vendorId: v.id, kind: "STATUS", text: s.vendorStatus, byId: u.id }] : []),
        ...(s.priority !== undefined && s.priority !== v.vendorPriority ? [{ tenantId, vendorId: v.id, kind: "PRIORITY", details: { from: v.vendorPriority, to: s.priority, locked: true }, byId: u.id }] : []),
        ...(rest.length ? [{ tenantId, vendorId: v.id, kind: "UPDATED", details: { fields: rest }, byId: u.id }] : []),
      ]) });
    }, { timeout: 60_000 });
    await this.audit.log(u, "vendors.bulk_updated", { entityType: "company", details: { vendors: list.length, set: s } });
    return { changed: list.length };
  }

  // ---------------------------------------------------------------- Ranking
  @Get("ranking")
  async getRanking(@CurrentUser() u: AuthUser) { this.seen(u); const r = await this.desk.ranking(this.tid(u)); return { ...r, canEdit: can(u, "vendors", "full"), preview: can(u, "procurement") ? await this.desk.proposal(this.tid(u), r) : null }; }
  @Put("ranking")
  async saveRanking(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.need(u, "vendors", "full", "You cannot change the ranking rules"); const w = z.number().int().min(0).max(100); const tenantId = this.tid(u);
    const b = parse(z.object({ enabled: z.boolean(), weights: z.object({ response: w, punctual: w, costing: w, success: w, completion: w, quality: w }).refine((v) => Object.values(v).some((x) => x > 0), "At least one criterion needs a weight"), limits: z.tuple([w, w, w]).refine(([a, c, d]) => a > c && c > d, "The limits must go down from priority 1 to 3"), minRequests: z.number().int().min(1).max(100), issuePenalty: w }), body);
    await this.prisma.$transaction(async (tx) => { await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`; const t = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } }); await tx.tenant.update({ where: { id: tenantId }, data: { settings: { ...(t.settings as object), vendorRanking: b } as object } }); });
    await this.audit.log(u, "vendors.ranking_updated", { entityType: "tenant", entityId: tenantId, after: b });
    return this.getRanking(u);
  }
  @Post("ranking/apply")
  async applyRanking(@CurrentUser() u: AuthUser) { this.need(u, "vendors", "full", "You cannot run the ranking"); this.need(u, "procurement", "view", "You cannot open vendor performance"); return { changed: await this.rank(this.tid(u), u.id) }; }
  async rank(tenantId: string, byId: string | null) {
    const p = await this.desk.proposal(tenantId, await this.desk.ranking(tenantId)); let n = 0;
    for (const c of p.changes) await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.company.updateMany({ where: { id: c.id, priorityLocked: false }, data: { vendorPriority: c.to } }); if (!count) return; n++;
      await tx.vendorActivity.create({ data: { tenantId, vendorId: c.id, kind: "PRIORITY", text: "Automatic ranking", details: { from: c.from, to: c.to, score: c.score }, byId } });
    });
    return n;
  }

  // ---------------------------------------------------------------- Requests sent to vendors
  private async requests(u: AuthUser, q: Record<string, string>) {
    const f = parse(z.object({ q: z.string().trim().max(200).optional(), vendorId: z.string().optional(), bidId: z.string().optional(), response: csv, priority: csv, country: csv, methodology: z.string().max(200).optional(), assignedToId: z.string().optional(), period: z.enum(PERIODS as unknown as [Period, ...Period[]]).default("all"), from: z.string().optional(), to: z.string().optional(), page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(200).default(25) }), clean(q));
    const tenantId = this.tid(u); const c = f.q ? { contains: f.q, mode: "insensitive" as const } : null; const p = resolvePeriod(f.period, new Date(), 4, { from: f.from ?? null, to: f.to ?? null });
    const vendors = f.priority?.length || c ? await this.prisma.company.findMany({ where: { tenantId, type: VENDOR_TYPES, ...(f.priority?.length ? { OR: [{ vendorPriority: { in: f.priority.map(Number) } }, ...(f.priority.includes("0") ? [{ vendorPriority: null }] : [])] } : {}) }, select: { id: true, name: true, code: true } }) : null;
    const and: Prisma.VendorInviteWhereInput[] = [await this.inviteScope(u)];
    if (f.priority?.length) and.push({ vendorId: { in: vendors!.map((v) => v.id) } });
    if (f.vendorId) and.push({ vendorId: f.vendorId }); if (f.bidId) and.push({ vendorRfq: { bidId: f.bidId } }); if (f.assignedToId) and.push({ assignedToId: f.assignedToId });
    if (f.methodology) and.push({ vendorRfq: { methodology: { contains: f.methodology, mode: "insensitive" } } });
    if (p.from || p.to) and.push({ sentAt: { ...(p.from ? { gte: p.from } : {}), ...(p.to ? { lt: p.to } : {}) } });
    if (c) { const bids = await this.prisma.bid.findMany({ where: { tenantId, OR: [{ ref: c }, { title: c }] }, select: { id: true }, take: 2000 }); and.push({ OR: [{ vendorId: { in: vendors!.filter((v) => `${v.name} ${v.code}`.toLowerCase().includes(f.q!.toLowerCase())).map((v) => v.id) } }, { vendorRfq: { OR: [{ ref: c }, { title: c }, { bidId: { in: bids.map((b) => b.id) } }] } }] }); }
    const rows = await this.prisma.vendorInvite.findMany({ where: { AND: and }, include: { vendorRfq: true, quotes: { orderBy: { version: "desc" }, take: 1 } }, orderBy: { sentAt: "desc" }, take: 20_000 });
    const now = new Date(); const codes = f.country?.map((x) => x.toUpperCase());
    const items = rows.map((i) => ({ i, response: vendorResponse({ status: i.status, phase: i.phase, viewedAt: i.viewedAt, quoted: i.quotes.length > 0, dueAt: i.dueAt ?? i.vendorRfq.deadline }, i.vendorRfq.status, now), countries: i.countries.length ? i.countries : (i.vendorRfq.requirements as { country: string }[]).map((r) => r.country) }))
      .filter((x) => (!f.response?.length || f.response.includes(x.response) || (f.response.includes("OPEN") && OPEN_RESPONSES.includes(x.response))) && (!codes?.length || x.countries.some((k) => codes.includes(k))));
    return { f, items };
  }
  private async presentRequests(u: AuthUser, items: Awaited<ReturnType<VendorDeskController["requests"]>>["items"]) {
    const ids = <T,>(v: (T | null | undefined)[]) => [...new Set(v.filter(Boolean))] as T[]; const cost = can(u, "view_costs"); const now = new Date();
    const [vendors, bids, people] = await Promise.all([
      this.prisma.company.findMany({ where: { id: { in: ids(items.map((x) => x.i.vendorId)) } }, select: { id: true, name: true, code: true, vendorPriority: true, logoUrl: true } }), this.prisma.bid.findMany({ where: { id: { in: ids(items.map((x) => x.i.vendorRfq.bidId)) } }, select: { id: true, ref: true, title: true, rfqId: true } }),
      this.prisma.user.findMany({ where: { id: { in: ids(items.flatMap((x) => [x.i.assignedToId, x.i.vendorRfq.createdById])) } }, select: { id: true, name: true } }),
    ]);
    const vm = new Map(vendors.map((v) => [v.id, v])), bm = new Map(bids.map((b) => [b.id, b])), pm = new Map(people.map((p) => [p.id, p.name]));
    return items.map(({ i, response, countries }) => { const r = i.vendorRfq; const q = i.quotes[0]; const sent = response !== "PREPARED"; const v = vm.get(i.vendorId); return {
      id: i.id, requestId: r.id, ref: r.ref, title: r.title, bid: bm.get(r.bidId) ?? null, vendorId: i.vendorId, vendor: v?.name ?? "Vendor", vendorCode: v?.code ?? null, priority: v?.vendorPriority ?? null, response, sentAt: sent ? i.sentAt : null, dueAt: i.dueAt ?? r.deadline, respondedAt: i.respondedAt, channel: i.channel, email: i.email, contact: i.contactName, emailedAt: i.emailedAt,
      assignedToId: i.assignedToId ?? r.createdById, assignedTo: pm.get(i.assignedToId ?? r.createdById) ?? null, countries, sample: (r.requirements as { country: string; sampleSize: number }[]).filter((x) => countries.includes(x.country)).reduce((a, x) => a + (x.sampleSize || 0), 0), methodology: r.methodology, requestedCosting: r.requestedCosting, attachments: r.attachmentIds.length, reminders: i.lastReminderAt,
      clock: sent ? { startedAt: i.sentAt, deadline: i.dueAt ?? r.deadline, endedAt: i.respondedAt ?? (r.status === "SENT" ? null : r.closedAt ?? now), cancelled: !i.respondedAt && r.status !== "SENT", basis: "elapsed" } : null,
      quote: q ? { version: q.version, currency: q.currency, total: cost ? lineTotal(q, r.requirements) : null, hidden: !cost, receivedAt: q.createdAt, timelineDays: q.timelineDays, sampleAvailable: q.sampleAvailable } : null, declineReason: i.declineReason,
      next: response === "PREPARED" || ["CLOSED", "AWARDED", "CANCELLED"].includes(r.status) ? [] : i.quotes.length ? MANUAL_AFTER_QUOTE : i.status === "DECLINED" ? [] : MANUAL_BEFORE_QUOTE,
    }; });
  }

  @Get("requests")
  async distribution(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>) {
    this.need(u, "procurement", "view", "You cannot open vendor requests"); const { f, items } = await this.requests(u, query);
    const counts = Object.fromEntries((Object.keys(VENDOR_RESPONSES) as VendorResponse[]).map((k) => [k, items.filter((x) => x.response === k).length]));
    return { total: items.length, page: f.page, pageSize: f.pageSize, counts, canEdit: can(u, "procurement", "edit"), items: await this.presentRequests(u, items.slice((f.page - 1) * f.pageSize, f.page * f.pageSize)) };
  }
  @RequireFeature("dashboard_export", "view")
  @Get("requests/export")
  async exportRequests(@CurrentUser() u: AuthUser, @Query() query: Record<string, string>, @Res() res: Response) {
    this.need(u, "procurement", "view", "You cannot open vendor requests"); rateLimit(`desk-export:${u.id}`, 30, 10 * 60_000, "Too many exports. Please wait a few minutes.");
    const { format = "xlsx", ...rest } = clean(query); const { items } = await this.requests(u, rest); const rows = await this.presentRequests(u, items.slice(0, format === "pdf" ? 2000 : 10_000)); const cost = can(u, "view_costs"); const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: this.tid(u) }, select: { name: true } });
    await this.audit.log(u, "vendor_requests.exported", { entityType: "VendorInvite", details: { rows: rows.length, format, filters: rest } });
    return sendTable(res, format, `Vendor requests ${new Date().toISOString().slice(0, 10)}`, ["Request", "Bid ID", "Vendor ID", "Vendor", "Priority", "Sent", "Deadline", "Answered", "Response time", "Status", "Assigned to", "Channel", "Countries", "Sample", "Methodology", ...(cost ? ["Costing", "Currency"] : [])],
      rows.map((r) => [r.ref, r.bid?.ref, r.vendorCode, r.vendor, r.priority ?? "", r.sentAt ?? "", r.dueAt, r.respondedAt ?? "", r.respondedAt && r.sentAt ? formatMinutes((+r.respondedAt - +r.sentAt) / 60_000) : "", VENDOR_RESPONSES[r.response], r.assignedTo, VENDOR_CHANNELS[r.channel as keyof typeof VENDOR_CHANNELS] ?? r.channel, r.countries.join(", "), r.sample, r.methodology, ...(cost ? [r.quote?.total ? Number(r.quote.total) : "", r.quote?.currency ?? ""] : [])]), [], { company: t.name, by: u.name });
  }

  /** Who would receive a request, before anything is sent. */
  private async choose(u: AuthUser, to: z.infer<typeof TO>) {
    const f: Record<string, string> = to.mode === "ids" ? { vendorId: (to.ids ?? []).join(",") || "-" } : to.mode === "priority" ? { priority: (to.priorities ?? []).join(",") || "-" } : {};
    const rows = await this.rows(u, parse(LIST, clean({ ...(to.filter ?? {}), ...f, status: "ACTIVE" })));
    return { ready: rows.filter((r) => r.contact?.email && r.availability !== "UNAVAILABLE"), without: rows.filter((r) => !r.contact?.email), away: rows.filter((r) => r.contact?.email && r.availability === "UNAVAILABLE") };
  }
  @Post("eligible")
  async eligible(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.need(u, "procurement", "edit", "You cannot send requests to vendors"); const c = await this.choose(u, parse(TO, body)); const brief = (r: (typeof c.ready)[number]) => ({ id: r.id, code: r.code, name: r.name, priority: r.priority, email: r.contact?.email ?? null, score: r.score, responseRate: r.responseRate, avgResponseMinutes: r.stats.avgResponseMinutes });
    return { count: c.ready.length, vendors: c.ready.slice(0, 300).map(brief), withoutEmail: c.without.slice(0, 50).map((r) => r.name), unavailable: c.away.slice(0, 50).map((r) => r.name) };
  }
  /** One request to one, several, all fitting vendors or a whole priority. Uses the same requests and links as procurement. */
  @Post("distribute")
  async distribute(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.need(u, "procurement", "edit", "You cannot send requests to vendors");
    const b = parse(z.object({ bidId: z.string().uuid("Choose a bid"), to: TO, title: z.string(), brief: z.string().default(""), requirements: z.array(z.unknown()).min(1, "Add at least one country"), deadline: z.coerce.date(), requestedCosting: z.string().max(1000).optional(), methodology: z.string().max(500).optional(), attachmentIds: z.array(z.string()).max(20).default([]), rankFeedback: z.boolean().default(false), channel: z.enum(["EMAIL", "PHONE", "WHATSAPP", "PORTAL", "OTHER"]).default("EMAIL"), assignedToId: z.string().uuid().nullable().optional(), send: z.boolean().default(true) }), body);
    const c = await this.choose(u, b.to); if (!c.ready.length) throw new BadRequestException("No vendor with an e-mail address fits this choice"); if (c.ready.length > 2000) throw new BadRequestException("Send to at most 2,000 vendors at a time");
    const rfq = await this.procurement.create(u, { bidId: b.bidId, title: b.title, brief: b.brief, requirements: b.requirements, deadline: b.deadline, attachmentIds: b.attachmentIds, rankFeedback: b.rankFeedback, requestedCosting: b.requestedCosting, methodology: b.methodology });
    const inv = await this.procurement.invite(u, rfq.id, { vendors: c.ready.map((r) => ({ vendorId: r.id })), channel: b.channel, assignedToId: b.assignedToId ?? null });
    const sent = b.send ? await this.procurement.send(u, rfq.id) : null;
    if (b.assignedToId && b.assignedToId !== u.id) await this.notify.send([b.assignedToId], { category: "rfq_assigned", type: "vendor.assigned", params: { from: u.name, ref: rfq.ref, vendor: c.ready.length === 1 ? c.ready[0].name : `${c.ready.length} vendors` }, link: `/procurement/${rfq.id}`, tenantId: this.tid(u) });
    return { id: rfq.id, ref: rfq.ref, invited: inv.invited, skipped: [...inv.skipped, ...c.without.map((r) => `${r.name} (no e-mail)`)], emailed: sent?.emailed ?? 0, sent: !!sent, smtp: sent?.smtp ?? null };
  }

  @Patch("requests/:id")
  async step(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.need(u, "procurement", "edit", "You cannot change vendor requests"); const tenantId = this.tid(u);
    const b = parse(z.object({ response: z.enum(["DELIVERED", "ACKNOWLEDGED", "UNDER_REVIEW", "CLARIFICATION", "COSTING_RECEIVED", "NEGOTIATION", "APPROVED", "REJECTED", "DECLINED"]).optional(), note: z.string().trim().max(2000).optional(), assignedToId: z.string().uuid().nullable().optional(), dueAt: z.coerce.date().nullable().optional() }).refine((v) => v.response || v.assignedToId !== undefined || v.dueAt !== undefined, "Nothing to change"), body);
    const i = await this.prisma.vendorInvite.findFirst({ where: { AND: [await this.inviteScope(u), { id }] }, include: { vendorRfq: true, quotes: { select: { id: true }, take: 1 } } }); if (!i) throw new NotFoundException("Request not found"); await this.own.assertBid(u, i.vendorRfq.bidId);
    if (i.vendorRfq.status !== "SENT") throw new ConflictException("This request is not open");
    const quoted = i.quotes.length > 0; const data: Prisma.VendorInviteUpdateInput = {};
    if (b.response === "DECLINED") { if (quoted) throw new BadRequestException("This vendor already sent a costing"); if (!b.note) throw new BadRequestException({ message: "Write down why the vendor declined", fields: [{ path: "note", message: "Required" }] }); Object.assign(data, { status: "DECLINED", declineReason: b.note, respondedAt: new Date() }); }
    else if (b.response) { if (!(quoted ? MANUAL_AFTER_QUOTE : MANUAL_BEFORE_QUOTE).includes(b.response)) throw new BadRequestException(quoted ? "This step comes before the costing" : "Enter the vendor's costing first"); Object.assign(data, { phase: b.response, phaseAt: new Date() }); }
    if (b.assignedToId !== undefined) { if (b.assignedToId && !(await this.prisma.user.findFirst({ where: { id: b.assignedToId, tenantId, status: "ACTIVE" }, select: { id: true } }))) throw new BadRequestException("Person not found"); data.assignedToId = b.assignedToId; }
    if (b.dueAt !== undefined) { if (b.dueAt && (b.dueAt <= new Date() || b.dueAt > i.vendorRfq.deadline)) throw new BadRequestException("A vendor's own deadline lies between now and the deadline of the request"); data.dueAt = b.dueAt; }
    await this.prisma.$transaction([this.prisma.vendorInvite.update({ where: { id }, data }), ...(b.response ? [this.prisma.vendorActivity.create({ data: { tenantId, vendorId: i.vendorId, kind: "PHASE", text: b.response, details: { ref: i.vendorRfq.ref, ...(b.note ? { note: b.note } : {}) }, bidId: i.vendorRfq.bidId, inviteId: id, byId: u.id } })] : [])]);
    await this.audit.log(u, "vendor_request.updated", { entityType: "VendorInvite", entityId: id, before: { phase: i.phase, assignedToId: i.assignedToId, dueAt: i.dueAt }, after: b });
    if (b.assignedToId && b.assignedToId !== u.id && b.assignedToId !== i.assignedToId) await this.notify.send([b.assignedToId], { category: "rfq_assigned", type: "vendor.assigned", params: { from: u.name, ref: i.vendorRfq.ref, vendor: (await this.prisma.company.findUnique({ where: { id: i.vendorId }, select: { name: true } }))?.name }, link: `/procurement/${i.vendorRfqId}`, tenantId });
    return { ok: true };
  }

  // ---------------------------------------------------------------- Comparison of the costings of one bid
  private async compare(u: AuthUser, bidId: string) {
    this.need(u, "procurement", "view", "You cannot open vendor requests"); if (!can(u, "view_costs")) throw new ForbiddenException("You cannot see purchase costs"); const tenantId = this.tid(u);
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }), select: { id: true, ref: true, title: true, currency: true } }); if (!bid) throw new NotFoundException("Bid not found");
    const inv = await this.prisma.vendorInvite.findMany({ where: { tenantId, vendorRfq: { bidId } }, include: { vendorRfq: true, quotes: { orderBy: { version: "desc" } } }, orderBy: { sentAt: "asc" } }); const ids = inv.map((i) => i.vendorId);
    const [vendors, stats, past, ranking] = await Promise.all([
      this.prisma.company.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, code: true, vendorPriority: true, qualityScore: true, logoUrl: true } }), this.desk.stats(tenantId),
      this.prisma.vendorQuote.findMany({ where: { tenantId, invite: { vendorId: { in: ids }, vendorRfq: { bidId: { not: bidId } } } }, select: { currency: true, lines: true, invite: { select: { vendorId: true } } }, orderBy: { createdAt: "desc" }, take: 5000 }), this.desk.ranking(tenantId),
    ]);
    const vm = new Map(vendors.map((v) => [v.id, v])); const now = new Date();
    const rows = inv.map((i) => {
      const q = i.quotes[0]; const v = vm.get(i.vendorId); const needs = i.vendorRfq.requirements as { country: string; sampleSize: number }[]; const need = needs.filter((n) => !i.countries.length || i.countries.includes(n.country)).reduce((a, n) => a + (n.sampleSize || 0), 0); const lines = (q?.lines ?? []) as { country: string; cpi?: string | null; setupFee?: string | null; feasible?: number | null; note?: string }[]; const feasible = q ? q.sampleAvailable ?? (lines.some((l) => l.feasible != null) ? lines.reduce((a, l) => a + (l.feasible ?? 0), 0) : null) : null;
      const before = past.filter((p) => p.invite.vendorId === i.vendorId && q && p.currency === q.currency).flatMap((p) => (p.lines as typeof lines).filter((l) => l.cpi && lines.some((x) => x.country === l.country)).map((l) => Number(l.cpi)));
      return {
        inviteId: i.id, requestId: i.vendorRfqId, ref: i.vendorRfq.ref, vendorId: i.vendorId, vendor: v?.name ?? "Vendor", logoUrl: v?.logoUrl ?? null, priority: v?.vendorPriority ?? null, score: reliability(stats.get(i.vendorId) ?? EMPTY_STATS, v?.qualityScore, ranking).score, response: vendorResponse({ status: i.status, phase: i.phase, viewedAt: i.viewedAt, quoted: !!q, dueAt: i.dueAt ?? i.vendorRfq.deadline }, i.vendorRfq.status, now), responseMinutes: i.respondedAt ? Math.round((+i.respondedAt - +i.sentAt) / 60_000) : null,
        quote: q ? { version: q.version, versions: i.quotes.length, currency: q.currency, total: lineTotal(q, needs), first: i.quotes.length > 1 ? lineTotal(i.quotes[i.quotes.length - 1], needs) : null, lines, additionalCharges: q.additionalCharges?.toString() ?? null, taxes: q.taxes?.toString() ?? null, totalCost: q.totalCost?.toString() ?? null, timelineDays: q.timelineDays, feasible, need, coverage: feasible === null || !need ? null : Math.min(100, Math.round((feasible / need) * 100)), feasibilityNote: q.feasibilityNote, paymentTerms: q.paymentTerms, validUntil: q.validUntil, notes: q.notes, attachments: q.attachmentIds.length, receivedAt: q.createdAt } : null,
        history: before.length ? { quotes: before.length, average: Math.round((before.reduce((a, b) => a + b, 0) / before.length) * 100) / 100 } : null,
      };
    });
    const spread = priceSpread(rows.filter((r) => r.quote).map((r) => ({ currency: r.quote!.currency, total: r.quote!.total })));
    return { bid, rows, spread, fastest: rows.filter((r) => r.responseMinutes !== null && r.quote).sort((a, b) => a.responseMinutes! - b.responseMinutes!)[0]?.inviteId ?? null };
  }
  @Get("costings/:bidId")
  costings(@CurrentUser() u: AuthUser, @Param("bidId") bidId: string) { return this.compare(u, bidId); }
  @RequireFeature("dashboard_export", "view")
  @Get("costings/:bidId/export")
  async exportCostings(@CurrentUser() u: AuthUser, @Param("bidId") bidId: string, @Query("format") format = "xlsx", @Res() res: Response) {
    const c = await this.compare(u, bidId); const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: this.tid(u) }, select: { name: true } }); await this.audit.log(u, "vendor_costings.exported", { entityType: "bid", entityId: bidId, details: { format } });
    return sendTable(res, format, `Vendor costings ${c.bid.ref}`, ["Vendor", "Priority", "Status", "Currency", "Total", "Additional charges", "Taxes", "Sample available", "Coverage", "Fieldwork days", "Response time", "Earlier average CPI", "Reliability score", "Received", "Remarks"],
      c.rows.map((r) => [r.vendor, r.priority ?? "", VENDOR_RESPONSES[r.response], r.quote?.currency, r.quote?.total ? Number(r.quote.total) : "", r.quote?.additionalCharges ? Number(r.quote.additionalCharges) : "", r.quote?.taxes ? Number(r.quote.taxes) : "", r.quote?.feasible ?? "", r.quote?.coverage == null ? "" : `${r.quote.coverage}%`, r.quote?.timelineDays ?? "", r.responseMinutes === null ? "" : formatMinutes(r.responseMinutes), r.history?.average ?? "", r.score ?? "", r.quote?.receivedAt ?? "", r.quote?.notes ?? ""]),
      [{ name: "Prices per country", header: ["Vendor", "Country", "CPI", "Set-up fee", "Feasible", "Currency", "Note"], rows: c.rows.flatMap((r) => (r.quote?.lines ?? []).map((l) => [r.vendor, countryByCode(l.country)?.name ?? l.country, l.cpi ? Number(l.cpi) : "", l.setupFee ? Number(l.setupFee) : "", l.feasible ?? "", r.quote!.currency, l.note ?? ""])) }],
      { company: t.name, by: u.name, facts: c.spread.flatMap((s) => [[`Lowest (${s.currency})`, s.lowest], [`Average (${s.currency})`, s.average], [`Highest (${s.currency})`, s.highest]] as [string, string][]).slice(0, 6) });
  }

  // ---------------------------------------------------------------- One vendor
  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    this.need(u, "vendors", "edit", "You cannot add vendors");
    const { priority: p, status, contact, ...rest } = (body ?? {}) as Record<string, unknown>; const own = parse(z.object({ priority: priority.optional(), status: z.enum(["ACTIVE", "INACTIVE"]).optional(), contact: z.object({ name: z.string().trim().min(1, "Enter the contact person").max(120), email: z.string().trim().toLowerCase().email("Enter a valid e-mail address"), phone: z.string().trim().max(40).optional().nullable() }) }), { priority: p, status, contact });
    const twin = await this.prisma.contact.findFirst({ where: { tenantId: this.tid(u), email: { equals: own.contact.email, mode: "insensitive" }, company: { type: VENDOR_TYPES, archivedAt: null } }, include: { company: { select: { id: true, code: true, name: true } } } });
    if (twin && !(rest as { confirmDuplicate?: boolean }).confirmDuplicate) throw new BadRequestException({ message: "A vendor with this e-mail address already exists", duplicates: [twin.company] });
    const c = await this.companies.create(u, { ...rest, type: "VENDOR", contacts: [{ ...own.contact, isPrimary: true }] });
    await this.prisma.company.update({ where: { id: c.id }, data: { vendorPriority: own.priority === undefined ? 3 : own.priority, vendorStatus: own.status ?? "ACTIVE" } });
    return this.one(u, c.id);
  }

  private async load(u: AuthUser, id: string) { this.seen(u); const v = await this.prisma.company.findFirst({ where: { id, tenantId: this.tid(u), type: VENDOR_TYPES }, include: { contacts: { orderBy: [{ isPrimary: "desc" }, { name: "asc" }] } } }); if (!v) throw new NotFoundException("Vendor not found"); return v; }

  @Get(":id")
  async one(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const v = await this.load(u, id); const proc = can(u, "procurement"); const ranking = await this.desk.ranking(v.tenantId); const s = proc ? (await this.desk.stats(v.tenantId)).get(id) ?? { ...EMPTY_STATS, lastAt: null } : null;
    const { sensitiveEnc: _s, profile: _p, customFields: _c, ...rest } = v;
    return { ...rest, countriesText: v.countriesCovered.map((c) => countryByCode(c)?.name ?? c).join(", "), stats: s, reliability: s ? reliability(s, v.qualityScore, ranking) : null, weights: ranking.weights, timeline: await this.timeline(u, v), can: { edit: can(u, "vendors", "edit"), archive: can(u, "vendors", "full"), send: can(u, "procurement", "edit"), rates: can(u, "vendor_rate_history") } };
  }

  /** Everything that happened with a vendor, from the records themselves. Bids that a person may not open stay without a name, prices without a figure. */
  private async timeline(u: AuthUser, v: { id: string; tenantId: string; createdAt: Date; createdById: string | null }) {
    const cost = can(u, "view_costs"), proc = can(u, "procurement");
    const [acts, invites, pos, hand] = await Promise.all([
      this.prisma.vendorActivity.findMany({ where: { tenantId: v.tenantId, vendorId: v.id }, orderBy: { at: "desc" }, take: 500 }),
      proc ? this.prisma.vendorInvite.findMany({ where: { tenantId: v.tenantId, vendorId: v.id, vendorRfq: { status: { not: "DRAFT" } } }, include: { vendorRfq: true, quotes: { orderBy: { version: "asc" } } }, orderBy: { sentAt: "desc" }, take: 200 }) : [],
      proc ? this.prisma.purchaseOrder.findMany({ where: { tenantId: v.tenantId, vendorId: v.id, archivedAt: null }, orderBy: { issuedAt: "desc" }, take: 200 }) : [],
      can(u, "vendor_coordination") ? this.prisma.rfqVendor.findMany({ where: { tenantId: v.tenantId, companyId: v.id, archivedAt: null }, orderBy: { createdAt: "desc" }, take: 200 }) : [],
    ]);
    const neg = invites.length ? await this.prisma.negotiationEntry.findMany({ where: { tenantId: v.tenantId, inviteId: { in: invites.map((i) => i.id) }, kind: { notIn: ["ORIGINAL", "REVISED"] } }, orderBy: { createdAt: "desc" }, take: 500 }) : [];
    const bids = new Map((await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, { AND: [{ OR: [{ id: { in: [...invites.map((i) => i.vendorRfq.bidId), ...pos.map((p) => p.bidId), ...acts.map((a) => a.bidId)].filter(Boolean) as string[] } }, { rfqId: { in: hand.map((h) => h.rfqId) } }] }] }), select: { id: true, ref: true, rfqId: true } })).map((b) => [b.id, b])); const byRfq = new Map([...bids.values()].map((b) => [b.rfqId, b]));
    type Item = { id: string; at: Date; kind: string; text: string | null; details?: unknown; byId: string | null; byVendor?: boolean; bid?: { id: string; ref: string } | null; link?: string | null; amount?: string | null; currency?: string | null };
    const im = new Map(invites.map((i) => [i.id, i])); const bidOf = (x?: string | null) => { const b = x ? bids.get(x) : null; return b ? { id: b.id, ref: b.ref } : null; }; const req = (i: (typeof invites)[number]) => (bids.has(i.vendorRfq.bidId) ? i.vendorRfqId : null);
    const out: Item[] = [
      ...(acts.some((a) => a.kind === "REGISTERED") ? [] : [{ id: "registered", at: v.createdAt, kind: "REGISTERED", text: null, byId: v.createdById }]),
      ...acts.map((a) => ({ id: a.id, at: a.at, kind: a.kind, text: a.text, details: a.details, byId: a.byId, byVendor: !!(a.details as { byVendor?: boolean }).byVendor, bid: bidOf(a.bidId), link: a.inviteId && im.get(a.inviteId) ? req(im.get(a.inviteId)!) : null })),
      ...invites.flatMap((i): Item[] => [
        { id: `${i.id}-s`, at: i.sentAt, kind: "RFQ_SENT", text: i.vendorRfq.ref, byId: i.vendorRfq.createdById, bid: bidOf(i.vendorRfq.bidId), link: req(i) }, ...(i.lastReminderAt ? [{ id: `${i.id}-r`, at: i.lastReminderAt, kind: "REMINDED", text: i.vendorRfq.ref, byId: null, bid: bidOf(i.vendorRfq.bidId), link: req(i) }] : []), ...(i.viewedAt ? [{ id: `${i.id}-v`, at: i.viewedAt, kind: "VIEWED", text: i.vendorRfq.ref, byId: null, byVendor: true, bid: bidOf(i.vendorRfq.bidId), link: req(i) }] : []),
        ...i.quotes.map((q) => ({ id: q.id, at: q.createdAt, kind: q.version > 1 ? "COSTING_REVISED" : "COSTING", text: i.vendorRfq.ref, byId: q.enteredById, byVendor: q.source === "PORTAL", bid: bidOf(i.vendorRfq.bidId), link: req(i), amount: cost ? lineTotal(q, i.vendorRfq.requirements) : null, currency: q.currency })), ...(i.status === "DECLINED" && i.respondedAt ? [{ id: `${i.id}-d`, at: i.respondedAt, kind: "DECLINED", text: i.declineReason, byId: null, byVendor: true, bid: bidOf(i.vendorRfq.bidId), link: req(i) }] : []), ...(["SELECTED", "NOT_SELECTED"].includes(i.status) && i.vendorRfq.closedAt ? [{ id: `${i.id}-x`, at: i.vendorRfq.closedAt, kind: i.status, text: i.vendorRfq.ref, byId: null, bid: bidOf(i.vendorRfq.bidId), link: req(i) }] : []),
      ]),
      ...neg.map((n) => { const i = im.get(n.inviteId!)!; return { id: n.id, at: n.createdAt, kind: "NEGOTIATION", text: n.note, details: { step: n.kind }, byId: n.byUserId, byVendor: n.byVendor, bid: bidOf(i.vendorRfq.bidId), link: req(i), amount: cost ? n.amount?.toString() ?? null : null, currency: n.currency }; }),
      ...pos.flatMap((p): Item[] => [{ id: p.id, at: p.issuedAt, kind: "ORDER", text: p.ref, byId: p.issuedById, bid: bidOf(p.bidId), amount: cost ? p.total.toString() : null, currency: p.currency }, ...(p.history as { at: string; to: string; byVendor?: boolean; byId?: string }[]).filter((h) => ["ACCEPTED", "DECLINED", "DELIVERED", "CANCELLED"].includes(h.to)).map((h, n) => ({ id: `${p.id}-${n}`, at: new Date(h.at), kind: `ORDER_${h.to}`, text: p.ref, byId: h.byId ?? null, byVendor: !!h.byVendor, bid: bidOf(p.bidId) }))]),
      ...hand.map((h) => ({ id: h.id, at: h.respondedAt ?? h.createdAt, kind: h.cpi || h.totalCost ? "COSTING_BY_HAND" : "CONTACTED", text: h.remarks, byId: h.createdById, bid: byRfq.has(h.rfqId) ? { id: byRfq.get(h.rfqId)!.id, ref: byRfq.get(h.rfqId)!.ref } : null, amount: cost ? h.cpi?.toString() ?? h.totalCost?.toString() ?? null : null, currency: h.currency })),
    ];
    const people = new Map((await this.prisma.user.findMany({ where: { id: { in: [...new Set(out.map((x) => x.byId).filter(Boolean) as string[])] } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return out.sort((a, b) => +b.at - +a.at).slice(0, 400).map(({ byId, ...x }) => ({ ...x, by: x.byVendor ? null : byId ? people.get(byId) ?? null : null }));
  }

  @Post(":id/priority")
  async setPriority(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const v = await this.load(u, id); this.need(u, "vendors", "edit", "You cannot change vendors"); const b = parse(z.object({ priority, locked: z.boolean().default(true), reason: z.string().trim().max(500).optional() }), body);
    await this.prisma.$transaction([this.prisma.company.update({ where: { id }, data: { vendorPriority: b.priority, priorityLocked: b.locked } }), this.prisma.vendorActivity.create({ data: { tenantId: v.tenantId, vendorId: id, kind: "PRIORITY", text: b.reason, details: { from: v.vendorPriority, to: b.priority, locked: b.locked }, byId: u.id } })]);
    await this.audit.log(u, "vendor.priority_changed", { entityType: "company", entityId: id, before: { priority: v.vendorPriority, locked: v.priorityLocked }, after: b }); return this.one(u, id);
  }
  @Post(":id/status")
  async setStatus(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const v = await this.load(u, id); this.need(u, "vendors", "edit", "You cannot change vendors"); const b = parse(z.object({ status: z.enum(["ACTIVE", "INACTIVE"]).optional(), availability: z.enum(["AVAILABLE", "LIMITED", "UNAVAILABLE"]).optional(), reason: z.string().trim().max(500).optional() }).refine((x) => x.status || x.availability, "Choose a status"), body);
    await this.prisma.$transaction([this.prisma.company.update({ where: { id }, data: { vendorStatus: b.status, availability: b.availability } }), this.prisma.vendorActivity.create({ data: { tenantId: v.tenantId, vendorId: id, kind: "STATUS", text: b.status && b.status !== v.vendorStatus ? b.status : b.availability ?? b.status, details: b.reason ? { note: b.reason } : {}, byId: u.id } })]);
    await this.audit.log(u, "vendor.status_changed", { entityType: "company", entityId: id, before: { status: v.vendorStatus, availability: v.availability }, after: b }); return this.one(u, id);
  }
  /** A remark, a follow-up or a problem with a vendor. */
  @Post(":id/activity")
  async note(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const v = await this.load(u, id); this.need(u, "vendors", "edit", "You cannot change vendors"); const b = parse(z.object({ kind: z.enum(["REMARK", "FOLLOW_UP", "ISSUE", "ISSUE_CLOSED"]), text: z.string().trim().min(2, "Write a few words").max(3000), bidId: z.string().uuid().nullable().optional() }), body);
    if (b.bidId && !(await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: b.bidId }), select: { id: true } }))) throw new BadRequestException("Bid not found");
    if (b.kind === "ISSUE_CLOSED" && !((await this.desk.stats(v.tenantId)).get(id)?.issues)) throw new BadRequestException("There is no open issue");
    await this.prisma.vendorActivity.create({ data: { tenantId: v.tenantId, vendorId: id, kind: b.kind, text: b.text, bidId: b.bidId ?? null, byId: u.id } }); await this.audit.log(u, "vendor.activity_added", { entityType: "company", entityId: id, details: { kind: b.kind } }); return this.one(u, id);
  }
}
