"use client";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { motion } from "motion/react";
import { Check, CloudOff, Copy, GripHorizontal, List, LoaderCircle, NotebookPen, Pin, PinOff, Plus, Search, SquarePen, Trash2, X } from "lucide-react";
import { NOTE_MAX, findNotes, noteSnippet, noteTitle, type QuickNote } from "@sampbidx/core";
import { cx } from "@/lib/format";
import { copyText } from "../calculator/insert";
import { newId, useSpots } from "../calculator/state";
import { freePlace, useFloat, useSmall } from "../calculator/useFloat";
import type { Notes } from "./state";
import { useNotesText } from "./text";

const spring = { type: "spring", stiffness: 420, damping: 34 } as const;

export function NotesPanel({ notes: n, userId, button, close }: { notes: Notes; userId: string; button: RefObject<HTMLButtonElement | null>; close: () => void }) {
  const t = useNotesText(), small = useSmall();
  const ref = useRef<HTMLDivElement>(null), area = useRef<HTMLTextAreaElement>(null);
  const [spots, setSpot] = useSpots(userId);
  const [listOpen, setListOpen] = useState(false);
  const [q, setQ] = useState("");
  const [say, setSay] = useState<{ text: string; undo?: () => void } | null>(null);
  const { id, setId, loaded, notes, copied } = n;
  const f = useFloat(ref, spots.notes, (s) => setSpot("notes", s), (el) => {
    const b = button.current?.getBoundingClientRect(), w = document.documentElement.clientWidth;
    return freePlace(el, t.dir === "rtl" ? Math.max(16, (b?.left ?? 0) - 60) : Math.min((b?.right ?? w) + 60, w - 16) - el.offsetWidth, 80);
  }, !small);

  const note = notes.find((x) => x.id === id);
  // It opens on the note used last, or on an empty page when there is none
  const newest = useMemo(() => [...notes].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0], [notes]);
  useEffect(() => { if (!id && loaded) setId(newest?.id ?? newId()); }, [id, loaded, newest, setId]);
  // Deleted on another device: the page stays empty and is a new note
  const seen = useRef<string | null>(null);
  useEffect(() => { if (note) seen.current = id; else if (loaded && id && seen.current === id) { seen.current = null; setId(newId()); } }, [note, loaded, id, setId]);

  // The cursor stands behind the last word, ready to go on
  const ready = !!id && (loaded || !!note);
  useEffect(() => {
    if (!ready || listOpen) return;
    const el = area.current; if (!el) return;
    el.focus({ preventScroll: true }); el.setSelectionRange(el.value.length, el.value.length); el.scrollTop = el.scrollHeight;
  }, [ready, id, listOpen]);

  useEffect(() => { if (!say) return; const i = setTimeout(() => setSay(null), say.undo ? 9000 : 3500); return () => clearTimeout(i); }, [say]);
  const told = useRef(copied);
  useEffect(() => { if (told.current !== copied) { told.current = copied; setSay({ text: t("both") }); } }, [copied, t]);

  // On a phone the notepad stays above the keyboard of the screen
  useEffect(() => {
    const v = window.visualViewport, el = ref.current;
    if (!small || !v || !el) return;
    const fit = () => el.style.setProperty("--seen", `${Math.round(v.height)}px`);
    fit(); v.addEventListener("resize", fit);
    return () => { v.removeEventListener("resize", fit); el.style.removeProperty("--seen"); };
  }, [small]);

  // Escape belongs to the notepad only while the person is in it. The dialogs listen on the window, so this has to be a listener of the browser itself.
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const k = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.isComposing) return;
      e.stopPropagation(); e.preventDefault();
      if (listOpen) setListOpen(false); else { close(); button.current?.focus(); }
    };
    el.addEventListener("keydown", k);
    return () => el.removeEventListener("keydown", k);
  }, [listOpen, close, button]);

  const go = (to: string) => { if (id) void n.save(id); setId(to); setListOpen(false); setQ(""); area.current?.focus({ preventScroll: true }); };
  const fresh = () => { if (!note && !listOpen) return area.current?.focus(); go(newId()); };
  const remove = async (x: QuickNote) => {
    seen.current = null; setId(findNotes(notes.filter((o) => o.id !== x.id)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))[0]?.id ?? newId());
    try { const back = await n.remove(x); setSay({ text: t("deleted"), undo: () => { setSay(null); back(); } }); } catch { setId(x.id); setSay({ text: t("notDeleted") }); }
  };
  const copy = async (x: QuickNote) => setSay({ text: t((await copyText(x.text)) ? "copied" : "noCopy") });
  const when = useCallback((d: string) => {
    const at = new Date(d), today = at.toDateString() === new Date().toDateString();
    return new Intl.DateTimeFormat(t.lang, today ? { hour: "numeric", minute: "2-digit" } : { day: "numeric", month: "short", ...(at.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) }).format(at);
  }, [t.lang]);
  const found = useMemo(() => (listOpen ? findNotes(notes, q) : []), [listOpen, notes, q]);
  const bad = n.state === "failed", full = (note?.text.length ?? 0) >= NOTE_MAX;
  const status = bad ? (n.problem ? t("refused", { why: n.problem }) : t("failed")) : full ? t("full") : n.state === "saved" ? t("saved") : t("saving");

  return (
    <motion.div ref={ref} data-quicknotes="panel" data-no-translate dir={t.dir} role="dialog" aria-label={t("title")} className={cx("qc-float qn-panel", small && "is-sheet", f.dragging && "is-dragging")}
      style={small ? undefined : { left: f.spot?.x ?? 0, top: f.spot?.y ?? 0, transformOrigin: t.dir === "rtl" ? "20% 0%" : "80% 0%" }}
      initial={{ opacity: 0, scale: small ? 1 : 0.9, y: -12 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: small ? 1 : 0.9, y: -12, transition: { duration: 0.12 } }} transition={spring}>
      <header className="qn-bar" {...f.handle}>
        <span className="qn-art" aria-hidden><NotebookPen /></span>
        <b className="qn-name">{t("title")}</b>
        <div className="qn-tools" data-no-drag>
          <button type="button" className="qn-tool" aria-label={t("new")} title={t("new")} onClick={fresh}><Plus /></button>
          <button type="button" className="qn-tool" aria-label={t(listOpen ? "back" : "all")} title={t(listOpen ? "back" : "all")} aria-pressed={listOpen} onClick={() => setListOpen((o) => !o)}>{listOpen ? <SquarePen /> : <List />}</button>
          {!small && <button type="button" className="qn-tool" aria-label={t("move")} title={t("move")} onKeyDown={f.keys}><GripHorizontal /></button>}
          <button type="button" className="qn-tool" aria-label={t("close")} title={t("close")} onClick={() => { close(); button.current?.focus(); }}><X /></button>
        </div>
      </header>

      {listOpen ? (
        <div className="qn-list">
          <label className="qn-search"><Search aria-hidden /><input data-qn-start autoFocus type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("search")} aria-label={t("search")} /></label>
          <ul className="scroll-thin">
            {found.map((x) => {
              const title = noteTitle(x.text), more = noteSnippet(x.text, q);
              return <li key={x.id}><button type="button" className="qn-item" aria-current={x.id === id || undefined} onClick={() => go(x.id)}>
                <span className="qn-item-top"><b dir="auto">{title || t("blank")}</b>{x.pinned && <Pin aria-label={t("pin")} />}<time dateTime={x.updatedAt}>{when(x.updatedAt)}</time></span>
                {more && <span className="qn-item-more" dir="auto">{more}</span>}
              </button></li>;
            })}
            {!found.length && <li className="qn-empty">{q.trim() ? t("none") : <>{t("empty")}<small>{t("private")}</small></>}</li>}
          </ul>
        </div>
      ) : ready ? (
        <textarea ref={area} data-qn-start dir="auto" className="qn-page scroll-thin" value={note?.text ?? ""} maxLength={NOTE_MAX} placeholder={t("write")} aria-label={t("note")} onChange={(e) => id && n.change(id, { text: e.target.value })} onBlur={() => id && void n.save(id)} />
      ) : (
        <div className="qn-empty qn-page">{n.error ? <>{t("loadFailed")}<button type="button" className="qn-btn" onClick={n.retry}>{t("retry")}</button></> : t("loading")}</div>
      )}

      <footer className="qn-foot">
        {note || bad ? <span className="qn-state" data-bad={bad || full || undefined} title={status}>{bad ? <CloudOff aria-hidden /> : n.state === "saved" ? <Check aria-hidden /> : <LoaderCircle aria-hidden />}<span>{status}</span></span> : <span className="qn-state">{t("private")}</span>}
        <span className="sr-only" role="status">{bad || full ? status : ""}</span>
        {note && !listOpen && <div className="qn-tools">
          <button type="button" className="qn-tool" aria-label={t(note.pinned ? "unpin" : "pin")} title={t(note.pinned ? "unpin" : "pin")} aria-pressed={note.pinned} onClick={() => n.change(note.id, { pinned: !note.pinned })}>{note.pinned ? <PinOff /> : <Pin />}</button>
          <button type="button" className="qn-tool" aria-label={t("copy")} title={t("copy")} onClick={() => copy(note)}><Copy /></button>
          <button type="button" className="qn-tool is-bad" aria-label={t("delete")} title={t("delete")} onClick={() => remove(note)}><Trash2 /></button>
        </div>}
      </footer>
      <div className="qn-say" role="status">{say && <p><span>{say.text}</span>{say.undo && <button type="button" onClick={say.undo}>{t("undo")}</button>}</p>}</div>
    </motion.div>
  );
}
