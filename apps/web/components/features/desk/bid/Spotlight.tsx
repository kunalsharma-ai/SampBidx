"use client";
import { Who } from "@/components/ui/Avatar";
import { ReactNode, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { ArrowRight, BellRing, CheckCheck, Flame, Gem, Hourglass, Inbox, Send, Siren, UserRound } from "lucide-react";
import { Skeleton } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { cx, fmtDateTime, fmtMoney, timeAgo } from "@/lib/format";
import { countryNames, PriorityBadge } from "../../ops/bits";
import { Failed } from "../../ops/Work";
import { CountryFlag } from "@/components/ui/CountryFlag";
import { shortMoney } from "./visuals";
import type { Row, Show, Summary } from "./types";
import { CompanyMark } from "@/components/features/logos/Mark";

type Card = Row & { reason: string | null };
type Group = { key: string; metric: string | null; total: number; items: Card[] };
const META: Record<string, { label: string; icon: ReactNode; tone: string; empty: string; next: Record<string, string> }> = {
  attention: { label: "Needs attention", icon: <Siren className="size-4" />, tone: "#be123c", empty: "Nothing needs you right now", next: { metric: "attention", sort: "dueAt", dir: "asc" } },
  priority: { label: "High priority", icon: <Flame className="size-4" />, tone: "#ea580c", empty: "No open bid has a high priority", next: { metric: "high_priority", sort: "priority", dir: "desc" } },
  recent: { label: "Just received", icon: <Inbox className="size-4" />, tone: "#2563eb", empty: "No bids yet", next: { sort: "receivedAt", dir: "desc" } },
  value: { label: "High value", icon: <Gem className="size-4" />, tone: "#a21caf", empty: "No open bid has a value yet", next: { metric: "pending", sort: "value", dir: "desc" } },
  waiting: { label: "Waiting for an answer", icon: <Hourglass className="size-4" />, tone: "#0e7490", empty: "Nobody owes you an answer", next: { metric: "waiting_update" } },
  submitted: { label: "Just submitted", icon: <Send className="size-4" />, tone: "#0f766e", empty: "No bid has been submitted yet", next: { metric: "submitted", sort: "submittedAt", dir: "desc" } },
};

/** The bids that matter now, one group at a time, so the page stays calm. */
export function Spotlight({ base, query, value, show }: { base: string; query: string; value: Summary["value"]; show: Show }) {
  const { data, error } = useApi<Group[]>(`/desk/bids/spotlight?${query}`, { refreshInterval: 60_000 }); const [tab, setTab] = useState("attention");
  const keys = Object.keys(META).filter((k) => (k === "value" ? value : !data || data.some((g) => g.key === k))); const g = data?.find((x) => x.key === tab); const m = META[tab];
  return (
    <section className="desk-panel flex min-w-0 flex-col p-5" aria-label="Priority and important bids">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2"><h2 className="flex items-center gap-2.5 text-lg font-extrabold tracking-tight"><span className="grid size-9 place-items-center rounded-xl bid-icon" style={{ ["--tone" as string]: "#a21caf" }}><BellRing className="size-[18px]" /></span>Bids that matter now</h2><button type="button" className="inline-flex items-center gap-1 text-sm font-bold text-(--d1) hover:underline" onClick={() => show(m.next)}>Show all<ArrowRight className="size-4 rtl:rotate-180" /></button></div>
      <div role="tablist" className="mb-4 flex flex-wrap gap-2">{keys.map((k) => { const n = data?.find((x) => x.key === k); return <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setTab(k)} className={cx("relative inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors", tab === k ? "text-white" : "bg-(--surface-2) muted hover:text-(--text)")}>{tab === k && <motion.span layoutId="bid-spot" className="absolute inset-0 rounded-full" style={{ background: `color-mix(in oklab, ${META[k].tone} 88%, #1e1b4b)` }} transition={{ type: "spring", stiffness: 420, damping: 34 }} />}<span className="relative inline-flex items-center gap-1.5">{META[k].icon}<span>{META[k].label}</span>{(k === "attention" || k === "priority" || k === "waiting") && !!n?.total && <b className="tabular-nums">{n.total}</b>}</span></button>; })}</div>
      {error && !data ? <Failed e={error} /> : !data ? <div className="grid gap-3 md:grid-cols-2">{[1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-40" />)}</div> :
        <motion.div key={tab} role="tabpanel" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }} className="grid flex-1 content-start gap-3 md:grid-cols-2">
          {tab === "value" ? value?.top.map((b, i) => <Link key={b.id} href={`${base}/bids/${b.bidId}`} className="bid-tile group flex min-w-0 items-center gap-3 rounded-2xl border bg-(--surface-solid) p-4" style={{ ["--tone" as string]: m.tone }}><span className="text-2xl font-black tabular-nums opacity-25">{i + 1}</span><span className="min-w-0 flex-1"><b className="line-clamp-2 text-sm leading-snug group-hover:underline" data-no-translate>{b.title}</b><span className="mt-0.5 block truncate text-xs muted" data-no-translate>{b.client ?? "–"}</span><span className="text-xs font-semibold" >{b.stage}</span></span><b className="shrink-0 text-lg tabular-nums">{shortMoney(b.value, value.currency)}</b></Link>)
            : g?.items.map((r) => <BidCard key={r.id} r={r} base={base} group={tab} tone={m.tone} />)}
          {(tab === "value" ? !value?.top.length : !g?.items.length) && <div className="col-span-full grid min-h-44 place-items-center rounded-2xl bg-(--surface-2) p-6 text-center"><div><CheckCheck className="mx-auto size-7 text-(--tat-ok)" /><p className="mt-2 text-sm font-semibold">{m.empty}</p></div></div>}
        </motion.div>}
    </section>
  );
}

function BidCard({ r, base, group, tone }: { r: Card; base: string; group: string; tone: string }) {
  const when = group === "recent" ? ["Received", r.receivedAt] : group === "submitted" ? ["Submitted", r.submittedAt] : group === "waiting" ? ["Waiting since", r.stageChangedAt] : r.dueAt ? ["Client deadline", r.dueAt] : ["Received", r.receivedAt]; const exact = when[0] === "Client deadline";
  return (
    <Link href={r.bidId ? `${base}/bids/${r.bidId}` : `${base}/rfqs/${r.id}`} style={{ ["--tone" as string]: tone }} className="bid-tile group relative flex min-w-0 flex-col overflow-hidden rounded-2xl border bg-(--surface-solid) p-4 ps-5">
      <span aria-hidden className="absolute inset-y-0 start-0 w-1" style={{ background: `linear-gradient(180deg, ${tone}, transparent)` }} />
      {r.reason && <span className="mb-2 inline-flex w-fit items-center gap-1.5 rounded-full px-2 py-0.5 text-[0.7rem] font-bold text-(--tat-bad)" style={{ background: "color-mix(in oklab, var(--tat-bad) 11%, transparent)" }}><Siren className="size-3" /><span>{r.reason}</span></span>}
      <span className="flex items-start gap-3"><CompanyMark name={r.client ?? r.title} className="size-9 text-xs" /><span className="min-w-0 flex-1"><b className="line-clamp-2 text-sm leading-snug group-hover:underline" data-no-translate>{r.title}</b><span className="mt-0.5 block truncate text-xs muted" data-no-translate>{r.client ?? r.ref}</span></span>{group !== "priority" && ["URGENT", "HIGH"].includes(r.priority) ? <PriorityBadge p={r.priority} /> : group === "priority" ? <PriorityBadge p={r.priority} /> : null}</span>
      <span className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs"><span className="font-semibold">{r.stageLabel}</span>{r.countries.length > 0 && <span className="inline-flex items-center gap-1" title={countryNames(r.countries)}>{r.countries.slice(0, 3).map((c) => <CountryFlag key={c} code={c} />)}{r.countries.length > 3 && <span className="muted">+{r.countries.length - 3}</span>}</span>}{r.value && <b className="ms-auto tabular-nums">{fmtMoney(r.value, r.currency ?? "USD")}</b>}</span>
      <span className="mt-auto flex flex-wrap items-center justify-between gap-x-2 gap-y-1 pt-3 text-xs muted"><span className="inline-flex min-w-0 items-center gap-1.5"><UserRound className="size-3.5 shrink-0" />{r.executive ? <Who name={r.executive} size={20} /> : <span>Unassigned</span>}</span><span className="shrink-0" title={fmtDateTime(when[1])}><span>{when[0]}</span> <span className="tabular-nums">{exact ? fmtDateTime(when[1]) : timeAgo(when[1])}</span></span></span>
    </Link>
  );
}
