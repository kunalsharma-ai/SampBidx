"use client";
import { useState } from "react";
import { Handshake, Check, Star, Undo2 } from "lucide-react";
import { OwnerPick } from "../performance/OwnerPick";
import { Button, Field, Modal, Select, Skeleton, Textarea } from "@/components/ui";
import { mutate as refresh } from "swr";
import { useApi } from "@/lib/hooks";
import { post, put } from "@/lib/api";
import { cx, fmtDate } from "@/lib/format";
import { useAct } from "../ops/bits";
import { ClassBadge, ICONS, toneColor, useClasses, type Side } from "./look";

/** After a change every list, badge and dashboard that shows classes is read again. */
export const refreshPartners = () => refresh((k) => typeof k === "string" && /^\/(partners|clients|desk\/vendors)/.test(k));
const Why = ({ value, onChange, hint = "Required. It stays in the history." }: { value: string; onChange: (v: string) => void; hint?: string }) => <Field label="Reason" hint={hint}><Textarea className="min-h-20" maxLength={500} value={value} onChange={(e) => onChange(e.target.value)} /></Field>;

/** Sets a class by hand, or returns the company to the rules. */
export function ClassDialog({ side, id, name, now, byHand, auto, onClose, onDone }: { side: Side; id: string; name: string; now: string | null; byHand: boolean; auto: string | null; onClose: () => void; onDone: () => unknown }) {
  const { list } = useClasses(side); const [key, setKey] = useState<string | null>(null); const [back, setBack] = useState(false); const [reason, setReason] = useState(""); const { act, busy } = useAct();
  const save = () => act("save", async () => { await put(`/partners/${side}/${id}/class`, { key: back ? null : key, reason }); await onDone(); await refreshPartners(); onClose(); }, back ? "The rules decide again" : "Classification changed");
  return <Modal open wide onClose={onClose} title={<><span>Classification of</span> <span data-no-translate>{name}</span></>} text="The rules decide by themselves. A class set here stays until somebody returns it to automatic." tone={side === "clients" ? "#4338ca" : "#0f766e"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy === "save"} disabled={(!key && !back) || reason.trim().length < 5} onClick={save}>Save</Button></>}><div className="space-y-5">
    {byHand && <button type="button" aria-pressed={back} onClick={() => { setBack(!back); setKey(null); }} className={cx("flex w-full items-center gap-3 rounded-2xl border p-3.5 text-start transition hover:border-(--accent)", back && "border-(--accent) ring-1 ring-(--accent)")}><Undo2 className="size-5 shrink-0 text-(--accent)" /><span className="flex-1"><b className="block text-sm">Return to automatic</b><span className="text-xs muted">The rules lead to:</span></span><ClassBadge side={side} of={{ classKey: auto, byHand: false }} size="sm" /></button>}
    <div role="radiogroup" className="grid gap-2 sm:grid-cols-2">{list.map((c) => { const I = ICONS[c.icon]; const on = key === c.key; return <button key={c.key} type="button" role="radio" aria-checked={on} disabled={byHand && now === c.key} onClick={() => { setKey(c.key); setBack(false); }} style={{ "--pick": toneColor(c.tone) } as React.CSSProperties} className={cx("flex items-start gap-3 rounded-2xl border p-3 text-start transition enabled:hover:border-(--pick) disabled:opacity-50", on && "border-(--pick) ring-1 ring-(--pick)")}><span className={cx("grid size-9 shrink-0 place-items-center rounded-xl", on ? "pick-solid" : "pick-tile")}>{on ? <Check className="size-4" /> : <I className="size-4" />}</span><span className="min-w-0"><b className="block text-sm">{c.label}</b><span className="block text-xs leading-snug muted">{c.description}</span></span></button>; })}</div>
    <Why value={reason} onChange={setReason} /></div></Modal>;
}
/** The Business Relationship Owner of a client, from the same directory as on every bid. */
export function OwnerDialog({ ids, now, onClose, onDone }: { ids: string[]; now?: string | null; onClose: () => void; onDone: () => unknown }) {
  const [who, setWho] = useState(now ?? ""); const [reason, setReason] = useState(""); const { act, busy } = useAct(); const must = !!now || ids.length > 1;
  return <Modal open onClose={onClose} title="Business Relationship Owner" text="Gets the credit for new bids of this client and hears about changes of its class. Bids that exist keep their owner." icon={Handshake} tone="#4338ca" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy === "o"} disabled={!who || who === now || (!!now && !reason.trim())} onClick={() => act("o", async () => { await post("/partners/clients/owner", { ids, ownerId: who, ...(reason.trim() ? { reason: reason.trim() } : {}) }); await onDone(); await refreshPartners(); onClose(); }, "Relationship Owner saved")}>Save</Button></>}><div className="space-y-4">{ids.length > 1 && <p className="text-sm"><b className="tabular-nums">{ids.length}</b> <span>clients selected</span></p>}<OwnerPick value={who} onChange={setWho} /><Why value={reason} onChange={setReason} hint={must ? "Needed when a client has an owner already" : "Optional"} /></div></Modal>;
}
export function AdjustDialog({ id, name, base, now, onClose, onDone }: { id: string; name: string; base: number; now: number; onClose: () => void; onDone: () => unknown }) {
  const [p, setP] = useState(now); const [reason, setReason] = useState(""); const { act, busy } = useAct(); const next = Math.max(0, Math.min(100, base + p));
  return <Modal open onClose={onClose} title={<><span>Adjust the score of</span> <span data-no-translate>{name}</span></>} text="For things the records cannot know. At most 20 points, always with a reason." tone="#0f766e" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy === "a"} disabled={p === now || reason.trim().length < 5} onClick={() => act("a", async () => { await put(`/partners/vendors/${id}/adjust`, { points: p, reason }); await onDone(); await refreshPartners(); onClose(); }, "Score adjusted")}>Save</Button></>}><div className="space-y-5">
    <div className="grid grid-cols-3 items-center rounded-2xl bg-(--surface-2) p-4 text-center">{([["From records", base], ["Adjustment", `${p > 0 ? "+" : ""}${p}`], ["New score", next]] as const).map(([l, v]) => <div key={l}><div className="text-2xl font-extrabold tabular-nums">{v}</div><div className="text-xs muted">{l}</div></div>)}</div>
    <input type="range" aria-label="Points" min={-20} max={20} step={1} value={p} onChange={(e) => setP(Number(e.target.value))} className="w-full accent-teal-600" /><Why value={reason} onChange={setReason} /></div></Modal>;
}

const ASPECTS = [["quality", "Quality of the work"], ["communication", "Communication"], ["compliance", "Compliance and data protection"], ["feedback", "Feedback of the client"]] as const;
export function Stars({ value, onChange, label }: { value: number | null; onChange?: (v: number | null) => void; label: string }) {
  if (!onChange) return <span role="img" aria-label={`${label}: ${value ?? "not rated"}`} className="inline-flex gap-0.5">{[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cx("size-4", value && n <= value ? "fill-amber-400 text-amber-500" : "text-(--border)")} />)}</span>;
  return <span role="radiogroup" aria-label={label} className="inline-flex gap-1">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of 5`} onClick={() => onChange(value === n ? null : n)} className="transition hover:scale-110"><Star className={cx("size-7", value && n <= value ? "fill-amber-400 text-amber-500" : "text-(--v0)")} /></button>)}</span>;
}
/** What somebody who worked with the vendor says about it. It counts once an authorised person approved it. */
export function EvaluateDialog({ id, name, onClose, onDone }: { id: string; name: string; onClose: () => void; onDone: () => unknown }) {
  const { data: orders } = useApi<{ id: string; ref: string; title: string | null; status: string; issuedAt: string }[]>(`/partners/vendors/${id}/orders`); const [order, setOrder] = useState(""); const [v, setV] = useState<Record<string, number | null>>({}); const [comment, setComment] = useState(""); const { act, busy } = useAct();
  return <Modal open onClose={onClose} title={<><span>Evaluate</span> <span data-no-translate>{name}</span></>} text="Rate only what you saw yourself. Points you leave empty are not counted." tone="#b45309" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy === "e"} disabled={!Object.values(v).some(Boolean)} onClick={() => act("e", async () => { const r = await post<{ status: string }>(`/partners/vendors/${id}/evaluations`, { orderId: order || null, ...v, comment: comment.trim() || null }); void r; await onDone(); await refreshPartners(); onClose(); }, "Evaluation saved")}>Save</Button></>}><div className="space-y-5">
    {!orders ? <Skeleton className="h-16" /> : <Field label="Project or order" optional><Select value={order} onChange={(e) => setOrder(e.target.value)}><option value="">The work in general</option>{orders.map((o) => <option key={o.id} value={o.id}>{`${o.ref}${o.title ? ` · ${o.title}` : ""} · ${fmtDate(o.issuedAt)}`}</option>)}</Select></Field>}
    <div className="divide-y rounded-2xl border">{ASPECTS.map(([k, l]) => <div key={k} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"><span className="text-sm font-semibold">{l}</span><Stars label={l} value={v[k] ?? null} onChange={(n) => setV({ ...v, [k]: n })} /></div>)}</div>
    <Field label="Comment" optional><Textarea maxLength={2000} value={comment} onChange={(e) => setComment(e.target.value)} /></Field></div></Modal>;
}
export { ASPECTS };
