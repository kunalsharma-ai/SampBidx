import { Injectable } from "@nestjs/common";
import { Plan, Tenant, User, Workspace } from "@prisma/client";
import { controlledCatalog, EMPTY_VIEW, type ControlledCatalog, type ControlView, type ControlViewer, type OperationRules, currentGrants, effectiveAccess, levelOfRole, limitCatalog, personGrants, roleGrants, FeatureLimits, Grants, StaffLevel, ConsoleFeature, resolveLimits, LimitValues, BASE_LIMITS, SYSTEM_FEATURES, SYSTEM_MODULES, STANDARD_FEATURES, RETIRED_FEATURES, RoleLevel, AccessLevel } from "@sampbidx/core";
import { PrismaService } from "./prisma.service";
import type { AuthUser } from "./context";
import { ControlStore } from "./control.store";
import { listenForClosedParts } from "./organisation";

/** users: total active users of the organisation, whatever their role. */
export interface Limits { users: number; storageGb: number }
export const DEFAULT_LIMITS: Limits = { ...BASE_LIMITS };

const ONBOARDING_SIDES = ["client_onboarding", "vendor_onboarding"];

type Org = Tenant & { plan: Plan | null };
/** Everything about a person that decides their access. */
export type Holder = Pick<User, "id" | "role" | "access" | "managedById" | "workspaceId">;
const MAX_CHAIN = 12;
type Access = AuthUser["access"];
export interface PersonControls { view: ControlView; operations: Map<string, OperationRules> }
const NONE: PersonControls = { view: EMPTY_VIEW, operations: new Map() };

/** Loads the Console's feature library and resolves what each tenant has been allocated. */
@Injectable()
export class CatalogService {
  private cache: { at: number; features: ConsoleFeature[] } | null = null;
  private kept = new Map<string, PersonControls>();
  constructor(private prisma: PrismaService, readonly controls: ControlStore) {
    controls.onChange(() => { this.invalidate(); this.kept.clear(); });
    listenForClosedParts((feature) => this.without(feature));
  }

  /** Adds any system feature or module that is missing. Never overwrites the Console's edits. */
  async seed() {
    for (const [i, m] of SYSTEM_MODULES.entries()) {
      await this.prisma.featureModule.upsert({ where: { key: m.key }, create: { ...m, sortOrder: i * 10, isSystem: true }, update: {} });
    }
    for (const [i, f] of SYSTEM_FEATURES.entries()) {
      await this.prisma.feature.upsert({
        where: { key: f.key },
        create: { key: f.key, module: f.module, name: f.name, description: f.description, icon: f.icon, levels: f.levels, maxLevel: f.maxLevel, dependsOn: f.dependsOn, implemented: f.implemented, isSystem: true, sortOrder: i * 10 },
        // Whether it is built and which roles it suits follow the code, not the Console
        update: { implemented: f.implemented, levels: f.levels },
      });
    }
    // Features replaced by finer-grained ones are soft-deleted (the Console can still restore them).
    await this.prisma.feature.updateMany({ where: { key: { in: RETIRED_FEATURES }, isSystem: true, deletedAt: null }, data: { deletedAt: new Date(), implemented: false } });
    this.invalidate();
  }

  invalidate() {
    this.cache = null;
  }

  async features(): Promise<ConsoleFeature[]> {
    await this.controls.ensure(2000);
    if (this.cache && Date.now() - this.cache.at < 5000) return this.cache.features;
    const rows = await this.prisma.feature.findMany({ where: { deletedAt: null }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
    const features = rows.map((r) => ({
      key: r.key, module: r.module, name: r.name, description: r.description, icon: r.icon,
      levels: r.levels as RoleLevel[], maxLevel: r.maxLevel as AccessLevel, dependsOn: r.dependsOn,
      implemented: r.implemented, enabled: r.enabled, locked: r.locked,
    }));
    this.cache = { at: Date.now(), features };
    return features;
  }

  /** What an organisation has: its plan with the changes of the Console, and what the Console's rules add or take away. */
  allocation(t: Tenant & { plan: Plan | null }): string[] {
    const set = new Set(this.booked(t)); if (!this.controls.index.size) return [...set];
    const v = this.orgViewer(t);
    for (const node of this.controls.index.keys()) {
      if (!node.startsWith("feature:")) continue; const key = node.slice(8), r = this.controls.state(node, v);
      if (r?.state === "off") set.delete(key); else if (r?.state === "on" && (r.by?.scope === "PLAN" || r.by?.scope === "TENANT")) set.add(key);
    }
    return [...set];
  }
  /** The same without the rules of the control centre: plan, additions and removals. */
  booked(t: Tenant & { plan: Plan | null }): string[] {
    const set = new Set([...(t.plan?.features ?? []), ...t.extraFeatures]);
    // The Console approves the two onboarding sides only; connecting forms comes with either of them.
    if (ONBOARDING_SIDES.some((k) => set.has(k) && !t.removedFeatures.includes(k))) set.add("onboarding_connections");
    for (const k of STANDARD_FEATURES) set.add(k);
    for (const r of t.removedFeatures) set.delete(r);
    // Managing its own people is part of every organisation, not something a plan can leave out.
    set.add("users");
    // So is deciding who may delete for good. Taking it away is a choice of the organisation, not of its plan.
    set.add("permanent_delete");
    // Every organisation can look after its own profile and see its plan and limits.
    set.add("company_setup");
    return [...set];
  }

  limits(t: Tenant & { plan: Plan | null }): Limits {
    const l = this.limitValues(t);
    return { users: l.users ?? DEFAULT_LIMITS.users, storageGb: l.storageGb ?? DEFAULT_LIMITS.storageGb };
  }

  /** Every limit, the optional ones included. null: none set. The database works it out the same way (sbx_limit). */
  limitValues(t: Pick<Tenant, "limitOverrides"> & { plan: Pick<Plan, "limits"> | null }): LimitValues {
    return resolveLimits(t.plan?.limits as Partial<LimitValues> | undefined, t.limitOverrides as Partial<LimitValues>);
  }

  private orgViewer = (t: Pick<Tenant, "id" | "planId">): ControlViewer => ({ tenantId: t.id, planId: t.planId, workspaces: [], role: "super", userId: null });
  private async viewerOf(t: Pick<Tenant, "id" | "planId">, p: Pick<Holder, "id" | "role" | "workspaceId">): Promise<ControlViewer> {
    return { tenantId: t.id, planId: t.planId, workspaces: await this.controls.workspacesOf(t.id, p.workspaceId), role: levelOfRole(p.role ?? "MEMBER"), userId: p.id };
  }

  /** The feature library as this organisation has it: the Console can limit how far single features go, and switch them off by rule. */
  async featuresOf(t: Pick<Tenant, "id" | "planId" | "featureLimits">): Promise<ConsoleFeature[]> {
    const catalog = limitCatalog(await this.features(), t.featureLimits as unknown as FeatureLimits);
    return controlledCatalog(catalog, this.companyRules(), this.orgViewer(t)).catalog;
  }
  /** Rules that speak about whole organisations. Those for a role, workspace or person are added person by person. */
  private companyRules() {
    if (!this.controls.personal) return this.controls.index;
    return new Map([...this.controls.index].map(([n, l]) => [n, l.filter((r) => ["GLOBAL", "PLAN", "TENANT"].includes(r.scope))] as const).filter(([, l]) => l.length));
  }

  /** Whether an organisation can use a feature at all, with everything it needs. For background jobs and public links. */
  async available(t: Org, key: string): Promise<boolean> {
    const features = new Map((await this.featuresOf(t)).map((f) => [f.key, f])), has = new Set(this.allocation(t));
    // Open for single workspaces, roles or people although the organisation as a whole does not have it
    const some = (k: string) => (this.controls.index.get(`feature:${k}`) ?? []).some((r) => r.tenantId === t.id && ["WORKSPACE", "ROLE", "USER"].includes(r.scope) && (r.effect.state ?? "on") === "on");
    const ok = (k: string, depth = 0): boolean => { const f = features.get(k); return !!f && depth < 8 && ((f.enabled && !f.locked && f.maxLevel !== "none" && has.has(k)) || some(k)) && f.dependsOn.every((d) => ok(d, depth + 1)); };
    return ok(key);
  }
  /** Organisations that cannot use a feature now. */
  async without(key: string): Promise<string[]> {
    await this.controls.ensure(1000); const out: string[] = [];
    for (const t of await this.prisma.tenant.findMany({ include: { plan: true } })) if (!(await this.available(t, key))) out.push(t.id);
    return out;
  }

  /** What the Console's rules change for one person: on the screen and in the API. */
  async controlsOf(t: Pick<Tenant, "id" | "planId">, p: Pick<Holder, "id" | "role" | "workspaceId">): Promise<PersonControls> {
    if (!this.controls.index.size) return NONE;
    const own = this.controls.rules.some((r) => r.scope === "USER" && r.target === p.id); const key = [t.id, t.planId, p.workspaceId, p.role, own ? p.id : ""].join("|");
    const had = this.controls.timed ? null : this.kept.get(key); if (had) return had;
    const v = await this.viewerOf(t, p), view = this.controls.map.view(this.controls.index, v); const out = { view, operations: this.controls.map.operationsFor(this.controls.index, v, view) };
    if (!this.controls.timed) { if (this.kept.size > 5000) this.kept.clear(); this.kept.set(key, out); }
    return out;
  }
  viewer = (u: Pick<AuthUser, "id" | "tenantId" | "level" | "workspaceId" | "planId">): Promise<ControlViewer> =>
    this.controls.workspacesOf(u.tenantId, u.workspaceId).then((workspaces) => ({ tenantId: u.tenantId, planId: u.planId ?? null, workspaces, role: u.level === "console" ? "super" : u.level, userId: u.id }));

  /** What a role starts with in this organisation. */
  async roleGrantsOf(t: Org, level: RoleLevel): Promise<Grants> {
    return roleGrants(await this.featuresOf(t), this.allocation(t), level, t.roleAccess as Partial<Record<StaffLevel, Grants>>);
  }

  /** A person's own share: their role's access with their own changes on top, before the limits of the people above them. */
  async grantsOf(t: Org, person: Pick<User, "role" | "access">): Promise<Grants> {
    const level = levelOfRole(person.role ?? "MEMBER");
    const own = person.access as unknown as Grants;
    return level === "super" ? currentGrants(own) : personGrants(await this.roleGrantsOf(t, level), own);
  }

  /** What a person can do right now. Every permission check in the application starts here. */
  async accessOf(t: Org, person: Holder): Promise<AuthUser["access"]> {
    const chain: Holder[] = [person];
    for (let up = person.managedById; up && chain.length < MAX_CHAIN && !chain.some((c) => c.id === up); ) {
      const m = await this.prisma.user.findFirst({ where: { id: up, tenantId: t.id }, select: { id: true, role: true, access: true, managedById: true, workspaceId: true } });
      if (!m) break;
      chain.push(m); up = m.managedById;
    }
    return this.resolve(t, chain);
  }

  /** The feature library, the allocation, and what the Console opened for exactly this person. */
  private async shareOf(t: Org, p: Holder, all: { catalog: ConsoleFeature[]; features: ConsoleFeature[]; allocation: string[] }): Promise<{ features: ConsoleFeature[]; allocation: string[]; given: ControlledCatalog["given"] }> {
    if (!this.controls.personal) return { features: all.features, allocation: all.allocation, given: {} };
    const r = controlledCatalog(all.catalog, this.controls.index, await this.viewerOf(t, p));
    return { features: r.catalog, allocation: [...new Set([...this.booked(t), ...r.opened, ...Object.keys(r.given)])], given: r.given };
  }
  private async basis(t: Org) { const catalog = limitCatalog(await this.features(), t.featureLimits as unknown as FeatureLimits); return { catalog, features: await this.featuresOf(t), allocation: this.allocation(t) }; }
  /** One person's access below what the person above has. What the Console opened for exactly this person counts in any case. */
  private one(s: { features: ConsoleFeature[]; allocation: string[]; given: ControlledCatalog["given"] }, person: { level: RoleLevel; grants: Grants } | null, above: Access | null): Access {
    const keys = Object.keys(s.given); if (!keys.length || !person) return effectiveAccess(s.features, s.allocation, person, above);
    const grants = { ...person.grants }, over = above ? { ...above } : null;
    for (const k of keys) { grants[k] = { ...s.given[k], visibility: "visible" }; if (over) over[k] = { key: k, state: "active", ...s.given[k] }; }
    return effectiveAccess(s.features, s.allocation, { ...person, grants }, over);
  }

  /** From the top of the chain down: each person gets their own share, cut to what the person above has. */
  private async resolve(t: Org, chain: Holder[]): Promise<Access> {
    const all = await this.basis(t);
    let above: Access | null = null;
    for (const p of [...chain].reverse()) {
      const share = await this.shareOf(t, p, all);
      above = p.id === t.primaryAdminId ? this.one(share, null, null) : this.one(share, { level: levelOfRole(p.role ?? "MEMBER"), grants: await this.grantsOf(t, p) }, above);
    }
    return above!;
  }

  /** The same for many people at once, for lists and for looking at the effect of a change before it is made. */
  async accessMap(t: Org, people: Holder[]): Promise<Map<string, Access>> {
    const byId = new Map(people.map((p) => [p.id, p]));
    const all = await this.basis(t); const shares = new Map<string, Awaited<ReturnType<CatalogService["shareOf"]>>>();
    for (const p of people) shares.set(p.id, await this.shareOf(t, p, all));
    const roles = { super: {} as Grants, admin: await this.roleGrantsOf(t, "admin"), member: await this.roleGrantsOf(t, "member") };
    const out = new Map<string, Access>();
    const of = (p: Holder, seen: string[]): Access => {
      const done = out.get(p.id); if (done) return done;
      let r: Access;
      if (p.id === t.primaryAdminId) r = this.one(shares.get(p.id)!, null, null);
      else {
        const up = p.managedById && !seen.includes(p.managedById) && seen.length < MAX_CHAIN ? byId.get(p.managedById) : undefined;
        const level = levelOfRole(p.role ?? "MEMBER");
        r = this.one(shares.get(p.id)!, { level, grants: personGrants(roles[level], p.access as unknown as Grants) }, up ? of(up, [...seen, p.id]) : null);
      }
      out.set(p.id, r);
      return r;
    };
    for (const p of people) of(p, []);
    return out;
  }

  /** The person as every request handler and background job sees them. */
  async principal(u: User & { tenant: (Tenant & { plan: Plan | null }) | null; workspace: Workspace | null }, session: { id: string; stage: string }): Promise<AuthUser> {
    const staff = !u.isPlatform && !!u.tenant;
    return {
      id: u.id, email: u.email, name: u.name, tenantId: u.tenantId, isPlatform: u.isPlatform, platformRole: u.platformRole,
      level: staff ? levelOfRole(u.role ?? "MEMBER") : "console",
      // An archived team is no longer anyone's team. The person keeps their account.
      workspaceId: u.workspace && !u.workspace.archivedAt ? u.workspaceId : null,
      manageScope: u.manageScope === "ORG" ? "ORG" : "TEAMS", managedTeamIds: u.managedTeamIds, mayManageAdmins: u.role === "SUPER_ADMIN" || u.mayManageAdmins, mayManageSuperAdmins: u.role === "SUPER_ADMIN" && (u.mayManageSuperAdmins || u.tenant?.primaryAdminId === u.id),
      isPrimary: u.tenant?.primaryAdminId === u.id,
      access: staff ? await this.accessOf(u.tenant!, u) : {}, sessionId: session.id, stage: session.stage,
      planId: u.tenant?.planId ?? null, ...(staff ? { controls: await this.controlsOf(u.tenant!, u) } : {}),
    };
  }
}
