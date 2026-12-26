import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { RecordsService } from "../records/records.service";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, parseChanges, z } from "../common/zod";
import { logoBody, storeLogo } from "../documents/logo";
import { LogosService } from "../logos/logos.service";
import { CompaniesService, companySchema, contactSchema } from "./companies.service";
import { sampforceView } from "./client-intake.service";

@Controller("companies")
export class CompaniesController {
  constructor(private prisma: PrismaService, private audit: AuditService, private companies: CompaniesService, private records: RecordsService, private logos: LogosService) {}

  private assertAccess(u: AuthUser, type: string, action: "view" | "create" | "edit" | "archive") {
    this.companies.assertAccess(u, type, action);
  }

  private allowedTypes(u: AuthUser) {
    const types: string[] = [];
    if (u.isPlatform) throw new ForbiddenException("Console accounts cannot open client business data");
    if (can(u, "clients")) types.push("CLIENT", "PROSPECT", "PARTNER", "BOTH");
    if (can(u, "vendors")) types.push("VENDOR", "BOTH");
    if (!types.length) throw new ForbiddenException("You do not have permission to view clients or vendors");
    return [...new Set(types)] as ("CLIENT" | "VENDOR" | "BOTH" | "PROSPECT" | "PARTNER")[];
  }

  @Get()
  async list(@CurrentUser() u: AuthUser, @Query("kind") kind?: "clients" | "vendors", @Query("q") q?: string, @Query("archived") archived?: string) {
    let types = this.allowedTypes(u);
    if (kind === "clients") types = types.filter((t) => t !== "VENDOR");
    if (kind === "vendors") types = types.filter((t) => t === "VENDOR" || t === "BOTH");
    const rows = await this.prisma.company.findMany({
      where: {
        tenantId: u.tenantId as string, type: { in: types }, archivedAt: archived === "true" ? { not: null } : null,
        ...(q ? { OR: [{ name: { contains: q, mode: "insensitive" } }, { code: { contains: q, mode: "insensitive" } }, { website: { contains: q, mode: "insensitive" } }] } : {}),
      },
      include: { _count: { select: { contacts: true, bids: true } } },
      orderBy: { name: "asc" },
      take: 500,
    });
    return rows.map((c) => ({ id: c.id, code: c.code, type: c.type, name: c.name, website: c.website, logoUrl: c.logoUrl, sources: c.sources, industry: c.industry, country: c.country, currency: c.currency, clientGroup: c.clientGroup, countriesCovered: c.countriesCovered, qualityScore: c.qualityScore, contactCount: c._count.contacts, bidCount: c._count.bids, archivedAt: c.archivedAt }));
  }

  @Get(":id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.prisma.company.findFirst({
      where: { id, tenantId: u.tenantId as string },
      include: { contacts: { orderBy: [{ isPrimary: "desc" }, { name: "asc" }] }, bids: { orderBy: { createdAt: "desc" }, take: 50, select: { id: true, ref: true, title: true, status: true, category: true, currency: true, quotedValue: true, createdAt: true } }, rfqs: { where: { bids: { none: {} } }, orderBy: { createdAt: "desc" }, take: 50, select: { id: true, ref: true, title: true, status: true, createdAt: true } } },
    });
    if (!c) throw new NotFoundException("Not found");
    this.assertAccess(u, c.type, "view");
    const history = await this.prisma.auditLog.findMany({ where: { tenantId: u.tenantId, entityType: "company", entityId: id }, orderBy: { at: "desc" }, take: 50 });
    const { sensitiveEnc: _secret, sourceData, ...open } = c;
    return { ...open, fromSampforce: sampforceView(open, sourceData), bids: c.bids.map((b) => ({ ...b, quotedValue: can(u, "view_selling") ? b.quotedValue?.toString() ?? null : null })), history: history.map((h) => ({ action: h.action, actorEmail: h.actorEmail, at: h.at })) };
  }

  @Post("check-duplicates")
  async checkDuplicates(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ name: z.string().max(200), website: z.string().max(300).optional().nullable(), taxId: z.string().max(80).optional().nullable(), registrationNo: z.string().max(80).optional().nullable(), excludeId: z.string().optional() }), body);
    this.allowedTypes(u);
    return this.companies.findDuplicates(u.tenantId as string, b.name, b.website, b.excludeId, b);
  }

  @Post()
  create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    return this.companies.create(u, body);
  }

  /** The logo shown on the right of quotations for this client. */
  @Put(":id/logo")
  async logo(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const c = await this.prisma.company.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!c) throw new NotFoundException("Not found");
    this.assertAccess(u, c.type, "edit");
    const { dataBase64 } = parse(logoBody, body);
    const logoUrl = dataBase64 ? await storeLogo(this.prisma, c.tenantId, u.id, dataBase64) : null;
    await this.prisma.company.update({ where: { id }, data: { logoUrl } });
    await this.logos.byHand(c, logoUrl);
    await this.audit.log(u, logoUrl ? "company.logo_uploaded" : "company.logo_removed", { entityType: "company", entityId: id });
    return { logoUrl };
  }

  @Patch(":id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const existing = await this.prisma.company.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!existing) throw new NotFoundException("Not found");
    this.assertAccess(u, existing.type, "edit");
    const b = parseChanges(companySchema.partial().extend({ contacts: z.array(contactSchema).max(100).optional(), /** Contacts to delete. Without it every contact that is not in the list is deleted */ removedContactIds: z.array(z.string().uuid()).max(100).optional() }), body);
    if (b.type) this.assertAccess(u, b.type, "edit");
    const { contacts, confirmDuplicate, removedContactIds, ...data } = b;
    await this.prisma.$transaction(async (tx) => {
      await tx.company.update({ where: { id }, data: { ...data, logoUrl: data.logoUrl === "" ? null : data.logoUrl } });
      if (contacts) {
        if (contacts.filter((c) => c.isPrimary).length > 1) throw new BadRequestException("Only one contact can be primary");
        const keep = contacts.filter((c) => c.id).map((c) => c.id as string);
        await tx.contact.deleteMany({ where: { companyId: id, id: removedContactIds ? { in: removedContactIds, notIn: keep } : { notIn: keep } } });
        for (const { id: cid, ...ct } of contacts) {
          const d = { ...ct, email: ct.email || null };
          if (cid) await tx.contact.updateMany({ where: { id: cid, companyId: id }, data: d });
          else await tx.contact.create({ data: { ...d, companyId: id, tenantId: u.tenantId as string } });
        }
      }
    });
    if (data.logoUrl !== undefined && (data.logoUrl || null) !== existing.logoUrl) await this.logos.byHand(existing, data.logoUrl || null);
    else if (contacts || (data.website !== undefined && data.website !== existing.website) || (data.name !== undefined && data.name !== existing.name)) await this.logos.changed(id);
    if (["VENDOR", "BOTH"].includes(b.type ?? existing.type)) {
      const plain = (v: unknown) => JSON.stringify(v ?? null); const changed = Object.keys(data).filter((k) => plain((existing as Record<string, unknown>)[k]) !== plain((data as Record<string, unknown>)[k] || null) && plain((existing as Record<string, unknown>)[k]) !== plain((data as Record<string, unknown>)[k]));
      if (changed.length || contacts) await this.prisma.vendorActivity.create({ data: { tenantId: existing.tenantId, vendorId: id, kind: "UPDATED", details: { fields: [...changed, ...(contacts ? ["contacts"] : [])] }, byId: u.id } });
    }
    await this.audit.log(u, "company.updated", { entityType: "company", entityId: id, details: { fields: Object.keys(data), contactsChanged: !!contacts } });
    return this.get(u, id);
  }

  @Post(":id/archive")
  async archive(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ archived: z.boolean(), reason: z.string().trim().max(500).optional() }), body);
    const existing = await this.prisma.company.findFirst({ where: { id, tenantId: u.tenantId as string }, select: { type: true } });
    if (!existing) throw new NotFoundException("Not found");
    this.assertAccess(u, existing.type, "archive");
    await this.records.one(u, existing.type === "VENDOR" || !can(u, "clients") ? "vendor" : "client", id, b.archived, b.reason);
    return { ok: true };
  }
}
