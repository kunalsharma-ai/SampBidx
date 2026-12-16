"use client";
import Link from "next/link";
import { motion } from "motion/react";
import { Activity, ArrowUpRight, Building2, CalendarClock, Cpu, Database, Layers3, Server, Users } from "lucide-react";
import { AnimatedNumber, Badge, Item, Skeleton, Stagger } from "@/components/ui";
import { AreaTrend, Donut, HBars, IsoBars } from "@/components/charts";
import { useApi, useMe } from "@/lib/hooks";
import { fmtDate, fmtMoney, timeAgo } from "@/lib/format";

type Overview = {
  clients: { total: number; active: number; trial: number; inactive: number; suspended: number; expired: number };
  workspaces: { super: number; manager: number; executive: number };
  users: { total: number; superAdmins: number };
  activity: { bids: number; rfqs: number; logins24h: number };
  planDistribution: { planId: string | null; name: string; clients: number }[];
  mrr: Record<string, string>;
  upcomingRenewals: { id: string; name: string; validUntil: string; plan: string | null }[];
  featureUtilization: { key: string; name: string; enabled: boolean; locked: boolean; implemented: boolean; clients: number }[];
  growth: { month: string; clients: number }[];
  storage: { tracked: boolean; note: string };
  health: { database: string; dbLatencyMs: number; uptimeSeconds: number; memoryMb: number; node: string };
  recentActivity: { id: string; action: string; actorEmail: string | null; at: string }[];
};

const PALETTE = ["#fbbf24", "#f97316", "#e11d48", "#22d3ee", "#a78bfa", "#34d399"];

function Stat({ label, value, icon, sub, i, href }: { label: string; value: number; icon: React.ReactNode; sub?: React.ReactNode; i: number; href?: string }) {
  const inner = (
    <motion.div whileHover={{ y: -4, rotateX: 4, rotateY: -4 }} transition={{ type: "spring", stiffness: 300, damping: 20 }} style={{ transformPerspective: 800 }} className="card neon-edge group relative overflow-hidden p-5">
      <div className="absolute -right-6 -top-6 size-28 rounded-full opacity-20 blur-2xl" style={{ background: PALETTE[i % PALETTE.length] }} />
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold uppercase tracking-widest muted">{label}</span>
        <span className="grid size-9 place-items-center rounded-xl bg-white/5 ring-1 ring-white/10" style={{ color: PALETTE[i % PALETTE.length] }}>{icon}</span>
      </div>
      <div className="mt-3 text-4xl font-bold"><AnimatedNumber value={value} /></div>
      {sub && <div className="mt-1 text-xs muted">{sub}</div>}
      {href && <ArrowUpRight className="absolute bottom-4 right-4 size-4 opacity-0 transition group-hover:opacity-60" />}
    </motion.div>
  );
  return <Item>{href ? <Link href={href}>{inner}</Link> : inner}</Item>;
}

export default function ConsoleHome() {
  const { data: me } = useMe();
  const { data: o } = useApi<Overview>("/console/overview", { refreshInterval: 30000 });
  const hour = new Date().getHours();
  return (
    <div>
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="text-xs font-bold uppercase tracking-[0.3em] text-amber-300/80">Platform command deck</div>
          <h1 className="mt-2 text-3xl font-bold md:text-4xl">Good {hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"}, <span className="accent-text">Frequent Research</span></h1>
          <p className="mt-1 text-sm muted">Signed in as {me?.email}. Every figure below is live from the database.</p>
        </div>
        <div className="flex gap-2">
          <Link href="/console/clients?new=1" className="rounded-xl bg-[linear-gradient(135deg,#fbbf24,#f97316)] px-4 py-2.5 text-sm font-bold text-[#1a1203] shadow-[0_10px_30px_-10px_#f97316] transition hover:brightness-110">+ New client</Link>
          <Link href="/console/plans" className="rounded-xl border border-white/10 px-4 py-2.5 text-sm font-semibold hover:bg-white/5">Plans</Link>
        </div>
      </div>

      {!o ? (
        <div className="grid gap-4 md:grid-cols-4">{Array.from({ length: 8 }).map((_, i) => <Skeleton key={i} className="h-32" />)}</div>
      ) : (
        <>
          <Stagger className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Stat i={0} label="Clients" value={o.clients.total} icon={<Building2 className="size-5" />} href="/console/clients" sub={<>{o.clients.active} active · {o.clients.trial} trial · {o.clients.suspended} suspended</>} />
            <Stat i={1} label="Workspaces" value={o.workspaces.super + o.workspaces.manager + o.workspaces.executive} icon={<Layers3 className="size-5" />} sub={<>{o.workspaces.super} super · {o.workspaces.manager} manager · {o.workspaces.executive} executive</>} />
            <Stat i={2} label="Users" value={o.users.total} icon={<Users className="size-5" />} sub={<>{o.users.superAdmins} super admins · {o.activity.logins24h} sign-ins today</>} />
            <Item>
              <div className="card neon-edge relative h-full overflow-hidden p-5">
                <div className="absolute -right-6 -top-6 size-28 rounded-full bg-emerald-400 opacity-20 blur-2xl" />
                <span className="text-xs font-semibold uppercase tracking-widest muted">Monthly recurring revenue</span>
                <div className="mt-3 space-y-1">
                  {Object.keys(o.mrr).length ? Object.entries(o.mrr).map(([c, v]) => <div key={c} className="text-3xl font-bold">{fmtMoney(v, c)}</div>) : <div className="text-3xl font-bold">—</div>}
                </div>
                <div className="mt-1 text-xs muted">From active paid subscriptions, after plan discounts</div>
              </div>
            </Item>
          </Stagger>

          <div className="mt-6 grid gap-6 xl:grid-cols-[1.35fr_1fr]">
            <section className="card p-6">
              <div className="mb-2 flex items-center justify-between"><h2 className="font-bold">Client status</h2><Badge tone="accent">3D view</Badge></div>
              <IsoBars data={[{ label: "Active", value: o.clients.active }, { label: "Trial", value: o.clients.trial }, { label: "Inactive", value: o.clients.inactive }, { label: "Suspended", value: o.clients.suspended }, { label: "Expired", value: o.clients.expired }]} palette={["#34d399", "#22d3ee", "#94a3b8", "#e11d48", "#f97316"]} />
            </section>
            <section className="card p-6">
              <h2 className="mb-4 font-bold">Subscription distribution</h2>
              <div className="flex flex-wrap items-center gap-6">
                <Donut data={o.planDistribution.map((p, i) => ({ label: p.name, value: p.clients, color: PALETTE[i % PALETTE.length] }))} center={<div><div className="text-3xl font-bold"><AnimatedNumber value={o.clients.total} /></div><div className="text-xs muted">clients</div></div>} />
                <ul className="min-w-40 flex-1 space-y-2 text-sm">
                  {o.planDistribution.map((p, i) => <li key={p.name} className="flex items-center gap-2"><span className="size-2.5 rounded-sm" style={{ background: PALETTE[i % PALETTE.length] }} /><span className="flex-1 truncate">{p.name}</span><b>{p.clients}</b></li>)}
                  {!o.planDistribution.length && <li className="muted">Create a plan to start</li>}
                </ul>
              </div>
            </section>
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-3">
            <section className="card p-6 xl:col-span-2">
              <h2 className="mb-2 font-bold">Client growth</h2>
              <AreaTrend series={[o.growth.map((g) => g.clients)]} labels={o.growth.map((g) => new Date(g.month + "-01").toLocaleDateString(undefined, { month: "short" }))} names={["Clients"]} colors={["#fbbf24"]} />
            </section>
            <section className="card p-6">
              <h2 className="mb-4 flex items-center gap-2 font-bold"><CalendarClock className="size-4 text-amber-300" />Renewals in 30 days</h2>
              <ul className="space-y-3">
                {o.upcomingRenewals.map((r) => <li key={r.id}><Link href={`/console/clients/${r.id}`} className="flex items-center justify-between gap-3 rounded-xl px-3 py-2 hover:bg-white/5"><span className="truncate font-semibold">{r.name}</span><span className="text-xs muted">{fmtDate(r.validUntil)}</span></Link></li>)}
                {!o.upcomingRenewals.length && <li className="text-sm muted">No renewals due in the next 30 days.</li>}
              </ul>
            </section>
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-3">
            <section className="card p-6 xl:col-span-2">
              <div className="mb-4 flex items-center justify-between"><h2 className="font-bold">Feature utilisation</h2><Link href="/console/features" className="text-xs text-amber-300 hover:underline">Manage library</Link></div>
              <HBars data={o.featureUtilization.filter((f) => f.enabled).slice(0, 10).map((f) => ({ label: f.name, value: f.clients, sub: f.implemented ? undefined : "not live yet" }))} color="#f97316" format={(v) => `${v} client${v === 1 ? "" : "s"}`} />
            </section>
            <section className="card p-6">
              <h2 className="mb-4 font-bold">System health</h2>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div className="rounded-xl bg-white/5 p-3"><Database className="mb-1 size-4 text-emerald-300" /><div className="muted text-xs">Database</div><div className="font-bold">{o.health.database === "ok" ? "Healthy" : o.health.database} · {o.health.dbLatencyMs}ms</div></div>
                <div className="rounded-xl bg-white/5 p-3"><Server className="mb-1 size-4 text-cyan-300" /><div className="muted text-xs">API uptime</div><div className="font-bold">{Math.floor(o.health.uptimeSeconds / 3600)}h {Math.floor((o.health.uptimeSeconds % 3600) / 60)}m</div></div>
                <div className="rounded-xl bg-white/5 p-3"><Cpu className="mb-1 size-4 text-amber-300" /><div className="muted text-xs">Memory</div><div className="font-bold">{o.health.memoryMb} MB</div></div>
                <div className="rounded-xl bg-white/5 p-3"><Activity className="mb-1 size-4 text-rose-300" /><div className="muted text-xs">Platform activity</div><div className="font-bold">{o.activity.rfqs} RFQs · {o.activity.bids} bids</div></div>
              </div>
              <p className="mt-3 text-xs muted">Storage: {o.storage.note}</p>
            </section>
          </div>

          <section className="card mt-6 p-6">
            <div className="mb-4 flex items-center justify-between"><h2 className="font-bold">Recent platform activity</h2><Link href="/console/audit" className="text-xs text-amber-300 hover:underline">Full audit log</Link></div>
            <ol className="relative space-y-4 border-l border-white/10 pl-6">
              {o.recentActivity.map((a) => (
                <li key={a.id} className="relative">
                  <span className="absolute -left-[29px] top-1 size-3 rounded-full bg-[linear-gradient(135deg,#fbbf24,#f97316)] shadow-[0_0_10px_#f97316]" />
                  <div className="text-sm font-semibold">{a.action.replace("platform.", "").replace(/_/g, " ")}</div>
                  <div className="text-xs muted">{a.actorEmail ?? "System"} · {timeAgo(a.at)}</div>
                </li>
              ))}
            </ol>
          </section>
        </>
      )}
    </div>
  );
}
