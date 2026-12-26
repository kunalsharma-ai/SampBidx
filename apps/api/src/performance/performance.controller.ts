import { BadRequestException, Body, Controller, Delete, ForbiddenException, Get, Param, Patch, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { BADGE_COLORS, BADGE_ICONS, PERF_PERIODS, STUDY_TYPES } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, parseChanges, z } from "../common/zod";
import { rateLimit } from "../common/ratelimit";
import { sendTable } from "../common/table";
import { logoBytes } from "../documents/logo";
import { pageFile } from "../bi/bi.file";
import { HubFacts } from "./hub.facts";
import { HubPages, REPORTS, type ReportKey } from "./hub.pages";
import { AMOUNT, CURRENCY, DAY_INPUT, ENTRY, MoneyService, PROGRAM, REASON, RULE, SIGNED, TARGET } from "./money.service";
import { OWNER, OwnersService, SHARES } from "./owners.service";
import { BADGE, FORMULA, RankingService } from "./ranking.service";
import { SendersPage } from "./senders.page";
import { SendersService } from "./senders.service";
import { AUDIENCES, NEWS, SETTINGS } from "./settings";

type Q = Record<string, string>; const reason = z.object({ reason: REASON }); const entity = z.enum(["DEAL", "CLIENT"]);

/** Revenue & Performance Hub. What a person sees is decided in hub.facts.ts; what they may do in route-access.ts and the services. */
@RequireFeature("rp", "view")
@Controller("performance")
export class PerformanceController {
  constructor(private prisma: PrismaService, private audit: AuditService, private facts: HubFacts, private pages: HubPages, private owners: OwnersService, private ranks: RankingService, private money: MoneyService, private senders: SendersService, private sent: SendersPage) {}

  /** Lists for the filters, and what this person may open. */
  @Get("context")
  async context(@CurrentUser() u: AuthUser) {
    const h = await this.facts.load(u, { period: "all" }); const l = h.mine.visible(); const uniq = (v: [string, string][]) => [...new Map(v)].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)); const teams = new Map((await this.prisma.workspace.findMany({ where: { tenantId: h.tenantId }, select: { id: true, name: true } })).map((t) => [t.id, t.name]));
    return { currency: h.base, today: h.today, financialYearStart: h.fy, me: h.me ? { id: h.me.id, name: h.me.name } : null, see: h.see, rankings: { on: h.settings.ranking.on || can(u, "rp_ranking"), published: h.settings.ranking.on, compare: h.settings.ranking.compare || h.see.company }, owners: h.people.map((o) => ({ value: o.id, label: o.active ? o.name : `${o.name} (inactive)` })), clients: uniq(l.map((d) => [d.client.id, d.client.name])), categories: uniq(l.filter((d) => d.category).map((d) => [d.category!, STUDY_TYPES[d.category!] ?? d.category!])), industries: uniq(l.flatMap((d) => d.industries.map((i) => [i, i] as [string, string]))), teams: uniq(l.filter((d) => d.teamId).map((d) => [d.teamId!, teams.get(d.teamId!) ?? "Archived team"])), executives: uniq(h.deals.filter((d) => l.includes(d) && d.executive).map((d) => [d.executive!.id, d.executive!.name])), missingOwner: h.see.people ? l.filter((d) => !d.credits.length).length : 0, reports: this.pages.allowed(u), currencies: [...new Set([h.base, ...l.map((d) => d.currency)])].sort() };
  }
  @Get("overview") overview(@CurrentUser() u: AuthUser, @Query() q: Q) { return this.pages.overview(u, q); }
  @Get("people") people(@CurrentUser() u: AuthUser, @Query() q: Q) { return this.pages.people(u, q); }
  @Get("people/:id") async person(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query() q: Q) { const p = await this.pages.profile(u, id, q); if (p.linked && !p.own) await this.seen(u, "portfolio", { person: p.person.name }); return p; }
  @Get("records") records(@CurrentUser() u: AuthUser, @Query() q: Q) { return this.pages.records(u, q); }
  /** Opening the business of somebody else is written to the activity log, once an hour for each page. */
  private async seen(u: AuthUser, page: string, details: Record<string, unknown>) { const since = new Date(Date.now() - 3600_000); if (await this.prisma.auditLog.findFirst({ where: { tenantId: u.tenantId, actorId: u.id, action: "performance.viewed", at: { gt: since }, details: { equals: { page, ...details } } }, select: { id: true } })) return; await this.audit.log(u, "performance.viewed", { entityType: "performance", details: { page, ...details } }); }

  // ---------------------------------------------------------------- Files
  private async company(u: AuthUser) { const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: u.tenantId as string } }); const b = t.branding as { displayName?: string; logoUrl?: string } | null; return { company: b?.displayName || t.name, logo: await logoBytes(this.prisma, t.id, b?.logoUrl) }; }
  /** Own figures need the export right. Those of others, and their money, need one more. */
  private mayExport(u: AuthUser, others: boolean, money: boolean) { if (!can(u, "rp_export")) throw new ForbiddenException("You cannot download performance reports"); if (others && money && !can(u, "rp_export_money")) throw new ForbiddenException("You cannot download reports with the money of other people"); rateLimit(`rp-export:${u.id}`, 30, 10 * 60_000, "Too many downloads. Please wait a few minutes."); }
  @RequireFeature("rp_export", "view")
  @Get("records/export")
  async recordsFile(@CurrentUser() u: AuthUser, @Query() q: Q, @Res() res: Response) { const { format = "xlsx", rp: _p, ...rest } = q; const r = await this.pages.records(u, rest, true); const money = r.columns.some((c) => c.key === "value"); this.mayExport(u, can(u, "rp_people"), money); await this.audit.log(u, "performance.exported", { entityType: "performance", details: { list: r.title, format, rows: r.total, filters: rest } }); return sendTable(res, format, r.title.replace(/[^\w\- ]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 80), r.columns.map((c) => c.label), r.rows.map((x) => x.cells), [], { company: (await this.company(u)).company, by: u.name }); }
  @Get("reports/:key") async report(@CurrentUser() u: AuthUser, @Param("key") key: string, @Query() q: Q) { return (await this.pages.report(u, key, q)).page; }
  @RequireFeature("rp_export", "view")
  @Get("reports/:key/export")
  async file(@CurrentUser() u: AuthUser, @Param("key") key: string, @Query() q: Q, @Res() res: Response) {
    const { format = "xlsx", ...rest } = q; const r = await this.pages.report(u, key, rest); const money = REPORTS[key as ReportKey].money || JSON.stringify(r.page).includes('"unit":"money"'); this.mayExport(u, r.restricted, money); const c = await this.company(u); const f = await pageFile(r.page, format, { company: c.company, by: u.name, at: new Date(), logo: c.logo });
    await this.audit.log(u, "performance.exported", { entityType: "performance", entityId: key, details: { report: r.page.name, format, restricted: r.restricted, filters: rest } }); res.setHeader("Content-Type", f.mime); res.setHeader("Content-Disposition", `attachment; filename="${f.name}"`); return res.send(f.data);
  }

  // ---------------------------------------------------------------- Directory
  @RequireFeature("rfqs", "view") @Get("owners") choices(@CurrentUser() u: AuthUser, @Query("keep") keep?: string) { return this.owners.choices(u, keep); }
  @RequireFeature("rp_owners", "view") @Get("directory") directory(@CurrentUser() u: AuthUser) { return this.owners.directory(u); }
  @RequireFeature("rp_owners", "edit") @Post("owners") add(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.owners.add(u, parse(OWNER, b)); }
  @RequireFeature("rp_owners", "edit") @Patch("owners/:id") edit(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.owners.edit(u, id, parseChanges(OWNER.partial(), b)); }
  @RequireFeature("rp_owners", "edit") @Put("owners/:id/photo") photo(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.owners.photo(u, id, parse(z.object({ dataBase64: z.string().max(450_000).nullable() }), b).dataBase64); }
  @RequireFeature("rp_owners", "full") @Post("owners/:id/status") status(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.owners.status(u, id, parse(z.object({ active: z.boolean() }), b).active); }

  // ---------------------------------------------------------------- SampForce: what salespeople sent, and whose account it is
  @Get("sampforce") activity(@CurrentUser() u: AuthUser, @Query() q: Q) { return this.sent.page(u, q); }
  @Get("sampforce/people/:id") activityOf(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query() q: Q) { return this.sent.page(u, q, id); }
  @RequireFeature("rp_owners", "view") @Get("sampforce/accounts") accounts(@CurrentUser() u: AuthUser) { return this.senders.accounts(u); }
  @RequireFeature("rp_owners", "edit") @Put("sampforce/accounts/:id") link(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.senders.link(u, id, parse(z.object({ ownerId: z.string().uuid("Choose a person").nullable().default(null), ignored: z.boolean().default(false) }), b)); }
  @RequireFeature("rp_ownership", "edit") @Get("sampforce/accounts/:id/waiting") waiting(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.senders.waiting(u, id); }
  @RequireFeature("rp_ownership", "edit") @Post("sampforce/accounts/:id/assign") assign(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.senders.assign(u, id, parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(1000) }), b).ids); }
  @RequireFeature("rp_ownership", "edit") @Post("sampforce/moves/:id/keep") keep(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.senders.keep(u, id); }

  // ---------------------------------------------------------------- Ownership
  @RequireFeature("rp_ownership", "view") @Get("ownership") ownership(@CurrentUser() u: AuthUser, @Query() q: Q) { return this.owners.overview(u, q); }
  @RequireFeature("rp_ownership", "view") @Get("ownership/missing") missing(@CurrentUser() u: AuthUser) { return this.owners.missing(u); }
  @RequireFeature("rp_ownership", "view") @Get("ownership/:type/:id") history(@CurrentUser() u: AuthUser, @Param("type") type: string, @Param("id") id: string) { return this.owners.history(u, parse(entity, type.toUpperCase()), id); }
  @RequireFeature("rp_ownership", "edit") @Post("ownership") change(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.owners.change(u, parse(z.object({ type: entity, ids: z.array(z.string().uuid()).min(1).max(1000), shares: SHARES, way: z.enum(["CORRECTION", "HANDOVER"]).default("HANDOVER"), from: DAY_INPUT.nullish(), reason: z.string().trim().max(1000).nullish(), bids: z.enum(["NONE", "OPEN", "ALL"]).default("NONE") }), b)); }

  // ---------------------------------------------------------------- Revenue
  @RequireFeature("rp_revenue", "view") @Get("revenue") revenue(@CurrentUser() u: AuthUser, @Query() q: Q) { return this.money.revenue(u, q); }
  @RequireFeature("rp_revenue", "view") @Get("revenue/deals") deals(@CurrentUser() u: AuthUser, @Query("q") q?: string) { return this.money.deals(u, q); }
  @RequireFeature("rp_revenue", "edit") @Post("revenue") enter(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.money.enter(u, parse(ENTRY, b)); }
  @RequireFeature("rp_revenue", "full") @Post("revenue/:id/void") voided(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.money.voidEntry(u, id, parse(reason, b).reason); }

  // ---------------------------------------------------------------- Commission. Everybody sees their own.
  @Get("commissions") commissions(@CurrentUser() u: AuthUser, @Query() q: Q) { return this.money.commissionPage(u, q); }
  @RequireFeature("rp_commissions", "full") @Post("commissions/rules") rule(@CurrentUser() u: AuthUser, @Body() b: unknown) { const { series, ...r } = parse(RULE.extend({ series: z.string().uuid().optional() }), b); return this.money.saveRule(u, r, series); }
  @RequireFeature("rp_commissions", "full") @Post("commissions/rules/:id/end") endRule(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.money.endRule(u, id, parse(z.object({ to: DAY_INPUT }), b).to); }
  @RequireFeature("rp_commissions", "edit") @Post("commissions/prepare") prepare(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.money.prepare(u, parse(z.object({ keys: z.array(z.string().max(200)).max(500).optional() }), b ?? {}).keys); }
  @RequireFeature("rp_commissions", "full") @Post("commissions/:id/decide") decide(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.money.decideCommission(u, id, parse(z.object({ action: z.enum(["APPROVE", "REJECT", "ADJUST"]), amount: SIGNED.optional(), reason: z.string().trim().max(1000).nullish() }), b)); }
  @RequireFeature("rp_commissions", "edit") @Post("commissions/:id/pay") pay(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.money.decideCommission(u, id, { action: "PAY", ...parse(z.object({ amount: SIGNED.optional(), day: DAY_INPUT.optional(), reason: z.string().trim().max(1000).nullish() }), b ?? {}) }); }

  // ---------------------------------------------------------------- Incentives
  @Get("incentives") incentives(@CurrentUser() u: AuthUser, @Query() q: Q) { return this.money.incentivePage(u, q); }
  @RequireFeature("rp_incentives", "edit") @Post("incentives/programs") program(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.money.saveProgram(u, parse(PROGRAM, b)); }
  @RequireFeature("rp_incentives", "edit") @Put("incentives/programs/:id") editProgram(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.money.saveProgram(u, parse(PROGRAM, b), id); }
  @RequireFeature("rp_incentives", "edit") @Post("incentives/run") async run(@CurrentUser() u: AuthUser) { return this.money.award(u.tenantId as string, u, await this.facts.load(u, { period: "all" })); }
  @RequireFeature("rp_incentives", "edit") @Post("incentives") give(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.money.giveIncentive(u, parse(z.object({ ownerId: z.string().uuid("Choose a person"), title: z.string().trim().min(2, "Give the reward a name").max(120), amount: AMOUNT, currency: CURRENCY, reason: REASON, programId: z.string().uuid().nullish() }), b)); }
  @RequireFeature("rp_incentives", "full") @Post("incentives/:id/decide") decideIncentive(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.money.decideIncentive(u, id, parse(z.object({ action: z.enum(["APPROVE", "REJECT", "ADJUST", "REVOKE", "PAY"]), amount: SIGNED.optional(), day: DAY_INPUT.optional(), reason: z.string().trim().max(1000).nullish() }), b)); }

  // ---------------------------------------------------------------- Targets
  @Get("targets") targets(@CurrentUser() u: AuthUser, @Query() q: Q) { return this.money.targetPage(u, q); }
  @RequireFeature("rp_targets", "edit") @Post("targets") setTarget(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.money.setTarget(u, parse(TARGET, b)); }
  @RequireFeature("rp_targets", "edit") @Patch("targets/:id") changeTarget(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.money.changeTarget(u, id, parse(reason.extend({ goal: z.number().positive().max(1e14) }), b)); }
  @RequireFeature("rp_targets", "edit") @Post("targets/:id/withdraw") dropTarget(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.money.dropTarget(u, id, parse(reason, b).reason); }

  // ---------------------------------------------------------------- Rankings and recognition
  @Get("leaderboard") leaderboard(@CurrentUser() u: AuthUser, @Query() q: Q) { return this.ranks.leaderboard(u, q); }
  @Get("compare") compare(@CurrentUser() u: AuthUser, @Query() q: Q) { return this.ranks.compare(u, q); }
  @Get("champions") hall(@CurrentUser() u: AuthUser) { return this.ranks.hall(u); }
  @RequireFeature("rp_ranking", "view") @Get("periods") periods(@CurrentUser() u: AuthUser) { return this.ranks.periods(u); }
  @RequireFeature("rp_ranking", "edit") @Post("periods") async finalise(@CurrentUser() u: AuthUser, @Body() b: unknown) { const r = await this.ranks.finalise(u, parse(z.object({ kind: z.enum(PERF_PERIODS), key: z.string().max(12), reason: z.string().trim().max(1000).nullish() }), b)); const x = await this.money.award(u.tenantId as string, u, await this.facts.load(u, { period: "all" })); return { ...r, rewards: x.created }; }
  @RequireFeature("rp_ranking", "edit") @Post("recognition") recognise(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.ranks.recognise(u, parse(z.object({ ownerId: z.string().uuid("Choose a person"), badge: z.string().max(60).nullish(), title: z.string().trim().min(2, "Give the recognition a title").max(80), reason: REASON, icon: z.enum(BADGE_ICONS).default("star"), color: z.enum(BADGE_COLORS).default("gold") }), b)); }
  @RequireFeature("rp_ranking", "edit") @Post("recognition/:id/revoke") revoke(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.ranks.revoke(u, id, parse(reason, b).reason); }
  @RequireFeature("rp_ranking", "full") @Get("rules") async rules(@CurrentUser() u: AuthUser) { return { ...(await this.ranks.rules(u)), news: NEWS, audiences: AUDIENCES, studyTypes: STUDY_TYPES }; }
  @RequireFeature("rp_ranking", "full") @Put("rules") saveRules(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.ranks.saveSettings(u, parse(SETTINGS, b)); }
  @RequireFeature("rp_ranking", "full") @Post("rules/formula") formula(@CurrentUser() u: AuthUser, @Body() b: unknown) { const x = parse(z.object({ formula: FORMULA, from: DAY_INPUT, reason: z.string().trim().max(1000).nullish() }), b); return this.ranks.saveFormula(u, x.formula, x.from, x.reason ?? null); }
  @RequireFeature("rp_ranking", "full") @Post("rules/preview") preview(@CurrentUser() u: AuthUser, @Body() b: unknown) { const x = parse(z.object({ formula: FORMULA, query: z.record(z.string(), z.string()).default({}) }), b); return this.ranks.preview(u, x.formula, x.query); }
  @RequireFeature("rp_ranking", "full") @Post("badges") badge(@CurrentUser() u: AuthUser, @Body() b: unknown) { return this.ranks.saveBadge(u, parse(BADGE, b)); }
  @RequireFeature("rp_ranking", "full") @Put("badges/:id") editBadge(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() b: unknown) { return this.ranks.saveBadge(u, parse(BADGE, b), id); }
  @RequireFeature("rp_ranking", "full") @Delete("badges/:id") retire(@CurrentUser() u: AuthUser, @Param("id") id: string) { if (!/^[0-9a-f-]{36}$/.test(id)) throw new BadRequestException("Built-in badges can be hidden, not removed"); return this.ranks.retireBadge(u, id); }
}
