"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowLeft, ArrowRight, Building2, CalendarDays, Check, CheckCircle2, KeyRound, ListChecks, Plus, Search, UserRound } from "lucide-react";
import { COUNTRIES, EXT_USERNAME, INDUSTRIES, suggestUsername } from "@sampbidx/core";
import { Button, Empty, Field, FormSection, Input, Select, Skeleton, Textarea, Toggle, ToggleRow, errorText, useToast } from "@/components/ui";
import { ApiError, post } from "@/lib/api";
import { cx } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { CompanyMark } from "../logos/Mark";
import { Picker, opts } from "../ops/bits";
import { PhoneInput } from "../PhoneInput";
import { CredentialRows, Head, PermissionPicker, WORDS, type Credentials, type Sets, type SideKey } from "./kit";

interface Company { id: string; name: string; code: string; country: string | null; city: string | null; registeredAddress: string | null; industry: string | null; specializations: string[]; contact: { name: string; email: string | null; phone: string | null } | null }
export interface Choices extends Sets { companies: Company[]; managers: { id: string; name: string; title: string | null }[] }
const STEPS = ["Company", "Contact", "Access", "Sign-in"] as const;
export const dayEnd = (d: string) => (d ? `${d}T23:59:59.000Z` : null);
export const dayStart = (d: string) => (d ? `${d}T00:00:00.000Z` : null);
export const COUNTRY_LIST = [...COUNTRIES].sort((a, b) => a.name.localeCompare(b.name));
/** Which step a message of the server belongs to. */
const STEP_OF = (p: string) => (/^company/.test(p) ? 0 : /^(name|contact|manager)/.test(p) ? 1 : /^(startsAt|expiresAt|modules|maxUsers|mfa)/.test(p) ? 2 : 3);

/** Opens a workspace in four short steps, for a company that is already known or a new one. */
export function CreateWorkspace({ k }: { k: SideKey }) {
  const w = WORDS[k], { data: c, error } = useApi<Choices>(`/external/${k}/choices`), router = useRouter(), toast = useToast();
  const [step, setStep] = useState(0), [mode, setMode] = useState<"known" | "new">("known"), [find, setFind] = useState(""), [busy, setBusy] = useState(false), [bad, setBad] = useState<Record<string, string>>({}), [done, setDone] = useState<(Credentials & { id: string; code: string }) | null>(null), [twin, setTwin] = useState<string | null>(null);
  const [f, setF] = useState({ companyId: "", companyName: "", country: "", city: "", address: "", industry: "", specializations: [] as string[], name: "", contactName: "", contactEmail: "", contactPhone: "", managerId: "", startsAt: "", expiresAt: "", modules: null as string[] | null, needsApproval: true, maxUsers: "10", mfa: "OPTIONAL", username: "", preset: "OWNER", permissions: null as string[] | null, way: "generate" as "generate" | "own", password: "", again: "", invite: true, suspended: false });
  const set = (p: Partial<typeof f>) => { setF((x) => ({ ...x, ...p })); setBad((b) => Object.fromEntries(Object.entries(b).filter(([key]) => !(key in p)))); };
  if (!c) return error ? <Empty title="This page could not be opened" text={errorText(error)} action={<Link href={`${APP}/external/${k}`}><Button variant="outline">Back to the list</Button></Link>} /> : <div className="space-y-5"><Skeleton className="h-32" /><Skeleton className="h-96" /></div>;
  const modules = f.modules ?? c.modules.map((m) => m.key), permissions = f.permissions ?? c.presets.find((p) => p.key === f.preset)!.permissions, chosen = c.companies.find((x) => x.id === f.companyId), company = mode === "known" ? chosen?.name ?? "" : f.companyName;
  const choose = (x: Company) => { set({ companyId: x.id, name: f.name && f.name !== `${chosen?.name ?? ""} workspace` ? f.name : `${x.name} workspace`, contactName: x.contact?.name ?? "", contactEmail: x.contact?.email ?? "", contactPhone: x.contact?.phone ?? "", country: x.country ?? "" }); };
  const check = (s: number) => {
    const e: Record<string, string> = {};
    if (s === 0) { if (mode === "known" && !f.companyId) e.companyId = `Choose a ${w.company}`; if (mode === "new" && f.companyName.trim().length < 2) e.companyName = "Enter the company name"; }
    if (s === 1) { if (f.name.trim().length < 2) e.name = "Give the workspace a name"; if (f.contactName.trim().length < 2) e.contactName = "Enter the contact person"; if (!/^\S+@\S+\.\S+$/.test(f.contactEmail.trim())) e.contactEmail = "Enter a valid e-mail"; }
    if (s === 2) { if (f.startsAt && f.expiresAt && f.expiresAt < f.startsAt) e.expiresAt = "The expiry date must be after the activation date"; if (!modules.length) e.modules = "Switch on at least one part"; if (!(Number(f.maxUsers) >= 1 && Number(f.maxUsers) <= 200)) e.maxUsers = "Between 1 and 200"; }
    if (s === 3) { if (!EXT_USERNAME.test(f.username)) e.username = "Use 3 to 40 small letters, numbers, dots, dashes or underscores"; if (f.way === "own") { if (!f.password) e.password = "Enter a password"; else if (f.password !== f.again) e.again = "The passwords are different"; } }
    setBad(e); return !Object.keys(e).length;
  };
  const go = (s: number) => { setStep(s); window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" }); };
  const next = () => { if (!check(step)) return; if (step === 0 && mode === "new" && (!f.name || / workspace$/.test(f.name))) set({ name: `${f.companyName.trim()} workspace` }); if (step === 1 && !f.username) set({ username: suggestUsername(f.contactName) }); go(step + 1); };
  const save = async (confirmDuplicate = false) => {
    if (!check(3)) return; setBusy(true); setTwin(null);
    try {
      const r = await post<Credentials & { id: string; code: string }>(`/external/${k}/workspaces`, {
        ...(mode === "known" ? { companyId: f.companyId } : { company: { name: f.companyName, country: f.country || null, city: f.city, address: f.address, industry: f.industry, specializations: f.specializations }, confirmDuplicate }),
        name: f.name, contactName: f.contactName, contactEmail: f.contactEmail, contactPhone: f.contactPhone, managerId: f.managerId || null, startsAt: dayStart(f.startsAt), expiresAt: dayEnd(f.expiresAt), modules, needsApproval: f.needsApproval, maxUsers: Number(f.maxUsers), mfa: f.mfa, suspended: f.suspended,
        person: { username: f.username, preset: f.preset, permissions, ...(f.way === "generate" ? { generate: true } : { password: f.password }) }, invite: f.invite && !f.suspended,
      }); setF((x) => ({ ...x, password: "", again: "" })); setDone(r); window.scrollTo({ top: 0 });
    } catch (e) {
      const fields = e instanceof ApiError ? Object.fromEntries(e.fields.map((x) => [x.path.replace(/^person\./, "").replace(/^company\.name$/, "companyName"), x.message])) : {}; setBad(fields); const first = Object.keys(fields)[0]; if (first) go(STEP_OF(first));
      if (e instanceof ApiError && e.status === 409 && mode === "new" && !first) setTwin(errorText(e)); else toast({ tone: "bad", text: errorText(e) });
    }
    setBusy(false);
  };
  if (done) return <div className="mx-auto max-w-3xl space-y-5"><Head side={k} title={<span className="flex items-center gap-3"><CheckCircle2 aria-hidden className="size-8 shrink-0" />The workspace is ready</span>} text={<><b data-no-translate>{company}</b> <span>has the workspace</span> <b data-no-translate>{done.code}</b>.</>} /><section className="xw-panel p-5 sm:p-6"><h2 className="mb-4 text-lg font-extrabold">What the first person needs to sign in</h2><CredentialRows c={done} typed={f.way === "own"} /><div className="mt-5 flex flex-wrap gap-2"><Button onClick={() => router.push(`${APP}/external/${k}/${done.id}`)}>Open the workspace</Button><Link href={`${APP}/external/${k}`}><Button variant="outline">Back to the list</Button></Link></div></section></div>;
  const list = c.companies.filter((x) => `${x.name} ${x.code}`.toLowerCase().includes(find.trim().toLowerCase()));
  return (
    <div className="space-y-5">
      <Link href={`${APP}/external/${k}`} className="inline-flex items-center gap-1.5 text-sm muted hover:text-(--text)"><ArrowLeft aria-hidden className="size-4 rtl:rotate-180" /><span>{w.title}</span></Link>
      <Head side={k} title={w.create} text="The company gets an address of its own, and the first person gets an account. Everything can be changed later." />
      <nav aria-label="Steps" className="xw-panel grid grid-cols-4 gap-2 p-3 sm:p-4">{STEPS.map((s, i) => <button key={s} type="button" disabled={i > step} aria-current={i === step ? "step" : undefined} onClick={() => go(i)} className={cx("min-w-0 text-start text-xs font-bold sm:text-sm", i > step && "muted")}><span aria-hidden className={cx("mb-2 block h-1.5 rounded-full transition-colors", i <= step ? "bg-(--accent)" : "bg-(--border)")} /><span className="flex items-center gap-1">{i < step && <Check aria-hidden className="size-3.5 shrink-0 text-(--ok)" />}<span className="min-w-0 break-words">{s}</span></span></button>)}</nav>

      {step === 0 && <FormSection icon={Building2} title="Which company?" text="A company you already work with keeps its record. Nothing is entered twice." cols={1}>
        <div className="grid gap-3 sm:grid-cols-2"><button type="button" className="xw-way" aria-pressed={mode === "known"} onClick={() => setMode("known")}><Search aria-hidden className="size-5 shrink-0 text-(--accent)" /><span className="min-w-0"><b className="block">Existing {w.company}</b><span className="text-xs muted">Choose from your list</span></span></button><button type="button" className="xw-way" aria-pressed={mode === "new"} onClick={() => setMode("new")}><Plus aria-hidden className="size-5 shrink-0 text-(--accent)" /><span className="min-w-0"><b className="block">New {w.company}</b><span className="text-xs muted">It is added to your list as well</span></span></button></div>
        {mode === "known" ? <div className="space-y-3"><Field label={k === "clients" ? "Find the client" : "Find the vendor"} error={bad.companyId}><Input value={find} placeholder="Name or number" onChange={(e) => setFind(e.target.value)} /></Field>{!list.length ? <p className="py-4 text-center text-sm muted">{c.companies.length ? "No company fits." : "Every company in your list has a workspace already. Choose “New” to add one."}</p> : <ul className="scroll-thin grid max-h-96 gap-2 overflow-y-auto p-0.5 sm:grid-cols-2">{list.slice(0, 60).map((x) => <li key={x.id} className="min-w-0"><button type="button" aria-pressed={f.companyId === x.id} className="xw-way !p-3" onClick={() => choose(x)}><CompanyMark id={x.id} name={x.name} className="size-9" /><span className="min-w-0 flex-1"><b className="block break-words text-sm" data-no-translate>{x.name}</b><span className="block text-xs muted" data-no-translate>{x.code}{x.contact ? `, ${x.contact.name}` : ""}</span></span>{f.companyId === x.id && <Check aria-hidden className="size-5 shrink-0 text-(--accent)" />}</button></li>)}</ul>}{list.length > 60 && <p className="text-xs muted">The first 60 are shown. Type a name to find the others.</p>}</div>
          : <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Company name" required error={bad.companyName} className="sm:col-span-2"><Input value={f.companyName} maxLength={200} onChange={(e) => set({ companyName: e.target.value })} /></Field>
            <Field label="Country" error={bad.country}><Select value={f.country} onChange={(e) => set({ country: e.target.value })}><option value="">Choose a country</option>{COUNTRY_LIST.map((x) => <option key={x.code} value={x.code}>{x.name}</option>)}</Select></Field><Field label="City"><Input value={f.city} maxLength={200} onChange={(e) => set({ city: e.target.value })} /></Field>
            <Field label="Address" className="sm:col-span-2"><Textarea rows={2} className="!min-h-16" maxLength={1000} value={f.address} onChange={(e) => set({ address: e.target.value })} /></Field>
            <Field label={k === "clients" ? "Industry" : "Vendor category"}><Picker label={k === "clients" ? "Industry" : "Vendor category"} options={opts(k === "clients" ? [...INDUSTRIES] : ["Panel provider", "Field agency", "Translation", "Programming and hosting", "Data processing", "Recruitment", "Transcription", "Other services"])} value={f.industry ? [f.industry] : []} onChange={(v) => set({ industry: v[0] ?? "" })} /></Field>
            {k === "vendors" && <Field label="Specialisation" hint="Several are possible, separated by commas"><Input value={f.specializations.join(", ")} onChange={(e) => set({ specializations: e.target.value.split(/,\s*/) })} onBlur={() => set({ specializations: f.specializations.map((x) => x.trim()).filter(Boolean).slice(0, 30) })} /></Field>}
          </div>}
      </FormSection>}

      {step === 1 && <FormSection icon={UserRound} title="Workspace and contact" text="The contact person gets the first account." cols={2} tone="people">
        <Field label="Workspace name" required error={bad.name}><Input value={f.name} maxLength={120} onChange={(e) => set({ name: e.target.value })} /></Field><Field label={w.manager} error={bad.managerId} hint={k === "clients" ? "New requests of this client go to this person" : "This person looks after the vendor"}><Select value={f.managerId} onChange={(e) => set({ managerId: e.target.value })}><option value="">Nobody yet</option>{c.managers.map((m) => <option key={m.id} value={m.id} data-no-translate>{m.title ? `${m.name}, ${m.title}` : m.name}</option>)}</Select></Field>
        <Field label="Primary contact person" required error={bad.contactName}><Input value={f.contactName} maxLength={120} autoComplete="off" onChange={(e) => set({ contactName: e.target.value })} /></Field><Field label="E-mail address" required error={bad.contactEmail}><Input type="email" value={f.contactEmail} maxLength={200} autoComplete="off" onChange={(e) => set({ contactEmail: e.target.value })} /></Field>
        <Field label="Phone number" error={bad.contactPhone}><PhoneInput value={f.contactPhone} country={f.country || null} onChange={(v) => set({ contactPhone: v })} /></Field>
      </FormSection>}

      {step === 2 && <><FormSection icon={ListChecks} title="What the workspace offers" text="A part that is off is closed for everybody in the workspace." cols={2} tone="skills">{bad.modules && <p role="alert" className="text-sm text-(--bad) sm:col-span-2">{bad.modules}</p>}<ModuleList list={c.modules} on={modules} onChange={(v) => set({ modules: v })} /></FormSection>
        <FormSection icon={CalendarDays} title="Dates and rules" cols={2} tone="time"><DatesAndRules k={k} f={f} set={set} bad={bad} mfa={c.mfa} /><div className="sm:col-span-2"><ToggleRow label="Create it closed. I open it later." checked={f.suspended} onChange={(v) => set({ suspended: v })} /></div></FormSection></>}

      {step === 3 && <><FormSection icon={KeyRound} title="The first account" text="Each person has an account of their own. Colleagues can be added later." cols={2} tone="rules">
        <Field label="Username" required error={bad.username}><Input value={f.username} maxLength={40} autoComplete="off" spellCheck={false} onChange={(e) => set({ username: e.target.value.toLowerCase().replace(/\s/g, "") })} /></Field><div className="hidden sm:block" />
        <PasswordChoice way={f.way} password={f.password} again={f.again} bad={bad} set={set} />
        <div className="sm:col-span-2"><ToggleRow label="Send an invitation by e-mail" checked={f.invite && !f.suspended} disabled={f.suspended} onChange={(v) => set({ invite: v })} /><p className="mt-1.5 text-xs muted">It has the login address, the username and a one-time link to choose a password. The password itself is never sent.</p></div>
      </FormSection><FormSection icon={ListChecks} title="What this person may do" cols={1} tone="skills"><PermissionPicker sets={c} modules={modules} preset={f.preset} permissions={permissions} onChange={(preset, p) => set({ preset, permissions: p })} /></FormSection></>}

      {twin && <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border border-(--warn) p-4 text-sm"><AlertTriangle aria-hidden className="size-5 shrink-0 text-(--warn)" /><span className="min-w-0 flex-1 basis-60">{twin}</span><Button size="sm" variant="outline" onClick={() => { setTwin(null); setMode("known"); go(0); }}>Choose the existing company</Button><Button size="sm" loading={busy} onClick={() => void save(true)}>Create it anyway</Button></div>}
      <div className="flex flex-wrap items-center justify-between gap-3">{step ? <Button variant="ghost" icon={<ArrowLeft className="size-4 rtl:rotate-180" />} onClick={() => go(step - 1)}>Back</Button> : <Link href={`${APP}/external/${k}`}><Button variant="ghost">Cancel</Button></Link>}{step < 3 ? <Button icon={<ArrowRight className="size-4 rtl:rotate-180" />} onClick={next}>Continue</Button> : <Button loading={busy} onClick={() => void save()}>{w.create}</Button>}</div>
    </div>
  );
}

export function ModuleList({ list, on, onChange }: { list: { key: string; name: string; text: string }[]; on: string[]; onChange: (v: string[]) => void }) {
  return <>{list.map((m) => <div key={m.key} className={cx("flex min-w-0 items-start gap-3 rounded-2xl border p-4 transition-colors", on.includes(m.key) && "border-(--accent)")}><div className="min-w-0 flex-1"><b className="block text-sm">{m.name}</b><p className="mt-0.5 text-xs muted">{m.text}</p></div><Toggle label={m.name} checked={on.includes(m.key)} onChange={(v) => onChange(v ? [...on, m.key] : on.filter((x) => x !== m.key))} /></div>)}</>;
}
export function DatesAndRules({ k, f, set, bad, mfa }: { k: SideKey; f: { startsAt: string; expiresAt: string; maxUsers: string; mfa: string; needsApproval: boolean }; set: (p: { startsAt?: string; expiresAt?: string; maxUsers?: string; mfa?: string; needsApproval?: boolean }) => void; bad: Record<string, string>; mfa: Record<string, string> }) {
  return <>
    <Field label="Activation date" optional error={bad.startsAt} hint="Empty: it opens at once"><Input type="date" value={f.startsAt} onChange={(e) => set({ startsAt: e.target.value })} /></Field><Field label="Expiry date" optional error={bad.expiresAt} hint="Empty: it stays open"><Input type="date" value={f.expiresAt} min={f.startsAt || undefined} onChange={(e) => set({ expiresAt: e.target.value })} /></Field>
    <Field label="Accounts at most" error={bad.maxUsers}><Input type="number" inputMode="numeric" min={1} max={200} value={f.maxUsers} onChange={(e) => set({ maxUsers: e.target.value })} /></Field><Field label="Second factor at sign-in" hint="A code from an authenticator app"><Select value={f.mfa} onChange={(e) => set({ mfa: e.target.value })}>{Object.entries(mfa).map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field>
    <div className="sm:col-span-2"><ToggleRow label={k === "clients" ? "A Bid Manager approves quotations before they appear here" : "A Bid Manager approves requests before they are sent here"} checked={f.needsApproval} onChange={(v) => set({ needsApproval: v })} /></div></>;
}
export function PasswordChoice({ way, password, again, bad, set }: { way: "generate" | "own"; password: string; again: string; bad: Record<string, string>; set: (p: { way?: "generate" | "own"; password?: string; again?: string }) => void }) {
  return <>
    <div className="grid gap-3 sm:col-span-2 sm:grid-cols-2"><button type="button" className="xw-way" aria-pressed={way === "generate"} onClick={() => set({ way: "generate" })}><KeyRound aria-hidden className="size-5 shrink-0 text-(--accent)" /><span className="min-w-0"><b className="block">Generate a secure password</b><span className="text-xs muted">You see it once, right after saving</span></span></button><button type="button" className="xw-way" aria-pressed={way === "own"} onClick={() => set({ way: "own" })}><UserRound aria-hidden className="size-5 shrink-0 text-(--accent)" /><span className="min-w-0"><b className="block">Enter a password</b><span className="text-xs muted">It must be changed at the first sign-in</span></span></button></div>
    {way === "own" && <><Field label="Password" required error={bad.password} hint="At least 12 characters with upper and lower case letters, a number and a symbol"><Input type="password" autoComplete="new-password" value={password} onChange={(e) => set({ password: e.target.value })} /></Field><Field label="Confirm password" required error={bad.again}><Input type="password" autoComplete="new-password" value={again} onChange={(e) => set({ again: e.target.value })} /></Field></>}</>;
}
