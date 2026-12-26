"use client";
import { useState } from "react";
import Link from "next/link";
import { FileText, Mail, PencilLine, Plus, Save, ShieldCheck } from "lucide-react";
import { TERMS_VARIABLES, type Facts, type TermsArea } from "@sampbidx/core";
import { Badge, Button, Field, Input, Modal, Select, Skeleton, Textarea, errorText } from "@/components/ui";
import { api, post, put } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { fmtDateTime } from "@/lib/format";
import { MasterOne } from "../MasterPick";
import { One, Picker, useAct } from "../ops/bits";
import { PdfView } from "../bids/PdfView";
import { Clauses, Issues, Trace, type BidClause, type Issue, type TraceRow } from "./BidParts";
import { ExceptionCard, type ExceptionRow } from "./Setup";

export interface BidTermsData {
  status: string; revisionNumber: number; frozen: boolean; automatic: boolean; clauses: BidClause[]; templates: { id: string; ref: string; name: string; version: number; added: boolean }[]; rules: { id: string; ref: string; name: string }[]; trace: TraceRow[]; issues: Issue[]; facts: Facts; advancePercent: string | null; revision: { from: number; differs: boolean; use: "ORIGINAL" | "UPDATED" | null; reason: string | null } | null;
  picks: { termIds: string[] | null; termTemplates: string[]; termsFacts: Record<string, string | null>; termValues: Record<string, string> }; others: { id: string; ref: string; name: string }[]; areas: TermsArea[]; /** Industry and services were chosen on the bid */ chosen: boolean; exceptions: ExceptionRow[]; documents: { id: string; ref: string; version: number; revision: number; attachmentId: string; createdAt: string; createdBy: string | null; clauses: unknown[]; mails: { id: string; subject: string; to: string[]; status: string; sentAt: string | null; createdAt: string }[] }[];
  notice: string; attaches: boolean; mayRemove: boolean; editable: boolean; canDecide: boolean;
}
export const useBidTerms = (bidId: string) => { const { data: me } = useMe(); return useApi<BidTermsData>(canUse(me, "terms") ? `/terms/bids/${bidId}` : null); };
const label = (k: string) => TERMS_VARIABLES.find((v) => v.key === k)?.label ?? k.replace(/_/g, " ");

/** The terms of one bid: what applies, why, what is missing, and everything a person may decide about them. */
export function BidTerms({ bidId, blocked, onSaved }: { bidId: string; blocked?: boolean; onSaved?: () => unknown }) {
  const { data: me } = useMe(); const { data: d, error, mutate } = useBidTerms(bidId); const { act, busy } = useAct(); const [ask, setAsk] = useState<{ text: string; body: object } | null>(null); const [see, setSee] = useState(0); const [ex, setEx] = useState<{ kind: "CHANGE" | "REMOVE" | "ADD"; c?: BidClause } | null>(null); const [values, setValues] = useState<Record<string, string>>({}); const [why, setWhy] = useState<{ use: "ORIGINAL" | "UPDATED"; reason: string } | null>(null);
  if (!d) return error ? <p className="card p-5 text-sm">{errorText(error)}</p> : !canUse(me, "terms") && me ? <p className="card p-5 text-sm">You do not have access to the terms and conditions.</p> : <Skeleton className="h-72" />;
  const edit = d.editable && !blocked, open = edit && !d.frozen; const reload = async () => { await mutate(); await onSaved?.(); };
  const store = (key: string, body: object, ok = "Saved", sure = false) => act(key, async () => { try { await put(`/ops/bids/${bidId}/quotation`, { ...body, confirmCancelApproval: sure }); setAsk(null); await reload(); } catch (e) { const b = (e as { body?: { needsConfirmation?: boolean; message?: string } }).body; if (!b?.needsConfirmation) throw e; setAsk({ text: b.message ?? "", body }); } }, ok);
  const on = d.clauses.filter((c) => c.on), missing = [...new Set(d.issues.flatMap((i) => (i.code === "MISSING_VALUE" ? i.variables ?? [] : [])))]; const fixAdvance = d.issues.some((i) => i.code === "ADVANCE") && d.advancePercent;
  const pick = (c: BidClause) => store("pick", { termIds: d.clauses.filter((x) => (x.id === c.id ? !x.on : x.on)).map((x) => x.id) }); const fact = (k: string, v: string) => store("fact", { termsFacts: { ...d.picks.termsFacts, [k]: v || null } });
  const area = d.facts.industry?.[0] ?? "", services = d.areas.find((a) => a.key === area)?.services.filter((s) => s.active !== false) ?? [];
  const waiting = d.exceptions.filter((e) => e.status === "PENDING").length;
  return (
    <div className="@container"><div className="grid grid-cols-[minmax(0,1fr)] gap-5 @4xl:grid-cols-[minmax(0,1fr)_21rem]">
      <div className="min-w-0 space-y-4">
        {d.revision?.differs && !d.frozen && <section className="card space-y-3 border-(--warn)! p-5"><h3 className="font-bold">The terms changed since revision {d.revision.from}</h3><p className="text-sm muted">Decide which terms this revised quotation carries. The reason is kept in the history.</p>{d.revision.use && <p className="text-sm"><Badge tone="ok">{d.revision.use === "ORIGINAL" ? "Original terms" : "Updated terms"}</Badge> <span data-no-translate>{d.revision.reason}</span></p>}{open && <div className="flex flex-wrap gap-2"><Button size="sm" variant={d.revision.use === "ORIGINAL" ? "primary" : "soft"} onClick={() => setWhy({ use: "ORIGINAL", reason: "" })}>Keep the original terms</Button><Button size="sm" variant={d.revision.use === "UPDATED" ? "primary" : "soft"} onClick={() => setWhy({ use: "UPDATED", reason: "" })}>Use the updated terms</Button></div>}</section>}
        <Issues list={d.issues.filter((i) => i.code !== "REVISION")} />
        {open && fixAdvance && <div><Button size="sm" loading={busy === "adv"} onClick={() => act("adv", async () => { const b = await api<{ pricingInput: object }>(`/bids/${bidId}`); await put(`/bids/${bidId}/pricing`, { ...b.pricingInput, advance: { type: "percent", value: d.advancePercent } }); await reload(); }, "The price now asks for the same advance payment")}>Use {d.advancePercent}% in the price</Button></div>}
        {open && missing.length > 0 && <section className="card space-y-3 p-5"><h3 className="font-bold">Fill in what is missing</h3><div className="grid gap-3 sm:grid-cols-2">{missing.map((k) => <Field key={k} label={label(k)}><Input value={values[k] ?? ""} onChange={(e) => setValues({ ...values, [k]: e.target.value })} /></Field>)}</div><Button size="sm" icon={<Save className="size-4" />} loading={busy === "val"} disabled={!missing.some((k) => values[k]?.trim())} onClick={() => store("val", { termValues: { ...d.picks.termValues, ...Object.fromEntries(Object.entries(values).filter(([, v]) => v.trim())) } })}>Save values</Button></section>}
        <section className="card space-y-4 p-5">
          <div className="flex flex-wrap items-center gap-2"><h3 className="font-bold"><span>Terms and conditions</span> <span className="muted">({on.length})</span></h3>{d.frozen ? <Badge tone="ok">Fixed with the quotation</Badge> : <Badge tone="info">{d.automatic ? "Chosen automatically" : "Changed by hand"}</Badge>}{d.advancePercent && <Badge tone="warn">Advance payment {d.advancePercent}%</Badge>}
            <span className="ms-auto flex flex-wrap gap-2">{open && !d.automatic && <Button size="sm" variant="ghost" loading={busy === "auto"} onClick={() => store("auto", { termIds: null })}>Back to automatic</Button>}{canUse(me, "view_selling") && on.length > 0 && <Button size="sm" variant="soft" icon={<FileText className="size-3.5" />} onClick={() => setSee(Date.now())}>Show the PDF</Button>}</span></div>
          {!on.length ? <p className="text-sm muted"><span>No terms fit this bid yet.</span> <Link href="/app/terms" className="font-semibold text-(--accent)">Open terms and conditions</Link></p> : null}
          {d.clauses.length > 0 && <Clauses list={d.clauses} pick={open && busy !== "pick" ? pick : undefined} extra={(c) => open && !c.uploaded && c.on ? <div className="flex flex-wrap gap-3 pt-0.5"><button type="button" className="text-xs font-semibold text-(--accent)" onClick={() => setEx({ kind: "CHANGE", c })}>Ask for other text</button>{c.mandatory && <button type="button" className="text-xs font-semibold text-(--accent)" onClick={() => setEx({ kind: "REMOVE", c })}>Ask to leave it out</button>}</div> : null} />}
          {open && <Button size="sm" variant="soft" icon={<Plus className="size-4" />} onClick={() => setEx({ kind: "ADD" })}>Ask for an additional clause</Button>}
          <Trace list={d.trace} />
        </section>
        {d.exceptions.length > 0 && <section className="card space-y-3 p-5"><h3 className="flex items-center gap-2 font-bold">Exceptions for this bid{waiting > 0 && <Badge tone="warn">{waiting}</Badge>}</h3>{d.exceptions.map((e) => <ExceptionCard key={e.id} e={e} canDecide={d.canDecide} canWithdraw={open} onDone={() => void reload()} />)}</section>}
      </div>
      <aside className="min-w-0 space-y-4">
        <section className="card space-y-3 p-5"><h3 className="font-bold">What decides</h3>
          {!d.chosen && <Field label="Industry"><Select disabled={!open || !!busy} value={area} onChange={(e) => store("fact", { termsFacts: { ...d.picks.termsFacts, industry: e.target.value || null, service: null } })}><option value="">Not chosen</option>{area && !d.areas.some((a) => a.key === area) && <option value={area}>{area}</option>}{d.areas.map((a) => <option key={a.key} value={a.key}>{a.name}</option>)}</Select></Field>}
          {!d.chosen && services.length > 0 && <Field label="Service"><Select disabled={!open || !!busy} value={d.facts.service?.[0] ?? ""} onChange={(e) => fact("service", e.target.value)}><option value="">Not chosen</option>{services.map((s) => <option key={s.key} value={s.key}>{s.name}</option>)}</Select></Field>}
          <Field label="Pricing method"><MasterOne list="pricingMethods" label="Pricing method" disabled={!open} value={d.facts.pricingMethod?.[0] ?? ""} onChange={(v) => void fact("pricingMethod", v)} /></Field><Field label="Sample type"><MasterOne list="sampleTypes" label="Sample type" disabled={!open} value={d.facts.sampleType?.[0] ?? ""} onChange={(v) => void fact("sampleType", v)} /></Field>
          {d.chosen && <p className="text-xs muted">Industry, products and services are the ones chosen on the bid.</p>}
          <p className="text-xs muted">Methodology, project type, countries, client and payment terms come from the bid itself.</p>
          <div><div className="mb-1.5 text-[0.8rem] font-semibold">Templates in use</div>{d.templates.length ? <ul className="space-y-1 text-sm">{d.templates.map((t) => <li key={t.id}><span data-no-translate>{t.name}</span> <span className="text-xs muted">{t.ref} v{t.version}</span></li>)}</ul> : <p className="text-sm muted">None</p>}</div>
          {open && (d.others.length > 0 || d.picks.termTemplates.length > 0) && <Field label="Add another template"><Picker multiple label="Add another template" options={[...d.templates.filter((t) => d.picks.termTemplates.includes(t.id)), ...d.others].map((t) => ({ value: t.id, label: t.name, hint: t.ref }))} value={d.picks.termTemplates} onChange={(v) => void store("tpl", { termTemplates: v })} /></Field>}
        </section>
        <section className="card space-y-3 p-5"><h3 className="flex items-center gap-2 font-bold"><Mail className="size-4 text-(--accent)" />Terms PDFs</h3>{!d.documents.length ? <p className="text-sm muted">{d.attaches ? "The PDF is made and attached when the quotation is sent." : "The terms are not attached to e-mails of this bid."}</p> : <ul className="space-y-3 text-sm">{d.documents.map((x) => <li key={x.id}><a className="font-semibold text-(--accent)" href={`/api/files/${x.attachmentId}`} target="_blank" rel="noreferrer">{x.ref} v{x.version}</a> <span className="text-xs muted">Rev {x.revision} · {fmtDateTime(x.createdAt)}</span>{x.mails.map((m) => <div key={m.id} className="text-xs muted"><span>{["SENT", "DELIVERED"].includes(m.status) ? "Sent" : "Not sent yet"}</span>: <span data-no-translate>{m.subject}, {m.to.join(", ")}</span>, {fmtDateTime(m.sentAt ?? m.createdAt)}</div>)}</li>)}</ul>}
          <p className="flex items-start gap-1.5 text-xs muted"><ShieldCheck className="mt-0.5 size-3.5 shrink-0" /><span>{d.notice}</span></p></section>
      </aside>
      {ex && <AskModal bidId={bidId} ex={ex} onClose={() => setEx(null)} onDone={async () => { setEx(null); await reload(); }} />}
      {why && <Modal open onClose={() => setWhy(null)} title={why.use === "ORIGINAL" ? "Keep the original terms" : "Use the updated terms"} footer={<><Button variant="ghost" onClick={() => setWhy(null)}>Cancel</Button><Button loading={busy === "basis"} disabled={why.reason.trim().length < 5} onClick={async () => { if (await store("basis", { termsBasis: why })) setWhy(null); }}>Save</Button></>}><Field label="Reason" required><Textarea rows={3} value={why.reason} onChange={(e) => setWhy({ ...why, reason: e.target.value })} /></Field></Modal>}
      <Modal open={!!ask} onClose={() => setAsk(null)} title="This cancels the approval" footer={<><Button variant="ghost" onClick={() => setAsk(null)}>Keep the approved version</Button><Button variant="danger" onClick={() => ask && void store("sure", ask.body, "Saved", true)}>Change and cancel approval</Button></>}><p className="text-sm">{ask?.text}</p></Modal>
      {see > 0 && <Modal open wide onClose={() => setSee(0)} title="Terms and Conditions" text="As it goes to the client. Nothing is sent from here."><PdfView url={`/api/terms/bids/${bidId}/preview?v=${see}`} title="Terms and Conditions" /></Modal>}
    </div></div>
  );
}
function AskModal({ bidId, ex, onClose, onDone }: { bidId: string; ex: { kind: "CHANGE" | "REMOVE" | "ADD"; c?: BidClause }; onClose: () => void; onDone: () => Promise<void> }) {
  const [f, setF] = useState({ title: ex.c?.title ?? "", body: ex.c?.raw ?? "", reason: "" }); const { act, busy } = useAct(); const insert = (k: string) => setF({ ...f, body: `${f.body}{{${k}}}` });
  return (
    <Modal open wide onClose={onClose} icon={PencilLine} title={{ CHANGE: "Ask for other text", REMOVE: "Ask to leave a clause out", ADD: "Ask for an additional clause" }[ex.kind]} text="It applies to this bid only, once a person with the right to publish terms has approved it." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy === "a"} disabled={f.reason.trim().length < 5 || (ex.kind !== "REMOVE" && f.body.trim().length < 3) || (ex.kind === "ADD" && f.title.trim().length < 2)} onClick={() => act("a", async () => { await post(`/terms/bids/${bidId}/exceptions`, { kind: ex.kind, clauseId: ex.c?.id ?? null, ...(ex.kind === "REMOVE" ? {} : { title: f.title || null, body: f.body }), reason: f.reason }); await onDone(); }, "Sent for approval")}>Send for approval</Button></>}>
      <div className="space-y-4">{ex.c && <div className="rounded-xl bg-(--surface-2) p-3 text-sm"><b className="text-xs muted">Text now</b><p className="whitespace-pre-wrap" data-no-translate>{ex.c.body}</p></div>}
        {ex.kind !== "REMOVE" && <><Field label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field><Field label="Text for this bid" required><Textarea rows={5} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field><div className="flex items-center gap-2 text-xs"><span className="muted">Insert a value from the bid:</span><One small className="w-56" label="Variable" options={TERMS_VARIABLES.map((v) => ({ value: v.key, label: v.label }))} value="" onChange={insert} /></div></>}
        <Field label="Reason" required hint="The approver reads this."><Textarea rows={3} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} /></Field></div>
    </Modal>
  );
}
/** One glance for the steps to the client: how many clauses, what stands in the way, and the way in. */
export function BidTermsCard({ bidId, blocked, onSaved }: { bidId: string; blocked?: boolean; onSaved?: () => unknown }) {
  const { data: d } = useBidTerms(bidId); const [open, setOpen] = useState(false); if (!d) return null; const stop = d.issues.filter((i) => i.block), on = d.clauses.filter((c) => c.on).length;
  return <section className={`card space-y-3 p-5 text-sm ${stop.length && !d.frozen ? "border-(--bad)!" : ""}`}><div className="flex flex-wrap items-center gap-2"><h3 className="font-bold">Terms and conditions</h3>{stop.length > 0 && !d.frozen ? <Badge tone="bad">To check</Badge> : <Badge tone="ok">Complete</Badge>}</div><p className="muted"><span>{on}</span> <span>clauses</span>{d.templates.length > 0 && <>: <span data-no-translate>{d.templates.map((t) => t.name).join(", ")}</span></>}</p><Issues list={stop} /><Button size="sm" variant={stop.length ? "primary" : "soft"} onClick={() => setOpen(true)}>{stop.length ? "Check the terms" : "See or change the terms"}</Button>
    {open && <Modal open wide onClose={() => setOpen(false)} title="Terms and conditions of this bid"><BidTerms bidId={bidId} blocked={blocked} onSaved={onSaved} /></Modal>}</section>;
}
