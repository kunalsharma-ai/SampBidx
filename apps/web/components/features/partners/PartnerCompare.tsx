"use client";
import { useState } from "react";
import { motion } from "motion/react";
import { GitCompareArrows, X } from "lucide-react";
import { SCORE_PARTS, metricDef, type VendorScore } from "@sampbidx/core";
import { Badge, Empty, Select, Skeleton } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { Failed } from "../ops/Work";
import { ChartCard, Legend, Lines } from "../desk/charts";
import { Avatar } from "../clients/bits";
import { PartnerPick } from "./filters";
import { ClassBadge, PartnerLink, ScoreRing, figure, pointLabel, shortMoney, sideOf, type PartnerItem, type Point, type Side } from "./look";

type Compared = PartnerItem & { series: Point[]; parts: VendorScore["parts"] | null };
const COLORS = ["var(--v1)", "var(--v2)", "var(--v3)", "var(--v7)"];
/** Rows of the table; "less" marks the few figures where less is better. Prices are shown, but never decide alone. */
const ROWS: Record<Side, string[]> = {
  clients: ["requests", "submitted", "won", "lost", "winRate", "requestsPerQuarter", "growth", "awardedValue", "contribution", "averageValue", "potentialValue", "confirmedRevenue", "collectedValue", "pendingValue", "relationshipDays", "daysSinceActivity"],
  vendors: ["requests", "responseRate", "responseHours", "quotes", "selected", "orders", "completed", "quality", "delivery", "completion", "communication", "compliance", "feedback", "cost", "businessValue", "daysSinceActivity"],
};
const LESS = ["lost", "responseHours", "pendingValue", "daysSinceActivity"], PLAIN = ["pendingValue", "relationshipDays"];
const SERIES: Record<Side, [keyof Point, string][]> = { clients: [["requests", "Requests"], ["submitted", "Quotations"], ["won", "Awarded"], ["awarded", "Awarded value"]], vendors: [["score", "Performance score"], ["requests", "Requests"], ["quotes", "Quotations"], ["orders", "Orders"], ["completed", "Completed"], ["value", "Business value"]] };

export function PartnerCompare({ side, ids, onIds }: { side: Side; ids: string[]; onIds: (l: string[]) => void }) {
  const { data: d, error } = useApi<{ currency: string; money: boolean; items: Compared[] }>(ids.length > 1 ? `/partners/${side}/compare?ids=${ids.join(",")}` : null); const [line, setLine] = useState<keyof Point>(SERIES[side][0][0]); const items = d?.items.filter((x) => ids.includes(x.id)) ?? []; const { data: one } = useApi<{ items: PartnerItem[] }>(ids.length === 1 ? `/partners/${side}/list?ids=${ids[0]}` : null); const names = Object.fromEntries([...(one?.items ?? []), ...(d?.items ?? [])].map((x) => [x.id, x.name])); const cash = (line === "awarded" || line === "value"); const word = side === "clients" ? "clients" : "vendors";
  const slots = ids.length < 4 ? [...ids, ""] : ids;
  return (
    <div className="space-y-5">
      <div className="desk-panel p-4"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{slots.map((id, i) => <div key={id || "new"} className="flex items-center gap-2"><span aria-hidden className="size-3 shrink-0 rounded-full" style={{ background: id ? COLORS[i] : "var(--border)" }} /><div className="min-w-0 flex-1"><PartnerPick side={side} value={id} names={names} skip={ids} onChange={(v) => onIds(v ? (id ? ids.map((x) => (x === id ? v : x)) : [...ids, v]) : ids.filter((x) => x !== id))} /></div></div>)}</div></div>
      {ids.length < 2 ? <div className="desk-panel"><Empty icon={<GitCompareArrows className="size-7" />} title={side === "clients" ? "Choose two to four clients" : "Choose two to four vendors"} text="Their figures, trends and classes are then shown side by side." /></div> : error && !d ? <Failed e={error} /> : !d || items.length < 2 ? <Skeleton className="h-96" /> : <>
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{items.map((v, i) => <motion.section key={v.id} layout initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.06 }} className="lift desk-panel relative overflow-hidden p-5 pt-6" style={{ "--tone": COLORS[i] } as React.CSSProperties}><span aria-hidden className="absolute inset-x-0 top-0 h-1.5" style={{ background: COLORS[i] }} /><button type="button" aria-label={`Remove ${v.name}`} onClick={() => onIds(ids.filter((x) => x !== v.id))} className="absolute end-3 top-4 rounded-lg p-1 muted hover:bg-(--surface-2)"><X className="size-4" /></button><div className="flex items-center gap-3 pe-6"><Avatar name={v.name} logo={v.logoUrl} className="size-12" /><div className="min-w-0"><PartnerLink side={side} id={v.id} className="line-clamp-2 font-extrabold leading-tight">{v.name}</PartnerLink><span className="text-xs muted" data-no-translate>{v.code}</span></div></div><div className="mt-4 flex flex-wrap items-center justify-between gap-2"><ClassBadge side={side} of={v} currency={d.currency} />{side === "vendors" && <ScoreRing v={v.score} size={52} />}</div></motion.section>)}</div>
        <div className="grid grid-cols-1 items-start gap-4 *:min-w-0 lg:grid-cols-2">
          <ChartCard title="Trend over twelve months" action={<Select aria-label="Figure" className="h-9! sm:w-48" value={line} onChange={(e) => setLine(e.target.value as keyof Point)}>{SERIES[side].filter(([k]) => d.money || (k !== "awarded" && k !== "value")).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>} table={{ head: ["Month", ...items.map((v) => v.name)], rows: items[0].series.map((p, i) => [p.key, ...items.map((v) => (v.series[i][line] ?? null) as number | null)]) }}>
            <Lines height={260} max={line === "score" ? 100 : undefined} fmt={cash ? (v) => shortMoney(v, d.currency) : undefined} labels={items[0].series.map((p) => pointLabel(p.key))} series={items.map((v, i) => ({ name: v.name, color: COLORS[ids.indexOf(v.id)] ?? COLORS[i], values: v.series.map((p) => (p[line] ?? null) as number | null) }))} /></ChartCard>
          {side === "vendors" ? <ChartCard title="Parts of the score" note="Empty bars: nothing recorded"><Grouped rows={Object.entries(SCORE_PARTS).map(([k, l]) => ({ label: l, values: items.map((v) => v.parts?.find((p) => p.key === k)?.value ?? null) }))} max={100} text={(v) => String(Math.round(v))} /><Legend items={items.map((v, i) => ({ name: v.name, color: COLORS[i] }))} /></ChartCard>
            : <ChartCard title="Side by side"><Grouped rows={[["requests", "Requests"], ["submitted", "Quotations"], ["won", "Awarded"], ["lost", "Lost"]].map(([k, l]) => ({ label: l, values: items.map((v) => v.figures[k] ?? null) }))} text={(v) => String(v)} /><Legend items={items.map((v, i) => ({ name: v.name, color: COLORS[i] }))} /></ChartCard>}
        </div>
        <section className="desk-panel overflow-hidden"><div className="scroll-thin overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Figure</th>{items.map((v, i) => <th key={v.id} data-no-translate><span className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: COLORS[i] }} />{v.name}</span></th>)}</tr></thead><tbody>{ROWS[side].filter((k) => items.some((v) => k in v.figures)).map((k) => { const m = metricDef(sideOf(side), k)!; const l = items.map((v) => v.figures[k]).filter((x): x is number => x !== null && x !== undefined); const best = PLAIN.includes(k) || l.length < 2 || new Set(l).size < 2 ? null : LESS.includes(k) ? Math.min(...l) : Math.max(...l); return <tr key={k}><td className="min-w-44"><b className="font-semibold">{m.label}</b><span className="block text-xs font-normal muted">{m.text}</span></td>{items.map((v) => { const x = v.figures[k]; return <td key={v.id} className={cx("whitespace-nowrap tabular-nums", best !== null && x === best && "font-extrabold")}>{figure(x, m.unit, d.currency)}{best !== null && x === best && <Badge tone="ok" className="ms-2">Best</Badge>}</td>; })}</tr>; })}</tbody></table></div><p className="border-t px-4 py-3 text-xs muted">{side === "vendors" ? "The table compares records. It does not choose a vendor for you." : `Figures of the ${word} come from your records. An empty value means that nothing was recorded.`}</p></section></>}
    </div>
  );
}
function Grouped({ rows, max: top, text }: { rows: { label: string; values: (number | null)[] }[]; max?: number; text: (v: number) => string }) {
  const max = top ?? Math.max(1, ...rows.flatMap((r) => r.values.map((v) => v ?? 0)));
  return <div className="space-y-4">{rows.map((r) => <div key={r.label}><div className="mb-1.5 text-sm font-semibold">{r.label}</div><div className="space-y-1">{r.values.map((v, i) => <div key={i} className="flex items-center gap-2"><div className="h-3 flex-1 overflow-hidden rounded-full bg-(--surface-2)">{v !== null && <motion.div className="h-full rounded-full" style={{ background: COLORS[i] }} initial={{ width: 0 }} animate={{ width: `${(v / max) * 100}%` }} transition={{ duration: 0.6, delay: i * 0.05 }} />}</div><b className="w-12 text-end text-xs tabular-nums">{v === null ? "–" : text(v)}</b></div>)}</div></div>)}</div>;
}
