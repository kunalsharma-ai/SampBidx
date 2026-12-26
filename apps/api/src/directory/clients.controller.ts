import { Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, Post, Query, Res } from "@nestjs/common";
import type { Response } from "express";
import type { Prisma } from "@prisma/client";
import { CLIENT_SOURCES, integrationStatus } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { rateLimit } from "../common/ratelimit";
import { parse, z } from "../common/zod";
import { HubService } from "../onboarding/hub.service";
import { ClientImportService } from "./client-import.service";

const TYPES = ["CLIENT", "PROSPECT", "PARTNER", "BOTH"] as const;
const query = z.object({
  q: z.string().trim().max(200).default(""), source: z.enum(CLIENT_SOURCES.map((s) => s.key) as [string, ...string[]]).optional(), type: z.enum(TYPES).optional(), industry: z.string().max(200).optional(), country: z.string().length(2).optional(),
  view: z.enum(["active", "archived"]).default("active"), missing: z.enum(["contact"]).optional(), sort: z.enum(["name", "newest", "bids"]).default("name"), page: z.coerce.number().int().min(1).max(100_000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(24),
});

/** The one client list with its sources. A single client is read and changed through CompaniesController. */
@Controller("clients")
export class ClientsController {
  constructor(private prisma: PrismaService, private imports: ClientImportService, private hub: HubService) {}

  @RequireFeature("clients", "view")
  @Get()
  async list(@CurrentUser() u: AuthUser, @Query() raw: Record<string, string>) {
    const f = parse(query, Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== ""))), has = { contains: f.q, mode: "insensitive" as const };
    const where: Prisma.CompanyWhereInput = {
      tenantId: u.tenantId as string, type: f.type ?? { in: [...TYPES] }, archivedAt: f.view === "archived" ? { not: null } : null,
      ...(f.source ? { sources: { has: f.source } } : {}), ...(f.industry ? { industry: f.industry } : {}), ...(f.country ? { country: f.country } : {}), ...(f.missing ? { contacts: { none: {} } } : {}),
      ...(f.q ? { OR: [{ name: has }, { code: has }, { website: has }, { city: has }, { contacts: { some: { OR: [{ name: has }, { email: has }] } } }] } : {}),
    };
    const orderBy: Prisma.CompanyOrderByWithRelationInput[] = [...(f.sort === "newest" ? [{ createdAt: "desc" as const }] : f.sort === "bids" ? [{ bids: { _count: "desc" as const } }] : []), { name: "asc" }, { id: "asc" }];
    const [total, rows] = await Promise.all([
      this.prisma.company.count({ where }),
      this.prisma.company.findMany({ where, orderBy, skip: (f.page - 1) * f.pageSize, take: f.pageSize, include: { contacts: { orderBy: [{ isPrimary: "desc" }, { name: "asc" }], take: 1 }, _count: { select: { contacts: true, bids: true } } } }),
    ]);
    return { total, page: f.page, pageSize: f.pageSize, items: rows.map((c) => ({
      id: c.id, code: c.code, type: c.type, name: c.name, website: c.website, logoUrl: c.logoUrl, industry: c.industry, country: c.country, city: c.city, currency: c.currency, sources: c.sources, createdAt: c.createdAt, archivedAt: c.archivedAt,
      sampforceArchived: !!(c.sourceData as { sampforce?: { archived?: boolean } }).sampforce?.archived, contacts: c._count.contacts, bids: c._count.bids, contact: c.contacts[0] ? { name: c.contacts[0].name, email: c.contacts[0].email, designation: c.contacts[0].designation } : null,
    })) };
  }

  /** Counts, choices for the filters, and the state of every source. */
  @RequireFeature("clients", "view")
  @Get("overview")
  async overview(@CurrentUser() u: AuthUser) {
    const tenantId = u.tenantId as string, scope: Prisma.CompanyWhereInput = { tenantId, type: { in: [...TYPES] }, archivedAt: null };
    const month = new Date(); month.setUTCDate(1); month.setUTCHours(0, 0, 0, 0);
    const [total, added, noContact, archived, industries, countries, ...bySource] = await Promise.all([
      this.prisma.company.count({ where: scope }), this.prisma.company.count({ where: { ...scope, createdAt: { gte: month } } }), this.prisma.company.count({ where: { ...scope, contacts: { none: {} } } }), this.prisma.company.count({ where: { ...scope, archivedAt: { not: null } } }),
      this.prisma.company.groupBy({ by: ["industry"], where: { ...scope, industry: { not: null } }, _count: true }), this.prisma.company.groupBy({ by: ["country"], where: { ...scope, country: { not: null } }, _count: true }),
      ...CLIENT_SOURCES.map((s) => this.prisma.company.count({ where: { ...scope, sources: { has: s.key } } })),
    ]);
    const sf = can(u, "sampforce") ? await this.prisma.integrationConnection.findUnique({ where: { tenantId_provider: { tenantId, provider: "sampforce" } } }) : null;
    const health = (sf?.options as { health?: { sandbox?: boolean; organisation?: { name?: string } } } | undefined)?.health;
    const canForm = can(u, "client_onboarding");
    const form = canForm ? await this.prisma.onboardingForm.findUnique({ where: { tenantId_kind: { tenantId, kind: "CLIENT" } } }) : null;
    const waiting = canForm ? await this.prisma.onboardingSubmission.findMany({ where: { AND: [this.hub.where(u, "CLIENT"), { status: { notIn: ["DRAFT", "ADDED", "REJECTED", "DUPLICATE"] }, mergedIntoId: null }] }, orderBy: { receivedAt: "desc" }, select: { id: true, ref: true, name: true, contactName: true, email: true, country: true, status: true, source: true, receivedAt: true, duplicateOfCompanyId: true } }) : [];
    const lastImport = await this.prisma.clientImport.findFirst({ where: { tenantId }, orderBy: { createdAt: "desc" }, select: { createdAt: true, added: true } });
    return {
      total, addedThisMonth: added, noContact, archived, bySource: Object.fromEntries(CLIENT_SOURCES.map((s, i) => [s.key, bySource[i]])),
      industries: industries.map((x) => ({ value: x.industry as string, count: x._count })).sort((a, b) => b.count - a.count), countries: countries.map((x) => ({ value: x.country as string, count: x._count })).sort((a, b) => b.count - a.count),
      // Connected only after a real test against SampForce has passed
      sampforce: can(u, "sampforce") ? { status: integrationStatus(true, sf), lastSyncAt: sf?.lastSyncAt ?? null, lastError: sf?.lastError ?? null, autoSync: !!(sf?.options as { autoSync?: boolean } | undefined)?.autoSync, sandbox: !!health?.sandbox, organisation: health?.organisation?.name ?? null, canSync: can(u, "sampforce", "edit") && can(u, "clients", "edit"), canSetUp: u.level === "super" && can(u, "sampforce", "full") } : null,
      form: canForm ? { open: !!form?.enabled, canShare: u.level === "super" && can(u, "client_onboarding", "full"), waiting: waiting.length, canAdd: can(u, "client_onboarding", "full") && this.hub.canAdd(u, "CLIENT"), records: waiting.slice(0, 6).map(({ duplicateOfCompanyId, ...r }) => ({ ...r, known: !!duplicateOfCompanyId })) } : null,
      lastImport,
    };
  }

  @RequireFeature("clients", "view")
  @Get("import/template")
  async template(@Res() res: Response) {
    res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"); res.setHeader("Content-Disposition", 'attachment; filename="SampBidX-client-import.xlsx"');
    res.send(await this.imports.template());
  }

  @RequireFeature("clients", "edit")
  @HttpCode(200)
  @Post("import")
  run(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    rateLimit(`client-import:${u.id}`, 60, 10 * 60_000, "Too many imports. Please wait a few minutes.");
    return this.imports.run(u, body);
  }

  @RequireFeature("clients", "view")
  @Get("imports")
  async history(@CurrentUser() u: AuthUser) {
    const rows = await this.prisma.clientImport.findMany({ where: { tenantId: u.tenantId as string }, orderBy: { createdAt: "desc" }, take: 50, omit: { report: true } });
    const names = new Map((await this.prisma.user.findMany({ where: { id: { in: rows.map((r) => r.createdById) } }, select: { id: true, name: true } })).map((x) => [x.id, x.name]));
    return rows.map(({ createdById, tenantId: _t, ...r }) => ({ ...r, by: names.get(createdById) ?? null }));
  }

  /** The rows of one import that need work or were left out, with their original cells. */
  @RequireFeature("clients", "view")
  @Get("imports/:id")
  async report(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    const r = await this.prisma.clientImport.findFirst({ where: { id, tenantId: u.tenantId as string } });
    if (!r) throw new NotFoundException("Import not found");
    if (!can(u, "clients", "edit")) throw new ForbiddenException("Only people who can change clients may open the rows of a file");
    return { id: r.id, fileName: r.fileName, ...(r.report as object) };
  }
}
