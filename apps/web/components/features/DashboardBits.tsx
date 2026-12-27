"use client";
import Link from "next/link";
import { ReactNode } from "react";
import { motion } from "motion/react";
import { CalendarClock, Clock } from "lucide-react";
import { AnimatedNumber, Empty, Item } from "@/components/ui";
import { cx, fmtDate, timeAgo } from "@/lib/format";

export type Converted = { base: string; total: string; missing: string[]; ratesAsOf: string | null; complete: boolean };
export type Dash = {
  level: string;
  rfqs: { total: number; new: number; underEvaluation: number; inProgress: number; quoted: number; awaitingQuotation: number };
  bids: { total: number; active: number; drafts: number; prepared: number; awaitingApproval: number; approved: number; submitted: number; negotiation: number; won: number; partiallyWon: number; lost: number; onHold: number; noBid: number; expired: number; winRate: number | null };
  values: { quoted: Record<string, string>; pipeline: Record<string, string>; awarded: Record<string, string>; expectedProfit: Record<string, string> | null } | null;
  converted?: { base: string; quoted: Converted; pipeline: Converted; awarded: Converted; expectedProfit: Converted | null } | null;
  statusCounts: { status: string; label: string; count: number }[];
  categories: { category: string; count: number; won: number }[];
  monthly: { month: string; created: number; won: number; lost: number; submitted: number }[];
  topClients: { id: string; name: string; bids: number; won: number }[];
  deadlines: { kind: string; id: string; ref: string; title: string; dueAt: string; overdue: boolean }[];
  recentActivity: { at: string; ref: string; title: string; bidId: string; toLabel: string; by: string; note: string | null }[];
};

export const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString(undefined, { month: "short" });
export const firstMoney = (m?: Record<string, string> | null) => { const e = Object.entries(m ?? {}); return e.length ? { cur: e[0][0], val: Number(e[0][1]), more: e.length - 1 } : null; };

export function Kpi({ label, value, icon, sub, tone = "var(--accent)", decimals = 0, prefix = "", suffix = "", className, href }: { label: string; /** null: there is nothing to measure yet */ value: number | null; icon?: ReactNode; sub?: ReactNode; tone?: string; decimals?: number; prefix?: string; suffix?: string; className?: string; href?: string }) {
  const inner = (
    <motion.div whileHover={{ y: -3 }} className={cx("card relative h-full overflow-hidden p-5", className)}>
      <div className="absolute -right-8 -top-8 size-28 rounded-full opacity-15 blur-2xl" style={{ background: tone }} />
      <div className="flex items-center justify-between"><span className="text-sm font-semibold leading-tight muted">{label}</span>{icon && <span className="grid size-9 place-items-center rounded-xl" style={{ background: `color-mix(in oklab, ${tone} 14%, transparent)`, color: tone }}>{icon}</span>}</div>
      <div className="mt-2 text-2xl font-extrabold tracking-tight 2xl:text-3xl">{value === null ? "–" : <AnimatedNumber value={value} decimals={decimals} prefix={prefix} suffix={suffix} />}</div>
      {sub && <div className="mt-1 text-xs muted">{sub}</div>}
    </motion.div>
  );
  return <Item className="h-full">{href ? <Link href={href} className="block h-full">{inner}</Link> : inner}</Item>;
}

export function Deadlines({ items, base }: { items: Dash["deadlines"]; base: string }) {
  if (!items.length) return <Empty icon={<CalendarClock className="size-6" />} title="No deadlines in the next 14 days" />;
  return (
    <ul className="space-y-1.5">{items.map((d) => (
      <li key={d.kind + d.id}><Link href={`${base}/${d.kind === "rfq" ? "rfqs" : "bids"}/${d.id}`} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-(--surface-2)">
        <span className={cx("grid size-9 shrink-0 place-items-center rounded-lg text-[0.65rem] font-extrabold leading-tight", d.overdue ? "bg-[color-mix(in_oklab,var(--bad)_15%,transparent)] text-(--bad)" : "bg-(--surface-2)")}>{new Date(d.dueAt).toLocaleDateString(undefined, { day: "2-digit" })}<br />{new Date(d.dueAt).toLocaleDateString(undefined, { month: "short" })}</span>
        <span className="min-w-0 flex-1"><span className="block truncate text-sm font-semibold">{d.title}</span><span className="text-xs muted">{d.ref} · {d.overdue ? "overdue" : `due ${fmtDate(d.dueAt)}`}</span></span>
      </Link></li>
    ))}</ul>
  );
}

export function Feed({ items, base }: { items: Dash["recentActivity"]; base: string }) {
  if (!items.length) return <Empty icon={<Clock className="size-6" />} title="No bid activity yet" />;
  return (
    <ol className="space-y-3">{items.map((a, i) => (
      <li key={i} className="flex gap-3 text-sm"><span className="mt-1.5 size-2 shrink-0 rounded-full bg-(--accent)" /><span className="min-w-0 flex-1"><Link href={`${base}/bids/${a.bidId}`} className="font-semibold hover:text-(--accent)">{a.ref}</Link> moved to <b>{a.toLabel}</b><span className="block truncate text-xs muted">{a.by} · {a.title}{a.note ? ` · ${a.note}` : ""}</span></span><span className="shrink-0 text-xs muted">{timeAgo(a.at)}</span></li>
    ))}</ol>
  );
}

export function Panel({ title, children, className, action }: { title: ReactNode; children: ReactNode; className?: string; action?: ReactNode }) {
  return <Item className={cx("h-full", className)}><div className="card @container h-full p-5"><div className="mb-4 flex flex-wrap items-center justify-between gap-x-3 gap-y-2"><h3 className="panel-title min-w-0">{title}</h3>{action && <div className="shrink-0">{action}</div>}</div>{children}</div></Item>;
}
