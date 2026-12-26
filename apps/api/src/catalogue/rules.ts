import { readFileSync } from "node:fs";
import { join } from "node:path";
import { catalogueNameKey, clientCatalogue, knownFormat, masterKey, RESEARCH, type CatalogueEntry, type EnabledEntry, type EntryAccess } from "@sampbidx/core";
import type { CatalogueEntry as Row, Prisma } from "@prisma/client";
import type { PrismaService } from "../common/prisma.service";

/** Edition of assets/catalogue/catalogue.json. Raise it when entries are added there; they are then added once, switched on for nobody. */
const EDITION = 1;
interface Asset { edition: number; entries: (Partial<CatalogueEntry> & Pick<CatalogueEntry, "kind" | "key" | "name"> & { /** Edition that brought the entry; 1 when it is missing */ since?: number })[] }
export interface Defaults { industries: string[]; products: string[] }

export const entryOf = (r: Row): CatalogueEntry => ({ key: r.key, kind: r.kind as CatalogueEntry["kind"], name: r.name, description: r.description, industryKeys: r.industryKeys, categoryKey: r.categoryKey, parentKey: r.parentKey, serviceKeys: r.serviceKeys, productKeys: r.productKeys, data: r.data as CatalogueEntry["data"], sort: r.sort, active: r.active, locked: r.locked, ownerTenantId: r.ownerTenantId });
/** The keys an industry brings with it when it is switched on: itself and its services. Products are switched on one by one, because each is a product of its own. */
export const withServices = (entries: CatalogueEntry[], industries: string[]) => [...industries, ...entries.filter((e) => e.kind === "SERVICE" && !e.ownerTenantId && e.industryKeys.some((k) => industries.includes(k))).map((e) => e.key)];

/** Puts the start catalogue in the database once. Entries the Console changed or deleted since then stay as they are. */
export async function ensureCatalogue(prisma: PrismaService): Promise<Defaults> {
  const read = (d: unknown): Defaults => ({ industries: [], products: [], ...(d as object) });
  const now = await prisma.catalogueState.findUnique({ where: { id: 1 } }); if (now && now.edition >= EDITION) return read(now.defaults);
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('catalogue'))`;
    const s = await tx.catalogueState.findUnique({ where: { id: 1 } }); if (s && s.edition >= EDITION) return read(s.defaults);
    const a = JSON.parse(readFileSync(join(__dirname, "..", "..", "assets", "catalogue", "catalogue.json"), "utf8")) as Asset;
    await tx.catalogueEntry.createMany({ skipDuplicates: true, data: a.entries.filter((e) => (e.since ?? 1) > (s?.edition ?? 0)).map((e) => ({ kind: e.kind, key: e.key, name: e.name, description: e.description ?? null, industryKeys: e.industryKeys ?? [], categoryKey: e.categoryKey ?? null, parentKey: e.parentKey ?? null, serviceKeys: e.serviceKeys ?? [], productKeys: e.productKeys ?? [], data: (e.data ?? {}) as object, sort: e.sort ?? 0, active: e.active ?? true, origin: "PREDEFINED" })) });
    const defaults = s ? read(s.defaults) : { industries: [RESEARCH], products: [] };
    await tx.catalogueState.upsert({ where: { id: 1 }, create: { id: 1, edition: EDITION, defaults: defaults as object }, update: { edition: EDITION } });
    // Everybody who was there before the catalogue has worked in market research, and goes on with it.
    if (!s) for (const t of await tx.tenant.findMany({ select: { id: true } })) await startClient(tx, t.id, defaults);
    return defaults;
  }, { timeout: 60_000, maxWait: 30_000 });
}
/** Gives a client the starting catalogue, once. The policy row says that it was done, so a client whose access was taken away never gets it back by itself. */
async function startClient(tx: Prisma.TransactionClient, tenantId: string, d: Defaults) {
  const made = await tx.cataloguePolicy.createMany({ data: [{ tenantId }], skipDuplicates: true }); if (!made.count) return;
  const entries = (await tx.catalogueEntry.findMany({ where: { ownerTenantId: null, kind: { in: ["INDUSTRY", "SERVICE", "PRODUCT"] } } })).map(entryOf); const known = new Set(entries.map((e) => e.key));
  await tx.catalogueAccess.createMany({ data: [...new Set([...withServices(entries, d.industries), ...d.products])].filter((k) => known.has(k)).map((entryKey) => ({ tenantId, entryKey, on: true })), skipDuplicates: true });
}
/** The rules of the Console for a client, made together with its starting catalogue the first time. */
export async function policyOf(prisma: PrismaService, tenantId: string) {
  const d = await ensureCatalogue(prisma); const p = await prisma.cataloguePolicy.findUnique({ where: { tenantId } }); if (p) return p;
  await prisma.$transaction((tx) => startClient(tx, tenantId, d)); return prisma.cataloguePolicy.findUniqueOrThrow({ where: { tenantId } });
}
/** Everything a decision needs, read fresh every time: what the Console takes away is gone with the next request of every open session. */
export async function readCatalogue(prisma: PrismaService, tenantId: string) {
  const policy = await policyOf(prisma, tenantId);
  const [rows, access] = await Promise.all([prisma.catalogueEntry.findMany({ where: { OR: [{ ownerTenantId: null }, { ownerTenantId: tenantId }] } }), prisma.catalogueAccess.findMany({ where: { tenantId } })]);
  return { policy, entries: rows.map(entryOf), access: access.map((a) => ({ entryKey: a.entryKey, on: a.on, clientOff: a.clientOff, data: a.data as EntryAccess["data"] })) };
}
export async function enabledCatalogue(prisma: PrismaService, tenantId: string, forManaging = false): Promise<EnabledEntry[]> { const c = await readCatalogue(prisma, tenantId); return clientCatalogue(c.entries, c.access, tenantId, forManaging); }

/** A methodology is a word of Master Data. It goes away together with the services that stand for it. */
const formatOfName = (v: string) => knownFormat(v)?.key ?? `own:${catalogueNameKey(v)}`;
export function closedMethodologies(entries: CatalogueEntry[], on: { key: string }[]): (name: string) => boolean {
  const open = new Set(on.map((e) => e.key)); const by = new Map<string, boolean>();
  for (const e of entries) if (e.kind === "SERVICE" && e.data.methodology) { const k = formatOfName(e.data.methodology); by.set(k, (by.get(k) ?? false) || open.has(e.key)); }
  return (name) => by.get(formatOfName(name)) === false;
}

export interface ListRules { hidden: Set<string>; locked: Set<string>; /** Keys of entries that are taken away, per list */ values: Map<string, Set<string>>; gone: (list: string, valueKey: string, value: string) => boolean }
/** What the Console decided about the common lists for one client, and for everybody. */
export async function listRules(prisma: PrismaService, tenantId: string): Promise<ListRules> {
  const [c, all] = await Promise.all([readCatalogue(prisma, tenantId), prisma.masterGlobal.findMany({ where: { active: false }, select: { list: true, valueKey: true } })]);
  const values = new Map<string, Set<string>>(); const put = (list: string, k: string) => { const s = values.get(list) ?? new Set(); s.add(k); values.set(list, s); };
  for (const g of all) put(g.list, g.valueKey); for (const [list, keys] of Object.entries(c.policy.hiddenValues as Record<string, string[]>)) for (const k of keys) put(list, masterKey(k));
  const closed = closedMethodologies(c.entries, clientCatalogue(c.entries, c.access, tenantId)); const hidden = new Set(c.policy.hiddenLists);
  return { hidden, locked: new Set(c.policy.lockedLists), values, gone: (list, valueKey, value) => hidden.has(list) || !!values.get(list)?.has(valueKey) || (list === "methodologies" && closed(value)) };
}
