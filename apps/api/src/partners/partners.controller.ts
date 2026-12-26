import { activeOwner, changeCredit } from "../performance/credit";
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import type { Prisma } from "@prisma/client";
import {
  clientSeries, countryByCode, DEFAULT_CLIENT_RULES, DEFAULT_VENDOR_RULES, isMoney, metricDef, partnerColumns, partnerGroups, partnerMetrics, partnerPeriods, partnerScore, PARTNER_ICONS, PARTNER_TONES, PDF_COLUMNS, quietDays, rankOf, ruleProblems, SCORE_PARTS, vendorFigures,
  type Figures, type PartnerColumn, type PartnerRules, type PartnerSide, type Reason, type VendorRules,
} from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { rateLimit } from "../common/ratelimit";
import { sendTable, type TableSheet } from "../common/table";
import { bidWhere, rfqWhere } from "../common/scope";
import { NotifyService } from "../notifications/notify.service";
import { inRange, partnerRow, readFilter, seesMoney, seesPartners, selectPartners } from "./partners.filter";
import { PartnersService, sideTypes, type Known, type Snapshot } from "./partners.service";

const why = z.string().trim().min(5, "Write a short reason").max(500); const star = z.number().int().min(1).max(5).nullable().optional();
const condition = z.object({ metric: z.string().max(40), op: z.enum(["min", "max"]), value: z.number().min(-1000).max(1e13), ifKnown: z.boolean().optional() });
const RULES = z.object({
  activityMonths: z.number().int().min(1).max(60), minHistory: z.number().int().min(0).max(1000), upgradeAfterDays: z.number().int().min(0).max(365), downgradeAfterDays: z.number().int().min(0).max(365),
  classes: z.array(z.object({ key: z.string().regex(/^[a-z0-9_-]{2,40}$/), label: z.string().trim().min(2).max(40), short: z.string().trim().min(1).max(20), description: z.string().trim().max(300), tone: z.enum(Object.keys(PARTNER_TONES) as [keyof typeof PARTNER_TONES]), icon: z.enum(PARTNER_ICONS), enabled: z.boolean(), rank: z.number().int().min(0).max(100), history: z.boolean(), match: z.enum(["all", "any"]), when: z.array(condition).max(12) })).min(1).max(24).refine((l) => new Set(l.map((x) => x.key)).size === l.length, "Every class needs its own key"),
});
const weight = z.number().int().min(0).max(100);
const SCORE = z.object({ weights: z.object({ quality: weight, delivery: weight, response: weight, cost: weight, completion: weight, communication: weight }), fastHours: z.number().min(1).max(2000), slowHours: z.number().min(1).max(5000), minRecords: z.number().int().min(1).max(100), minCoverage: z.number().int().min(10).max(100) });
const DAY = 86400_000; const NOTICE_DAYS = 14;
const WORD = { CLIENT: "client", VENDOR: "vendor" } as const;

/** Client Relationship Intelligence and Vendor Performance Intelligence. Both sides work the same way, with their own rights. */
@Controller("partners")
export class PartnersController {
  constructor(private prisma: PrismaService, private audit: AuditService, private partners: PartnersService, private notify: NotifyService) {}
  private tid(u: AuthUser) { if (!u.tenantId || u.isPlatform) throw new ForbiddenException("Console accounts cannot open client business data"); return u.tenantId; }
  private side(s: string): PartnerSide { if (s === "clients") return "CLIENT"; if (s === "vendors") return "VENDOR"; throw new NotFoundException("Not found"); }
  private open(u: AuthUser, side: string) { const s = this.side(side); this.tid(u); if (!seesPartners(u, s)) throw new ForbiddenException(s === "CLIENT" ? "You cannot open Client Relationship Intelligence" : "You cannot open Vendor Performance Intelligence"); return s; }
  private need(ok: boolean, text: string) { if (!ok) throw new ForbiddenException(text); }
  private async find(u: AuthUser, s: PartnerSide, id: string) { const snap = await this.partners.snapshot(this.tid(u)); const k = snap[s].get(id); if (!k) throw new NotFoundException(`This ${WORD[s]} was not found, or it is archived`); return { snap, k }; }

  // ---------------------------------------------------------------- What a person may see
  private figures(f: Figures, s: PartnerSide, money: boolean): Figures { return money ? f : Object.fromEntries(Object.entries(f).filter(([k]) => { const m = metricDef(s, k); return m && !isMoney(m); })); }
  /** Without the right to see money a condition on money is only shown as met or not met. */
  private reasons(l: Reason[], s: PartnerSide, money: boolean) { return l.map((r) => { const m = metricDef(s, r.metric); return m && isMoney(m) && !money ? { metric: r.metric, op: r.op, ok: r.ok, skipped: r.skipped, hidden: true, value: null, actual: null } : r; }); }
  private standing(k: Known, s: PartnerSide, snap: Snapshot, money: boolean) {
    const t = k.standing, r = snap.rules[s]; const wait = t.pendingKey !== null || t.pendingSince ? (rankOf(r, t.pendingKey) > rankOf(r, t.autoKey) ? r.upgradeAfterDays : r.downgradeAfterDays) : 0; const next = k.verdict.next;
    return { classKey: t.classKey, autoKey: t.autoKey, since: t.since, previousKey: t.previousKey, moved: t.moved, fresh: this.fresh(t, snap.now), score: t.score, pending: t.pendingSince ? { key: t.pendingKey, on: new Date(+t.pendingSince + wait * DAY) } : null, byHand: !!t.overrideKey, reasons: this.reasons(k.verdict.reasons, s, money), next: next ? { ...next, missing: this.reasons(next.missing, s, money) } : null };
  }
  private fresh(t: Known["standing"], now: Date) { return (t.moved === "UP" || t.moved === "DOWN") && +now - +t.since < NOTICE_DAYS * DAY; }
  private row(k: Known, s: PartnerSide, snap: Snapshot, money: boolean, owners: Map<string, string>) {
    const p = k.partner; return { id: p.id, code: p.code, name: p.name, type: p.type, logoUrl: p.logoUrl, website: p.website, country: p.country, region: p.region, city: p.city, industry: p.industry, category: p.category, services: p.services, owner: p.ownerId ? { id: p.ownerId, name: owners.get(p.ownerId) ?? "Former user" } : null, status: p.status, verifiedAt: p.verifiedAt, contact: p.contact, lastAt: this.partners.lastAt(k, snap.now), ...this.standing(k, s, snap, money), figures: this.figures(k.figures, s, money) };
  }
  /** Names behind ids: accounts, and the people of the Relationship Owner Directory */
  private async owners(tenantId: string) { const [a, b] = await Promise.all([this.prisma.user.findMany({ where: { tenantId }, select: { id: true, name: true } }), this.prisma.relationshipOwner.findMany({ where: { tenantId }, select: { id: true, name: true } })]); return new Map([...a, ...b].map((x) => [x.id, x.name])); }
  /** The account of a person of the directory, for a message */
  private async account(ownerId: string | null) { return ownerId ? (await this.prisma.relationshipOwner.findUnique({ where: { id: ownerId }, select: { userId: true } }))?.userId ?? null : null; }

  // ---------------------------------------------------------------- Lists
  /** Classes and the class of every company, for the badges next to a name anywhere in the application. */
  @Get("badges")
  async badges(@CurrentUser() u: AuthUser) {
    const tenantId = this.tid(u); const on = (["CLIENT", "VENDOR"] as const).filter((s) => seesPartners(u, s)); if (!on.length) return { CLIENT: null, VENDOR: null }; const snap = await this.partners.snapshot(tenantId);
    const one = (s: PartnerSide) => (on.includes(s) ? { classes: snap.rules[s].classes.map(({ key, label, short, description, tone, icon, rank }) => ({ key, label, short, description, tone, icon, rank })), of: Object.fromEntries([...snap[s]].map(([id, k]) => [id, [k.standing.classKey, this.fresh(k.standing, snap.now) ? k.standing.moved : null, +k.standing.since, k.standing.overrideKey ? 1 : 0]])) } : null);
    return { CLIENT: one("CLIENT"), VENDOR: one("VENDOR") };
  }

  @Get(":side/list")
  async list(@CurrentUser() u: AuthUser, @Param("side") side: string, @Query() q: Record<string, string>) {
    const s = this.open(u, side), money = seesMoney(u, s), f = readFilter(q), snap = await this.partners.snapshot(this.tid(u)); const l = selectPartners(snap, s, f, money), owners = await this.owners(this.tid(u));
    return { total: l.length, page: f.page, pageSize: f.pageSize, currency: snap.base, money, items: l.slice((f.page - 1) * f.pageSize, f.page * f.pageSize).map((k) => this.row(k, s, snap, money, owners)) };
  }

  /** What the filters can offer, with the number of records behind every choice. */
  @Get(":side/choices")
  async choices(@CurrentUser() u: AuthUser, @Param("side") side: string) {
    const s = this.side(side); this.need(seesPartners(u, s) || can(u, s === "CLIENT" ? "client_export" : "vendor_export"), `You cannot open ${WORD[s]}s here`); const snap = await this.partners.snapshot(this.tid(u)), owners = await this.owners(this.tid(u)); const all = [...snap[s].values()], quiet = quietDays(snap.rules[s]);
    const count = (of: (k: Known) => (string | null)[]) => { const m = new Map<string, number>(); for (const k of all) for (const v of new Set(of(k))) if (v) m.set(v, (m.get(v) ?? 0) + 1); return [...m].map(([value, n]) => ({ value, count: n })).sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)); }; const sees = seesPartners(u, s);
    return { total: all.length, currency: snap.base, money: seesMoney(u, s), sees, canSetOwner: s === "CLIENT" && can(u, "client_ownership", "edit"), classes: sees ? snap.rules[s].classes.map((c) => ({ key: c.key, label: c.label, count: all.filter((k) => k.standing.classKey === c.key).length })).filter((c) => c.count || snap.rules[s].classes.find((x) => x.key === c.key)!.enabled) : [], unclassified: sees ? all.filter((k) => !k.standing.classKey).length : 0,
      groups: partnerGroups(s).filter((g) => sees || !["high", "low", "unscored"].includes(g.key)).map((g) => ({ key: g.key, label: g.label, text: g.text, count: all.filter((k) => g.test(partnerRow(k, s, snap), quiet)).length })), owners: s === "CLIENT" ? [...count((k) => [k.partner.ownerId]).map((o) => ({ ...o, name: owners.get(o.value) ?? "Former user" }))] : [], noOwner: s === "CLIENT" ? all.filter((k) => !k.partner.ownerId).length : 0,
      countries: count((k) => [k.partner.country]), regions: count((k) => [k.partner.region]), industries: count((k) => [k.partner.industry]), categories: count((k) => [k.partner.category]), services: count((k) => k.partner.services) };
  }

  // ---------------------------------------------------------------- Dashboards
  @Get(":side/overview")
  async overview(@CurrentUser() u: AuthUser, @Param("side") side: string, @Query() q: Record<string, string>) {
    const s = this.open(u, side), tenantId = this.tid(u), money = seesMoney(u, s), snap = await this.partners.snapshot(tenantId), l = selectPartners(snap, s, { ...readFilter(q), sort: undefined }, money), owners = await this.owners(tenantId), quiet = quietDays(snap.rules[s]);
    const sum = (m: string) => { const v = l.map((k) => k.figures[m]).filter((x): x is number => x !== null && x !== undefined); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) * 100) / 100 : null; }; const pct = (a: number | null, b: number | null) => (b ? Math.round(((a ?? 0) / b) * 100) : null); const top = (m: string, n = 5) => [...l].filter((k) => (k.figures[m] ?? 0) > 0).sort((a, b) => (b.figures[m] ?? 0) - (a.figures[m] ?? 0)).slice(0, n).map((k) => this.row(k, s, snap, money, owners));
    const ids = new Set(l.map((k) => k.partner.id)); const events = (await this.prisma.partnerEvent.findMany({ where: { tenantId, side: s, kind: { in: ["CLASS", "OVERRIDE", "RELEASE"] }, fromKey: { not: null } }, orderBy: { at: "desc" }, take: 200 })).filter((e) => ids.has(e.companyId)).slice(0, 12);
    const base = { currency: snap.base, money, missing: money ? snap.missing : [], total: l.length, activityMonths: snap.rules[s].activityMonths, quietDays: quiet, groups: Object.fromEntries(partnerGroups(s).map((g) => [g.key, l.filter((k) => g.test(partnerRow(k, s, snap), quiet)).length])), unclassified: l.filter((k) => !k.standing.classKey).length,
      classes: snap.rules[s].classes.filter((c) => c.enabled || l.some((k) => k.standing.classKey === c.key)).map((c) => { const m = l.filter((k) => k.standing.classKey === c.key); return { key: c.key, count: m.length, requests: m.reduce((a, k) => a + (k.figures.requests ?? 0), 0), value: money ? m.reduce((a, k) => a + (k.figures[s === "CLIENT" ? "awardedValue" : "businessValue"] ?? 0), 0) : null }; }),
      moves: events.map((e) => ({ id: e.id, companyId: e.companyId, name: snap[s].get(e.companyId)!.partner.name, from: e.fromKey, to: e.toKey, moved: e.moved, at: e.at, by: e.byId ? owners.get(e.byId) ?? null : null, reason: e.reason })) };
    if (s === "CLIENT") {
      const months = clientSeries(l.flatMap((k) => k.cases), "month", snap.now).map((m, i) => { const p = partnerPeriods("month", snap.now)[i]; return { ...m, awarded: money ? m.awarded : null, active: l.filter((k) => k.cases.some((c) => c.receivedAt >= p.from && c.receivedAt < p.to)).length }; });
      return { ...base, totals: { requests: sum("requests"), opportunities: sum("opportunities"), submitted: sum("submitted"), won: sum("won"), lost: sum("lost"), winRate: pct(sum("won"), (sum("won") ?? 0) + (sum("lost") ?? 0)), ...(money ? { potentialValue: sum("potentialValue"), awardedValue: sum("awardedValue"), confirmedRevenue: sum("confirmedRevenue"), collectedValue: sum("collectedValue"), pendingValue: sum("pendingValue") } : {}) }, months, topBusiness: money ? top("awardedValue") : [], topAwards: top("won"), topRequests: top("requests"), growing: top("growth") };
    }
    const scored = l.filter((k) => k.standing.score !== null), records = l.flatMap((k) => k.records?.requests ?? []); const months = partnerPeriods("month", snap.now).map((p) => { const end = p.to > snap.now ? snap.now : new Date(+p.to - 1); const sc = l.filter((k) => k.records?.requests.length || k.records?.orders.length).map((k) => this.scoreAt(k, snap, end)).filter((x): x is number => x !== null); const inn = (d: Date | null) => !!d && d >= p.from && d < p.to; return { key: p.key, requests: records.filter((r) => inn(r.sentAt)).length, quotes: records.filter((r) => inn(r.quotedAt[0] ?? null)).length, orders: l.reduce((a, k) => a + (k.records?.orders.filter((o) => inn(o.at)).length ?? 0), 0), score: sc.length ? Math.round(sc.reduce((a, b) => a + b, 0) / sc.length) : null }; });
    const due = records.filter((r) => r.answeredAt || r.dueAt < snap.now || r.closed); const parts = Object.keys(SCORE_PARTS).map((key) => { const v = l.map((k) => k.figures[key]).filter((x): x is number => x !== null && x !== undefined); return { key, value: v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null, vendors: v.length }; });
    return { ...base, totals: { requests: sum("requests"), quotes: sum("quotes"), orders: sum("orders"), completed: sum("completed"), averageScore: scored.length ? Math.round(scored.reduce((a, k) => a + k.standing.score!, 0) / scored.length) : null, scored: scored.length, responseRate: pct(due.filter((r) => r.answeredAt).length, due.length), completionRate: pct(sum("completed"), (sum("completed") ?? 0) + (sum("cancelled") ?? 0)), ...(money ? { businessValue: sum("businessValue") } : {}) }, months, parts, topScore: top("score"), topBusiness: money ? top("businessValue") : [], topOrders: top("orders"), waiting: can(u, "vendor_ratings", "full") ? await this.prisma.vendorEvaluation.count({ where: { tenantId, status: "PENDING", vendor: { archivedAt: null } } }) : null };
  }
  private scoreAt(k: Known, snap: Snapshot, at: Date) { if (!k.records) return null; return partnerScore(vendorFigures({ ...k.records, markedInactive: false }, snap.rules.VENDOR, at), snap.rules.VENDOR.score).score; }

  // ---------------------------------------------------------------- Comparison
  @Get(":side/compare")
  async compare(@CurrentUser() u: AuthUser, @Param("side") side: string, @Query("ids") raw = "") {
    const s = this.open(u, side), ids = [...new Set(raw.split(",").filter(Boolean))]; if (ids.length < 2 || ids.length > 4) throw new BadRequestException(`Choose two to four ${WORD[s]}s`); const money = seesMoney(u, s), snap = await this.partners.snapshot(this.tid(u)), owners = await this.owners(this.tid(u));
    return { currency: snap.base, money, items: ids.map((id) => { const k = snap[s].get(id); if (!k) throw new NotFoundException(`One of the ${WORD[s]}s was not found`); return { ...this.row(k, s, snap, money, owners), series: this.series(k, s, snap, money, "month"), parts: k.verdict.score?.parts ?? null }; }) };
  }
  private series(k: Known, s: PartnerSide, snap: Snapshot, money: boolean, grain: "month" | "quarter" | "year") {
    if (s === "CLIENT") return clientSeries(k.cases, grain, snap.now).map((x) => ({ ...x, awarded: money ? x.awarded : null }));
    return partnerPeriods(grain, snap.now).map((p) => { const inn = (d: Date | null | undefined) => !!d && d >= p.from && d < p.to; const r = k.records?.requests ?? [], o = k.records?.orders ?? []; return { key: p.key, requests: r.filter((x) => inn(x.sentAt)).length, quotes: r.filter((x) => inn(x.quotedAt[0])).length, orders: o.filter((x) => inn(x.at)).length, completed: o.filter((x) => inn(x.doneAt)).length, value: money ? Math.round(o.filter((x) => inn(x.at) && !x.cancelledAt).reduce((a, x) => a + (x.value ?? 0), 0)) : null, score: this.scoreAt(k, snap, p.to > snap.now ? snap.now : new Date(+p.to - 1)) }; });
  }

  // ---------------------------------------------------------------- Rules
  @Get(":side/rules")
  async rules(@CurrentUser() u: AuthUser, @Param("side") side: string) {
    const s = this.side(side); this.tid(u); this.need(seesPartners(u, s) && can(u, "partner_rules"), "You cannot open the classification rules"); const snap = await this.partners.snapshot(this.tid(u)); const counts: Record<string, number> = {}; for (const k of snap[s].values()) counts[k.standing.classKey ?? "none"] = (counts[k.standing.classKey ?? "none"] ?? 0) + 1;
    const last = await this.prisma.auditLog.findFirst({ where: { tenantId: u.tenantId, action: `${WORD[s]}.rules_changed` }, orderBy: { at: "desc" }, select: { at: true, actorName: true } });
    return { rules: snap.rules[s], defaults: s === "CLIENT" ? DEFAULT_CLIENT_RULES : DEFAULT_VENDOR_RULES, currency: snap.base, counts, total: snap[s].size, canEdit: can(u, "partner_rules", "edit"), last: last ? { at: last.at, by: last.actorName } : null, usedByHand: [...new Set([...snap[s].values()].map((k) => k.standing.overrideKey).filter(Boolean))] };
  }
  private checked(s: PartnerSide, body: unknown): PartnerRules | VendorRules { const r = parse(s === "VENDOR" ? RULES.extend({ score: SCORE }) : RULES, body) as VendorRules; const bad = ruleProblems(s, r); if (bad.length) throw new BadRequestException({ message: bad[0], problems: bad }); return r; }
  @Post(":side/rules/preview")
  @HttpCode(200)
  preview(@CurrentUser() u: AuthUser, @Param("side") side: string, @Body() body: unknown) { const s = this.side(side); this.need(seesPartners(u, s) && can(u, "partner_rules", "edit"), "You cannot change the classification rules"); return this.partners.preview(this.tid(u), s, this.checked(s, body)); }
  @Put(":side/rules")
  async setRules(@CurrentUser() u: AuthUser, @Param("side") side: string, @Body() body: unknown) {
    const s = this.side(side), tenantId = this.tid(u); this.need(seesPartners(u, s) && can(u, "partner_rules", "edit"), "You cannot change the classification rules"); const r = this.checked(s, body); const before = (await this.partners.rules(tenantId))[s];
    const hand = await this.prisma.partnerStanding.findMany({ where: { tenantId, side: s, overrideKey: { not: null } }, select: { overrideKey: true } }); const lost = hand.find((h) => !r.classes.some((c) => c.key === h.overrideKey)); if (lost) throw new ConflictException(`"${before.classes.find((c) => c.key === lost.overrideKey)?.label ?? lost.overrideKey}" was set by hand for some ${WORD[s]}s. Return them to automatic first.`);
    await this.prisma.$transaction(async (tx) => { await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`; const t = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { settings: true } }); const set = t.settings as { partnerRules?: object }; await tx.tenant.update({ where: { id: tenantId }, data: { settings: { ...set, partnerRules: { ...set.partnerRules, [s]: r } } as object } }); });
    await this.audit.log(u, `${WORD[s]}.rules_changed`, { entityType: "partner_rules", entityId: s, before, after: r }); await this.partners.snapshot(tenantId, { atOnce: true }); return this.rules(u, side);
  }

  // ---------------------------------------------------------------- Evaluations of vendors
  @Get("evaluations")
  async evaluations(@CurrentUser() u: AuthUser, @Query("status") status = "PENDING", @Query("vendorId") vendorId?: string) {
    const tenantId = this.tid(u); this.need(seesPartners(u, "VENDOR"), "You cannot open vendor evaluations"); const st = parse(z.enum(["PENDING", "APPROVED", "REJECTED", "ALL"]), status); const all = can(u, "vendor_ratings", "full");
    // Undecided evaluations are only shown to the people who decide and to the author.
    const rows = await this.prisma.vendorEvaluation.findMany({ where: { tenantId, vendor: { archivedAt: null }, ...(vendorId ? { vendorId } : {}), ...(st === "ALL" ? {} : { status: st }), ...(all ? {} : { OR: [{ status: "APPROVED" }, { createdById: u.id }] }) }, orderBy: { createdAt: "desc" }, take: 300, include: { vendor: { select: { id: true, name: true, code: true, logoUrl: true } } } });
    const names = await this.owners(tenantId), orders = new Map((await this.prisma.purchaseOrder.findMany({ where: { tenantId, id: { in: rows.flatMap((r) => (r.orderId ? [r.orderId] : [])) } }, select: { id: true, ref: true } })).map((o) => [o.id, o.ref]));
    return { canDecide: all, canWrite: can(u, "vendor_ratings", "edit"), waiting: all ? await this.prisma.vendorEvaluation.count({ where: { tenantId, status: "PENDING", vendor: { archivedAt: null } } }) : null, items: rows.map(({ createdById, decidedById, ...r }) => ({ ...r, order: r.orderId ? orders.get(r.orderId) ?? null : null, by: names.get(createdById) ?? null, mine: createdById === u.id, decidedBy: decidedById ? names.get(decidedById) ?? null : null })) };
  }
  @Post("evaluations/:id/decide")
  @HttpCode(200)
  async decide(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const tenantId = this.tid(u); this.need(seesPartners(u, "VENDOR") && can(u, "vendor_ratings", "full"), "You cannot approve vendor ratings"); const b = parse(z.object({ approve: z.boolean(), note: z.string().trim().max(500).optional() }), body); if (!b.approve && (b.note ?? "").length < 5) throw new BadRequestException("Write a short reason for the refusal");
    const e = await this.prisma.vendorEvaluation.findFirst({ where: { id, tenantId }, include: { vendor: { select: { name: true } } } }); if (!e) throw new NotFoundException("Evaluation not found");
    const n = await this.prisma.vendorEvaluation.updateMany({ where: { id, status: "PENDING" }, data: { status: b.approve ? "APPROVED" : "REJECTED", decidedById: u.id, decidedAt: new Date(), decisionNote: b.note || null } }); if (!n.count) throw new ConflictException("Somebody already decided about this evaluation");
    await this.audit.log(u, b.approve ? "vendor.evaluation_approved" : "vendor.evaluation_rejected", { entityType: "company", entityId: e.vendorId, details: { evaluation: id, quality: e.quality, communication: e.communication, compliance: e.compliance, feedback: e.feedback, note: b.note ?? null } }); await this.partners.snapshot(tenantId);
    if (e.createdById !== u.id) await this.notify.send([e.createdById], { category: "partner_class", type: b.approve ? "evaluation.approved" : "evaluation.rejected", params: { name: e.vendor.name }, link: `/vendors/${e.vendorId}`, tenantId, email: false }); return { ok: true };
  }

  // ---------------------------------------------------------------- One company
  @Get(":side/:id")
  async one(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Query("grain") g = "month") {
    const s = this.open(u, side), tenantId = this.tid(u), money = seesMoney(u, s), grain = parse(z.enum(["month", "quarter", "year"]), g); const { snap, k } = await this.find(u, s, id); const owners = await this.owners(tenantId), t = k.standing;
    const events = await this.prisma.partnerEvent.findMany({ where: { tenantId, companyId: id, side: s }, orderBy: { at: "desc" }, take: 100 }); const name = (x: string | null) => (x ? owners.get(x) ?? "Former user" : null);
    return {
      ...this.row(k, s, snap, money, owners), currency: snap.base, money, missing: money ? snap.missing : [], activityMonths: snap.rules[s].activityMonths, firstAt: this.partners.firstAt(k, s), verifiedBy: name(k.partner.verifiedById), paymentTerms: can(u, s === "CLIENT" ? "client_terms" : "vendor_terms") ? k.partner.paymentTerms : null, series: this.series(k, s, snap, money, grain), grain,
      override: t.overrideKey ? { key: t.overrideKey, reason: t.overrideReason, by: name(t.overrideById), at: t.overrideAt } : null, scoreDetail: s === "VENDOR" ? { ...k.verdict.score, adjust: t.adjust, adjustReason: t.adjustReason, adjustBy: name(t.adjustById), adjustAt: t.adjustAt, minRecords: snap.rules.VENDOR.score.minRecords, minCoverage: snap.rules.VENDOR.score.minCoverage } : null,
      history: events.map((e) => ({ id: e.id, kind: e.kind, from: e.fromKey, to: e.toKey, moved: e.moved, score: e.score, by: name(e.byId), reason: e.reason, at: e.at, details: e.kind === "OWNER" || e.kind === "ADJUST" || e.kind === "VERIFY" ? e.details : { rules: (e.details as { rules?: boolean }).rules } })), timeline: await this.timeline(u, s, id, money),
      rights: { class: can(u, "partner_classes", "edit"), owner: s === "CLIENT" && can(u, "client_ownership", "edit"), adjust: s === "VENDOR" && can(u, "vendor_ratings", "full"), evaluate: s === "VENDOR" && can(u, "vendor_ratings", "edit"), verify: s === "VENDOR" && can(u, "vendors", "edit") },
    };
  }
  /** What happened, with the documents this person may open. Everything else only counts in the totals. */
  private async timeline(u: AuthUser, s: PartnerSide, id: string, money: boolean) {
    const tenantId = this.tid(u); type E = { at: Date; kind: string; ref: string; title: string; href: string | null; amount: string | null; currency: string | null }; const out: E[] = []; const m = (v: Prisma.Decimal | null) => (money && v !== null ? v.toString() : null);
    if (s === "CLIENT") {
      const [rfqs, bids] = await Promise.all([can(u, "rfqs") ? this.prisma.rfq.findMany({ where: { AND: [await rfqWhere(this.prisma, u), { clientId: id, archivedAt: null }] }, select: { id: true, ref: true, title: true, receivedAt: true }, orderBy: { receivedAt: "desc" }, take: 200 }) : [], can(u, "bids") ? this.prisma.bid.findMany({ where: { AND: [await bidWhere(this.prisma, u), { clientId: id, archivedAt: null }] }, select: { id: true, ref: true, title: true, rfqId: true, status: true, submittedAt: true, decidedAt: true, currency: true, quotedValue: true, awardedValue: true }, orderBy: { createdAt: "desc" }, take: 200 }) : []]);
      for (const r of rfqs) out.push({ at: r.receivedAt, kind: "request", ref: r.ref, title: r.title, href: `/rfqs/${r.id}`, amount: null, currency: null }); const by = new Map(bids.map((b) => [b.id, b]));
      for (const b of bids) { const x = { ref: b.ref, title: b.title, href: b.rfqId ? `/rfqs/${b.rfqId}` : `/bids/${b.id}` }; if (b.submittedAt) out.push({ at: b.submittedAt, kind: "quotation", ...x, amount: m(b.quotedValue), currency: b.currency }); if (b.decidedAt) out.push({ at: b.decidedAt, kind: ["won", "partially_won", "converted_to_project"].includes(b.status) ? "won" : b.status === "lost" ? "lost" : "closed", ...x, amount: ["won", "partially_won", "converted_to_project"].includes(b.status) ? m(b.awardedValue ?? b.quotedValue) : null, currency: b.currency }); }
      for (const p of await this.prisma.projectTracking.findMany({ where: { tenantId, bidId: { in: [...by.keys()] }, OR: [{ externalId: { not: null } }, { pushStatus: "PUSHED" }] } })) { const b = by.get(p.bidId as string)!; const x = { ref: p.externalRef ?? b.ref, title: p.name, href: b.rfqId ? `/rfqs/${b.rfqId}` : `/bids/${b.id}`, currency: p.currency ?? b.currency }; out.push({ at: p.externalCreatedAt ?? p.pushedAt ?? p.createdAt, kind: "project", ...x, amount: m(p.totalValue) }); if (Number(p.paidAmount ?? 0) > 0) out.push({ at: p.lastUpdateAt ?? p.updatedAt, kind: "payment", ...x, amount: m(p.paidAmount) }); }
    } else if (can(u, "procurement")) {
      const bids = u.level === "super" ? null : (await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u), select: { id: true } })).map((b) => b.id);
      const [inv, orders] = await Promise.all([this.prisma.vendorInvite.findMany({ where: { tenantId, vendorId: id, vendorRfq: { status: { not: "DRAFT" }, ...(bids ? { bidId: { in: bids } } : {}) } }, select: { sentAt: true, respondedAt: true, status: true, vendorRfq: { select: { ref: true, title: true, bidId: true } } }, orderBy: { sentAt: "desc" }, take: 200 }), this.prisma.purchaseOrder.findMany({ where: { tenantId, vendorId: id, ...(bids ? { bidId: { in: bids } } : {}) }, orderBy: { issuedAt: "desc" }, take: 200 })]);
      for (const i of inv) { const x = { ref: i.vendorRfq.ref, title: i.vendorRfq.title, href: `/bids/${i.vendorRfq.bidId}`, amount: null, currency: null }; out.push({ at: i.sentAt, kind: "request", ...x }); if (i.respondedAt) out.push({ at: i.respondedAt, kind: i.status === "DECLINED" ? "declined" : "quotation", ...x }); }
      const own = (await this.partners.snapshot(tenantId)).VENDOR.get(id)?.records?.orders ?? [];
      for (const o of orders) { const x = { ref: o.ref, title: o.ref, href: o.bidId ? `/bids/${o.bidId}` : null, amount: m(o.total), currency: o.currency }; out.push({ at: o.issuedAt, kind: "order", ...x }); const d = own.find((y) => +y.at === +o.issuedAt); if (d?.doneAt) out.push({ at: d.doneAt, kind: d.dueAt && +d.doneAt >= +d.dueAt + DAY ? "delivered_late" : "delivered", ...x }); else if (d?.cancelledAt) out.push({ at: d.cancelledAt, kind: "cancelled", ...x }); }
    }
    return out.sort((a, b) => +b.at - +a.at).slice(0, 200);
  }

  // ---------------------------------------------------------------- Changes by a person
  @Put(":side/:id/class")
  async setClass(@CurrentUser() u: AuthUser, @Param("side") side: string, @Param("id") id: string, @Body() body: unknown) {
    const s = this.open(u, side), tenantId = this.tid(u); this.need(can(u, "partner_classes", "edit"), "You cannot change classifications"); const b = parse(z.object({ key: z.string().max(40).nullable(), reason: why }), body); const { snap, k } = await this.find(u, s, id);
    if (b.key && !snap.rules[s].classes.some((c) => c.key === b.key && c.enabled)) throw new BadRequestException("This class does not exist or is switched off"); const from = k.standing.classKey; if (b.key ? k.standing.overrideKey === b.key : !k.standing.overrideKey) throw new BadRequestException(b.key ? "This class is already set" : "This class is already automatic");
    const to = b.key ?? k.standing.autoKey, now = new Date(); const label = (x: string | null) => snap.rules[s].classes.find((c) => c.key === x)?.label ?? "Insufficient data"; const a = rankOf(snap.rules[s], from), z2 = rankOf(snap.rules[s], to);
    await this.prisma.$transaction([
      this.prisma.partnerStanding.update({ where: { companyId_side: { companyId: id, side: s } }, data: { overrideKey: b.key, overrideReason: b.key ? b.reason : null, overrideById: b.key ? u.id : null, overrideAt: b.key ? now : null, classKey: to, ...(to !== from ? { since: now, previousKey: from, moved: a < 0 || z2 < 0 || a === z2 ? "SAME" : z2 > a ? "UP" : "DOWN" } : {}) } }),
      this.prisma.partnerEvent.create({ data: { tenantId, companyId: id, side: s, kind: b.key ? "OVERRIDE" : "RELEASE", fromKey: from, toKey: to, moved: a < 0 || z2 < 0 || a === z2 ? null : z2 > a ? "UP" : "DOWN", score: k.standing.score, byId: u.id, reason: b.reason, at: now } }),
    ]);
    await this.audit.log(u, `${WORD[s]}.${b.key ? "class_set" : "class_released"}`, { entityType: "company", entityId: id, details: { from: label(from), to: label(to), reason: b.reason } }); this.partners.forget(tenantId);
    const heard = s === "CLIENT" && to !== from ? await this.account(k.partner.ownerId) : null;
    if (heard && heard !== u.id) await this.notify.send([heard], { category: "partner_class", type: z2 >= a ? "partner.up" : "partner.down", params: { name: k.partner.name, from: label(from), to: label(to) }, link: `/clients/${id}`, tenantId, email: false }); return this.one(u, side, id);
  }
  @Put("vendors/:id/adjust")
  async adjust(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.open(u, "vendors"); const tenantId = this.tid(u); this.need(can(u, "vendor_ratings", "full"), "You cannot adjust vendor scores"); const b = parse(z.object({ points: z.number().int().min(-20, "At most 20 points down").max(20, "At most 20 points up"), reason: why }), body); const { k } = await this.find(u, "VENDOR", id);
    if (b.points && (k.verdict.score?.base ?? null) === null) throw new BadRequestException("There is not enough recorded data for a score yet, so there is nothing to adjust"); if (b.points === k.standing.adjust) throw new BadRequestException("Nothing changed"); const now = new Date();
    await this.prisma.$transaction([this.prisma.partnerStanding.update({ where: { companyId_side: { companyId: id, side: "VENDOR" } }, data: { adjust: b.points, adjustReason: b.points ? b.reason : null, adjustById: u.id, adjustAt: now } }), this.prisma.partnerEvent.create({ data: { tenantId, companyId: id, side: "VENDOR", kind: "ADJUST", details: { from: k.standing.adjust, to: b.points }, byId: u.id, reason: b.reason, at: now } })]);
    await this.audit.log(u, "vendor.score_adjusted", { entityType: "company", entityId: id, details: { from: k.standing.adjust, to: b.points, reason: b.reason } }); this.partners.forget(tenantId); return this.one(u, "vendors", id);
  }
  @Put("vendors/:id/verify")
  async verify(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.open(u, "vendors"); const tenantId = this.tid(u); this.need(can(u, "vendors", "edit"), "You cannot approve vendors"); const b = parse(z.object({ verified: z.boolean() }), body); const { k } = await this.find(u, "VENDOR", id); if (!!k.partner.verifiedAt === b.verified) return this.one(u, "vendors", id);
    await this.prisma.company.update({ where: { id }, data: { verifiedAt: b.verified ? new Date() : null, verifiedById: b.verified ? u.id : null } }); await this.prisma.partnerEvent.create({ data: { tenantId, companyId: id, side: "VENDOR", kind: "VERIFY", details: { verified: b.verified }, byId: u.id } });
    await this.audit.log(u, b.verified ? "vendor.verified" : "vendor.verification_removed", { entityType: "company", entityId: id }); return this.one(u, "vendors", id);
  }
  @Post("vendors/:id/evaluations")
  async evaluate(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.open(u, "vendors"); const tenantId = this.tid(u); this.need(can(u, "vendor_ratings", "edit"), "You cannot evaluate vendors"); const { k } = await this.find(u, "VENDOR", id);
    const b = parse(z.object({ orderId: z.string().uuid().nullable().optional(), quality: star, communication: star, compliance: star, feedback: star, comment: z.string().trim().max(2000).optional().nullable() }).refine((v) => [v.quality, v.communication, v.compliance, v.feedback].some((x) => x), "Rate at least one point"), body);
    if (b.orderId && !(await this.prisma.purchaseOrder.findFirst({ where: { id: b.orderId, tenantId, vendorId: id }, select: { id: true } }))) throw new BadRequestException("This order does not belong to the vendor"); if (b.orderId && (await this.prisma.vendorEvaluation.findFirst({ where: { tenantId, orderId: b.orderId, createdById: u.id, status: { not: "REJECTED" } }, select: { id: true } }))) throw new ConflictException("You already evaluated this order");
    // A person who may approve ratings does not need a second approval for their own; who decided stays visible.
    const own = can(u, "vendor_ratings", "full"); const e = await this.prisma.vendorEvaluation.create({ data: { ...b, comment: b.comment || null, tenantId, vendorId: id, createdById: u.id, ...(own ? { status: "APPROVED", decidedById: u.id, decidedAt: new Date() } : {}) } });
    await this.audit.log(u, "vendor.evaluated", { entityType: "company", entityId: id, details: { evaluation: e.id, status: e.status, quality: e.quality, communication: e.communication, compliance: e.compliance, feedback: e.feedback } });
    if (own) await this.partners.snapshot(tenantId); else await this.notify.send((await this.notify.superAdmins(tenantId)).filter((x) => x !== u.id), { category: "partner_class", type: "evaluation.waiting", params: { name: k.partner.name, from: u.name }, link: "/vendors/evaluations", tenantId, email: false }); return { id: e.id, status: e.status };
  }
  /** Orders of a vendor that can be evaluated. */
  @Get("vendors/:id/orders")
  async orders(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    this.open(u, "vendors"); const tenantId = this.tid(u); this.need(can(u, "vendor_ratings", "edit"), "You cannot evaluate vendors"); const bids = u.level === "super" ? null : (await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u), select: { id: true } })).map((b) => b.id);
    const l = await this.prisma.purchaseOrder.findMany({ where: { tenantId, vendorId: id, status: { notIn: ["CANCELLED", "DECLINED"] }, ...(bids ? { bidId: { in: bids } } : {}) }, orderBy: { issuedAt: "desc" }, take: 100, select: { id: true, ref: true, status: true, issuedAt: true, bidId: true } }); const t = new Map((await this.prisma.bid.findMany({ where: { id: { in: l.flatMap((o) => (o.bidId ? [o.bidId] : [])) } }, select: { id: true, title: true } })).map((x) => [x.id, x.title])); return l.map(({ bidId, ...o }) => ({ ...o, title: bidId ? t.get(bidId) ?? null : null }));
  }
  @Put("clients/:id/owner")
  async owner(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { await this.setOwner(u, [id], body); return seesPartners(u, "CLIENT") ? this.one(u, "clients", id) : { ok: true }; }
  @Post("clients/owner")
  @HttpCode(200)
  async ownerOfMany(@CurrentUser() u: AuthUser, @Body() body: unknown) { const { ids } = parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(2000) }), body); return this.setOwner(u, ids, body); }
  /** The same owner as in the Revenue & Performance Hub. New bids of the client follow; bids that exist keep theirs. */
  private async setOwner(u: AuthUser, ids: string[], body: unknown) {
    const tenantId = this.tid(u); this.need(can(u, "clients") && can(u, "client_ownership", "edit"), "You cannot change the Relationship Owner"); const b = parse(z.object({ ownerId: z.string().uuid("Choose a person from the Relationship Owner Directory"), reason: z.string().trim().max(500).optional() }), body);
    const list = await this.prisma.company.findMany({ where: { tenantId, id: { in: ids }, type: sideTypes("CLIENT"), archivedAt: null }, select: { id: true, name: true, relationshipOwnerId: true } }); if (list.length !== new Set(ids).size) throw new NotFoundException("One of the clients was not found");
    const change = list.filter((c) => c.relationshipOwnerId !== b.ownerId); if (change.some((c) => c.relationshipOwnerId) && !b.reason) throw new BadRequestException({ message: "Give a reason for changing the owner", fields: [{ path: "reason", message: "Required" }] });
    const names = await this.owners(tenantId), by = { id: u.id, name: u.name };
    await this.prisma.$transaction(async (tx) => { await activeOwner(tx, tenantId, b.ownerId); for (const c of change) await changeCredit(tx, { tenantId, type: "CLIENT", id: c.id, shares: [{ ownerId: b.ownerId, share: 100 }], way: "HANDOVER", reason: b.reason || null, by }); }, { timeout: 60_000 });
    const to = names.get(b.ownerId) ?? null, name = (x: string | null) => (x ? names.get(x) ?? null : null);
    for (const c of change) await this.audit.log(u, "client.owner_changed", { entityType: "company", entityId: c.id, details: { from: name(c.relationshipOwnerId), to, reason: b.reason ?? null } });
    const account = await this.account(b.ownerId); if (account && account !== u.id && change.length) await this.notify.send([account], { category: "partner_class", type: "partner.owner", params: { name: change.length === 1 ? change[0].name : `${change.length} clients`, from: u.name }, link: change.length === 1 ? `/clients/${change[0].id}` : `/clients?owner=${b.ownerId}`, tenantId, email: false }); return { changed: change.length };
  }

  // ---------------------------------------------------------------- Export
  private exporter(u: AuthUser, s: PartnerSide) { this.tid(u); this.need(can(u, s === "CLIENT" ? "clients" : "vendors") && can(u, s === "CLIENT" ? "client_export" : "vendor_export"), `You cannot export ${WORD[s]}s`); }
  private columns(u: AuthUser, s: PartnerSide): PartnerColumn[] { const sees = seesPartners(u, s), money = seesMoney(u, s); return partnerColumns(s).filter((c) => (money || !c.money) && (sees || (!c.unit && !["class", "short", "since"].includes(c.k)))); }
  @Get(":side/export/columns")
  exportColumns(@CurrentUser() u: AuthUser, @Param("side") side: string) { const s = this.side(side); this.exporter(u, s); return { columns: this.columns(u, s), pdfColumns: PDF_COLUMNS, history: s === "CLIENT" ? can(u, "bids") || can(u, "rfqs") : can(u, "procurement"), metrics: partnerMetrics(s).length }; }
  @Get(":side/export/file")
  async file(@CurrentUser() u: AuthUser, @Param("side") side: string, @Query() q: Record<string, string>, @Res() res: Response) {
    const s = this.side(side), tenantId = this.tid(u); this.exporter(u, s); rateLimit(`partner-export:${u.id}`, 30, 10 * 60_000, "Too many exports. Please wait a few minutes."); const { format = "xlsx", columns = "", history = "", ...rest } = q; parse(z.enum(["xlsx", "csv", "pdf"]), format); const money = seesMoney(u, s), sees = seesPartners(u, s), f = readFilter(rest);
    if (!sees && (f.class || f.minScore !== undefined || f.maxScore !== undefined || ["high", "low", "unscored"].includes(f.group ?? ""))) throw new ForbiddenException("You cannot filter by classification or score"); const may = this.columns(u, s), want = columns.split(",").filter(Boolean); const cols = want.length ? want.map((k) => may.find((c) => c.k === k)).filter((c): c is PartnerColumn => !!c) : may.filter((c) => c.on);
    if (!cols.length) throw new BadRequestException("Choose at least one column"); if (format === "pdf" && cols.length > PDF_COLUMNS) throw new BadRequestException(`A PDF has room for ${PDF_COLUMNS} columns. Choose fewer, or use Excel.`); const snap = await this.partners.snapshot(tenantId), l = selectPartners(snap, s, { ...f, sort: f.sort ?? "name" }, money), owners = await this.owners(tenantId), r = snap.rules[s]; const d = (x: Date | null) => (x ? x.toISOString().slice(0, 10) : ""); const ctry = (c: string | null) => (c ? countryByCode(c)?.name ?? c : "");
    const from = f.from ? new Date(`${f.from}T00:00:00Z`) : null, to = f.to ? new Date(+new Date(`${f.to}T00:00:00Z`) + DAY) : null, ranged = !!(from || to);
    const cell = (k: Known, c: PartnerColumn): unknown => { const p = k.partner, x = r.classes.find((y) => y.key === k.standing.classKey); if (c.unit) return c.k === "score" ? k.standing.score ?? "Insufficient data" : k.figures[c.k] ?? ""; const v: Record<string, unknown> = { code: p.code, name: p.name, class: x?.label ?? "Insufficient data", short: x?.short ?? "", since: d(k.standing.since), owner: p.ownerId ? owners.get(p.ownerId) ?? "Former user" : "", category: p.category, industry: p.industry, country: ctry(p.country), region: p.region, city: p.city, website: p.website, contact: p.contact?.name, email: p.contact?.email, phone: p.contact?.phone, currency: p.currency, paymentTerms: p.paymentTerms, added: d(p.createdAt), firstAt: d(this.partners.firstAt(k, s)), lastAt: d(this.partners.lastAt(k, snap.now)), status: p.status === "ACTIVE" ? "Active" : "Inactive", verified: p.verifiedAt ? "Approved" : "Pending verification", services: p.services.join(", "), countriesCovered: p.countriesCovered.map(ctry).join(", ") }; return v[c.k] ?? ""; };
    const more = ranged && sees ? [s === "CLIENT" ? "Requests in the chosen dates" : "Requests in the chosen dates", s === "CLIENT" ? "Awarded in the chosen dates" : "Orders in the chosen dates", ...(money ? [`Value in the chosen dates (${snap.base})`] : [])] : []; const rows = l.map((k) => { const g = ranged ? inRange(k, s, from, to) : null; return [...cols.map((c) => cell(k, c)), ...(more.length && g ? [g.requests, g.won, ...(money ? [Math.round(g.value * 100) / 100] : [])] : [])]; });
    const head = [...cols.map((c) => (c.unit === "money" ? `${c.label} (${snap.base})` : c.unit === "percent" ? `${c.label} (%)` : c.label)), ...more]; const sheets: TableSheet[] = []; if (history === "1" && format !== "csv") sheets.push(await this.historySheet(u, s, l.map((k) => k.partner.id), new Map(l.map((k) => [k.partner.id, k.partner.name])), from, to));
    const group = f.group ? partnerGroups(s).find((g) => g.key === f.group)!.label : s === "CLIENT" ? "All clients" : "All vendors"; await this.audit.log(u, `${WORD[s]}s.exported`, { entityType: "company", details: { format, group, rows: rows.length, columns: cols.map((c) => c.k), filters: rest, history: !!sheets.length } });
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true } }); const facts: [string, string][] = [["Records", String(rows.length)], ["List", group], ...(ranged ? [["Dates", `${f.from ?? "start"} to ${f.to ?? "today"}`] as [string, string]] : []), ...(money && snap.missing.length ? [["No exchange rate", snap.missing.join(", ")] as [string, string]] : [])];
    return sendTable(res, format, `${s === "CLIENT" ? "Clients" : "Vendors"} ${new Date().toISOString().slice(0, 10)}`, head, rows, sheets, { company: t.name, by: u.name, facts });
  }
  private async historySheet(u: AuthUser, s: PartnerSide, ids: string[], names: Map<string, string>, from: Date | null, to: Date | null): Promise<TableSheet> {
    const tenantId = this.tid(u), money = seesMoney(u, s); const range = from || to ? { ...(from ? { gte: from } : {}), ...(to ? { lt: to } : {}) } : undefined; const d = (x: Date | null | undefined) => (x ? x.toISOString().slice(0, 10) : "");
    if (s === "CLIENT") {
      this.need(can(u, "bids") || can(u, "rfqs"), "You cannot export the bidding history"); const rows = await this.prisma.rfq.findMany({ where: { AND: [await rfqWhere(this.prisma, u), { clientId: { in: ids }, archivedAt: null, ...(range ? { receivedAt: range } : {}) }] }, orderBy: [{ receivedAt: "desc" }], take: 20_000, select: { clientId: true, ref: true, title: true, stage: true, receivedAt: true, submittedAt: true, bids: { where: { archivedAt: null }, orderBy: { updatedAt: "desc" }, select: { ref: true, currency: true, quotedValue: true, awardedValue: true, decidedAt: true, submittedAt: true } } } });
      return { name: "Bidding history", header: ["Client", "Request", "Title", "Received", "Submitted", "Decided", "Stage", ...(money ? ["Currency", "Quoted value", "Awarded value"] : [])], rows: rows.map((r) => { const b = r.bids[0]; return [names.get(r.clientId as string), r.ref, r.title, d(r.receivedAt), d(r.submittedAt ?? b?.submittedAt), d(b?.decidedAt), r.stage.toLowerCase().replace(/_/g, " "), ...(money ? [b?.currency ?? "", b?.quotedValue ? Number(b.quotedValue) : "", b?.awardedValue ? Number(b.awardedValue) : ""] : [])]; }) };
    }
    this.need(can(u, "procurement"), "You cannot export the history of requests"); const bids = u.level === "super" ? null : (await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u), select: { id: true } })).map((b) => b.id);
    const rows = await this.prisma.vendorInvite.findMany({ where: { tenantId, vendorId: { in: ids }, ...(range ? { sentAt: range } : {}), vendorRfq: { status: { not: "DRAFT" }, ...(bids ? { bidId: { in: bids } } : {}) } }, orderBy: { sentAt: "desc" }, take: 20_000, select: { vendorId: true, sentAt: true, respondedAt: true, status: true, vendorRfq: { select: { ref: true, title: true } } } });
    return { name: "Requests and answers", header: ["Vendor", "Request", "Title", "Sent", "Answered", "Result"], rows: rows.map((r) => [names.get(r.vendorId), r.vendorRfq.ref, r.vendorRfq.title, d(r.sentAt), d(r.respondedAt), r.status.toLowerCase().replace(/_/g, " ")]) };
  }
}
