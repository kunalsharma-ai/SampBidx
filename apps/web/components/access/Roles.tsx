"use client";
import { Field, Select } from "@/components/ui";
import { cx } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { ROLE_LABEL, teamTree, type Role, type TeamRow } from "@/lib/people";
import { ROLE_COLOR, mix, useDesk } from "./kit";

export interface RoleForm { role: Role; workspaceId: string; manageScope: "TEAMS" | "ORG"; managedTeamIds: string[]; mayManageAdmins: boolean; mayManageSuperAdmins: boolean }
export const roleBody = (f: RoleForm) => ({ role: f.role, workspaceId: f.role === "SUPER_ADMIN" ? null : f.workspaceId || null, ...(f.role === "ADMIN" ? { manageScope: f.manageScope, managedTeamIds: f.manageScope === "ORG" ? [] : f.managedTeamIds, mayManageAdmins: f.mayManageAdmins } : f.role === "SUPER_ADMIN" ? { mayManageSuperAdmins: f.mayManageSuperAdmins } : {}) });
const TEXT: Record<Role, string> = { SUPER_ADMIN: "Manages Admins and Members. Starts with every module; the primary Super Admin can take modules away.", ADMIN: "Manages the people and teams you choose, within the access you give.", MEMBER: "Works on assigned activities. Manages nobody." };

/** Role, team and what an administrator may look after. Used when a person is added and when a role changes. */
export function RoleFields({ f, set, teams, current }: { f: RoleForm; set: (f: RoleForm) => void; teams: TeamRow[]; current?: Role }) {
  const desk = useDesk(); const { data: me } = useMe();
  const live = teamTree(teams.filter((t) => !t.archived)); const isSuper = !!desk.client || me?.level === "super"; const wide = isSuper || me?.manageScope === "ORG";
  const roles = [...new Set([...(current ? [current] : []), ...desk.roles])];
  return (
    <div className="space-y-4">
      <fieldset><legend className="mb-1.5 text-[0.8rem] font-semibold">Role</legend>
        <div className="grid gap-2 sm:grid-cols-3">{roles.map((r) => <label key={r} className="cursor-pointer rounded-2xl border p-3 text-sm transition" style={f.role === r ? { borderColor: ROLE_COLOR[r], background: mix(ROLE_COLOR[r], 9), boxShadow: `0 0 0 2px ${mix(ROLE_COLOR[r], 35)}` } : undefined}><span className="flex items-center gap-2 font-bold"><input type="radio" name="role" style={{ accentColor: ROLE_COLOR[r] }} checked={f.role === r} onChange={() => set({ ...f, role: r })} />{ROLE_LABEL[r]}</span><span className="mt-1 block text-xs muted">{TEXT[r]}</span></label>)}</div>
      </fieldset>
      {f.role === "SUPER_ADMIN" && <Check disabled={!desk.owner} on={f.mayManageSuperAdmins} set={(v) => set({ ...f, mayManageSuperAdmins: v })} label="May add and manage other Super Admins" hint={desk.owner ? "Without this they manage Admins and Members only." : "Only the primary Super Admin can change this."} />}
      {f.role !== "SUPER_ADMIN" && !desk.client && (live.length > 0 || !wide) && <Field label="Team" hint={wide ? "Optional" : "One of the teams you look after"}><Select value={f.workspaceId} onChange={(e) => set({ ...f, workspaceId: e.target.value })}><option value="">{wide ? "No team" : "Choose a team"}</option>{live.map(({ team: t, depth }) => <option key={t.id} value={t.id}>{`${"\u00a0\u00a0".repeat(depth)}${t.name}`}</option>)}</Select></Field>}
      {f.role === "ADMIN" && (
        <div className="space-y-3 rounded-2xl bg-(--surface-2) p-4">
          <Field label="Looks after"><Select value={f.manageScope} onChange={(e) => set({ ...f, manageScope: e.target.value as RoleForm["manageScope"] })}><option value="TEAMS">Their own team and the teams chosen below</option>{wide && <option value="ORG">The whole organisation</option>}</Select></Field>
          {f.manageScope === "TEAMS" && live.length > 0 && <div><div className="mb-1 text-[0.8rem] font-semibold">More teams</div><div className="scroll-thin max-h-40 space-y-1 overflow-y-auto">{live.map(({ team: t, depth }) => <label key={t.id} className="flex items-center gap-2 text-sm" style={{ paddingInlineStart: depth * 18 }}><input type="checkbox" className="size-4 accent-(--accent)" checked={f.managedTeamIds.includes(t.id)} onChange={(e) => set({ ...f, managedTeamIds: e.target.checked ? [...f.managedTeamIds, t.id] : f.managedTeamIds.filter((x) => x !== t.id) })} /><span data-no-translate>{t.name}</span></label>)}</div><p className="mt-1 text-xs muted">Teams below a chosen team are included.</p></div>}
          <div className="border-t pt-3"><Check disabled={!isSuper} on={f.mayManageAdmins} set={(v) => set({ ...f, mayManageAdmins: v })} label="May add and manage other Admins" hint={isSuper ? "An Admin can never manage Super Admins." : "Only a Super Admin can change this."} /></div>
        </div>
      )}
    </div>
  );
}
const Check = ({ on, set, label, hint, disabled }: { on: boolean; set: (v: boolean) => void; label: string; hint: string; disabled?: boolean }) => <label className={cx("flex items-start gap-2 text-sm", disabled && "opacity-70")}><input type="checkbox" className="mt-0.5 size-4 accent-(--accent)" disabled={disabled} checked={on} onChange={(e) => set(e.target.checked)} /><span><b>{label}</b><span className="block text-xs muted">{hint}</span></span></label>;
