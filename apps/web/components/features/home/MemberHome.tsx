"use client";
import { useMemo, type ReactNode } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, Bell, CalendarClock, CheckCircle2, CirclePlus, FileStack, ListChecks, Palette, ShieldCheck, UserRound } from "lucide-react";
import { OPEN_STAGES, PRE_SUBMISSION_STAGES } from "@sampbidx/core";
import { AnimatedNumber, Badge, Empty, Skeleton } from "@/components/ui";
import { Ring } from "@/components/charts";
import { Panel } from "@/components/features/DashboardBits";
import { Recommendations, WidgetBoard, recommend, type Widget } from "@/components/features/WidgetBoard";
import { Countdown, PeriodPicker, PriorityBadge, hours, pct } from "@/components/features/ops/bits";
import { METRIC, PATH, Timeline, Upcoming, useDash } from "@/components/features/ops/Dashboards";
import { TaskList, type Task } from "@/components/features/ops/Work";
import { Prop, RoleScene, Stage, StageLink } from "@/components/roles";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { StartCard } from "../guide/Start";
import { cx, dayOf, fmtMoney } from "@/lib/format";
import { NotesPanel, greeting, today } from "./bits";

type Mine = { items: { id: string; ref: string; title: string; stage: string; stageLabel: string; priority: string; client: string | null; dueAt: string | null; internalDeadline: string | null; overdue: boolean }[]; total: number };
const sky = () => { const h = new Date().getHours(); return h < 11 ? "morning" : h < 17 ? "noon" : "evening"; };
const NOON = "T12:00:00Z";
/** How far a bid has come, from its place in the order of stages */
const progress = (stage: string) => { const i = (OPEN_STAGES as string[]).indexOf(stage); return i < 0 ? 100 : Math.round(((i + 1) / OPEN_STAGES.length) * 100); };

/** The personal workspace of a Bid Executive: today first, then the own bids. */
export function MemberHome({ base }: { base: string }) {
  const { data: me } = useMe(); const { q, set, qs, data: d, error } = useDash(); const see = (k: string, l?: "edit") => canUse(me, k, l); const work = see("rfqs") || see("bids");
  const { data: tasks } = useApi<Task[]>(work ? "/ops/tasks" : null, { refreshInterval: 60_000 }); const { data: old } = useApi<Parameters<typeof recommend>[0]>(see("dashboard") ? "/dashboard" : null);
  const { data: mine } = useApi<Mine>(see("rfqs") ? `/ops/rfqs?mine=true&period=all&stage=${PRE_SUBMISSION_STAGES.join(",")}&sort=dueAt&dir=asc&pageSize=6` : null, { refreshInterval: 60_000 });
  // The next seven days with what is due on each of them
  const week = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, i) => { const x = new Date(`${dayOf(new Date())}${NOON}`); x.setUTCDate(x.getUTCDate() + i); return { date: x, n: 0 }; }); const by = new Map(days.map((x) => [x.date.toISOString().slice(0, 10), x]));
    for (const t of tasks ?? []) { if (!t.dueAt) continue; const at = new Date(t.dueAt); const slot = +at < Date.now() ? days[0] : by.get(dayOf(at)); if (slot) slot.n++; }
    return days;
  }, [tasks]);
  if (!me) return null;
  const href = (k: string) => `${base}/${PATH[d!.metrics[k].on]}?${qs}&mine=true&metric=${k}`; const lang = document.documentElement.lang || undefined;
  const next = [...(tasks ?? [])].filter((t) => t.dueAt).sort((a, b) => +new Date(a.dueAt!) - +new Date(b.dueAt!))[0]; const due = week[0].n;
  const chips = (keys: string[], labels: Record<string, string> = {}, cols = "@2xl:grid-cols-3 @4xl:grid-cols-4 @7xl:grid-cols-6") => <div className={cx("grid grid-cols-[repeat(auto-fill,minmax(8.75rem,1fr))] gap-2.5", cols)}>{keys.filter((k) => d?.metrics[k]).map((k) => <Link key={k} href={href(k)} className="chip-tile" style={{ ["--tone" as string]: METRIC[k].tone }}><span className="chip-icon">{METRIC[k].icon}</span><span className="min-w-0"><AnimatedNumber value={d!.metrics[k].value} className="block text-xl font-extrabold leading-tight" /><span className="block text-xs leading-tight muted">{labels[k] ?? METRIC[k].label}</span></span></Link>)}</div>;
  const ring = (value: number | null, name: string, color: string, sub: ReactNode) => <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center"><Ring value={value ?? 0} max={100} size={104} thickness={11} color={color} label={<span className="text-xl font-extrabold tabular-nums">{value === null ? "–" : `${value}%`}</span>} /><span className="text-sm font-bold">{name}</span><span className="text-xs muted">{sub}</span></div>;
  const m = (k: string) => d?.metrics[k]?.value ?? 0; const doneRate = m("received") ? Math.min(100, Math.round((m("completed") / m("received")) * 100)) : null;
  const widgets: Widget[] = !d ? [] : [
    ...(work ? [{ id: "my_now", title: "My work right now", span: "full" as const, node: <Panel title="My work right now">{chips(["newly_assigned", "in_progress", "awaiting_vendor", "quotation_prep", "awaiting_approval", "ready", "awaiting_client", "upcoming", "overdue", "followups_today", "followups_overdue"])}</Panel> }] : []),
    ...(work ? [{ id: "my_tasks", title: "My tasks", span: "half" as const, node: <Panel title="My tasks" action={<Link href={`${base}/tasks`} className="flex items-center gap-1 text-xs font-bold text-(--accent)"><span>All tasks</span><ArrowRight className="size-3.5 rtl:rotate-180" /></Link>}>{tasks ? <TaskList tasks={tasks.slice(0, 5)} base={base} compact /> : <Skeleton className="h-48" />}</Panel> }] : []),
    ...(see("rfqs") ? [{ id: "my_bids", title: "My assigned bids", span: "half" as const, node: (
      <Panel title="My assigned bids" action={<Link href={`${base}/rfqs?mine=true`} className="flex items-center gap-1 text-xs font-bold text-(--accent)"><span>All my bids</span><ArrowRight className="size-3.5 rtl:rotate-180" /></Link>}>{!mine ? <Skeleton className="h-48" /> : !mine.items.length ? <Empty icon={<FileStack />} title="No bids to prepare right now" /> : <ul className="space-y-3">{mine.items.map((b, i) => { const p = progress(b.stage); return <li key={b.id}><Link href={`${base}/rfqs/${b.id}`} className="group block rounded-2xl px-2 py-1.5 transition hover:bg-(--surface-2)"><span className="flex items-center gap-2"><b className="min-w-0 flex-1 truncate text-sm group-hover:text-(--accent)" title={b.title} data-no-translate>{b.title}</b><PriorityBadge p={b.priority} /></span><span className="my-1.5 block h-2 overflow-hidden rounded-full bg-(--surface-2)"><motion.span className="block h-full rounded-full bg-[linear-gradient(90deg,var(--accent),var(--accent-2))]" initial={{ width: 0 }} animate={{ width: `${p}%` }} transition={{ duration: 0.8, delay: i * 0.06 }} /></span><span className="flex flex-wrap items-center justify-between gap-2 text-xs muted"><span>{b.stageLabel}</span><Countdown at={b.internalDeadline && (!b.dueAt || b.internalDeadline < b.dueAt) ? b.internalDeadline : b.dueAt} /></span></Link></li>; })}</ul>}</Panel>
    ) }] : []),
    ...(work ? [{ id: "my_win", title: "My performance", span: "half" as const, node: <Panel title="My performance"><div className="flex flex-wrap items-start justify-around gap-5">{ring(d.winRate, "Win rate", "var(--accent)", d.winRate === null ? pct(null) : <>{m("won")} <span>won</span>, {m("lost")} <span>lost</span></>)}{ring(doneRate, "Completed", "var(--accent-2)", doneRate === null ? "No bids in this period" : <>{m("completed")} / {m("received")} <span>bids</span></>)}</div><div className="mt-4 flex flex-wrap items-center justify-center gap-2 text-xs muted">{d.wonValue && Number(d.wonValue.total) > 0 && <Badge tone="ok">{fmtMoney(d.wonValue.total, d.base)} won</Badge>}<span><span>Average time to submit</span>: <b className="text-(--text)">{hours(d.processingHours)}</b></span></div></Panel> }] : []),
    ...(work ? [{ id: "my_deadlines", title: "Upcoming deadlines", span: "half" as const, node: <Panel title="Upcoming deadlines"><Upcoming d={{ ...d, upcoming: d.upcoming.slice(0, 6) }} base={base} narrow /></Panel> }] : []),
    ...(work ? [{ id: "my_period", title: "In the chosen period", span: "full" as const, node: <Panel title="In the chosen period">{chips(["received", "submitted", "completed", "won", "lost"], { received: "My total bids" }, "@2xl:grid-cols-3 @4xl:grid-cols-5")}</Panel> }] : []),
    ...(work ? [{ id: "my_activity", title: "Recent activity", span: "third" as const, node: <Panel title="Recent activity"><Timeline d={{ ...d, activity: d.activity.slice(0, 6) }} base={base} /></Panel> }] : []),
    ...(see("notifications") ? [{ id: "notes", title: "Notifications", span: "third" as const, node: <NotesPanel level="member" /> }] : []),
    { id: "my_space", title: "My settings", span: "third", node: <Panel title="My settings"><div className="mb-3 flex items-center gap-3 rounded-2xl bg-(--surface-2) p-3"><Prop name="settings" size={64} /><p className="text-sm muted">Make this workspace yours. Nothing here changes what others see.</p></div><ul className="space-y-1">{([["/profile", "My Profile", <UserRound key="a" className="size-4" />], ["/account", "Colours, language and motion", <Palette key="b" className="size-4" />], ["/account", "Password and two-step sign-in", <ShieldCheck key="c" className="size-4" />], ...(see("notifications") ? [["/notifications", "Notifications", <Bell key="d" className="size-4" />] as const] : [])] as const).map(([to, name, icon]) => <li key={name}><Link href={`${base}${to}`} className="flex items-center gap-3 rounded-2xl px-3 py-2.5 text-sm font-semibold transition hover:bg-(--surface-2)"><span className="text-(--accent)">{icon}</span><span className="flex-1">{name}</span><ArrowRight className="size-4 muted rtl:rotate-180" /></Link></li>)}</ul></Panel> },
    ...(old && work ? [{ id: "recs", title: "Recommended next steps", span: "full" as const, node: <Recommendations items={recommend(old, base, see("approvals"))} /> }] : []),
  ];
  return (
    <div className="space-y-6">
      <Stage role="member" data-sky={sky()} className="px-5 pb-5 pt-6 md:px-9 md:pb-7">
        <span className="sun -end-10 -top-14 -z-10 size-28 opacity-80 md:size-44" aria-hidden />
        <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <motion.div initial={{ opacity: 0, y: 26, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: "spring", stiffness: 150, damping: 18 }}>
            <p className="stage-soft text-sm font-bold">{today()}</p>
            <h1 className="mt-1 text-3xl font-black leading-tight tracking-tight md:text-5xl"><span>{greeting()}</span>, <span data-no-translate>{me.name.split(" ")[0]}</span></h1>
            <p className="stage-soft mt-2 text-base">{!work ? "Welcome to your workspace." : !tasks ? "Loading your tasks" : due ? <><b>{due}</b> <span>{due > 1 ? "tasks need you today." : "task needs you today."}</span></> : tasks.length ? "Nothing is due today. Your next tasks are below." : "Your desk is clear."}</p>
            {next && <Link href={`${base}${next.link}`} className="stage-tile mt-4 flex max-w-xl flex-wrap items-center gap-x-3 gap-y-2 sm:flex-nowrap rounded-3xl px-4 py-3"><span className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[linear-gradient(140deg,#7c4bf0,#d6477f)] text-white"><CalendarClock className="size-5" /></span><span className="min-w-0 flex-1 basis-40"><span className="stage-soft block text-xs font-bold">Next up</span><span className="block truncate font-bold" title={next.title}><span>{next.name}</span> · <span data-no-translate>{next.title || next.ref}</span></span></span><span className="shrink-0 rounded-full bg-(--surface-solid) px-2.5 py-1 text-(--text)"><Countdown at={next.dueAt} /></span></Link>}
            <div className="mt-4 flex flex-wrap gap-2.5">{work && <StageLink href={`${base}/tasks`} main icon={<ListChecks className="size-4" />}>My tasks</StageLink>}{see("rfqs") && <StageLink href={`${base}/rfqs?mine=true`} icon={<FileStack className="size-4" />}>My bids</StageLink>}{see("bids", "edit") && <StageLink href={`${base}/bids/new`} icon={<CirclePlus className="size-4" />}>New bid</StageLink>}</div>
          </motion.div>
          <RoleScene role="member" className="mx-auto -my-4 hidden w-full max-w-[430px] lg:block" />
        </div>
        {work && <ol className="mt-5 grid grid-cols-7 gap-1.5 sm:gap-2.5" aria-label="The next seven days">{week.map((x, i) => (
          <motion.li key={i} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.2 + i * 0.05 }} className={cx("stage-tile flex min-w-0 flex-col items-center rounded-2xl px-1 py-2 text-center", !i && "ring-2 ring-[#7c4bf0]")}>
            <span className="stage-soft text-[0.7rem] font-bold">{x.date.toLocaleDateString(lang, { weekday: "short", timeZone: "UTC" })}</span><b className="text-lg leading-tight tabular-nums">{x.date.getUTCDate()}</b>
            {x.n ? <span className="mt-1 rounded-full bg-[#b3246b] px-1.5 text-[0.7rem] font-bold leading-5 text-white" title={`${x.n} due`}>{x.n}</span> : <CheckCircle2 className="mt-1 size-4 opacity-35" aria-label="Nothing due" />}
          </motion.li>
        ))}</ol>}
      </Stage>
      <StartCard />
      {error && !d ? <div className="card p-6 text-sm text-(--bad)">{(error as Error).message}</div> : !d ? <div className="grid grid-cols-2 gap-3 md:grid-cols-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div> : <WidgetBoard level="member" widgets={widgets} lead={<PeriodPicker q={q} set={set} fallback="this_month" />} />}
    </div>
  );
}
