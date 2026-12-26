"use client";
import { Avatar } from "@/components/ui/Avatar";
import Link from "next/link";
import { useMemo } from "react";
import { AlarmClock, ArrowRight, Ban, BellRing, CalendarClock, CheckSquare, CircleDot, ClipboardCheck, ClipboardList, FileClock, FileText, Hourglass, Inbox, ListChecks, Send, ThumbsDown, Trophy, Truck, UserCheck, UserX } from "lucide-react";
import { Badge, Button, Empty, PageHeader, Skeleton, Stagger } from "@/components/ui";
import { AreaTrend, HBars, Ring } from "@/components/charts";
import { Panel } from "@/components/features/DashboardBits";
import { Recommendations, WidgetBoard, recommend, type Widget } from "@/components/features/WidgetBoard";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { cx, fmtDateTime, fmtMoney, timeAgo } from "@/lib/format";
import { Countdown, FILTER_KEYS, FilterPanel, Metric, PeriodPicker, PriorityBadge, hours, pct, useQuery } from "./bits";
import { TaskList, type Task } from "./Work";

export type Perf = { id: string; name: string; title: string | null; department: string | null; workspace: string | null; status: string; active: number; assigned: number; completed: number; overdue: number; submitted: number; won: number; lost: number; winRate: number | null; followUpsPending: number; followUpCompletion: number | null; responseHours: number | null; submissionHours: number | null; wonValue: string | null };
type Sum = { base: string; total: string; missing: string[] } | null;
export type OpsDash = {
  level: string; period: string; metrics: Record<string, { value: number; on: "rfq" | "bid" | "followup"; group: "period" | "now" }>; base: string; quotedValue: Sum; wonValue: Sum; winRate: number | null; processingHours: number | null; processed: number;
  stages: { key: string; label: string; count: number }[]; monthly: { month: string; received: number; submitted: number; won: number; lost: number; winRate: number | null }[]; team: Perf[];
  upcoming: { id: string; ref: string; title: string; dueAt: string | null; internalDeadline: string | null; priority: string; stageLabel: string; assignee: string | null }[];
  activity: { id: string; rfq: { id: string; ref: string; title: string }; from: string | null; to: string; by: string | null; note: string | null; at: string }[];
};
const I = "size-4";
const M: Record<string, { label: string; tone: string; icon: React.ReactNode }> = {
  received: { label: "Total bids received", tone: "#0d9488", icon: <Inbox className={I} /> }, new: { label: "New bids", tone: "#0ea5e9", icon: <CircleDot className={I} /> }, unassigned: { label: "Unassigned bids", tone: "#f59e0b", icon: <UserX className={I} /> }, assigned: { label: "Bids assigned", tone: "#6366f1", icon: <UserCheck className={I} /> },
  evaluation: { label: "Under evaluation", tone: "#8b5cf6", icon: <ClipboardCheck className={I} /> }, awaiting_vendor: { label: "Awaiting vendor responses", tone: "#d97706", icon: <Truck className={I} /> }, quotation_prep: { label: "Quotations under preparation", tone: "#0891b2", icon: <FileText className={I} /> }, awaiting_approval: { label: "Awaiting approval", tone: "#ea580c", icon: <CheckSquare className={I} /> },
  submitted: { label: "Bids submitted", tone: "#2563eb", icon: <Send className={I} /> }, followups_pending: { label: "Follow-ups pending", tone: "#db2777", icon: <BellRing className={I} /> }, won: { label: "Won bids", tone: "#16a34a", icon: <Trophy className={I} /> }, lost: { label: "Lost bids", tone: "#dc2626", icon: <ThumbsDown className={I} /> }, cancelled: { label: "Cancelled bids", tone: "#64748b", icon: <Ban className={I} /> },
  overdue: { label: "Overdue bids", tone: "#b91c1c", icon: <AlarmClock className={I} /> }, upcoming: { label: "Deadlines in the next 7 days", tone: "#ca8a04", icon: <CalendarClock className={I} /> },
  newly_assigned: { label: "Newly assigned", tone: "#0ea5e9", icon: <CircleDot className={I} /> }, in_progress: { label: "In progress", tone: "#6366f1", icon: <ListChecks className={I} /> }, ready: { label: "Approved, ready to submit", tone: "#16a34a", icon: <Send className={I} /> }, awaiting_client: { label: "Waiting for the client", tone: "#2563eb", icon: <Hourglass className={I} /> }, completed: { label: "Completed bids", tone: "#10b981", icon: <ClipboardList className={I} /> },
  followups_today: { label: "Follow-ups due today", tone: "#db2777", icon: <BellRing className={I} /> }, followups_overdue: { label: "Overdue follow-ups", tone: "#b91c1c", icon: <FileClock className={I} /> },
};
const PATH = { rfq: "rfqs", bid: "submissions", followup: "follow-up-tasks" };
const month = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "short", timeZone: "UTC" });

function useDash() {
  const { q, set } = useQuery();
  const f = Object.fromEntries(FILTER_KEYS.filter((k) => q[k]).map((k) => [k, q[k]])); if (!f.period) f.period = "this_month";
  const qs = new URLSearchParams(f).toString();
  const { data, error } = useApi<OpsDash>(`/ops/dashboard?${qs}`, { refreshInterval: 60_000 });
  return { q, set, qs, data, error };
}
const Cards = ({ d, keys, href, labels }: { d: OpsDash; keys: string[]; href: (k: string) => string; labels?: Record<string, string> }) => <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">{keys.filter((k) => d.metrics[k]).map((k) => <Metric key={k} label={labels?.[k] ?? M[k].label} tone={M[k].tone} icon={M[k].icon} value={d.metrics[k].value} href={href(k)} />)}</div>;

function Upcoming({ d, base }: { d: OpsDash; base: string }) {
  if (!d.upcoming.length) return <Empty icon={<CalendarClock className="size-6" />} title="No deadlines in the next 14 days" />;
  return <ul className="divide-y">{d.upcoming.map((r) => <li key={r.id}><Link href={`${base}/rfqs/${r.id}`} className="flex items-center gap-3 rounded-lg px-1 py-2 hover:bg-(--surface-2)"><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold" data-no-translate>{r.title}</span><span className="text-xs muted">{r.ref} · {r.stageLabel} · {r.assignee ?? "Unassigned"}</span></span><PriorityBadge p={r.priority} /><Countdown at={r.internalDeadline && (!r.dueAt || r.internalDeadline < r.dueAt) ? r.internalDeadline : r.dueAt} /></Link></li>)}</ul>;
}
function Timeline({ d, base }: { d: OpsDash; base: string }) {
  if (!d.activity.length) return <Empty icon={<ClipboardList className="size-6" />} title="No activity yet" text="Every step of a bid appears here with the person and time." />;
  return <ol className="space-y-3 border-s-2 border-(--border) ps-4">{d.activity.slice(0, 12).map((a) => <li key={a.id} className="relative text-sm"><span className="absolute -start-[21px] top-1.5 size-2.5 rounded-full bg-(--accent)" /><Link href={`${base}/rfqs/${a.rfq.id}`} className="font-semibold hover:text-(--accent)">{a.rfq.ref}</Link> <span className="muted">to</span> <b>{a.to}</b><div className="truncate text-xs muted" title={fmtDateTime(a.at)}><span data-no-translate>{a.by ?? "Automatic"} · {a.rfq.title}</span> · {timeAgo(a.at)}</div>{a.note && <div className="truncate text-xs" data-no-translate>{a.note}</div>}</li>)}</ol>;
}
function Trend({ d }: { d: OpsDash }) {
  const m = d.monthly;
  if (!m.some((x) => x.received || x.submitted || x.won || x.lost)) return <Empty icon={<FileText className="size-6" />} title="No history yet" text="The chart fills as bids come in and are decided." />;
  const names = ["Received", "Submitted", "Won"]; const colors = ["#0ea5e9", "#8b5cf6", "#16a34a"];
  return <><AreaTrend labels={m.map((x) => month(x.month))} series={[m.map((x) => x.received), m.map((x) => x.submitted), m.map((x) => x.won)]} names={names} colors={colors} /><div className="mt-2 flex gap-4 text-xs muted">{names.map((n, i) => <span key={n} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: colors[i] }} />{n}</span>)}</div></>;
}
function Money({ v, label, href, tone }: { v: Sum; label: string; href?: string; tone: string }) {
  if (!v) return null;
  return <Metric label={label} tone={tone} href={href} text={fmtMoney(v.total, v.base)} sub={v.missing.length ? `Without ${v.missing.join(", ")}: no exchange rate` : `Converted to ${v.base}`} />;
}

export function AdminDashboard({ base }: { base: string }) {
  const { data: me } = useMe(); const { q, set, qs, data: d, error } = useDash(); const { data: old } = useApi<Parameters<typeof recommend>[0]>("/dashboard");
  const href = (k: string) => `${base}/${PATH[d!.metrics[k].on]}?${qs}&metric=${k}`;
  const widgets = useMemo<Widget[]>(() => !d || !me ? [] : [
    { id: "ops_now", title: "Where work stands now", span: "full", node: <Panel title="Where work stands now"><Cards d={d} href={href} keys={["new", "unassigned", "assigned", "evaluation", "awaiting_vendor", "quotation_prep", "awaiting_approval", "followups_pending", "overdue", "upcoming"]} /></Panel> },
    { id: "ops_period", title: "In the chosen period", span: "full", node: <Panel title="In the chosen period"><div className="space-y-3"><Cards d={d} href={href} keys={["received", "submitted", "won", "lost", "cancelled"]} /><div className="grid grid-cols-2 gap-3 lg:grid-cols-4"><Money v={d.quotedValue} label="Total quoted value" tone="#2563eb" href={d.metrics.submitted && href("submitted")} /><Money v={d.wonValue} label="Total won value" tone="#16a34a" href={d.metrics.won && href("won")} /><Metric label="Win rate" tone="#0d9488" text={d.winRate === null ? "–" : `${d.winRate}%`} sub={d.winRate === null ? "No decisions yet" : "Won ÷ (won + lost)"} href={canUse(me, "bi_overview") ? `${base}/analytics?${qs}` : undefined} /><Metric label="Average time to submit" tone="#7c3aed" text={d.processingHours === null ? "–" : hours(d.processingHours)} sub={d.processed ? `Received to submitted, ${d.processed} bids` : "No submissions yet"} href={d.metrics.submitted && href("submitted")} /></div></div></Panel> },
    ...(old ? [{ id: "recs", title: "Recommended next steps", span: "full" as const, node: <Recommendations items={recommend(old, base, canUse(me, "approvals"))} /> }] : []),
    { id: "ops_stages", title: "Open bids by stage", span: "half", node: <Panel title="Open bids by stage">{d.stages.length ? <ul className="space-y-2.5">{d.stages.map((s) => <li key={s.key}><Link href={`${base}/rfqs?stage=${s.key}`} className="block hover:text-(--accent)"><span className="mb-1 flex justify-between text-sm"><span>{s.label}</span><b className="tabular-nums">{s.count}</b></span><span className="block h-2 overflow-hidden rounded-full bg-(--surface-2)"><span className="block h-full rounded-full bg-[linear-gradient(90deg,var(--accent),var(--accent-2))]" style={{ width: `${(s.count / Math.max(...d.stages.map((x) => x.count))) * 100}%` }} /></span></Link></li>)}</ul> : <Empty icon={<Inbox className="size-6" />} title="No open bids" />}</Panel> },
    { id: "ops_deadlines", title: "Upcoming deadlines", span: "half", node: <Panel title="Upcoming deadlines" action={d.metrics.upcoming && <Link href={href("upcoming")} className="text-xs font-semibold text-(--accent)">See all</Link>}><Upcoming d={d} base={base} /></Panel> },
    { id: "ops_team", title: "Performance of people", span: "full", node: <Panel title="Performance of people" action={canUse(me, "team_performance") && <Link href={`${base}/team`} className="text-xs font-semibold text-(--accent)">Team</Link>}><PerfTable rows={d.team} base={base} qs={qs} link={canUse(me, "team_performance")} currency={d.base} /></Panel> },
    { id: "ops_monthly", title: "Monthly performance", span: "wide", node: <Panel title="Monthly performance"><Trend d={d} /></Panel> },
    { id: "ops_productivity", title: "Team productivity", span: "third", node: <Panel title="Team productivity: submitted bids">{d.team.some((p) => p.submitted) ? <HBars data={[...d.team].sort((a, b) => b.submitted - a.submitted).slice(0, 8).map((p) => ({ label: p.name, value: p.submitted, sub: `${p.completed} completed` }))} /> : <p className="text-sm muted">Nobody has submitted a bid in this period.</p>}</Panel> },
    { id: "ops_activity", title: "Recent activity", span: "full", node: <Panel title="Recent activity"><Timeline d={d} base={base} /></Panel> },
  ], [d, me, qs, base, old]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!me) return null;
  return (
    <Stagger className="space-y-5">
      <PageHeader title={me.team?.name ?? me.tenant?.name ?? "Bidding operations"} subtitle="Live figures from your bids. Click any figure to open the list behind it." actions={<><Link href={`${base}/rfqs`}><Button variant="outline" icon={<Inbox className="size-4" />}>Bids</Button></Link>{canUse(me, "approvals") && <Link href={`${base}/approvals`}><Button icon={<CheckSquare className="size-4" />}>Approvals {!!d?.metrics.awaiting_approval?.value && <span className="rounded-full bg-white/25 px-1.5 text-xs">{d.metrics.awaiting_approval.value}</span>}</Button></Link>}</>} />
      <div className="flex flex-wrap items-center gap-2"><PeriodPicker q={q} set={set} fallback="this_month" /><FilterPanel q={q} set={set} /></div>
      {error && !d ? <div className="card p-6 text-sm text-(--bad)">{(error as Error).message}</div> : !d ? <Loading /> : <WidgetBoard level="admin" widgets={widgets} />}
    </Stagger>
  );
}
const Loading = () => <div className="grid grid-cols-2 gap-3 md:grid-cols-5">{Array.from({ length: 10 }, (_, i) => <Skeleton key={i} className="h-24" />)}</div>;

export function PerfTable({ rows, base, qs = "", link, currency }: { rows: Perf[]; base: string; qs?: string; link?: boolean; currency: string }) {
  if (!rows.length) return <Empty icon={<UserCheck className="size-6" />} title="Nobody to show yet" text="People appear here once they are in one of your teams." />;
  const cell = (p: Perf, v: number, metric: string, list: string, tone?: string) => v ? <Link className={cx("font-semibold hover:underline", tone)} href={`${base}/${list}?${qs}${qs ? "&" : ""}executiveId=${p.id}&metric=${metric}`}>{v}</Link> : <span className="muted">0</span>;
  return (
    <div className="overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Person</th><th>Active</th><th>Completed</th><th>Submitted</th><th>Won</th><th>Lost</th><th>Win rate</th><th>Overdue</th><th>First response</th><th>Time to submit</th>{rows.some((r) => r.wonValue !== null) && <th>Won value</th>}</tr></thead>
      <tbody>{rows.map((p) => <tr key={p.id}><td><span className="flex items-center gap-2.5"><Avatar id={p.id} name={p.name} size={28} />{link ? <Link href={`${base}/team/${p.id}`} className="font-semibold hover:text-(--accent)" data-no-translate>{p.name}</Link> : <b data-no-translate>{p.name}</b>}</span><div className="text-xs muted">{p.department ?? p.workspace}</div></td><td>{cell(p, p.active, "assigned", "rfqs")}</td><td>{cell(p, p.completed, "completed", "rfqs")}</td><td>{cell(p, p.submitted, "submitted", "submissions")}</td><td>{cell(p, p.won, "won", "submissions", "text-(--ok)")}</td><td>{cell(p, p.lost, "lost", "submissions")}</td><td>{p.winRate === null ? <span className="muted">–</span> : `${p.winRate}%`}</td><td>{cell(p, p.overdue, "overdue", "rfqs", "text-(--bad)")}</td><td className="whitespace-nowrap">{p.responseHours === null ? "–" : hours(p.responseHours)}</td><td className="whitespace-nowrap">{p.submissionHours === null ? "–" : hours(p.submissionHours)}</td>{p.wonValue !== null && <td className="tabular-nums">{fmtMoney(p.wonValue, currency)}</td>}</tr>)}</tbody></table></div>
  );
}

function hello() { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; }
export function MemberDashboard({ base }: { base: string }) {
  const { data: me } = useMe(); const { q, set, qs, data: d, error } = useDash(); const { data: tasks } = useApi<Task[]>("/ops/tasks", { refreshInterval: 60_000 }); const { data: old } = useApi<Parameters<typeof recommend>[0]>("/dashboard");
  const href = (k: string) => `${base}/${PATH[d!.metrics[k].on]}?${qs}&mine=true&metric=${k}`;
  if (!me) return null;
  const today = (tasks ?? []).filter((t) => t.dueAt && +new Date(t.dueAt) < new Date().setHours(23, 59, 59, 999)).length;
  const widgets: Widget[] = !d ? [] : [
    { id: "my_now", title: "My work right now", span: "full", node: <Panel title="My work right now"><Cards d={d} href={href} keys={["newly_assigned", "in_progress", "awaiting_vendor", "quotation_prep", "awaiting_approval", "ready", "awaiting_client", "upcoming", "overdue", "followups_today", "followups_overdue"]} /></Panel> },
    { id: "my_tasks", title: "My tasks", span: "wide", node: <Panel title="My tasks" action={<Link href={`${base}/tasks`} className="flex items-center gap-1 text-xs font-bold text-(--accent)">All tasks<ArrowRight className="size-3.5" /></Link>}>{tasks ? <TaskList tasks={tasks.slice(0, 6)} base={base} compact /> : <Skeleton className="h-48" />}</Panel> },
    { id: "my_win", title: "My results", span: "third", node: <Panel title="My results in this period"><div className="flex flex-col items-center gap-3"><Ring value={d.winRate ?? 0} max={100} size={130} label={<div><div className="text-2xl font-black">{d.winRate === null ? "–" : `${d.winRate}%`}</div><div className="text-[0.65rem] muted">Win rate</div></div>} /><p className="text-center text-xs muted">{d.winRate === null ? pct(null) : `${d.metrics.won?.value ?? 0} won, ${d.metrics.lost?.value ?? 0} lost`}</p>{d.wonValue && Number(d.wonValue.total) > 0 && <Badge tone="ok">{fmtMoney(d.wonValue.total, d.base)} won</Badge>}<p className="text-center text-xs muted">Average time to submit: {hours(d.processingHours)}</p></div></Panel> },
    ...(old ? [{ id: "recs", title: "Recommended next steps", span: "full" as const, node: <Recommendations items={recommend(old, base, canUse(me, "approvals"))} /> }] : []),
    { id: "my_period", title: "In the chosen period", span: "full", node: <Panel title="In the chosen period"><Cards d={d} href={href} labels={{ received: "My total bids" }} keys={["received", "submitted", "completed", "won", "lost"]} /></Panel> },
    { id: "my_deadlines", title: "Upcoming deadlines", span: "half", node: <Panel title="Upcoming deadlines"><Upcoming d={d} base={base} /></Panel> },
    { id: "my_activity", title: "Activity timeline", span: "half", node: <Panel title="Activity timeline"><Timeline d={d} base={base} /></Panel> },
  ];
  return (
    <Stagger className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3"><div><p className="text-sm font-bold text-(--accent)">{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</p><h1 className="text-3xl font-black tracking-tight"><span>{hello()}</span>, <span data-no-translate>{me.name.split(" ")[0]}</span></h1><p className="muted">{!tasks ? "Loading your tasks" : today ? `${today} task${today > 1 ? "s need" : " needs"} you today.` : tasks.length ? "Nothing is due today. Your next tasks are below." : "Your desk is clear."}</p></div><PeriodPicker q={q} set={set} fallback="this_month" /></div>
      {error && !d ? <div className="card p-6 text-sm text-(--bad)">{(error as Error).message}</div> : !d ? <Loading /> : <WidgetBoard level="member" widgets={widgets} />}
    </Stagger>
  );
}
