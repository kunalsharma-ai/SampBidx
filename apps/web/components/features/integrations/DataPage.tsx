"use client";
import Link from "next/link";
import { ArrowRight, FileSpreadsheet, History, PencilLine, RefreshCw } from "lucide-react";
import { Badge, Button, Empty, Item, PageHeader, Skeleton, Stagger } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { DataOwners, useConnection } from "./Overview";
import { ABOUT, AppLogo, Head, StateBadge, hrefOf, useOverview, type Card } from "./kit";

interface OldRun { id: string; fileName: string; createdAt: string; by?: string | null; summary?: Record<string, number> | null; created?: number; updated?: number }
interface NewRun { id: string; kind: string; fileName: string; createdAt: string; by?: string | null; status?: string; rows?: number; added?: number; updated?: number; skipped?: number; failed?: number }
/** The shared import page and its history where they exist; until then the import pages each list has. */
function useImports() {
  const { data: me } = useMe(), fresh = useApi<{ items: NewRun[] } | NewRun[]>("/imports", { shouldRetryOnError: false }), old = useApi<{ items: OldRun[] } | OldRun[]>(fresh.error && canUse(me, "clients") ? "/clients/imports" : null, { shouldRetryOnError: false });
  const list = <T,>(d: { items: T[] } | T[] | undefined) => (Array.isArray(d) ? d : d?.items ?? []), shared = !!fresh.data;
  const runs: NewRun[] = shared ? list(fresh.data) : list(old.data).map((r) => ({ id: r.id, kind: "clients", fileName: r.fileName, createdAt: r.createdAt, by: r.by, added: r.created ?? r.summary?.created ?? r.summary?.new, updated: r.updated ?? r.summary?.updated }));
  return { ready: shared || !!fresh.error, shared, runs };
}
const KIND: Record<string, string> = { clients: "Clients", vendors: "Vendors", bids: "Bids", "master-data": "Master Data" };

function Source({ c, changed }: { c: Card; changed: () => void }) {
  const a = useConnection(c, changed), on = ["CONNECTED", "SYNCED", "SYNCING", "ATTENTION"].includes(c.state);
  return <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 text-sm"><AppLogo app={c.key} size={44} /><div className="min-w-0 flex-1 basis-56"><Link href={hrefOf(c.key)} className="font-bold hover:underline">{c.name}</Link><p className="text-xs muted">{ABOUT[c.key].inbound.join(", ")}</p></div><StateBadge state={c.state} /><span className="text-xs muted"><b className="tabular-nums text-(--text)">{c.received}</b> <span>received</span>{c.lastSuccessAt && <> · {timeAgo(c.lastSuccessAt)}</>}</span>{c.kind === "app" && on && c.canSync && c.key !== "sampconnect" ? <Button size="sm" loading={a.busy === "sync" || c.state === "SYNCING"} icon={<RefreshCw className="size-4" />} onClick={a.sync}>Sync now</Button> : <Link href={hrefOf(c.key)}><Button size="sm" variant="soft">Open</Button></Link>}</li>;
}

/** Where records come from, in one place. The import itself is the shared import page. */
export function DataPage() {
  const { data, mutate } = useOverview(), { data: me } = useMe(), im = useImports();
  const files = [["clients", "clients", "/app/clients/import"], ["vendors", "vendors", "/app/vendors/add"], ...(im.shared ? [["bids", "bids", ""], ["master-data", "bids", ""]] : [])].filter(([, f]) => canUse(me, f, "edit"));
  return (
    <div className="space-y-6">
      <PageHeader title="Data Import & Synchronization" subtitle="Everything that brings records into SampBidx. Each record keeps a label that says where it came from." />
      <section className="card overflow-hidden"><div className="p-5"><Head title="Automatic sources" text="Records from these sources arrive by themselves. A known record is completed, never copied." /></div>{data ? <ul className="divide-y border-t">{data.cards.filter((c) => c.key !== "sampconnect").map((c) => <Source key={c.key} c={c} changed={() => void mutate()} />)}</ul> : <Skeleton className="m-5 h-48" />}</section>
      {!!files.length && im.ready && <section className="space-y-3"><Head title="From a file" text="Excel or CSV. You see every row and every duplicate before anything is saved." /><Stagger className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{files.map(([k, , old]) => <Item key={k}><Link href={im.shared ? `/app/import?kind=${k}` : old} className="card ih-card flex h-full items-center gap-4 p-5"><FileSpreadsheet className="size-7 shrink-0 text-(--accent)" /><span className="min-w-0 flex-1 font-bold">{KIND[k]}</span><ArrowRight className="size-4 muted" /></Link></Item>)}</Stagger></section>}
      <section className="card overflow-hidden"><div className="p-5"><Head icon={<History className="size-5" />} title="Import history" text="Who imported which file, and what became of it." actions={im.shared ? <Link href="/app/import/history" className="text-sm font-semibold underline">Full history</Link> : undefined} /></div>
        {!im.ready ? <Skeleton className="m-5 h-24" /> : !im.runs.length ? <Empty icon={<FileSpreadsheet className="size-6" />} title="No file was imported yet" /> : <ul className="divide-y border-t">{im.runs.slice(0, 10).map((r) => <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm"><b className="min-w-0 flex-1 basis-52 truncate" data-no-translate>{r.fileName}</b><Badge>{KIND[r.kind] ?? r.kind}</Badge><span className="text-xs"><b className="tabular-nums">{r.added ?? 0}</b> <span>added</span> · <b className="tabular-nums">{r.updated ?? 0}</b> <span>updated</span>{r.failed ? <> · <b className="tabular-nums text-(--bad)">{r.failed}</b> <span>failed</span></> : null}</span><span className="text-xs muted"><span data-no-translate>{r.by}</span> {fmtDateTime(r.createdAt)}</span></li>)}</ul>}</section>
      <p className="flex items-start gap-2 text-sm muted"><PencilLine className="mt-0.5 size-4 shrink-0" /><span>Clients, vendors and bids can always be typed in as well. What a person wrote is never replaced by a source.</span></p>
      <DataOwners />
    </div>
  );
}
