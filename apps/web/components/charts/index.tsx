"use client";
import { useId, useMemo, useState } from "react";
import { motion } from "motion/react";
import { cx } from "@/lib/format";

/* All charts are lightweight SVG/CSS with motion; no heavy chart library is loaded. */

export function AreaTrend({ series, labels, height = 200, colors = ["var(--accent)", "var(--accent-3)", "var(--accent-2)"], names }: { series: number[][]; labels: string[]; height?: number; colors?: string[]; names?: string[] }) {
  const id = useId();
  const w = 600;
  const pad = 24;
  const max = Math.max(1, ...series.flat());
  const pts = (s: number[]) => s.map((v, i) => [pad + (i * (w - pad * 2)) / Math.max(1, s.length - 1), height - pad - (v / max) * (height - pad * 2)] as const);
  const path = (p: readonly (readonly [number, number])[]) => p.reduce((acc, [x, y], i, a) => {
    if (i === 0) return `M${x},${y}`;
    const [px, py] = a[i - 1];
    const cx = (px + x) / 2;
    return `${acc} C${cx},${py} ${cx},${y} ${x},${y}`;
  }, "");
  const [hover, setHover] = useState<number | null>(null);
  return (
    <div className="relative">
      <svg viewBox={`0 0 ${w} ${height}`} className="w-full" role="img" aria-label="Trend chart" onMouseLeave={() => setHover(null)}>
        <defs>
          {colors.map((c, i) => (
            <linearGradient key={i} id={`${id}-g${i}`} x1="0" x2="0" y1="0" y2="1">
              <stop offset="0%" stopColor={c} stopOpacity="0.35" />
              <stop offset="100%" stopColor={c} stopOpacity="0" />
            </linearGradient>
          ))}
        </defs>
        {[0.25, 0.5, 0.75, 1].map((f) => <line key={f} x1={pad} x2={w - pad} y1={height - pad - f * (height - pad * 2)} y2={height - pad - f * (height - pad * 2)} stroke="var(--border)" strokeDasharray="3 5" />)}
        {series.map((s, i) => {
          const p = pts(s);
          if (!p.length) return null; // Nothing counted yet: only the grid.
          const d = path(p);
          return (
            <g key={i}>
              <motion.path d={`${d} L${p[p.length - 1][0]},${height - pad} L${p[0][0]},${height - pad} Z`} fill={`url(#${id}-g${i})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.3 + i * 0.1 }} />
              <motion.path d={d} fill="none" stroke={colors[i % colors.length]} strokeWidth={2.6} strokeLinecap="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1.2, ease: "easeInOut", delay: i * 0.15 }} />
              {p.map(([x, y], j) => <motion.circle key={j} cx={x} cy={y} r={hover === j ? 5 : 3} fill="var(--surface-solid)" stroke={colors[i % colors.length]} strokeWidth={2} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.8 + j * 0.05 }} />)}
            </g>
          );
        })}
        {labels.map((l, i) => {
          const x = pad + (i * (w - pad * 2)) / Math.max(1, labels.length - 1);
          return (
            <g key={l}>
              <rect x={x - 20} y={0} width={40} height={height} fill="transparent" onMouseEnter={() => setHover(i)} />
              {(labels.length <= 12 || i % Math.ceil(labels.length / 10) === 0 || i === labels.length - 1) && <text x={x} y={height - 4} textAnchor="middle" fontSize="11" fill="var(--muted)">{l}</text>}
            </g>
          );
        })}
        {hover !== null && <line x1={pts(series[0])[hover][0]} x2={pts(series[0])[hover][0]} y1={pad / 2} y2={height - pad} stroke="var(--muted)" strokeOpacity={0.3} />}
      </svg>
      {hover !== null && (
        <div className="card pointer-events-none absolute top-2 bg-(--surface-solid)! px-3 py-2 text-xs" style={{ left: `${(pts(series[0])[hover][0] / w) * 100}%`, transform: "translateX(-50%)" }}>
          <div className="mb-1 font-bold">{labels[hover]}</div>
          {series.map((s, i) => <div key={i} className="flex items-center gap-2"><span className="size-2 rounded-full" style={{ background: colors[i % colors.length] }} />{names?.[i] ?? `Series ${i + 1}`}: <b>{s[hover]}</b></div>)}
        </div>
      )}
    </div>
  );
}

/** Isometric 3D bars built with CSS 3D transforms (no WebGL, so it stays fast). */
function IsoBar({ x, size, h, color, delay }: { x: number; size: number; h: number; color: string; delay: number }) {
  const t = { type: "spring" as const, stiffness: 70, damping: 14, delay };
  return (
    <div className="iso-bar" style={{ left: x, top: 0, width: size, height: size }}>
      {/* front face */}
      <motion.div className="absolute left-0" style={{ width: size, bottom: 0, transformOrigin: "bottom", transform: "rotateX(-90deg)", background: `linear-gradient(0deg, color-mix(in oklab, ${color} 55%, black), ${color})` }} initial={{ height: 0 }} animate={{ height: h }} transition={t} />
      {/* right face */}
      <motion.div className="absolute top-0" style={{ height: size, right: 0, transformOrigin: "right center", transform: "rotateY(90deg)", background: `linear-gradient(270deg, color-mix(in oklab, ${color} 40%, black), color-mix(in oklab, ${color} 75%, black))` }} initial={{ width: 0 }} animate={{ width: h }} transition={t} />
      {/* top face */}
      <motion.div className="absolute inset-0" style={{ background: `linear-gradient(135deg, color-mix(in oklab, ${color} 55%, white), ${color})`, boxShadow: `0 0 26px color-mix(in oklab, ${color} 60%, transparent)` }} initial={{ transform: "translateZ(0px)" }} animate={{ transform: `translateZ(${h}px)` }} transition={t} />
    </div>
  );
}

export function IsoBars({ data, height = 230, palette = ["#fbbf24", "#f97316", "#e11d48", "#22d3ee", "#a78bfa", "#34d399"] }: { data: { label: string; value: number }[]; height?: number; palette?: string[] }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  const n = Math.max(1, data.length);
  const size = 30;
  const gap = 20;
  const span = n * size + (n - 1) * gap;
  return (
    <div className="relative w-full overflow-hidden" style={{ height }}>
      <div className="iso-scene absolute inset-x-0 top-0" style={{ height: height - 40 }}>
        <div className="iso-plane absolute left-1/2 top-[62%]" style={{ width: span, height: size, marginLeft: -span / 2, marginTop: -size / 2 }}>
          <div className="absolute -inset-5 rounded-lg" style={{ background: "repeating-linear-gradient(90deg, color-mix(in oklab, var(--muted) 18%, transparent) 0 1px, transparent 1px 25px), repeating-linear-gradient(0deg, color-mix(in oklab, var(--muted) 18%, transparent) 0 1px, transparent 1px 25px)" }} />
          {data.map((d, i) => <IsoBar key={d.label} x={i * (size + gap)} size={size} h={Math.max(4, (d.value / max) * (height * 0.55))} color={palette[i % palette.length]} delay={i * 0.08} />)}
        </div>
      </div>
      <div className="absolute inset-x-0 bottom-0 flex flex-wrap justify-center gap-x-4 gap-y-1 text-[0.72rem]">
        {data.map((d, i) => <span key={d.label} className="flex items-center gap-1.5 muted"><span className="size-2 rounded-sm" style={{ background: palette[i % palette.length] }} />{d.label} <b className="text-(--text)">{d.value}</b></span>)}
      </div>
    </div>
  );
}

export function Donut({ data, size = 170, thickness = 22, center }: { data: { label: string; value: number; color: string }[]; size?: number; thickness?: number; center?: React.ReactNode }) {
  const total = data.reduce((a, d) => a + d.value, 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let acc = 0;
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90" role="img" aria-label="Distribution">
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={thickness} />
        {total > 0 && data.map((d, i) => {
          const len = (d.value / total) * c;
          const off = acc;
          acc += len;
          return <motion.circle key={d.label} cx={size / 2} cy={size / 2} r={r} fill="none" stroke={d.color} strokeWidth={thickness} strokeLinecap="butt" strokeDasharray={`${len} ${c - len}`} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: -off }} transition={{ duration: 1, delay: i * 0.1, ease: "easeOut" }} />;
        })}
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{center}</div>
    </div>
  );
}

export function Ring({ value, max, size = 120, thickness = 12, label, color = "var(--accent)" }: { value: number; max: number; size?: number; thickness?: number; label?: React.ReactNode; color?: string }) {
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  const pct = max > 0 ? Math.min(1, value / max) : 0;
  const id = useId();
  return (
    <div className="relative" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90" role="img" aria-label={`${value} of ${max}`}>
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stopColor={color} /><stop offset="100%" stopColor="var(--accent-2)" /></linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={thickness} />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#${id})`} strokeWidth={thickness} strokeLinecap="round" strokeDasharray={c} initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: c * (1 - pct) }} transition={{ duration: 1.1, ease: "easeOut" }} />
      </svg>
      <div className="absolute inset-0 grid place-items-center text-center">{label}</div>
    </div>
  );
}

export function Sparkline({ values, color = "var(--accent)", width = 110, height = 34 }: { values: number[]; color?: string; width?: number; height?: number }) {
  const max = Math.max(1, ...values);
  const d = useMemo(() => values.map((v, i) => `${i === 0 ? "M" : "L"}${(i * width) / Math.max(1, values.length - 1)},${height - 3 - (v / max) * (height - 6)}`).join(" "), [values, max, width, height]);
  return (
    <svg width={width} height={height} aria-hidden>
      <motion.path d={d} fill="none" stroke={color} strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 1 }} />
    </svg>
  );
}

export function HBars({ data, color = "var(--accent)", format = (v: number) => String(v) }: { data: { label: string; value: number; sub?: string }[]; color?: string; format?: (v: number) => string }) {
  const max = Math.max(1, ...data.map((d) => d.value));
  return (
    <div className="space-y-3">
      {data.map((d, i) => (
        <div key={d.label}>
          <div className="mb-1 flex justify-between gap-2 text-sm"><span className="truncate font-medium">{d.label}</span><span className="tabular-nums muted">{format(d.value)}{d.sub ? ` · ${d.sub}` : ""}</span></div>
          <div className="h-2.5 overflow-hidden rounded-full bg-(--surface-2)">
            <motion.div className="h-full rounded-full" style={{ background: `linear-gradient(90deg, ${color}, var(--accent-2))` }} initial={{ width: 0 }} animate={{ width: `${(d.value / max) * 100}%` }} transition={{ duration: 0.9, delay: i * 0.06, ease: "easeOut" }} />
          </div>
        </div>
      ))}
    </div>
  );
}

/** Vertical columns with gradient fill (used by Bid Manager and Executive). */
export function Columns({ data, height = 160, colors = ["var(--accent)", "var(--accent-3)"] }: { data: { label: string; a: number; b?: number }[]; height?: number; colors?: string[] }) {
  const max = Math.max(1, ...data.flatMap((d) => [d.a, d.b ?? 0]));
  return (
    <div className={cx("flex items-stretch", data.length > 9 ? "gap-1 sm:gap-3" : "gap-3")} style={{ height }}>
      {data.map((d, i) => (
        <div key={d.label} className="flex h-full min-w-0 flex-1 flex-col items-center gap-1.5">
          <div className="flex min-h-0 w-full flex-1 items-end justify-center gap-1">
            {[d.a, d.b].map((v, j) => v === undefined ? null : (
              <motion.div key={j} className="w-full max-w-5 rounded-t-md" style={{ background: `linear-gradient(180deg, ${colors[j]}, color-mix(in oklab, ${colors[j]} 40%, transparent))`, transformOrigin: "bottom" }} initial={{ height: 0 }} animate={{ height: `${Math.max(v ? 4 : 0, (v / max) * 100)}%` }} transition={{ type: "spring", stiffness: 90, damping: 16, delay: i * 0.05 }} title={String(v)} />
            ))}
          </div>
          <span className={cx("whitespace-nowrap text-[0.68rem] muted", data.length > 9 && i % 2 === 1 && "max-sm:invisible")}>{d.label}</span>
        </div>
      ))}
    </div>
  );
}
