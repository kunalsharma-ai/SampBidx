"use client";
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import { motion } from "motion/react";
import { ArrowLeft, ArrowRight, type LucideIcon } from "lucide-react";
import type { ClientState, VendorState } from "@sampbidx/core";
import { AnimatedNumber, Badge, Button, Empty, Skeleton, errorText } from "@/components/ui";
import { cx, daysUntil, fmtDate, fmtDateTime, timeAgo } from "@/lib/format";
import { Mark } from "./Gate";
import { usePortal, type Notice } from "./context";

type Tone = "ok" | "warn" | "bad" | "info" | "neutral" | "accent";
const TONES: Record<ClientState | VendorState, Tone> = { SUBMITTED: "info", UNDER_REVIEW: "info", QUOTED: "accent", CLARIFY: "warn", REVISING: "info", ON_HOLD: "neutral", APPROVED: "ok", ONGOING: "ok", COMPLETED: "ok", REJECTED: "bad", EXPIRED: "bad", CLOSED: "neutral", NEW: "accent", VIEWED: "info", CONSIDERING: "info", DRAFTING: "warn", REVISED: "info", REVISION: "warn", SHORTLISTED: "accent", AWARDED: "ok", DECLINED: "neutral" };
export const State = ({ state, label }: { state: ClientState | VendorState; label: string }) => <Badge tone={TONES[state]}>{label}</Badge>;
/** Colours of the states in a chart */
export const STATE_COLOR: Record<string, string> = { SUBMITTED: "#3a6cf4", UNDER_REVIEW: "#0b7285", QUOTED: "#7048e8", CLARIFY: "#c77700", REVISING: "#5b8cff", ON_HOLD: "#8390b0", APPROVED: "#12966a", ONGOING: "#0f7a4d", COMPLETED: "#0a5c3a", REJECTED: "#c01f3a", EXPIRED: "#d9577a", CLOSED: "#b3bdd6", NEW: "#17b890", VIEWED: "#0369a1", CONSIDERING: "#0891b2", DRAFTING: "#c77700", REVISED: "#5b8cff", REVISION: "#b45309", SHORTLISTED: "#7048e8", AWARDED: "#0a5c3a", DECLINED: "#8a9b95" };

export function Head({ title, text, actions, back }: { title: ReactNode; text?: ReactNode; actions?: ReactNode; back?: [string, string] }) {
  const { path } = usePortal();
  return <div className="mb-6">{back && <Link href={path + back[0]} className="mb-3 inline-flex items-center gap-1.5 text-sm font-semibold muted hover:text-(--accent)"><ArrowLeft aria-hidden className="size-4 rtl:rotate-180" />{back[1]}</Link>}<div className="flex flex-wrap items-end justify-between gap-4"><div className="min-w-0 max-w-3xl flex-1 basis-72"><h1 className="break-words text-2xl font-extrabold tracking-tight sm:text-3xl">{title}</h1>{text && <div className="mt-1.5 text-sm muted">{text}</div>}</div>{actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}</div></div>;
}
export const Go = ({ href, children, icon }: { href: string; children: ReactNode; icon?: ReactNode }) => { const { path } = usePortal(); return <Link href={path + href} className="xp-go">{icon}<span className="min-w-0">{children}</span><ArrowRight aria-hidden className="size-4 rtl:rotate-180" /></Link>; };
export const Panel = ({ title, action, children, flush, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; /** Rows reach the edges */ flush?: boolean; className?: string }) => <section className={cx("xp-panel overflow-hidden", className)}>{title && <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-5 pt-5"><h2 className="min-w-0 text-lg font-extrabold">{title}</h2>{action}</header>}<div className={flush ? "pt-2" : "p-5"}>{children}</div></section>;
export const More = ({ href, children }: { href: string; children: ReactNode }) => { const { path } = usePortal(); return <Link href={path + href} className="inline-flex items-center gap-1 text-sm font-bold text-(--accent) hover:underline">{children}<ArrowRight aria-hidden className="size-3.5 rtl:rotate-180" /></Link>; };

export interface Tile { label: string; value: number; icon: LucideIcon; tone: string; href?: string; loud?: boolean }
export function Tiles({ items }: { items: Tile[] }) {
  const { path } = usePortal();
  return <motion.div className="grid grid-cols-2 gap-3 min-[560px]:grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] sm:gap-4" initial="hidden" animate="show" variants={{ hidden: {}, show: { transition: { staggerChildren: 0.04 } } }}>{items.map((t) => { const inner = <><span className="relative flex items-center justify-between gap-2"><span aria-hidden className="xp-tile-ic"><t.icon className="size-5" /></span>{t.loud && t.value > 0 && <span aria-hidden className="size-2.5 rounded-full bg-(--tone) motion-safe:animate-pulse" />}</span><span className="relative mt-4 block text-3xl font-extrabold leading-none tabular-nums"><AnimatedNumber value={t.value} /></span><span className="relative mt-2 block text-[0.8rem] font-semibold leading-snug muted">{t.label}</span></>, style = { "--tone": t.tone } as CSSProperties; return <motion.div key={t.label} className="min-w-0" variants={{ hidden: { opacity: 0, y: 16 }, show: { opacity: 1, y: 0 } }}>{t.href !== undefined ? <Link href={path + t.href} className="xp-tile h-full" style={style}>{inner}</Link> : <div className="xp-tile h-full" style={style}>{inner}</div>}</motion.div>; })}</motion.div>;
}

/** Greeting with the identity of the company and the picture of the workspace. */
export function Hello({ text, children }: { text: ReactNode; children?: ReactNode }) {
  const { me, side } = usePortal(), h = new Date().getHours(), hi = h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
  return (
    <section className="xp-hello grid items-center gap-x-6 lg:grid-cols-[1.35fr_0.65fr]">
      <div className="min-w-0 p-6 sm:p-9"><motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} className="flex items-center gap-3"><Mark name={me.company.name} logo={me.company.logoUrl} className="!size-12" /><div className="min-w-0"><p className="break-words font-extrabold leading-tight" data-no-translate>{me.company.name}</p><p className="text-xs text-white/85"><span>Workspace</span> <span data-no-translate>{me.workspace.code}</span></p></div></motion.div>
        <motion.h1 initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.07 }} className="mt-6 break-words text-3xl font-extrabold leading-tight tracking-tight sm:text-4xl" suppressHydrationWarning><span>{hi}</span>, <span data-no-translate>{me.name.split(" ")[0]}</span></motion.h1><motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.13 }} className="mt-2 max-w-xl text-white/90">{text}</motion.div>{children && <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.19 }} className="mt-6 flex flex-wrap gap-3">{children}</motion.div>}</div>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={`/art/hero-${side === "CLIENT" ? "client" : "vendor"}.webp`} alt="" width={1120} height={900} className="xp-pic hidden h-auto w-full max-w-[22rem] justify-self-center lg:block" />
    </section>
  );
}

export const NoticeList = ({ rows }: { rows: Notice[] }) => { const { path } = usePortal(); return rows.length ? <ol className="space-y-4">{rows.map((n) => <li key={n.id} className="xp-line text-sm"><p className="break-words">{n.path ? <Link href={path + n.path} className="hover:text-(--accent)">{n.text}</Link> : n.text}</p><p className="mt-0.5 text-xs muted" title={fmtDateTime(n.createdAt)}>{timeAgo(n.createdAt)}</p></li>)}</ol> : <p className="py-6 text-center text-sm muted">Nothing new. News about your work appears here.</p>; };
export function Deadlines({ rows }: { rows: { at: string; text: string; kind: string; path: string }[] }) {
  const { path } = usePortal(); if (!rows.length) return <p className="py-6 text-center text-sm muted">No dates are coming up.</p>;
  return <ul className="space-y-3">{rows.map((d, i) => { const left = daysUntil(d.at) ?? 0; return <li key={i}><Link href={path + d.path} className="flex items-center gap-3.5 rounded-2xl p-1.5 text-sm hover:bg-(--surface-2)"><span className={cx("grid size-13 shrink-0 place-items-center rounded-2xl text-center text-xs font-bold leading-tight", left <= 2 ? "bg-[color-mix(in_oklab,var(--bad)_12%,transparent)] text-(--bad)" : "bg-(--surface-2) text-(--accent)")}><b className="block text-lg leading-none">{Math.max(0, left)}</b>{left === 1 ? "day" : "days"}</span><span className="min-w-0 flex-1"><span className="block text-xs muted">{d.kind}</span><b className="line-clamp-2 break-words" data-no-translate>{d.text}</b><span className="text-xs muted">{fmtDate(d.at)}</span></span></Link></li>; })}</ul>;
}
export const Way = ({ steps, at }: { steps: string[]; at: number }) => <div><ol className="xp-way" aria-label="Progress">{steps.map((s, i) => <li key={s} data-on={i <= at || undefined} aria-current={i === at ? "step" : undefined}><span className="max-sm:sr-only">{s}</span></li>)}</ol><p aria-hidden className="text-sm font-bold sm:hidden"><span className="text-(--accent)">Step {at + 1} of {steps.length}</span>, <span>{steps[at]}</span></p></div>;
/** Loading, failed or there: the same everywhere in the workspace. */
export function Load<T>({ data, error, retry, children, height = "h-80" }: { data: T | undefined; error: unknown; retry: () => unknown; children: (d: T) => ReactNode; height?: string }) {
  if (data === undefined) return error ? <div className="xp-panel p-6"><Empty title="This could not be loaded" text={errorText(error)} action={<Button onClick={() => void retry()}>Try again</Button>} /></div> : <div className="space-y-4" role="status" aria-label="Loading"><Skeleton className="h-24" /><Skeleton className={height} /></div>;
  return <>{children(data)}</>;
}
