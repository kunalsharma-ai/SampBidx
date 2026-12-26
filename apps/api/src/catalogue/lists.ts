import { BadRequestException, NotFoundException } from "@nestjs/common";
import { countryByCode, MASTER_LISTS, masterKey, masterList, masterProblem, masterTidy, PLACE_LISTS, SECTORS, sortMaster } from "@sampbidx/core";
import { Prisma } from "@prisma/client";
import type { PrismaService } from "../common/prisma.service";
import { predefined } from "../master/master";
import { ensurePlaces, placeId, plainText } from "../master/places";

const SIZE = 50;
export interface CommonItem { key: string; value: string; note: string | null; active: boolean; added: boolean }
/** Lists a bid cannot be written without. They can be locked, but not hidden. */
export const NEEDED = ["currencies", "projectCategories"];

/** One common list as every new client gets it: what the program brings, what the Console added, and what it took away. */
export async function commonList(prisma: PrismaService, list: string, o: { q?: string; page?: number; country?: string; removed?: boolean }): Promise<{ total: number; page: number; size: number; items: CommonItem[] }> {
  const def = masterList(list); if (!def) throw new NotFoundException("Unknown list"); const page = Math.max(o.page ?? 1, 1);
  const globals = new Map((await prisma.masterGlobal.findMany({ where: { list } })).map((g) => [g.valueKey, g]));
  if (PLACE_LISTS.includes(list)) {
    await ensurePlaces(prisma); const off = [...globals.values()].filter((g) => !g.active).map((g) => g.valueKey); const words = plainText(o.q ?? "").split(" ").filter(Boolean);
    const where: Prisma.PlaceWhereInput = { list, ...(o.country ? { country: o.country.toUpperCase() } : {}), AND: words.map((w) => ({ search: { contains: w } })), ...(o.removed ? { id: { in: off } } : {}) };
    const [total, rows] = await Promise.all([prisma.place.count({ where }), prisma.place.findMany({ where, orderBy: [{ population: "desc" }, { name: "asc" }], skip: (page - 1) * SIZE, take: SIZE })]);
    return { total, page, size: SIZE, items: rows.map((p) => ({ key: p.id, value: p.name, note: [p.state, countryByCode(p.country)?.name ?? p.country].filter(Boolean).join(", "), active: !off.includes(p.id), added: globals.get(p.id)?.active === true })) };
  }
  const by = new Map<string, CommonItem>(); const put = (value: string, note: string | null, added = false) => { const key = masterKey(value); if (!by.has(key)) by.set(key, { key, value, note, active: globals.get(key)?.active !== false, added }); };
  for (const v of def.defaults) put(v, null); for (const p of predefined()) if (p.list === list && p.active) put(p.value, p.note); if (list === "industries") for (const v of SECTORS) put(v, null); for (const g of globals.values()) if (g.active) put(g.value, g.note, true);
  const words = masterKey(o.q ?? "").split(" ").filter(Boolean); const rows = sortMaster(list, [...by.values()].filter((x) => (!o.removed || !x.active) && words.every((w) => x.key.includes(w))));
  return { total: rows.length, page, size: SIZE, items: rows.slice((page - 1) * SIZE, page * SIZE) };
}
export const commonLists = async (prisma: PrismaService) => { const n = await prisma.masterGlobal.groupBy({ by: ["list", "active"], _count: { _all: true } }); return MASTER_LISTS.map((l) => ({ key: l.key, label: l.label, one: l.one, hint: l.hint, place: PLACE_LISTS.includes(l.key), needed: NEEDED.includes(l.key), added: n.find((x) => x.list === l.key && x.active)?._count._all ?? 0, removed: n.find((x) => x.list === l.key && !x.active)?._count._all ?? 0 })); };

/** Adds an entry to a common list of every client. Clients that have it already keep their own. */
export async function addCommon(prisma: PrismaService, by: string, list: string, b: { value: string; note?: string | null; country?: string; state?: string }) {
  if (!masterList(list)) throw new NotFoundException("Unknown list"); const value = masterTidy(list, b.value), wrong = masterProblem(list, value); if (wrong) throw new BadRequestException(wrong); const note = b.note || null;
  if (PLACE_LISTS.includes(list)) {
    if (!countryByCode(b.country ?? "")) throw new BadRequestException("Choose the country first"); await ensurePlaces(prisma); const country = b.country!.toUpperCase(), state = list === "cities" ? b.state ?? "" : ""; const id = placeId(list, country, state, value);
    const zone = (await prisma.place.findFirst({ where: { list: "states", country, ...(state ? { name: { equals: state, mode: "insensitive" } } : {}) } }))?.timeZone ?? "";
    await prisma.place.createMany({ data: [{ id, list, country, state, name: value, search: plainText(value), timeZone: zone }], skipDuplicates: true });
    await prisma.masterGlobal.upsert({ where: { list_valueKey: { list, valueKey: id } }, create: { list, value, valueKey: id, note, createdById: by }, update: { active: true } }); return { key: id, value };
  }
  const key = masterKey(value);
  await prisma.$transaction(async (tx) => {
    await tx.masterGlobal.upsert({ where: { list_valueKey: { list, valueKey: key } }, create: { list, value, valueKey: key, note, createdById: by }, update: { active: true, value, note } });
    // Organisations whose lists were never opened get the entry when these are filled.
    await tx.$executeRaw`INSERT INTO "MasterItem" ("id", "tenantId", "list", "value", "valueKey", "note", "data", "active", "origin", "updatedAt") SELECT gen_random_uuid()::text, "id", ${list}, ${value}, ${key}, ${note}, ${JSON.stringify(list === "departments" ? { ref: value } : {})}::jsonb, true, 'CONSOLE', now() FROM "Tenant" WHERE "masterListsVersion" >= 3 ON CONFLICT ("tenantId", "list", "valueKey") DO NOTHING`;
  });
  return { key, value };
}
/** Takes an entry away from every client or gives it back. Records that carry the word keep it. */
export async function setCommon(prisma: PrismaService, by: string, list: string, valueKey: string, active: boolean) {
  const place = PLACE_LISTS.includes(list) ? await prisma.place.findUnique({ where: { id: valueKey } }) : null;
  const old = place ? { value: place.name } : (await commonList(prisma, list, { q: valueKey })).items.find((x) => x.key === valueKey) ?? (await prisma.masterItem.findFirst({ where: { list, valueKey } })); if (!old) throw new NotFoundException("Entry not found");
  await prisma.masterGlobal.upsert({ where: { list_valueKey: { list, valueKey } }, create: { list, value: old.value, valueKey, active, createdById: by }, update: { active } }); return old.value;
}
/** Another wording for every client. An organisation that renamed the entry itself keeps its own. */
export async function renameCommon(prisma: PrismaService, by: string, list: string, valueKey: string, to: string) {
  if (PLACE_LISTS.includes(list)) throw new BadRequestException("Add the place under its new name and take the old one away"); const value = masterTidy(list, to), wrong = masterProblem(list, value); if (wrong) throw new BadRequestException(wrong); const key = masterKey(value);
  if (key === valueKey) { await prisma.masterItem.updateMany({ where: { list, valueKey }, data: { value } }); await prisma.masterGlobal.upsert({ where: { list_valueKey: { list, valueKey } }, create: { list, value, valueKey, createdById: by }, update: { value } }); return; }
  if ((await commonList(prisma, list, { q: key })).items.some((x) => x.key === key)) throw new BadRequestException("This entry already exists. Look under the ones that were taken away too.");
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`UPDATE "MasterItem" m SET "value" = ${value}, "valueKey" = ${key}, "updatedAt" = now() WHERE "list" = ${list} AND "valueKey" = ${valueKey} AND NOT EXISTS (SELECT 1 FROM "MasterItem" x WHERE x."tenantId" = m."tenantId" AND x."list" = ${list} AND x."valueKey" = ${key})`;
    await tx.masterGlobal.upsert({ where: { list_valueKey: { list, valueKey } }, create: { list, value: valueKey, valueKey, active: false, createdById: by }, update: { active: false } });
  });
  await addCommon(prisma, by, list, { value });
}
