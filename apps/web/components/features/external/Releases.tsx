"use client";
import Link from "next/link";
import { useState } from "react";
import { BadgeCheck, Eye, FileCheck2, Send, Undo2 } from "lucide-react";
import { CLIENT_ANSWERS, countryByCode, RELEASE_STATES } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Modal, Select, Skeleton, Textarea, errorText } from "@/components/ui";
import { post } from "@/lib/api";
import { fmtDateTime, fmtMoney, fmtNumber, timeAgo } from "@/lib/format";
import { canDo, useApi, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { CompanyMark } from "../logos/Mark";
import { useAct, useQuery } from "../ops/bits";
import { Head } from "./kit";
import { QuotationSheet, type QuotationData } from "./QuotationSheet";

export type ReleaseState = keyof typeof RELEASE_STATES;
export interface Release { id: string; number: number; status: ReleaseState; statusLabel: string; note: string | null; requestedAt: string; requestedBy: string | null; decidedAt: string | null; decidedBy: string | null; decisionNote: string | null; firstViewedAt: string | null; response: keyof typeof CLIENT_ANSWERS | null; responseNote: string | null; respondedAt: string | null; respondedBy: string | null; validUntil: string | null }
interface Row extends Release { kind: "QUOTATION" | "VENDOR_RFQ"; kindLabel: string; bid: { id: string; ref: string; title: string }; request: { id: string; ref: string; title: string } | null; workspace: { name: string; code: string }; company: { id: string; name: string; logoUrl: string | null }; total: string | null; currency: string | null }
export const RELEASE_TONE: Record<ReleaseState, "ok" | "warn" | "bad" | "neutral"> = { PENDING: "warn", RELEASED: "ok", RETURNED: "bad", CANCELLED: "neutral", REPLACED: "neutral" };

/** The step between "prepared" and "the client or vendor sees it". */
export function Releases() {
  const { data: me } = useMe(), { q, set } = useQuery(), status = q.status ?? "PENDING", { data, error, mutate } = useApi<Row[]>(`/external/releases${status === "ALL" ? "" : `?status=${status}`}`, { refreshInterval: 60_000 }), [open, setOpen] = useState<string | null>(null), may = canDo(me, "external_release", "approve");
  return (
    <div className="space-y-5">
      <Head side="both" title="Approve and release" text="Quotations for clients and requests to vendors that a Bid Executive prepared. They leave the house only after your approval." />
      <div className="w-full sm:w-64"><Select aria-label="State" value={status} onChange={(e) => set({ status: e.target.value })}>{Object.entries(RELEASE_STATES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}<option value="ALL">Everything</option></Select></div>
      {!data ? error ? <Empty title="The list could not be loaded" text={errorText(error)} action={<Button onClick={() => void mutate()}>Try again</Button>} /> : <Skeleton className="h-72" /> : !data.length ? <div className="xw-panel p-6"><Empty icon={<BadgeCheck />} title={status === "PENDING" ? "Nothing waits for approval" : "Nothing here"} text={status === "PENDING" ? "Prepared quotations and vendor requests appear here." : undefined} /></div>
        : <ul className="space-y-3">{data.map((r) => <li key={r.id} className="xw-panel flex flex-wrap items-center gap-x-5 gap-y-3 p-4 sm:p-5"><CompanyMark id={r.company.id} name={r.company.name} logo={r.company.logoUrl} className="size-11" /><div className="min-w-0 flex-1 basis-64"><p className="text-xs muted">{r.kindLabel}</p><h2 className="break-words font-extrabold"><span data-no-translate>{r.company.name}</span></h2><p className="text-sm"><Link className="font-semibold text-(--accent) hover:underline" data-no-translate href={r.request ? `${APP}/vendors/quotations/${r.request.id}` : `${APP}/bids/${r.bid.id}`}>{r.request?.ref ?? r.bid.ref}</Link> <span data-no-translate>{r.request?.title ?? r.bid.title}</span></p><p className="mt-1 text-xs muted">Prepared by <span data-no-translate>{r.requestedBy}</span>, {timeAgo(r.requestedAt)}</p>{r.decisionNote && <p className="mt-1 text-xs" data-no-translate>{r.decisionNote}</p>}</div>{r.total && <b className="text-lg tabular-nums" data-no-translate>{fmtMoney(r.total, r.currency ?? "USD")}</b>}<Badge tone={RELEASE_TONE[r.status]}>{r.statusLabel}</Badge><Button size="sm" variant={r.status === "PENDING" && may ? "primary" : "outline"} icon={<Eye className="size-4" />} onClick={() => setOpen(r.id)}>{r.status === "PENDING" && may ? "Check and decide" : "Look at it"}</Button></li>)}</ul>}
      {open && <ReleaseWindow id={open} may={may} onClose={() => setOpen(null)} onDone={() => mutate()} />}
    </div>
  );
}

interface VendorData { title: string; brief: string; requirements: { country: string; sampleSize: number; audience?: string }[]; methodology: string | null; deliverables: string | null; timeline: string | null; deadline: string }
/** Shows exactly what the client or vendor will read, and takes the decision. */
export function ReleaseWindow({ id, may, onClose, onDone }: { id: string; may: boolean; onClose: () => void; onDone: () => Promise<unknown> }) {
  const { data: r, error } = useApi<Release & { kind: "QUOTATION" | "VENDOR_RFQ"; data: unknown }>(`/external/releases/${id}`), { act, busy } = useAct(), [back, setBack] = useState(false), [note, setNote] = useState(""), client = r?.kind === "QUOTATION", waits = r?.status === "PENDING" && may, v = r?.data as VendorData | undefined;
  const decide = (what: "approve" | "return") => act(what, async () => { await post(`/external/releases/${id}/${what}`, what === "return" ? { note } : {}); await onDone(); onClose(); }, what === "approve" ? (client ? "Released. The client has been told." : "Sent. The vendor has been told.") : "Sent back with your note");
  return (
    <Modal open wide onClose={onClose} icon={FileCheck2} title={client ? "What the client will read" : "What the vendor will read"} footer={waits ? back ? <><Button variant="ghost" onClick={() => setBack(false)}>Cancel</Button><Button variant="danger" icon={<Undo2 className="size-4" />} disabled={note.trim().length < 3} loading={busy === "return"} onClick={() => void decide("return")}>Send back</Button></> : <><Button variant="outline" icon={<Undo2 className="size-4" />} onClick={() => setBack(true)}>Send back</Button><Button icon={<Send className="size-4" />} loading={busy === "approve"} onClick={() => void decide("approve")}>{client ? "Approve and release" : "Approve and send"}</Button></> : <Button variant="outline" onClick={onClose}>Close</Button>}>
      {!r ? error ? <Empty title="This cannot be opened" text={errorText(error)} /> : <Skeleton className="h-72" /> : <div className="space-y-5">
        {back && <Field label="What should change?" required><Textarea autoFocus rows={3} maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>}
        {r.note && !client && <p className="rounded-2xl bg-(--surface-2) p-4 text-sm"><b>Note of <span data-no-translate>{r.requestedBy}</span></b><span className="mt-1 block whitespace-pre-line" data-no-translate>{r.note}</span></p>}
        {client ? <><h3 className="text-xl font-extrabold" data-no-translate>{(r.data as QuotationData).title}</h3><QuotationSheet d={r.data as QuotationData} /></> : v && <div className="space-y-5 text-sm"><h3 className="text-xl font-extrabold" data-no-translate>{v.title}</h3><p>Answer needed by <b>{fmtDateTime(v.deadline)}</b></p><p className="whitespace-pre-line break-words" data-no-translate>{v.brief}</p><ul className="divide-y rounded-2xl border">{v.requirements?.map((x) => <li key={x.country} className="flex flex-wrap justify-between gap-2 px-4 py-3"><b>{countryByCode(x.country)?.name ?? x.country}</b><span className="tabular-nums">{fmtNumber(Number(x.sampleSize))} <span>interviews</span></span></li>)}</ul>{([["Methodology", v.methodology], ["Deliverables", v.deliverables], ["Timeline", v.timeline]] as const).filter(([, x]) => x).map(([l, x]) => <section key={l}><h4 className="font-extrabold">{l}</h4><p className="mt-1 whitespace-pre-line break-words" data-no-translate>{x}</p></section>)}</div>}
      </div>}
    </Modal>
  );
}
