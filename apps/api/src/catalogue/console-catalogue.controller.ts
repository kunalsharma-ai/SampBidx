import { BadRequestException, Body, ConflictException, Controller, Delete, Get, NotFoundException, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { allowedByConsole, catalogueNameKey, clientCatalogue, SHARED_ONE_BY_ONE, type CatalogueKind, type EntryAccess } from "@sampbidx/core";
import { Prisma } from "@prisma/client";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Platform } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { parse, z } from "../common/zod";
import { CatalogueService, ENTRY, ENTRY_CHANGE } from "./catalogue.service";
import { addCommon, commonList, commonLists, NEEDED, renameCommon, setCommon } from "./lists";
import { ensureCatalogue, entryOf, policyOf, readCatalogue, withServices } from "./rules";

const SHARE = z.object({ mode: z.enum(["none", "industry", "all", "clients"]), clients: z.array(z.string().uuid()).max(5000).default([]) });
const accessOf = (a: { entryKey: string; on: boolean | null; clientOff: boolean; data: Prisma.JsonValue }): EntryAccess => ({ entryKey: a.entryKey, on: a.on, clientOff: a.clientOff, data: a.data as EntryAccess["data"] });

/**
 * The global catalogue and who gets which part of it. Sharing is written down without the client's own history: the Super Admin of a client
 * must not read in the activity list what was held back.
 */
@Platform()
@Controller("console/catalogue")
export class ConsoleCatalogueController {
  constructor(private prisma: PrismaService, private audit: AuditService, private cat: CatalogueService) {}

  private log(u: AuthUser, action: string, entityId: string, x: { before?: unknown; after?: unknown; details?: Record<string, unknown> }) { return this.audit.log(u, `platform.catalogue_${action}`, { tenantId: null, entityType: "catalogue", entityId, ...x }); }
  private async entries() { await ensureCatalogue(this.prisma); return this.prisma.catalogueEntry.findMany({ orderBy: [{ sort: "asc" }, { name: "asc" }] }); }
  private async client(id: string) { const t = await this.prisma.tenant.findUnique({ where: { id }, select: { id: true, name: true, status: true } }); if (!t) throw new NotFoundException("Client not found"); return t; }

  /** The whole catalogue with the number of clients that can use each entry now, and the matrix of clients and industries. */
  @Get()
  async all() {
    const defaults = await ensureCatalogue(this.prisma); const rows = await this.entries(); const clients = await this.prisma.tenant.findMany({ where: { status: { not: "ARCHIVED" } }, select: { id: true, name: true }, orderBy: { name: "asc" } });
    for (const c of clients) await policyOf(this.prisma, c.id);
    const access = await this.prisma.catalogueAccess.findMany({ where: { tenantId: { in: clients.map((c) => c.id) } } }); const list = rows.map(entryOf); const n = new Map<string, number>(); const names = new Map(clients.map((c) => [c.id, c.name]));
    const policies = new Map((await this.prisma.cataloguePolicy.findMany()).map((p) => [p.tenantId, p])); const byClient = new Map<string, EntryAccess[]>(); for (const a of access) byClient.set(a.tenantId, [...(byClient.get(a.tenantId) ?? []), accessOf(a)]);
    const matrix = clients.map((c) => {
      const mine = clientCatalogue(list, byClient.get(c.id) ?? [], c.id); for (const e of mine) n.set(e.key, (n.get(e.key) ?? 0) + 1); const of = (k: CatalogueKind) => mine.filter((e) => e.kind === k); const services = of("SERVICE");
      return { id: c.id, name: c.name, industries: of("INDUSTRY").map((e) => e.key), products: of("PRODUCT").map((e) => e.key), services: services.length, perIndustry: Object.fromEntries(of("INDUSTRY").map((i) => [i.key, services.filter((s) => !s.own && s.industryKeys.includes(i.key)).length])), own: mine.filter((e) => e.own).length, mayAddServices: policies.get(c.id)?.mayAddServices ?? true };
    });
    return { defaults, clients: matrix, entries: rows.map((r) => ({ ...entryOf(r), owner: r.ownerTenantId ? names.get(r.ownerTenantId) ?? "Archived client" : null, origin: r.origin, version: r.version, updatedAt: r.updatedAt, sharedWith: n.get(r.key) ?? 0 })) };
  }

  @Post()
  async create(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const { share, ...b } = parse(ENTRY.extend({ share: SHARE.default({ mode: "none", clients: [] }) }), body); const all = (await this.entries()).filter((r) => !r.ownerTenantId).map(entryOf);
    const r = await this.cat.create(b, all, u, null); const got = await this.share(u, r.key, share);
    await this.log(u, "added", r.key, { after: { kind: r.kind, name: r.name, description: r.description, data: r.data }, details: { sharedWith: got } }); return { key: r.key, name: r.name, sharedWith: got };
  }
  /** Switches a new entry on for the clients that were named. Sub-services and fields need nothing: they follow what they belong to. */
  private async share(u: AuthUser, key: string, s: z.infer<typeof SHARE>): Promise<number> {
    const r = await this.cat.row(key); if (s.mode === "none" || !SHARED_ONE_BY_ONE.includes(r.kind as CatalogueKind)) return 0;
    const clients = await this.prisma.tenant.findMany({ where: { status: { not: "ARCHIVED" }, ...(s.mode === "clients" ? { id: { in: s.clients } } : {}) }, select: { id: true } }); for (const c of clients) await policyOf(this.prisma, c.id);
    const have = s.mode === "industry" ? new Set((await this.prisma.catalogueAccess.findMany({ where: { entryKey: { in: r.industryKeys }, on: true }, select: { tenantId: true } })).map((a) => a.tenantId)) : null; const to = clients.filter((c) => !have || have.has(c.id));
    await this.prisma.$transaction(to.map((c) => this.prisma.catalogueAccess.upsert({ where: { tenantId_entryKey: { tenantId: c.id, entryKey: key } }, create: { tenantId: c.id, entryKey: key, on: true, updatedById: u.id }, update: { on: true, updatedById: u.id } }))); return to.length;
  }
  @Post("entries/:key/share")
  async shareNow(@CurrentUser() u: AuthUser, @Param("key") key: string, @Body() body: unknown) { const r = await this.cat.row(key); if (r.ownerTenantId) throw new BadRequestException("Take this entry into the global catalogue first"); const s = parse(SHARE, body); const n = await this.share(u, key, s); await this.log(u, "shared", key, { details: { name: r.name, mode: s.mode, clients: n } }); return { sharedWith: n }; }

  @Patch("entries/:key")
  async change(@CurrentUser() u: AuthUser, @Param("key") key: string, @Body() body: unknown) {
    const b = parse(ENTRY_CHANGE, body); const old = await this.cat.row(key); const all = (await this.entries()).filter((r) => !r.ownerTenantId || r.ownerTenantId === old.ownerTenantId).map(entryOf); const r = await this.cat.change(old, b, all, u);
    const pick = (x: typeof r) => ({ name: x.name, description: x.description, active: x.active, locked: x.locked, industryKeys: x.industryKeys, categoryKey: x.categoryKey, serviceKeys: x.serviceKeys, productKeys: x.productKeys, data: { ...(x.data as object), logo: undefined } });
    await this.log(u, b.active === false ? "switched_off" : b.active ? "switched_on" : "changed", key, { before: pick(old), after: pick(r), details: { version: r.version, name: r.name } }); return entryOf(r);
  }
  @Delete("entries/:key")
  async drop(@CurrentUser() u: AuthUser, @Param("key") key: string) { const r = await this.cat.row(key); await this.cat.remove(r); await this.log(u, "deleted", key, { before: entryOf(r) }); return { deleted: true }; }

  /** Takes an entry a client added for itself, with its sub-services and fields, into the global catalogue. The client keeps it; nobody else gets it by that. */
  @Post("entries/:key/publish")
  async publish(@CurrentUser() u: AuthUser, @Param("key") key: string) {
    const r = await this.cat.row(key); if (!r.ownerTenantId) throw new BadRequestException("This entry is part of the global catalogue already"); const tenantId = r.ownerTenantId; const links = [...r.serviceKeys, r.parentKey].filter(Boolean) as string[];
    if (links.length && (await this.prisma.catalogueEntry.count({ where: { key: { in: links }, ownerTenantId: { not: null } } }))) throw new ConflictException("Take over the service this belongs to first");
    const twin = (await this.prisma.catalogueEntry.findMany({ where: { kind: r.kind, ownerTenantId: null, ...(r.parentKey ? { parentKey: r.parentKey } : {}) }, select: { name: true } })).find((x) => r.kind !== "FIELD" && catalogueNameKey(x.name) === catalogueNameKey(r.name)); if (twin) throw new ConflictException(`"${twin.name}" is already in the global catalogue. Rename this entry first.`);
    const inside = r.kind === "SERVICE" ? await this.prisma.catalogueEntry.findMany({ where: { ownerTenantId: tenantId, OR: [{ parentKey: key }, { kind: "FIELD", serviceKeys: { equals: [key] } }] } }) : []; const moved = [r, ...inside];
    await this.prisma.$transaction([this.prisma.catalogueEntry.updateMany({ where: { key: { in: moved.map((x) => x.key) } }, data: { ownerTenantId: null, version: { increment: 1 }, updatedById: u.id } }), ...moved.filter((x) => SHARED_ONE_BY_ONE.includes(x.kind as CatalogueKind)).map((x) => this.prisma.catalogueAccess.upsert({ where: { tenantId_entryKey: { tenantId, entryKey: x.key } }, create: { tenantId, entryKey: x.key, on: true, updatedById: u.id }, update: { on: true, updatedById: u.id } }))]);
    await this.log(u, "published", key, { details: { name: r.name, kind: r.kind, from: tenantId, entries: moved.length } }); return { published: moved.length };
  }
  @Post("order")
  async order(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ keys: z.array(z.string().max(120)).min(2).max(1000) }), body); const rows = await this.prisma.catalogueEntry.findMany({ where: { key: { in: b.keys } } }); if (rows.length !== new Set(b.keys).size || new Set(rows.map((r) => r.kind)).size !== 1) throw new BadRequestException("Only entries of one kind can be put in order");
    // The places these entries already had are given out again, so that the others stay where they are.
    const places = rows.map((r) => r.sort).sort((x, y) => x - y); for (let i = 1; i < places.length; i++) if (places[i] <= places[i - 1]) places[i] = places[i - 1] + 1;
    await this.prisma.$transaction(b.keys.map((key, i) => this.prisma.catalogueEntry.update({ where: { key }, data: { sort: places[i] } }))); await this.log(u, "ordered", b.keys[0], { details: { kind: rows[0].kind, entries: b.keys.length } }); return { ok: true };
  }
  /** Who can use an entry, how many bids carry it, and what was changed about it. */
  @Get("entries/:key/info")
  async info(@Param("key") key: string) {
    const r = await this.cat.row(key); const { clients } = await this.all(); const users: { id: string; name: string }[] = [];
    for (const c of clients) { const x = await readCatalogue(this.prisma, c.id); if (clientCatalogue(x.entries, x.access, c.id).some((e) => e.key === key)) users.push({ id: c.id, name: c.name }); }
    const log = await this.prisma.auditLog.findMany({ where: { entityType: "catalogue", entityId: key, action: { startsWith: "platform.catalogue_" } }, orderBy: { at: "desc" }, take: 50, select: { id: true, at: true, action: true, actorName: true, before: true, after: true, details: true } });
    return { entry: entryOf(r), bids: await this.cat.usage(key), clients: users, history: log.map((x) => ({ ...x, id: x.id.toString() })) };
  }

  /** What a new client starts with. Clients that exist already are not touched. */
  @Put("defaults")
  async defaults(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(z.object({ industries: z.array(z.string().max(120)).max(500), products: z.array(z.string().max(120)).max(500) }), body); const before = await ensureCatalogue(this.prisma); const all = (await this.entries()).filter((r) => !r.ownerTenantId);
    if (!b.industries.every((k) => all.some((e) => e.key === k && e.kind === "INDUSTRY")) || !b.products.every((k) => all.some((e) => e.key === k && e.kind === "PRODUCT"))) throw new BadRequestException("Choose from the catalogue");
    await this.prisma.catalogueState.update({ where: { id: 1 }, data: { defaults: b } }); await this.log(u, "defaults", "defaults", { before, after: b }); return b;
  }

  // ------------------------------------------------------------------ one client
  @Get("clients/:id")
  async oneClient(@Param("id") id: string) {
    const t = await this.client(id); const c = await readCatalogue(this.prisma, id); const by = new Map(c.access.map((a) => [a.entryKey, a])); const live = new Set(clientCatalogue(c.entries, c.access, id).map((e) => e.key));
    const log = await this.prisma.auditLog.findMany({ where: { entityType: "catalogue", entityId: id, action: { startsWith: "platform.catalogue_client" } }, orderBy: { at: "desc" }, take: 50, select: { id: true, at: true, action: true, actorName: true, details: true } });
    return {
      client: t, policy: { mayAddServices: c.policy.mayAddServices, hiddenLists: c.policy.hiddenLists, lockedLists: c.policy.lockedLists, hiddenValues: c.policy.hiddenValues }, lists: await commonLists(this.prisma), history: log.map((x) => ({ ...x, id: x.id.toString() })),
      entries: c.entries.sort((a, b) => a.sort - b.sort).map((e) => { const a = by.get(e.key); return { key: e.key, kind: e.kind, name: e.name, industryKeys: e.industryKeys, categoryKey: e.categoryKey, parentKey: e.parentKey, serviceKeys: e.serviceKeys, productKeys: e.productKeys, active: e.active, locked: e.locked, own: !!e.ownerTenantId, icon: e.data.icon, accent: e.data.accent, type: e.data.type, options: e.data.options?.map((o) => o.value), required: a?.data.required ?? e.data.required ?? false, optionsOff: a?.data.optionsOff ?? [], allowed: allowedByConsole(e, a, id), clientOff: !!a?.clientOff, live: live.has(e.key) }; }),
    };
  }
  /** Switches entries on or off, sets fields to mandatory, hides options and lists. It counts from the next request of everybody at that client. */
  @Put("clients/:id")
  async setClient(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(z.object({
      changes: z.array(z.object({ key: z.string().max(120), on: z.boolean().optional(), required: z.boolean().nullable().optional(), optionsOff: z.array(z.string().max(200)).max(500).optional(), /** For an industry: its services as well */ withServices: z.boolean().optional() })).max(3000).default([]),
      policy: z.object({ mayAddServices: z.boolean(), hiddenLists: z.array(z.string().max(60)).max(60), lockedLists: z.array(z.string().max(60)).max(60), hiddenValues: z.record(z.string().max(60), z.array(z.string().max(400)).max(2000)) }).partial().optional(),
    }), body);
    const t = await this.client(id); const c = await readCatalogue(this.prisma, id); const by = new Map(c.entries.map((e) => [e.key, e])); const had = new Map(c.access.map((a) => [a.entryKey, a])); const next = new Map<string, { on?: boolean; data?: object }>();
    for (const x of b.changes) {
      const e = by.get(x.key); if (!e) throw new BadRequestException("Choose from the catalogue"); const before = had.get(x.key)?.data ?? {}; const data = { ...before, ...(x.required !== undefined ? { required: x.required ?? undefined } : {}), ...(x.optionsOff ? { optionsOff: x.optionsOff } : {}) };
      if ((x.required !== undefined || x.optionsOff) && e.kind !== "FIELD") throw new BadRequestException("Only fields have options"); next.set(x.key, { ...next.get(x.key), ...(x.on !== undefined ? { on: x.on } : {}), data });
      if (x.withServices && e.kind === "INDUSTRY") for (const k of withServices(c.entries, [x.key])) next.set(k, { ...next.get(k), on: x.on ?? true });
    }
    const lists = [...(b.policy?.hiddenLists ?? []), ...(b.policy?.lockedLists ?? []), ...Object.keys(b.policy?.hiddenValues ?? {})]; const known = (await commonLists(this.prisma)).map((l) => l.key); if (lists.some((l) => !known.includes(l))) throw new BadRequestException("Unknown list");
    if (b.policy?.hiddenLists?.some((l) => NEEDED.includes(l))) throw new BadRequestException("Bids cannot be written without currencies and project categories. Lock the list instead.");
    await this.prisma.$transaction(async (tx) => {
      const fresh = [...next].filter(([k]) => !had.has(k)); await tx.catalogueAccess.createMany({ data: fresh.map(([entryKey, x]) => ({ tenantId: id, entryKey, on: x.on ?? null, data: x.data ?? {}, updatedById: u.id })), skipDuplicates: true });
      for (const [entryKey, x] of next) if (had.has(entryKey) && (x.data || had.get(entryKey)!.on !== x.on)) await tx.catalogueAccess.update({ where: { tenantId_entryKey: { tenantId: id, entryKey } }, data: { ...(x.on !== undefined ? { on: x.on } : {}), ...(x.data ? { data: x.data } : {}), updatedById: u.id } });
      if (b.policy) await tx.cataloguePolicy.update({ where: { tenantId: id }, data: { ...b.policy, updatedById: u.id } });
    }, { timeout: 60_000 });
    const names = (on: boolean) => [...next].filter(([, x]) => x.on === on).map(([k]) => by.get(k)!.name); const [gave, took] = [names(true), names(false)];
    await this.log(u, "client_changed", id, { before: b.policy ? { mayAddServices: c.policy.mayAddServices, hiddenLists: c.policy.hiddenLists, lockedLists: c.policy.lockedLists, hiddenValues: c.policy.hiddenValues } : undefined, after: b.policy, details: { client: t.name, on: gave.slice(0, 40), onCount: gave.length, off: took.slice(0, 40), offCount: took.length, fields: b.changes.filter((x) => x.required !== undefined || x.optionsOff).map((x) => by.get(x.key)!.name).slice(0, 40), policy: Object.keys(b.policy ?? {}) } });
    return this.oneClient(id);
  }
  /** Everything at once, or nothing at all. Decisions about single fields and options stay. */
  @Post("clients/:id/all")
  async everything(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const { on } = parse(z.object({ on: z.boolean() }), body); const keys = (await this.entries()).filter((r) => !r.ownerTenantId && SHARED_ONE_BY_ONE.includes(r.kind as CatalogueKind)).map((r) => r.key);
    return this.setClient(u, id, { changes: keys.map((key) => ({ key, on })) });
  }

  // ------------------------------------------------------------------ common lists
  @Get("lists")
  lists() { return commonLists(this.prisma); }
  @Get("lists/:list")
  list(@Param("list") list: string, @Query() query: unknown) { const q = parse(z.object({ q: z.string().max(200).optional(), page: z.coerce.number().int().min(1).max(10_000).optional(), country: z.string().max(2).optional(), removed: z.literal("1").optional() }), query); return commonList(this.prisma, list, { ...q, removed: !!q.removed }); }
  @Post("lists/:list")
  async addToList(@CurrentUser() u: AuthUser, @Param("list") list: string, @Body() body: unknown) {
    const b = parse(z.object({ value: z.string().trim().min(1, "Enter a name").max(200), note: z.string().trim().max(500).nullish(), country: z.string().length(2).optional(), state: z.string().trim().max(200).optional() }), body); const r = await addCommon(this.prisma, u.id, list, b); await this.log(u, "list_added", `${list}:${r.key}`, { details: { list, value: r.value } }); return r;
  }
  @Patch("lists/:list")
  async changeList(@CurrentUser() u: AuthUser, @Param("list") list: string, @Body() body: unknown) {
    const b = parse(z.object({ key: z.string().min(1).max(500), active: z.boolean().optional(), value: z.string().trim().min(1).max(200).optional() }), body);
    if (b.value) { await renameCommon(this.prisma, u.id, list, b.key, b.value); await this.log(u, "list_renamed", `${list}:${b.key}`, { details: { list, from: b.key, to: b.value } }); }
    else if (b.active !== undefined) { const value = await setCommon(this.prisma, u.id, list, b.key, b.active); await this.log(u, b.active ? "list_restored" : "list_removed", `${list}:${b.key}`, { details: { list, value } }); }
    return { ok: true };
  }
}
