"use client";
import Link from "next/link";
import { useState } from "react";
import { Award, Handshake, Send, Trophy, Undo2 } from "lucide-react";
import { EXT_STATE_LABEL, type ExtState, type VendorState } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { fmtMoney } from "@/lib/format";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { CompanyMark } from "../logos/Mark";
import { useAct } from "../ops/bits";
import { StateBadge } from "./kit";

interface Row { id: string; code: string; name: string; company: { id: string; name: string; logoUrl: string | null; country: string | null; specializations: string[] }; state: ExtState; closed: boolean; needsApproval: boolean; inviteId: string | null; sent: boolean; waiting: boolean; vendorState: VendorState | null; vendorStateLabel: string | null; quotation: { id: string; code: string | null; version: number; currency: string; total: string | number | null; at: string } | null; quoted: boolean; award: { id: string; ref: string; status: string } | null }
interface Data { id: string; ref: string; title: string; status: string; deadline: string; approve: boolean; canSend: boolean; canAward: boolean; items: Row[] }

/** On the page of a vendor request: which Vendor Workspaces have it, and the award. */
export function VendorWorkspaces({ requestId, reload }: { requestId: string; reload: () => Promise<unknown> }) {
  const { data: me } = useMe(), on = canUse(me, "vendor_workspaces"), { data: d, error, mutate } = useApi<Data>(on ? `/external/requests/${requestId}` : null, { refreshInterval: 60_000 }), { act, busy } = useAct(), toast = useToast(), [pick, setPick] = useState<string[]>([]), [note, setNote] = useState(""), [award, setAward] = useState<Row | null>(null), [back, setBack] = useState<Row | null>(null), [why, setWhy] = useState("");
  if (!on) return null; if (!d) return error ? <Empty title="The vendor workspaces could not be loaded" text={errorText(error)} /> : <Skeleton className="h-52" />;
  const fresh = async () => { await mutate(); await reload(); }, free = d.items.filter((x) => !x.closed && !x.sent && !x.waiting), selected = d.items.filter((x) => pick.includes(x.id)), waits = !d.approve && selected.some((x) => x.needsApproval);
  const send = () => act("send", async () => { const r = await post<{ sent: number; waiting: number }>(`/external/requests/${requestId}/send`, { workspaceIds: pick, note }); toast({ tone: "ok", text: [r.sent && `Sent to ${r.sent === 1 ? "1 workspace" : `${r.sent} workspaces`}`, r.waiting && `${r.waiting === 1 ? "1 request waits" : `${r.waiting} requests wait`} for a Bid Manager`].filter(Boolean).join(". ") || "Nothing new to send" }); setPick([]); setNote(""); await fresh(); });
  return (
    <section className="xw-panel overflow-hidden" aria-label="Vendor Workspaces">
      <header className="flex flex-wrap items-center gap-3 border-b p-5"><span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[linear-gradient(135deg,#053b38,#0b7f6c)] text-white"><Handshake className="size-5" /></span><div className="min-w-0 flex-1 basis-60"><h2 className="font-extrabold">Vendor Workspaces</h2><p className="text-sm muted">Send the request into the portals of vendors and award the project there. Vendors never see each other, the client or its price.</p></div>{canDo(me, "vendor_workspaces", "create") && <Link href={`${APP}/external/vendors/new`}><Button size="sm" variant="outline">Create Vendor Workspace</Button></Link>}</header>
      {!d.items.length ? <Empty title="No vendor has a workspace yet" text="Open a workspace for a vendor first. Links and e-mails work without one." /> : <ul className="divide-y">{d.items.map((x) => <li key={x.id} className="flex flex-wrap items-center gap-x-4 gap-y-2.5 px-5 py-4">
        {d.canSend && free.length > 0 && <input type="checkbox" className="size-4 accent-(--accent) disabled:invisible" aria-label={`Send to ${x.company.name}`} disabled={!free.includes(x)} checked={pick.includes(x.id)} onChange={(e) => setPick(e.target.checked ? [...pick, x.id] : pick.filter((i) => i !== x.id))} />}
        <CompanyMark id={x.company.id} name={x.company.name} logo={x.company.logoUrl} className="size-10" /><div className="min-w-0 flex-1 basis-48"><Link className="block break-words font-bold hover:text-(--accent)" data-no-translate href={`${APP}/external/vendors/${x.id}`}>{x.company.name}</Link><p className="text-xs muted" data-no-translate>{[x.code, x.quotation?.code, x.award?.ref].filter(Boolean).join(", ")}</p></div>
        {x.quotation?.total != null && <b className="tabular-nums" data-no-translate>{fmtMoney(x.quotation.total, x.quotation.currency)}</b>}
        {x.waiting ? <Badge tone="warn">Waiting for approval</Badge> : x.vendorStateLabel ? <Badge tone={["APPROVED", "AWARDED", "SUBMITTED", "REVISED"].includes(x.vendorState!) ? "ok" : ["REJECTED", "DECLINED"].includes(x.vendorState!) ? "bad" : "info"}>{x.vendorStateLabel}</Badge> : x.closed ? x.state === "ACTIVE" || x.state === "PENDING" ? <Badge>Not available</Badge> : <StateBadge state={x.state} label={EXT_STATE_LABEL[x.state]} /> : <Badge>Not sent</Badge>}
        {d.canAward && x.quotation && !x.award && !d.items.some((o) => o.award) && <Button size="sm" className="uppercase" icon={<Trophy className="size-4" />} onClick={() => setAward(x)}>Award project to vendor</Button>}{x.award && <><Badge tone={x.award.status === "ACKNOWLEDGED" ? "ok" : "warn"}>{x.award.status === "ACKNOWLEDGED" ? "Confirmed by the vendor" : "Waiting for confirmation"}</Badge>{d.canAward && <Button size="sm" variant="ghost" icon={<Undo2 className="size-4" />} onClick={() => setBack(x)}>Withdraw award</Button>}</>}
      </li>)}</ul>}
      {pick.length > 0 && <footer className="flex flex-wrap items-end gap-3 border-t bg-(--surface-2) p-5"><Field label="Note for the approval" optional className="min-w-0 flex-1 basis-60" hint={waits ? "A Bid Manager checks the request before the vendors get it" : "The vendors are told at once"}><Input value={note} maxLength={2000} onChange={(e) => setNote(e.target.value)} /></Field><Button loading={busy === "send"} icon={<Send className="size-4" />} onClick={() => void send()}>{waits ? "Ask for approval" : pick.length === 1 ? "Send to 1 workspace" : `Send to ${pick.length} workspaces`}</Button></footer>}
      {award && <AwardWindow x={award} d={d} onClose={() => setAward(null)} onDone={async () => { setAward(null); await fresh(); }} />}
      <Modal open={!!back} onClose={() => setBack(null)} title="Withdraw this award?" tone="#dc2626" footer={<><Button variant="ghost" onClick={() => setBack(null)}>Cancel</Button><Button variant="danger" loading={busy === "back"} disabled={why.trim().length < 3} onClick={() => void act("back", async () => { await post(`/external/awards/${back!.award!.id}/withdraw`, { reason: why }); setBack(null); setWhy(""); await fresh(); }, "Withdrawn. The vendor has been told.")}>Withdraw award</Button></>}><div className="space-y-4"><p className="text-sm">The vendor is told that the award was withdrawn. The history stays, and you can award the project again.</p><Field label="Reason" required hint="Only your team sees it"><Textarea rows={3} maxLength={1000} value={why} onChange={(e) => setWhy(e.target.value)} /></Field></div></Modal>
    </section>
  );
}

function AwardWindow({ x, d, onClose, onDone }: { x: Row; d: Data; onClose: () => void; onDone: () => Promise<void> }) {
  const [f, setF] = useState({ reason: "", terms: "", instructions: "", startAt: "", deliveryAt: "" }), [sure, setSure] = useState<string | null>(null), [busy, setBusy] = useState(false), toast = useToast(), set = (p: Partial<typeof f>) => setF((o) => ({ ...o, ...p }));
  const save = async (confirm: boolean) => { setBusy(true); try { await post(`/external/invites/${x.inviteId}/award`, { ...f, startAt: f.startAt || null, deliveryAt: f.deliveryAt || null, quoteId: x.quotation!.id, confirm }); toast({ tone: "ok", text: "Awarded. The vendor has been told." }); await onDone(); } catch (e) { const b = (e as { body?: { confirm?: boolean } }).body; if (b?.confirm) setSure(errorText(e)); else toast({ tone: "bad", text: errorText(e) }); setBusy(false); } };
  return (
    <Modal open wide onClose={onClose} icon={Award} title="Award project to vendor" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} icon={<Trophy className="size-4" />} onClick={() => void save(!!sure)}>{sure ? "Award it anyway" : "Award project"}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-wrap items-center gap-3 rounded-2xl bg-(--surface-2) p-4 sm:col-span-2"><CompanyMark id={x.company.id} name={x.company.name} logo={x.company.logoUrl} className="size-11" /><div className="min-w-0 flex-1 basis-48"><b className="block break-words" data-no-translate>{x.company.name}</b><span className="text-xs muted" data-no-translate>{d.ref}, {d.title}</span></div><div className="text-end"><b className="block text-lg tabular-nums" data-no-translate>{x.quotation!.total === null ? "—" : fmtMoney(x.quotation!.total, x.quotation!.currency)}</b><span className="text-xs muted" data-no-translate>{x.quotation!.code}</span></div></div>
        <Field label="Why this vendor?" className="sm:col-span-2" hint="Only your team sees it"><Textarea rows={2} className="!min-h-16" maxLength={2000} value={f.reason} onChange={(e) => set({ reason: e.target.value })} /></Field>
        <Field label="Agreed terms" className="sm:col-span-2" hint="The vendor reads this. Do not name the client."><Textarea rows={3} className="!min-h-20" maxLength={8000} value={f.terms} onChange={(e) => set({ terms: e.target.value })} /></Field><Field label="Instructions for the start" className="sm:col-span-2" hint="The vendor reads this"><Textarea rows={3} className="!min-h-20" maxLength={8000} value={f.instructions} onChange={(e) => set({ instructions: e.target.value })} /></Field>
        <Field label="Project start" optional><Input type="date" value={f.startAt} onChange={(e) => set({ startAt: e.target.value })} /></Field><Field label="Delivery" optional><Input type="date" value={f.deliveryAt} min={f.startAt || undefined} onChange={(e) => set({ deliveryAt: e.target.value })} /></Field>
        <p className="text-sm muted sm:col-span-2">The vendor gets the requirements, the accepted quotation and these terms, and confirms the project. The other quotations are kept and marked as not chosen.</p>{sure && <p role="alert" className="rounded-xl border border-(--warn) p-3 text-sm sm:col-span-2">{sure}</p>}
      </div>
    </Modal>
  );
}
