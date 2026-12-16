"use client";
import { Recommendations, WidgetBoard, recommend } from "@/components/features/WidgetBoard";
import { useState } from "react";
import Link from "next/link";
import { CheckSquare, FileStack, Inbox, Send, Trophy, UserCheck } from "lucide-react";
import { Button, Skeleton, Stagger } from "@/components/ui";
import { Columns } from "@/components/charts";
import { Dash, Deadlines, Feed, Kpi, Panel, firstMoney, monthLabel } from "@/components/features/DashboardBits";
import { AssignModal } from "@/components/features/Rfqs";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { cx, daysUntil } from "@/lib/format";

export type MgrDash = Dash & {
  teamWorkload: { id: string; name: string; title: string | null; openRfqs: number; activeBids: number; submitted: number; won: number }[];
  unassignedRfqs: { id: string; ref: string; title: string; priority: string; dueAt: string | null }[];
  pendingApprovals: number;
};

export default function ManagerHome() {
  const { data: me } = useMe();
  const { data: d, mutate } = useApi<MgrDash>(canUse(me, "dashboard") ? "/dashboard" : null);
  const [assign, setAssign] = useState<{ id: string; title: string } | null>(null);
  if (!me) return null;
  if (!d) return <div className="grid gap-4 md:grid-cols-5">{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-28" />)}</div>;
  const pipe = firstMoney(d.values?.pipeline);
  const funnel = [
    { label: "RFQs open", value: d.rfqs.awaitingQuotation }, { label: "Bids drafting", value: d.bids.drafts }, { label: "Prepared", value: d.bids.prepared },
    { label: "In approval", value: d.bids.awaitingApproval }, { label: "With client", value: d.bids.submitted }, { label: "Won", value: d.bids.won + d.bids.partiallyWon },
  ];
  return (
    <Stagger className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><div className="text-[0.7rem] font-bold uppercase tracking-[0.25em] text-teal-700">Operations board</div><h1 className="text-2xl font-extrabold tracking-tight">{me.workspace?.name}</h1><p className="text-sm muted">Live view of your team’s RFQs, bids and approvals.</p></div>
        <div className="flex gap-2"><Link href="/manager/rfqs"><Button variant="outline" icon={<Inbox className="size-4" />}>RFQ inbox</Button></Link>{canUse(me, "approvals") && <Link href="/manager/approvals"><Button icon={<CheckSquare className="size-4" />}>Approvals {d.pendingApprovals > 0 && <span className="rounded-full bg-white/25 px-1.5 text-xs">{d.pendingApprovals}</span>}</Button></Link>}</div>
      </div>
      <WidgetBoard level="manager" widgets={[
        { id: "kpis", title: "Key figures", span: "full", node: (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi label="Unassigned RFQs" value={d.unassignedRfqs.length} icon={<Inbox className="size-4" />} tone="#0d9488" sub="Waiting for an owner" />
        <Kpi label="Active bids" value={d.bids.active} icon={<FileStack className="size-4" />} tone="#0f766e" sub={`${d.bids.prepared} prepared`} />
        <Kpi label="Pending approval" value={d.pendingApprovals} icon={<CheckSquare className="size-4" />} tone="#d97706" sub="Need your decision" href="/manager/approvals" />
        <Kpi label="With client" value={d.bids.submitted} icon={<Send className="size-4" />} tone="#2563eb" sub={d.converted?.pipeline.complete && pipe?.more ? `Pipeline ${d.converted.base} ${Math.round(Number(d.converted.pipeline.total)).toLocaleString()}` : pipe ? `Pipeline ${pipe.cur} ${Math.round(pipe.val).toLocaleString()}${pipe.more ? ` +${pipe.more} more` : ""}` : "Pipeline value hidden"} />
        <Kpi label="Win rate" value={d.bids.winRate ?? 0} decimals={1} suffix="%" icon={<Trophy className="size-4" />} tone="#16a34a" sub={d.bids.winRate === null ? "No decisions yet" : `${d.bids.won} won · ${d.bids.lost} lost`} />
      </div>
        ) },
        { id: "recs", title: "Recommended next steps", span: "full", node: <Recommendations items={recommend(d, "/manager")} /> },
        { id: "funnel", title: "Pipeline funnel", span: "wide", node: (
          <Panel title="Pipeline funnel">
          <div className="grid grid-cols-6 gap-2">{funnel.map((f, i) => { const max = Math.max(1, ...funnel.map((x) => x.value)); return (
            <div key={f.label} className="flex flex-col items-center gap-2">
              <div className="relative flex h-40 w-full items-end justify-center rounded-md bg-slate-100"><div className="w-full rounded-md bg-[linear-gradient(180deg,#14b8a6,#0f766e)] transition-all duration-700" style={{ height: `${Math.max(4, (f.value / max) * 100)}%`, opacity: 1 - i * 0.08 }} /><span className="absolute top-2 text-lg font-extrabold">{f.value}</span></div>
              <span className="text-center text-[0.7rem] font-semibold muted">{f.label}</span>
            </div>); })}</div>
        </Panel>
        ) },
        { id: "unassigned", title: "Unassigned RFQs", span: "third", node: (
          <Panel title="Unassigned RFQs" action={<Link href="/manager/rfqs" className="text-xs font-semibold text-teal-700">All RFQs</Link>}>
          {!d.unassignedRfqs.length ? <p className="text-sm muted">Every open RFQ has an owner.</p> : <ul className="divide-y">{d.unassignedRfqs.slice(0, 7).map((r) => { const n = daysUntil(r.dueAt); return (
            <li key={r.id} className="flex items-center gap-2 py-2 text-sm"><span className={cx("h-7 w-1 rounded", r.priority === "URGENT" ? "bg-red-500" : r.priority === "HIGH" ? "bg-amber-500" : "bg-slate-300")} /><Link href={`/manager/rfqs/${r.id}`} className="min-w-0 flex-1"><div className="truncate font-semibold">{r.title}</div><div className="text-xs muted">{r.ref}{n !== null ? ` · ${n < 0 ? "overdue" : `${n}d left`}` : ""}</div></Link>{canUse(me, "rfq_assignment", "edit") && <Button size="sm" variant="outline" icon={<UserCheck className="size-3.5" />} onClick={() => setAssign(r)}>Assign</Button>}</li>); })}</ul>}
        </Panel>
        ) },
        { id: "workload", title: "Team workload", span: "wide", node: (
          <Panel title="Team workload" action={canUse(me, "team_performance") && <Link href="/manager/team" className="text-xs font-semibold text-teal-700">Team view</Link>}>
          {!d.teamWorkload.length ? <p className="text-sm muted">No executives report to this workspace yet. Ask your Super Workspace administrator to link Bid Executive workspaces.</p> : (
            <table className="tbl text-sm"><thead><tr><th>Person</th><th>Open RFQs</th><th>Active bids</th><th>With client</th><th>Won</th><th>Load</th></tr></thead>
              <tbody>{d.teamWorkload.map((p) => { const load = p.openRfqs + p.activeBids; return <tr key={p.id}><td><div className="font-semibold">{p.name}</div><div className="text-xs muted">{p.title}</div></td><td>{p.openRfqs}</td><td>{p.activeBids}</td><td>{p.submitted}</td><td>{p.won}</td><td className="w-40"><div className="h-2 rounded-full bg-slate-100"><div className={cx("h-full rounded-full", load > 8 ? "bg-red-500" : load > 4 ? "bg-amber-500" : "bg-teal-500")} style={{ width: `${Math.min(100, load * 10)}%` }} /></div></td></tr>; })}</tbody>
            </table>
          )}
        </Panel>
        ) },
        { id: "deadlines", title: "Deadlines, next 14 days", span: "third", node: (
          <Panel title="Deadlines, next 14 days"><Deadlines items={d.deadlines} base="/manager" /></Panel>
        ) },
        { id: "outcomes", title: "Monthly outcomes", span: "half", node: (
          <Panel title="Monthly outcomes"><Columns data={d.monthly.map((m) => ({ label: monthLabel(m.month), a: m.won, b: m.lost }))} colors={["#14b8a6", "#f87171"]} /><div className="mt-2 flex gap-4 text-xs muted"><span className="flex items-center gap-1"><span className="size-2 rounded-full bg-teal-500" />Won</span><span className="flex items-center gap-1"><span className="size-2 rounded-full bg-red-400" />Lost</span></div></Panel>
        ) },
        { id: "activity", title: "Recent activity", span: "half", node: (
          <Panel title="Recent activity"><Feed items={d.recentActivity} base="/manager" /></Panel>
        ) },
      ]} />
      {assign && <AssignModal rfq={{ ...assign, workspace: null, assignee: null }} onClose={() => setAssign(null)} onDone={() => { setAssign(null); mutate(); }} />}
    </Stagger>
  );
}
