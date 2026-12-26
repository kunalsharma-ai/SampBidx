"use client";
import { MasterOne } from "@/components/features/MasterPick";
import { PhoneInput } from "./PhoneInput";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, Crown, KeyRound, MessagesSquare, Search, Ticket, UserPlus, Users, UserRound, ShieldCheck } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, StatusBadge, errorText, useToast, FormSection } from "@/components/ui";
import { post } from "@/lib/api";
import { cx, timeAgo } from "@/lib/format";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { ROLE_LABEL, ROLE_TONE, rolesToGive, teamTree, type Role, type Seats, type TeamRow } from "@/lib/people";
import { Invitations } from "./Access";
import { AccessMatrix, useCapabilities, type Grants } from "./AccessMatrix";
import { InvitationBadge, MailOutcome, type InvitationState } from "./Invitation";
import { PersonDialog } from "./Person";
import { SeatsLine } from "./SeatsLine";
import { ArchivedList, BulkRemove } from "./records";
import { ChatWith } from "./sampconnect/ChatWith";
import { ConnectAccess } from "./sampconnect/ConnectAccess";
import { useConnect } from "@/lib/connect";

export interface PersonRow {
  id: string; number: number; name: string; email: string; username: string | null; title: string | null; department: string | null; employeeCode: string | null; phone: string | null;
  role: Role; primary: boolean; team: { id: string; name: string; kind: string; archived: boolean } | null; status: "ACTIVE" | "INACTIVE" | "ARCHIVED"; archivedAt: string | null;
  manageScope: "TEAMS" | "ORG"; managedTeamIds: string[]; mayManageAdmins: boolean; mayManageSuperAdmins: boolean; ownAccess: number;
  activatedAt: string | null; invitation: InvitationState | null; mfaEnabled: boolean; locked: boolean; lastLoginAt: string | null; createdAt: string;
}
export type Outcome = { email: string; kind: "invitation" | "password"; mail: InvitationState };
type View = "all" | "super_admins" | "admins" | "members" | "invited" | "invitations" | "active" | "inactive" | "archived";
type Page = { total: number; page: number; pageSize: number; counts: Record<Exclude<View, "invitations">, number>; items: PersonRow[] };
const VIEWS: [View, string][] = [["all", "All users"], ["super_admins", "Super Admins"], ["admins", "Admins"], ["members", "Members"], ["invited", "Pending invitations"], ["active", "Active"], ["inactive", "Inactive"], ["archived", "Archived"], ["invitations", "Sign-up codes"]];
const COLS: [string, string][] = [["name", "Person"], ["role", "Role"], ["team", "Team"], ["status", "Status"], ["lastLogin", "Last sign-in"], ["created", "Added"]];
const PAGE = 25;

/** The one user directory of an organisation: every person once, whatever their role or team. */
export function PeopleDirectory() {
  const { data: me } = useMe();
  const isSuper = me?.level === "super";
  const params = useSearchParams();
  const [view, setView] = useState<View>((params.get("view") as View) ?? "all");
  const [team, setTeam] = useState(params.get("team") ?? "");
  const [text, setText] = useState("");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ by: string; dir: "asc" | "desc" }>({ by: "name", dir: "asc" });
  const [page, setPage] = useState(1);
  const [picked, setPicked] = useState<string[]>([]);
  const [open, setOpen] = useState<string | null>(params.get("id"));
  const [adding, setAdding] = useState(params.get("new") === "1");
  const [bulk, setBulk] = useState(false);
  const [connect, setConnect] = useState(false);
  const { status: chat } = useConnect();
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  useEffect(() => { const t = setTimeout(() => { setQ(text.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [text]);
  useEffect(() => setPicked([]), [view, team, q, page]);
  const query = new URLSearchParams({ view: view === "invitations" ? "all" : view, sort: sort.by, dir: sort.dir, page: String(page), pageSize: String(PAGE), ...(q ? { q } : {}), ...(team ? { team } : {}) });
  const { data, mutate } = useApi<Page>(`/org/users?${query}`);
  const { data: cap, mutate: again } = useApi<{ seats: Seats }>("/org/capacity");
  const { data: teams } = useApi<TeamRow[]>("/org/teams");
  const { data: invites } = useApi<{ state: string }[]>("/org/invitations");
  const canEdit = canUse(me, "users", "edit");
  const reload = () => { mutate(); again(); };
  const go = (v: View) => { setView(v); setPage(1); };
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE));
  const count = (v: View) => (v === "invitations" ? invites?.filter((i) => i.state === "open").length : data?.counts[v]);
  const selectable = (p: PersonRow) => canEdit && !p.primary && p.id !== me?.id;
  // Super Admins have every right, so there is no access to change
  const changeable = picked.filter((id) => data?.items.find((p) => p.id === id)?.role !== "SUPER_ADMIN");
  const onPage = (data?.items ?? []).filter(selectable).map((p) => p.id);
  return (
    <div>
      <PageHeader title="People" subtitle={isSuper || me?.manageScope === "ORG" ? "Everyone in your organisation, in one directory." : "The people of the teams you look after."} actions={<>{isSuper && chat?.teamChatOpen === false && <Button variant="soft" icon={<MessagesSquare className="size-4" />} onClick={() => setConnect(true)}>SampConnect access</Button>}{canEdit && <Button icon={<UserPlus className="size-4" />} onClick={() => setAdding(true)}>Add person</Button>}</>} />
      {cap ? <SeatsLine seats={cap.seats} /> : <Skeleton className="h-32" />}
      <div role="tablist" aria-label="People" className="scroll-thin mt-5 mb-4 flex gap-1 overflow-x-auto border-b">
        {VIEWS.map(([k, l]) => <button key={k} role="tab" aria-selected={view === k} onClick={() => go(k)} className={cx("-mb-px flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-semibold", view === k ? "border-(--accent) text-(--accent)" : "border-transparent muted hover:text-(--text)")}><span>{l}</span><span className="tabular-nums text-xs font-normal">{count(k) ?? ""}</span></button>)}
      </div>
      {view === "invitations" ? <Invitations embedded /> : view === "archived" ? <ArchivedList kind="user" onChanged={reload} onOpen={(r) => setOpen(r.id)} /> : (
        <div className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3">
            <Search className="size-4 muted" /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Name, e-mail, job title or employee ID" className="min-w-48 flex-1 bg-transparent text-sm outline-none" aria-label="Search people" />
            <Select aria-label="Team" className="h-9! w-48 py-0! text-sm" value={team} onChange={(e) => { setTeam(e.target.value); setPage(1); }}><option value="">All teams</option><option value="none">Without a team</option>{teamTree((teams ?? []).filter((t) => !t.archived)).map(({ team: t, depth }) => <option key={t.id} value={t.id}>{`${"\u00a0\u00a0".repeat(depth)}${t.name}`}</option>)}</Select>
          </div>
          {picked.length > 0 && <div className="flex flex-wrap items-center gap-3 border-b bg-(--surface-2) px-4 py-2 text-sm"><b>{picked.length} selected</b><Button size="sm" icon={<KeyRound className="size-3.5" />} disabled={!changeable.length} onClick={() => setBulk(true)}>Change access</Button><BulkRemove kind="user" ids={picked} onDone={() => { setPicked([]); reload(); }} /><Button size="sm" variant="ghost" onClick={() => setPicked([])}>Clear</Button></div>}
          {!data ? <div className="space-y-2 p-4">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12" />)}</div> : !data.items.length ? <Empty icon={<Users className="size-7" />} title="Nobody here" text={q || team ? "No one matches this search." : "People appear here once they belong to this group."} /> : (
            <div className="overflow-x-auto">
              <table className="tbl text-sm">
                <thead><tr>
                  {canEdit && <th className="w-8"><input type="checkbox" aria-label="Select everyone on this page" className="size-4 accent-(--accent)" disabled={!onPage.length} checked={onPage.length > 0 && onPage.every((x) => picked.includes(x))} onChange={(e) => setPicked(e.target.checked ? onPage : [])} /></th>}
                  {COLS.map(([k, l]) => <th key={k} aria-sort={sort.by === k ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}><button className="inline-flex items-center gap-1 font-[inherit] uppercase tracking-[inherit]" onClick={() => { setSort({ by: k, dir: sort.by === k && sort.dir === "asc" ? "desc" : "asc" }); setPage(1); }}>{l}{sort.by === k && (sort.dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}</button></th>)}
                </tr></thead>
                <tbody>{data.items.map((p) => (
                  <tr key={p.id} className="cursor-pointer" onClick={() => setOpen(p.id)}>
                    {canEdit && <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${p.name}`} className="size-4 accent-(--accent)" disabled={!selectable(p)} checked={picked.includes(p.id)} onChange={(e) => setPicked(e.target.checked ? [...picked, p.id] : picked.filter((x) => x !== p.id))} /></td>}
                    <td><div className="flex items-center justify-between gap-2"><div className="min-w-0"><button className="text-start font-semibold hover:text-(--accent)" onClick={(e) => { e.stopPropagation(); setOpen(p.id); }} data-no-translate>{p.name}</button><div className="text-xs muted" data-no-translate>{p.email}{p.title ? ` · ${p.title}` : ""}</div></div><ChatWith person={p} compact /></div></td>
                    <td><RoleBadge p={p} />{p.ownAccess > 0 && <div className="mt-1 text-xs muted">Individual access</div>}</td>
                    <td>{p.role === "SUPER_ADMIN" ? <span className="muted">Whole organisation</span> : p.team && !p.team.archived ? <span data-no-translate>{p.team.name}</span> : <span className="muted">No team</span>}</td>
                    <td><PersonStatus p={p} /></td>
                    <td className="whitespace-nowrap text-xs">{p.lastLoginAt ? timeAgo(p.lastLoginAt) : "Never"}</td>
                    <td className="whitespace-nowrap text-xs">{timeAgo(p.createdAt)}</td>
                  </tr>
                ))}</tbody>
              </table>
            </div>
          )}
          {data && data.total > PAGE && <div className="flex items-center justify-end gap-3 border-t px-4 py-2.5 text-sm"><span className="muted tabular-nums">{(page - 1) * PAGE + 1}–{Math.min(page * PAGE, data.total)} / {data.total}</span><Button size="sm" variant="ghost" aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft className="size-4" /></Button><Button size="sm" variant="ghost" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)}><ChevronRight className="size-4" /></Button></div>}
        </div>
      )}
      {connect && <ConnectAccess teams={teams ?? []} onClose={() => setConnect(false)} />}
      {adding && <AddPerson teams={teams ?? []} seats={cap?.seats} onClose={() => setAdding(false)} onInvite={() => { setAdding(false); go("invitations"); }} onCreated={(o) => { setAdding(false); setOutcome(o); reload(); }} />}
      {open && <PersonDialog id={open} teams={teams ?? []} onClose={() => setOpen(null)} onChanged={reload} onMail={setOutcome} />}
      {bulk && <BulkAccess ids={changeable} onClose={() => setBulk(false)} onDone={() => { setBulk(false); setPicked([]); reload(); }} />}
      <Modal open={!!outcome} onClose={() => setOutcome(null)} title={outcome?.kind === "password" ? "Password reset" : "Person added"} footer={<Button onClick={() => setOutcome(null)}>Done</Button>}>{outcome && <MailOutcome i={outcome.mail} email={outcome.email} kind={outcome.kind} />}</Modal>
    </div>
  );
}

export function RoleBadge({ p }: { p: Pick<PersonRow, "role" | "primary"> }) {
  return <span className="inline-flex flex-wrap items-center gap-1"><Badge tone={ROLE_TONE[p.role]}>{ROLE_LABEL[p.role]}</Badge>{p.primary && <Badge tone="warn"><Crown className="size-3" />Primary</Badge>}</span>;
}
export function PersonStatus({ p }: { p: Pick<PersonRow, "status" | "locked" | "activatedAt" | "invitation"> }) {
  if (p.status !== "ACTIVE") return <StatusBadge status={p.status} />;
  return p.locked ? <Badge tone="bad">Locked out</Badge> : !p.activatedAt ? <InvitationBadge i={p.invitation} /> : <StatusBadge status="ACTIVE" />;
}

export interface RoleForm { role: Role; workspaceId: string; manageScope: "TEAMS" | "ORG"; managedTeamIds: string[]; mayManageAdmins: boolean; mayManageSuperAdmins: boolean }
export const roleBody = (f: RoleForm) => ({ role: f.role, workspaceId: f.role === "SUPER_ADMIN" ? null : f.workspaceId || null, ...(f.role === "ADMIN" ? { manageScope: f.manageScope, managedTeamIds: f.manageScope === "ORG" ? [] : f.managedTeamIds, mayManageAdmins: f.mayManageAdmins, mayManageSuperAdmins: f.mayManageSuperAdmins } : {}) });

/** Role, team and an Admin's reach. Used when a person is added and when a role changes. */
export function RoleFields({ f, set, teams, current }: { f: RoleForm; set: (f: RoleForm) => void; teams: TeamRow[]; current?: Role }) {
  const { data: me } = useMe();
  const live = teamTree(teams.filter((t) => !t.archived));
  const isSuper = me?.level === "super";
  const wide = isSuper || me?.manageScope === "ORG";
  const roles = [...new Set([...(current ? [current] : []), ...rolesToGive(me)])];
  const TEXT: Record<Role, string> = { SUPER_ADMIN: "Manages the whole organisation with everything your plan includes.", ADMIN: "Manages the people and teams you choose, within the access you give.", MEMBER: "Works on assigned activities. Manages nobody." };
  return (
    <div className="space-y-4">
      <fieldset><legend className="mb-1.5 text-[0.8rem] font-semibold">Role</legend>
        <div className="grid gap-2 sm:grid-cols-3">{roles.map((r) => <label key={r} className={cx("cursor-pointer rounded-xl border p-3 text-sm", f.role === r && "border-(--accent) ring-2 ring-(--ring)")}><span className="flex items-center gap-2 font-semibold"><input type="radio" name="role" className="accent-(--accent)" checked={f.role === r} onChange={() => set({ ...f, role: r })} />{ROLE_LABEL[r]}</span><span className="mt-1 block text-xs muted">{TEXT[r]}</span></label>)}</div>
      </fieldset>
      {f.role !== "SUPER_ADMIN" && (live.length > 0 || !wide) && <Field label="Team" hint={wide ? "Optional" : "One of the teams you look after"}><Select value={f.workspaceId} onChange={(e) => set({ ...f, workspaceId: e.target.value })}><option value="">{wide ? "No team" : "Choose a team"}</option>{live.map(({ team: t, depth }) => <option key={t.id} value={t.id}>{`${"\u00a0\u00a0".repeat(depth)}${t.name}`}</option>)}</Select></Field>}
      {f.role === "ADMIN" && (
        <div className="space-y-3 rounded-xl bg-(--surface-2) p-4">
          <Field label="Looks after"><Select value={f.manageScope} onChange={(e) => set({ ...f, manageScope: e.target.value as RoleForm["manageScope"] })}><option value="TEAMS">Their own team and the teams chosen below</option>{wide && <option value="ORG">The whole organisation</option>}</Select></Field>
          {f.manageScope === "TEAMS" && live.length > 0 && <div><div className="mb-1 text-[0.8rem] font-semibold">More teams</div><div className="scroll-thin max-h-40 space-y-1 overflow-y-auto">{live.map(({ team: t, depth }) => <label key={t.id} className="flex items-center gap-2 text-sm" style={{ paddingInlineStart: depth * 18 }}><input type="checkbox" className="size-4 accent-(--accent)" checked={f.managedTeamIds.includes(t.id)} onChange={(e) => set({ ...f, managedTeamIds: e.target.checked ? [...f.managedTeamIds, t.id] : f.managedTeamIds.filter((x) => x !== t.id) })} /><span data-no-translate>{t.name}</span></label>)}</div><p className="mt-1 text-xs muted">Teams below a chosen team are included.</p></div>}
          <div className="space-y-2 border-t pt-3 text-sm">
            <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-(--accent)" disabled={!isSuper} checked={f.mayManageAdmins} onChange={(e) => set({ ...f, mayManageAdmins: e.target.checked })} />May add and manage other Admins</label>
            <label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-(--accent)" disabled={!isSuper} checked={f.mayManageSuperAdmins} onChange={(e) => set({ ...f, mayManageSuperAdmins: e.target.checked })} />May add and manage Super Admins</label>
            {!isSuper && <p className="text-xs muted">Only a Super Admin can change these two.</p>}
          </div>
        </div>
      )}
    </div>
  );
}

function AddPerson({ teams, seats, onClose, onInvite, onCreated }: { teams: TeamRow[]; seats?: Seats; onClose: () => void; onInvite: () => void; onCreated: (o: Outcome) => void }) {
  const { data: me } = useMe();
  const [p, setP] = useState({ name: "", email: "", title: "", department: "", employeeCode: "", phone: "" });
  const [f, setF] = useState<RoleForm>({ role: "MEMBER", workspaceId: "", manageScope: teams.some((t) => !t.archived) || (me?.level !== "super" && me?.manageScope !== "ORG") ? "TEAMS" : "ORG", managedTeamIds: [], mayManageAdmins: false, mayManageSuperAdmins: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const set = (k: keyof typeof p) => (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value });
  const full = seats?.available === 0;
  const create = async () => {
    setBusy(true); setErrors({});
    try { const r = await post<{ username: string; invitation: InvitationState }>("/org/users", { ...p, ...roleBody(f) }); onCreated({ email: r.username, kind: "invitation", mail: r.invitation }); }
    catch (e) { setErrors(Object.fromEntries(((e as { fields?: { path: string; message: string }[] }).fields ?? []).map((x) => [x.path, x.message]))); toast({ tone: "bad", text: errorText(e) }); setBusy(false); }
  };
  return (
    <Modal open wide onClose={onClose} title="Add person" footer={<><Button variant="ghost" className="me-auto" icon={<Ticket className="size-4" />} onClick={onInvite}>Use a sign-up code</Button><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={full || p.name.trim().length < 2 || !p.email} onClick={create}>Add and send invitation</Button></>}>
      <div className="space-y-5">
        {full && <p className="rounded-xl border border-(--bad) p-3 text-sm">All {seats!.capacity} places of your plan are in use. Deactivate or archive someone, or ask for a larger plan.</p>}
        <FormSection title="Who joins?" icon={UserRound} tone="people">
          <Field required label="Full name" error={errors.name}><Input value={p.name} onChange={set("name")} /></Field>
          <Field required label="Email (used to sign in)" error={errors.email}><Input type="email" value={p.email} onChange={set("email")} /></Field>
          <Field label="Department"><MasterOne list="departments" label="Department" value={p.department} onChange={(department) => setP({ ...p, department })} /></Field>
          <Field label="Job title"><MasterOne list="designations" label="Job title" department={p.department} value={p.title} onChange={(title) => setP({ ...p, title })} /></Field>
          <Field label="Employee ID"><Input value={p.employeeCode} onChange={set("employeeCode")} /></Field>
          <Field label="Phone"><PhoneInput value={p.phone} onChange={(phone) => setP({ ...p, phone })} /></Field>
        </FormSection>
        <FormSection title="Role and teams" text="What this person may see and do." icon={ShieldCheck} tone="text" cols={1}><RoleFields f={f} set={setF} teams={teams} /></FormSection>
        <p className="text-xs muted">The person gets an e-mail with a personal link, chooses their own password and can then sign in. You do not have to share a password.</p>
      </div>
    </Modal>
  );
}

/** The same individual access for several people. Features left as they are do not change. */
function BulkAccess({ ids, onClose, onDone }: { ids: string[]; onClose: () => void; onDone: () => void }) {
  const { data: caps } = useCapabilities();
  const [value, setValue] = useState<Grants>({});
  const [reset, setReset] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const n = Object.keys(value).length;
  const save = async () => {
    setBusy(true);
    try { const r = await post<{ updated: number }>("/org/users/access", { userIds: ids, access: value, reset }); toast({ tone: "ok", text: `Access changed for ${r.updated} people` }); onDone(); }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); }
  };
  return (
    <Modal open wide onClose={onClose} title={`Change access for ${ids.length} people`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!n && !reset} onClick={save}>Apply</Button></>}>
      <label className="mb-4 flex items-start gap-2 text-sm"><input type="checkbox" className="mt-0.5 size-4 accent-(--accent)" checked={reset} onChange={(e) => setReset(e.target.checked)} /><span><b>Remove earlier individual access first</b><span className="block text-xs muted">Everything you do not set below then follows each person’s role again.</span></span></label>
      {caps ? <div className="overflow-hidden rounded-xl border"><AccessMatrix caps={caps} columns={[{ id: "all", role: "admin", title: "New setting", value, onChange: setValue, base: {}, baseLabel: "No change" }]} /></div> : <Skeleton className="h-80" />}
    </Modal>
  );
}
