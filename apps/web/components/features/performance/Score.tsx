"use client";
import { Calculator } from "lucide-react";
import { PERF_METRICS, STAGES, type ScorePart } from "@sampbidx/core";
import { Modal } from "@/components/ui";
import { figure, Progress } from "./kit";

const pts = (n: number) => n.toFixed(n % 1 ? 1 : 0);
/** How a score comes about, line by line. Money is one line: its stages share one weight, because an amount counts once. */
export function ScoreModal({ title, parts, score, currency, onClose }: { title: string; parts: ScorePart[]; score: number | null; currency: string; onClose: () => void }) {
  const money = parts.filter((x) => STAGES.includes(x.metric)), rest = parts.filter((x) => !money.includes(x)); const sum = (k: "used" | "weight" | "points") => money.reduce((a, x) => a + x[k], 0);
  const raised = (weight: number, used: number) => (used !== 0 && Math.abs(used - weight) > 0.05 ? ` · weight ${pts(weight)} raised to ${used.toFixed(1)}` : "");
  const line = (key: string, name: string, points: number, of: number, note: React.ReactNode, below?: React.ReactNode) => <li key={key}><div className="flex items-baseline justify-between gap-3 text-sm"><b>{name}</b><span className="whitespace-nowrap tabular-nums"><b>{points.toFixed(1)}</b><span className="muted"> of {pts(of)}</span></span></div><div className="mt-1.5"><Progress thin percent={of ? (points / of) * 100 : 0} tone="var(--accent)" label={name} /></div><p className="mt-1 text-xs muted">{note}</p>{below}</li>;
  return <Modal open onClose={onClose} title={title} icon={Calculator} tone="#4338ca"><div className="space-y-4"><p className="text-sm">Every line gives points up to its weight. The best result among all people, or the own target if the formula says so, earns all points.</p>
    <ul className="space-y-4">
      {money.length > 0 && line("money", money.length > 1 ? "Money" : PERF_METRICS[money[0].metric].label, sum("points"), sum("used"), sum("used") === 0 ? "No data yet, so its weight goes to the other figures." : <>{money.length > 1 && "An amount counts once, at the furthest stage it has reached."}{money[0].full !== null && <>{money.length > 1 && " "}All points at {figure(money[0].full, "money", currency)}{money.length > 1 && ` ${PERF_METRICS[money[0].metric].label.toLowerCase()}`}.</>}{raised(sum("weight"), sum("used"))}</>,
        sum("used") > 0 && <ul className="mt-2 space-y-1.5 border-s-2 ps-3">{money.map((x) => <li key={x.metric} className="flex items-baseline justify-between gap-3 text-xs"><span className="min-w-0"><b>{PERF_METRICS[x.metric].label}</b> <span className="muted">{x.value === null ? "not shown to you" : figure(x.value, "money", currency)}{x.factor < 1 && `, counts ${Math.round(x.factor * 100)}%`}</span></span><b className="tabular-nums">{x.points.toFixed(1)}</b></li>)}</ul>)}
      {rest.map((x) => line(x.metric, PERF_METRICS[x.metric].label, x.points, x.used, <>{x.used === 0 ? "No data yet, so its weight goes to the other figures." : x.value === null ? "The amount behind it is not shown to you." : <>{figure(x.value, PERF_METRICS[x.metric].unit, currency)}{x.full !== null && <> · all points at {figure(x.full, PERF_METRICS[x.metric].unit, currency)}</>}</>}{raised(x.weight, x.used)}</>))}
    </ul>
    <div className="flex items-baseline justify-between border-t pt-3"><b>Total</b><b className="text-2xl tabular-nums">{score?.toFixed(1) ?? "–"}</b></div></div></Modal>;
}
