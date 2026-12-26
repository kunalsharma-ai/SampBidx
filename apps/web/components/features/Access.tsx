"use client";
import { useState } from "react";
import Link from "next/link";
import { Check, Copy, KeyRound, Mail, MailWarning, PartyPopper, Rocket, Send, ShieldCheck, Ticket, UserCheck, UserX, XCircle } from "lucide-react";
import { REGISTRATION_FIELDS, type FieldRule } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Tabs, Textarea, Toggle, ToggleRow, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { ROLE_LABEL, ROLE_LEVEL, rolesToGive, teamTree, type Role, type Seats, type TeamRow } from "@/lib/people";
import { fmtDate, fmtDateTime, timeAgo } from "@/lib/format";

const RULE_LABEL: Record<FieldRule, string> = { required: "Required", optional: "Optional", hidden: "Hidden" };
const GROUP_LABEL: Record<string, string> = { personal: "Personal", professional: "Professional", account: "Account", consent: "Consent" };

/** Required / optional / hidden picker for each sign-up field. Locked fields cannot change. */
export function FieldRulesEditor({ rules, onChange, floor }: { rules: Record<string, FieldRule>; onChange: (r: Record<string, FieldRule>) => void; floor?: Record<string, FieldRule> }) {
  return (
    <div className="grid grid-cols-1 gap-x-6 gap-y-1 md:grid-cols-2">
      {["personal", "professional", "account", "consent"].map((g) => (
        <div key={g} className="mb-3">
          <div className="mb-1 text-xs font-bold uppercase tracking-wider muted">{GROUP_LABEL[g]}</div>
          {REGISTRATION_FIELDS.filter((f) => f.group === g).map((f) => (
            <div key={f.key} className="flex items-center justify-between gap-2 border-b py-1.5 text-sm last:border-0">
              <span className="truncate">{f.label}{floor && floor[f.key] !== rules[f.key] && <span className="ms-1 text-[10px] font-bold text-(--accent)">changed</span>}</span>
              {f.locked ? <Badge>Always required</Badge> : (
                <select className="inp w-32! py-1! text-xs" value={rules[f.key]} onChange={(e) => onChange({ ...rules, [f.key]: e.target.value as FieldRule })} aria-label={`${f.label} rule`}>
                  {(["required", "optional", "hidden"] as FieldRule[]).map((r) => <option key={r} value={r}>{RULE_LABEL[r]}</option>)}
                </select>
              )}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

interface AuthSettings {
  usernameLogin: boolean; otpLogin: boolean; publicSignup: boolean; invitationDays: number; autoApprove: boolean; trialEnabled: boolean; trialDays: number; freePlanId: string | null; blockDisposable: boolean; rules: Record<string, FieldRule>; mailServer: boolean; consoleRestricted: boolean; consoleHost: string | null;
  greeting: { enabled: boolean; durationSeconds: number; messages: Record<string, string> };
}

/** Console: sign-in methods, public sign-up, sign-up fields and the welcome greeting. */
export function SignInSettings() {
  const toast = useToast();
  const { data, mutate } = useApi<AuthSettings>("/console/auth-settings");
  const { data: plans } = useApi<{ id: string; name: string; status: string; forTenantId?: string | null }[]>("/console/plans");
  const [d, setD] = useState<AuthSettings | null>(null);
  const [busy, setBusy] = useState(false);
  if (!data) return null;
  const cur = d ?? data;
  const save = async () => {
    setBusy(true);
    try { await put("/console/auth-settings", { usernameLogin: cur.usernameLogin, otpLogin: cur.otpLogin, publicSignup: cur.publicSignup, autoApprove: cur.autoApprove, trialEnabled: cur.trialEnabled, ...(cur.trialEnabled ? { trialDays: cur.trialDays } : {}), blockDisposable: cur.blockDisposable, ...(cur.freePlanId ? { freePlanId: cur.freePlanId } : {}), invitationDays: cur.invitationDays, fieldRules: cur.rules, greeting: cur.greeting }); await mutate(); setD(null); toast({ tone: "ok", text: "Sign-in settings saved" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  const row = (label: string, text: string, k: "usernameLogin" | "otpLogin" | "publicSignup" | "autoApprove" | "trialEnabled" | "blockDisposable") => (
    <div className="flex items-start gap-3 py-2"><Toggle checked={cur[k]} onChange={(v) => setD({ ...cur, [k]: v })} label={label} /><div><div className="text-sm font-bold">{label}</div><div className="text-xs muted">{text}</div></div></div>
  );
  const levels: [string, string][] = [["console", "Console Admin"], ["super", "Super Admin"], ["admin", "Admin"], ["member", "Member"]];
  return (
    <div className="space-y-5">
      <PageHeader title="Sign-in and sign-up" subtitle="How people sign in, who can create accounts, and the welcome they see." actions={<Button loading={busy} disabled={!d} onClick={save} icon={<Check className="size-4" />}>Save changes</Button>} />
      <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
        <div className="card p-4"><div className="text-xs muted">Sign-in address for clients</div><div className="font-mono text-sm font-bold">/login</div><div className="text-xs muted">Super Admins, Admins and Members</div></div>
        <div className="card p-4"><div className="text-xs muted">Console sign-in address</div><div className="font-mono text-sm font-bold">{cur.consoleHost ? `${cur.consoleHost}/console/login` : "/console/login"}</div><div className="text-xs muted">{cur.consoleHost ? "Only served on the Console host" : "Not linked anywhere. Set CONSOLE_HOST for a separate domain."}</div></div>
        <div className="card p-4"><div className="text-xs muted">Account e-mails</div><div className="text-sm font-bold">{cur.mailServer ? <Badge tone="ok">Platform mail server set</Badge> : <Badge tone="warn">Platform mail server not set</Badge>}</div><div className="mt-1 text-xs muted">{cur.mailServer ? "Invitations, codes and reset e-mails can be sent." : "Add it under Email platform. Until then, new Super Admins cannot be invited, and other e-mails go only through an organisation's own mail server."}</div></div>
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <div className="card p-5">
          <div className="mb-2 font-bold">Sign-in methods</div>
          {row("Username sign-in", "People can sign in with a username as well as their email.", "usernameLogin")}
          {row("Email code sign-in", "A 6-digit code by e-mail instead of a password. Codes last 10 minutes, 5 tries each.", "otpLogin")}
          <Field label="Invitation links are valid for (days)" hint="1 to 30. An expired invitation can be sent again."><Input type="number" min={1} max={30} className="max-w-32" value={cur.invitationDays} onChange={(e) => setD({ ...cur, invitationDays: Number(e.target.value) })} /></Field>
          <p className="mt-2 text-xs muted">Everyone else in an organisation joins through an invitation or is added by its administrators. Console accounts are never created by sign-up.{cur.consoleRestricted && " Console sign-in is limited to the networks in CONSOLE_ALLOWED_IPS."}</p>
        </div>
        <div className="card p-5">
          <div className="mb-2 flex items-center gap-2 font-bold"><Rocket className="size-4 text-(--accent)" />Free accounts</div>
          {row("Public sign-up", "Companies can create an account at /signup.", "publicSignup")}
          {cur.publicSignup && <>
            {row("Open accounts automatically", "On: organisation, plan and trial start as soon as the email is confirmed. Off: each sign-up waits for your approval.", "autoApprove")}
            {row("Refuse throw-away mailboxes", "Addresses of known temporary e-mail services cannot sign up.", "blockDisposable")}
            {cur.autoApprove && <>
              {row("Free trial", "Off: new free accounts have no end date.", "trialEnabled")}
              <div className="mt-2 grid gap-4 sm:grid-cols-2">
                {cur.trialEnabled && <Field label="Trial length (days)" hint="1 to 365"><Input type="number" min={1} max={365} value={cur.trialDays || ""} onChange={(e) => setD({ ...cur, trialDays: Number(e.target.value) })} /></Field>}
                <Field label="Plan of new free accounts"><Select value={cur.freePlanId ?? ""} onChange={(e) => setD({ ...cur, freePlanId: e.target.value })}>{!cur.freePlanId && <option value="">Choose a plan</option>}{plans?.filter((p) => !p.forTenantId && (p.status === "ACTIVE" || p.id === cur.freePlanId)).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
              </div>
              <p className="mt-3 text-xs muted">Changes count for new accounts. A running trial is changed one by one under <Link href="/console/subscriptions" className="font-semibold text-(--accent) hover:underline">Subscription end</Link>. What the plan contains is set under <Link href="/console/plans" className="font-semibold text-(--accent) hover:underline">Plans</Link>.</p>
            </>}
          </>}
        </div>
        <div className="card space-y-3 p-5 lg:col-span-2">
          <div className="flex items-center justify-between"><div className="flex items-center gap-2 font-bold"><PartyPopper className="size-4 text-(--accent)" />Welcome greeting</div><ToggleRow checked={cur.greeting.enabled} onChange={(v) => setD({ ...cur, greeting: { ...cur.greeting, enabled: v } })} label="Show welcome greeting" /></div>
          <Field label="Shown for (seconds)" hint="1.5 to 10. People can always close it sooner."><Input type="number" min={1.5} max={10} step={0.5} value={cur.greeting.durationSeconds} onChange={(e) => setD({ ...cur, greeting: { ...cur.greeting, durationSeconds: Number(e.target.value) } })} /></Field>
          {levels.map(([k, label]) => (
            <Field key={k} label={`${label} message`}><Textarea rows={2} maxLength={240} value={cur.greeting.messages[k] ?? ""} onChange={(e) => setD({ ...cur, greeting: { ...cur.greeting, messages: { ...cur.greeting.messages, [k]: e.target.value } } })} /></Field>
          ))}
          <p className="text-xs muted">The headline is chosen from the person's local time (Good morning, Good afternoon, Good evening) with their first name.</p>
        </div>
      </div>
      <div className="card p-5">
        <div className="mb-1 font-bold">Sign-up fields</div>
        <p className="mb-4 text-xs muted">What new organisations are asked at sign-up. Each organisation can choose its own fields for its invitations.</p>
        <FieldRulesEditor rules={cur.rules} onChange={(r) => setD({ ...cur, rules: r })} />
      </div>
    </div>
  );
}

interface Reg { id: string; ref: string; source: string; status: string; email: string; username: string | null; name: string; phone: string | null; companyName: string | null; country: string | null; data: Record<string, string>; emailVerifiedAt: string | null; decidedAt: string | null; decisionNote: string | null; createdAt: string; tenantId: string | null; automatic: boolean; client: { status: string; trialEndsAt: string | null; plan: string | null } | null; welcomeEmail: { status: string; error: string | null; createdAt: string } | null }

/** Console: requests for new organisations from the sign-up page, SampGuard and Sampledge. */
export function Registrations() {
  const toast = useToast();
  const [picked, setStatus] = useState<string | null>(null);
  const { data: waiting } = useApi<Reg[]>("/console/registrations?status=PENDING_APPROVAL");
  // Accounts open by themselves now, so the page starts with them unless somebody waits for a decision.
  const status = picked ?? (waiting && !waiting.length ? "APPROVED" : "PENDING_APPROVAL");
  const { data, mutate } = useApi<Reg[]>(`/console/registrations?status=${status}`);
  const { data: plans } = useApi<{ id: string; name: string; status: string }[]>("/console/plans");
  const [open, setOpen] = useState<Reg | null>(null);
  const [mode, setMode] = useState<"approve" | "reject">("approve");
  const [form, setForm] = useState({ planId: "", slug: "", trial: true, note: "" });
  const [busy, setBusy] = useState(false);
  const start = (r: Reg, m: "approve" | "reject") => { setOpen(r); setMode(m); setForm({ planId: plans?.find((p) => p.status === "ACTIVE")?.id ?? "", slug: (r.companyName ?? r.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40), trial: true, note: "" }); };
  const decide = async () => {
    if (!open) return;
    setBusy(true);
    try {
      if (mode === "approve") { const r = await post<{ emailed: boolean }>(`/console/registrations/${open.id}/approve`, form); toast(r.emailed ? { tone: "ok", text: "Approved. The requester has been e-mailed." } : { tone: "bad", text: "Approved, but the e-mail could not be sent. See Email platform for the reason and send it again there." }); }
      else { await post(`/console/registrations/${open.id}/reject`, { note: form.note }); toast({ tone: "ok", text: "Request declined" }); }
      setOpen(null); mutate();
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  const [sending, setSending] = useState<string | null>(null);
  const again = async (r: Reg) => {
    setSending(r.id);
    try { const x = await post<{ state: string; error?: string }>(`/console/registrations/${r.id}/welcome`); toast(x.state === "accepted" ? { tone: "ok", text: "Handed to the mail server, with a new link" } : x.state === "failed" ? { tone: "bad", text: `The mail server refused it${x.error ? `: ${x.error}` : ""}` } : { tone: "ok", text: "The mail server is slow. The state shows here once it has answered." }); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setSending(null);
  };
  const SRC: Record<string, string> = { SELF: "Sign-up page", SAMPGUARD: "SampGuard sign-in", SAMPLEDGE: "Sampledge website" };
  return (
    <div className="space-y-5">
      <PageHeader title="New organisations" subtitle="Companies that signed up. Free accounts open by themselves once the email is confirmed; the others wait here for your approval." />
      <Tabs value={status} onChange={setStatus} tabs={[{ key: "PENDING_APPROVAL", label: "Waiting" }, { key: "APPROVED", label: "Opened" }, { key: "REJECTED", label: "Declined" }]} />
      {!data ? null : data.length === 0 ? <Empty icon={<UserCheck className="size-6" />} title="Nothing here" text={status === "PENDING_APPROVAL" ? "New requests appear here after the requester verifies their email." : "No requests in this list yet."} /> : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {data.map((r) => (
            <div key={r.id} className="card p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 basis-52"><div className="text-lg font-extrabold">{r.companyName ?? r.name}</div><div className="text-sm muted">{r.name}{r.data.designation ? ` · ${r.data.designation}` : ""}</div></div>
                <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end sm:gap-1">{r.automatic && <Badge tone="ok">Opened automatically</Badge>}<Badge tone="accent">{SRC[r.source] ?? r.source}</Badge><div className="font-mono text-xs muted">{r.ref}</div></div>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm">
                <dt className="muted">Email</dt><dd className="break-all">{r.email} {r.emailVerifiedAt ? <Badge tone="ok">verified</Badge> : <Badge tone="warn">not verified</Badge>}</dd>
                <dt className="muted">Phone</dt><dd>{r.phone ?? "-"}</dd>
                <dt className="muted">Country</dt><dd>{r.country ?? "-"}</dd>
                <dt className="muted">Industry</dt><dd>{r.data.industry ?? "-"}</dd>
                {r.data.businessType && <><dt className="muted">Business type</dt><dd>{r.data.businessType}</dd></>}
                <dt className="muted">Website</dt><dd className="break-all">{r.data.website ?? "-"}</dd>
                <dt className="muted">Received</dt><dd>{timeAgo(r.createdAt)}</dd>
                {r.client && <><dt className="muted">Plan</dt><dd data-no-translate>{r.client.plan ?? "-"}</dd><dt className="muted">Trial</dt><dd>{r.client.trialEndsAt ? <>until {fmtDate(r.client.trialEndsAt)}</> : "No end date"}</dd></>}
                {r.automatic && <><dt className="muted">Welcome e-mail</dt><dd><MailState m={r.welcomeEmail} /></dd></>}
              </dl>
              {r.decisionNote && <p className="mt-2 text-xs muted">Note: {r.decisionNote}</p>}
              {r.automatic && r.tenantId && <div className="mt-4 flex flex-wrap gap-2"><Link href={`/console/clients/${r.tenantId}`}><Button size="sm" variant="outline">Open client</Button></Link><Button size="sm" variant="ghost" loading={sending === r.id} icon={<Send className="size-4" />} onClick={() => again(r)}>Send the welcome e-mail again</Button></div>}
              {r.status === "PENDING_APPROVAL" && <div className="mt-4 flex gap-2"><Button size="sm" icon={<UserCheck className="size-4" />} onClick={() => start(r, "approve")}>Approve</Button><Button size="sm" variant="ghost" icon={<UserX className="size-4" />} onClick={() => start(r, "reject")}>Decline</Button></div>}
            </div>
          ))}
        </div>
      )}
      <Modal open={!!open} onClose={() => setOpen(null)} title={mode === "approve" ? `Approve ${open?.companyName ?? open?.name}` : "Decline request"} footer={<><Button variant="ghost" onClick={() => setOpen(null)}>Cancel</Button><Button loading={busy} variant={mode === "reject" ? "danger" : "primary"} onClick={decide}>{mode === "approve" ? "Create organisation" : "Decline"}</Button></>}>
        {mode === "approve" ? (
          <div className="space-y-3">
            <Field label="Plan"><Select value={form.planId} onChange={(e) => setForm({ ...form, planId: e.target.value })}>{plans?.filter((p) => p.status === "ACTIVE").map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>
            <Field label="Web address" hint="Lowercase letters, numbers and dashes"><Input value={form.slug} onChange={(e) => setForm({ ...form, slug: e.target.value })} /></Field>
            <div className="flex items-center gap-2 text-sm"><Toggle checked={form.trial} onChange={(v) => setForm({ ...form, trial: v })} label="Start as a trial" />Start as a trial</div>
            <p className="text-xs muted">The requester becomes the primary Super Admin. They get an e-mail: with the password they chose at sign-up they can sign in at once, otherwise the e-mail holds a link to choose one.</p>
          </div>
        ) : <Field label="Reason (kept in the record)"><Textarea rows={3} value={form.note} onChange={(e) => setForm({ ...form, note: e.target.value })} /></Field>}
      </Modal>
    </div>
  );
}

/** Only what the mail server said. "Accepted" is not a proof that somebody has read it. */
function MailState({ m }: { m: Reg["welcomeEmail"] }) {
  if (!m) return <span className="muted">No record</span>;
  const s = m.status.toUpperCase();
  if (["FAILED", "BOUNCED", "REJECTED"].includes(s)) return <span className="text-(--bad)" title={m.error ?? undefined}><MailWarning className="me-1 inline size-3.5" />Not sent{m.error && <span className="block text-xs" data-no-translate>{m.error.slice(0, 140)}</span>}</span>;
  return s === "DELIVERED" || s === "OPENED" || s === "CLICKED" ? <Badge tone="ok">Delivered</Badge> : ["ACCEPTED", "SENT"].includes(s) ? <Badge tone="ok">Accepted by the mail server</Badge> : <Badge tone="warn">Waiting</Badge>;
}

interface Invite { id: string; level: "super" | "admin" | "member"; createdBy: string | null; team: { id: string; name: string } | null; email: string | null; note: string | null; codeHint: string; expiresAt: string; createdAt: string; state: string }

/** Invitation codes for new people. The code fixes the role and team; the person cannot choose more. */
export function Invitations({ embedded }: { embedded?: boolean }) {
  const toast = useToast();
  const { data: me } = useMe();
  const isSuper = me?.level === "super";
  const { data, mutate } = useApi<Invite[]>("/org/invitations");
  const { data: teams } = useApi<TeamRow[]>("/org/teams");
  const { data: cap } = useApi<{ seats: Seats }>("/org/capacity");
  const fields = useApi<{ rules: Record<string, FieldRule>; platformRules: Record<string, FieldRule> }>(isSuper && !embedded ? "/org/registration-fields" : null);
  const [open, setOpen] = useState(false);
  const [f, setF] = useState({ role: "MEMBER" as Role, workspaceId: "", email: "", note: "", days: 7, send: true });
  const [made, setMade] = useState<{ code: string; link: string; emailed: boolean } | null>(null);
  const [rules, setRules] = useState<Record<string, FieldRule> | null>(null);
  const [busy, setBusy] = useState(false);
  const canEdit = canUse(me, "users", "edit");
  const wide = isSuper || me?.manageScope === "ORG";
  const live = teamTree((teams ?? []).filter((t) => !t.archived));
  const rows = data?.filter((i) => !embedded || i.state === "open");
  const create = async () => {
    setBusy(true);
    const { role, ...rest } = f;
    try { const r = await post<{ code: string; link: string; emailed: boolean }>("/org/invitations", { ...rest, level: ROLE_LEVEL[role], workspaceId: role === "SUPER_ADMIN" ? null : f.workspaceId || null, email: f.email || undefined }); setMade(r); setOpen(false); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  const copy = (t: string) => navigator.clipboard?.writeText(t).then(() => toast({ tone: "ok", text: "Copied" }));
  const tone: Record<string, "ok" | "warn" | "bad" | "neutral"> = { open: "ok", used: "neutral", expired: "warn", revoked: "bad" };
  const add = canEdit && <Button icon={<Ticket className="size-4" />} disabled={cap?.seats.available === 0} title={cap?.seats.available === 0 ? "Every place of your plan is in use" : undefined} onClick={() => setOpen(true)}>New code</Button>;
  return (
    <div className="space-y-5">
      {embedded ? <div className="flex justify-end">{add}</div> : <PageHeader title="Sign-up codes" subtitle="For people whose details you do not have yet: they sign up by themselves with a code, which decides their role and team. A code uses a place only once somebody signs up. To invite someone by name, use People." actions={add} />}
      <div className="card overflow-x-auto p-5">
        {!rows ? null : rows.length === 0 ? <Empty icon={<Ticket className="size-6" />} title={embedded ? "No open codes" : "No codes yet"} text="Create a code and share it, or send it by e-mail through your connected mail server." /> : (
          <div className="scroll-thin overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-xs muted"><tr>{["Code", "Role", "Team", "For", "Sent by", "Expires", "State"].map((h) => <th key={h} className="pb-2 pe-3 text-start">{h}</th>)}<th /></tr></thead>
            <tbody>{rows.map((i) => (
              <tr key={i.id} className="border-t">
                <td className="py-2 pe-3 font-mono whitespace-nowrap">••••-{i.codeHint}</td>
                <td className="py-2 pe-3">{i.level === "super" ? "Super Admin" : i.level === "admin" ? "Admin" : "Member"}</td>
                <td className="py-2 pe-3" data-no-translate>{i.team?.name ?? "–"}</td>
                <td className="py-2 pe-3">{i.email ? <span data-no-translate>{i.email}</span> : <span className="muted">Anyone with the code</span>}</td>
                <td className="py-2 pe-3" data-no-translate>{i.createdBy ?? "–"}</td>
                <td className="py-2 pe-3 whitespace-nowrap">{fmtDateTime(i.expiresAt)}</td>
                <td className="py-2 pe-3"><Badge tone={tone[i.state]}>{i.state}</Badge></td>
                <td className="py-2 text-end">{i.state === "open" && canEdit && <Button size="sm" variant="ghost" icon={<XCircle className="size-3.5" />} onClick={async () => { try { await post(`/org/invitations/${i.id}/revoke`); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Withdraw</Button>}</td>
              </tr>
            ))}</tbody>
          </table></div>
        )}
      </div>
      {fields.data && (
        <div className="card p-5">
          <div className="mb-1 flex items-center justify-between gap-3"><div className="font-bold">Sign-up form for your invitations</div><Button size="sm" disabled={!rules} onClick={async () => { try { await put("/org/registration-fields", { rules }); await fields.mutate(); setRules(null); toast({ tone: "ok", text: "Saved" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Save</Button></div>
          <p className="mb-4 text-xs muted">Choose which details invited people must give. Name, email, password and the terms are always required.</p>
          <FieldRulesEditor rules={rules ?? fields.data.rules} onChange={setRules} floor={fields.data.platformRules} />
        </div>
      )}
      <Modal open={open} onClose={() => setOpen(false)} title="New sign-up code" footer={<><Button variant="ghost" onClick={() => setOpen(false)}>Cancel</Button><Button loading={busy} disabled={!wide && f.role !== "SUPER_ADMIN" && !f.workspaceId} onClick={create} icon={<KeyRound className="size-4" />}>Create code</Button></>}>
        <div className="space-y-3">
          <Field label="Role"><Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value as Role, workspaceId: "" })}>{rolesToGive(me).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</Select></Field>
          {f.role !== "SUPER_ADMIN" && (live.length > 0 || !wide) && <Field label="Team" hint={wide ? "Optional" : "One of the teams you look after"}><Select value={f.workspaceId} onChange={(e) => setF({ ...f, workspaceId: e.target.value })}><option value="">{wide ? "No team" : "Choose a team"}</option>{live.map(({ team: t, depth }) => <option key={t.id} value={t.id}>{`${"\u00a0\u00a0".repeat(depth)}${t.name}`}</option>)}</Select></Field>}
          <Field label="Email (optional)" hint="Only this email can use the code"><Input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Valid for (days)"><Input type="number" min={1} max={30} value={f.days} onChange={(e) => setF({ ...f, days: Number(e.target.value) })} /></Field>
          {f.email && <div className="flex items-center gap-2 text-sm"><Toggle checked={f.send} onChange={(v) => setF({ ...f, send: v })} label="E-mail the invitation" />E-mail the invitation</div>}
        </div>
      </Modal>
      <Modal open={!!made} onClose={() => setMade(null)} title="Code ready">
        {made && (
          <div className="space-y-3 text-sm">
            <p>{made.emailed ? <span className="inline-flex items-center gap-1 text-(--ok)"><Mail className="size-4" />Sent by e-mail.</span> : "Share the code or link. It is shown only now."}</p>
            <div className="flex items-center gap-2 rounded-lg border p-3"><span className="flex-1 font-mono text-lg font-bold tracking-wider">{made.code}</span><Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => copy(made.code)}>Copy</Button></div>
            <div className="flex items-center gap-2 rounded-lg border p-3"><span className="flex-1 break-all text-xs">{made.link}</span><Button size="sm" variant="ghost" icon={<Send className="size-3.5" />} onClick={() => copy(made.link)}>Copy link</Button></div>
            <p className="flex items-center gap-1 text-xs muted"><ShieldCheck className="size-3.5" />The person verifies their email before the account is created.</p>
          </div>
        )}
      </Modal>
    </div>
  );
}
