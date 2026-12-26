import { Controller, ForbiddenException, Get, Query } from "@nestjs/common";
import type { Prisma } from "@prisma/client";
import { CLIENT_SOURCES, integrationStatus } from "@sampbidx/core";
import { PrismaService } from "../common/prisma.service";
import { CurrentUser, RequireFeature } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { FILTER, seesMoney, seesPartners, selectPartners } from "../partners/partners.filter";
import { PartnersService } from "../partners/partners.service";
import { HubService } from "../onboarding/hub.service";

const TYPES = ["CLIENT", "PROSPECT", "PARTNER", "BOTH"] as const;
const query = z.object({
  q: z.string().trim().max(200).default(""), source: z.enum(CLIENT_SOURCES.map((s) => s.key) as [string, ...string[]]).optional(), type: z.enum(TYPES).optional(), industry: z.string().max(200).optional(), country: z.string().length(2).optional(),
  view: z.enum(["active", "archived"]).default("active"), missing: z.enum(["contact"]).optional(), sort: z.enum(["name", "newest", "bids", "class", "requests", "won", "awardedValue", "last"]).default("name"), page: z.coerce.number().int().min(1).max(100_000).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(24),
});
/** Filters on what the records say about a client. They need Client Relationship Intelligence. */
const known = FILTER.pick({ class: true, group: true, owner: true, region: true, category: true, minRequests: true, maxRequests: true, minValue: true, maxValue: true, from: true, to: true });

/** The one client list with its sources. A single client is read and changed through CompaniesController. */
@Controller("clients")
export class ClientsController {
  constructor(private prisma: PrismaService, private hub: HubService, private partners: PartnersService) {}

  @RequireFeature("clients", "view")
  @Get()
  async list(@CurrentUser() u: AuthUser, @Query() raw: Record<string, string>) {
    const f = parse(query, Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== ""))), has = { contains: f.q, mode: "insensitive" as const };
    const k = parse(known, Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== ""))), byRecords = Object.values(k).some((v) => v !== undefined), figure = ["class", "requests", "won", "awardedValue", "last"].includes(f.sort), sees = seesPartners(u, "CLIENT"), money = seesMoney(u, "CLIENT");
    if ((byRecords || figure) && !sees) throw new ForbiddenException("You cannot open Client Relationship Intelligence");
    // Archived clients keep their last class but are not worked out any more.
    const snap = sees ? await this.partners.snapshot(u.tenantId as string) : null; const order = snap && (byRecords || figure) && f.view === "active" ? selectPartners(snap, "CLIENT", { ...k, sort: figure ? f.sort : "name", page: 1, pageSize: 200 }, money).map((x) => x.partner.id) : null;
    const where: Prisma.CompanyWhereInput = {
      tenantId: u.tenantId as string, type: f.type ?? { in: [...TYPES] }, archivedAt: f.view === "archived" ? { not: null } : null, ...(order ? { id: { in: order } } : {}),
      ...(f.source ? { sources: { has: f.source } } : {}), ...(f.industry ? { industry: f.industry } : {}), ...(f.country ? { country: f.country } : {}), ...(f.missing ? { contacts: { none: {} } } : {}),
      ...(f.q ? { OR: [{ name: has }, { code: has }, { website: has }, { city: has }, { contacts: { some: { OR: [{ name: has }, { email: has }] } } }] } : {}),
    };
    const orderBy: Prisma.CompanyOrderByWithRelationInput[] = [...(f.sort === "newest" ? [{ createdAt: "desc" as const }] : f.sort === "bids" ? [{ bids: { _count: "desc" as const } }] : []), { name: "asc" }, { id: "asc" }];
    // A list sorted by recorded figures: first the order of all matches, then the details of one page.
    const sorted = order && figure ? await this.prisma.company.findMany({ where, select: { id: true } }).then((l) => { const at = new Map(order.map((id, i) => [id, i])); return l.map((x) => x.id).sort((a, b) => at.get(a)! - at.get(b)!).slice((f.page - 1) * f.pageSize, f.page * f.pageSize); }) : null;
    const [total, found, people] = await Promise.all([
      this.prisma.company.count({ where }),
      this.prisma.company.findMany({ where: sorted ? { AND: [where, { id: { in: sorted } }] } : where, orderBy, ...(sorted ? {} : { skip: (f.page - 1) * f.pageSize, take: f.pageSize }), include: { contacts: { where: { status: "ACTIVE" }, orderBy: [{ isPrimary: "desc" }, { name: "asc" }], take: 1 }, _count: { select: { contacts: { where: { status: "ACTIVE" } }, bids: true } } } }),
      this.prisma.relationshipOwner.findMany({ where: { tenantId: u.tenantId as string }, select: { id: true, name: true } }),
    ]);
    const rows = sorted ? found.sort((a, b) => sorted.indexOf(a.id) - sorted.indexOf(b.id)) : found; const names = new Map(people.map((p) => [p.id, p.name])); const facts = (id: string) => { const x = snap?.CLIENT.get(id); return x ? { requests: x.figures.requests, won: x.figures.won, awardedValue: money ? x.figures.awardedValue : null, lastAt: this.partners.lastAt(x, snap!.now) } : null; };
    return { total, page: f.page, pageSize: f.pageSize, base: snap?.base ?? null, items: rows.map((c) => ({
      facts: facts(c.id), owner: c.relationshipOwnerId ? { id: c.relationshipOwnerId, name: names.get(c.relationshipOwnerId) ?? "" } : null,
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
    const lastImport = await this.prisma.importRun.findFirst({ where: { tenantId, kind: "clients", status: "DONE" }, orderBy: { createdAt: "desc" }, select: { createdAt: true, added: true } });
    return {
      total, addedThisMonth: added, noContact, archived, bySource: Object.fromEntries(CLIENT_SOURCES.map((s, i) => [s.key, bySource[i]])),
      industries: industries.map((x) => ({ value: x.industry as string, count: x._count })).sort((a, b) => b.count - a.count), countries: countries.map((x) => ({ value: x.country as string, count: x._count })).sort((a, b) => b.count - a.count),
      // Connected only after a real test against SampForce has passed
      sampforce: can(u, "sampforce") ? { status: integrationStatus(true, sf), lastSyncAt: sf?.lastSyncAt ?? null, lastError: sf?.lastError ?? null, autoSync: !!(sf?.options as { autoSync?: boolean } | undefined)?.autoSync, sandbox: !!health?.sandbox, organisation: health?.organisation?.name ?? null, canSync: can(u, "sampforce", "edit") && can(u, "clients", "edit"), canSetUp: u.level === "super" && can(u, "sampforce", "full") } : null,
      form: canForm ? { open: !!form?.enabled, canShare: u.level === "super" && can(u, "client_onboarding", "full"), waiting: waiting.length, canAdd: can(u, "client_onboarding", "full") && this.hub.canAdd(u, "CLIENT"), records: waiting.slice(0, 6).map(({ duplicateOfCompanyId, ...r }) => ({ ...r, known: !!duplicateOfCompanyId })) } : null,
      lastImport,
    };
  }
}
