"use client";
import { useState } from "react";
import { ArrowLeft, CalendarDays, ChartColumn, Coins, FileChartColumn, Gift, Handshake, Layers, LineChart, ListChecks, Lock, Medal, Percent, Target, Trophy, UserRound, UsersRound } from "lucide-react";
import type { BiPage, Drill } from "@sampbidx/core";
import { Button } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { One } from "../ops/bits";
import { Groups } from "../bi/BiView";
import { Records } from "../bi/Records";
import { Hero, HubPage, hubQuery, Nothing, RangeLine, useHub, useHubQuery } from "./kit";
import { PageNotes } from "./Overview";

const ICON: Record<string, typeof Medal> = { individual: UserRound, monthly: CalendarDays, quarterly: ChartColumn, clients: Handshake, owners: UsersRound, bids: ListChecks, outcomes: Layers, revenue: Coins, commissions: Percent, incentives: Gift, targets: Target, portfolio: FileChartColumn, leaderboard: Trophy, rank_history: LineChart, recognition: Medal };

/** Choose a report, narrow it down, look at it, then download exactly that. */
export function Reports() {
  const h = useHubQuery(); const { q, set } = h; const { data: c } = useHub(); const r = c?.reports.find((x) => x.key === q.report); const who = q.ownerId?.split(",")[0] ?? c?.me?.id ?? ""; const missing = !!r?.one && !who; const query = hubQuery(r?.one && who ? { ...q, ownerId: who } : q, ["report"]); const { data, error } = useApi<BiPage>(h.ready && r && !missing ? `/performance/reports/${r.key}?${query}` : null); const p = data?.key === r?.key ? data : undefined; const [drill, setDrill] = useState<Drill | null>(null);
  return <HubPage area="reports" view={r ? `report-${r.key}` : "reports"} h={h} error={error} ready={!!c && (!r || missing || !!p)} filters={r ? "all" : "none"} exportPath={r && !missing ? `/performance/reports/${r.key}/export` : undefined} exportQuery={query} actions={r && <><Button variant="ghost" icon={<ArrowLeft className="size-4 rtl:rotate-180" />} onClick={() => set({ report: undefined })}>All reports</Button>{r.one && (c?.owners.length ?? 0) > 1 && <div className="w-56"><One label="Person" placeholder="Choose a person" options={c!.owners} value={who} onChange={(ownerId) => set({ ownerId })} /></div>}</>} hero={<Hero area="reports" title={r?.name ?? "Reports & exports"} text={r?.text ?? "Choose a report, set the dates and filters, look at it here, and download exactly what you see."} line={p && <RangeLine label={p.range.label} range={{ from: p.range.first, to: p.range.last }} currency={p.currency} />} kpis={p?.top.length ? p.top : undefined} currency={p?.currency} open={setDrill} />}>
    {!r ? <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">{(c?.reports ?? []).map((x) => { const I = ICON[x.key] ?? FileChartColumn; return <button key={x.key} type="button" onClick={() => set({ report: x.key })} className="desk-panel hub-card flex items-start gap-4 p-5 text-start"><span className={cx("grid size-12 shrink-0 place-items-center rounded-2xl bg-[linear-gradient(135deg,var(--ink1),var(--ink2))] text-(--glow)")}><I className="size-6" /></span><span className="min-w-0 flex-1"><b className="flex items-center gap-2 text-base leading-tight">{x.name}{x.money && <Lock className="size-3.5 shrink-0 muted" aria-label="Financial report" />}</b><span className="mt-1 block text-sm muted">{x.text}</span></span></button>; })}</div>
      : missing ? <Nothing area="reports" title="Choose a person" text="This report is about one person. Choose somebody above." /> : p && <div className="space-y-10"><PageNotes p={p} /><Groups p={p} foot={`${p.name} · ${p.range.label}`} open={setDrill} /></div>}
    {drill && <Records base="/performance" section="reports" drill={drill} query={query} onClose={() => setDrill(null)} onChanged={() => {}} />}</HubPage>;
}
