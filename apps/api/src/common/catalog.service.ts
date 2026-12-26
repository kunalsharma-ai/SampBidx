import { Injectable } from "@nestjs/common";
import { Plan, Tenant, User, Workspace } from "@prisma/client";
import { effectiveAccess, levelOfRole, personGrants, roleGrants, Grants, StaffLevel, ConsoleFeature, SYSTEM_FEATURES, SYSTEM_MODULES, RETIRED_FEATURES, RoleLevel, AccessLevel } from "@sampbidx/core";
import { PrismaService } from "./prisma.service";
import type { AuthUser } from "./context";

/** users: total active users of the organisation, whatever their role. */
export interface Limits { users: number; storageGb: number }
export const DEFAULT_LIMITS: Limits = { users: 10, storageGb: 5 };

const ONBOARDING_SIDES = ["client_onboarding", "vendor_onboarding"];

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
    return [...set];
  }

  limits(t: Tenant & { plan: Plan | null }): Limits {
    const l = { ...DEFAULT_LIMITS, ...((t.plan?.limits as Partial<Limits>) ?? {}), ...((t.limitOverrides as Partial<Limits>) ?? {}) };
    return { users: l.users, storageGb: l.storageGb };
  }

  /** What an Admin or Member is given: their role's access in this organisation with their own changes on top. */
  async grantsOf(t: Tenant & { plan: Plan | null }, person: Pick<User, "role" | "access">): Promise<Grants> {
    const level = levelOfRole(person.role ?? "MEMBER");
    if (level === "super") return {};
    return personGrants(roleGrants(await this.features(), this.allocation(t), level, t.roleAccess as Partial<Record<StaffLevel, Grants>>), person.access as unknown as Grants);
  }

  /** What a person can do right now. Every permission check in the application starts here. */
  async accessOf(t: Tenant & { plan: Plan | null }, person: Pick<User, "role" | "access">): Promise<AuthUser["access"]> {
    const level = levelOfRole(person.role ?? "MEMBER");
    return effectiveAccess(await this.features(), this.allocation(t), level === "super" ? null : { level, grants: await this.grantsOf(t, person) });
  }

  /** The person as every request handler and background job sees them. */
  async principal(u: User & { tenant: (Tenant & { plan: Plan | null }) | null; workspace: Workspace | null }, session: { id: string; stage: string }): Promise<AuthUser> {
    const staff = !u.isPlatform && !!u.tenant;
    return {
      id: u.id, email: u.email, name: u.name, tenantId: u.tenantId, isPlatform: u.isPlatform, platformRole: u.platformRole,
      level: staff ? levelOfRole(u.role ?? "MEMBER") : "console",
      // An archived team is no longer anyone's team. The person keeps their account.
      workspaceId: u.workspace && !u.workspace.archivedAt ? u.workspaceId : null,
      manageScope: u.manageScope === "ORG" ? "ORG" : "TEAMS", managedTeamIds: u.managedTeamIds, mayManageAdmins: u.mayManageAdmins, mayManageSuperAdmins: u.mayManageSuperAdmins,
      isPrimary: u.tenant?.primaryAdminId === u.id,
      access: staff ? await this.accessOf(u.tenant!, u) : {}, sessionId: session.id, stage: session.stage,
    };
  }
}
