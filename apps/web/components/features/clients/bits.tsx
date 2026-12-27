"use client";
import type { ReactNode } from "react";
import { motion } from "motion/react";
import { ClipboardSignature, Cloud, FileSpreadsheet, FileStack, Handshake, PenLine, Repeat2, Sparkles, UserCheck, type LucideIcon } from "lucide-react";
import { CLIENT_SOURCES, clientSourceLabel, type ClientSource } from "@sampbidx/core";
import { AppMark } from "@/components/brand/AppBrand";
import { cx } from "@/lib/format";
import { useWide } from "../logos/Mark";

/** Icon and colour of every way a client can arrive. Used on tiles, badges and filters alike. */
export const SOURCE_LOOK: Record<ClientSource, { Icon: LucideIcon; tone: string }> = {
  SAMPFORCE: { Icon: Cloud, tone: "#e02424" }, IMPORT: { Icon: FileSpreadsheet, tone: "#15803d" }, FORM: { Icon: ClipboardSignature, tone: "#ea580c" }, MANUAL: { Icon: PenLine, tone: "#0284c7" }, BID: { Icon: FileStack, tone: "#db2777" },
};
/** The sign of a source: the official logo for SampForce, an icon for the others. */
export function SourceIcon({ source, className, size = 14, still }: { source: ClientSource; className?: string; size?: number; still?: boolean }) {
  if (source === "SAMPFORCE") return <AppMark app="sampforce" size={size} still={still} />;
  const { Icon } = SOURCE_LOOK[source]; return <Icon className={className} style={{ width: size, height: size }} />;
}
export const tint = (tone: string) => ({ "--pick": tone }) as React.CSSProperties;

export function SourceBadge({ source, small }: { source: string; small?: boolean }) {
  const l = SOURCE_LOOK[source as ClientSource]; if (!l) return null;
  const hint = CLIENT_SOURCES.find((s) => s.key === source)?.hint;
  return <span title={small ? clientSourceLabel(source) : hint} aria-label={small ? clientSourceLabel(source) : undefined} style={tint(l.tone)} className={cx("pick-tile inline-flex items-center gap-1 whitespace-nowrap rounded-full font-semibold", small ? "size-6 justify-center" : "px-2.5 py-0.5 text-[0.72rem]")}><SourceIcon source={source as ClientSource} className="shrink-0" size={small && source === "SAMPFORCE" ? 18 : 14} still={small} />{!small && <span>{clientSourceLabel(source)}</span>}</span>;
}

export const RELATIONS: { key: "CLIENT" | "PROSPECT" | "PARTNER" | "BOTH"; label: string; text: string; Icon: LucideIcon; tone: string }[] = [
  { key: "CLIENT", label: "Client", text: "Buys from you today", Icon: UserCheck, tone: "#15803d" },
  { key: "PROSPECT", label: "Prospect", text: "Could buy soon", Icon: Sparkles, tone: "#d97706" },
  { key: "PARTNER", label: "Partner", text: "Works alongside you", Icon: Handshake, tone: "#4f46e5" },
  { key: "BOTH", label: "Client and vendor", text: "Buys and supplies", Icon: Repeat2, tone: "#db2777" },
];
export const relationLabel = (k: string) => RELATIONS.find((r) => r.key === k)?.label ?? k;

const TONES = [["#6d4aff", "#ff5c8a"], ["#0284c7", "#12b5cb"], ["#ea580c", "#f59e0b"], ["#15803d", "#0d9488"], ["#db2777", "#7c3aed"], ["#4f46e5", "#0ea5e9"]];
/** Every company keeps its own pair of colours, made from its name. */
export const toneOf = (name: string) => TONES[[...name.trim().toLowerCase()].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % TONES.length];
export const initials = (name: string) => { const w = name.trim().split(/\s+/).filter(Boolean); return ((w[0]?.[0] ?? "") + (w[1]?.[0] ?? "")).toUpperCase() || "?"; };

export function Avatar({ name, logo, className }: { name: string; logo?: string | null; className?: string }) {
  const [a, b] = toneOf(name); const wide = useWide();
  /* eslint-disable-next-line @next/next/no-img-element */
  if (logo) return <span className={cx("grid shrink-0 place-items-center overflow-hidden rounded-xl bg-white p-1 ring-1 ring-black/10", className ?? "size-11")} style={wide.style}><img ref={wide.ref} onLoad={wide.onLoad} src={logo} alt="" className="max-h-full max-w-full object-contain" /></span>;
  return <span aria-hidden data-no-translate className={cx("grid shrink-0 place-items-center rounded-xl font-extrabold text-white", className ?? "size-11 text-sm")} style={{ background: `linear-gradient(135deg, ${a}, ${b})` }}>{initials(name)}</span>;
}

/** A ring that fills up as the form is completed. */
export function Ring({ percent, size = 56, stroke = 6, tone = "var(--accent)", track = "color-mix(in oklab, currentColor 18%, transparent)", children }: { percent: number; size?: number; stroke?: number; tone?: string; track?: string; children?: ReactNode }) {
  const r = (size - stroke) / 2, c = 2 * Math.PI * r;
  return (
    <span className="relative grid shrink-0 place-items-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="absolute inset-0 -rotate-90" aria-hidden>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={tone} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} initial={false} animate={{ strokeDashoffset: c * (1 - Math.min(100, percent) / 100) }} transition={{ type: "spring", stiffness: 90, damping: 20 }} />
      </svg>
      <span className="relative text-xs font-extrabold tabular-nums">{children ?? `${percent}%`}</span>
    </span>
  );
}

export interface Step { key: string; title: string; Icon: LucideIcon; tone: string; /** 0 to 100 */ done: number; bad?: boolean }
/** The steps of a form: a row that scrolls on a phone, and never blocks anybody from jumping ahead. */
export function StepRail({ steps, at, onGo }: { steps: Step[]; at: number; onGo: (i: number) => void }) {
  return (
    <ol className="scroll-thin -mx-1 flex gap-2 overflow-x-auto px-1 pb-2 pt-1">
      {steps.map((s, i) => {
        const on = i === at, full = s.done >= 100;
        return (
          <li key={s.key} className="min-w-[5.75rem] flex-1">
            <button type="button" aria-current={on ? "step" : undefined} onClick={(e) => { onGo(i); e.currentTarget.scrollIntoView({ inline: "center", block: "nearest" }); }} style={tint(s.bad ? "var(--bad)" : s.tone)} className={cx("group flex h-full w-full flex-col items-center gap-1.5 rounded-2xl border px-1.5 py-2.5 text-center transition", on ? "border-(--pick)! bg-[color-mix(in_oklab,var(--pick)_10%,var(--surface-solid))] shadow-md" : "bg-(--surface) hover:-translate-y-0.5")}>
              <span className={cx("grid size-9 place-items-center rounded-xl transition", on || full ? "pick-solid" : "pick-tile")}><s.Icon className="size-[18px]" /></span>
              <span className={cx("max-w-full text-[0.72rem] font-bold leading-tight", !on && "muted max-sm:hidden")}>{s.title}</span>
              <span className="mt-auto h-1 w-full overflow-hidden rounded-full bg-(--surface-2)"><motion.span className="block h-full rounded-full bg-(--pick)" initial={false} animate={{ width: `${s.done}%` }} /></span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

/** A few paper pieces after something was finished. Not shown to people who asked for less motion (globals.css stops it). */
export function Confetti() {
  const c = ["#6d4aff", "#ff5c8a", "#f59e0b", "#12b5cb", "#22c55e"];
  return (
    <div aria-hidden className="pointer-events-none absolute inset-0 overflow-hidden motion-reduce:hidden">
      {Array.from({ length: 34 }, (_, i) => <motion.span key={i} className="absolute top-1/3 block rounded-[2px]" style={{ left: "50%", width: 6 + (i % 4) * 2, height: 9 + (i % 3) * 3, background: c[i % c.length] }} initial={{ x: 0, y: 0, opacity: 1, rotate: 0 }} animate={{ x: Math.cos(i * 2.4) * (90 + (i * 37) % 220), y: [0, -60 - (i * 23) % 130, 260], opacity: [1, 1, 0], rotate: (i % 2 ? 1 : -1) * 360 }} transition={{ duration: 1.8 + (i % 5) * 0.18, ease: "easeOut" }} />)}
    </div>
  );
}
