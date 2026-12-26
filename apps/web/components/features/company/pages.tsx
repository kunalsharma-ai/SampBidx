"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { ArrowLeft, ArrowRight, Building2, Check, Eye, Globe2, PartyPopper, Rocket, SlidersHorizontal, SquarePen, TriangleAlert } from "lucide-react";
import { SETUP_STEPS, countryByCode, type SetupStep } from "@sampbidx/core";
import { Button, Modal, errorText, useToast } from "@/components/ui";
import { put } from "@/lib/api";
import { cx, fmtNumber } from "@/lib/format";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { BrandPreview, BrandingFields, Offices, Papers, PreferenceFields, ProfileFields, RegionalFields, SaveBar, forServer, regionalStart, useDraft, type Prefs, type PrefsDraft, type RegionalDraft } from "./forms";
import { Card, CoPage, Dial, HeroButton, Note, Num, TONE, useCompany, zoneName, type Profile, type Progress, type Regional } from "./kit";
import { FeaturesView, LoadingCo, PeopleView, PlanView } from "./views";

const useRights = () => { const { data: me } = useMe(); return { canEdit: canUse(me, "company_setup", "edit"), canAll: canUse(me, "company_setup", "full"), canLogo: canDo(me, "branding", "edit") }; };

export function ProfilePage() {
  const { data, error } = useApi<Profile>("/company/profile"); const f = useDraft<Profile>(data, "/company/profile"); const { canEdit, canLogo } = useRights(); const [look, setLook] = useState(false);
  if (!data) return <LoadingCo error={error} />;
  return (
    <CoPage icon={Building2} title="Company profile" text="One profile for the whole workspace. Quotations, e-mails, reports and the sign-in page read it from here." actions={<HeroButton icon={Eye} onClick={() => setLook(true)}>Preview</HeroButton>}>
      {!canEdit && <Note tone={TONE.electric}>You can look at the profile. A Super Admin can change it.</Note>}
      <div className="grid items-start gap-5 2xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="min-w-0 space-y-5"><BrandingFields f={f} canEdit={canEdit} canLogo={canLogo} /><ProfileFields f={f} canEdit={canEdit} /><Offices list={data.offices} country={f.value.country} canEdit={canEdit} /><Papers canEdit={canEdit} /></div>
        <aside className="grid gap-5 md:grid-cols-2 2xl:sticky 2xl:top-20 2xl:grid-cols-1"><Card title="Filled in" icon={Check} tone={TONE.ok}><div className="flex items-center gap-4"><Dial percent={data.completeness.percent} size={92} width={9} tone={TONE.ok}><b data-no-translate>{data.completeness.percent}%</b></Dial><div className="flex min-w-0 flex-wrap gap-1.5">{data.completeness.missing.length ? data.completeness.missing.map((m) => <span key={m} className="rounded-full border border-dashed px-2 py-0.5 text-xs font-semibold">{m}</span>) : <span className="text-sm font-semibold">Everything is filled in.</span>}</div></div></Card><BrandPreview p={f.value} /></aside>
      </div>
      <SaveBar f={f} disabled={!canEdit} />
      <Modal open={look} onClose={() => setLook(false)} title="Preview" text="With what is typed now, before saving"><BrandPreview p={f.value} /></Modal>
    </CoPage>
  );
}

function useRegional() { const { data, error } = useApi<Regional>("/company/regional"); const start = useMemo(() => (data ? regionalStart(data) : undefined), [data]); return { data, error, f: useDraft<RegionalDraft>(start, "/company/regional", true) }; }
export function RegionalPage() {
  const { data, error, f } = useRegional(); const { canAll } = useRights();
  if (!data) return <LoadingCo error={error} />;
  return (
    <CoPage icon={Globe2} title="Regional settings" text="Time zone, currency, dates and working time for everyone in the workspace. Times are stored in UTC and shown in your zone.">
      {!data.configured && <Note tone={TONE.warn} icon={TriangleAlert}>Not saved yet. Until then every person sees times in the zone of their own device.</Note>}
      <RegionalFields f={f} canEdit={canAll} taxes={data.taxes} /><SaveBar f={f} disabled={!canAll} confirm={!data.configured} />
    </CoPage>
  );
}

function usePreferences() { const { data, error } = useApi<Prefs>("/company/preferences"); const start = useMemo<PrefsDraft | undefined>(() => (data ? forServer(data, ["startPage", "uploads", "companyNotices"] as const) : undefined), [data]); return { data, error, f: useDraft<PrefsDraft>(start, "/company/preferences", true) }; }
/** Settings that have their own page: their value now, and the way there. */
function Elsewhere({ now }: { now: Prefs["now"] }) {
  const rows: [string, string, string, boolean?][] = [["Theme, light and dark", now.theme === "signature" || !now.theme ? "SampBidx standard" : "Own theme", "/app/studio/themes"], ["Logo and colours", now.displayName, "/app/company/profile", true], ["E-mail mailbox", now.mailbox ? "Connected" : "Not connected", "/app/settings/smtp"], ["Notification rules", "Escalations and reminders", "/app/settings/escalations"], ["Bidding rules", "Margin, discount, validity and taxes", "/app/settings/bidding"], ["Approval workflow", "Who approves what", "/app/workflows"], ["Data retention", now.retentionDays ? `${fmtNumber(now.retentionDays)} days` : "Standard", "/app/system/archive"], ["Document storage", "Used space and files", "/app/system/storage"], ["Activity tracking", "Who did what", "/app/activity"]];
  return <Card title="More workspace settings" icon={SquarePen} tone={TONE.violet} plain><div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">{rows.map(([t, v, href, raw]) => <Link key={t} href={href} className="flex items-center gap-3 rounded-2xl border p-3 transition hover:border-(--accent)"><span className="min-w-0 flex-1"><b className="block text-sm">{t}</b><span className="block text-xs muted break-words" {...(raw ? { "data-no-translate": true } : {})}>{v}</span></span><ArrowRight className="size-4 shrink-0 muted rtl:rotate-180" /></Link>)}</div></Card>;
}
export function PreferencesPage() {
  const { data, error, f } = usePreferences(); const { canAll } = useRights();
  if (!data) return <LoadingCo error={error} />;
  return <CoPage icon={SlidersHorizontal} title="Workspace preferences" text="How the workspace behaves for everyone."><PreferenceFields f={f} canEdit={canAll} /><Elsewhere now={data.now} /><SaveBar f={f} disabled={!canAll} /></CoPage>;
}

// ------------------------------------------------------------------ the guided setup
export function SetupPage() {
  const { data: s, error, mutate } = useApi<Progress>("/company/setup"); const { data: all, mutate: again } = useCompany(); const { canAll, canLogo } = useRights(); const [step, setStep] = useState<SetupStep | null>(null); const [busy, setBusy] = useState(false); const [done, setDone] = useState(false); const router = useRouter(); const toast = useToast();
  const { data: profile } = useApi<Profile>("/company/profile"); const pf = useDraft<Profile>(profile, "/company/profile"); const reg = useRegional(); const pre = usePreferences();
  const at = step ?? s?.next ?? "company"; useEffect(() => { window.scrollTo({ top: 0, behavior: "smooth" }); }, [at]);
  if (!s || !profile || !reg.data || !pre.data) return <LoadingCo error={error ?? reg.error ?? pre.error} />;
  if (!canAll) return <CoPage icon={Rocket} title="Company setup" text="A Super Admin does the setup."><Note tone={TONE.electric}>You can look at every part of Company Setup, but only people with full access can run the setup.</Note></CoPage>;
  const i = SETUP_STEPS.findIndex((x) => x.key === at); const def = SETUP_STEPS[i]; const of = (k: string) => s.steps.find((x) => x.key === k)!; const last = at === "review";
  /** Saves what is typed in this step. */
  const keep = async (force: boolean) => (at === "company" || at === "branding" ? pf.save(true) : at === "regional" ? reg.f.save(true, force && !reg.data!.configured) : at === "preferences" ? pre.f.save(true) : true);
  const run = async (fn: () => Promise<void>) => { setBusy(true); try { await fn(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  const next = () => run(async () => {
    if (!(await keep(true))) return; const to = SETUP_STEPS[i + 1].key; const n = await put<Progress>("/company/setup", { confirm: at, current: to }); await mutate(n, { revalidate: false });
    const gaps = n.steps.find((x) => x.key === at)!.missing; if (gaps.length) { toast({ tone: "bad", text: `Still needed: ${gaps.join(", ")}` }); return; } setStep(to);
  });
  const skip = () => run(async () => { const to = SETUP_STEPS[i + 1].key; await mutate(await put<Progress>("/company/setup", { current: to }), { revalidate: false }); setStep(to); });
  const later = () => run(async () => { if (!(await keep(false))) return; await put("/company/setup", { current: at }); await again(); toast({ tone: "ok", text: "Saved. You can continue at any time." }); router.push("/app/company"); });
  const finish = () => run(async () => { const n = await put<Progress>("/company/setup", { finish: true }); await mutate(n, { revalidate: false }); await again(); setDone(true); });
  if (done) return <Finished name={profile.displayName || profile.name} />;
  return (
    <CoPage icon={Rocket} title="Company setup" text="Eight short steps. You can stop at any time and continue later." actions={<div className="co-glass flex items-center gap-3 px-4 py-2"><Dial percent={s.percent} size={52} width={6} tone="#7c4dff" track="#ffffff2b"><b className="text-xs" data-no-translate>{s.percent}%</b></Dial><span className="text-sm font-bold"><span data-no-translate data-n>{s.done} / {s.total}</span> <span>steps done</span></span></div>}>
      <div className="grid items-start gap-5 xl:grid-cols-[260px_minmax(0,1fr)]">
        <nav aria-label="Steps" className="co-card p-2.5 xl:sticky xl:top-20"><ol className="flex gap-1 overflow-x-auto xl:block xl:space-y-0.5">{SETUP_STEPS.map((x, n) => { const st = of(x.key).status; return <li key={x.key} className="shrink-0"><button type="button" className="co-step" data-s={st} aria-current={x.key === at ? "step" : undefined} disabled={busy} onClick={() => void run(async () => { if (await keep(false)) setStep(x.key); })}><b>{st === "completed" ? <motion.span initial={{ scale: 0 }} animate={{ scale: 1 }}><Check className="size-4" /></motion.span> : <span data-no-translate>{n + 1}</span>}</b><span className="min-w-0"><span className="block text-sm font-bold leading-tight">{x.label}</span><span className={cx("text-xs", st === "completed" ? "text-(--ok)" : "muted")}>{st === "completed" ? "Completed" : st === "optional" ? "Optional" : "Pending"}</span></span></button></li>; })}</ol></nav>
        <div className="min-w-0 space-y-5">
          <div className="co-bar" style={{ "--tone": TONE.royal } as React.CSSProperties}><motion.span animate={{ width: `${((i + 1) / SETUP_STEPS.length) * 100}%` }} transition={{ duration: 0.5 }} /></div>
          <div><h2 className="text-xl font-extrabold">{def.label}</h2><p className="text-sm muted">{def.hint}</p></div>
          {of(at).missing.length > 0 && at !== "review" && <Note tone={TONE.warn} icon={TriangleAlert}><b>Still needed</b>: {of(at).missing.map((m, n) => <span key={m}>{n > 0 && ", "}<span>{m}</span></span>)}</Note>}
          <AnimatePresence mode="wait"><motion.div key={at} initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ duration: 0.22 }} className="space-y-5">
            {at === "company" && <><ProfileFields f={pf} canEdit short /><Offices list={profile.offices} country={pf.value.country} canEdit /></>}
            {at === "branding" && <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_300px]"><BrandingFields f={pf} canEdit canLogo={canLogo} /><BrandPreview p={pf.value} /></div>}
            {at === "regional" && <RegionalFields f={reg.f} canEdit taxes={reg.data.taxes} />}
            {at === "subscription" && <PlanView embedded />}{at === "people" && <PeopleView embedded />}{at === "features" && <FeaturesView embedded />}
            {at === "preferences" && <PreferenceFields f={pre.f} canEdit />}
            {at === "review" && all && <Review s={s} rows={{ company: [profile.name, profile.email, profile.contactName, countryByCode(profile.country)?.name], branding: [profile.logoUrl ? "Logo" : null, profile.coverUrl ? "Banner" : null, profile.accent], regional: [zoneName(all.regional), all.regional.currency, all.regional.dateFormat], subscription: [all.plan.name], people: [`${all.people.seats} / ${all.people.limits.users}`], features: [`${all.features.included + all.features.additional}`], preferences: [`${pre.data.uploads.maxMb} MB`] }} go={setStep} />}
          </motion.div></AnimatePresence>
          <div className="co-card dock-aware sticky bottom-20 z-20 flex flex-wrap items-center gap-2 p-3 md:bottom-4">
            <Button variant="ghost" disabled={!i || busy} icon={<ArrowLeft className="size-4 rtl:rotate-180" />} onClick={() => setStep(SETUP_STEPS[i - 1].key)}>Back</Button><Button variant="ghost" disabled={busy} onClick={later}>Save and continue later</Button><span className="flex-1" />
            {def.optional && of(at).status !== "completed" && <Button variant="ghost" disabled={busy} onClick={skip}>Skip</Button>}
            {last ? <Button loading={busy} icon={<PartyPopper className="size-4" />} onClick={finish}>Finish setup</Button> : <Button loading={busy} onClick={next}>Save and continue</Button>}
          </div>
        </div>
      </div>
    </CoPage>
  );
}
function Review({ s, rows, go }: { s: Progress; rows: Partial<Record<SetupStep, (string | null | undefined)[]>>; go: (k: SetupStep) => void }) {
  return <div className="grid gap-3 sm:grid-cols-2">{SETUP_STEPS.filter((x) => x.key !== "review").map((x) => { const st = s.steps.find((y) => y.key === x.key)!; const tone = st.status === "completed" ? TONE.ok : st.missing.length ? TONE.bad : TONE.warn; return <section key={x.key} className="co-card co-tint co-edge p-4 ps-5" style={{ "--tone": tone } as React.CSSProperties}><div className="flex items-start gap-3"><div className="min-w-0 flex-1"><h3 className="font-bold">{x.label}</h3><div className="text-xs font-semibold" style={{ color: `color-mix(in srgb, ${tone} 75%, var(--text))` }}>{st.missing.length ? "Something is missing" : st.status === "completed" ? "Completed" : st.status === "optional" ? "Optional" : "Not looked at yet"}</div></div><button type="button" onClick={() => go(x.key)} className="rounded-lg border px-2.5 py-1 text-xs font-bold hover:border-(--accent)">View</button></div>{st.missing.length ? <p className="mt-2 text-sm">{st.missing.map((m, n) => <span key={m}>{n > 0 && ", "}<span>{m}</span></span>)}</p> : <p className="mt-2 text-sm break-words" data-no-translate><bdi>{rows[x.key]?.filter(Boolean).join(" · ")}</bdi></p>}</section>; })}</div>;
}
function Finished({ name }: { name: string }) {
  const bits = useMemo(() => Array.from({ length: 42 }, (_, i) => ({ x: ((i * 37) % 100) - 50, r: (i * 53) % 360, c: ["#2f5bff", "#22c8e6", "#7c4dff", "#10b981", "#f59e0b"][i % 5], d: (i % 9) * 0.07 })), []);
  return (
    <div className="co"><section className="co-hero grid min-h-[60vh] place-items-center px-6 py-14 text-center">
      <span className="co-orb -end-10 -top-16 size-72 bg-[#22c8e6]" /><span className="co-orb -bottom-16 start-10 size-60 bg-[#7c4dff]" />
      <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden motion-reduce:hidden">{bits.map((b, i) => <motion.i key={i} className="absolute left-1/2 top-0 h-3 w-2 rounded-sm" style={{ background: b.c }} initial={{ x: `${b.x}vw`, y: -30, rotate: b.r, opacity: 1 }} animate={{ y: "75vh", rotate: b.r + 540, opacity: 0 }} transition={{ duration: 2.8 + (i % 5) * 0.3, delay: b.d, ease: "easeIn" }} />)}</div>
      <div className="relative"><motion.span initial={{ scale: 0, rotate: -90 }} animate={{ scale: 1, rotate: 0 }} transition={{ type: "spring", stiffness: 180, damping: 12 }} className="mx-auto grid size-24 place-items-center rounded-full bg-[linear-gradient(135deg,#10b981,#22c8e6)] shadow-2xl"><Check className="size-12" strokeWidth={3} /></motion.span>
        <h1 className="mt-6 text-3xl font-black sm:text-4xl">Your company is ready</h1><p className="mt-2 text-lg muted break-words" data-no-translate>{name}</p><p className="mx-auto mt-2 max-w-lg text-sm muted">You can change everything later in Company Setup.</p><div className="mt-2 text-5xl font-black"><Num value={100} />%</div><div className="mt-6 flex flex-wrap justify-center gap-3"><HeroButton solid href="/app/company">Open Company Setup</HeroButton><HeroButton href="/app">Main dashboard</HeroButton></div></div>
    </section></div>
  );
}
