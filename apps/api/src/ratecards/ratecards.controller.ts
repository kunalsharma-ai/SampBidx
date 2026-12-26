import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import ExcelJS from "exceljs";
import { cardRuleProblems, CARD_BASIS, COMPLEXITY, RULE_PER, type CardRule, formatOf, countryByCode, detectConflicts, formatByKey, listColumns, priceQuery, specParts, segmentId, segmentLabel, readRateKey, type PricingMode, type RateLine, type RateMarket, type RateSegment } from "@sampbidx/core";
import { FilesService } from "../files/files.service";
import { RecordsService } from "../records/records.service";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, parseChanges, z } from "../common/zod";
import { bidWhere } from "../common/scope";
import { CatalogueService } from "../catalogue/catalogue.service";
import { activeLines, RateCardService, versionOf } from "./ratecards.service";
import { SegmentRatesService } from "./segment-rates.service";

const num = z.number().nullable().optional();
const line = z.object({
  id: z.string().max(60), country: z.string().max(60).nullable().optional(), region: z.string().max(60).nullable().optional(), audience: z.string().max(200).nullable().optional(),
  component: z.string().max(40).nullable().optional(), methodology: z.string().max(80).nullable().optional(), loiMin: num, loiMax: num, irMin: num, irMax: num, minQty: num, maxQty: num,
  rate: z.union([z.string(), z.number()]).transform(String).refine((v) => /^\d+(\.\d+)?$/.test(v), "Rate must be a number"), unit: z.string().max(40).optional(), note: z.string().max(300).nullable().optional().transform((v) => v ?? undefined), feasibility: z.number().int().min(0).max(100_000_000).nullable().optional(),
});
const band = z.tuple([z.number().min(0).max(1000), z.number().min(0).max(1000)]);
const segments = z.array(z.object({
  id: z.string().max(140).optional(), panel: z.string().trim().min(1, "Name the panel").max(80), name: z.string().trim().min(1, "Name the segment").max(120), loi: z.array(band).min(1).max(60), ir: z.array(band).min(1).max(40),
  rates: z.array(z.array(z.number().min(0).max(1_000_000).nullable()).max(40)).max(60), feasibility: z.tuple([z.number().min(0), z.number().min(0), z.number().min(0)]).nullish(), difficulty: z.string().max(20).nullish(), source: z.string().max(200).nullish(), updatedAt: z.string().max(40).nullish(),
}).refine((s) => s.rates.length === s.loi.length && s.rates.every((r) => r.length === s.ir.length), "The price table does not match its LOI and IR bands")).max(500)
  .transform((v) => v.map((s) => ({ ...s, id: segmentId(s.panel, s.name) }))).refine((v) => new Set(v.map((s) => s.id)).size === v.length, "A segment is listed twice in the same panel");
const markets = z.array(z.object({ country: z.string().length(2).toUpperCase().refine((c) => !!countryByCode(c), "Unknown country"), cpi: z.number().positive().max(100), feasibility: z.number().min(0).max(100) })).max(250).refine((v) => new Set(v.map((m) => m.country)).size === v.length, "A country is listed twice");
const range = z.object({ min: z.number().min(0).max(1e9).nullish(), max: z.number().min(0).max(1e9).nullish() }).refine((v) => v.min == null || v.max == null || v.min <= v.max, "A range starts after it ends").nullish();
const names = z.array(z.string().trim().min(1).max(120)).max(300).optional(); const codes = z.array(z.string().length(2).toUpperCase().refine((c) => !!countryByCode(c), "Unknown country")).max(250).optional();
/** What the card is made for, and the charges and discounts on top of its rates. */
const match = z.object({ countries: codes, methodologies: names, industries: names, clientCategories: names, projectTypes: names, businessUnits: names, loi: range, ir: range, sample: range });
const rules = z.array(z.object({ id: z.string().min(1).max(60), label: z.string().trim().max(120), kind: z.enum(["CHARGE", "DISCOUNT"]), per: z.enum(Object.keys(RULE_PER) as [keyof typeof RULE_PER, ...(keyof typeof RULE_PER)[]]), amount: z.string().trim().max(20), countries: codes, loi: range, ir: range, qty: range, complexity: z.enum(Object.keys(COMPLEXITY) as [keyof typeof COMPLEXITY, ...(keyof typeof COMPLEXITY)[]]).nullish() })).max(100)
  .superRefine((v, ctx) => cardRuleProblems(v as CardRule[]).slice(0, 5).forEach((message) => ctx.addIssue({ code: "custom", message })));
const card = z.object({
  basis: z.enum(Object.keys(CARD_BASIS) as [keyof typeof CARD_BASIS, ...(keyof typeof CARD_BASIS)[]]).default("SELLING"), match: match.default({}), rules: rules.default([]), priority: z.number().int().min(0).max(100).default(0),
  kind: z.enum(["CLIENT", "VENDOR"]), name: z.string().trim().min(2).max(120), scope: z.enum(["PROJECT", "INDIVIDUAL", "SHARED", "GROUP", "MASTER"]).default("INDIVIDUAL"),
  companyId: z.string().nullable().optional(), bidId: z.string().nullable().optional(), currency: z.string().length(3).transform((s) => s.toUpperCase()),
  validFrom: z.coerce.date().nullable().optional(), validTo: z.coerce.date().nullable().optional(), minimumCharge: z.string().regex(/^\d+(\.\d+)?$/).nullable().optional(),
  terms: z.string().max(5000).nullable().optional(), lines: z.array(line).max(5000).default([]), segments: segments.default([]), markets: markets.default([]), missingRule: z.enum(["exact", "nearest", "round_up", "round_down", "interpolate", "manual"]).default("nearest"),
  service: z.string().trim().max(260).refine((v) => !!formatByKey(v) || /^own:./.test(v) || !!readRateKey(v), "Unknown service").nullable().optional(), syncMode: z.enum(["LOCKED", "LINKED", "COPY"]).default("LINKED"), sourceFileId: z.string().nullable().optional(),
});
/** A file to read. The rows of a PDF are found on the person's screen; `columns` says by hand what a heading means. */
const upload = { name: z.string().max(200), dataBase64: z.string().max(12_000_000).default(""), rows: z.array(z.array(z.string().max(500)).max(80)).max(20_000).optional(), columns: z.record(z.string().max(500), z.string().max(30)).optional() };
@RequireFeature("rate_cards", "view")
@Controller("rate-cards")
export class RateCardsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private svc: RateCardService, private seg: SegmentRatesService, private records: RecordsService, private files: FilesService, private cat: CatalogueService) {}

  private tid(u: AuthUser) { return u.tenantId as string; }
  /** Client selling cards need selling visibility; vendor purchase cards need cost visibility. They are never mixed. */
  private see(u: AuthUser, kind: string) {
    if (kind === "VENDOR" && !can(u, "view_costs")) throw new ForbiddenException("Vendor rate cards contain purchase costs you cannot see");
    if (kind === "CLIENT" && !can(u, "view_selling")) throw new ForbiddenException("Client rate cards contain selling prices you cannot see");
  }
  private edit(u: AuthUser, kind: string) { this.see(u, kind); if (!can(u, "rate_cards", "edit")) throw new ForbiddenException("Your workspace can only view rate cards"); }
  private async card(u: AuthUser, id: string) {
    const c = await this.prisma.rateCard.findFirst({ where: { id, tenantId: this.tid(u) }, include: { assignments: true } });
    if (!c) throw new NotFoundException("Rate card not found");
    this.see(u, c.kind);
    return c;
  }

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query("kind") kind = "CLIENT", @Query("status") status?: string, @Query("q") q?: string) {
    this.see(u, kind);
    const rows = await this.prisma.rateCard.findMany({ where: { tenantId: this.tid(u), kind, archivedAt: null, ...(status ? { status } : {}), ...(q ? { name: { contains: q, mode: "insensitive" } } : {}) }, include: { assignments: { select: { id: true } } }, orderBy: { updatedAt: "desc" } });
    const companies = new Map((await this.prisma.company.findMany({ where: { id: { in: rows.map((r) => r.companyId).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((c) => [c.id, c.name]));
    return rows.map(({ lines, versions, assignments, segments: sg, markets: mk, ...r }) => ({ ...r, company: r.companyId ? companies.get(r.companyId) : null, lineCount: (lines as unknown[]).length, segmentCount: (sg as unknown[]).length, marketCount: (mk as unknown[]).length, panels: [...new Set((sg as unknown as RateSegment[]).map((x) => x.panel))], assigned: assignments.length, versionsCount: (versions as unknown[]).length, conflicts: detectConflicts(lines as unknown as RateLine[]).length }));
  }

  /** An empty file with the right columns for one service. */
  @Get("template.xlsx")
  async template(@CurrentUser() u: AuthUser, @Query("service") raw: string | undefined, @Query("name") name: string | undefined, @Res() res: Response) {
    if (!can(u, "view_selling") && !can(u, "view_costs")) throw new ForbiddenException("Your workspace cannot work with prices");
    const service = parse(z.string().max(260), raw ?? ""); const wb = new ExcelJS.Workbook(); const ws = wb.addWorksheet("Rates");
    const survey = formatByKey(service)?.card; const cols = survey ? ["Panel", "Segment", "LOI", "75-100%", "50-74%", "30-49%", "20-29%", "10-19%", "5-9%", "1-4%"] : listColumns(service).map((c) => c.label);
    ws.addRow(cols); ws.getRow(1).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: 1 }]; ws.columns.forEach((c, i) => { c.width = Math.max(14, cols[i].length + 4); });
    const help = wb.addWorksheet("How to fill"); help.getColumn(1).width = 110;
    for (const t of survey ? ["One row for each interview length of a segment, for example 11-15 Min in the column LOI.", "Write the price for one complete under each incidence band. Leave a cell empty when there is no price.", "A row called Feasibility (N) under a segment holds the number of completes that can be delivered."]
      : ["One row is one price. Leave Country empty when the price is the same in all countries.", "Leave the audience and the from/to columns empty when they do not change the price.", "Feasibility is the number that can be delivered. It is shown on the bid beside the price.", "Prices are in the currency you choose when you upload the file."]) help.addRow([t]);
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(`Rate card ${(name ?? "").slice(0, 80)}`.trim())}.xlsx"`);
    res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  }

  /** Reads the price list of one service. Nothing is saved until the person has seen it. */
  @Post("service/read")
  async readService(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind: z.enum(["CLIENT", "VENDOR"]), service: z.string().min(1).max(260), ...upload }), body);
    this.edit(u, b.kind);
    const empty = { segments: [], markets: [], lines: [], errors: [] as { row: number; message: string }[], ignored: [] as string[], source: b.name };
    if (formatByKey(b.service)?.card) { const s = await this.seg.read(b.name, b.dataBase64, undefined, b.rows); if (s.segments.length > 500) throw new BadRequestException("A rate card can hold at most 500 segments"); if (s.segments.length) return { ...empty, ...s, errors: s.errors.slice(0, 200) }; const l = await this.seg.readList(b.name, b.dataBase64, b.service, b.columns, b.rows); return l.lines.length ? { ...empty, ...l } : { ...empty, errors: s.errors }; }
    return { ...empty, ...(await this.seg.readList(b.name, b.dataBase64, b.service, b.columns, b.rows)) };
  }

  @Get(":id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.card(u, id);
    const ids = [c.companyId, ...c.assignments.map((a) => a.clientId)].filter(Boolean) as string[];
    const names = new Map((await this.prisma.company.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, code: true } })).map((x) => [x.id, x]));
    const files = await this.files.meta([...new Set([c.sourceFileId, ...(c.versions as { sourceFileId?: string | null }[]).map((v) => v.sourceFileId)].filter(Boolean) as string[])]);
    return { ...c, files, company: c.companyId ? names.get(c.companyId) : null, assignments: c.assignments.map((a) => ({ ...a, client: a.clientId ? names.get(a.clientId) : null })), conflicts: detectConflicts(c.lines as unknown as RateLine[]), canEdit: can(u, "rate_cards", "edit"), canApprove: can(u, "rate_cards", "full") };
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(card, body);
    this.edit(u, b.kind);
    await this.checkRefs(u, b);
    if (b.sourceFileId) await this.files.ownIds(u, "ratecard", [b.sourceFileId]);
    const c = await this.prisma.rateCard.create({ data: { tenantId: this.tid(u), ...b, minimumCharge: b.minimumCharge ?? null, lines: b.lines as object, segments: b.segments as object, markets: b.markets as object, match: b.match as object, rules: b.rules as object, createdById: u.id, shared: ["SHARED", "GROUP"].includes(b.scope) } });
    await this.audit.log(u, "ratecard.created", { entityType: "RateCard", entityId: c.id, details: { kind: c.kind, name: c.name, lines: b.lines.length } });
    return c;
  }

  private async checkRefs(u: AuthUser, b: { kind: string; scope?: string; companyId?: string | null; bidId?: string | null; service?: string | null; lines?: { unit?: string }[] }) {
    const own = readRateKey(b.service);
    if (own) {
      const on = await this.cat.enabled(this.tid(u)); if (!on.some((e) => e.key === own.service && e.kind === "SERVICE") || (own.product && !on.some((e) => e.key === own.product && e.kind === "PRODUCT"))) throw new BadRequestException("Choose a service of your catalogue");
      if (b.lines?.some((l) => !l.unit?.trim())) throw new BadRequestException("Every price needs a unit, for example Month, Hour or Project");
    }
    if (b.companyId) {
      const co = await this.prisma.company.findFirst({ where: { id: b.companyId, tenantId: this.tid(u) } });
      if (!co) throw new BadRequestException("Company not found");
      if (b.kind === "VENDOR" && co.type === "CLIENT") throw new BadRequestException("Vendor rate cards belong to vendors");
    }
    if (b.kind === "VENDOR" && !b.companyId) throw new BadRequestException({ message: "Choose the vendor", fields: [{ path: "companyId", message: "Required" }] });
    if (b.kind === "CLIENT" && b.scope === "INDIVIDUAL" && !b.companyId) throw new BadRequestException({ message: "Choose the client", fields: [{ path: "companyId", message: "Required" }] });
    if (b.scope === "PROJECT" && !(b.bidId && (await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: b.bidId }) })))) throw new BadRequestException("Choose the bid for a project-specific card");
  }

  /** Editing an approved card starts a new draft version; the approved version keeps applying until the new one is approved. */
  @Put(":id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const c = await this.card(u, id);
    this.edit(u, c.kind);
    const b = parseChanges(card.omit({ kind: true }).partial(), body);
    await this.checkRefs(u, { kind: c.kind, scope: b.scope ?? c.scope, companyId: b.companyId !== undefined ? b.companyId : c.companyId, bidId: b.bidId !== undefined ? b.bidId : c.bidId, service: b.service !== undefined ? b.service : b.lines ? c.service : null, lines: b.lines });
    if (b.sourceFileId && b.sourceFileId !== c.sourceFileId) await this.files.ownIds(u, "ratecard", [b.sourceFileId]);
    // The order between cards is no price: it changes nothing that was approved.
    const newVersion = (c.status === "APPROVED" || c.status === "EXPIRED") && Object.keys(b).some((k) => k !== "priority");
    const updated = await this.prisma.rateCard.update({ where: { id }, data: { ...b, ...(b.lines ? { lines: b.lines as object } : {}), ...(b.segments ? { segments: b.segments as object } : {}), ...(b.markets ? { markets: b.markets as object } : {}), ...(b.match ? { match: b.match as object } : {}), ...(b.rules ? { rules: b.rules as object } : {}), ...(b.scope ? { shared: ["SHARED", "GROUP"].includes(b.scope) } : {}), ...(newVersion ? { status: "DRAFT", version: c.version + 1, approvedAt: null, approvedById: null } : c.status === "PENDING" ? { status: "DRAFT" } : {}) } });
    await this.audit.log(u, "ratecard.updated", { entityType: "RateCard", entityId: id, details: { version: updated.version, fields: Object.keys(b) } });
    return this.get(u, id);
  }

  @Post(":id/submit")
  async submit(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.card(u, id);
    this.edit(u, c.kind);
    if (c.status !== "DRAFT") throw new BadRequestException("Only drafts can be submitted");
    if (!(c.lines as unknown[]).length && !(c.segments as unknown[]).length) throw new BadRequestException("Add at least one rate");
    await this.prisma.rateCard.update({ where: { id }, data: { status: "PENDING" } });
    await this.audit.log(u, "ratecard.submitted", { entityType: "RateCard", entityId: id });
    return this.get(u, id);
  }

  @Post(":id/approve")
  async approve(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const c = await this.card(u, id);
    if (!can(u, "rate_cards", "full")) throw new ForbiddenException("Approving rate cards needs full access");
    const { acknowledgeConflicts, reject, note } = parse(z.object({ acknowledgeConflicts: z.boolean().default(false), reject: z.boolean().default(false), note: z.string().max(1000).optional() }), body ?? {});
    if (!["PENDING", "DRAFT"].includes(c.status)) throw new BadRequestException("Nothing to approve");
    if (reject) {
      await this.prisma.rateCard.update({ where: { id }, data: { status: "DRAFT" } });
      await this.audit.log(u, "ratecard.returned", { entityType: "RateCard", entityId: id, details: { note } });
      return this.get(u, id);
    }
    const conflicts = detectConflicts(c.lines as unknown as RateLine[]);
    if (conflicts.length && !acknowledgeConflicts) throw new BadRequestException({ message: `${conflicts.length} conflicting or duplicate slabs need review before approval`, conflicts });
    const versions = [...(c.versions as object[]), versionOf(c, c.version, { approvedById: u.id, note: note ?? null })];
    await this.prisma.rateCard.update({ where: { id }, data: { status: "APPROVED", approvedAt: new Date(), approvedById: u.id, versions: versions as object } });
    await this.audit.log(u, "ratecard.approved", { entityType: "RateCard", entityId: id, details: { version: c.version, conflictsAcknowledged: conflicts.length } });
    return this.get(u, id);
  }

  @Post(":id/rollback")
  async rollback(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const c = await this.card(u, id);
    if (!can(u, "rate_cards", "full")) throw new ForbiddenException("Rolling back needs full access");
    const { version } = parse(z.object({ version: z.number().int() }), body);
    const v = (c.versions as { version: number; lines: object; segments?: object; markets?: object; match?: object; rules?: object; basis?: string; minimumCharge?: string | null; sourceFileId?: string | null }[]).find((x) => x.version === version);
    if (!v) throw new NotFoundException("Version not found");
    const next = c.version + 1; const back = { lines: v.lines, segments: v.segments ?? [], markets: v.markets ?? [], match: v.match ?? {}, rules: v.rules ?? [], basis: v.basis ?? "SELLING", ...(v.sourceFileId !== undefined ? { sourceFileId: v.sourceFileId } : {}), ...(v.minimumCharge !== undefined ? { minimumCharge: v.minimumCharge } : {}) };
    await this.prisma.rateCard.update({ where: { id }, data: { ...back, version: next, status: "APPROVED", approvedAt: new Date(), approvedById: u.id, versions: [...(c.versions as object[]), { version: next, currency: c.currency, minimumCharge: c.minimumCharge?.toString() ?? null, ...back, approvedAt: new Date(), approvedById: u.id, note: `Rolled back to v${version}` }] as object } });
    await this.audit.log(u, "ratecard.rolled_back", { entityType: "RateCard", entityId: id, details: { to: version, newVersion: next } });
    return this.get(u, id);
  }

  @Post(":id/duplicate")
  async duplicate(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.card(u, id);
    this.edit(u, c.kind);
    const d = await this.prisma.rateCard.create({ data: { tenantId: c.tenantId, kind: c.kind, name: `${c.name} (copy)`.slice(0, 120), scope: c.scope, companyId: c.companyId, bidId: c.bidId, shared: c.shared, syncMode: c.syncMode, service: c.service, parentId: c.id, currency: c.currency, validFrom: c.validFrom, validTo: c.validTo, minimumCharge: c.minimumCharge, terms: c.terms, lines: c.lines as object, segments: c.segments as object, markets: c.markets as object, match: c.match as object, rules: c.rules as object, basis: c.basis, priority: c.priority, sourceFileId: c.sourceFileId, missingRule: c.missingRule, createdById: u.id } });
    await this.audit.log(u, "ratecard.duplicated", { entityType: "RateCard", entityId: d.id, details: { from: id } });
    return d;
  }

  /** Switched off: the card stays with its history and prices nothing new. Bids that used it keep their prices. */
  @Post(":id/active")
  async active(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const c = await this.card(u, id); this.edit(u, c.kind);
    if (!can(u, "rate_cards", "full")) throw new ForbiddenException("Switching a rate card on or off needs full access");
    const { active } = parse(z.object({ active: z.boolean() }), body);
    if (active && c.validTo && c.validTo < new Date()) throw new BadRequestException("This card has expired. Give it a new end date and have it approved first.");
    if (c.active !== active) { await this.prisma.rateCard.update({ where: { id }, data: { active } }); await this.audit.log(u, active ? "ratecard.activated" : "ratecard.deactivated", { entityType: "RateCard", entityId: id }); }
    return this.get(u, id);
  }

  /** What changed between two versions. "0" is the version being edited now. */
  @Get(":id/compare")
  async compare(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("from") from = "0", @Query("to") to = "0") {
    const c = await this.card(u, id); type V = { version: number; lines: RateLine[]; segments?: RateSegment[]; rules?: CardRule[]; minimumCharge?: string | null };
    const of = (n: string): V => { const v = Number(n) ? (c.versions as unknown as V[]).find((x) => x.version === Number(n)) : ({ version: c.version, lines: c.lines, segments: c.segments, rules: c.rules, minimumCharge: c.minimumCharge?.toString() ?? null } as unknown as V); if (!v) throw new NotFoundException("Version not found"); return v; };
    const a = of(from), b = of(to); const span = (x?: number | null, y?: number | null) => (x == null && y == null ? "" : `${x ?? ""}-${y ?? ""}`);
    const flat = (v: V) => new Map<string, string>([
      ...v.lines.map((l): [string, string] => [[l.country ? countryByCode(l.country)?.name ?? l.country : l.region, l.audience, l.methodology ?? l.component, span(l.loiMin, l.loiMax) && `LOI ${span(l.loiMin, l.loiMax)}`, span(l.irMin, l.irMax) && `IR ${span(l.irMin, l.irMax)}%`, span(l.minQty, l.maxQty) && `Quantity ${span(l.minQty, l.maxQty)}`].filter(Boolean).join(", ") || "All", String(l.rate)]),
      ...(v.segments ?? []).flatMap((x) => x.rates.flatMap((r, i) => r.flatMap((p, j): [string, string][] => (p == null ? [] : [[`${segmentLabel(x)}, LOI ${x.loi[i].join("-")}, IR ${x.ir[j].join("-")}%`, String(p)]])))),
      ...(v.rules ?? []).map((r): [string, string] => [`Rule: ${r.label}`, `${r.kind === "DISCOUNT" ? "-" : ""}${r.amount} ${RULE_PER[r.per]}`]), ...(v.minimumCharge ? [["Minimum charge", v.minimumCharge] as [string, string]] : []),
    ]);
    const x = flat(a), y = flat(b); const rows = [...new Set([...x.keys(), ...y.keys()])].filter((k) => x.get(k) !== y.get(k)).map((k) => { const p = x.get(k) ?? null, q = y.get(k) ?? null; const n = Number(p), m = Number(q); return { what: k, before: p, after: q, percent: p !== null && q !== null && n && Number.isFinite(m) ? Math.round(((m - n) / n) * 1000) / 10 : null }; });
    return { from: a.version, to: b.version, changes: rows.length, rows: rows.slice(0, 1000) };
  }

  @Post(":id/archive")
  async archive(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    this.edit(u, (await this.card(u, id)).kind);
    await this.records.one(u, "rate_card", id, true);
    return { ok: true };
  }

  /** Impact preview and bulk assignment of shared cards to clients or a client group. */
  @Post(":id/assign")
  async assign(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const c = await this.card(u, id);
    this.edit(u, c.kind);
    if (c.kind !== "CLIENT" || !["SHARED", "GROUP"].includes(c.scope)) throw new BadRequestException("Only shared or group client cards are assigned");
    const b = parse(z.object({ clientIds: z.array(z.string()).max(5000).default([]), clientGroup: z.string().max(80).optional(), remove: z.boolean().default(false), preview: z.boolean().default(false), syncMode: z.enum(["LOCKED", "LINKED", "COPY"]).optional() }), body);
    const clients = await this.prisma.company.findMany({ where: { tenantId: this.tid(u), id: { in: b.clientIds }, type: { in: ["CLIENT", "BOTH"] } }, select: { id: true, name: true } });
    const activeBids = await this.prisma.bid.count({ where: { tenantId: this.tid(u), archivedAt: null, clientId: { in: clients.map((x) => x.id) }, status: { in: ["draft", "under_analysis", "procurement_pending", "quotation_prepared"] } } });
    if (b.preview) return { clients: clients.length, clientGroup: b.clientGroup ?? null, openBidsAffected: activeBids, note: "Quotations already approved or sent keep their pricing snapshot." };
    if (b.remove) {
      await this.prisma.rateCardAssignment.deleteMany({ where: { rateCardId: id, OR: [{ clientId: { in: clients.map((x) => x.id) } }, ...(b.clientGroup ? [{ clientGroup: b.clientGroup }] : [])] } });
    } else if ((b.syncMode ?? c.syncMode) === "COPY") {
      // Independent copies: each client gets its own editable card
      for (const cl of clients) await this.prisma.rateCard.create({ data: { tenantId: c.tenantId, kind: "CLIENT", name: `${c.name} for ${cl.name}`.slice(0, 120), scope: "INDIVIDUAL", companyId: cl.id, parentId: c.id, syncMode: "COPY", service: c.service, currency: c.currency, validFrom: c.validFrom, validTo: c.validTo, minimumCharge: c.minimumCharge, terms: c.terms, lines: (activeLines(c)?.lines ?? c.lines) as object, segments: (activeLines(c)?.segments ?? c.segments) as object, markets: (activeLines(c)?.markets ?? c.markets) as object, match: (activeLines(c)?.match ?? c.match) as object, rules: (activeLines(c)?.rules ?? c.rules) as object, basis: activeLines(c)?.basis ?? c.basis, priority: c.priority, missingRule: c.missingRule, createdById: u.id } });
    } else {
      for (const cl of clients) await this.prisma.rateCardAssignment.upsert({ where: { rateCardId_clientId: { rateCardId: id, clientId: cl.id } }, create: { tenantId: c.tenantId, rateCardId: id, clientId: cl.id }, update: {} });
      if (b.clientGroup && !(await this.prisma.rateCardAssignment.findFirst({ where: { rateCardId: id, clientGroup: b.clientGroup } }))) await this.prisma.rateCardAssignment.create({ data: { tenantId: c.tenantId, rateCardId: id, clientGroup: b.clientGroup } });
    }
    if (b.syncMode) await this.prisma.rateCard.update({ where: { id }, data: { syncMode: b.syncMode } });
    await this.audit.log(u, b.remove ? "ratecard.unassigned" : "ratecard.assigned", { entityType: "RateCard", entityId: id, details: { clients: clients.length, clientGroup: b.clientGroup, mode: b.syncMode ?? c.syncMode } });
    return this.get(u, id);
  }

  /** Client-specific override of one line on a linked shared card. */
  @Post(":id/override")
  async override(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const c = await this.card(u, id);
    this.edit(u, c.kind);
    const b = parse(z.object({ clientId: z.string(), lineId: z.string(), rate: z.string().regex(/^\d+(\.\d+)?$/).nullable() }), body);
    const a = c.assignments.find((x) => x.clientId === b.clientId);
    if (!a) throw new BadRequestException("Assign the card to this client first");
    const o = { ...(a.overrides as Record<string, string>) };
    if (b.rate === null) delete o[b.lineId]; else o[b.lineId] = b.rate;
    await this.prisma.rateCardAssignment.update({ where: { id: a.id }, data: { overrides: o } });
    await this.audit.log(u, "ratecard.override", { entityType: "RateCard", entityId: id, details: b });
    return this.get(u, id);
  }

  /** Reads a price list for all surveys. Nothing is saved until the person has seen it. */
  @Post("import")
  async import(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind: z.enum(["CLIENT", "VENDOR"]), ...upload }), body);
    this.edit(u, b.kind);
    return { segments: [], markets: [], ...(await this.seg.readList(b.name, b.dataBase64, null, b.columns, b.rows)), source: b.name };
  }

  /** Reads a segment-wise rate card (HTML, Excel or CSV), whole or for one segment. Nothing is saved until the person confirms. */
  @Post("import-segments")
  async importSegments(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind: z.enum(["CLIENT", "VENDOR"]), ...upload, target: z.object({ panel: z.string().trim().min(1).max(80), name: z.string().trim().min(1).max(120) }).optional() }), body);
    this.edit(u, b.kind);
    const r = await this.seg.read(b.name, b.dataBase64, b.target, b.rows);
    if (r.segments.length > 500) throw new BadRequestException("A rate card can hold at most 500 segments");
    return { ...r, errors: r.errors.slice(0, 200), source: b.name };
  }

  /** Puts uploaded or edited segments into a card. The others stay as they are. An approved card gets a new draft version. */
  @Post(":id/segments")
  async putSegments(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const c = await this.card(u, id);
    this.edit(u, c.kind);
    const b = parse(z.object({ segments: segments.default([]), markets: markets.optional(), remove: z.array(z.string().max(140)).max(500).default([]), source: z.string().max(200).nullish(), sourceFileId: z.string().max(60).nullish() }), body);
    const now = new Date().toISOString(); const have = c.segments as unknown as RateSegment[];
    const fresh = new Map(b.segments.map((s) => [s.id, { ...s, source: b.source ?? s.source ?? null, updatedAt: now }]));
    const next = [...have.filter((s) => !b.remove.includes(s.id)).map((s) => { const f = fresh.get(s.id); fresh.delete(s.id); return f ? { ...f, feasibility: f.feasibility ?? (b.source ? s.feasibility : null), difficulty: f.difficulty ?? s.difficulty } : s; }), ...fresh.values()];
    const saved = await this.update(u, id, { segments: next, ...(b.markets ? { markets: b.markets } : {}), ...(b.sourceFileId ? { sourceFileId: b.sourceFileId } : {}) });
    await this.audit.log(u, "ratecard.segments", { entityType: "RateCard", entityId: id, details: { changed: b.segments.map(segmentLabel).slice(0, 200), removed: b.remove, source: b.source ?? undefined } });
    return saved;
  }

  /** The segment tables in the upload format: the whole card or one segment. Doubles as the template. */
  @Get(":id/segments.xlsx")
  async segmentFile(@CurrentUser() u: AuthUser, @Param("id") id: string, @Res() res: Response, @Query("segment") segment?: string) {
    const c = await this.card(u, id);
    const list = (c.segments as unknown as RateSegment[]).filter((s) => !segment || s.id === segment);
    if (!list.length) throw new NotFoundException("Segment not found");
    const buf = await this.seg.write(list, segment ? [] : (c.markets as unknown as RateMarket[]));
    await this.audit.log(u, "ratecard.exported", { entityType: "RateCard", entityId: id, details: { segment } });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(segment ? list[0].name : c.name)}.xlsx"`);
    res.send(buf);
  }

  @Get(":id/export.xlsx")
  async export(@CurrentUser() u: AuthUser, @Param("id") id: string, @Res() res: Response) {
    const c = await this.card(u, id);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Rates");
    if (c.service) { const cols = listColumns(c.service); ws.columns = cols.map((x) => ({ header: x.label, width: 18 })); for (const l of c.lines as unknown as RateLine[]) ws.addRow(cols.map((x) => (x.k === "rate" ? Number(l.rate) : l[x.k] ?? null))); }
    else ws.columns = ["Country", "Region", "Audience", "Component", "Methodology", "LOI min", "LOI max", "IR min", "IR max", "Min qty", "Max qty", "Rate", "Unit", "Note"].map((h) => ({ header: h, width: 14 }));
    if (!c.service) for (const l of c.lines as unknown as RateLine[]) ws.addRow([l.country, l.region, l.audience, l.component, l.methodology, l.loiMin, l.loiMax, l.irMin, l.irMax, l.minQty, l.maxQty, Number(l.rate), l.unit, l.note]);
    ws.getRow(1).font = { bold: true };
    await this.audit.log(u, "ratecard.exported", { entityType: "RateCard", entityId: id });
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    res.setHeader("Content-Disposition", `attachment; filename="${encodeURIComponent(c.name)} v${c.version}.xlsx"`);
    res.send(Buffer.from(await wb.xlsx.writeBuffer()));
  }

  /** Rate suggestions for every country of a bid: client selling rate and the best vendor purchase rate. */
  @Get("suggest/:bidId")
  async suggest(@CurrentUser() u: AuthUser, @Param("bidId") bidId: string, @Query("mode") mode: PricingMode = "hybrid") {
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id: bidId }), include: { countries: true } });
    if (!bid) throw new NotFoundException("Bid not found");
    const t = await this.prisma.tenant.findUniqueOrThrow({ where: { id: this.tid(u) } });
    const pricingMode = (["strict", "hybrid", "judgment"].includes(mode) ? mode : ((t.settings as { pricingMode?: PricingMode }).pricingMode ?? "hybrid")) as PricingMode;
    const facts = await this.seg.facts(this.tid(u), bid.clientId, bid.id);
    const clientCards = can(u, "view_selling") ? await this.svc.clientCards(this.tid(u), bid.clientId, bid.id) : [];
    const vendorCards = can(u, "view_costs") ? await this.svc.vendorCards(this.tid(u)) : [];
    const vendors = new Map((await this.prisma.company.findMany({ where: { id: { in: vendorCards.map((v) => v.vendorId).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((v) => [v.id, v.name]));
    return {
      mode: pricingMode, currency: bid.currency, clientCards: clientCards.map((c) => ({ id: c.id, name: c.name, scope: c.scope, version: c.version, currency: c.currency })),
      countries: bid.countries.flatMap((bc) => specParts(bc.country, bc.values as Record<string, unknown>, bid.category).map((part) => {
        const q = { ...priceQuery(part), ...(bid.category === "other" ? { component: "other" } : {}), facts: { ...facts, methodology: String(part.values.methodology ?? "") || null } };
        const selling = clientCards.length ? this.seg.hit(clientCards, q, pricingMode) : null;
        const costs = vendorCards.map((vc) => ({ vc, m: this.seg.hit([vc], q) })).filter((x) => x.m).sort((a, b) => Number(a.m!.rate) - Number(b.m!.rate));
        return {
          country: bc.country, group: part.group || null, groupName: part.values.groupName ? String(part.values.groupName) : null, unit: formatOf(part.values, part.part).unit[1], sampleSize: q.qty ?? 0, query: priceQuery(part),
          selling: selling ? { rate: selling.rate, currency: selling.currency, source: selling.source, estimated: selling.estimated, explanation: selling.explanation, scope: selling.scope } : null,
          cost: costs[0] ? { rate: costs[0].m!.rate, currency: costs[0].m!.currency, vendor: vendors.get(costs[0].vc.vendorId ?? "") ?? "Vendor", source: costs[0].m!.source, estimated: costs[0].m!.estimated, explanation: costs[0].m!.explanation } : null,
        };
      })),
    };
  }
}
