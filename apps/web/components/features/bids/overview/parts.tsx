"use client";
import type { CSSProperties, ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { formatMinutes } from "@sampbidx/core";
import { SECTION_TONES } from "@/components/ui";
import { Avatar } from "@/components/ui/Avatar";
import { cx, fmtDateTime, fmtMoney } from "@/lib/format";
import { useClock, useNow, type Clock } from "../../desk/time";
import type { Amount, Bid360, Human } from "./types";

/** One colour per area, the same as in the forms, so that a person finds a subject again by its colour. */
export const TONE = { basic: SECTION_TONES.company, spec: SECTION_TONES.text, commercial: SECTION_TONES.money, email: SECTION_TONES.place, tat: SECTION_TONES.time, team: SECTION_TONES.people, ownership: "#6d28d9", progress: SECTION_TONES.company, activity: SECTION_TONES.skills, documents: SECTION_TONES.rules, followups: "#b45309", outcome: "#0f766e" } as const;
export const tone = (c: string, more: Record<string, string | number> = {}) => ({ "--tone": c, ...more }) as CSSProperties;

/** A card of the dashboard. `i` is its place, for the order on a narrow page and for the moment it appears. */
export function Card({ id, title, note, icon: Icon, color, i = 0, actions, children, flush }: { id: string; title: string; note?: ReactNode; icon: LucideIcon; color: string; i?: number; actions?: ReactNode; children: ReactNode; flush?: boolean }) {
  return (
    <section id={`b3-${id}`} aria-labelledby={`b3-${id}-t`} className="b3-card scroll-mt-24" style={tone(color, { "--o": i, "--i": i })}>
      <header><span className="b3-sign" aria-hidden><Icon className="size-4.5" /></span><div className="min-w-32 flex-1"><h2 id={`b3-${id}-t`} className="font-extrabold leading-tight">{title}</h2>{note && <p className="text-xs muted">{note}</p>}</div>{actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}</header>
      <div className={cx("flex-1", !flush && "space-y-4 p-4 sm:p-5")}>{children}</div>
    </section>
  );
}
export const Missing = ({ text = "Not Available" }: { text?: string }) => <span className="font-medium muted">{text}</span>;
/** A label with its value. An empty value says so, it is never left out or guessed. */
export function Fact({ l, children, none, wide, own }: { l: string; children?: ReactNode; none?: string; wide?: boolean; /** Written by people, never translated */ own?: boolean }) {
  const empty = children === null || children === undefined || children === "" || children === false;
  return <div className={cx("min-w-0", wide && "col-span-full")}><dt className="text-xs muted">{l}</dt><dd className="mt-0.5 text-sm font-semibold" data-no-translate={own && !empty ? "" : undefined}>{empty ? <Missing text={none} /> : children}</dd></div>;
}
export const Facts = ({ children, col }: { children: ReactNode; col?: number }) => <dl className="b3-facts" style={col ? ({ "--col": `${col}px` } as CSSProperties) : undefined}>{children}</dl>;
export const Long = ({ l, text }: { l: string; text: string | null | undefined }) => (text ? <div className="b3-box"><div className="mb-1 text-xs font-semibold muted">{l}</div><p className="b3-wrap whitespace-pre-wrap text-sm" data-no-translate>{text}</p></div> : null);
export const when = (d: string | null | undefined) => (d ? <span className="tabular-nums" data-no-translate>{fmtDateTime(d)}</span> : null);
export const cash = (a: Amount | null | undefined) => (a?.value ? <span className="tabular-nums" data-no-translate>{fmtMoney(a.value, a.currency)}</span> : null);
export const span = (m: number | null | undefined) => (m === null || m === undefined ? null : <span className="tabular-nums">{m < 1 ? "0m" : formatMinutes(m)}</span>);

/** A colleague with picture, title and the address they show to others. */
export function Person({ p, label, extra, size = 38 }: { p: Human | null | undefined; label: string; extra?: ReactNode; size?: number }) {
  return (
    <div className="flex min-w-0 items-start gap-3">
      {p?.name ? <Avatar id={p.id} name={p.name} size={size} /> : <span aria-hidden className="shrink-0 rounded-full border-2 border-dashed" style={{ width: size, height: size }} />}
      <div className="b3-wrap min-w-0 flex-1"><div className="text-xs muted">{label}</div><div className="text-sm font-bold">{p?.name ? <span data-no-translate>{p.name}</span> : <Missing text="Not Assigned" />}</div>
        {p?.title && <div className="text-xs muted" data-no-translate>{p.title}</div>}{p?.email && <a href={`mailto:${p.email}`} className="text-xs text-(--accent) hover:underline" data-no-translate>{p.email}</a>}{p?.active === false && <div className="text-xs font-semibold text-(--warn)">Inactive</div>}{extra}</div>
    </div>
  );
}

/** Green on track, amber near the end, red when overdue, grey once it is finished. */
export type Light = "ok" | "warn" | "bad" | "off";
export function useLight(clock: Clock, calendar: Bid360["head"]["calendar"]) {
  const c = useClock(clock, calendar); const light: Light = !c.running ? "off" : c.state === "breached" ? "bad" : ["approaching", "critical"].includes(c.state) ? "warn" : "ok";
  return { ...c, light, word: !c.running ? c.label : { ok: "On track", warn: "Approaching", bad: "Overdue", off: "" }[light] };
}
export const PAGE_LIGHT: Record<Light, string> = { ok: "var(--tat-ok)", warn: "var(--tat-warn)", bad: "var(--tat-bad)", off: "var(--muted)" };
export const HERO_LIGHT: Record<Light, string> = { ok: "var(--b3-ok)", warn: "var(--b3-warn)", bad: "var(--b3-bad)", off: "var(--b3-off)" };

/** A running countdown. Every part of the time stands in a box of its own, so nothing jumps while it counts. */
export function Digits({ minutes, color }: { minutes: number; color: string }) {
  const s = Math.max(0, Math.floor(Math.abs(minutes) * 60)); const parts: [number, string][] = [[Math.floor(s / 86400), "d"], [Math.floor((s % 86400) / 3600), "h"], [Math.floor((s % 3600) / 60), "m"], [s % 60, "s"]]; const shown = parts[0][0] ? parts : parts.slice(1);
  return <span className="b3-digits" style={{ color }} aria-hidden data-no-translate>{shown.map(([n, u]) => <span key={u} className="b3-digit"><span key={u === "s" ? "s" : n}>{String(n).padStart(2, "0")}</span><small>{u}</small></span>)}</span>;
}
/** Bids without a TAT still have their submission deadline. */
export function useLeft(at: string | null) { const now = useNow(); return at && now ? (+new Date(at) - now) / 60_000 : null; }
export function Ring({ percent, color, size = 120, children }: { percent: number; color: string; size?: number; children: ReactNode }) {
  const w = 10, r = (size - w) / 2, len = 2 * Math.PI * r;
  return <div className="relative shrink-0" style={{ width: size, height: size }}><svg viewBox={`0 0 ${size} ${size}`} className="size-full -rotate-90" aria-hidden><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--surface-2)" strokeWidth={w} /><circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={color} strokeWidth={w} strokeLinecap="round" strokeDasharray={len} strokeDashoffset={len * (1 - Math.min(100, Math.max(0, percent)) / 100)} className="transition-[stroke-dashoffset] duration-1000" /></svg><div className="absolute inset-0 grid place-items-center text-center">{children}</div></div>;
}
