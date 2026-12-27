"use client";
import { useRef, type CSSProperties, type PointerEvent } from "react";
import { motion } from "motion/react";
import { AlarmClock, ArrowDownRight, ArrowUpRight, Award, Banknote, CalendarClock, CheckCheck, CircleDollarSign, ClipboardList, Coins, FileInput, FileQuestion, FileText, FolderKanban, Gavel, Handshake, Hourglass, Inbox, MessageCircleReply, PackageCheck, PackageX, Percent, Receipt, Send, ShoppingCart, Timer, TriangleAlert, Truck, Wallet, X, type LucideIcon } from "lucide-react";
import { AnimatedNumber } from "@/components/ui";
import { fmtMoney } from "@/lib/format";
import { cx } from "@/lib/format";
import { shortMoney } from "../partners/look";
import { hoursText, type Kpi, type OnPick } from "./types";

const LOOK: Record<string, [LucideIcon, string]> = {
  awarded: [Award, "var(--v3)"], quoted: [FileText, "var(--v1)"], invoiced: [Receipt, "var(--v7)"], collected: [Wallet, "var(--v3)"], outstanding: [Hourglass, "var(--v2)"], received: [FileInput, "var(--v1)"], without_bid: [FileQuestion, "var(--v4)"], prepared: [ClipboardList, "var(--v7)"], submitted: [Send, "var(--v1)"], won: [Award, "var(--v3)"], lost: [X, "var(--v8)"], pending: [Hourglass, "var(--v4)"], awaiting: [CalendarClock, "var(--v4)"], negotiation: [Gavel, "var(--v7)"], ongoing: [FolderKanban, "var(--v1)"], completed: [CheckCheck, "var(--v3)"], winRate: [Percent, "var(--v3)"], responseRate: [MessageCircleReply, "var(--v1)"], averageBid: [Coins, "var(--v7)"], averageOrder: [CircleDollarSign, "var(--v3)"], collection: [Timer, "var(--v2)"],
  quotedValue: [FileText, "var(--v1)"], ordered: [ShoppingCart, "var(--v7)"], paid: [Wallet, "var(--v3)"], payable: [Hourglass, "var(--v2)"], sent: [Send, "var(--v1)"], waiting: [Inbox, "var(--v4)"], selected: [Handshake, "var(--v3)"], declined: [X, "var(--v8)"], issued: [ShoppingCart, "var(--v7)"], delayed: [TriangleAlert, "var(--v8)"], cancelled: [PackageX, "var(--v0)"], responseHours: [AlarmClock, "var(--v7)"], onTime: [Truck, "var(--v3)"], deliveryDays: [PackageCheck, "var(--v1)"], averageQuote: [Coins, "var(--v7)"],
};
export const figureText = (k: Pick<Kpi, "value" | "unit">, currency: string) => (k.value === null ? "–" : k.unit === "money" ? shortMoney(k.value, currency) : k.unit === "percent" ? `${k.value}%` : k.unit === "days" ? `${k.value} d` : k.unit === "hours" ? hoursText(k.value) : String(k.value));
export function Change({ v, good, className }: { v: number | null; good?: "up" | "down"; className?: string }) {
  if (v === null || v === 0) return null; const up = v > 0; const tone = !good ? "var(--muted)" : (good === "up") === up ? "var(--tat-ok)" : "var(--tat-bad)"; const I = up ? ArrowUpRight : ArrowDownRight; return <span className={cx("inline-flex items-center gap-0.5 text-xs font-bold tabular-nums", className)} style={{ color: tone }}><I aria-hidden className="size-3.5" />{up ? "+" : ""}{v}%</span>;
}
/** One figure with what it counts, its change, and the records behind it. */
export function KpiCard({ k, currency, onPick }: { k: Kpi; currency: string; onPick: OnPick }) {
  const [Icon, tone] = LOOK[k.key] ?? [Banknote, "var(--d1)"]; const ref = useRef<HTMLButtonElement>(null); const open = !!k.of && !!k.set && !!k.value;
  const tilt = (e: PointerEvent) => { const r = ref.current?.getBoundingClientRect(); if (!r || e.pointerType !== "mouse" || matchMedia("(prefers-reduced-motion: reduce)").matches) return; ref.current!.style.setProperty("--ry", `${((e.clientX - r.left) / r.width - 0.5) * 9}deg`); ref.current!.style.setProperty("--rx", `${-((e.clientY - r.top) / r.height - 0.5) * 9}deg`); }; const flat = () => { ref.current?.style.setProperty("--rx", "0deg"); ref.current?.style.setProperty("--ry", "0deg"); };
  const exact = k.unit === "money" && k.value !== null ? `${fmtMoney(k.value, currency)}${(k.money?.by.length ?? 0) > 1 || (k.money?.by[0] && k.money.by[0].currency !== currency) ? ` (${k.money!.by.map((x) => fmtMoney(x.amount, x.currency)).join(" + ")})` : ""}` : undefined;
  return <button ref={ref} type="button" disabled={!open} onClick={() => onPick({ of: k.of!, set: k.set!, title: k.label })} onPointerMove={tilt} onPointerLeave={flat} title={exact ?? k.def} className="p360-kpi" style={{ "--tone": tone } as CSSProperties}>
    <span className="flex items-start justify-between gap-2"><span className="p360-ico"><Icon aria-hidden className="size-[18px]" /></span><Change v={k.change} good={k.good} /></span>
    <span className={cx("mt-3 block truncate text-2xl font-extrabold leading-tight tracking-tight tabular-nums", k.value === null && "muted")}>{k.unit === "count" && k.value !== null ? <AnimatedNumber value={k.value} /> : figureText(k, currency)}</span><span className="mt-0.5 block text-xs font-bold leading-snug">{k.label}</span>
    <span className="mt-1 line-clamp-2 block text-[0.68rem] leading-snug muted">{k.value === null ? k.why ?? "No data for this choice" : k.unit === "money" && (k.money?.by.length ?? 0) > 1 ? <span data-no-translate>{k.money!.by.map((x) => fmtMoney(x.amount, x.currency)).join(" + ")}</span> : k.def}</span></button>;
}
export function KpiGrid({ list, currency, onPick }: { list: Kpi[]; currency: string; onPick: OnPick }) {
  return <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-5">{list.map((k, i) => <motion.div key={k.key} initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(0.35, i * 0.03) }} className="grid min-w-0"><KpiCard k={k} currency={currency} onPick={onPick} /></motion.div>)}</div>;
}
