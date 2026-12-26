"use client";
import { createContext, useContext, useMemo, type ReactNode } from "react";
import { motion } from "motion/react";
import { ArrowRight, CalendarClock, Crown, FilePlus2, FileDown, FileUp, Eye, Lock, Pencil, Settings2, ShieldCheck, Stamp, Trash2, Workflow, type LucideIcon } from "lucide-react";
import { actionInfo, actionsAt, type AccessAction } from "@sampbidx/core";
import { Badge } from "@/components/ui";
import { cx, fmtDateTime } from "@/lib/format";
import { StatusDot } from "@/components/ui/Avatar";
import { pictureUrl, useFaces } from "@/lib/presence";
import { canDo, useApi, useMe } from "@/lib/hooks";
import { ROLE_LABEL, rolesToGive, type Role, type Seats, type TeamRow } from "@/lib/people";
import type { InvitationState } from "@/components/features/Invitation";

export type Level = "none" | "view" | "edit" | "full";
export type Grant = { level: Level; visibility: "visible" | "hidden" | "locked"; actions?: AccessAction[]; until?: string };
export type Grants = Record<string, Grant>;
export type RoleLevel = "super" | "admin" | "member";
export interface State { level: Level; actions: AccessAction[]; locked?: boolean; until?: string }
export interface Feature { key: string; module: string; name: string; description: string; icon: string; levels: string[]; maxLevel: Level; dependsOn: string[]; state: "active" | "locked" | "not_live"; implemented: boolean; mine: Level; mineActions: AccessAction[]; actions: AccessAction[] }
export interface Module { key: string; name: string; icon: string }
export interface Capabilities { modules: Module[]; features: Feature[] }
export type Status = "ACTIVE" | "SUSPENDED" | "INACTIVE" | "ARCHIVED";
export interface Change { feature: string; name: string; module: string; from: State; to: State; gain: boolean }
export interface Summary { modules: { key: string; name: string; icon: string; on: number; of: number }[]; features: { on: number; of: number }; less: number; temporary: { feature: string; name: string; until: string }[]; manager: { id: string; name: string } | null; template: { id: string; name: string; tone: string } | null }
export interface PersonRow {
  id: string; number: number; name: string; email: string; username: string | null; title: string | null; department: string | null; employeeCode: string | null; phone: string | null; /** The person entered the number themselves */ phonePrivate: boolean;
  role: Role; primary: boolean; team: { id: string; name: string; kind: string; archived: boolean } | null; status: "ACTIVE" | "INACTIVE" | "ARCHIVED"; archivedAt: string | null; suspended: boolean; statusReason: string | null; statusChangedAt: string | null;
  manageScope: "TEAMS" | "ORG"; managedTeamIds: string[]; mayManageAdmins: boolean; mayManageSuperAdmins: boolean; ownAccess: number;
  activatedAt: string | null; invitation: InvitationState | null; mfaEnabled: boolean; locked: boolean; lastLoginAt: string | null; createdAt: string; summary: Summary;
}
export const stateOfRow = (p: Pick<PersonRow, "status" | "suspended">): Status => (p.suspended ? "SUSPENDED" : p.status);

/**
 * Where the screens of User & Access Management work: in one's own organisation, or as the Console Admin inside a client.
 * Both use the same screens; only the addresses and the rights differ.
 */
interface Desk { client?: string; at: (path: string) => string; may: (a: AccessAction) => boolean; roles: Role[]; owner: boolean; meId?: string }
const DeskCtx = createContext<Desk | null>(null);
export function ConsoleDesk({ client, children }: { client: string; children: ReactNode }) {
  const v = useMemo<Desk>(() => ({ client, at: (p) => `/console/access/${client}/${p}`, may: () => true, roles: ["SUPER_ADMIN", "ADMIN", "MEMBER"], owner: true }), [client]);
  return <DeskCtx.Provider value={v}>{children}</DeskCtx.Provider>;
}
export function useDesk(): Desk {
  const ctx = useContext(DeskCtx); const { data: me } = useMe();
  return ctx ?? { at: (p) => (/^(users|features)(\/|\?|$)/.test(p) ? `/org/${p}` : `/org/access/${p}`), may: (a) => canDo(me, "users", a), roles: rolesToGive(me), owner: !!me?.primary, meId: me?.id };
}
export const useCapabilities = () => { const d = useDesk(); return useApi<Capabilities>(d.at("features")); };
/** Teams and places exist inside the organisation only; the Console sees neither. */
export function useOrg() {
  const { client } = useDesk(); const teams = useApi<TeamRow[]>(client ? null : "/org/teams"); const cap = useApi<{ seats: Seats }>(client ? null : "/org/capacity");
  return { teams: client ? [] : teams.data ?? [], seats: client ? undefined : cap.data?.seats, again: () => { if (!client) { void teams.mutate(); void cap.mutate(); } } };
}

/* ---------- Words and pictures ---------- */
export const LEVEL_NAME: Record<Level, string> = { none: "No access", view: "View only", edit: "Work", full: "Full access" };
export const ACTION_ICON: Record<AccessAction, LucideIcon> = { view: Eye, create: FilePlus2, edit: Pencil, delete: Trash2, approve: Stamp, export: FileDown, import: FileUp, manage: Workflow, configure: Settings2 };
export const ROLE_COLOR: Record<string, string> = { PRIMARY: "#f59e0b", SUPER_ADMIN: "#8b5cf6", ADMIN: "#0ea5e9", MEMBER: "#10b981" };
export const levelRole: Record<Role, RoleLevel> = { SUPER_ADMIN: "super", ADMIN: "admin", MEMBER: "member" };
export const STATUS_WORD: Record<Status, string> = { ACTIVE: "Active", SUSPENDED: "Suspended", INACTIVE: "Deactivated", ARCHIVED: "Archived" };
const STATUS_COLOR: Record<Status, string> = { ACTIVE: "var(--ok)", SUSPENDED: "var(--bad)", INACTIVE: "var(--muted)", ARCHIVED: "var(--muted)" };
export const mix = (c: string, p: number) => `color-mix(in oklab, ${c} ${p}%, transparent)`;
export const words = (a: string) => a.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** The dot shows whether an active person is here right now; for others it shows the state of the account. */
export function Avatar({ id, name, role, primary, status = "ACTIVE", pending, size = 44 }: { id: string; name: string; role: Role | null; primary?: boolean; status?: Status; pending?: boolean; size?: number }) {
  const c = ROLE_COLOR[primary ? "PRIMARY" : role ?? "MEMBER"]; const off = status !== "ACTIVE";
  const f = useFaces().byId.get(id); const live = !off && !pending ? f?.status : undefined;
  return (
    <span className="relative inline-grid shrink-0 place-items-center font-extrabold text-white" style={{ width: size, height: size, borderRadius: size * 0.34, fontSize: size * 0.34, background: `linear-gradient(140deg, ${c}, color-mix(in oklab, ${c} 55%, #1e1b4b))`, filter: off ? "grayscale(1)" : undefined, opacity: off ? 0.65 : 1 }} aria-hidden data-no-translate>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {f?.photo ? <img src={pictureUrl(f.photo)} alt="" loading="lazy" className="size-full object-cover" style={{ borderRadius: size * 0.34 }} /> : name.split(/\s+/).map((x) => x[0]).slice(0, 2).join("").toUpperCase()}
      {live ? <span className="absolute -bottom-1 -end-1 grid rounded-full bg-(--surface-solid) p-[2px]"><StatusDot status={live} size={Math.max(9, Math.round(size * 0.25))} /></span> : <span className={cx("absolute -bottom-0.5 -end-0.5 rounded-full border-2 border-(--surface-solid)", !off && !pending && "access-live")} style={{ width: size * 0.3, height: size * 0.3, background: pending && !off ? "var(--warn)" : STATUS_COLOR[status] }} />}
      {primary && <Crown className="absolute -top-2 -end-1.5 size-4 rotate-12 fill-amber-300 text-amber-500" />}
    </span>
  );
}
export function RolePill({ role, primary }: { role: Role | null; primary?: boolean }) {
  const c = ROLE_COLOR[primary ? "PRIMARY" : role ?? "MEMBER"];
  return <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[0.72rem] font-bold" style={{ background: mix(c, 16), color: `color-mix(in oklab, ${c} 62%, var(--text))` }}>{primary ? <Crown className="size-3" /> : <ShieldCheck className="size-3" />}{primary ? "Primary Super Admin" : ROLE_LABEL[role ?? "MEMBER"]}</span>;
}
export function StatusPill({ p }: { p: Pick<PersonRow, "status" | "suspended" | "locked" | "activatedAt"> }) {
  const s = stateOfRow(p);
  if (s !== "ACTIVE") return <Badge tone={s === "SUSPENDED" ? "bad" : "neutral"}>{STATUS_WORD[s]}</Badge>;
  return p.locked ? <Badge tone="bad">Locked out</Badge> : !p.activatedAt ? <Badge tone="warn">Invited</Badge> : <Badge tone="ok">Active</Badge>;
}

/** Level in words, with the single actions when it is not a plain level. */
export function AccessPill({ feature, s, className }: { feature: string; s?: State; className?: string }) {
  if (s?.locked) return <span className={cx("inline-flex items-center gap-1 text-xs font-bold text-(--warn)", className)}><Lock className="size-3" />Locked</span>;
  const l = s?.level ?? "none"; const plain = !s || l === "none" || actionsAt(feature, l).length === s.actions.length; const c = l === "none" ? "var(--muted)" : l === "view" ? "var(--accent-3)" : l === "edit" ? "var(--accent)" : "var(--ok)";
  return <span title={s?.actions.map((a) => actionInfo(feature, a).name).join(", ")} className={cx("inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-[0.7rem] font-bold", className)} style={{ background: mix(c, 14), color: `color-mix(in oklab, ${c} 65%, var(--text))` }}>{plain ? LEVEL_NAME[l] : <><span>Limited</span><span className="tabular-nums">{s!.actions.length}</span></>}{s?.until && <CalendarClock className="size-3" />}</span>;
}

/** A ring that fills up with the share of features somebody has. */
export function Ring({ on, of, size = 44, color = "var(--accent)" }: { on: number; of: number; size?: number; color?: string }) {
  const r = size / 2 - 3; const len = 2 * Math.PI * r;
  return (
    <span className="relative inline-grid shrink-0 place-items-center" style={{ width: size, height: size }} role="img" aria-label={`${on} / ${of}`}>
      <svg width={size} height={size} className="-rotate-90"><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={4} /><motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={4} strokeLinecap="round" strokeDasharray={len} initial={{ strokeDashoffset: len }} animate={{ strokeDashoffset: len * (1 - (of ? on / of : 0)), opacity: on ? 1 : 0 }} transition={{ type: "spring", stiffness: 70, damping: 18 }} /></svg>
      <span className="absolute text-[0.68rem] font-extrabold tabular-nums">{on}</span>
    </span>
  );
}
/** One small block per module: filled, half filled or empty. */
export function ModuleDots({ s }: { s: Summary }) {
  return <span className="flex flex-wrap gap-1">{s.modules.map((m) => <span key={m.key} title={`${m.name}: ${m.on} / ${m.of}`} className="h-2 w-5 overflow-hidden rounded-full bg-(--surface-2) ring-1 ring-(--border)"><motion.span className="block h-full rounded-full bg-[linear-gradient(90deg,var(--accent),var(--accent-2))]" initial={{ width: 0 }} animate={{ width: `${(m.on / m.of) * 100}%` }} transition={{ duration: 0.5 }} /></span>)}</span>;
}

/** What changes, feature by feature: green comes, red goes. */
export function ChangeList({ changes, max = 60 }: { changes: Change[]; max?: number }) {
  return (
    <ul className="space-y-1">{changes.slice(0, max).map((c, i) => (
      <motion.li key={c.feature} initial={{ opacity: 0, x: c.gain ? -14 : 14 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(i, 12) * 0.025 }} className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg px-2.5 py-1.5 text-sm" style={{ background: mix(c.gain ? "var(--ok)" : "var(--bad)", 8), borderInlineStart: `3px solid ${c.gain ? "var(--ok)" : "var(--bad)"}` }}>
        <span className="min-w-36 flex-1 font-semibold">{c.name}</span><AccessPill feature={c.feature} s={c.from} /><ArrowRight className="size-3.5 muted rtl:rotate-180" /><AccessPill feature={c.feature} s={c.to} />{c.to.until && <span className="text-xs muted">{fmtDateTime(c.to.until)}</span>}
      </motion.li>))}
      {changes.length > max && <li className="text-xs muted">+{changes.length - max}</li>}
    </ul>
  );
}
