"use client";
import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import Link from "next/link";
import { motion } from "motion/react";
import { CopyPlus, Copy, ExternalLink, GripHorizontal, List, Maximize2, Minimize2, Minus, NotebookPen, Pin, PinOff, Plus, Search, SquarePen, Trash2, Users, X } from "lucide-react";
import { useApi } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { useSpots } from "../calculator/state";
import { freePlace, useFloat, useSmall } from "../calculator/useFloat";
import { copyNote, NoteEditor, StateLine, useNotesBase, useRest, useSay, useWhen } from "./parts";
import { useNote, type NoteRow, type NoteStore, type Overview } from "./store";
import { useNotesText } from "./text";

const spring = { type: "spring", stiffness: 420, damping: 34 } as const;
interface Props { store: NoteStore; userId: string; id: string | null; setId: (id: string) => void; big: boolean; setBig: (v: boolean) => void; back: RefObject<HTMLButtonElement | null>; minimise: () => void; close: () => void }

/** The notepad that floats over every page. It shows one note, or the list of all of them. */
export function NotesPanel({ store, userId, id, setId, big, setBig, back, minimise, close }: Props) {
  const t = useNotesText(), small = useSmall(), base = useNotesBase(), when = useWhen(); const { say, line } = useSay();
  const ref = useRef<HTMLDivElement>(null); const [spots, setSpot] = useSpots(userId); const [listOpen, setListOpen] = useState(false); const [q, setQ] = useState(""); const search = useRest(q.trim());
  const f = useFloat(ref, spots.notes, (s) => setSpot("notes", s), (el) => { const w = document.documentElement.clientWidth; return freePlace(el, t.dir === "rtl" ? 24 : w - 24 - el.offsetWidth, 80); }, !small);
  const entry = useNote(store, id), note = entry?.draft ? { ...entry.note, title: entry.draft.title, doc: entry.draft.doc } : entry?.note, stored = entry?.note; const fresh = !!id && store.isNew(id) && !entry?.draft; const readOnly = stored?.access === "VIEW";
  const { data: over } = useApi<Overview>("/notes/overview"); const { data: list, error, mutate } = useApi<{ notes: NoteRow[]; total: number }>(listOpen || !id ? `/notes?pageSize=60${search ? `&q=${encodeURIComponent(search)}` : ""}` : null, { revalidateOnFocus: true });

  // It opens on the note used last, or on an empty page when there is none
  const start = useCallback(() => setId(store.begin()), [store, setId]);
  useEffect(() => { if (!id && list) { const n = [...list.notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]; if (n) setId(n.id); else start(); } }, [id, list, setId, start]);
  // Deleted or closed on another device: the page is a new note
  useEffect(() => { if (entry?.missing === "gone" || (stored?.deletedAt && !entry?.draft)) start(); }, [entry?.missing, entry?.draft, stored?.deletedAt, start]);
  useEffect(() => store.onCopy((from, to) => { if (from === id) { setId(to); say(t("both")); } }));

  // On a phone the notepad stays above the keyboard of the screen
  useEffect(() => {
    const v = window.visualViewport, el = ref.current; if (!small || !v || !el) return; const fit = () => el.style.setProperty("--seen", `${Math.round(v.height)}px`);
    fit(); v.addEventListener("resize", fit); return () => { v.removeEventListener("resize", fit); el.style.removeProperty("--seen"); };
  }, [small]);
  // Escape belongs to the notepad only while the person is in it. The dialogs listen on the window, so this has to be a listener of the browser itself.
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const k = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "f" && !e.defaultPrevented && listOpen) { e.preventDefault(); el.querySelector<HTMLElement>("input[type=search]")?.focus(); }
      if (e.key !== "Escape" || e.isComposing || (e.target as Element).closest(".qn-find")) return; e.stopPropagation(); e.preventDefault(); if (listOpen) setListOpen(false); else { close(); back.current?.focus(); }
    };
    // Nobody holds the focus, for example right after opening: Escape still means the notepad, unless a dialog is open
    const free = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && e.target === document.body && !document.querySelector("[aria-modal=true]")) k(e); };
    el.addEventListener("keydown", k); document.addEventListener("keydown", free); return () => { el.removeEventListener("keydown", k); document.removeEventListener("keydown", free); };
  }, [listOpen, close, back]);

  const go = (to: string) => { if (id) void store.save(id); setId(to); setListOpen(false); setQ(""); };
  const fail = (e: unknown) => say((e as Error).message); const act = (p: Promise<unknown>) => void p.catch(fail);
  const add = () => { if (fresh && !listOpen) return ref.current?.querySelector<HTMLElement>("[data-qn-start]")?.focus(); if (fresh) return setListOpen(false); go(store.begin()); };
  const remove = async () => { if (!id) return; try { const undo = await store.remove(id); const was = id; start(); say(t("deleted"), () => act(undo().then(() => setId(was)))); } catch { say(t("notDeleted")); } };
  const Btn = ({ icon: I, label, on, pressed, bad }: { icon: typeof X; label: string; on: () => void; pressed?: boolean; bad?: boolean }) => <button type="button" className={cx("qn-tool", bad && "is-bad")} aria-label={label} title={label} aria-pressed={pressed} onClick={on}><I aria-hidden /></button>;

  return (
    <motion.div ref={ref} data-quicknotes="panel" dir={t.dir} role="dialog" aria-label={t("title")} data-color={stored?.color ?? undefined} className={cx("qc-float qn-panel", small && "is-sheet", big && "is-big", f.dragging && "is-dragging")}
      style={small ? undefined : { left: f.spot?.x ?? 0, top: f.spot?.y ?? 0, transformOrigin: t.dir === "rtl" ? "10% 100%" : "90% 100%" }}
      initial={{ opacity: 0, scale: small ? 1 : 0.9, y: 14 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: small ? 1 : 0.9, y: 14, transition: { duration: 0.12 } }} transition={spring}>
      <header className="qn-bar" {...f.handle}>
        <span className="qn-art" aria-hidden><NotebookPen /></span><b className="qn-name" data-no-translate>{t("title")}</b>
        <div className="qn-tools" data-no-drag data-no-translate>
          <Btn icon={Plus} label={t("new")} on={add} /><Btn icon={listOpen ? SquarePen : List} label={t(listOpen ? "back" : "all")} pressed={listOpen} on={() => setListOpen((o) => !o)} />
          {!small && <button type="button" className="qn-tool" aria-label={t("move")} title={t("move")} onKeyDown={f.keys}><GripHorizontal aria-hidden /></button>}
          <Btn icon={Minus} label={t("minimise")} on={minimise} /><Btn icon={big ? Minimize2 : Maximize2} label={t(big ? "smaller" : "larger")} pressed={big} on={() => setBig(!big)} /><Btn icon={X} label={t("close")} on={() => { close(); back.current?.focus(); }} />
        </div>
      </header>

      {listOpen ? (
        <div className="qn-list" data-no-translate>
          <label className="qn-search"><Search aria-hidden /><input data-qn-start autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search")} aria-label={t("search")} /></label>
          <ul className="scroll-thin">
            {list?.notes.map((x) => <li key={x.id}><button type="button" className="qn-item" data-color={x.color ?? undefined} aria-current={x.id === id || undefined} onClick={() => go(x.id)}>
              <span className="qn-item-top"><b dir="auto">{x.title || t("blank")}</b>{!x.mine && <Users aria-hidden />}{x.pinned && <Pin aria-label={t("pin")} />}<time dateTime={x.updatedAt}>{when(x.updatedAt)}</time></span>{x.snippet && <span className="qn-item-more" dir="auto">{x.snippet}</span>}</button></li>)}
            {!list?.notes.length && <li className="qn-empty">{error ? <>{t("loadFailed")}<button type="button" className="qn-btn" onClick={() => void mutate()}>{t("retry")}</button></> : !list ? t("loading") : search ? t("none") : <>{t("empty")}<small>{t("private")}</small></>}</li>}
          </ul>
          <Link className="qn-more" href={base}>{t("openAll")}<ExternalLink aria-hidden /></Link>
        </div>
      ) : id && (note || fresh) ? <>
        <input className="qn-title" dir="auto" data-no-translate value={note?.title ?? ""} maxLength={200} readOnly={readOnly} placeholder={t("name")} aria-label={t("name")} onChange={(e) => store.change(id, { title: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); ref.current?.querySelector<HTMLElement>(".qn-doc")?.focus(); } }} onBlur={() => void store.save(id)} />
        {stored && !stored.mine && <p className="qn-from"><Users aria-hidden /><span data-no-translate>{t("from", { name: stored.owner.name })}</span></p>}
        <NoteEditor key={id} store={store} id={id} compact={!big} readOnly={readOnly} mayFiles={over?.may.files ?? false} placeholder={t("write")} label={t("note")} say={(x) => say(x === "Saved" ? t("saved") : x)} />
      </> : <div className="qn-empty qn-page" data-no-translate>{error || entry?.missing === "failed" ? <>{t("loadFailed")}<button type="button" className="qn-btn" onClick={() => { void mutate(); if (id) void store.load(id); }}>{t("retry")}</button></> : t("loading")}</div>}

      <footer className="qn-foot" data-no-translate>
        <StateLine entry={entry} store={store} quiet={t("private")} />
        {id && note && !listOpen && <div className="qn-tools">
          <Btn icon={stored?.pinned ? PinOff : Pin} label={t(stored?.pinned ? "unpin" : "pin")} pressed={!!stored?.pinned} on={() => act(store.patch(id, { pinned: !stored?.pinned }))} />
          <Btn icon={Copy} label={t("copy")} on={() => void copyNote(note as { title: string; doc: typeof note.doc }).then((ok) => say(t(ok ? "copied" : "noCopy")))} />
          {!small && <Btn icon={CopyPlus} label={t("duplicate")} on={() => act(store.duplicate(id).then((x) => { go(x); say(t("duplicated")); }))} />}
          <Link href={`${base}/${id}`} className="qn-tool" aria-label={t("openNote")} title={t("openNote")} onClick={close}><ExternalLink aria-hidden /></Link>
          {(!stored || stored.mine) && <Btn icon={Trash2} label={t("delete")} bad on={() => void remove()} />}
        </div>}
      </footer>
      {line}
    </motion.div>
  );
}
