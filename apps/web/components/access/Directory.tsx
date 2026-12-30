"use client";
import { AppMark } from "@/components/brand/AppBrand";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDown, ArrowUp, CalendarClock, ChevronLeft, ChevronRight, CornerLeftUp, Download, KeyRound, LayoutGrid, LogOut, PauseCircle, PlayCircle, MessagesSquare, Rows3, Search, ShieldMinus, SlidersHorizontal, ShieldCheck, Ticket, Trash2, UserPlus, UserRound, Users, Wand2, XCircle } from "lucide-react";
import Link from "next/link";
import { PhoneInput } from "@/components/features/PhoneInput";
import { MailOutcome, type InvitationState } from "@/components/features/Invitation";
import { MasterOne } from "@/components/features/MasterPick";
import { ArchivedList, mayRemove, RemoveDialog } from "@/components/features/records";
import { ChatWith } from "@/components/features/sampconnect/ChatWith";
import { ConnectAccess } from "@/components/features/sampconnect/ConnectAccess";
import { SeatsLine } from "@/components/features/SeatsLine";
import { Button, Empty, Field, FormSection, Input, Modal, PageHeader, Select, Skeleton, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { cx, timeAgo } from "@/lib/format";
import { useConnect } from "@/lib/connect";
import { useApi, useMe } from "@/lib/hooks";
import { teamTree, type Seats, type TeamRow } from "@/lib/people";
import { AccessEditor } from "./Editor";
import { Avatar, ModuleDots, ROLE_COLOR, RolePill, StatusPill, levelRole, mix, stateOfRow, useDesk, useOrg, type Grants, type PersonRow, type RoleLevel } from "./kit";
import { PersonPanel } from "./Person";
import { Review, type Job } from "./Review";
import { RoleFields, roleBody, type RoleForm } from "./Roles";
import { TemplatePick, useTemplates } from "./Templates";

export type Outcome = { email: string; kind: "invitation" | "password"; mail: InvitationState };
type View = "all" | "super_admins" | "admins" | "members" | "active" | "invited" | "inactive" | "archived" | "closed";
type Page = { total: number; page: number; pageSize: number; counts: Record<Exclude<View, "closed">, number>; items: PersonRow[] };
const HEAD: Partial<Record<View, [string, string]>> = {
  all: ["All users", "Everyone you look after, with role, modules and status."],
  super_admins: ["Super Admins", "They run the organisation within the modules the primary Super Admin leaves them."],
  admins: ["Admins", "They look after teams and people within the access given to them."],
  members: ["Members", "They work with the modules assigned to them."],
  closed: ["Suspended & deactivated", "Accounts that cannot sign in. Their records stay, and access can be restored."],
};
const INSIDE: Partial<Record<View, [View, string][]>> = { all: [["all", "All"], ["super_admins", "Super Admins"], ["admins", "Admins"], ["members", "Members"], ["active", "Active"], ["invited", "Invited"], ["archived", "Archived"]], closed: [["closed", "All"], ["inactive", "Suspended or deactivated"], ["archived", "Archived"]] };
const SORTS: [string, string][] = [["name", "Name"], ["role", "Role"], ["status", "Status"], ["team", "Team"], ["lastLogin", "Last sign-in"], ["created", "Added"]];
const PAGE = 24;

/** People as profile cards or as a table, for one group or for all. Several can be changed in one step. */
export function Directory({ group = "all", embedded }: { group?: View; embedded?: boolean }) {
  const desk = useDesk(); const params = useSearchParams(); const asked = params.get("view") as View | null; const { teams, seats, again } = useOrg();
  const [view, setView] = useState<View>(group === "all" && asked && INSIDE.all!.some(([k]) => k === asked) ? asked : group);
  const [team, setTeam] = useState(params.get("team") ?? ""); const [text, setText] = useState(""); const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ by: string; dir: "asc" | "desc" }>({ by: "name", dir: "asc" }); const [page, setPage] = useState(1); const [cards, setCards] = useState(true);
  const [picked, setPicked] = useState<Map<string, PersonRow>>(new Map()); const [open, setOpen] = useState<string | null>(params.get("id")); const [adding, setAdding] = useState(params.get("new") === "1"); const [outcome, setOutcome] = useState<Outcome | null>(null); const [files, setFiles] = useState(false); const [connect, setConnect] = useState(false); const { data: me } = useMe(); const { status: chat } = useConnect();
  useEffect(() => { const t = setTimeout(() => { setQ(text.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [text]);
  const query = new URLSearchParams({ view, sort: sort.by, dir: sort.dir, page: String(page), pageSize: String(PAGE), ...(q ? { q } : {}), ...(team ? { team } : {}) });
  const { data, mutate } = useApi<Page>(desk.at(`users?${query}`)); const reload = () => { void mutate(); again(); };
  const pages = Math.max(1, Math.ceil((data?.total ?? 0) / PAGE)); const canEdit = desk.may("edit") || desk.may("manage"); const count = (v: View) => (!data ? "" : v === "closed" ? data.counts.inactive + data.counts.archived : data.counts[v]);
  const selectable = (p: PersonRow) => canEdit && !p.primary && p.id !== desk.meId && desk.roles.includes(p.role); const onPage = (data?.items ?? []).filter(selectable);
  const pick = (p: PersonRow, on: boolean) => { const n = new Map(picked); if (on) n.set(p.id, p); else n.delete(p.id); setPicked(n); };
  const [title, subtitle] = HEAD[group] ?? HEAD.all!; const inside = INSIDE[group];
  const exportUrl = (format: string) => `/api${desk.at(`export?format=${format}${picked.size ? `&ids=${[...picked.keys()].join(",")}` : ""}`)}`;
  const actions = <>
    {!desk.client && me?.level === "super" && chat?.given && <Button variant="soft" icon={<AppMark app="sampconnect" size={20} />} onClick={() => setConnect(true)}>SampConnect access</Button>}
    {desk.may("export") && <div className="relative"><Button variant="soft" icon={<Download className="size-4" />} aria-expanded={files} onClick={() => setFiles(!files)}>Export</Button>{files && <div className="card absolute end-0 top-12 z-20 w-44 bg-(--surface-solid)! p-1.5 text-sm">{[["xlsx", "Excel"], ["csv", "CSV"], ["pdf", "PDF"]].map(([f, l]) => <a key={f} href={exportUrl(f)} onClick={() => setFiles(false)} className="block rounded-lg px-3 py-2 hover:bg-(--surface-2)">{l}</a>)}</div>}</div>}
    {desk.may("create") && group !== "closed" && <Button icon={<UserPlus className="size-4" />} onClick={() => setAdding(true)}>Add person</Button>}
  </>;
  return (
    <div>
      {embedded ? <div className="mb-4 flex flex-wrap justify-end gap-2">{actions}</div> : <PageHeader title={title} subtitle={subtitle} actions={actions} />}
      {group === "all" && !embedded && (seats ? <SeatsLine seats={seats} /> : !desk.client && <Skeleton className="h-28" />)}
      <div className="card my-4 flex flex-wrap items-center gap-2 p-3">
        <label className="flex min-w-52 flex-1 items-center gap-2 rounded-xl border bg-(--surface-solid) px-3 py-2"><Search className="size-4 muted" /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Name, e-mail, job title or employee ID" className="w-full bg-transparent text-sm outline-none" aria-label="Search people" /></label>
        {teams.length > 0 && <Select aria-label="Team" className="h-10! w-44 py-0! text-sm" value={team} onChange={(e) => { setTeam(e.target.value); setPage(1); }}><option value="">All teams</option><option value="none">Without a team</option>{teamTree(teams.filter((t) => !t.archived)).map(({ team: t, depth }) => <option key={t.id} value={t.id}>{`${"\u00a0\u00a0".repeat(depth)}${t.name}`}</option>)}</Select>}
        <Select aria-label="Sort by" className="h-10! w-36 py-0! text-sm" value={sort.by} onChange={(e) => setSort({ ...sort, by: e.target.value })}>{SORTS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
        <Button variant="soft" aria-label={sort.dir === "asc" ? "Ascending" : "Descending"} onClick={() => setSort({ ...sort, dir: sort.dir === "asc" ? "desc" : "asc" })}>{sort.dir === "asc" ? <ArrowUp className="size-4" /> : <ArrowDown className="size-4" />}</Button>
        <div className="flex rounded-xl border p-1">{([[true, "Cards", LayoutGrid], [false, "Table", Rows3]] as const).map(([v, l, I]) => <button key={l} type="button" aria-label={l} title={l} aria-pressed={cards === v} onClick={() => setCards(v)} className={cx("rounded-lg p-1.5", cards === v ? "bg-(--surface-2) text-(--accent)" : "muted")}><I className="size-4" /></button>)}</div>
        {inside && <div className="scroll-none flex w-full gap-1.5 overflow-x-auto">{inside.map(([k, l]) => <button key={k} type="button" aria-pressed={view === k} onClick={() => { setView(k); setPage(1); }} className={cx("flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition", view === k ? "border-transparent bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink)" : "muted hover:text-(--text)")}><span>{l}</span><span className="tabular-nums opacity-80">{count(k)}</span></button>)}</div>}
      </div>
      {view === "archived" && !desk.client ? <ArchivedList kind="user" onChanged={reload} onOpen={(x) => setOpen(x.id)} /> : !data ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-48" />)}</div> : !data.items.length ? <div className="card"><Empty icon={<Users className="size-7" />} title={group === "closed" ? "Nobody is suspended or deactivated" : "Nobody here"} text={q || team ? "No one matches this search." : "People appear here once they belong to this group."} /></div> : cards ? (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{data.items.map((p, i) => <PersonCard key={p.id} p={p} i={i} on={picked.has(p.id)} pick={selectable(p) ? (v) => pick(p, v) : undefined} open={() => setOpen(p.id)} />)}</div>
      ) : (
        <div className="card overflow-x-auto"><table className="tbl text-sm">
          <thead><tr>{canEdit && <th className="w-8"><input type="checkbox" aria-label="Select everyone on this page" className="size-4 accent-(--accent)" disabled={!onPage.length} checked={onPage.length > 0 && onPage.every((x) => picked.has(x.id))} onChange={(e) => { const n = new Map(picked); for (const p of onPage) if (e.target.checked) n.set(p.id, p); else n.delete(p.id); setPicked(n); }} /></th>}{["Person", "Role", "Modules", "Access comes from", "Status", "Last sign-in"].map((h) => <th key={h}>{h}</th>)}</tr></thead>
          <tbody>{data.items.map((p) => (
            <tr key={p.id} className="cursor-pointer" onClick={() => setOpen(p.id)}>
              {canEdit && <td onClick={(e) => e.stopPropagation()}><input type="checkbox" aria-label={`Select ${p.name}`} className="size-4 accent-(--accent)" disabled={!selectable(p)} checked={picked.has(p.id)} onChange={(e) => pick(p, e.target.checked)} /></td>}
              <td><span className="flex items-center gap-3"><Avatar id={p.id} name={p.name} role={p.role} primary={p.primary} status={stateOfRow(p)} pending={!p.activatedAt} size={34} /><span><button className="text-start font-semibold hover:text-(--accent)" onClick={(e) => { e.stopPropagation(); setOpen(p.id); }} data-no-translate>{p.name}</button><span className="block text-xs muted" data-no-translate>{p.email}</span></span>{!desk.client && <span className="ms-auto" onClick={(e) => e.stopPropagation()}><ChatWith person={p} compact /></span>}</span></td>
              <td><RolePill role={p.role} primary={p.primary} /></td><td><ModuleDots s={p.summary} /></td>
              <td>{p.primary ? <span className="muted">SampBidX Console</span> : p.summary.manager ? <span data-no-translate>{p.summary.manager.name}</span> : <span className="muted">Organisation</span>}</td>
              <td><StatusPill p={p} /></td><td className="whitespace-nowrap text-xs">{p.lastLoginAt ? timeAgo(p.lastLoginAt) : "Never"}</td>
            </tr>))}</tbody>
        </table></div>
      )}
      {data && view !== "archived" && data.total > PAGE && <div className="mt-4 flex items-center justify-end gap-3 text-sm"><span className="muted tabular-nums">{(page - 1) * PAGE + 1}–{Math.min(page * PAGE, data.total)} / {data.total}</span><Button size="sm" variant="soft" aria-label="Previous page" disabled={page === 1} onClick={() => setPage(page - 1)}><ChevronLeft className="size-4" /></Button><Button size="sm" variant="soft" aria-label="Next page" disabled={page >= pages} onClick={() => setPage(page + 1)}><ChevronRight className="size-4" /></Button></div>}
      <BulkBar people={[...picked.values()]} clear={() => setPicked(new Map())} done={() => { setPicked(new Map()); reload(); }} />
      {connect && <ConnectAccess teams={teams} onClose={() => setConnect(false)} />}
      {adding && <AddPerson role={group === "super_admins" ? "SUPER_ADMIN" : group === "admins" ? "ADMIN" : "MEMBER"} teams={teams} seats={seats} onClose={() => setAdding(false)} onCreated={(o) => { setAdding(false); setOutcome(o); reload(); }} />}
      {open && <PersonPanel id={open} onClose={() => setOpen(null)} onChanged={reload} onMail={setOutcome} onOpen={setOpen} />}
      <Modal open={!!outcome} onClose={() => setOutcome(null)} title={outcome?.kind === "password" ? "Password reset" : "Person added"} footer={<Button onClick={() => setOutcome(null)}>Done</Button>}>{outcome && <MailOutcome i={outcome.mail} email={outcome.email} kind={outcome.kind} />}</Modal>
    </div>
  );
}

function PersonCard({ p, i, on, pick, open }: { p: PersonRow; i: number; on: boolean; pick?: (v: boolean) => void; open: () => void }) {
  const desk = useDesk();
  const c = ROLE_COLOR[p.primary ? "PRIMARY" : p.role]; const s = p.summary; const share = s.features.of ? Math.round((s.features.on / s.features.of) * 100) : 0;
  return (
    <motion.article initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(i, 10) * 0.03 }} whileHover={{ y: -3 }} onClick={open} className={cx("card relative cursor-pointer overflow-hidden p-4", on && "ring-2 ring-(--accent)")}>
      <span className="absolute inset-x-0 top-0 h-1" style={{ background: `linear-gradient(90deg, ${c}, ${mix(c, 15)})` }} />
      <div className="flex items-start gap-3">
        <Avatar id={p.id} name={p.name} role={p.role} primary={p.primary} status={stateOfRow(p)} pending={!p.activatedAt} />
        <div className="min-w-0 flex-1"><button type="button" className="block max-w-full truncate text-start font-bold hover:text-(--accent)" onClick={(e) => { e.stopPropagation(); open(); }} data-no-translate>{p.name}</button><div className="truncate text-xs muted" data-no-translate>{p.title || p.email}</div></div>
        {!desk.client && <span onClick={(e) => e.stopPropagation()}><ChatWith person={p} compact /></span>}
        {pick && <input type="checkbox" aria-label={`Select ${p.name}`} className="size-4 accent-(--accent)" checked={on} onClick={(e) => e.stopPropagation()} onChange={(e) => pick(e.target.checked)} />}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-1.5"><RolePill role={p.role} primary={p.primary} /><StatusPill p={p} />{s.template && <span className="rounded-full px-2 py-0.5 text-[0.7rem] font-bold" style={{ background: mix(s.template.tone, 14), color: `color-mix(in oklab, ${s.template.tone} 65%, var(--text))` }}>{s.template.name}</span>}</div>
      <div className="mt-3 flex items-center justify-between text-xs"><span className="muted">Access</span><b className="tabular-nums">{share}%</b></div>
      <div className="mt-1"><ModuleDots s={s} /></div>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2.5 text-[0.72rem] muted">
        <span className="inline-flex min-w-0 items-center gap-1"><CornerLeftUp className="size-3 shrink-0" /><span className="truncate">{p.primary ? "SampBidX Console" : s.manager ? <span data-no-translate>{s.manager.name}</span> : "Organisation"}</span></span>
        {s.less > 0 && <span className="inline-flex items-center gap-1 font-semibold text-(--warn)"><ShieldMinus className="size-3" /><span className="tabular-nums">{s.less}</span> <span>limited</span></span>}
        {s.temporary.length > 0 && <span className="inline-flex items-center gap-1 font-semibold text-(--accent)"><CalendarClock className="size-3" /><span className="tabular-nums">{s.temporary.length}</span> <span>temporary</span></span>}
        <span className="ms-auto">{p.lastLoginAt ? timeAgo(p.lastLoginAt) : "Never signed in"}</span>
      </div>
    </motion.article>
  );
}

/** What can be done with the people ticked. Every action first shows exactly who and what changes. */
export function BulkBar({ people, clear, done }: { people: PersonRow[]; clear: () => void; done: () => void }) {
  const desk = useDesk(); const [job, setJob] = useState<Job | null>(null); const [panel, setPanel] = useState<"access" | "template" | null>(null); const ids = people.map((p) => p.id); const n = people.length;
  const { data: me } = useMe(); const [drop, setDrop] = useState(false); const closed = people.filter((p) => p.status !== "ACTIVE").length;
  const b = (label: string, icon: React.ReactNode, onClick: () => void) => <button key={label} type="button" onClick={onClick} className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-xl px-3 py-2 text-xs font-bold hover:bg-(--surface-2)">{icon}{label}</button>;
  return <>
    <AnimatePresence>{n > 0 && (
      <motion.div initial={{ y: 80, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 80, opacity: 0 }} transition={{ type: "spring", stiffness: 320, damping: 30 }} className="dock-aware card fixed inset-x-3 bottom-20 z-40 mx-auto flex w-fit max-w-[calc(100vw-1.5rem)] items-center gap-1 overflow-x-auto bg-(--surface-solid)! p-1.5 md:bottom-6" role="toolbar" aria-label="People chosen">
        <span className="whitespace-nowrap rounded-xl bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] px-3 py-2 text-xs font-bold text-(--accent-ink)"><span className="tabular-nums">{n}</span> <span>selected</span></span>
        {desk.may("manage") && <>{b("Change access", <SlidersHorizontal className="size-4" />, () => setPanel("access"))}{b("Use a template", <Wand2 className="size-4" />, () => setPanel("template"))}</>}
        {desk.may("edit") && b("Sign out", <LogOut className="size-4" />, () => setJob({ ids, op: { kind: "signout" }, title: "Sign these people out everywhere?", text: "Their sessions on every device end at once. They can sign in again.", confirm: "Sign out", done: "Signed out everywhere" }))}
        {desk.may("delete") && closed < n && b("Suspend", <PauseCircle className="size-4" />, () => setJob({ ids, op: { kind: "status", status: "SUSPENDED" }, title: "Suspend these accounts?", text: "They are signed out at once and cannot sign in until you restore them. Their records stay.", confirm: "Suspend", danger: true, done: "Suspended and signed out" }))}
        {desk.may("delete") && closed > 0 && b("Restore", <PlayCircle className="size-4" />, () => setJob({ ids, op: { kind: "status", status: "ACTIVE" }, title: "Restore these accounts?", text: "They can sign in again with the access they had. Each one uses a place of your plan.", confirm: "Restore", done: "Restored" }))}
        {!desk.client && mayRemove(me, "user") && n <= 200 && b("Archive or delete", <Trash2 className="size-4" />, () => setDrop(true))}
        {b("Clear", <XCircle className="size-4" />, clear)}
      </motion.div>)}
    </AnimatePresence>
    {panel === "access" && <BulkAccess people={people} onClose={() => setPanel(null)} onReview={(access) => setJob({ ids, op: { kind: "access", access }, title: "Change access", confirm: "Apply to everyone listed" })} />}
    {panel === "template" && <TemplatePick role={people[0] ? levelRole[people[0].role] : "member"} onClose={() => setPanel(null)} onPick={(template, until, name) => setJob({ ids, op: { kind: "template", template, until }, title: name, text: "The template replaces the individual access of these people.", confirm: "Apply template" })} />}
    {job && <Review job={job} onClose={() => setJob(null)} onDone={() => { setJob(null); setPanel(null); done(); }} />}
    {drop && <RemoveDialog kind="user" ids={ids} onClose={() => setDrop(false)} onDone={() => { setDrop(false); done(); }} />}
  </>;
}
function BulkAccess({ people, onClose, onReview }: { people: PersonRow[]; onClose: () => void; onReview: (g: Record<string, Grants[string]>) => void }) {
  const [value, setValue] = useState<Grants>({}); const n = Object.keys(value).length;
  // The narrowest role decides what can be offered to everybody.
  const role: RoleLevel = people.some((p) => p.role === "MEMBER") ? "member" : people.some((p) => p.role === "ADMIN") ? "admin" : "super";
  return (
    <Modal open wide onClose={onClose} title={`Change access for ${people.length} people`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button icon={<KeyRound className="size-4" />} disabled={!n} onClick={() => onReview(value)}>Review changes</Button></>}>
      <p className="mb-3 text-sm muted">Set only what should change. Everything you do not touch stays as it is for each person.</p>
      <AccessEditor value={value} onChange={setValue} role={role} bulk temporary lockable />
    </Modal>
  );
}

function AddPerson({ role, teams, seats, onClose, onCreated }: { role: RoleForm["role"]; teams: TeamRow[]; seats?: Seats; onClose: () => void; onCreated: (o: Outcome) => void }) {
  const desk = useDesk(); const { data: templates } = useTemplates(); const [p, setP] = useState({ name: "", email: "", title: "", department: "", employeeCode: "", phone: "" }); const [template, setTemplate] = useState("");
  const [f, setF] = useState<RoleForm>({ role: desk.roles.includes(role) ? role : desk.roles[desk.roles.length - 1] ?? "MEMBER", workspaceId: "", manageScope: teams.some((t) => !t.archived) ? "TEAMS" : "ORG", managedTeamIds: [], mayManageAdmins: false, mayManageSuperAdmins: false });
  const [errors, setErrors] = useState<Record<string, string>>({}); const [busy, setBusy] = useState(false); const toast = useToast(); const full = seats?.available === 0;
  const set = (k: keyof typeof p) => (e: { target: { value: string } }) => setP({ ...p, [k]: e.target.value }); const fitting = useMemo(() => (templates ?? []).filter((t) => t.role === levelRole[f.role]), [templates, f.role]);
  const create = async () => {
    setBusy(true); setErrors({});
    try { const r = await post<{ username: string; invitation: InvitationState }>(desk.at("users"), { ...p, ...roleBody(f), ...(template && fitting.some((t) => t.id === template) ? { template } : {}) }); onCreated({ email: r.username, kind: "invitation", mail: r.invitation }); }
    catch (e) { setErrors(Object.fromEntries(((e as { fields?: { path: string; message: string }[] }).fields ?? []).map((x) => [x.path, x.message]))); toast({ tone: "bad", text: errorText(e) }); setBusy(false); }
  };
  return (
    <Modal open wide onClose={onClose} title="Add person" footer={<>{!desk.client && <Link href="/app/invitations" className="me-auto"><Button variant="ghost" icon={<Ticket className="size-4" />}>Use a sign-up code</Button></Link>}<Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={full || p.name.trim().length < 2 || !p.email} onClick={create}>Add and send invitation</Button></>}>
      <div className="space-y-5">
        {full && <p className="rounded-xl border border-(--bad) p-3 text-sm">All {seats!.capacity} places of your plan are in use. Deactivate or archive someone, or ask for a larger plan.</p>}
        <FormSection title="Who joins?" icon={UserRound} tone="people">
          <Field required label="Full name" error={errors.name}><Input value={p.name} onChange={set("name")} /></Field>
          <Field required label="Email (used to sign in)" error={errors.email}><Input type="email" value={p.email} onChange={set("email")} /></Field>
          <Field label="Department"><MasterOne list="departments" label="Department" value={p.department} onChange={(department) => setP({ ...p, department, ...(department !== p.department && { title: "" }) })} /></Field>
          <Field label="Job title"><MasterOne list="designations" label="Job title" department={p.department} value={p.title} onChange={(title) => setP({ ...p, title })} /></Field>
          <Field label="Employee ID"><Input value={p.employeeCode} onChange={set("employeeCode")} /></Field>
          <Field label="Phone"><PhoneInput value={p.phone} onChange={(phone) => setP({ ...p, phone })} /></Field>
        </FormSection>
        <FormSection title="Role and teams" text="What this person may see and do." icon={ShieldCheck} tone="text" cols={1}><RoleFields f={f} set={setF} teams={teams} /></FormSection>
        {fitting.length > 0 && <Field label="Start with a template" hint="You can change single modules afterwards."><Select value={fitting.some((t) => t.id === template) ? template : ""} onChange={(e) => setTemplate(e.target.value)}><option value="">The usual access of the role</option>{fitting.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select></Field>}
        <p className="text-xs muted">The person gets an e-mail with a personal link, chooses their own password and can then sign in. You do not have to share a password.</p>
      </div>
    </Modal>
  );
}
