"use client";
import { ReactNode, useEffect, useId, useRef, useState } from "react";
import { motion } from "motion/react";
import { Table2, ChartNoAxesColumn } from "lucide-react";
import { cx } from "@/lib/format";

/** Width of the box, so text in a chart keeps its size on every screen. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null); const [w, setW] = useState(0);
  useEffect(() => { const el = ref.current; if (!el) return; const o = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width))); o.observe(el); return () => o.disconnect(); }, []);
  return [ref, w] as const;
}
const nice = (m: number) => { if (m <= 4) return 4; const p = 10 ** Math.floor(Math.log10(m)); for (const f of [1, 2, 4, 5, 8, 10]) if (f * p >= m && (f * p) % 4 === 0) return f * p; return Math.ceil(m / 4) * 4; };
const Tip = ({ x, y, w, children }: { x: number; y: number; w: number; children: ReactNode }) => <div role="status" className="pointer-events-none absolute z-20 w-max max-w-56 rounded-lg border bg-(--surface-solid) px-2.5 py-1.5 text-xs shadow-lg" style={{ left: Math.max(70, Math.min(x, w - 70)), top: y, transform: `translate(-50%, ${y < 60 ? "14px" : "calc(-100% - 8px)"})` }}>{children}</div>;

/** A chart with its title, and the same figures as a table for people who prefer or need one. */
export function ChartCard({ title, note, action, children, table, className }: { title: string; note?: string; action?: ReactNode; children: ReactNode; table?: { head: string[]; rows: (string | number | null)[][] }; className?: string }) {
  const [t, setT] = useState(false);
  return (
    <section className={cx("desk-panel flex min-w-0 flex-col p-5", className)}>
      <div className="mb-4 flex flex-wrap items-start gap-2"><div className="min-w-0 grow basis-36"><h3 className="font-bold leading-tight">{title}</h3>{note && <p className="mt-0.5 text-xs muted">{note}</p>}</div>{action && <div className="order-last w-full sm:order-none sm:w-auto">{action}</div>}
        {table && <button type="button" aria-pressed={t} aria-label={t ? `Show ${title} as a chart` : `Show ${title} as a table`} title={t ? "Show as a chart" : "Show as a table"} className="grid size-7 place-items-center rounded-lg muted hover:bg-(--surface-2) hover:text-(--text)" onClick={() => setT(!t)}>{t ? <ChartNoAxesColumn className="size-4" /> : <Table2 className="size-4" />}</button>}</div>
      <div className="min-w-0 flex-1">{t && table ? <div className="scroll-thin max-h-72 overflow-auto"><table className="tbl text-xs"><thead><tr>{table.head.map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{table.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j} className={j ? "tabular-nums" : ""}>{c ?? "–"}</td>)}</tr>)}</tbody></table></div> : children}</div>
    </section>
  );
}
export const NoData = ({ text = "Nothing to show for this choice yet" }) => <div className="grid h-full min-h-32 place-items-center rounded-xl bg-(--surface-2) p-4 text-center text-sm muted">{text}</div>;

export type Slice = { key: string; label: string; value: number; color: string };
/** Shares of a whole. Slices and names both open the list behind them. */
export function Pie({ data, onPick, center, picked, large }: { data: Slice[]; onPick?: (key: string) => void; center?: string; picked?: string[]; large?: boolean }) {
  const total = data.reduce((a, d) => a + d.value, 0); const [on, setOn] = useState<string | null>(null); const R = 66, W = 24, c = 2 * Math.PI * R; let at = 0;
  if (!total) return <NoData />;
  const cur = data.find((d) => d.key === on); const dim = (k: string) => (on && on !== k) || (!on && picked?.length && !picked.includes(k));
  return (
    <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-4">
      <div className={cx("relative shrink-0", large ? "size-44 2xl:size-52" : "size-40")}><svg viewBox="0 0 160 160" className="size-full -rotate-90" role="group" aria-label={data.map((d) => `${d.label} ${d.value}`).join(", ")}>
        {data.filter((d) => d.value).map((d, i, all) => { const len = (d.value / total) * c, gap = all.length > 1 ? Math.min(2, len / 3) : 0, off = at; at += len; return <motion.circle key={d.key} cx={80} cy={80} r={R} fill="none" stroke={d.color} strokeWidth={on === d.key ? W + 5 : W} strokeDasharray={`${len - gap} ${c - len + gap}`} initial={{ strokeDashoffset: c / 4, opacity: 0 }} animate={{ strokeDashoffset: -off, opacity: dim(d.key) ? 0.3 : 1 }} transition={{ duration: 0.7, delay: i * 0.04, ease: "easeOut", opacity: { duration: 0.2 } }} className={onPick ? "cursor-pointer" : ""} onMouseEnter={() => setOn(d.key)} onMouseLeave={() => setOn(null)} onClick={() => onPick?.(d.key)} />; })}
      </svg><div className="pointer-events-none absolute inset-0 grid place-items-center text-center"><div className="max-w-20"><div className="text-2xl font-extrabold tabular-nums leading-none">{cur ? cur.value : total}</div><div className="mt-1 text-[0.68rem] leading-tight muted">{cur ? `${cur.label}, ${Math.round((cur.value / total) * 100)}%` : center ?? "in total"}</div></div></div></div>
      <ul className="min-w-44 flex-1 space-y-0.5 text-sm">{data.map((d) => <li key={d.key}><button type="button" disabled={!onPick || !d.value} onClick={() => onPick?.(d.key)} onMouseEnter={() => setOn(d.key)} onMouseLeave={() => setOn(null)} onFocus={() => setOn(d.key)} onBlur={() => setOn(null)} className={cx("flex w-full items-center gap-2 rounded-lg px-2 py-1 text-start enabled:hover:bg-(--surface-2)", !d.value && "opacity-50", picked?.includes(d.key) && "bg-(--surface-2) font-bold")}><span className="size-2.5 shrink-0 rounded-[3px]" style={{ background: d.color }} /><span className="min-w-0 flex-1 truncate" title={d.label}>{d.label}</span><b className="tabular-nums">{d.value}</b></button></li>)}</ul>
    </div>
  );
}

export type Column = { key: string; label: string; value: number; title?: string; parts?: { name: string; value: number; color: string }[] };
/** Amounts over time or side by side. Each column opens its records. */
export function Columns({ data, color = "var(--v1)", height = 200, onPick, unit = "", fmt = String }: { data: Column[]; color?: string; height?: number; onPick?: (c: Column) => void; unit?: string; /** How amounts are written, for example as money */ fmt?: (v: number) => string }) {
  const [ref, w] = useWidth(); const [on, setOn] = useState<number | null>(null); const max = nice(Math.max(...data.map((d) => d.value), 0)); const L = Math.max(30, ...[max, max / 2].map((v) => fmt(v).length * 6.6 + 10)), B = 22, T = 8, h = height - B - T; const step = w ? (w - L) / Math.max(1, data.length) : 0; const bar = Math.min(28, Math.max(5, step * 0.62)); const every = Math.max(1, Math.ceil(46 / Math.max(step, 1)));
  if (!data.some((d) => d.value)) return <NoData />;
  const y = (v: number) => T + h - (v / max) * h; const cur = on === null ? null : data[on];
  return (
    <div ref={ref} className="relative" style={{ height }} onMouseLeave={() => setOn(null)}>{w > 0 && <svg width={w} height={height} role="group" aria-label={data.map((d) => `${d.title ?? d.label}: ${d.value}${unit}`).join(", ")}>
      {[0, 0.5, 1].map((f) => <g key={f}><line x1={L} x2={w} y1={y(max * f)} y2={y(max * f)} stroke="var(--border)" /><text x={L - 6} y={y(max * f) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{fmt(max * f)}</text></g>)}
      {data.map((d, i) => { const x = L + step * i + (step - bar) / 2; let base = T + h; const parts = d.parts?.filter((p) => p.value) ?? (d.value ? [{ name: "", value: d.value, color }] : []); return (
        <g key={d.key} opacity={on === null || on === i ? 1 : 0.45} className={onPick && d.value ? "cursor-pointer outline-none" : "outline-none"} tabIndex={onPick && d.value ? 0 : undefined} role={onPick && d.value ? "button" : undefined} aria-label={onPick && d.value ? `${d.title ?? d.label}: ${d.value}. Show the records` : undefined} onFocus={() => setOn(i)} onBlur={() => setOn(null)} onMouseEnter={() => setOn(i)} onClick={() => d.value && onPick?.(d)} onKeyDown={(e) => { if (e.key === "Enter" && d.value) onPick?.(d); }}>
          <rect x={L + step * i} y={0} width={step} height={height} fill="transparent" />
          {parts.map((p, n) => { const ph = (p.value / max) * h; const last = n === parts.length - 1; const top = base - ph; base = top; const hh = Math.max(1.5, ph - (last ? 0 : 0) - (n ? 2 : 0)); const r = last ? Math.min(4, bar / 2, hh) : 0; return <motion.path key={n} d={`M${x},${top + hh} V${top + r} Q${x},${top} ${x + r},${top} H${x + bar - r} Q${x + bar},${top} ${x + bar},${top + r} V${top + hh} Z`} fill={p.color} initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} style={{ transformOrigin: `${x}px ${T + h}px`, transformBox: "view-box" }} transition={{ duration: 0.5, delay: Math.min(0.4, i * 0.025), ease: [0.2, 0.8, 0.2, 1] }} />; })}
          {i % every === 0 && <text x={L + step * (i + 0.5)} y={height - 6} textAnchor="middle" fontSize="11" fill="var(--muted)">{d.label}</text>}
        </g>); })}
    </svg>}{cur && w > 0 && <Tip x={L + step * (on! + 0.5)} y={y(cur.value)} w={w}><div className="font-bold">{cur.title ?? cur.label}</div>{cur.parts ? cur.parts.map((p) => <div key={p.name} className="flex items-center gap-1.5"><span className="size-2 rounded-[2px]" style={{ background: p.color }} />{p.name} <b className="ms-auto ps-2">{p.value}</b></div>) : <div>{fmt(cur.value)}{unit}</div>}{onPick && cur.value > 0 && <div className="muted">Click to see them</div>}</Tip>}</div>
  );
}

/** Change over time. One scale only. */
export function Lines({ labels, series, height = 200, unit = "", max: top, onPick, fmt }: { labels: string[]; series: { name: string; color: string; values: (number | null)[] }[]; height?: number; unit?: string; max?: number; onPick?: (i: number) => void; /** How amounts are written, for example as money */ fmt?: (v: number) => string }) {
  const [ref, w] = useWidth(); const id = useId(); const [on, setOn] = useState<number | null>(null); const all = series.flatMap((s) => s.values).filter((v): v is number => v !== null); const max = top ?? nice(Math.max(...all, 0)); const L = fmt ? Math.max(34, fmt(max).length * 6.6 + 10) : unit ? 42 : 34, R = 12, B = 22, T = 10, h = height - B - T;
  if (!all.length || (!top && !all.some(Boolean))) return <NoData />;
  const x = (i: number) => L + ((w - L - R) * i) / Math.max(1, labels.length - 1), y = (v: number) => T + h - (v / max) * h; const every = Math.max(1, Math.ceil(60 / Math.max(1, (w - L - R) / labels.length)));
  // Months without data interrupt the line instead of pretending a value.
  const path = (v: (number | null)[]) => v.map((p, i) => (p === null ? "" : `${i && v[i - 1] !== null ? "L" : "M"}${x(i)},${y(p)}`)).join(" ");
  return (
    <div><div ref={ref} className="relative" style={{ height }} onMouseLeave={() => setOn(null)}>{w > 0 && <svg width={w} height={height} role="group" aria-label={series.map((s) => `${s.name}: ${s.values.map((v, i) => `${labels[i]} ${v ?? "none"}`).join(", ")}`).join(". ")} className={onPick ? "cursor-pointer" : ""} onMouseMove={(e) => { const b = e.currentTarget.getBoundingClientRect(); setOn(Math.max(0, Math.min(labels.length - 1, Math.round(((e.clientX - b.left - L) / Math.max(1, w - L - R)) * (labels.length - 1))))); }} onClick={() => on !== null && onPick?.(on)}>
      <defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={series[0].color} stopOpacity="0.16" /><stop offset="1" stopColor={series[0].color} stopOpacity="0" /></linearGradient></defs>
      {[0, 0.5, 1].map((f) => <g key={f}><line x1={L} x2={w - R} y1={y(max * f)} y2={y(max * f)} stroke="var(--border)" /><text x={L - 6} y={y(max * f) + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{fmt ? fmt(max * f) : `${max * f}${unit}`}</text></g>)}
      {labels.map((l, i) => i % every === 0 && <text key={i} x={x(i)} y={height - 5} textAnchor={i === 0 ? "start" : i === labels.length - 1 ? "end" : "middle"} fontSize="11" fill="var(--muted)">{l}</text>)}
      {on !== null && <line x1={x(on)} x2={x(on)} y1={T} y2={T + h} stroke="var(--muted)" strokeOpacity="0.5" />}
      {series.length === 1 && series[0].values.every((v) => v !== null) && <motion.path d={`${path(series[0].values)} L${x(labels.length - 1)},${T + h} L${x(0)},${T + h} Z`} fill={`url(#${id})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.4 }} />}
      {series.map((s) => <g key={s.name}><motion.path d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: "easeInOut" }} />{s.values.map((v, i) => v !== null && (on === i || (s.values[i - 1] ?? null) === null && (s.values[i + 1] ?? null) === null) && <circle key={i} cx={x(i)} cy={y(v)} r={4} fill={s.color} stroke="var(--surface-solid)" strokeWidth={2} />)}</g>)}
    </svg>}{on !== null && w > 0 && <Tip x={x(on)} y={T + 6} w={w}><div className="font-bold">{labels[on]}</div>{series.map((s) => <div key={s.name} className="flex items-center gap-1.5"><span className="h-0.5 w-3" style={{ background: s.color }} />{s.name}<b className="ms-auto ps-2">{s.values[on] === null ? "–" : fmt ? fmt(s.values[on]!) : `${s.values[on]}${unit}`}</b></div>)}</Tip>}</div>
      {series.length > 1 && <Legend items={series} />}</div>
  );
}
export const Legend = ({ items }: { items: { name: string; color: string }[] }) => <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs muted">{items.map((s) => <span key={s.name} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-[3px]" style={{ background: s.color }} />{s.name}</span>)}</div>;

/** Ranked amounts with their names written out. */
export function Bars({ rows, color = "var(--v1)", onPick, max: top }: { rows: { key: string; label: string; value: number | null; text?: string; note?: string }[]; color?: string; onPick?: (key: string) => void; max?: number }) {
  if (!rows.length) return <NoData />;
  const max = top ?? Math.max(1, ...rows.map((r) => r.value ?? 0));
  return (
    <ul className="space-y-2.5">{rows.map((r, i) => <li key={r.key}><button type="button" disabled={!onPick} onClick={() => onPick?.(r.key)} title={`${r.label}: ${r.text ?? r.value ?? "no data"}${r.note ? `, ${r.note}` : ""}`} className="group block w-full text-start"><div className="flex items-baseline gap-2 text-sm"><span className="min-w-0 flex-1 truncate group-enabled:group-hover:underline" data-no-translate>{r.label}</span>{r.note && <span className="shrink-0 text-xs muted">{r.note}</span>}<b className="shrink-0 tabular-nums">{r.text ?? r.value ?? "–"}</b></div><div className="mt-1 h-2 overflow-hidden rounded-[4px] bg-(--surface-2)"><motion.div className="h-full rounded-e-[4px]" style={{ background: color }} initial={{ width: 0 }} animate={{ width: `${((r.value ?? 0) / max) * 100}%` }} transition={{ duration: 0.6, delay: Math.min(0.4, i * 0.04), ease: [0.2, 0.8, 0.2, 1] }} /></div></button></li>)}</ul>
  );
}

/** One share of 100 as a half circle. */
export function Gauge({ value, label, color = "var(--d1)", note, onClick }: { value: number | null; label: string; color?: string; note?: string; onClick?: () => void }) {
  const len = Math.PI * 50;
  const body = <><svg viewBox="0 0 120 68" className="mx-auto w-36" aria-hidden><path d="M10,60 A50,50 0 0 1 110,60" fill="none" stroke="var(--surface-2)" strokeWidth="11" strokeLinecap="round" />{value !== null && value > 0 && <motion.path d="M10,60 A50,50 0 0 1 110,60" fill="none" stroke={color} strokeWidth="11" strokeLinecap="round" strokeDasharray={len} initial={{ strokeDashoffset: len }} animate={{ strokeDashoffset: len * (1 - value / 100) }} transition={{ duration: 0.9, ease: "easeOut" }} />}<text x="60" y="58" textAnchor="middle" fontSize="20" fontWeight="800" fill="var(--text)">{value === null ? "–" : `${value}%`}</text></svg><div className="mt-1 text-sm font-bold">{label}</div><div className="text-xs muted">{note ?? (value === null ? "No data yet" : "")}</div></>;
  return onClick ? <button type="button" onClick={onClick} className="w-full rounded-xl p-2 text-center hover:bg-(--surface-2)">{body}</button> : <div className="p-2 text-center">{body}</div>;
}
