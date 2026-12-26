"use client";
import { Avatar } from "@/components/ui/Avatar";
import Link from "next/link";
import { AlarmClock, Ban, BellRing, CalendarClock, CheckSquare, CircleDot, ClipboardCheck, ClipboardList, FileClock, FileText, Hourglass, Inbox, ListChecks, Send, ThumbsDown, Trophy, Truck, UserCheck, UserX } from "lucide-react";
import { Empty } from "@/components/ui";
import { AreaTrend } from "@/components/charts";
import { useApi } from "@/lib/hooks";
import { cx, fmtDateTime, fmtMoney, timeAgo } from "@/lib/format";
import { Countdown, FILTER_KEYS, Metric, PriorityBadge, hours, useQuery } from "./bits";

export type Perf = { id: string; name: string; title: string | null; department: string | null; workspace: string | null; status: string; active: number; assigned: number; completed: number; overdue: number; submitted: number; won: number; lost: number; winRate: number | null; followUpsPending: number; followUpCompletion: number | null; responseHours: number | null; submissionHours: number | null; wonValue: string | null };
type Sum = { base: string; total: string; missing: string[] } | null;
export type OpsDash = {
  level: string; period: string; metrics: Record<string, { value: number; on: "rfq" | "bid" | "followup"; group: "period" | "now" }>; base: string; quotedValue: Sum; wonValue: Sum; winRate: number | null; processingHours: number | null; processed: number;
  stages: { key: string; label: string; count: number }[]; monthly: { month: string; received: number; submitted: number; won: number; lost: number; winRate: number | null }[]; team: Perf[];
  upcoming: { id: string; ref: string; title: string; dueAt: string | null; internalDeadline: string | null; priority: string; stageLabel: string; assignee: string | null }[];
  activity: { id: string; rfq: { id: string; ref: string; title: string }; from: string | null; to: string; by: string | null; note: string | null; at: string }[];
};
const I = "size-4";
export const METRIC: Record<string, { label: string; tone: string; icon: React.ReactNode }> = {
  received: { label: "Total bids received", tone: "#0d9488", icon: <Inbox className={I} /> }, new: { label: "New bids", tone: "#0ea5e9", icon: <CircleDot className={I} /> }, unassigned: { label: "Unassigned bids", tone: "#f59e0b", icon: <UserX className={I} /> }, assigned: { label: "Bids assigned", tone: "#6366f1", icon: <UserCheck className={I} /> },
  evaluation: { label: "Under evaluation", tone: "#8b5cf6", icon: <ClipboardCheck className={I} /> }, awaiting_vendor: { label: "Awaiting vendor responses", tone: "#d97706", icon: <Truck className={I} /> }, quotation_prep: { label: "Quotations under preparation", tone: "#0891b2", icon: <FileText className={I} /> }, awaiting_approval: { label: "Awaiting approval", tone: "#ea580c", icon: <CheckSquare className={I} /> },
  submitted: { label: "Bids submitted", tone: "#2563eb", icon: <Send className={I} /> }, followups_pending: { label: "Follow-ups pending", tone: "#db2777", icon: <BellRing className={I} /> }, won: { label: "Won bids", tone: "#16a34a", icon: <Trophy className={I} /> }, lost: { label: "Lost bids", tone: "#dc2626", icon: <ThumbsDown className={I} /> }, cancelled: { label: "Cancelled bids", tone: "#64748b", icon: <Ban className={I} /> },
  overdue: { label: "Overdue bids", tone: "#b91c1c", icon: <AlarmClock className={I} /> }, upcoming: { label: "Deadlines in the next 7 days", tone: "#ca8a04", icon: <CalendarClock className={I} /> },
  newly_assigned: { label: "Newly assigned", tone: "#0ea5e9", icon: <CircleDot className={I} /> }, in_progress: { label: "In progress", tone: "#6366f1", icon: <ListChecks className={I} /> }, ready: { label: "Approved, ready to submit", tone: "#16a34a", icon: <Send className={I} /> }, awaiting_client: { label: "Waiting for the client", tone: "#2563eb", icon: <Hourglass className={I} /> }, completed: { label: "Completed bids", tone: "#10b981", icon: <ClipboardList className={I} /> },
  followups_today: { label: "Follow-ups due today", tone: "#db2777", icon: <BellRing className={I} /> }, followups_overdue: { label: "Overdue follow-ups", tone: "#b91c1c", icon: <FileClock className={I} /> },
};
export const PATH = { rfq: "rfqs", bid: "submissions", followup: "follow-up-tasks" };
const month = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "short", timeZone: "UTC" });

export function useDash() {
  const { q, set } = useQuery();
  const f = Object.fromEntries(FILTER_KEYS.filter((k) => q[k]).map((k) => [k, q[k]])); if (!f.period) f.period = "this_month";
  const qs = new URLSearchParams(f).toString();
  const { data, error } = useApi<OpsDash>(`/ops/dashboard?${qs}`, { refreshInterval: 60_000 });
  return { q, set, qs, data, error };
}
export const Cards = ({ d, keys, href, labels }: { d: OpsDash; keys: string[]; href: (k: string) => string; labels?: Record<string, string> }) => <div className="grid grid-cols-2 gap-3 @xl:grid-cols-3 @3xl:grid-cols-4 @6xl:grid-cols-5">{keys.filter((k) => d.metrics[k]).map((k) => <Metric key={k} label={labels?.[k] ?? METRIC[k].label} tone={METRIC[k].tone} icon={METRIC[k].icon} value={d.metrics[k].value} href={href(k)} />)}</div>;

/** Deadlines; `narrow` puts priority and time under the title, for a side column. */
export function Upcoming({ d, base, narrow }: { d: OpsDash; base: string; narrow?: boolean }) {
  if (!d.upcoming.length) return <Empty icon={<CalendarClock className="size-6" />} title="No deadlines in the next 14 days" />;
  if (narrow) return <ul className="divide-y">{d.upcoming.map((r) => <li key={r.id}><Link href={`${base}/rfqs/${r.id}`} className="block rounded-lg px-1 py-2 hover:bg-(--surface-2)"><span className="block truncate text-sm font-semibold" title={r.title} data-no-translate>{r.title}</span><span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1"><PriorityBadge p={r.priority} /><Countdown at={r.internalDeadline && (!r.dueAt || r.internalDeadline < r.dueAt) ? r.internalDeadline : r.dueAt} /><span className="text-xs muted">{r.stageLabel}</span></span></Link></li>)}</ul>;
  return <ul className="divide-y">{d.upcoming.map((r) => <li key={r.id}><Link href={`${base}/rfqs/${r.id}`} className="flex items-center gap-3 rounded-lg px-1 py-2 hover:bg-(--surface-2)"><span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold" data-no-translate>{r.title}</span><span className="text-xs muted">{r.ref} · {r.stageLabel} · {r.assignee ?? "Unassigned"}</span></span><PriorityBadge p={r.priority} /><Countdown at={r.internalDeadline && (!r.dueAt || r.internalDeadline < r.dueAt) ? r.internalDeadline : r.dueAt} /></Link></li>)}</ul>;
}
export function Timeline({ d, base }: { d: OpsDash; base: string }) {
  if (!d.activity.length) return <Empty icon={<ClipboardList className="size-6" />} title="No activity yet" text="Every step of a bid appears here with the person and time." />;
  return <ol className="space-y-3 border-s-2 border-(--border) ps-4">{d.activity.slice(0, 12).map((a) => <li key={a.id} className="relative text-sm"><span className="absolute -start-[21px] top-1.5 size-2.5 rounded-full bg-(--accent)" /><Link href={`${base}/rfqs/${a.rfq.id}`} className="font-semibold hover:text-(--accent)">{a.rfq.ref}</Link> <span className="muted">to</span> <b>{a.to}</b><div className="truncate text-xs muted" title={fmtDateTime(a.at)}><span data-no-translate>{a.by ?? "Automatic"} · {a.rfq.title}</span> · {timeAgo(a.at)}</div>{a.note && <div className="truncate text-xs" data-no-translate>{a.note}</div>}</li>)}</ol>;
}
export function Trend({ d }: { d: OpsDash }) {
  const m = d.monthly;
  if (!m.some((x) => x.received || x.submitted || x.won || x.lost)) return <Empty icon={<FileText className="size-6" />} title="No history yet" text="The chart fills as bids come in and are decided." />;
  const names = ["Received", "Submitted", "Won"]; const colors = ["var(--v1)", "var(--v7)", "var(--win)"];
  return <><AreaTrend labels={m.map((x) => month(x.month))} series={[m.map((x) => x.received), m.map((x) => x.submitted), m.map((x) => x.won)]} names={names} colors={colors} /><div className="mt-2 flex gap-4 text-xs muted">{names.map((n, i) => <span key={n} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: colors[i] }} />{n}</span>)}</div></>;
}
export function Money({ v, label, href, tone }: { v: Sum; label: string; href?: string; tone: string }) {
  if (!v) return null;
  return <Metric label={label} tone={tone} href={href} text={fmtMoney(v.total, v.base)} sub={v.missing.length ? `Without ${v.missing.join(", ")}: no exchange rate` : `Converted to ${v.base}`} />;
}

export function PerfTable({ rows, base, qs = "", link, currency }: { rows: Perf[]; base: string; qs?: string; link?: boolean; currency: string }) {
  if (!rows.length) return <Empty icon={<UserCheck className="size-6" />} title="Nobody to show yet" text="People appear here once they are in one of your teams." />;
  const cell = (p: Perf, v: number, metric: string, list: string, tone?: string) => v ? <Link className={cx("font-semibold hover:underline", tone)} href={`${base}/${list}?${qs}${qs ? "&" : ""}executiveId=${p.id}&metric=${metric}`}>{v}</Link> : <span className="muted">0</span>;
  return (
    <div className="overflow-x-auto"><table className="tbl text-sm [&_td]:px-2! [&_th]:px-2!"><thead><tr><th>Person</th><th>Active</th><th>Completed</th><th>Submitted</th><th>Won</th><th>Lost</th><th>Win rate</th><th>Overdue</th><th>First response</th><th>Time to submit</th>{rows.some((r) => r.wonValue !== null) && <th>Won value</th>}</tr></thead>
      <tbody>{rows.map((p) => <tr key={p.id}><td><span className="flex items-center gap-2.5"><Avatar id={p.id} name={p.name} size={28} />{link ? <Link href={`${base}/team/${p.id}`} className="font-semibold hover:text-(--accent)" data-no-translate>{p.name}</Link> : <b data-no-translate>{p.name}</b>}</span><div className="text-xs muted">{p.department ?? p.workspace}</div></td><td>{cell(p, p.active, "assigned", "rfqs")}</td><td>{cell(p, p.completed, "completed", "rfqs")}</td><td>{cell(p, p.submitted, "submitted", "submissions")}</td><td>{cell(p, p.won, "won", "submissions", "text-(--ok)")}</td><td>{cell(p, p.lost, "lost", "submissions")}</td><td>{p.winRate === null ? <span className="muted">–</span> : `${p.winRate}%`}</td><td>{cell(p, p.overdue, "overdue", "rfqs", "text-(--bad)")}</td><td className="whitespace-nowrap">{p.responseHours === null ? "–" : hours(p.responseHours)}</td><td className="whitespace-nowrap">{p.submissionHours === null ? "–" : hours(p.submissionHours)}</td>{p.wonValue !== null && <td className="tabular-nums">{fmtMoney(p.wonValue, currency)}</td>}</tr>)}</tbody></table></div>
  );
}
