import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, Patch, Post, Query } from "@nestjs/common";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { BIG_LISTS, COUNTRIES, DIAL_CODES, MASTER_LISTS, PLACE_LISTS, countryByCode, NEWER_LISTS, SECOND_EDITION, SECTORS, THIRD_EDITION, masterKey, masterList, masterLooseKey, masterProblem, masterTidy, sortMaster, type ControlState, type ControlViewer } from "@sampbidx/core";
import { Prisma, type MasterItem } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser } from "../common/decorators";
import { can, type AuthUser } from "../common/context";
import { CatalogService } from "../common/catalog.service";
import { closedMethods } from "../catalogue/rules";
import { parse, z } from "../common/zod";
import { countPlaces, ensurePlaces, placeId, plainText, searchPlaces, type PlaceData, type PlaceList } from "./places";

type Db = PrismaService | Prisma.TransactionClient;
type Row = { value: string; note?: string | null; data?: object; origin: string };

/** Edition of assets/master/predefined.json. Raise it when entries are added there; every organisation then gets the new ones once. */
const EDITION = 4;
interface Predefined {
  industries: string[]; businessCategories: string[]; companyTypes: string[]; companySizes: string[]; departmentIndustries: string[];
  /** Name, positions in departmentIndustries, 0 when it starts as a removed entry */
  departments: [string, number[], 0?][];
  /** Name, positions in departments, other names */
  designations: [string, number[], string?][];
  /** Name, offset from UTC in January, country codes */
  timeZones: [string, string, string[]][];
  /** Name and pattern */
  emailPatterns: [string, string][];
}
/** The predefined entries as rows. Read once, when the first organisation needs them. */
let ready: { list: string; value: string; key: string; loose: string; active: boolean; note: string | null; data: object }[] | null = null;
function predefined() {
  if (ready) return ready;
  const p = JSON.parse(readFileSync(join(__dirname, "..", "..", "assets", "master", "predefined.json"), "utf8")) as Predefined;
  const row = (list: string, value: string, data: object = {}, active = true, note: string | null = null) => ({ list, value, key: masterKey(value), loose: masterLooseKey(value), active, note, data });
  ready = [
    ...(["industries", "businessCategories", "companyTypes", "companySizes"] as const).flatMap((k) => p[k].map((v) => row(k, v))),
    ...p.departments.map(([v, ind, off]) => row("departments", v, { ref: v, industries: ind.map((i) => p.departmentIndustries[i]) }, off !== 0)),
    ...p.designations.map(([v, deps, aka]) => row("designations", v, { departments: deps.map((i) => p.departments[i][0]), ...(aka ? { aka } : {}) })),
    ...p.timeZones.map(([v, utc, countries]) => row("timeZones", v, { utc, countries })),
    ...p.emailPatterns.map(([v, pattern]) => row("emailPatterns", v, {}, true, pattern)),
  ];
  return ready;
}

/** Fills the lists of an organisation the first time they are needed, and adds a new edition of the predefined entries once. */
export async function ensureMaster(prisma: PrismaService, tenantId: string) {
  const t = await prisma.tenant.findUnique({ where: { id: tenantId }, select: { masterSeededAt: true, masterListsVersion: true } });
  if (!t) return;
  if (!t.masterSeededAt) await firstFill(prisma, tenantId);
  if (t.masterListsVersion < EDITION) await addPredefined(prisma, tenantId);
}
/** The built-in entries of a list. */
const startOf = (key: string, values = masterList(key)?.defaults ?? []): Row[] => values.map((value) => ({ value, origin: "DEFAULT" }));
/** Adds the predefined entries that are not there yet. Existing entries, also renamed and removed ones, stay as they are. */
async function addPredefined(prisma: PrismaService, tenantId: string) {
  await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Tenant" WHERE id = ${tenantId} FOR UPDATE`;
    const from = (await tx.tenant.findUniqueOrThrow({ where: { id: tenantId }, select: { masterListsVersion: true } })).masterListsVersion; if (from >= EDITION) return;
    // Every edition is added once, so an entry somebody renamed or removed since then never comes back by itself.
    if (from < 2) {
      const own = [...await tx.company.findMany({ where: { tenantId }, distinct: ["currency"], select: { currency: true } }), ...await tx.bid.findMany({ where: { tenantId }, distinct: ["currency"], select: { currency: true } })];
      for (const key of SECOND_EDITION) await insert(tx, tenantId, key, [...own.map((x) => ({ value: masterTidy(key, x.currency), origin: "MOVED" })).filter((x) => !masterProblem(key, x.value) && !masterList(key)?.defaults.includes(x.value)), ...(masterList(key)?.defaults ?? []).map((value) => ({ value, origin: "DEFAULT" }))]);
    }
    if (from < 3) {
      for (const key of THIRD_EDITION) await insert(tx, tenantId, key, startOf(key));
      const have = new Set((await tx.masterItem.findMany({ where: { tenantId, list: "industries" }, select: { value: true } })).map((x) => masterLooseKey(x.value)));
      await insert(tx, tenantId, "industries", SECTORS.filter((v) => !have.has(masterLooseKey(v)) && (from >= 1 || !predefined().some((p) => p.list === "industries" && p.loose === masterLooseKey(v)))).map((value) => ({ value, origin: "PREDEFINED" })));
    }
    if (from >= 1) { await linkDesignations(tx, tenantId); await tx.tenant.update({ where: { id: tenantId }, data: { masterListsVersion: EDITION } }); return; }
    const used = await tx.company.findMany({ where: { tenantId, OR: [{ paymentTerms: { not: null } }, { clientCategory: { not: null } }] }, select: { paymentTerms: true, clientCategory: true } });
    const moved: Record<string, (string | null)[]> = { paymentTerms: used.map((c) => c.paymentTerms), businessCategories: used.map((c) => c.clientCategory) };
    for (const key of NEWER_LISTS) await insert(tx, tenantId, key, [...(moved[key] ?? []).flatMap((value) => (value ? [{ value, origin: "MOVED" }] : [])), ...(masterList(key)?.defaults ?? []).map((value) => ({ value, origin: "DEFAULT" }))]);
    const have = new Set((await tx.masterItem.findMany({ where: { tenantId }, select: { list: true, value: true } })).map((x) => `${x.list}:${masterLooseKey(x.value)}`));
    const rows = predefined().filter((r) => ["timeZones", "emailPatterns"].includes(r.list) || !have.has(`${r.list}:${r.loose}`)).map(({ loose: _l, ...r }) => r);
    // One statement for thousands of rows, so the first person to open a form hardly waits.
    await tx.$executeRaw`INSERT INTO "MasterItem" ("id", "tenantId", "list", "value", "valueKey", "note", "data", "active", "origin", "updatedAt")
      SELECT gen_random_uuid()::text, ${tenantId}, r."list", r."value", r."key", r."note", r."data", r."active", 'PREDEFINED', now() FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r("list" text, "value" text, "key" text, "note" text, "data" jsonb, "active" boolean)
      ON CONFLICT ("tenantId", "list", "valueKey") DO NOTHING`;
    await linkDesignations(tx, tenantId);
    await tx.tenant.update({ where: { id: tenantId }, data: { masterListsVersion: EDITION } });
  }, { timeout: 30_000, maxWait: 10_000 });
}
/** Built-in designations that the predefined file does not have. */
const MORE_DESIGNATIONS: Record<string, string[]> = { bidmanager: ["Marketing & Proposals Department", "Sales & Business Development Department"] };
/**
 * Designations that were there before the predefined ones came ("CEO", "Project Manager", titles taken from contacts) belong to no
 * department yet, so no department would offer them. The departments of the predefined entry with the same name are added.
 */
async function linkDesignations(tx: Db, tenantId: string) {
  const bare = (await tx.$queryRaw<{ id: string; value: string }[]>`SELECT "id", "value" FROM "MasterItem" WHERE "tenantId" = ${tenantId} AND "list" = 'designations' AND NOT jsonb_exists("data", 'departments')`); if (!bare.length) return;
  const known = new Map(predefined().filter((p) => p.list === "designations").map((p) => [p.loose, (p.data as { departments: string[] }).departments]));
  const rows = bare.flatMap((r) => { const departments = known.get(masterLooseKey(r.value)) ?? MORE_DESIGNATIONS[masterLooseKey(r.value)]; return departments ? [{ id: r.id, departments }] : []; });
  if (rows.length) await tx.$executeRaw`UPDATE "MasterItem" m SET "data" = m."data" || jsonb_build_object('departments', r."departments") FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r("id" text, "departments" jsonb) WHERE m."id" = r."id"`;
}
/** The built-in entries plus everything the organisation already uses. */
async function firstFill(prisma: PrismaService, tenantId: string) {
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
    const central = await tx.centralEntry.findMany();
    for (const l of MASTER_LISTS) {
      // A set of categories the organisation chose itself replaces the built-in one.
      const start = startOf(l.key, l.key === "projectCategories" && cats?.length ? cats : l.defaults);
      await insert(tx, tenantId, l.key, [...(moved[l.key] ?? []), ...start, ...central.filter((c) => c.list === l.key).map((c) => ({ value: c.value, note: c.note, origin: "CONSOLE" }))]);
    }
    await tx.tenant.update({ where: { id: tenantId }, data: { masterSeededAt: new Date() } });
  }, { timeout: 20_000, maxWait: 10_000 });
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
  constructor(private prisma: PrismaService, private audit: AuditService, private catalog: CatalogService) {}

  /** For whom the Console Admin's rules are looked up: a person, or the organisation as a whole. */
  private async viewer(tenantId: string, u?: AuthUser): Promise<ControlViewer> {
    if (u) return this.catalog.viewer(u);
    return { tenantId, planId: (await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { planId: true } }))?.planId ?? null, workspaces: [], role: "super", userId: null };
  }
  /** What the Console Admin says about a list for somebody: open, read-only or closed. */
  async state(u: AuthUser, list: string): Promise<ControlState> { return this.catalog.controls.state(`list:${list}`, await this.viewer(u.tenantId as string, u))?.state ?? "on"; }
  private async mayChange(u: AuthUser, list: string) {
    const s = await this.state(u, list); if (s !== "on") throw new ForbiddenException(s === "off" ? "This list is switched off by the platform" : "This list is looked after by the platform. You can choose from it, not change it.");
  }
  private async mayUse(u: AuthUser, list: string, valueKey: string) {
    if (list === "methodologies" && (await closedMethods(this.prisma, u.tenantId as string))(valueKey)) throw new ForbiddenException("The platform took this entry off the list");
    if (this.catalog.controls.state(`item:${list}:${valueKey}`, await this.viewer(u.tenantId as string, u))?.state === "off") throw new ForbiddenException("The platform took this entry off the list");
  }

  async guard(u: AuthUser, list: string, valueKey: string) { await this.mayChange(u, list); await this.mayUse(u, list, valueKey); }

  /** Entries of the lists, without those the Console Admin closed. With `u` also without those closed for the person. */
  async rows(tenantId: string, where: Prisma.MasterItemWhereInput = {}, u?: AuthUser) {
    await ensureMaster(this.prisma, tenantId);
    const [all, closed] = await Promise.all([this.prisma.masterItem.findMany({ where: { tenantId, ...where }, orderBy: { value: "asc" } }), closedMethods(this.prisma, tenantId)]); const c = this.catalog.controls;
    // A methodology goes away together with the services of the catalogue that stand for it.
    const rows = all.filter((r) => r.list !== "methodologies" || !closed(r.value));
    if (![...c.index.keys()].some((k) => k.startsWith("item:") || k.startsWith("list:"))) return rows;
    const v = await this.viewer(tenantId, u); return rows.filter((r) => c.state(`list:${r.list}`, v)?.state !== "off" && c.state(`item:${r.list}:${r.valueKey}`, v)?.state !== "off");
  }
  /** Keys of closed entries of one list, or null when the whole list is closed. */
  async hidden(tenantId: string, list: string, u?: AuthUser): Promise<string[] | null> {
    const v = await this.viewer(tenantId, u); return this.catalog.controls.state(`list:${list}`, v)?.state === "off" ? null : this.catalog.controls.hiddenEntries(list, v);
  }

  /**
   * Searches one list. Every word has to occur in the entry or its other names. An exact hit comes first, then entries of the
   * department, then those that start with the text. `shared` leaves out what the organisation added itself, for forms outside the app.
   */
  async search(tenantId: string, list: string, o: { q?: string; department?: string; only?: boolean; removed?: boolean; page?: number; size?: number; shared?: boolean; u?: AuthUser }) {
    await ensureMaster(this.prisma, tenantId); const hidden = await this.hidden(tenantId, list, o.u); if (!hidden) return { total: 0, page: 1, size: 50, rows: [] };
    const q = masterKey(o.q ?? "").slice(0, 200), size = Math.min(Math.max(o.size ?? 50, 1), 100), page = Math.max(o.page ?? 1, 1);
    const ref = o.department ? (await this.departmentRefs(tenantId, [o.department]))[0] : "";
    const text = Prisma.sql`lower("value" || ' ' || COALESCE("data"->>'aka', '') || ' ' || COALESCE("note", ''))`;
    const fits = Prisma.sql`COALESCE(jsonb_exists("data"->'departments', ${ref}), false)`;
    const where = Prisma.join([Prisma.sql`"tenantId" = ${tenantId}`, Prisma.sql`"list" = ${list}`, Prisma.sql`"active" = ${!o.removed}`, ...(o.shared ? [Prisma.sql`"origin" IN ('DEFAULT', 'PREDEFINED')`] : []), ...(hidden.length ? [Prisma.sql`"valueKey" <> ALL(${hidden})`] : []), ...(o.only && ref ? [fits] : []),
      ...q.split(" ").filter(Boolean).map((w) => Prisma.sql`position(${w} in ${text}) > 0`)], " AND ");
    const [rows, n] = await Promise.all([
      this.prisma.$queryRaw<(MasterItem & { fits: boolean })[]>`SELECT *, ${fits} AS fits FROM "MasterItem" WHERE ${where}
        ORDER BY (${q} <> '' AND ("valueKey" = ${q} OR ${q} = ANY(string_to_array(lower(COALESCE("data"->>'aka', '')), '; ')))) DESC, fits DESC, (${q} <> '' AND starts_with("valueKey", ${q})) DESC, "valueKey", "id" LIMIT ${size} OFFSET ${(page - 1) * size}`,
      this.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "MasterItem" WHERE ${where}`,
    ]);
    return { total: n[0].n, page, size, rows };
  }

  /**
   * The names under which designations point to these departments. A renamed department keeps its first name as `ref`, so its
   * designations are still found. "Information Technology" on an imported contact means "Information Technology Department".
   */
  private async departmentRefs(tenantId: string, names: string[]): Promise<string[]> {
    const all = await this.prisma.masterItem.findMany({ where: { tenantId, list: "departments" }, select: { value: true, valueKey: true, data: true } }); const bare = (v: string) => masterLooseKey(v.replace(/\s+(department|dept\.?)\s*$/i, ""));
    return names.map((n) => { const d = all.find((x) => x.valueKey === masterKey(n)) ?? all.find((x) => bare(x.value) === bare(n)); return d ? (d.data as { ref?: string }).ref ?? d.value : n; });
  }
  /** Adds an entry, or brings a removed one back. Adding something that is already listed simply returns it. */
  async add(u: AuthUser, list: string, text: string, extra: { note?: string | null; data?: object } = {}) {
    const def = masterList(list); if (!def) throw new BadRequestException("Unknown list");
    const value = masterTidy(list, text), wrong = masterProblem(list, value); if (wrong) throw new BadRequestException(wrong);
    const tenantId = u.tenantId as string; await ensureMaster(this.prisma, tenantId); await this.mayUse(u, list, masterKey(value));
    const old = await this.prisma.masterItem.findUnique({ where: { tenantId_list_valueKey: { tenantId, list, valueKey: masterKey(value) } } });
    // A designation that exists already is offered under this department too from now on.
    const wanted = list === "designations" ? await this.departmentRefs(tenantId, (extra.data as { departments?: string[] } | undefined)?.departments ?? []) : [], has = (old?.data as { departments?: string[] } | undefined)?.departments ?? [];
    const departments = [...new Set([...has, ...wanted])], link = departments.length > has.length ? { departments } : {};
    if (old?.active && (departments.length === has.length || (await this.state(u, list)) !== "on")) return old;
    await this.mayChange(u, list);
    const r = await this.prisma.masterItem.upsert({
      where: { tenantId_list_valueKey: { tenantId, list, valueKey: masterKey(value) } },
      create: { tenantId, list, value, valueKey: masterKey(value), note: extra.note || null, data: { ...(list === "departments" ? { ref: value } : {}), ...extra.data, ...link }, createdById: u.id }, update: { active: true, data: { ...(old?.data as object | undefined), ...link } },
    });
    await this.audit.log(u, !old ? "master.added" : old.active ? "master.changed" : "master.restored", { entityType: "MasterItem", entityId: r.id, details: { list, value: r.value, ...link } });
    return r;
  }

  /** Adds a state or city, or brings a removed one back. One that the shared directory has already is simply returned. */
  async addPlace(u: AuthUser, list: PlaceList, name: string, d: PlaceData) {
    const tenantId = u.tenantId as string; if (!d.country) throw new BadRequestException("Choose the country first");
    await ensurePlaces(this.prisma);
    const id = placeId(list, d.country, d.state ?? "", name), at = { tenantId_list_valueKey: { tenantId, list, valueKey: id } };
    const [old, known] = await Promise.all([this.prisma.masterItem.findUnique({ where: at }), this.prisma.place.findUnique({ where: { id } })]); await this.mayUse(u, list, id);
    const view = (value: string, x: PlaceData) => ({ id, value, note: null, active: true, moved: false, data: { country: x.country, state: x.state, timeZone: x.timeZone } });
    if (old?.active) return view(old.value, old.data as PlaceData);
    if (known && !old) return view(known.name, known);
    await this.mayChange(u, list);
    const zone = d.timeZone || (d.state ? (await this.prisma.place.findFirst({ where: { id: placeId("states", d.country, "", d.state) } }))?.timeZone : undefined);
    const r = await this.prisma.masterItem.upsert({ where: at, create: { tenantId, list, value: name, valueKey: id, data: { country: d.country, state: d.state ?? "", timeZone: zone ?? "", search: plainText(name) }, createdById: u.id }, update: { active: true } });
    await this.audit.log(u, old ? "master.restored" : "master.added", { entityType: "MasterItem", entityId: r.id, details: { list, value: r.value } });
    return view(r.value, r.data as PlaceData);
  }
  /** Renames, removes or restores a state or city for this organisation only. */
  async changePlace(u: AuthUser, id: string, b: { value?: string; note?: string | null; active?: boolean }) {
    const tenantId = u.tenantId as string, list = id.split("|")[0]; if (!PLACE_LISTS.includes(list)) throw new NotFoundException("Entry not found"); await this.mayChange(u, list); await this.mayUse(u, list, id);
    const [old, known] = await Promise.all([this.prisma.masterItem.findUnique({ where: { tenantId_list_valueKey: { tenantId, list, valueKey: id } } }), this.prisma.place.findUnique({ where: { id } })]);
    if (!old && !known) throw new NotFoundException("Entry not found");
    const was = { value: old?.value ?? (known?.name as string), active: old?.active ?? true, note: old?.note ?? null }; const d = (old?.data ?? { country: known?.country, state: known?.state, timeZone: known?.timeZone }) as PlaceData;
    const now = { value: b.value ?? was.value, active: b.active ?? was.active, note: b.note === undefined ? was.note : b.note || null };
    const next = placeId(list, d.country ?? "", d.state ?? "", now.value);
    if (next !== id && ((await this.prisma.place.findUnique({ where: { id: next } })) || (await this.prisma.masterItem.findUnique({ where: { tenantId_list_valueKey: { tenantId, list, valueKey: next } } })))) throw new BadRequestException("This entry already exists. Look under removed entries too.");
    const values = { ...now, data: { ...d, search: plainText(now.value) } };
    const r = await this.prisma.masterItem.upsert({ where: { tenantId_list_valueKey: { tenantId, list, valueKey: id } }, create: { tenantId, list, valueKey: id, createdById: u.id, ...values }, update: values });
    await this.audit.log(u, b.active === false ? "master.removed" : b.active ? "master.restored" : "master.changed", { entityType: "MasterItem", entityId: r.id, before: was, after: now, details: { list } });
    return { id, value: r.value, note: r.note, active: r.active, moved: false, data: d };
  }

  /** Keeps the project categories of Bidding rules and of Master Data the same list. */
  async replace(u: AuthUser, list: string, values: string[]) {
    const tenantId = u.tenantId as string; const rows = await this.rows(tenantId, { list });
    const keys = new Set(values.map(masterKey));
    await this.prisma.masterItem.updateMany({ where: { id: { in: rows.filter((r) => r.active && !keys.has(r.valueKey)).map((r) => r.id) } }, data: { active: false } });
    for (const v of values) await this.add(u, list, v);
  }
}

const data = z.object({ sku: z.string().trim().max(60).optional(), unit: z.string().trim().max(30).optional(), price: z.string().trim().regex(/^(\d{1,12}(\.\d{1,4})?)?$/, "Enter a price").optional(), currency: z.string().trim().length(3).toUpperCase().optional(), departments: z.array(z.string().trim().min(1).max(200)).max(20).optional(),
  country: z.string().trim().toUpperCase().refine((c) => !!countryByCode(c), "Choose a country").optional(), state: z.string().trim().max(200).optional(), timeZone: z.string().trim().max(100).optional() }).optional();
const value = z.string().trim().min(1, "Enter a name").max(200);

@Controller("master")
export class MasterController {
  constructor(private prisma: PrismaService, private audit: AuditService, private master: MasterService) {}

  private staff(u: AuthUser) { if (!u.tenantId || !(can(u, "bids") || can(u, "rfqs") || can(u, "clients") || can(u, "vendors") || can(u, "client_onboarding") || can(u, "vendor_onboarding") || can(u, "master_data"))) throw new ForbiddenException("You cannot open these lists"); }
  private manage(u: AuthUser) { this.staff(u); if (!can(u, "master_data", "full")) throw new ForbiddenException("You may not rename or deactivate entries. A Super Admin can give you this right."); }
  private show(u: AuthUser, r: MasterItem) {
    const d = r.data as { price?: string };
    return { id: r.id, value: r.value, note: r.note, active: r.active, moved: r.origin === "MOVED", data: can(u, "view_selling") ? d : { ...d, price: undefined } };
  }

  /** Every list with its entries. Forms use the active ones. Of the big lists only the numbers are sent; `/master/:list/items` searches them. */
  @Get()
  async all(@CurrentUser() u: AuthUser) {
    this.staff(u);
    const tenantId = u.tenantId as string;
    const rows = await this.master.rows(tenantId, { list: { notIn: BIG_LISTS } }, u); const states = new Map<string, ControlState>(); for (const l of [...MASTER_LISTS.map((x) => x.key), "countries"]) states.set(l, await this.master.state(u, l));
    const big = await this.prisma.masterItem.groupBy({ by: ["list", "active"], where: { tenantId, list: { in: BIG_LISTS } }, _count: { _all: true } });
    const places = await countPlaces(this.prisma, tenantId);
    const count = (list: string, active: boolean) => (PLACE_LISTS.includes(list) ? places(list)[active ? "total" : "removed"] : BIG_LISTS.includes(list) ? big.find((b) => b.list === list && b.active === active)?._count._all ?? 0 : rows.filter((r) => r.list === list && r.active === active).length);
    return { canManage: can(u, "master_data", "full"), canAdd: can(u, "master_data", "edit"), lists: [...MASTER_LISTS.filter((l) => states.get(l.key) !== "off").map(({ defaults: _d, ...l }) => ({ ...l, ...(states.get(l.key) === "readonly" ? { readonly: true } : {}), big: BIG_LISTS.includes(l.key), total: count(l.key, true), removed: count(l.key, false), items: sortMaster(l.key, rows.filter((r) => r.list === l.key)).map((r) => this.show(u, r)) })),
      // Countries carry codes, currencies and phone numbers, so they are part of the program and only shown here.
      { key: "countries", label: "Countries", one: "country", hint: "All countries with phone code and currency", big: false, fixed: true, total: COUNTRIES.length, removed: 0, items: sortMaster("countries", COUNTRIES.map((c) => ({ id: c.code, value: c.name, note: [c.code, DIAL_CODES.find((d) => d.code === c.code)?.dial, c.currency].filter(Boolean).join(" · "), active: true, moved: false, data: {} }))) }] };
  }

  @Get(":list/items")
  async items(@CurrentUser() u: AuthUser, @Param("list") list: string, @Query() query: unknown) {
    this.staff(u);
    if (!masterList(list)) throw new BadRequestException("Unknown list");
    const o = parse(z.object({ q: z.string().max(200).optional(), department: z.string().max(200).optional(), only: z.literal("1").optional(), removed: z.literal("1").optional(), page: z.coerce.number().int().min(1).max(10_000).optional(), country: z.string().max(2).optional(), state: z.string().max(200).optional() }), query);
    if (PLACE_LISTS.includes(list)) {
      const hidden = await this.master.hidden(u.tenantId as string, list, u); if (!hidden) return { total: 0, page: 1, size: 50, items: [] };
      const r = await searchPlaces(this.prisma, u.tenantId as string, list as PlaceList, { ...o, hidden, only: !!o.only, removed: !!o.removed });
      return { total: r.total, page: r.page, size: r.size, items: r.rows.map((x) => ({ id: x.id, value: x.value, note: x.note, active: x.active, moved: false, fits: x.fits, data: { country: x.country, state: x.state, timeZone: x.timeZone } })) };
    }
    const r = await this.master.search(u.tenantId as string, list, { ...o, u, only: !!o.only, removed: !!o.removed });
    return { total: r.total, page: r.page, size: r.size, department: o.department ?? null, items: r.rows.map((x) => ({ ...this.show(u, x), fits: x.fits })) };
  }

  /** Where an entry is in use. Shown before somebody renames or deactivates it. */
  @Get("usage/:id")
  async usage(@CurrentUser() u: AuthUser, @Param("id") id: string) {
    this.manage(u); const tenantId = u.tenantId as string;
    let list: string, value: string, country: string | undefined;
    const item = await this.prisma.masterItem.findFirst({ where: id.includes("|") ? { tenantId, list: id.split("|")[0], valueKey: id } : { tenantId, id } });
    if (item) { list = item.list; value = item.value; country = (item.data as PlaceData).country; }
    else { const p = await this.prisma.place.findUnique({ where: { id } }); if (!p) throw new NotFoundException("Entry not found"); list = p.list; value = p.name; country = p.country; }
    const is = { equals: value, mode: "insensitive" as const };
    const where: Record<string, Prisma.CompanyWhereInput> = { industries: { OR: [{ industry: is }, { specializations: { has: value } }] }, businessCategories: { clientCategory: is }, companyTypes: { entityType: is }, companySizes: { companySize: is }, paymentTerms: { paymentTerms: is }, currencies: { currency: is }, timeZones: { timeZone: is }, vendorTypes: { services: { has: value } }, methodologies: { methodologies: { has: value } }, departments: { contacts: { some: { department: is } } }, designations: { contacts: { some: { designation: is } } }, states: { state: is, country }, cities: { city: is, country } };
    const bids: Record<string, Prisma.RfqWhereInput> = { industries: { industry: { contains: value, mode: "insensitive" } }, projectCategories: { projectCategory: is }, currencies: { currency: is }, methodologies: { spec: { path: ["methodology"], string_contains: value } }, audiences: { spec: { path: ["audience"], string_contains: value } } };
    const [companies, requests] = await Promise.all([where[list] ? this.prisma.company.count({ where: { tenantId, ...where[list] } }) : 0, bids[list] ? this.prisma.rfq.count({ where: { tenantId, ...bids[list] } }) : 0]);
    return { companies, bids: requests, known: !!(where[list] || bids[list]) };
  }

  /** Used by "Add" inside a dropdown and by the Master Data page. */
  @Post(":list")
  async add(@CurrentUser() u: AuthUser, @Param("list") list: string, @Body() body: unknown) {
    this.staff(u);
    if (!can(u, "master_data", "edit")) throw new ForbiddenException("You may choose from these lists, not add to them. A Super Admin can give you this right.");
    const b = parse(z.object({ value, note: z.string().trim().max(500).nullish(), data }), body);
    if (b.data?.price && !can(u, "view_selling")) throw new ForbiddenException("You cannot set selling prices");
    if (PLACE_LISTS.includes(list)) return this.master.addPlace(u, list as PlaceList, b.value, b.data ?? {});
    return this.show(u, await this.master.add(u, list, b.value, { note: b.note, data: b.data }));
  }

  /** Renames, removes or restores. Records that already use the old wording keep it. */
  @Patch(":id")
  async change(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    this.manage(u);
    const b = parse(z.object({ value: value.optional(), note: z.string().trim().max(500).nullish(), active: z.boolean().optional(), data }), body);
    if (id.includes("|")) return this.master.changePlace(u, id, b);
    const tenantId = u.tenantId as string;
    const old = await this.prisma.masterItem.findFirst({ where: { id, tenantId, list: { notIn: PLACE_LISTS } } });
    if (!old) throw new NotFoundException("Entry not found");
    await this.master.guard(u, old.list, old.valueKey);
    if (b.data && !can(u, "view_selling")) throw new ForbiddenException("You cannot set selling prices");
    if (b.value) { b.value = masterTidy(old.list, b.value); const wrong = masterProblem(old.list, b.value); if (wrong) throw new BadRequestException(wrong); }
    if (b.value && masterKey(b.value) !== old.valueKey && (await this.prisma.masterItem.findUnique({ where: { tenantId_list_valueKey: { tenantId, list: old.list, valueKey: masterKey(b.value) } } }))) throw new BadRequestException("This entry already exists. Look under removed entries too.");
    // The designations of a department are found by its first name.
    const firstName = b.value && old.list === "departments" ? { ref: old.value } : null;
    if (b.active === false && old.list === "projectCategories" && (await this.prisma.masterItem.count({ where: { tenantId, list: old.list, active: true, id: { not: id } } })) === 0) throw new BadRequestException("Keep at least one project category");
    const r = await this.prisma.masterItem.update({ where: { id }, data: { ...(b.value ? { value: b.value, valueKey: masterKey(b.value) } : {}), ...(b.note !== undefined ? { note: b.note || null } : {}), ...(b.active !== undefined ? { active: b.active } : {}), ...(b.data || firstName ? { data: { ...firstName, ...(old.data as object), ...b.data } } : {}) } });
    await this.audit.log(u, b.active === false ? "master.removed" : b.active ? "master.restored" : "master.changed", { entityType: "MasterItem", entityId: id, before: { value: old.value, note: old.note, active: old.active }, after: { value: r.value, note: r.note, active: r.active }, details: { list: old.list } });
    return this.show(u, r);
  }
}
