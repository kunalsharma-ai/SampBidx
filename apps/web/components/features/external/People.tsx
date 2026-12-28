"use client";
import { useState } from "react";
import { KeyRound, Lock, LockOpen, LogOut, Mail, MailCheck, Pencil, Plus, ShieldCheck, ShieldOff, Trash2 } from "lucide-react";
import { EXT_USERNAME, suggestUsername } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, ToggleRow, errorText, useToast } from "@/components/ui";
import { Initials } from "@/components/ui/Avatar";
import { ApiError, post, put } from "@/lib/api";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { useAct } from "../ops/bits";
import { PasswordChoice } from "./Create";
import { CredentialRows, PermissionPicker, type Credentials, type Person, type Sets } from "./kit";

/** Where the accounts are managed: inside, or by the client or vendor on the own team page. Both use the same window. */
export interface PeopleApi { add: string; person: (id: string) => string; sets: Pick<Sets, "permissions" | "presets">; modules: string[]; max: number; me?: string; mine?: string[]; workspace: string; /** Resets the second factor; only inside */ mfa?: boolean }

const state = (p: Person): [string, "ok" | "warn" | "bad" | "info"] => (p.status === "LOCKED" ? ["Locked", "bad"] : p.paused ? ["Paused after wrong passwords", "bad"] : !p.activatedAt ? (p.inviteOpenedAt ? ["Invitation opened", "info"] : p.invitedAt ? ["Invitation sent", "warn"] : ["Not signed in yet", "warn"]) : p.mustChangePassword ? ["New password pending", "warn"] : ["Active", "ok"]);

export function People({ people, a, may, reload }: { people: Person[]; a: PeopleApi; may: boolean; reload: () => Promise<unknown> }) {
  const [edit, setEdit] = useState<Person | "new" | null>(null), [pw, setPw] = useState<Person | null>(null), [gone, setGone] = useState<Person | null>(null), [cred, setCred] = useState<Credentials | null>(null), { act, busy } = useAct(), toast = useToast();
  const run = (p: Person, what: string, ok: string) => act(`${p.id}${what}`, async () => { await post(`${a.person(p.id)}/${what}`); await reload(); }, ok);
  const invite = (p: Person) => act(`${p.id}invite`, async () => { const r = await post<{ sent: boolean; to: string; error: string | null }>(`${a.person(p.id)}/invite`); toast(r.sent ? { tone: "ok", text: `Sent to ${r.to}` } : { tone: "bad", text: r.error ?? "The e-mail could not be sent" }); await reload(); });
  const free = a.max - people.length;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3"><p className="min-w-0 flex-1 basis-60 text-sm muted">Every person has an own account. Accounts are never shared. {free > 0 ? <span>{free === 1 ? "1 more account is possible." : `${free} more accounts are possible.`}</span> : <span>The limit of accounts is reached.</span>}</p>{may && <Button disabled={free < 1} icon={<Plus className="size-4" />} onClick={() => setEdit("new")}>Add person</Button>}</div>
      {!people.length ? <Empty title="Nobody has an account" text="Add the first person of this company." /> : <ul className="grid gap-4 xl:grid-cols-2">{people.map((p) => { const s = state(p), self = p.id === a.me, preset = a.sets.presets.find((x) => x.key === p.preset); return (
        <li key={p.id} className="xw-panel flex min-w-0 flex-col gap-4 p-5">
          <div className="flex flex-wrap items-start gap-3"><Initials name={p.name} className="!size-11 !text-sm" /><div className="min-w-0 flex-1 basis-40"><h3 className="break-words font-extrabold" data-no-translate>{p.name}</h3><p className="text-xs muted wrap-anywhere" data-no-translate>{[p.jobTitle, p.email].filter(Boolean).join(", ")}</p></div><Badge tone={s[1]}>{s[0]}</Badge></div>
          <dl className="grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] gap-3 text-sm"><Info l="Username" v={p.username} own /><Info l="Role" v={preset?.name ?? "Own choice"} /><Info l="Last sign-in" v={p.lastLoginAt ? timeAgo(p.lastLoginAt) : "Never"} t={p.lastLoginAt} /><Info l="Second factor" v={p.mfaEnabled ? "On" : "Off"} />{p.invitedAt && <Info l="Invited" v={timeAgo(p.invitedAt)} t={p.invitedAt} />}{p.activatedAt && <Info l="First sign-in" v={timeAgo(p.activatedAt)} t={p.activatedAt} />}{p.tempPasswordExpiresAt && <Info l="Temporary password until" v={fmtDateTime(p.tempPasswordExpiresAt)} />}</dl>
          {may && <div className="mt-auto flex flex-wrap gap-2 border-t pt-4">{self ? <p className="text-xs muted">This is your account. Change your own details under My account.</p> : <>
            <Button size="sm" variant="outline" icon={<Pencil className="size-3.5" />} onClick={() => setEdit(p)}>Edit</Button><Button size="sm" variant="outline" icon={<KeyRound className="size-3.5" />} onClick={() => setPw(p)}>Set password</Button><Button size="sm" variant="outline" loading={busy === `${p.id}invite`} disabled={p.status !== "ACTIVE"} icon={p.activatedAt ? <Mail className="size-3.5" /> : <MailCheck className="size-3.5" />} onClick={() => void invite(p)}>{p.activatedAt ? "Send reset link" : p.invitedAt ? "Send invitation again" : "Send invitation"}</Button>
            {p.status === "LOCKED" || p.paused ? <Button size="sm" variant="soft" loading={busy === `${p.id}unlock`} icon={<LockOpen className="size-3.5" />} onClick={() => void run(p, "unlock", "Account unlocked")}>Unlock</Button> : <Button size="sm" variant="ghost" loading={busy === `${p.id}lock`} icon={<Lock className="size-3.5" />} onClick={() => void run(p, "lock", "Account locked. The person is signed out.")}>Lock</Button>}
            {p.sessions > 0 && <Button size="sm" variant="ghost" loading={busy === `${p.id}signout`} icon={<LogOut className="size-3.5" />} onClick={() => void run(p, "signout", "Signed out everywhere")}>Sign out</Button>}{a.mfa && p.mfaEnabled && <Button size="sm" variant="ghost" loading={busy === `${p.id}mfa-reset`} icon={<ShieldOff className="size-3.5" />} onClick={() => void run(p, "mfa-reset", "Second factor reset")}>Reset second factor</Button>}<Button size="sm" variant="ghost" className="text-(--bad)" icon={<Trash2 className="size-3.5" />} onClick={() => setGone(p)}>Remove</Button></>}</div>}
        </li>); })}</ul>}
      {edit && <PersonForm a={a} p={edit === "new" ? null : edit} onClose={() => setEdit(null)} onDone={async (c) => { setEdit(null); setCred(c); await reload(); }} />}
      {pw && <PasswordForm a={a} p={pw} onClose={() => setPw(null)} onDone={async (c) => { setPw(null); setCred(c); await reload(); }} />}
      <Modal open={!!cred} onClose={() => setCred(null)} title="Sign-in details" icon={ShieldCheck} footer={<Button onClick={() => setCred(null)}>Done</Button>}>{cred && <CredentialRows c={cred} typed={!cred.password && !cred.invitation} />}</Modal>
      <Modal open={!!gone} onClose={() => setGone(null)} title="Remove this account?" footer={<><Button variant="ghost" onClick={() => setGone(null)}>Cancel</Button><Button variant="danger" loading={busy === `${gone?.id}remove`} onClick={async () => { if (gone && (await run(gone, "remove", "Account removed"))) setGone(null); }}>Remove account</Button></>}><p className="text-sm"><b data-no-translate>{gone?.name}</b> <span>cannot sign in any more. What this person did stays in the history.</span></p></Modal>
    </div>
  );
}
const Info = ({ l, v, t, own }: { l: string; v: string; t?: string | null; own?: boolean }) => <div className="min-w-0"><dt className="text-xs muted">{l}</dt><dd className="font-semibold wrap-anywhere" title={t ? fmtDateTime(t) : undefined} data-no-translate={own || undefined}>{v}</dd></div>;

function PersonForm({ a, p, onClose, onDone }: { a: PeopleApi; p: Person | null; onClose: () => void; onDone: (c: Credentials | null) => void }) {
  const [f, setF] = useState({ name: p?.name ?? "", email: p?.email ?? "", username: p?.username ?? "", jobTitle: p?.jobTitle ?? "", phone: p?.phone ?? "", preset: p?.preset ?? "VIEWER", permissions: p?.permissions ?? a.sets.presets.find((x) => x.key === "VIEWER")!.permissions, way: "generate" as "generate" | "own", password: "", again: "", start: "invite" as "invite" | "password" }), [bad, setBad] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), toast = useToast();
  const set = (x: Partial<typeof f>) => { setF((o) => ({ ...o, ...x })); setBad({}); };
  const save = async () => {
    const e: Record<string, string> = {}; if (f.name.trim().length < 2) e.name = "Enter the name"; if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = "Enter a valid e-mail"; if (!EXT_USERNAME.test(f.username)) e.username = "Use 3 to 40 small letters, numbers, dots, dashes or underscores"; if (!p && f.start === "password" && f.way === "own") { if (!f.password) e.password = "Enter a password"; else if (f.password !== f.again) e.again = "The passwords are different"; }
    if (Object.keys(e).length) return setBad(e); setBusy(true); const base = { name: f.name, email: f.email, username: f.username, jobTitle: f.jobTitle, phone: f.phone, preset: f.preset, permissions: f.permissions };
    try { if (p) { await put(a.person(p.id), base); toast({ tone: "ok", text: "Saved" }); onDone(null); } else onDone(await post<Credentials>(a.add, { ...base, ...(f.start === "invite" ? { invite: true } : f.way === "generate" ? { generate: true } : { password: f.password }) })); }
    catch (x) { setBad(x instanceof ApiError ? Object.fromEntries(x.fields.map((i) => [i.path, i.message])) : {}); toast({ tone: "bad", text: errorText(x) }); setBusy(false); }
  };
  return (
    <Modal open wide onClose={onClose} title={p ? "Edit account" : "Add person"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={() => void save()}>{p ? "Save" : f.start === "invite" ? "Add and invite" : "Add person"}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required error={bad.name}><Input value={f.name} maxLength={120} autoComplete="off" onChange={(e) => set({ name: e.target.value, ...(!p && (!f.username || f.username === suggestUsername(f.name)) ? { username: suggestUsername(e.target.value) } : {}) })} /></Field><Field label="E-mail address" required error={bad.email}><Input type="email" value={f.email} maxLength={200} autoComplete="off" onChange={(e) => set({ email: e.target.value })} /></Field>
        <Field label="Username" required error={bad.username}><Input value={f.username} maxLength={40} autoComplete="off" spellCheck={false} onChange={(e) => set({ username: e.target.value.toLowerCase().replace(/\s/g, "") })} /></Field><Field label="Job title"><Input value={f.jobTitle} maxLength={120} onChange={(e) => set({ jobTitle: e.target.value })} /></Field><Field label="Phone number"><Input type="tel" value={f.phone} maxLength={40} onChange={(e) => set({ phone: e.target.value })} /></Field>
        <div className="sm:col-span-2"><h3 className="mb-3 font-extrabold">What this person may do</h3><PermissionPicker sets={a.sets} modules={a.modules} preset={f.preset} permissions={f.permissions} mine={a.mine} onChange={(preset, permissions) => set({ preset, permissions })} /></div>
        {!p && <><div className="sm:col-span-2"><h3 className="mb-3 font-extrabold">How does this person start?</h3><div className="grid gap-3 sm:grid-cols-2"><button type="button" className="xw-way" aria-pressed={f.start === "invite"} onClick={() => set({ start: "invite" })}><Mail aria-hidden className="size-5 shrink-0 text-(--accent)" /><span className="min-w-0"><b className="block">Invitation by e-mail</b><span className="text-xs muted">The person chooses the password</span></span></button><button type="button" className="xw-way" aria-pressed={f.start === "password"} onClick={() => set({ start: "password" })}><KeyRound aria-hidden className="size-5 shrink-0 text-(--accent)" /><span className="min-w-0"><b className="block">Temporary password</b><span className="text-xs muted">You pass it on yourself</span></span></button></div></div>{f.start === "password" && <PasswordChoice {...f} bad={bad} set={set} />}</>}
      </div>
    </Modal>
  );
}

function PasswordForm({ a, p, onClose, onDone }: { a: PeopleApi; p: Person; onClose: () => void; onDone: (c: Credentials) => void }) {
  const [f, setF] = useState({ way: "generate" as "generate" | "own", password: "", again: "", mustChange: true }), [bad, setBad] = useState<Record<string, string>>({}), [busy, setBusy] = useState(false), toast = useToast(); const set = (x: Partial<typeof f>) => { setF((o) => ({ ...o, ...x })); setBad({}); };
  const save = async () => { if (f.way === "own" && (!f.password || f.password !== f.again)) return setBad(f.password ? { again: "The passwords are different" } : { password: "Enter a password" }); setBusy(true); try { onDone(await post<Credentials>(`${a.person(p.id)}/password`, f.way === "generate" ? { generate: true, mustChange: f.mustChange } : { password: f.password, mustChange: f.mustChange })); } catch (x) { setBad(x instanceof ApiError ? Object.fromEntries(x.fields.map((i) => [i.path, i.message])) : {}); toast({ tone: "bad", text: errorText(x) }); setBusy(false); } };
  return <Modal open onClose={onClose} title="Set password" text="The old password stops working and the person is signed out everywhere." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={() => void save()}>Set password</Button></>}><div className="grid gap-4 sm:grid-cols-2"><p className="text-sm sm:col-span-2"><b data-no-translate>{p.name}</b> <span className="muted" data-no-translate>{p.username}</span></p><PasswordChoice {...f} bad={bad} set={set} /><div className="sm:col-span-2"><ToggleRow label="The person has to change it at the next sign-in" checked={f.mustChange} onChange={(v) => set({ mustChange: v })} /></div></div></Modal>;
}
