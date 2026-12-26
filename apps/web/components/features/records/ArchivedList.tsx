"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Archive, ArchiveRestore, Search, Trash2 } from "lucide-react";
import type { RecordKind } from "@sampbidx/core";
import { Button, Empty, Skeleton, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { Pager } from "../ops/bits";
import { useRefresh } from "./refresh";
import { DeleteDialog } from "./RemoveDialog";

interface Row { id: string; name: string; ref: string | null; detail: string | null; archivedAt: string | null; archivedBy: string | null; reason: string | null; canRestore: boolean; canDelete: boolean; why: string | null }
interface Resp { total: number; page: number; size: number; mayDelete: boolean; items: Row[] }

/** Everything of one kind that is in the archive: restore it, or delete it for good, one by one or several at once. */
export function ArchivedList({ kind, onChanged, href, onOpen }: { kind: RecordKind; onChanged?: () => unknown; href?: (r: Row) => string; onOpen?: (r: Row) => void }) {
  const [text, setText] = useState(""); const [q, setQ] = useState(""); const [page, setPage] = useState(1); const [pick, setPick] = useState<string[]>([]); const [drop, setDrop] = useState<string[] | null>(null); const [busy, setBusy] = useState(""); const toast = useToast(); const refresh = useRefresh();
  useEffect(() => { const t = setTimeout(() => { setQ(text.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [text]);
  const { data: d, error, mutate } = useApi<Resp>(`/records/archived?${new URLSearchParams({ kind, page: String(page), ...(q ? { q } : {}) })}`, { dedupingInterval: 0 });
  const changed = async () => { setPick([]); await mutate(); await onChanged?.(); };
  const restore = async (ids: string[], key: string) => {
    setBusy(key);
    try {
      const r = await post<{ done: number; results: { name: string; ok: boolean; message?: string }[] }>("/records/restore", { kind, ids }); const bad = r.results.filter((x) => !x.ok);
      toast(bad.length ? { tone: "bad", text: `${r.done} restored. ${bad[0].name}: ${bad[0].message}` } : { tone: "ok", text: r.done === 1 ? "Restored" : `${r.done} restored` }); refresh(); await changed();
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy("");
  };
  // The last record of the last page may be gone now
  const last = d ? Math.max(1, Math.ceil(d.total / d.size)) : 1;
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { if (d && page > last) setPage(last); }, [d, page, last]);
  const free = d?.items.filter((r) => r.canRestore || r.canDelete).map((r) => r.id) ?? [], whole = free.length > 0 && free.every((x) => pick.includes(x));
  const chosen = d?.items.filter((r) => pick.includes(r.id)) ?? [];
  if (error && !d) return <div className="card"><Empty title="The archive is not available" text={errorText(error)} /></div>;
  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3"><Search className="size-4 muted" /><input value={text} onChange={(e) => setText(e.target.value)} placeholder="Search the archive" aria-label="Search the archive" className="min-w-40 flex-1 bg-transparent text-sm outline-none" /></div>
      {pick.length > 0 && <div className="flex flex-wrap items-center gap-2 border-b bg-(--surface-2) px-4 py-2 text-sm"><b className="tabular-nums">{pick.length}</b><span className="me-2 font-bold">selected</span><Button size="sm" variant="soft" icon={<ArchiveRestore className="size-3.5" />} disabled={!chosen.some((r) => r.canRestore)} loading={busy === "all"} onClick={() => restore(chosen.filter((r) => r.canRestore).map((r) => r.id), "all")}>Restore</Button>{d?.mayDelete && <Button size="sm" variant="danger" icon={<Trash2 className="size-3.5" />} disabled={!chosen.some((r) => r.canDelete)} onClick={() => setDrop(pick)}>Delete permanently</Button>}<Button size="sm" variant="ghost" onClick={() => setPick([])}>Clear</Button></div>}
      {!d ? <div className="space-y-2 p-4">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-12" />)}</div> : !d.items.length ? <Empty icon={<Archive className="size-7" />} title={q ? "Nothing found in the archive" : "The archive is empty"} text={q ? "Try another word." : "What you archive waits here. You can restore it or delete it permanently."} /> : (
        <div className="scroll-thin overflow-x-auto"><table className="tbl text-sm">
          <thead><tr>{free.length > 0 && <th className="w-8"><input type="checkbox" aria-label="Select this page" className="size-4 accent-(--accent)" checked={whole} onChange={() => setPick(whole ? [] : free)} /></th>}<th>Name</th><th>Archived</th><th>Reason</th><th /></tr></thead>
          <tbody>{d.items.map((r) => (
            <tr key={r.id}>
              {free.length > 0 && <td><input type="checkbox" aria-label={`Select ${r.name}`} className="size-4 accent-(--accent)" disabled={!r.canRestore && !r.canDelete} checked={pick.includes(r.id)} onChange={() => setPick(pick.includes(r.id) ? pick.filter((x) => x !== r.id) : [...pick, r.id])} /></td>}
              <td className="min-w-52">{href ? <Link href={href(r)} className="font-semibold hover:text-(--accent)" data-no-translate>{r.name}</Link> : onOpen ? <button type="button" className="text-start font-semibold hover:text-(--accent)" onClick={() => onOpen(r)} data-no-translate>{r.name}</button> : <span className="font-semibold" data-no-translate>{r.name}</span>}<div className="text-xs muted" data-no-translate>{[r.ref, r.detail].filter(Boolean).join(" · ")}</div></td>
              <td className="whitespace-nowrap text-xs">{r.archivedAt ? fmtDateTime(r.archivedAt) : "–"}{r.archivedBy && <div className="muted" data-no-translate>{r.archivedBy}</div>}</td>
              <td className="max-w-64 text-xs">{r.reason ? <span className="line-clamp-3 break-words" data-no-translate>{r.reason}</span> : <span className="muted">–</span>}</td>
              <td><div className="flex flex-wrap justify-end gap-1.5">
                {r.canRestore && <Button size="sm" variant="soft" icon={<ArchiveRestore className="size-3.5" />} loading={busy === r.id} onClick={() => restore([r.id], r.id)}>Restore</Button>}
                {r.canDelete && <Button size="sm" variant="ghost" className="text-(--bad)!" icon={<Trash2 className="size-3.5" />} onClick={() => setDrop([r.id])}>Delete permanently</Button>}
                {!r.canRestore && !r.canDelete && r.why && <span className="max-w-56 text-end text-xs muted">{r.why}</span>}
              </div></td>
            </tr>))}</tbody></table></div>)}
      {d && d.total > 0 && <Pager page={d.page} pageSize={d.size} total={d.total} onPage={(n) => { setPick([]); setPage(n); }} />}
      {drop && <DeleteDialog kind={kind} ids={drop} onClose={() => setDrop(null)} onDone={() => void changed()} />}
    </div>
  );
}
