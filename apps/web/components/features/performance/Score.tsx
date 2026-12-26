"use client";
import { PERF_METRICS, type ScorePart } from "@sampbidx/core";
import { Modal } from "@/components/ui";
import { figure, Progress } from "./kit";

/** How a score comes about, line by line. */
export function ScoreModal({ title, parts, score, currency, onClose }: { title: string; parts: ScorePart[]; score: number | null; currency: string; onClose: () => void }) {
  return <Modal open onClose={onClose} title={title}><div className="space-y-4"><p className="text-sm">Every figure gives points up to its weight. The best result among all people, or the own target if the formula says so, earns all points. An amount counts once, at the furthest stage it has reached.</p>
    <ul className="space-y-4">{parts.map((x) => <li key={x.metric}><div className="flex items-baseline justify-between gap-3 text-sm"><b>{PERF_METRICS[x.metric].label}</b><span className="whitespace-nowrap tabular-nums"><b>{x.points.toFixed(1)}</b><span className="muted"> of {x.used.toFixed(x.used % 1 ? 1 : 0)}</span></span></div><div className="mt-1.5"><Progress thin percent={x.used ? (x.points / x.used) * 100 : 0} tone="var(--accent)" label={PERF_METRICS[x.metric].label} /></div><p className="mt-1 text-xs muted">{x.used === 0 ? "No data yet, so its weight goes to the other figures." : x.value === null ? "The amount behind it is not shown to you." : <>{figure(x.value, PERF_METRICS[x.metric].unit, currency)}{x.full !== null && <> · all points at {figure(x.full, PERF_METRICS[x.metric].unit, currency)}</>}</>}{x.used !== x.weight && x.used !== 0 && ` · weight ${x.weight} raised to ${x.used.toFixed(1)}`}</p></li>)}</ul>
    <div className="flex items-baseline justify-between border-t pt-3"><b>Total</b><b className="text-2xl tabular-nums">{score?.toFixed(1) ?? "–"}</b></div></div></Modal>;
}
