"use client";
import { use, useState } from "react";
import { CheckCircle2, Clock, FileText, Lock, MessageSquare, Receipt, ShieldCheck, Truck, XCircle } from "lucide-react";
import { countryByCode } from "@sampbidx/core";
import { QuoteForm, PO_TONE, human } from "@/components/features/Procurement";
import { Badge, Button, Empty, Field, Input, Skeleton, Tabs, Textarea, errorText, useToast, DropZone, PickedFiles } from "@/components/ui";
import { post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { fmtDate, fmtDateTime, fmtMoney, timeAgo } from "@/lib/format";
import { uploadFiles, type UploadedFile } from "@/lib/upload";

type Req = { country: string; sampleSize: number; loi?: number | null; ir?: number | null; audience?: string; notes?: string };
type Quote = { id: string; version: number; currency: string; lines: { country: string; feasible?: number | null; cpi?: string | null; setupFee?: string | null; note?: string }[]; timelineDays: number | null; paymentTerms: string | null; validUntil: string | null; notes: string | null; source: string; createdAt: string; attachments: UploadedFile[] };
type PO = { id: string; ref: string; status: string; currency: string; lines: { description: string; quantity: number; unitCost: string; total: string }[]; total: string; terms: string | null; dueDate: string | null; issuedAt: string; deliveries: { at: string; delivered: number; note: string | null }[]; invoices: { id: string; number: string; amount: string; currency: string; status: string; note: string | null; submittedAt: string; paidAt: string | null; paymentRef: string | null }[] };
interface View {
  organisation: string; logoUrl: string | null; vendor: string;
  rfq: { ref: string; title: string; brief: string; deadline: string; status: string; requirements: Req[]; attachments: UploadedFile[]; requestedCosting?: string | null; methodology?: string | null };
  invite: { status: string; declineReason: string | null }; acknowledged?: boolean; open: boolean; quotes: Quote[];
  negotiation: { id: string; kind: string; amount: string | null; currency: string | null; country: string | null; note: string | null; byVendor: boolean; createdAt: string }[];
  rank: { country: string; position: number; of: number }[] | null; purchaseOrders: PO[];
}
const cname = (c: string) => countryByCode(c)?.name ?? c;

/** Vendor self-service portal. The personal link is the only credential; no SampBidX account is needed. */
export default function VendorPortal({ params }: { params: Promise<{ token: string }> }) {
  const { token } = use(params);
  const { data, error, mutate } = useApi<View>(`/public/vendor/${token}`, { revalidateOnFocus: false });
  const [tab, setTab] = useState<"request" | "quote" | "messages" | "orders">("request");
  const toast = useToast();
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState("");
  const base = `/public/vendor/${token}`;
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); toast({ tone: "ok", text: ok }); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <div className="ws-public mode-light min-h-screen bg-[var(--bg)] text-[var(--ink)]">
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {data?.logoUrl ? <img src={data.logoUrl} alt="" className="h-10 w-auto" /> : <img src="/brand/sampbidx-icon.svg" alt="" className="size-10" onError={(e) => (e.currentTarget.style.display = "none")} />}
            <div><div className="text-lg font-semibold">{data?.organisation ?? " "}</div><div className="text-sm muted">Vendor portal{data ? ` · ${data.vendor}` : ""}</div></div>
          </div>
          <div className="flex items-center gap-1.5 text-xs muted"><Lock className="size-3.5" />Private link. Do not forward it.</div>
        </header>
        {error && <Empty title="This link is not valid" text="It may have been replaced or the request was withdrawn. Ask the buyer for a new link." />}
        {!data && !error && <Skeleton className="h-96" />}
        {data && <>
          <div className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><div className="font-mono text-xs muted">{data.rfq.ref}</div><h1 className="text-xl font-bold">{data.rfq.title}</h1></div>
              <div className="text-right text-sm"><Badge tone={data.open ? "info" : "neutral"}>{data.open ? "Open for quotations" : human(data.invite.status === "SELECTED" ? "SELECTED" : data.rfq.status)}</Badge><div className="mt-1 flex items-center justify-end gap-1 muted"><Clock className="size-3.5" />Reply by {fmtDateTime(data.rfq.deadline)} ({timeAgo(data.rfq.deadline)})</div></div>
            </div>
            {data.invite.status === "SELECTED" && <div className="mt-3 flex items-center gap-2 rounded-lg bg-emerald-500/10 p-3 text-sm"><CheckCircle2 className="size-4 text-emerald-600" />You were selected for this work. Purchase orders appear under Orders.</div>}
            {data.invite.status === "NOT_SELECTED" && <div className="mt-3 rounded-lg bg-(--surface-2) p-3 text-sm">Thank you for quoting. Another offer was chosen this time.</div>}
            {data.invite.status === "DECLINED" && <div className="mt-3 rounded-lg bg-(--surface-2) p-3 text-sm">You declined this request{data.invite.declineReason ? `: “${data.invite.declineReason}”` : "."}</div>}
            {data.open && !data.quotes.length && data.invite.status !== "DECLINED" && (data.acknowledged ? <div className="mt-3 flex items-center gap-2 text-sm muted"><CheckCircle2 className="size-4 text-emerald-600" />You confirmed that you received this request.</div> : <div className="mt-3 flex flex-wrap items-center gap-3 rounded-lg bg-(--surface-2) p-3 text-sm"><span className="flex-1">Let the buyer know that you received this request and are looking at it.</span><Button size="sm" icon={<CheckCircle2 className="size-4" />} onClick={() => run(() => post(`${base}/acknowledge`), "Thank you. The buyer can see it.")}>Confirm receipt</Button></div>)}
          </div>
          <Tabs value={tab} onChange={setTab} tabs={[{ key: "request", label: "Request" }, { key: "quote", label: data.quotes.length ? `Your quotation (v${data.quotes[0].version})` : "Your quotation" }, { key: "messages", label: "Negotiation" }, { key: "orders", label: `Orders${data.purchaseOrders.length ? ` (${data.purchaseOrders.length})` : ""}` }]} />
          {tab === "request" && (
            <div className="card space-y-4 p-5">
              <div className="whitespace-pre-wrap text-sm">{data.rfq.brief || "No additional brief."}</div>
              {(data.rfq.methodology || data.rfq.requestedCosting) && <dl className="grid gap-3 rounded-xl bg-(--surface-2) p-4 text-sm sm:grid-cols-2">{data.rfq.methodology && <div><dt className="text-xs muted">Methodology</dt><dd className="font-semibold">{data.rfq.methodology}</dd></div>}{data.rfq.requestedCosting && <div><dt className="text-xs muted">Please quote</dt><dd className="font-semibold">{data.rfq.requestedCosting}</dd></div>}</dl>}
              <div className="scroll-thin overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Country</th><th>Quantity needed</th><th>LOI (min)</th><th>Incidence</th><th>Audience</th></tr></thead><tbody>{data.rfq.requirements.map((r) => <tr key={r.country}><td>{cname(r.country)}</td><td>{r.sampleSize}</td><td>{r.loi ?? "—"}</td><td>{r.ir != null ? `${r.ir}%` : "—"}</td><td>{r.audience || "—"}{r.notes && <div className="whitespace-pre-line text-xs muted">{r.notes}</div>}</td></tr>)}</tbody></table></div>
              {data.rfq.attachments.map((f) => <div key={f.id} className="flex items-center gap-2 text-sm"><FileText className="size-4 muted" />{f.name}</div>)}
              {data.rank && <div className="rounded-lg border p-3 text-sm"><div className="mb-1 font-semibold">Your price position</div>{data.rank.map((r) => <div key={r.country}>{cname(r.country)}: {r.position === 1 ? "lowest price" : `#${r.position}`} of {r.of} offers</div>)}<div className="mt-1 text-xs muted">Other vendors' names and prices are never shared.</div></div>}
              {data.open && data.invite.status !== "DECLINED" && (
                <div className="flex flex-wrap items-end gap-2 border-t pt-4"><Field label="Not able to quote?" className="min-w-0 flex-1 basis-60"><Input placeholder="Reason, e.g. no panel coverage in GB" value={reason} onChange={(e) => setReason(e.target.value)} /></Field><Button variant="ghost" icon={<XCircle className="size-4" />} onClick={() => run(() => post(`${base}/decline`, { reason }), "Declined. The buyer has been told.")}>Decline</Button></div>
              )}
            </div>
          )}
          {tab === "quote" && (
            <div className="card space-y-4 p-5">
              {data.open ? (
                <QuoteForm inline title="" requirements={data.rfq.requirements} last={data.quotes[0]} upload={(f) => uploadFiles(f, "vendor", `${base}/files`)} onSubmit={async (b) => { await post(`${base}/quote`, b); mutate(); }} />
              ) : <div className="text-sm muted">This request is not open for quotations.</div>}
              {data.quotes.length > 0 && <div className="border-t pt-4"><div className="mb-2 font-semibold">Submitted versions</div>{data.quotes.map((q) => <div key={q.id} className="text-sm">v{q.version} · {fmtDateTime(q.createdAt)} · {q.lines.map((l) => `${l.country} ${l.cpi ? fmtMoney(l.cpi, q.currency) : "—"}`).join(", ")}</div>)}</div>}
            </div>
          )}
          {tab === "messages" && (
            <div className="card space-y-3 p-5">
              {!data.negotiation.length && <div className="text-sm muted">No messages yet.</div>}
              {data.negotiation.map((n) => <div key={n.id} className={`max-w-xl rounded-xl p-3 text-sm ${n.byVendor ? "ms-auto bg-(--accent)/10" : "bg-(--surface-2)"}`}><div className="flex flex-wrap gap-2"><b>{n.byVendor ? "You" : data.organisation}</b><Badge>{human(n.kind)}</Badge>{n.amount != null && <span>{fmtMoney(n.amount, n.currency ?? "USD")}{n.country ? ` · ${n.country}` : ""}</span>}</div>{n.note && <div className="mt-1">{n.note}</div>}<div className="mt-1 text-xs muted">{fmtDateTime(n.createdAt)}</div></div>)}
              <div className="flex gap-2 border-t pt-3"><Textarea rows={2} placeholder="Message to the buyer" value={msg} onChange={(e) => setMsg(e.target.value)} /><Button icon={<MessageSquare className="size-4" />} onClick={() => run(async () => { await post(`${base}/message`, { note: msg }); setMsg(""); }, "Sent")}>Send</Button></div>
            </div>
          )}
          {tab === "orders" && (
            <div className="space-y-4">
              {!data.purchaseOrders.length && <Empty icon={<Truck className="size-6" />} title="No purchase orders" text="If you are selected, the purchase order appears here." />}
              {data.purchaseOrders.map((p) => <VendorPo key={p.id} p={p} base={base} run={run} />)}
            </div>
          )}
          <p className="flex items-center gap-2 text-xs muted"><ShieldCheck className="size-4 text-emerald-600" />Your prices are visible only to the buyer's authorised team.</p>
        </>}
        <footer className="pt-6 text-center text-xs muted">Powered by SampBidX</footer>
      </div>
    </div>
  );
}

function VendorPo({ p, base, run }: { p: PO; base: string; run: (fn: () => Promise<unknown>, ok: string) => Promise<void> }) {
  const [delivered, setDelivered] = useState("");
  const [inv, setInv] = useState({ number: "", amount: "" });
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const toast = useToast();
  const invoiced = p.invoices.filter((i) => i.status !== "REJECTED").reduce((a, i) => a + Number(i.amount), 0);
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3"><div className="font-bold"><span className="font-mono">{p.ref}</span> <Badge tone={PO_TONE[p.status]}>{human(p.status)}</Badge></div><b>{fmtMoney(p.total, p.currency)}</b></div>
      <div className="space-y-3 p-4 text-sm">
        <div className="scroll-thin overflow-x-auto"><table className="tbl"><thead><tr><th>Item</th><th>Qty</th><th>Unit</th><th className="text-right">Total</th></tr></thead><tbody>{p.lines.map((l, i) => <tr key={i}><td>{l.description}</td><td>{l.quantity}</td><td>{fmtMoney(l.unitCost, p.currency)}</td><td className="text-right">{fmtMoney(l.total, p.currency)}</td></tr>)}</tbody></table></div>
        <div className="muted">Issued {fmtDate(p.issuedAt)}{p.dueDate ? ` · due ${fmtDate(p.dueDate)}` : ""}{p.terms ? ` · ${p.terms}` : ""}</div>
        {p.status === "ISSUED" && <div className="flex gap-2"><Button variant="primary" onClick={() => run(() => post(`${base}/po/${p.id}/respond`, { accept: true }), "Purchase order accepted")}>Accept order</Button><Button variant="ghost" onClick={() => run(() => post(`${base}/po/${p.id}/respond`, { accept: false, note: window.prompt("Reason") ?? undefined }), "Declined")}>Decline</Button></div>}
        {["ACCEPTED", "IN_DELIVERY"].includes(p.status) && <div className="flex flex-wrap items-end gap-2"><Field label="Completes delivered so far"><Input inputMode="numeric" value={delivered} onChange={(e) => setDelivered(e.target.value)} /></Field><Button onClick={() => run(() => post(`${base}/po/${p.id}/delivery`, { delivered: Number(delivered) || 0 }), "Progress updated")}>Update progress</Button><Button variant="primary" onClick={() => run(() => post(`${base}/po/${p.id}/delivery`, { delivered: Number(delivered) || 0, complete: true }), "Marked delivered")}>Delivery complete</Button></div>}
        {p.deliveries.map((d, i) => <div key={i} className="text-xs muted">{fmtDateTime(d.at)} · {d.delivered} delivered{d.note ? ` · ${d.note}` : ""}</div>)}
        {["DELIVERED", "INVOICED"].includes(p.status) && invoiced < Number(p.total) && (
          <div className="flex flex-wrap items-end gap-2 border-t pt-3"><Field label="Invoice number"><Input value={inv.number} onChange={(e) => setInv({ ...inv, number: e.target.value })} /></Field><Field label={`Amount (${p.currency})`}><Input inputMode="decimal" value={inv.amount} placeholder={String(Number(p.total) - invoiced)} onChange={(e) => setInv({ ...inv, amount: e.target.value })} /></Field>
            <Field label="Invoice file"><DropZone small label="Invoice file" title="Drop the invoice here, or click to choose" onFiles={async (l) => { try { setFiles(await uploadFiles(l, "vendor", `${base}/files`)); } catch (er) { toast({ tone: "bad", text: errorText(er) }); } }} /><PickedFiles files={files} onRemove={() => setFiles([])} /></Field>
            <Button variant="primary" icon={<Receipt className="size-4" />} onClick={() => run(() => post(`${base}/po/${p.id}/invoice`, { ...inv, attachmentIds: files.map((f) => f.id) }), "Invoice submitted")}>Submit invoice</Button></div>
        )}
        {p.invoices.map((i) => <div key={i.id} className="flex flex-wrap items-center gap-2 text-sm"><Receipt className="size-4 muted" />{i.number} · {fmtMoney(i.amount, i.currency)} <Badge tone={i.status === "PAID" ? "ok" : i.status === "REJECTED" ? "bad" : "info"}>{human(i.status)}</Badge>{i.note && <span className="muted">“{i.note}”</span>}{i.paidAt && <span className="text-xs muted">paid {fmtDate(i.paidAt)}{i.paymentRef ? ` · ${i.paymentRef}` : ""}</span>}</div>)}
      </div>
    </div>
  );
}
