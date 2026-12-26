import { BadRequestException, ConflictException, Injectable, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { Prisma, type ControlChange, type Plan, type Tenant } from "@prisma/client";
import { randomUUID } from "node:crypto";
import { ACCESS_LEVELS, ACCESS_ACTIONS, PARTS, STANDARD_FEATURES, LEVEL_LABEL, controlledCatalog, dependants, levelOfRole, limitCatalog, patternProblem, ruleActive, settleRules, stricter, type ControlRule, type ControlScope, type ControlState, type ControlViewer, type Effect, type FeatureLimits, type NodeKind, type RoleLevel } from "@sampbidx/core";
import { REGISTRY } from "@sampbidx/core/dist/registry.generated";
import { PrismaService } from "../common/prisma.service";
import { AuditService } from "../common/audit.service";
import { CatalogService } from "../common/catalog.service";
import { alwaysOpen } from "../common/control.store";
import { partOf, routeRules } from "../common/route-access";
import { backgroundJobs } from "../common/jobs";
import { EventsService } from "../realtime/events.service";
import { CompanyService } from "../company/company.service";
import type { AuthUser } from "../common/context";
import { nodesOf, type NodeRow } from "./nodes";

type Org = Tenant & { plan: Plan | null };
type By = Pick<AuthUser, "id" | "name" | "email" | "tenantId"> | null;
export interface Change { node: string; scope: ControlScope; tenantId?: string | null; target?: string | null; /** null: back to the way it was built */ effect: Effect | null; strict?: boolean; startsAt?: Date | null; until?: Date | null }
interface Checked extends Change { kind: NodeKind | "item"; name: string; tenantName: string | null; targetName: string | null; key: string }
/** What stands for one node and scope: a rule, or a switch the feature library, a plan or a company keeps itself. */
export interface Standing { id: string; node: string; name: string; kind: string; scope: ControlScope; tenantId: string | null; tenantName: string | null; target: string | null; targetName: string | null; effect: Effect; strict: boolean; startsAt: Date | null; until: Date | null; source: "rule" | "library" | "plan" | "company"; reason: string | null; by: string | null; at: Date | null; active: boolean }

/** Every organisation needs these, so `allocation` adds them last. Only a rule can take them away. */
const ALWAYS = ["users", "permanent_delete", "company_setup"];
const SCOPE_WORD: Record<ControlScope, string> = { GLOBAL: "everyone", PLAN: "a plan", TENANT: "one company", WORKSPACE: "one workspace", ROLE: "one role", USER: "one person" };
const closing = (e: Effect | null) => !!e?.state && e.state !== "on";
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const kindOf = (node: string) => node.slice(0, node.indexOf(":")) as NodeKind | "item";
const ruleKey = (c: { node: string; scope: string; tenantId?: string | null; target?: string | null }) => [c.node, c.scope, c.tenantId ?? "", c.target ?? ""].join("|");

@Injectable()
export class ControlService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger("Controls");
  private timer: NodeJS.Timeout | null = null;
  private lastTick = Date.now();
  constructor(readonly prisma: PrismaService, private audit: AuditService, readonly catalog: CatalogService, private events: EventsService, private company: CompanyService) {}
  onModuleInit() { if (backgroundJobs()) this.timer = setInterval(() => { this.tick().catch((e) => this.log.warn(String(e))); }, 30_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }
  get store() { return this.catalog.controls; }

  // ---------------------------------------------------------------- the registry in the database
  /**
   * Brings the list of nodes up to date with the program and the feature library. Runs at every start, so whatever a new
   * version brings is listed at once and marked as new. Nodes that are gone stay with their history.
   */
  async sync() {
    const [features, modules, rows] = await Promise.all([this.prisma.feature.findMany({ where: { deletedAt: null }, orderBy: { sortOrder: "asc" } }), this.prisma.featureModule.findMany({ orderBy: { sortOrder: "asc" } }), this.prisma.controlNode.findMany()]);
    const want = nodesOf(REGISTRY, features, modules, (method, path, feature) => { const part = partOf(method, path); if (part) return part; const r = routeRules(method, path, feature); return Array.isArray(r) && !r[0].key.startsWith("$") ? r[0].key : feature ?? null; });
    const have = new Map(rows.map((r) => [r.key, r])), now = new Date(), first = !rows.length, seen = new Set<string>();
    const fresh: NodeRow[] = [];
    for (const n of want) {
      if (seen.has(n.key)) continue; seen.add(n.key); const old = have.get(n.key);
      if (!old) { fresh.push(n); continue; }
      if (old.name !== n.name || old.parent !== n.parent || old.feature !== n.feature || old.search !== n.search || old.retiredAt || !sameData(old.data, n.data)) await this.prisma.controlNode.update({ where: { key: n.key }, data: { name: n.name, parent: n.parent, feature: n.feature, search: n.search, data: n.data as Prisma.InputJsonValue, retiredAt: null } });
    }
    if (fresh.length) {
      // The first time everything is new, which would say nothing.
      const made = await this.prisma.controlNode.createMany({ data: fresh.map((n) => ({ ...n, data: n.data as Prisma.InputJsonValue, reviewedAt: first ? now : null })), skipDuplicates: true });
      if (!first && made.count) await this.note(null, [{ node: "registry", nodeName: `${made.count} new parts`, kind: "REGISTRY", scope: "GLOBAL", after: { added: fresh.slice(0, 200).map((n) => n.key) } }]);
    }
    const gone = rows.filter((r) => !seen.has(r.key) && !r.retiredAt).map((r) => r.key);
    if (gone.length) await this.prisma.controlNode.updateMany({ where: { key: { in: gone } }, data: { retiredAt: now } });
    return { total: seen.size, added: first ? 0 : fresh.length, retired: gone.length };
  }

  // ---------------------------------------------------------------- history
  /** Writes to the history. Its highest number also tells every server to read the rules again. */
  async note(by: By, rows: (Pick<ControlChange, "node" | "nodeName" | "kind" | "scope"> & Partial<Omit<Prisma.ControlChangeCreateManyInput, "by">>)[], db: Prisma.TransactionClient | PrismaService = this.prisma) {
    if (rows.length) await db.controlChange.createMany({ data: rows.map((r) => ({ ...r, byId: by?.id ?? null, byName: by?.name ?? "SampBidx" })) });
  }
  /** For the older Console pages: a feature, plan or company was changed there. Keeps one history and refreshes open pages. */
  async noted(by: By, rows: { feature?: string; node?: string; name?: string; kind?: string; scope: ControlScope; tenantId?: string | null; tenantName?: string | null; target?: string | null; targetName?: string | null; before?: unknown; after?: unknown; reason?: string | null }[], opts: { sync?: boolean } = {}) {
    if (!rows.length) return;
    const names = new Map((await this.prisma.feature.findMany({ select: { key: true, name: true } })).map((f) => [f.key, f.name])); const batchId = randomUUID();
    await this.note(by, rows.map(({ feature, name, node, kind, before, after, ...r }) => ({ ...r, node: node ?? `feature:${feature}`, nodeName: name ?? names.get(feature ?? "") ?? feature ?? node ?? "", kind: kind ?? "FEATURE", before: json(before), after: json(after), batchId })));
    if (opts.sync) await this.sync(); await this.store.ensure(); this.catalog.invalidate();
    const orgs = rows.some((r) => !r.tenantId) ? null : [...new Set(rows.map((r) => r.tenantId as string))]; await this.refresh(orgs);
  }

  /** Open pages ask again what they may show. */
  private async refresh(tenantIds: string[] | null, userIds?: string[]) {
    const ids = userIds ?? (await this.prisma.user.findMany({ where: { status: "ACTIVE", isPlatform: false, ...(tenantIds ? { tenantId: { in: tenantIds } } : {}), sessions: { some: { revokedAt: null, expiresAt: { gt: new Date() } } } }, select: { id: true } })).map((u) => u.id);
    this.events.publish(ids, "access", {});
  }

  /** Rules for a time: writes their end into the history, and refreshes pages when one begins or ends. */
  async tick(now = new Date()) {
    const since = this.lastTick; this.lastTick = +now;
    const ended = await this.prisma.controlRule.findMany({ where: { until: { lte: now } } }), began = await this.prisma.controlRule.findMany({ where: { startsAt: { gt: new Date(since), lte: now } } });
    if (!ended.length && !began.length) return 0;
    const names = await this.names(ended);
    for (const r of ended) await this.prisma.$transaction(async (tx) => {
      if (!(await tx.controlRule.deleteMany({ where: { id: r.id, until: { lte: now } } })).count) return;
      await this.note(null, [{ node: r.node, nodeName: names.node(r.node), kind: "ENDED", scope: r.scope, tenantId: r.tenantId, tenantName: names.tenant(r.tenantId), target: r.target, targetName: names.target(r), before: json(kept(r)), reason: r.reason }], tx);
    });
    await this.store.ensure(); await this.refresh([...ended, ...began].some((r) => !r.tenantId) ? null : [...new Set([...ended, ...began].map((r) => r.tenantId as string))]); return ended.length;
  }

  // ---------------------------------------------------------------- names
  async names(rows: { node: string; tenantId: string | null; scope: string; target: string | null }[]) {
    const ids = (scope: string) => [...new Set(rows.filter((r) => r.scope === scope && r.target).map((r) => r.target as string))];
    const [nodes, tenants, plans, spaces, users] = await Promise.all([
      this.prisma.controlNode.findMany({ where: { key: { in: [...new Set(rows.map((r) => r.node))] } }, select: { key: true, name: true } }),
      this.prisma.tenant.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.tenantId).filter((x): x is string => !!x))] } }, select: { id: true, name: true } }),
      this.prisma.plan.findMany({ where: { id: { in: ids("PLAN") } }, select: { id: true, name: true } }), this.prisma.workspace.findMany({ where: { id: { in: ids("WORKSPACE") } }, select: { id: true, name: true } }), this.prisma.user.findMany({ where: { id: { in: ids("USER") } }, select: { id: true, name: true } }),
    ]);
    const m = new Map([...nodes.map((n) => [n.key, n.name] as const), ...[...tenants, ...plans, ...spaces, ...users].map((x) => [x.id, x.name] as const)]);
    return {
      node: (k: string) => m.get(k) ?? (k.startsWith("item:") ? itemName(k) : k), tenant: (id: string | null) => (id ? m.get(id) ?? null : null),
      target: (r: { scope: string; target: string | null }) => (!r.target ? null : r.scope === "ROLE" ? LEVEL_LABEL[r.target as RoleLevel] ?? r.target : m.get(r.target) ?? null),
    };
  }

  // ---------------------------------------------------------------- checking
  private async check(list: Change[]): Promise<Checked[]> {
    if (!list.length || list.length > 300) throw new BadRequestException("Choose between 1 and 300 changes at once");
    const nodes = new Map((await this.prisma.controlNode.findMany({ where: { key: { in: list.map((c) => c.node) } } })).map((n) => [n.key, n])); const now = Date.now();
    const plans = new Map((await this.prisma.plan.findMany({ where: { id: { in: list.filter((c) => c.scope === "PLAN").map((c) => c.target ?? "") } } })).map((p) => [p.id, p]));
    const tenants = new Map((await this.prisma.tenant.findMany({ where: { id: { in: list.map((c) => c.tenantId ?? "").filter(Boolean) } } })).map((t) => [t.id, t]));
    const out: Checked[] = [];
    for (const c of list) {
      const kind = kindOf(c.node), n = nodes.get(c.node); let targetName: string | null = null; const tenantId = c.scope === "GLOBAL" || c.scope === "PLAN" ? null : c.tenantId ?? null;
      if (kind === "item" ? !/^item:[A-Za-z]+:.+/.test(c.node) || c.node.length > 400 : !n || n.retiredAt) throw new NotFoundException("This part does not exist (any more)");
      const name = n?.name ?? itemName(c.node);
      if (["TENANT", "WORKSPACE", "USER"].includes(c.scope) && !tenantId) throw new BadRequestException("Choose the company");
      const t = tenantId ? tenants.get(tenantId) : null; if (tenantId && !t) throw new NotFoundException("Company not found");
      if (c.scope === "PLAN") { const p = plans.get(c.target ?? ""); if (!p) throw new NotFoundException("Plan not found"); targetName = p.name; }
      if (c.scope === "WORKSPACE") { const w = await this.prisma.workspace.findFirst({ where: { id: c.target ?? "", tenantId: tenantId as string }, select: { name: true } }); if (!w) throw new NotFoundException("Workspace not found"); targetName = w.name; }
      if (c.scope === "USER") { const u = await this.prisma.user.findFirst({ where: { id: c.target ?? "", tenantId: tenantId as string, isPlatform: false, deletedAt: null }, select: { name: true } }); if (!u) throw new NotFoundException("Person not found"); targetName = u.name; }
      if (c.scope === "ROLE") { if (!["super", "admin", "member"].includes(c.target ?? "")) throw new BadRequestException("Choose the role"); targetName = LEVEL_LABEL[c.target as RoleLevel]; }
      if (c.until && +c.until <= now) throw new BadRequestException("The end has to be in the future");
      if (c.until && c.startsAt && +c.until <= +c.startsAt) throw new BadRequestException("The end has to be after the beginning");
      const effect = c.effect ? this.clean(c.node, kind, name, c.effect, c.scope) : null;
      out.push({ ...c, tenantId, target: ["GLOBAL", "TENANT"].includes(c.scope) ? null : c.target ?? null, effect, strict: c.strict ?? true, startsAt: c.startsAt ?? null, until: c.until ?? null, kind, name, tenantName: t?.name ?? null, targetName, key: c.node.slice(c.node.indexOf(":") + 1) });
    }
    return out;
  }

  /** Keeps what fits the kind and refuses what the program could not do. */
  private clean(node: string, kind: NodeKind | "item", name: string, e: Effect, scope: ControlScope): Effect | null {
    const allowed = kind === "item" ? { states: ["on", "off"] as ControlState[], parts: [] as (keyof Effect)[] } : PARTS[kind]; const out: Effect = {}, no = (m: string): never => { throw new BadRequestException(m); }; const key = node.slice(node.indexOf(":") + 1);
    if (e.state) { if (!allowed.states.includes(e.state)) no(`"${name}" cannot be set to ${e.state}`); out.state = e.state; }
    for (const k of allowed.parts) { const v = e[k]; if (v !== undefined && v !== null && v !== "") (out as Record<string, unknown>)[k] = v; }
    if (kind === "operation" && closing(out) && alwaysOpen(key)) no("Nobody could sign in without this address, so it stays open");
    if (kind === "page" && closing(out) && key === "/") no("The start page always stays, so that people arrive somewhere. Hide its parts instead.");
    if (out.level && !ACCESS_LEVELS.includes(out.level)) no("Unknown level"); if (out.actions?.some((a) => !ACCESS_ACTIONS.includes(a))) no("Unknown action");
    if (kind === "field") {
      const map = this.store.map, f = map.fields.get(key), saved = !!f?.field.saves?.length;
      if (closing(out)) { const why = map.fixed(key); if (why) no(why); if (map.neededForNew(key) && !out.default) no(`New records need "${name}". Enter a usual value that is stored while the field is hidden or locked.`); }
      if (!saved && (["required", "default", "min", "max", "minLength", "maxLength", "pattern"] as const).some((k) => out[k] !== undefined)) no(`"${name}" is a search, filter or preview field. Nothing is saved from it, so it can be hidden or renamed but has no rules.`);
      if (out.pattern) { const p = patternProblem(out.pattern); if (p) no(p); }
      if (out.min !== undefined && out.max !== undefined && out.min > out.max) no("The lowest value is above the highest");
      if (out.minLength !== undefined && out.maxLength !== undefined && out.minLength > out.maxLength) no("The shortest length is above the longest");
      if (out.required === false && f?.field.must && map.neededForNew(key)) no(`The program cannot store a record without "${name}", so it stays required`);
    }
    if (out.order !== undefined && scope === "USER") delete out.order;
    return Object.keys(out).length ? out : null;
  }

  // ---------------------------------------------------------------- what a change means
  private scopeWhere(c: Pick<Checked, "scope" | "tenantId" | "target">): { tenants: Prisma.TenantWhereInput; users: Prisma.UserWhereInput } {
    const open: Prisma.TenantWhereInput = { status: { not: "ARCHIVED" } }, live: Prisma.UserWhereInput = { status: "ACTIVE", isPlatform: false, deletedAt: null, tenant: open };
    const role = c.scope === "ROLE" ? { role: c.target === "super" ? "SUPER_ADMIN" as const : c.target === "admin" ? "ADMIN" as const : "MEMBER" as const } : {};
    if (c.scope === "PLAN") return { tenants: { ...open, planId: c.target }, users: { ...live, tenant: { ...open, planId: c.target } } };
    if (c.tenantId) return { tenants: { id: c.tenantId }, users: { ...live, tenantId: c.tenantId, ...role, ...(c.scope === "USER" ? { id: c.target as string } : {}) } };
    return { tenants: open, users: { ...live, ...role } };
  }
  private async below(workspaceId: string, tenantId: string) {
    const all = await this.prisma.workspace.findMany({ where: { tenantId }, select: { id: true, parentId: true } }), out = new Set([workspaceId]);
    for (let grew = true; grew; ) { grew = false; for (const w of all) if (w.parentId && out.has(w.parentId) && !out.has(w.id)) { out.add(w.id); grew = true; } } return [...out];
  }

  /** Looks at changes without making them: who is affected, what else stops, what to think about. */
  async plan(list: Change[]) {
    const changes = await this.check(list); const catalog = await this.catalog.features(), byKey = new Map(catalog.map((f) => [f.key, f])); const warnings: string[] = [];
    const people = new Set<string>(), companies = new Map<string, string>(); let critical = false;
    const closed: string[] = [];
    for (const c of changes) {
      const w = this.scopeWhere(c); if (c.scope === "WORKSPACE") w.users = { ...w.users, workspaceId: { in: await this.below(c.target as string, c.tenantId as string) } };
      for (const t of await this.prisma.tenant.findMany({ where: w.tenants, select: { id: true, name: true } })) companies.set(t.id, t.name);
      for (const u of await this.prisma.user.findMany({ where: w.users, select: { id: true } })) people.add(u.id);
      if (closing(c.effect) && !["field", "widget", "item"].includes(c.kind)) critical = true;
      if (closing(c.effect) && (c.kind === "feature" || c.kind === "module")) closed.push(...(c.kind === "module" ? catalog.filter((f) => f.module === c.key).map((f) => f.key) : [c.key]));
      if (c.effect?.required && (c.scope === "GLOBAL" || c.scope === "PLAN")) critical = true;
      const f = c.kind === "feature" ? byKey.get(c.key) : null;
      if (f && c.effect?.state === "on") {
        for (const d of f.dependsOn) { const need = byKey.get(d); if (need && (!need.enabled || need.locked)) warnings.push(`"${f.name}" needs "${need.name}", which is ${need.locked ? "locked" : "switched off"} for everyone. It stays closed until that is open too.`); }
        if (c.tenantId) { const t = await this.org(c.tenantId); for (const d of f.dependsOn) if (!(await this.catalog.available(t, d)) && byKey.get(d)?.enabled) warnings.push(`${t.name} does not have "${byKey.get(d)?.name}", which "${f.name}" needs. Open it there as well.`); }
        if (c.scope === "ROLE" && !f.levels.includes(c.target as RoleLevel)) warnings.push(`"${f.name}" is not made for ${LEVEL_LABEL[c.target as RoleLevel]}s and stays closed for them.`);
        if (c.scope === "USER") { const u = await this.prisma.user.findUnique({ where: { id: c.target as string }, select: { role: true, name: true } }); if (u && !f.levels.includes(levelOfRole(u.role ?? "MEMBER"))) warnings.push(`"${f.name}" is not made for the role of ${u.name} and stays closed for them.`); }
        const above = this.store.rules.filter((r) => r.node === c.node && r.strict && r.effect.state && r.effect.state !== "on" && ruleActive(r) && ruleKey(r) !== ruleKey(c) && this.wider(r, c)); if (above.length) warnings.push(`A wider rule for ${SCOPE_WORD[above[0].scope]} keeps "${f.name}" closed for everybody below. Change that rule first.`);
      }
      if (f && c.scope === "PLAN" && c.effect?.state === "off") { const t = await this.prisma.tenant.findMany({ where: { planId: c.target, extraFeatures: { has: c.key }, status: { not: "ARCHIVED" } }, select: { name: true } }); if (t.length) warnings.push(`${t.map((x) => x.name).slice(0, 5).join(", ")} received "${f.name}" on top of the plan and keep${t.length === 1 ? "s" : ""} it.`); }
      if (f && !c.effect && c.scope === "TENANT") warnings.push(`"${f.name}" follows the plan again.`);
      if (c.kind === "feature" && closing(c.effect) && ["users", "smtp", "rfqs", "bids"].includes(c.key)) warnings.push(({ users: "Nobody can add or change people any more.", smtp: "No quotation, follow-up or notification e-mail goes out. Messages wait and are sent when e-mail is open again. Sign-in codes and links still go out.", rfqs: "Almost every part of bidding needs requests.", bids: "Quotations, approvals, costing and submissions stop." } as Record<string, string>)[c.key]);
      if (c.kind === "field") { const twins = this.store.map.siblings(c.key).map((x) => this.store.map.fields.get(x)).filter((x) => !!x); if (twins.length && c.effect && Object.keys(c.effect).some((k) => k !== "label" && k !== "hint")) warnings.push(`The same value is entered in ${twins.map((x) => `"${x!.form.name}: ${x!.field.label}"`).slice(0, 6).join(", ")}. The rule counts there too.`); }
      if (c.kind === "field" && c.effect?.required) warnings.push(`"${c.name}" becomes required. Existing records without it stay as they are until somebody saves the field again.`);
    }
    const also = dependants(catalog, [...new Set(closed)]).filter((d) => byKey.get(d.key)?.enabled).map((d) => ({ key: d.key, name: byKey.get(d.key)?.name ?? d.key, needs: byKey.get(d.needs)?.name ?? d.needs }));
    const gone = new Set([...closed, ...also.map((d) => d.key)]);
    const pages = gone.size ? REGISTRY.pages.filter((p) => p.features.length && p.features.every((k) => gone.has(k))).map((p) => ({ path: p.path, name: p.name })) : changes.filter((c) => closing(c.effect) && ["section", "entry", "page"].includes(c.kind)).flatMap((c) => this.pagesUnder(c.node)).map((p) => ({ path: p.path, name: p.name }));
    if (also.length) critical = true;
    const kept = closed.length ? "Nothing is deleted. Records, files and history stay and are there again when it is opened." : null;
    return {
      critical, warnings: [...new Set(warnings)], dependants: also, pages, kept, companies: { count: companies.size, names: [...companies.values()].sort((a, b) => a.localeCompare(b)).slice(0, 30) }, people: people.size,
      changes: changes.map((c) => ({ node: c.node, name: c.name, kind: c.kind, scope: c.scope, company: c.tenantName, target: c.targetName, effect: c.effect, until: c.until, startsAt: c.startsAt, strict: c.strict })),
    };
  }
  private wider = (r: ControlRule, c: Checked) => r.scope === "GLOBAL" || (r.scope === "PLAN" && c.scope !== "PLAN" && c.scope !== "GLOBAL") || (r.scope === "TENANT" && r.tenantId === c.tenantId && ["WORKSPACE", "ROLE", "USER"].includes(c.scope));
  private pagesUnder(node: string): typeof REGISTRY.pages {
    const key = node.slice(node.indexOf(":") + 1), kind = kindOf(node);
    if (kind === "section") { const entries = new Set([key, ...REGISTRY.menu.filter((m) => m.parent === key).map((m) => m.key)]); return REGISTRY.pages.filter((p) => p.entry && entries.has(p.entry)); }
    return kind === "entry" ? REGISTRY.pages.filter((p) => p.entry === key) : REGISTRY.pages.filter((p) => p.path === key || p.under === key);
  }

  // ---------------------------------------------------------------- making changes
  org = async (id: string): Promise<Org> => { const t = await this.prisma.tenant.findUnique({ where: { id }, include: { plan: true } }); if (!t) throw new NotFoundException("Company not found"); return t; };

  /** Checks, writes and announces changes in one step. Critical ones need `confirmed`. */
  async apply(by: AuthUser, list: Change[], reason: string | null, confirmed: boolean) {
    const plan = await this.plan(list); if (plan.critical && !confirmed) throw new ConflictException({ message: "Please look at the effect and confirm this change", needsConfirmation: true, plan });
    const changes = await this.check(list), batchId = randomUUID(), told = new Set<string>(); let written = 0;
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT 1 AS ok FROM (SELECT pg_advisory_xact_lock(726201)) x`;
      for (const c of changes) {
        const before = await this.stands(tx, c), after = c.effect ? { effect: c.effect, strict: c.strict, startsAt: c.startsAt, until: c.until } : null;
        if (same(before, after)) continue; written++;
        await this.write(tx, c, by, reason, told);
        await this.note(by, [{ node: c.node, nodeName: c.name, kind: after ? "RULE" : "REMOVED", scope: c.scope, tenantId: c.tenantId, tenantName: c.tenantName, target: c.target, targetName: c.targetName, before: json(before), after: json(after), reason, batchId }], tx);
      }
    }, { timeout: 60_000 });
    if (written) {
      await this.store.ensure(); this.catalog.invalidate();
      await this.audit.log(by, "platform.control_changed", { tenantId: changes.every((c) => c.tenantId === changes[0].tenantId) ? changes[0].tenantId : null, entityType: "control", entityId: changes[0].node, details: { reason, batchId, changes: changes.slice(0, 50).map((c) => ({ part: c.name, node: c.node, for: [SCOPE_WORD[c.scope], c.tenantName, c.targetName].filter(Boolean).join(": "), set: c.effect })) } });
      for (const id of told) await this.company.refresh(id).catch((e) => this.log.warn(String(e)));
      const orgs = new Set<string>(); let all = false; for (const c of changes) if (c.tenantId) orgs.add(c.tenantId); else if (c.scope === "PLAN") for (const t of await this.prisma.tenant.findMany({ where: { planId: c.target }, select: { id: true } })) orgs.add(t.id); else all = true;
      await this.refresh(all ? null : [...orgs]);
    }
    return { changed: written, plan };
  }

  /** What stands now for this node and scope, in the same form as a change. */
  private async stands(db: Prisma.TransactionClient, c: Checked) {
    const r = await db.controlRule.findFirst({ where: { node: c.node, scope: c.scope, tenantId: c.tenantId ?? null, target: c.target ?? null } }); if (r) return kept(r);
    if (c.kind !== "feature") return null; const plain = (state: ControlState) => ({ effect: { state }, strict: true, startsAt: null, until: null });
    if (c.scope === "GLOBAL") { const f = await db.feature.findUnique({ where: { key: c.key } }); return f && !f.enabled ? plain("off") : f?.locked ? plain("locked") : null; }
    if (c.scope === "TENANT") { const t = await db.tenant.findUnique({ where: { id: c.tenantId as string }, include: { plan: true } }); return !t ? null : t.removedFeatures.includes(c.key) ? plain("off") : t.extraFeatures.includes(c.key) ? plain("on") : null; }
    if (c.scope === "PLAN") { const p = await db.plan.findUnique({ where: { id: c.target as string } }); return p?.features.includes(c.key) ? plain("on") : null; }
    return null;
  }

  /**
   * A plain "on", "off" or "locked" of a feature for everyone, a plan or a company is written where the rest of the Console keeps
   * it, so every page shows the same. Everything else is a rule.
   */
  private async write(tx: Prisma.TransactionClient, c: Checked, by: AuthUser, reason: string | null, told: Set<string>) {
    const at = { node: c.node, scope: c.scope, tenantId: c.tenantId ?? null, target: c.target ?? null };
    const plain = !c.effect || (Object.keys(c.effect).length === 1 && !!c.effect.state && c.effect.state !== "readonly" && c.strict && !c.until && !c.startsAt) === true; const state = c.effect?.state;
    let own = false;
    if (c.kind === "feature" && c.scope === "GLOBAL") {
      const f = await tx.feature.findUniqueOrThrow({ where: { key: c.key } }), next = plain ? { enabled: state !== "off", locked: state === "locked" } : { enabled: true, locked: false }; own = plain;
      if (f.enabled !== next.enabled || f.locked !== next.locked) await tx.feature.update({ where: { key: c.key }, data: { ...next, version: { increment: 1 } } });
    }
    if (c.kind === "feature" && c.scope === "TENANT") {
      const t = await tx.tenant.findUniqueOrThrow({ where: { id: c.tenantId as string }, include: { plan: true } }); const usual = [...(t.plan?.features ?? []), ...STANDARD_FEATURES, ...ALWAYS];
      own = plain && state !== "locked" && !ALWAYS.includes(c.key); let extra = t.extraFeatures.filter((k) => k !== c.key), removed = t.removedFeatures.filter((k) => k !== c.key);
      if (own && state === "on" && !usual.includes(c.key)) extra = [...extra, c.key]; if (own && state === "off") removed = [...removed, c.key];
      if (!same(extra, t.extraFeatures) || !same(removed, t.removedFeatures)) { await tx.tenant.update({ where: { id: t.id }, data: { extraFeatures: extra, removedFeatures: removed } }); told.add(t.id); }
    }
    if (c.kind === "feature" && c.scope === "PLAN" && plain && (state === "on" || state === "off") && ![...STANDARD_FEATURES, ...ALWAYS].includes(c.key)) {
      const p = await tx.plan.findUniqueOrThrow({ where: { id: c.target as string } }), features = p.features.filter((k) => k !== c.key); if (state === "on") features.push(c.key); own = true;
      if (features.length !== p.features.length) { await tx.plan.update({ where: { id: p.id }, data: { features, version: { increment: 1 } } }); for (const t of await tx.tenant.findMany({ where: { planId: p.id, status: { in: ["ACTIVE", "TRIAL"] } }, select: { id: true } })) told.add(t.id); }
    }
    await tx.controlRule.deleteMany({ where: at });
    if (c.effect && !own) await tx.controlRule.create({ data: { ...at, effect: c.effect as Prisma.InputJsonValue, strict: c.strict, startsAt: c.startsAt, until: c.until, reason, createdById: by.id, createdByName: by.name } });
  }

  /** Puts back what stood before one entry of the history. */
  async undo(by: AuthUser, id: string, confirmed: boolean) {
    const h = await this.prisma.controlChange.findUnique({ where: { id: /^\d{1,18}$/.test(id) ? BigInt(id) : -1n } }); if (!h || !["RULE", "REMOVED", "ENDED"].includes(h.kind)) throw new NotFoundException("This entry cannot be taken back here");
    const b = h.before as { effect: Effect; strict: boolean; startsAt: string | null; until: string | null } | null; const until = b?.until ? new Date(b.until) : null;
    if (until && +until <= Date.now()) throw new BadRequestException("The earlier setting was limited in time and is over");
    return this.apply(by, [{ node: h.node, scope: h.scope as ControlScope, tenantId: h.tenantId, target: h.target, effect: b?.effect ?? null, strict: b?.strict ?? true, startsAt: b?.startsAt ? new Date(b.startsAt) : null, until }], `Taken back: change of ${h.at.toISOString().slice(0, 16).replace("T", " ")} UTC`, confirmed);
  }

  // ---------------------------------------------------------------- what stands
  /** Everything that differs from the way it was built, wherever it is stored. */
  async standing(f: { node?: string; tenantId?: string } = {}): Promise<Standing[]> {
    const [rules, features, tenants] = await Promise.all([
      this.prisma.controlRule.findMany({ where: { ...(f.node ? { node: f.node } : {}), ...(f.tenantId ? { tenantId: f.tenantId } : {}) }, orderBy: { createdAt: "desc" } }),
      this.prisma.feature.findMany({ where: { deletedAt: null, ...(f.node ? { key: f.node.replace(/^feature:/, "") } : {}) } }),
      this.prisma.tenant.findMany({ where: { status: { not: "ARCHIVED" }, ...(f.tenantId ? { id: f.tenantId } : {}) }, include: { plan: true } }),
    ]);
    const names = await this.names(rules), out: Standing[] = rules.map((r) => ({ id: r.id, node: r.node, name: names.node(r.node), kind: kindOf(r.node), scope: r.scope as ControlScope, tenantId: r.tenantId, tenantName: names.tenant(r.tenantId), target: r.target, targetName: names.target(r), effect: r.effect as Effect, strict: r.strict, startsAt: r.startsAt, until: r.until, source: "rule", reason: r.reason, by: r.createdByName, at: r.updatedAt, active: ruleActive(r) }));
    if (f.node && !f.node.startsWith("feature:")) return out;
    const base = { kind: "feature", strict: true, startsAt: null, until: null, reason: null, by: null, at: null, active: true, target: null, targetName: null };
    if (!f.tenantId) for (const x of features) if (!x.enabled || x.locked) out.push({ ...base, id: `library:${x.key}`, node: `feature:${x.key}`, name: x.name, scope: "GLOBAL", tenantId: null, tenantName: null, effect: { state: x.enabled ? "locked" : "off" }, source: "library" });
    for (const t of tenants) for (const x of features) { const state = t.removedFeatures.includes(x.key) ? "off" : t.extraFeatures.includes(x.key) && !t.plan?.features.includes(x.key) ? "on" : null; if (state) out.push({ ...base, id: `company:${t.id}:${x.key}`, node: `feature:${x.key}`, name: x.name, scope: "TENANT", tenantId: t.id, tenantName: t.name, effect: { state }, source: "company" }); }
    return out;
  }

  /** The state of a node for a viewer, as far as rules and the feature library say. */
  async stateFor(node: string, v: ControlViewer): Promise<ControlState> {
    const r = this.store.state(node, v)?.state ?? "on"; if (!node.startsWith("feature:")) return r;
    const f = (await this.catalog.features()).find((x) => x.key === node.slice(8)); return !f || !f.enabled ? "off" : f.locked ? "locked" : stricter(r, this.store.state(`module:${f.module}`, v)?.state);
  }

  /** Which companies have a node, and why not. */
  async access(node: string) {
    const kind = kindOf(node), key = node.slice(node.indexOf(":") + 1); await this.store.ensure();
    const tenants = await this.prisma.tenant.findMany({ where: { status: { not: "ARCHIVED" } }, include: { plan: true, _count: { select: { users: { where: { status: "ACTIVE", deletedAt: null } } } } }, orderBy: { name: "asc" } });
    const features = await this.catalog.features(), f = features.find((x) => x.key === key); const rules = this.store.rules.filter((r) => r.node === node);
    return Promise.all(tenants.map(async (t) => {
      const v: ControlViewer = { tenantId: t.id, planId: t.planId, workspaces: [], role: "super", userId: null }; const single = rules.filter((r) => r.tenantId === t.id && ["WORKSPACE", "ROLE", "USER"].includes(r.scope)).length;
      let state: ControlState | "not_included" = this.store.state(node, v)?.state ?? "on", why: string | null = null, source = "";
      if (kind === "feature") {
        const mine = controlledCatalog(limitCatalog(features, t.featureLimits as unknown as FeatureLimits), this.store.index, v), x = mine.catalog.find((y) => y.key === key); const has = this.catalog.allocation(t).includes(key);
        if (!f || !f.enabled) { state = "off"; why = "Switched off for everyone"; } else if (f.locked) { state = "locked"; why = "Locked for everyone"; } else if (x && !x.enabled) { state = "off"; why = "Switched off by a rule"; } else if (x?.locked) { state = "locked"; why = "Locked by a rule"; }
        else if (!has) { state = t.removedFeatures.includes(key) ? "off" : "not_included"; why = t.removedFeatures.includes(key) ? "Taken away from this company" : "Not in the plan"; }
        else if (!(await this.catalog.available(t, key))) { const d = f.dependsOn.find((k) => !this.catalog.allocation(t).includes(k)); state = "off"; why = `Needs ${features.find((y) => y.key === d)?.name ?? "another feature"}`; }
        source = t.extraFeatures.includes(key) ? "added" : t.plan?.features.includes(key) ? "plan" : STANDARD_FEATURES.includes(key) || ALWAYS.includes(key) ? "standard" : "";
      }
      return { id: t.id, name: t.name, status: t.status, plan: t.plan?.name ?? null, people: t._count.users, state, why, source, single };
    }));
  }

  /** The workspaces and people of one company with what applies to each. */
  async accessIn(node: string, tenantId: string) {
    await this.store.ensure(); const t = await this.org(tenantId), kind = kindOf(node), key = node.slice(node.indexOf(":") + 1);
    const [spaces, people] = await Promise.all([this.prisma.workspace.findMany({ where: { tenantId, archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true, parentId: true } }), this.prisma.user.findMany({ where: { tenantId, status: "ACTIVE", deletedAt: null }, orderBy: { name: "asc" } })]);
    const map = kind === "feature" ? await this.catalog.accessMap(t, people) : null; const own = (scope: string, target: string) => this.store.rules.find((r) => r.node === node && r.scope === scope && r.target === target && ruleActive(r))?.effect.state ?? null;
    const viewer = async (x: { workspaceId?: string | null; role?: RoleLevel; userId?: string }): Promise<ControlViewer> => ({ tenantId, planId: t.planId, workspaces: await this.store.workspacesOf(tenantId, x.workspaceId), role: x.role ?? "member", userId: x.userId ?? null });
    return {
      company: { id: t.id, name: t.name },
      workspaces: await Promise.all(spaces.map(async (w) => ({ id: w.id, name: w.name, parentId: w.parentId, people: people.filter((p) => p.workspaceId === w.id).length, state: (settleRules(this.store.index.get(node) ?? [], await viewer({ workspaceId: w.id }))?.state ?? "on") as ControlState, own: own("WORKSPACE", w.id) }))),
      roles: (["super", "admin", "member"] as const).map((r) => ({ key: r, name: LEVEL_LABEL[r], people: people.filter((p) => levelOfRole(p.role ?? "MEMBER") === r).length, own: this.store.rules.find((x) => x.node === node && x.scope === "ROLE" && x.target === r && x.tenantId === tenantId)?.effect.state ?? null })),
      people: await Promise.all(people.map(async (p) => {
        const role = levelOfRole(p.role ?? "MEMBER"), a = map?.get(p.id)?.[key];
        return { id: p.id, name: p.name, email: p.email, role, primary: t.primaryAdminId === p.id, workspaceId: p.workspaceId, own: own("USER", p.id), state: a ? (a.state === "locked" ? "locked" : a.level === "none" ? "off" : a.level === "view" ? "readonly" : "on") : (settleRules(this.store.index.get(node) ?? [], await viewer({ workspaceId: p.workspaceId, role, userId: p.id }))?.state ?? "on"), level: a?.level ?? null, why: a?.reason ?? null };
      })),
    };
  }

  /** The application as one person has it now. */
  async preview(userId: string) {
    await this.store.ensure(); const u = await this.prisma.user.findFirst({ where: { id: userId, isPlatform: false, deletedAt: null }, include: { tenant: { include: { plan: true } }, workspace: true } }); if (!u?.tenant) throw new NotFoundException("Person not found");
    const p = await this.catalog.principal(u, { id: "", stage: "FULL" }), features = await this.catalog.features(), view = p.controls!.view, map = this.store.map;
    const can = (keys: string[]) => !keys.length || keys.some((k) => p.access[k] && p.access[k].level !== "none");
    return {
      person: { id: u.id, name: u.name, role: p.level, company: u.tenant.name, workspace: u.workspace?.name ?? null },
      features: features.map((f) => ({ key: f.key, name: f.name, module: f.module, level: p.access[f.key]?.level ?? "none", state: p.access[f.key]?.state ?? "hidden", reason: p.access[f.key]?.reason ?? null })),
      menu: REGISTRY.menu.filter((m) => m.kind === "section").map((s) => ({ key: s.key, name: view.menu[s.key]?.label ?? s.name, state: view.menu[s.key]?.state ?? "on", entries: REGISTRY.menu.filter((m) => m.parent === s.key).map((e) => { const pages = REGISTRY.pages.filter((x) => x.entry === e.key), open = pages.filter((x) => can(x.features) && x.needs.every((k) => can([k])) && !["off"].includes(map.pageState(view, x.path))); return { key: e.key, name: view.menu[e.key]?.label ?? e.name, state: stricter(view.menu[e.key]?.state, pages.length && !open.length ? "off" : "on"), pages: open.length }; }) })),
      fields: Object.entries(view.fields).map(([id, e]) => ({ id, name: map.fields.get(id)?.field.label ?? id, form: map.fields.get(id)?.form.name ?? "", effect: e })),
      forms: Object.entries(view.forms).map(([id, e]) => ({ id, name: REGISTRY.forms.find((x) => x.key === id)?.name ?? id, effect: e })),
    };
  }
}

/** Rules as the history keeps them. */
const kept = (r: { effect: unknown; strict: boolean; startsAt: Date | null; until: Date | null }) => ({ effect: r.effect as Effect, strict: r.strict, startsAt: r.startsAt, until: r.until });
const json = (v: unknown) => (v === null || v === undefined ? undefined : (JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue));
const sameData = (a: unknown, b: Record<string, unknown>) => { const x = (a ?? {}) as Record<string, unknown>, k = Object.keys(b); return Object.keys(x).length === k.length && k.every((i) => same(x[i], b[i])); };
const itemName = (node: string) => { const [, list, ...rest] = node.split(":"); const v = rest.join(":"); return `${(v.includes("|") ? v.split("|").pop() : v)?.replace(/^\p{L}/u, (c) => c.toUpperCase())} (${list})`; };
