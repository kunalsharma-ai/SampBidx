"use client";
import { useState, type ReactNode } from "react";
import { Archive, ArchiveRestore, Trash2 } from "lucide-react";
import type { RecordKind } from "@sampbidx/core";
import { Button, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { cx } from "@/lib/format";
import { useApi, useMe } from "@/lib/hooks";
import { ArchivedList } from "./ArchivedList";
import { DeleteDialog, RemoveDialog } from "./RemoveDialog";
import { useRefresh } from "./refresh";
import { mayPurge, mayRemove } from "./rights";

export { ArchivedList } from "./ArchivedList";
export { DeleteDialog, RemoveDialog } from "./RemoveDialog";
export { mayPurge, mayRemove } from "./rights";

/** The buttons of one record: archive or delete while it is in use, restore or delete permanently once it is archived. */
export function RecordActions({ kind, id, archived, onDone, onGone, size = "md", className, compact }: { kind: RecordKind; id: string; archived: boolean; /** After archiving or restoring */ onDone: () => unknown; /** After permanent deletion, and after archiving when the page cannot show the record any more */ onGone?: () => unknown; size?: "sm" | "md"; className?: string; /** Only the icon, for cards and rows */ compact?: boolean }) {
  const { data: me } = useMe(); const toast = useToast(); const refresh = useRefresh(); const [open, setOpen] = useState(false); const [drop, setDrop] = useState(false); const [busy, setBusy] = useState(false);
  const icon = size === "sm" ? "size-3.5" : "size-4";
  if (!mayRemove(me, kind)) return null;
  const restore = async () => {
    setBusy(true);
    try { const r = await post<{ results: { ok: boolean; message?: string }[] }>("/records/restore", { kind, ids: [id] }); const bad = r.results.find((x) => !x.ok); toast(bad ? { tone: "bad", text: bad.message ?? "" } : { tone: "ok", text: "Restored" }); if (!bad) { refresh(); await onDone(); } }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  return <>
    {archived ? <>
      <Button size={size} variant="outline" className={className} loading={busy} icon={<ArchiveRestore className={icon} />} onClick={restore}>Restore</Button>
      {mayPurge(me) && <Button size={size} variant="danger" icon={<Trash2 className={icon} />} onClick={() => setDrop(true)}>Delete permanently</Button>}
    </> : compact ? <Button size={size} variant="ghost" className={className} aria-label="Archive or delete" title="Archive or delete" icon={<Trash2 className={icon} />} onClick={() => setOpen(true)} />
      : <Button size={size} variant="ghost" className={className} icon={<Trash2 className={icon} />} onClick={() => setOpen(true)}>Archive or delete</Button>}
    {open && <RemoveDialog kind={kind} ids={[id]} onClose={() => setOpen(false)} onDone={() => void (onGone ?? onDone)()} />}
    {drop && <DeleteDialog kind={kind} ids={[id]} onClose={() => setDrop(false)} onDone={() => void (onGone ?? onDone)()} />}
  </>;
}

/** The same choice for everything ticked in a list. */
export function BulkRemove({ kind, ids, onDone }: { kind: RecordKind; ids: string[]; onDone: () => unknown }) {
  const { data: me } = useMe(); const [open, setOpen] = useState(false);
  if (!mayRemove(me, kind) || !ids.length) return null;
  return <><Button size="sm" variant="soft" icon={<Trash2 className="size-3.5" />} disabled={ids.length > 200} title={ids.length > 200 ? "At most 200 at a time" : undefined} onClick={() => setOpen(true)}>Archive or delete</Button>{open && <RemoveDialog kind={kind} ids={ids} onClose={() => setOpen(false)} onDone={() => void onDone()} />}</>;
}

/** What stands above an archived record on its own page. */
export function ArchivedBanner({ kind, id, onDone, onGone }: { kind: RecordKind; id: string; onDone: () => unknown; onGone: () => unknown }) {
  return <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-(--warn)! bg-[color-mix(in_oklab,var(--warn)_8%,transparent)] px-4 py-3 text-sm"><Archive className="size-5 shrink-0 text-(--warn)" /><span className="min-w-48 flex-1"><b>This is in the archive.</b> <span>You can read it. Restore it to work on it again.</span></span><RecordActions size="sm" kind={kind} id={id} archived onDone={onDone} onGone={onGone} /></div>;
}

/** "Current" and "Archived" above a list that has no archive of its own yet. The archive takes the place of the list. */
export function WithArchive({ kind, children, onChanged, href, onOpen, extra }: { kind: RecordKind; children: ReactNode; onChanged?: () => unknown; href?: (r: { id: string }) => string; onOpen?: (r: { id: string }) => void; /** Shown at the end of the same row while the current records are open */ extra?: ReactNode }) {
  const [on, setOn] = useState(() => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "archived");
  const { data: n, mutate } = useApi<Partial<Record<RecordKind, number>>>(`/records/archived/counts?kinds=${kind}`, { dedupingInterval: 0 });
  const count = n?.[kind];
  return <div className="space-y-4">
    <div className="flex flex-wrap items-center gap-3">{(count !== undefined || on) && <div role="group" aria-label="Show" className="flex w-fit rounded-xl border bg-(--surface-2) p-1 text-sm font-semibold">{([[false, "Current"], [true, "Archived"]] as const).map(([v, l]) => <button key={l} type="button" aria-pressed={on === v} onClick={() => { setOn(v); void mutate(); }} className={cx("inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5", on === v ? "bg-(--surface-solid) shadow-sm" : "muted hover:text-(--text)")}>{v && <Archive className="size-3.5" />}<span>{l}</span>{v && <span className="text-xs tabular-nums opacity-75">{count ?? 0}</span>}</button>)}</div>}{!on && extra}</div>
    {on ? <ArchivedList kind={kind} href={href} onOpen={onOpen} onChanged={async () => { await mutate(); await onChanged?.(); }} /> : children}
  </div>;
}
