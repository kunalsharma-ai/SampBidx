"use client";
import { Recommendations, WidgetBoard, recommend } from "@/components/features/WidgetBoard";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, CalendarCheck, ClipboardList, Flame, PartyPopper, Send, Trophy } from "lucide-react";
import { Skeleton, Stagger, StatusBadge } from "@/components/ui";
import { Ring } from "@/components/charts";
import { Dash, Deadlines, Kpi, Panel } from "@/components/features/DashboardBits";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { cx, daysUntil } from "@/lib/format";
import { BID_STATUS_LABELS, type BidStatus } from "@sampbidx/core";

type ExecDash = Dash & { myWork: {
  assignedRfqs: { id: string; ref: string; title: string; priority: string; dueAt: string | null; status: string }[]; newAssignments: number;
  preparing: { id: string; ref: string; title: string; status: string; dueAt: string | null }[]; pendingQuotations: number; completed: number; dueToday: number;
  performance: { bids: number; submitted: number; won: number; lost: number };
} };

function greeting() { const h = new Date().getHours(); return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening"; }

export default function Today() {
  const { data: me } = useMe();
  const { data: d } = useApi<ExecDash>(canUse(me, "dashboard") ? "/dashboard" : null);
  if (!me) return null;
  if (!d) return <div className="space-y-4"><Skeleton className="h-32" /><Skeleton className="h-60" /></div>;
  const w = d.myWork;
  const decided = w.performance.won + w.performance.lost;
  return (
    <Stagger className="space-y-6">
      <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-bold text-(--accent)">{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</p>
          <h1 className="text-3xl font-black tracking-tight">{greeting()}, {me.name.split(" ")[0]} 👋</h1>
          <p className="muted">{w.dueToday ? `${w.dueToday} thing${w.dueToday > 1 ? "s are" : " is"} due today.` : w.assignedRfqs.length + w.preparing.length ? "Nothing due today. Here is what you are working on." : "Your desk is clear."}</p>
        </div>
        
      </motion.div>
      <WidgetBoard level="executive" widgets={[
        { id: "kpis", title: "Key figures", span: "full", node: (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Due today" value={w.dueToday} icon={<Flame className="size-4" />} tone="#f0533a" />
        <Kpi label="New assignments" value={w.newAssignments} icon={<ClipboardList className="size-4" />} tone="#ff9f1c" href="/exec/rfqs" />
        <Kpi label="Quotes in progress" value={w.pendingQuotations} icon={<Send className="size-4" />} tone="#8b5cf6" href="/exec/bids" />
        <Kpi label="Completed" value={w.completed} icon={<CalendarCheck className="size-4" />} tone="#10b981" />
      </div>
        ) },
        { id: "recs", title: "Recommended next steps", span: "full", node: <Recommendations items={recommend(d, "/exec")} /> },
        { id: "rfqs", title: "My RFQs", span: "wide", node: (
          <Panel title="My RFQs" action={<Link href="/exec/rfqs" className="text-xs font-bold text-(--accent)">See all</Link>}>
          {!w.assignedRfqs.length ? <div className="flex items-center gap-3 rounded-2xl bg-[#fff6ef] p-5 text-sm"><PartyPopper className="size-6 text-(--accent)" />No RFQs waiting for you.</div> : (
            <div className="grid gap-3 sm:grid-cols-2">{w.assignedRfqs.map((r, i) => { const n = daysUntil(r.dueAt); return (
              <motion.div key={r.id} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ delay: i * 0.05 }}>
                <Link href={`/exec/rfqs/${r.id}`} className="group block rounded-2xl border bg-white p-4 shadow-[0_6px_20px_-14px_rgba(0,0,0,0.3)] transition hover:-translate-y-0.5 hover:border-(--accent)">
                  <div className="flex items-center justify-between"><span className="font-mono text-xs muted">{r.ref}</span><StatusBadge status={r.status} /></div>
                  <div className="mt-1 line-clamp-2 font-bold">{r.title}</div>
                  <div className="mt-3 flex items-center justify-between text-xs"><span className={cx("rounded-full px-2 py-0.5 font-bold", n !== null && n < 0 ? "bg-red-100 text-red-600" : n !== null && n <= 1 ? "bg-orange-100 text-orange-600" : "bg-slate-100 text-slate-600")}>{n === null ? "No deadline" : n < 0 ? "Overdue" : n === 0 ? "Today" : `${n} day${n === 1 ? "" : "s"}`}</span><ArrowRight className="size-4 text-(--accent) opacity-0 transition group-hover:opacity-100" /></div>
                </Link>
              </motion.div>); })}</div>
          )}
        </Panel>
        ) },
        { id: "results", title: "My results", span: "third", node: (
          <Panel title="My results">
          <div className="flex flex-col items-center gap-3"><Ring value={w.performance.won} max={Math.max(1, decided)} size={140} thickness={14} color="#10b981" label={<div className="text-center"><div className="text-3xl font-black">{decided ? Math.round((w.performance.won / decided) * 100) : 0}%</div><div className="text-xs muted">win rate</div></div>} />
            <div className="grid w-full grid-cols-3 gap-2 text-center text-xs">{[["Bids", w.performance.bids], ["Sent", w.performance.submitted], ["Won", w.performance.won]].map(([l, v]) => <div key={l} className="rounded-xl bg-slate-50 py-2"><div className="text-lg font-black">{v}</div><div className="muted">{l}</div></div>)}</div>
            {w.performance.won > 0 && <p className="flex items-center gap-1.5 text-xs font-bold text-emerald-600"><Trophy className="size-4" />Nice work on the wins</p>}
          </div>
        </Panel>
        ) },
        { id: "preparing", title: "Quotations I’m preparing", span: "half", node: (
          <Panel title="Quotations I’m preparing" action={<Link href="/exec/bids" className="text-xs font-bold text-(--accent)">All bids</Link>}>
          {!w.preparing.length ? <p className="text-sm muted">No quotations in progress.</p> : <ul className="space-y-2">{w.preparing.map((b) => <li key={b.id}><Link href={`/exec/bids/${b.id}`} className="flex items-center gap-3 rounded-xl border px-3 py-2.5 hover:border-(--accent)"><span className="min-w-0 flex-1"><span className="block truncate font-semibold">{b.title}</span><span className="text-xs muted">{b.ref}</span></span><StatusBadge status={b.status} label={BID_STATUS_LABELS[b.status as BidStatus]} /></Link></li>)}</ul>}
        </Panel>
        ) },
        { id: "upcoming", title: "Coming up", span: "half", node: (
          <Panel title="Coming up"><Deadlines items={d.deadlines} base="/exec" /></Panel>
        ) },
      ]} />
    </Stagger>
  );
}
