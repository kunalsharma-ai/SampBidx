import { Injectable } from "@nestjs/common";
import { Plan, Tenant, User, Workspace } from "@prisma/client";
import { currentGrants, effectiveAccess, levelOfRole, limitCatalog, personGrants, roleGrants, FeatureLimits, Grants, StaffLevel, ConsoleFeature, resolveLimits, LimitValues, BASE_LIMITS, SYSTEM_FEATURES, SYSTEM_MODULES, RETIRED_FEATURES, RoleLevel, AccessLevel } from "@sampbidx/core";
import { PrismaService } from "./prisma.service";
import type { AuthUser } from "./context";

/** users: total active users of the organisation, whatever their role. */
export interface Limits { users: number; storageGb: number }
export const DEFAULT_LIMITS: Limits = { ...BASE_LIMITS };

const ONBOARDING_SIDES = ["client_onboarding", "vendor_onboarding"];

type Org = Tenant & { plan: Plan | null };
/** Everything about a person that decides their access. */
export type Holder = Pick<User, "id" | "role" | "access" | "managedById">;
const MAX_CHAIN = 12;

/** Loads the Console's feature library and resolves what each tenant has been allocated. */
@Injectable()
export class CatalogService {
  private cache: { at: number; features: ConsoleFeature[] } | null = null;
  constructor(private prisma: PrismaService) {}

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

  allocation(t: Tenant & { plan: Plan | null }): string[] {
    const set = new Set([...(t.plan?.features ?? []), ...t.extraFeatures]);
    // The Console approves the two onboarding sides only; connecting forms comes with either of them.
    if (ONBOARDING_SIDES.some((k) => set.has(k) && !t.removedFeatures.includes(k))) set.add("onboarding_connections");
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

  /** The feature library as this organisation has it: the Console can limit how far single features go. */
  async featuresOf(t: Pick<Tenant, "featureLimits">): Promise<ConsoleFeature[]> {
    return limitCatalog(await this.features(), t.featureLimits as unknown as FeatureLimits);
  }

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
      const m = await this.prisma.user.findFirst({ where: { id: up, tenantId: t.id }, select: { id: true, role: true, access: true, managedById: true } });
      if (!m) break;
      chain.push(m); up = m.managedById;
    }
    return this.resolve(t, chain);
  }

  /** From the top of the chain down: each person gets their own share, cut to what the person above has. */
  private async resolve(t: Org, chain: Holder[]): Promise<AuthUser["access"]> {
    const [features, allocation] = [await this.featuresOf(t), this.allocation(t)];
    let above: AuthUser["access"] | null = null;
    for (const p of [...chain].reverse()) {
      if (p.id === t.primaryAdminId) { above = effectiveAccess(features, allocation, null); continue; }
      above = effectiveAccess(features, allocation, { level: levelOfRole(p.role ?? "MEMBER"), grants: await this.grantsOf(t, p) }, above);
    }
    return above!;
  }

  /** The same for many people at once, for lists and for looking at the effect of a change before it is made. */
  async accessMap(t: Org, people: Holder[]): Promise<Map<string, AuthUser["access"]>> {
    const byId = new Map(people.map((p) => [p.id, p]));
    const [features, allocation] = [await this.featuresOf(t), this.allocation(t)];
    const roles = { super: {} as Grants, admin: await this.roleGrantsOf(t, "admin"), member: await this.roleGrantsOf(t, "member") };
    const out = new Map<string, AuthUser["access"]>();
    const of = (p: Holder, seen: string[]): AuthUser["access"] => {
      const done = out.get(p.id); if (done) return done;
      let r: AuthUser["access"];
      if (p.id === t.primaryAdminId) r = effectiveAccess(features, allocation, null);
      else {
        const up = p.managedById && !seen.includes(p.managedById) && seen.length < MAX_CHAIN ? byId.get(p.managedById) : undefined;
        const level = levelOfRole(p.role ?? "MEMBER");
        r = effectiveAccess(features, allocation, { level, grants: personGrants(roles[level], p.access as unknown as Grants) }, up ? of(up, [...seen, p.id]) : null);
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
    };
  }
}
