"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useSWRConfig } from "swr";
import { AnimatePresence, motion } from "motion/react";
import { ArrowDownRight, ArrowUpRight, BadgeCheck, BellRing, Building2, CalendarClock, CheckCheck, ChevronRight, CircleHelp, Clock4, Coins, CreditCard, FileDown, Gauge, Globe2, History, Landmark, LayoutGrid, LifeBuoy, Lock, MapPin, Network, PartyPopper, Receipt, Rocket, Search, Settings2, SlidersHorizontal, Sparkles, UserPlus, Users, Wallet, type LucideIcon } from "lucide-react";
import { ACCOUNT_STATUS_LABEL, ENTITLEMENT_LABEL, LIMITS, LIMIT_KEYS, SETUP_STEPS, countryByCode, formatTimeIn, limitDef, paymentState, zoneOffset, type AccountStatus, type EntitlementState, type LimitKey } from "@sampbidx/core";
import { Badge, Button, Empty, Input, Skeleton, errorText } from "@/components/ui";
import { AreaTrend } from "@/components/charts";
import { FeatureIcon } from "@/lib/icons";
import { post, put } from "@/lib/api";
import { cx, fmtDateTime, fmtDay, fmtMoney, fmtNumber } from "@/lib/format";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { useT } from "@/lib/i18n";
import { useAct } from "../ops/bits";
import { AskTeam, CYCLE, Card, CoPage, CompanyLogo, Dial, Fact, FillBar, HeroButton, LEVEL_TONE, LEVEL_WORD, METER_ICON, MeterRow, None, Note, Num, ROLES, STATE_LOOK, STATUS_TONE, Skyline, StateChip, StatusChip, TONE, amountOf, days, useCompany, zoneName, zoneOf, type AskKind, type CompanyOverview, type Features, type Payment, type People, type PlanInfo, type Usage } from "./kit";

export const LoadingCo = ({ error }: { error?: unknown }) => (error ? <Empty icon={<CircleHelp className="size-7" />} title="This page could not be opened" text={errorText(error)} /> : <div className="space-y-5"><Skeleton className="h-44 rounded-[28px]!" /><div className="grid gap-5 lg:grid-cols-3"><Skeleton className="h-60" /><Skeleton className="h-60" /><Skeleton className="h-60" /></div></div>);
const rise = (i: number) => ({ initial: { opacity: 0, y: 16 }, animate: { opacity: 1, y: 0 }, transition: { delay: Math.min(i, 10) * 0.05, duration: 0.35, ease: [0.22, 1, 0.36, 1] as const } });
/** Days in the words of the page. */
const DayCount = ({ n }: { n: number }) => <><Num value={Math.abs(n)} className="font-black" /> <span>{Math.abs(n) === 1 ? "day" : "days"}</span></>;

// ------------------------------------------------------------------ overview
export function CompanyHome() {
  const { data: d, error } = useCompany(); const [ask, setAsk] = useState(false); const [now, setNow] = useState(() => new Date());
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 15_000); return () => clearInterval(t); }, []);
  if (!d) return <LoadingCo error={error} />;
  const { profile: p, plan, people, regional: r, progress: s } = d; const left = days(plan.endsAt, d.serverNow); const near = d.meters.filter((m) => m.level !== "ok").sort((a, b) => (b.percent ?? 0) - (a.percent ?? 0));
  const meters = d.meters.filter((m) => m.limit !== null); const place = p.offices.find((o) => o.kind === "REGISTERED"); const f = d.features;
  const cards: [string, string, LucideIcon, string, string][] = [["Company profile", `${p.completeness.percent}% filled in`, Building2, TONE.royal, "/app/company/profile"], ["Plan and payments", plan.name ?? "No plan yet", CreditCard, TONE.violet, "/app/company/plan"], ["Features and limits", `${f.included + f.additional} active`, LayoutGrid, TONE.ok, "/app/company/features"], ["People and hierarchy", `${people.active} active`, Network, "#8b5cf6", "/app/company/people"], ["Regional settings", zoneName(r), Globe2, TONE.electric, "/app/company/regional"], ["Preferences", "Start pages and uploads", SlidersHorizontal, TONE.cyan, "/app/company/preferences"]];
  return (
    <div className="co space-y-5">
      <header className="co-hero px-5 py-7 sm:px-8 sm:py-9">
        {p.coverUrl ? <div className="co-cover" style={{ backgroundImage: `url("${p.coverUrl}")` }} /> : <><span className="co-orb -end-10 -top-16 size-64 bg-[#22c8e6]" /><span className="co-orb end-64 top-32 size-44 bg-[#7c4dff]" style={{ animationDelay: "-6s" }} /><Skyline className="absolute -bottom-2 end-6 -z-[1] hidden w-80 opacity-70 2xl:end-[26rem] 2xl:block" /></>}
        <div className="flex flex-wrap items-start gap-x-6 gap-y-5">
          <motion.div initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 200, damping: 17 }}><CompanyLogo p={p} size={96} /></motion.div>
          <div className="min-w-0 flex-1 basis-72">
            <div className="flex flex-wrap items-center gap-2"><StatusChip status={plan.status} live />{plan.name && <span className="co-chip" style={{ "--tone": "#7c4dff" } as React.CSSProperties}><Sparkles className="size-3" /><span data-no-translate>{plan.name}</span></span>}</div>
            <h1 className="mt-3 text-3xl font-black leading-tight tracking-tight break-words sm:text-4xl" data-no-translate>{p.displayName || p.name}</h1>
            {(p.tagline || p.industry) && <p className="mt-1 muted break-words" data-no-translate>{p.tagline || p.industry}</p>}
            <div className="mt-4 flex flex-wrap gap-x-5 gap-y-1.5 text-sm"><span className="inline-flex items-center gap-1.5"><MapPin className="size-4 text-[#8fd4ff]" /><span>{[place?.city, countryByCode(p.country)?.name].filter(Boolean).join(", ") || "Country not set"}</span></span><span className="inline-flex items-center gap-1.5"><Clock4 className="size-4 text-[#8fd4ff]" /><span data-no-translate data-n>{formatTimeIn(now, { ...r, timeZone: zoneOf(r) })} · {zoneOffset(zoneOf(r), now)}</span></span><span className="inline-flex items-center gap-1.5"><Coins className="size-4 text-[#8fd4ff]" /><span data-no-translate>{r.currency}</span></span></div>
            <div className="mt-5 flex flex-wrap gap-2">{!s.finished && d.canConfigure && <HeroButton solid href="/app/company/setup" icon={Rocket}>{s.done ? "Continue setup" : "Start setup"}</HeroButton>}{d.canEdit && <HeroButton solid={s.finished} href="/app/company/profile" icon={Settings2}>Edit profile</HeroButton>}{d.canConfigure && <HeroButton onClick={() => setAsk(true)} icon={LifeBuoy}>Contact SampBidx</HeroButton>}</div>
          </div>
          <div className="co-glass flex w-full items-center gap-4 p-4 sm:w-auto"><Dial percent={s.percent} size={104} width={10} tone="#7c4dff" to="#22c8e6" track="#ffffff2b"><div className="text-2xl font-black"><Num value={s.percent} />%</div></Dial><div className="min-w-0"><div className="font-bold">{s.finished ? "Setup finished" : "Setup progress"}</div><div className="mt-0.5 text-sm muted"><b className="text-white" data-no-translate data-n>{s.done} / {s.total}</b> <span>steps done</span></div>{!s.finished && <div className="mt-1 text-xs muted"><span>Next</span>: <span className="font-semibold text-white">{SETUP_STEPS.find((x) => x.key === s.next)?.label}</span></div>}</div></div>
        </div>
      </header>

      {near.length > 0 && <Note tone={LEVEL_TONE[near[0].level]} icon={BellRing} action={<Link href="/app/company/usage" className="font-bold text-(--accent)">See usage</Link>}><b>{limitDef(near[0].key)!.label}</b>: <span>{LEVEL_WORD[near[0].level]}</span> <span className="tabular-nums" data-no-translate data-n>({amountOf(near[0].key, near[0].used)} / {amountOf(near[0].key, near[0].limit ?? 0)})</span></Note>}

      <div className="grid gap-5 xl:grid-cols-12">
        <motion.div {...rise(0)} className="xl:col-span-5"><PlanCard plan={plan} left={left} href="/app/company/plan" /></motion.div>
        <motion.div {...rise(1)} className="xl:col-span-4"><Card title="People" icon={Users} tone="#8b5cf6" href="/app/company/people" className="h-full"><PeopleRings p={people} /></Card></motion.div>
        <motion.div {...rise(2)} className="xl:col-span-3"><Card title="Features" icon={LayoutGrid} tone={TONE.ok} href="/app/company/features" className="h-full"><FeatureBars f={f} /></Card></motion.div>
        <motion.div {...rise(3)} className="xl:col-span-7"><Card title="Limits and usage" icon={Gauge} tone={TONE.electric} href="/app/company/usage" className="h-full"><div className="grid gap-x-8 gap-y-5 sm:grid-cols-2">{meters.map((m) => <MeterRow key={m.key} m={m} />)}</div>{meters.length < d.meters.length && <p className="mt-4 text-xs muted">Everything else has no separate limit in your package.</p>}</Card></motion.div>
        <motion.div {...rise(4)} className="xl:col-span-5"><Card title="Company profile" icon={Building2} href="/app/company/profile" className="h-full" aside={<span className="co-chip" style={{ "--tone": p.completeness.percent > 79 ? TONE.ok : TONE.warn } as React.CSSProperties} data-no-translate>{p.completeness.percent}%</span>}>
          <dl className="grid grid-cols-2 gap-4"><Fact label="Business e-mail">{p.email ? <span data-no-translate>{p.email}</span> : <None />}</Fact><Fact label="Contact number">{p.phone ? <span data-no-translate>{p.phone}</span> : <None />}</Fact><Fact label="Primary contact">{p.contactName ? <span data-no-translate>{p.contactName}</span> : <None />}</Fact><Fact label="Tax number">{p.taxId ? <span data-no-translate>{p.taxId}</span> : <None />}</Fact></dl>
          {p.completeness.missing.length > 0 && <div className="mt-4 border-t pt-3"><div className="mb-2 text-xs muted">Still open</div><div className="flex flex-wrap gap-1.5">{p.completeness.missing.slice(0, 6).map((m) => <Link key={m} href="/app/company/profile" className="rounded-full border border-dashed px-2.5 py-1 text-xs font-semibold hover:border-(--accent)">{m}</Link>)}</div></div>}
        </Card></motion.div>
      </div>

      <nav aria-label="Parts of Company Setup" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">{cards.map(([t, x, Icon, tone, href], i) => <motion.div key={t} {...rise(i + 4)}><Link href={href} className="co-card co-tint flex h-full items-center gap-4 p-4" style={{ "--tone": tone } as React.CSSProperties}><span className="co-ic"><Icon className="size-5" /></span><span className="min-w-0 flex-1"><b className="block">{t}</b><span className="block text-xs muted break-words">{x}</span></span><ChevronRight className="size-4 shrink-0 muted rtl:rotate-180" /></Link></motion.div>)}</nav>
      <Later />
      {ask && <AskTeam kind="QUESTION" onClose={() => setAsk(false)} />}
    </div>
  );
}
/** What the section is prepared for. Nothing here can be clicked, so nobody mistakes it for something that works. */
function Later() {
  return <section className="rounded-3xl border border-dashed p-5"><div className="flex items-center gap-2 font-bold"><Sparkles className="size-4 text-(--accent)" /><h2>Coming later</h2></div><p className="mt-1 text-sm muted">Not available yet. Your data is already kept in a way that lets these be added.</p><div className="mt-3 flex flex-wrap gap-2">{["Several legal entities", "Several workspaces per company", "Own document storage", "Online payment of invoices", "Self-service plan change"].map((x) => <span key={x} className="rounded-full bg-(--surface-2) px-3 py-1 text-xs font-semibold muted">{x}</span>)}</div></section>;
}
function PlanCard({ plan, left, href }: { plan: PlanInfo; left: number | null; href?: string }) {
  const part = plan.durationDays && left !== null ? Math.max(0, Math.min(100, (left / plan.durationDays) * 100)) : left === null ? 100 : 0; const tone = STATUS_TONE[plan.status];
  return (
    <section className={cx("co-card co-plan h-full p-6", !href && "sm:pb-32")}>
      <span className="co-orb -bottom-12 -end-8 z-0! size-44 bg-[#22c8e6]" />{!href && <Skyline className="absolute -bottom-1 end-6 hidden w-56 opacity-60 sm:block" />}
      <div className="relative flex flex-wrap items-center gap-6">
        <Dial percent={part} size={136} width={12} tone={plan.status === "active" ? "#7c9bff" : tone} to="#5ff0ff" track="#ffffff26">{left === null ? <div className="text-sm font-bold">No end date</div> : left < 0 ? <><div className="text-3xl font-black">{fmtNumber(-left)}</div><div className="text-xs muted">days over</div></> : <><div className="text-3xl font-black"><Num value={left} /></div><div className="text-xs muted">days left</div></>}</Dial>
        <div className="min-w-0 flex-1 basis-44"><div className="mb-2 flex flex-wrap gap-2"><span className="co-chip live" style={{ "--tone": tone, color: "#fff", background: `color-mix(in srgb, ${tone} 55%, transparent)` } as React.CSSProperties}><i style={{ background: "#fff" }} /><StatusWord s={plan.status} /></span>{plan.category && <span className="co-chip" style={{ "--tone": "#fff", color: "#fff" } as React.CSSProperties} data-no-translate>{plan.category}</span>}</div>
          <div className="text-2xl font-black leading-tight break-words" data-no-translate>{plan.name ?? "–"}</div>
          <div className="mt-1 text-sm muted">{plan.renewsAt ? <><span>Renews on</span> <b className="text-white" data-no-translate>{fmtDay(plan.renewsAt)}</b></> : plan.endsAt ? <><span>Ends on</span> <b className="text-white" data-no-translate>{fmtDay(plan.endsAt)}</b></> : <span>Runs without an end date</span>}</div>
          {plan.price && <div className="mt-2 text-lg font-bold"><span data-no-translate>{fmtMoney(plan.price.amount, plan.price.currency)}</span> {plan.billingCycle && <span className="text-xs font-normal muted">{CYCLE[plan.billingCycle]}</span>}</div>}
        </div>
      </div>
      <div className="relative mt-5 flex flex-wrap gap-1.5">{plan.benefits.slice(0, 7).map((b) => <span key={b} className="rounded-full bg-white/12 px-2.5 py-1 text-xs font-semibold">{b}</span>)}{plan.benefits.length > 7 && <span className="rounded-full bg-white/12 px-2.5 py-1 text-xs font-semibold" data-no-translate>+{plan.benefits.length - 7}</span>}</div>
      {href && <Link href={href} className="relative mt-5 inline-flex items-center gap-1.5 text-sm font-bold"><span>Plan, invoices and benefits</span><ChevronRight className="size-4 rtl:rotate-180" /></Link>}
    </section>
  );
}
const StatusWord = ({ s }: { s: AccountStatus }) => <span>{ACCOUNT_STATUS_LABEL[s]}</span>;
function PeopleRings({ p }: { p: People }) {
  const full = p.limits.users ? (p.seats / p.limits.users) * 100 : 0;
  return <div className="flex flex-wrap items-center gap-5"><Dial percent={full} size={124} width={12} tone={full >= 100 ? TONE.bad : full >= 85 ? TONE.warn : "#8b5cf6"}><div className="text-2xl font-black"><Num value={p.seats} /></div><div className="text-xs muted"><span>of</span> <span data-no-translate>{fmtNumber(p.limits.users)}</span></div></Dial>
    <ul className="min-w-0 flex-1 basis-36 space-y-2.5 text-sm">{ROLES.map((r) => <li key={r.key} className="flex items-center gap-2"><r.Icon className="size-4 shrink-0" style={{ color: r.tone }} /><span className="min-w-0 flex-1">{r.label}</span><b className="tabular-nums" data-no-translate data-n>{fmtNumber(p.roles[r.key].seats)}{r.key !== "members" && p.limits[r.key] !== null && <span className="font-normal muted"> / {p.limits[r.key]}</span>}</b></li>)}<li className="flex items-center gap-2 border-t pt-2.5"><UserPlus className="size-4 shrink-0 text-(--ok)" /><span className="min-w-0 flex-1">Free places</span><b className="tabular-nums" data-no-translate>{fmtNumber(p.free.users)}</b></li></ul></div>;
}
function FeatureBars({ f }: { f: CompanyOverview["features"] }) {
  const rows = (["included", "additional", "restricted", "upgrade", "disabled"] as const).filter((k) => f[k] > 0); const all = rows.reduce((n, k) => n + f[k], 0) || 1;
  return <div><div className="flex h-3 gap-0.5 overflow-hidden rounded-full">{rows.map((k, i) => <motion.span key={k} initial={{ flexGrow: 0 }} animate={{ flexGrow: f[k] / all }} transition={{ delay: i * 0.08, duration: 0.7 }} style={{ background: STATE_LOOK[k].tone, flexBasis: 0 }} />)}</div><ul className="mt-4 space-y-2.5 text-sm">{rows.map((k) => { const { Icon, tone } = STATE_LOOK[k]; return <li key={k} className="flex items-center gap-2"><Icon className="size-4 shrink-0" style={{ color: tone }} /><span className="flex-1">{ENTITLEMENT_LABEL[k]}</span><b className="tabular-nums"><Num value={f[k]} /></b></li>; })}</ul></div>;
}

// ------------------------------------------------------------------ plan and payments
const PAY: Record<string, [string, "ok" | "warn" | "bad" | "neutral"]> = { PAID: ["Paid", "ok"], DUE: ["Payment due", "warn"], OVERDUE: ["Overdue", "bad"], VOID: ["Cancelled", "neutral"], REFUNDED: ["Paid back", "neutral"] };
export const PayBadge = ({ p, now }: { p: Payment; now?: string }) => { const [l, t] = PAY[paymentState(p, now ? new Date(now) : undefined)]; return <Badge tone={t}>{l}</Badge>; };
export function PlanView({ embedded }: { embedded?: boolean }) {
  const { data: p, error, mutate } = useApi<PlanInfo>("/company/plan"); const [ask, setAsk] = useState<{ kind: AskKind; about?: string; name?: string } | null>(null); const [full, setFull] = useState(false);
  if (!p) return <LoadingCo error={error} />;
  const left = days(p.endsAt, p.serverNow); const mine = p.benefits.filter((b) => !p.extra.includes(b)); const open = p.payments?.filter((x) => x.status === "DUE") ?? []; const listed = p.listPrice && p.price?.own ? p.listPrice : null;
  const facts: [string, React.ReactNode][] = [["Purchased on", fmtDay(p.purchasedAt)], ["Active since", fmtDay(p.activatedAt)], ["Ends on", p.endsAt ? fmtDay(p.endsAt) : null], ["Next renewal", p.renewsAt ? fmtDay(p.renewsAt) : null], ["Duration", p.durationDays !== null ? `${fmtNumber(p.durationDays)} d` : null], ["Billing", p.billingCycle ? CYCLE[p.billingCycle] : null]];
  const body = (
    <>
      {(p.requests?.length ?? 0) > 0 && <Note tone={TONE.electric} icon={LifeBuoy}><b>Waiting for the SampBidx team</b>{p.requests!.map((r) => <div key={r.id}><span>{r.subject}</span> <span className="muted" data-no-translate>#{r.number} · {fmtDateTime(r.createdAt)}</span></div>)}</Note>}
      {open.length > 0 && <Note tone={open.some((x) => paymentState(x, new Date(p.serverNow!)) === "OVERDUE") ? TONE.bad : TONE.warn} icon={Wallet}><b>Open invoices</b> <span data-no-translate>{open.map((x) => `${x.number}: ${fmtMoney(x.total, x.currency)}`).join(" · ")}</span></Note>}
      <div className="grid gap-5 xl:grid-cols-12">
        <motion.div {...rise(0)} className="xl:col-span-7"><PlanCard plan={p} left={left} /></motion.div>
        <motion.div {...rise(1)} className="xl:col-span-5"><Card title="Dates and price" icon={CalendarClock} tone={TONE.electric} className="h-full"><dl className="grid grid-cols-2 gap-x-5 gap-y-4">{facts.map(([l, v]) => <Fact key={l} label={l}>{v ? l === "Billing" ? v : l === "Duration" ? <><span data-no-translate>{fmtNumber(p.durationDays!)}</span> <span>days</span></> : <span data-no-translate>{v}</span> : <None>None</None>}</Fact>)}
          {p.price && <Fact label="Your price" className="col-span-2"><span className="text-xl font-black" data-no-translate>{fmtMoney(p.price.amount, p.price.currency)}</span>{listed && <span className="ms-2 text-xs font-normal muted"><span>Special price. The plan costs</span> <span data-no-translate>{fmtMoney(listed.amount, listed.currency)}</span></span>}</Fact>}</dl>
          {p.agreement && <div className="mt-4 rounded-2xl border p-3 text-sm"><div className="mb-1 text-xs font-bold muted">Your agreement</div><p className="whitespace-pre-line break-words" data-no-translate>{p.agreement}</p></div>}
          {p.money && <Button className="mt-4" variant="soft" icon={<LifeBuoy className="size-4" />} onClick={() => setAsk({ kind: "QUESTION" })}>Contact SampBidx</Button>}</Card></motion.div>
        <motion.div {...rise(2)} className="xl:col-span-7"><Card title="Included in your package" icon={BadgeCheck} tone={TONE.ok} href="/app/company/features" className="h-full">{p.description && <p className="mb-3 text-sm muted" data-no-translate>{p.description}</p>}<ul className="grid gap-x-5 gap-y-2 text-sm sm:grid-cols-2 lg:grid-cols-3">{(full ? mine : mine.slice(0, 18)).map((b) => <li key={b} className="flex items-start gap-2"><CheckCheck className="mt-0.5 size-4 shrink-0 text-(--ok)" /><span className="min-w-0">{b}</span></li>)}</ul>{mine.length > 18 && <button type="button" onClick={() => setFull(!full)} className="mt-3 text-sm font-bold text-(--accent)">{full ? "Show less" : <><span>Show all</span> <span data-no-translate>({mine.length})</span></>}</button>}{p.extra.length > 0 && <div className="mt-4 border-t pt-3"><div className="mb-2 text-xs font-bold muted">Additional modules</div><div className="flex flex-wrap gap-1.5">{p.extra.map((x) => <span key={x} className="co-chip" style={{ "--tone": TONE.violet } as React.CSSProperties}>{x}</span>)}</div></div>}</Card></motion.div>
        <motion.div {...rise(3)} className="xl:col-span-5"><Card title="Limits of your package" icon={Gauge} tone={TONE.violet} href="/app/company/usage" className="h-full"><dl className="space-y-2 text-sm">{LIMIT_KEYS.map((k) => <div key={k} className="flex items-baseline gap-3"><dt className="min-w-0 flex-1">{limitDef(k)!.label}</dt><dd className="shrink-0 font-bold tabular-nums">{p.limits[k] === null ? <span className="font-normal muted">No separate limit</span> : <span data-no-translate>{amountOf(k, p.limits[k]!)}</span>}</dd></div>)}</dl></Card></motion.div>
      </div>
      {p.money && <Card title="Payments" icon={Receipt} tone={TONE.ok} plain>{!p.payments?.length ? <p className="text-sm muted">No invoice yet. They appear here as soon as the SampBidx team writes one.</p> : <PaymentList rows={p.payments} base="/api/company/payments" now={p.serverNow} />}</Card>}
      {p.money && <Card title="Other plans" icon={Rocket} tone={TONE.royal} plain>{!p.offers.length ? <div className="flex flex-wrap items-center gap-3 text-sm"><p className="min-w-0 flex-1 muted">No other plan is offered to you at the moment. Tell us what you need.</p><Button variant="soft" onClick={() => setAsk({ kind: "UPGRADE" })}>Ask for another plan</Button></div> :
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{p.offers.map((o) => <article key={o.id} className="co-card co-tint flex flex-col p-5" style={{ "--tone": TONE.royal } as React.CSSProperties}><div className="text-xs font-bold text-(--accent)" data-no-translate>{o.category}</div><h3 className="text-xl font-black" data-no-translate>{o.name}</h3>{o.price && <div className="mt-1 text-lg font-bold"><span data-no-translate>{fmtMoney(o.price, o.currency)}</span> <span className="text-xs font-normal muted">{CYCLE[o.billingCycle]}</span></div>}{o.description && <p className="mt-1 text-sm muted" data-no-translate>{o.description}</p>}
          <ul className="mt-3 flex-1 space-y-1.5 text-sm">{LIMITS.filter((l) => o.limits[l.key] !== p.limits[l.key]).map((l) => { const a = o.limits[l.key], b = p.limits[l.key]; const up = a === null || (b !== null && a > b); return <li key={l.key} className="flex gap-2">{up ? <ArrowUpRight className="mt-0.5 size-4 shrink-0 text-(--ok)" /> : <ArrowDownRight className="mt-0.5 size-4 shrink-0 text-(--warn)" />}<span className="min-w-0 flex-1">{l.label}</span><b className="shrink-0">{a === null ? <span>No separate limit</span> : <span data-no-translate>{amountOf(l.key, a)}</span>}</b></li>; })}
            {o.gains.length > 0 && <li><details className="mt-1"><summary className="cursor-pointer text-xs font-bold text-(--ok)"><span>You gain</span> <span data-no-translate>({o.gains.length})</span></summary><div className="mt-1 text-sm">{o.gains.map((g, i) => <span key={g}>{i > 0 && ", "}<span>{g}</span></span>)}</div></details></li>}{o.loses.length > 0 && <li><details className="mt-1"><summary className="cursor-pointer text-xs font-bold text-(--warn)"><span>Not contained</span> <span data-no-translate>({o.loses.length})</span></summary><div className="mt-1 text-sm">{o.loses.map((g, i) => <span key={g}>{i > 0 && ", "}<span>{g}</span></span>)}</div></details></li>}</ul>
          <Button className="mt-4 w-full" onClick={() => setAsk({ kind: "UPGRADE", about: o.id, name: o.name })}>Ask for this plan</Button></article>)}</div>}</Card>}
      {ask && <AskTeam {...ask} onClose={() => setAsk(null)} onSent={() => void mutate()} />}
    </>
  );
  return embedded ? <div className="space-y-5">{body}</div> : <CoPage icon={CreditCard} title="Plan and payments" text="What you bought from SampBidx, until when it runs, and every invoice.">{body}</CoPage>;
}
export function PaymentList({ rows, base, now, actions }: { rows: Payment[]; base: string; now?: string; actions?: (p: Payment) => React.ReactNode }) {
  return <ul className="divide-y">{rows.map((x) => <li key={x.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3 text-sm"><span className="co-ic"><Receipt className="size-5" /></span><div className="min-w-0 flex-1 basis-52"><div className="font-bold" data-no-translate>{x.number} · {x.planName}</div><div className="text-xs muted">{x.periodFrom && x.periodTo && <span data-no-translate>{fmtDay(x.periodFrom)} – {fmtDay(x.periodTo)} · </span>}<span>{x.status === "PAID" ? "Paid on" : "Due on"}</span> <span data-no-translate>{fmtDay(x.status === "PAID" ? x.paidAt : x.dueAt)}{x.method && ` · ${x.method}`}</span></div></div>
    <b className="tabular-nums" data-no-translate>{fmtMoney(x.total, x.currency)}</b><PayBadge p={x} now={now} />
    <span className="flex flex-wrap gap-2">{actions?.(x)}<a href={`${base}/${x.id}/invoice`} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold hover:border-(--accent)"><FileDown className="size-3.5" /><span>Invoice</span></a>{["PAID", "REFUNDED"].includes(x.status) && x.paidAt && <a href={`${base}/${x.id}/receipt`} className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs font-bold hover:border-(--accent)"><FileDown className="size-3.5" /><span>Receipt</span></a>}</span></li>)}</ul>;
}

// ------------------------------------------------------------------ features
export function FeaturesView({ embedded, data: given }: { embedded?: boolean; data?: Features }) {
  const { data: own, error } = useApi<Features>(given ? null : "/company/features"); const d = given ?? own; const [only, setOnly] = useState<EntitlementState | "near" | "">(""); const [q, setQ] = useState(""); const [ask, setAsk] = useState<{ kind: AskKind; about?: string; name: string } | null>(null); const { data: me } = useMe(); const may = !given && canUse(me, "company_setup", "full");
  const count = useMemo(() => { const c: Record<string, number> = {}; for (const i of d?.items ?? []) { c[i.state] = (c[i.state] ?? 0) + 1; if (i.near) c.near = (c.near ?? 0) + 1; } return c; }, [d]);
  if (!d) return <LoadingCo error={error} />;
  const s = q.trim().toLowerCase(); const items = d.items.filter((i) => (!only || (only === "near" ? i.near : i.state === only)) && (!s || `${i.name} ${i.description}`.toLowerCase().includes(s)));
  const body = (
    <>
      <div className="flex flex-wrap items-center gap-3"><div className="co-tabs min-w-0 flex-1" role="group" aria-label="Show"><button type="button" className="co-tab" aria-pressed={!only} onClick={() => setOnly("")}><span>All</span><b>{d.items.length}</b></button>{(["included", "additional", "restricted", "upgrade", "disabled", "soon"] as const).filter((k) => count[k]).map((k) => { const { Icon } = STATE_LOOK[k]; return <button key={k} type="button" className="co-tab" aria-pressed={only === k} onClick={() => setOnly(only === k ? "" : k)}><Icon className="size-3.5" /><span>{ENTITLEMENT_LABEL[k]}</span><b>{count[k]}</b></button>; })}{!!count.near && <button type="button" className="co-tab" aria-pressed={only === "near"} onClick={() => setOnly(only === "near" ? "" : "near")}><BellRing className="size-3.5" /><span>Near the limit</span><b>{count.near}</b></button>}</div>
        <div className="relative w-full sm:w-64"><Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input aria-label="Search features" placeholder="Search features" className="ps-9!" value={q} onChange={(e) => setQ(e.target.value)} /></div></div>
      {!items.length ? <Empty icon={<LayoutGrid className="size-7" />} title="Nothing found" text="Try another word or show all features." /> : d.modules.map((m) => { const rows = items.filter((i) => i.module === m.key); if (!rows.length) return null; return (
        <section key={m.key}><h2 className="mb-3 flex items-center gap-2 font-bold"><FeatureIcon name={m.icon} className="size-5 text-(--accent)" /><span>{m.name}</span><span className="text-xs font-semibold muted" data-no-translate>{rows.length}</span></h2>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">{rows.map((i, n) => { const { tone } = STATE_LOOK[i.state]; const off = i.state === "disabled" || i.state === "soon" || i.state === "upgrade"; return (
            <motion.article key={i.key} {...rise(n)} className="co-card co-tint co-edge flex flex-col p-4 ps-5" style={{ "--tone": tone } as React.CSSProperties}>
              <div className="flex items-start gap-3"><span className={cx("co-ic", off && "grayscale-[0.6] opacity-80")}><FeatureIcon name={i.icon} feature={i.key} className="size-5" /></span><div className="min-w-0 flex-1"><h3 className="font-bold leading-snug">{i.name}</h3><div className="mt-1.5 flex flex-wrap gap-1.5"><StateChip state={i.state} />{i.near && <span className="co-chip" style={{ "--tone": TONE.warn } as React.CSSProperties}><BellRing className="size-3" /><span>Near the limit</span></span>}</div></div></div>
              <p className="mt-3 flex-1 text-sm muted">{i.description}</p>
              {i.meter && <div className="mt-3"><MeterRow m={i.meter} />{i.meter.remaining !== null && <div className="mt-1 text-xs muted"><span className="tabular-nums" data-no-translate>{amountOf(i.meter.key, i.meter.remaining)}</span> <span>left</span></div>}</div>}
              {i.reason && i.state !== "included" && i.state !== "additional" && <p className="mt-3 flex items-start gap-1.5 text-xs font-semibold" style={{ color: `color-mix(in srgb, ${tone} 75%, var(--text))` }}><Lock className="mt-px size-3.5 shrink-0" /><span>{i.reason}</span></p>}
              {i.upgradeIn.length > 0 && <p className="mt-2 text-xs muted"><span>Contained in</span> <b data-no-translate>{i.upgradeIn.join(", ")}</b></p>}
              {may && ["upgrade", "restricted"].includes(i.state) && <Button size="sm" variant="soft" className="mt-3 self-start" onClick={() => setAsk({ kind: "FEATURE", about: i.key, name: i.name })}>Ask for this feature</Button>}
            </motion.article>); })}</div></section>); })}
      {ask && <AskTeam {...ask} onClose={() => setAsk(null)} />}
    </>
  );
  return embedded ? <div className="space-y-6">{body}</div> : <CoPage icon={LayoutGrid} title="Features and limits" text="Every feature of SampBidx: what your package contains, what is limited, and what you can add.">{body}</CoPage>;
}

// ------------------------------------------------------------------ usage
export function UsageBody({ d, onAsk }: { d: Usage; onAsk?: (k: LimitKey) => void }) {
  const [pick, setPick] = useState<LimitKey>("rfqsPerMonth"); const monthly = LIMITS.filter((l) => l.kind === "month"); const groups = [["people", "People"], ["work", "Work"], ["files", "Files and downloads"]] as const;
  return (
    <>
      <div className="co-card flex flex-wrap items-center gap-x-6 gap-y-2 p-4 text-sm"><b>You are warned at</b>{(["info", "warning", "critical", "reached"] as const).map((k) => <span key={k} className="inline-flex items-center gap-2"><i className="size-2.5 rounded-full" style={{ background: LEVEL_TONE[k] }} /><b className="tabular-nums" data-no-translate>{k === "reached" ? 100 : d.thresholds[k]}%</b><span className="muted">{LEVEL_WORD[k]}</span></span>)}</div>
      {groups.map(([g, title]) => <section key={g}><h2 className="mb-3 font-bold">{title}</h2><div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{d.meters.filter((m) => limitDef(m.key)!.group === g).map((m, i) => { const l = limitDef(m.key)!; const Icon = METER_ICON[m.key]; const tone = LEVEL_TONE[m.level]; return (
        <motion.article key={m.key} {...rise(i)} className="co-card co-tint flex items-center gap-4 p-5" style={{ "--tone": tone } as React.CSSProperties}>
          <Dial percent={m.limit === null ? 0 : m.percent ?? 0} size={96} width={9} tone={tone}>{m.limit === null ? <Icon className="size-7 text-(--accent)" /> : <div className="text-lg font-black tabular-nums" data-no-translate>{fmtNumber(Math.round(m.percent ?? 0))}%</div>}</Dial>
          <div className="min-w-0 flex-1"><h3 className="font-bold leading-snug">{l.label}</h3><div className="mt-1 text-sm tabular-nums" data-no-translate data-n><b className="text-lg">{amountOf(m.key, m.used)}</b>{m.limit !== null && <span className="muted"> / {amountOf(m.key, m.limit)}</span>}</div><div className="text-xs muted">{m.limit === null ? <span>No separate limit</span> : <><span data-no-translate>{amountOf(m.key, m.remaining ?? 0)}</span> <span>left</span> · <span style={{ color: tone }} className="font-semibold">{LEVEL_WORD[m.level]}</span></>}</div>{onAsk && m.level !== "ok" && m.limit !== null && <button type="button" onClick={() => onAsk(m.key)} className="mt-2 text-xs font-bold text-(--accent)">Ask for more</button>}</div>
        </motion.article>); })}</div></section>)}
      <Card title="Month by month" icon={Gauge} tone={TONE.electric} plain><div className="co-tabs mb-4" role="group" aria-label="Figure">{monthly.map((l) => { const Icon = METER_ICON[l.key]; return <button key={l.key} type="button" className="co-tab" aria-pressed={pick === l.key} onClick={() => setPick(l.key)}><Icon className="size-3.5" /><span>{l.label.replace(/ this month$/, "")}</span></button>; })}</div>
        <AreaTrend key={pick} height={210} colors={["#2f5bff"]} series={[d.trend.map((t) => t[pick] ?? 0)]} labels={d.trend.map((t) => new Date(`${t.month}-15T00:00:00Z`).toLocaleDateString(undefined, { month: "short", timeZone: "UTC" }))} names={[limitDef(pick)!.label]} /><p className="mt-2 text-xs muted">Counting started when Company Setup was added, except for requests, reports and files, which go back to the start of that month.</p></Card>
    </>
  );
}
export function UsageView() {
  const { data: d, error } = useApi<Usage>("/company/usage"); const [ask, setAsk] = useState<LimitKey | null>(null); const { data: me } = useMe();
  if (!d) return <LoadingCo error={error} />;
  return <CoPage icon={Gauge} title="Usage" text="How much of each limit is used right now, from the live records."><UsageBody d={d} onAsk={canUse(me, "company_setup", "full") ? setAsk : undefined} />{ask && <AskTeam kind="LIMIT" about={ask} name={limitDef(ask)!.label} onClose={() => setAsk(null)} />}</CoPage>;
}

// ------------------------------------------------------------------ people
interface TreeNode { id: string; name: string; title: string | null; role: string | null; primary: boolean; status: string; pending: boolean; managerId: string | null }
export function PeopleBody({ p, company, links, plan }: { p: People; company: string; links?: boolean; plan?: string | null }) {
  const max: Record<string, number | null> = { superAdmins: p.limits.superAdmins, admins: p.limits.admins, members: null };
  const tiles: [string, number, string, string][] = [["Active", p.active, TONE.ok, "/app/people"], ["Invited, not signed in yet", p.pending, TONE.warn, "/app/people?view=invited"], ["Suspended", p.suspended, TONE.bad, "/app/people/suspended"], ["Deactivated", p.deactivated, TONE.soft, "/app/people/suspended"], ["Free places", p.free.users, TONE.royal, "/app/people"], ["Teams", p.teams, TONE.cyan, "/app/teams"]];
  return (
    <>
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{tiles.map(([l, n, tone, href], i) => { const inner = <><div className="text-3xl font-black" style={{ color: tone }}><Num value={n} /></div><div className="mt-1 text-sm font-semibold">{l}</div></>; return <motion.div key={l} {...rise(i)}>{links ? <Link href={href} className="co-card co-tint block h-full p-4" style={{ "--tone": tone } as React.CSSProperties}>{inner}</Link> : <div className="co-card co-tint h-full p-4" style={{ "--tone": tone } as React.CSSProperties}>{inner}</div>}</motion.div>; })}</div>
      <Card title="Hierarchy" icon={Network} tone="#8b5cf6" plain>
        <div className="mx-auto max-w-4xl">
          <Level i={0} tone={TONE.royal} Icon={Landmark} title="SampBidx team" text="Sets the package and its limits" right={plan ? <span className="co-chip" style={{ "--tone": TONE.violet } as React.CSSProperties} data-no-translate>{plan}</span> : undefined} />
          <div className="co-line" /><Level i={1} tone="#0a1440" Icon={Building2} title={company} raw text="Your organisation" right={<b className="text-lg tabular-nums" data-no-translate data-n>{fmtNumber(p.seats)} / {fmtNumber(p.limits.users)}</b>} />
          {ROLES.map((r, i) => { const c = p.roles[r.key]; const m = max[r.key]; return <div key={r.key}><div className="co-line" /><Level i={i + 2} tone={r.tone} Icon={r.Icon} title={r.label} text={r.does} href={links ? r.href : undefined} right={<div className="text-end"><b className="text-2xl font-black tabular-nums" style={{ color: r.tone }}><Num value={c.seats} /></b>{m !== null && <span className="muted" data-no-translate> / {m}</span>}<div className="text-xs muted">{m !== null ? <><span data-no-translate>{Math.max(0, m - c.seats)}</span> <span>{m - c.seats === 1 ? "place left" : "places left"}</span></> : <span>No own maximum</span>}</div></div>}>{m !== null && <div className="mt-2"><FillBar percent={(c.seats / Math.max(1, m)) * 100} tone={c.seats >= m ? TONE.bad : r.tone} /></div>}{(c.pending > 0 || c.suspended > 0 || c.deactivated > 0) && <div className="mt-2 flex flex-wrap gap-1.5">{([[c.pending, "invited", TONE.warn], [c.suspended, "suspended", TONE.bad], [c.deactivated, "deactivated", TONE.soft]] as const).filter(([n]) => n > 0).map(([n, w, t]) => <span key={w} className="co-chip" style={{ "--tone": t } as React.CSSProperties}><span data-no-translate>{n}</span> <span>{w}</span></span>)}</div>}</Level></div>; })}
        </div>
        <p className="mt-5 text-center text-xs muted">Everyone who is active or invited takes one place. Suspended, deactivated and archived people take none.</p>
      </Card>
    </>
  );
}
function Level({ i, tone, Icon, title, text, right, href, raw, children }: { i: number; tone: string; Icon: LucideIcon; title: string; text: string; right?: React.ReactNode; href?: string; raw?: boolean; children?: React.ReactNode }) {
  const w = ["max-w-md", "max-w-xl", "max-w-2xl", "max-w-3xl", "max-w-4xl"][i]; const inner = <div className="flex flex-wrap items-center gap-x-4 gap-y-2"><span className="co-ic"><Icon className="size-5" /></span><div className="min-w-0 flex-1 basis-40"><div className="font-extrabold break-words" {...(raw ? { "data-no-translate": true } : {})}>{title}</div><div className="text-xs muted">{text}</div></div>{right}</div>;
  return <motion.div initial={{ opacity: 0, scale: 0.94, y: -10 }} animate={{ opacity: 1, scale: 1, y: 0 }} transition={{ delay: i * 0.12, type: "spring", stiffness: 170, damping: 20 }} className={cx("mx-auto", w)}>{href ? <Link href={href} className="co-card co-tint block p-4" style={{ "--tone": tone } as React.CSSProperties}>{inner}{children}</Link> : <div className="co-card co-tint p-4" style={{ "--tone": tone } as React.CSSProperties}>{inner}{children}</div>}</motion.div>;
}
/** Who stands under whom, from the managers chosen in Users & members. */
function PersonTree({ nodes }: { nodes: TreeNode[] }) {
  const [open, setOpen] = useState<Set<string>>(() => new Set()); const ids = new Set(nodes.map((n) => n.id)); const kids = (id: string | null) => nodes.filter((n) => (id ? n.managerId === id : !n.managerId || !ids.has(n.managerId)));
  const role = (n: TreeNode) => ROLES.find((r) => r.one.toUpperCase().replace(" ", "_") === n.role) ?? ROLES[2];
  const row = (n: TreeNode, depth: number, seen: string[]): React.ReactNode => { if (seen.includes(n.id)) return null; const below = kids(n.id); const r = role(n); const on = open.has(n.id); return (
    <li key={n.id}><div className="flex items-center gap-2 rounded-xl py-1.5 pe-2 hover:bg-(--surface-2)" style={{ paddingInlineStart: `${Math.min(depth, 6) * 1.1 + 0.4}rem` }}>{below.length ? <button type="button" aria-expanded={on} aria-label={on ? "Close" : "Open"} onClick={() => setOpen((s) => { const x = new Set(s); if (!x.delete(n.id)) x.add(n.id); return x; })} className="grid size-6 place-items-center rounded-md border"><ChevronRight className={cx("size-3.5 transition-transform rtl:rotate-180", on && "rotate-90 rtl:rotate-90")} /></button> : <span className="size-6" />}
      <span className="grid size-8 shrink-0 place-items-center rounded-full text-xs font-black text-white" style={{ background: r.tone }} data-no-translate>{n.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}</span><span className="min-w-0 flex-1"><b className="block text-sm break-words" data-no-translate>{n.name}</b><span className="text-xs muted">{r.one}{n.primary && <> · <span>Primary</span></>}{n.pending && <> · <span>Invited</span></>}</span></span>{below.length > 0 && <span className="text-xs font-bold muted" data-no-translate>{below.length}</span>}</div>
      <AnimatePresence initial={false}>{on && <motion.ul initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden">{below.map((k) => row(k, depth + 1, [...seen, n.id]))}</motion.ul>}</AnimatePresence></li>); };
  return <ul className="max-h-[32rem] overflow-y-auto">{kids(null).map((n) => row(n, 0, []))}</ul>;
}
export function PeopleView({ embedded }: { embedded?: boolean }) {
  const { data: c, error } = useCompany(); const { data: me } = useMe(); const may = canUse(me, "users"); const { data: o } = useApi<{ tree: TreeNode[] }>(may && !embedded ? "/org/access/overview" : null);
  if (!c) return <LoadingCo error={error} />;
  const body = <><PeopleBody p={c.people} company={c.profile.displayName || c.profile.name} plan={c.plan.name} links={may} />{o && o.tree.length > 0 && <Card title="Who stands under whom" icon={Users} tone={TONE.electric} href="/app/people/overview" link="Users and access" plain><PersonTree nodes={o.tree} /></Card>}</>;
  return embedded ? <div className="space-y-5">{body}</div> : <CoPage icon={Network} title="People and hierarchy" text="How many people of each role work here, and how many places are left. Counted live." actions={may ? <HeroButton solid icon={UserPlus} href="/app/people?new=1">Add people</HeroButton> : undefined}>{body}</CoPage>;
}

// ------------------------------------------------------------------ notices and history
interface Notice { id: string; type: string; params: Record<string, string>; link: string | null; priority: string; readAt: string | null; createdAt: string }
const NOTICE: [string, string, LucideIcon, string][] = [["plan", "Plan and status", CreditCard, TONE.violet], ["features", "Features", LayoutGrid, TONE.ok], ["limits", "Limits", Gauge, TONE.warn], ["payments", "Payments", Receipt, TONE.electric], ["settings", "Settings", Settings2, TONE.soft], ["answers", "Answers of the SampBidx team", LifeBuoy, TONE.royal]];
const kindOf = (t: string) => (/plan_|status_|subscription/.test(t) ? 0 : /features/.test(t) ? 1 : /usage|limit/.test(t) ? 2 : /payment/.test(t) ? 3 : /settings/.test(t) ? 4 : 5);
export function NoticesView() {
  const t = useT(); const [kind, setKind] = useState(""); const { data: d, error, mutate } = useApi<{ items: Notice[]; unread: Record<string, number> }>(`/company/notices${kind ? `?kind=${kind}` : ""}`); const [ask, setAsk] = useState(false); const { mutate: all } = useSWRConfig(); const { data: me } = useMe(); const { act } = useAct();
  if (!d) return <LoadingCo error={error} />;
  const read = (n?: Notice) => act("read", async () => { await post("/notifications/read", n ? { ids: [n.id] } : { ids: d.items.filter((x) => !x.readAt).map((x) => x.id) }); await mutate(); await all((k) => typeof k === "string" && k.startsWith("/notifications")); });
  return (
    <CoPage icon={BellRing} title="Notices" text="Everything about your plan, limits, payments and settings in one place." actions={canUse(me, "company_setup", "full") ? <HeroButton icon={LifeBuoy} onClick={() => setAsk(true)}>Contact SampBidx</HeroButton> : undefined}>
      <div className="flex flex-wrap items-center gap-3"><div className="co-tabs min-w-0 flex-1" role="group" aria-label="Kind of notice"><button type="button" className="co-tab" aria-pressed={!kind} onClick={() => setKind("")}>All</button>{NOTICE.map(([k, l, Icon]) => <button key={k} type="button" className="co-tab" aria-pressed={kind === k} onClick={() => setKind(kind === k ? "" : k)}><Icon className="size-3.5" /><span>{l}</span>{!!d.unread[k] && <b className="rounded-full bg-(--bad) px-1.5 text-[0.65rem] text-white">{d.unread[k]}</b>}</button>)}</div>{d.items.some((n) => !n.readAt) && <Button size="sm" variant="ghost" icon={<CheckCheck className="size-4" />} onClick={() => void read()}>Mark all as read</Button>}</div>
      {!d.items.length ? <Empty icon={<BellRing className="size-7" />} title="Nothing here yet" text="You are told here when your plan, your limits or a payment changes." /> : <ul className="space-y-2.5">{d.items.map((n, i) => { const [, , Icon, tone] = NOTICE[kindOf(n.type)]; return (
        <motion.li key={n.id} {...rise(i)} className={cx("co-card co-edge flex flex-wrap items-center gap-4 p-4 ps-5", !n.readAt && "co-tint")} style={{ "--tone": tone } as React.CSSProperties}><span className="co-ic"><Icon className="size-5" /></span><div className="min-w-0 flex-1 basis-56"><div className={cx("break-words", !n.readAt && "font-bold")} data-no-translate>{t(`n.${n.type}`, n.params)}</div>{typeof n.params.body === "string" && <p className="mt-0.5 text-sm muted" data-no-translate>{n.params.body}</p>}<div className="mt-0.5 text-xs muted" data-no-translate>{fmtDateTime(n.createdAt)}</div></div>{!n.readAt && <Button size="sm" variant="ghost" onClick={() => void read(n)}>Mark as read</Button>}{n.link && !n.link.endsWith("/notices") && <Link href={`/app${n.link.replace(/^\/app/, "")}`} onClick={() => { if (!n.readAt) void read(n); }} className="rounded-xl border px-3 py-1.5 text-sm font-bold hover:border-(--accent)">View</Link>}</motion.li>); })}</ul>}
      {ask && <AskTeam kind="QUESTION" onClose={() => setAsk(false)} />}
    </CoPage>
  );
}
interface Entry { id: string; at: string; action: string; by: string | null; team: boolean; fields: string[]; about: string | null }
const DID: Record<string, string> = { "company.profile_updated": "Company profile changed", "company.cover_uploaded": "Banner changed", "company.cover_removed": "Banner removed", "company.office_added": "Office added", "company.office_updated": "Office changed", "company.office_removed": "Office removed", "company.file_added": "Document added", "company.file_removed": "Document removed", "company.regional_updated": "Regional settings changed", "company.preferences_updated": "Workspace preferences changed", "company.setup_finished": "Company setup finished", "company.request_sent": "Request sent to the SampBidx team",
  "platform.company_profile_updated": "Company profile changed", "platform.company_limits_updated": "Limits changed", "platform.company_agreement_updated": "Price or agreement changed", "platform.company_payment_added": "Invoice written", "platform.company_payment_changed": "Payment changed", "platform.company_request_answered": "Request answered" };
const wordsOf = (s: string) => s.replace(/^[a-z]+\./, "").replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[._]/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());
export function HistoryView() {
  const { data: d, error } = useApi<Entry[]>("/company/history"); if (!d) return <LoadingCo error={error} />;
  return <CoPage icon={History} title="History" text="Who changed what on the company account, and when.">{!d.length ? <Empty icon={<History className="size-7" />} title="Nothing recorded yet" /> : <ol className="co-card divide-y px-5">{d.map((e) => <li key={e.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm"><i className="size-2.5 shrink-0 rounded-full" style={{ background: e.team ? TONE.violet : TONE.electric }} /><div className="min-w-0 flex-1 basis-60"><b>{DID[e.action] ?? wordsOf(e.action)}</b>{e.about && <span data-no-translate>: {e.about}</span>}{e.fields.length > 0 && <div className="text-xs muted">{e.fields.map((x, i) => <span key={x}>{i > 0 && ", "}<span>{limitDef(x)?.label ?? wordsOf(x)}</span></span>)}</div>}</div><span className="text-xs">{e.team ? <span className="font-semibold">SampBidx team</span> : <span data-no-translate>{e.by}</span>}</span><time className="text-xs muted" data-no-translate>{fmtDateTime(e.at)}</time></li>)}</ol>}</CoPage>;
}

// ------------------------------------------------------------------ reminder on the main dashboard
/** Shown to Super Admins until the setup is finished or they put it away. */
export function SetupReminder() {
  const { data: me } = useMe(); const may = me?.level === "super" && canUse(me, "company_setup", "full"); const { data: s, mutate } = useApi<CompanyOverview["progress"]>(may ? "/company/setup" : null); const { act } = useAct();
  if (!s || s.finished || s.hidden) return null;
  return (
    <div className="co"><section className="co-hero flex flex-wrap items-center gap-5 px-5 py-4 sm:px-7"><Dial percent={s.percent} size={76} width={8} tone="#7c4dff" track="#ffffff2b"><b data-no-translate>{s.percent}%</b></Dial><div className="min-w-0 flex-1 basis-56"><h2 className="flex items-center gap-2 text-lg font-extrabold"><PartyPopper className="size-5 text-[#8fd4ff]" /><span>Set up your company</span></h2><p className="text-sm muted"><span>Next</span>: <b className="text-white">{SETUP_STEPS.find((x) => x.key === s.next)?.label}</b></p></div><HeroButton solid href="/app/company/setup" icon={Rocket}>{s.done ? "Continue setup" : "Start setup"}</HeroButton><button type="button" className="text-sm font-semibold underline-offset-4 hover:underline" onClick={() => void act("hide", async () => { await put("/company/setup", { hidden: true }); await mutate(); })}>Not now</button></section></div>
  );
}
