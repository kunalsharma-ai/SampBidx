"use client";
import { PhoneInput } from "../PhoneInput";
import Link from "next/link";
import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useSWRConfig } from "swr";
import { AlertTriangle, ArrowLeft, Building2, Copy as CopyIcon, Download, Eye, GitMerge, Lock, Paperclip, Pencil, RefreshCw, Send, Upload } from "lucide-react";
import { HUB_CATEGORIES, HUB_LISTS, HUB_PICKABLE, HUB_SOURCES, HUB_TABS, asText, countryName, hubCategoryLabel, hubFields, hubStatusLabel, toCountryCode, type HubPriority, type HubTab } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, Select, Skeleton, Tabs, Textarea, Toggle, errorText } from "@/components/ui";
import { api, patch, post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { fmtSize } from "@/lib/upload";
import { fmtDate, fmtDateTime } from "@/lib/format";
import { EditDraft } from "@/components/features/Onboarding";
import { MasterMany, MasterOne, PlaceOne, type PlaceFields } from "../MasterPick";
import { DocActions } from "./Lists";
import { HubStatusBadge, PRIORITY_LABEL, PriorityBadge, PrioritySelect, RecordLink, kindOf, overdue, place, readBase64, sideUrl, useAction, type Options, type PageProps, type Paged, type Row } from "./shared";
import { ArchivedBanner, RecordActions } from "../records";

type Value = string | string[];
interface Answer { path: string; label: string; value: Value; sensitive: boolean }
interface Doc { id: string; name: string; label: string | null; category: string; mime: string | null; size: number | null; sha256: string | null; version: number; versionGroup: string; current: boolean; missing: boolean; missingWhy: string | null; available: boolean; addedBy: string | null; createdAt: string }
interface Small { id: string; ref: string; name: string }
interface Detail {
  archivedAt: string | null;
  id: string; ref: string; formRef: string | null; name: string; status: string; source: string; priority: HubPriority; assigneeId: string | null; assignee: string | null; followUpAt: string | null; pendingAction: string | null; remarks: string | null;
  submittedAt: string | null; receivedAt: string; approvedAt: string | null; addedAt: string | null; company: { id: string; code: string; name: string } | null; mergedInto: Small | null; mergedFrom: Small[];
  profile: Record<string, Value>; edited: Record<string, { at: string; by: string | null; original: Value | null }>; extra: Answer[]; original: Answer[]; revealed: boolean; hasSensitive: boolean; documents: Doc[];
  notes: { id: string; body: string; author: string | null; createdAt: string }[]; activity: { id: string; action: string; field: string | null; from: string | null; to: string | null; note: string | null; actor: string | null; at: string }[];
  duplicates: (Small & { status: string; receivedAt: string; reasons: string[] })[]; missing: string[]; can: { edit: boolean; work: boolean; decide: boolean; reveal: boolean; add: boolean };
}
interface Props extends PageProps { id: string }
interface Ctx { p: Props; r: Detail; set: (r: Detail) => void; run: ReturnType<typeof useAction>["run"]; busy: string | null }
const url = (p: Props) => `/onboarding/${p.side}/submissions/${p.id}`;

export function RecordPage(p: Props) {
  const [show, setShow] = useState(false);
  const { data: r, error, mutate } = useApi<Detail>(`${url(p)}${show ? "?reveal=1" : ""}`, { shouldRetryOnError: false, onSuccess: () => void global((k) => k === "/onboarding/access") });
  const { mutate: global } = useSWRConfig();
  const { busy, run } = useAction();
  const [tab, setTab] = useState<"details" | "extra" | "original" | "documents" | "notes" | "activity">("details");
  const router = useRouter();
  const [dialog, setDialog] = useState<"merge" | "add" | null>(null);
  if (error) return <div className="card"><Empty title="Record not available" text={errorText(error)} action={<Link href={sideUrl(p, "all")}><Button variant="soft">Back to the list</Button></Link>} /></div>;
  if (!r) return <Skeleton className="h-96" />;
  if (r.status === "DRAFT") return <EditDraft id={p.id} onDone={() => mutate()} />;
  // Answers to changes are the masked view, so protected values are hidden again after a change
  const set = (next: Detail) => { setShow(false); void global(url(p), next, { revalidate: false }); if (!show) void mutate(next, { revalidate: false }); void global((k) => typeof k === "string" && k.startsWith(`/onboarding/${p.side}/`) && !k.includes(p.id)); };
  const c: Ctx = { p, r, set, run, busy };
  const count = (n: number) => (n ? <b className="ms-1.5 text-xs tabular-nums opacity-70">{n}</b> : null);
  const sort = p.side === "clients" ? "client_onboarding" as const : "vendor_onboarding" as const;
  return (
    <div className="space-y-4">
      {r.archivedAt && <ArchivedBanner kind={sort} id={r.id} onDone={() => mutate()} onGone={() => router.push(sideUrl(p, "all"))} />}
      <div className="card p-5">
        <Link href={sideUrl(p, "all")} className="mb-2 inline-flex items-center gap-1 text-xs font-semibold muted hover:text-(--text)"><ArrowLeft className="size-3.5 rtl:-scale-x-100" /><span>{p.side === "clients" ? "All clients" : "All vendors"}</span></Link>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0"><h2 className="flex flex-wrap items-center gap-2 text-xl font-extrabold"><span data-no-translate className="break-words">{r.name || r.ref}</span><HubStatusBadge status={r.status} side={p.side} />{r.priority !== "NORMAL" && <PriorityBadge p={r.priority} />}</h2>
            <p className="mt-1 text-sm muted"><span data-no-translate>{r.ref}{r.formRef ? ` · ${r.formRef}` : ""}</span> · <span>{HUB_SOURCES[r.source] ?? r.source}</span> · <span>Received</span> {fmtDateTime(r.receivedAt)}</p></div>
          <div className="flex flex-wrap gap-2">
            <a href={`/api${url(p)}/workbook`} download><Button variant="soft" icon={<Download className="size-4" />}>Workbook</Button></a>
            {r.can.edit && <Button variant="soft" icon={<GitMerge className="size-4" />} onClick={() => setDialog("merge")}>Merge</Button>}
            {r.can.decide && !["APPROVED", "ADDED"].includes(r.status) && <Button loading={busy === "approve"} onClick={() => run("approve", async () => set(await patch<Detail>(url(p), { status: "APPROVED" })), "Approved")}>Approve</Button>}
            {r.can.add && <Button icon={<Building2 className="size-4" />} onClick={() => setDialog("add")}>{p.side === "clients" ? "Add to Clients" : "Add to Vendors"}</Button>}
            {!r.archivedAt && <RecordActions kind={sort} id={r.id} archived={false} onDone={() => router.push(sideUrl(p, "all"))} />}
          </div>
        </div>
        {r.company && <p className="mt-3 rounded-(--radius-sm) bg-(--surface-2) p-3 text-sm"><span>{p.side === "clients" ? "In your clients list as" : "In your vendors list as"}</span> <Link className="font-bold underline" href={`${p.base}/${p.side}?open=${r.company.id}`} data-no-translate>{r.company.code} {r.company.name}</Link></p>}
        {r.mergedInto && <p className="mt-3 rounded-(--radius-sm) bg-(--surface-2) p-3 text-sm"><span>This record was merged into</span> <RecordLink p={p} r={r.mergedInto} className="font-bold underline" />. <span>It stays here for reference.</span></p>}
        {r.mergedFrom.length > 0 && <p className="mt-3 text-sm muted"><span>Merged into this record:</span> {r.mergedFrom.map((m) => <span key={m.id} className="me-2"><RecordLink p={p} r={m} className="underline" /></span>)}</p>}
      </div>
      <div className="grid gap-4 xl:grid-cols-[1fr_340px]">
        <div className="min-w-0 space-y-4">
          <Tabs value={tab} onChange={setTab} tabs={[
            { key: "details", label: "Details" }, { key: "extra", label: <><span>Additional information</span>{count(r.extra.length)}</> }, { key: "original", label: "Original submission" },
            { key: "documents", label: <><span>Documents</span>{count(r.documents.filter((d) => d.current && !d.missing).length)}</> }, { key: "notes", label: <><span>Notes</span>{count(r.notes.length)}</> }, { key: "activity", label: "Activity" },
          ]} />
          {tab === "details" && <Details {...c} reveal={r.can.reveal && r.hasSensitive ? { on: show, toggle: () => setShow(!show) } : null} />}
          {tab === "extra" && <Answers list={r.extra} text="Answers from the form that have no field in the profile." empty="Every answer has a place in the profile." />}
          {tab === "original" && <Answers list={r.original} paths text="Every answer exactly as the form sent it. This never changes when the profile is edited." empty="This record was added by hand, so there is no form submission." />}
          {tab === "documents" && <Documents {...c} />}
          {tab === "notes" && <Notes {...c} />}
          {tab === "activity" && <Activity r={r} p={p} />}
        </div>
        <aside className="space-y-4">
          <Workflow key={`${r.status}${r.assigneeId}${r.followUpAt}${r.pendingAction}${r.remarks}`} {...c} />
          <section className="card p-5"><h3 className="mb-2 font-bold">Still missing</h3>{r.missing.length ? <ul className="space-y-1.5 text-sm">{r.missing.map((m) => <li key={m} className="flex items-center gap-2"><AlertTriangle className="size-4 shrink-0 text-(--warn)" /><span>{m}</span></li>)}</ul> : <p className="text-sm muted">Company name, email and key documents are all here.</p>}</section>
          {!r.mergedInto && <section className="card p-5"><h3 className="mb-2 font-bold">Possible duplicates</h3>{r.duplicates.length ? <ul className="space-y-3 text-sm">{r.duplicates.map((d) => <li key={d.id}><RecordLink p={p} r={d} className="font-semibold underline" /><div className="text-xs muted" data-no-translate>{d.ref}</div><div className="mt-1 flex flex-wrap gap-1">{d.reasons.map((x) => <Badge key={x} tone="warn">{x}</Badge>)}</div></li>)}</ul> : <p className="text-sm muted">No other record looks the same.</p>}</section>}
        </aside>
      </div>
      <MergeDialog {...c} open={dialog === "merge"} onClose={() => setDialog(null)} />
      {dialog === "add" && <AddDialog {...c} onClose={() => { setDialog(null); void mutate(); }} />}
    </div>
  );
}

const shown = (key: string, v: Value | null | undefined) => { const t = asText(v ?? undefined); return key === "country" ? (t ? place(t) : "") : key === "countriesCovered" && Array.isArray(v) ? v.map((c) => (/^[A-Z]{2}$/.test(c) ? countryName(c) : c)).join(", ") : t; };

function Details({ p, r, set, run, busy, reveal }: Ctx & { reveal: { on: boolean; toggle: () => void } | null }) {
  const [part, setPart] = useState<HubTab>("company");
  const [edit, setEdit] = useState<Record<string, string> | null>(null);
  const fields = hubFields(kindOf(p.side)), here = fields.filter((f) => f.tab === part);
  const full = p.access.level === "full";
  const save = () => run("save", async () => {
    const changed = Object.fromEntries(Object.entries(edit ?? {}).filter(([k, v]) => v !== asText(r.profile[k])));
    if (Object.keys(changed).length) set(await put<Detail>(`${url(p)}/fields`, { fields: changed }));
    setEdit(null);
  }, "Saved");
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-1 border-b px-3 pt-2">
        <div role="tablist" aria-label="Profile" className="flex flex-1 flex-wrap gap-1">{HUB_TABS.map((t) => <button key={t.key} role="tab" aria-selected={part === t.key} onClick={() => setPart(t.key)} className={`-mb-px border-b-2 px-3 py-2 text-sm font-semibold ${part === t.key ? "border-(--accent)! text-(--accent)" : "border-transparent! muted hover:text-(--text)"}`}>{t.label}</button>)}</div>
        <div className="flex gap-2 pb-2">
          {reveal && !edit && here.some((f) => f.sensitive && r.profile[f.key]) && <Button size="sm" variant="soft" icon={<Eye className="size-3.5" />} onClick={reveal.toggle}>{reveal.on ? "Hide protected values" : "Show protected values"}</Button>}
          {edit ? <><Button size="sm" variant="soft" onClick={() => setEdit(null)}>Cancel</Button><Button size="sm" loading={busy === "save"} onClick={save}>Save</Button></> : r.can.edit && <Button size="sm" variant="soft" icon={<Pencil className="size-3.5" />} onClick={() => setEdit(Object.fromEntries(fields.map((f) => [f.key, asText(r.profile[f.key])])))}>Edit</Button>}
        </div>
      </div>
      <dl className="grid gap-x-6 gap-y-4 p-5 text-sm sm:grid-cols-2">
        {here.map((f) => {
          const e = r.edited[f.key], locked = f.sensitive && !full;
          return (
            <div key={f.key} className={`min-w-0 ${f.type === "long" ? "sm:col-span-2" : ""}`}>
              {edit && !locked ? <Field label={f.label} hint={f.rule === "list" && !HUB_LISTS[f.key] ? "Separate with commas" : f.sensitive && edit[f.key].includes("•") ? "Leave as it is to keep the stored value" : undefined}>{HUB_LISTS[f.key] ? <ListField label={f.label} at={HUB_LISTS[f.key]} edit={edit} value={edit[f.key]} onPlace={(x) => setEdit({ ...edit, ...x })} onChange={(x) => setEdit({ ...edit, [f.key]: x, ...(f.key === "department" && x !== edit.department && { designation: "" }) })} /> : f.type === "long" ? <Textarea rows={3} value={edit[f.key]} onChange={(x) => setEdit({ ...edit, [f.key]: x.target.value })} /> : f.key === "phone" ? <PhoneInput value={edit[f.key]} onChange={(x) => setEdit({ ...edit, [f.key]: x })} /> : <Input type={f.type === "email" ? "email" : "text"} autoComplete="off" value={edit[f.key]} onChange={(x) => setEdit({ ...edit, [f.key]: x.target.value })} />}</Field>
                : <><dt className="flex items-center gap-1.5 text-xs muted"><span>{f.label}</span>{f.sensitive && <Lock className="size-3" />}{e && <Badge tone="accent" className="py-0!">Edited</Badge>}</dt><dd className="mt-0.5 whitespace-pre-wrap break-words font-medium" data-no-translate>{shown(f.key, r.profile[f.key]) || "—"}</dd></>}
              {e && <p className="mt-1 text-xs muted"><span>Form&apos;s value:</span> <span data-no-translate className="break-words">{shown(f.key, e.original) || "—"}{e.by ? ` (${e.by}, ${fmtDate(e.at)})` : ""}</span></p>}
            </div>
          );
        })}
      </dl>
    </section>
  );
}

function ListField({ label, at, edit, value, onChange, onPlace }: { onPlace: (v: Record<string, string>) => void; label: string; at: (typeof HUB_LISTS)[string]; edit: Record<string, string>; value: string; onChange: (v: string) => void }) {
  const p = { list: at.list, also: at.also, label, value, onChange, industry: at.list === "departments" ? edit.industry : undefined, department: at.list === "designations" ? edit.department ?? "" : undefined };
  const country = toCountryCode(edit.country ?? "") ?? undefined;
  if (at.list === "states" || at.list === "cities") return <PlaceOne list={at.list} label={label} country={country} state={edit.state} value={value} onChange={({ country: c, ...v }: PlaceFields) => onPlace({ ...v, ...(c ? { country: countryName(c) } : {}) })} />;
  if (at.list === "timeZones") return <MasterOne {...p} country={country} />;
  return at.many ? <MasterMany {...p} /> : <MasterOne {...p} />;
}

function Answers({ list, text, empty, paths }: { list: Answer[]; text: string; empty: string; paths?: boolean }) {
  return <section className="card overflow-hidden"><p className="border-b p-4 text-sm muted">{list.length ? text : empty}</p><dl className="divide-y text-sm">{list.map((a) => <div key={a.path} className="grid gap-1 px-4 py-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] sm:gap-4"><dt data-no-translate><span className="flex items-center gap-1.5">{a.label}{a.sensitive && <Lock className="size-3 muted" />}</span>{paths && <code className="break-all text-xs muted">{a.path}</code>}</dt><dd className="whitespace-pre-wrap break-words font-medium" data-no-translate>{asText(a.value) || "—"}</dd></div>)}</dl></section>;
}

const MAX_FILE = 15 * 1024 * 1024;
function Documents({ p, r, set, run, busy }: Ctx) {
  const input = useRef<HTMLInputElement>(null);
  const [cat, setCat] = useState("OTHER");
  const target = useRef<string | null>(null);
  const send = (files: FileList | null) => files?.length && run("upload", async () => {
    let last: Detail | null = null;
    for (const f of Array.from(files)) {
      if (f.size > MAX_FILE) throw new Error(`${f.name} is larger than 15 MB`);
      last = await post<Detail>(`${url(p)}/documents`, { name: f.name, dataBase64: await readBase64(f), ...(target.current ? { replaces: target.current } : { category: cat }) });
      set(last);
      if (target.current) break;
    }
  }, "Document added");
  const pick = (replaces: string | null) => { target.current = replaces; if (input.current) { input.current.multiple = !replaces; input.current.click(); } };
  const current = r.documents.filter((d) => d.current);
  return (
    <section className="card overflow-hidden">
      {r.can.edit && <div className="flex flex-wrap items-center gap-2 border-b p-4"><Select aria-label="Category" className="w-auto! min-w-52" value={cat} onChange={(e) => setCat(e.target.value)}>{HUB_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</Select><Button variant="soft" loading={busy === "upload"} icon={<Upload className="size-4" />} onClick={() => pick(null)}>Upload</Button><span className="text-xs muted">Up to 15 MB each. Files are checked by their content, not for viruses.</span><input ref={input} type="file" hidden data-upload onChange={(e) => { void send(e.target.files); e.target.value = ""; }} /></div>}
      {!current.length && <Empty icon={<Paperclip className="size-6" />} title="No documents" />}
      <ul className="divide-y">{current.map((d) => {
        const older = r.documents.filter((x) => x.versionGroup === d.versionGroup && !x.current).sort((a, b) => b.version - a.version);
        return (
          <li key={d.id} className="p-4 text-sm">
            <div className="flex flex-wrap items-center gap-3">
              <div className="min-w-0 flex-1 basis-56"><div className="break-words font-semibold" data-no-translate>{d.name}</div><div className="text-xs muted"><span>Version</span> {d.version} · {d.size === null ? "—" : fmtSize(d.size)} · {fmtDate(d.createdAt)}{d.addedBy && <span data-no-translate> · {d.addedBy}</span>}</div>{d.missing && <div className="mt-1 text-xs font-semibold text-(--warn)">{d.missingWhy ?? "Not received"}</div>}</div>
              {r.can.edit ? <Select aria-label="Category" className="h-9 w-48! py-0! text-xs" value={d.category} disabled={busy !== null} onChange={(e) => run("category", async () => { await patch(`/onboarding/${p.side}/documents/${d.id}`, { category: e.target.value }); set(await api<Detail>(url(p))); }, "Saved")}>{HUB_CATEGORIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}</Select> : <Badge>{hubCategoryLabel(d.category)}</Badge>}
              <span>{d.available && <DocActions p={p} d={d} />}</span>
              {r.can.edit && <Button size="sm" variant="ghost" icon={<RefreshCw className="size-3.5" />} disabled={busy !== null} onClick={() => pick(d.id)}>{d.missing ? "Add the file" : "New version"}</Button>}
            </div>
            {d.sha256 && <div className="mt-1 truncate font-mono text-[0.68rem] muted" title={d.sha256} data-no-translate>SHA-256 {d.sha256}</div>}
            {older.length > 0 && <details className="mt-2 text-xs"><summary className="cursor-pointer font-semibold"><span>Older versions</span> ({older.length})</summary><ul className="mt-1 space-y-1 border-s-2 ps-3">{older.map((o) => <li key={o.id} className="flex items-center gap-2"><span className="tabular-nums">{o.version}</span><span className="min-w-0 flex-1 truncate" data-no-translate>{o.name}</span><span className="muted">{o.missing ? "Not received" : fmtDate(o.createdAt)}</span>{o.available && <DocActions p={p} d={o} />}</li>)}</ul></details>}
          </li>
        );
      })}</ul>
    </section>
  );
}

function Notes({ p, r, set, run, busy }: Ctx) {
  const [text, setText] = useState("");
  return (
    <section className="card p-5">
      {r.can.work && !r.mergedInto && <form className="mb-5 space-y-2" onSubmit={async (e) => { e.preventDefault(); if (await run("note", async () => set(await post<Detail>(`${url(p)}/notes`, { body: text })))) setText(""); }}><Textarea rows={3} aria-label="Note" placeholder="Write a note for your team" value={text} onChange={(e) => setText(e.target.value)} /><div className="flex justify-end"><Button size="sm" type="submit" disabled={!text.trim()} loading={busy === "note"} icon={<Send className="size-3.5" />}>Add note</Button></div></form>}
      {!r.notes.length && <p className="text-sm muted">No notes yet.</p>}
      <ul className="space-y-4">{r.notes.map((n) => <li key={n.id} className="border-s-2 ps-3 text-sm" data-no-translate><div className="text-xs muted"><b className="text-(--text)">{n.author ?? "—"}</b> · {fmtDateTime(n.createdAt)}</div><p className="mt-1 whitespace-pre-wrap break-words">{n.body}</p></li>)}</ul>
    </section>
  );
}

const ACTION: Record<string, string> = {
  received: "Received", updated_by_form: "Updated by the form", field: "Field changed", status: "Status changed", priority: "Priority changed", assignee: "Assignee changed", follow_up: "Follow-up date changed", pending_action: "Pending action changed", remarks: "Remarks changed", mapping_warning: "Field mapping: please check",
  note: "Note added", document_added: "Document added", document_replaced: "New document version", document_category: "Document category changed", merged_into: "Merged into another record", merged_from: "Another record merged into this one",
};
function Activity({ r, p }: { r: Detail; p: Props }) {
  const word = (action: string, v: string) => (action === "status" ? hubStatusLabel(v, kindOf(p.side)) : action === "priority" ? PRIORITY_LABEL[v as HubPriority] ?? v : action === "received" ? HUB_SOURCES[v] ?? v : action === "follow_up" ? fmtDate(v) : v);
  return (
    <section className="card p-5"><ol className="space-y-4">{r.activity.map((a) => (
      <li key={a.id} className="border-s-2 ps-3 text-sm">
        <div className="font-semibold"><span>{ACTION[a.action] ?? a.action.replace(/_/g, " ")}</span>{a.field && <>: <span>{a.field}</span></>}</div>
        {(a.from || a.to) && <div className="break-words">{a.from && <><span className="muted line-through">{word(a.action, a.from)}</span> </>}{a.to ? <span>{word(a.action, a.to)}</span> : <span className="muted">(empty)</span>}</div>}
        {a.note && <div className="break-words text-xs" data-no-translate>{a.note}</div>}
        <div className="text-xs muted">{a.actor ? <span data-no-translate>{a.actor}</span> : <span>Form or system</span>} · {fmtDateTime(a.at)}</div>
      </li>))}</ol></section>
  );
}

function Workflow({ p, r, set, run, busy }: Ctx) {
  const { data: o } = useApi<Options>(`/onboarding/${p.side}/options`);
  const kind = kindOf(p.side), off = !r.can.work || !!r.mergedInto, final = r.status === "ADDED";
  const [status, setStatus] = useState(r.status);
  const [reason, setReason] = useState("");
  const [w, setW] = useState({ pendingAction: r.pendingAction ?? "", remarks: r.remarks ?? "" });
  const save = (name: string, body: object, ok = "Saved") => run(name, async () => set(await patch<Detail>(url(p), body)), ok);
  const allowed = (s: string) => r.can.decide || ![s, r.status].some((x) => ["APPROVED", "REJECTED"].includes(x));
  const people = o?.people ?? [];
  const dirty = w.pendingAction !== (r.pendingAction ?? "") || w.remarks !== (r.remarks ?? "");
  return (
    <section className="card space-y-4 p-5">
      <h3 className="font-bold">Workflow</h3>
      <Field label="Status">{final ? <div className="py-1"><HubStatusBadge status={r.status} side={p.side} /></div> : <Select disabled={off} value={status} onChange={(e) => setStatus(e.target.value)}>{HUB_PICKABLE.map((s) => <option key={s} value={s} disabled={s !== r.status && !allowed(s)}>{hubStatusLabel(s, kind)}</option>)}</Select>}</Field>
      {status !== r.status && <div className="space-y-2"><Textarea className="min-h-16!" rows={2} aria-label="Reason" placeholder="Reason (optional)" value={reason} onChange={(e) => setReason(e.target.value)} /><div className="flex justify-end gap-2"><Button size="sm" variant="soft" onClick={() => { setStatus(r.status); setReason(""); }}>Cancel</Button><Button size="sm" loading={busy === "status"} onClick={() => save("status", { status, reason: reason.trim() || undefined }, "Status changed")}>Change status</Button></div></div>}
      <div className="grid grid-cols-2 gap-3">
        <Field label="Priority"><PrioritySelect disabled={off || busy !== null} value={r.priority} onChange={(v) => save("priority", { priority: v })} /></Field>
        <Field label="Follow-up date"><Input type="date" disabled={off || busy !== null} defaultValue={r.followUpAt?.slice(0, 10) ?? ""} onBlur={(e) => { const v = e.target.value || null; if (v !== (r.followUpAt?.slice(0, 10) ?? null)) void save("follow", { followUpAt: v }); }} /></Field>
      </div>
      {overdue(r.followUpAt, r.status) && <p className="text-xs font-bold text-(--bad)">The follow-up is due.</p>}
      <Field label="Assignee"><Select data-no-translate disabled={off || busy !== null} value={r.assigneeId ?? ""} onChange={(e) => save("assignee", { assigneeId: e.target.value || null })}><option value="">—</option>{r.assigneeId && !people.some((x) => x.id === r.assigneeId) && <option value={r.assigneeId}>{r.assignee}</option>}{people.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>
      <Field label="Pending action"><Input disabled={off} value={w.pendingAction} onChange={(e) => setW({ ...w, pendingAction: e.target.value })} /></Field>
      <Field label="Remarks"><Textarea className="min-h-20!" rows={3} disabled={off} value={w.remarks} onChange={(e) => setW({ ...w, remarks: e.target.value })} /></Field>
      {dirty && <div className="flex justify-end"><Button size="sm" loading={busy === "text"} onClick={() => save("text", { pendingAction: w.pendingAction.trim() || null, remarks: w.remarks.trim() || null })}>Save</Button></div>}
    </section>
  );
}

function MergeDialog({ p, r, run, busy, open, onClose }: Ctx & { open: boolean; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [into, setInto] = useState<string>("");
  const [reason, setReason] = useState("");
  const { data } = useApi<Paged<Row>>(open && q.trim().length > 1 ? `/onboarding/${p.side}/submissions?q=${encodeURIComponent(q.trim())}` : null);
  const { mutate } = useSWRConfig();
  const seen = new Set<string>();
  const list: (Small & { reasons?: string[] })[] = [...r.duplicates, ...(q.trim().length > 1 ? data?.items ?? [] : [])].filter((x) => x.id !== r.id && !seen.has(x.id) && seen.add(x.id));
  const go = () => run("merge", async () => { await post(`${url(p)}/merge`, { intoId: into, reason }); await mutate((k) => typeof k === "string" && k.startsWith(`/onboarding/${p.side}/`)); onClose(); }, "Merged");
  return (
    <Modal open={open} onClose={onClose} title="Merge into another record" footer={<><Button variant="soft" onClick={onClose}>Cancel</Button><Button disabled={!into || reason.trim().length < 3} loading={busy === "merge"} onClick={go}>Merge</Button></>}>
      <p className="mb-4 text-sm">This record stays, marked as merged. Its documents and notes are copied to the record you choose. This cannot be undone.</p>
      <Input aria-label="Search" placeholder="Search another record" value={q} onChange={(e) => setQ(e.target.value)} />
      <div className="my-3 max-h-56 space-y-1 overflow-y-auto">{list.map((x) => <label key={x.id} className="flex cursor-pointer items-start gap-3 rounded-(--radius-sm) border p-3 text-sm"><input type="radio" name="into" className="mt-1" checked={into === x.id} onChange={() => setInto(x.id)} /><span className="min-w-0 flex-1"><b data-no-translate>{x.name || x.ref}</b> <span className="muted" data-no-translate>{x.ref}</span>{x.reasons && <span className="mt-1 flex flex-wrap gap-1">{x.reasons.map((y) => <Badge key={y} tone="warn">{y}</Badge>)}</span>}</span></label>)}{!list.length && <p className="py-3 text-sm muted">Search for the record to keep.</p>}</div>
      <Field required label="Reason"><Textarea rows={2} className="min-h-16!" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Modal>
  );
}

interface Preview { ready: boolean; company: Record<string, Value | null>; contact: { name: string; designation: string | null; department: string | null; email: string | null; phone: string | null } | null; left: string[]; matches: { id: string; code: string; name: string; type: string; reason: string }[]; existingContact: { name: string } | null }
function AddDialog({ p, run, busy, onClose }: Ctx & { onClose: () => void }) {
  const { data: d, error } = useApi<Preview>(`${url(p)}/add-preview`, { shouldRetryOnError: false });
  const [contact, setContact] = useState(true);
  const [chosen, setChosen] = useState<string | null>(null);
  const [done, setDone] = useState<{ companyId: string; code: string; name: string; linked: boolean } | null>(null);
  const list = p.side === "clients" ? "Clients" : "Vendors", match = d?.matches.find((m) => m.id === chosen) ?? d?.matches[0];
  const rows: [string, string][] = d ? ([["Name", d.company.name], ["Website", d.company.website], ["Country", d.company.country ? place(d.company.country as string) : null], ["Industry", d.company.industry], ["Business category", d.company.clientCategory], ["Company type", d.company.entityType], ["Company size", d.company.companySize], ["Address", d.company.registeredAddress], ["Registration number", d.company.registrationNo], ["Currency", d.company.currency], ["Payment terms", d.company.paymentTerms], ["Services", d.company.services]] as [string, Value | null][]).map(([k, v]) => [k, asText(v ?? undefined)] as [string, string]).filter(([, v]) => v) : [];
  const { mutate } = useSWRConfig();
  const add = () => run("add", async () => { setDone(await post(`${url(p)}/add`, { addContact: contact, ...(match ? { companyId: match.id } : {}) })); void mutate((k) => typeof k === "string" && k.startsWith("/companies")); });
  return (
    <Modal open onClose={onClose} title={`Add to ${list}`} footer={done ? <><Button variant="soft" onClick={onClose}>Close</Button><Link href={`${p.base}/${p.side}?open=${done.companyId}`}><Button>Open the company</Button></Link></> : <><Button variant="soft" onClick={onClose}>Cancel</Button><Button disabled={!d?.ready} loading={busy === "add"} onClick={add}>{match ? "Link and finish" : `Add to ${list}`}</Button></>}>
      {error && <p className="text-sm text-(--bad)">{errorText(error)}</p>}
      {!d && !error && <Skeleton className="h-40" />}
      {done && <p className="text-sm"><span>{done.linked ? "Linked to the existing company" : "Created"}</span> <b data-no-translate>{done.code} {done.name}</b>.</p>}
      {d && !done && <div className="space-y-4 text-sm">
        {match ? <div className="space-y-2"><p className="flex items-start gap-2 rounded-(--radius-sm) bg-(--surface-2) p-3"><CopyIcon className="mt-0.5 size-4 shrink-0 text-(--warn)" /><span>This company is already in your list. The record is linked to it, and the details there are not overwritten.</span></p>{d.matches.map((m) => <label key={m.id} className="flex items-center gap-3 rounded-(--radius-sm) border p-3"><input type="radio" name="match" checked={match.id === m.id} onChange={() => setChosen(m.id)} /><b data-no-translate className="flex-1">{m.code} {m.name}</b><Badge tone="warn">{m.reason}</Badge></label>)}</div>
          : <dl className="grid grid-cols-[130px_1fr] gap-x-4 gap-y-2">{rows.map(([k, v]) => <div key={k} className="contents"><dt className="muted">{k}</dt><dd className="break-words font-medium" data-no-translate>{v}</dd></div>)}</dl>}
        {d.contact && <div className="flex items-center gap-3 rounded-(--radius-sm) border p-3"><Toggle checked={contact} onChange={setContact} label="Add the contact person" /><div className="min-w-0"><div>{d.existingContact && match?.id === d.matches[0]?.id ? "Use the existing contact with this email" : "Add the contact person"}</div><div className="break-words text-xs muted" data-no-translate>{[d.contact.name, d.contact.designation, d.contact.department, d.contact.email, d.contact.phone].filter(Boolean).join(" · ")}</div></div></div>}
        {d.left.length > 0 && !match && <p className="text-xs text-(--warn)"><span>Not carried over, because the list does not accept these values:</span> <span data-no-translate>{d.left.join(", ")}</span></p>}
        <p className="text-xs muted">No workspace and no user account is created.</p>
      </div>}
    </Modal>
  );
}
