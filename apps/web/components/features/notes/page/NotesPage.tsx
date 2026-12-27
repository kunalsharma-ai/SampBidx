"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "motion/react";
import { Archive, ArchiveRestore, FolderInput, Grid2x2, Keyboard, List, NotebookPen, Pin, Plus, Rows3, Search, SlidersHorizontal, Star, Tag, Trash2, Undo2, X } from "lucide-react";
import { NOTE_CATEGORIES, NOTE_COLOURS, NOTE_LINKS, NOTE_PRIORITIES, NOTE_SORTS, NOTE_VIEWS, type NoteView } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, errorText, useToast } from "@/components/ui";
import { useApi, useMe } from "@/lib/hooks";
import { post, put } from "@/lib/api";
import { cx } from "@/lib/format";
import { Pager, useQuery } from "../../ops/bits";
import { useNotesBase, useRest } from "../parts";
import { openQuickNotes } from "../QuickNotes";
import { noteStore, refreshLists, type NoteRow, type Overview } from "../store";
import { keyName, SHORTCUTS } from "../shortcuts";
import { NoteCard, type CardActions, type Shape } from "./Cards";
import { Rail } from "./Rail";
import { RecordPick } from "./Pick";

const SIZE = 40, SHAPE = "sbx-notes-shape";
/** Filters of the address, as they go to the server */
const FILTERS = ["priority", "color", "link", "createdFrom", "createdTo", "modifiedFrom", "modifiedTo", "reminderFrom", "reminderTo"] as const;
const WORDS: Record<NoteView, [string, string]> = {
  all: ["Your first note is one click away", "Write anything: a call, an idea, a to-do. It is saved while you type."], recent: ["Nothing changed in the last 14 days", "Notes you or others changed lately appear here."], pinned: ["No pinned notes", "Pin a note to keep it above all others."], starred: ["No starred notes", "Give a note a star to find it again quickly."], favourite: ["No favourites yet", "Add the notes you open every day."], draft: ["No drafts", "Mark a note as draft while it is not finished."],
  shared: ["Nobody has shared a note with you", "Notes of colleagues appear here as soon as they share them with you."], sharing: ["You have not shared a note", "Your notes are private until you share one."], archived: ["The archive is empty", "Archive notes you want to keep but no longer need every day."], bin: ["The recycle bin is empty", "Deleted notes wait here until you restore them or delete them for good."],
};

/** My Notes: every note of the person, with views, folders, search and filters. */
export function NotesPage({ view: given = "all" }: { view?: NoteView }) {
  const { data: me } = useMe(), base = useNotesBase(), router = useRouter(), toast = useToast(); const { q, set } = useQuery(); const view = (q.view && q.view in NOTE_VIEWS ? q.view : given) as NoteView; const sort = q.sort ?? "modified";
  const [text, setText] = useState(q.q ?? ""); const rest = useRest(text.trim(), 300); const box = useRef<HTMLInputElement>(null); const page = Math.max(1, Number(q.page) || 1); const [filter, setFilter] = useState(false), [keys, setKeys] = useState(false); const [ids, setIds] = useState<string[]>([]); const [sure, setSure] = useState<{ ids: string[] | null; n: number } | null>(null); const [tagging, setTagging] = useState(false); const [busy, setBusy] = useState(false);
  const [shape, setShape] = useState<Shape>("grid"); useEffect(() => { try { const s = localStorage.getItem(SHAPE); if (s) setShape(s as Shape); } catch { /* the usual one */ } }, []); const look = (s: Shape) => { setShape(s); try { localStorage.setItem(SHAPE, s); } catch { /* not remembered */ } };
  const wrote = useRef(rest); useEffect(() => { if (rest !== wrote.current) { wrote.current = rest; set({ q: rest || undefined }); } }, [rest, set]);
  const time = (k: string, v: string) => new Date(+new Date(`${v}T00:00:00`) + (k.endsWith("To") ? 86400_000 : 0)).toISOString();
  const ask = new URLSearchParams({ view, sort, page: String(page), pageSize: String(SIZE) }); for (const k of ["q", "folder", "category", "tag", ...FILTERS]) if (q[k]) ask.set(k, /(From|To)$/.test(k) ? time(k, q[k]) : k === "link" ? q.link.split("|")[0] : q[k]);
  const { data, error, mutate } = useApi<{ total: number; notes: NoteRow[] }>(`/notes?${ask}`); const { data: over } = useApi<Overview>("/notes/overview"); const active = FILTERS.filter((k) => q[k]).length; const store = me ? noteStore(me.id) : null;
  useEffect(() => setIds([]), [view, q.folder, q.category, q.tag, page]);

  // In My Notes Ctrl+F looks through all notes; inside a note the editor takes it
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f" && !e.defaultPrevented && !(e.target as Element).closest?.("[data-quicknotes=panel], [role=dialog]")) { e.preventDefault(); box.current?.focus(); box.current?.select(); } };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, []);

  const run = async (f: () => Promise<unknown>, text?: string) => { setBusy(true); try { await f(); await mutate(); refreshLists(true, 0); if (text) toast({ tone: "ok", text }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(false); } };
  const bulk = (list: string[], patch: object) => post("/notes/bulk", { ids: list, patch });
  const notes = data?.notes ?? []; const chosen = notes.filter((n) => ids.includes(n.id)), allMine = chosen.every((n) => n.mine);
  const order = (id: string, at: number) => { const l = notes.filter((n) => n.id !== id && n.mine); return run(() => put("/notes/order", { id, after: l[at - 1]?.id ?? null, before: l[at]?.id ?? null })); };
  const act: CardActions = {
    mark: (n, k) => { void mutate((d) => d && { ...d, notes: d.notes.map((x) => (x.id === n.id ? { ...x, [k]: !n[k] } : x)) }, { revalidate: false }); void run(() => bulk([n.id], { [k]: !n[k] })); }, patch: (n, x, t) => void run(() => bulk([n.id], x), t), duplicate: (n) => void run(async () => router.push(`${base}/${await store!.duplicate(n.id)}`), "This is the copy"), restore: (n) => void run(() => bulk([n.id], { deleted: false }), "Note restored"), purge: (n) => setSure({ ids: [n.id], n: 1 }),
    ...(sort === "custom" && view === "all" ? { shift: (n, by) => { const mine = notes.filter((x) => x.mine), i = mine.findIndex((x) => x.id === n.id) + by; if (i >= 0 && i < mine.length) void order(n.id, i); }, dropped: (id, on) => { const l = notes.filter((n) => n.id !== id && n.mine); void order(id, l.findIndex((n) => n.id === on.id)); } } : {}),
  };
  const fresh = () => { const id = store!.begin({ folderId: q.folder && q.folder !== "none" ? q.folder : null, category: q.category ?? null, draft: view === "draft" || undefined }); router.push(`${base}/${id}`); };
  const folder = over?.folders.find((f) => f.id === q.folder); const title = folder?.name ?? (q.folder === "none" ? "Without a folder" : q.category ? NOTE_CATEGORIES[q.category as keyof typeof NOTE_CATEGORIES] : q.tag ? `#${q.tag}` : NOTE_VIEWS[view]); const [t1, t2] = WORDS[view];
  return <div className="mn">
    <PageHeader title="My Notes" subtitle="Everything you wrote down, saved by itself and private until you share it." actions={<><Button variant="ghost" className="mn-keys" icon={<Keyboard className="size-4" />} onClick={() => setKeys(true)}>Shortcuts</Button><Button variant="outline" icon={<NotebookPen className="size-4" />} onClick={() => openQuickNotes()}>Open the notepad</Button><Button icon={<Plus className="size-4" />} disabled={!store} onClick={fresh}>New note</Button></>} />
    <div className="mn-grid">
      <Rail over={over} base={base} now={{ view, folder: q.folder, category: q.category, tag: q.tag }} onDropNote={(id, folderId) => void run(() => bulk([id], { folderId }), "Note moved")} />
      <section className="min-w-0" aria-label={title}>
        <div className="mn-tools card">
          <label className="mn-search"><Search aria-hidden /><input ref={box} type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search titles, text, tags and linked records" aria-label="Search notes" /></label>
          <div className="flex flex-wrap items-center gap-2"><Button variant={active ? "soft" : "ghost"} size="sm" icon={<SlidersHorizontal className="size-4" />} aria-expanded={filter} onClick={() => setFilter((f) => !f)}>Filters{active ? ` (${active})` : ""}</Button>
            <Select aria-label="Sort notes" className="h-9! w-44" value={sort} onChange={(e) => set({ sort: e.target.value === "modified" ? undefined : e.target.value })}>{Object.entries(NOTE_SORTS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select>
            <div className="mn-shape" role="group" aria-label="How notes are shown">{([["grid", Grid2x2, "Grid"], ["list", Rows3, "List"], ["compact", List, "Compact"]] as const).map(([k, I, n]) => <button key={k} type="button" aria-label={n} title={n} aria-pressed={shape === k} onClick={() => look(k)}><I aria-hidden /></button>)}</div></div>
          <AnimatePresence initial={false}>{filter && <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} className="w-full overflow-hidden"><Filters q={q} set={set} over={over} /></motion.div>}</AnimatePresence>
        </div>
        <div className="mn-head"><h2>{folder || q.tag ? <span data-no-translate>{title}</span> : title}</h2>{data && <Badge><span data-no-translate>{data.total}</span></Badge>}{sort === "custom" && view === "all" && <span className="text-xs muted">Drag notes, or use the arrows, to change the order.</span>}
          {view === "bin" && !!data?.total && <Button size="sm" variant="outline" className="ms-auto" onClick={() => setSure({ ids: null, n: over?.counts.bin ?? data.total })}>Empty the recycle bin</Button>}{notes.length > 0 && <button type="button" className={cx("text-xs font-semibold text-(--accent)", !(view === "bin" && data?.total) && "ms-auto")} onClick={() => setIds(ids.length === notes.length ? [] : notes.map((n) => n.id))}>{ids.length === notes.length ? "Select none" : "Select all"}</button>}</div>
        {!data ? error ? <Empty title="Your notes could not be loaded" text={errorText(error)} action={<Button onClick={() => void mutate()}>Try again</Button>} /> : <div className="mn-cards is-grid">{[1, 2, 3, 4, 5, 6].map((i) => <Skeleton key={i} className="h-44" />)}</div>
          : !notes.length ? <div className="card">{q.q || active ? <Empty icon={<Search />} title="No note matches" text="Try fewer words or take a filter away." action={<Button variant="outline" onClick={() => { setText(""); wrote.current = ""; set({ q: undefined, ...Object.fromEntries(FILTERS.map((k) => [k, undefined])) }); }}>Clear search and filters</Button>} /> : <Empty icon={<NotebookPen />} title={t1} text={t2} action={["bin", "archived", "shared"].includes(view) ? undefined : <Button onClick={fresh}>New note</Button>} />}</div>
          : <><ul className={`mn-cards is-${shape}`}>{notes.map((n, i) => <NoteCard key={n.id} n={n} i={i} shape={shape} base={base} over={over} act={act} picked={ids.includes(n.id)} onPick={() => setIds((l) => (l.includes(n.id) ? l.filter((x) => x !== n.id) : [...l, n.id]))} />)}</ul>{data.total > SIZE && <div className="mt-4"><Pager page={page} pageSize={SIZE} total={data.total} onPage={(p) => set({ page: p > 1 ? String(p) : undefined }, true)} /></div>}</>}
      </section>
    </div>
    <AnimatePresence>{ids.length > 0 && <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} className="mn-bulk dock-aware" role="toolbar" aria-label="Selected notes"><b><span data-no-translate>{ids.length}</span> selected</b>
      {view === "bin" ? <><Button size="sm" variant="soft" icon={<Undo2 className="size-4" />} disabled={busy} onClick={() => run(() => bulk(ids, { deleted: false }), "Notes restored").then(() => setIds([]))}>Restore</Button><Button size="sm" variant="danger" icon={<Trash2 className="size-4" />} disabled={busy} onClick={() => setSure({ ids, n: ids.length })}>Delete permanently</Button></> : <>
        <Button size="sm" variant="soft" icon={<Pin className="size-4" />} disabled={busy} onClick={() => run(() => bulk(ids, { pinned: true }), "Notes pinned")}>Pin</Button><Button size="sm" variant="soft" icon={<Star className="size-4" />} disabled={busy} onClick={() => run(() => bulk(ids, { starred: true }), "Notes starred")}>Star</Button>
        {allMine && <>{!!over?.folders.length && <span className="flex items-center gap-1"><FolderInput aria-hidden className="size-4" /><Select aria-label="Move to folder" className="h-8! w-40" value="" onChange={(e) => e.target.value && run(() => bulk(ids, { folderId: e.target.value === "-" ? null : e.target.value }), "Notes moved")}><option value="">Move to folder</option>{over.folders.map((f) => <option key={f.id} value={f.id} data-no-translate>{f.name}</option>)}<option value="-">Without a folder</option></Select></span>}
          <Button size="sm" variant="soft" icon={<Tag className="size-4" />} onClick={() => setTagging(true)}>Tag</Button><Button size="sm" variant="soft" icon={view === "archived" ? <ArchiveRestore className="size-4" /> : <Archive className="size-4" />} disabled={busy} onClick={() => run(() => bulk(ids, { archived: view !== "archived" }), view === "archived" ? "Back in All notes" : "Notes archived").then(() => setIds([]))}>{view === "archived" ? "Take out" : "Archive"}</Button>
          <Button size="sm" variant="soft" icon={<Trash2 className="size-4" />} disabled={busy} onClick={() => run(() => bulk(ids, { deleted: true }), "Notes moved to the recycle bin").then(() => setIds([]))}>Delete</Button></>}</>}
      <button type="button" className="qn-tool" aria-label="End the selection" title="End the selection" onClick={() => setIds([])}><X aria-hidden className="size-4" /></button></motion.div>}</AnimatePresence>
    <Modal open={!!sure} onClose={() => setSure(null)} title="Delete permanently" icon={Trash2} footer={<><Button variant="ghost" onClick={() => setSure(null)}>Cancel</Button><Button variant="danger" loading={busy} onClick={() => run(() => post("/notes/purge", sure?.ids ? { ids: sure.ids } : { all: true }), "Deleted for good").then(() => { setSure(null); setIds([]); })}>Delete permanently</Button></>}><p>{sure?.n === 1 ? "This note is deleted with its files, reminders and earlier versions. This cannot be undone." : <><span data-no-translate>{sure?.n}</span> <span>notes are deleted with their files, reminders and earlier versions. This cannot be undone.</span></>}</p></Modal>
    <Modal open={keys} onClose={() => setKeys(false)} title="Keyboard shortcuts" icon={Keyboard}><dl className="qn-keys">{SHORTCUTS.map(([n, k]) => <div key={n}><dt>{n}</dt><dd data-no-translate><kbd>{keyName(k)}</kbd></dd></div>)}</dl></Modal>
    {tagging && <TagDialog onClose={() => setTagging(false)} onAdd={(t) => run(() => bulk(ids, { addTags: t }), "Tags added").then(() => setTagging(false))} />}
  </div>;
}

function TagDialog({ onClose, onAdd }: { onClose: () => void; onAdd: (t: string[]) => void }) {
  const [v, setV] = useState(""); const list = v.split(",").map((x) => x.trim()).filter(Boolean);
  return <Modal open onClose={onClose} title="Add tags" icon={Tag} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!list.length} onClick={() => onAdd(list)}>Add tags</Button></>}><Field label="Tags" hint="Separate several tags with a comma"><Input autoFocus value={v} onChange={(e) => setV(e.target.value)} /></Field></Modal>;
}

function Filters({ q, set, over }: { q: Record<string, string>; set: (x: Record<string, string | undefined>) => void; over: Overview | undefined }) {
  const day = (k: string, label: string) => <Field label={label}><Input type="date" value={q[k] ?? ""} onChange={(e) => set({ [k]: e.target.value || undefined })} /></Field>; const [kind, ref] = (q.link ?? "").split("|")[0].split(":");
  return <div className="grid gap-3 border-t pt-4 sm:grid-cols-2 xl:grid-cols-4">
    <Field label="Folder"><Select value={q.folder ?? ""} onChange={(e) => set({ folder: e.target.value || undefined })}><option value="">Every folder</option>{over?.folders.map((f) => <option key={f.id} value={f.id} data-no-translate>{f.name}</option>)}<option value="none">Without a folder</option></Select></Field>
    <Field label="Category"><Select value={q.category ?? ""} onChange={(e) => set({ category: e.target.value || undefined })}><option value="">Every category</option>{Object.entries(NOTE_CATEGORIES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select></Field>
    <Field label="Priority"><Select value={q.priority ?? ""} onChange={(e) => set({ priority: e.target.value || undefined })}><option value="">Every priority</option>{NOTE_PRIORITIES.map((n, i) => (i ? <option key={n} value={String(i)}>{n}</option> : null))}</Select></Field>
    <Field label="Colour"><Select value={q.color ?? ""} onChange={(e) => set({ color: e.target.value || undefined })}><option value="">Every colour</option>{NOTE_COLOURS.map((c) => <option key={c} value={c}>{c[0].toUpperCase() + c.slice(1)}</option>)}</Select></Field>
    {!!over?.may.link.length && <Field label="Linked with"><Select value={kind} onChange={(e) => set({ link: e.target.value || undefined })}><option value="">Anything</option>{over.may.link.map((k) => <option key={k} value={k}>{NOTE_LINKS[k]}</option>)}</Select></Field>}
    {kind && <Field label="Which one"><RecordPick kind={kind as never} value={ref ? q.link.split("|")[1] ?? "" : ""} onPick={(r) => set({ link: r ? `${kind}:${r.id}|${r.label}` : kind })} /></Field>}
    {day("createdFrom", "Created from")}{day("createdTo", "Created until")}{day("modifiedFrom", "Changed from")}{day("modifiedTo", "Changed until")}{day("reminderFrom", "Reminder from")}{day("reminderTo", "Reminder until")}
  </div>;
}
