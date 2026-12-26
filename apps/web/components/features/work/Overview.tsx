"use client";
import Link from "next/link";
import { useState } from "react";
import { motion } from "motion/react";
import { AlarmClock, ArrowRight, Check, Mail, PartyPopper, Phone, Reply, Truck, Users } from "lucide-react";
import { figureOf, WORK_STATUS, WORK_STATUS_INFO, type WorkKey, type WorkStatus } from "@sampbidx/core";
import { AnimatedNumber, Skeleton } from "@/components/ui";
import { Avatar } from "@/components/ui/Avatar";
import { cx } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { Failed } from "../ops/Work";
import { useQuery } from "../ops/bits";
import { ChartCard, Columns, Legend } from "../desk/charts";
import { PersonView } from "./Person";
import { COLOR, Fig, Hero, Live, Note, personLink, Rates, RecordsModal, StatusPill, TargetBar, Tracked, useWork, Who, whoQuery, type Board } from "./kit";

/** Everyone at one glance: how many are here, drawn as one ring in the colours of their status. */
function StatusRing({ b }: { b: Board }) {
  const r = 58, len = 2 * Math.PI * r; const parts = WORK_STATUS.filter((s) => b.status[s]); const here = b.status.PROGRESS + b.status.BUSY + b.status.ACTIVE + b.status.AWAY;
  const at = (i: number) => parts.slice(0, i).reduce((a, s) => a + b.status[s], 0); const gap = parts.length > 1 ? 3 : 0;
  return <div className="relative grid size-40 shrink-0 place-items-center sm:size-44"><svg viewBox="0 0 140 140" className="absolute inset-0 -rotate-90" role="img" aria-label={parts.map((s) => `${WORK_STATUS_INFO[s].label}: ${b.status[s]}`).join(", ")}><circle cx="70" cy="70" r={r} fill="none" stroke="#fff" strokeOpacity="0.14" strokeWidth="13" />{parts.map((s, i) => { const l = (b.status[s] / b.headcount) * len; return <motion.circle key={s} cx="70" cy="70" r={r} fill="none" stroke={s === "OFFLINE" ? "#93a8d8" : `color-mix(in oklab, ${WORK_STATUS_INFO[s].color} 78%, #fff)`} strokeWidth="13" initial={{ strokeDasharray: `0 ${len}` }} animate={{ strokeDasharray: `${Math.max(1, l - gap)} ${len}`, strokeDashoffset: -(at(i) / b.headcount) * len }} transition={{ duration: 0.8, ease: "easeOut" }} />; })}</svg>
    <span className="text-center"><AnimatedNumber value={here} className="block text-5xl font-extrabold leading-none tabular-nums" /><span className="mt-1 block text-xs text-white/80"><span>here now, of</span> <span className="tabular-nums">{b.headcount}</span></span></span></div>;
}

export function Overview() {
  const { data: me } = useMe(); if (!me) return <Skeleton className="h-96" />; return me.level === "member" ? <PersonView id={me.id} own /> : <TeamOverview />;
}

function TeamOverview() {
  const { q, set } = useQuery(); const who = whoQuery(q, ["teamId", "role"]); const { data: b, error } = useWork<Board>(`/work/live?${who}&pageSize=12&sort=status`); const [open, setOpen] = useState<WorkKey | null>(null);
  if (!b) return <div className="wk space-y-6">{error ? <Failed e={error} /> : <><Skeleton className="h-80" /><Skeleton className="h-64" /></>}</div>;
  const c = b.totals; const people = `${APP}/work/employees${who ? `?${who}&` : "?"}`; const hour = (h: number) => `${String(h).padStart(2, "0")}`;
  const top = (label: string, v: number, k?: WorkKey, def?: string) => { const body = <><AnimatedNumber value={v} className="block text-2xl font-extrabold leading-none tabular-nums sm:text-[1.7rem]" /><span className="mt-1.5 block hyphens-auto text-xs font-semibold leading-tight text-white/85">{label}</span></>; return k ? <button key={label} type="button" title={figureOf(k).def} disabled={!v} onClick={() => setOpen(k)} className="wk-glass min-w-0 px-3.5 py-3 text-start">{body}</button> : <div key={label} title={def} className="wk-glass min-w-0 px-3.5 py-3">{body}</div>; };
  return <div className="wk space-y-8">
    <Hero title="Employee Work Status" text="Who is here, what everybody is working on and what was finished today, counted from the bidding records." aside={<><Live at={b.at} failed={!!error} /><Tracked light /></>}>
      <div className="mt-6 flex flex-wrap items-center gap-x-8 gap-y-6"><StatusRing b={b} />
        <div className="min-w-0 flex-[1_1_20rem] space-y-3"><div className="flex flex-wrap gap-2">{WORK_STATUS.map((s) => <Link key={s} href={`${people}status=${s}`} title={WORK_STATUS_INFO[s].text} className={cx("wk-glass inline-flex items-center gap-2 px-3 py-1.5 text-xs font-bold hover:border-white/60", !b.status[s] && "opacity-60")}><span aria-hidden className="size-2.5 rounded-full" style={{ background: s === "OFFLINE" ? "#93a8d8" : `color-mix(in oklab, ${WORK_STATUS_INFO[s].color} 78%, #fff)` }} /><span>{WORK_STATUS_INFO[s].label}</span><AnimatedNumber value={b.status[s as WorkStatus]} className="tabular-nums" /></Link>)}</div>
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">{top("Bids created today", c.bid_created, "bid_created")}{top("Costings completed", c.cost_completed, "cost_completed")}{top("Follow-ups sent", c.followups, "followups")}{top("Completed activities", c.activities, "activities")}</div>
          <div className="flex flex-wrap gap-x-6 gap-y-1.5 text-sm text-white/90">{([["bidding", "worked on bidding today"], ["costing", "worked on costing today"], ["followups", "sent follow-ups today"]] as const).map(([k, l]) => <Link key={k} href={`${people}doing=${k}`} className="inline-flex items-center gap-1.5 hover:underline"><Users className="size-4 text-[#7dd3fc]" /><AnimatedNumber value={b.doing[k]} className="font-extrabold tabular-nums" /> <span>{l}</span></Link>)}</div></div></div>
    </Hero>
    <div className="flex flex-wrap items-center gap-2"><Who q={q} set={set} teams={b.teams} person={false} /><span className="flex-1" /><Link href={`${APP}/work/employees`} className="inline-flex items-center gap-1.5 text-sm font-bold text-(--d1) hover:underline"><span>All employees</span><ArrowRight className="size-4" /></Link></div>

    <div className="grid gap-5 xl:grid-cols-12">
      <section aria-label="Bidding" className="desk-panel wk-road p-5 sm:p-6 xl:col-span-7"><Head title="Bidding" note="Today, and where all open bids stand now" color={COLOR.bids} href="/work/details?group=bidding" /><Road c={c} onOpen={setOpen} /></section>
      <section aria-label="Costing" className="desk-panel wk-sheet p-5 sm:p-6 xl:col-span-5"><Head title="Costing" note="Today, and what still waits" color={COLOR.costings} href="/work/details?group=costing" /><Sheet c={c} onOpen={setOpen} /></section>
      <section aria-label="Follow-ups" className="desk-panel wk-mail p-5 sm:p-6 xl:col-span-5"><Head title="Follow-ups" note="Only what was really sent counts" color={COLOR.followups} href="/work/details?group=followups" /><Mails c={c} onOpen={setOpen} /></section>
      <div className="xl:col-span-7"><ChartCard title="Finished work by the hour" note="Today" table={{ head: ["Hour", "Bids", "Costings", "Follow-ups"], rows: b.hours.map((h) => [hour(h.hour), h.bids, h.costings, h.followups]) }}><Columns height={300} data={b.hours.map((h) => ({ key: String(h.hour), label: hour(h.hour), title: `${hour(h.hour)}:00`, value: h.bids + h.costings + h.followups, parts: [{ name: "Bids submitted", value: h.bids, color: COLOR.bids }, { name: "Costings completed", value: h.costings, color: COLOR.costings }, { name: "Follow-ups sent", value: h.followups, color: COLOR.followups }] }))} /><Legend items={[{ name: "Bids submitted", color: COLOR.bids }, { name: "Costings completed", color: COLOR.costings }, { name: "Follow-ups sent", color: COLOR.followups }]} /></ChartCard></div>
    </div>

    <section aria-label="Productivity today" className="desk-panel p-5 sm:p-6"><Head title="Productivity today" note="From work that was due today, not from time online" color="var(--wk-done)" href="/work/compare?period=today" link="Compare" /><div className="mt-5"><Rates r={b.rates} due={b.due} /></div>
      {b.teamTargets.length > 0 && <div className="mt-6 border-t pt-5"><h3 className="text-sm font-extrabold">Team targets</h3><div className="mt-3 grid gap-x-8 gap-y-4 sm:grid-cols-2 lg:grid-cols-3">{b.teamTargets.map((t) => <div key={t.id}><div className="mb-1 text-xs muted" data-no-translate>{t.team.name}</div><TargetBar t={t} /></div>)}</div></div>}</section>

    <div className="grid gap-5 xl:grid-cols-12">
      <section aria-label="Employees now" className="desk-panel p-5 sm:p-6 xl:col-span-7"><Head title="Employees now" color="var(--d1)" href="/work/employees" link="All cards" /><ul className="mt-3 divide-y">{b.people.map((p) => <li key={p.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-3"><Avatar id={p.id} name={p.name} photo={p.photo} size={40} hideStatus ring={`color-mix(in oklab, ${WORK_STATUS_INFO[p.status].color} 70%, transparent)`} /><div className="min-w-0 flex-[1_1_10rem]"><Link href={personLink(p.id)} className="font-bold hover:underline" data-no-translate>{p.name}</Link><div className="text-xs">{p.current ? <TaskLine p={p} /> : <span className="muted">No task open</span>}</div></div><StatusPill s={p.status} small /><div className="text-xs max-sm:w-full max-sm:ps-14 sm:w-24 sm:text-end"><b className="text-base tabular-nums">{p.counts.activities}</b> <span className="muted">finished</span></div></li>)}</ul>{b.total > b.people.length && <Link href={`${APP}/work/employees`} className="mt-2 inline-block text-sm font-bold text-(--d1) hover:underline">Show everyone</Link>}</section>
      <section aria-label="Needs attention" className="desk-panel self-start p-5 sm:p-6 xl:col-span-5"><Head title="Needs attention" note="Work past its deadline. Offer help first." color="var(--bad)" />{!b.attention.length ? <div className="mt-6 grid justify-items-center gap-2 rounded-2xl bg-(--surface-2) p-6 text-center text-sm"><PartyPopper className="size-7 text-(--ok)" /><b>Nothing is overdue</b></div> : <ul className="mt-3 divide-y">{b.attention.map((p) => <li key={p.id} className="flex items-center gap-3 py-3"><Avatar id={p.id} name={p.name} photo={p.photo} size={36} hideStatus /><Link href={personLink(p.id)} className="min-w-0 flex-1 truncate font-semibold hover:underline" data-no-translate>{p.name}</Link><span className="text-end text-xs">{p.bids > 0 && <span className="block"><b className="tabular-nums">{p.bids}</b> <span>overdue bids</span></span>}{p.followups > 0 && <span className="block"><b className="tabular-nums">{p.followups}</b> <span>overdue follow-ups</span></span>}</span></li>)}</ul>}</section>
    </div>
    <Note />{open && <RecordsModal figure={open} query={new URLSearchParams([...new URLSearchParams(who), ["period", "today"]]).toString()} onClose={() => setOpen(null)} />}
  </div>;
}
const TaskLine = ({ p }: { p: Board["people"][number] }) => <span><span className="muted">{p.current!.text}</span> {p.current!.ref && (p.current!.link ? <Link href={`${APP}${p.current!.link}`} className="font-mono font-bold text-(--accent) hover:underline" data-no-translate>{p.current!.ref}</Link> : <span className="font-mono" data-no-translate>{p.current!.ref}</span>)}</span>;

export const Head = ({ title, note, color, href, link = "Details" }: { title: string; note?: string; color: string; href?: string; link?: string }) => <div className="flex items-start gap-3"><span aria-hidden className="mt-1 h-6 w-1.5 shrink-0 rounded-full" style={{ background: color }} /><div className="min-w-0 flex-1"><h2 className="text-lg font-extrabold leading-tight tracking-tight">{title}</h2>{note && <p className="mt-0.5 text-xs muted">{note}</p>}</div>{href && <Link href={`${APP}${href}`} className="shrink-0 text-sm font-bold text-(--d1) hover:underline">{link}</Link>}</div>;
type Part = { c: Board["totals"]; onOpen: (k: WorkKey) => void };

/** Bidding is a road: what came in, what is on the way, what arrived. */
export function Road({ c, onOpen }: Part) {
  const stops: { k: WorkKey; c: string }[] = [{ k: "bid_progress", c: "var(--wk-bid)" }, { k: "bid_hold", c: "var(--wk-cost)" }, { k: "bid_client", c: "var(--wk-fu)" }]; const max = Math.max(1, ...stops.map((s) => c[s.k]));
  return <div className="@container"><div className="mt-4 grid grid-cols-3 gap-1 @md:grid-cols-5">{(["rfq_assigned", "rfq_processed", "bid_created", "bid_submitted", "bid_completed"] as const).map((k) => <Fig key={k} k={k} c={c} onOpen={onOpen} big />)}</div>
    <div className="mt-4 space-y-2.5 border-t pt-4">{stops.map((s) => <button key={s.k} type="button" disabled={!c[s.k]} onClick={() => onOpen(s.k)} title={figureOf(s.k).def} className="group flex w-full items-center gap-3 text-start"><span className="w-28 shrink-0 text-sm font-semibold group-enabled:group-hover:underline">{figureOf(s.k).label}</span><span className="h-6 min-w-0 flex-1 overflow-hidden rounded-lg bg-(--surface-2)"><motion.span className="block h-full rounded-lg" style={{ background: s.c }} initial={{ width: 0 }} animate={{ width: `${(c[s.k] / max) * 100}%` }} transition={{ duration: 0.8 }} /></span><b className="w-9 text-end tabular-nums">{c[s.k]}</b></button>)}</div>
    <div className="mt-4 grid grid-cols-3 gap-1 border-t pt-3 @md:grid-cols-5">{(["bid_pending", "bid_overdue", "bid_won", "bid_lost", "bid_rejected"] as const).map((k) => <Fig key={k} k={k} c={c} onOpen={onOpen} loud={k === "bid_overdue"} />)}</div></div>;
}
/** Costing is a sheet: one line for every step, the amount at the end. */
export function Sheet({ c, onOpen }: Part) {
  const line = (k: WorkKey, now?: boolean) => <button key={k} type="button" disabled={!c[k]} onClick={() => onOpen(k)} title={figureOf(k).def} className="wk-rule flex h-11 w-full items-center gap-3 text-start text-sm enabled:hover:text-(--wk-cost)"><span className={cx("size-2 shrink-0 rounded-full", now && "ring-2 ring-(--wk-cost) ring-offset-0")} style={now ? undefined : { background: "var(--wk-cost)" }} /><span className="min-w-0 flex-1 truncate font-semibold">{figureOf(k).label}</span>{now && <span className="text-xs muted">now</span>}<AnimatedNumber value={c[k]} className="w-10 text-end text-lg font-extrabold tabular-nums" /></button>;
  return <div className="mt-3">{(["cost_prepared", "cost_completed", "cost_revised", "cost_approved", "cost_rejected"] as const).map((k) => line(k))}{(["cost_pending", "cost_progress", "cost_waiting"] as const).map((k) => line(k, true))}</div>;
}
/** Follow-ups are messages: how they went out and what came back. */
export function Mails({ c, onOpen }: Part) {
  const ways: { k: WorkKey; I: typeof Mail }[] = [{ k: "fu_client", I: Mail }, { k: "fu_vendor", I: Truck }, { k: "fu_manual", I: Phone }];
  return <><div className="mt-4 flex items-end gap-3"><AnimatedNumber value={c.followups} className="text-5xl font-extrabold leading-none tabular-nums text-(--wk-fu)" /><span className="pb-1 text-sm font-semibold">{figureOf("followups").label}</span></div>
    <div className="mt-4 grid grid-cols-3 gap-2">{ways.map(({ k, I }) => <button key={k} type="button" disabled={!c[k]} title={figureOf(k).def} onClick={() => onOpen(k)} className="min-w-0 rounded-2xl rounded-es-sm border bg-(--surface-solid) p-3 text-start enabled:hover:border-(--wk-fu)"><I className="size-4 text-(--wk-fu)" /><AnimatedNumber value={c[k]} className="mt-2 block text-xl font-extrabold leading-none tabular-nums" /><span className="mt-1 block text-xs leading-tight muted">{figureOf(k).label}</span></button>)}</div>
    <div className="mt-3 flex flex-wrap gap-2 text-xs">{([["fu_replies", Reply], ["fu_auto", Check], ["fu_failed", AlarmClock]] as const).map(([k, I]) => <button key={k} type="button" disabled={!c[k]} title={figureOf(k).def} onClick={() => onOpen(k)} className="inline-flex items-center gap-1.5 rounded-full border bg-(--surface-solid) px-3 py-1.5 font-semibold enabled:hover:border-(--wk-fu)"><I className={cx("size-3.5", k === "fu_failed" && c[k] > 0 && "text-(--bad)")} /><span>{figureOf(k).label}</span><b className="tabular-nums">{c[k]}</b></button>)}</div>
    <div className="mt-3 grid grid-cols-3 gap-1 border-t pt-3">{(["fu_pending", "fu_overdue", "fu_tomorrow"] as const).map((k) => <Fig key={k} k={k} c={c} onOpen={onOpen} loud={k === "fu_overdue"} />)}</div></>;
}

