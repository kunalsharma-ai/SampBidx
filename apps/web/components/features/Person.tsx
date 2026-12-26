"use client";
import { PhoneInput } from "./PhoneInput";
import { useEffect, useState } from "react";
import { Archive, ArchiveRestore, Crown, KeyRound, LogOut, Power, Unlock } from "lucide-react";
import { Badge, Button, Field, Input, Modal, Select, Skeleton, Tabs, Textarea, errorText, useToast } from "@/components/ui";
import { patch, post, put } from "@/lib/api";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { useApi, useMe } from "@/lib/hooks";
import { ROLE_LEVEL, teamTree, type TeamRow } from "@/lib/people";
import { AccessMatrix, sameGrant, useCapabilities, type Grants } from "./AccessMatrix";
import { ChatWith } from "./sampconnect/ChatWith";
import { PersonStatus, RoleBadge, RoleFields, roleBody, type Outcome, type PersonRow, type RoleForm } from "./People";
import { InvitationPanel, type InvitationState } from "./Invitation";

type Detail = PersonRow & { createdBy: string | null; archivedBy: string | null; access: Grants; roleAccess: Grants; rights: { edit: boolean; manage: boolean }; sessions: number };
type Activity = { events: { id: string; at: string; action: string; by: string | null; own: boolean }[]; logins: { at: string; success: boolean; reason: string | null; ip: string | null }[] };
type Tab = "profile" | "role" | "access" | "activity";
const words = (a: string) => a.replace(/[._]/g, " ").replace(/^\w/, (c) => c.toUpperCase());

/** One person: profile, role, individual access and history, with only the actions the viewer may take. */
export function PersonDialog({ id, teams, onClose, onChanged, onMail }: { id: string; teams: TeamRow[]; onClose: () => void; onChanged: () => void; onMail: (o: Outcome) => void }) {
  const { data: me, mutate: mMe } = useMe();
  const { data: p, mutate, error } = useApi<Detail>(`/org/users/${id}`);
  const [tab, setTab] = useState<Tab>("profile");
  const [busy, setBusy] = useState<string | null>(null);
  const [ask, setAsk] = useState<"archive" | "transfer" | "password" | null>(null);
  const [reason, setReason] = useState("");
  const toast = useToast();
  const run = async (key: string, fn: () => Promise<unknown>, ok: string) => {
    setBusy(key);
    try { await fn(); await mutate(); onChanged(); toast({ tone: "ok", text: ok }); return true; }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); return false; }
    finally { setBusy(null); }
  };
  if (error && !p) return <Modal open onClose={onClose} title="Person"><p className="text-sm">{errorText(error)}</p></Modal>;
  if (!p) return <Modal open wide onClose={onClose} title="Person"><Skeleton className="h-96" /></Modal>;
  const manage = p.rights.manage;
  const canOwn = !!me?.primary && p.role === "SUPER_ADMIN" && p.status === "ACTIVE" && !!p.activatedAt && p.id !== me.id;
  return (
    <Modal open wide onClose={onClose} title={<span className="flex flex-wrap items-center gap-2"><span data-no-translate>{p.name}</span><RoleBadge p={p} /><PersonStatus p={p} /></span>}>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <ChatWith person={p} onOpen={onClose} />
        {manage && p.status !== "ARCHIVED" && <>
          <Button size="sm" variant="outline" icon={<Power className="size-3.5" />} loading={busy === "status"} onClick={() => run("status", () => post(`/org/users/${id}/status`, { active: p.status !== "ACTIVE" }), p.status === "ACTIVE" ? "Deactivated and signed out. The place is free again." : "Activated")}>{p.status === "ACTIVE" ? "Deactivate" : "Activate"}</Button>
          {p.activatedAt && p.status === "ACTIVE" && <Button size="sm" variant="outline" icon={<KeyRound className="size-3.5" />} onClick={() => setAsk("password")}>Reset password</Button>}
          {p.sessions > 0 && <Button size="sm" variant="outline" icon={<LogOut className="size-3.5" />} loading={busy === "out"} onClick={() => run("out", () => post(`/org/users/${id}/revoke-sessions`), "Signed out everywhere")}>Sign out everywhere</Button>}
          {p.locked && <Button size="sm" variant="outline" icon={<Unlock className="size-3.5" />} loading={busy === "unlock"} onClick={() => run("unlock", () => post(`/org/users/${id}/unlock`), "Unlocked")}>Unlock</Button>}
          <Button size="sm" variant="ghost" icon={<Archive className="size-3.5" />} onClick={() => setAsk("archive")}>Archive</Button>
        </>}
        {manage && p.status === "ARCHIVED" && <Button size="sm" icon={<ArchiveRestore className="size-3.5" />} loading={busy === "restore"} onClick={() => run("restore", () => post(`/org/users/${id}/archive`, { archived: false }), "Restored and active again")}>Restore</Button>}
        {canOwn && <Button size="sm" variant="ghost" icon={<Crown className="size-3.5" />} onClick={() => setAsk("transfer")}>Make primary Super Admin</Button>}
        {!manage && <p className="text-xs muted">{p.id === me?.id ? "This is your own account. Another administrator can change your role, access and status." : p.primary ? "The primary Super Admin owns this organisation. Only they can hand over ownership, and only then can the account be changed." : "You can look at this account but not change its role, access or status."}</p>}
      </div>
      {!p.activatedAt && p.status === "ACTIVE" && manage && <div className="mb-5"><InvitationPanel i={p.invitation} email={p.email} resendUrl={`/org/users/${id}/invitation/resend`} revokeUrl={`/org/users/${id}/invitation/revoke`} onChanged={() => { mutate(); onChanged(); }} /></div>}
      <div className="mb-5"><Tabs<Tab> value={tab} onChange={setTab} tabs={[{ key: "profile", label: "Profile" }, { key: "role", label: "Role and team" }, { key: "access", label: "Access" }, { key: "activity", label: "Activity" }]} /></div>
      {tab === "profile" && <Profile key={p.id} p={p} busy={busy === "profile"} save={(b) => run("profile", () => patch(`/org/users/${id}`, b), "Profile saved")} />}
      {tab === "role" && <RoleTab key={`${p.role}${p.team?.id}`} p={p} teams={teams} busy={busy === "role"} save={(f) => run("role", () => put(`/org/users/${id}/role`, roleBody(f)), "Saved. It applies at once.")} />}
      {tab === "access" && <AccessTab p={p} busy={busy === "access"} save={(access) => run("access", () => put(`/org/users/${id}/access`, { access }), "Access saved. It applies at once.")} />}
      {tab === "activity" && <ActivityTab id={id} />}
      <Modal open={ask === "archive"} onClose={() => setAsk(null)} title="Archive this account?" footer={<><Button variant="ghost" onClick={() => setAsk(null)}>Cancel</Button><Button variant="danger" loading={busy === "archive"} onClick={async () => { if (await run("archive", () => post(`/org/users/${id}/archive`, { archived: true, reason: reason || undefined }), "Archived. You can restore the account under Archived.")) { setAsk(null); setReason(""); } }}>Archive account</Button></>}>
        <p className="mb-4 text-sm muted">The person is signed out and can no longer sign in. Their bids and history stay. The place becomes free, and you can restore the account at any time.</p>
        <Field label="Reason (kept in the activity log)"><Textarea className="min-h-20" maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
      </Modal>
      <Modal open={ask === "password"} onClose={() => setAsk(null)} title="Reset this password?" footer={<><Button variant="ghost" onClick={() => setAsk(null)}>Cancel</Button><Button loading={busy === "pw"} onClick={() => run("pw", async () => { const r = await post<{ username: string; link: InvitationState }>(`/org/users/${id}/reset-password`); onClose(); onMail({ email: r.username, kind: "password", mail: r.link }); }, "Password reset")}>Reset and send link</Button></>}>
        <p className="text-sm muted">The present password stops working at once and the person is signed out everywhere. They get an e-mail with a link, valid for 24 hours, to choose a new password.</p>
      </Modal>
      {ask === "transfer" && <Transfer p={p} onClose={() => setAsk(null)} onDone={() => { setAsk(null); mutate(); mMe(); onChanged(); }} />}
    </Modal>
  );
}

function Profile({ p, busy, save }: { p: Detail; busy: boolean; save: (b: object) => void }) {
  const start = { name: p.name, title: p.title ?? "", department: p.department ?? "", employeeCode: p.employeeCode ?? "", phone: p.phone ?? "" };
  const [f, setF] = useState(start);
  const field = (k: keyof typeof f, label: string) => <Field label={label}><Input disabled={!p.rights.edit} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  const facts: [string, string][] = [["User number", String(p.number)], ["E-mail", p.email], ["Username", p.username ?? "–"], ["Two-step sign-in", p.mfaEnabled ? "On" : "Off"], ["Last sign-in", p.lastLoginAt ? fmtDateTime(p.lastLoginAt) : "Never"], ["Added", `${fmtDateTime(p.createdAt)}${p.createdBy ? ` · ${p.createdBy}` : ""}`], ...(p.archivedAt ? [["Archived", `${fmtDateTime(p.archivedAt)}${p.archivedBy ? ` · ${p.archivedBy}` : ""}`] as [string, string]] : [])];
  return (
    <div className="grid gap-6 md:grid-cols-[1fr_260px]">
      <div>
        <div className="grid gap-4 sm:grid-cols-2">{field("name", "Full name")}{field("title", "Job title")}{field("department", "Department")}{field("employeeCode", "Employee ID")}<Field label="Phone"><PhoneInput disabled={!p.rights.edit} value={f.phone} onChange={(phone) => setF({ ...f, phone })} /></Field></div>
        {p.rights.edit && <Button className="mt-5" loading={busy} disabled={JSON.stringify(f) === JSON.stringify(start)} onClick={() => save(f)}>Save profile</Button>}
      </div>
      <dl className="space-y-3 text-sm">{facts.map(([l, v]) => <div key={l}><dt className="text-xs muted">{l}</dt><dd className="break-words font-semibold" data-no-translate>{v}</dd></div>)}</dl>
    </div>
  );
}

function RoleTab({ p, teams, busy, save }: { p: Detail; teams: TeamRow[]; busy: boolean; save: (f: RoleForm) => void }) {
  const start: RoleForm = { role: p.role, workspaceId: p.team && !p.team.archived ? p.team.id : "", manageScope: p.role === "ADMIN" ? p.manageScope : teams.some((t) => !t.archived) ? "TEAMS" : "ORG", managedTeamIds: p.managedTeamIds, mayManageAdmins: p.mayManageAdmins, mayManageSuperAdmins: p.mayManageSuperAdmins };
  const [f, setF] = useState(start);
  if (!p.rights.manage) {
    const names = teamTree(teams).filter(({ team }) => p.managedTeamIds.includes(team.id)).map(({ team }) => team.name);
    return <dl className="space-y-3 text-sm"><div><dt className="text-xs muted">Team</dt><dd className="font-semibold">{p.role === "SUPER_ADMIN" ? "Whole organisation" : p.team ? <span data-no-translate>{p.team.name}</span> : "No team"}</dd></div>{p.role === "ADMIN" && <div><dt className="text-xs muted">Looks after</dt><dd className="font-semibold">{p.manageScope === "ORG" ? "The whole organisation" : <span data-no-translate>{[p.team?.name, ...names].filter(Boolean).join(", ") || "–"}</span>}</dd></div>}</dl>;
  }
  return (
    <div className="space-y-5">
      <RoleFields f={f} set={setF} teams={teams} current={p.role} />
      {f.role !== p.role && <p className="rounded-xl border border-(--warn) p-3 text-sm">The person gets the access of the new role at once. Earlier individual access settings end.</p>}
      <Button loading={busy} disabled={JSON.stringify(f) === JSON.stringify(start)} onClick={() => save(f)}>Save role and team</Button>
    </div>
  );
}

function AccessTab({ p, busy, save }: { p: Detail; busy: boolean; save: (g: Grants) => void }) {
  const { data: caps } = useCapabilities();
  const [value, setValue] = useState<Grants>(p.access);
  useEffect(() => setValue(p.access), [p.access]);
  if (p.role === "SUPER_ADMIN") return <p className="text-sm muted">Super Admins always have everything your plan includes, so there is nothing to set for one person.</p>;
  if (!caps) return <Skeleton className="h-80" />;
  const keys = new Set([...Object.keys(value), ...Object.keys(p.access)]);
  const dirty = [...keys].some((k) => !(k in value) || !(k in p.access) || !sameGrant(value[k], p.access[k]));
  const own = Object.keys(value).length;
  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-3 text-sm"><p className="flex-1 muted">Everything follows the role unless you set it here.</p>{own > 0 && <Badge tone="accent">{own} individual</Badge>}{p.rights.manage && <><Button size="sm" variant="ghost" disabled={!own} onClick={() => setValue({})}>Follow the role again</Button><Button size="sm" loading={busy} disabled={!dirty} onClick={() => save(value)}>Save access</Button></>}</div>
      <div className="overflow-hidden rounded-xl border"><AccessMatrix caps={caps} columns={[{ id: p.id, role: ROLE_LEVEL[p.role] as "admin" | "member", title: "Access", value, base: p.roleAccess, onChange: p.rights.manage ? setValue : undefined }]} /></div>
    </div>
  );
}

function ActivityTab({ id }: { id: string }) {
  const { data } = useApi<Activity>(`/org/users/${id}/activity`);
  const [show, setShow] = useState<"events" | "logins">("events");
  if (!data) return <Skeleton className="h-60" />;
  return (
    <div>
      <Select aria-label="What to show" className="mb-3 w-56" value={show} onChange={(e) => setShow(e.target.value as "events" | "logins")}><option value="events">Changes and work</option><option value="logins">Sign-ins</option></Select>
      {show === "events" ? (!data.events.length ? <p className="text-sm muted">Nothing recorded yet.</p> : <ul className="divide-y text-sm">{data.events.map((e) => <li key={e.id} className="flex flex-wrap items-baseline gap-x-3 py-2"><b>{words(e.action)}</b><span className="muted" data-no-translate>{e.by}</span><span className="ms-auto text-xs muted" title={fmtDateTime(e.at)}>{timeAgo(e.at)}</span></li>)}</ul>)
        : !data.logins.length ? <p className="text-sm muted">Never signed in.</p> : <ul className="divide-y text-sm">{data.logins.map((l) => <li key={l.at} className="flex flex-wrap items-center gap-x-3 py-2"><Badge tone={l.success ? "ok" : "bad"}>{l.success ? "Signed in" : "Failed"}</Badge><span className="text-xs muted">{l.reason?.replace(/_/g, " ")}</span><span className="ms-auto text-xs muted">{l.ip} · {fmtDateTime(l.at)}</span></li>)}</ul>}
    </div>
  );
}

function Transfer({ p, onClose, onDone }: { p: Detail; onClose: () => void; onDone: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  return (
    <Modal open onClose={onClose} title="Hand over ownership?" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!password} onClick={async () => { setBusy(true); try { await post("/org/ownership/transfer", { userId: p.id, password }); toast({ tone: "ok", text: "Ownership handed over" }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } }}>Hand over</Button></>}>
      <p className="mb-4 text-sm"><b data-no-translate>{p.name}</b> <span className="muted">becomes the primary Super Admin. You stay a Super Admin, and other Super Admins can then change your account. Only the new owner can hand ownership back.</span></p>
      <Field label="Your password"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
    </Modal>
  );
}
