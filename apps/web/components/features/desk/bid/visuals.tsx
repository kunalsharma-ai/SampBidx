"use client";
import { ReactNode, useEffect, useId, useRef, useState } from "react";
import { motion } from "motion/react";
import { ArrowDownRight, ArrowUpRight, Minus } from "lucide-react";
import { AnimatedNumber } from "@/components/ui";
import { cx } from "@/lib/format";
import { NoData } from "../charts";

export const shortMoney = (v: number, currency: string) => { try { return new Intl.NumberFormat(undefined, { style: "currency", currency, notation: "compact", maximumFractionDigits: v >= 1e6 ? 2 : 1 }).format(v); } catch { return `${currency} ${Math.round(v)}`; } };
const HUES = ["#4f46e5", "#0e7490", "#a21caf", "#b45309", "#047857", "#be123c", "#1d4ed8", "#7c3aed"];
const hue = (s: string) => HUES[[...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % HUES.length];
/** Initials on a colour that stays the same for the same name. */
export const Initials = ({ name, square, className }: { name: string; square?: boolean; className?: string }) => <span aria-hidden data-no-translate className={cx("grid size-7 shrink-0 place-items-center text-[0.65rem] font-extrabold text-white", square ? "rounded-lg" : "rounded-full", className)} style={{ background: `linear-gradient(140deg, ${hue(name)}, color-mix(in oklab, ${hue(name)} 65%, #1e1b4b))` }}>{name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase()}</span>;

/** The course of the last weeks, without a scale: it shows the direction, the number beside it the amount. */
export function Spark({ values, color, className }: { values: number[]; color: string; className?: string }) {
  const id = useId(); const max = Math.max(1, ...values); const pt = values.map((v, i) => [(i / Math.max(1, values.length - 1)) * 100, 27 - (v / max) * 23] as const);
  const line = pt.map(([x, y], i) => { if (!i) return `M${x},${y}`; const [px, py] = pt[i - 1]; const m = (px + x) / 2; return `C${m},${py} ${m},${y} ${x},${y}`; }).join(" ");
  return <svg aria-hidden viewBox="0 0 100 30" preserveAspectRatio="none" className={className}><defs><linearGradient id={id} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={color} stopOpacity="0.35" /><stop offset="1" stopColor={color} stopOpacity="0" /></linearGradient></defs><motion.path d={`${line} L100,30 L0,30 Z`} fill={`url(#${id})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.3 }} /><motion.path d={line} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" vectorEffect="non-scaling-stroke" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.1, ease: "easeInOut" }} /></svg>;
}

export type Change = { now: number; before: number };
/** Up or down against the days before. For losses and cancellations, more is not better. */
export function ChangePill({ c, badUp, light, hint }: { c: Change; badUp?: boolean; light?: boolean; hint: string }) {
  if (!c.now && !c.before) return null;
  const pct = c.before ? Math.round(((c.now - c.before) / c.before) * 100) : null; const d = c.now - c.before; const good = d === 0 ? null : d > 0 !== !!badUp; const Icon = d > 0 ? ArrowUpRight : d < 0 ? ArrowDownRight : Minus;
  return <span title={`${hint}: ${c.before} → ${c.now}`} className={cx("inline-flex shrink-0 items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[0.7rem] font-extrabold tabular-nums", light ? "bg-white/20 text-white" : good === null ? "bg-(--surface-2) muted" : good ? "bg-[color-mix(in_oklab,var(--tat-ok)_14%,transparent)] text-(--tat-ok)" : "bg-[color-mix(in_oklab,var(--tat-bad)_12%,transparent)] text-(--tat-bad)")}><Icon aria-hidden className="size-3" />{pct === null ? `+${d}` : `${d > 0 ? "+" : ""}${pct}%`}</span>;
}

export function KpiCard({ label, value, icon, tone, change, badUp, spark, share, hint, active, featured, onClick }: { label: string; value: number; icon: ReactNode; tone: string; change?: Change; badUp?: boolean; spark?: number[]; /** Part of a whole, 0 to 100 */ share?: { pct: number; text: string }; hint: string; active?: boolean; featured?: boolean; onClick: () => void }) {
  const pct = share?.pct ?? 0;
  return (
    <button type="button" aria-pressed={!!active} onClick={onClick} style={{ ["--tone" as string]: tone }} className={cx("bid-tile group relative isolate flex min-h-38 min-w-0 flex-col overflow-hidden rounded-[22px] border p-4 text-start", featured ? "bid-hero-card col-span-2 border-transparent! p-5 md:col-span-1 xl:col-span-2" : "bg-(--surface-solid)", active && "ring-2 ring-offset-2 ring-(--tone) ring-offset-(--bg)")}>
      {!featured && <span aria-hidden className="absolute -end-10 -top-10 -z-10 size-28 rounded-full opacity-[0.09] transition-transform duration-700 group-hover:scale-[1.9]" style={{ background: tone }} />}
      <span className="flex items-start justify-between gap-2"><span className={cx("grid size-10 shrink-0 place-items-center rounded-2xl transition-transform duration-300 group-hover:-rotate-6 group-hover:scale-110", featured ? "bg-white/20" : "bid-icon")}>{icon}</span>{change ? <ChangePill c={change} badUp={badUp} light={featured} hint={hint} /> : share ? <span className="inline-flex items-center gap-1.5 rounded-full bg-(--surface-2) px-2 py-0.5 text-[0.68rem] font-bold muted"><span aria-hidden className="size-1.5 rounded-full pulse-dot" style={{ background: tone }} />Now</span> : null}</span>
      <span className="mt-3 flex items-baseline gap-2"><span className={cx("font-extrabold leading-none tracking-tight tabular-nums", featured ? "text-5xl" : "text-[2rem]")}><AnimatedNumber value={value} /></span></span>
      <span className={cx("mt-1.5 text-[0.82rem] font-semibold leading-tight", featured ? "text-white/90" : "muted")}>{label}</span>
      {spark ? <Spark values={spark} color={featured ? "#ffffff" : tone} className={cx("pointer-events-none", featured ? "absolute bottom-6 end-5 top-16 -z-10 hidden w-1/2 opacity-90 min-[420px]:block md:hidden xl:block" : "mt-auto h-8 w-full pt-1")} /> : share ? <span className="mt-auto block pt-3"><span className="block h-1.5 overflow-hidden rounded-full bg-(--surface-2)"><motion.span className="block h-full rounded-full" style={{ background: tone }} initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.9, ease: [0.2, 0.8, 0.2, 1] }} /></span><span className="mt-1 block text-[0.68rem] muted"><b className="tabular-nums">{pct}%</b> <span>{share.text}</span></span></span> : null}
    </button>
  );
}

function useWidth() { const ref = useRef<HTMLDivElement>(null); const [w, setW] = useState(0); useEffect(() => { const el = ref.current; if (!el) return; const o = new ResizeObserver(([e]) => setW(Math.floor(e.contentRect.width))); o.observe(el); return () => o.disconnect(); }, []); return [ref, w] as const; }
/** Won upwards, lost downwards from one line, on one scale. Each half opens its own bids. */
export function Versus({ data, height = 240, onPick }: { data: { key: string; label: string; title: string; won: number; lost: number }[]; height?: number; onPick: (key: string, side: "won" | "lost") => void }) {
  const [ref, w] = useWidth(); const [on, setOn] = useState<number | null>(null); if (!data.some((d) => d.won || d.lost)) return <NoData />;
  const up = Math.max(1, ...data.map((d) => d.won)), down = Math.max(1, ...data.map((d) => d.lost)); const L = 26, B = 22, T = 12; const h = height - B - T; const unit = h / (up + down); const zero = T + up * unit; const step = w ? (w - L) / data.length : 0; const bar = Math.min(26, Math.max(6, step * 0.56)); const every = Math.max(1, Math.ceil(40 / Math.max(step, 1))); const cur = on === null ? null : data[on];
  return (
    <div ref={ref} className="relative" style={{ height }} onMouseLeave={() => setOn(null)}>{w > 0 && <svg width={w} height={height} role="group" aria-label={data.map((d) => `${d.title}: ${d.won} won, ${d.lost} lost`).join(". ")}>
      {[up, 0, -down].map((v) => <g key={v}><line x1={L} x2={w} y1={zero - v * unit} y2={zero - v * unit} stroke={v ? "var(--border)" : "var(--muted)"} strokeOpacity={v ? 1 : 0.6} /><text x={L - 7} y={zero - v * unit + 4} textAnchor="end" fontSize="11" fill="var(--muted)">{Math.abs(v)}</text></g>)}
      {data.map((d, i) => { const x = L + step * i + (step - bar) / 2; const r = Math.min(5, bar / 2); return <g key={d.key} opacity={on === null || on === i ? 1 : 0.4} onMouseEnter={() => setOn(i)}><rect x={L + step * i} y={0} width={step} height={height} fill="transparent" />
        {(["won", "lost"] as const).map((s) => { const n = d[s]; if (!n) return null; const len = Math.max(3, n * unit - 1); const y0 = s === "won" ? zero - 1 : zero + 1; const dir = s === "won" ? -1 : 1; const rr = Math.min(r, len); const y1 = y0 + dir * len; return <motion.path key={s} role="button" tabIndex={0} aria-label={`${d.title}: ${n} ${s}. Show the bids`} className="cursor-pointer outline-offset-2" onFocus={() => setOn(i)} onBlur={() => setOn(null)} onClick={() => onPick(d.key, s)} onKeyDown={(e: React.KeyboardEvent) => { if (e.key === "Enter") onPick(d.key, s); }} d={`M${x},${y0} V${y1 - dir * rr} Q${x},${y1} ${x + rr},${y1} H${x + bar - rr} Q${x + bar},${y1} ${x + bar},${y1 - dir * rr} V${y0} Z`} fill={s === "won" ? "var(--win)" : "var(--loss)"} initial={{ scaleY: 0 }} animate={{ scaleY: 1 }} style={{ transformOrigin: `${x}px ${zero}px`, transformBox: "view-box" }} transition={{ duration: 0.6, delay: i * 0.03, ease: [0.2, 0.8, 0.2, 1] }} />; })}
        {(data.length - 1 - i) % every === 0 && <text x={L + step * (i + 0.5)} y={height - 5} textAnchor="middle" fontSize="11" fill="var(--muted)">{d.label}</text>}</g>; })}
    </svg>}{cur && w > 0 && <div role="status" className="pointer-events-none absolute z-20 w-max rounded-lg border bg-(--surface-solid) px-2.5 py-1.5 text-xs shadow-lg" style={{ left: Math.max(60, Math.min(L + step * (on! + 0.5), w - 60)), top: 0, transform: "translate(-50%, -45%)" }}><div className="font-bold">{cur.title}</div><div className="flex items-center gap-1.5"><span className="size-2 rounded-[2px] bg-(--win)" /><span>Won</span><b className="ms-auto ps-3">{cur.won}</b></div><div className="flex items-center gap-1.5"><span className="size-2 rounded-[2px] bg-(--loss)" /><span>Lost</span><b className="ms-auto ps-3">{cur.lost}</b></div></div>}</div>
  );
}

const STEP = ["var(--flow3)", "var(--flow4)", "var(--flow5)", "var(--win)"];
/** How many bids reach each step. The share is of all bids received. */
export function Conversion({ steps, onPick }: { steps: { key: string; label: string; count: number }[]; onPick: (key: string) => void }) {
  const all = steps[0]?.count ?? 0; if (!all) return <NoData />;
  return <ol className="flex h-full flex-col justify-center gap-2.5">{steps.map((s, i) => { const p = Math.round((s.count / all) * 100); return <li key={s.key}><button type="button" disabled={!s.count} onClick={() => onPick(s.key)} className="group block w-full rounded-xl p-1.5 text-start transition enabled:hover:bg-(--surface-2)"><span className="flex items-baseline gap-2 text-sm"><span className="flex-1 font-semibold">{s.label}</span><b className="tabular-nums">{s.count}</b><span className="w-11 text-end text-xs tabular-nums muted">{p}%</span></span><span className="mt-1.5 flex justify-center rounded-lg bg-(--surface-2) group-hover:bg-(--surface)"><motion.span className="block h-6 rounded-lg" style={{ background: `linear-gradient(90deg, color-mix(in oklab, ${STEP[i]} 78%, var(--surface-solid)), ${STEP[i]})` }} initial={{ width: 0 }} animate={{ width: s.count ? `max(6px, ${p}%)` : 0 }} transition={{ duration: 0.8, delay: i * 0.12, ease: [0.2, 0.8, 0.2, 1] }} /></span></button></li>; })}</ol>;
}

export type Perf = { key: string; label: string; received: number; open: number; submitted: number; won: number; lost: number; winRate: number | null; value?: number };
/** Bids of each name with their results, the most first. */
export function Ranking({ rows, onPick, face, currency, fixed }: { rows: Perf[]; onPick: (key: string) => void; face?: "person" | "company"; currency?: string; /** The names are ours, not somebody's, and may be translated */ fixed?: boolean }) {
  if (!rows.length) return <NoData />;
  const max = Math.max(...rows.map((r) => r.received));
  return <ul className="space-y-1">{rows.map((p, i) => { const rest = Math.max(0, p.received - p.won - p.lost); return <li key={p.key}><button type="button" title={p.label} onClick={() => onPick(p.key)} className="group flex w-full items-center gap-3 rounded-xl p-2 text-start transition hover:bg-(--surface-2)">{face && <Initials name={p.label} square={face === "company"} className="size-9 text-xs" />}<span className="min-w-0 flex-1"><span className="flex items-baseline gap-2 text-sm"><span className="min-w-0 flex-1 truncate font-semibold" {...(fixed || p.key === "-" ? {} : { "data-no-translate": true })}>{p.label}</span><span className="shrink-0 text-xs muted">{p.winRate === null ? <span>No results yet</span> : <><b className="tabular-nums">{p.winRate}%</b> <span>won</span></>}</span>{currency && !!p.value && <span className="hidden shrink-0 text-xs tabular-nums muted sm:inline">{shortMoney(p.value, currency)}</span>}<b className="w-7 shrink-0 text-end tabular-nums">{p.received}</b></span>
    <motion.span className="mt-1.5 flex h-2 gap-0.5" initial={{ width: 0 }} animate={{ width: `${Math.max(5, (p.received / max) * 100)}%` }} transition={{ duration: 0.7, delay: i * 0.05, ease: [0.2, 0.8, 0.2, 1] }}>{([["var(--win)", p.won], ["var(--loss)", p.lost], ["var(--v0)", rest]] as const).filter(([, n]) => n).map(([c, n]) => <span key={c} className="rounded-[3px]" style={{ background: c, flex: n }} />)}</motion.span></span></button></li>; })}</ul>;
}
