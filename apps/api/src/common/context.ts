import type { Request } from "express";
import type { AccessLevel, EffectiveFeature } from "@sampbidx/core";

export type Level = "console" | "super" | "admin" | "member";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  tenantId: string | null;
  isPlatform: boolean;
  platformRole: string | null;
  level: Level;
  /** The person's own team, if any. Teams group people and records; they give no rights. */
  workspaceId: string | null;
  /** Admins: the teams they look after (their own, the listed ones and all below), or the whole organisation. */
  manageScope: "TEAMS" | "ORG";
  managedTeamIds: string[];
  mayManageAdmins: boolean;
  mayManageSuperAdmins: boolean;
  /** Owner of the organisation. */
  isPrimary: boolean;
  /** The Console Admin working on the people of one organisation: above everybody there, and named as the Console in the history. */
  asConsole?: boolean;
  access: Record<string, EffectiveFeature>;
  sessionId: string;
  stage: string;
}

export type AuthedRequest = Request & { user: AuthUser };

export function clientIp(req: Request): string | undefined {
  return (req.ip || req.socket?.remoteAddress) ?? undefined;
}

export function can(u: Pick<AuthUser, "access">, feature: string, level: AccessLevel = "view"): boolean {
  const a = u.access[feature];
  if (!a) return false;
  const order = ["none", "view", "edit", "full"];
  return order.indexOf(a.level) >= order.indexOf(level);
}
