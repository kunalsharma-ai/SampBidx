"use client";
import Link from "next/link";
import { motion } from "motion/react";
import { Building2, FileStack, Inbox, KeyRound, Trophy, UserPlus, Users, Wallet } from "lucide-react";
import { AnimatedNumber, Empty, Skeleton } from "@/components/ui";
import { AreaTrend, Donut, IsoBars, Ring } from "@/components/charts";
import { Recommendations, WidgetBoard, recommend, type Widget } from "@/components/features/WidgetBoard";
import { Deadlines, Feed, Kpi, Panel, firstMoney, monthLabel, type Dash } from "@/components/features/DashboardBits";
import { RoleScene, Stage, StageLink } from "@/components/roles";
import { SetupReminder } from "@/components/features/company/views";
import { SECTIONS } from "@/lib/sections";
import { canUse, useApi, useMe } from "@/lib/hooks";
import type { Seats } from "@/lib/people";
import { StartCard } from "../guide/Start";
import { fmtDate, timeAgo, numLocale } from "@/lib/format";
import { HubTile, Legend, NotesPanel, SERIES, greeting, parts, useHub } from "./bits";

type SuperDash = Dash & {
  organisation: { name: string; plan: string | null; validUntil: string | null; status: string; clients: number }; capacity: Seats; people: { superAdmins: number; admins: number; members: number; teams: number };
  workspacePerformance: { id: string; name: string; kind: string; users: number; rfqs: number; bids: number; won: number }[];
};

/** The executive view of an organisation. */
export function SuperHome() {
  const { data: me } = useMe(); const on = canUse(me, "dashboard");
  const { data: d } = useApi<SuperDash>(on ? "/dashboard" : null, { refreshInterval: 60_000 }); const hub = useHub(on);
  if (!me) return null;
  if (!on) return <div className="card p-8 text-sm muted">The dashboard is not part of your plan.</div>;
  if (!d) return <div className="space-y-5"><Skeleton className="h-80" /><div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-4">{[1, 2, 3, 4, 5, 6, 7, 8].map((i) => <Skeleton key={i} className="h-36" />)}</div></div>;
  const bids = canUse(me, "bids"); const work = bids || canUse(me, "rfqs"); const bi = canUse(me, "bi_overview");
  const pipeline = firstMoney(d.values?.pipeline); const conv = d.converted?.pipeline ?? null; const stages = parts(d.statusCounts, (s) => s.label, (s) => s.count);
  const crew = [["Bid Managers", d.people.admins, "admins", "Admin role"], ["Bid Executives", d.people.members, "members", "Member role"], ["Super Admins", d.people.superAdmins, "super_admins", "Full access"]] as const;
  const crewParts = [{ label: "Super Admins", value: d.people.superAdmins, color: "var(--v1)" }, { label: "Bid Managers", value: d.people.admins, color: "var(--v3)" }, { label: "Bid Executives", value: d.people.members, color: "var(--v2)" }];
  const widgets: Widget[] = [
    ...(work ? [{ id: "kpis", title: "Key figures", span: "full" as const, node: (
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {canUse(me, "rfqs") && <Kpi label="Bids without a quotation" value={d.rfqs.awaitingQuotation} icon={<Inbox className="size-4" />} sub={`${d.rfqs.new} new, ${d.rfqs.inProgress} in progress`} tone="var(--v1)" href="/app/rfqs" />}
        {bids && <Kpi label="Active bids" value={d.bids.active} icon={<FileStack className="size-4" />} sub={`${d.bids.awaitingApproval} waiting for approval`} tone="var(--v7)" href="/app/bids" />}
        {bids && <Kpi label="Win rate" value={d.bids.winRate} decimals={1} suffix="%" icon={<Trophy className="size-4" />} sub={d.bids.winRate === null ? "No decided bids yet" : `${d.bids.won + d.bids.partiallyWon} won, ${d.bids.lost} lost`} tone="var(--win)" href={canUse(me, "lost_analysis") ? "/app/analytics/won-lost" : undefined} />}
        {bids && (conv && conv.complete && pipeline?.more ? <Kpi label="Pipeline" value={Number(conv.total)} prefix={`${conv.base} `} icon={<Wallet className="size-4" />} sub={`All currencies in ${conv.base}${conv.ratesAsOf ? `, rates as of ${fmtDate(conv.ratesAsOf)}` : ""}`} tone="var(--v4)" href="/app/settings/currency" />
          : <Kpi label="Pipeline" value={pipeline?.val ?? (d.values ? 0 : null)} prefix={pipeline ? `${pipeline.cur} ` : ""} icon={<Wallet className="size-4" />} sub={d.values ? (pipeline?.more ? (conv && conv.missing.length ? `+${pipeline.more} other currencies. Rate missing: ${conv.missing.join(", ")}` : `+${pipeline.more} other currencies`) : "Open and submitted quotations") : "Prices hidden for you"} tone="var(--v4)" />)}
      </div>
    ) }] : []),
    { id: "hub", title: "Management", span: "full", node: (
      <div className="grid grid-cols-2 gap-3.5 @2xl:grid-cols-4">
        {bids && <HubTile href="/app/bids" title="Bid management" value={d.bids.total.toLocaleString(numLocale())} line={<><b>{d.bids.submitted}</b> <span>with the client now</span></>} section={SECTIONS.bids} />}
        {hub?.vendors && <HubTile href={canUse(me, "vendor_dashboard") ? "/app/dashboards/vendors" : "/app/vendors"} title="Vendor management" value={hub.vendors.total.toLocaleString(numLocale())} line={hub.requests ? <><b>{hub.requests.waiting}</b> <span>price requests waiting</span></> : "Vendors in your directory"} section={SECTIONS.vendors} />}
        {hub?.clients && <HubTile href="/app/clients" title="Client management" value={hub.clients.total.toLocaleString(numLocale())} line={<><b>{hub.clients.addedThisMonth}</b> <span>added this month</span></>} section={SECTIONS.clients} />}
        {hub?.imports && <HubTile href="/app/integrations/data" title="Import center" value={hub?.imports?.last ? hub.imports.last.added.toLocaleString(numLocale()) : undefined} line={hub?.imports?.last ? <><span>added by the last import</span> · {timeAgo(hub.imports.last.createdAt)}</> : "Bring in records from a file"} section={SECTIONS.import} />}
        {hub?.masterData && <HubTile href="/app/master-data" title="Master data" value={hub.masterData.entries.toLocaleString(numLocale())} line={<><span>entries in</span> <b>{hub.masterData.lists}</b> <span>lists</span></>} section={SECTIONS.lists} />}
        <HubTile href="/app/people" title="Users and permissions" value={`${d.capacity.active} / ${d.capacity.capacity}`} line={d.capacity.pending ? <><b>{d.capacity.pending}</b> <span>waiting to activate</span></> : "seats in use"} section={SECTIONS.team} />
        {(bi || canUse(me, "bi_bids")) && <HubTile href={bi ? "/app/analytics" : "/app/analytics/bids"} title="Analytics" value={d.bids.winRate === null ? "–" : `${d.bids.winRate}%`} line="win rate so far" section={SECTIONS.analytics} />}
        <HubTile href="/app/settings/bidding" title="Workspace settings" line="Bidding rules, currency and reminders" section={SECTIONS.settings} />
      </div>
    ) },
    ...(work ? [{ id: "recs", title: "Recommended next steps", span: "full" as const, node: <Recommendations items={recommend(d, "/app")} /> }] : []),
    ...(bids ? [
      { id: "trend", title: "Bids over the last six months", span: "wide" as const, node: <Panel title="Bids over the last six months"><AreaTrend series={[d.monthly.map((m) => m.created), d.monthly.map((m) => m.won), d.monthly.map((m) => m.lost)]} names={["Created", "Won", "Lost"]} labels={d.monthly.map((m) => monthLabel(m.month))} colors={["var(--v1)", "var(--win)", "var(--loss)"]} height={230} /><Legend items={[{ name: "Created", color: "var(--v1)" }, { name: "Won", color: "var(--win)" }, { name: "Lost", color: "var(--loss)" }]} /></Panel> },
      { id: "stages", title: "Bids by stage", span: "third" as const, node: <Panel title="Bids by stage">{stages.length ? <div className="flex flex-col items-center gap-2"><Donut data={stages} center={<div><div className="text-2xl font-extrabold">{d.bids.total}</div><div className="text-xs muted">bids</div></div>} /><Legend items={stages.map((s) => ({ name: s.label, color: s.color, value: s.value }))} /></div> : <Empty icon={<FileStack />} title="No bids yet" />}</Panel> },
    ] : []),
    { id: "workspaces", title: "Team performance", span: "wide", node: (
      <Panel title="Team performance" action={<Link href="/app/teams" className="text-xs font-semibold text-(--accent)">Manage</Link>}>
        {d.workspacePerformance.length ? <><IsoBars data={d.workspacePerformance.slice(0, 8).map((w) => ({ label: w.name, value: w.bids }))} palette={SERIES} /><div className="mt-3 grid gap-2 text-xs @md:grid-cols-2 @2xl:grid-cols-3">{d.workspacePerformance.map((w) => <div key={w.id} className="rounded-xl bg-(--surface-2) px-3 py-2"><div className="truncate text-sm font-semibold" title={w.name} data-no-translate>{w.name}</div><div className="muted">{w.users} people · {w.bids} bids · {w.won} won</div></div>)}</div></> : <Empty icon={<Users />} title="No teams yet" text="Create teams to see how each performs." />}
      </Panel>
    ) },
    { id: "people", title: "People", span: "third", node: <Panel title="People" action={<Link href="/app/people" className="text-xs font-semibold text-(--accent)">See all</Link>}><div className="flex flex-col items-center gap-3"><Donut data={crewParts} center={<div><div className="text-2xl font-extrabold tabular-nums">{d.capacity.active}</div><div className="text-xs muted">active</div></div>} /><Legend items={crewParts.map((c) => ({ name: c.label, color: c.color, value: c.value }))} /></div></Panel> },
    ...(work ? [
      { id: "deadlines", title: "Deadlines, next 14 days", span: "third" as const, node: <Panel title="Deadlines, next 14 days"><Deadlines items={d.deadlines.slice(0, 7)} base="/app" /></Panel> },
      { id: "activity", title: "Activity in the workspace", span: "third" as const, node: <Panel title="Activity in the workspace" action={<Link href="/app/activity" className="text-xs font-semibold text-(--accent)">See all</Link>}><Feed items={d.recentActivity.slice(0, 7)} base="/app" /></Panel> },
    ] : []),
    ...(canUse(me, "notifications") ? [{ id: "notes", title: "Notifications", span: "third" as const, node: <NotesPanel level="super" /> }] : []),
    ...(canUse(me, "clients") ? [{ id: "clients", title: "Top clients", span: "full" as const, node: <Panel title="Top clients" action={<Link href="/app/clients" className="text-xs font-semibold text-(--accent)">See all</Link>}>{d.topClients.length ? <ul className="grid gap-2.5 @lg:grid-cols-2 @4xl:grid-cols-3">{d.topClients.map((c) => <li key={c.id}><Link href={`/app/clients/${c.id}`} className="flex items-center gap-3 rounded-2xl bg-(--surface-2) px-3 py-2.5 text-sm transition hover:ring-1 hover:ring-(--accent)"><span className="grid size-9 shrink-0 place-items-center rounded-full bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-xs font-bold text-(--accent-ink)">{c.name[0]}</span><span className="min-w-0 flex-1"><span className="block truncate font-semibold" data-no-translate>{c.name}</span><span className="text-xs muted">{c.bids} bids · {c.won} won</span></span></Link></li>)}</ul> : <Empty icon={<Building2 />} title="No client bids yet" />}</Panel> }] : []),
  ];
  return (
    <div className="space-y-6">
      <Stage role="super" className="px-6 pb-6 pt-7 md:px-9">
        <div className="grid grid-cols-1 items-center gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)]">
          <motion.div initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.55, ease: [0.2, 0.8, 0.2, 1] }}>
            <p className="stage-soft text-sm font-semibold"><span data-no-translate>{d.organisation.name}</span></p>
            <h1 className="mt-1 text-3xl font-extrabold leading-tight tracking-tight md:text-[2.7rem]"><span>{greeting()}</span>, <span data-no-translate>{me.name.split(" ")[0]}</span></h1>
            <p className="stage-soft mt-2 text-sm md:text-base"><span>Plan</span>: <b data-no-translate>{d.organisation.plan ?? "–"}</b>{d.organisation.validUntil && <> · <span>valid until</span> <b>{fmtDate(d.organisation.validUntil)}</b></>}</p>
            <div className="mt-5 flex flex-wrap gap-2.5"><StageLink href="/app/people" main icon={<UserPlus className="size-4" />}>Add people</StageLink><StageLink href="/app/teams" icon={<Users className="size-4" />}>Teams</StageLink><StageLink href="/app/access" icon={<KeyRound className="size-4" />}>Roles and access</StageLink></div>
          </motion.div>
          <RoleScene role="super" className="mx-auto hidden w-full max-w-[420px] lg:block" />
        </div>
        <motion.div initial="hidden" animate="show" variants={{ hidden: {}, show: { transition: { staggerChildren: 0.07, delayChildren: 0.2 } } }} className="mt-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
          {crew.map(([l, n, v, hint]) => <motion.div key={v} variants={{ hidden: { opacity: 0, y: 16 }, show: { opacity: 1, y: 0 } }}><Link href={`/app/people?view=${v}`} className="glass block h-full rounded-2xl px-4 py-3 transition hover:-translate-y-0.5"><span className="block text-sm font-semibold">{l}</span><AnimatedNumber value={n} className="text-3xl font-extrabold" /><span className="stage-soft block text-xs">{hint}</span></Link></motion.div>)}
          <motion.div variants={{ hidden: { opacity: 0, y: 16 }, show: { opacity: 1, y: 0 } }} className="glass flex min-w-0 flex-wrap items-center gap-2.5 rounded-2xl px-3 py-3 sm:px-4"><Ring value={d.capacity.active} max={d.capacity.capacity} size={64} thickness={7} color="#fff" label={<span className="text-xs font-extrabold">{d.capacity.capacity ? Math.round((d.capacity.active / d.capacity.capacity) * 100) : 0}%</span>} /><span className="min-w-0"><span className="block text-sm font-semibold">Seats in use</span><b className="whitespace-nowrap tabular-nums">{d.capacity.active} / {d.capacity.capacity}</b></span></motion.div>
        </motion.div>
      </Stage>
      <StartCard />
      <SetupReminder />
      <WidgetBoard level="super" widgets={widgets} />
    </div>
  );
}
