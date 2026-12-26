"use client";
import { ChevronLeft, ChevronRight, FileSpreadsheet, FileText, FileType2, Lightbulb } from "lucide-react";
import type { BiPage } from "@sampbidx/core";
import { Button, Input, Skeleton } from "@/components/ui";
import { cx } from "@/lib/format";
import { canDo, useApi, useMe } from "@/lib/hooks";
import { Failed } from "../ops/Work";
import { useQuery } from "../ops/bits";
import { DATED_PERIODS, PeriodButton } from "../bi/BiView";
import { ChartBlock, HeroKpi, Kpi, NoticeBlock, TableBlock } from "../bi/blocks";
import type { Q } from "../desk/kit";
import { dates, Hero, Tracked, useWork, Who, whoQuery } from "./kit";

const TYPES = { daily: "Daily", weekly: "Weekly", monthly: "Monthly", custom: "Chosen dates" } as const; type Type = keyof typeof TYPES;
const move = (day: string, type: Type, n: number) => { const d = new Date(`${day}T12:00:00Z`); if (type === "monthly") { d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + n); } else d.setUTCDate(d.getUTCDate() + n * (type === "weekly" ? 7 : 1)); return d.toISOString().slice(0, 10); };
const none = () => {};

/** Daily, weekly and monthly reports. The files hold the same figures as the page. */
export function Reports() {
  const { data: me } = useMe(); const { q: raw, set } = useQuery(); const type = (raw.type in TYPES ? raw.type : "daily") as Type; const q: Q = { ...raw, period: raw.period ?? "last_30_days" }; const { data: t } = useApi<{ teams: { id: string; name: string }[] }>("/work/targets", { dedupingInterval: 60_000 });
  const query = `type=${type}&${whoQuery(q, type === "custom" ? undefined : ["teamId", "role", "userId"])}${type !== "custom" && q.day ? `&day=${q.day}` : ""}`; const { data: p, error, isValidating } = useWork<BiPage>(`/work/report?${query}`); const day = q.day ?? p?.range.first ?? ""; const may = canDo(me, "work_status", "export");
  return <div className="wk bi space-y-6"><Hero title={p?.name ?? "Work reports"} text={p ? dates(p.range.label) : undefined} aside={<Tracked light />}>{p && <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6" style={{ ["--ink1" as string]: "#0a226b", ["--ink2" as string]: "#123fb5", ["--glow" as string]: "#7dd3fc" }}>{p.top.map((k) => <HeroKpi key={k.key} k={k} currency="" open={none} />)}</div>}</Hero>
    <div className="no-print flex flex-wrap items-center gap-2"><div role="group" aria-label="Kind of report" className="inline-flex max-w-full flex-wrap rounded-xl border bg-(--surface-solid) p-1">{(Object.keys(TYPES) as Type[]).map((k) => <button key={k} type="button" aria-pressed={k === type} onClick={() => set({ type: k, day: undefined })} className={cx("rounded-lg px-3 py-1.5 text-sm font-bold transition", k === type ? "bg-(--d1) text-(--surface-solid)" : "muted hover:text-(--text)")}>{TYPES[k]}</button>)}</div>
      {type === "custom" ? <PeriodButton periods={DATED_PERIODS} key={`${q.period}${q.from}${q.to}`} q={q} set={set} /> : <div className="inline-flex items-center gap-1"><Button variant="outline" aria-label="Earlier" icon={<ChevronLeft className="size-4 rtl:rotate-180" />} disabled={!day} onClick={() => set({ day: move(day, type, -1) })} /><Input type="date" aria-label="Date" className="h-11! w-40!" value={day} onChange={(e) => set({ day: e.target.value })} /><Button variant="outline" aria-label="Later" icon={<ChevronRight className="size-4 rtl:rotate-180" />} disabled={!day} onClick={() => set({ day: move(day, type, 1) })} /></div>}
      <Who q={q} set={set} teams={t?.teams ?? []} /><span className="flex-1" />
      {may && <div className="flex gap-2">{([["xlsx", "Excel", FileSpreadsheet], ["pdf", "PDF", FileText], ["csv", "CSV", FileType2]] as const).map(([f, l, I]) => <a key={f} download href={`/api/work/report/export?${query}&format=${f}`} className="inline-flex h-11 items-center gap-2 rounded-xl border bg-(--surface-solid) px-3.5 text-sm font-bold transition hover:border-(--d1)"><I className="size-4 text-(--d1)" /><span>{l}</span></a>)}</div>}</div>
    {error && !p ? <Failed e={error} /> : !p ? <Skeleton className="h-96" /> : <div className={cx("space-y-9 transition-opacity", isValidating && "opacity-90")}>
      {p.findings.length > 0 && <section className="desk-panel p-5"><h2 className="flex items-center gap-2 font-extrabold"><Lightbulb className="size-5 text-(--d1)" /><span>What stands out</span></h2><ul className="mt-2 list-disc space-y-1 ps-5 text-sm">{p.findings.map((f) => <li key={f.text} className={cx(f.tone === "bad" && "font-semibold text-(--bad)")}>{f.text}</li>)}</ul></section>}
      {p.groups.map((g) => <section key={g.key} aria-label={g.title}><div className="mb-4 flex items-start gap-3"><span aria-hidden className="mt-1 h-6 w-1.5 shrink-0 rounded-full" style={{ background: { bidding: "var(--wk-bid)", costing: "var(--wk-cost)", followups: "var(--wk-fu)", quality: "var(--wk-done)" }[g.key] ?? "var(--d1)" }} /><div><h2 className="text-xl font-extrabold leading-tight tracking-tight">{g.title}</h2>{g.note && <p className="mt-0.5 text-sm muted">{g.note}</p>}</div></div>
        {g.kpis.length > 0 && <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">{g.kpis.map((k) => <Kpi key={k.key} k={k} currency="" open={none} />)}</div>}{g.blocks.length > 0 && <div className="grid gap-4 lg:grid-cols-12">{g.blocks.map((b) => b.type === "chart" ? <ChartBlock key={b.key} c={b} currency="" foot={`${p.name} · ${p.range.label}`} open={none} /> : b.type === "table" ? <TableBlock key={b.key} b={b} currency="" open={none} /> : <NoticeBlock key={b.key} b={b} />)}</div>}</section>)}</div>}</div>;
}
