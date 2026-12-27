"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Archive, ArchiveRestore, ArrowLeft, Copy, CopyPlus, Heart, PanelRight, PictureInPicture2, Pin, RotateCcw, Star, Trash2, Users, type LucideIcon } from "lucide-react";
import { Button, Empty, Skeleton, errorText, useToast } from "@/components/ui";
import { useApi, useMe } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { copyNote, NoteEditor, StateLine, useNotesBase } from "../parts";
import { openQuickNotes } from "../QuickNotes";
import { EMPTY_DOC, noteStore, useNote, type NoteChange, type NoteStore, type Overview } from "../store";
import { useNotesText } from "../text";
import { Details } from "./Details";

/** One note on a page of its own, with everything that belongs to it. */
export function NotePage({ id }: { id: string }) { const { data: me } = useMe(); return me ? <Open key={id} id={id} store={noteStore(me.id)} /> : <Skeleton className="h-96" />; }

function Open({ id, store }: { id: string; store: NoteStore }) {
  const base = useNotesBase(), router = useRouter(), toast = useToast(), t = useNotesText(); const e = useNote(store, id), n = e?.note, title = e?.draft?.title ?? n?.title ?? ""; const { data: over } = useApi<Overview>("/notes/overview"); const [side, setSide] = useState(true); const fresh = store.isNew(id); const readOnly = n?.access === "VIEW" || !!n?.deletedAt;
  useEffect(() => store.onCopy((from, to) => { if (from === id) { toast({ tone: "info", text: t("both") }); router.replace(`${base}/${to}`); } }));
  useEffect(() => { document.title = `${title || "My Notes"} · SampBidx`; }, [title]);
  const run = async (f: () => Promise<unknown>, text?: string) => { try { await f(); if (text) toast({ tone: "ok", text }); } catch (x) { toast({ tone: "bad", text: errorText(x) }); } }; const set = (x: NoteChange, text?: string) => void run(() => store.patch(id, x), text);
  const back = <Link href={base} className="inline-flex items-center gap-1.5 text-sm muted hover:text-(--text)"><ArrowLeft className="size-4 rtl:rotate-180" />My Notes</Link>;
  if (e?.missing && !e.draft) return <div className="space-y-4">{back}<div className="card"><Empty title={e.missing === "gone" ? "This note is not available" : "The note could not be loaded"} text={e.missing === "gone" ? "It was deleted, or it is no longer shared with you." : "Check your connection and try again."} action={e.missing === "gone" ? <Button onClick={() => router.push(base)}>Open My Notes</Button> : <Button onClick={() => void store.load(id)}>Try again</Button>} /></div></div>;
  if (!n && !e?.draft && !fresh) return <div className="space-y-4">{back}<Skeleton className="h-[60vh]" /></div>;
  const Act = ({ icon: I, label, on, pressed, bad }: { icon: LucideIcon; label: string; on: () => void; pressed?: boolean; bad?: boolean }) => <button type="button" className={cx("qn-tool", bad && "is-bad")} aria-label={label} title={label} aria-pressed={pressed} onClick={on}><I aria-hidden className="size-[17px]" /></button>;
  return <div className="mn space-y-4">
    <div className="flex flex-wrap items-center gap-2">{back}<div className="ms-auto flex flex-wrap items-center gap-1">
      {!readOnly && <><Act icon={Pin} label={n?.pinned ? "Unpin" : "Pin"} pressed={!!n?.pinned} on={() => set({ pinned: !n?.pinned })} /><Act icon={Star} label={n?.starred ? "Remove star" : "Star"} pressed={!!n?.starred} on={() => set({ starred: !n?.starred })} /><Act icon={Heart} label={n?.favourite ? "Remove from favourites" : "Favourite"} pressed={!!n?.favourite} on={() => set({ favourite: !n?.favourite })} /></>}
      <Act icon={Copy} label="Copy note" on={() => void copyNote({ title, doc: e?.draft?.doc ?? n?.doc ?? EMPTY_DOC }).then((ok) => toast({ tone: ok ? "ok" : "bad", text: ok ? "Copied" : "The browser did not allow copying" }))} />
      {!n?.deletedAt && <><Act icon={CopyPlus} label="Duplicate" on={() => void run(async () => router.push(`${base}/${await store.duplicate(id)}`), "This is the copy")} /><Act icon={PictureInPicture2} label="Open in the floating notepad" on={() => void run(async () => { await store.save(id); openQuickNotes({ id }); router.push(base); })} /></>}
      {(n?.mine || !n) && !n?.deletedAt && <><Act icon={n?.archivedAt ? ArchiveRestore : Archive} label={n?.archivedAt ? "Take out of the archive" : "Archive"} on={() => set({ archived: !n?.archivedAt }, n?.archivedAt ? "Back in All notes" : "Note archived")} /><Act icon={Trash2} label="Delete" bad on={() => void run(async () => { await store.remove(id); router.push(base); }, "Note moved to the recycle bin")} /></>}
      <Button size="sm" variant={side ? "soft" : "ghost"} icon={<PanelRight className="size-4 rtl:-scale-x-100" />} aria-expanded={side} onClick={() => setSide((s) => !s)}>Details</Button></div></div>
    {n?.deletedAt && <div className="card flex flex-wrap items-center gap-3 p-3 text-sm"><Trash2 aria-hidden className="size-4" /><span className="min-w-0 flex-1">This note is in the recycle bin.</span><Button size="sm" icon={<RotateCcw className="size-4" />} onClick={() => set({ deleted: false }, "Note restored")}>Restore</Button></div>}
    <div className={cx("mn-sheet", side && "has-side")}>
      <article className="mn-paper" data-color={n?.color ?? undefined}>
        <input className="qn-title" dir="auto" data-no-translate value={title} maxLength={200} readOnly={readOnly} placeholder={t("name")} aria-label={t("name")} onChange={(x) => store.change(id, { title: x.target.value })} onBlur={() => void store.save(id)} />
        {n && !n.mine && <p className="qn-from"><Users aria-hidden /><span data-no-translate>{t("from", { name: n.owner.name })}</span></p>}
        <NoteEditor store={store} id={id} readOnly={readOnly} mayFiles={over?.may.files ?? false} placeholder={t("write")} label={t("note")} say={(text) => toast({ tone: text === "Saved" ? "ok" : "bad", text })} />
        <footer className="qn-foot" data-no-translate><StateLine entry={e} store={store} quiet={t("private")} /></footer>
      </article>
      {side && (n ? <Details note={n} store={store} over={over} /> : <aside className="mn-details card p-5 text-sm muted">Folder, tags, reminders, files and sharing appear here as soon as you write the first word.</aside>)}
    </div>
  </div>;
}
