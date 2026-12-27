"use client";
import Link from "next/link";
import { useState } from "react";
import { Eye, Globe2, Send } from "lucide-react";
import { CLIENT_ANSWERS, EXT_STATE_LABEL, type ExtState } from "@sampbidx/core";
import { Badge, Button, Field, Modal, Textarea } from "@/components/ui";
import { post } from "@/lib/api";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { useAct } from "../ops/bits";
import { StateBadge } from "./kit";
import { RELEASE_TONE, ReleaseWindow, type Release } from "./Releases";

interface Data { workspace: { id: string; name: string; code: string; state: ExtState; needsApproval: boolean } | null; client: string; clientId: string; direct?: boolean; items: Release[]; canPrepare: boolean; why?: string | null }

/** On the page of a bid: the quotation in the Client Workspace, who released it and what the client answered. */
export function BidRelease({ bidId, stamp, reload }: { bidId: string; /** Changes when the bid changes */ stamp: string; reload: () => unknown }) {
  const { data: me } = useMe(), on = canUse(me, "external_release") && canUse(me, "client_workspaces"), { data: d, mutate } = useApi<Data>(on ? `/external/bids/${bidId}?s=${encodeURIComponent(stamp)}` : null), [ask, setAsk] = useState(false), [open, setOpen] = useState<string | null>(null), { act, busy } = useAct(), [f, setF] = useState({ note: "", deliverables: "", assumptions: "", exclusions: "" });
  if (!d || (!d.workspace && !canDo(me, "client_workspaces", "create"))) return null; const w = d.workspace, last = d.items[0], text = (k: keyof typeof f, label: string, hint?: string) => <Field label={label} optional hint={hint}><Textarea rows={2} className="!min-h-16" maxLength={4000} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></Field>;
  const send = () => act("send", async () => { await post(`/external/bids/${bidId}/release`, f); setAsk(false); setF({ note: "", deliverables: "", assumptions: "", exclusions: "" }); await mutate(); await reload(); }, d.direct ? "Released. The client has been told." : "Prepared. A Bid Manager has been asked to release it.");
  return (
    <section className="xw-panel mb-5 p-4 sm:p-5" aria-label="Client Workspace">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3"><span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[linear-gradient(135deg,#0b1b57,#1f49d6)] text-white"><Globe2 className="size-5" /></span>
        <div className="min-w-0 flex-1 basis-64"><h2 className="font-extrabold">Client Workspace</h2>{!w ? <p className="text-sm muted"><b className="text-(--text)" data-no-translate>{d.client}</b> <span>has no workspace yet.</span></p> : last ? <p className="text-sm"><Badge tone={RELEASE_TONE[last.status]}>{last.statusLabel}</Badge> <span className="muted">Version {last.number}, {last.response ? <span><b className="text-(--text)">{CLIENT_ANSWERS[last.response]}</b> <span>by</span> <span data-no-translate>{last.respondedBy}</span>, {fmtDateTime(last.respondedAt)}</span> : last.status === "RELEASED" ? last.firstViewedAt ? `opened by the client ${timeAgo(last.firstViewedAt)}` : "not opened by the client yet" : <span>prepared by <span data-no-translate>{last.requestedBy}</span> {timeAgo(last.requestedAt)}</span>}</span></p> : <p className="text-sm muted">{d.canPrepare ? "The approved quotation can be released to the client here." : d.why ?? "No quotation was released yet."}</p>}{last?.responseNote && <p className="mt-1 break-words text-sm" data-no-translate>{last.responseNote}</p>}{last?.status === "RETURNED" && last.decisionNote && <p className="mt-1 break-words text-sm"><b>To change</b>: <span data-no-translate>{last.decisionNote}</span></p>}</div>
        <div className="flex flex-wrap items-center gap-2">{!w ? <Link href={`${APP}/external/clients/new`}><Button size="sm" variant="outline">Create Client Workspace</Button></Link> : <>{w.state !== "ACTIVE" && <StateBadge state={w.state} label={EXT_STATE_LABEL[w.state]} />}{last && <Button size="sm" variant="outline" icon={<Eye className="size-4" />} onClick={() => setOpen(last.id)}>{last.status === "PENDING" && canDo(me, "external_release", "approve") ? "Check and decide" : "Look at it"}</Button>}{d.canPrepare && <Button size="sm" icon={<Send className="size-4" />} onClick={() => setAsk(true)}>{d.direct ? "Release to client" : "Prepare for release"}</Button>}<Link className="text-sm font-bold text-(--accent) hover:underline" href={`${APP}/external/clients/${w.id}`}>Open workspace</Link></>}</div></div>
      <Modal open={ask} onClose={() => setAsk(false)} title={d.direct ? "Release the quotation to the client" : "Prepare the quotation for the client"} text={d.direct ? "The client is told at once and can answer it in the workspace." : "A Bid Manager checks it before the client can see it."} footer={<><Button variant="ghost" onClick={() => setAsk(false)}>Cancel</Button><Button loading={busy === "send"} icon={<Send className="size-4" />} onClick={() => void send()}>{d.direct ? "Release now" : "Ask for approval"}</Button></>}><div className="space-y-4"><p className="text-sm muted">Prices, texts and terms come from the approved quotation. Costs, margins and vendors are never part of it.</p>{text("note", "Message to the client")}{text("deliverables", "Deliverables")}{text("assumptions", "Assumptions")}{text("exclusions", "Exclusions")}</div></Modal>
      {open && <ReleaseWindow id={open} may={canDo(me, "external_release", "approve")} onClose={() => setOpen(null)} onDone={async () => { await mutate(); await reload(); }} />}
    </section>
  );
}
