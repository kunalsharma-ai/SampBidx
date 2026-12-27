"use client";
import { ReactNode, useState } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { Activity, ArrowRightLeft, BriefcaseBusiness, Calculator, Inbox, Send, ThumbsDown, Trophy, UserCheck } from "lucide-react";
import { Skeleton } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { cx, fmtDate, fmtDateTime, timeAgo } from "@/lib/format";
import { Failed } from "../../ops/Work";

type Item = { id: string; kind: string; what: string; at: string; by: string | null; detail: string | null; bid: { id: string; bidId: string | null; ref: string; title: string; client: string | null } };
const c = "size-3.5";
const KIND: Record<string, { label: string; icon: ReactNode; tone: string }> = {
  received: { label: "Received", icon: <Inbox className={c} />, tone: "#2563eb" }, assigned: { label: "Assigned", icon: <UserCheck className={c} />, tone: "#7c3aed" }, status: { label: "Status changes", icon: <ArrowRightLeft className={c} />, tone: "#475569" }, costing: { label: "Costings", icon: <Calculator className={c} />, tone: "#0e7490" },
  submitted: { label: "Submitted", icon: <Send className={c} />, tone: "#4f46e5" }, result: { label: "Won and lost", icon: <Trophy className={c} />, tone: "#047857" }, people: { label: "Team work", icon: <BriefcaseBusiness className={c} />, tone: "#b45309" },
};
const WHAT: Record<string, string> = {
  received: "Bid received", assigned: "Assigned to", status: "Moved to", costing: "Vendor costing received", costing_revised: "Vendor costing revised", submitted: "Quotation sent to the client", won: "Bid won", lost: "Bid lost",
  "rfq.updated": "Details updated", "rfq.reviewed": "Requirements reviewed", "rfq.files_added": "Files added", "rfq.clarification_resolved": "Question answered", "rfq.team_changed": "Team changed", "bid.remark": "Remark added", "bid.countries_saved": "Countries and sample updated", "bid.feasibility": "Feasibility updated", "bid.submitted_for_approval": "Sent for approval", "bid.approved": "Quotation approved", "bid.auto_approved": "Quotation approved",
  "bid.pricing_saved": "Pricing updated", "bid.client_negotiation": "Client negotiation noted", "costing.saved": "Cost sheet saved", "procurement.rfq_sent": "Vendors asked for costing", "procurement.vendors_selected": "Vendors selected",
};

/** What happened lately in the bids a person may open, newest first. */
export function Timeline({ base, query }: { base: string; query: string }) {
  const [kind, setKind] = useState(""); const { data, error } = useApi<Item[]>(`/desk/bids/activity?${query}${kind ? `&kind=${kind}` : ""}`, { refreshInterval: 45_000 }); const today = new Date().toDateString();
  return (
    <section className="desk-panel flex min-w-0 flex-col p-5" aria-label="Recent activity">
      <h2 className="mb-4 flex items-center gap-2.5 text-lg font-extrabold tracking-tight"><span className="grid size-9 place-items-center rounded-xl bid-icon" style={{ ["--tone" as string]: "#0e7490" }}><Activity className="size-[18px]" /></span>Recent activity</h2>
      <div className="mb-4 flex flex-wrap gap-1.5">{[["", "All"] as const, ...Object.entries(KIND).map(([k, v]) => [k, v.label] as const)].map(([k, l]) => <button key={k} type="button" aria-pressed={kind === k} aria-label={l} title={l} onClick={() => setKind(k)} className={cx("inline-flex h-7 items-center gap-1.5 rounded-full px-2.5 text-xs font-bold transition-colors", kind === k ? "bg-(--text) text-(--surface-solid)" : "bg-(--surface-2) muted hover:text-(--text)")}>{k ? KIND[k].icon : null}{(!k || kind === k) && <span>{l}</span>}</button>)}</div>
      {error && !data ? <Failed e={error} /> : !data ? <Skeleton className="h-80" /> : !data.length ? <div className="grid min-h-44 flex-1 place-items-center rounded-2xl bg-(--surface-2) p-6 text-center text-sm muted">Nothing here yet</div> :
        <ol className="scroll-thin -me-2 max-h-[32rem] flex-1 overflow-y-auto pe-2">{data.map((a, i) => { const k = KIND[a.kind]; const lost = a.what === "lost"; const day = new Date(a.at).toDateString(); const first = !i || new Date(data[i - 1].at).toDateString() !== day; return <li key={a.id}>
          {first && <div className="sticky top-0 z-10 bg-(--surface-solid) pb-2 pt-1 text-[0.7rem] font-bold uppercase tracking-wider muted">{day === today ? "Today" : fmtDate(a.at)}</div>}
          <motion.div initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(0.5, i * 0.03) }} className="relative flex gap-3 pb-4">{i < data.length - 1 && <span aria-hidden className="absolute bottom-0 start-[13px] top-7 w-px bg-(--border)" />}<span className="relative grid size-7 shrink-0 place-items-center rounded-full bid-icon" style={{ ["--tone" as string]: lost ? "#be123c" : k?.tone }}>{lost ? <ThumbsDown className={c} /> : k?.icon}</span>
            <div className="min-w-0 flex-1 text-sm"><div className="flex items-baseline justify-between gap-2"><span className="min-w-0"><span className="font-bold">{WHAT[a.what] ?? "Updated"}</span>{a.detail && (a.kind === "status" ? <> <span className="font-bold">{a.detail}</span></> : <> <span data-no-translate>{a.kind === "costing" ? `· ${a.detail}` : a.detail}</span></>)}</span><time dateTime={a.at} title={fmtDateTime(a.at)} className="shrink-0 text-xs tabular-nums muted">{timeAgo(a.at)}</time></div><Link href={a.bid.bidId ? `${base}/bids/${a.bid.bidId}` : `${base}/rfqs/${a.bid.id}`} className="block truncate hover:text-(--d1) hover:underline" data-no-translate>{a.bid.title}</Link><div className="truncate text-xs muted" data-no-translate>{[a.bid.client ?? a.bid.ref, a.by].filter(Boolean).join(" · ")}</div></div></motion.div></li>; })}</ol>}
    </section>
  );
}
