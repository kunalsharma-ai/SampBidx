import { OwnershipService } from "../ops/ownership.guard";
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, NotFoundException, Param, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import Decimal from "decimal.js";
import { CATALOG_KINDS, countryByCode, evaluateIndustry, feasibility, FIELD_TYPES, parseCsv, tierPrice, validateIndustryDef, type IndustryDef, type PriceTier } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { bidWhere } from "../common/scope";

const field = z.object({
  key: z.string().max(40), label: z.string().min(1).max(80), type: z.enum(FIELD_TYPES), required: z.boolean().optional(), unit: z.string().max(20).optional(), options: z.array(z.string().max(80)).max(50).optional(),
  min: z.number().optional(), max: z.number().optional(), help: z.string().max(200).optional(), showIf: z.object({ field: z.string().max(40), equals: z.union([z.string(), z.number(), z.boolean()]) }).nullish(),
  formula: z.string().max(300).optional(), columns: z.array(z.object({ key: z.string().max(40), label: z.string().max(60), type: z.enum(["text", "number"]) })).max(12).optional(), subcategory: z.string().max(60).optional(),
});
const definition = z.object({ fields: z.array(field).max(80), subcategories: z.array(z.string().max(60)).max(30).optional(), pricingFormula: z.string().max(300).nullish(), quotationColumns: z.array(z.string().max(40)).max(20).optional(), units: z.array(z.string().max(20)).max(20).optional(), approvalThreshold: z.number().nullish() });
const money = z.union([z.string(), z.number()]).transform((v) => String(v)).refine((v) => /^\d+(\.\d{1,4})?$/.test(v), "Enter a valid amount");
const item = z.object({
  kind: z.enum(CATALOG_KINDS), sku: z.string().trim().min(1).max(60), name: z.string().trim().min(2).max(200), category: z.string().max(80).nullish(), unit: z.string().max(30).default("unit"), description: z.string().max(5000).nullish(),
  specs: z.record(z.string(), z.string().max(500)).default({}), imageIds: z.array(z.string().uuid()).max(10).default([]), currency: z.string().length(3).default("USD"), costPrice: money.nullish(), sellingPrice: money,
  tiers: z.array(z.object({ minQty: z.number().int().min(1), price: money })).max(20).default([]), supplierPrices: z.array(z.object({ vendorId: z.string().uuid().nullish(), vendorName: z.string().max(120), price: money, leadDays: z.number().int().min(0).max(365).nullish() })).max(20).default([]),
  stock: z.number().int().min(0).nullish(), leadTimeDays: z.number().int().min(0).max(3650).nullish(), warranty: z.string().max(120).nullish(), taxClass: z.string().max(60).nullish(), discountPct: z.number().min(0).max(100).nullish(), billingCycle: z.enum(["MONTHLY", "QUARTERLY", "YEARLY"]).nullish(),
  components: z.array(z.object({ itemId: z.string().uuid(), qty: z.number().int().min(1) })).max(30).default([]), customFields: z.record(z.string(), z.string().max(500)).default({}),
});

@Controller()
export class StudioController {
  constructor(private prisma: PrismaService, private audit: AuditService, private own: OwnershipService) {}
  private tid(u: AuthUser) { return u.tenantId as string; }

  // ---------------------------------------------------------------- Industry studio
  @RequireFeature("industry_studio", "view")
  @Get("industries")
  async industries(@CurrentUser() u: AuthUser, @Query("all") all?: string) {
    return this.prisma.industryConfig.findMany({ where: { tenantId: this.tid(u), archivedAt: null, ...(all ? {} : {}) }, orderBy: { name: "asc" } });
  }

  /** Published industries for bid forms. Anyone who can work on bids can read them. */
  @RequireFeature("bids", "view")
  @Get("industries/published")
  async published(@CurrentUser() u: AuthUser) {
    return this.prisma.industryConfig.findMany({ where: { tenantId: this.tid(u), archivedAt: null, status: "PUBLISHED" }, select: { id: true, key: true, name: true, description: true, definition: true, version: true }, orderBy: { name: "asc" } });
  }

  @RequireFeature("industry_studio", "edit")
  @Post("industries")
  async createIndustry(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ key: z.string().regex(/^[a-z][a-z0-9_]{1,39}$/, "Use lowercase letters, digits and underscores"), name: z.string().trim().min(2).max(80), description: z.string().max(500).nullish(), definition: definition.default({ fields: [] }) }), body);
    if (await this.prisma.industryConfig.findFirst({ where: { tenantId: this.tid(u), key: b.key } })) throw new ConflictException("An industry with this key exists");
    const r = await this.prisma.industryConfig.create({ data: { tenantId: this.tid(u), key: b.key, name: b.name, description: b.description, definition: b.definition as object, createdById: u.id } });
    await this.audit.log(u, "industry.create", { entityType: "industry", entityId: r.id });
    return r;
  }

  @RequireFeature("industry_studio", "edit")
  @Put("industries/:id")
  async updateIndustry(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ name: z.string().trim().min(2).max(80), description: z.string().max(500).nullish(), definition }), body);
    const r = await this.prisma.industryConfig.findFirst({ where: { id, tenantId: this.tid(u), archivedAt: null } });
    if (!r) throw new NotFoundException("Industry not found");
    // Editing a published industry creates a new draft version; the published one stays in history.
    const versions = r.status === "PUBLISHED" ? [...(r.versions as object[]), { version: r.version, definition: r.definition, at: r.updatedAt }] : r.versions;
    return this.prisma.industryConfig.update({ where: { id }, data: { name: b.name, description: b.description, definition: b.definition as object, status: "DRAFT", version: r.status === "PUBLISHED" ? r.version + 1 : r.version, versions: versions as object[] } });
  }

  @RequireFeature("industry_studio", "full")
  @Post("industries/:id/publish")
  async publish(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const r = await this.prisma.industryConfig.findFirst({ where: { id, tenantId: this.tid(u), archivedAt: null } });
    if (!r) throw new NotFoundException("Industry not found");
    const errs = validateIndustryDef(r.definition as unknown as IndustryDef);
    if (errs.length) throw new BadRequestException({ message: errs[0], errors: errs });
    const p = await this.prisma.industryConfig.update({ where: { id }, data: { status: "PUBLISHED" } });
    await this.audit.log(u, "industry.publish", { entityType: "industry", entityId: id, details: { version: r.version } });
    return p;
  }

  @RequireFeature("industry_studio", "full")
  @Post("industries/:id/archive")
  async archiveIndustry(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const r = await this.prisma.industryConfig.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!r) throw new NotFoundException("Industry not found");
    await this.prisma.industryConfig.update({ where: { id }, data: { archivedAt: new Date() } });
    return { ok: true };
  }

  @RequireFeature("industry_studio", "view")
  @Post("industries/preview")
  preview(@Body() body: unknown) {
    const b = parse(z.object({ definition, values: z.record(z.string(), z.unknown()).default({}), quantity: z.number().min(0).default(1) }), body);
    const d = b.definition as unknown as IndustryDef;
    return { problems: validateIndustryDef(d), ...evaluateIndustry(d, b.values, b.quantity) };
  }

  /** Saves industry field values on a bid, validated against the published definition. */
  @RequireFeature("bids", "edit")
  @Put("bids/:id/industry")
  async bidIndustry(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ industryId: z.string().uuid(), values: z.record(z.string(), z.unknown()), quantity: z.number().min(0).default(1) }), body);
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }) });
    if (!bid) throw new NotFoundException("Bid not found");
    await this.own.assertBid(u, id);
    const ind = await this.prisma.industryConfig.findFirst({ where: { id: b.industryId, tenantId: this.tid(u), status: "PUBLISHED", archivedAt: null } });
    if (!ind) throw new NotFoundException("Published industry not found");
    const r = evaluateIndustry(ind.definition as unknown as IndustryDef, b.values, b.quantity);
    if (r.errors.length) throw new BadRequestException({ message: r.errors[0].message, fields: r.errors.map((e) => ({ path: e.field, message: e.message })) });
    const spec = { ...(bid.masterSpec as object), industryConfig: { id: ind.id, key: ind.key, version: ind.version, values: r.values, quantity: b.quantity, price: can(u, "view_selling") ? r.price : null } };
    await this.prisma.bid.update({ where: { id }, data: { industry: ind.name, masterSpec: spec as object } });
    await this.audit.log(u, "bid.industry_values", { entityType: "bid", entityId: id, details: { industry: ind.key } });
    return { ...r, price: can(u, "view_selling") ? r.price : null };
  }

  // ---------------------------------------------------------------- Catalog
  private redact(u: AuthUser, i: { costPrice: Decimal | null; supplierPrices: unknown; sellingPrice: Decimal; [k: string]: unknown }) {
    const costs = can(u, "view_costs"), sell = can(u, "view_selling");
    return { ...i, costPrice: costs ? i.costPrice?.toString() ?? null : null, supplierPrices: costs ? i.supplierPrices : [], sellingPrice: sell ? i.sellingPrice.toString() : null, tiers: sell ? i.tiers : [], priceHistory: sell ? i.priceHistory : [], margin: costs && can(u, "view_margins") && i.costPrice && Number(i.sellingPrice) > 0 ? new Decimal(i.sellingPrice).minus(i.costPrice).div(i.sellingPrice).times(100).toFixed(1) : null };
  }

  @RequireFeature("catalog", "view")
  @Get("catalog")
  async catalog(@CurrentUser() u: AuthUser, @Query("q") q?: string, @Query("kind") kind?: string, @Query("category") category?: string, @Query("inactive") inactive?: string) {
    const rows = await this.prisma.catalogItem.findMany({ where: { tenantId: this.tid(u), ...(inactive ? {} : { active: true }), ...(kind ? { kind } : {}), ...(category ? { category } : {}), ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { sku: { contains: q, mode: "insensitive" } }] } : {}) }, orderBy: [{ category: "asc" }, { name: "asc" }], take: 1000 });
    const cats = await this.prisma.catalogItem.findMany({ where: { tenantId: this.tid(u) }, distinct: ["category"], select: { category: true } });
    return { items: rows.map((r) => this.redact(u, r)), categories: cats.map((c) => c.category).filter(Boolean), canCosts: can(u, "view_costs") };
  }

  private async checkComponents(u: AuthUser, comps: { itemId: string }[]) {
    if (!comps.length) return;
    const n = await this.prisma.catalogItem.count({ where: { tenantId: this.tid(u), id: { in: comps.map((c) => c.itemId) } } });
    if (n !== new Set(comps.map((c) => c.itemId)).size) throw new BadRequestException("A bundle component was not found");
  }

  @RequireFeature("catalog", "edit")
  @Post("catalog")
  async createItem(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(item, body);
    if ((b.costPrice || b.supplierPrices.length) && !can(u, "view_costs")) throw new ForbiddenException("You cannot enter purchase costs");
    await this.checkComponents(u, b.components);
    if (await this.prisma.catalogItem.findFirst({ where: { tenantId: this.tid(u), sku: b.sku } })) throw new ConflictException("This SKU exists");
    const r = await this.prisma.catalogItem.create({ data: { ...b, tenantId: this.tid(u), costPrice: b.costPrice ?? null, discountPct: b.discountPct ?? null, priceHistory: [{ version: 1, sellingPrice: b.sellingPrice, at: new Date().toISOString(), by: u.name }] } });
    await this.audit.log(u, "catalog.create", { entityType: "catalog", entityId: r.id });
    return this.redact(u, r);
  }

  @RequireFeature("catalog", "edit")
  @Put("catalog/:id")
  async updateItem(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(item.extend({ active: z.boolean().default(true) }), body);
    const r = await this.prisma.catalogItem.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!r) throw new NotFoundException("Item not found");
    const costs = can(u, "view_costs");
    await this.checkComponents(u, b.components.filter((c) => c.itemId !== id));
    if (b.components.some((c) => c.itemId === id)) throw new BadRequestException("A bundle cannot contain itself");
    const priceChanged = r.sellingPrice.toString() !== new Decimal(b.sellingPrice).toString() || JSON.stringify(r.tiers) !== JSON.stringify(b.tiers);
    const history = priceChanged ? [...(r.priceHistory as object[]), { version: r.version + 1, sellingPrice: b.sellingPrice, tiers: b.tiers, at: new Date().toISOString(), by: u.name }] : (r.priceHistory as object[]);
    const n = await this.prisma.catalogItem.update({ where: { id }, data: { ...b, costPrice: costs ? b.costPrice ?? null : r.costPrice, supplierPrices: costs ? b.supplierPrices : (r.supplierPrices as object[]), discountPct: b.discountPct ?? null, version: priceChanged ? r.version + 1 : r.version, priceHistory: history } });
    await this.audit.log(u, "catalog.update", { entityType: "catalog", entityId: id, details: { priceChanged } });
    return this.redact(u, n);
  }

  @RequireFeature("catalog", "view")
  @Get("catalog/:id/price")
  async price(@CurrentUser() u: AuthUser, @Param("id") id: string, @Query("qty") qty = "1") {
    if (!can(u, "view_selling")) throw new ForbiddenException("Selling prices are hidden for you");
    const r = await this.prisma.catalogItem.findFirst({ where: { id, tenantId: this.tid(u) } });
    if (!r) throw new NotFoundException("Item not found");
    const q = Math.max(1, Math.floor(Number(qty) || 1));
    const p = tierPrice(r.sellingPrice.toString(), r.tiers as unknown as PriceTier[], q);
    const disc = r.discountPct ? new Decimal(p.total).times(new Decimal(100).minus(r.discountPct)).div(100).toFixed(2) : p.total;
    return { ...p, discountedTotal: disc, currency: r.currency, unitLabel: r.unit, cost: can(u, "view_costs") && r.costPrice ? r.costPrice.times(q).toFixed(2) : null };
  }

  @RequireFeature("catalog", "edit")
  @Post("catalog/import")
  async importCsv(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ csv: z.string().min(1).max(2_000_000), dryRun: z.boolean().default(true) }), body);
    const rows = parseCsv(b.csv);
    if (rows.length < 2) throw new BadRequestException("The file needs a header row and at least one item");
    const head = rows[0].map((h) => h.trim().toLowerCase());
    const col = (r: string[], k: string) => { const i = head.indexOf(k); return i >= 0 ? (r[i] ?? "").trim() : ""; };
    const errors: { row: number; message: string }[] = [];
    const items: z.infer<typeof item>[] = [];
    rows.slice(1).forEach((r, n) => {
      if (r.every((x) => !x.trim())) return;
      const raw = { kind: (col(r, "kind") || "PRODUCT").toUpperCase(), sku: col(r, "sku"), name: col(r, "name"), category: col(r, "category") || null, unit: col(r, "unit") || "unit", currency: (col(r, "currency") || "USD").toUpperCase(), sellingPrice: col(r, "sellingprice") || col(r, "selling_price"), costPrice: col(r, "costprice") || col(r, "cost_price") || null, stock: col(r, "stock") ? Number(col(r, "stock")) : null, leadTimeDays: col(r, "leadtimedays") ? Number(col(r, "leadtimedays")) : null, taxClass: col(r, "taxclass") || null, description: col(r, "description") || null };
      const p = item.safeParse(raw);
      if (!p.success) errors.push({ row: n + 2, message: p.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") });
      else items.push(p.data);
    });
    if (items.some((i) => i.costPrice) && !can(u, "view_costs")) throw new ForbiddenException("The file has cost prices you cannot enter");
    if (b.dryRun || errors.length) return { valid: items.length, errors, imported: 0 };
    let created = 0, updated = 0;
    for (const i of items) {
      const ex = await this.prisma.catalogItem.findFirst({ where: { tenantId: this.tid(u), sku: i.sku } });
      if (ex) { await this.prisma.catalogItem.update({ where: { id: ex.id }, data: { name: i.name, kind: i.kind, category: i.category, unit: i.unit, currency: i.currency, sellingPrice: i.sellingPrice, costPrice: i.costPrice ?? ex.costPrice, stock: i.stock, leadTimeDays: i.leadTimeDays, taxClass: i.taxClass, description: i.description, version: ex.sellingPrice.toString() !== new Decimal(i.sellingPrice).toString() ? ex.version + 1 : ex.version, priceHistory: [...(ex.priceHistory as object[]), ...(ex.sellingPrice.toString() !== new Decimal(i.sellingPrice).toString() ? [{ version: ex.version + 1, sellingPrice: i.sellingPrice, at: new Date().toISOString(), by: `${u.name} (import)` }] : [])] } }); updated++; }
      else { await this.prisma.catalogItem.create({ data: { ...i, tenantId: this.tid(u), costPrice: i.costPrice ?? null, discountPct: null, priceHistory: [{ version: 1, sellingPrice: i.sellingPrice, at: new Date().toISOString(), by: `${u.name} (import)` }] } }); created++; }
    }
    await this.audit.log(u, "catalog.import", { details: { created, updated } });
    return { valid: items.length, errors: [], imported: created + updated, created, updated };
  }

  @RequireFeature("catalog", "view")
  @Get("catalog-export")
  async exportCsv(@CurrentUser() u: AuthUser, @Res() res: Response) {
    const rows = await this.prisma.catalogItem.findMany({ where: { tenantId: this.tid(u) }, orderBy: { sku: "asc" } });
    const costs = can(u, "view_costs"), sell = can(u, "view_selling");
    const esc = (s: unknown) => { const v = s == null ? "" : String(s); return /[",\n]/.test(v) || /^[=+\-@]/.test(v) ? `"${(/^[=+\-@]/.test(v) ? "'" : "") + v.replace(/"/g, '""')}"` : v; };
    const head = ["kind", "sku", "name", "category", "unit", "currency", ...(sell ? ["sellingPrice"] : []), ...(costs ? ["costPrice"] : []), "stock", "leadTimeDays", "taxClass", "active", "version", "description"];
    const lines = [head.join(","), ...rows.map((r) => [r.kind, r.sku, r.name, r.category, r.unit, r.currency, ...(sell ? [r.sellingPrice.toString()] : []), ...(costs ? [r.costPrice?.toString() ?? ""] : []), r.stock, r.leadTimeDays, r.taxClass, r.active, r.version, r.description].map(esc).join(","))];
    await this.audit.log(u, "catalog.export", { details: { rows: rows.length } });
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", 'attachment; filename="catalog.csv"');
    res.send("﻿" + lines.join("\r\n"));
  }

  // ---------------------------------------------------------------- Feasibility
  @RequireFeature("feasibility", "view")
  @Get("bids/:id/feasibility")
  async getFeasibility(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }), include: { countries: true } });
    if (!bid) throw new NotFoundException("Bid not found");
    const saved = await this.prisma.feasibilityCheck.findUnique({ where: { bidId: id } });
    const inputs = (saved?.inputs ?? []) as { country: string; internal: number; overlapPct: number; notes?: string }[];
    const invites = await this.prisma.vendorInvite.findMany({ where: { tenantId: bid.tenantId, vendorRfq: { bidId: id } }, include: { quotes: { orderBy: { version: "desc" }, take: 1 } } });
    const vendors = new Map((await this.prisma.company.findMany({ where: { id: { in: invites.map((i) => i.vendorId) } }, select: { id: true, name: true } })).map((v) => [v.id, v.name]));
    const integrations = await this.prisma.integrationConnection.findMany({ where: { tenantId: bid.tenantId }, select: { provider: true, status: true } });
    const rows = bid.countries.map((c) => {
      const inp = inputs.find((i) => i.country === c.country);
      const required = Number((c.values as { sampleSize?: number }).sampleSize) || 0;
      const vs = invites.flatMap((i) => ((i.quotes[0]?.lines ?? []) as { country: string; feasible?: number }[]).filter((l) => l.country === c.country && Number(l.feasible) > 0).map((l) => ({ name: vendors.get(i.vendorId) ?? "Vendor", feasible: Number(l.feasible) })));
      return { ...feasibility({ country: c.country, required, internal: inp?.internal ?? 0, vendors: vs, overlapPct: inp?.overlapPct ?? 30 }), countryName: countryByCode(c.country)?.name ?? c.country, overlapPct: inp?.overlapPct ?? 30, notes: inp?.notes ?? "", vendors: vs };
    });
    const conn = (p: string) => integrations.find((i) => i.provider === p)?.status === "CONNECTED";
    return { rows, sources: [{ key: "SUPPLY360", name: "Supply360 (authorised audience feasibility)", connected: conn("SUPPLY360") }, { key: "SAMPLEAUDIENCE", name: "SampleAudience (vendor and external supply)", connected: conn("SAMPLEAUDIENCE") }], updatedAt: saved?.updatedAt ?? null, canEdit: can(u, "feasibility", "edit") };
  }

  @RequireFeature("feasibility", "edit")
  @Put("bids/:id/feasibility")
  async saveFeasibility(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ rows: z.array(z.object({ country: z.string().length(2), internal: z.number().int().min(0).max(10_000_000), overlapPct: z.number().min(0).max(100), notes: z.string().max(500).optional() })).max(200) }), body);
    const bid = await this.prisma.bid.findFirst({ where: await bidWhere(this.prisma, u, { id }) });
    if (!bid) throw new NotFoundException("Bid not found");
    await this.own.assertBid(u, id);
    await this.prisma.feasibilityCheck.upsert({ where: { bidId: id }, create: { tenantId: bid.tenantId, bidId: id, inputs: b.rows, updatedById: u.id }, update: { inputs: b.rows, updatedById: u.id } });
    await this.audit.log(u, "bid.feasibility", { entityType: "bid", entityId: id });
    return this.getFeasibility(u, id);
  }
}
