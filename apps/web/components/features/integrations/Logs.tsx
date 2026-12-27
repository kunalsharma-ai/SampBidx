"use client";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { ArrowDownLeft, ArrowUpRight, Download, RotateCcw, ScrollText, X } from "lucide-react";
import { Badge, Button, Empty, Input, Modal, PageHeader, Select, Skeleton, errorText } from "@/components/ui";
import { post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { fmtDateTime } from "@/lib/format";
import { Pager, useAction, type Paged } from "@/components/features/hub/shared";
import { AppName } from "@/components/brand/AppBrand";
import { AppLogo, type AppKey } from "./kit";

interface Log { id: string; at: string; app: AppKey; direction: string; action: string; status: string; message: string | null; reference: string | null; record: { type: string; id: string } | null; retriedAt: string | null; canRetry: boolean }
export const APP_LABEL: Record<AppKey, string> = { sampforce: "SampForce", samptrek: "SampTrek", sampconnect: "SampConnect", client_form: "Client Onboarding Form", vendor_form: "Vendor Onboarding Form", api: "Other applications" };
const RESULT: Record<string, [string, "ok" | "bad" | "warn" | "info" | "neutral"]> = { SUCCESS: ["Worked", "ok"], FAILED: ["Failed", "bad"], DUPLICATE: ["Known already", "neutral"], CONFLICT: ["Other value kept", "warn"], WARNING: ["Check", "warn"], KEPT: ["Other value kept", "warn"], RUNNING: ["Running", "info"], SKIPPED: ["Skipped", "neutral"], IGNORED: ["Ignored", "neutral"] };
const ACTION: Record<string, string> = {
  test: "Connection test", test_connection: "Connection test", health_check: "Automatic check", sync: "Synchronization", push_won_bid: "Won bid sent", push_bid: "Bid sent", push_client: "Client sent", push_profile: "Company profile sent", push_document: "Document sent", push_status: "Bid status sent", documents: "Files of a request", conflict: "Other value kept", sync_users: "People sent", pull_rfqs: "Requests read", pull_clients: "Clients read", pull_profiles: "Company profiles read", launch: "Chat opened", open_chat: "Chat opened", link_user: "Person linked", user_linked: "Person linked", mapping: "Field mapping", duplicate: "Possible duplicate", rfq: "Request", client: "Client",
  api_client: "Client received", api_vendor: "Vendor received", api_request: "Request received", submission_webhook: "Submission", submission_browser: "Submission from the website", submission_pull: "Scheduled reading", submission_import: "JSON import", submission_api: "Submission by API", submission_link: "Shared link",
};
const words = (a: string) => ACTION[a] ?? a.replace(/^webhook:/, "").replace(/[_:.]/g, " ").replace(/^\w/, (c) => c.toUpperCase());
const where = (r: Log["record"]) => (!r ? null : r.type === "Bid" ? `/app/bids/${r.id}` : r.type === "Rfq" ? `/app/rfqs/${r.id}` : r.type === "Company" ? `/app/clients/${r.id}` : r.type === "ClientSubmission" ? `/app/onboarding/clients/${r.id}` : r.type === "VendorSubmission" ? `/app/onboarding/vendors/${r.id}` : null);

/** What was received and sent, what failed and why. Keys and passwords never appear. */
export function LogTable({ app: only }: { app?: AppKey }) {
  const start = useSearchParams(), [f, setF] = useState({ app: only ?? start.get("app") ?? "", status: start.get("status") ?? "", from: "", to: "", q: "" }), [page, setPage] = useState(1), [open, setOpen] = useState<Log | null>(null);
  const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString(), { data, error, mutate } = useApi<Paged<Log> & { apps: AppKey[] }>(`/integration-hub/logs?page=${page}&${qs}`, { refreshInterval: 30_000 }), { busy, run } = useAction();
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => { setF({ ...f, [k]: e.target.value }); setPage(1); }, retry = (l: Log) => run(l.id, async () => { try { await post(`/integration-hub/logs/${l.id}/retry`); } finally { await mutate(); } }, "It worked this time"), filtered = Object.entries(f).some(([k, v]) => v && !(k === "app" && only));
  return (
    <section className="card overflow-hidden">
      <div className="flex flex-wrap items-end gap-3 p-4">
        {!only && <Select aria-label="Application" className="w-auto! min-w-44" value={f.app} onChange={set("app")}><option value="">All applications</option>{(data?.apps ?? []).map((a) => <option key={a} value={a}>{APP_LABEL[a]}</option>)}</Select>}
        <Select aria-label="Result" className="w-auto! min-w-32" value={f.status} onChange={set("status")}><option value="">Any result</option><option value="success">Worked</option><option value="failed">Failed</option><option value="other">Other</option></Select>
        <label className="text-xs muted"><span className="mb-1 block">From</span><Input type="date" className="w-auto!" value={f.from} max={f.to || undefined} onChange={set("from")} /></label><label className="text-xs muted"><span className="mb-1 block">To</span><Input type="date" className="w-auto!" value={f.to} min={f.from || undefined} onChange={set("to")} /></label>
        <Input className="min-w-40 flex-1 basis-40" aria-label="Search the logs" placeholder="Message or reference" value={f.q} onChange={set("q")} />
        {filtered && <Button size="sm" variant="ghost" aria-label="Clear filters" icon={<X className="size-4" />} onClick={() => { setF({ app: only ?? "", status: "", from: "", to: "", q: "" }); setPage(1); }} />}
        <span className="flex gap-2">{(["xlsx", "csv"] as const).map((x) => <a key={x} href={`/api/integration-hub/logs/export?format=${x}&${qs}`} className="inline-flex h-10 items-center gap-1.5 rounded-(--radius-sm) border px-3 text-xs font-semibold hover:border-(--accent)"><Download className="size-3.5" />{x === "xlsx" ? "Excel" : "CSV"}</a>)}</span>
      </div>
      {error ? <Empty title="The logs could not be loaded" text={errorText(error)} /> : !data ? <Skeleton className="m-4 h-64" /> : !data.items.length ? <Empty icon={<ScrollText className="size-6" />} title={filtered ? "Nothing matches" : "Nothing happened yet"} text={filtered ? "Change the filters." : "Everything that arrives or goes out is listed here."} /> : <ul className="divide-y border-t">{data.items.map((l) => { const r = RESULT[l.status] ?? [words(l.status.toLowerCase()), "neutral" as const], to = where(l.record); return (
        <li key={l.id} className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 py-3 text-sm" data-log={l.status}>
          {!only && <AppLogo app={l.app} size={34} still />}
          <div className="min-w-0 flex-1 basis-60"><div className="flex items-center gap-1.5 font-semibold">{l.direction === "INBOUND" ? <ArrowDownLeft className="size-4 shrink-0 text-(--ok)" aria-label="Received" /> : <ArrowUpRight className="size-4 shrink-0 text-(--accent)" aria-label="Sent" />}<span>{words(l.action)}</span></div>{l.message && <p className="break-words text-xs muted" data-no-translate>{l.message}</p>}</div>
          <Badge tone={r[1]}>{r[0]}</Badge>{l.retriedAt && <span className="text-xs muted">Tried again</span>}
          <span className="whitespace-nowrap text-xs muted">{fmtDateTime(l.at)}</span>
          <span className="flex items-center gap-1">{to && <Link href={to} className="px-2 text-xs font-semibold underline">Open</Link>}<Button size="sm" variant="ghost" onClick={() => setOpen(l)}>Details</Button>{l.canRetry && <Button size="sm" variant="soft" loading={busy === l.id} icon={<RotateCcw className="size-3.5" />} onClick={() => retry(l)}>Retry</Button>}</span>
        </li>); })}</ul>}
      {data && data.total > 0 && <Pager page={data.page} pages={data.pages} total={data.total} onPage={setPage} />}
      <Details l={open} onClose={() => setOpen(null)} />
    </section>
  );
}
function Details({ l, onClose }: { l: Log | null; onClose: () => void }) {
  const { data, error } = useApi<{ details: unknown }>(l ? `/integration-hub/logs/${l.id}` : null);
  return <Modal open={!!l} onClose={onClose} title={l ? words(l.action) : ""} wide footer={<Button variant="soft" onClick={onClose}>Close</Button>}>{l && <div className="space-y-4 text-sm"><dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">{([["Application", APP_LABEL[l.app]], ["Direction", l.direction === "INBOUND" ? "Received" : "Sent"], ["Time", fmtDateTime(l.at)], ["Reference", l.reference]] as [string, string | null][]).filter(([, v]) => v).map(([a, b]) => <div key={a} className="min-w-0"><dt className="text-xs muted">{a}</dt><dd className="break-words font-semibold">{a === "Application" ? <AppName name={b as string} /> : b}</dd></div>)}</dl>{l.message && <p className="break-words" data-no-translate>{l.message}</p>}{error ? <p>{errorText(error)}</p> : !data ? <Skeleton className="h-32" /> : data.details ? <><pre className="scroll-thin max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-(--radius-sm) bg-(--surface-2) p-3 text-xs" data-no-translate tabIndex={0}>{JSON.stringify(data.details, null, 2)}</pre><p className="text-xs muted">Keys, passwords, bank and tax numbers are hidden.</p></> : <p className="muted">There are no further details.</p>}</div>}</Modal>;
}
export function LogsPage() { return <div className="space-y-5"><PageHeader title="Integration Logs & Error Monitoring" subtitle="What arrived, what went out, what failed and why. Failed transfers are tried again automatically." /><LogTable /></div>; }
