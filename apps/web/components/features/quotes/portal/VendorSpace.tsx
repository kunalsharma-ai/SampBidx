"use client";
import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, CircleHelp, Clock3, Copy, MessageSquare, PencilLine, Receipt, Send, Truck, XCircle } from "lucide-react";
import { answerTotals } from "@sampbidx/core";
import { Notice } from "./Notice";
import { PO_TONE, human } from "@/components/features/Procurement";
import { Badge, Button, DropZone, Empty, Field, Input, PickedFiles, Skeleton, Tabs, Textarea, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { fmtDate, fmtDateTime, fmtMoney } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { uploadFiles, type UploadedFile } from "@/lib/upload";
import { answerOf, type Order, type VendorView } from "./answer";
import { AnswerSheet, cname, QuotationForm, RequestFacts } from "./QuotationForm";

type Run = (f: () => Promise<unknown>, ok: string) => Promise<boolean>;
const Tick = () => <svg aria-hidden viewBox="0 0 64 64" className="vq-tick size-20"><motion.circle cx="32" cy="32" r="30" fill="var(--ok)" initial={{ scale: 0.3, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 17 }} style={{ transformOrigin: "50% 50%" }} /><path d="M19 33.5 28.5 43 46 23.5" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" strokeLinejoin="round" /></svg>;

function Messages({ d, base, run }: { d: VendorView; base: string; run: Run }) {
  const [note, setNote] = useState(""); const [busy, setBusy] = useState(false);
  const says = (n: VendorView["negotiation"][number]) => ({ ORIGINAL: "Quotation sent", REVISED: "Revised quotation sent", REVISION: "Asks for a revision", REVISION_WANTED: "Would like to change the quotation" })[n.kind];
  return (
    <div className="space-y-4">
      {!d.negotiation.length && <p className="text-sm muted">No messages yet. Ask anything about this request. Only you and {d.organisation} can read it.</p>}
      <ul className="space-y-3">{d.negotiation.map((n) => <li key={n.id} className={`w-fit max-w-[min(100%,36rem)] rounded-2xl px-4 py-3 text-sm ${n.byVendor ? "ms-auto bg-(--accent) text-white" : "border bg-(--surface-2)"}`}><p className="text-xs font-bold">{n.byVendor ? "You" : <span data-no-translate>{d.organisation}</span>}{says(n) && <span className="font-semibold"> · <span>{says(n)}</span></span>}</p>{n.amount != null && <p className="mt-1 font-bold">{fmtMoney(n.amount, n.currency ?? "USD")}{n.country ? `, ${cname(n.country)}` : ""}</p>}{n.note && <p className="mt-1 whitespace-pre-line break-words" data-no-translate>{n.note}</p>}<p className={`mt-1 text-xs ${n.byVendor ? "text-white/85" : "muted"}`}>{fmtDateTime(n.createdAt)}</p></li>)}</ul>
      <Field label="Your question or message"><Textarea rows={3} className="!min-h-20" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      <Button loading={busy} disabled={note.trim().length < 2} icon={<Send className="size-4" />} onClick={async () => { setBusy(true); if (await run(() => post(`${base}/message`, { note }), "Sent. The buyer has been told.")) setNote(""); setBusy(false); }}>Send message</Button>
    </div>
  );
}

function Versions({ d }: { d: VendorView }) {
  const [open, setOpen] = useState<string | null>(null); const needs = d.rfq.requirements;
  return <ul className="divide-y rounded-2xl border">{d.quotes.map((q) => { const a = answerOf(q); return <li key={q.id}><button type="button" aria-expanded={open === q.id} className="flex w-full flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 text-start text-sm" onClick={() => setOpen(open === q.id ? null : q.id)}><b>Version {q.version}</b><span className="muted">{fmtDateTime(q.createdAt)}</span><span className="flex-1" /><b data-no-translate>{fmtMoney(answerTotals(a, needs, d.form).total, a.currency)}</b><ChevronDown className={`size-4 transition-transform ${open === q.id ? "rotate-180" : ""}`} /></button><AnimatePresence initial={false}>{open === q.id && <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="overflow-hidden"><div className="border-t p-4 sm:p-5"><AnswerSheet a={a} needs={needs} form={d.form} files={q.attachments} /></div></motion.div>}</AnimatePresence></li>; })}</ul>;
}

/** After sending: the number, the time and what happens next. */
function Sent({ d, base, fresh, run }: { d: VendorView; base: string; fresh: boolean; run: Run }) {
  const q = d.quotes[0]; const [ask, setAsk] = useState(false); const [note, setNote] = useState(""); const toast = useToast(); const chosen = d.invite.status === "SELECTED", other = d.invite.status === "NOT_SELECTED";
  return (
    <div className="space-y-5">
      <section className="vq-panel p-6 shadow-(--shadow) sm:p-8"><div className="flex flex-wrap items-center gap-6">{fresh ? <Tick /> : null}<div className="min-w-0 flex-1 basis-72"><h2 className="text-2xl font-extrabold sm:text-3xl">{chosen ? "You were selected for this project" : other ? "Another offer was chosen this time" : fresh ? "Your quotation has been sent" : "Your quotation is with the buyer"}</h2><p className="mt-2 max-w-xl text-sm leading-relaxed muted">{chosen ? "Congratulations. The buyer will contact you about the next steps. Purchase orders appear under Orders." : other ? "Thank you for your work on this quotation." : "The buyer compares all quotations now. You get an e-mail when there is a question, a request for changes or a decision."}</p></div></div>
        <dl className="mt-6 grid gap-4 rounded-2xl bg-(--surface-2) p-5 text-sm sm:grid-cols-3"><div><dt className="text-xs muted">Quotation number</dt><dd className="mt-1 flex items-center gap-2 text-lg font-extrabold" data-no-translate>{q.code ?? "—"}{q.code && <button type="button" aria-label="Copy the quotation number" title="Copy" className="text-(--accent)" onClick={() => navigator.clipboard?.writeText(q.code!).then(() => toast({ tone: "ok", text: "Copied" })).catch(() => undefined)}><Copy className="size-4" /></button>}</dd></div><div><dt className="text-xs muted">Received</dt><dd className="mt-1 font-bold">{new Date(q.createdAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "medium" })}</dd></div><div><dt className="text-xs muted">Version</dt><dd className="mt-1 font-bold">{q.version}</dd></div></dl>
        {d.pendingApproval && <div className="mt-4"><Notice tone="info">Your company is new here. The buyer checks your registration. Your quotation is already in the comparison.</Notice></div>}
        {d.mayAskToRevise && <div className="mt-5">{ask ? <div className="space-y-3 rounded-2xl border p-4"><Field label="What do you want to change?"><Textarea rows={3} className="!min-h-20" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field><div className="flex flex-wrap gap-2"><Button disabled={note.trim().length < 3} icon={<Send className="size-4" />} onClick={async () => { if (await run(() => post(`${base}/ask-revision`, { note }), "The buyer has been asked. You get an e-mail when you can change it.")) { setAsk(false); setNote(""); } }}>Ask the buyer</Button><Button variant="ghost" onClick={() => setAsk(false)}>Cancel</Button></div></div> : <Button variant="outline" icon={<PencilLine className="size-4" />} onClick={() => setAsk(true)}>Ask to change this quotation</Button>}</div>}</section>
      <section className="vq-panel p-5 sm:p-7"><h2 className="mb-4 text-lg font-extrabold">What you sent</h2><Versions d={d} /></section>
    </div>
  );
}

/**
 * Everything one vendor does with one request. It needs only the address of its API, so the public pages and the vendor
 * workspace show the same thing: <VendorSpace base="/public/vendor/<token>" />.
 */
export function VendorSpace({ base, data, reload }: { base: string; data: VendorView; reload: () => Promise<unknown> }) {
  const d = data; const toast = useToast(); const [tab, setTab] = useState<"quote" | "request" | "messages" | "orders">("quote"); const [fresh, setFresh] = useState(false); const [again, setAgain] = useState(false); const [reason, setReason] = useState(""); const [no, setNo] = useState(false);
  const run: Run = async (f, ok) => { try { await f(); await reload(); toast({ tone: "ok", text: ok }); return true; } catch (e) { toast({ tone: "bad", text: errorText(e) }); return false; } };
  const may = !d.problem; const writing = may && (!d.quotes.length || !!d.revision || !!d.draft || again); const card = (c: ReactNode) => <div className="vq-panel p-5 sm:p-7">{c}</div>;
  const help = <div className="vq-panel p-5"><h2 className="flex items-center gap-2 font-extrabold"><CircleHelp className="size-4 text-(--accent)" />Questions?</h2><p className="mt-1.5 text-sm muted">Ask before you quote. Only the buyer reads it.</p><Button className="mt-3" size="sm" variant="outline" icon={<MessageSquare className="size-4" />} onClick={() => setTab("messages")}>Write to the buyer</Button>
    {!d.quotes.length && <div className="mt-4 border-t pt-4">{!d.acknowledged && <Button size="sm" variant="ghost" className="!px-0" icon={<Clock3 className="size-4" />} onClick={() => run(() => post(`${base}/acknowledge`), "Thank you. The buyer can see it.")}>Tell the buyer you are working on it</Button>}{no ? <div className="mt-2 space-y-2"><Field label="Why can you not quote?" optional><Input maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} /></Field><div className="flex flex-wrap gap-2"><Button size="sm" variant="danger" onClick={() => run(() => post(`${base}/decline`, { reason }), "Declined. The buyer has been told.")}>Decline this request</Button><Button size="sm" variant="ghost" onClick={() => setNo(false)}>Cancel</Button></div></div> : <Button size="sm" variant="ghost" className="!px-0" icon={<XCircle className="size-4" />} onClick={() => setNo(true)}>I cannot quote for this</Button>}</div>}</div>;
  return (
    <div className="space-y-5">
      <div className="vq-panel w-fit max-w-full p-1.5 shadow-(--shadow)"><Tabs value={tab} onChange={setTab} tabs={[{ key: "quote", label: "Your quotation" }, { key: "request", label: "The request" }, { key: "messages", label: d.negotiation.length ? `Messages (${d.negotiation.length})` : "Messages" }, ...(d.purchaseOrders.length || d.invite.status === "SELECTED" ? [{ key: "orders" as const, label: "Orders" }] : [])]} /></div>
      {/* The form stays mounted while the vendor reads messages, so that nothing typed is lost. */}
      <div hidden={tab !== "quote"}>
        {d.invite.status === "DECLINED" ? card(<Empty icon={<XCircle className="size-6" />} title="You declined this request" text={d.invite.declineReason || "Write to the buyer if this has changed."} />)
          : writing ? <QuotationForm key={d.quotes.length} d={d} base={base} aside={help} onSent={async () => { setFresh(true); setAgain(false); await reload(); window.scrollTo({ top: 0, behavior: "smooth" }); }} />
          : d.quotes.length ? <div className="space-y-5"><Sent d={d} base={base} fresh={fresh} run={run} />{may && <Button variant="outline" icon={<PencilLine className="size-4" />} onClick={() => setAgain(true)}>Send a new version</Button>}</div>
          : card(<Empty icon={<Clock3 className="size-6" />} title="This request is closed" text={d.problem ?? undefined} />)}
      </div>
      {tab === "request" && card(<><RequestFacts d={d} base={base} />{d.rank && <div className="mt-6 rounded-2xl border p-4 text-sm"><h3 className="mb-1 font-extrabold">Your price position</h3>{d.rank.map((r) => <p key={r.country}>{cname(r.country)}: {r.position === 1 ? "lowest price" : `number ${r.position}`} of {r.of}</p>)}<p className="mt-1 text-xs muted">Names and prices of other vendors are never shown.</p></div>}</>)}
      {tab === "messages" && card(<Messages d={d} base={base} run={run} />)}
      {tab === "orders" && <div className="space-y-4">{!d.purchaseOrders.length && card(<Empty icon={<Truck className="size-6" />} title="No purchase orders yet" text="The purchase order appears here when the buyer issues it." />)}{d.purchaseOrders.map((p) => <VendorOrder key={p.id} p={p} base={base} run={run} />)}</div>}
    </div>
  );
}
/** Loads the view and shows it. For places that have no page head of their own, such as the vendor workspace. */
export function VendorSpaceAt({ base }: { base: string }) { const { data, error, mutate } = useApi<VendorView>(base); return error ? <Empty title="This request cannot be opened" text={errorText(error)} /> : data ? <VendorSpace base={base} data={data} reload={() => mutate()} /> : <Skeleton className="h-96" />; }

function VendorOrder({ p, base, run }: { p: Order; base: string; run: Run }) {
  const [delivered, setDelivered] = useState(""); const [inv, setInv] = useState({ number: "", amount: "" }); const [files, setFiles] = useState<UploadedFile[]>([]); const [no, setNo] = useState(false); const [note, setNote] = useState(""); const toast = useToast(); const invoiced = p.invoices.filter((i) => i.status !== "REJECTED").reduce((a, i) => a + Number(i.amount), 0);
  return (
    <div className="vq-panel overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-5 py-4"><div className="font-bold"><span data-no-translate>{p.ref}</span> <Badge tone={PO_TONE[p.status]}>{human(p.status)}</Badge></div><b>{fmtMoney(p.total, p.currency)}</b></div>
      <div className="space-y-4 p-5 text-sm">
        <div className="scroll-thin overflow-x-auto"><table className="tbl"><thead><tr><th>Item</th><th>Quantity</th><th>Unit price</th><th className="text-right">Total</th></tr></thead><tbody>{p.lines.map((l, i) => <tr key={i}><td>{l.description}</td><td>{l.quantity}</td><td>{fmtMoney(l.unitCost, p.currency)}</td><td className="text-right">{fmtMoney(l.total, p.currency)}</td></tr>)}</tbody></table></div>
        <p className="muted">Issued {fmtDate(p.issuedAt)}{p.dueDate ? `, due ${fmtDate(p.dueDate)}` : ""}{p.terms ? `. ${p.terms}` : ""}</p>
        {p.status === "ISSUED" && (no ? <div className="space-y-3"><Field label="Reason"><Input maxLength={500} value={note} onChange={(e) => setNote(e.target.value)} /></Field><div className="flex flex-wrap gap-2"><Button variant="danger" onClick={() => run(() => post(`${base}/po/${p.id}/respond`, { accept: false, note: note || undefined }), "Order declined")}>Decline order</Button><Button variant="ghost" onClick={() => setNo(false)}>Cancel</Button></div></div> : <div className="flex flex-wrap gap-2"><Button onClick={() => run(() => post(`${base}/po/${p.id}/respond`, { accept: true }), "Purchase order accepted")}>Accept order</Button><Button variant="ghost" onClick={() => setNo(true)}>Decline</Button></div>)}
        {["ACCEPTED", "IN_DELIVERY"].includes(p.status) && <div className="flex flex-wrap items-end gap-2"><Field label="Completes delivered so far"><Input inputMode="numeric" value={delivered} onChange={(e) => setDelivered(e.target.value.replace(/\D/g, ""))} /></Field><Button variant="outline" onClick={() => run(() => post(`${base}/po/${p.id}/delivery`, { delivered: Number(delivered) || 0 }), "Progress updated")}>Update progress</Button><Button onClick={() => run(() => post(`${base}/po/${p.id}/delivery`, { delivered: Number(delivered) || 0, complete: true }), "Marked as delivered")}>Delivery complete</Button></div>}
        {p.deliveries.map((x, i) => <p key={i} className="text-xs muted">{fmtDateTime(x.at)}: {x.delivered} delivered{x.note ? `, ${x.note}` : ""}</p>)}
        {["DELIVERED", "INVOICED"].includes(p.status) && invoiced < Number(p.total) && <div className="space-y-3 border-t pt-4"><div className="grid gap-3 sm:grid-cols-2"><Field label="Invoice number"><Input value={inv.number} onChange={(e) => setInv({ ...inv, number: e.target.value })} /></Field><Field label={`Amount (${p.currency})`}><Input inputMode="decimal" value={inv.amount} placeholder={String(Number(p.total) - invoiced)} onChange={(e) => setInv({ ...inv, amount: e.target.value })} /></Field></div><DropZone small label="Invoice file" title="Drop the invoice here, or click to choose" onFiles={async (l) => { try { setFiles(await uploadFiles(l, "vendor", `${base}/files`)); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }} /><PickedFiles files={files} onRemove={() => setFiles([])} /><Button icon={<Receipt className="size-4" />} onClick={() => run(() => post(`${base}/po/${p.id}/invoice`, { ...inv, attachmentIds: files.map((f) => f.id) }), "Invoice submitted")}>Submit invoice</Button></div>}
        {p.invoices.map((i) => <p key={i.id} className="flex flex-wrap items-center gap-2"><Receipt className="size-4 muted" /><span data-no-translate>{i.number}</span><span>{fmtMoney(i.amount, i.currency)}</span><Badge tone={i.status === "PAID" ? "ok" : i.status === "REJECTED" ? "bad" : "info"}>{human(i.status)}</Badge>{i.note && <span className="muted">{i.note}</span>}{i.paidAt && <span className="text-xs muted">paid {fmtDate(i.paidAt)}{i.paymentRef ? `, ${i.paymentRef}` : ""}</span>}</p>)}
      </div>
    </div>
  );
}
