"use client";
import Link from "next/link";
import { motion } from "motion/react";
import { Crown, FileStack, Inbox, Plus, Trophy, Users, Wallet } from "lucide-react";
import { Button, Skeleton, Stagger } from "@/components/ui";
import { AreaTrend, Donut, IsoBars, Ring } from "@/components/charts";
import { Recommendations, WidgetBoard, recommend } from "@/components/features/WidgetBoard";
import { Dash, Deadlines, Feed, Kpi, Panel, firstMoney, monthLabel } from "@/components/features/DashboardBits";
import { AdminDashboard, MemberDashboard } from "@/components/features/ops/Dashboards";
import { SetupReminder } from "@/components/features/company/views";
import { canUse, useApi, useMe } from "@/lib/hooks";
import type { Seats } from "@/lib/people";
import { fmtDate } from "@/lib/format";
import { useSeries } from "@/lib/look";

type SuperDash = Dash & {
  organisation: { name: string; plan: string | null; validUntil: string | null; status: string; clients: number };
  capacity: Seats; people: { superAdmins: number; admins: number; members: number; teams: number };
  workspacePerformance: { id: string; name: string; kind: string; users: number; rfqs: number; bids: number; won: number }[];
};
const DONUT = ["#6d4aff", "#ff5c8a", "#22c1ee", "#ffb020", "#10b981", "#94a3b8", "#f97316", "#a855f7"];

/** One home for everyone; the role decides what it shows. */
export default function Home() {
  const { data: me } = useMe();
  if (!me) return null;
  return me.level === "super" ? <SuperHome /> : me.level === "admin" ? <AdminDashboard base="/app" /> : <MemberDashboard base="/app" />;
}

function SuperHome() {
  const { data: me } = useMe(); const series = useSeries(DONUT, me?.look);
  const { data: d } = useApi<SuperDash>(canUse(me, "dashboard") ? "/dashboard" : null);
  if (!me) return null;
  if (!canUse(me, "dashboard")) return <div className="card p-8 text-sm muted">The dashboard is not part of your plan.</div>;
  if (!d) return <div className="grid gap-5 md:grid-cols-4">{[1, 2, 3, 4, 5, 6, 7, 8].map((i) => <Skeleton key={i} className="h-36" />)}</div>;
  const pipeline = firstMoney(d.values?.pipeline);
  const conv = d.converted?.pipeline ?? null;
  const roles = [["Super Admins", d.people.superAdmins, "super_admins"], ["Admins", d.people.admins, "admins"], ["Members", d.people.members, "members"]] as const;
  return (
    <Stagger className="space-y-6">
      <motion.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="stage-wear relative overflow-hidden rounded-[28px] bg-[linear-gradient(120deg,#6d4aff_0%,#9b4dff_45%,#ff5c8a_100%)] p-7 text-white shadow-[0_30px_60px_-30px_#6d4aff]">
        <div className="pointer-events-none absolute -right-20 -top-24 size-80 rounded-full bg-white/15 blur-2xl" />
        <div className="pointer-events-none absolute bottom-[-120px] left-1/3 size-72 rounded-full bg-[#ffb020]/30 blur-3xl" />
        <div className="relative flex flex-wrap items-end justify-between gap-6">
          <div>
            <div className="text-xs font-bold uppercase tracking-[0.25em] text-white/80">Super Admin</div>
            <h1 className="mt-1 text-3xl font-extrabold tracking-tight md:text-4xl">Good to see you, {me.name.split(" ")[0]}</h1>
            <p className="mt-1 text-white/85">{d.organisation.name} · {d.organisation.plan ?? "No plan"} plan{d.organisation.validUntil ? ` · valid until ${fmtDate(d.organisation.validUntil)}` : ""}</p>
            <div className="mt-4 flex flex-wrap gap-2"><Link href="/app/people"><Button className="bg-white! bg-none! text-[#3b1d9a]! shadow-none" icon={<Plus className="size-4" />}>Add people</Button></Link><Link href="/app/teams"><Button variant="ghost" className="text-white! ring-1 ring-white/40 hover:bg-white/10!">Teams</Button></Link><Link href="/app/access"><Button variant="ghost" className="text-white! ring-1 ring-white/40 hover:bg-white/10!">Roles and access</Button></Link></div>
          </div>
          <div className="flex items-center gap-6">
            <div className="text-center"><Ring value={d.capacity.active} max={d.capacity.capacity} size={104} thickness={10} color="#fff" label={<span className="text-lg font-extrabold text-white">{d.capacity.active}<span className="text-xs text-white/70">/{d.capacity.capacity}</span></span>} /><div className="mt-1 text-[0.7rem] font-semibold text-white/85">Active users</div></div>
            <ul className="space-y-1.5 text-sm">{roles.map(([l, n, v]) => <li key={v}><Link href={`/app/people?view=${v}`} className="flex items-center justify-between gap-6 rounded-lg px-2 py-0.5 hover:bg-white/10"><span className="text-white/85">{l}</span><b className="tabular-nums">{n}</b></Link></li>)}</ul>
          </div>
        </div>
      </motion.section>
      <SetupReminder />
      <WidgetBoard level="super" widgets={[
        { id: "kpis", title: "Key figures", span: "full", node: (
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <Kpi label="Bids without a quotation" value={d.rfqs.awaitingQuotation} icon={<Inbox className="size-4" />} sub={`${d.rfqs.new} new, ${d.rfqs.inProgress} in progress`} tone="#6d4aff" href="/app/rfqs" />
        <Kpi label="Active bids" value={d.bids.active} icon={<FileStack className="size-4" />} sub={`${d.bids.awaitingApproval} waiting for approval`} tone="#ff5c8a" href="/app/bids" />
        <Kpi label="Win rate" value={d.bids.winRate} decimals={1} suffix="%" icon={<Trophy className="size-4" />} sub={d.bids.winRate === null ? "No decided bids yet" : `${d.bids.won + d.bids.partiallyWon} won, ${d.bids.lost} lost`} tone="#10b981" />
        {conv && conv.complete && pipeline?.more ? <Kpi label="Pipeline" value={Number(conv.total)} prefix={`${conv.base} `} icon={<Wallet className="size-4" />} sub={`All currencies in ${conv.base}${conv.ratesAsOf ? `, rates as of ${fmtDate(conv.ratesAsOf)}` : ""}`} tone="#ffb020" href="/app/settings/currency" />
          : <Kpi label="Pipeline" value={pipeline?.val ?? 0} prefix={pipeline ? `${pipeline.cur} ` : ""} icon={<Wallet className="size-4" />} sub={d.values ? (pipeline?.more ? (conv && conv.missing.length ? `+${pipeline.more} other currencies. Rate missing: ${conv.missing.join(", ")}` : `+${pipeline.more} other currencies`) : "Open and submitted quotations") : "Prices hidden for you"} tone="#ffb020" />}
        <Kpi label="People" value={d.capacity.active} icon={<Users className="size-4" />} sub={d.capacity.pending ? `${d.capacity.pending} waiting to activate` : `${d.people.teams} teams`} tone="#22c1ee" href="/app/people" />
      </div>
        ) },
        { id: "recs", title: "Recommended next steps", span: "full", node: <Recommendations items={recommend(d, "/app")} /> },
        { id: "trend", title: "Bids over the last six months", span: "wide", node: (
          <Panel title="Bids over the last six months"><AreaTrend series={[d.monthly.map((m) => m.created), d.monthly.map((m) => m.won), d.monthly.map((m) => m.lost)]} names={["Created", "Won", "Lost"]} labels={d.monthly.map((m) => monthLabel(m.month))} colors={[series[0], "#10b981", "#ff5c8a"]} height={230} /></Panel>
        ) },
        { id: "stages", title: "Bids by stage", span: "third", node: (
          <Panel title="Bids by stage">{d.statusCounts.length ? <div className="flex flex-col items-center gap-4"><Donut data={d.statusCounts.map((s, i) => ({ label: s.label, value: s.count, color: series[i % series.length] }))} center={<div className="text-center"><div className="text-2xl font-extrabold">{d.bids.total}</div><div className="text-xs muted">bids</div></div>} /><div className="flex flex-wrap justify-center gap-x-3 gap-y-1 text-xs">{d.statusCounts.map((s, i) => <span key={s.status} className="flex items-center gap-1.5"><span className="size-2 rounded-full" style={{ background: series[i % series.length] }} />{s.label} {s.count}</span>)}</div></div> : <p className="text-sm muted">No bids yet.</p>}</Panel>
        ) },
        { id: "workspaces", title: "Team performance", span: "wide", node: (
          <Panel title={<span className="flex items-center gap-2"><Crown className="size-4 text-(--accent)" />Team performance</span>} action={<Link href="/app/teams" className="text-xs font-semibold text-(--accent)">Manage</Link>}>
          {d.workspacePerformance.length ? <IsoBars data={d.workspacePerformance.map((w) => ({ label: w.name, value: w.bids }))} palette={series} /> : <p className="text-sm muted">Create teams to see how each performs.</p>}
          {d.workspacePerformance.length > 0 && <div className="mt-2 grid grid-cols-2 gap-2 text-xs sm:grid-cols-3">{d.workspacePerformance.map((w) => <div key={w.id} className="rounded-xl bg-(--surface-2) px-3 py-2"><div className="truncate font-semibold">{w.name}</div><div className="muted">{w.users} people · {w.bids} bids · {w.won} won</div></div>)}</div>}
        </Panel>
        ) },
        { id: "deadlines", title: "Deadlines, next 14 days", span: "third", node: (
          <Panel title="Deadlines, next 14 days"><Deadlines items={d.deadlines} base="/app" /></Panel>
        ) },
        { id: "activity", title: "Recent bid activity", span: "half", node: (
          <Panel title="Recent bid activity"><Feed items={d.recentActivity} base="/app" /></Panel>
        ) },
        { id: "clients", title: "Top clients", span: "half", node: (
          <Panel title="Top clients">{d.topClients.length ? <ul className="space-y-2">{d.topClients.map((c) => <li key={c.id} className="flex items-center gap-3 text-sm"><span className="grid size-8 place-items-center rounded-lg bg-[linear-gradient(135deg,#6d4aff,#ff5c8a)] text-xs font-bold text-white">{c.name[0]}</span><span className="flex-1 font-semibold">{c.name}</span><span className="muted">{c.bids} bids · {c.won} won</span></li>)}</ul> : <p className="text-sm muted">No client bids yet.</p>}</Panel>
        ) },
      ]} />
    </Stagger>
  );
}
