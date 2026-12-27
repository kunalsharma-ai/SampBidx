"use client";
import { useState } from "react";
import { Archive, BellRing, CircleDot, Clock3, FilePen, FolderPlus, Heart, Pencil, Pin, Share2, Star, StickyNote, Trash2, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { NOTE_CATEGORIES, NOTE_COLOURS, NOTE_FOLDER_ICONS, NOTE_VIEWS, type NoteColour, type NoteView } from "@sampbidx/core";
import { Button, Field, Input, Modal, errorText, useToast } from "@/components/ui";
import { del, post, put } from "@/lib/api";
import { cx } from "@/lib/format";
import { folderIcon } from "../parts";
import { refreshLists, type Overview } from "../store";

export const VIEW_ICON: Record<NoteView, LucideIcon> = { all: StickyNote, recent: Clock3, pinned: Pin, starred: Star, favourite: Heart, draft: FilePen, shared: Users, sharing: Share2, archived: Archive, bin: Trash2 };
/** The views that have an entry of their own in the menu keep its address. */
export const viewHref = (base: string, v: NoteView) => (v === "all" ? base : v === "shared" ? `${base}/shared` : v === "archived" ? `${base}/bin` : v === "bin" ? `${base}/bin?view=bin` : `${base}?view=${v}`);
export const DRAG = "application/x-sbx-note", DRAG_FOLDER = "application/x-sbx-note-folder";

/** Views, folders, categories and tags beside the notes. Notes can be dropped on a folder, and folders on each other to change their order. */
export function Rail({ over, base, now, onDropNote }: { over: Overview | undefined; base: string; now: { view: NoteView; folder?: string; category?: string; tag?: string }; onDropNote: (noteId: string, folderId: string | null) => void }) {
  const [edit, setEdit] = useState<Overview["folders"][number] | "new" | null>(null); const [target, setTarget] = useState<string | null>(null); const toast = useToast(); const plain = !now.folder && !now.category && !now.tag;
  const order = async (id: string, before: string) => { const ids = (over?.folders ?? []).map((f) => f.id).filter((x) => x !== id); ids.splice(ids.indexOf(before), 0, id); try { await put("/notes/folders/order", { ids }); refreshLists(true, 0); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const drop = (id: string | null) => ({
    onDragOver: (e: React.DragEvent) => { if (e.dataTransfer.types.includes(DRAG) || (id && e.dataTransfer.types.includes(DRAG_FOLDER))) { e.preventDefault(); setTarget(id ?? "none"); } }, onDragLeave: () => setTarget(null),
    onDrop: (e: React.DragEvent) => { e.preventDefault(); setTarget(null); const note = e.dataTransfer.getData(DRAG), folder = e.dataTransfer.getData(DRAG_FOLDER); if (note) onDropNote(note, id); else if (folder && id && folder !== id) void order(folder, id); },
  });
  const Item = ({ href, icon: I, on, n, children, ink }: { href: string; icon: LucideIcon; on: boolean; n?: number; children: React.ReactNode; ink?: NoteColour }) => <Link href={href} className="mn-link" aria-current={on || undefined} data-color={ink}><I aria-hidden /><span className="min-w-0 flex-1 truncate">{children}</span>{!!n && <b data-no-translate>{n}</b>}</Link>;
  return <nav className="mn-rail card scroll-thin" aria-label="Views and folders of My Notes">
    <div className="mn-block">{(Object.keys(NOTE_VIEWS) as NoteView[]).map((v) => <Item key={v} href={viewHref(base, v)} icon={VIEW_ICON[v]} on={plain && now.view === v} n={over?.counts[v]}>{NOTE_VIEWS[v]}</Item>)}<Item href={`${base}/reminders`} icon={BellRing} on={false} n={over?.reminders}>Reminders</Item></div>
    <div className="mn-block"><h2>Folders<button type="button" aria-label="New folder" title="New folder" onClick={() => setEdit("new")}><FolderPlus aria-hidden /></button></h2>
      {over?.folders.map((f) => <div key={f.id} className={cx("mn-folder", target === f.id && "is-over")} draggable onDragStart={(e) => { e.dataTransfer.setData(DRAG_FOLDER, f.id); e.dataTransfer.effectAllowed = "move"; }} {...drop(f.id)}>
        <Item href={`${base}?folder=${f.id}`} icon={folderIcon(f.icon)} on={now.folder === f.id} n={f.notes} ink={f.color}><span data-no-translate>{f.name}</span></Item><button type="button" aria-label={`Change folder ${f.name}`} title="Change folder" onClick={() => setEdit(f)}><Pencil aria-hidden /></button></div>)}
      {!!over?.folders.length && <div className={cx(target === "none" && "is-over")} {...drop(null)}><Item href={`${base}?folder=none`} icon={CircleDot} on={now.folder === "none"}>Without a folder</Item></div>}
      {over && !over.folders.length && <button type="button" className="mn-hint" onClick={() => setEdit("new")}>Create a folder and drag notes into it.</button>}</div>
    <div className="mn-block"><h2>Categories</h2>{Object.entries(NOTE_CATEGORIES).map(([k, n]) => <Item key={k} href={`${base}?category=${k}`} icon={CircleDot} on={now.category === k} n={over?.categories[k]}>{n}</Item>)}</div>
    {!!over?.tags.length && <div className="mn-block"><h2>Tags</h2><div className="flex flex-wrap gap-1.5 px-2 pb-1" data-no-translate>{over.tags.slice(0, 40).map((t) => <Link key={t.tag} href={`${base}?tag=${encodeURIComponent(t.tag)}`} aria-current={now.tag === t.tag || undefined} className="mn-tag">#{t.tag}</Link>)}</div></div>}
    {edit && <FolderDialog folder={edit === "new" ? null : edit} onClose={() => setEdit(null)} />}
  </nav>;
}

function FolderDialog({ folder, onClose }: { folder: Overview["folders"][number] | null; onClose: () => void }) {
  const [f, setF] = useState({ name: folder?.name ?? "", icon: folder?.icon ?? "folder", color: folder?.color ?? ("yellow" as NoteColour) }); const [busy, setBusy] = useState(false); const [sure, setSure] = useState(false); const toast = useToast();
  const run = async (x: () => Promise<unknown>, text: string) => { setBusy(true); try { await x(); refreshLists(true, 0); toast({ tone: "ok", text }); onClose(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } };
  return <Modal open onClose={onClose} title={folder ? "Change folder" : "New folder"} icon={FolderPlus} footer={<>
    {folder && <Button variant={sure ? "danger" : "ghost"} disabled={busy} onClick={() => (sure ? run(() => del(`/notes/folders/${folder.id}`), "Folder deleted. Its notes stay.") : setSure(true))}>{sure ? "Yes, delete the folder" : "Delete folder"}</Button>}<Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!f.name.trim()} onClick={() => run(() => (folder ? put(`/notes/folders/${folder.id}`, f) : post("/notes/folders", f)), "Folder saved")}>Save folder</Button></>}>
    <div className="space-y-4"><Field label="Folder name" required><Input autoFocus maxLength={60} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      {sure && <p className="text-sm">The notes in it are not deleted. They stay in All notes.</p>}
      <div><p className="mb-1.5 text-[0.8rem] font-semibold">Icon</p><div className="flex flex-wrap gap-2">{NOTE_FOLDER_ICONS.map((k) => { const I = folderIcon(k); return <button key={k} type="button" aria-label={`Icon ${k}`} aria-pressed={f.icon === k} className="mn-pick" data-color={f.color} onClick={() => setF({ ...f, icon: k })}><I aria-hidden className="size-4" /></button>; })}</div></div>
      <div><p className="mb-1.5 text-[0.8rem] font-semibold">Colour</p><Colours value={f.color} onPick={(c) => setF({ ...f, color: c ?? "yellow" })} /></div></div>
  </Modal>;
}

export function Colours({ value, onPick, none }: { value: NoteColour | null; onPick: (c: NoteColour | null) => void; none?: boolean }) {
  return <div className="flex flex-wrap gap-2">{none && <button type="button" className="mn-dot is-none" aria-label="No colour" title="No colour" aria-pressed={!value} onClick={() => onPick(null)} />}{NOTE_COLOURS.map((c) => <button key={c} type="button" className="mn-dot" data-color={c} aria-label={`Colour ${c}`} title={c} aria-pressed={value === c} onClick={() => onPick(c)} />)}</div>;
}
