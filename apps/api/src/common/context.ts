import type { Request } from "express";
import type { AccessLevel, EffectiveFeature } from "@sampbidx/core";

export type Level = "console" | "super" | "manager" | "executive";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  tenantId: string | null;
  isPlatform: boolean;
  platformRole: string | null;
  level: Level;
  workspaceId: string | null;
  access: Record<string, EffectiveFeature>;
  sessionId: string;
  stage: string;
}

export type AuthedRequest = Request & { user: AuthUser };

export function clientIp(req: Request): string | undefined {
  return (req.ip || req.socket?.remoteAddress) ?? undefined;
}

export function can(u: AuthUser, feature: string, level: AccessLevel = "view"): boolean {
  const a = u.access[feature];
  if (!a) return false;
  const order = ["none", "view", "edit", "full"];
  return order.indexOf(a.level) >= order.indexOf(level);
}
