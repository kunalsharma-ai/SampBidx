import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, Patch, Post } from "@nestjs/common";
import { MASTER_LISTS, masterKey, masterList } from "@sampbidx/core";
import type { MasterItem, Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { parse, z } from "../common/zod";

type Db = PrismaService | Prisma.TransactionClient;
type Row = { value: string; note?: string | null; data?: object; origin: string };

/** One transaction per organisation fills the lists: the built-in entries plus everything the organisation already uses. */
export async function ensureMaster(prisma: PrismaService, tenantId: string) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { masterSeededAt: true } });
  if (!t || t.masterSeededAt) return;
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`;
    const now = await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { masterSeededAt: true, settings: true } });
    if (now.masterSeededAt) return;
    const [rfqs, bids, companies, studio, catalog, contacts] = await Promise.all([
      tx.rfq.findMany({ where: { tenantId, industry: { not: null } }, distinct: ["industry"], select: { industry: true } }), tx.bid.findMany({ where: { tenantId, industry: { not: null } }, distinct: ["industry"], select: { industry: true } }),
      tx.company.findMany({ where: { tenantId, industry: { not: null } }, distinct: ["industry"], select: { industry: true } }), tx.industryConfig.findMany({ where: { tenantId, archivedAt: null }, select: { name: true, description: true } }),
      tx.catalogItem.findMany({ where: { tenantId }, orderBy: { name: "asc" } }), tx.contact.findMany({ where: { tenantId, designation: { not: null } }, distinct: ["designation"], select: { designation: true } }),
    ]);
    const cats = (now.settings as { bidOps?: { projectCategories?: string[] } } | null)?.bidOps?.projectCategories;
    const moved: Record<string, Row[]> = {
      industries: [...studio.map((x) => ({ value: x.name, note: x.description })), ...[...rfqs, ...bids, ...companies].map((x) => ({ value: x.industry as string }))].map((x) => ({ ...x, origin: "MOVED" })),
      designations: contacts.map((c) => ({ value: c.designation as string, origin: "MOVED" })),
      products: catalog.map((c) => ({ value: c.name, note: c.description, origin: "MOVED", data: { sku: c.sku, unit: c.unit, price: c.sellingPrice.toString(), currency: c.currency }, active: c.active })),
    };
    for (const l of MASTER_LISTS) {
      // A set of categories the organisation chose itself replaces the built-in one.
      const start: Row[] = (l.key === "projectCategories" && cats?.length ? cats : l.defaults).map((value) => ({ value, origin: "DEFAULT" }));
      await insert(tx, tenantId, l.key, [...(moved[l.key] ?? []), ...start]);
    }
    await tx.tenant.update({ where: { id: tenantId }, data: { masterSeededAt: new Date() } });
  }, { timeout: 20_000 });
}
async function insert(tx: Db, tenantId: string, list: string, rows: (Row & { active?: boolean })[]) {
  const used = new Set<string>();
  const data = rows.flatMap((r) => {
    let value = r.value.trim().slice(0, 200);
    // Two catalog items may share a name; the SKU keeps them apart so that neither is lost.
    if (used.has(masterKey(value)) && (r.data as { sku?: string } | undefined)?.sku) value = `${value} (${(r.data as { sku: string }).sku})`;
    if (!value || used.has(masterKey(value))) return [];
    used.add(masterKey(value));
    return [{ tenantId, list, value, valueKey: masterKey(value), note: r.note?.slice(0, 500) || null, data: r.data ?? {}, origin: r.origin, active: r.active ?? true }];
  });
  await tx.masterItem.createMany({ data, skipDuplicates: true });
}

@Injectable()
export class MasterService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async rows(tenantId: string, where: Prisma.MasterItemWhereInput = {}) {
    await ensureMaster(this.prisma, tenantId);
    return this.prisma.masterItem.findMany({ where: { tenantId, ...where }, orderBy: { value: "asc" } });
  }

  /** Adds an entry, or brings a removed one back. Adding something that is already listed simply returns it. */
  async add(u: AuthUser, list: string, value: string, extra: { note?: string | null; data?: object } = {}) {
    const def = masterList(list); if (!def) throw new BadRequestException("Unknown list");
    const tenantId = u.tenantId as string; await ensureMaster(this.prisma, tenantId);
    const old = await this.prisma.masterItem.findUnique({ where: { tenantId_list_valueKey: { tenantId, list, valueKey: masterKey(value) } } });
    if (old?.active) return old;
    const r = await this.prisma.masterItem.upsert({
      where: { tenantId_list_valueKey: { tenantId, list, valueKey: masterKey(value) } },
      create: { tenantId, list, value, valueKey: masterKey(value), note: extra.note || null, data: extra.data ?? {}, createdById: u.id }, update: { active: true },
    });
    await this.audit.log(u, old ? "master.restored" : "master.added", { entityType: "MasterItem", entityId: r.id, details: { list, value: r.value } });
    return r;
  }

  /** Keeps the project categories of Bidding rules and of Master Data the same list. */
  async replace(u: AuthUser, list: string, values: string[]) {
    const tenantId = u.tenantId as string; const rows = await this.rows(tenantId, { list });
    const keys = new Set(values.map(masterKey));
    await this.prisma.masterItem.updateMany({ where: { id: { in: rows.filter((r) => r.active && !keys.has(r.valueKey)).map((r) => r.id) } }, data: { active: false } });
    for (const v of values) await this.add(u, list, v);
  }
}

const data = z.object({ sku: z.string().trim().max(60).optional(), unit: z.string().trim().max(30).optional(), price: z.string().trim().regex(/^(\d{1,12}(\.\d{1,4})?)?$/, "Enter a price").optional(), currency: z.string().trim().length(3).toUpperCase().optional() }).optional();
const value = z.string().trim().min(1, "Enter a name").max(200);

@Controller("master")
export class MasterController {
  constructor(private prisma: PrismaService, private audit: AuditService, private master: MasterService) {}

  private staff(u: AuthUser) { if (!u.tenantId || !(can(u, "bids") || can(u, "rfqs") || can(u, "clients") || can(u, "vendors"))) throw new ForbiddenException("You cannot open these lists"); }
  private manage(u: AuthUser) { this.staff(u); if (u.level === "member" || !can(u, "bids", "edit")) throw new ForbiddenException("Admins and Super Admins rename and remove entries"); }
  private show(u: AuthUser, r: MasterItem) {
    const d = r.data as { price?: string };
    return { id: r.id, value: r.value, note: r.note, active: r.active, moved: r.origin === "MOVED", data: can(u, "view_selling") ? d : { ...d, price: undefined } };
  }

  /** Every list with its entries. Forms use the active ones. */
  @Get()
  async all(@CurrentUser() u: AuthUser) {
    this.staff(u);
    const rows = await this.master.rows(u.tenantId as string);
    return { canManage: u.level !== "member" && can(u, "bids", "edit"), lists: MASTER_LISTS.map(({ defaults: _d, ...l }) => ({ ...l, items: rows.filter((r) => r.list === l.key).map((r) => this.show(u, r)) })) };
  }

  /** Used by "Add" inside a dropdown and by the Master Data page. */
  @Post(":list")
  async add(@CurrentUser() u: AuthUser, @Param("list") list: string, @Body() body: unknown) {
    this.staff(u);
    if (!["bids", "rfqs", "clients", "vendors"].some((k) => can(u, k, "edit"))) throw new ForbiddenException("You can only view these lists");
    const b = parse(z.object({ value, note: z.string().trim().max(500).nullish(), data }), body);
    if (b.data?.price && !can(u, "view_selling")) throw new ForbiddenException("You cannot set selling prices");
    return this.show(u, await this.master.add(u, list, b.value, { note: b.note, data: b.data }));
  }

  /** Renames, removes or restores. Records that already use the old wording keep it. */
  @Patch(":id")
  async change(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.manage(u);
    const b = parse(z.object({ value: value.optional(), note: z.string().trim().max(500).nullish(), active: z.boolean().optional(), data }), body);
    const tenantId = u.tenantId as string;
    const old = await this.prisma.masterItem.findFirst({ where: { id, tenantId } });
    if (!old) throw new NotFoundException("Entry not found");
    if (b.data && !can(u, "view_selling")) throw new ForbiddenException("You cannot set selling prices");
    if (b.value && masterKey(b.value) !== old.valueKey && (await this.prisma.masterItem.findUnique({ where: { tenantId_list_valueKey: { tenantId, list: old.list, valueKey: masterKey(b.value) } } }))) throw new BadRequestException("This entry already exists. Look under removed entries too.");
    if (b.active === false && old.list === "projectCategories" && (await this.prisma.masterItem.count({ where: { tenantId, list: old.list, active: true, id: { not: id } } })) === 0) throw new BadRequestException("Keep at least one project category");
    const r = await this.prisma.masterItem.update({ where: { id }, data: { ...(b.value ? { value: b.value, valueKey: masterKey(b.value) } : {}), ...(b.note !== undefined ? { note: b.note || null } : {}), ...(b.active !== undefined ? { active: b.active } : {}), ...(b.data ? { data: { ...(old.data as object), ...b.data } } : {}) } });
    await this.audit.log(u, b.active === false ? "master.removed" : b.active ? "master.restored" : "master.changed", { entityType: "MasterItem", entityId: id, before: { value: old.value, note: old.note, active: old.active }, after: { value: r.value, note: r.note, active: r.active }, details: { list: old.list } });
    return this.show(u, r);
  }
}
