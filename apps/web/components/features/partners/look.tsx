"use client";
import Link from "next/link";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { ArrowDown, ArrowUp, Award, BadgeCheck, Check, CircleHelp, Clock, Crown, Gem, Handshake, HeartPulse, Medal, MoonStar, Search, ShieldCheck, Sparkles, Sprout, Star, Tag, TrendingUp, Wrench, X, type LucideIcon } from "lucide-react";
import { NO_CLASS, PARTNER_TONES, metricDef, type MetricUnit, type PartnerIcon, type PartnerSide, type PartnerTone, type VendorScore } from "@sampbidx/core";
import { useApi } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { cx, fmtDate, fmtMoney, numLocale } from "@/lib/format";
import { Ring } from "../clients/bits";

export type Side = "clients" | "vendors";
export const sideOf = (s: Side): PartnerSide => (s === "clients" ? "CLIENT" : "VENDOR");
export interface ClassLook { key: string; label: string; short: string; description: string; tone: PartnerTone; icon: PartnerIcon; rank: number }
export interface ReasonLine { metric: string; op: "min" | "max"; value: number | null; actual: number | null; ok: boolean; skipped?: boolean; hidden?: boolean }
export interface Standing { classKey: string | null; autoKey: string | null; since: string; previousKey: string | null; moved: string | null; fresh: boolean; score: number | null; pending: { key: string | null; on: string } | null; byHand: boolean; reasons: ReasonLine[]; next: { key: string; missing: ReasonLine[]; history: number | null } | null }
export interface PartnerItem extends Standing {
  id: string; code: string; name: string; type: string; logoUrl: string | null; website: string | null; country: string | null; region: string | null; city: string | null; industry: string | null; category: string | null; services: string[];
  owner: { id: string; name: string } | null; status: string; verifiedAt: string | null; contact: { name: string | null; email: string | null; phone: string | null } | null; lastAt: string | null; figures: Record<string, number | null>;
}
export interface Point { key: string; requests: number; submitted?: number; won?: number; lost?: number; awarded?: number | null; quotes?: number; orders?: number; completed?: number; value?: number | null; score?: number | null }
export type ScoreDetail = VendorScore & { base: number | null; adjust: number; adjustReason: string | null; adjustBy: string | null; adjustAt: string | null; minRecords: number; minCoverage: number };

export const ICONS: Record<PartnerIcon, LucideIcon> = { gem: Gem, crown: Crown, medal: Medal, award: Award, star: Star, shield: ShieldCheck, handshake: Handshake, sprout: Sprout, pulse: HeartPulse, clock: Clock, moon: MoonStar, "arrow-down": ArrowDown, sparkles: Sparkles, "badge-check": BadgeCheck, tag: Tag, search: Search, wrench: Wrench, "trending-up": TrendingUp };
export const toneColor = (t: PartnerTone | undefined) => PARTNER_TONES[t ?? "grey"];
/** Colours of the charts: the metals would be too pale or too alike as thin slices. */
export const chartColor = (t: PartnerTone | undefined) => ({ platinum: "#8fa3bf", gold: "#d9a129", silver: "#b9c2cc", grey: "#7d8596" } as Partial<Record<PartnerTone, string>>)[t ?? "grey"] ?? toneColor(t);

type Mark = [key: string | null, moved: string | null, since: number, byHand: 0 | 1];
type Badges = Record<PartnerSide, { classes: ClassLook[]; of: Record<string, Mark> } | null>;
/** Classes and the class of every company, loaded once for the whole application. */
export const useBadges = () => useApi<Badges>("/partners/badges", { dedupingInterval: 60_000, revalidateOnFocus: false });
export function useClasses(side: Side) { const { data } = useBadges(); const l = data?.[sideOf(side)]?.classes ?? []; return { list: l, of: (key: string | null | undefined) => l.find((c) => c.key === key) ?? null }; }

/** A figure in words a person reads. */
export function figure(v: number | null | undefined, unit: MetricUnit, currency = "USD"): string {
  if (v === null || v === undefined) return "–";
  switch (unit) {
    case "money": return fmtMoney(v < 100 && v > -100 ? v : Math.round(v), currency).replace(/[.,]00(?=\D*$)/, ""); case "percent": return `${Math.round(v * 10) / 10}%`; case "days": return `${Math.round(v).toLocaleString(numLocale())} ${Math.round(v) === 1 ? "day" : "days"}`; case "score": return String(Math.round(v));
    case "hours": return v < 48 ? `${Math.round(v * 10) / 10} h` : `${(v / 24).toFixed(1)} days`; case "flag": return v ? "Yes" : "No"; case "perQuarter": return String(Math.round(v * 10) / 10); default: return Math.round(v).toLocaleString(numLocale());
  }
}
export const shortMoney = (v: number, currency = "USD") => { try { return new Intl.NumberFormat(numLocale(), { style: "currency", currency, notation: "compact", maximumFractionDigits: 1 }).format(v); } catch { return `${currency} ${Math.round(v).toLocaleString(numLocale())}`; } };

/** Why a class applies, condition by condition, with the recorded figure next to it. */
export function Reasons({ list, side, currency, tight }: { list: ReasonLine[]; side: Side; currency?: string; tight?: boolean }) {
  return <ul className={cx("space-y-1.5", tight ? "text-xs" : "text-sm")}>{list.map((r, i) => { const m = metricDef(sideOf(side), r.metric); if (!m) return null; return (
    <li key={`${r.metric}${i}`} className="flex items-start gap-2"><span aria-label={r.ok ? "Met" : "Not met"} className={cx("mt-0.5 grid size-4 shrink-0 place-items-center rounded-full text-white", r.skipped ? "bg-(--v0)" : r.ok ? "bg-(--tat-ok)" : "bg-(--tat-bad)")}>{r.skipped ? <CircleHelp className="size-3" /> : r.ok ? <Check className="size-3" strokeWidth={3.5} /> : <X className="size-3" strokeWidth={3.5} />}</span>
      <span className="min-w-0"><b className="font-semibold">{m.label}</b>{r.hidden ? <span className="block muted">The amount is only shown to people who may see values.</span> : <span className="block muted"><span>{r.op === "min" ? "needs at least" : "needs at most"}</span> <b className="tabular-nums">{figure(r.value, m.unit, currency)}</b>, {r.actual === null ? <span>nothing recorded yet</span> : <><span>recorded:</span> <b className="tabular-nums text-(--text)">{figure(r.actual, m.unit, currency)}</b></>}</span>}</span></li>); })}</ul>;
}

/** Shows once that a company moved up: within two weeks of the change, and once in this browser. */
function useFirstLook(id: string | undefined, moved: string | null | undefined, since: number | string | undefined) {
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    if (!id || moved !== "UP" || !since) return; const k = "sbx-partner-moves", v = `${id}:${+new Date(since)}`;
    try { const seen = JSON.parse(localStorage.getItem(k) ?? "[]") as string[]; if (seen.includes(v)) return; localStorage.setItem(k, JSON.stringify([...seen, v].slice(-300))); } catch { return; }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setFresh(true);
  }, [id, moved, since]);
  return fresh;
}

type BadgeProps = { side: Side; /** The class comes from the shared list */ id?: string; /** or is given */ of?: Pick<Standing, "classKey" | "byHand"> & Partial<Standing>; currency?: string; size?: "sm" | "md" | "lg"; /** One word instead of the full name */ short?: boolean; className?: string; /** Nothing at all instead of "Insufficient data" */ quiet?: boolean; /** It stands inside a button or link, which takes the keyboard */ inside?: boolean };
/** The animated label of a client or vendor. Pointing at it, or reaching it with the keyboard, explains it. */
export function ClassBadge({ side, id, of, currency, size = "md", short, className, quiet, inside }: BadgeProps) {
  const { data } = useBadges(); const book = data?.[sideOf(side)]; const mark = id ? book?.of[id] : undefined; const key = of ? of.classKey : mark?.[0]; const c = book?.classes.find((x) => x.key === key);
  const [open, setOpen] = useState(false); const at = useRef<HTMLSpanElement>(null); const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined); const [pos, setPos] = useState<{ x: number; y: number; up: boolean; host: Element } | null>(null); const tip = useId();
  const moved = of?.fresh === false ? null : of?.moved ?? mark?.[1]; const fresh = useFirstLook(id, id ? mark?.[1] : null, mark?.[2]);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { if (!open) return; const off = () => setOpen(false); const esc = (e: KeyboardEvent) => e.key === "Escape" && off(); window.addEventListener("scroll", off, true); window.addEventListener("keydown", esc); return () => { window.removeEventListener("scroll", off, true); window.removeEventListener("keydown", esc); }; }, [open]);
  if (!book || (id && !of && !mark)) return null; if (!c && quiet) return null;
  const Icon = c ? ICONS[c.icon] : CircleHelp; const byHand = of ? of.byHand : !!mark?.[3];
  const show = (wait: number) => { clearTimeout(timer.current); timer.current = setTimeout(() => { const r = at.current?.getBoundingClientRect(); if (!r) return; const w = Math.min(300, window.innerWidth - 16); setPos({ x: Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8)), y: window.innerHeight - r.bottom < 280 ? window.innerHeight - r.top + 8 : r.bottom + 8, up: window.innerHeight - r.bottom < 280, host: at.current!.closest(".ws, .ws-public") ?? document.body }); setOpen(true); }, wait); };
  const hide = () => { clearTimeout(timer.current); setOpen(false); };
  return (
    <>
      <span ref={at} tabIndex={inside ? undefined : 0} aria-describedby={open ? tip : undefined} data-tone={c?.tone ?? "none"} onMouseEnter={() => show(180)} onMouseLeave={hide} onFocus={() => show(0)} onBlur={hide} className={cx("pc-badge", `pc-${size}`, (c?.rank ?? 0) >= 8 && "pc-top", fresh && "pc-up", className)}>
        <span aria-hidden className="pc-sheen" /><Icon aria-hidden className="pc-icon" /><span className="truncate">{c ? (short ? c.short : c.label) : short ? NO_CLASS.short : NO_CLASS.label}</span>{moved === "UP" && <ArrowUp aria-label="Moved up lately" className="pc-move" />}{moved === "DOWN" && <ArrowDown aria-label="Moved down lately" className="pc-move" />}
      </span>
      {open && pos && createPortal(<div id={tip} role="tooltip" className="card pop-in pointer-events-none fixed z-[80] w-[min(300px,calc(100vw-16px))] rounded-2xl! bg-(--surface-solid)! p-4 text-start text-(--text) shadow-2xl" style={{ left: pos.x, ...(pos.up ? { bottom: pos.y } : { top: pos.y }) }}><Why side={side} id={id} c={c ?? null} given={of?.reasons ? (of as Standing) : undefined} byHand={byHand} currency={currency} /></div>, pos.host)}
    </>
  );
}
function Why({ side, id, c, given, byHand, currency }: { side: Side; id?: string; c: ClassLook | null; given?: Standing; byHand: boolean; currency?: string }) {
  // The reasons are only read when somebody asks for them.
  const { data } = useApi<Standing & { currency: string }>(given || !id ? null : `/partners/${side}/${id}`, { dedupingInterval: 60_000, revalidateOnFocus: false }); const s = given ?? data;
  return (
    <div className="space-y-2.5"><div className="flex items-center gap-2"><b>{c?.label ?? NO_CLASS.label}</b>{c && <span className="ms-auto rounded-md px-1.5 py-0.5 text-[0.68rem] font-bold" style={{ background: `color-mix(in oklab, ${toneColor(c.tone)} 18%, transparent)` }}>{c.short}</span>}</div>
      <p className="text-xs leading-relaxed muted">{c?.description ?? NO_CLASS.text}</p>
      {byHand ? <p className="rounded-lg bg-(--surface-2) px-2.5 py-1.5 text-xs font-semibold">Set by a person, not by the rules.</p> : s && !!s.reasons.length && s.classKey === s.autoKey && <div className="border-t pt-2.5"><div className="mb-1.5 text-[0.7rem] font-bold uppercase tracking-wide muted">Why</div><Reasons tight list={s.reasons} side={side} currency={currency ?? data?.currency} /></div>}
      {s && <p className="text-[0.7rem] muted"><span>Since</span> <b>{fmtDate(s.since)}</b></p>}</div>
  );
}

const SCORE_TONE = (v: number) => (v >= 75 ? "var(--tat-ok)" : v >= 50 ? "var(--tat-warn)" : "var(--tat-bad)");
/** Performance score out of 100, or plainly that there is none yet. */
export function ScoreRing({ v, size = 44, stroke }: { v: number | null; size?: number; stroke?: number }) {
  return <span role="img" aria-label={v === null ? "Insufficient data for a performance score" : `Performance score ${v} of 100`} title={v === null ? "Insufficient data for a performance score" : "Performance score"} className="inline-grid shrink-0"><Ring percent={v ?? 0} size={size} stroke={stroke ?? Math.max(4, size / 11)} tone={v === null ? "transparent" : SCORE_TONE(v)}><b className="tabular-nums" style={{ fontSize: size * 0.29 }}>{v ?? "–"}</b></Ring></span>;
}
export const profileHref = (side: Side, id: string) => (side === "clients" ? `${APP}/clients/${id}` : `${APP}/dashboards/vendors/${id}`);
export const PartnerLink = ({ side, id, children, className }: { side: Side; id: string; children: ReactNode; className?: string }) => <Link href={profileHref(side, id)} className={cx("hover:underline", className)} data-no-translate>{children}</Link>;
export const pointLabel = (key: string) => (/^\d{4}-\d{2}$/.test(key) ? new Date(`${key}-15T00:00:00Z`).toLocaleDateString(undefined, { month: "short", timeZone: "UTC" }) : key.replace(/^20/, "’"));

/** Light confetti and a halo behind the profile, once, when a company moved up. */
export function MoveUp({ id, moved, since, children }: { id: string; moved: string | null; since: string; children: (on: boolean) => ReactNode }) { return <>{children(useFirstLook(`p-${id}`, moved, since))}</>; }
export const Halo = ({ tone }: { tone: PartnerTone }) => <motion.span aria-hidden className="pointer-events-none absolute start-8 top-1/2 size-24 -translate-y-1/2 rounded-full motion-reduce:hidden" style={{ background: toneColor(tone) }} initial={{ scale: 0.6, opacity: 0.45 }} animate={{ scale: 5, opacity: 0 }} transition={{ duration: 1.8, ease: "easeOut" }} />;
