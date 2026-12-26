import type { Level, Me } from "./types";

export type Role = "SUPER_ADMIN" | "ADMIN" | "MEMBER";
export const ROLE_LABEL: Record<Role, string> = { SUPER_ADMIN: "Super Admin", ADMIN: "Admin", MEMBER: "Member" };
export const ROLE_LEVEL: Record<Role, "super" | "admin" | "member"> = { SUPER_ADMIN: "super", ADMIN: "admin", MEMBER: "member" };
export const ROLE_TONE: Record<Role, "accent" | "info" | "neutral"> = { SUPER_ADMIN: "accent", ADMIN: "info", MEMBER: "neutral" };
export const TEAM_KIND: Record<string, string> = { TEAM: "Team", DEPARTMENT: "Department", WORKSPACE: "Workspace" };

/** Roles this person may hand out. The server applies the same rule. */
export function rolesToGive(me: Pick<Me, "level" | "primary" | "mayManageAdmins" | "mayManageSuperAdmins"> | undefined): Role[] {
  if (!me) return [];
  if (me.level === "super") return [...(me.primary || me.mayManageSuperAdmins ? ["SUPER_ADMIN" as const] : []), "ADMIN", "MEMBER"];
  if (me.level !== ("admin" satisfies Level)) return [];
  return [...(me.mayManageAdmins ? ["ADMIN" as const] : []), "MEMBER"];
}

export interface TeamRow {
  id: string; name: string; kind: string; description: string | null; shareRecords: boolean; parent: { id: string; name: string } | null; archived: boolean; createdAt: string;
  admins: { id: string; name: string }[]; users: number; rfqs: number; bids: number;
}

/** Teams in tree order with their depth. A team whose parent is out of sight becomes a top row. */
export function teamTree<T extends { id: string; name: string; parent: { id: string } | null }>(teams: T[]): { team: T; depth: number }[] {
  const ids = new Set(teams.map((t) => t.id));
  const out: { team: T; depth: number }[] = [];
  const walk = (parent: string | null, depth: number) => {
    for (const t of teams.filter((x) => (parent === null ? !x.parent || !ids.has(x.parent.id) : x.parent?.id === parent))) { out.push({ team: t, depth }); walk(t.id, depth + 1); }
  };
  walk(null, 0);
  return out;
}

export interface Seats { capacity: number; active: number; available: number; overCapacity: boolean; inactive?: number; archived?: number; invited?: number; pending?: number }
