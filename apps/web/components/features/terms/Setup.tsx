"use client";
import { useState } from "react";
import { Archive, Braces, Building2, CheckCircle2, Copy, FileText, FlaskConical, Layers, Mail, Palette, Plus, Save, ShieldCheck, Trash2, Undo2, XCircle } from "lucide-react";
import { CLAUSE_SECTIONS, areaKey, type TermsArea, type TermsSettings } from "@sampbidx/core";
import { Badge, Button, Empty, Field, FormSection, Input, Modal, Select, Skeleton, Textarea, ToggleRow, errorText } from "@/components/ui";
import { post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { fmtDateTime } from "@/lib/format";
import { Pager, Picker, ReasonModal, opts, useAct } from "../ops/bits";
import { DesignGallery } from "../quote/DesignGallery";
import { PdfView } from "../bids/PdfView";
import { Clauses, Issues, Trace, type BidClause, type Issue, type TraceRow } from "./BidParts";
import { optionsOf, useMeta, useWhenText, type Meta, type Rights } from "./shared";

/* ---------------------------------------------------------------- History */
interface Change { id: string; kind: string; ref: string | null; name: string; action: string; version: number; before: Record<string, unknown> | null; after: Record<string, unknown> | null; reason: string | null; by: string | null; at: string }
const ACTION: Record<string, string> = { CREATED: "Created", CHANGED: "Changed", SUBMITTED: "Sent for approval", APPROVED: "Published", REJECTED: "Sent back", SWITCHED_ON: "Switched on", SWITCHED_OFF: "Switched off", ARCHIVED: "Archived", RESTORED: "Restored" };
const FIELD: Record<string, string> = { title: "Title", name: "Name", body: "Text", section: "Section", mandatory: "Mandatory", when: "Conditions", priority: "Order number", effectiveFrom: "Effective from", effectiveTo: "Expires on", clauses: "Clauses", include: "Added clauses", exclude: "Clauses left out", set: "Advance payment", apply: "Used", replaces: "Takes the place of", topics: "Values to compare", description: "Description", applicability: "Commercial applicability", fallback: "Only when nothing else fits", clientId: "Client", legalReviewed: "Reviewed by legal", needsApproval: "Needs a look", audience: "For", areas: "Industries and services", pdf: "PDF design", attachFor: "E-mails with terms", vendorFor: "Vendor e-mails with terms", required: "Terms required", mayRemove: "May be left out", secondPerson: "Second person", sensitive: "Sensitive sections", variables: "Own variables", inProposal: "In the quotation" };
function Values({ v, text }: { v: Record<string, unknown> | null; text: ReturnType<typeof useWhenText> }) {
  if (!v) return <span className="muted">—</span>;
  const show = (k: string, x: unknown) => (x === null || x === undefined || x === "" ? "—" : k === "when" ? text(x as never) : typeof x === "boolean" ? (x ? "Yes" : "No") : k === "set" ? `${(x as { advancePercent?: string }).advancePercent ?? "—"}` : Array.isArray(x) ? `${x.length}` : typeof x === "object" ? Object.entries(x as object).filter(([, y]) => y !== null && typeof y !== "object" && y !== "").map(([a, b]) => `${a}: ${b}`).join(", ") || "—" : String(x));
  return <dl className="space-y-1">{Object.entries(v).filter(([k]) => k in FIELD).map(([k, x]) => <div key={k}><dt className="text-xs font-semibold muted">{FIELD[k]}</dt><dd className="whitespace-pre-wrap break-words" data-no-translate>{show(k, x)}</dd></div>)}</dl>;
}
export function HistoryList({ itemId, kind }: { itemId?: string; kind?: string }) {
  const [page, setPage] = useState(1); const { data: meta } = useMeta(); const text = useWhenText(meta); const { data, error } = useApi<{ total: number; size: number; items: Change[] }>(`/terms/history?page=${page}${itemId ? `&itemId=${itemId}` : ""}${kind ? `&kind=${kind}` : ""}`);
  if (!data) return error ? <p className="text-sm text-(--bad)">{errorText(error)}</p> : <Skeleton className="h-40" />;
  if (!data.items.length) return <Empty title="No changes yet" text="Every change is kept here with its date, person and reason." />;
  return <div className="space-y-3"><ol className="space-y-3">{data.items.map((h) => <li key={h.id} className="rounded-xl border p-3 text-sm"><div className="flex flex-wrap items-center gap-2"><Badge tone={h.action === "APPROVED" ? "ok" : h.action === "REJECTED" ? "bad" : "neutral"}>{ACTION[h.action] ?? h.action}</Badge>{!itemId && <b data-no-translate>{h.name}</b>}<span className="text-xs muted">{h.ref ? `${h.ref} · ` : ""}v{h.version} · {fmtDateTime(h.at)} · <span data-no-translate>{h.by ?? "SampBidX"}</span></span></div>{h.reason && <p className="mt-1"><span className="muted">Reason:</span> <span data-no-translate>{h.reason}</span></p>}{h.before && h.after && <details className="mt-1"><summary className="cursor-pointer select-none text-xs font-semibold text-(--accent)">Before and after</summary><div className="mt-2 grid gap-3 sm:grid-cols-2"><div className="min-w-0 rounded-lg bg-(--surface-2) p-3"><b className="text-xs">Before</b><Values v={h.before} text={text} /></div><div className="min-w-0 rounded-lg bg-(--surface-2) p-3"><b className="text-xs">After</b><Values v={h.after} text={text} /></div></div></details>}</li>)}</ol>{data.total > data.size && <Pager page={page} pageSize={data.size} total={data.total} onPage={setPage} />}</div>;
}
export const HistoryModal = ({ itemId, onClose }: { itemId: string; onClose: () => void }) => <Modal open wide onClose={onClose} title="History" text="This history cannot be changed or deleted."><HistoryList itemId={itemId} /></Modal>;
export function HistoryTab() {
  const [kind, setKind] = useState(""); return <div className="card space-y-4 p-5"><div className="flex flex-wrap items-center justify-between gap-3"><p className="text-sm muted">Every change with its person, date, reason and the text before and after. It cannot be changed or deleted.</p><Select aria-label="Kind" className="w-52!" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">Everything</option><option value="CLAUSE">Clauses</option><option value="TEMPLATE">Templates</option><option value="RULE">Rules</option><option value="SETTINGS">Settings</option></Select></div><HistoryList key={kind} kind={kind} /></div>;
}

/* ---------------------------------------------------------------- Approvals */
interface Waiting { kind: string; id: string; ref: string; name: string; version: number; first: boolean; current: Record<string, unknown>; changes: Record<string, unknown> | null; reason: string | null; by: string | null; at: string }
export interface ExceptionRow { id: string; bidId: string; clauseId: string | null; kind: "CHANGE" | "REMOVE" | "ADD"; original: { ref: string; title: string; body: string; version: number } | null; title: string | null; body: string | null; reason: string; status: string; requestedBy: string | null; requestedAt: string; decidedBy: string | null; decidedAt: string | null; comment: string | null; bid?: { id: string; ref: string; title: string; client: { name: string } } | null }
const EX_KIND = { CHANGE: "Other text", REMOVE: "Leave out", ADD: "Additional clause" }; const EX_STATE: Record<string, [string, "ok" | "warn" | "bad" | "neutral"]> = { PENDING: ["Waiting for approval", "warn"], APPROVED: ["Approved", "ok"], REJECTED: ["Refused", "bad"], WITHDRAWN: ["Withdrawn", "neutral"] };
export function ExceptionCard({ e, canDecide, canWithdraw, onDone, showBid }: { e: ExceptionRow; canDecide: boolean; canWithdraw?: boolean; onDone: () => void; showBid?: boolean }) {
  const { act, busy } = useAct(); const [no, setNo] = useState(false); const [label, tone] = EX_STATE[e.status] ?? [e.status, "neutral"];
  return (
    <article className="space-y-3 rounded-xl border p-4 text-sm">
      <div className="flex flex-wrap items-center gap-2"><Badge tone={tone}>{label}</Badge><Badge>{EX_KIND[e.kind]}</Badge><b data-no-translate>{e.title ?? e.original?.title}</b>{showBid && e.bid && <a href={`/app/bids/${e.bidId}?tab=terms`} className="font-semibold text-(--accent)" data-no-translate>{e.bid.ref}, {e.bid.client.name}</a>}</div>
      <div className="grid gap-3 sm:grid-cols-2">{e.original && <div className="min-w-0 rounded-lg bg-(--surface-2) p-3"><b className="text-xs muted">Original text</b><p className="whitespace-pre-wrap" data-no-translate>{e.original.body}</p></div>}{e.body && <div className="min-w-0 rounded-lg bg-(--surface-2) p-3"><b className="text-xs muted">Text for this bid</b><p className="whitespace-pre-wrap" data-no-translate>{e.body}</p></div>}</div>
      <p><span className="muted">Reason:</span> <span data-no-translate>{e.reason}</span></p>
      <p className="text-xs muted"><span>Asked by</span> <span data-no-translate>{e.requestedBy}</span>, {fmtDateTime(e.requestedAt)}{e.decidedAt && <> · <span>Decided by</span> <span data-no-translate>{e.decidedBy}</span>, {fmtDateTime(e.decidedAt)}</>}{e.comment && <> · <span data-no-translate>{e.comment}</span></>}</p>
      {(e.status === "PENDING" && canDecide) || (canWithdraw && ["PENDING", "APPROVED"].includes(e.status)) ? <div className="flex flex-wrap gap-2">{e.status === "PENDING" && canDecide && <><Button size="sm" icon={<CheckCircle2 className="size-3.5" />} loading={busy === "y"} onClick={() => act("y", async () => { await post(`/terms/exceptions/${e.id}/decide`, { approve: true }); onDone(); }, "Approved for this bid")}>Approve for this bid</Button><Button size="sm" variant="soft" icon={<XCircle className="size-3.5" />} onClick={() => setNo(true)}>Refuse</Button></>}{canWithdraw && <Button size="sm" variant="ghost" loading={busy === "w"} onClick={() => act("w", async () => { await post(`/terms/exceptions/${e.id}/withdraw`); onDone(); }, "Withdrawn")}>Withdraw</Button>}</div> : null}
      {no && <ReasonModal title="Refuse this exception" confirm="Refuse" danger onClose={() => setNo(false)} onSave={async (comment) => { await post(`/terms/exceptions/${e.id}/decide`, { approve: false, comment }); setNo(false); onDone(); }} />}
    </article>
  );
}
export function ApprovalsTab() {
  const { data: meta } = useMeta(); const text = useWhenText(meta); const { data, error, mutate } = useApi<{ items: Waiting[]; exceptions: ExceptionRow[] } & Rights>("/terms/approvals"); const { act, busy } = useAct(); const [back, setBack] = useState<Waiting | null>(null);
  if (!data) return error ? <div className="card p-5 text-sm">{errorText(error)}</div> : <Skeleton className="h-60" />;
  const wait = data.exceptions.filter((e) => e.status === "PENDING"), done = data.exceptions.filter((e) => e.status !== "PENDING"); const only = (w: Waiting) => Object.fromEntries(Object.keys(w.changes ?? {}).map((k) => [k, w.current[k] ?? null]));
  return (
    <div className="space-y-5">
      <section className="card space-y-4 p-5"><h2 className="font-extrabold">Changes to the library</h2>{!data.items.length && <p className="text-sm muted">Nothing waits for approval.</p>}
        {data.items.map((w) => <article key={w.id} className="space-y-3 rounded-xl border p-4 text-sm"><div className="flex flex-wrap items-center gap-2"><Badge tone="warn">{w.first ? "New" : "Change"}</Badge><b data-no-translate>{w.name}</b><span className="text-xs muted">{w.ref} · <span data-no-translate>{w.by ?? "SampBidX"}</span> · {fmtDateTime(w.at)}</span></div>{w.reason && <p><span className="muted">Reason:</span> <span data-no-translate>{w.reason}</span></p>}
          {w.changes ? <div className="grid gap-3 sm:grid-cols-2"><div className="min-w-0 rounded-lg bg-(--surface-2) p-3"><b className="text-xs">Before</b><Values v={only(w)} text={text} /></div><div className="min-w-0 rounded-lg bg-(--surface-2) p-3"><b className="text-xs">After</b><Values v={w.changes} text={text} /></div></div> : <div className="rounded-lg bg-(--surface-2) p-3"><Values v={Object.fromEntries(["title", "body", "section", "mandatory", "description", "when", "set"].filter((k) => k in w.current).map((k) => [k, w.current[k]]))} text={text} /></div>}
          {data.canApprove && <div className="flex gap-2"><Button size="sm" icon={<CheckCircle2 className="size-3.5" />} loading={busy === w.id} onClick={() => act(w.id, async () => { await post(`/terms/items/${w.kind.toLowerCase()}/${w.id}/approve`, {}); await mutate(); }, "Published")}>Publish</Button><Button size="sm" variant="soft" onClick={() => setBack(w)}>Send back</Button></div>}</article>)}</section>
      <section className="card space-y-4 p-5"><h2 className="font-extrabold">Other terms for one bid</h2>{!wait.length && <p className="text-sm muted">No request waits for a decision.</p>}{wait.map((e) => <ExceptionCard key={e.id} e={e} showBid canDecide={data.canApprove} onDone={() => void mutate()} />)}{done.length > 0 && <details><summary className="cursor-pointer select-none text-sm font-semibold">Decided requests</summary><div className="mt-3 space-y-3">{done.slice(0, 50).map((e) => <ExceptionCard key={e.id} e={e} showBid canDecide={false} onDone={() => undefined} />)}</div></details>}</section>
      {back && <ReasonModal title="Send back" label="What should change?" confirm="Send back" onClose={() => setBack(null)} onSave={async (comment) => { await post(`/terms/items/${back.kind.toLowerCase()}/${back.id}/reject`, { comment }); setBack(null); await mutate(); }} />}
    </div>
  );
}

/* ---------------------------------------------------------------- Industries and services */
export function AreasTab() {
  const { data: meta, error, mutate } = useMeta(); const [list, setList] = useState<TermsArea[] | null>(null); const { act, busy } = useAct(); const [name, setName] = useState("");
  if (!meta) return error ? <div className="card p-5 text-sm">{errorText(error)}</div> : <Skeleton className="h-60" />;
  const areas = list ?? meta.areas, edit = meta.canConfigure; const up = (i: number, a: Partial<TermsArea>) => setList(areas.map((x, j) => (j === i ? { ...x, ...a } : x)));
  // The key stays when a name changes, so templates and rules keep fitting.
  const fresh = (n: string, taken: string[], pre = "") => { const base = pre + (areaKey(n) || "entry"); let k = base, i = 2; while (taken.includes(k)) k = `${base}-${i++}`; return k; };
  const add = (n: string, services: TermsArea["services"] = []) => { const key = fresh(n, areas.map((a) => a.key)); setList([...areas, { key, name: n, active: true, services: services.map((s) => ({ ...s, key: `${key}.${s.key.split(".").pop()}` })) }]); };
  return (
    <div className="space-y-4">
      <p className="text-sm muted">The industries you offer services in, as many as you need. Templates, clauses and rules can be made for each of them and for each service.</p>
      <div className="grid gap-4 lg:grid-cols-2">{areas.map((a, i) => <AreaCard key={a.key} a={a} edit={edit} up={(x) => up(i, x)} copy={() => add(`${a.name} (copy)`, a.services)} fresh={(n) => fresh(n, a.services.map((s) => s.key), `${a.key}.`)} />)}</div>
      {edit && <div className="card flex flex-wrap items-end gap-3 p-4"><Field label="New industry" className="min-w-56 flex-1"><Input value={name} onChange={(e) => setName(e.target.value)} /></Field><Button variant="soft" icon={<Plus className="size-4" />} disabled={name.trim().length < 2} onClick={() => { add(name.trim()); setName(""); }}>Add industry</Button><Button icon={<Save className="size-4" />} disabled={!list} loading={busy === "a"} onClick={() => act("a", async () => { await put("/terms/settings", { areas }); await mutate(); setList(null); }, "Industries and services saved")}>Save</Button>{list && <Button variant="ghost" onClick={() => setList(null)}>Cancel</Button>}</div>}
    </div>
  );
}
function AreaCard({ a, edit, up, copy, fresh }: { a: TermsArea; edit: boolean; up: (x: Partial<TermsArea>) => void; copy: () => void; fresh: (n: string) => string }) {
  const [n, setN] = useState(""); const off = a.active === false; const add = () => { if (n.trim().length < 2) return; up({ services: [...a.services, { key: fresh(n.trim()), name: n.trim(), active: true }] }); setN(""); };
  return (
    <section className="card min-w-0 space-y-3 p-4">
      <div className="flex items-center gap-2"><Building2 className="size-5 shrink-0 text-(--accent)" /><Input aria-label="Name of the industry" className="min-w-0 flex-1 font-semibold" disabled={!edit} value={a.name} onChange={(e) => up({ name: e.target.value })} />{off && <Badge>Archived</Badge>}{edit && <><Button size="sm" variant="ghost" aria-label="Duplicate industry" title="Duplicate" icon={<Copy className="size-4" />} onClick={copy} /><Button size="sm" variant="ghost" aria-label={off ? "Restore industry" : "Archive industry"} title={off ? "Restore" : "Archive"} icon={off ? <Undo2 className="size-4" /> : <Archive className="size-4" />} onClick={() => up({ active: off })} /></>}</div>
      {!off && <><ul className="space-y-2">{a.services.map((s, i) => <li key={s.key} className="flex items-center gap-2"><Layers className="size-4 shrink-0 muted" /><Input aria-label="Name of the service" className="min-w-0 flex-1 py-1.5!" disabled={!edit || s.active === false} value={s.name} onChange={(e) => up({ services: a.services.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />{s.active === false && <Badge>Archived</Badge>}{edit && <Button size="sm" variant="ghost" aria-label={s.active === false ? "Restore service" : "Archive service"} icon={s.active === false ? <Undo2 className="size-4" /> : <Archive className="size-4" />} onClick={() => up({ services: a.services.map((x, j) => (j === i ? { ...x, active: s.active === false } : x)) })} />}</li>)}{!a.services.length && <li className="text-sm muted">No services yet. Terms for the industry apply to all its work.</li>}</ul>
        {edit && <div className="flex gap-2"><Input aria-label="New service" className="min-w-0 flex-1" placeholder="New service" value={n} onChange={(e) => setN(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} /><Button variant="soft" icon={<Plus className="size-4" />} disabled={n.trim().length < 2} onClick={add}>Add</Button></div>}</>}
    </section>
  );
}

/* ---------------------------------------------------------------- Try it out */
export function TryTab() {
  const { data: meta } = useMeta(); const [f, setF] = useState<Record<string, string[]>>({ studyType: ["quantitative"], industry: ["market-research"], methodology: [] }); const [aud, setAud] = useState("CLIENT"); const [drafts, setDrafts] = useState(false); const { act, busy } = useAct(); const [r, setR] = useState<{ clauses: BidClause[]; issues: Issue[]; trace: TraceRow[]; templates: { id: string; name: string }[]; advancePercent: string | null } | null>(null);
  if (!meta) return <Skeleton className="h-60" />; const facts = meta.facts.filter((x) => (aud === "VENDOR" ? ["vendor", "document", "country", "methodology", "currency"].includes(x.key) : x.audience !== "VENDOR"));
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <section className="card h-fit space-y-4 p-5"><div><h2 className="font-extrabold">What would a bid get?</h2><p className="text-sm muted">Choose what the bid is about. Nothing is stored.</p></div>
        <Field label="For"><Select value={aud} onChange={(e) => { setAud(e.target.value); setF({}); setR(null); }}><option value="CLIENT">Clients</option><option value="VENDOR">Vendors</option></Select></Field>
        {facts.map((x) => <Field key={x.key} label={x.label}>{x.kind === "number" ? <Input inputMode="decimal" value={f[x.key]?.[0] ?? ""} onChange={(e) => setF({ ...f, [x.key]: e.target.value ? [e.target.value] : [] })} /> : <Picker multiple label={x.label} options={optionsOf(meta, x)} value={f[x.key] ?? []} onChange={(v) => setF({ ...f, [x.key]: v })} />}</Field>)}
        <ToggleRow checked={drafts} onChange={setDrafts} label="Also use drafts and changes that are not published" /><Button className="w-full" icon={<FlaskConical className="size-4" />} loading={busy === "t"} onClick={() => act("t", async () => setR(await post("/terms/try", { facts: Object.fromEntries(Object.entries(f).filter(([, v]) => v.length)), audience: aud, drafts })))}>Show the terms</Button></section>
      <section className="card h-fit min-w-0 space-y-4 p-5">{!r ? <Empty icon={<FlaskConical className="size-6" />} title="No result yet" text="Choose the details on the left and show the terms." /> : <><div className="flex flex-wrap items-center gap-2"><h2 className="font-extrabold"><span>{r.clauses.length}</span> <span>clauses</span></h2>{r.templates.map((t) => <Badge key={t.id} tone="accent"><span data-no-translate>{t.name}</span></Badge>)}{r.advancePercent && <Badge tone="warn">Advance payment {r.advancePercent}%</Badge>}</div><Issues list={r.issues} /><Clauses list={r.clauses} /><Trace list={r.trace} /></>}</section>
    </div>
  );
}

/* ---------------------------------------------------------------- Settings */
export function SettingsTab() {
  const { data: meta, error, mutate } = useMeta(); if (!meta) return error ? <div className="card p-5 text-sm">{errorText(error)}</div> : <Skeleton className="h-96" />;
  return <SettingsForm key={JSON.stringify(meta.settings)} meta={meta} reload={() => mutate()} />;
}
function SettingsForm({ meta, reload }: { meta: Meta; reload: () => Promise<unknown> }) {
  const [s, setS] = useState<TermsSettings>(meta.settings); const [dirty, setDirty] = useState(false); const { act, busy } = useAct(); const [see, setSee] = useState<number | null>(null); const edit = meta.canConfigure;
  const set = (p: Partial<TermsSettings>) => { setS({ ...s, ...p }); setDirty(true); }; const pdf = (p: Partial<TermsSettings["pdf"]>) => set({ pdf: { ...s.pdf, ...p } }); const flip = (l: string[], k: string) => (l.includes(k) ? l.filter((x) => x !== k) : [...l, k]);
  const save = () => act("s", async () => { const { areas: _areas, ...rest } = s; await put("/terms/settings", rest); setDirty(false); await reload(); }, "Settings saved");
  const color = (k: "from" | "to" | "accent", l: string) => <Field label={l} hint="Empty uses the colour of the design"><div className="flex items-center gap-2"><input type="color" aria-label={l} disabled={!edit} className="h-10 w-12 shrink-0 cursor-pointer rounded-lg border bg-transparent p-1" value={s.pdf[k] ?? "#4f46e5"} onChange={(e) => pdf({ [k]: e.target.value })} /><Input aria-label={l} disabled={!edit} value={s.pdf[k] ?? ""} placeholder="#4F46E5" onChange={(e) => pdf({ [k]: e.target.value || null })} /></div></Field>;
  return (
    <fieldset disabled={!edit} className="space-y-5 pb-20">
      {!edit && <p className="card p-4 text-sm">You can see these settings. A person with the right to set up the terms can change them.</p>}
      <FormSection title="Terms with client e-mails" text="The terms go along as a PDF of their own." icon={Mail} tone="company" cols={2}>
        <div className="grid gap-x-6 gap-y-1 sm:col-span-2 sm:grid-cols-2">{meta.purposes.map((p) => <label key={p.value} className="flex items-center gap-2 py-1 text-sm"><input type="checkbox" checked={s.attachFor.includes(p.value)} onChange={() => set({ attachFor: flip(s.attachFor, p.value) })} />{p.label}</label>)}</div>
        <div className="space-y-2 sm:col-span-2"><ToggleRow disabled={!edit} checked={s.required} onChange={(v) => set({ required: v })} label="A quotation without terms cannot be submitted or sent" /><ToggleRow disabled={!edit} checked={s.mayRemove} onChange={(v) => set({ mayRemove: v })} label="People with full access may leave the terms PDF out of one e-mail; this is written down" /></div>
        <Field label="Terms inside the quotation PDF"><Select value={s.inProposal} onChange={(e) => set({ inProposal: e.target.value as "FULL" })}><option value="FULL">All clauses</option><option value="SUMMARY">A short summary that points to the terms PDF</option><option value="NONE">Nothing</option></Select></Field>
      </FormSection>
      <FormSection title="Terms for vendors" text="Vendors never get client terms, client names or client payment terms." icon={ShieldCheck} tone="place" cols={1}><div className="flex flex-wrap gap-6">{([["RFQ", "With requests for quotation"], ["PO", "With purchase orders"]] as const).map(([k, l]) => <label key={k} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={s.vendorFor.includes(k)} onChange={() => set({ vendorFor: flip(s.vendorFor, k) as typeof s.vendorFor })} />{l}</label>)}</div></FormSection>
      <FormSection title="Approval" text="Published text always changes through an approval." icon={CheckCircle2} tone="rules" cols={1}><ToggleRow disabled={!edit} checked={s.secondPerson} onChange={(v) => set({ secondPerson: v })} label="Sensitive changes need a second person: nobody publishes their own" /><Field label="Sensitive sections" hint="Mandatory clauses, templates and rules always count as sensitive."><Picker multiple disabled={!edit} label="Sensitive sections" options={opts([...new Set([...(meta.choices.clauseSections ?? []).map((x) => x.value), ...CLAUSE_SECTIONS, ...s.sensitive])])} value={s.sensitive} onChange={(sensitive) => set({ sensitive })} /></Field></FormSection>
      <FormSection title="Terms PDF" text="Your logo, name and contact details come from Company Setup." icon={Palette} tone="text" cols={3} aside={<Button size="sm" variant="soft" type="button" icon={<FileText className="size-4" />} disabled={dirty} onClick={() => setSee(Date.now())}>{dirty ? "Save to see it" : "Show an example"}</Button>}>
        <div className="sm:col-span-full"><div className="mb-1.5 text-[0.8rem] font-semibold">Design</div><ToggleRow disabled={!edit} checked={!s.pdf.theme} onChange={(v) => pdf({ theme: v ? null : meta.settings.pdf.theme ?? "aurora" })} label="Use the design of your quotations" />{s.pdf.theme && <div className="mt-3"><DesignGallery small value={s.pdf.theme} onChange={(theme) => pdf({ theme })} /></div>}</div>
        {color("from", "Main colour")}{color("to", "Second colour")}{color("accent", "Accent colour")}
        <Field label="Title"><Input value={s.pdf.title} onChange={(e) => pdf({ title: e.target.value })} /></Field><Field label="Font"><Select value={s.pdf.font} onChange={(e) => pdf({ font: e.target.value as "POPPINS" })}><option value="POPPINS">Poppins</option><option value="DEJAVU">DejaVu Sans</option></Select></Field><Field label="Footer (optional)"><Input value={s.pdf.footer} onChange={(e) => pdf({ footer: e.target.value })} /></Field>
        <Field label="Confidentiality notice" className="sm:col-span-full"><Textarea rows={2} value={s.pdf.notice} onChange={(e) => pdf({ notice: e.target.value })} /></Field><div className="sm:col-span-full"><ToggleRow disabled={!edit} checked={s.pdf.clientLogo} onChange={(v) => pdf({ clientLogo: v })} label="Show the client's logo" /></div>
      </FormSection>
      <FormSection title="Own variables" text="Values you use in many clauses, such as a bank or a court of law." icon={Braces} tone="skills" cols={1}>
        {s.variables.map((v, i) => { const up = (p: Partial<typeof v>) => set({ variables: s.variables.map((x, j) => (j === i ? { ...x, ...p } : x)) }); return <div key={i} className="grid items-end gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)_auto]"><Field label="Label"><Input value={v.label} onChange={(e) => up({ label: e.target.value, ...(meta.settings.variables.some((x) => x.key === v.key) ? {} : { key: areaKey(e.target.value).replace(/[^a-z0-9]+/g, "_").replace(/^[^a-z]+|_+$/g, "") }) })} /></Field><Field label="Name in the text"><Input disabled value={v.key ? `{{${v.key}}}` : ""} /></Field><Field label="Value" hint={undefined}><Input value={v.value} placeholder="Empty: asked for on every bid" onChange={(e) => up({ value: e.target.value })} /></Field><Button type="button" variant="ghost" aria-label="Remove variable" icon={<Trash2 className="size-4" />} onClick={() => set({ variables: s.variables.filter((_, j) => j !== i) })} /></div>; })}
        {edit && <div><Button type="button" size="sm" variant="soft" icon={<Plus className="size-4" />} onClick={() => set({ variables: [...s.variables, { key: "", label: "", value: "" }] })}>Add variable</Button></div>}
      </FormSection>
      {edit && <div className="sticky bottom-4 z-10 flex justify-end"><div className="card flex items-center gap-3 bg-(--surface-solid)! px-4 py-3">{dirty && <span className="text-sm muted">Not saved yet</span>}<Button type="button" icon={<Save className="size-4" />} loading={busy === "s"} disabled={!dirty || s.variables.some((v) => !v.key || v.label.trim().length < 2)} onClick={save}>Save settings</Button></div></div>}
      {see && <Modal open wide onClose={() => setSee(null)} title="Example of the terms PDF" text="With your published terms and an invented client."><PdfView url={`/api/terms/sample?v=${see}`} title="Terms and Conditions" /></Modal>}
    </fieldset>
  );
}
