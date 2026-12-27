import { BadRequestException, Body, Controller, Get, NotFoundException, Param, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import { COUNTRIES, MAIL_PURPOSES, TERMS_FACTS, TERMS_NOT_SIGNED, TERMS_PURPOSES, TERMS_VARIABLES, VENDOR_VARIABLES, advanceFrom, combineTerms, resolveTerms, scopeOf, termsCategoriesFor, type Facts, type TermsAudience } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, mayDo, type AuthUser } from "../common/context";
import { bidWhere } from "../common/scope";
import { parse, z } from "../common/zod";
import { MasterService } from "../master/master";
import { RecordsService } from "../records/records.service";
import { OwnershipService } from "../ops/ownership.guard";
import { TermsEngine, clauseWhen, type TermsPicks } from "./engine.service";
import { TermsExceptions } from "./exceptions.service";
import { KINDS, TermsLibraryService, type TermsDraft, type TermsKind } from "./library.service";
import { termsAreas, termsProducts, termsSettings } from "./areas";
import { ensureTerms } from "./seed";

const pdf = (res: Response, data: Buffer, name: string) => { res.setHeader("Content-Type", "application/pdf"); res.setHeader("Content-Disposition", `inline; filename="${name.replace(/[^\w .-]/g, "_")}"`); res.setHeader("Cache-Control", "no-store"); res.end(data); };

@RequireFeature("terms", "view")
@Controller("terms")
export class TermsController {
  constructor(private prisma: PrismaService, private engine: TermsEngine, private lib: TermsLibraryService, private exceptions: TermsExceptions, private master: MasterService, private records: RecordsService, private own: OwnershipService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }
  private kind(k: string): TermsKind { const x = k.toUpperCase() as TermsKind; if (!KINDS.includes(x)) throw new NotFoundException("Not found"); return x; }
  private rights(u: AuthUser) { return { canEdit: mayDo(u, "terms", "edit"), canCreate: mayDo(u, "terms", "create"), canApprove: mayDo(u, "terms", "approve"), canArchive: mayDo(u, "terms", "delete"), canImport: mayDo(u, "terms", "import"), canConfigure: mayDo(u, "terms", "configure"), canManage: mayDo(u, "terms", "manage") }; }

  // ---------------------------------------------------------------- clauses
  @Get()
  async list(@CurrentUser() u: AuthUser, @Query("category") category?: string, @Query("archived") archived?: string) {
    await ensureTerms(this.prisma, this.tid(u));
    const rows = await this.prisma.termsDoc.findMany({ where: { tenantId: this.tid(u), ...(category ? { category } : {}), archivedAt: archived === "1" ? { not: null } : null }, orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }] });
    const [clients, names, templates, rules] = await Promise.all([this.prisma.company.findMany({ where: { id: { in: rows.map((r) => r.clientId).filter(Boolean) as string[] } }, select: { id: true, name: true } }), this.lib.people(rows.flatMap((r) => [r.createdById, r.updatedById, r.approvedById, (r.draft as unknown as TermsDraft | null)?.byId])), this.prisma.termsTemplate.findMany({ where: { tenantId: this.tid(u), archivedAt: null }, select: { id: true, ref: true, name: true, clauses: true } }), this.prisma.termsRule.findMany({ where: { tenantId: this.tid(u), archivedAt: null }, select: { id: true, ref: true, name: true, include: true, exclude: true } })]);
    const cn = new Map(clients.map((c) => [c.id, c.name]));
    return { items: rows.map((r) => ({ ...r, client: r.clientId ? cn.get(r.clientId) : null, scope: scopeOf(clauseWhen(r)), createdBy: names.get(r.createdById) ?? null, updatedBy: names.get(r.updatedById ?? "") ?? null, approvedBy: names.get(r.approvedById ?? "") ?? null, usedIn: [...templates.filter((t) => (t.clauses as { id: string }[]).some((c) => c.id === r.id)), ...rules.filter((x) => x.include.includes(r.id) || x.exclude.includes(r.id))].map(({ id, ref, name }) => ({ id, ref, name })) })), ...this.rights(u) };
  }
  @RequireFeature("terms", "edit") @Post() create(@CurrentUser() u: AuthUser, @Body() body: unknown) { return this.lib.create(u, "CLAUSE", body); }
  @RequireFeature("terms", "full") @Post("load-library") loadLibrary(@CurrentUser() u: AuthUser) { return this.lib.loadLibrary(u); }
  @RequireFeature("terms", "edit") @Post("sort") sort(@CurrentUser() u: AuthUser, @Body() body: unknown) { return this.lib.sort(u, parse(z.object({ ids: z.array(z.string().uuid()).min(1).max(1000) }), body).ids); }

  // ---------------------------------------------------------------- overview, lists for the forms, settings
  @Get("overview")
  async overview(@CurrentUser() u: AuthUser) {
    const tenantId = this.tid(u); await ensureTerms(this.prisma, tenantId); const live = { tenantId, archivedAt: null };
    const [clauses, templates, rules, asked, exceptions, docs, areas, settings] = await Promise.all([this.prisma.termsDoc.findMany({ where: live, select: { status: true, active: true, draft: true, seedKey: true, audience: true, updatedAt: true, updatedById: true } }), this.prisma.termsTemplate.findMany({ where: live, select: { status: true, active: true, draft: true, when: true, audience: true, name: true } }), this.prisma.termsRule.findMany({ where: live, select: { status: true, active: true, draft: true } }), this.waiting(tenantId), this.prisma.termsException.count({ where: { tenantId, status: "PENDING" } }), this.prisma.termsDocument.count({ where: { tenantId } }), termsAreas(this.prisma, tenantId), termsSettings(this.prisma, tenantId)]);
    const count = (l: { status: string; active: boolean; draft: unknown }[]) => ({ total: l.length, live: l.filter((x) => x.status === "APPROVED" && x.active).length, drafts: l.filter((x) => x.status !== "APPROVED" || x.draft).length });
    const published = templates.filter((t) => t.status === "APPROVED" && t.active && t.audience === "CLIENT");
    return { clauses: count(clauses), templates: count(templates), rules: count(rules), waiting: asked.length, exceptions, documents: docs, required: settings.required,
      /** Terms that came with the application and that nobody of the organisation has changed or confirmed yet */ starter: clauses.some((c) => c.seedKey && c.status === "APPROVED" && !c.updatedById),
      areas: areas.filter((a) => a.active !== false).map((a) => ({ key: a.key, name: a.name, templates: published.filter((t) => JSON.stringify(t.when ?? {}).includes(`"${a.key}"`)).map((t) => t.name) })), vendor: clauses.filter((c) => c.audience === "VENDOR" && c.status === "APPROVED" && c.active).length, ...this.rights(u) };
  }
  @Get("meta")
  async meta(@CurrentUser() u: AuthUser) {
    const tenantId = this.tid(u); await ensureTerms(this.prisma, tenantId);
    const lists = ["projectCategories", "methodologies", "industries", "currencies", "paymentTerms", "pricingMethods", "sampleTypes", "clauseSections"];
    const [items, areas, settings, companies] = await Promise.all([Promise.all(lists.map((l) => this.master.search(tenantId, l, { size: 100 }))), termsAreas(this.prisma, tenantId), termsSettings(this.prisma, tenantId), this.prisma.company.findMany({ where: { tenantId, archivedAt: null }, select: { id: true, name: true, type: true }, orderBy: { name: "asc" }, take: 5000 })]);
    const o = (value: string, label = value) => ({ value, label });
    const choices: Record<string, { value: string; label: string }[]> = { ...Object.fromEntries(lists.map((l, i) => [l, items[i].rows.map((r) => o(r.value))])), areas: areas.filter((a) => a.active !== false).map((a) => o(a.key, a.name)), services: [...new Map(areas.flatMap((a) => a.services.map((s) => [s.key, o(s.key, `${s.name} (${a.name})`)] as const))).values()], products: (await termsProducts(this.prisma, tenantId)).map((p) => o(p.key, p.name)), countries: COUNTRIES.map((c) => o(c.code, c.name)), clients: companies.filter((c) => c.type !== "VENDOR").map((c) => o(c.id, c.name)), vendors: companies.filter((c) => c.type !== "CLIENT").map((c) => o(c.id, c.name)) };
    return { facts: TERMS_FACTS, choices, areas, settings, variables: { CLIENT: [...TERMS_VARIABLES, ...settings.variables], VENDOR: [...VENDOR_VARIABLES, ...settings.variables] }, purposes: TERMS_PURPOSES.map((k) => o(k, MAIL_PURPOSES[k])), notice: TERMS_NOT_SIGNED, ...this.rights(u) };
  }
  @RequireFeature("terms", "full") @Put("settings") settings(@CurrentUser() u: AuthUser, @Body() body: unknown) { return this.lib.saveSettings(u, body); }
  @Get("sample") async sample(@CurrentUser() u: AuthUser, @Query("template") template: string | undefined, @Res() res: Response) { pdf(res, await this.engine.sample(this.tid(u), template), "Terms and Conditions sample.pdf"); }
  @Get("history") history(@CurrentUser() u: AuthUser, @Query("itemId") itemId?: string, @Query("kind") kind?: string, @Query("page") page?: string) { return this.lib.history(u, { itemId, kind, page: Number(page) || 1 }); }

  private async waiting(tenantId: string) {
    const [c, t, r] = await Promise.all([this.prisma.termsDoc.findMany({ where: { tenantId, archivedAt: null } }), this.prisma.termsTemplate.findMany({ where: { tenantId, archivedAt: null } }), this.prisma.termsRule.findMany({ where: { tenantId, archivedAt: null } })]);
    const pick = (kind: TermsKind, l: ((typeof c)[number] | (typeof t)[number] | (typeof r)[number])[]) => l.filter((x) => x.status === "PENDING" || (x.draft as unknown as TermsDraft | null)?.asked).map((x) => { const d = x.draft as unknown as TermsDraft | null; return { kind, id: x.id, ref: x.ref, name: this.lib.nameOf(kind, x), version: x.version, first: !d, current: x, changes: d?.changes ?? null, reason: d?.reason ?? null, byId: d?.byId ?? x.updatedById ?? x.createdById, at: d?.at ?? x.updatedAt.toISOString() }; });
    return [...pick("CLAUSE", c), ...pick("TEMPLATE", t), ...pick("RULE", r)].sort((a, b) => a.at.localeCompare(b.at));
  }
  @Get("approvals")
  async approvals(@CurrentUser() u: AuthUser) {
    const items = await this.waiting(this.tid(u)), names = await this.lib.people(items.map((i) => i.byId)); const mine = await this.prisma.bid.findMany({ where: await bidWhere(this.prisma, u, {}), select: { id: true } }); const ok = new Set(mine.map((b) => b.id));
    return { items: items.map((i) => ({ ...i, by: names.get(i.byId) ?? null })), exceptions: (await this.exceptions.list({ tenantId: this.tid(u) })).filter((e) => ok.has(e.bidId)), ...this.rights(u) };
  }

  /** What a bid with these facts would get. Nothing is stored. */
  @Post("try")
  async tryOut(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ facts: z.record(z.string().max(40), z.array(z.string().max(200)).max(50)), audience: z.enum(["CLIENT", "VENDOR"]).default("CLIENT"), drafts: z.boolean().default(false) }), body); const facts: Facts = { ...b.facts, ...(b.facts.studyType?.includes("mixed") ? { studyType: ["quantitative", "qualitative", "mixed"] } : {}) };
    const lib = await this.engine.library(this.tid(u), b.audience as TermsAudience, b.drafts), r = resolveTerms({ ...lib, facts, values: { company_name: (await this.engine.company(this.tid(u))).name, advance_percentage: `${advanceFrom(lib.rules, facts) ?? "–"}%` }, required: false }); return { ...r, issues: r.issues.filter((i) => !["MISSING_VALUE", "ADVANCE"].includes(i.code)) };
  }

  // ---------------------------------------------------------------- templates and rules
  @Get("templates") templates(@CurrentUser() u: AuthUser, @Query("archived") archived?: string) { return this.items(u, "TEMPLATE", archived === "1"); }
  @Get("rules") rules(@CurrentUser() u: AuthUser, @Query("archived") archived?: string) { return this.items(u, "RULE", archived === "1"); }
  private async items(u: AuthUser, kind: "TEMPLATE" | "RULE", archived: boolean) {
    const tenantId = this.tid(u); await ensureTerms(this.prisma, tenantId); const where = { tenantId, archivedAt: archived ? { not: null } : null }, orderBy = [{ priority: "asc" as const }, { ref: "asc" as const }];
    const rows = kind === "TEMPLATE" ? await this.prisma.termsTemplate.findMany({ where, orderBy }) : await this.prisma.termsRule.findMany({ where, orderBy }); const names = await this.lib.people(rows.flatMap((r) => [r.createdById, r.updatedById, r.approvedById]));
    return { items: rows.map((r) => ({ ...r, scope: scopeOf(r.when as never), createdBy: names.get(r.createdById) ?? null, updatedBy: names.get(r.updatedById ?? "") ?? null, approvedBy: names.get(r.approvedById ?? "") ?? null })), ...this.rights(u) };
  }
  @RequireFeature("terms", "edit") @Post("templates") addTemplate(@CurrentUser() u: AuthUser, @Body() body: unknown) { return this.lib.create(u, "TEMPLATE", body); }
  @RequireFeature("terms", "edit") @Put("templates/:id") saveTemplate(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.lib.update(u, "TEMPLATE", id, body); }
  @RequireFeature("terms", "edit") @Post("rules") addRule(@CurrentUser() u: AuthUser, @Body() body: unknown) { return this.lib.create(u, "RULE", body); }
  @RequireFeature("terms", "edit") @Put("rules/:id") saveRule(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.lib.update(u, "RULE", id, body); }

  // ---------------------------------------------------------------- the life of a clause, template or rule
  @RequireFeature("terms", "edit") @Post("items/:kind/:id/ask") ask(@CurrentUser() u: AuthUser, @Param("kind") k: string, @Param("id") id: string) { return this.lib.ask(u, this.kind(k), id); }
  @RequireFeature("terms", "full") @Post("items/:kind/:id/approve") approveItem(@CurrentUser() u: AuthUser, @Param("kind") k: string, @Param("id") id: string, @Body() body: unknown) { return this.lib.approve(u, this.kind(k), id, parse(z.object({ comment: z.string().trim().max(1000).default("") }), body ?? {}).comment); }
  @RequireFeature("terms", "full") @Post("items/:kind/:id/reject") reject(@CurrentUser() u: AuthUser, @Param("kind") k: string, @Param("id") id: string, @Body() body: unknown) { return this.lib.reject(u, this.kind(k), id, parse(z.object({ comment: z.string().trim().min(3, "Say what should change").max(1000) }), body).comment); }
  @RequireFeature("terms", "full") @Post("items/:kind/:id/active") active(@CurrentUser() u: AuthUser, @Param("kind") k: string, @Param("id") id: string, @Body() body: unknown) { return this.lib.active(u, this.kind(k), id, parse(z.object({ on: z.boolean() }), body).on); }
  @RequireFeature("terms", "edit") @Post("items/:kind/:id/duplicate") duplicate(@CurrentUser() u: AuthUser, @Param("kind") k: string, @Param("id") id: string) { return this.lib.duplicate(u, this.kind(k), id); }
  @RequireFeature("terms", "edit") @Post("items/:kind/:id/archive")
  async archiveItem(@CurrentUser() u: AuthUser, @Param("kind") k: string, @Param("id") id: string, @Body() body: unknown) {
    const kind = this.kind(k), { restore } = parse(z.object({ restore: z.boolean().default(false) }), body ?? {}); if (kind !== "CLAUSE") return this.lib.archive(u, kind, id, !restore);
    await this.lib.one(u, kind, id); await this.records.one(u, "terms", id, !restore); return { ok: true };
  }

  // ---------------------------------------------------------------- the terms of one bid
  @Get("for-bid/:bidId")
  async forBid(@CurrentUser() u: AuthUser, @Param("bidId") bidId: string) {
    const bid = await this.exceptions.bid(u, bidId), s = await this.engine.forBid(bid); const items = s.clauses.filter((c) => c.on);
    return { categories: termsCategoriesFor(bid.category), items, issues: s.issues, ...combineTerms(items.map((i) => ({ id: i.id, title: i.title, category: i.section, topics: i.topics }))) };
  }
  @Get("bids/:id")
  async ofBid(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const bid = await this.exceptions.bid(u, id), tenantId = this.tid(u); const [s, exceptions, documents, lib, areas] = await Promise.all([this.engine.forBid(bid), this.exceptions.list({ tenantId, bidId: id }), this.engine.documents({ tenantId, bidId: id, audience: "CLIENT" }), this.engine.library(tenantId, "CLIENT"), termsAreas(this.prisma, tenantId)]);
    const picks = (bid.quoteDetails ?? {}) as TermsPicks; const open = ["draft", "under_analysis", "procurement_pending", "quotation_prepared", "revised", "approval_pending", "approved"].includes(bid.status); const sell = can(u, "view_selling");
    const hide = (t: string) => (sell || !s.values.quotation_amount ? t : t.split(s.values.quotation_amount).join("***"));
    return {
      status: bid.status, revisionNumber: bid.revision, frozen: s.frozen, automatic: !picks.termIds, clauses: s.clauses.map((c) => ({ ...c, body: hide(c.body) })), templates: s.templates, rules: s.rules, trace: s.trace, issues: s.issues, facts: { ...s.facts, ...(sell ? {} : { amount: [] }) }, advancePercent: s.advancePercent, revision: s.revision,
      picks: { termIds: picks.termIds ?? null, termTemplates: picks.termTemplates ?? [], termsFacts: picks.termsFacts ?? {}, termValues: picks.termValues ?? {} }, others: lib.templates.filter((t) => !s.templates.some((x) => x.id === t.id)).map((t) => ({ id: t.id, ref: t.ref, name: t.name })), areas: areas.filter((a) => a.active !== false), chosen: !!bid.scope,
      exceptions, documents, notice: TERMS_NOT_SIGNED, attaches: s.settings.attachFor.includes(bid.revision > 1 ? "REVISED_QUOTATION" : "QUOTATION"), mayRemove: s.settings.mayRemove && mayDo(u, "terms", "manage"),
      editable: open && can(u, "bids", "edit") && (await this.own.mayWrite(u, { rfqId: bid.rfqId, ownerId: bid.ownerId })), canDecide: mayDo(u, "terms", "approve"),
    };
  }
  @Get("bids/:id/preview")
  async preview(@CurrentUser() u: AuthUser, @Param("id") id: string, @Res() res: Response) { if (!can(u, "view_selling")) throw new BadRequestException("The terms PDF can name prices, so it needs access to selling prices"); const bid = await this.exceptions.bid(u, id); pdf(res, await this.engine.preview(bid), `${bid.ref} Terms and Conditions preview.pdf`); }
  /** What a composer shows about the terms PDF of a mail before it is sent. */
  @Get("bids/:id/mail")
  async mail(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("purpose") purpose?: string) {
    const bid = await this.exceptions.bid(u, id), s = await this.engine.forBid(bid), attaches = await this.engine.goesWith(id, purpose || (bid.revision > 1 ? "REVISED_QUOTATION" : "QUOTATION")); const stop = s.issues.filter((i) => i.block);
    return { attaches, name: `${bid.ref} Terms and Conditions.pdf`, clauses: s.clauses.filter((c) => c.on).length, templates: s.templates.map((t) => t.name), advancePercent: s.advancePercent, problem: !attaches ? null : !s.frozen && stop.length ? stop[0].text : !s.clauses.some((c) => c.on) ? "The terms and conditions are missing." : null, required: s.settings.required, mayRemove: s.settings.mayRemove && mayDo(u, "terms", "manage"), notice: TERMS_NOT_SIGNED };
  }
  /** Other terms for this bid. Whoever works on the bid may ask; the decision needs the right to publish terms. */
  @Post("bids/:id/exceptions") askException(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.exceptions.ask(u, id, body); }
  @RequireFeature("terms", "full") @Post("exceptions/:id/decide") decide(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.exceptions.decide(u, id, body); }
  @Post("exceptions/:id/withdraw") withdraw(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.exceptions.withdraw(u, id); }

  // Kept below the fixed addresses, because these take any word in the place of the id.
  @RequireFeature("terms", "edit") @Put(":id") update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.lib.update(u, "CLAUSE", id, body); }
  @RequireFeature("terms", "full") @Post(":id/approve") approve(@CurrentUser() u: AuthUser, @Param("id") id: string) { return this.lib.approve(u, "CLAUSE", id); }
  @RequireFeature("terms", "edit") @Post(":id/archive") archive(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.archiveItem(u, "CLAUSE", id, body); }
}
