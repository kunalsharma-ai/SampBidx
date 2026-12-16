import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { nextRef } from "../common/counters";

const contactSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(120),
  designation: z.string().trim().max(120).optional().nullable(),
  email: z.string().trim().toLowerCase().email().optional().nullable().or(z.literal("")),
  phone: z.string().trim().max(40).optional().nullable(),
  kind: z.enum(["GENERAL", "SALES", "OPERATIONS", "FINANCE"]).default("GENERAL"),
  isPrimary: z.boolean().default(false),
  defaultTo: z.boolean().default(false),
  defaultCc: z.boolean().default(false),
});

const companySchema = z.object({
  type: z.enum(["CLIENT", "VENDOR", "BOTH", "PROSPECT", "PARTNER"]),
  name: z.string().trim().min(2, "Enter the company name").max(200),
  website: z.string().trim().max(300).optional().nullable(),
  logoUrl: z.string().trim().url().max(500).optional().nullable().or(z.literal("")),
  industry: z.string().trim().max(120).optional().nullable(),
  country: z.string().trim().length(2).toUpperCase().optional().nullable(),
  region: z.string().trim().max(80).optional().nullable(),
  registeredAddress: z.string().trim().max(1000).optional().nullable(),
  billingAddress: z.string().trim().max(1000).optional().nullable(),
  registrationNo: z.string().trim().max(80).optional().nullable(),
  taxId: z.string().trim().max(80).optional().nullable(),
  currency: z.string().trim().length(3).toUpperCase().default("USD"),
  clientCategory: z.string().trim().max(80).optional().nullable(),
  clientGroup: z.string().trim().max(80).optional().nullable(),
  paymentTerms: z.string().trim().max(200).optional().nullable(),
  creditTerms: z.string().trim().max(200).optional().nullable(),
  notes: z.string().trim().max(5000).optional().nullable(),
  countriesCovered: z.array(z.string().length(2).toUpperCase()).default([]),
  methodologies: z.array(z.string().trim().max(80)).default([]),
  services: z.array(z.string().trim().max(80)).default([]),
  qualityScore: z.number().int().min(0).max(100).optional().nullable(),
  deliveryScore: z.number().int().min(0).max(100).optional().nullable(),
  riskLevel: z.enum(["LOW", "MEDIUM", "HIGH"]).optional().nullable(),
  contacts: z.array(contactSchema).max(100).default([]),
  confirmDuplicate: z.boolean().default(false),
});

const isVendorType = (t: string) => t === "VENDOR" || t === "BOTH";
const isClientType = (t: string) => t !== "VENDOR";
const normDomain = (w?: string | null) => (w ? w.toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] : null);
const normName = (n: string) => n.toLowerCase().replace(/[^a-z0-9]/g, "").replace(/(pvtltd|privatelimited|ltd|llc|inc|gmbh|limited|corp|co)$/g, "");

@Controller("companies")
export class CompaniesController {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  private assertAccess(u: AuthUser, type: string, action: "view" | "create" | "edit" | "archive") {
    const need = action === "view" ? "view" : action === "archive" ? "full" : "edit";
    const ok = (isClientType(type) && can(u, "clients", need)) || (isVendorType(type) && can(u, "vendors", need));
    if (!ok) throw new ForbiddenException("You do not have permission to do this");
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
    return rows.map((c) => ({ id: c.id, code: c.code, type: c.type, name: c.name, website: c.website, logoUrl: c.logoUrl, industry: c.industry, country: c.country, currency: c.currency, clientGroup: c.clientGroup, countriesCovered: c.countriesCovered, qualityScore: c.qualityScore, contactCount: c._count.contacts, bidCount: c._count.bids, archivedAt: c.archivedAt }));
  }

  @Get(":id")
  async get(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const c = await this.prisma.company.findFirst({
      where: { id, tenantId: u.tenantId as string },
      include: { contacts: { orderBy: [{ isPrimary: "desc" }, { name: "asc" }] }, bids: { orderBy: { createdAt: "desc" }, take: 50, select: { id: true, ref: true, title: true, status: true, category: true, currency: true, quotedValue: true, createdAt: true } }, rfqs: { orderBy: { createdAt: "desc" }, take: 50, select: { id: true, ref: true, title: true, status: true, createdAt: true } } },
    });
    if (!c) throw new NotFoundException("Not found");
    this.assertAccess(u, c.type, "view");
    const history = await this.prisma.auditLog.findMany({ where: { tenantId: u.tenantId, entityType: "company", entityId: id }, orderBy: { at: "desc" }, take: 50 });
    return { ...c, bids: c.bids.map((b) => ({ ...b, quotedValue: can(u, "view_selling") ? b.quotedValue?.toString() ?? null : null })), history: history.map((h) => ({ action: h.action, actorEmail: h.actorEmail, at: h.at })) };
  }

  @Post("check-duplicates")
  async checkDuplicates(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ name: z.string().max(200), website: z.string().max(300).optional().nullable(), excludeId: z.string().optional() }), body);
    this.allowedTypes(u);
    return this.findDuplicates(u.tenantId as string, b.name, b.website, b.excludeId);
  }

  private async findDuplicates(tenantId: string, name: string, website?: string | null, excludeId?: string) {
    const domain = normDomain(website);
    const key = normName(name);
    const candidates = await this.prisma.company.findMany({ where: { tenantId, archivedAt: null, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true, code: true, name: true, website: true, type: true } });
    return candidates.filter((c) => (key.length >= 3 && normName(c.name) === key) || (domain && normDomain(c.website) === domain));
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(companySchema, body);
    this.assertAccess(u, b.type, "create");
    const dups = await this.findDuplicates(u.tenantId as string, b.name, b.website);
    if (dups.length && !b.confirmDuplicate) throw new BadRequestException({ message: "This company may already exist", duplicates: dups });
    if (b.contacts.filter((c) => c.isPrimary).length > 1) throw new BadRequestException("Only one contact can be primary");
    const { contacts, confirmDuplicate, ...data } = b;
    const c = await this.prisma.$transaction(async (tx) => {
      const code = await nextRef(tx, u.tenantId as string, "company", isClientType(b.type) ? "CL" : "VN");
      return tx.company.create({
        data: { ...data, logoUrl: data.logoUrl || null, tenantId: u.tenantId as string, code, createdById: u.id, contacts: { create: contacts.map(({ id: _id, ...ct }) => ({ ...ct, email: ct.email || null, tenantId: u.tenantId as string })) } },
        include: { contacts: true },
      });
    });
    await this.audit.log(u, "company.created", { entityType: "company", entityId: c.id, details: { name: c.name, type: c.type, duplicateConfirmed: dups.length > 0 } });
    return c;
  }

  @Patch(":id")
  async update(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const existing = await this.prisma.company.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!existing) throw new NotFoundException("Not found");
    this.assertAccess(u, existing.type, "edit");
    const b = parse(companySchema.partial().extend({ contacts: z.array(contactSchema).max(100).optional() }), body);
    if (b.type) this.assertAccess(u, b.type, "edit");
    const { contacts, confirmDuplicate, ...data } = b;
    await this.prisma.$transaction(async (tx) => {
      await tx.company.update({ where: { id }, data: { ...data, logoUrl: data.logoUrl === "" ? null : data.logoUrl } });
      if (contacts) {
        if (contacts.filter((c) => c.isPrimary).length > 1) throw new BadRequestException("Only one contact can be primary");
        const keep = contacts.filter((c) => c.id).map((c) => c.id as string);
        await tx.contact.deleteMany({ where: { companyId: id, id: { notIn: keep } } });
        for (const { id: cid, ...ct } of contacts) {
          const d = { ...ct, email: ct.email || null };
          if (cid) await tx.contact.updateMany({ where: { id: cid, companyId: id }, data: d });
          else await tx.contact.create({ data: { ...d, companyId: id, tenantId: u.tenantId as string } });
        }
      }
    });
    await this.audit.log(u, "company.updated", { entityType: "company", entityId: id, details: { fields: Object.keys(data), contactsChanged: !!contacts } });
    return this.get(u, id);
  }

  @Post(":id/archive")
  async archive(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({ archived: z.boolean() }), body);
    const existing = await this.prisma.company.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!existing) throw new NotFoundException("Not found");
    this.assertAccess(u, existing.type, "archive");
    await this.prisma.company.update({ where: { id }, data: { archivedAt: b.archived ? new Date() : null } });
    await this.audit.log(u, b.archived ? "company.archived" : "company.restored", { entityType: "company", entityId: id });
    return { ok: true };
  }
}
