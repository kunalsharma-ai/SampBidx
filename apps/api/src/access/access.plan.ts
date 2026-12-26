import type { OrgRole } from "@prisma/client";
import { ACCESS_ACTIONS, grantedActions, levelOfRole, sameAccess, type AccessAction, type AccessLevel, type EffectiveFeature, type Grants } from "@sampbidx/core";
import { adminRights } from "../organisation/people.service";
import { z } from "../common/zod";

export const roleEnum = z.enum(["SUPER_ADMIN", "ADMIN", "MEMBER"]);
export const grantInput = z.object({
  level: z.enum(["none", "view", "edit", "full"]), visibility: z.enum(["visible", "hidden", "locked"]).default("visible"),
  actions: z.array(z.enum(ACCESS_ACTIONS)).max(ACCESS_ACTIONS.length).optional(), until: z.string().datetime({ offset: true }).optional(),
});
export const STATUSES = ["ACTIVE", "SUSPENDED", "INACTIVE", "ARCHIVED"] as const;
export type AccountStatus = (typeof STATUSES)[number];

/** Everything that can be changed about people, for one person or for many. The same steps preview it, check it and carry it out. */
export const operation = z.discriminatedUnion("kind", [
  /** null: follow the role again. replace: what is not listed follows the role as well. */
  z.object({ kind: z.literal("access"), access: z.record(z.string(), grantInput.nullable()), replace: z.boolean().default(false) }),
  z.object({ kind: z.literal("template"), template: z.string().max(60), until: z.string().datetime({ offset: true }).optional() }),
  z.object({ kind: z.literal("role"), role: roleEnum, workspaceId: z.string().uuid().nullable().optional() }).extend(adminRights.shape),
  z.object({ kind: z.literal("status"), status: z.enum(STATUSES) }),
  z.object({ kind: z.literal("signout") }),
]);
export type Operation = z.infer<typeof operation>;

export const batch = z.object({ userIds: z.array(z.string().uuid()).min(1, "Choose at least one person").max(500), op: operation, reason: z.string().trim().max(500).optional() });

export interface AccessState { level: AccessLevel; actions: AccessAction[]; locked?: boolean; until?: string }
export interface Difference { feature: string; name: string; module: string; from: AccessState; to: AccessState; gain: boolean }
export type EffectiveMap = Record<string, EffectiveFeature>;

export const stateOf = (k: string, e?: EffectiveFeature): AccessState => ({ level: e?.level ?? "none", actions: grantedActions(k, e), ...(e?.state === "locked" ? { locked: true } : {}), ...(e?.until ? { until: e.until } : {}) });

/** What really changes for a person, feature by feature. */
export function differences(before: EffectiveMap, after: EffectiveMap, names: Map<string, { name: string; module: string }>): Difference[] {
  const out: Difference[] = [];
  for (const [k, f] of names) {
    const [a, b] = [before[k], after[k]];
    if (sameAccess(k, a, b) && (a?.until ?? null) === (b?.until ?? null)) continue;
    const from = stateOf(k, a), to = stateOf(k, b);
    out.push({ feature: k, ...f, from, to, gain: to.actions.some((x) => !from.actions.includes(x)) });
  }
  return out;
}

/** Features where a person has less than their role normally gets. */
export const isLess = (k: string, now: EffectiveFeature | undefined, usual: EffectiveFeature | undefined) => { const n = grantedActions(k, now); return grantedActions(k, usual).some((a) => !n.includes(a)); };

export const ORDER: Record<OrgRole, number> = { SUPER_ADMIN: 3, ADMIN: 2, MEMBER: 1 };
export const levelName = (r: OrgRole | null) => levelOfRole(r ?? "MEMBER");
export const ownEntries = (g: Grants, keys: string[]) => Object.fromEntries(keys.map((k) => [k, g[k] ?? null]));
