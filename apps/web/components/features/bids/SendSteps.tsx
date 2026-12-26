"use client";
import { ScopeCard } from "../catalogue/ScopeCard";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AlertTriangle, ArrowLeft, CheckCircle2, Clock, Download, ExternalLink, FileText, Plus } from "lucide-react";
import { BID_STATUS_LABELS, type BidStatus } from "@sampbidx/core";
import { Button, Field, Select, Skeleton, StatusBadge, Textarea, errorText, CardTitle } from "@/components/ui";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { post, put } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { CountriesPanel, type Bid } from "../Bids";
import { SmartMailer } from "../Mailer";
import { useLibrary } from "../Templates";
import { DesignGallery } from "../quote/DesignGallery";
import { LockBanner, useAct, useLock, useQuery } from "../ops/bits";
import { RequestDetails, type RequestRow, type RequestSpace } from "../ops/RfqDetail";
import { TermsChoice, type QuoteTerms } from "../ops/Commercial";
import { PricingPanel } from "./Pricing";
import { PdfView } from "./PdfView";
import { STEPS, StepBar, Steps, openStep, stepIndex, type Bar, type StepKey } from "./Steps";
import { CompanyName } from "@/components/features/logos/Mark";

type Sent = { items: { id: string; submittedAt: string; recipient: string | null }[] };
const OPEN = ["draft", "under_analysis", "procurement_pending", "quotation_prepared", "approval_pending", "approved", "revised"];

/** A bid step by step: details, countries, price, the PDF as the client sees it, and the e-mail. */
export function SendSteps({ base, id }: { base: string; id: string }) {
  const { data: me } = useMe(); const { q, set } = useQuery(); const [theme, setTheme] = useState<string | null>(null);
  const { data: bid, error, mutate } = useApi<Bid>(`/bids/${id}`, { refreshInterval: 20_000 });
  const rfq = bid?.rfqId && canUse(me, "rfqs") ? bid.rfqId : null;
  const { data: r, mutate: againR } = useApi<RequestRow>(rfq ? `/rfqs/${rfq}` : null); const { data: w, mutate: againW } = useApi<RequestSpace>(rfq ? `/ops/rfqs/${rfq}/workspace` : null);
  const mayWrite = !!bid?.canChange && canDo(me, "bids", "edit"); const lock = useLock("bids", id, mayWrite);
  if (error && !bid) return <div className="card p-6 text-sm">{errorText(error)}</div>;
  if (!bid || !me) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-96" /></div>;
  const reach: StepKey = openStep(bid) ?? "email"; const asked = STEPS.some(([k]) => k === q.step) ? (q.step as StepKey) : reach;
  // A step that is not open yet leads to the one that has to be done first.
  const at = stepIndex(asked) > stepIndex(reach) ? reach : asked;
  const go = (k: StepKey) => { set({ step: k }, true); window.scrollTo({ top: 0 }); };
  const edit = mayWrite && !lock.other && OPEN.includes(bid.status); const again = ["approved", "approval_pending"].includes(bid.status);
  const sell = canUse(me, "view_selling");
  const reload = async () => { await Promise.all([mutate(), againR(), againW()]); };
  const bar = (next: StepKey, back?: StepKey, must = false): Bar => function PanelBar({ dirty, busy, save, problem }) {
    return <StepBar back={back && (() => go(back))} label="Next" busy={busy} disabled={edit && !!problem} note={edit && problem ? <span className="text-(--warn)">{problem}</span> : null}
      onNext={async () => { if (edit && (dirty || must) && !(await save())) return; await reload(); go(next); }} />;
  };
  return (
    <div className="pb-24" onInputCapture={lock.onInputCapture}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2 text-sm"><Link href={`${base}/bids`} className="inline-flex items-center gap-1.5 muted hover:text-(--text)"><ArrowLeft className="size-4 rtl:rotate-180" />Bids</Link>
        <Link href={`${base}/bids/${id}`} className="inline-flex items-center gap-1.5 font-semibold text-(--accent)">Open the full bid<ExternalLink className="size-3.5" /></Link></div>
      <h1 className="flex flex-wrap items-center gap-2 text-2xl font-extrabold tracking-tight"><span data-no-translate>{bid.title}</span><StatusBadge status={bid.status} label={BID_STATUS_LABELS[bid.status as BidStatus]} /></h1>
      <p className="mb-5 mt-1 flex flex-wrap items-center gap-2 text-sm muted" data-no-translate><span className="font-mono">{bid.ref}</span><CompanyName id={bid.client.id} name={bid.client.name} /></p>
      <Steps at={at} reach={reach} onGo={go} />
      {OPEN.includes(bid.status) && lock.other && <LockBanner lock={lock} canEdit={mayWrite} canOverride={canDo(me, "rfq_override", "manage")} />}
      {edit && again && ["countries", "pricing"].includes(at) && <p className="mb-4 rounded-xl border bg-(--surface-2) px-4 py-2.5 text-sm">If you change something here, the quotation has to be confirmed again in step 5.</p>}
      {at === "scope" && <>{bid.scope ? <ScopeCard bid={bid} editable={edit} onChange={reload} /> : <div className="card p-6 text-sm muted">This bid is from before services were chosen by industry. Its services are in the step “Countries and quantities”.</div>}<StepBar label="Next" onNext={() => go("details")} /></>}
      {at === "details" && (rfq ? r && w ? <RequestDetails r={r} w={w} base={base} bidId={id} edit={w.rights.edit && edit} reload={reload} bar={bar("countries", "scope")} /> : <Skeleton className="h-96" /> : <StepBar back={() => go("scope")} label="Next" onNext={() => go("countries")} />)}
      {at === "countries" && <CountriesPanel key={bid.countries.length} bid={bid} editable={edit} onChange={mutate} bar={bar("pricing", "details")} />}
      {at === "pricing" && (sell ? <PricingPanel key={JSON.stringify(bid.countries.map((c) => c.values))} bid={bid} editable={edit} onSaved={() => void mutate()} bar={bar("pdf", "countries", !bid.pricingInput || ["draft", "under_analysis", "procurement_pending"].includes(bid.status))} /> : <NoPrices />)}
      {at === "pdf" && (sell ? <PdfStep bid={bid} edit={edit} theme={theme} setTheme={setTheme} reload={reload} go={go} /> : <NoPrices />)}
      {at === "email" && (bid.status === "approved" ? <EmailStep bid={bid} edit={edit} theme={theme} contact={(r?.contactEmail as string | null | undefined) || null} reload={reload} go={go} /> : <SentCard base={base} bid={bid} />)}
    </div>
  );
}
const NoPrices = () => <div className="card p-6 text-sm">You do not have access to prices. A person with access to them goes on from here.</div>;

/** The quotation exactly as the client gets it. "Next" confirms it: that is the approval, or the request for one. */
function PdfStep({ bid, edit, theme, setTheme, reload, go }: { bid: Bid; edit: boolean; theme: string | null; setTheme: (v: string) => void; reload: () => Promise<void>; go: (k: StepKey) => void }) {
  const { data: me } = useMe(); const { data: lib } = useLibrary(); const { act, busy } = useAct(); const [ack, setAck] = useState(false);
  const { data: d, mutate } = useApi<{ details: Record<string, string>; editable: boolean; terms: QuoteTerms }>(`/ops/bids/${bid.id}/quotation`); const [notes, setNotes] = useState<string | null>(null);
  const saved = d?.details.notes ?? ""; const text = notes ?? saved;
  const design = theme ?? lib?.defaultPdfTheme ?? "";
  const pending = bid.approvals.find((a) => a.status === "PENDING"); const waiting = bid.status === "approval_pending"; const approved = bid.status === "approved";
  // Whoever may approve their own quotation confirms it here. Everybody else asks for the approval of a second person.
  const decides = canDo(me, "approvals", "approve") && (waiting ? (pending?.level !== "SUPER" || me?.level === "super") && (pending?.requestedById !== me?.id || bid.approvesOwn) : bid.approvesOwn);
  const exceptions = bid.pricingResult?.warnings?.filter((x) => x.requiresApproval) ?? [];
  const rewrite = edit && !!d?.editable && (!(approved || waiting) || bid.approvesOwn);
  const url = `/api/bids/${bid.id}/documents/preview?theme=${design}&v=${encodeURIComponent(`${bid.updatedAt ?? ""}${saved.length}`)}`;
  const store = async () => { if (notes === null || notes === saved) return; await put(`/ops/bids/${bid.id}/quotation`, { notes, confirmCancelApproval: true }); await mutate(); setNotes(null); await reload(); };
  const next = () => act("next", async () => {
    const changed = notes !== null && notes !== saved; await store();
    if (approved && !changed) return go("email");
    let status = waiting && !changed ? "approval_pending" : "quotation_prepared";
    if (bid.status === "revised") await post(`/bids/${bid.id}/status`, { to: "quotation_prepared" });
    if (status === "quotation_prepared") status = (await post<{ status: string }>(`/bids/${bid.id}/submit`, {})).status;
    if (status === "approval_pending" && decides) status = (await post<{ status: string }>(`/bids/${bid.id}/approve`, { acknowledgeWarnings: ack })).status;
    await reload(); if (status === "approved") go("email");
  });
  const chooseTerms = (termIds: string[] | null) => act("terms", async () => { await put(`/ops/bids/${bid.id}/quotation`, { termIds, confirmCancelApproval: true }); await mutate(); await reload(); });
  const download = (format: "pdf" | "docx") => act(format, async () => {
    if (rewrite) await store();
    const res = await fetch(`/api/bids/${bid.id}/documents/download?format=${format}&theme=${design}`, { credentials: "same-origin" }); if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { message?: string }).message ?? "The file could not be made");
    const a = document.createElement("a"); a.href = URL.createObjectURL(await res.blob()); a.download = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? `${bid.ref}.${format}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  });
  const stuck = waiting && !decides; const needsAck = !approved && decides && exceptions.length > 0;
  return (
    <>
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="order-2 lg:order-1">{lib ? canUse(me, "pdf_documents") ? <PdfView url={url} title={bid.title} /> : <p className="card p-5 text-sm">You do not have access to PDF documents.</p> : <Skeleton className="h-96" />}</div>
        <aside className="order-1 h-fit space-y-4 lg:order-2">
          {stuck && <div role="status" className="card flex gap-3 border-(--accent)! p-5 text-sm"><Clock className="size-5 shrink-0 text-(--accent)" /><div><b>Waiting for approval</b><p className="mt-1 muted">{pending?.level === "SUPER" ? "A Super Admin has to approve this quotation. You can send it as soon as that is done." : "Another person has to approve this quotation. You can send it as soon as that is done."}</p></div></div>}
          <section className="card space-y-4 p-5"><div><CardTitle>This is what the client gets</CardTitle><p className="text-xs muted">Scroll through the pages. Go back to change countries or prices.</p></div>
            {lib && canUse(me, "pdf_documents") && <div><div className="mb-1.5 text-[0.8rem] font-semibold">Download</div><div className="grid grid-cols-2 gap-2"><Button variant="outline" icon={<Download className="size-4" />} loading={busy === "pdf"} onClick={() => download("pdf")}>PDF</Button><Button variant="outline" icon={<FileText className="size-4" />} loading={busy === "docx"} onClick={() => download("docx")}>Word</Button></div><p className="mt-1.5 text-xs muted">{approved ? "Word has the same layout and can be edited." : "Word has the same layout and can be edited. Until the approval both files are marked as a preview."}</p></div>}
            <details><summary className="cursor-pointer select-none text-sm font-semibold">Change the design</summary><div className="mt-3"><DesignGallery small value={design} onChange={setTheme} /></div></details>
            <Field label="Remarks for the client" hint="Optional. Printed in the PDF."><Textarea rows={3} disabled={!rewrite} value={text} onChange={(e) => setNotes(e.target.value)} onBlur={() => void act("notes", store)} /></Field>
            {d && <details><summary className="cursor-pointer select-none text-sm font-semibold">Choose the terms and conditions</summary><div className="mt-3"><TermsChoice terms={d.terms} value={undefined} onChange={chooseTerms} edit={rewrite && busy !== "terms"} /></div></details>}</section>
          {!approved && exceptions.length > 0 && <section className="card space-y-3 p-5 text-sm">{exceptions.map((x, i) => <p key={i} className="flex gap-2"><AlertTriangle className="mt-0.5 size-4 shrink-0 text-(--warn)" />{x.message}</p>)}{decides && <label className="flex items-start gap-2 font-semibold"><input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} />I have seen this and want to go on</label>}</section>}
        </aside>
      </div>
      <StepBar back={() => go("pricing")} busy={busy === "next"} disabled={stuck || (needsAck && !ack) || (!edit && !decides)} label={approved || decides ? "The PDF is right, next" : waiting ? "Waiting for approval" : "Send for approval"} onNext={next} />
    </>
  );
}

function EmailStep({ bid, edit, theme, contact, reload, go }: { bid: Bid; edit: boolean; theme: string | null; contact: string | null; reload: () => Promise<void>; go: (k: StepKey) => void }) {
  const { data: me } = useMe(); const mail = canUse(me, "mailer", "edit") && edit; const back = () => go("pdf");
  const other = edit && <OtherWay bid={bid} theme={theme} reload={reload} open={!mail} />;
  if (!mail) return <><p className="card mb-4 p-5 text-sm">You cannot send e-mails from here. Download the PDF, or ask a person with access to the mailer.</p>{other}<StepBar back={back} label="" /></>;
  return <><SmartMailer bid={bid} guided={{ theme, contact, back }} onClose={() => undefined} onSent={() => void reload()} />{other}</>;
}

/** For clients who want the quotation in a portal, on paper, or from the person's own mailbox. */
function OtherWay({ bid, theme, reload, open }: { bid: Bid; theme: string | null; reload: () => Promise<void>; open: boolean }) {
  const { data: me } = useMe(); const { act, busy } = useAct(); const [method, setMethod] = useState("OTHER");
  const pdf = canUse(me, "pdf_documents", "edit"), mark = canUse(me, "submissions", "edit"); if (!pdf && !mark) return null;
  const download = () => act("pdf", async () => { const d = await post<{ attachmentId: string }>(`/bids/${bid.id}/documents`, { type: "QUOTATION", ...(theme ? { theme } : {}) }); const a = document.createElement("a"); a.href = `/api/files/${d.attachmentId}`; a.download = ""; a.click(); });
  return (
    <details className="card mt-5 p-5" open={open}><summary className="cursor-pointer select-none text-sm font-semibold">Send it another way</summary>
      <p className="mt-2 text-sm muted">Download the PDF, send it yourself, and mark the bid as sent.</p>
      <div className="mt-3 flex flex-wrap items-end gap-3">{pdf && <Button variant="outline" icon={<Download className="size-4" />} loading={busy === "pdf"} onClick={download}>Download PDF</Button>}
        {mark && <><Field label="How was it sent?"><Select value={method} onChange={(e) => setMethod(e.target.value)}><option value="OTHER">Own mailbox or other</option><option value="CLIENT_PORTAL">Client portal</option><option value="TENDER_PORTAL">Tender or procurement portal</option><option value="COURIER">Courier or hand delivery</option></Select></Field>
          <Button variant="soft" loading={busy === "mark"} onClick={() => act("mark", async () => { await post(`/ops/bids/${bid.id}/submissions`, { method, attachmentIds: [] }); await reload(); }, "Marked as sent")}>Mark as sent</Button></>}</div>
    </details>
  );
}

function SentCard({ base, bid }: { base: string; bid: Bid }) {
  const { data: me } = useMe(); const { data, mutate } = useApi<Sent>(canUse(me, "submissions") ? `/ops/bids/${bid.id}/submissions` : null); const last = data?.items[0]; const later = bid.status === "scheduled";
  useEffect(() => { void mutate(); }, [bid.status, mutate]);
  return (
    <div className="card mx-auto max-w-xl space-y-4 p-8 text-center">
      {later ? <Clock className="mx-auto size-12 text-(--accent)" /> : <CheckCircle2 className="mx-auto size-12 text-(--ok)" />}
      <h2 className="text-xl font-extrabold">{later ? "The e-mail is scheduled" : "The quotation is with the client"}</h2>
      {!later && last && <p className="text-sm muted">{last.recipient && <><span>Sent to</span> <b data-no-translate>{last.recipient}</b>, </>}<span>{fmtDateTime(last.submittedAt)}</span></p>}
      <div className="flex flex-wrap justify-center gap-2"><Link href={`${base}/bids/${bid.id}`}><Button variant="outline">Open the full bid</Button></Link><Link href={`${base}/bids/new`}><Button icon={<Plus className="size-4" />}>New bid</Button></Link></div>
    </div>
  );
}
