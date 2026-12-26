"use client";
import { ReactNode, useState } from "react";
import Link from "next/link";
import { BarChart3, Calculator, FileInput, FilePlus2, FileSpreadsheet, Layers, Mail, Download, UserPlus, FileText, FileType2 } from "lucide-react";
import { Button, Empty, Modal, Skeleton } from "@/components/ui";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { cx, timeAgo } from "@/lib/format";
import { PriorityBadge, usePopover, type Page } from "../../ops/bits";
import { AssignDialog } from "../../ops/RfqDetail";
import { Failed } from "../../ops/Work";
import type { Row } from "./types";
import { CompanyMark } from "@/components/features/logos/Mark";

const tile = "group flex w-full min-w-0 items-center gap-3 rounded-2xl max-[429px]:flex-col max-[429px]:items-start max-[429px]:gap-2 border border-white/15! bg-white/10 p-3 text-start text-white backdrop-blur-md transition duration-200 hover:-translate-y-0.5 hover:bg-white/20 focus-visible:outline-white! sm:flex-col sm:items-start sm:gap-2.5 sm:p-3.5";
const Face = ({ icon, label }: { icon: ReactNode; label: string }) => <><span className="grid size-9 shrink-0 place-items-center rounded-xl bg-white/20 transition-transform duration-300 group-hover:scale-110 group-hover:rotate-3">{icon}</span><span className="min-w-0 max-w-full text-[0.82rem] font-bold leading-tight">{label}</span></>;

function MenuTile({ icon, label, items }: { icon: ReactNode; label: string; items: { icon: ReactNode; t: string; href?: string; file?: boolean; go?: () => void }[] }) {
  const [open, setOpen] = useState(false); const { anchor, show } = usePopover(open, () => setOpen(false), 230); const row = "flex w-full items-center gap-2.5 rounded-lg px-3 py-2.5 text-start text-sm font-semibold hover:bg-(--surface-2)"; const close = () => setOpen(false);
  return <div ref={anchor} className="min-w-0"><button type="button" aria-haspopup="menu" aria-expanded={open} className={cx(tile, "h-full")} onClick={() => setOpen(!open)}><Face icon={icon} label={label} /></button>{show(<div role="menu" className="p-1.5">{items.map((i) => i.file ? <a key={i.t} role="menuitem" href={i.href} download className={row} onClick={close}><span className="text-(--accent)">{i.icon}</span>{i.t}</a> : i.href ? <Link key={i.t} role="menuitem" href={i.href} className={row} onClick={close}><span className="text-(--accent)">{i.icon}</span>{i.t}</Link> : <button key={i.t} type="button" role="menuitem" className={row} onClick={() => { close(); i.go?.(); }}><span className="text-(--accent)">{i.icon}</span>{i.t}</button>)}</div>)}</div>;
}

/** Short ways to the work of every day. A tile only shows when the person may do it. */
export function QuickActions({ base, query, onAssign, onCosting }: { base: string; query: string; onAssign: () => void; onCosting: () => void }) {
  const { data: me } = useMe(); const add = canDo(me, "bids", "create"), sheet = canDo(me, "bid_import", "import") && canDo(me, "rfqs", "create"); const i = "size-[18px]";
  const file = (f: string) => { const p = new URLSearchParams(query); p.delete("page"); p.delete("pageSize"); p.set("format", f); return `/api/desk/bids/export?${p}`; };
  const ways = [...(add ? [{ icon: <Mail className="size-4" />, t: "From an e-mail", href: `${base}/bids/new?way=paste` }] : []), ...(sheet ? [{ icon: <FileSpreadsheet className="size-4" />, t: "From a spreadsheet", href: `${base}/bids/import` }] : [])];
  return <nav aria-label="Quick actions" className="grid grid-cols-2 gap-2.5 sm:flex sm:flex-wrap sm:*:min-w-36 sm:*:flex-1 sm:*:basis-0 xl:*:min-w-0">
    {add && <Link href={`${base}/bids/new`} className={tile}><Face icon={<FilePlus2 className={i} />} label="Add new bid" /></Link>}
    {ways.length > 0 && <MenuTile icon={<FileInput className={i} />} label="Import RFQ" items={ways} />}
    <Link href={`${base}/bids`} className={tile}><Face icon={<Layers className={i} />} label="View all bids" /></Link>
    {canDo(me, "rfq_assignment", "manage") && <button type="button" className={tile} onClick={onAssign}><Face icon={<UserPlus className={i} />} label="Assign bid" /></button>}
    {canUse(me, "approvals") ? <Link href={`${base}/approvals?tab=quotations`} className={tile}><Face icon={<Calculator className={i} />} label="Review costing" /></Link> : <button type="button" className={tile} onClick={onCosting}><Face icon={<Calculator className={i} />} label="Review costing" /></button>}
    {canUse(me, "reports") && <Link href={`${base}/analytics/reports`} className={tile}><Face icon={<BarChart3 className={i} />} label="Generate bid report" /></Link>}
    {canUse(me, "dashboard_export") && <MenuTile icon={<Download className={i} />} label="Export bid data" items={[{ icon: <FileSpreadsheet className="size-4" />, t: "Excel", href: file("xlsx"), file: true }, { icon: <FileText className="size-4" />, t: "PDF", href: file("pdf"), file: true }, { icon: <FileType2 className="size-4" />, t: "CSV", href: file("csv"), file: true }]} />}
  </nav>;
}

/** Bids nobody works on yet. Choosing one opens the usual dialog for assigning. */
export function AssignList({ onClose, onDone }: { onClose: () => void; onDone: () => Promise<void> | void }) {
  const { data: d, error, mutate } = useApi<Page<Row>>("/desk/bids?metric=unassigned&sort=receivedAt&dir=desc&pageSize=50"); const [one, setOne] = useState<Row | null>(null);
  if (one) return <AssignDialog rfq={one} onClose={() => setOne(null)} onDone={async () => { setOne(null); await mutate(); await onDone(); }} />;
  return <Modal open wide onClose={onClose} title="Assign bid"><p className="mb-3 text-sm muted">Bids nobody works on yet, the newest first.</p>
    {error && !d ? <Failed e={error} /> : !d ? <Skeleton className="h-48" /> : !d.items.length ? <Empty icon={<UserPlus className="size-7" />} title="Every bid has somebody" text="To move a bid to another person, use Assign in its row of the table." /> :
      <ul className="scroll-thin max-h-[55vh] divide-y overflow-y-auto">{d.items.map((r) => <li key={r.id} className="flex items-center gap-3 py-2.5"><CompanyMark name={r.client ?? r.title} className="size-9" /><span className="min-w-0 flex-1"><b className="block truncate text-sm" data-no-translate>{r.title}</b><span className="block truncate text-xs muted" data-no-translate>{r.ref} · {r.client ?? "–"} · {timeAgo(r.receivedAt)}</span></span><span className="hidden sm:block"><PriorityBadge p={r.priority} /></span><Button size="sm" onClick={() => setOne(r)}>Assign</Button></li>)}</ul>}</Modal>;
}
