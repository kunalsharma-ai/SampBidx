"use client";
import Link from "next/link";
import { useState } from "react";
import { ArrowRight, Download, FileText, Inbox, MessageSquareText, RotateCcw, Search, XCircle } from "lucide-react";
import { Badge, Button, Empty, Input, Modal, Skeleton, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtDate, fmtDateTime, timeAgo } from "@/lib/format";
import { Pager, useAction, type Paged } from "@/components/features/hub/shared";
import { AppName } from "@/components/brand/AppBrand";
import { Head } from "./kit";
import { Pairs } from "./Mapping";

type State = "WAITING" | "TRANSFERRED" | "FAILED" | "SKIPPED";
interface Row { id: string; source: string; externalId: string; externalRef: string | null; title: string; clientName: string | null; dueAt: string | null; state: State; error: string | null; receivedAt: string; sentStatus: string | null; sendError: string | null; files: { total: number; saved: number; failed: number }; bid: { id: string; ref: string; stage: string } | null }
interface List extends Paged<Row> { counts: Partial<Record<State, number>>; canTransfer: boolean }
export interface RequestDetail { id: string; source: string; externalId: string; externalRef: string | null; title: string; state: State; error: string | null; receivedAt: string; transferredAt: string | null; sourceStatus: string | null; sentStatus: string | null; sentAt: string | null; sendError: string | null; legacy: boolean; salesRep: string | null; salesRepEmail: string | null; fields: { key: string; label: string; value: string }[]; extra: { label: string; value: string }[]; problems: { message: string; blocking: boolean }[]; messages: { at: string | null; from: string | null; channel: string | null; text: string }[]; files: { name: string; state: string; attachmentId?: string; error?: string }[] }
const STATE: Record<State, [string, "warn" | "ok" | "bad" | "neutral"]> = { WAITING: ["Waiting for a decision", "warn"], TRANSFERRED: ["Became a bid", "ok"], FAILED: ["Not usable yet", "bad"], SKIPPED: ["Set aside", "neutral"] };
export const sentWord = (s: string) => s.replace(/^RFQ_/, "Request ").replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

/** Requests of other applications: choose which become bids, look inside, set aside. */
export function IncomingRequests() {
  const [state, setState] = useState<State | "">(""), [q, setQ] = useState(""), [page, setPage] = useState(1), [pick, setPick] = useState<string[]>([]), [open, setOpen] = useState<string | null>(null);
  const { data, error, mutate } = useApi<List>(`/integration-hub/requests?page=${page}${state ? `&state=${state}` : ""}${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`, { refreshInterval: 30_000 });
  const { busy, run } = useAction(), toast = useToast(), can = (r: Row) => !!data?.canTransfer && ["WAITING", "FAILED"].includes(r.state), choose = (s: State | "") => { setState(s); setPage(1); setPick([]); };
  const transfer = (ids: string[]) => run("transfer", async () => { const r = await post<{ created: number; already: number; failed: { title: string; error: string }[] }>("/integration-hub/requests/transfer", { ids }); toast(r.failed.length ? { tone: "bad", text: `${r.created} became bids. ${r.failed.length} did not: ${r.failed[0].error}` } : { tone: "ok", text: r.created === 1 ? "The request is a bid now" : `${r.created} requests are bids now` }); setPick([]); await mutate(); });
  const aside = (r: Row) => run(r.id, async () => { await post(`/integration-hub/requests/${r.id}/${r.state === "SKIPPED" ? "restore" : "skip"}`); await mutate(); }, r.state === "SKIPPED" ? "The request waits again" : "Set aside. You can bring it back at any time.");
  return (
    <section className="card overflow-hidden">
      <div className="space-y-4 p-5">
        <Head icon={<Inbox className="size-5" />} title="Incoming requests" text="Every request is kept here, also when it has become a bid. The same request never becomes two bids." actions={pick.length > 0 && <Button size="sm" loading={busy === "transfer"} icon={<ArrowRight className="size-4" />} onClick={() => transfer(pick)}>{pick.length === 1 ? "Make a bid" : `Make ${pick.length} bids`}</Button>} />
        <div className="flex flex-wrap items-center gap-2">
          {(["", "WAITING", "FAILED", "TRANSFERRED", "SKIPPED"] as const).map((s) => { const n = s ? data?.counts[s] ?? 0 : Object.values(data?.counts ?? {}).reduce((a, b) => a + (b ?? 0), 0); return <button key={s} aria-pressed={state === s} onClick={() => choose(s)} className={cx("rounded-full border px-3 py-1 text-xs font-semibold", state === s ? "border-(--accent) text-(--accent)" : "muted hover:text-(--text)")}><span>{s ? STATE[s][0] : "All"}</span> <span className="tabular-nums">{n}</span></button>; })}
          <label className="relative ms-auto w-full sm:w-64"><Search className="absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input className="ps-9!" placeholder="Name, number or client" aria-label="Search requests" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} /></label>
        </div>
      </div>
      {error ? <Empty title="The requests could not be loaded" text={errorText(error)} /> : !data ? <Skeleton className="m-5 h-40" /> : !data.items.length ? <Empty icon={<Inbox className="size-6" />} title="No requests" text="Requests appear here as soon as an application sends them." /> : <ul className="divide-y border-t">{data.items.map((r) => (
        <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3.5" data-request={r.externalId}>
          {can(r) ? <input type="checkbox" className="size-4 accent-(--accent)" aria-label={r.title} checked={pick.includes(r.id)} onChange={(e) => setPick(e.target.checked ? [...pick, r.id] : pick.filter((x) => x !== r.id))} /> : <span className="w-4" />}
          <button className="min-w-0 flex-1 basis-56 text-start" onClick={() => setOpen(r.id)}><b className="block truncate hover:underline" data-no-translate>{r.title}</b><span className="block truncate text-xs muted"><span data-no-translate>{[r.externalRef, r.clientName].filter(Boolean).join(" · ")}</span> · <AppName name={r.source} size={16} still /> · {timeAgo(r.receivedAt)}</span>{r.error && <span className="block text-xs text-(--bad)">{r.error}</span>}</button>
          {r.dueAt && <span className="text-xs muted"><span>Due</span> {fmtDate(r.dueAt)}</span>}
          {r.files.total > 0 && <span className={cx("flex items-center gap-1 text-xs", r.files.failed ? "text-(--warn)" : "muted")} title="Files"><FileText className="size-3.5" />{r.files.saved}/{r.files.total}</span>}
          <Badge tone={STATE[r.state][1]}>{STATE[r.state][0]}</Badge>
          {r.bid ? <Link className="text-sm font-semibold underline" href={`/app/rfqs/${r.bid.id}`} data-no-translate>{r.bid.ref}</Link> : can(r) && <Button size="sm" variant="soft" disabled={!!busy} onClick={() => transfer([r.id])}>Make a bid</Button>}
          {data.canTransfer && r.state !== "TRANSFERRED" && <Button size="sm" variant="ghost" loading={busy === r.id} aria-label={r.state === "SKIPPED" ? "Bring back" : "Set aside"} title={r.state === "SKIPPED" ? "Bring back" : "Set aside"} icon={r.state === "SKIPPED" ? <RotateCcw className="size-4" /> : <XCircle className="size-4" />} onClick={() => aside(r)} />}
        </li>))}</ul>}
      {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} onPage={setPage} />}
      <Detail id={open} onClose={() => setOpen(null)} />
    </section>
  );
}
function Detail({ id, onClose }: { id: string | null; onClose: () => void }) {
  const { data, error } = useApi<RequestDetail>(id ? `/integration-hub/requests/${id}` : null);
  return <Modal open={!!id} onClose={onClose} wide title={data && id ? <span data-no-translate>{data.title}</span> : "Request"} footer={<Button variant="soft" onClick={onClose}>Close</Button>}>{error ? <Empty title="The request could not be loaded" text={errorText(error)} /> : !data ? <Skeleton className="h-56" /> : <RequestView r={data} />}</Modal>;
}

/** Everything a request said, also what has no field on a bid. */
export function RequestView({ r }: { r: RequestDetail }) {
  return (
    <div className="space-y-5 text-sm">
      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 rounded-(--radius-sm) bg-(--surface-2) p-4 md:grid-cols-4">
        {([["Source", r.source === "SampForce" ? "SampForce CRM" : r.source], ["Request ID there", r.externalId], ["Request number", r.externalRef], ["Sales representative", r.salesRep ?? r.salesRepEmail], ["Received", fmtDateTime(r.receivedAt)], ["Status there", r.sourceStatus], ["Status sent back", r.sentStatus ? sentWord(r.sentStatus) : null], ["Sent back on", r.sentAt ? fmtDateTime(r.sentAt) : null]] as [string, string | null][]).filter(([, v]) => v).map(([l, v]) => <div key={l} className="min-w-0"><dt className="text-xs muted">{l}</dt><dd className="break-words font-semibold" data-no-translate>{l === "Source" ? <AppName name={v as string} /> : v}</dd></div>)}
      </dl>
      {r.error && <p className="text-(--bad)">{r.error}</p>}{r.sendError && <p className="text-(--warn)">{r.sendError}</p>}
      {r.problems.length > 0 && <ul className="list-disc ps-5 text-(--warn)">{r.problems.map((p) => <li key={p.message}>{p.message}</li>)}</ul>}
      {r.legacy ? <p className="muted">This request arrived before the hub existed. Its details are on the bid.</p> : <div><h3 className="mb-2 font-bold">What the request said</h3><Pairs list={r.fields.map((f) => [f.label, f.value])} /></div>}
      {r.extra.length > 0 && <div><h3 className="mb-2 font-bold">Additional information</h3><Pairs raw list={r.extra.map((f) => [f.label, f.value])} /></div>}
      {r.files.length > 0 && <div><h3 className="mb-2 font-bold">Files</h3><ul className="space-y-1.5">{r.files.map((f) => <li key={f.name} className="flex flex-wrap items-center gap-2"><FileText className="size-4 muted" /><span data-no-translate>{f.name}</span>{f.state === "SAVED" && f.attachmentId ? <a className="inline-flex items-center gap-1 font-semibold underline" href={`/api/files/${f.attachmentId}`}><Download className="size-3.5" /><span>Download</span></a> : <Badge tone={f.state === "FAILED" ? "bad" : "info"}>{f.state === "FAILED" ? "Could not be fetched" : "Being fetched"}</Badge>}{f.error && <span className="text-xs muted">{f.error}</span>}</li>)}</ul></div>}
      {r.messages.length > 0 && <div><h3 className="mb-2 flex items-center gap-2 font-bold"><MessageSquareText className="size-4" /><span>Communication before the request</span></h3><ol className="space-y-3">{r.messages.map((m, i) => <li key={i} className="border-s-2 ps-3"><div className="text-xs muted" data-no-translate>{[m.from, m.channel, m.at ? fmtDateTime(m.at) : null].filter(Boolean).join(" · ")}</div><p className="whitespace-pre-wrap break-words" data-no-translate>{m.text}</p></li>)}</ol></div>}
    </div>
  );
}

/** The origin of a bid, shown on the bid itself. Nothing appears for a bid somebody typed in. */
export function BidSource({ rfqId }: { rfqId: string }) {
  const { data } = useApi<{ bidRef: string; request: RequestDetail | null; project: { externalId: string | null; externalRef: string | null; externalUrl: string | null; pushStatus: string } | null }>(`/integration-hub/bid-source/${rfqId}`), [open, setOpen] = useState(false);
  if (!data?.request && !data?.project) return null;
  const r = data.request, p = data.project;
  return (
    <section className="card flex flex-wrap items-center gap-x-6 gap-y-3 p-4 text-sm" data-bid-source>
      {r && <><span className="flex items-center gap-3">{r.source === "SampForce" && <img src="/apps/sampforce.svg" width={30} height={30} alt="" className="rounded-lg bg-white p-0.5" />}<span><span className="block text-xs muted">Source</span><b>{r.source === "SampForce" ? "SampForce CRM" : r.source}</b></span></span>
        <span><span className="block text-xs muted">Request there</span><b data-no-translate>{r.externalRef ?? r.externalId}</b></span>
        {(r.salesRep || r.salesRepEmail) && <span><span className="block text-xs muted">Sales representative</span><b data-no-translate>{r.salesRep ?? r.salesRepEmail}</b></span>}
        <span><span className="block text-xs muted">Received</span><b>{fmtDateTime(r.receivedAt)}</b></span></>}
      {p?.externalId && <span><span className="block text-xs muted">Project in SampTrek</span>{p.externalUrl ? <a className="font-bold underline" href={p.externalUrl} target="_blank" rel="noopener noreferrer" data-no-translate>{p.externalRef ?? p.externalId}</a> : <b data-no-translate>{p.externalRef ?? p.externalId}</b>}</span>}
      {r && <Button size="sm" variant="soft" className="ms-auto" onClick={() => setOpen(true)}>Original request</Button>}
      {r && <Modal open={open} onClose={() => setOpen(false)} wide title={<span data-no-translate>{r.title}</span>} footer={<Button variant="soft" onClick={() => setOpen(false)}>Close</Button>}><RequestView r={r} /></Modal>}
    </section>
  );
}
