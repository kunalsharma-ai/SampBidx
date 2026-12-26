"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion, Reorder, useDragControls } from "motion/react";
import { Check, ChevronDown, ChevronUp, Eye, EyeOff, Globe, GripVertical, ImageOff, KeyRound, LayoutTemplate, ListOrdered, Lock, Smile, UserRound, Users, type LucideIcon } from "lucide-react";
import { ABOUT_PARTS, ageOn, dobProblem, FIELD_LABEL, GENDERS, LIST_SECTIONS, plainOf, PROFILE_BANNERS, PROFILE_CARDS, PROFILE_LAYOUTS, PROFILE_THEMES, profileCompletion, SECTION_LABEL, SHARE, viewProfile, type ListSection, type PrivateField, type ProfileAccount, type ProfileData, type ProfileSection, type Share, type Viewer } from "@sampbidx/core";
import { Button, Field, Input, Modal, PageHeader, Select, Skeleton, errorText, useToast } from "@/components/ui";
import { Failed } from "@/components/features/ops/Work";
import { COUNTRY_OPTIONS, Picker } from "@/components/features/ops/bits";
import { MasterOne, PlaceOne } from "@/components/features/MasterPick";
import { PhoneInput } from "@/components/features/PhoneInput";
import { api, ApiError, post, put } from "@/lib/api";
import { useApi, useMe } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { useMyPresence } from "@/lib/presence";
import { Banner, themeVars } from "./Banner";
import { CropDialog, type PictureKind } from "./Crop";
import { ListEditor, SkillsEditor } from "./Entries";
import { ProfileLayout, SECTION_ICON, SHARE_LABEL, type LivePresence } from "./ProfileView";
import { RichEditor, RichText } from "./Rich";
import { StatusDialog } from "./Status";

interface Mine { account: ProfileAccount; profile: ProfileData; version: number; completion: { percent: number }; updatedAt: string | null }
type Draft = { name: string; title: string; department: string; profile: ProfileData };
type Tab = "personal" | "about" | "skills" | ListSection | "look" | "sharing";
const TABS: { key: Tab; label: string; icon: LucideIcon }[] = [
  { key: "personal", label: "Personal information", icon: UserRound }, { key: "about", label: SECTION_LABEL.about, icon: SECTION_ICON.about }, { key: "skills", label: SECTION_LABEL.skills, icon: SECTION_ICON.skills },
  ...LIST_SECTIONS.map((k) => ({ key: k as Tab, label: SECTION_LABEL[k], icon: SECTION_ICON[k] })),
  { key: "look", label: "Design", icon: LayoutTemplate }, { key: "sharing", label: "Sections and privacy", icon: ListOrdered },
];
const HELP: Partial<Record<Tab, string>> = { personal: "Private until you share it. Choose beside each line who may see it.", about: "Introduce yourself. The text appears below as others will read it.", skills: "Show what you are good at.", look: "Colours, background and layout of your profile. They change nothing else in the application.", sharing: "Move sections, hide them, and choose who sees them." };
const draftOf = (d: Mine): Draft => ({ name: d.account.name, title: d.account.title ?? "", department: d.account.department ?? "", profile: d.profile });
const SHARE_ICON: Record<Share, LucideIcon> = { ME: Lock, TEAM: Users, ORG: Globe };

function ShareSelect({ value, onChange, label }: { value: Share; onChange: (s: Share) => void; label: string }) {
  const I = SHARE_ICON[value];
  return <span className="relative inline-flex shrink-0 items-center"><I aria-hidden className={cx("pointer-events-none absolute start-2.5 size-3.5", value === "ME" ? "muted" : "text-(--accent)")} /><select aria-label={`Who sees: ${label}`} value={value} onChange={(e) => onChange(e.target.value as Share)} className="h-8 cursor-pointer appearance-none rounded-full border bg-(--surface-solid) ps-8 pe-3 text-xs font-semibold">{SHARE.map((s) => <option key={s} value={s}>{SHARE_LABEL[s]}</option>)}</select></span>;
}

/** My Profile: a draft that nobody sees until it is published. */
export function MyProfile({ base }: { base: string }) {
  const { data: d, error, mutate } = useApi<Mine>("/profile", { revalidateIfStale: true }); const { data: me, mutate: mMe } = useMe(); const { data: live } = useMyPresence(); const toast = useToast();
  const [draft, setDraft] = useState<Draft | null>(null); const [version, setVersion] = useState(-1); const [tab, setTab] = useState<Tab>("personal"); const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false); const [preview, setPreview] = useState(false); const [status, setStatus] = useState(false); const [crop, setCrop] = useState<PictureKind | null>(null); const [contact, setContact] = useState<"email" | "phone" | null>(null); const panel = useRef<HTMLDivElement>(null);
  const saved = useMemo(() => (d ? draftOf(d) : null), [d]); const dirty = !!draft && !!saved && JSON.stringify(draft) !== JSON.stringify(saved);
  // Taken over from the server the first time, and later only while there is nothing unpublished here.
  useEffect(() => { if (d && (!draft || (!dirty && version !== d.version))) { setDraft(draftOf(d)); setVersion(d.version); } }, [d, draft, dirty, version]);
  useEffect(() => { if (!dirty) return; const f = (e: BeforeUnloadEvent) => e.preventDefault(); window.addEventListener("beforeunload", f); return () => window.removeEventListener("beforeunload", f); }, [dirty]);
  // Links inside the application do not close the page, so the browser would not ask.
  useEffect(() => {
    if (!dirty) return;
    const f = (e: MouseEvent) => { const a = (e.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null; if (!a || a.target === "_blank" || e.metaKey || e.ctrlKey || a.origin !== location.origin || a.pathname === location.pathname) return; e.preventDefault(); e.stopPropagation(); setLeaving(a.pathname + a.search); };
    document.addEventListener("click", f, true); return () => document.removeEventListener("click", f, true);
  }, [dirty]);
  const [leaving, setLeaving] = useState<string | null>(null);
  if (error && !d) return <Failed e={error} />;
  if (!d || !draft || !saved) return <Skeleton className="h-[40rem]" />;

  const p = draft.profile; const account: ProfileAccount = { ...d.account, name: draft.name, title: draft.title || null, department: draft.department || null }; const done = profileCompletion(p, account);
  const set = (x: Partial<ProfileData>) => setDraft({ ...draft, profile: { ...p, ...x } }); const see = (k: keyof ProfileData["visibility"], v: Share) => set({ visibility: { ...p.visibility, [k]: v } });
  const go = (t: Tab) => { setTab(t); setTimeout(() => panel.current?.scrollIntoView({ block: "start", behavior: "smooth" }), 30); };
  const refresh = async () => { await mutate(); await mMe(); };
  const problems = (): Record<string, string> => { const e: Record<string, string> = {}; if (draft.name.trim().length < 2) e.name = "Enter your full name"; const b = dobProblem(p.dob); if (b) e.dob = b; for (const x of ABOUT_PARTS) if (plainOf(p.about[x.key]).length > x.max) e[`about.${x.key}`] = `Use at most ${x.max} characters`; return e; };
  const publish = async (): Promise<boolean> => {
    const e = problems(); setErrors(e); if (Object.keys(e).length) { setPreview(false); go(Object.keys(e)[0].startsWith("about") ? "about" : "personal"); toast({ tone: "bad", text: Object.values(e)[0] }); return false; }
    setBusy(true);
    try { const r = await put<Mine>("/profile", { version, name: draft.name, title: draft.title || null, department: draft.department || null, profile: p }); setDraft(draftOf(r)); setVersion(r.version); await mutate(r, { revalidate: false }); await mMe(); setPreview(false); toast({ tone: "ok", text: "Your profile is published" }); return true; }
    catch (x) { if (x instanceof ApiError && x.fields.length) { setErrors(Object.fromEntries(x.fields.map((f) => [f.path, f.message]))); setPreview(false); go(x.fields[0].path.startsWith("about") ? "about" : "personal"); } toast({ tone: "bad", text: errorText(x) }); return false; }
    finally { setBusy(false); }
  };
  const discard = () => { setDraft(saved); setVersion(d.version); setErrors({}); };
  const remove = async (kind: PictureKind) => { try { await api(`/profile/picture/${kind}`, { method: "DELETE" }); await refresh(); toast({ tone: "ok", text: "Picture removed" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const presence: LivePresence | null = live ? { status: live.status, since: live.since, mood: live.mood, message: live.message, lastActiveAt: null } : null;
  const org = me?.level !== "console"; const cur = TABS.find((t) => t.key === tab)!; const next = done.steps.filter((s) => !s.done);

  return (
    <div className="space-y-5 pb-24">
      <PageHeader title="My Profile" subtitle="How colleagues see you. Nothing changes for them until you publish." actions={<><Link href={`${base}/account`}><Button variant="ghost" icon={<KeyRound className="size-4" />}>Password and security</Button></Link><Button variant="outline" icon={<Eye className="size-4" />} onClick={() => setPreview(true)}>Preview</Button></>} />
      <Head account={account} p={p} live={presence} onPhoto={() => setCrop("photo")} onBanner={() => setCrop("banner")} onRemove={remove} onStatus={() => setStatus(true)} percent={done.percent}>
        {next.length > 0 ? <div className="flex flex-wrap gap-1.5">{next.slice(0, 4).map((s) => <button key={s.key} type="button" onClick={() => (s.at === "photo" ? setCrop("photo") : s.key === "phone" ? (go("personal"), setContact("phone")) : go(s.at as Tab))} className="rounded-full border bg-(--surface-solid) px-2.5 py-1 text-xs font-semibold hover:border-(--accent) hover:text-(--accent)"><span>{s.label}</span> <span className="muted tabular-nums">+{s.points}</span></button>)}</div> : <p className="text-sm font-semibold text-(--ok)">Your profile is complete.</p>}
      </Head>
      <div className="grid items-start gap-5 lg:grid-cols-[250px_1fr]">
        <nav aria-label="Parts of the profile" className="card scroll-none flex gap-1 overflow-x-auto p-2 lg:sticky lg:top-20 lg:flex-col">{TABS.map((t) => { const n = t.key === "skills" ? p.skills.length : (LIST_SECTIONS as readonly string[]).includes(t.key) ? p.lists[t.key as ListSection].length : 0; const on = tab === t.key; return <button key={t.key} type="button" aria-current={on ? "true" : undefined} onClick={() => setTab(t.key)} className={cx("relative flex shrink-0 items-center gap-2.5 rounded-xl px-3 py-2 text-start text-sm font-semibold", on ? "text-(--accent)" : "hover:bg-(--surface-2)")}>{on && <motion.span layoutId="profile-tab" className="absolute inset-0 rounded-xl bg-[color-mix(in_oklab,var(--accent)_13%,transparent)]" transition={{ type: "spring", stiffness: 420, damping: 34 }} />}<t.icon className="relative size-4 shrink-0" /><span className="relative flex-1 whitespace-nowrap lg:whitespace-normal">{t.label}</span>{n > 0 && <span className="relative text-xs tabular-nums muted">{n}</span>}</button>; })}</nav>
        <motion.section ref={panel} key={tab} initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }} className="card min-w-0 scroll-mt-20 p-5 md:p-7">
          <div className="mb-5 flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1"><h2 className="text-lg font-extrabold">{cur.label}</h2>{HELP[tab] && <p className="text-sm muted">{HELP[tab]}</p>}</div>{tab !== "personal" && tab !== "look" && tab !== "sharing" && <ShareSelect label={cur.label} value={p.visibility[tab as "about"]} onChange={(v) => see(tab as "about", v)} />}</div>
          {tab === "personal" && <Personal draft={draft} setDraft={setDraft} set={set} see={see} errors={errors} account={account} org={org} onContact={setContact} />}
          {tab === "about" && <div className="space-y-6">
            {ABOUT_PARTS.map((x) => <div key={x.key}><div className="mb-1.5 text-[0.8rem] font-semibold">{x.label}</div><RichEditor label={x.label} max={x.max} placeholder={x.hint} value={p.about[x.key]} onChange={(h) => set({ about: { ...p.about, [x.key]: h } })} />{errors[`about.${x.key}`] && <p className="text-xs text-(--bad)">{errors[`about.${x.key}`]}</p>}</div>)}
            {ABOUT_PARTS.some((x) => p.about[x.key]) && <div className="rounded-2xl border border-dashed p-5" style={themeVars(p.look.theme)}><div className="mb-3 flex items-center gap-2 text-xs font-bold uppercase tracking-wider muted"><Eye className="size-4" /><span>Live preview</span></div><div className="space-y-3">{ABOUT_PARTS.filter((x) => p.about[x.key]).map((x) => <div key={x.key}>{x.key !== "intro" && <h4 className="mb-1 text-xs font-bold uppercase tracking-wider muted">{x.label}</h4>}<RichText html={p.about[x.key]} className="text-sm" /></div>)}</div></div>}
          </div>}
          {tab === "skills" && <SkillsEditor value={p.skills} onChange={(skills) => set({ skills })} />}
          {(LIST_SECTIONS as readonly string[]).includes(tab) && <ListEditor key={tab} kind={tab as ListSection} value={p.lists[tab as ListSection]} onChange={(l) => set({ lists: { ...p.lists, [tab]: l } })} />}
          {tab === "look" && <Look p={p} set={set} photo={account.banner} onBanner={() => setCrop("banner")} />}
          {tab === "sharing" && <Sharing p={p} set={set} see={see} />}
        </motion.section>
      </div>
      <AnimatePresence>{dirty && !preview && (
        <motion.div initial={{ y: 90, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 90, opacity: 0 }} transition={{ type: "spring", stiffness: 320, damping: 30 }} className="dock-aware pointer-events-none fixed inset-x-0 bottom-20 z-40 flex justify-center px-3 md:bottom-6">
          <div role="region" aria-label="Unpublished changes" className="card pointer-events-auto flex flex-wrap items-center justify-center gap-2 bg-(--surface-solid)! px-4 py-2.5 shadow-2xl"><span className="flex w-full items-center justify-center gap-2 text-sm font-bold sm:me-2 sm:w-auto"><span className="pulse-dot size-2 rounded-full bg-(--warn)" /><span>Unpublished changes</span></span><Button size="sm" variant="ghost" onClick={discard}>Discard</Button><Button size="sm" variant="outline" onClick={() => setPreview(true)}>Preview</Button><Button size="sm" loading={busy} onClick={publish}>Publish</Button></div>
        </motion.div>)}</AnimatePresence>
      {preview && <Preview p={p} account={account} live={presence} org={org} dirty={dirty} busy={busy} onClose={() => setPreview(false)} onPublish={publish} />}
      {crop && <CropDialog kind={crop} onClose={() => setCrop(null)} onSaved={() => void refresh()} />}
      <StatusDialog open={status} onClose={() => setStatus(false)} />
      {contact === "email" && <EmailDialog now={d.account.email} onClose={() => setContact(null)} onDone={refresh} />}
      {contact === "phone" && <PhoneDialog now={d.account.phone ?? ""} country={p.country} onClose={() => setContact(null)} onDone={refresh} />}
      <Leave to={leaving} busy={busy} onStay={() => setLeaving(null)} onPublish={publish} />
    </div>
  );
}

function Leave({ to, busy, onStay, onPublish }: { to: string | null; busy: boolean; onStay: () => void; onPublish: () => Promise<boolean> }) {
  const router = useRouter(); const go = () => { if (to) router.push(to); };
  return <Modal open={to !== null} onClose={onStay} title="Leave without publishing?" footer={<><Button variant="ghost" className="me-auto" onClick={onStay}>Stay here</Button><Button variant="outline" onClick={go}>Leave</Button><Button loading={busy} onClick={async () => { if (await onPublish()) go(); else onStay(); }}>Publish and leave</Button></>}><p className="text-sm muted">Your changes are not published yet and would be lost.</p></Modal>;
}

function Head({ account, p, live, onPhoto, onBanner, onRemove, onStatus, percent, children }: { account: ProfileAccount; p: ProfileData; live: LivePresence | null; onPhoto: () => void; onBanner: () => void; onRemove: (k: PictureKind) => void; onStatus: () => void; percent: number; children: ReactNode }) {
  const v = { ...viewProfile(p, account, "SELF"), order: [] }; const r = 26, c = 2 * Math.PI * r;
  return (
    <div>
      <ProfileLayout v={{ ...v, look: { ...v.look, layout: v.look.layout === "timeline" ? "classic" : v.look.layout } }} live={live} onPhoto={onPhoto} onBanner={onBanner} actions={<><Button size="sm" variant="outline" icon={<Smile className="size-4" />} onClick={onStatus}>Status and mood</Button>{account.photo && <Button size="sm" variant="ghost" icon={<ImageOff className="size-3.5" />} onClick={() => onRemove("photo")}>Remove picture</Button>}{account.banner && <Button size="sm" variant="ghost" icon={<ImageOff className="size-3.5" />} onClick={() => onRemove("banner")}>Remove banner</Button>}</>} />
      <div className="card mt-4 flex flex-wrap items-center gap-4 p-4">
        <span className="relative grid size-16 shrink-0 place-items-center" role="img" aria-label={`${percent}%`}><svg viewBox="0 0 64 64" className="absolute inset-0 -rotate-90" aria-hidden><circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" stroke="color-mix(in oklab, currentColor 12%, transparent)" /><motion.circle cx="32" cy="32" r={r} fill="none" strokeWidth="6" strokeLinecap="round" stroke={percent === 100 ? "var(--ok)" : "var(--accent)"} strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - percent / 100) }} transition={{ type: "spring", stiffness: 70, damping: 18 }} /></svg><b className="text-sm tabular-nums">{percent}%</b></span>
        <div className="min-w-0 flex-1 basis-60"><h2 className="mb-1.5 font-bold">Profile completion</h2>{children}</div>
      </div>
    </div>
  );
}

function Personal({ draft, setDraft, set, see, errors, account, org, onContact }: { draft: Draft; setDraft: (d: Draft) => void; set: (p: Partial<ProfileData>) => void; see: (k: PrivateField | "lastActive", v: Share) => void; errors: Record<string, string>; account: ProfileAccount; org: boolean; onContact: (k: "email" | "phone") => void }) {
  const p = draft.profile; const age = dobProblem(p.dob) ? null : ageOn(p.dob);
  const row = (k: PrivateField, body: ReactNode, error?: string, hint?: string) => <div className="min-w-0"><div className="mb-1.5 flex min-h-8 items-center justify-between gap-2"><span className="text-[0.8rem] font-semibold">{FIELD_LABEL[k]}</span><ShareSelect label={FIELD_LABEL[k]} value={p.visibility[k]} onChange={(v) => see(k, v)} /></div>{body}{error ? <p className="mt-1 text-xs text-(--bad)">{error}</p> : hint && <p className="mt-1 text-xs muted">{hint}</p>}</div>;
  const fixed = (v: string | null, button?: ReactNode) => <div className="flex min-h-11 items-center gap-2 rounded-(--radius-sm) border bg-(--surface-2) px-3 text-sm"><span className="min-w-0 flex-1 truncate" data-no-translate>{v || "–"}</span>{button}</div>;
  const head = (t: string, s: string) => <div className="border-t pt-5 first:border-0 first:pt-0"><h3 className="font-bold">{t}</h3><p className="text-xs muted">{s}</p></div>;
  const grid = "grid gap-x-5 gap-y-4 sm:grid-cols-2";
  return (
    <div className="space-y-5">
      {head("At work", "Colleagues always see these.")}
      <div className={grid}>
        <Field label="Full name" error={errors.name}><Input value={draft.name} maxLength={120} autoComplete="name" onChange={(e) => setDraft({ ...draft, name: e.target.value })} /></Field>
        <Field label="Display name" hint="Shown on your profile instead of the full name"><Input value={p.displayName} maxLength={60} onChange={(e) => set({ displayName: e.target.value })} /></Field>
        <Field label="Headline" className="sm:col-span-2" hint={`${p.headline.length} / 140`}><Input value={p.headline} maxLength={140} placeholder="One line that says what you do" onChange={(e) => set({ headline: e.target.value })} /></Field>
        {org ? <><div><div className="mb-1.5 text-[0.8rem] font-semibold">Designation</div><MasterOne list="designations" label="Designation" department={draft.department || undefined} value={draft.title} onChange={(title) => setDraft({ ...draft, title })} /></div><div><div className="mb-1.5 text-[0.8rem] font-semibold">Department</div><MasterOne list="departments" label="Department" value={draft.department} onChange={(department) => setDraft({ ...draft, department })} /></div></>
          : <><Field label="Designation"><Input value={draft.title} maxLength={80} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field><Field label="Department"><Input value={draft.department} maxLength={80} onChange={(e) => setDraft({ ...draft, department: e.target.value })} /></Field></>}
        {org && <><div><div className="mb-1.5 text-[0.8rem] font-semibold">Team</div>{fixed(account.team?.name ?? null)}<p className="mt-1 text-xs muted">Set by your administrator</p></div>{row("employeeCode", fixed(account.employeeCode), undefined, "Set by your administrator")}</>}
      </div>
      {head("Contact", "Changing these needs your password.")}
      <div className={grid}>
        {row("email", fixed(account.email, <Button size="sm" variant="outline" onClick={() => onContact("email")}>Change</Button>), undefined, "You also sign in with it")}
        {row("phone", fixed(account.phone, <Button size="sm" variant="outline" onClick={() => onContact("phone")}>{account.phone ? "Change" : "Add"}</Button>))}
        {row("altPhone", <PhoneInput value={p.altPhone} country={p.country || undefined} onChange={(altPhone) => set({ altPhone })} />)}
      </div>
      {head("About you", "Stored encrypted. Only you see what you do not share.")}
      <div className={grid}>
        {row("dob", <Input type="date" value={p.dob} max={new Date().toISOString().slice(0, 10)} min="1915-01-01" autoComplete="bday" onChange={(e) => set({ dob: e.target.value })} aria-label="Date of birth" />, errors.dob ?? (p.dob ? dobProblem(p.dob) ?? undefined : undefined))}
        {row("age", fixed(age === null ? null : String(age)), undefined, "Worked out from your date of birth")}
        {row("gender", <div className="space-y-2"><Select aria-label="Gender" value={p.gender} onChange={(e) => set({ gender: e.target.value })}><option value="">Not given</option>{GENDERS.map((g) => <option key={g}>{g}</option>)}</Select>{p.gender === "Prefer to self-describe" && <Input aria-label="In your own words" placeholder="In your own words" maxLength={60} value={p.genderText} onChange={(e) => set({ genderText: e.target.value })} />}</div>)}
        {row("country", <Picker label="Country" options={COUNTRY_OPTIONS} value={p.country ? [p.country] : []} onChange={(v) => set({ country: v[0] ?? "", ...(v[0] !== p.country ? { state: "", city: "" } : {}) })} />)}
        {row("state", org ? <PlaceOne list="states" label="State" country={p.country || undefined} value={p.state} onChange={(v) => set({ ...(v.state !== undefined ? { state: v.state } : {}), ...(v.city !== undefined ? { city: v.city } : {}), ...(v.country ? { country: v.country } : {}) })} /> : <Input aria-label="State" maxLength={80} value={p.state} onChange={(e) => set({ state: e.target.value })} />)}
        {row("city", org ? <PlaceOne list="cities" label="City" country={p.country || undefined} state={p.state || undefined} value={p.city} onChange={(v) => set({ ...(v.city !== undefined ? { city: v.city } : {}), ...(v.state ? { state: v.state } : {}), ...(v.country ? { country: v.country } : {}) })} /> : <Input aria-label="City" maxLength={80} value={p.city} onChange={(e) => set({ city: e.target.value })} />)}
        {row("location", <Input aria-label="Current location" maxLength={120} placeholder="For example: home office, Pune" value={p.location} onChange={(e) => set({ location: e.target.value })} />)}
        <div><div className="mb-1.5 flex min-h-8 items-center justify-between gap-2"><span className="text-[0.8rem] font-semibold">{FIELD_LABEL.lastActive}</span><ShareSelect label={FIELD_LABEL.lastActive} value={p.visibility.lastActive} onChange={(v) => see("lastActive", v)} /></div><p className="text-xs muted">Who sees when you were last here while you are offline. Your status itself stays visible.</p></div>
      </div>
    </div>
  );
}

function Choice({ on, onClick, label, children, className }: { on: boolean; onClick: () => void; label: string; children: ReactNode; className?: string }) {
  return <button type="button" aria-pressed={on} onClick={onClick} className={cx("relative overflow-hidden rounded-2xl border p-2 text-start transition hover:-translate-y-0.5 hover:border-(--accent)", on && "border-(--accent) ring-2 ring-(--ring)", className)}>{children}<span className="mt-2 flex items-center justify-between gap-1 px-1 text-xs font-bold"><span>{label}</span>{on && <Check className="size-3.5 text-(--accent)" />}</span></button>;
}
function Look({ p, set, photo, onBanner }: { p: ProfileData; set: (x: Partial<ProfileData>) => void; photo: string | null; onBanner: () => void }) {
  const look = (x: Partial<ProfileData["look"]>) => set({ look: { ...p.look, ...x } }); const h = "mb-3 text-sm font-bold"; const bar = "rounded bg-[color-mix(in_oklab,currentColor_18%,transparent)]";
  const mini: Record<string, ReactNode> = { classic: <span className="flex h-14 gap-1.5"><i className={cx(bar, "w-1/3")} /><i className="flex flex-1 flex-col gap-1.5"><i className={cx(bar, "flex-1")} /><i className={cx(bar, "flex-1")} /></i></span>, spotlight: <span className="flex h-14 flex-col items-center gap-1.5"><i className={cx(bar, "size-6 rounded-full!")} /><i className="flex w-full flex-1 gap-1.5"><i className={cx(bar, "flex-1")} /><i className={cx(bar, "w-1/3")} /></i></span>, timeline: <span className="mx-auto flex h-14 w-2/3 flex-col gap-1.5"><i className={cx(bar, "flex-1")} /><i className={cx(bar, "flex-1")} /><i className={cx(bar, "flex-1")} /></span> };
  return (
    <div className="space-y-7">
      <div><h3 className={h}>Colours</h3><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{PROFILE_THEMES.map((t) => <Choice key={t.key} label={t.name} on={p.look.theme === t.key} onClick={() => look({ theme: t.key })}><span className="block h-10 rounded-xl" style={{ background: `linear-gradient(120deg, ${t.a}, ${t.b})` }} /></Choice>)}</div></div>
      <div><h3 className={h}>Background</h3><div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{PROFILE_BANNERS.map((b) => <Choice key={b.key} label={b.name} on={p.look.banner === b.key} onClick={() => look({ banner: b.key })}><Banner look={{ theme: p.look.theme, banner: b.key }} photo={null} className="h-14 rounded-xl" /></Choice>)}</div><p className="mt-2 text-xs muted">{photo ? <>Your own banner picture covers the background. Remove it to see these.</> : <button type="button" onClick={onBanner} className="font-semibold text-(--accent) hover:underline">Use a picture of your own instead</button>}</p></div>
      <div><h3 className={h}>Layout</h3><div className="grid gap-3 sm:grid-cols-3">{PROFILE_LAYOUTS.map((l) => <Choice key={l.key} label={l.name} on={p.look.layout === l.key} onClick={() => look({ layout: l.key })}><span className="block rounded-xl bg-(--surface-2) p-2">{mini[l.key]}</span><span className="mt-2 block px-1 text-xs muted">{l.text}</span></Choice>)}</div></div>
      <div><h3 className={h}>Cards</h3><div className="grid grid-cols-3 gap-3" style={themeVars(p.look.theme)}>{PROFILE_CARDS.map((c) => <Choice key={c.key} label={c.name} on={p.look.card === c.key} onClick={() => look({ card: c.key })}><span className="block h-12 rounded-xl" style={c.key === "soft" ? { background: "var(--surface-solid)", boxShadow: "0 6px 18px -8px rgb(0 0 0 / .35)" } : c.key === "outline" ? { border: "2px solid color-mix(in oklab, var(--pa) 45%, transparent)" } : { background: "color-mix(in oklab, var(--pa) 16%, var(--surface-solid))" }} /></Choice>)}</div></div>
    </div>
  );
}

function SectionLine({ s, p, first, last, onMove, onHide, see }: { s: ProfileSection; p: ProfileData; first: boolean; last: boolean; onMove: (by: number) => void; onHide: () => void; see: (v: Share) => void }) {
  const drag = useDragControls(); const I = SECTION_ICON[s]; const hidden = p.sections.hidden.includes(s); const b = "grid size-8 place-items-center rounded-lg hover:bg-(--surface-2) disabled:opacity-30";
  return (
    <Reorder.Item value={s} dragListener={false} dragControls={drag} className={cx("flex flex-wrap items-center gap-x-2 gap-y-1 rounded-2xl border bg-(--surface-solid) p-2", hidden && "opacity-60")}>
      <span onPointerDown={(e) => drag.start(e)} aria-hidden className="grid size-8 cursor-grab touch-none place-items-center muted"><GripVertical className="size-4" /></span><I className="size-4 text-(--accent)" /><b className="min-w-0 flex-1 basis-32 text-sm">{SECTION_LABEL[s]}</b>
      {s === "personal" ? <span className="text-xs muted">Chosen line by line</span> : !hidden && <ShareSelect label={SECTION_LABEL[s]} value={p.visibility[s]} onChange={see} />}
      <span className="flex"><button type="button" aria-label="Move up" title="Move up" disabled={first} onClick={() => onMove(-1)} className={b}><ChevronUp className="size-4" /></button><button type="button" aria-label="Move down" title="Move down" disabled={last} onClick={() => onMove(1)} className={b}><ChevronDown className="size-4" /></button><button type="button" aria-pressed={hidden} aria-label={hidden ? "Show" : "Hide"} title={hidden ? "Show" : "Hide"} onClick={onHide} className={b}>{hidden ? <EyeOff className="size-4" /> : <Eye className="size-4" />}</button></span>
    </Reorder.Item>
  );
}
function Sharing({ p, set, see }: { p: ProfileData; set: (x: Partial<ProfileData>) => void; see: (k: keyof ProfileData["visibility"], v: Share) => void }) {
  const { order, hidden } = p.sections; const put_ = (o: ProfileSection[]) => set({ sections: { order: o, hidden } });
  return (
    <div className="space-y-4">
      <Reorder.Group axis="y" values={order} onReorder={put_} className="space-y-2">{order.map((s, i) => <SectionLine key={s} s={s} p={p} first={i === 0} last={i === order.length - 1} see={(v) => see(s as "about", v)} onHide={() => set({ sections: { order, hidden: hidden.includes(s) ? hidden.filter((x) => x !== s) : [...hidden, s] } })} onMove={(by) => { const n = [...order]; n.splice(i, 1); n.splice(i + by, 0, s); put_(n); }} />)}</Reorder.Group>
      <p className="text-xs muted"><b>My team</b> <span>means the people of your team and the administrators who look after it.</span> <b>Everyone</b> <span>means your organisation, never anyone outside it.</span></p>
    </div>
  );
}

function Preview({ p, account, live, org, dirty, busy, onClose, onPublish }: { p: ProfileData; account: ProfileAccount; live: LivePresence | null; org: boolean; dirty: boolean; busy: boolean; onClose: () => void; onPublish: () => Promise<boolean> }) {
  const [as, setAs] = useState<Viewer>("ORG"); const { data: mine } = useMyPresence(); const says = mine && (as === "SELF" || mine.audience === "ORG" || (as === "TEAM" && mine.audience === "TEAM"));
  const who: [Viewer, string][] = [["ORG", "Everyone"], ...(org ? [["TEAM", "My team"] as [Viewer, string]] : []), ["SELF", "Me"]];
  useEffect(() => { const k = (e: KeyboardEvent) => e.key === "Escape" && onClose(); window.addEventListener("keydown", k); const o = document.body.style.overflow; document.body.style.overflow = "hidden"; return () => { window.removeEventListener("keydown", k); document.body.style.overflow = o; }; }, [onClose]);
  return (
    <motion.div role="dialog" aria-modal="true" aria-label="Preview" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} className="scroll-thin fixed inset-0 z-[60] overflow-y-auto" style={{ background: "var(--bg)" }}>
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-3 border-b bg-(--surface-solid) px-4 py-3 md:px-8"><b className="flex items-center gap-2"><Eye className="size-4" /><span>Preview</span></b>
        <div role="group" aria-label="Seen by" className="flex items-center gap-1 rounded-full border p-1"><span className="ps-2 text-xs muted">Seen by</span>{who.map(([k, l]) => <button key={k} type="button" aria-pressed={as === k} onClick={() => setAs(k)} className={cx("rounded-full px-3 py-1 text-xs font-bold", as === k ? "bg-(--accent) text-(--accent-ink)" : "muted")}>{l}</button>)}</div>
        <div className="ms-auto flex gap-2"><Button size="sm" variant="ghost" onClick={onClose}>{dirty ? "Keep editing" : "Close"}</Button>{dirty && <Button size="sm" loading={busy} onClick={onPublish}>Publish</Button>}</div></div>
      <div className="mx-auto max-w-6xl px-4 py-6 md:px-8"><ProfileLayout key={as} v={viewProfile(p, account, as)} live={live && (says ? live : { ...live, mood: null, message: null })} /></div>
    </motion.div>
  );
}

function EmailDialog({ now, onClose, onDone }: { now: string; onClose: () => void; onDone: () => Promise<void> }) {
  const [f, setF] = useState({ email: "", password: "", code: "" }); const [sent, setSent] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState<Record<string, string>>({}); const toast = useToast();
  const run = async (fn: () => Promise<void>) => { setBusy(true); setErr({}); try { await fn(); } catch (e) { if (e instanceof ApiError && e.fields.length) setErr(Object.fromEntries(e.fields.map((x) => [x.path, x.message]))); else toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  const start = () => run(async () => { await post("/profile/email/start", { email: f.email, password: f.password }); setSent(true); });
  const confirm = () => run(async () => { await post("/profile/email/confirm", { email: f.email, code: f.code }); await onDone(); toast({ tone: "ok", text: "Your e-mail address is changed. Other devices were signed out." }); onClose(); });
  return (
    <Modal open onClose={onClose} title="Change e-mail address" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button>{sent ? <Button loading={busy} disabled={!/^\d{6}$/.test(f.code)} onClick={confirm}>Confirm</Button> : <Button loading={busy} disabled={!f.email || !f.password} onClick={start}>Send the code</Button>}</>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void (sent ? confirm() : start()); }}>
        <p className="text-sm muted"><span>Your address today:</span> <b className="text-(--text)" data-no-translate>{now}</b></p>
        {sent ? <><p className="text-sm"><span>We sent a 6-digit code to</span> <b data-no-translate>{f.email}</b></p><Field label="6-digit code" error={err.code}><Input autoFocus inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.replace(/\D/g, "") })} /></Field></>
          : <><Field label="New e-mail address" error={err.email} hint="From then on you sign in with it"><Input autoFocus type="email" autoComplete="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field><Field label="Your password" error={err.password}><Input type="password" autoComplete="current-password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field></>}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}
function PhoneDialog({ now, country, onClose, onDone }: { now: string; country: string; onClose: () => void; onDone: () => Promise<void> }) {
  const [phone, setPhone] = useState(now); const [password, setPassword] = useState(""); const [busy, setBusy] = useState(false); const [err, setErr] = useState<Record<string, string>>({}); const toast = useToast();
  const save = async () => { setBusy(true); setErr({}); try { await put("/profile/phone", { phone, password }); await onDone(); toast({ tone: "ok", text: "Your phone number is saved" }); onClose(); } catch (e) { if (e instanceof ApiError && e.fields.length) setErr(Object.fromEntries(e.fields.map((x) => [x.path, x.message]))); else toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  return (
    <Modal open onClose={onClose} title="Phone number" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!password || phone === now} onClick={save}>Save number</Button></>}>
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (password && phone !== now) void save(); }}>
        <div><div className="mb-1.5 text-[0.8rem] font-semibold">Phone number</div><PhoneInput value={phone} country={country || undefined} onChange={setPhone} invalid={!!err.phone} />{err.phone && <p className="mt-1 text-xs text-(--bad)">{err.phone}</p>}</div>
        <Field label="Your password" error={err.password} hint="It confirms that the change comes from you"><Input type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <p className="text-xs muted">Administrators cannot change a number you entered here, and see it only if you share it.</p><button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}
