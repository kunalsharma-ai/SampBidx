import { BadRequestException, Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Param, Patch, Post, Query, Res } from "@nestjs/common";
import { Prisma } from "@prisma/client";
import type { Response } from "express";
import { ACCESS_ACTIONS, ACCESS_LEVELS, CONTROL_SCOPES, CONTROL_STATES, CUSTOM_RECORDS, CUSTOM_TYPES, NODE_KINDS, PARTS, dependants, fieldSlug, levelOfRole, masterKey, masterList, masterProblem, masterTidy, type CustomRecord, type NodeKind } from "@sampbidx/core";
import { REGISTRY } from "@sampbidx/core/dist/registry.generated";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CurrentUser, Platform } from "../common/decorators";
import type { AuthUser } from "../common/context";
import { sendCsv } from "../common/csv";
import { parse, z } from "../common/zod";
import { ControlService, type Change } from "./control.service";

const text = (max: number) => z.string().trim().max(max);
const effect = z.object({
  state: z.enum(CONTROL_STATES).optional(), label: text(80).optional(), hint: text(300).optional(), order: z.number().int().min(0).max(999).optional(), required: z.boolean().optional(), default: text(500).optional(),
  min: z.number().optional(), max: z.number().optional(), minLength: z.number().int().min(0).max(5000).optional(), maxLength: z.number().int().min(1).max(100_000).optional(), pattern: z.string().max(120).optional(), patternText: text(200).optional(),
  level: z.enum(ACCESS_LEVELS).optional(), actions: z.array(z.enum(ACCESS_ACTIONS)).max(9).optional(),
}).strict();
const change = z.object({ node: z.string().min(3).max(400), scope: z.enum(CONTROL_SCOPES), tenantId: z.string().uuid().nullish(), target: z.string().max(60).nullish(), effect: effect.nullable(), strict: z.boolean().optional(), startsAt: z.coerce.date().nullish(), until: z.coerce.date().nullish() });
const batch = z.object({ changes: z.array(change).min(1).max(300), reason: text(500).default(""), confirm: z.boolean().default(false) });
const customField = z.object({ record: z.enum(Object.keys(CUSTOM_RECORDS) as [CustomRecord]), label: text(80).min(2, "Enter a name"), hint: text(200).default(""), type: z.enum(Object.keys(CUSTOM_TYPES) as [keyof typeof CUSTOM_TYPES]), options: z.array(text(120).min(1)).max(200).default([]), required: z.boolean().default(false), order: z.number().int().min(0).max(999).default(0), tenantId: z.string().uuid().nullish() });
type Query_ = Record<string, string>;
const ORDER = new Map([...REGISTRY.menu.map((m) => `${m.kind}:${m.key}`), ...REGISTRY.pages.map((p) => `page:${p.path}`)].map((k, i) => [k, i]));

/** The control centre: one place from which the Console Admin steers everything in the application. docs/FEATURE-CONTROL.md */
@Platform()
@Controller("console/control")
export class ControlController {
  constructor(private prisma: PrismaService, private audit: AuditService, private control: ControlService) {}

  @Get("summary")
  async summary() {
    const [kinds, fresh, standing, last, people, companies, ops] = await Promise.all([
      this.prisma.controlNode.groupBy({ by: ["kind"], where: { retiredAt: null }, _count: true }), this.prisma.controlNode.count({ where: { retiredAt: null, reviewedAt: null } }), this.control.standing(),
      this.prisma.controlChange.findMany({ orderBy: { id: "desc" }, take: 6 }), this.prisma.user.count({ where: { status: "ACTIVE", isPlatform: false, deletedAt: null } }), this.prisma.tenant.count({ where: { status: { not: "ARCHIVED" } } }),
      this.prisma.controlNode.count({ where: { retiredAt: null, kind: "operation", feature: null } }),
    ]);
    const live = standing.filter((s) => s.active), is = (f: (s: (typeof live)[number]) => boolean) => live.filter(f).length;
    return {
      kinds: Object.fromEntries(kinds.map((k) => [k.kind, k._count])), total: kinds.reduce((n, k) => n + k._count, 0), fresh, people, companies, general: ops,
      off: is((s) => s.scope === "GLOBAL" && s.effect.state === "off"), locked: is((s) => s.effect.state === "locked"), limited: is((s) => s.scope !== "GLOBAL" && !!s.effect.state && s.effect.state !== "on"), changed: is((s) => !s.effect.state || Object.keys(s.effect).length > 1), timed: standing.filter((s) => s.until || s.startsAt).length, rules: live.length,
      recent: last.map(row),
    };
  }

  /** Companies, plans and roles to choose from; the workspaces and people of a company come with `scopes/:tenantId`. */
  @Get("scopes")
  async scopes() {
    const [companies, plans] = await Promise.all([this.prisma.tenant.findMany({ where: { status: { not: "ARCHIVED" } }, orderBy: { name: "asc" }, select: { id: true, name: true, status: true, plan: { select: { id: true, name: true } } } }), this.prisma.plan.findMany({ where: { status: { not: "ARCHIVED" } }, orderBy: { name: "asc" }, select: { id: true, name: true, _count: { select: { tenants: true } } } })]);
    return { companies, plans: plans.map((p) => ({ id: p.id, name: p.name, companies: p._count.tenants })) };
  }
  @Get("scopes/:tenantId")
  async scope(@Param("tenantId") tenantId: string) {
    const [workspaces, people] = await Promise.all([this.prisma.workspace.findMany({ where: { tenantId, archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, parentId: true } }), this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE", deletedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, email: true, role: true } })]); return { workspaces, people };
  }

  /** The list with search and filters. `scope`: whose state is shown. */
  @Get("nodes")
  async nodes(@Query() query: Query_) {
    const f = parse(z.object({ q: text(120).optional(), kind: text(60).optional(), parent: z.string().max(300).optional(), feature: text(60).optional(), board: text(60).optional(), area: text(60).optional(), integration: z.literal("1").optional(), fresh: z.literal("1").optional(), state: z.enum(["closed", "changed", "open"]).optional(), scope: z.enum(CONTROL_SCOPES).default("GLOBAL"), tenantId: z.string().uuid().optional(), target: z.string().max(60).optional(), page: z.coerce.number().int().min(1).default(1), size: z.coerce.number().int().min(1).max(200).default(50) }), query);
    const standing = await this.control.standing(), byNode = new Map<string, typeof standing>(); for (const s of standing) if (s.active) byNode.set(s.node, [...(byNode.get(s.node) ?? []), s]);
    const kinds = f.kind?.split(",").filter((k) => (NODE_KINDS as readonly string[]).includes(k)); const and: Prisma.ControlNodeWhereInput[] = (f.q ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").split(" ").filter(Boolean).map((w) => ({ search: { contains: w } }));
    if (f.state) { const touched = [...byNode].filter(([, l]) => (f.state === "closed" ? l.some((s) => s.effect.state && s.effect.state !== "on") : true)).map(([k]) => k); and.push(f.state === "open" ? { key: { notIn: touched } } : { key: { in: touched } }); }
    const where: Prisma.ControlNodeWhereInput = { retiredAt: null, AND: and, ...(kinds?.length ? { kind: { in: kinds } } : {}), ...(f.parent ? { parent: f.parent === "none" ? null : f.parent } : {}), ...(f.feature ? { feature: f.feature } : {}), ...(f.board ? { data: { path: ["board"], equals: f.board } } : {}), ...(f.area ? { data: { path: ["area"], equals: f.area } } : {}), ...(f.integration ? { data: { path: ["integration"], equals: true } } : {}), ...(f.fresh ? { reviewedAt: null } : {}) };
    const [total, rows] = await Promise.all([this.prisma.controlNode.count({ where }), this.prisma.controlNode.findMany({ where, skip: (f.page - 1) * f.size, take: f.size, orderBy: [{ kind: "asc" }, { name: "asc" }, { key: "asc" }] })]);
    // The menu stands in its own order, not by the alphabet
    if (rows.every((r) => ORDER.has(r.key))) rows.sort((a, b) => ORDER.get(a.key)! - ORDER.get(b.key)!);
    const parents = await this.trail(rows.map((r) => r.parent)); const children = new Map((await this.prisma.controlNode.groupBy({ by: ["parent"], where: { parent: { in: rows.map((r) => r.key) }, retiredAt: null }, _count: true })).map((c) => [c.parent as string, c._count]));
    const tenant = f.tenantId ? await this.control.org(f.tenantId) : null; await this.control.store.ensure();
    const person = f.scope === "USER" && tenant ? await this.prisma.user.findFirst({ where: { id: f.target ?? "", tenantId: tenant.id } }) : null; if (f.scope === "USER" && !person) throw new NotFoundException("Person not found");
    const space = person?.workspaceId ?? (f.scope === "WORKSPACE" ? f.target : null), role = person ? levelOfRole(person.role ?? "MEMBER") : f.scope === "ROLE" && (["super", "admin", "member"] as const).find((r) => r === f.target);
    const viewer = { tenantId: tenant?.id ?? null, planId: tenant?.planId ?? (f.scope === "PLAN" ? f.target ?? null : null), workspaces: await this.control.store.workspacesOf(tenant?.id ?? null, space), role: role || (f.scope === "WORKSPACE" ? "member" as const : "super" as const), userId: person?.id ?? null };
    const features = rows.filter((r) => r.kind === "feature"), held = tenant && person && features.length ? (await this.control.catalog.accessMap(tenant, [person])).get(person.id) : null;
    const access = held ? new Map(features.map((r) => [r.key, held[r.key.slice(8)]?.level !== undefined && held[r.key.slice(8)].level !== "none"])) : tenant && features.length ? new Map(await Promise.all(features.map(async (r) => [r.key, await this.control.catalog.available(tenant, r.key.slice(8))] as const))) : null;
    const plan = f.scope === "PLAN" && f.target ? await this.prisma.plan.findUnique({ where: { id: f.target }, select: { features: true } }) : null;
    return {
      total, page: f.page, size: f.size, items: await Promise.all(rows.map(async (r) => {
        const own = byNode.get(r.key) ?? []; const mine = own.find((s) => s.scope === f.scope && (s.tenantId ?? null) === (f.tenantId ?? null) && (s.target ?? null) === (f.target ?? null)); let state: string = await this.control.stateFor(r.key, viewer); if (r.kind === "feature" && state === "on" && ((access && !access.get(r.key)) || (plan && !plan.features.includes(r.key.slice(8)) && !own.some((s) => s.scope === "PLAN" && s.target === f.target)))) state = "not_included";
        return { key: r.key, kind: r.kind, name: r.name, path: parents(r.parent), data: r.data, feature: r.feature, fresh: !r.reviewedAt, children: children.get(r.key) ?? 0, state, effect: mine?.effect ?? null, strict: mine?.strict ?? true, startsAt: mine?.startsAt ?? null, until: mine?.until ?? null, others: own.filter((s) => s !== mine).length, fixed: r.kind === "field" ? this.control.store.map.fixed(r.key.slice(6)) : null };
      })),
    };
  }
  private async trail(start: (string | null)[]) {
    const known = new Map<string, { name: string; parent: string | null }>(); let need = [...new Set(start.filter((x): x is string => !!x))];
    for (let i = 0; i < 6 && need.length; i++) { const rows = await this.prisma.controlNode.findMany({ where: { key: { in: need } }, select: { key: true, name: true, parent: true } }); for (const r of rows) known.set(r.key, r); need = [...new Set(rows.map((r) => r.parent).filter((x): x is string => !!x && !known.has(x)))]; }
    return (p: string | null) => { const out: { key: string; name: string }[] = []; for (let k = p, n = 0; k && n < 6; n++) { const x = known.get(k); if (!x) break; out.unshift({ key: k, name: x.name }); k = x.parent; } return out; };
  }

  /** Everything about one part. */
  @Get("node")
  async node(@Query("key") key: string) {
    const n = await this.prisma.controlNode.findUnique({ where: { key: String(key ?? "") } }); if (!n) throw new NotFoundException("This part does not exist (any more)"); const kind = n.kind as NodeKind, own = n.key.slice(n.key.indexOf(":") + 1);
    const catalog = await this.control.catalog.features(), names = new Map(catalog.map((f) => [f.key, f.name])), feature = kind === "feature" ? await this.prisma.feature.findUnique({ where: { key: own } }) : null; const map = this.control.store.map, field = kind === "field" ? map.fields.get(own) : null;
    const [standing, children, parents, history] = await Promise.all([this.control.standing({ node: n.key }), this.prisma.controlNode.groupBy({ by: ["kind"], where: { parent: n.key, retiredAt: null }, _count: true }), this.trail([n.parent]), this.prisma.controlChange.findMany({ where: { node: n.key }, orderBy: { id: "desc" }, take: 30 })]);
    return {
      key: n.key, kind, name: n.name, path: parents(n.parent), data: n.data, feature: n.feature ? { key: n.feature, name: names.get(n.feature) ?? n.feature } : null, firstSeenAt: n.firstSeenAt, retiredAt: n.retiredAt, fresh: !n.reviewedAt,
      options: PARTS[kind], fixed: field ? map.fixed(own) : null, needsDefault: field ? map.neededForNew(own) : false, saved: !!field?.field.saves?.length, saves: field?.field.saves ?? [], siblings: field ? map.siblings(own).map((x) => ({ key: `field:${x}`, name: `${map.fields.get(x)?.form.name}: ${map.fields.get(x)?.field.label}` })) : [],
      standing, children: Object.fromEntries(children.map((c) => [c.kind, c._count])), history: history.map(row),
      ...(feature ? { description: feature.description, levels: feature.levels, maxLevel: feature.maxLevel, implemented: feature.implemented, needs: feature.dependsOn.map((k) => ({ key: k, name: names.get(k) ?? k })), neededBy: dependants(catalog, [own]).map((d) => ({ key: d.key, name: names.get(d.key) ?? d.key, needs: names.get(d.needs) ?? d.needs })) } : {}),
      ...(kind === "page" ? { closes: REGISTRY.operations.filter((o) => o.pages?.length === 1 && o.pages[0] === own).length } : {}), ...(kind === "form" ? { closes: REGISTRY.forms.find((f) => f.key === own)?.sends?.length ?? 0 } : {}),
    };
  }
  @Get("access") access(@Query("key") key: string) { return this.control.access(this.known(key)); }
  @Get("access/:tenantId") accessIn(@Param("tenantId") tenantId: string, @Query("key") key: string) { return this.control.accessIn(this.known(key), tenantId); }
  private known(key: string) { if (!/^[a-z]+:.+/.test(String(key ?? ""))) throw new BadRequestException("Choose a part"); return key; }
  @Get("preview/:userId") preview(@Param("userId") userId: string) { return this.control.preview(userId); }

  /** What differs from the way it was built, for whom, and until when. */
  @Get("rules")
  async rules(@Query("tenantId") tenantId?: string) { const l = await this.control.standing(tenantId ? { tenantId } : {}); return l.sort((a, b) => a.name.localeCompare(b.name)); }

  @Post("plan") @HttpCode(200)
  plan(@Body() body: unknown) { return this.control.plan(parse(batch, body).changes as Change[]); }
  @Post("apply") @HttpCode(200)
  async apply(@CurrentUser() u: AuthUser, @Body() body: unknown) { const b = parse(batch, body); return this.control.apply(u, b.changes as Change[], b.reason || null, b.confirm); }

  // ---------------------------------------------------------------- history
  private historyWhere(query: Query_) {
    const f = parse(z.object({ q: text(120).optional(), tenantId: z.string().uuid().optional(), node: z.string().max(400).optional(), kind: text(30).optional(), from: z.coerce.date().optional(), to: z.coerce.date().optional(), page: z.coerce.number().int().min(1).default(1), size: z.coerce.number().int().min(1).max(100).default(50) }), query); const c = f.q ? { contains: f.q, mode: "insensitive" as const } : null;
    const where: Prisma.ControlChangeWhereInput = { ...(f.tenantId ? { tenantId: f.tenantId } : {}), ...(f.node ? { node: f.node } : {}), ...(f.kind ? { kind: f.kind } : {}), ...(f.from || f.to ? { at: { ...(f.from ? { gte: f.from } : {}), ...(f.to ? { lt: new Date(+f.to + 86400_000) } : {}) } } : {}), ...(c ? { OR: [{ nodeName: c }, { tenantName: c }, { targetName: c }, { byName: c }, { reason: c }] } : {}) }; return { f, where };
  }
  @Get("history")
  async history(@Query() query: Query_) { const { f, where } = this.historyWhere(query); const [total, rows] = await Promise.all([this.prisma.controlChange.count({ where }), this.prisma.controlChange.findMany({ where, orderBy: { id: "desc" }, skip: (f.page - 1) * f.size, take: f.size })]); return { total, page: f.page, size: f.size, items: rows.map(row) }; }
  @Get("history/export")
  async export(@Query() query: Query_, @Res() res: Response) {
    const { where } = this.historyWhere(query); const prisma = this.prisma;
    await sendCsv(res, "control-history.csv", ["When (UTC)", "Who", "Part", "Key", "What", "For", "Company", "Whom", "Before", "After", "Reason"], (async function* () { for (let below: bigint | null = null; ; ) { const rows: Awaited<ReturnType<typeof prisma.controlChange.findMany>> = await prisma.controlChange.findMany({ where: { AND: [where, below ? { id: { lt: below } } : {}] }, orderBy: { id: "desc" }, take: 1000 }); if (!rows.length) return; yield rows.map((r) => [r.at.toISOString(), r.byName, r.nodeName, r.node, r.kind, r.scope, r.tenantName ?? "", r.targetName ?? "", JSON.stringify(r.before ?? ""), JSON.stringify(r.after ?? ""), r.reason ?? ""]); below = rows[rows.length - 1].id; } })());
  }
  @Post("history/:id/undo") @HttpCode(200)
  undo(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) { return this.control.undo(u, id, parse(z.object({ confirm: z.boolean().default(false) }), body ?? {}).confirm); }

  /** New parts the Console Admin has looked at. */
  @Post("reviewed") @HttpCode(200)
  async reviewed(@CurrentUser() u: AuthUser, @Body() body: unknown) { const b = parse(z.object({ keys: z.array(z.string().max(400)).max(500).optional() }), body); const r = await this.prisma.controlNode.updateMany({ where: { reviewedAt: null, retiredAt: null, ...(b.keys ? { key: { in: b.keys } } : {}) }, data: { reviewedAt: new Date() } }); await this.audit.log(u, "platform.control_reviewed", { tenantId: null, details: { parts: r.count } }); return { reviewed: r.count }; }

  // ---------------------------------------------------------------- own fields
  @Get("fields")
  async fields() {
    const [rows, used, tenants] = await Promise.all([this.prisma.customField.findMany({ orderBy: [{ record: "asc" }, { order: "asc" }, { label: "asc" }] }), this.prisma.customValue.groupBy({ by: ["fieldId"], _count: true }), this.prisma.tenant.findMany({ select: { id: true, name: true } })]);
    return { records: CUSTOM_RECORDS, types: CUSTOM_TYPES, items: rows.map((f) => ({ ...f, tenantName: tenants.find((t) => t.id === f.tenantId)?.name ?? null, values: used.find((x) => x.fieldId === f.id)?._count ?? 0 })) };
  }
  private checkField(b: { type: string; options: string[] }) { if (b.type === "choice" && new Set(b.options).size < 2) throw new BadRequestException("Enter at least two entries to choose from"); }
  @Post("fields")
  async addField(@CurrentUser() u: AuthUser, @Body() body: unknown) {
    const b = parse(customField, body); this.checkField(b); if (b.tenantId) await this.control.org(b.tenantId); const key = fieldSlug(b.label) || "field";
    if (await this.prisma.customField.findFirst({ where: { record: b.record, key, tenantId: b.tenantId ?? null } })) throw new ConflictException("There is a field with this name already. Look under fields that were taken off too.");
    const f = await this.prisma.customField.create({ data: { ...b, key, hint: b.hint || null, tenantId: b.tenantId ?? null, options: b.type === "choice" ? [...new Set(b.options)] : [] } }); await this.fieldNote(u, f.id, null, f); return f;
  }
  @Patch("fields/:id")
  async changeField(@CurrentUser() u: AuthUser, @Param("id") id: string, @Body() body: unknown) {
    const b = parse(customField.omit({ record: true, type: true, tenantId: true }).partial().extend({ archived: z.boolean().optional() }), body); const was = await this.prisma.customField.findUnique({ where: { id } }); if (!was) throw new NotFoundException("Field not found");
    const given = Object.fromEntries(Object.entries(b).filter(([k]) => k in ((body ?? {}) as object) && k !== "archived")) as Prisma.CustomFieldUpdateInput; if (b.options && "options" in given) this.checkField({ type: was.type, options: b.options });
    const f = await this.prisma.customField.update({ where: { id }, data: { ...given, ...(b.archived !== undefined ? { archivedAt: b.archived ? was.archivedAt ?? new Date() : null } : {}) } }); await this.fieldNote(u, id, was, f); return f;
  }
  private async fieldNote(u: AuthUser, id: string, before: { label: string; tenantId: string | null } | null, after: { label: string; tenantId: string | null }) {
    const t = after.tenantId ? await this.control.org(after.tenantId) : null; await this.control.noted(u, [{ node: `custom:${id}`, name: after.label, kind: "CUSTOM_FIELD", scope: t ? "TENANT" : "GLOBAL", tenantId: t?.id ?? null, tenantName: t?.name ?? null, before, after }]);
    await this.audit.log(u, "platform.control_field", { tenantId: t?.id ?? null, entityType: "custom_field", entityId: id, details: { before, after } });
  }

  // ---------------------------------------------------------------- entries of the lists
  /** Entries as companies have them. Without a company only those that come with SampBidx or from the Console; what a company wrote itself is its own. */
  @Get("lists/:list/entries")
  async entries(@Param("list") list: string, @Query() query: Query_) {
    const def = masterList(list); if (!def) throw new NotFoundException("Unknown list");
    const f = parse(z.object({ q: text(120).optional(), tenantId: z.string().uuid().optional(), page: z.coerce.number().int().min(1).default(1), size: z.coerce.number().int().min(1).max(100).default(50) }), query);
    const place = list === "states" || list === "cities"; const words = (f.q ?? "").toLowerCase().split(/\s+/).filter(Boolean); const like = words.map((w) => Prisma.sql`AND position(${w} in lower("value")) > 0`), has = like.length ? Prisma.join(like, " ") : Prisma.empty;
    const from = place ? Prisma.sql`SELECT "id" AS "valueKey", "name" || ' (' || concat_ws(', ', NULLIF("state", ''), "country") || ')' AS "value", 1 AS n, 1 AS active, false AS central FROM "Place" WHERE "list" = ${list}`
      : Prisma.sql`SELECT "valueKey", min("value") AS "value", count(*)::int AS n, count(*) FILTER (WHERE "active")::int AS active, bool_or("origin" = 'CONSOLE') AS central FROM "MasterItem" WHERE "list" = ${list} ${f.tenantId ? Prisma.sql`AND "tenantId" = ${f.tenantId}` : Prisma.sql`AND "origin" IN ('DEFAULT', 'PREDEFINED', 'CONSOLE')`} GROUP BY "valueKey"`;
    const rows = await this.prisma.$queryRaw<{ valueKey: string; value: string; n: number; active: number; central: boolean; total: number }[]>`SELECT *, (count(*) OVER ())::int AS total FROM (${from}) a WHERE true ${has} ORDER BY "value" LIMIT ${f.size} OFFSET ${(f.page - 1) * f.size}`;
    const rules = await this.prisma.controlRule.findMany({ where: { node: { in: rows.map((r) => `item:${list}:${r.valueKey}`) } } });
    return { list: { key: def.key, label: def.label, one: def.one, place }, total: rows[0]?.total ?? 0, page: f.page, size: f.size, items: rows.map(({ total: _t, ...r }) => ({ ...r, node: `item:${list}:${r.valueKey}`, rules: rules.filter((x) => x.node === `item:${list}:${r.valueKey}`).map((x) => ({ scope: x.scope, tenantId: x.tenantId, target: x.target, effect: x.effect, strict: x.strict })) })) };
  }
  /** Adds an entry for every company, also for those that join later. */
  @Post("lists/:list/entries")
  async addEntry(@CurrentUser() u: AuthUser, @Param("list") list: string, @Body() body: unknown) {
    const def = masterList(list); if (!def || list === "states" || list === "cities") throw new BadRequestException("States and cities come from the shared directory. They can be switched off here, and companies can add missing ones.");
    const b = parse(z.object({ value: text(200).min(1, "Enter a name"), note: text(500).default("") }), body), value = masterTidy(list, b.value), wrong = masterProblem(list, value); if (wrong) throw new BadRequestException(wrong); const valueKey = masterKey(value);
    const made = await this.prisma.$transaction(async (tx) => {
      await tx.centralEntry.upsert({ where: { list_valueKey: { list, valueKey } }, create: { list, value, valueKey, note: b.note || null }, update: { value, note: b.note || null } }); const tenants = await tx.tenant.findMany({ where: { masterSeededAt: { not: null } }, select: { id: true } });
      return (await tx.masterItem.createMany({ data: tenants.map((t) => ({ tenantId: t.id, list, value, valueKey, note: b.note || null, data: list === "departments" ? { ref: value } : {}, origin: "CONSOLE" })), skipDuplicates: true })).count;
    });
    await this.control.noted(u, [{ node: `item:${list}:${valueKey}`, name: `${value} (${def.label})`, kind: "ENTRY", scope: "GLOBAL", after: { added: value, companies: made } }]); await this.audit.log(u, "platform.control_entry_added", { tenantId: null, details: { list, value, companies: made } }); return { value, companies: made };
  }
  /** Another name for an entry in every company. Records keep the wording they were saved with. */
  @Patch("lists/:list/entries")
  async renameEntry(@CurrentUser() u: AuthUser, @Param("list") list: string, @Body() body: unknown) {
    const def = masterList(list); if (!def || list === "states" || list === "cities") throw new BadRequestException("States and cities keep the names of the shared directory");
    const b = parse(z.object({ valueKey: z.string().min(1).max(200), value: text(200).min(1, "Enter a name") }), body), value = masterTidy(list, b.value), wrong = masterProblem(list, value); if (wrong) throw new BadRequestException(wrong); const next = masterKey(value);
    if (next !== b.valueKey && (await this.prisma.masterItem.findFirst({ where: { list, valueKey: next }, select: { id: true } }))) throw new ConflictException("An entry with this name already exists");
    const before = await this.prisma.masterItem.findFirst({ where: { list, valueKey: b.valueKey, origin: { in: ["DEFAULT", "PREDEFINED", "CONSOLE"] } }, select: { value: true } }); if (!before) throw new NotFoundException("Entry not found");
    const n = await this.prisma.$transaction(async (tx) => {
      await tx.centralEntry.updateMany({ where: { list, valueKey: b.valueKey }, data: { value, valueKey: next } }); if (next !== b.valueKey) await tx.controlRule.updateMany({ where: { node: `item:${list}:${b.valueKey}` }, data: { node: `item:${list}:${next}` } });
      return (await tx.masterItem.updateMany({ where: { list, valueKey: b.valueKey, origin: { in: ["DEFAULT", "PREDEFINED", "CONSOLE"] } }, data: { value, valueKey: next } })).count;
    });
    await this.control.noted(u, [{ node: `item:${list}:${next}`, name: `${value} (${def.label})`, kind: "ENTRY", scope: "GLOBAL", before: { value: before.value }, after: { value, companies: n } }]); await this.audit.log(u, "platform.control_entry_renamed", { tenantId: null, details: { list, before: before.value, value, companies: n } }); return { value, companies: n };
  }
}
const row = (r: Prisma.ControlChangeGetPayload<object>) => ({ ...r, id: r.id.toString() });
