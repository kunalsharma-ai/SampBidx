import { randomBytes } from "node:crypto";
import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from "@nestjs/common";
import { CATALOGUE_FIELD_TYPES, CATALOGUE_KINDS, catalogueNameKey, catalogueSlug, CHOICE_TYPES, clientCatalogue, readChoice, RESEARCH, similarEntries, specParts, type BidChoice, type BidScope, type CatalogueEntry, type CatalogueFieldType, type CatalogueKind, type EnabledEntry, type EntryData } from "@sampbidx/core";
import { Prisma, type CatalogueEntry as Row } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import type { AuthUser } from "../common/context";
import { z } from "../common/zod";
import { closedMethodologies, enabledCatalogue, entryOf, readCatalogue } from "./rules";

const text = (max: number) => z.string().trim().max(max); const keys = z.array(z.string().max(120)).max(300);
const words = z.array(text(120).min(1)).max(200);
const CHOICE = z.string().trim().min(1, "Write a text for every option").max(200);
/** Everything one can write about an entry besides its name. Unknown things are refused, so nothing hides in the data. */
const DATA = z.object({
  icon: text(40), accent: z.string().regex(/^#[0-9A-Fa-f]{6}$/, "Choose a colour"), logo: z.string().max(400_000).regex(/^data:image\/(png|jpeg|webp|svg\+xml);base64,/, "Upload a picture").nullable(), aka: text(500), category: text(120), methodology: text(200), part: z.enum(["quantitative", "qualitative", "other"]), audienceOnly: z.boolean(), units: words, plans: words, licences: words, support: words, modules: words,
  type: z.enum(Object.keys(CATALOGUE_FIELD_TYPES) as [CatalogueFieldType]), options: z.array(z.object({ value: CHOICE, when: z.array(CHOICE).max(200).optional(), off: z.boolean().optional() })).max(500).refine((v) => new Set(v.map((o) => o.value.toLowerCase())).size === v.length, "An option is listed twice"), default: z.unknown(), required: z.boolean(), hint: text(300), min: z.number(), max: z.number(), dependsOn: z.string().max(120).nullable().transform((v) => v ?? undefined), internal: z.boolean(), roles: z.array(z.enum(["super", "admin", "member"])).max(3),
}).partial().strict();
export const ENTRY = z.object({ kind: z.enum(Object.keys(CATALOGUE_KINDS) as [CatalogueKind]), name: text(160).min(2, "Enter a name"), description: text(1000).nullish(), industryKeys: keys.default([]), categoryKey: z.string().max(120).nullish(), parentKey: z.string().max(120).nullish(), serviceKeys: keys.default([]), productKeys: keys.default([]), data: DATA.default({}), confirm: z.boolean().default(false) });
export const ENTRY_CHANGE = z.object({ name: text(160).min(2, "Enter a name"), description: text(1000).nullable(), industryKeys: keys, categoryKey: z.string().max(120).nullable(), parentKey: z.string().max(120), serviceKeys: keys, productKeys: keys, data: DATA, active: z.boolean(), locked: z.boolean(), confirm: z.boolean() }).partial();
export type EntryInput = z.infer<typeof ENTRY>;
export const BID_CHOICE = z.object({ industryKey: z.string().max(120), productKeys: keys.default([]), services: z.array(z.object({ key: z.string().max(120), subs: keys.default([]) })).max(60, "Choose at most 60 services").default([]), fields: z.record(z.string().max(120), z.unknown()).default({}) });
type Specs = { country: string; values: Record<string, unknown> }[];
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v).trim());

/** The global catalogue, what each client sees of it, and the check of every choice on a bid. */
@Injectable()
export class CatalogueService {
  constructor(private prisma: PrismaService) {}

  /** What a client may use now. Other parts of the program ask this and never read the tables themselves. */
  enabled(tenantId: string, forManaging = false): Promise<EnabledEntry[]> { return enabledCatalogue(this.prisma, tenantId, forManaging); }
  policy(tenantId: string) { return readCatalogue(this.prisma, tenantId).then((c) => c.policy); }

  // ------------------------------------------------------------------ bids
  /** Checks what was chosen on a bid and gives the columns to store. Without a choice the bid is a research bid, as it always was, if the client may still write those. */
  async choose(u: AuthUser, choice: BidChoice | undefined, before?: BidScope | null): Promise<{ industryKey: string; productKeys: string[]; serviceKeys: string[]; scope: Prisma.InputJsonObject | typeof Prisma.DbNull }> {
    const on = await this.enabled(u.tenantId as string);
    if (!choice) { if (!on.some((e) => e.key === RESEARCH)) throw new BadRequestException("Choose an industry for this bid"); return { industryKey: RESEARCH, productKeys: [], serviceKeys: [], scope: Prisma.DbNull }; }
    const r = readChoice(choice, on, u.level, before); if ("problem" in r) throw new BadRequestException({ message: r.problem, ...(r.field ? { fields: [{ path: `choice.fields.${r.field}`, message: r.problem }] } : {}) });
    if (!r.scope.services.length && choice.industryKey !== RESEARCH) throw new BadRequestException("Choose at least one service");
    return { industryKey: r.scope.industry.key, productKeys: r.scope.products.map((p) => p.key), serviceKeys: r.scope.services.map((s) => s.key), scope: r.scope as unknown as Prisma.InputJsonObject };
  }
  /**
   * Checks the rows of a bid against its choice. In a research bid no methodology may be added whose service was switched off. In every other bid a row belongs to
   * one of the chosen services, and gets its name from there, so that nobody can write a service into a bid that was never shared.
   */
  async rows(tenantId: string, bid: { industryKey: string; category: string; scope: unknown }, specs: Specs, before: Specs = []): Promise<void> {
    const parts = specs.flatMap((s) => specParts(s.country, s.values, bid.category)); const scope = bid.scope as BidScope | null;
    if (bid.industryKey === RESEARCH || !scope) {
      if (parts.some((p) => p.values.svc)) throw new BadRequestException("Choose the industry of these services first");
      const had = new Set(before.flatMap((s) => specParts(s.country, s.values, bid.category)).map((p) => str(p.values.methodology))); const fresh = [...new Set(parts.map((p) => str(p.values.methodology)))].filter((m) => m && !had.has(m)); if (!fresh.length) return;
      const c = await readCatalogue(this.prisma, tenantId); const closed = closedMethodologies(c.entries, clientCatalogue(c.entries, c.access, tenantId)); const bad = fresh.find(closed);
      if (bad) throw new BadRequestException(`"${bad}" is not available to your organisation`); return;
    }
    if (bid.category !== "other") throw new BadRequestException("Bids of this industry are written with services");
    for (const p of parts) {
      const s = scope.services.find((x) => x.key === p.values.svc); if (!s) throw new BadRequestException("Choose the service of every row from the services of this bid");
      const prd = str(p.values.prd), product = scope.products.find((x) => x.key === prd); if (prd && !product) throw new BadRequestException("Choose the product of every row from the products of this bid");
      // specParts hands out copies for the first group, so the checked names are written where they are stored.
      const at = specs.find((x) => x.country === p.country)!.values; const v = p.group ? ((at.groups as Record<string, Record<string, unknown>>)[p.group]) : at;
      v.methodology = product ? `${product.name}: ${s.name}` : s.name; v.subs = s.subs.map((x) => x.name); v.unit = str(v.unit).slice(0, 40) || "Project"; if (!s.subs.length) delete v.subs;
    }
  }
  /** Takes the rows of services that were removed from the choice out of the countries. */
  withoutRemoved(specs: { country: string; values: Record<string, unknown>; overridden: string[]; locked: boolean }[], c: { serviceKeys: string[]; productKeys: string[] }) {
    const keeps = (v: Record<string, unknown>) => !v.svc || (c.serviceKeys.includes(str(v.svc)) && (!v.prd || c.productKeys.includes(str(v.prd))));
    return specs.flatMap((s) => {
      const { groups, ...main } = s.values as Record<string, unknown> & { groups?: Record<string, Record<string, unknown>> };
      const kept = Object.fromEntries(Object.entries(groups ?? {}).filter(([, v]) => keeps(v))); const first = main.off || !keeps(main) ? { off: true } : main;
      return "off" in first && first.off && !Object.keys(kept).length ? [] : [{ ...s, values: { ...first, ...(Object.keys(kept).length ? { groups: kept } : {}) } }];
    });
  }

  // ------------------------------------------------------------------ writing entries
  async key(kind: CatalogueKind, name: string, own: boolean): Promise<string> {
    const base = `${own ? `own-${randomBytes(4).toString("hex")}-` : ""}${kind === "FIELD" ? "f-" : kind === "CATEGORY" ? "c-" : ""}${catalogueSlug(name)}`;
    for (let i = 1; ; i++) { const k = i === 1 ? base : `${base}-${i}`; if (!(await this.prisma.catalogueEntry.findUnique({ where: { key: k }, select: { id: true } }))) return k; }
  }
  async row(key: string): Promise<Row> { const r = await this.prisma.catalogueEntry.findUnique({ where: { key } }); if (!r) throw new NotFoundException("Entry not found"); return r; }

  /** Every link has to lead to an entry of the right kind among `all`, and an entry needs the links its kind cannot do without. */
  checkLinks(e: Pick<CatalogueEntry, "kind" | "industryKeys" | "serviceKeys" | "productKeys"> & { key?: string; categoryKey?: string | null; parentKey?: string | null; data: EntryData }, all: CatalogueEntry[]) {
    const by = new Map(all.map((x) => [x.key, x])); const is = (k: string, kind: CatalogueKind) => by.get(k)?.kind === kind; const bad = (m: string): never => { throw new BadRequestException(m); };
    if (!e.industryKeys.every((k) => is(k, "INDUSTRY"))) bad("Choose the industries from the list"); if (!e.serviceKeys.every((k) => is(k, "SERVICE"))) bad("Choose the services from the list"); if (!e.productKeys.every((k) => is(k, "PRODUCT"))) bad("Choose the products from the list");
    if (e.categoryKey && !is(e.categoryKey, "CATEGORY")) bad("Choose the category from the list");
    if (["CATEGORY", "PRODUCT", "SERVICE"].includes(e.kind) && !e.industryKeys.length) bad("Choose at least one industry");
    if (e.kind === "SUBSERVICE" && !is(e.parentKey ?? "", "SERVICE")) bad("Choose the service this belongs to");
    if (e.kind !== "FIELD") return; const d = e.data;
    if (!d.type) bad("Choose the type of the field"); if (CHOICE_TYPES.includes(d.type!) && !d.options?.length) bad("Add at least one option");
    if (d.type === "dependent" && !d.dependsOn) bad("Choose the field this dropdown depends on"); if (d.min !== undefined && d.max !== undefined && d.min > d.max) bad("The smallest number is larger than the largest one");
    // Two dropdowns that wait for each other could never be filled in.
    for (let k = d.dependsOn, n = 0; k; k = by.get(k)?.data.dependsOn, n++) if (!is(k, "FIELD") || k === e.key || n > 20) bad("Choose another field to depend on");
  }
  /** Tells about the same or nearly the same name before a second entry is made. Only entries the person can see are named. */
  checkDouble(e: { kind: CatalogueKind; name: string; key?: string; parentKey?: string | null; industryKeys: string[] }, all: CatalogueEntry[], confirmed: boolean) {
    const near = similarEntries(e.name, all.filter((x) => x.kind === e.kind && x.key !== e.key && (e.kind !== "SUBSERVICE" || x.parentKey === e.parentKey) && (!["FIELD", "CATEGORY"].includes(e.kind) || x.industryKeys.some((k) => e.industryKeys.includes(k)))));
    const same = near.find((x) => x.exact); if (same && !confirmed) throw new ConflictException({ message: `"${same.entry.name}" is already in the catalogue${same.entry.active ? "" : ", switched off"}. Use it, or confirm that you want a second one.`, similar: near.slice(0, 5).map((x) => ({ key: x.entry.key, name: x.entry.name, exact: x.exact })) });
  }
  /** How many bids carry an entry, for one client or for all. Only the number leaves this place. */
  async usage(key: string, tenantId?: string): Promise<number> {
    const n = await this.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM "Bid" WHERE ("industryKey" = ${key} OR ${key} = ANY("serviceKeys") OR ${key} = ANY("productKeys") OR strpos(COALESCE("scope"::text, ''), ${`"key": ${JSON.stringify(key)}`}) > 0) ${tenantId ? Prisma.sql`AND "tenantId" = ${tenantId}` : Prisma.empty}`;
    return n[0].n;
  }
  async remove(r: Row) {
    if (r.locked) throw new ConflictException("This entry is locked. Unlock it first.");
    const n = await this.usage(r.key); if (n) throw new ConflictException(`${n} ${n === 1 ? "bid uses" : "bids use"} "${r.name}". Switch it off instead, then nobody can choose it any more and the bids keep it.`);
    const inside = await this.prisma.catalogueEntry.count({ where: r.kind === "INDUSTRY" ? { industryKeys: { has: r.key }, kind: { in: ["SERVICE", "PRODUCT"] } } : r.kind === "PRODUCT" ? { productKeys: { has: r.key }, kind: "SERVICE" } : { id: "-" } });
    if (inside) throw new ConflictException(`"${r.name}" still has ${inside} ${inside === 1 ? "entry" : "entries"}. Move or delete them first, or switch it off.`);
    const depends = r.kind === "FIELD" ? await this.prisma.catalogueEntry.findFirst({ where: { kind: "FIELD", data: { path: ["dependsOn"], equals: r.key } }, select: { name: true } }) : null; if (depends) throw new ConflictException(`"${depends.name}" depends on this field. Change it first.`);
    await this.prisma.$transaction(async (tx) => {
      const subs = r.kind === "SERVICE" ? (await tx.catalogueEntry.findMany({ where: { parentKey: r.key }, select: { key: true } })).map((x) => x.key) : [];
      // A field that was only for this service would otherwise appear on every service of the industry.
      const only = r.kind === "SERVICE" ? (await tx.catalogueEntry.findMany({ where: { kind: "FIELD", serviceKeys: { equals: [r.key] } }, select: { key: true } })).map((x) => x.key) : [];
      const gone = [r.key, ...subs, ...only]; await tx.catalogueAccess.deleteMany({ where: { entryKey: { in: gone } } }); await tx.catalogueEntry.deleteMany({ where: { key: { in: gone } } });
      if (r.kind === "CATEGORY") await tx.catalogueEntry.updateMany({ where: { categoryKey: r.key }, data: { categoryKey: null } });
      for (const f of ["industryKeys", "serviceKeys", "productKeys"] as const) await tx.$executeRaw`UPDATE "CatalogueEntry" SET ${Prisma.raw(`"${f}"`)} = array_remove(${Prisma.raw(`"${f}"`)}, ${r.key}) WHERE ${r.key} = ANY(${Prisma.raw(`"${f}"`)})`;
    });
  }
  async create(b: EntryInput, all: CatalogueEntry[], by: AuthUser, own: string | null): Promise<Row> {
    const e = { kind: b.kind, name: b.name, description: b.description || null, industryKeys: [...new Set(b.industryKeys)], categoryKey: b.kind === "SERVICE" ? b.categoryKey || null : null, parentKey: b.kind === "SUBSERVICE" ? b.parentKey ?? null : null, serviceKeys: b.kind === "FIELD" ? [...new Set(b.serviceKeys)] : [], productKeys: ["SERVICE", "FIELD"].includes(b.kind) ? [...new Set(b.productKeys)] : [], data: b.data as EntryData };
    this.checkLinks(e, all); this.checkDouble(e, all, b.confirm);
    const last = await this.prisma.catalogueEntry.aggregate({ where: { kind: b.kind }, _max: { sort: true } });
    return this.prisma.catalogueEntry.create({ data: { ...e, data: e.data as object, key: await this.key(b.kind, b.name, !!own), sort: (last._max.sort ?? 0) + 1, ownerTenantId: own, origin: own ? "CLIENT" : "CONSOLE", createdById: by.id, updatedById: by.id } });
  }
  async change(r: Row, b: z.infer<typeof ENTRY_CHANGE>, all: CatalogueEntry[], by: AuthUser): Promise<Row> {
    if (r.locked && b.locked !== false) throw new ConflictException("This entry is locked. Unlock it first.");
    const { confirm, data, ...rest } = b; const old = entryOf(r); const merged = { ...old.data, ...(data as EntryData | undefined) }; for (const k of Object.keys(merged) as (keyof EntryData)[]) if (merged[k] === undefined || merged[k] === null) delete merged[k];
    const next = { ...old, ...rest, data: merged }; if (data || rest.industryKeys || rest.serviceKeys || rest.productKeys || rest.categoryKey !== undefined || rest.parentKey) this.checkLinks(next, all.map((x) => (x.key === r.key ? { ...x, data: merged } : x)));
    if (rest.name && catalogueNameKey(rest.name) !== catalogueNameKey(r.name)) this.checkDouble(next, all, !!confirm);
    return this.prisma.catalogueEntry.update({ where: { id: r.id }, data: { ...rest, data: merged as object, version: { increment: 1 }, updatedById: by.id } });
  }
  /** Only for people the client trusts with its lists, and only while the Console allows it. */
  async mayAdd(tenantId: string) { if (!(await this.policy(tenantId)).mayAddServices) throw new ForbiddenException("Your organisation uses the shared catalogue and cannot add services of its own. Ask the Console for a new service."); }
}
