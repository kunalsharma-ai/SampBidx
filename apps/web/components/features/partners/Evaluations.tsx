"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, ClipboardCheck, X } from "lucide-react";
import { Badge, Button, Empty, PageHeader, Skeleton, Tabs } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { post } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { ReasonModal, useAct, useQuery } from "../ops/bits";
import { Failed } from "../ops/Work";
import { Avatar } from "../clients/bits";
import { ASPECTS, Stars, refreshPartners } from "./dialogs";
import { PartnerLink } from "./look";

export interface Evaluation { id: string; vendorId: string; vendor: { id: string; name: string; code: string; logoUrl: string | null }; order: string | null; quality: number | null; communication: number | null; compliance: number | null; feedback: number | null; comment: string | null; status: "PENDING" | "APPROVED" | "REJECTED"; createdAt: string; by: string | null; mine: boolean; decidedBy: string | null; decidedAt: string | null; decisionNote: string | null }
type Data = { canDecide: boolean; canWrite: boolean; waiting: number | null; items: Evaluation[] };
const LOOK = { PENDING: ["Waiting", "warn"], APPROVED: ["Approved", "ok"], REJECTED: ["Refused", "bad"] } as const;

/** Ratings of vendors by the people who worked with them. Only approved ones count for the score. */
export function EvaluationsPage() {
  const { q, set } = useQuery(); const { data: me } = useMe(); const tab = (["APPROVED", "REJECTED"].includes(q.status ?? "") ? q.status : "PENDING") as Evaluation["status"]; const may = canUse(me, "vendors") && canUse(me, "vendor_performance"); const { data: d, error, mutate } = useApi<Data>(may ? `/partners/evaluations?status=${tab}` : null);
  return <div className="desk-vendor"><PageHeader title="Vendor evaluations" subtitle="Ratings by the people who worked with a vendor. They count for the score once they are approved. Open a vendor to write one." />
    {me && !may ? <div className="desk-panel"><Empty icon={<ClipboardCheck className="size-7" />} title="Not available" text="A Super Admin can give you access under Roles & Permissions." /></div> : <>
      <div className="mb-4"><Tabs<Evaluation["status"]> value={tab} onChange={(v) => set({ status: v === "PENDING" ? undefined : v })} tabs={[{ key: "PENDING", label: <span className="flex items-center gap-2"><span>Waiting</span>{!!d?.waiting && <Badge tone="warn">{d.waiting}</Badge>}</span> }, { key: "APPROVED", label: "Approved" }, { key: "REJECTED", label: "Refused" }]} /></div>
      {error && !d ? <Failed e={error} /> : !d ? <Skeleton className="h-72" /> : !d.items.length ? <div className="desk-panel"><Empty icon={<ClipboardCheck className="size-7" />} title={tab === "PENDING" ? "Nothing waits for a decision" : "No evaluations here"} text="Ratings are written on the page of a vendor." /></div> : <EvaluationList items={d.items} canDecide={d.canDecide} onDone={() => mutate()} />}</>}</div>;
}
export function EvaluationList({ items, canDecide, onDone, plain }: { items: Evaluation[]; canDecide: boolean; onDone: () => unknown; /** Inside the page of one vendor */ plain?: boolean }) {
  const { act, busy } = useAct(); const [no, setNo] = useState<Evaluation | null>(null);
  return <><ul className={plain ? "divide-y" : "grid gap-4 lg:grid-cols-2"}><AnimatePresence initial={false}>{items.map((e) => <motion.li key={e.id} layout initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0, x: 40 }} className={plain ? "py-4 first:pt-0" : "desk-panel p-5"}>
    <div className="flex items-start gap-3">{!plain && <Avatar name={e.vendor.name} logo={e.vendor.logoUrl} className="size-11 text-sm" />}<div className="min-w-0 flex-1">{!plain && <PartnerLink side="vendors" id={e.vendorId} className="block break-words font-extrabold">{e.vendor.name}</PartnerLink>}<span className="text-xs muted" data-no-translate>{[e.order, e.by, fmtDateTime(e.createdAt)].filter(Boolean).join(" · ")}</span></div><Badge tone={LOOK[e.status][1]}>{LOOK[e.status][0]}</Badge></div>
    <dl className={`mt-3 grid gap-x-6 gap-y-1.5 text-sm ${plain ? "" : "sm:grid-cols-2"}`}>{ASPECTS.filter(([k]) => e[k]).map(([k, l]) => <div key={k} className="flex items-center justify-between gap-3"><dt className="muted">{l}</dt><dd><Stars label={l} value={e[k]} /></dd></div>)}</dl>
    {e.comment && <p className="mt-3 whitespace-pre-wrap break-words rounded-xl bg-(--surface-2) p-3 text-sm" data-no-translate>{e.comment}</p>}
    {e.decidedBy && <p className="mt-2 text-xs muted"><span>{e.status === "APPROVED" ? "Approved by" : "Refused by"}</span> <span data-no-translate>{e.decidedBy}, {fmtDateTime(e.decidedAt)}{e.decisionNote ? `: ${e.decisionNote}` : ""}</span></p>}
    {canDecide && e.status === "PENDING" && <div className="mt-4 flex gap-2"><Button size="sm" loading={busy === e.id} icon={<Check className="size-4" />} onClick={() => act(e.id, async () => { await post(`/partners/evaluations/${e.id}/decide`, { approve: true }); await onDone(); await refreshPartners(); }, "Approved. It counts for the score now.")}>Approve</Button><Button size="sm" variant="outline" icon={<X className="size-4" />} onClick={() => setNo(e)}>Refuse</Button></div>}</motion.li>)}</AnimatePresence></ul>
    {no && <ReasonModal title="Refuse this evaluation" text="The author sees your reason. The rating does not count." confirm="Refuse" danger onClose={() => setNo(null)} onSave={async (note) => { await post(`/partners/evaluations/${no.id}/decide`, { approve: false, note }); setNo(null); await onDone(); await refreshPartners(); }} />}</>;
}
