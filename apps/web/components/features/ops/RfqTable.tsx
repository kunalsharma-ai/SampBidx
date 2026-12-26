"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Bookmark, Columns3, Download, FileSpreadsheet, Inbox, Lock, Plus, Trash2, UserCheck } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { del, post } from "@/lib/api";
import { cx, fmtDate, fmtMoney } from "@/lib/format";
import { Countdown, FilterPanel, One, Page, Pager, PeriodPicker, PRIORITY_OPTIONS, PriorityBadge, StageBadge, countryNames, fromLocal, useAct, useLookups, useQuery } from "./bits";
import { Failed, SearchBox } from "./Work";
import { BidDrafts } from "../bids/Drafts";
import { BulkRemove, WithArchive } from "../records";

export type RfqItem = { id: string; ref: string; title: string; stage: string; stageLabel: string; priority: string; client: string | null; clientId: string | null; contactName: string | null; contactEmail: string | null; countries: string[]; industry: string | null; projectCategory: string | null; receivedAt: string; dueAt: string | null; internalDeadline: string | null; assigneeId: string | null; assignee: string | null; source: string; duplicateOf: string | null; updatedAt: string; budget: string | null; currency: string | null; bid: { id: string; ref: string; status: string; value: string | null; currency: string } | null; overdue: boolean; lockedBy: string | null };
const COLS: { key: string; label: string; sort?: boolean; on: boolean }[] = [
  { key: "client", label: "Client", sort: true, on: true }, { key: "contact", label: "Contact", on: false }, { key: "countries", label: "Countries", on: true }, { key: "industry", label: "Industry", on: false }, { key: "projectCategory", label: "Category", sort: true, on: true }, { key: "priority", label: "Priority", sort: true, on: true }, { key: "stage", label: "Status", sort: true, on: true },
  { key: "assignee", label: "Assigned to", on: true }, { key: "receivedAt", label: "Received", sort: true, on: true }, { key: "dueAt", label: "Submission deadline", sort: true, on: true }, { key: "internalDeadline", label: "Internal deadline", sort: true, on: false }, { key: "budget", label: "Budget", sort: true, on: false }, { key: "bid", label: "Quotation value", on: true },
];
const KEY = "sbx-rfq-columns";
const LABEL: Record<string, string> = { received: "Bids received", cancelled: "Cancelled", completed: "Completed", new: "New", unassigned: "Unassigned", assigned: "Assigned", newly_assigned: "Newly assigned", in_progress: "In progress", evaluation: "Under evaluation", awaiting_vendor: "Awaiting vendors", quotation_prep: "Quotation preparation", overdue: "Overdue", upcoming: "Due in 7 days" };

/** Quick choices above the incoming requests. They are ordinary filters of this list. */
const INCOMING: [string, Record<string, string>][] = [["All", {}], ["Not assigned", { assigned: "no" }], ["Assigned", { assigned: "yes" }]];

export function RfqTable({ base, title, subtitle, incoming }: { base: string; title: string; subtitle: string; /** Only requests without a quotation */ incoming?: boolean }) {
  const { data: me } = useMe(); const { q, set, replace, search: asked } = useQuery(); const search = incoming ? `${asked}${asked ? "&" : ""}metric=requests` : asked; const { act, busy } = useAct();
  const { data: d, error, mutate } = useApi<Page<RfqItem>>(`/ops/rfqs?${search}`, { refreshInterval: 60_000 });
  const [cols, setCols] = useState<string[]>(COLS.filter((c) => c.on).map((c) => c.key)); const [pick, setPick] = useState<string[]>([]); const [dlg, setDlg] = useState<"cols" | "import" | "assign" | "stage" | "priority" | null>(null);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { try { const c = JSON.parse(localStorage.getItem(KEY) ?? "null"); if (Array.isArray(c)) setCols(c); } catch { /* default columns */ } }, []);
  const saveCols = (c: string[]) => { setCols(c); try { localStorage.setItem(KEY, JSON.stringify(c)); } catch { /* private mode */ } };
  const exec = me?.level === "member"; const bulk = canUse(me, "bulk_operations", "edit"); const assign = canUse(me, "rfq_assignment", "edit"); const edit = canUse(me, "rfqs", "edit");
  const shown = COLS.filter((c) => cols.includes(c.key));
  const sort = (k: string) => set({ sort: k, dir: q.sort === k && q.dir !== "asc" ? "asc" : "desc" });
  const all = !!d?.items.length && d.items.every((r) => pick.includes(r.id));
  const cell = (r: RfqItem, k: string) => { switch (k) {
    case "client": return <span data-no-translate>{r.client ?? <span className="muted">Not set</span>}</span>; case "contact": return <span className="text-xs" data-no-translate>{r.contactName}<br />{r.contactEmail}</span>;
    case "countries": return <span className="text-xs" title={countryNames(r.countries)}>{r.countries.length > 3 ? `${r.countries.slice(0, 3).join(", ")} +${r.countries.length - 3}` : r.countries.join(", ")}</span>; case "industry": return r.industry; case "projectCategory": return <span className="text-xs">{r.projectCategory}</span>; case "priority": return <PriorityBadge p={r.priority} />; case "stage": return <StageBadge stage={r.stage} label={r.stageLabel} />;
    case "assignee": return r.assignee ? <span className="text-xs" data-no-translate>{r.assignee}</span> : <Badge tone="warn">Unassigned</Badge>; case "receivedAt": return <span className="whitespace-nowrap text-xs">{fmtDate(r.receivedAt)}</span>; case "dueAt": return <Countdown at={r.dueAt} done={["SUBMITTED", "AWAITING_CLIENT", "NEGOTIATION", "WON", "LOST", "CANCELLED", "NO_BID", "CLOSED"].includes(r.stage)} compact />; case "internalDeadline": return <Countdown at={r.internalDeadline} done={["SUBMITTED", "AWAITING_CLIENT", "NEGOTIATION", "WON", "LOST", "CANCELLED", "NO_BID", "CLOSED"].includes(r.stage)} compact />;
    case "budget": return r.budget ? fmtMoney(r.budget, r.currency ?? "USD") : null; case "bid": return r.bid ? <span className="text-xs">{r.bid.value ? <b className="whitespace-nowrap tabular-nums">{fmtMoney(r.bid.value, r.bid.currency)}</b> : <span className="muted">Not priced</span>}{r.bid.ref !== r.ref && <div className="whitespace-nowrap font-mono muted">{r.bid.ref}</div>}</span> : <Badge tone="accent">New request</Badge>; default: return null; } };
  return (
    <div>
      <PageHeader title={title} subtitle={subtitle} actions={<>
        {bulk && edit && <Button variant="outline" icon={<FileSpreadsheet className="size-4" />} onClick={() => setDlg("import")}>Import</Button>}
        {canUse(me, "bulk_operations") && <ExportButton search={search} total={d?.total ?? 0} ids={pick} />}
        {canUse(me, "bids", "edit") && <Link href={`${base}/bids/new`}><Button icon={<Plus className="size-4" />}>New bid</Button></Link>}</>} />
      {!incoming && canUse(me, "bids", "edit") && <BidDrafts base={base} />}
      <WithArchive kind="bid" href={(r) => `${base}/rfqs/${r.id}`} onChanged={() => mutate()}>
      <div>
      {incoming && !(me?.level === "member") && <div className="mb-3 flex w-fit rounded-xl bg-(--surface-2) p-1 text-sm font-semibold">{INCOMING.map(([l, f]) => { const on = (q.assigned ?? "") === (f.assigned ?? ""); return <button key={l} type="button" aria-pressed={on} onClick={() => set({ assigned: f.assigned })} className={cx("rounded-lg px-3.5 py-1.5", on ? "bg-(--surface-solid) shadow-sm" : "muted")}>{l}</button>; })}</div>}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <SearchBox key={q.q ? "s" : "e"} value={q.q ?? ""} onChange={(v) => set({ q: v })} placeholder="Search bid, client, e-mail, country, person or vendor" /><PeriodPicker q={q} set={set} />
        <FilterPanel q={q} set={set} team={!exec} extra={<><Field label="Received from"><Input type="date" value={q.receivedFrom ?? ""} onChange={(e) => set({ receivedFrom: e.target.value })} /></Field><Field label="Received to"><Input type="date" value={q.receivedTo ?? ""} onChange={(e) => set({ receivedTo: e.target.value })} /></Field>{canUse(me, "view_selling") && <><Field label="Value from"><Input inputMode="decimal" defaultValue={q.minValue ?? ""} onBlur={(e) => set({ minValue: e.target.value })} /></Field><Field label="Value to"><Input inputMode="decimal" defaultValue={q.maxValue ?? ""} onBlur={(e) => set({ maxValue: e.target.value })} /></Field></>}<Field label="Assignment"><Select value={q.assigned ?? ""} onChange={(e) => set({ assigned: e.target.value })}><option value="">Any</option><option value="yes">Assigned</option><option value="no">Unassigned</option></Select></Field></>} />
        <Saved q={q} apply={replace} /><Button variant="ghost" aria-label="Choose columns" title="Choose columns" icon={<Columns3 className="size-4" />} onClick={() => setDlg("cols")} />
        {!incoming && q.metric && <Badge tone="accent">Figure: {LABEL[q.metric] ?? q.metric.replace(/_/g, " ")} <button aria-label="Remove this figure filter" onClick={() => set({ metric: undefined, mine: undefined })}>×</button></Badge>}
      </div>
      {bulk && pick.length > 0 && <div className="card sticky top-16 z-20 mb-3 flex flex-wrap items-center gap-2 bg-(--surface-solid)! px-4 py-2.5 text-sm"><b>{pick.length} selected</b>{assign && <Button size="sm" icon={<UserCheck className="size-3.5" />} onClick={() => setDlg("assign")}>Assign</Button>}{edit && <><Button size="sm" variant="soft" onClick={() => setDlg("stage")}>Change status</Button>{!exec && <Button size="sm" variant="soft" onClick={() => setDlg("priority")}>Change priority</Button>}</>}<BulkRemove kind="bid" ids={pick} onDone={async () => { setPick([]); await mutate(); }} /><Button size="sm" variant="ghost" onClick={() => setPick([])}>Clear selection</Button></div>}
      {error && !d ? <Failed e={error} /> : !d ? <div className="space-y-2">{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-14" />)}</div> : !d.items.length ? (
        <div className="card"><Empty icon={<Inbox className="size-7" />} title={asked ? "No bids match" : incoming ? "No requests are waiting" : "No bids yet"} text={asked ? "Change or clear the filters to see more." : "Paste a client's e-mail, import a spreadsheet or fill in the form."} action={asked ? <Button variant="soft" onClick={() => replace({})}>Clear all filters</Button> : canUse(me, "bids", "edit") && <Link href={`${base}/bids/new`}><Button>New bid</Button></Link>} /></div>
      ) : (
        <div className="card overflow-hidden"><div className="overflow-x-auto"><table className="tbl text-sm">
          <thead><tr>{bulk && <th className="w-8"><input type="checkbox" aria-label="Select all on this page" checked={all} onChange={() => setPick(all ? pick.filter((x) => !d.items.some((r) => r.id === x)) : [...new Set([...pick, ...d.items.map((r) => r.id)])])} /></th>}<Th label="Bid" k="title" q={q} sort={sort} />{shown.map((c) => c.sort ? <Th key={c.key} label={c.label} k={c.key} q={q} sort={sort} /> : <th key={c.key}>{c.label}</th>)}{exec && <th />}</tr></thead>
          <tbody>{d.items.map((r) => <tr key={r.id} className={cx(r.overdue && "bg-[color-mix(in_oklab,var(--bad)_5%,transparent)]")}>{bulk && <td><input type="checkbox" aria-label={`Select ${r.ref}`} checked={pick.includes(r.id)} onChange={() => setPick(pick.includes(r.id) ? pick.filter((x) => x !== r.id) : [...pick, r.id])} /></td>}
            <td className="min-w-52"><Link href={r.bid ? `${base}/bids/${r.bid.id}` : `${base}/rfqs/${r.id}`} className="font-semibold hover:text-(--accent)" data-no-translate>{r.title}</Link><div className="flex flex-wrap items-center gap-1.5 text-xs muted"><span className="whitespace-nowrap font-mono">{r.ref}</span>{r.lockedBy && <span className="inline-flex items-center gap-1 text-(--warn)"><Lock className="size-3" />{r.lockedBy}</span>}{r.duplicateOf && <Badge tone="warn">Possible duplicate</Badge>}</div></td>
            {shown.map((c) => <td key={c.key}>{cell(r, c.key)}</td>)}
            {exec && <td>{!r.assigneeId && edit && <Button size="sm" loading={busy === r.id} onClick={() => act(r.id, async () => { await post(`/ops/rfqs/${r.id}/claim`); await mutate(); }, "This bid is yours now")}>Take it</Button>}</td>}</tr>)}</tbody></table></div>
          <Pager {...d} onPage={(p) => set({ page: String(p) }, true)} onSize={(n) => set({ pageSize: String(n) })} /></div>
      )}
      </div>
      </WithArchive>
      <Modal open={dlg === "cols"} onClose={() => setDlg(null)} title="Columns" footer={<><Button variant="ghost" onClick={() => saveCols(COLS.filter((c) => c.on).map((c) => c.key))}>Reset</Button><Button onClick={() => setDlg(null)}>Done</Button></>}><div className="grid grid-cols-2 gap-2">{COLS.map((c) => <label key={c.key} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cols.includes(c.key)} onChange={() => saveCols(cols.includes(c.key) ? cols.filter((x) => x !== c.key) : [...cols, c.key])} />{c.label}</label>)}</div></Modal>
      {dlg === "import" && <ImportModal onClose={() => setDlg(null)} onDone={() => mutate()} />}
      {(dlg === "assign" || dlg === "stage" || dlg === "priority") && <BulkModal kind={dlg} ids={pick} onClose={() => setDlg(null)} onDone={async (left) => { setPick(left); if (!left.length) setDlg(null); await mutate(); }} />}
    </div>
  );
}
function Th({ label, k, q, sort }: { label: string; k: string; q: Record<string, string>; sort: (k: string) => void }) {
  const on = q.sort === k;
  return <th aria-sort={on ? (q.dir === "asc" ? "ascending" : "descending") : "none"}><button className="inline-flex items-center gap-1 uppercase tracking-[inherit] hover:text-(--text)" onClick={() => sort(k)}>{label}{on && (q.dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}</button></th>;
}
export function ExportButton({ search, total, ids = [] }: { search: string; total: number; ids?: string[] }) {
  const u = (format: string) => { const p = new URLSearchParams(search); p.delete("page"); p.delete("pageSize"); p.set("format", format); if (ids.length) p.set("ids", ids.join(",")); return `/api/ops/rfqs/export?${p}`; };
  return <span className="inline-flex"><a href={total ? u("xlsx") : undefined} download><Button variant="outline" disabled={!total} icon={<Download className="size-4" />}>{ids.length ? `Export ${ids.length}` : "Export"}</Button></a><a href={total ? u("csv") : undefined} download><Button variant="ghost" size="md" disabled={!total} aria-label="Export as CSV">CSV</Button></a></span>;
}
function Saved({ q, apply }: { q: Record<string, string>; apply: (q: Record<string, string>) => void }) {
  const { data, mutate } = useApi<{ id: string; name: string; query: Record<string, string> }[]>("/ops/saved-filters?view=rfqs"); const [open, setOpen] = useState(false); const [name, setName] = useState(""); const { act, busy } = useAct();
  const { page: _p, ...query } = q;
  return (
    <>
      <Button variant="ghost" aria-label="Saved filters" title="Saved filters" icon={<Bookmark className="size-4" />} onClick={() => setOpen(true)}>{data?.length ? data.length : ""}</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Saved filters">
        <div className="space-y-4"><div className="flex items-end gap-2"><Field label="Save the current filters as" className="flex-1"><Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Critical in Europe" /></Field><Button loading={busy === "save"} disabled={!name.trim() || !Object.keys(query).length} onClick={() => act("save", async () => { await post("/ops/saved-filters", { name, query }); setName(""); await mutate(); }, "Filter saved")}>Save</Button></div>{!Object.keys(query).length && <p className="text-xs muted">Set at least one filter first.</p>}
          <ul className="divide-y">{(data ?? []).map((s) => <li key={s.id} className="flex items-center gap-2 py-2"><button className="flex-1 text-start font-semibold hover:text-(--accent)" data-no-translate onClick={() => { apply(s.query); setOpen(false); }}>{s.name}</button><Button size="sm" variant="ghost" aria-label={`Delete ${s.name}`} icon={<Trash2 className="size-4" />} loading={busy === s.id} onClick={() => act(s.id, async () => { await del(`/ops/saved-filters/${s.id}`); await mutate(); })} /></li>)}{data?.length === 0 && <li className="py-2 text-sm muted">No saved filters yet.</li>}</ul></div>
      </Modal>
    </>
  );
}

function BulkModal({ kind, ids, onClose, onDone }: { kind: "assign" | "stage" | "priority"; ids: string[]; onClose: () => void; onDone: (left: string[]) => Promise<void> }) {
  const { data: l } = useLookups(); const toast = useToast(); const [v, setV] = useState(""); const [reason, setReason] = useState(""); const [deadline, setDeadline] = useState(""); const [busy, setBusy] = useState(false); const [fails, setFails] = useState<{ id: string; ref?: string; message?: string }[]>([]);
  const run = async () => { setBusy(true); try { const r = await post<{ changed: number; results: { id: string; ref?: string; ok: boolean; message?: string }[] }>("/ops/rfqs/bulk", { ids, action: kind, reason: reason || undefined, ...(kind === "assign" ? { assigneeId: v, deadline: fromLocal(deadline) ?? undefined } : kind === "stage" ? { stage: v } : { priority: v }) }); const bad = r.results.filter((x) => !x.ok); setFails(bad); toast({ tone: bad.length ? "info" : "ok", text: `${r.changed} changed${bad.length ? `, ${bad.length} not changed` : ""}` }); await onDone(bad.map((x) => x.id)); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  return (
    <Modal open onClose={onClose} title={kind === "assign" ? "Assign bids" : kind === "stage" ? "Change status" : "Change priority"} footer={<><Button variant="ghost" onClick={onClose}>Close</Button><Button loading={busy} disabled={!v || !ids.length} onClick={run}>Apply to {ids.length}</Button></>}>
      <div className="space-y-4">
        {kind === "assign" ? <><Field label="Person"><One options={(l?.people ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.workspace }))} value={v} onChange={setV} /></Field><Field label="Internal deadline"><Input type="datetime-local" value={deadline} onChange={(e) => setDeadline(e.target.value)} /></Field></> : <Field label={kind === "stage" ? "New status" : "New priority"}><Select value={v} onChange={(e) => setV(e.target.value)}><option value="">Choose</option>{(kind === "stage" ? (l?.stages ?? []).map((s) => ({ value: s.key, label: s.label })) : PRIORITY_OPTIONS).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</Select></Field>}
        <Field label="Reason" hint={kind === "assign" ? "Needed for bids that already belong to someone" : "Needed when a status is final or on hold, and for priority changes"}><Textarea className="min-h-16" value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
        {fails.length > 0 && <div role="alert" className="rounded-xl border border-(--bad) p-3 text-sm"><b>Not changed</b><ul className="mt-1 space-y-1">{fails.map((f) => <li key={f.id}><span className="whitespace-nowrap font-mono text-xs">{f.ref}</span> {f.message}</li>)}</ul></div>}
      </div>
    </Modal>
  );
}

type ImpRow = { row: number; title: string; client: string; status: string; errors: string[]; duplicate?: string; ref?: string };
export function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const ref = useRef<HTMLInputElement>(null); const { act, busy } = useAct(); const [file, setFile] = useState<{ name: string; dataBase64: string } | null>(null); const [r, setR] = useState<{ summary: Record<string, number>; results: ImpRow[] } | null>(null); const [dups, setDups] = useState<number[]>([]); const [saved, setSaved] = useState(false);
  const check = (f: File) => act("check", async () => { const b = await new Promise<string>((ok, no) => { const x = new FileReader(); x.onload = () => ok(String(x.result).split(",")[1] ?? ""); x.onerror = () => no(x.error); x.readAsDataURL(f); }); const body = { name: f.name, dataBase64: b }; setR(await post("/ops/rfqs/import", { ...body, dryRun: true })); setFile(body); setDups([]); setSaved(false); });
  const n = (r?.summary.ready ?? 0) + dups.length;
  const sample = "data:text/csv;charset=utf-8," + encodeURIComponent("Title,Client,Contact name,Email,Country,Industry,Category,Priority,Received,Deadline,Sample size,Budget,Currency,Description\nSnack usage study,Orbit Foods,Dana Cole,dana@example.com,\"United States, Germany\",FMCG,Online Surveys,High,2027-01-04,2027-01-15,1000,25000,USD,15 minute survey\n");
  return (
    <Modal open wide onClose={onClose} title="Import bids from Excel or CSV" footer={<><Button variant="ghost" onClick={onClose}>{saved ? "Close" : "Cancel"}</Button>{r && !saved && <Button disabled={!n} loading={busy === "save"} onClick={() => act("save", async () => { setR(await post("/ops/rfqs/import", { ...file, dryRun: false, includeDuplicates: dups })); setSaved(true); onDone(); }, "Import finished")}>Import {n} bid{n === 1 ? "" : "s"}</Button>}</>}>
      <div className="space-y-4 text-sm">
        <p>Every row is checked first. Rows with errors are never saved, and possible duplicates only if you tick them. Existing bids are never changed. <a href={sample} download="rfq-import-example.csv" className="font-semibold text-(--accent)">Download an example file</a></p>
        <input ref={ref} hidden type="file" accept=".csv,.xlsx" onChange={(e) => { const f = e.target.files?.[0]; if (f) void check(f); e.target.value = ""; }} /><Button variant="soft" loading={busy === "check"} icon={<FileSpreadsheet className="size-4" />} onClick={() => ref.current?.click()}>{file ? "Choose another file" : "Choose a file"}</Button>
        {r && <><div className="flex flex-wrap gap-2">{saved ? <><Badge tone="ok">{r.summary.created} created</Badge><Badge>{r.summary.skipped} duplicates skipped</Badge></> : <><Badge tone="ok">{r.summary.ready} ready</Badge><Badge tone="warn">{r.summary.duplicates} possible duplicates</Badge></>}<Badge tone={r.summary.errors ? "bad" : "neutral"}>{r.summary.errors} with errors</Badge></div>
          <div className="max-h-80 overflow-auto rounded-xl border"><table className="tbl"><thead><tr><th>Row</th><th>Title</th><th>Client</th><th>Result</th></tr></thead><tbody>{r.results.map((x) => <tr key={x.row}><td>{x.row}</td><td data-no-translate>{x.title || <span className="muted">Empty</span>}</td><td data-no-translate>{x.client}</td><td>{x.status === "duplicate" ? <label className="flex items-center gap-2"><input type="checkbox" checked={dups.includes(x.row)} onChange={() => setDups(dups.includes(x.row) ? dups.filter((y) => y !== x.row) : [...dups, x.row])} /><span>Looks like {x.duplicate}. Import anyway</span></label> : x.status === "error" ? <span className="text-(--bad)">{x.errors.join("; ")}</span> : x.status === "created" ? <span className="whitespace-nowrap font-mono text-(--ok)">{x.ref}</span> : x.status === "skipped" ? <span className="muted">Skipped, looks like {x.duplicate}</span> : <span className="text-(--ok)">Ready</span>}</td></tr>)}</tbody></table></div></>}
      </div>
    </Modal>
  );
}
