import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { masterKey } from "@sampbidx/core";
import { Prisma } from "@prisma/client";
import type { PrismaService } from "../common/prisma.service";

export type PlaceList = "states" | "cities";
export type PlaceData = { country?: string; state?: string; timeZone?: string };
/** One entry as the search returns it: from the shared directory, or the organisation's own when `itemId` is set. */
export type PlaceRow = { id: string; itemId: string | null; value: string; country: string; state: string; timeZone: string; note: string | null; active: boolean; fits: boolean };

/** Lower case without accents, so that "Sao Paulo" finds "São Paulo". */
export const plainText = (v: string) => masterKey(v).normalize("NFD").replace(/\p{M}/gu, "");
/** The same place has the same id in the directory and in the entries of an organisation. */
export const placeId = (list: string, country: string, state: string, name: string) => [list, country.toUpperCase(), list === "states" ? "" : masterKey(state), masterKey(name)].join("|");

/** Reads the file: Z = time zones, S = a state, P = the state of the city lines that follow. */
function* read() {
  const lines = gunzipSync(readFileSync(join(__dirname, "..", "..", "assets", "master", "places.tsv.gz"))).toString("utf8").split("\n");
  let zones: string[] = [], country = "", state = "";
  for (const line of lines) {
    const p = line.split("\t");
    if (p[0] === "Z" && !zones.length) zones = p.slice(1);
    else if (p[0] === "S" && p.length === 4) yield { list: "states", country: p[1], state: "", name: p[2], timeZone: zones[Number(p[3])], population: 0 };
    else if (p[0] === "P" && p.length === 3 && /^[A-Z]{2}$/.test(p[1])) { country = p[1]; state = p[2]; }
    else yield { list: "cities", country, state, name: p[0], timeZone: zones[Number(p[1])], population: Number(p[2] || 0) };
  }
}

/** Fills the shared directory once per installation. It takes a few seconds; a second caller waits for the first one. */
export async function ensurePlaces(prisma: PrismaService) {
  if (await prisma.place.findFirst({ select: { id: true } })) return;
  await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('places'))`;
    if (await tx.place.findFirst({ select: { id: true } })) return;
    const send = (rows: object[]) => tx.$executeRaw`INSERT INTO "Place" ("id", "list", "country", "state", "name", "search", "timeZone", "population")
      SELECT * FROM jsonb_to_recordset(${JSON.stringify(rows)}::jsonb) AS r("id" text, "list" text, "country" text, "state" text, "name" text, "search" text, "timeZone" text, "population" int) ON CONFLICT DO NOTHING`;
    let part: object[] = [];
    for (const r of read()) { part.push({ ...r, id: placeId(r.list, r.country, r.state, r.name), search: plainText(r.name) }); if (part.length === 20_000) { await send(part); part = []; } }
    await send(part);
  }, { timeout: 120_000, maxWait: 60_000 });
}

/** Numbers for the overview: the directory, without what the organisation removed, plus its own entries. */
export async function countPlaces(prisma: PrismaService, tenantId: string) {
  const [all, own] = await Promise.all([
    prisma.place.groupBy({ by: ["list"], _count: { _all: true } }),
    prisma.$queryRaw<{ list: string; removed: number; added: number }[]>`SELECT m."list", count(*) FILTER (WHERE NOT m."active")::int AS removed, (count(*) FILTER (WHERE m."active" AND p."id" IS NULL) - count(*) FILTER (WHERE NOT m."active" AND p."id" IS NOT NULL))::int AS added
      FROM "MasterItem" m LEFT JOIN "Place" p ON p."id" = m."valueKey" WHERE m."tenantId" = ${tenantId} AND m."list" IN ('states', 'cities') GROUP BY m."list"`,
  ]);
  return (list: string) => { const o = own.find((x) => x.list === list); return { total: (all.find((x) => x.list === list)?._count._all ?? 0) + (o?.added ?? 0), removed: o?.removed ?? 0 }; };
}

/**
 * Searches states or cities. An exact name comes first, then places in the chosen state, then larger cities.
 * `shared` leaves out what the organisation changed or added itself, for forms outside the app.
 */
export async function searchPlaces(prisma: PrismaService, tenantId: string, list: PlaceList, o: { q?: string; country?: string; state?: string; only?: boolean; removed?: boolean; page?: number; size?: number; shared?: boolean; hidden?: string[] }) {
  await ensurePlaces(prisma);
  const q = plainText(o.q ?? "").slice(0, 200), size = Math.min(Math.max(o.size ?? 50, 1), 100), page = Math.max(o.page ?? 1, 1), country = (o.country ?? "").toUpperCase(), state = masterKey(o.state ?? "");
  const words = q.split(" ").filter(Boolean).map((w) => Prisma.sql`AND position(${w} in "search") > 0`); const none = Prisma.empty;
  const filter = Prisma.sql`${country ? Prisma.sql`AND "country" = ${country}` : none} ${state && o.only ? Prisma.sql`AND lower("state") = ${state}` : none} ${words.length ? Prisma.join(words, " ") : none} ${o.hidden?.length ? Prisma.sql`AND "id" <> ALL(${o.hidden})` : none}`;
  const own = Prisma.sql`SELECT m."valueKey" AS "id", m."id" AS "itemId", m."value" AS "name", COALESCE(m."data"->>'country', '') AS "country", COALESCE(m."data"->>'state', '') AS "state", COALESCE(m."data"->>'timeZone', '') AS "timeZone", COALESCE(m."data"->>'search', lower(m."value")) AS "search", COALESCE(p."population", 0) AS "population", m."note", m."active"
    FROM "MasterItem" m LEFT JOIN "Place" p ON p."id" = m."valueKey" WHERE m."tenantId" = ${tenantId} AND m."list" = ${list} AND m."active" = ${!o.removed}`;
  const shared = Prisma.sql`SELECT p."id", NULL AS "itemId", p."name", p."country", p."state", p."timeZone", p."search", p."population", NULL AS "note", true AS "active" FROM "Place" p WHERE p."list" = ${list} ${country ? Prisma.sql`AND p."country" = ${country}` : none}
    ${o.shared ? none : Prisma.sql`AND NOT EXISTS (SELECT 1 FROM "MasterItem" x WHERE x."tenantId" = ${tenantId} AND x."list" = ${list} AND x."valueKey" = p."id")`}`;
  const from = o.removed ? own : o.shared ? shared : Prisma.sql`${own} UNION ALL ${shared}`;
  const fits = state ? Prisma.sql`lower("state") = ${state}` : Prisma.sql`false`;
  const rows = await prisma.$queryRaw<(PlaceRow & { n: number })[]>`SELECT "id", "itemId", "name" AS "value", "country", "state", "timeZone", "note", "active", ${fits} AS "fits", (count(*) OVER ())::int AS "n" FROM (${from}) a WHERE true ${filter}
    ORDER BY (${state && q ? 1 : 0} = 1 AND ${fits}) DESC, ("search" = ${q}) DESC, "fits" DESC, "population" DESC, "search", "country", "state" LIMIT ${size} OFFSET ${(page - 1) * size}`;
  return { total: rows[0]?.n ?? 0, page, size, rows };
}
