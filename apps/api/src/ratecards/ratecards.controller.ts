import { closedTenantIds } from "../common/organisation";
import { backgroundJobs } from "../common/jobs";
import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, OnModuleDestroy, OnModuleInit, Param, Post, Put, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import ExcelJS from "exceljs";
import { detectConflicts, parseRateCsv, resolveRate, rowsToLines, type CardForResolve, type MissingRateRule, type PricingMode, type RateCardScope, type RateLine } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { bidWhere } from "../common/scope";
import { NotifyService } from "../notifications/notify.service";

const num = z.number().nullable().optional();
const line = z.object({
  id: z.string().max(60), country: z.string().max(60).nullable().optional(), region: z.string().max(60).nullable().optional(), audience: z.string().max(200).nullable().optional(),
  component: z.string().max(40).nullable().optional(), methodology: z.string().max(80).nullable().optional(), loiMin: num, loiMax: num, irMin: num, irMax: num, minQty: num, maxQty: num,
  rate: z.union([z.string(), z.number()]).transform(String).refine((v) => /^\d+(\.\d+)?$/.test(v), "Rate must be a number"), unit: z.string().max(40).optional(), note: z.string().max(300).optional(),
});
const card = z.object({
  kind: z.enum(["CLIENT", "VENDOR"]), name: z.string().trim().min(2).max(120), scope: z.enum(["PROJECT", "INDIVIDUAL", "SHARED", "GROUP", "MASTER"]).default("INDIVIDUAL"),
  companyId: z.string().nullable().optional(), bidId: z.string().nullable().optional(), currency: z.string().length(3).transform((s) => s.toUpperCase()),
  validFrom: z.coerce.date().nullable().optional(), validTo: z.coerce.date().nullable().optional(), minimumCharge: z.string().regex(/^\d+(\.\d+)?$/).nullable().optional(),
  terms: z.string().max(5000).nullable().optional(), lines: z.array(line).max(5000).default([]), missingRule: z.enum(["exact", "nearest", "round_up", "round_down", "interpolate", "manual"]).default("nearest"),
  syncMode: z.enum(["LOCKED", "LINKED", "COPY"]).default("LINKED"), sourceFileId: z.string().nullable().optional(),
});
type Card = Awaited<ReturnType<PrismaService["rateCard"]["findFirstOrThrow"]>>;

/** The lines that are binding: the latest approved version, even while a new draft is being edited. */
export function activeLines(c: Card): { lines: RateLine[]; version: number } | null {
  if (c.status === "APPROVED") return { lines: c.lines as unknown as RateLine[], version: c.version };
  const v = (c.versions as unknown as { version: number; lines: RateLine[] }[]).at(-1);
  return v && c.status !== "EXPIRED" ? { lines: v.lines, version: v.version } : null;
}

@Injectable()
export class RateCardService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;
  constructor(private prisma: PrismaService, private notify: NotifyService) {}
  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => this.expiry().catch(() => undefined), 6 * 3600_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  /** Expiry alerts 14 days ahead, and expired cards stop applying. */
  async expiry() {
    const now = new Date();
    await this.prisma.rateCard.updateMany({ where: { status: "APPROVED", validTo: { lt: now } }, data: { status: "EXPIRED" } });
    const soon = await this.prisma.rateCard.findMany({ where: { tenantId: { notIn: await closedTenantIds(this.prisma) }, status: "APPROVED", validTo: { gte: now, lt: new Date(Date.now() + 14 * 86400_000) } } });
    for (const c of soon) {
      const key = `expiry:${c.id}:${c.validTo?.toISOString().slice(0, 10)}`;
      if (await this.prisma.notification.findFirst({ where: { tenantId: c.tenantId, link: `/rate-cards/${c.id}`, params: { path: ["key"], equals: key } } })) continue;
      await this.notify.send([c.createdById], { category: "deadline", type: "ratecard.expiring", params: { name: c.name, date: c.validTo?.toISOString().slice(0, 10), key }, link: `/rate-cards/${c.id}`, tenantId: c.tenantId });
    }
  }

  /** Client cards that apply to one client, in priority order. */
  async clientCards(tenantId: string, clientId: string, bidId?: string): Promise<CardForResolve[]> {
    const client = await this.prisma.company.findFirst({ where: { id: clientId, tenantId } });
    if (!client) return [];
    const cards = await this.prisma.rateCard.findMany({
      where: { tenantId, kind: "CLIENT", archivedAt: null, status: { in: ["APPROVED", "DRAFT", "PENDING"] }, OR: [
        { scope: "PROJECT", bidId: bidId ?? "__none__" }, { scope: "INDIVIDUAL", companyId: clientId }, { scope: "MASTER" },
        { assignments: { some: { OR: [{ clientId }, ...(client.clientGroup ? [{ clientGroup: client.clientGroup }] : [])] } } },
      ] },
      include: { assignments: true },
    });
    const now = new Date();
    return cards.flatMap((c) => {
      if (c.validFrom && c.validFrom > now) return [];
      const a = activeLines(c);
      if (!a) return [];
      const asg = c.assignments.find((x) => x.clientId === clientId);
      const overrides = (asg?.overrides ?? {}) as Record<string, string>;
      const lines = c.syncMode === "LINKED" && Object.keys(overrides).length ? a.lines.map((l) => (overrides[l.id] ? { ...l, rate: overrides[l.id] } : l)) : a.lines;
      const scope = (c.scope === "SHARED" && asg?.clientGroup ? "GROUP" : c.scope) as RateCardScope;
      return [{ id: c.id, name: c.name, scope, version: a.version, lines, currency: c.currency }];
    });
  }

  async vendorCards(tenantId: string, vendorId?: string): Promise<(CardForResolve & { vendorId: string | null })[]> {
    const cards = await this.prisma.rateCard.findMany({ where: { tenantId, kind: "VENDOR", archivedAt: null, ...(vendorId ? { companyId: vendorId } : {}) } });
    return cards.flatMap((c) => { const a = activeLines(c); return a ? [{ id: c.id, name: c.name, scope: "INDIVIDUAL" as RateCardScope, version: a.version, lines: a.lines, currency: c.currency, vendorId: c.companyId }] : []; });
  }
}

@RequireFeature("rate_cards", "view")
@Controller("rate-cards")
export class RateCardsController {
  constructor(private prisma: PrismaService, private audit: AuditService, private svc: RateCardService) {}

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
    return rows.map(({ lines, versions, assignments, ...r }) => ({ ...r, company: r.companyId ? companies.get(r.companyId) : null, lineCount: (lines as unknown[]).length, assigned: assignments.length, versionsCount: (versions as unknown[]).length, conflicts: detectConflicts(lines as unknown as RateLine[]).length }));
  }

  @Get(":id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.card(u, id);
    const ids = [c.companyId, ...c.assignments.map((a) => a.clientId)].filter(Boolean) as string[];
    const names = new Map((await this.prisma.company.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, code: true } })).map((x) => [x.id, x]));
    return { ...c, company: c.companyId ? names.get(c.companyId) : null, assignments: c.assignments.map((a) => ({ ...a, client: a.clientId ? names.get(a.clientId) : null })), conflicts: detectConflicts(c.lines as unknown as RateLine[]), canEdit: can(u, "rate_cards", "edit"), canApprove: can(u, "rate_cards", "full") };
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(card, body);
    this.edit(u, b.kind);
    await this.checkRefs(u, b);
    const c = await this.prisma.rateCard.create({ data: { tenantId: this.tid(u), ...b, minimumCharge: b.minimumCharge ?? null, lines: b.lines as object, createdById: u.id, shared: ["SHARED", "GROUP"].includes(b.scope) } });
    await this.audit.log(u, "ratecard.created", { entityType: "RateCard", entityId: c.id, details: { kind: c.kind, name: c.name, lines: b.lines.length } });
    return c;
  }

  private async checkRefs(u: AuthUser, b: { kind: string; scope?: string; companyId?: string | null; bidId?: string | null }) {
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
    const b = parse(card.omit({ kind: true }).partial(), body);
    await this.checkRefs(u, { kind: c.kind, scope: b.scope ?? c.scope, companyId: b.companyId !== undefined ? b.companyId : c.companyId, bidId: b.bidId !== undefined ? b.bidId : c.bidId });
    const newVersion = c.status === "APPROVED" || c.status === "EXPIRED";
    const updated = await this.prisma.rateCard.update({ where: { id }, data: { ...b, ...(b.lines ? { lines: b.lines as object } : {}), ...(b.scope ? { shared: ["SHARED", "GROUP"].includes(b.scope) } : {}), ...(newVersion ? { status: "DRAFT", version: c.version + 1, approvedAt: null, approvedById: null } : c.status === "PENDING" ? { status: "DRAFT" } : {}) } });
    await this.audit.log(u, "ratecard.updated", { entityType: "RateCard", entityId: id, details: { version: updated.version, fields: Object.keys(b) } });
    return this.get(u, id);
  }

  @Post(":id/submit")
  async submit(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.card(u, id);
    this.edit(u, c.kind);
    if (c.status !== "DRAFT") throw new BadRequestException("Only drafts can be submitted");
    if (!(c.lines as unknown[]).length) throw new BadRequestException("Add at least one rate");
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
    const versions = [...(c.versions as object[]), { version: c.version, lines: c.lines, approvedAt: new Date(), approvedById: u.id, note: note ?? null }];
    await this.prisma.rateCard.update({ where: { id }, data: { status: "APPROVED", approvedAt: new Date(), approvedById: u.id, versions: versions as object } });
    await this.audit.log(u, "ratecard.approved", { entityType: "RateCard", entityId: id, details: { version: c.version, conflictsAcknowledged: conflicts.length } });
    return this.get(u, id);
  }

  @Post(":id/rollback")
  async rollback(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const c = await this.card(u, id);
    if (!can(u, "rate_cards", "full")) throw new ForbiddenException("Rolling back needs full access");
    const { version } = parse(z.object({ version: z.number().int() }), body);
    const v = (c.versions as { version: number; lines: object }[]).find((x) => x.version === version);
    if (!v) throw new NotFoundException("Version not found");
    const next = c.version + 1;
    await this.prisma.rateCard.update({ where: { id }, data: { lines: v.lines, version: next, status: "APPROVED", approvedAt: new Date(), approvedById: u.id, versions: [...(c.versions as object[]), { version: next, lines: v.lines, approvedAt: new Date(), approvedById: u.id, note: `Rolled back to v${version}` }] as object } });
    await this.audit.log(u, "ratecard.rolled_back", { entityType: "RateCard", entityId: id, details: { to: version, newVersion: next } });
    return this.get(u, id);
  }

  @Post(":id/duplicate")
  async duplicate(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.card(u, id);
    this.edit(u, c.kind);
    const d = await this.prisma.rateCard.create({ data: { tenantId: c.tenantId, kind: c.kind, name: `${c.name} (copy)`.slice(0, 120), scope: c.scope, companyId: c.companyId, bidId: c.bidId, shared: c.shared, syncMode: c.syncMode, parentId: c.id, currency: c.currency, validFrom: c.validFrom, validTo: c.validTo, minimumCharge: c.minimumCharge, terms: c.terms, lines: c.lines as object, missingRule: c.missingRule, createdById: u.id } });
    await this.audit.log(u, "ratecard.duplicated", { entityType: "RateCard", entityId: d.id, details: { from: id } });
    return d;
  }

  @Post(":id/archive")
  async archive(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.card(u, id);
    this.edit(u, c.kind);
    await this.prisma.rateCard.update({ where: { id }, data: { archivedAt: new Date() } });
    await this.audit.log(u, "ratecard.archived", { entityType: "RateCard", entityId: id });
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
    const activeBids = await this.prisma.bid.count({ where: { tenantId: this.tid(u), clientId: { in: clients.map((x) => x.id) }, status: { in: ["draft", "under_analysis", "procurement_pending", "quotation_prepared"] } } });
    if (b.preview) return { clients: clients.length, clientGroup: b.clientGroup ?? null, openBidsAffected: activeBids, note: "Quotations already approved or sent keep their pricing snapshot." };
    if (b.remove) {
      await this.prisma.rateCardAssignment.deleteMany({ where: { rateCardId: id, OR: [{ clientId: { in: clients.map((x) => x.id) } }, ...(b.clientGroup ? [{ clientGroup: b.clientGroup }] : [])] } });
    } else if ((b.syncMode ?? c.syncMode) === "COPY") {
      // Independent copies: each client gets its own editable card
      for (const cl of clients) await this.prisma.rateCard.create({ data: { tenantId: c.tenantId, kind: "CLIENT", name: `${c.name} for ${cl.name}`.slice(0, 120), scope: "INDIVIDUAL", companyId: cl.id, parentId: c.id, syncMode: "COPY", currency: c.currency, validFrom: c.validFrom, validTo: c.validTo, minimumCharge: c.minimumCharge, terms: c.terms, lines: (activeLines(c)?.lines ?? c.lines) as object, missingRule: c.missingRule, createdById: u.id } });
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

  /** Reads CSV or Excel into rate lines for the validation screen. Nothing is saved until the user confirms. */
  @Post("import")
  async import(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ kind: z.enum(["CLIENT", "VENDOR"]), name: z.string().max(200), dataBase64: z.string().min(1).max(12_000_000) }), body);
    this.edit(u, b.kind);
    const buf = Buffer.from(b.dataBase64, "base64");
    const ext = b.name.toLowerCase().split(".").pop();
    if (ext === "csv" || ext === "txt") return { ...parseRateCsv(buf.toString("utf8")), source: { file: b.name } };
    if (ext === "xlsx") {
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.load(buf as unknown as ArrayBuffer);
      const ws = wb.worksheets[0];
      if (!ws) throw new BadRequestException("The workbook has no sheets");
      const rows: string[][] = [];
      ws.eachRow((row) => rows.push((row.values as unknown[]).slice(1).map((v) => (v == null ? "" : typeof v === "object" && v && "result" in v ? String((v as { result: unknown }).result) : String(v)))));
      if (rows.length < 2) throw new BadRequestException("The first sheet needs a header row and at least one rate");
      return { ...rowsToLines(rows[0], rows.slice(1)), source: { file: b.name, sheet: ws.name } };
    }
    throw new BadRequestException("Upload a CSV or Excel (.xlsx) file. PDF, Word and scanned images are not read automatically yet; enter those rates in the builder.");
  }

  @Get(":id/export.xlsx")
  async export(@CurrentUser() u: AuthUser, @Param("id") id: string, @Res() res: Response) {
    const c = await this.card(u, id);
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("Rates");
    ws.columns = ["Country", "Region", "Audience", "Component", "Methodology", "LOI min", "LOI max", "IR min", "IR max", "Min qty", "Max qty", "Rate", "Unit", "Note"].map((h) => ({ header: h, width: 14 }));
    for (const l of c.lines as unknown as RateLine[]) ws.addRow([l.country, l.region, l.audience, l.component, l.methodology, l.loiMin, l.loiMax, l.irMin, l.irMax, l.minQty, l.maxQty, Number(l.rate), l.unit, l.note]);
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
    const clientCards = can(u, "view_selling") ? await this.svc.clientCards(this.tid(u), bid.clientId, bid.id) : [];
    const vendorCards = can(u, "view_costs") ? await this.svc.vendorCards(this.tid(u)) : [];
    const vendors = new Map((await this.prisma.company.findMany({ where: { id: { in: vendorCards.map((v) => v.vendorId).filter(Boolean) as string[] } }, select: { id: true, name: true } })).map((v) => [v.id, v.name]));
    const component = bid.category === "qualitative" ? "qualitative" : bid.category === "other" ? "other" : "quantitative";
    return {
      mode: pricingMode, currency: bid.currency, clientCards: clientCards.map((c) => ({ id: c.id, name: c.name, scope: c.scope, version: c.version, currency: c.currency })),
      countries: bid.countries.map((bc) => {
        const v = bc.values as Record<string, unknown>;
        const q = { country: bc.country, loi: v.loi != null ? Number(v.loi) : null, ir: v.ir != null ? Number(v.ir) : null, qty: Number(v.sampleSize ?? 0) || null, audience: v.audience ? String(v.audience) : null, component };
        const selling = clientCards.length ? resolveRate(clientCards, q, pricingMode, "nearest") : null;
        const costs = vendorCards.map((vc) => ({ vc, m: resolveRate([vc], q, "hybrid", (vc as unknown as { missingRule?: MissingRateRule }).missingRule ?? "nearest") })).filter((x) => x.m).sort((a, b) => Number(a.m!.rate) - Number(b.m!.rate));
        return {
          country: bc.country, sampleSize: Number(v.sampleSize ?? 0) || 0, query: q,
          selling: selling ? { rate: selling.rate, currency: selling.currency, source: selling.source, estimated: selling.estimated, explanation: selling.explanation, scope: selling.scope } : null,
          cost: costs[0] ? { rate: costs[0].m!.rate, currency: costs[0].m!.currency, vendor: vendors.get(costs[0].vc.vendorId ?? "") ?? "Vendor", source: costs[0].m!.source, estimated: costs[0].m!.estimated, explanation: costs[0].m!.explanation } : null,
        };
      }),
    };
  }
}
