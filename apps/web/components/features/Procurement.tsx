"use client";
import { One, COUNTRY_OPTIONS } from "@/components/features/ops/bits";
import { CurrencyOne } from "@/components/features/MasterPick";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ArrowLeft, Award, Ban, Bell, CheckCircle2, ClipboardList, Copy, FileText, Gavel, Handshake, Receipt, RefreshCw, Scale, Search, Send, ShieldCheck, ShoppingCart, Sparkles, Truck, Users } from "lucide-react";
import { DEFAULT_WEIGHTS, PO_TRANSITIONS, countryByCode, type CountryComparison, type PoStatus, type Weights } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Textarea, ToggleRow, errorText, useToast, DropZone, PickedFiles } from "@/components/ui";
import { post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtDate, fmtDateTime, fmtMoney, timeAgo, fromField, toField } from "@/lib/format";
import { fileUrl, uploadFiles, type UploadedFile } from "@/lib/upload";
import { ArchivedBanner, RecordActions } from "./records";
import { CompanyName } from "@/components/features/logos/Mark";

type Req = { country: string; sampleSize: number; loi?: number | null; ir?: number | null; audience?: string; notes?: string };
type QLine = { country: string; feasible?: number | null; cpi?: string | null; setupFee?: string | null; note?: string };
type Quote = { id: string; version: number; currency: string; lines: QLine[]; timelineDays: number | null; paymentTerms: string | null; validUntil: string | null; notes: string | null; source: string; createdAt: string; totalCost?: string | null; additionalCharges?: string | null; taxes?: string | null; sampleAvailable?: number | null; feasibilityNote?: string | null };
type Invite = { id: string; vendorId: string; vendor?: { name: string; code: string; qualityScore: number | null; deliveryScore: number | null; riskLevel: string | null }; email: string; contactName: string | null; countries: string[]; status: string; sentAt: string; emailedAt: string | null; viewedAt: string | null; respondedAt: string | null; lastReminderAt: string | null; declineReason: string | null; quotes: Quote[] };
type Neg = { id: string; inviteId: string | null; kind: string; amount: string | null; currency: string | null; country: string | null; note: string | null; visibleToVendor: boolean; byVendor: boolean; createdAt: string };
type Invoice = { id: string; number: string; amount: string | null; currency: string; status: string; note: string | null; submittedAt: string; paidAt: string | null; paymentRef: string | null; attachmentIds: string[] };
type PO = { id: string; ref: string; inviteId: string; vendorId: string; vendor?: string; status: string; currency: string; total: string | null; lines: { country?: string; description: string; quantity: number; unitCost: string; total: string }[] | null; issuedAt: string; dueDate: string | null; deliveries: { at: string; delivered: number; note: string | null }[]; history: { at: string; from?: string; to: string; note?: string | null; byVendor?: boolean }[]; invoices: Invoice[] };
type Rfq = { archivedAt?: string | null;
  id: string; ref: string; title: string; brief: string; requirements: Req[]; deadline: string; status: string; rankFeedback: boolean; sentAt: string | null; createdAt: string;
  bid: { id: string; ref: string; title: string; currency: string; status: string; client: string }; attachments: UploadedFile[];
  invites: Invite[]; negotiations: Neg[]; purchaseOrders: PO[]; comparison: CountryComparison[] | null; weights: Weights; canSeeCosts: boolean; canEdit: boolean;
};
type RfqRow = { id: string; ref: string; title: string; status: string; deadline: string; createdAt: string; bid?: { id: string; ref: string; title: string }; invited: number; quoted: number; declined: number };
type VendorRow = { id: string; code: string; name: string; countries: string[]; methodologies: string[]; services: string[]; industry: string | null; qualityScore: number | null; deliveryScore: number | null; riskLevel: string | null; contact: { name: string; email: string | null } | null; scorecard: { invited: number; responded: number; responseRate: number | null; avgResponseHours: number | null; selected: number; purchaseOrders: number; delivered: number } };

export const RFQ_TONE: Record<string, "neutral" | "info" | "warn" | "ok" | "bad" | "accent"> = { DRAFT: "neutral", SENT: "info", CLOSED: "warn", AWARDED: "ok", CANCELLED: "bad" };
export const INVITE_TONE: Record<string, "neutral" | "info" | "warn" | "ok" | "bad" | "accent"> = { INVITED: "neutral", VIEWED: "info", QUOTED: "accent", DECLINED: "bad", SELECTED: "ok", NOT_SELECTED: "warn" };
export const PO_TONE: Record<string, "neutral" | "info" | "warn" | "ok" | "bad" | "accent"> = { ISSUED: "info", ACCEPTED: "accent", DECLINED: "bad", IN_DELIVERY: "warn", DELIVERED: "ok", INVOICED: "accent", PAID: "ok", CANCELLED: "bad" };
export const human = (s: string) => s.charAt(0) + s.slice(1).toLowerCase().replace(/_/g, " ");
const cname = (c: string) => countryByCode(c)?.name ?? c;
const sumQuote = (q?: Quote) => (q ? q.lines.reduce((a, l) => a + Number(l.cpi ?? 0) * Number(l.feasible ?? 0), 0) : 0);

export function RequestList({ base }: { base: string }) {
  const [status, setStatus] = useState("");
  const { data, isLoading } = useApi<RfqRow[]>(`/procurement/rfqs${status ? `?status=${status}` : ""}`);
  const counts = useMemo(() => ({ open: data?.filter((r) => r.status === "SENT").length ?? 0, quotes: data?.reduce((a, r) => a + r.quoted, 0) ?? 0, awarded: data?.filter((r) => r.status === "AWARDED").length ?? 0 }), [data]);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Requests" value={data?.length ?? 0} /><Stat label="Open with vendors" value={counts.open} /><Stat label="Quotations received" value={counts.quotes} /><Stat label="Awarded" value={counts.awarded} />
      </div>
      <div className="flex justify-end"><Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option>{["DRAFT", "SENT", "CLOSED", "AWARDED", "CANCELLED"].map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select></div>
      {isLoading && <Skeleton className="h-40" />}
      {data?.length === 0 && <Empty icon={<ClipboardList className="size-6" />} title="No vendor requests yet" text="Start one from a bid. SampBidX removes the client's identity before anything reaches a vendor." />}
      {!!data?.length && (
        <div className="card overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Reference</th><th>Request</th><th>Bid</th><th>Deadline</th><th>Vendors</th><th>Status</th></tr></thead>
          <tbody>{data.map((r) => (
            <tr key={r.id}><td className="font-mono"><Link className="text-(--accent) hover:underline" href={`${base}/procurement/${r.id}`}>{r.ref}</Link></td><td className="max-w-80 truncate">{r.title}</td><td className="muted">{r.bid?.ref}</td><td>{fmtDate(r.deadline)} <span className="text-xs muted">({timeAgo(r.deadline)})</span></td><td>{r.quoted}/{r.invited} quoted{r.declined ? `, ${r.declined} declined` : ""}</td><td><Badge tone={RFQ_TONE[r.status]}>{human(r.status)}</Badge></td></tr>
          ))}</tbody></table></div>
      )}
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return <div className="card p-4"><div className="text-xs muted">{label}</div><div className="mt-1 text-2xl font-semibold">{value}</div>{hint && <div className="text-xs muted">{hint}</div>}</div>;
}

export function VendorDirectory({ pick, onPick, preset }: { pick?: boolean; onPick?: (v: VendorRow[]) => void; preset?: string }) {
  const [country, setCountry] = useState(preset ?? "");
  const [q, setQ] = useState("");
  const [minQuality, setMinQuality] = useState("");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const qs = new URLSearchParams({ ...(country ? { country } : {}), ...(q ? { q } : {}), ...(minQuality ? { minQuality } : {}) }).toString();
  const { data, isLoading } = useApi<VendorRow[]>(`/procurement/vendors${qs ? `?${qs}` : ""}`);
  const toggle = (id: string) => { const s = new Set(sel); if (s.has(id)) s.delete(id); else s.add(id); setSel(s); onPick?.((data ?? []).filter((v) => s.has(v.id))); };
  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap gap-3 p-3">
        <div className="relative min-w-48 flex-1"><Search className="absolute start-3 top-2.5 size-4 muted" /><Input className="ps-9" placeholder="Vendor name" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Input className="w-32" placeholder="Country (IN)" maxLength={2} value={country} onChange={(e) => setCountry(e.target.value.toUpperCase())} />
        <Select className="w-44" value={minQuality} onChange={(e) => setMinQuality(e.target.value)}><option value="">Any quality score</option><option value="3">Quality 3+</option><option value="4">Quality 4+</option></Select>
      </div>
      {isLoading && <Skeleton className="h-32" />}
      {data?.length === 0 && <Empty icon={<Truck className="size-6" />} title="No vendors match" text="Add vendors in the directory or through vendor onboarding." />}
      {!!data?.length && (
        <div className="card overflow-x-auto"><table className="tbl text-sm"><thead><tr>{pick && <th />}<th>Vendor</th><th>Countries</th><th>Quality</th><th>Delivery</th><th>Response rate</th><th>Avg. response</th><th>Won</th><th>POs delivered</th></tr></thead>
          <tbody>{data.map((v) => (
            <tr key={v.id} className={cx(pick && "cursor-pointer", sel.has(v.id) && "bg-(--surface-2)")} onClick={() => pick && toggle(v.id)}>
              {pick && <td><input type="checkbox" aria-label={`Select ${v.name}`} checked={sel.has(v.id)} onChange={() => toggle(v.id)} /></td>}
              <td><div className="font-semibold">{v.name}</div><div className="text-xs muted">{v.code}{v.contact?.email ? "" : " · no contact e-mail"}{v.riskLevel ? ` · risk ${v.riskLevel.toLowerCase()}` : ""}</div></td>
              <td className="max-w-48 truncate text-xs">{v.countries.join(", ") || "—"}</td>
              <td>{v.qualityScore ?? "—"}</td><td>{v.deliveryScore ?? "—"}</td>
              <td>{v.scorecard.responseRate == null ? "—" : `${v.scorecard.responseRate}% (${v.scorecard.responded}/${v.scorecard.invited})`}</td>
              <td>{v.scorecard.avgResponseHours == null ? "—" : `${v.scorecard.avgResponseHours} h`}</td>
              <td>{v.scorecard.selected}</td><td>{v.scorecard.delivered}/{v.scorecard.purchaseOrders}</td>
            </tr>
          ))}</tbody></table></div>
      )}
    </div>
  );
}

export function PoList({ base }: { base: string }) {
  const [status, setStatus] = useState("");
  const { data, isLoading, mutate } = useApi<(PO & { vendorRfqId: string })[]>(`/procurement/purchase-orders${status ? `?status=${status}` : ""}`);
  return (
    <div className="space-y-3">
      <div className="flex justify-end"><Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option>{Object.keys(PO_TRANSITIONS).map((s) => <option key={s} value={s}>{human(s)}</option>)}</Select></div>
      {isLoading && <Skeleton className="h-32" />}
      {data?.length === 0 && <Empty icon={<ShoppingCart className="size-6" />} title="No purchase orders" text="Purchase orders are issued to selected vendors from a vendor request." />}
      {!!data?.length && (
        <div className="card overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>PO</th><th>Vendor</th><th>Total</th><th>Issued</th><th>Due</th><th>Invoices</th><th>Status</th><th /></tr></thead>
          <tbody>{data.map((p) => (
            <tr key={p.id}><td className="font-mono"><Link className="text-(--accent) hover:underline" href={`${base}/procurement/${p.vendorRfqId}?tab=pos`}>{p.ref}</Link></td><td>{p.vendor && <CompanyName name={p.vendor} />}</td><td>{p.total == null ? <span className="muted">Hidden</span> : fmtMoney(p.total, p.currency)}</td><td>{fmtDate(p.issuedAt)}</td><td>{fmtDate(p.dueDate)}</td><td>{p.invoices.length}</td><td><Badge tone={PO_TONE[p.status]}>{human(p.status)}</Badge></td><td className="text-end"><RecordActions compact size="sm" kind="purchase_order" id={p.id} archived={false} onDone={() => mutate()} /></td></tr>
          ))}</tbody></table></div>
      )}
    </div>
  );
}

/** Start a vendor request from a bid. The user reviews the sanitised brief before saving. */
export function NewRequestModal({ base, onClose, bidId: fixedBid }: { base: string; onClose: () => void; bidId?: string }) {
  const router = useRouter();
  const toast = useToast();
  const { data: bids } = useApi<{ id: string; ref: string; title: string; status: string }[]>(fixedBid ? null : "/bids");
  const [bidId, setBidId] = useState(fixedBid ?? "");
  const [draft, setDraft] = useState<{ title: string; brief: string; removed: { kind: string; value: string }[]; requirements: Req[]; original: string } | null>(null);
  const [deadline, setDeadline] = useState(() => toField(new Date(Date.now() + 3 * 86400000)));
  const [rank, setRank] = useState(false);
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const load = async (id: string) => { setBidId(id); setDraft(null); if (!id) return; try { setDraft(await post(`/procurement/rfqs/draft`, { bidId: id })); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  if (fixedBid && !draft && !busy) { setBusy(true); load(fixedBid).finally(() => setBusy(false)); }
  const setReq = (i: number, p: Partial<Req>) => draft && setDraft({ ...draft, requirements: draft.requirements.map((r, j) => (j === i ? { ...r, ...p } : r)) });
  const save = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const r = await post<{ id: string; removed: unknown[] }>("/procurement/rfqs", { bidId, title: draft.title, brief: draft.brief, requirements: draft.requirements.map((r) => ({ ...r, loi: r.loi ?? null, ir: r.ir ?? null })), deadline: fromField(deadline).toISOString(), rankFeedback: rank, attachmentIds: files.map((f) => f.id) });
      toast({ tone: "ok", text: r.removed.length ? `Saved. ${r.removed.length} more client details were removed.` : "Vendor request saved as a draft" });
      router.push(`${base}/procurement/${r.id}`);
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  return (
    <Modal open onClose={onClose} wide title="New vendor request" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!draft} onClick={save}>Save draft</Button></>}>
      <div className="space-y-4">
        {!fixedBid && <Field label="Bid"><Select value={bidId} onChange={(e) => load(e.target.value)}><option value="">Choose a bid…</option>{(bids ?? []).filter((b) => !["won", "lost", "cancelled", "archived"].includes(b.status)).map((b) => <option key={b.id} value={b.id}>{b.ref} · {b.title}</option>)}</Select></Field>}
        {draft && <>
          <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/5 p-3 text-sm"><ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" /><div><b>Client identity protected.</b> {draft.removed.length ? `${draft.removed.length} item(s) were removed: ${[...new Set(draft.removed.map((r) => r.kind))].join(", ")}.` : "Nothing identifying was found."} The server checks again when you save.</div></div>
          <Field label="Title vendors will see"><Input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} /></Field>
          <Field label="Brief for vendors" hint="Edit freely. Names, e-mails, phone numbers and links of the client are removed again on save."><Textarea rows={5} value={draft.brief} onChange={(e) => setDraft({ ...draft, brief: e.target.value })} /></Field>
          <div className="overflow-x-auto rounded-xl border"><table className="tbl text-sm"><thead><tr><th>Country</th><th>Sample</th><th>LOI</th><th>IR %</th><th>Audience</th></tr></thead>
            <tbody>{draft.requirements.map((r, i) => (
              <tr key={r.country}><td>{cname(r.country)}</td>
                <td><input aria-label="Sample" className="w-20 inp inp-cell" inputMode="numeric" value={r.sampleSize} onChange={(e) => setReq(i, { sampleSize: Number(e.target.value) || 0 })} /></td>
                <td><input aria-label="LOI" className="w-16 inp inp-cell" inputMode="decimal" value={r.loi ?? ""} onChange={(e) => setReq(i, { loi: e.target.value === "" ? null : Number(e.target.value) })} /></td>
                <td><input aria-label="IR" className="w-16 inp inp-cell" inputMode="decimal" value={r.ir ?? ""} onChange={(e) => setReq(i, { ir: e.target.value === "" ? null : Number(e.target.value) })} /></td>
                <td><input aria-label="Audience" className="w-56 inp inp-cell" value={r.audience ?? ""} onChange={(e) => setReq(i, { audience: e.target.value })} />{r.notes && <div className="mt-1 max-w-72 whitespace-pre-line text-xs muted">{r.notes}</div>}</td></tr>
            ))}</tbody></table></div>
          {!draft.requirements.length && <div className="text-sm text-red-600">This bid has no countries yet. Add them on the bid first.</div>}
          <div className="grid gap-3 md:grid-cols-2">
            <Field label="Response deadline"><Input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></Field>
            <Field label="Attachments" hint="Only attach files that do not identify the client."><DropZone small multiple label="Attachments" title="Drop files here, or click to choose" onFiles={async (l) => { try { setFiles([...files, ...(await uploadFiles(l, "procurement"))]); } catch (er) { toast({ tone: "bad", text: errorText(er) }); } }} /><PickedFiles files={files} onRemove={(i) => setFiles(files.filter((_, k) => k !== i))} /></Field>
          </div>
          <ToggleRow checked={rank} onChange={setRank} label="Tell each vendor their price rank per country (never other vendors' names or prices)" />
        </>}
      </div>
    </Modal>
  );
}

/** One vendor request: vendors, comparison, negotiation and purchase orders. */
export function ProcurementDetail({ base, id, initialTab }: { base: string; id: string; initialTab?: string }) {
  const toast = useToast();
  const [weights, setWeights] = useState<Weights>(DEFAULT_WEIGHTS);
  const qs = new URLSearchParams(Object.entries(weights).map(([k, v]) => [k, String(v)])).toString();
  const { data: r, mutate } = useApi<Rfq>(`/procurement/rfqs/${id}?${qs}`);
  const [tab, setTab] = useState<"vendors" | "compare" | "negotiation" | "pos" | "brief">((initialTab as "pos") ?? "vendors");
  const [inviting, setInviting] = useState(false);
  const [busy, setBusy] = useState(""); const router = useRouter();
  if (!r) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-96" /></div>;
  const act = async (key: string, fn: () => Promise<unknown>, ok: string) => { setBusy(key); try { await fn(); toast({ tone: "ok", text: ok }); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(""); };
  const quoted = r.invites.filter((i) => i.quotes.length).length;
  return (
    <div className="space-y-5">
      <Link href={`${base}/vendors/requests`} className="inline-flex items-center gap-1.5 text-sm muted hover:text-(--text)"><ArrowLeft className="size-4 rtl:rotate-180" />Vendor Dashboard</Link>
      <PageHeader title={<>{r.title} <Badge tone={RFQ_TONE[r.status]}>{human(r.status)}</Badge></>}
        subtitle={<><span className="font-mono">{r.ref}</span> · for bid <Link className="text-(--accent) hover:underline" href={`${base}/bids/${r.bid.id}`}>{r.bid.ref}</Link> ({r.bid.client}, internal only) · deadline {fmtDateTime(r.deadline)}</>}
        actions={r.canEdit && <>
          {!["AWARDED", "CANCELLED", "CLOSED"].includes(r.status) && <Button icon={<Users className="size-4" />} onClick={() => setInviting(true)}>Add vendors</Button>}
          {r.status === "DRAFT" && <Button variant="primary" icon={<Send className="size-4" />} loading={busy === "send"} onClick={() => act("send", async () => { const s = await post<{ vendors: number; emailed: number }>(`/procurement/rfqs/${id}/send`); if (!s.emailed) toast({ tone: "info", text: "E-mail is not connected, so copy each vendor's link from the Vendors tab." }); }, "Request is now open to vendors")}>Send to vendors</Button>}
          {r.status === "SENT" && <Button variant="ghost" icon={<Ban className="size-4" />} loading={busy === "close"} onClick={() => act("close", () => post(`/procurement/rfqs/${id}/close`, {}), "Closed for new quotations")}>Close</Button>}
          {["DRAFT", "SENT"].includes(r.status) && <Button variant="danger" loading={busy === "cancel"} onClick={() => act("cancel", () => post(`/procurement/rfqs/${id}/close`, { cancel: true }), "Request cancelled")}>Cancel</Button>}
          {!r.archivedAt && <RecordActions kind="vendor_request" id={id} archived={false} onDone={() => router.push(`${base}/vendors/requests`)} />}
        </>} />
      {r.archivedAt && <ArchivedBanner kind="vendor_request" id={id} onDone={() => mutate()} onGone={() => router.push(`${base}/vendors/requests`)} />}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <Stat label="Vendors invited" value={r.invites.length} /><Stat label="Viewed" value={r.invites.filter((i) => i.viewedAt).length} /><Stat label="Quoted" value={quoted} /><Stat label="Declined" value={r.invites.filter((i) => i.status === "DECLINED").length} /><Stat label="Purchase orders" value={r.purchaseOrders.length} />
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ key: "vendors", label: "Vendors" }, { key: "compare", label: "Comparison" }, { key: "negotiation", label: "Negotiation" }, { key: "pos", label: "Purchase orders" }, { key: "brief", label: "Brief sent to vendors" }]} />
      {tab === "vendors" && <InvitesPanel r={r} onChange={mutate} />}
      {tab === "compare" && <ComparePanel r={r} weights={weights} setWeights={setWeights} onChange={mutate} base={base} />}
      {tab === "negotiation" && <NegotiationPanel r={r} onChange={mutate} />}
      {tab === "pos" && <PoPanel r={r} onChange={mutate} />}
      {tab === "brief" && (
        <div className="card space-y-3 p-5"><div className="whitespace-pre-wrap text-sm">{r.brief || <span className="muted">No brief.</span>}</div>
          <div className="scroll-thin overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Country</th><th>Sample</th><th>LOI</th><th>IR</th><th>Audience</th></tr></thead><tbody>{r.requirements.map((q) => <tr key={q.country}><td>{cname(q.country)}</td><td>{q.sampleSize}</td><td>{q.loi ?? "—"}</td><td>{q.ir ?? "—"}</td><td>{q.audience || "—"}{q.notes && <div className="whitespace-pre-line text-xs muted">{q.notes}</div>}</td></tr>)}</tbody></table></div>
          {r.attachments.map((f) => <a key={f.id} className="block text-sm text-(--accent)" href={fileUrl(f.id)}>{f.name}</a>)}
          <div className="text-xs muted">Vendors {r.rankFeedback ? "see their own price rank per country" : "do not see any ranking"}.</div>
        </div>
      )}
      {inviting && <InviteModal r={r} onClose={() => setInviting(false)} onDone={() => { setInviting(false); mutate(); }} />}
    </div>
  );
}

function InviteModal({ r, onClose, onDone }: { r: Rfq; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [picked, setPicked] = useState<VendorRow[]>([]);
  const [busy, setBusy] = useState(false);
  const already = new Set(r.invites.map((i) => i.vendorId));
  return (
    <Modal open onClose={onClose} wide title="Add vendors" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} disabled={!picked.length} onClick={async () => {
      setBusy(true);
      try { const res = await post<{ invited: number; skipped: string[] }>(`/procurement/rfqs/${r.id}/invite`, { vendors: picked.filter((v) => !already.has(v.id)).map((v) => ({ vendorId: v.id })) }); toast({ tone: res.skipped.length ? "info" : "ok", text: `${res.invited} invited${res.skipped.length ? `; skipped ${res.skipped.length} (already invited or no contact e-mail)` : ""}` }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
      setBusy(false);
    }}>Invite {picked.length || ""}</Button></>}>
      <p className="mb-3 text-sm muted">Filter by country, capability or score. Each vendor gets a personal, private link; vendors never see each other.</p>
      <VendorDirectory pick onPick={setPicked} preset={r.requirements.length === 1 ? r.requirements[0].country : ""} />
    </Modal>
  );
}

function InvitesPanel({ r, onChange }: { r: Rfq; onChange: () => void }) {
  const toast = useToast();
  const [manual, setManual] = useState<Invite | null>(null);
  if (!r.invites.length) return <Empty icon={<Users className="size-6" />} title="No vendors yet" text="Add vendors, then send the request." />;
  const copy = async (inv: Invite, rotate = false) => {
    try {
      const { url } = rotate ? await post<{ url: string }>(`/procurement/invites/${inv.id}/rotate-link`) : await (await fetch(`/api/procurement/invites/${inv.id}/link`, { headers: { "x-sbx-csrf": "1" } })).json();
      await navigator.clipboard.writeText(url).catch(() => undefined);
      toast({ tone: "ok", text: rotate ? "New link copied. The old link no longer works." : "Vendor link copied" });
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
  };
  return (
    <>
      <div className="card overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Vendor</th><th>Status</th><th>Activity</th><th>Latest quote</th>{r.canEdit && <th />}</tr></thead>
        <tbody>{r.invites.map((i) => (
          <tr key={i.id}>
            <td><div className="font-semibold">{i.vendor?.name}</div><div className="text-xs muted">{i.contactName ? `${i.contactName} · ` : ""}{i.email}</div></td>
            <td><Badge tone={INVITE_TONE[i.status]}>{human(i.status)}</Badge>{i.declineReason && <div className="mt-1 max-w-48 text-xs muted">“{i.declineReason}”</div>}</td>
            <td className="text-xs muted"><div>{i.emailedAt ? `E-mailed ${timeAgo(i.emailedAt)}` : r.status === "DRAFT" ? "Not sent yet" : "Link shared manually"}</div>{i.viewedAt && <div>Viewed {timeAgo(i.viewedAt)}</div>}{i.respondedAt && <div>Responded {timeAgo(i.respondedAt)}</div>}{i.lastReminderAt && <div>Reminded {timeAgo(i.lastReminderAt)}</div>}</td>
            <td>{i.quotes[0] ? <><div>v{i.quotes[0].version} · {i.quotes[0].currency} · {i.quotes[0].lines.length} countries</div><div className="text-xs muted">{i.quotes[0].source === "MANUAL" ? "Entered by staff" : "From vendor portal"} · {timeAgo(i.quotes[0].createdAt)}</div></> : <span className="muted">—</span>}</td>
            {r.canEdit && <td><div className="flex flex-wrap justify-end gap-1.5">
              {r.status !== "DRAFT" && <Button size="sm" variant="ghost" icon={<Copy className="size-3.5" />} onClick={() => copy(i)}>Link</Button>}
              {r.status !== "DRAFT" && <Button size="sm" variant="ghost" icon={<RefreshCw className="size-3.5" />} onClick={() => copy(i, true)}>New link</Button>}
              {r.status === "SENT" && !i.quotes.length && i.status !== "DECLINED" && <Button size="sm" variant="ghost" icon={<Bell className="size-3.5" />} onClick={async () => { try { await post(`/procurement/invites/${i.id}/remind`); toast({ tone: "ok", text: "Reminder sent" }); onChange(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Remind</Button>}
              {r.status === "SENT" && r.canSeeCosts && <Button size="sm" variant="soft" onClick={() => setManual(i)}>Enter quote</Button>}
            </div></td>}
          </tr>
        ))}</tbody></table></div>
      {manual && <QuoteForm title={`Quotation from ${manual.vendor?.name}`} requirements={r.requirements.filter((q) => !manual.countries.length || manual.countries.includes(q.country))} last={manual.quotes[0]} onClose={() => setManual(null)} onSubmit={async (b) => { await post(`/procurement/invites/${manual.id}/quote`, b); setManual(null); onChange(); }} />}
    </>
  );
}

/** Quotation entry, used by staff (received by e-mail or phone) and by vendors in the portal. */
export function QuoteForm({ title, requirements, last, onClose, onSubmit, inline, upload }: { title: string; requirements: Req[]; last?: Quote; onClose?: () => void; onSubmit: (b: unknown) => Promise<void>; inline?: boolean; upload?: (f: File[]) => Promise<UploadedFile[]> }) {
  const toast = useToast();
  const [currency, setCurrency] = useState(last?.currency ?? "USD");
  const [lines, setLines] = useState<QLine[]>(() => requirements.map((q) => { const p = last?.lines.find((l) => l.country === q.country); return { country: q.country, feasible: p?.feasible ?? q.sampleSize, cpi: p?.cpi ?? "", setupFee: p?.setupFee ?? "", note: p?.note ?? "" }; }));
  const [timeline, setTimeline] = useState(last?.timelineDays != null ? String(last.timelineDays) : "");
  const [terms, setTerms] = useState(last?.paymentTerms ?? "");
  const [valid, setValid] = useState(last?.validUntil?.slice(0, 10) ?? "");
  const [notes, setNotes] = useState(last?.notes ?? "");
  const [more, setMore] = useState({ totalCost: last?.totalCost ?? "", additionalCharges: last?.additionalCharges ?? "", taxes: last?.taxes ?? "", sampleAvailable: last?.sampleAvailable != null ? String(last.sampleAvailable) : "", feasibilityNote: last?.feasibilityNote ?? "", receivedAt: "" });
  const extra = (k: keyof typeof more, label: string, hint?: string) => <Field label={label} hint={hint}><Input inputMode="decimal" value={more[k]} onChange={(e) => setMore({ ...more, [k]: e.target.value.replace(/[^\d.]/g, "") })} /></Field>;
  const [files, setFiles] = useState<UploadedFile[]>([]);
  const [busy, setBusy] = useState(false);
  const set = (i: number, p: Partial<QLine>) => setLines(lines.map((l, j) => (j === i ? { ...l, ...p } : l)));
  const submit = async () => {
    setBusy(true);
    try {
      await onSubmit({ totalCost: more.totalCost || null, additionalCharges: more.additionalCharges || null, taxes: more.taxes || null, sampleAvailable: more.sampleAvailable ? Math.round(Number(more.sampleAvailable)) : null, feasibilityNote: more.feasibilityNote || null, ...(!inline && more.receivedAt ? { receivedAt: fromField(more.receivedAt).toISOString() } : {}), currency, timelineDays: timeline ? Number(timeline) : null, paymentTerms: terms || null, validUntil: valid || null, notes: notes || null, attachmentIds: files.map((f) => f.id), lines: lines.filter((l) => l.cpi !== "" || l.feasible).map((l) => ({ country: l.country, feasible: l.feasible === null || l.feasible === undefined ? null : Number(l.feasible), cpi: l.cpi === "" ? null : l.cpi, setupFee: l.setupFee === "" ? null : l.setupFee, note: l.note || undefined })) });
      toast({ tone: "ok", text: "Quotation saved" });
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  const body = (
    <div className="space-y-4">
      <div className="overflow-x-auto rounded-xl border"><table className="tbl text-sm"><thead><tr><th>Country</th><th>Needed</th><th>You can deliver</th><th>Price per complete</th><th>Set-up fee</th><th>Note</th></tr></thead>
        <tbody>{lines.map((l, i) => (
          <tr key={l.country}><td>{cname(l.country)}</td><td>{requirements[i]?.sampleSize ?? "—"}</td>
            <td><input aria-label="Feasible completes" className="w-24 inp inp-cell" inputMode="numeric" value={l.feasible ?? ""} onChange={(e) => set(i, { feasible: e.target.value === "" ? null : Number(e.target.value) })} /></td>
            <td><input aria-label="Price per complete" className="w-24 inp inp-cell" inputMode="decimal" value={l.cpi ?? ""} onChange={(e) => set(i, { cpi: e.target.value })} /></td>
            <td><input aria-label="Set-up fee" className="w-24 inp inp-cell" inputMode="decimal" value={l.setupFee ?? ""} onChange={(e) => set(i, { setupFee: e.target.value })} /></td>
            <td><input aria-label="Note" className="w-48 inp inp-cell" value={l.note ?? ""} onChange={(e) => set(i, { note: e.target.value })} /></td></tr>
        ))}</tbody></table></div>
      <div className="grid gap-3 md:grid-cols-4">
        <Field label="Currency"><CurrencyOne plain value={currency} onChange={(v) => setCurrency(v)} /></Field>
        <Field label="Field time (days)"><Input inputMode="numeric" value={timeline} onChange={(e) => setTimeline(e.target.value)} /></Field>
        <Field label="Payment terms"><Input placeholder="e.g. 30 days net" value={terms} onChange={(e) => setTerms(e.target.value)} /></Field>
        <Field label="Valid until"><Input type="date" value={valid} onChange={(e) => setValid(e.target.value)} /></Field>
      </div>
      <div className="grid gap-3 md:grid-cols-4">
        {extra("additionalCharges", "Additional charges", "Programming, translation and similar")}{extra("taxes", "Taxes")}{extra("totalCost", "Total project cost", "Only if it differs from the sum")}{extra("sampleAvailable", "Total sample available")}
        <Field label="Feasibility remarks" className={inline ? "md:col-span-4" : "md:col-span-3"}><Input value={more.feasibilityNote} onChange={(e) => setMore({ ...more, feasibilityNote: e.target.value })} /></Field>
        {!inline && <Field label="Received at" hint="Empty: now"><Input type="datetime-local" value={more.receivedAt} onChange={(e) => setMore({ ...more, receivedAt: e.target.value })} /></Field>}
      </div>
      <Field label="Notes and assumptions"><Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      {upload && <Field label="Supporting files"><DropZone small multiple label="Supporting files" title="Drop files here, or click to choose" onFiles={async (l) => { try { setFiles([...files, ...(await upload(l))]); } catch (er) { toast({ tone: "bad", text: errorText(er) }); } }} /><PickedFiles files={files} onRemove={(i) => setFiles(files.filter((_, k) => k !== i))} /></Field>}
      {inline && <Button variant="primary" loading={busy} onClick={submit}>{last ? "Submit revised quotation" : "Submit quotation"}</Button>}
    </div>
  );
  if (inline) return body;
  return <Modal open onClose={onClose ?? (() => undefined)} wide title={title} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={submit}>Save quotation</Button></>}>{body}</Modal>;
}

function ComparePanel({ r, weights, setWeights, onChange, base }: { r: Rfq; weights: Weights; setWeights: (w: Weights) => void; onChange: () => void; base: string }) {
  const toast = useToast();
  const [alloc, setAlloc] = useState<Record<string, { inviteId: string; backupInviteId: string | null }>>({});
  const [busy, setBusy] = useState(false);
  if (!r.canSeeCosts || !r.comparison) return <Empty icon={<Scale className="size-6" />} title="Comparison needs cost access" text="Vendor prices are only shown to people allowed to see purchase costs." />;
  const names = new Map(r.invites.map((i) => [i.id, i.vendor?.name ?? "Vendor"]));
  const pick = (c: CountryComparison) => alloc[c.country] ?? (c.recommended ? { inviteId: c.recommended, backupInviteId: c.backup } : null);
  const apply = async () => {
    const allocations = r.comparison!.map((c) => { const p = pick(c); return p ? { country: c.country, inviteId: p.inviteId, backupInviteId: p.backupInviteId } : null; }).filter(Boolean);
    if (!allocations.length) return;
    setBusy(true);
    try {
      const s = await post<{ bidId: string; costs: unknown[] }>(`/procurement/rfqs/${r.id}/select`, { allocations });
      await post(`/bids/${s.bidId}/costs`, { costs: s.costs });
      toast({ tone: "ok", text: "Vendors selected and costs applied to the bid pricing" });
      onChange();
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  return (
    <div className="space-y-4">
      <div className="card p-4">
        <div className="mb-2 flex items-center gap-2 font-semibold"><Sparkles className="size-4 text-(--accent)" />How offers are scored</div>
        <p className="mb-3 text-xs muted">A transparent weighted score: cost against the cheapest offer, share of the sample each vendor can deliver, quality and delivery ratings from the vendor record, and response speed. Change the weights to see the ranking update. No external AI is used.</p>
        <div className="grid gap-3 md:grid-cols-5">{(Object.keys(DEFAULT_WEIGHTS) as (keyof Weights)[]).map((k) => (
          <label key={k} className="text-sm"><div className="flex justify-between"><span className="capitalize">{k}</span><b>{weights[k]}%</b></div><input type="range" min={0} max={100} value={weights[k]} className="w-full accent-(--accent)" onChange={(e) => setWeights({ ...weights, [k]: Number(e.target.value) })} /></label>
        ))}</div>
      </div>
      {r.comparison.map((c) => {
        const p = pick(c);
        return (
          <div key={c.country} className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3"><div className="font-bold">{cname(c.country)} <span className="text-sm font-normal muted">· needs {c.sampleSize}</span></div><div className="max-w-2xl text-xs muted">{c.explanation}</div></div>
            {c.cells.length === 0 ? <div className="p-4 text-sm muted">No quotes yet.</div> : (
              <div className="overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Vendor</th><th>Price</th><th>Feasible</th><th>Total</th><th>Score</th><th>Why</th>{r.canEdit && r.status !== "AWARDED" && <th>Use</th>}</tr></thead>
                <tbody>{c.cells.map((x) => (
                  <tr key={x.inviteId} className={cx(x.inviteId === c.recommended && "bg-emerald-500/5")}>
                    <td className="font-semibold"><CompanyName name={x.vendorName} /> {x.inviteId === c.recommended && <Badge tone="ok">Recommended</Badge>} {x.inviteId === c.backup && <Badge tone="info">Backup</Badge>}</td>
                    <td>{fmtMoney(x.cpi, x.currency)}</td><td>{x.feasible ?? "—"} <span className="text-xs muted">({Math.round(x.coverage * 100)}%)</span></td><td>{fmtMoney(x.total, x.currency)}</td>
                    <td><div className="flex items-center gap-2"><div className="h-1.5 w-16 overflow-hidden rounded-full bg-(--surface-2)"><div className="h-full bg-(--accent)" style={{ width: `${x.score}%` }} /></div>{x.score}</div></td>
                    <td className="max-w-72 text-xs muted">{x.reasons.join(" · ")}</td>
                    {r.canEdit && r.status !== "AWARDED" && <td><div className="flex gap-1"><input type="radio" aria-label="Primary vendor" name={`p-${c.country}`} checked={p?.inviteId === x.inviteId} onChange={() => setAlloc({ ...alloc, [c.country]: { inviteId: x.inviteId, backupInviteId: p?.backupInviteId === x.inviteId ? null : (p?.backupInviteId ?? null) } })} /><span className="text-xs">primary</span><input type="radio" aria-label="Backup vendor" name={`b-${c.country}`} checked={p?.backupInviteId === x.inviteId} disabled={p?.inviteId === x.inviteId} onChange={() => p && setAlloc({ ...alloc, [c.country]: { ...p, backupInviteId: x.inviteId } })} /><span className="text-xs">backup</span></div></td>}
                  </tr>
                ))}</tbody></table></div>
            )}
          </div>
        );
      })}
      {r.canEdit && r.status !== "AWARDED" && r.status !== "CANCELLED" && (
        <div className="card flex flex-wrap items-center justify-between gap-3 p-4">
          <div className="text-sm">Selected: {r.comparison.map((c) => { const p = pick(c); return p ? `${c.country} → ${names.get(p.inviteId)}` : null; }).filter(Boolean).join(", ") || "none"}</div>
          <Button variant="primary" icon={<Award className="size-4" />} loading={busy} onClick={apply}>Select vendors and apply costs to bid</Button>
        </div>
      )}
      {r.status === "AWARDED" && <div className="card flex items-center gap-2 p-4 text-sm"><CheckCircle2 className="size-4 text-emerald-600" />Vendors were selected and their prices were applied to <Link className="text-(--accent)" href={`${base}/bids/${r.bid.id}`}>{r.bid.ref}</Link>.</div>}
    </div>
  );
}

function NegotiationPanel({ r, onChange }: { r: Rfq; onChange: () => void }) {
  const toast = useToast();
  const [inviteId, setInviteId] = useState(r.invites[0]?.id ?? "");
  const [kind, setKind] = useState("COUNTER");
  const [amount, setAmount] = useState("");
  const [country, setCountry] = useState("");
  const [note, setNote] = useState("");
  const [visible, setVisible] = useState(true);
  const [busy, setBusy] = useState(false);
  const names = new Map(r.invites.map((i) => [i.id, i.vendor?.name ?? "Vendor"]));
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_380px]">
      <div className="card p-4">
        <div className="mb-3 font-bold">Vendor negotiation history</div>
        {!r.negotiations.length && <div className="text-sm muted">No entries yet. Original and revised quotations are recorded automatically.</div>}
        <ol className="relative space-y-3 border-s ps-4">{r.negotiations.map((n) => (
          <li key={n.id} className="text-sm"><span className="absolute -start-1.5 mt-1.5 size-3 rounded-full border-2 border-(--surface) bg-(--accent)" />
            <div className="flex flex-wrap items-center gap-2"><b>{names.get(n.inviteId ?? "")}</b><Badge tone={n.byVendor ? "info" : "accent"}>{human(n.kind)}</Badge>{n.amount != null && <span>{fmtMoney(n.amount, n.currency ?? "USD")}{n.country ? ` · ${n.country}` : ""}</span>}{!n.visibleToVendor && <Badge>Internal</Badge>}<span className="text-xs muted">{fmtDateTime(n.createdAt)}</span></div>
            {n.note && <div className="muted">{n.note}</div>}
          </li>
        ))}</ol>
      </div>
      {r.canEdit && (
        <div className="card space-y-3 p-4">
          <div className="font-bold">Add an entry</div>
          <Field label="Vendor"><Select value={inviteId} onChange={(e) => setInviteId(e.target.value)}>{r.invites.map((i) => <option key={i.id} value={i.id}>{i.vendor?.name}</option>)}</Select></Field>
          <Field label="Type"><Select value={kind} onChange={(e) => setKind(e.target.value)}><option value="COUNTER">Counteroffer</option><option value="TARGET">Target price</option><option value="AGREED">Agreed price</option><option value="NOTE">Note</option></Select></Field>
          {kind !== "NOTE" && <div className="grid grid-cols-2 gap-2"><Field label="Amount per complete"><Input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} /></Field><Field label="Country"><One label="Country" options={COUNTRY_OPTIONS} value={country} onChange={setCountry} /></Field></div>}
          <Field label="Note"><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <ToggleRow checked={visible} onChange={setVisible} label="Visible to the vendor" />
          <Button variant="primary" icon={<Handshake className="size-4" />} loading={busy} onClick={async () => { setBusy(true); try { await post(`/procurement/invites/${inviteId}/negotiate`, { kind, amount: kind === "NOTE" ? undefined : amount, country: country || undefined, note: note || undefined, visibleToVendor: visible }); setAmount(""); setNote(""); onChange(); toast({ tone: "ok", text: "Recorded" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); }}>Record</Button>
        </div>
      )}
    </div>
  );
}

function PoPanel({ r, onChange }: { r: Rfq; onChange: () => void }) {
  const toast = useToast();
  const [issuing, setIssuing] = useState<Invite | null>(null);
  const selected = r.invites.filter((i) => i.status === "SELECTED");
  const decide = async (iv: Invoice, decision: string) => {
    const note = decision === "REJECT" ? window.prompt("Reason for the vendor") ?? "" : undefined;
    const paymentRef = decision === "PAID" ? window.prompt("Payment reference (optional)") ?? undefined : undefined;
    try { await post(`/procurement/invoices/${iv.id}/decision`, { decision, note, paymentRef }); onChange(); toast({ tone: "ok", text: "Invoice updated" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
  };
  return (
    <div className="space-y-4">
      {r.canEdit && r.canSeeCosts && selected.length > 0 && <div className="card flex flex-wrap items-center gap-2 p-4 text-sm"><span>Issue a purchase order to:</span>{selected.map((i) => <Button key={i.id} size="sm" variant="soft" icon={<FileText className="size-3.5" />} onClick={() => setIssuing(i)}>{i.vendor?.name}</Button>)}</div>}
      {!r.purchaseOrders.length && <Empty icon={<ShoppingCart className="size-6" />} title="No purchase orders yet" text="Select vendors on the Comparison tab, then issue purchase orders here." />}
      {r.purchaseOrders.map((p) => (
        <div key={p.id} className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
            <div className="font-bold"><span className="font-mono">{p.ref}</span> · {r.invites.find((i) => i.id === p.inviteId)?.vendor?.name} <Badge tone={PO_TONE[p.status]}>{human(p.status)}</Badge></div>
            <div className="flex items-center gap-2 text-sm">{p.total != null && <b>{fmtMoney(p.total, p.currency)}</b>}
              {r.canEdit && PO_TRANSITIONS[p.status as PoStatus].filter((s) => ["IN_DELIVERY", "DELIVERED", "CANCELLED"].includes(s)).map((s) => <Button key={s} size="sm" variant={s === "CANCELLED" ? "danger" : "ghost"} onClick={async () => { try { await post(`/procurement/purchase-orders/${p.id}/status`, { to: s }); onChange(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>{s === "CANCELLED" ? "Cancel" : `Mark ${human(s).toLowerCase()}`}</Button>)}</div>
          </div>
          <div className="grid gap-4 p-4 lg:grid-cols-3">
            <div className="text-sm lg:col-span-2">
              {p.lines && <div className="scroll-thin overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Item</th><th>Qty</th><th>Unit</th><th className="text-right">Total</th></tr></thead><tbody>{p.lines.map((l, i) => <tr key={i}><td>{l.description}</td><td>{l.quantity}</td><td>{fmtMoney(l.unitCost, p.currency)}</td><td className="text-right">{fmtMoney(l.total, p.currency)}</td></tr>)}</tbody></table></div>}
              <div className="mt-3 font-semibold">Invoices</div>
              {!p.invoices.length && <div className="muted">None yet. The vendor submits invoices in their portal after delivery.</div>}
              {p.invoices.map((iv) => (
                <div key={iv.id} className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border p-2"><Receipt className="size-4 muted" /><b>{iv.number}</b>{iv.amount != null && <span>{fmtMoney(iv.amount, iv.currency)}</span>}<Badge tone={iv.status === "PAID" ? "ok" : iv.status === "REJECTED" ? "bad" : iv.status === "APPROVED" ? "accent" : "info"}>{human(iv.status)}</Badge><span className="text-xs muted">{fmtDate(iv.submittedAt)}{iv.paymentRef ? ` · ref ${iv.paymentRef}` : ""}</span>
                  {iv.attachmentIds.map((a) => <a key={a} className="text-xs text-(--accent)" href={fileUrl(a)}>file</a>)}
                  {r.canEdit && r.canSeeCosts && iv.status === "SUBMITTED" && <><Button size="sm" variant="soft" onClick={() => decide(iv, "APPROVE")}>Approve</Button><Button size="sm" variant="ghost" onClick={() => decide(iv, "REJECT")}>Reject</Button></>}
                  {r.canEdit && r.canSeeCosts && iv.status === "APPROVED" && <Button size="sm" variant="soft" onClick={() => decide(iv, "PAID")}>Mark paid</Button>}
                </div>
              ))}
            </div>
            <div className="text-xs">
              <div className="mb-1 font-semibold">Timeline</div>
              {p.history.map((h, i) => <div key={i} className="muted">{fmtDateTime(h.at)} · {human(h.to)}{h.byVendor ? " (vendor)" : ""}{h.note ? ` · ${h.note}` : ""}</div>)}
              {!!p.deliveries.length && <><div className="mb-1 mt-3 font-semibold">Deliveries</div>{p.deliveries.map((d, i) => <div key={i} className="muted">{fmtDateTime(d.at)} · {d.delivered} delivered{d.note ? ` · ${d.note}` : ""}</div>)}</>}
            </div>
          </div>
        </div>
      ))}
      {issuing && <IssuePoModal r={r} inv={issuing} onClose={() => setIssuing(null)} onDone={() => { setIssuing(null); onChange(); }} />}
    </div>
  );
}

function IssuePoModal({ r, inv, onClose, onDone }: { r: Rfq; inv: Invite; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const alloc = (r.requirements as (Req & { allocation?: { inviteId: string }[] })[]).filter((q) => q.allocation?.some((a) => a.inviteId === inv.id));
  const q = inv.quotes[0];
  const [lines, setLines] = useState(() => (alloc.length ? alloc : r.requirements).map((x) => { const l = q?.lines.find((y) => y.country === x.country); return { country: x.country, description: `${cname(x.country)} completes`, quantity: String(Math.min(x.sampleSize, l?.feasible ?? x.sampleSize)), unitCost: String(l?.cpi ?? "") }; }));
  const [terms, setTerms] = useState(q?.paymentTerms ?? "");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  const total = lines.reduce((a, l) => a + Number(l.quantity || 0) * Number(l.unitCost || 0), 0);
  return (
    <Modal open onClose={onClose} wide title={`Purchase order for ${inv.vendor?.name}`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" loading={busy} onClick={async () => {
      setBusy(true);
      try { const po = await post<{ ref: string; emailed: boolean }>("/procurement/purchase-orders", { inviteId: inv.id, lines: lines.map((l) => ({ ...l, quantity: Number(l.quantity) })), terms: terms || undefined, dueDate: due || undefined }); toast({ tone: "ok", text: `${po.ref} issued${po.emailed ? " and e-mailed" : ". The vendor sees it in their portal."}` }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
      setBusy(false);
    }}>Issue purchase order</Button></>}>
      <div className="space-y-3">
        <div className="scroll-thin overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Description</th><th>Qty</th><th>Unit cost ({q?.currency})</th><th className="text-right">Total</th></tr></thead>
          <tbody>{lines.map((l, i) => (
            <tr key={i}><td><input aria-label="Description" className="w-56 inp inp-cell" value={l.description} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, description: e.target.value } : x)))} /></td>
              <td><input aria-label="Quantity" className="w-20 inp inp-cell" value={l.quantity} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))} /></td>
              <td><input aria-label="Unit cost" className="w-24 inp inp-cell" value={l.unitCost} onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, unitCost: e.target.value } : x)))} /></td>
              <td className="text-right">{fmtMoney(Number(l.quantity || 0) * Number(l.unitCost || 0), q?.currency)}</td></tr>
          ))}</tbody></table></div>
        <div className="text-right font-bold">Total {fmtMoney(total, q?.currency)}</div>
        <div className="grid gap-3 md:grid-cols-2"><Field label="Terms"><Input value={terms} onChange={(e) => setTerms(e.target.value)} /></Field><Field label="Delivery due"><Input type="date" value={due} onChange={(e) => setDue(e.target.value)} /></Field></div>
      </div>
    </Modal>
  );
}

/** Client negotiation for a bid (spec 33): kept separate from vendor negotiation. */
export function ClientNegotiation({ bidId, editable }: { bidId: string; editable: boolean }) {
  const { data, mutate } = useApi<{ entries: Neg[]; original: string | null; agreed: string | null; concession: string | null; currency: string }>(`/procurement/negotiations/bid/${bidId}`);
  const toast = useToast();
  const [kind, setKind] = useState("CLIENT_COUNTER");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  if (!data) return <Skeleton className="h-40" />;
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_340px]">
      <div className="card p-4">
        <div className="mb-3 grid grid-cols-3 gap-3"><Stat label="Original quotation" value={data.original ? fmtMoney(data.original, data.currency) : "—"} /><Stat label="Agreed" value={data.agreed ? fmtMoney(data.agreed, data.currency) : "—"} /><Stat label="Concession" value={data.concession ? fmtMoney(data.concession, data.currency) : "—"} /></div>
        {!data.entries.length && <div className="text-sm muted">No client negotiation recorded yet.</div>}
        <ol className="space-y-2">{data.entries.map((n) => <li key={n.id} className="flex flex-wrap items-center gap-2 text-sm"><Gavel className="size-3.5 muted" /><Badge tone="accent">{human(n.kind.replace("CLIENT_", ""))}</Badge>{n.amount != null && <b>{fmtMoney(n.amount, data.currency)}</b>}<span className="muted">{n.note}</span><span className="text-xs muted">{fmtDateTime(n.createdAt)}</span></li>)}</ol>
      </div>
      {editable && (
        <div className="card space-y-3 p-4">
          <div className="font-bold">Record client negotiation</div>
          <Select value={kind} onChange={(e) => setKind(e.target.value)}><option value="ORIGINAL">Original quotation</option><option value="CLIENT_COUNTER">Client counteroffer</option><option value="REVISED">Our revised offer</option><option value="DISCOUNT">Discount given</option><option value="AGREED">Agreed price</option><option value="NOTE">Note</option></Select>
          {kind !== "NOTE" && <Input placeholder="Total amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />}
          <Textarea rows={3} placeholder="Note" value={note} onChange={(e) => setNote(e.target.value)} />
          <Button variant="primary" onClick={async () => { try { await post(`/procurement/negotiations/bid/${bidId}`, { kind, amount: kind === "NOTE" ? undefined : amount, note: note || undefined }); setAmount(""); setNote(""); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Record</Button>
        </div>
      )}
    </div>
  );
}

