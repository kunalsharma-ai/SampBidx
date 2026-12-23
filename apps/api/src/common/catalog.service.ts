import { Injectable } from "@nestjs/common";
import { Plan, Tenant } from "@prisma/client";
import { ConsoleFeature, SYSTEM_FEATURES, SYSTEM_MODULES, RETIRED_FEATURES, WorkspaceLevel, AccessLevel } from "@sampbidx/core";
import { PrismaService } from "./prisma.service";

export interface Limits { managerWorkspaces: number; executiveWorkspaces: number; users: number; storageGb: number }
export const DEFAULT_LIMITS: Limits = { managerWorkspaces: 1, executiveWorkspaces: 3, users: 10, storageGb: 5 };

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
        // implemented status follows the code, not the console
        update: { implemented: f.implemented },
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
      levels: r.levels as WorkspaceLevel[], maxLevel: r.maxLevel as AccessLevel, dependsOn: r.dependsOn,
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
    return [...set];
  }

  limits(t: Tenant & { plan: Plan | null }): Limits {
    return { ...DEFAULT_LIMITS, ...((t.plan?.limits as Partial<Limits>) ?? {}), ...((t.limitOverrides as Partial<Limits>) ?? {}) };
  }
}
