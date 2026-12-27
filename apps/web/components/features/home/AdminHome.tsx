"use client";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, Briefcase, CheckSquare, CirclePlus, Inbox, UserCheck } from "lucide-react";
import { AnimatedNumber, Empty, Skeleton } from "@/components/ui";
import { HBars } from "@/components/charts";
import { Panel } from "@/components/features/DashboardBits";
import { Recommendations, WidgetBoard, recommend, type Widget } from "@/components/features/WidgetBoard";
import { FilterPanel, Metric, PeriodPicker, PriorityBadge, Countdown, hours } from "@/components/features/ops/bits";
import { Cards, METRIC, Money, PATH, PerfTable, Timeline, Trend, Upcoming, useDash } from "@/components/features/ops/Dashboards";
import { RoleScene, Stage, StageLink } from "@/components/roles";
import { SECTIONS } from "@/lib/sections";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { StartCard } from "../guide/Start";
import { cx, fmtMoney, timeAgo, numLocale } from "@/lib/format";
import { HubTile, NotesPanel, greeting, today, useHub } from "./bits";
import { CompanyName } from "@/components/features/logos/Mark";

type Quote = { id: string; ref: string; title: string; client: string; currency: string; value: string | null; owner: string | null; requestedAt: string | null };
type Center = { quotations: Quote[]; reviews: { id: string }[]; assignments: { id: string; ref: string; title: string; priority: string; dueAt: string | null; client: string | null }[]; rights: { decide: boolean; assign: boolean } };
/** The line a bid runs along, from arriving to leaving */
const LINE: [string, string][] = [["new", "New"], ["unassigned", "Unassigned"], ["evaluation", "Evaluation"], ["awaiting_vendor", "With vendors"], ["quotation_prep", "Quotation"], ["awaiting_approval", "Approval"]];

/** The control room of a Bid Manager: the line of bids on top, work in the middle, short lists at the side. */
export function AdminHome({ base }: { base: string }) {
  const { data: me } = useMe(); const { q, set, qs, data: d, error } = useDash(); const see = (k: string, l?: "edit") => canUse(me, k, l);
  const { data: old } = useApi<Parameters<typeof recommend>[0]>(see("dashboard") ? "/dashboard" : null); const hub = useHub(see("dashboard")); const { data: center } = useApi<Center>(see("approvals") ? "/ops/approval-center" : null, { refreshInterval: 60_000 });
  if (!me) return null;
  const href = (k: string) => `${base}/${PATH[d!.metrics[k].on]}?${qs}&metric=${k}`; const work = see("bids") || see("rfqs");
  const link = (to: string, text: string) => <Link href={`${base}${to}`} className="text-xs font-semibold text-(--accent)">{text}</Link>;
  const line = d ? LINE.filter(([k]) => d.metrics[k]) : [];
  const widgets: Widget[] = !d ? [] : [
    ...(work ? [{ id: "ops_now", title: "Where work stands now", span: "full" as const, node: <Panel title="Where work stands now"><Cards d={d} href={href} keys={["assigned", "followups_pending", "overdue", "upcoming"]} /></Panel> }] : []),
    ...(see("approvals") ? [{ id: "ops_approvals", title: "Waiting for your decision", span: "third" as const, node: (
      <Panel title="Waiting for your decision" action={link("/approvals", "Open")}>{!center ? <Skeleton className="h-40" /> : !center.quotations.length ? <Empty icon={<CheckSquare />} title="Nothing waits for approval" /> : <ul className="space-y-2">{center.quotations.slice(0, 5).map((a) => <li key={a.id}><Link href={`${base}/approvals`} className="block rounded-lg border border-s-[3px] border-s-(--accent-3) px-3 py-2 transition hover:border-(--accent)"><span className="block truncate text-sm font-semibold" title={a.title} data-no-translate>{a.title}</span><span className="flex flex-wrap items-baseline justify-between gap-x-2 text-xs muted"><CompanyName name={a.client} mark="size-5 text-[0.55rem]" />{a.value && <b className="tabular-nums text-(--text)">{fmtMoney(a.value, a.currency)}</b>}</span>{a.requestedAt && <span className="block text-xs muted"><span data-no-translate>{a.owner ?? a.ref}</span> · {timeAgo(a.requestedAt)}</span>}</Link></li>)}</ul>}
        {!!center?.reviews.length && <p className="mt-2 text-xs muted"><b>{center.reviews.length}</b> <span>more requests for review</span></p>}</Panel>
    ) }] : []),
    ...(work ? [{ id: "ops_period", title: "In the chosen period", span: "wide" as const, node: <Panel title="In the chosen period"><div className="space-y-3"><Cards d={d} href={href} keys={["received", "submitted", "won", "lost", "cancelled"]} /><div className="grid grid-cols-2 gap-3 @4xl:grid-cols-4"><Money v={d.quotedValue} label="Total quoted value" tone="#2563eb" href={d.metrics.submitted && href("submitted")} /><Money v={d.wonValue} label="Total won value" tone="#16a34a" href={d.metrics.won && href("won")} /><Metric label="Win rate" tone="#0d9488" text={d.winRate === null ? "–" : `${d.winRate}%`} sub={d.winRate === null ? "No decisions yet" : "Won ÷ (won + lost)"} href={see("bi_overview") ? `${base}/analytics?${qs}` : undefined} /><Metric label="Average time to submit" tone="#7c3aed" text={d.processingHours === null ? "–" : hours(d.processingHours)} sub={d.processed ? `Received to submitted, ${d.processed} bids` : "No submissions yet"} href={d.metrics.submitted && href("submitted")} /></div></div></Panel> }] : []),
    ...(work ? [
      { id: "ops_deadlines", title: "Upcoming deadlines", span: "third" as const, node: <Panel title="Upcoming deadlines" action={d.metrics.upcoming && <Link href={href("upcoming")} className="text-xs font-semibold text-(--accent)">See all</Link>}><Upcoming d={{ ...d, upcoming: d.upcoming.slice(0, 6) }} base={base} narrow /></Panel> },
      { id: "ops_monthly", title: "Monthly performance", span: "wide" as const, node: <Panel title="Monthly performance"><Trend d={d} /></Panel> },
    ] : []),
    ...(see("notifications") ? [{ id: "notes", title: "Notifications", span: "third" as const, node: <NotesPanel level="admin" take={5} /> }] : []),
    ...(work ? [{ id: "ops_stages", title: "Open bids by stage", span: "wide" as const, node: <Panel title="Open bids by stage">{d.stages.length ? <ul className="grid gap-x-8 gap-y-2.5 @2xl:grid-cols-2">{d.stages.map((s) => <li key={s.key}><Link href={`${base}/rfqs?stage=${s.key}`} className="block hover:text-(--accent)"><span className="mb-1 flex justify-between text-sm"><span>{s.label}</span><b className="tabular-nums">{s.count}</b></span><span className="block h-2 overflow-hidden rounded-sm bg-(--surface-2)"><motion.span className="block h-full rounded-sm bg-[linear-gradient(90deg,var(--accent),var(--accent-2))]" initial={{ width: 0 }} animate={{ width: `${(s.count / Math.max(...d.stages.map((x) => x.count))) * 100}%` }} transition={{ duration: 0.7 }} /></span></Link></li>)}</ul> : <Empty icon={<Inbox className="size-6" />} title="No open bids" />}</Panel> }] : []),
    ...(work ? [{ id: "ops_activity", title: "Team activity", span: "wide" as const, node: <Panel title="Team activity"><Timeline d={{ ...d, activity: d.activity.slice(0, 8) }} base={base} /></Panel> }] : []),
    ...(see("rfq_assignment") && center?.rights.assign ? [{ id: "ops_assign", title: "New bids without a person", span: "third" as const, node: <Panel title="New bids without a person" action={link("/workload", "Allocate")}>{!center.assignments.length ? <Empty icon={<UserCheck />} title="Every new bid has a person" /> : <ul className="divide-y">{center.assignments.slice(0, 5).map((a) => <li key={a.id}><Link href={`${base}/rfqs/${a.id}`} className="block rounded-lg px-1 py-2 hover:bg-(--surface-2)"><span className="block truncate text-sm font-semibold" title={a.title} data-no-translate>{a.title}</span><span className="mt-1 flex flex-wrap items-center gap-2"><PriorityBadge p={a.priority} /><Countdown at={a.dueAt} /></span></Link></li>)}</ul>}</Panel> }] : []),
    { id: "ops_coord", title: "Coordination", span: "full", node: (
      <Panel title="Coordination"><div className="grid grid-cols-2 gap-3 @3xl:grid-cols-4">
        {hub?.vendors && <HubTile className="hub-tile rounded-xl! min-h-32!" href={see("vendor_dashboard") ? `${base}/dashboards/vendors` : `${base}/vendors`} title="Vendor coordination" value={hub.requests ? hub.requests.waiting.toLocaleString(numLocale()) : hub.vendors.total.toLocaleString(numLocale())} line={hub.requests ? "price requests waiting for vendors" : "vendors in the directory"} section={SECTIONS.vendors} />}
        {hub?.clients && <HubTile className="hub-tile rounded-xl! min-h-32!" href={`${base}/clients`} title="Clients" value={hub.clients.total.toLocaleString(numLocale())} line={<><b>{hub.clients.addedThisMonth}</b> <span>added this month</span></>} section={SECTIONS.clients} />}
        {hub?.projects && <HubTile className="hub-tile rounded-xl! min-h-32!" href={`${base}/dashboards/projects`} title="Active projects" value={hub.projects.active.toLocaleString(numLocale())} line={hub.projects.late ? <><b>{hub.projects.late}</b> <span>past their end date</span></> : "none past its end date"} section={SECTIONS.projects} />}
        {hub?.people && <HubTile className="hub-tile rounded-xl! min-h-32!" href={`${base}/people`} title="My team" value={hub.people.active.toLocaleString(numLocale())} line={hub.people.pending ? <><b>{hub.people.pending}</b> <span>waiting to activate</span></> : "active people"} section={SECTIONS.team} />}
        {!hub && [1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-32" />)}
      </div></Panel>
    ) },
    ...(see("team_performance") ? [
      { id: "ops_team", title: "Performance of people", span: "full" as const, node: <Panel title="Performance of people" action={link("/team", "Team")}><PerfTable rows={d.team} base={base} qs={qs} link currency={d.base} /></Panel> },
      { id: "ops_productivity", title: "Team productivity", span: "half" as const, node: <Panel title="Submitted bids per person">{d.team.some((p) => p.submitted) ? <HBars data={[...d.team].sort((a, b) => b.submitted - a.submitted).slice(0, 8).map((p) => ({ label: p.name, value: p.submitted, sub: `${p.completed} completed` }))} /> : <Empty icon={<Briefcase />} title="Nobody has submitted a bid in this period" />}</Panel> },
    ] : []),
    ...(old && work ? [{ id: "recs", title: "Recommended next steps", span: "half" as const, node: <Recommendations items={recommend(old, base, see("approvals"))} /> }] : []),
  ];
  const waiting = d?.metrics.awaiting_approval?.value ?? 0;
  return (
    <div className="space-y-5">
      <Stage role="admin" className="px-5 pb-5 pt-5 md:px-7">
        <div className="grid grid-cols-1 items-center gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,300px)]">
          <motion.div initial={{ opacity: 0, x: -22 }} animate={{ opacity: 1, x: 0 }} transition={{ duration: 0.4 }}>
            <p className="stage-soft text-sm font-semibold"><span>{today()}</span></p>
            <h1 className="mt-0.5 text-2xl font-extrabold leading-tight tracking-tight md:text-4xl"><span>{greeting()}</span>, <span data-no-translate>{me.name.split(" ")[0]}</span></h1>
            <p className="stage-soft mt-1.5 text-sm"><b data-no-translate>{me.team?.name ?? me.tenant?.name}</b> · <span>Live figures from your bids. Click any figure to open the list behind it.</span></p>
            <div className="mt-4 flex flex-wrap gap-2">{see("approvals") && <StageLink href={`${base}/approvals`} main icon={<CheckSquare className="size-4" />}><span>Approvals</span>{waiting > 0 && <span className="rounded-md bg-(--accent-3) px-1.5 text-xs text-white">{waiting}</span>}</StageLink>}{work && <StageLink href={`${base}/rfqs`} icon={<Inbox className="size-4" />}>Assigned bids</StageLink>}{see("bids", "edit") && <StageLink href={`${base}/bids/new`} icon={<CirclePlus className="size-4" />}>New bid</StageLink>}</div>
          </motion.div>
          <RoleScene role="admin" className="-my-3 hidden lg:block" />
        </div>
        {(!d || line.length > 0) && (
          <div className="mt-4">
            <ol className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6">{!d ? LINE.map(([k]) => <li key={k} className="stage-tile h-[74px] rounded-lg" />) : line.map(([k, name], i) => (
              <motion.li key={k} initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: 0.12 + i * 0.07 }}>
                <Link href={href(k)} className={cx("stage-tile group flex h-full items-center gap-2 rounded-lg px-2.5 py-2.5", k === "awaiting_approval" && d.metrics[k].value > 0 && "bg-[color-mix(in_srgb,#ffb547_34%,transparent)]!")}><span className="shrink-0">{METRIC[k].icon}</span><span className="min-w-0 flex-1"><span className="stage-soft block text-xs font-semibold leading-tight">{name}</span><AnimatedNumber value={d.metrics[k].value} className="text-2xl font-extrabold leading-tight" /></span><ArrowRight className="hidden size-4 min-[480px]:max-xl:block 2xl:block shrink-0 opacity-50 transition group-hover:translate-x-1 group-hover:opacity-100 rtl:rotate-180" /></Link>
              </motion.li>
            ))}</ol>
            <div className="belt mt-2.5" aria-hidden />
          </div>
        )}
      </Stage>
      <StartCard />
      {error && !d ? <div className="card p-6 text-sm text-(--bad)">{(error as Error).message}</div> : !d ? <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]"><Skeleton className="h-96" /><Skeleton className="h-96" /></div>
        : <WidgetBoard level="admin" base="columns" widgets={widgets} lead={<><PeriodPicker q={q} set={set} fallback="this_month" /><FilterPanel q={q} set={set} /></>} />}
    </div>
  );
}
