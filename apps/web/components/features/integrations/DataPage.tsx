"use client";
import { importHref } from "../imports/bits";
import type { ImportKind } from "@sampbidx/core";
import Link from "next/link";
import { ArrowRight, FileSpreadsheet, History, PencilLine, RefreshCw } from "lucide-react";
import { Badge, Button, Empty, Item, PageHeader, Skeleton, Stagger } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { DataOwners, useConnection } from "./Overview";
import { ABOUT, AppLogo, Head, StateBadge, hrefOf, useOverview, type Card } from "./kit";

interface Run { id: string; kind: string; fileName: string; createdAt: string; by: string | null; added: number; updated: number; failed: number }
const KIND: Record<string, string> = { clients: "Clients", vendors: "Vendors", bids: "Bids", "master-data": "Master Data" };

function Source({ c, changed }: { c: Card; changed: () => void }) {
  const a = useConnection(c, changed), on = ["CONNECTED", "SYNCED", "SYNCING", "ATTENTION"].includes(c.state);
  return <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-4 text-sm"><AppLogo app={c.key} size={44} /><div className="min-w-0 flex-1 basis-56"><Link href={hrefOf(c.key)} className="font-bold hover:underline">{c.name}</Link><p className="text-xs muted">{ABOUT[c.key].inbound.join(", ")}</p></div><StateBadge state={c.state} /><span className="text-xs muted"><b className="tabular-nums text-(--text)">{c.received}</b> <span>received</span>{c.lastSuccessAt && <> · {timeAgo(c.lastSuccessAt)}</>}</span>{c.kind === "app" && on && c.canSync && c.key !== "sampconnect" ? <Button size="sm" loading={a.busy === "sync" || c.state === "SYNCING"} icon={<RefreshCw className="size-4" />} onClick={a.sync}>Sync now</Button> : <Link href={hrefOf(c.key)}><Button size="sm" variant="soft">Open</Button></Link>}</li>;
}

/** Where records come from, in one place. The import itself is the shared import page. */
export function DataPage() {
  const { data, mutate } = useOverview(), kinds = useApi<{ key: string; allowed: boolean }[]>("/imports/kinds"), im = useApi<{ items: Run[] }>("/imports?pageSize=10");
  const files = (kinds.data ?? []).filter((k) => k.allowed && KIND[k.key]).map((k) => k.key);
  return (
    <div className="space-y-6">
      <PageHeader title="Data Import & Synchronization" subtitle="Everything that brings records into SampBidx. Each record keeps a label that says where it came from." />
      <section className="card overflow-hidden"><div className="p-5"><Head title="Automatic sources" text="Records from these sources arrive by themselves. A known record is completed, never copied." /></div>{data ? <ul className="divide-y border-t">{data.cards.filter((c) => c.key !== "sampconnect").map((c) => <Source key={c.key} c={c} changed={() => void mutate()} />)}</ul> : <Skeleton className="m-5 h-48" />}</section>
      {!!files.length && <section className="space-y-3"><Head title="From a file" text="Excel or CSV. You see every row and every duplicate before anything is saved." /><Stagger className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">{files.map((k) => <Item key={k}><Link href={importHref(k as ImportKind)} className="card ih-card flex h-full items-center gap-4 p-5"><FileSpreadsheet className="size-7 shrink-0 text-(--accent)" /><span className="min-w-0 flex-1 font-bold">{KIND[k]}</span><ArrowRight className="size-4 muted" /></Link></Item>)}</Stagger></section>}
      <section className="card overflow-hidden"><div className="p-5"><Head icon={<History className="size-5" />} title="Import history" text="Who imported which file, and what became of it." /></div>
        {!im.data && !im.error ? <Skeleton className="m-5 h-24" /> : !im.data?.items.length ? <Empty icon={<FileSpreadsheet className="size-6" />} title="No file was imported yet" /> : <ul className="divide-y border-t">{im.data.items.map((r) => <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm"><b className="min-w-0 flex-1 basis-52 truncate" data-no-translate>{r.fileName}</b>{files.includes(r.kind) ? <Link href={importHref(r.kind as ImportKind, "/history")} className="hover:underline"><Badge>{KIND[r.kind]}</Badge></Link> : <Badge>{KIND[r.kind] ?? r.kind}</Badge>}<span className="text-xs"><b className="tabular-nums">{r.added}</b> <span>added</span> · <b className="tabular-nums">{r.updated}</b> <span>updated</span>{r.failed ? <> · <b className="tabular-nums text-(--bad)">{r.failed}</b> <span>failed</span></> : null}</span><span className="text-xs muted"><span data-no-translate>{r.by}</span> {fmtDateTime(r.createdAt)}</span></li>)}</ul>}</section>
      <p className="flex items-start gap-2 text-sm muted"><PencilLine className="mt-0.5 size-4 shrink-0" /><span>Clients, vendors and bids can always be typed in as well. What a person wrote is never replaced by a source.</span></p>
      <DataOwners />
    </div>
  );
}
