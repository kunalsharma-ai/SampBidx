"use client";
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { AlertTriangle, Ban, CalendarClock, ChevronDown, CircleHelp, Copy, FileText, Handshake, Mail, MessageSquareText, PencilLine, Plus, RotateCcw, Scale, Send, Trophy, Undo2, X } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, Select, Skeleton, Textarea, ToggleRow, errorText, useToast } from "@/components/ui";
import { api, post } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { cx, fmtDate, fmtDateTime, fmtMoney, fmtNumber, fmtRate, zoneHint } from "@/lib/format";
import { APP } from "@/lib/routing";
import type { Bid } from "../../Bids";
import { CompanyMark } from "../../logos/Mark";
import { ClassBadge, ScoreRing } from "../../partners/look";
import { FileList, ReasonModal, UploadButton, fromLocal, nowLocal, toLocal, useAct, type FileMeta } from "../../ops/bits";
import { GetPricing } from "../../quotes/GetPricing";
import { AdjustDialog, Note, RowsTable } from "./Breakdown";
import { CHANNELS, QuoteForm } from "./QuoteForm";
import type { Costing, Row } from "./state";
import { VendorMail } from "./VendorMail";
import { STATE_TONE, nameOf, type Invite, type MailKind, type Quote, type VendorSpace } from "./vendor";

type Dialog = { is: "ask" } | { is: "mail"; ids: string[]; kind: MailKind } | { is: "quote"; id: string } | { is: "answer"; id: string } | { is: "deadline"; id: string } | { is: "act"; id: string; action: "WITHDRAWN" | "REJECTED" | "CANCELLED" };
const HISTORY: Record<string, string> = { REPLY: "Answer of the vendor", CLARIFICATION: "Question", REVISION: "Revised quotation asked for", WITHDRAWN: "Withdrawn", REJECTED: "Quotation rejected", CANCELLED: "Request cancelled", REOPEN: "Opened again", ORIGINAL: "Quotation received", REVISED: "Revised quotation received", COUNTER: "Counter offer", NOTE: "Note", BAFO: "Best and final offer asked for" };

/** Vendor-Assisted Pricing: ask vendors, follow their answers, compare, and take a quotation into the price. */
export function VendorCosting({ c, bid }: { c: Costing; bid: Bid }) {
  const { data: me } = useMe(); const { data: v, error, mutate } = useApi<VendorSpace>(`/bids/${bid.id}/vendor-pricing`, { refreshInterval: 30_000 }); const [dialog, setDialog] = useState<Dialog | null>(null); const [edit, setEdit] = useState<{ row: Row; field: "rate" | "quantity" } | null>(null); const { act, busy } = useAct();
  const { now, plan, change, can, s } = c; const applied = s?.applied?.number ?? 0; useEffect(() => { void mutate(); }, [applied, mutate]); if (error && !v) return <Note tone="bad">{errorText(error)}</Note>; if (!v || !now) return <Skeleton className="h-72" />;
  const r = v.rights; const write = v.canEdit && can; const fresh = (next: VendorSpace) => { void mutate(next, { revalidate: false }); void c.reload(); }; const again = () => { void mutate(); void c.reload(); }; const at = (id: string) => v.invites.find((i) => i.id === id)!; const close = () => setDialog(null);
  const status = (id: string, body: object, ok: string) => act(`status-${id}`, async () => fresh(await post<VendorSpace>(`/bids/${bid.id}/vendor-pricing/invites/${id}/status`, body)), ok);
  const ready = v.invites.filter((i) => ["READY", "DRAFT", "FAILED"].includes(i.state)); const quoted = v.invites.filter((i) => i.quotes.length && !["CANCELLED", "WITHDRAWN"].includes(i.state));
  const adjust = can && s!.rights.adjust.VENDOR && plan.adjustments !== undefined; const list = plan.adjustments ?? [];
  const store = (value: string, reason: string) => { const e = edit!; change({ adjustments: [...list.filter((a) => !(a.key === e.row.key && a.field === e.field)), { key: e.row.key, field: e.field, value, reason }] }); setEdit(null); };
  return (
    <>
      <section className="card overflow-hidden">
        <div className="flex flex-wrap items-center gap-3 border-b px-5 py-4"><div className="min-w-0 flex-1 basis-56"><h3 className="font-bold">Vendor requests</h3><p className="text-xs muted">Every vendor gets its own request. Nobody sees another vendor or your client.</p></div>
          {write && r.send && ready.length > 1 && <Button variant="soft" icon={<Send className="size-4" />} onClick={() => setDialog({ is: "mail", ids: ready.map((i) => i.id), kind: "REQUEST" })}><span>Send all</span> <span data-no-translate>({ready.length})</span></Button>}
          {v.requests.length > 0 && <Link href={`${APP}/vendors/quotations/${v.requests[0].id}`}><Button variant="soft" icon={<Scale className="size-4" />}>Compare and decide</Button></Link>}
          {write && r.create && <Button icon={<Plus className="size-4" />} onClick={() => setDialog({ is: "ask" })}>Get Pricing from Vendors</Button>}</div>
        {v.invites.length ? <ul className="divide-y">{v.invites.map((i) => <InviteRow key={i.id} i={i} bidId={bid.id} write={write} rights={r} busy={busy} open={(d) => setDialog(d)} status={status} />)}</ul>
          : <Empty icon={<Handshake className="size-8" />} title="No vendor has been asked yet" text={r.create ? "Choose vendors from your directory or add a new one. The request is filled in from this bid." : "You can see the requests of this bid here. Asking vendors needs another permission."} />}
      </section>
      {quoted.length > 0 && <Compare c={c} v={v} list={quoted} onAct={(d) => setDialog(d)} write={write} />}
      {now.notices.map((x, i) => <Note key={i} tone="warn"><span data-no-translate>{x}</span></Note>)}
      {now.problems.filter((p) => p.code !== "NO_QUOTE" || quoted.length > 0).map((p, i) => <Note key={i} tone="warn">{p.text}</Note>)}
      {now.calc && <RowsTable title="Vendor cost of this bid" calc={now.calc} onEdit={adjust ? (row, field) => setEdit({ row, field }) : undefined} />}
      {now.calc && can && s!.rights.markup && s!.rights.costs && now.calc.rows.some((x) => Number(x.source.tax) > 0) && <div className="card p-4"><ToggleRow checked={!!plan.vendorTax} onChange={(x) => change({ vendorTax: x })} label="Count the vendor's tax as a cost, because we cannot reclaim it" /></div>}

      {edit && <AdjustDialog row={edit.row} field={edit.field} cur={s!.currency} onClose={() => setEdit(null)} onSave={store} onReset={() => { change({ adjustments: list.filter((a) => !(a.key === edit.row.key && a.field === edit.field)) }); setEdit(null); }} />}
      {dialog?.is === "ask" && <GetPricing bidId={bid.id} onClose={close} onChanged={again} />}
      {dialog?.is === "mail" && <VendorMail bidId={bid.id} kind={dialog.kind} invites={dialog.ids.map(at).filter(Boolean)} files={dialog.kind === "REQUEST" ? v.requests.find((q) => q.id === at(dialog.ids[0])?.requestId)?.files : []} onClose={close} onChanged={again} />}
      {dialog?.is === "quote" && <QuoteForm bidId={bid.id} invite={at(dialog.id)} request={v.requests.find((q) => q.id === at(dialog.id).requestId)} currency={v.currency} onClose={close} onSaved={(x) => { fresh(x); close(); }} />}
      {dialog?.is === "answer" && <Answer i={at(dialog.id)} busy={busy === `status-${dialog.id}`} onClose={close} onSave={(body) => status(dialog.id, body, "Answer saved").then((ok) => { if (ok) close(); })} />}
      {dialog?.is === "deadline" && <Deadline i={at(dialog.id)} busy={busy === "deadline"} onClose={close} onSave={(d) => act("deadline", async () => { fresh(await post<VendorSpace>(`/bids/${bid.id}/vendor-pricing/invites/${dialog.id}/deadline`, { deadline: d })); close(); }, "New deadline saved")} />}
      {dialog?.is === "act" && <ReasonModal danger required={dialog.action !== "CANCELLED"} title={{ WITHDRAWN: "The vendor has withdrawn", REJECTED: "Reject this quotation?", CANCELLED: "Cancel this request?" }[dialog.action]} text={dialog.action === "CANCELLED" ? "The vendor's link stops working. Nothing is sent to the vendor." : dialog.action === "REJECTED" ? "The quotation stays in the history. Nothing is sent to the vendor." : undefined} confirm={{ WITHDRAWN: "Save", REJECTED: "Reject", CANCELLED: "Cancel the request" }[dialog.action]} onClose={close} onSave={async (note) => { fresh(await post<VendorSpace>(`/bids/${bid.id}/vendor-pricing/invites/${dialog.id}/status`, { action: dialog.action, ...(note ? { note } : {}) })); close(); }} />}
    </>
  );
}

/** One vendor: where the request stands, the next thing to do, and everything that happened when it is opened. */
function InviteRow({ i, bidId, write, rights: r, busy, open, status }: { i: Invite; bidId: string; write: boolean; rights: VendorSpace["rights"]; busy: string | null; open: (d: Dialog) => void; status: (id: string, body: object, ok: string) => Promise<boolean> }) {
  const [more, setMore] = useState(false); const toast = useToast(); const q = i.quotes[0]; const prep = ["READY", "DRAFT", "FAILED"].includes(i.state), over = ["CANCELLED", "WITHDRAWN", "REJECTED"].includes(i.state), waiting = ["SENT", "DELIVERED", "AWAITING", "OVERDUE"].includes(i.state);
  const copy = async () => { try { const { url } = await api<{ url: string }>(`/bids/${bidId}/vendor-pricing/invites/${i.id}/link`); await navigator.clipboard.writeText(url); toast({ tone: "ok", text: "Link copied. Give it to this vendor only." }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const main = !write || over ? null : prep ? r.send && <Button size="sm" icon={<Mail className="size-3.5" />} onClick={() => open({ is: "mail", ids: [i.id], kind: "REQUEST" })}>{i.state === "FAILED" ? "Try again" : i.state === "DRAFT" ? "Open the draft" : "Write the e-mail"}</Button> : i.state === "OVERDUE" ? r.send && <Button size="sm" icon={<Mail className="size-3.5" />} onClick={() => open({ is: "mail", ids: [i.id], kind: "REMINDER" })}>Send a reminder</Button> : r.record && i.state !== "ACCEPTED" && <Button size="sm" variant={q ? "soft" : "primary"} icon={<FileText className="size-3.5" />} onClick={() => open({ is: "quote", id: i.id })}>{q ? "Record a new version" : "Record the quotation"}</Button>;
  const small = (icon: ReactNode, label: string, onClick: () => void, bad?: boolean) => <Button key={label} size="sm" variant="ghost" className={bad ? "text-(--bad)!" : undefined} icon={icon} onClick={onClick}>{label}</Button>; const ic = "size-3.5";
  return (
    <li className="px-5 py-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3"><CompanyMark id={i.vendor?.id} name={nameOf(i)} logo={i.vendor?.logoUrl} className="size-10" />
        <div className="min-w-0 flex-1 basis-52"><div className="flex flex-wrap items-center gap-2"><b className="break-words" data-no-translate>{nameOf(i)}</b><Badge tone={STATE_TONE[i.state]}>{i.label}</Badge>{i.chosen && <Badge tone="accent">Chosen</Badge>}</div>
          <div className="mt-0.5 flex flex-wrap gap-x-3 text-xs muted"><span data-no-translate>{[i.vendor?.code, i.contactName, i.email].filter(Boolean).join(" · ")}</span><span>{prep ? "Quotation needed by" : i.respondedAt ? "Answered" : "Due"} <span className="tabular-nums">{fmtDateTime(prep || !i.respondedAt ? i.dueAt : i.respondedAt)}</span></span></div>
          {i.mail?.error && ["FAILED", "BOUNCED", "RETRYING"].includes(i.mail.status) && <p className="mt-1 flex items-start gap-1.5 break-words text-xs text-(--bad)"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />{i.mail.error}</p>}</div>
        {q && <div className="text-end"><div className="font-extrabold tabular-nums" data-no-translate>{q.net ? fmtMoney(q.net, q.currency) : "—"}</div><div className="text-xs muted"><span>Before tax</span><span data-no-translate> · v{q.version}</span></div></div>}
        <div className="flex items-center gap-2">{main}<button type="button" aria-expanded={more} aria-label={more ? "Show less" : "Show more"} title={more ? "Show less" : "Show more"} className="rounded-lg p-2 hover:bg-(--surface-2)" onClick={() => setMore(!more)}><ChevronDown className={cx("size-4 transition-transform", more && "rotate-180")} /></button></div></div>
      {more && <div className="mt-4 space-y-4 rounded-xl bg-(--surface-2) p-4">
        {write && <div className="flex flex-wrap gap-1.5">
          {!over && r.record && !prep && small(<MessageSquareText className={ic} />, "Record an answer", () => open({ is: "answer", id: i.id }))}{!over && r.record && (prep || i.state === "OVERDUE" || i.state === "ACCEPTED") && i.state !== "ACCEPTED" && small(<FileText className={ic} />, "Record the quotation", () => open({ is: "quote", id: i.id }))}
          {!over && r.send && waiting && i.state !== "OVERDUE" && small(<Mail className={ic} />, "Send a reminder", () => open({ is: "mail", ids: [i.id], kind: "REMINDER" }))}{!over && r.send && !prep && small(<CircleHelp className={ic} />, "Ask a question", () => open({ is: "mail", ids: [i.id], kind: "CLARIFICATION" }))}{!over && r.send && q && small(<Undo2 className={ic} />, "Ask for a revised quotation", () => open({ is: "mail", ids: [i.id], kind: "REVISION" }))}
          {!over && r.create && i.state !== "ACCEPTED" && small(<CalendarClock className={ic} />, "Change the deadline", () => open({ is: "deadline", id: i.id }))}{!over && r.send && small(<Copy className={ic} />, "Copy the vendor's link", () => void copy())}
          {!over && r.record && !prep && i.state !== "ACCEPTED" && small(<Ban className={ic} />, "Vendor has withdrawn", () => open({ is: "act", id: i.id, action: "WITHDRAWN" }))}{!over && r.choose && q && i.state !== "ACCEPTED" && small(<X className={ic} />, "Reject the quotation", () => open({ is: "act", id: i.id, action: "REJECTED" }), true)}{!over && r.record && i.state !== "ACCEPTED" && small(<Ban className={ic} />, "Cancel the request", () => open({ is: "act", id: i.id, action: "CANCELLED" }), true)}
          {over && r.record && <Button size="sm" variant="soft" loading={busy === `status-${i.id}`} icon={<RotateCcw className={ic} />} onClick={() => void status(i.id, { action: "REOPEN" }, "Opened again")}>Open again</Button>}</div>}
        {i.declineReason && <p className="text-sm"><b>Reason</b>: <span data-no-translate>{i.declineReason}</span></p>}
        {i.quotes.length > 0 && <div><div className="mb-1.5 text-xs font-semibold muted">Quotations</div><ul className="space-y-2">{i.quotes.map((x) => <QuoteLine key={x.id} q={x} />)}</ul></div>}
        <div><div className="mb-1.5 text-xs font-semibold muted">What happened</div><ol className="space-y-2 text-sm">
          {i.sentAt && <Event at={i.sentAt} title="Request sent">{i.mail?.subject}</Event>}{i.viewedAt && <Event at={i.viewedAt} title="Vendor opened the request" />}
          {i.history.map((h) => <Event key={h.id} at={h.at} title={HISTORY[h.kind] ?? h.kind} by={h.by}>{h.note}{h.files.length > 0 && <div className="mt-2 max-w-md"><FileList files={h.files} /></div>}</Event>)}{!i.sentAt && !i.history.length && <li className="muted">Nothing yet</li>}</ol></div>
      </div>}
    </li>
  );
}
const Event = ({ at, title, by, children }: { at: string; title: string; by?: string | null; children?: ReactNode }) => <li className="border-s-2 ps-3"><div><b>{title}</b> <span className="text-xs muted" data-no-translate>{[fmtDateTime(at), by].filter(Boolean).join(" · ")}</span></div>{children && <div className="mt-0.5 max-h-48 overflow-y-auto whitespace-pre-line break-words text-xs" data-no-translate>{children}</div>}</li>;
function QuoteLine({ q }: { q: Quote }) {
  return <li className="rounded-xl border bg-(--surface-solid) p-3 text-sm"><div className="flex flex-wrap items-baseline gap-x-3 gap-y-1"><b data-no-translate>v{q.version}</b>{q.reference && <span data-no-translate>{q.reference}</span>}<span className="text-xs muted" data-no-translate>{[fmtDateTime(q.at), q.by].filter(Boolean).join(" · ")}</span>{q.channel && <Badge>{CHANNELS[q.channel as keyof typeof CHANNELS] ?? q.channel}</Badge>}<b className="ms-auto tabular-nums" data-no-translate>{q.net ? fmtMoney(q.net, q.currency) : "—"}</b></div>
    <ul className="mt-1.5 space-y-0.5 text-xs muted">{q.parts.map((p) => <li key={p.id} className="flex justify-between gap-3"><span className="min-w-0 break-words" data-no-translate>{p.label}</span><span className="shrink-0 tabular-nums" data-no-translate>{fmtNumber(Number(p.quantity))} × {fmtRate(p.rate, q.currency)}</span></li>)}</ul>{q.notes && <p className="mt-1.5 max-h-32 overflow-y-auto whitespace-pre-line break-words text-xs" data-no-translate>{q.notes}</p>}{q.files.length > 0 && <div className="mt-2"><FileList files={q.files} /></div>}</li>;
}

/** The latest quotation of every vendor side by side. The choice is always made by a person. */
function Compare({ c, v, list, onAct, write }: { c: Costing; v: VendorSpace; list: Invite[]; onAct: (d: Dialog) => void; write: boolean }) {
  const { plan, change, s } = c; const cur = v.currency; const [versions, setVersions] = useState<Record<string, string>>({}); const may = c.can && s!.rights.choose; const used = plan.quotes ?? []; const quote = (i: Invite) => i.quotes.find((q) => q.id === versions[i.id]) ?? i.quotes.find((q) => used.some((u) => u.quoteId === q.id)) ?? i.quotes[0]; const [split, setSplit] = useState(() => used.length > 1 || used.some((u) => u.items?.length));
  const rows: [string, (i: Invite, q: Quote) => ReactNode][] = [
    ["Quotation number", (_i, q) => q.reference && <span data-no-translate>{q.reference}</span>], ["Quoted amount", (_i, q) => <b className="tabular-nums" data-no-translate>{q.net ? fmtMoney(q.net, q.currency) : "—"}</b>],
    ["Unit rates", (_i, q) => <ul className="space-y-1 text-xs">{q.parts.slice(0, 6).map((p) => <li key={p.id} data-no-translate>{p.label}: <span className="tabular-nums">{fmtNumber(Number(p.quantity))} × {fmtRate(p.rate, q.currency)}</span></li>)}</ul>], ["Additional charges", (_i, q) => Number(q.additional) > 0 && <span className="tabular-nums" data-no-translate>{fmtMoney(q.additional, q.currency)}</span>],
    ["Tax", (_i, q) => (Number(q.tax) > 0 ? <><span className="tabular-nums" data-no-translate>{fmtMoney(q.tax, q.currency)}{q.taxPercent ? ` (${Number(q.taxPercent)}%)` : ""}</span><div className="text-xs muted">{q.taxIncluded ? "Was included in the price" : "Comes on top"}</div></> : "No tax stated")], ["Total with tax", (_i, q) => q.gross && <span className="tabular-nums" data-no-translate>{fmtMoney(q.gross, q.currency)}</span>],
    ["Delivery", (_i, q) => (q.deliveryTimeline ? <span data-no-translate>{q.deliveryTimeline}</span> : q.timelineDays ? <span data-no-translate>{q.timelineDays} days</span> : null)], ["Payment terms", (_i, q) => q.paymentTerms && <span data-no-translate>{q.paymentTerms}</span>], ["Valid until", (_i, q) => q.validUntil && <span className={cx(new Date(q.validUntil) < new Date() && "font-semibold text-(--bad)")}>{fmtDate(q.validUntil)}</span>],
    ["Response time", (i) => (i.responseHours === null ? null : <span className="tabular-nums" data-no-translate>{i.responseHours < 48 ? `${i.responseHours} h` : `${(i.responseHours / 24).toFixed(1)} days`}</span>)], ["Performance", (i) => <span className="flex flex-wrap items-center gap-2"><ScoreRing v={i.vendor?.score ?? null} size={36} />{i.vendor && <ClassBadge side="vendors" id={i.vendor.id} size="sm" short quiet />}</span>],
  ];
  const single = used.length === 1 && !used[0].items?.length ? used[0].quoteId : null;
  const take = (q: Quote) => change({ quotes: [{ quoteId: q.id }] }); const partOn = (q: Quote, p: string) => used.some((u) => u.quoteId === q.id && (!u.items?.length || u.items.includes(p)));
  const part = (q: Quote, p: string, on: boolean) => { const ids = q.parts.map((x) => x.id).filter((x) => (x === p ? on : partOn(q, x))); const rest = used.filter((u) => u.quoteId !== q.id); change({ quotes: ids.length ? [...rest, { quoteId: q.id, items: ids }] : rest }); };
  if (!v.rights.compare) return <Note>The quotations of the vendors are compared by a person with the right to do so.</Note>;
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b px-5 py-4"><Scale className="size-5 shrink-0 text-(--accent)" /><div className="min-w-0 flex-1 basis-56"><h3 className="font-bold">Compare the quotations</h3><p className="text-xs muted">You decide. The lowest price is never chosen by itself.</p></div>{may && <Button size="sm" variant="soft" aria-pressed={split} onClick={() => { setSplit(!split); }}>{split ? "Take one whole quotation" : "Combine several vendors"}</Button>}</div>
      <div className="overflow-x-auto"><table className="tbl text-sm align-top"><thead><tr><th className="sticky start-0 z-10 min-w-32 bg-(--surface-solid)"><span className="sr-only">Detail</span></th>{list.map((i) => { const q = quote(i); return <th key={i.id} className={cx("min-w-56 normal-case! tracking-normal!", used.some((u) => u.quoteId === q.id) && "bg-[color-mix(in_oklab,var(--accent)_10%,transparent)]!")}><div className="flex items-center gap-2 text-sm text-(--text)"><CompanyMark id={i.vendor?.id} name={nameOf(i)} logo={i.vendor?.logoUrl} className="size-7" /><span className="min-w-0 whitespace-normal break-words font-bold" data-no-translate>{nameOf(i)}</span></div>{i.quotes.length > 1 && <Select aria-label="Version" className="mt-2 w-40! py-1! text-xs!" value={q.id} onChange={(e) => setVersions({ ...versions, [i.id]: e.target.value })}>{i.quotes.map((x, n) => <option key={x.id} value={x.id}>{`Version ${x.version}${n ? "" : " (latest)"}`}</option>)}</Select>}</th>; })}</tr></thead>
        <tbody>
          <tr><th scope="row" className="sticky start-0 z-10 bg-(--surface-solid) text-start font-semibold"><span>Before tax, in</span> <span data-no-translate>{cur}</span></th>{list.map((i) => { const q = quote(i); return <td key={i.id} className="text-lg font-extrabold tabular-nums" data-no-translate>{q.inBid?.net ? fmtMoney(Number(q.inBid.net) + Number(q.inBid.additional ?? 0), cur) : "—"}</td>; })}</tr>
          {rows.map(([label, cell]) => <tr key={label}><th scope="row" className="sticky start-0 z-10 bg-(--surface-solid) text-start text-xs font-semibold muted">{label}</th>{list.map((i) => <td key={i.id} className="max-w-72 break-words">{cell(i, quote(i)) || <span className="muted">—</span>}</td>)}</tr>)}
          {split && may && <tr><th scope="row" className="sticky start-0 z-10 bg-(--surface-solid) text-start text-xs font-semibold muted">Take these services</th>{list.map((i) => { const q = quote(i); return <td key={i.id}><ul className="space-y-1.5">{q.parts.map((p) => <li key={p.id}><label className="flex items-start gap-2 text-xs"><input type="checkbox" className="mt-0.5" checked={partOn(q, p.id)} onChange={(e) => part(q, p.id, e.target.checked)} /><span data-no-translate>{p.label}</span></label></li>)}</ul></td>; })}</tr>}
          <tr><th scope="row" className="sticky start-0 z-10 bg-(--surface-solid)"><span className="sr-only">Actions</span></th>{list.map((i) => { const q = quote(i); const on = single === q.id; return <td key={i.id}><div className="flex flex-col items-start gap-1.5">{may && !split && <Button size="sm" className="h-auto! whitespace-normal! py-2! text-start" variant={on ? "soft" : "primary"} disabled={on || !q.net} icon={<Trophy className="size-3.5 shrink-0" />} onClick={() => take(q)}>{on ? "Used for the costing" : "Use This Vendor Quotation for Bid Costing"}</Button>}
            {write && v.rights.send && <><Button size="sm" variant="ghost" icon={<CircleHelp className="size-3.5" />} onClick={() => onAct({ is: "mail", ids: [i.id], kind: "CLARIFICATION" })}>Ask a question</Button><Button size="sm" variant="ghost" icon={<PencilLine className="size-3.5" />} onClick={() => onAct({ is: "mail", ids: [i.id], kind: "REVISION" })}>Ask for a revised quotation</Button></>}{write && v.rights.choose && !["REJECTED", "ACCEPTED"].includes(i.state) && !on && <Button size="sm" variant="ghost" className="text-(--bad)!" icon={<X className="size-3.5" />} onClick={() => onAct({ is: "act", id: i.id, action: "REJECTED" })}>Reject</Button>}</div></td>; })}</tr>
        </tbody></table></div>
      {used.length > 0 && may && <div className="flex flex-wrap items-center gap-3 border-t bg-(--surface-2) px-5 py-3 text-sm"><span className="flex-1">{split ? "The chosen services are in the calculation below." : "The chosen quotation is in the calculation below."}</span><Button size="sm" variant="ghost" onClick={() => change({ quotes: [] })}>Take it out again</Button></div>}
    </section>
  );
}

function Answer({ i, busy, onClose, onSave }: { i: Invite; busy: boolean; onClose: () => void; onSave: (b: object) => void }) {
  const [action, setAction] = useState("REPLY"); const [note, setNote] = useState(""); const [at, setAt] = useState(nowLocal()); const [files, setFiles] = useState<FileMeta[]>([]);
  return (
    <Modal open onClose={onClose} icon={MessageSquareText} title="Record an answer" text={nameOf(i)} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!note.trim() || at > nowLocal()} onClick={() => onSave({ action, note: note.trim(), at: fromLocal(at), attachmentIds: files.map((f) => f.id) })}>Save the answer</Button></>}>
      <div className="space-y-4"><p className="text-sm muted">For answers without a price. A price is recorded as a quotation.</p><Field label="Kind of answer"><Select value={action} onChange={(e) => setAction(e.target.value)}><option value="REPLY">Answer or confirmation</option><option value="CLARIFICATION">The vendor has a question</option></Select></Field><Field label="Received" hint={zoneHint()}><Input type="datetime-local" max={nowLocal()} value={at} onChange={(e) => setAt(e.target.value)} /></Field><Field label="What did the vendor say?" required><Textarea rows={5} value={note} onChange={(e) => setNote(e.target.value)} /></Field><div className="space-y-2"><UploadButton scope="procurement" onDone={(x) => setFiles((y) => [...y, ...x])} /><FileList files={files} onRemove={(x) => setFiles(files.filter((y) => y.id !== x))} /></div></div>
    </Modal>
  );
}
function Deadline({ i, busy, onClose, onSave }: { i: Invite; busy: boolean; onClose: () => void; onSave: (d: string) => void }) {
  const [v, setV] = useState(toLocal(i.dueAt)); const late = v <= nowLocal();
  return <Modal open onClose={onClose} icon={CalendarClock} title="Change the deadline" text={nameOf(i)} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!v || late} onClick={() => onSave(fromLocal(v)!)}>Save</Button></>}><Field label="Quotation needed by" hint={zoneHint()} error={v && late ? "This time has passed" : undefined}><Input type="datetime-local" min={nowLocal()} value={v} onChange={(e) => setV(e.target.value)} /></Field></Modal>;
}
