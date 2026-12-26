"use client";
import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Archive, ArchiveRestore, ChevronRight, Crown, KeyRound, LogOut, PauseCircle, PlayCircle, Power, Save, Undo2, Unlock, Wand2, X } from "lucide-react";
import { PhoneInput } from "@/components/features/PhoneInput";
import { RecordActions } from "@/components/features/records";
import { ChatWith } from "@/components/features/sampconnect/ChatWith";
import { InvitationPanel, type InvitationState } from "@/components/features/Invitation";
import { Badge, Button, Field, Input, Modal, Select, Skeleton, Tabs, Textarea, errorText, useToast } from "@/components/ui";
import { patch, post, put } from "@/lib/api";
import { cx, fmtDateTime, timeAgo } from "@/lib/format";
import { useApi, useMe } from "@/lib/hooks";
import { ROLE_LABEL, teamTree, type Role } from "@/lib/people";
import { AccessEditor, changedKeys } from "./Editor";
import { HistoryList } from "./History";
import { Below, Review, type Job } from "./Review";
import { RoleFields, roleBody, type RoleForm } from "./Roles";
import { TemplatePick } from "./Templates";
import type { Outcome } from "./Directory";
import { Avatar, ChangeList, Ring, RolePill, StatusPill, levelRole, mix, stateOfRow, useDesk, useOrg, words, type Change, type Grants, type PersonRow, type State } from "./kit";

type Link = { id: string; name: string; role: Role | null };
interface Detail extends PersonRow {
  createdBy: string | null; archivedBy: string | null; statusChangedBy: string | null; access: Grants; roleAccess: Grants; above: Record<string, State> | null; last: Record<string, { id: string; by: string; at: string; reason: string | null }>;
  chain: Link[]; below: Link[]; managers: Link[]; sessions: number; rights: { edit: boolean; manage: boolean; access: boolean; status: boolean; security: boolean; role: boolean };
}
type Tab = "access" | "role" | "profile" | "history" | "activity";

/** Everything about one person beside the list: who stands above them, what they have, who gave it, and what can be done. */
export function PersonPanel({ id, onClose, onChanged, onMail, onOpen }: { id: string; onClose: () => void; onChanged: () => void; onMail: (o: Outcome) => void; onOpen: (id: string) => void }) {
  const desk = useDesk(); const { data: me, mutate: mMe } = useMe(); const { data: p, mutate, error } = useApi<Detail>(desk.at(`users/${id}`), { keepPreviousData: false }); const [tab, setTab] = useState<Tab>("access"); const [job, setJob] = useState<Job | null>(null); const [ask, setAsk] = useState<"password" | "transfer" | "owner" | null>(null); const [busy, setBusy] = useState(""); const toast = useToast();
  const reload = () => { void mutate(); onChanged(); };
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && !job && !ask && onClose(); window.addEventListener("keydown", k); document.body.style.overflow = "hidden"; return () => { window.removeEventListener("keydown", k); document.body.style.overflow = ""; }; }, [job, ask, onClose]);
  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => { setBusy(key); try { await fn(); reload(); toast({ tone: "ok", text: ok }); return true; } catch (e) { toast({ tone: "bad", text: errorText(e) }); return false; } finally { setBusy(""); } };
  const status = (s: "ACTIVE" | "SUSPENDED" | "INACTIVE" | "ARCHIVED", title: string, text: string, confirm: string, danger = false) => setJob({ ids: [id], op: { kind: "status", status: s }, title, text, confirm, danger });
  const now = p && stateOfRow(p); const canOwn = !!p && !desk.client && !!me?.primary && p.role === "SUPER_ADMIN" && p.status === "ACTIVE" && !!p.activatedAt && p.id !== me.id;
  const mayOwn = !!p && !!desk.client && p.role === "SUPER_ADMIN" && !p.primary && p.status === "ACTIVE" && !!p.activatedAt;
  return (
    <AnimatePresence>
      <motion.div key="p" className="fixed inset-0 z-40" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
        <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" onClick={onClose} />
        <motion.aside role="dialog" aria-modal="true" aria-label={p?.name ?? "Person"} initial={{ x: 60, opacity: 0 }} animate={{ x: 0, opacity: 1 }} transition={{ type: "spring", stiffness: 320, damping: 32 }} className="absolute inset-y-0 end-0 flex w-full max-w-4xl flex-col overflow-hidden bg-(--surface-solid) shadow-2xl">
          <div className="flex shrink-0 items-center gap-3 border-b px-5 py-1.5"><span className="min-w-0 flex-1 truncate text-sm font-bold" data-no-translate>{p?.name}</span><button onClick={onClose} aria-label="Close" className="-me-2 rounded-full p-2 hover:bg-(--surface-2)"><X className="size-5" /></button></div>
          {error && !p ? <p className="p-10 text-sm">{errorText(error)}</p> : !p ? <div className="space-y-4 p-6"><Skeleton className="h-28" /><Skeleton className="h-96" /></div> : (
            <div className="scroll-thin flex-1 overflow-y-auto">
              <header className="border-b p-5" style={{ background: `linear-gradient(120deg, ${mix("var(--accent)", 10)}, transparent 60%)` }}>
                <div className="flex flex-wrap items-center gap-4"><Avatar id={p.id} name={p.name} role={p.role} primary={p.primary} status={now} pending={!p.activatedAt} size={60} /><div className="min-w-0 flex-1"><h2 className="truncate text-xl font-extrabold" data-no-translate>{p.name}</h2><div className="truncate text-sm muted" data-no-translate>{p.email}{p.title ? ` · ${p.title}` : ""}</div><div className="mt-1.5 flex flex-wrap gap-1.5"><RolePill role={p.role} primary={p.primary} /><StatusPill p={p} />{p.mfaEnabled && <Badge tone="ok">Two-step on</Badge>}{p.summary.template && <Badge tone="accent">{p.summary.template.name}</Badge>}</div></div><Ring on={p.summary.features.on} of={p.summary.features.of} size={58} /></div>
                <Chain p={p} open={onOpen} />
                <div className="mt-4 flex flex-wrap gap-2">
                  {p.rights.status && now === "ACTIVE" && <><Act icon={<PauseCircle />} onClick={() => status("SUSPENDED", "Suspend this account?", "The person is signed out at once and cannot sign in until you restore the account. Their records stay.", "Suspend", true)}>Suspend</Act><Act icon={<Power />} onClick={() => status("INACTIVE", "Deactivate this account?", "For someone who does not need SampBidx for now. They are signed out, the place becomes free, and everything stays.", "Deactivate", true)}>Deactivate</Act></>}
                  {p.rights.status && now !== "ACTIVE" && (now !== "ARCHIVED" || desk.client) && <Act icon={now === "ARCHIVED" ? <ArchiveRestore /> : <PlayCircle />} primary onClick={() => status("ACTIVE", "Restore this account?", "The person can sign in again with the access they had. The account uses a place of your plan.", "Restore")}>Restore</Act>}
                  {p.rights.security && p.sessions > 0 && <Act icon={<LogOut />} onClick={() => setJob({ ids: [id], op: { kind: "signout" }, title: "Sign out everywhere?", text: "Every open session of this person ends at once. They can sign in again.", confirm: "Sign out", done: "Signed out everywhere" })}><span>Sign out everywhere</span> <span className="tabular-nums muted">{p.sessions}</span></Act>}
                  {p.rights.security && p.activatedAt && p.status === "ACTIVE" && <Act icon={<KeyRound />} onClick={() => setAsk("password")}>Reset password</Act>}
                  {p.rights.security && p.locked && <Act icon={<Unlock />} busy={busy === "unlock"} onClick={() => run("unlock", () => post(desk.at(`users/${id}/unlock`)), "Unlocked")}>Unlock</Act>}
                  {canOwn && <Act icon={<Crown />} onClick={() => setAsk("transfer")}>Make primary Super Admin</Act>}{mayOwn && <Act icon={<Crown />} onClick={() => setAsk("owner")}>Make primary Super Admin</Act>}
                  {p.rights.status && !p.primary && !desk.client && <RecordActions size="sm" kind="user" id={id} archived={now === "ARCHIVED"} onDone={reload} onGone={now === "ARCHIVED" ? () => { onChanged(); onClose(); } : undefined} />}
                  {!desk.client && <ChatWith person={p} onOpen={onClose} />}
                  {p.rights.status && now !== "ARCHIVED" && !p.primary && desk.client && <Act icon={<Archive />} danger onClick={() => status("ARCHIVED", "Archive this account?", "The account closes and the person can no longer sign in. Bids, history and records stay. People below them move one step up and keep their access. You can restore the account later.", "Archive", true)}>Archive</Act>}
                  {!p.rights.manage && <p className="text-xs muted">{p.id === desk.meId ? "This is your own account. Another administrator can change your role, access and status." : p.primary ? "The primary Super Admin owns this organisation. Only they can hand over ownership, and only then can the account be changed." : "You can look at this account but not change its role, access or status."}</p>}
                </div>
                {now !== "ACTIVE" && p.statusChangedAt && <p className="mt-3 text-sm"><span className="muted">Since</span> <b>{fmtDateTime(p.statusChangedAt)}</b>{p.statusChangedBy && <> · <span data-no-translate>{p.statusChangedBy}</span></>}{p.statusReason && <> · <span className="muted" data-no-translate>{p.statusReason}</span></>}</p>}
              </header>
              <div className="p-5 pb-28">
                {!p.activatedAt && p.status === "ACTIVE" && p.rights.manage && <div className="mb-5"><InvitationPanel i={p.invitation} email={p.email} resendUrl={desk.at(`users/${id}/invitation/resend`)} revokeUrl={desk.client ? undefined : `/org/users/${id}/invitation/revoke`} onChanged={reload} /></div>}
                <div className="scroll-none mb-5 overflow-x-auto"><Tabs<Tab> value={tab} onChange={setTab} tabs={[{ key: "access", label: "Modules & permissions" }, { key: "role", label: "Role & place" }, { key: "profile", label: "Profile" }, { key: "history", label: "Permission history" }, { key: "activity", label: "Activity" }]} /></div>
                {tab === "access" && <AccessTab key={p.id} p={p} review={setJob} />}
                {tab === "role" && <RoleTab key={`${p.id}${p.role}${p.team?.id}${p.mayManageSuperAdmins}`} p={p} review={setJob} onChanged={reload} />}
                {tab === "profile" && <Profile key={p.id} p={p} busy={busy === "profile"} save={(b) => run("profile", () => patch(desk.at(`users/${id}`), b), "Profile saved")} />}
                {tab === "history" && <HistoryList userId={id} onChanged={reload} />}
                {tab === "activity" && <Activity id={id} />}
              </div>
            </div>)}
        </motion.aside>
      </motion.div>
      {job && <Review key="r" job={job} onClose={() => setJob(null)} onDone={() => { setJob(null); reload(); }} />}
      {p && <Modal key="w" open={ask === "password"} onClose={() => setAsk(null)} title="Reset this password?" footer={<><Button variant="ghost" onClick={() => setAsk(null)}>Cancel</Button><Button loading={busy === "pw"} onClick={() => run("pw", async () => { const r = await post<{ username: string; link: InvitationState }>(desk.at(`users/${id}/reset-password`)); onClose(); onMail({ email: r.username, kind: "password", mail: r.link }); }, "Password reset")}>Reset and send link</Button></>}><p className="text-sm muted">The present password stops working at once and the person is signed out everywhere. They get an e-mail with a link, valid for 24 hours, to choose a new password.</p></Modal>}
      {p && (ask === "transfer" || ask === "owner") && <Ownership key="o" p={p} onClose={() => setAsk(null)} onDone={() => { setAsk(null); void mMe(); reload(); }} />}
    </AnimatePresence>
  );
}
const Act = ({ icon, children, onClick, danger, primary, busy }: { icon: ReactNode; children: ReactNode; onClick: () => void; danger?: boolean; primary?: boolean; busy?: boolean }) => <Button size="sm" variant={primary ? "primary" : "outline"} loading={busy} onClick={onClick} icon={<span className="[&>svg]:size-3.5">{icon}</span>} className={cx(danger && "text-(--bad)! hover:border-(--bad)!")}>{children}</Button>;

/** The line from the Console down to this person: nobody has more than the one before. */
function Chain({ p, open }: { p: Detail; open: (id: string) => void }) {
  const step = (x: Link, me = false, i = 0) => <motion.span key={x.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.05 * i }} className="inline-flex shrink-0 items-center gap-1.5">{i > 0 && <ChevronRight className="size-3.5 muted rtl:rotate-180" />}<button type="button" disabled={me} onClick={() => open(x.id)} className={cx("rounded-full border px-2.5 py-1 text-xs font-bold", me ? "border-(--accent) text-(--accent)" : "bg-(--surface-solid) hover:border-(--accent)")}><span data-no-translate>{x.name}</span></button></motion.span>;
  return (
    <div className="scroll-none mt-4 flex items-center gap-1.5 overflow-x-auto" aria-label="Access comes from">
      <span className="shrink-0 rounded-full bg-(--navy) px-2.5 py-1 text-xs font-bold text-white">SampBidX Console</span>
      {p.chain.map((x, i) => step(x, false, i + 1))}{step(p, true, p.chain.length + 1)}
      {p.below.length > 0 && <span className="inline-flex shrink-0 items-center gap-1.5 text-xs muted"><ChevronRight className="size-3.5 rtl:rotate-180" /><span className="tabular-nums">{p.below.length}</span> <span>below</span></span>}
    </div>
  );
}

function AccessTab({ p, review }: { p: Detail; review: (j: Job) => void }) {
  const [value, setValue] = useState<Grants>(p.access); const [pick, setPick] = useState(false); useEffect(() => setValue(p.access), [p.access]);
  const keys = changedKeys(p.access, value); const boss = p.chain[p.chain.length - 1];
  if (p.primary) return <p className="mb-4 rounded-2xl border p-4 text-sm">The primary Super Admin has everything the SampBidX Console allows this organisation. Those limits are set in the Console.</p>;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2 text-sm"><p className="min-w-48 flex-1 muted">{p.role === "SUPER_ADMIN" ? "Super Admins start with every module. Take away or limit what this person should not have." : "Everything follows the role unless you set it here."}</p>{p.rights.access && <><Button size="sm" variant="outline" icon={<Wand2 className="size-3.5" />} onClick={() => setPick(true)}>Use a template</Button><Button size="sm" variant="ghost" icon={<Undo2 className="size-3.5" />} disabled={!Object.keys(value).length} onClick={() => setValue({})}>Follow the role again</Button></>}</div>
      <AccessEditor value={value} onChange={p.rights.access ? setValue : undefined} base={p.roleAccess} baseWord={p.role === "SUPER_ADMIN" ? "Give everything again" : "Follow the role"} role={levelRole[p.role]} above={p.above} aboveName={boss?.name} last={p.last} temporary lockable />
      <AnimatePresence>{keys.length > 0 && <motion.div initial={{ y: 40, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 40, opacity: 0 }} className="card sticky bottom-2 mt-4 flex flex-wrap items-center gap-2 bg-(--surface-solid)! p-3"><span className="flex-1 text-sm font-bold"><span className="tabular-nums">{keys.length}</span> <span>features changed, not saved yet</span></span><Button size="sm" variant="ghost" onClick={() => setValue(p.access)}>Discard</Button><Button size="sm" icon={<Save className="size-3.5" />} onClick={() => review({ ids: [p.id], op: { kind: "access", access: Object.fromEntries(keys.map((k) => [k, value[k] ?? null])) }, title: "Check before saving", confirm: "Save access" })}>Review and save</Button></motion.div>}</AnimatePresence>
      {pick && <TemplatePick role={levelRole[p.role]} onClose={() => setPick(false)} onPick={(template, until, name) => { setPick(false); review({ ids: [p.id], op: { kind: "template", template, until }, title: name, text: "The template replaces the individual access of this person.", confirm: "Apply template" }); }} />}
    </div>
  );
}

function RoleTab({ p, review, onChanged }: { p: Detail; review: (j: Job) => void; onChanged: () => void }) {
  const { teams } = useOrg(); const start: RoleForm = { role: p.role, workspaceId: p.team && !p.team.archived ? p.team.id : "", manageScope: p.role === "ADMIN" ? p.manageScope : "TEAMS", managedTeamIds: p.managedTeamIds, mayManageAdmins: p.mayManageAdmins, mayManageSuperAdmins: p.mayManageSuperAdmins };
  const [f, setF] = useState(start); const names = teamTree(teams).filter(({ team }) => p.managedTeamIds.includes(team.id)).map(({ team }) => team.name);
  return (
    <div className="space-y-6">
      {p.rights.role ? <div className="space-y-4"><RoleFields f={f} set={setF} teams={teams} current={p.role} /><Button disabled={JSON.stringify(f) === JSON.stringify(start)} onClick={() => review({ ids: [p.id], op: { kind: "role", ...roleBody(f) }, title: f.role === p.role ? "Check before saving" : "Change the role?", confirm: "Save role and team" })}>Review and save</Button></div>
        : <dl className="space-y-3 text-sm"><div><dt className="text-xs muted">Team</dt><dd className="font-semibold">{p.role === "SUPER_ADMIN" ? "Whole organisation" : p.team ? <span data-no-translate>{p.team.name}</span> : "No team"}</dd></div>{p.role === "ADMIN" && <div><dt className="text-xs muted">Looks after</dt><dd className="font-semibold">{p.manageScope === "ORG" ? "The whole organisation" : <span data-no-translate>{[p.team?.name, ...names].filter(Boolean).join(", ") || "–"}</span>}</dd></div>}</dl>}
      {!p.primary && <Manager p={p} onChanged={onChanged} />}
      {p.below.length > 0 && <div><h3 className="mb-2 text-sm font-bold">Their access comes from this person</h3><div className="flex flex-wrap gap-2">{p.below.map((b) => <span key={b.id} className="inline-flex items-center gap-2 rounded-full border py-1 pe-3 ps-1 text-xs font-semibold"><Avatar id={b.id} name={b.name} role={b.role} size={24} /><span data-no-translate>{b.name}</span></span>)}</div></div>}
    </div>
  );
}
function Manager({ p, onChanged }: { p: Detail; onChanged: () => void }) {
  const desk = useDesk(); const toast = useToast(); const [to, setTo] = useState(p.summary.manager?.id ?? ""); const [plan, setPlan] = useState<{ changes: Change[]; below: { id: string; name: string; role: Role; changes: Change[] }[] } | null>(null); const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false);
  const look = async () => { setBusy(true); try { setPlan(await post(desk.at(`people/${p.id}/manager/plan`), { managerId: to || null })); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  const save = async () => { setBusy(true); try { await put(desk.at(`people/${p.id}/manager`), { managerId: to || null, reason: reason || undefined }); setPlan(null); onChanged(); toast({ tone: "ok", text: "Saved. It applies at once." }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  return (
    <div className="rounded-2xl border p-4"><h3 className="text-sm font-bold">Access comes from</h3><p className="mb-3 text-xs muted">The person never has more than the administrator chosen here. When that administrator loses a module, this person loses it too.</p>
      <div className="flex flex-wrap gap-2"><Select aria-label="Access comes from" className="max-w-72 flex-1" disabled={!p.rights.access} value={to} onChange={(e) => setTo(e.target.value)}><option value="">The organisation itself</option>{p.managers.map((m) => <option key={m.id} value={m.id}>{`${m.name} (${ROLE_LABEL[m.role ?? "MEMBER"]})`}</option>)}</Select>{p.rights.access && <Button variant="soft" loading={busy && !plan} disabled={to === (p.summary.manager?.id ?? "")} onClick={look}>Review and save</Button>}</div>
      <Modal open={!!plan} wide onClose={() => setPlan(null)} title="Check before saving" footer={<><Button variant="ghost" onClick={() => setPlan(null)}>Back</Button><Button loading={busy} onClick={save}>Save</Button></>}>{plan && <div className="space-y-4">{plan.changes.length ? <ChangeList changes={plan.changes} /> : <p className="text-sm muted">Nothing changes for this person today.</p>}{plan.below.length > 0 && <Below rows={plan.below} />}<Field label="Note for the history"><Textarea className="min-h-20" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div>}</Modal>
    </div>
  );
}

function Profile({ p, busy, save }: { p: Detail; busy: boolean; save: (b: object) => void }) {
  const start = { name: p.name, title: p.title ?? "", department: p.department ?? "", employeeCode: p.employeeCode ?? "", phone: p.phone ?? "" }; const [f, setF] = useState(start);
  const field = (k: keyof typeof f, label: string) => <Field label={label}><Input disabled={!p.rights.edit} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  const facts: [string, string][] = [["User number", String(p.number)], ["E-mail", p.email], ["Username", p.username ?? "–"], ["Two-step sign-in", p.mfaEnabled ? "On" : "Off"], ["Last sign-in", p.lastLoginAt ? fmtDateTime(p.lastLoginAt) : "Never"], ["Added", `${fmtDateTime(p.createdAt)}${p.createdBy ? ` · ${p.createdBy}` : ""}`]];
  return (
    <div className="grid gap-6 md:grid-cols-[1fr_260px]">
      <div><div className="grid gap-4 sm:grid-cols-2">{field("name", "Full name")}{field("title", "Job title")}{field("department", "Department")}{field("employeeCode", "Employee ID")}<Field label="Phone" hint={p.phonePrivate ? "Entered by the person. Only they can change it." : undefined}><PhoneInput disabled={!p.rights.edit || p.phonePrivate} value={f.phone} onChange={(phone) => setF({ ...f, phone })} /></Field></div>
        {p.rights.edit && <Button className="mt-4" loading={busy} disabled={JSON.stringify(f) === JSON.stringify(start)} onClick={() => save({ name: f.name, title: f.title || null, department: f.department || null, employeeCode: f.employeeCode || null, ...(p.phonePrivate ? {} : { phone: f.phone || null }) })}>Save profile</Button>}</div>
      <dl className="space-y-3 rounded-2xl bg-(--surface-2) p-4 text-sm">{facts.map(([k, v]) => <div key={k}><dt className="text-xs muted">{k}</dt><dd className="break-words font-semibold" data-no-translate>{v}</dd></div>)}</dl>
    </div>
  );
}

type Log = { events: { id: string; at: string; action: string; by: string | null; own: boolean }[]; logins: { at: string; success: boolean; reason: string | null; ip: string | null; userAgent: string | null }[] };
function Activity({ id }: { id: string }) {
  const desk = useDesk(); const { data } = useApi<Log>(desk.at(`users/${id}/activity`)); if (!data) return <Skeleton className="h-60" />;
  return (
    <div className="grid gap-6 md:grid-cols-2">
      <section><h3 className="mb-2 text-sm font-bold">Changes and work</h3>{!data.events.length ? <p className="text-sm muted">Nothing recorded yet.</p> : <ul className="divide-y text-sm">{data.events.map((e) => <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 py-2"><b>{words(e.action)}</b><span className="muted" data-no-translate>{e.by}</span><span className="ms-auto text-xs muted" title={fmtDateTime(e.at)}>{timeAgo(e.at)}</span></li>)}</ul>}</section>
      <section><h3 className="mb-2 text-sm font-bold">Sign-ins</h3>{!data.logins.length ? <p className="text-sm muted">Never signed in.</p> : <ul className="divide-y text-sm">{data.logins.map((l) => <li key={l.at} className="flex flex-wrap items-center gap-x-3 py-2"><Badge tone={l.success ? "ok" : "bad"}>{l.success ? "Signed in" : "Failed"}</Badge><span className="text-xs muted">{device(l.userAgent)}</span><span className="ms-auto text-xs muted">{l.ip} · {fmtDateTime(l.at)}</span></li>)}</ul>}</section>
    </div>
  );
}
/** Browser and system in two words. */
export function device(ua?: string | null) {
  if (!ua) return ""; const b = /Edg\//.test(ua) ? "Edge" : /OPR\//.test(ua) ? "Opera" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : ua.split(/[/ ]/)[0];
  const s = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : ""; return [b, s].filter(Boolean).join(" · ");
}

function Ownership({ p, onClose, onDone }: { p: Detail; onClose: () => void; onDone: () => void }) {
  const desk = useDesk(); const console_ = !!desk.client; const [text, setText] = useState(""); const [busy, setBusy] = useState(false); const toast = useToast();
  return (
    <Modal open onClose={onClose} title="Hand over ownership?" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={console_ ? text.trim().length < 3 : !text} onClick={async () => { setBusy(true); try { await (console_ ? post(desk.at("owner"), { userId: p.id, reason: text }) : post("/org/ownership/transfer", { userId: p.id, password: text })); toast({ tone: "ok", text: "Ownership handed over" }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } }}>Hand over</Button></>}>
      <p className="mb-4 text-sm"><b data-no-translate>{p.name}</b> <span className="muted">becomes the primary Super Admin with everything the organisation has. The former owner stays a Super Admin, and the new owner can then change that account.</span></p>
      {console_ ? <Field label="Reason (kept in the history)"><Textarea className="min-h-20" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} /></Field> : <Field label="Your password"><Input type="password" autoComplete="current-password" value={text} onChange={(e) => setText(e.target.value)} /></Field>}
    </Modal>
  );
}
