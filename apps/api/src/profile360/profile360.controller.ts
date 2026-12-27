import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Response } from "express";
import { ALERTS, average, countryByCode, COVERS, defaultCover, growth, PAPER_KINDS, PERIODS, type AlertRules, type PartnerSide } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { encryptSecret } from "../common/crypto";
import { rateLimit } from "../common/ratelimit";
import { sendTable } from "../common/table";
import { parse, z } from "../common/zod";
import { storeLogo } from "../documents/logo";
import { unseal } from "../onboarding/hub.service";
import { sideTypes } from "../partners/partners.service";
import { seesPartners } from "../partners/partners.filter";
import { Activity360 } from "./activity.service";
import { Alerts360 } from "./alerts.service";
import { rights360, type Facts360 } from "./facts";
import { PapersService } from "./papers.service";
import { Portfolio360 } from "./portfolio.service";
import { Profile360Service } from "./profile360.service";
import { Report360 } from "./report.service";

type Q = Record<string, string | undefined>;
const DATE = z.string().refine((v) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(+new Date(v)), "Choose a day"); const QUERY = z.object({ period: z.enum(PERIODS).optional(), from: DATE.optional(), to: DATE.optional() }).loose();
const BANK = { bankAccountName: "Account holder", bankName: "Bank", bankAccountNumber: "Account number", bankIfscSwift: "IFSC or SWIFT code", bankBranch: "Branch" } as const; type Bank = keyof typeof BANK; const PAGE = 30;
const query = (q: Q): Q => { const v = Object.fromEntries(Object.entries(q).filter(([, x]) => typeof x === "string" && x !== "")) as Q; parse(QUERY, v); return v; };

/** Client 360 and Vendor 360: everything about one company on one page. The side in the address decides which rights count. */
@Controller("partner360")
export class Profile360Controller {
  constructor(private prisma: PrismaService, private audit: AuditService, private p: Profile360Service, private papers: PapersService, private activity: Activity360, private alerts: Alerts360, private portfolio: Portfolio360, private report: Report360) {}
  private open(u: AuthUser, side: string): PartnerSide { const s = this.p.facts.side(side); this.p.facts.tenant(u); if (!can(u, s === "CLIENT" ? "clients" : "vendors")) throw new ForbiddenException(s === "CLIENT" ? "You do not have permission to open clients" : "You do not have permission to open vendors"); return s; }

  // ---------------------------------------------------------------- All companies together
  @Get(":side/alerts")
  async allAlerts(@CurrentUser() u: AuthUser, @Param("side") side: string, @Query("page") page = "1") {
    const s = this.open(u, side); await this.alerts.recent(u.tenantId as string); const l = await this.alerts.read(u, s), n = Math.max(1, Math.trunc(Number(page)) || 1); return { total: l.length, page: n, pageSize: PAGE, counts: Object.fromEntries(ALERTS[s].map((a) => [a.key, l.filter((x) => x.kind === a.key).length])), items: l.slice((n - 1) * PAGE, n * PAGE).map((a) => this.alert(a)) };
  }
  private alert(a: Awaited<ReturnType<Alerts360["read"]>>[number]) { return { id: a.id, kind: a.kind, label: ALERTS[a.side as PartnerSide].find((x) => x.key === a.kind)?.label ?? a.kind, text: a.text, params: a.params, tone: a.tone, link: a.link, openedAt: a.openedAt, seen: !!a.seenAt, company: a.company }; }
  @Get(":side/alert-rules")
  async rules(@CurrentUser() u: AuthUser, @Param("side") side: string) { const s = this.open(u, side); if (!can(u, "partner_rules")) throw new ForbiddenException("You cannot open the alert rules"); const r = await this.alerts.rules(u.tenantId as string); return { defs: ALERTS[s], rules: r[s], required: s === "VENDOR" ? r.required : null, kinds: Object.entries(PAPER_KINDS).filter(([k, x]) => k !== "TERMS" && (!x.side || x.side === s)).map(([key, x]) => ({ key, label: x.label })), notify: r.notify, canEdit: can(u, "partner_rules", "edit") }; }
  @Put(":side/alert-rules")
  async setRules(@CurrentUser() u: AuthUser, @Param("side") side: string, @Body() body: unknown) {
    const s = this.open(u, side), tenantId = u.tenantId as string; if (!can(u, "partner_rules", "edit")) throw new ForbiddenException("You cannot change the alert rules"); const b = parse(z.object({ rules: z.record(z.string(), z.object({ on: z.boolean(), limit: z.number().min(0).optional() })), required: z.array(z.string().refine((k) => k !== "TERMS" && Object.hasOwn(PAPER_KINDS, k), "Unknown document")).max(20).optional(), notify: z.boolean().optional() }), body);
    for (const [k, r] of Object.entries(b.rules)) { const d = ALERTS[s].find((x) => x.key === k); if (!d) throw new BadRequestException("Unknown alert"); if (d.limit && (r.limit === undefined || r.limit < 1 || r.limit > d.limit.max)) throw new BadRequestException({ message: `${d.label}: enter a number from 1 to ${d.limit.max}`, fields: [{ path: k, message: `1 to ${d.limit.max}` }] }); if (!d.limit) delete r.limit; }
    const before = await this.alerts.rules(tenantId); const next: AlertRules = { ...before, [s]: { ...before[s], ...b.rules }, ...(s === "VENDOR" && b.required ? { required: [...new Set(b.required)] } : {}), ...(b.notify === undefined ? {} : { notify: b.notify }) };
    await this.prisma.$transaction(async (tx) => { await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`; const t = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } }); await tx.tenant.update({ where: { id: tenantId }, data: { settings: { ...(t.settings as object), partnerAlerts: next } as object } }); });
    await this.audit.log(u, "partner.alert_rules_changed", { entityType: "partner_rules", entityId: s, before, after: next }); await this.alerts.refresh(tenantId); return this.rules(u, side);
  }
  @Post(":side/alerts/:id/seen")
  @HttpCode(200)
  async seen(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string) { const s = this.open(u, side); const mine = (await this.alerts.read(u, s)).some((a) => a.id === id); if (!mine) throw new ConflictException("This alert is already closed"); await this.prisma.partnerAlert.update({ where: { id }, data: { seenAt: new Date(), seenById: u.id } }); return { ok: true }; }
  @Get(":side/portfolio")
  async whole(@CurrentUser() u: AuthUser, @Param("side") side: string) { const s = this.open(u, side); if (!seesPartners(u, s)) throw new ForbiddenException("You do not have permission to open this analysis"); return this.portfolio.read(u, s); }
  /** Agreements of all companies, the ones that need attention first. */
  @Get(":side/papers")
  async allPapers(@CurrentUser() u: AuthUser, @Param("side") side: string, @Query() q: Q) {
    const s = this.open(u, side); if (!rights360(u, s).papers) throw new ForbiddenException("You do not have permission to open agreements and documents"); const l = await this.papers.everywhere(u, s, (await this.alerts.rules(u.tenantId as string))[s].paper?.limit); const text = q.q?.trim().toLowerCase(); const hit = l.filter((p) => (!q.state || p.state === q.state) && (!q.kind || p.kind === q.kind) && (!text || p.title.toLowerCase().includes(text) || p.company.name.toLowerCase().includes(text))); const n = Math.max(1, Math.trunc(Number(q.page)) || 1);
    return { total: hit.length, page: n, pageSize: PAGE, counts: Object.fromEntries(["expired", "unsigned", "pending", "review", "expiring", "unknown", "ok"].map((k) => [k, l.filter((p) => p.state === k).length])), items: hit.slice((n - 1) * PAGE, n * PAGE) };
  }

  /** Every person at every client, for the Client Dashboard. */
  @Get("clients/people")
  async people(@CurrentUser() u: AuthUser, @Query() q: Q) {
    this.open(u, "clients"); if (!rights360(u, "CLIENT").contacts) throw new ForbiddenException("You do not have permission to open contacts"); const text = q.q?.trim().slice(0, 100), c = { contains: text, mode: "insensitive" as const }; const n = Math.max(1, Math.trunc(Number(q.page)) || 1);
    const where: Prisma.ContactWhereInput = { company: { tenantId: u.tenantId as string, archivedAt: null, type: sideTypes("CLIENT") }, ...(q.category ? { category: q.category } : {}), ...(text ? { OR: [{ name: c }, { email: c }, { altEmail: c }, { phone: c }, { designation: c }, { company: { name: c } }] } : {}) };
    const [total, l] = await Promise.all([this.prisma.contact.count({ where }), this.prisma.contact.findMany({ where, orderBy: [{ company: { name: "asc" } }, { isPrimary: "desc" }, { name: "asc" }, { id: "asc" }], skip: (n - 1) * PAGE, take: PAGE, select: { id: true, name: true, designation: true, department: true, email: true, phone: true, category: true, status: true, company: { select: { id: true, name: true, code: true, logoUrl: true } } } })]);
    return { total, page: n, pageSize: PAGE, items: l.map(({ status, ...x }) => ({ ...x, active: status !== "INACTIVE" })) };
  }

  // ---------------------------------------------------------------- One company
  @Get(":side/:id")
  async one(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string) {
    const { f } = await this.p.load(u, side, id, {}); const c = f.firm, r = f.rights, client = f.side === "CLIENT"; await this.alerts.refresh(c.tenantId, id); const [events, alerts, rules, { k, snap }, owner, mark, standing] = await Promise.all([this.activity.events(u, f), this.alerts.read(u, f.side, id), this.alerts.rules(c.tenantId), this.p.known(f), c.relationshipOwnerId ? this.prisma.relationshipOwner.findFirst({ where: { id: c.relationshipOwnerId, tenantId: c.tenantId }, select: { id: true, name: true } }) : null, c.createdById ? this.prisma.user.findFirst({ where: { id: c.createdById, tenantId: c.tenantId }, select: { name: true } }) : null, this.growthOf(f)]);
    const required = client ? null : await this.papers.required(c.tenantId, id, rules.required); const main = c.contacts.find((x) => x.isPrimary) ?? null; const last = events.find((e) => e.at <= f.now && !["added", "updated"].includes(e.kind)) ?? null; const cls = k && r.intelligence ? snap.rules[f.side].classes.find((x) => x.key === k.standing.classKey) : null; const steps = events.filter((e) => e.milestone && e.at <= f.now);
    return {
      id: c.id, side: f.side, code: c.code, name: c.name, type: c.type, logoUrl: c.logoUrl, cover: c.cover ?? defaultCover(c.id), coverSet: !!c.cover, website: c.website, industry: c.industry, category: c.clientCategory, entityType: c.entityType, companySize: c.companySize, clientGroup: c.clientGroup, country: c.country, countryName: c.country ? countryByCode(c.country)?.name ?? c.country : null, state: c.state, city: c.city, address: c.registeredAddress, timeZone: c.timeZone, currency: c.currency, notes: c.notes, archivedAt: c.archivedAt, sources: c.sources,
      status: client ? (c.archivedAt ? "ARCHIVED" : k ? (k.figures.daysSinceRequest ?? 0) >= (rules.CLIENT.no_request?.limit ?? 90) ? "QUIET" : (k.figures.requests ?? 0) ? "ACTIVE" : "NEW" : "NEW") : c.vendorStatus, priority: client ? null : c.vendorPriority, verifiedAt: client ? null : c.verifiedAt, class: cls ? { key: cls.key, label: cls.label, tone: cls.tone, icon: cls.icon, description: cls.description, since: k!.standing.since, byHand: !!k!.standing.overrideKey } : null, score: !client && r.intelligence ? k?.standing.score ?? null : null,
      ...(client ? {} : { services: c.services, countriesCovered: c.countriesCovered.map((x) => ({ code: x, name: countryByCode(x)?.name ?? x })), methodologies: c.methodologies, specializations: c.specializations, audiences: c.audiences, panelSize: c.panelSize, sampleCapabilities: c.sampleCapabilities, preferredChannel: c.preferredChannel, availability: c.availability }),
      owner, contact: main && (r.contacts || !client) ? { id: main.id, name: main.name, designation: main.designation, email: main.email, phone: main.phone } : null, contacts: r.contacts || !client ? c.contacts.length : null, addedAt: c.createdAt, addedBy: mark?.name ?? null, lastActivity: last ? { at: last.at, kind: last.kind, text: last.text } : null, knownDays: Math.floor((+f.now - +(events.at(-1)?.at ?? c.createdAt)) / 86400_000), firstAt: events.at(-1)?.at ?? c.createdAt,
      rights: r, alerts: alerts.map((a) => this.alert(a)), milestones: steps.length > 40 ? [...steps.slice(0, 30), ...steps.slice(-10)] : steps, milestoneCount: steps.length, insight: await this.p.insight(f, required), growth: standing, required: r.papers ? required : null, talk: this.activity.totals(f, events, { from: null, to: null }), hasBank: r.bank ? !!Object.keys(this.bank(c.sensitiveEnc)).length : null, whole: f.whole, reportSections: r.export ? this.report.sections(f) : null, currencyBase: f.base,
    };
  }
  private growthOf(f: Facts360) { return this.p.growth(f); }
  @Get(":side/:id/analytics")
  analytics(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Query() q: Q) { return this.p.analytics(u, side, id, query(q)); }
  @Get(":side/:id/records")
  records(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Query() q: Q) { return this.p.records(u, side, id, query(q)); }
  private mayExport(u: AuthUser, side: string) { const s = this.open(u, side); if (!can(u, s === "CLIENT" ? "client_export" : "vendor_export")) throw new ForbiddenException("You do not have permission to export"); rateLimit(`export360:${u.id}`, 30, 10 * 60_000, "Too many exports. Please wait a few minutes."); return s; }
  @Get(":side/:id/records/export")
  async recordsFile(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Query() raw: Q, @Res() res: Response) {
    this.mayExport(u, side); const q = query(raw), l = await this.p.records(u, side, id, { ...q, page: "1" }, true), c = await this.p.facts.firm(u, this.p.facts.side(side), id); const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: c.tenantId }, select: { name: true } }); await this.audit.log(u, "company.records_exported", { entityType: "company", entityId: id, details: { list: l.title, rows: l.total, format: q.format ?? "xlsx" } });
    return sendTable(res, ["csv", "pdf"].includes(q.format ?? "") ? q.format! : "xlsx", `${c.code} ${l.title}`.replace(/[^\p{L}\p{N} _-]/gu, " "), l.columns, l.items.map((r) => r.cells.map((v) => (v && typeof v === "object" && !(v instanceof Date) ? `${(v as { currency: string }).currency} ${(v as { amount: string }).amount}` : v))), [], { company: t.name, by: u.name });
  }
  @Get(":side/:id/report")
  async file(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Query() raw: Q, @Res() res: Response) { this.mayExport(u, side); const q = query(raw), r = await this.report.send(u, side, id, q, res); await this.audit.log(u, "company.report_exported", { entityType: "company", entityId: id, details: { sections: r.sections, format: q.format === "pdf" ? "pdf" : "xlsx", period: q.period ?? "all" } }); return r.send(); }

  @Get(":side/:id/timeline")
  async timeline(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Query() raw: Q) {
    const q = query(raw), { f } = await this.p.load(u, side, id, { period: q.period, from: q.from, to: q.to }), all = await this.activity.events(u, f); const l = this.activity.filter(all, { group: q.group?.split(",").filter(Boolean), person: q.person, contact: q.contact, ref: q.ref, from: f.span.from, to: f.span.to, milestones: q.milestones === "1" }); const n = Math.max(1, Math.trunc(Number(q.page)) || 1); const names = new Map(all.flatMap((e) => (e.person ? [[e.person.id, e.person.name] as const] : [])));
    return { total: l.length, page: n, pageSize: PAGE, items: l.slice((n - 1) * PAGE, n * PAGE), totals: this.activity.totals(f, all, f.span), people: [...names].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)), contacts: [...new Set(all.flatMap((e) => e.contact ?? []))].sort(), now: f.now };
  }
  @Get(":side/:id/terms")
  async terms(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string) { const { f } = await this.p.load(u, side, id, {}); return this.papers.terms(u, f); }
  @Post(":side/:id/terms")
  addTerms(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) { return this.papers.addTerms(u, side, id, body); }
  @Get(":side/:id/papers")
  async list(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string) {
    const s = this.open(u, side); await this.p.facts.firm(u, s, id); const r = rights360(u, s); if (!r.papers) throw new ForbiddenException("You do not have permission to open agreements and documents"); const rules = await this.alerts.rules(u.tenantId as string);
    return { items: await this.papers.list(u, s, id, rules[s].paper?.limit), kinds: Object.entries(PAPER_KINDS).filter(([k, x]) => k !== "TERMS" && (!x.side || x.side === s)).map(([key, x]) => ({ key, label: x.label, signed: !!x.signed })), required: s === "VENDOR" ? await this.papers.required(u.tenantId as string, id, rules.required) : null, canEdit: r.editPapers };
  }
  @Post(":side/:id/papers")
  addPaper(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) { return this.papers.add(u, side, id, body); }
  @Patch(":side/:id/papers/:paper")
  changePaper(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Param("paper") paper: string, @Body() body: unknown) { return this.papers.change(u, side, id, paper, body); }
  @Post(":side/:id/papers/:paper/version")
  newVersion(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Param("paper") paper: string, @Body() body: unknown) { return this.papers.replace(u, side, id, paper, body); }
  @Post(":side/:id/papers/:paper/archive")
  @HttpCode(200)
  dropPaper(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Param("paper") paper: string) { return this.papers.archive(u, side, id, paper); }

  @Put(":side/:id/cover")
  async cover(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) {
    const s = this.open(u, side), c = await this.p.facts.firm(u, s, id); if (!rights360(u, s).edit) throw new ForbiddenException("You do not have permission to change this company"); const b = parse(z.union([z.object({ preset: z.string().refine((k) => Object.hasOwn(COVERS, k), "Unknown cover").nullable() }), z.object({ dataBase64: z.string().min(1).max(450_000) })]), body);
    const cover = "dataBase64" in b ? await storeLogo(this.prisma, c.tenantId, u.id, b.dataBase64) : b.preset; await this.prisma.company.update({ where: { id }, data: { cover } }); await this.audit.log(u, "company.cover_changed", { entityType: "company", entityId: id, details: { cover: "dataBase64" in b ? "picture" : b.preset } }); return { cover: cover ?? defaultCover(id) };
  }

  /** Prices of this vendor over time. Other vendors are never part of the answer. */
  @Get("vendors/:id/prices")
  async prices(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query() raw: Q) {
    const { f } = await this.p.load(u, "vendors", id, query(raw)); if (!f.rights.money || !can(u, "vendor_rate_history")) throw new ForbiddenException("You do not have permission to see vendor prices"); const asks = this.p.facts.pick(f, "asks", "sent"); const quotes = await this.prisma.vendorQuote.findMany({ where: { inviteId: { in: asks.map((a) => a.id) } }, orderBy: { createdAt: "asc" }, select: { createdAt: true, currency: true, lines: true, version: true, inviteId: true } }); const last = new Map(quotes.map((x) => [x.inviteId, x]));
    const out = this.p.prices(f, [...last.values()].map((x) => ({ at: x.createdAt, currency: x.currency, ref: asks.find((a) => a.id === x.inviteId)!.ref, lines: (Array.isArray(x.lines) ? x.lines : []) as { country: string; cpi?: string }[] })));
    const cut = average(out.chain.flatMap((x) => { const g = growth(x.quoted, x.first); return g === null ? [] : [g]; })); const cards = await this.prisma.rateCard.count({ where: { companyId: id, archivedAt: null } }).catch(() => 0); return { ...out, negotiated: cut === null ? null : Math.round(cut * 10) / 10, rateCards: cards };
  }

  // ---------------------------------------------------------------- Bank details of a vendor
  private bank(enc: string | null): Partial<Record<Bank, string>> { const all = unseal<Record<string, unknown>>(enc, {}); return Object.fromEntries((Object.keys(BANK) as Bank[]).flatMap((k) => (all[k] ? [[k, String(all[k])]] : []))); }
  /** Every look at bank details is written to the audit log before anything is shown. */
  @Post("vendors/:id/bank/reveal")
  @HttpCode(200)
  async reveal(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.p.facts.firm(u, "VENDOR", id); if (!rights360(u, "VENDOR").bank) throw new ForbiddenException("You do not have permission to see bank details"); const b = this.bank(c.sensitiveEnc); await this.audit.log(u, "vendor.bank_viewed", { entityType: "company", entityId: id });
    const seen = await this.prisma.auditLog.findMany({ where: { tenantId: c.tenantId, entityId: id, action: { in: ["vendor.bank_viewed", "vendor.bank_changed"] } }, orderBy: { at: "desc" }, take: 10, select: { action: true, at: true, actorName: true } }); return { fields: (Object.keys(BANK) as Bank[]).map((key) => ({ key, label: BANK[key], value: b[key] ?? null })), canEdit: rights360(u, "VENDOR").editBank && !c.archivedAt, log: seen.map((x) => ({ kind: x.action.endsWith("viewed") ? "viewed" : "changed", at: x.at, by: x.actorName })) };
  }
  @Put("vendors/:id/bank")
  async setBank(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const c = await this.p.facts.firm(u, "VENDOR", id); if (!rights360(u, "VENDOR").editBank) throw new ForbiddenException("You do not have permission to change bank details"); if (c.archivedAt) throw new ConflictException("This company is archived. Restore it first."); const f = z.string().trim().max(200).nullish(); const b = parse(z.object({ bankAccountName: f, bankName: f, bankAccountNumber: f, bankIfscSwift: f, bankBranch: f }), body);
    const changed = await this.prisma.$transaction(async (tx) => { await tx.$queryRaw`SELECT id FROM "Company" WHERE id = ${id} FOR UPDATE`; const now = await tx.company.findUniqueOrThrow({ where: { id }, select: { sensitiveEnc: true } }); const all = unseal<Record<string, unknown>>(now.sensitiveEnc, {}); const keys = (Object.keys(BANK) as Bank[]).filter((k) => b[k] !== undefined && (b[k] || "") !== String(all[k] ?? "")); for (const k of keys) { if (b[k]) all[k] = b[k]; else delete all[k]; } if (keys.length) await tx.company.update({ where: { id }, data: { sensitiveEnc: Object.keys(all).length ? encryptSecret(JSON.stringify(all)) : null } }); return keys; });
    // The log says which fields changed, never what they hold.
    if (changed.length) await this.audit.log(u, "vendor.bank_changed", { entityType: "company", entityId: id, details: { fields: changed.map((k) => BANK[k]) } }); return { ok: true, changed };
  }
}
