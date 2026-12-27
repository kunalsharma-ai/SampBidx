"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence } from "motion/react";
import { NotebookPen } from "lucide-react";
import { useApi, useMe } from "@/lib/hooks";
import { useRealtime } from "@/lib/realtime";
import { cx } from "@/lib/format";
import { sheetOpened, useOtherSheet } from "../calculator/useFloat";
import { NotesPanel } from "./Panel";
import { loadEditor, nameOf } from "./parts";
import { noteStore, useNote, type Start } from "./store";
import { useNotesText } from "./text";
import "./notes.css";

const OPEN = "sbx:quicknotes";
interface Ask { id?: string; start?: Start }
/** Opens Quick Notes from anywhere in the application: where it was left, on one note, or on a new note that begins with something. */
export const openQuickNotes = (ask: Ask = {}) => window.dispatchEvent(new CustomEvent<Ask>(OPEN, { detail: ask }));

/** The notes button of the header, the one above the chat and, over every page, the notepad itself. Mounted once, in HeaderTools, so that it stays open while the pages change. */
export function QuickNotes() {
  const { data: me } = useMe();
  return me ? <Mounted key={me.id} userId={me.id} /> : null;
}

interface Kept { view: "closed" | "open" | "min"; id: string | null; big: boolean }
const KEY = "sbx-qn-";
function kept(userId: string): Kept {
  const first: Kept = { view: "closed", id: null, big: false }; if (typeof window === "undefined") return first;
  try { for (const k of Object.keys(sessionStorage)) if (k.startsWith(KEY) && k !== KEY + userId) sessionStorage.removeItem(k); return { ...first, ...JSON.parse(sessionStorage.getItem(KEY + userId) ?? "{}") }; } catch { return first; }
}

function Mounted({ userId }: { userId: string }) {
  const t = useNotesText(), store = useMemo(() => noteStore(userId), [userId]); const [s, setS] = useState(() => kept(userId)); const open = s.view === "open", min = s.view === "min";
  const button = useRef<HTMLButtonElement>(null), fab = useRef<HTMLButtonElement>(null), back = useRef<HTMLButtonElement>(null); const [host, setHost] = useState<Element | null>(null);
  const change = useCallback((x: Partial<Kept>) => setS((o) => ({ ...o, ...x })), []); const setId = useCallback((id: string) => change({ id }), [change]);
  // Drawn into the open workspace, outside the header, so that it has the colours of the workspace
  useEffect(() => { setHost(button.current?.closest(".ws") ?? null); }, []);
  useEffect(() => { try { sessionStorage.setItem(KEY + userId, JSON.stringify(s)); } catch { /* it simply is not remembered */ } }, [userId, s]);
  useEffect(() => store.start(), [store]); useRealtime("note", (x) => store.heard((x ?? {}) as { id?: string; version?: number }));
  useEffect(() => { const i = setTimeout(loadEditor, 4000); return () => clearTimeout(i); }, []);
  const leave = useCallback((view: "closed" | "min") => { store.flush(); change({ view }); }, [store, change]); const close = useCallback(() => leave("closed"), [leave]);
  useOtherSheet("notes", () => { if (open) leave("min"); }); useEffect(() => { if (open) sheetOpened("notes"); }, [open]);
  const show = useCallback((from: HTMLButtonElement | null = button.current) => { back.current = from; change({ view: "open" }); }, [change]);

  useEffect(() => {
    const mac = /mac/i.test(navigator.platform);
    const k = (e: KeyboardEvent) => {
      if (!e.altKey || e.metaKey || e.shiftKey || e.code !== "KeyN" || e.repeat) return;
      if (e.ctrlKey) {
        // AltGr and N writes a letter on some keyboards
        if (e.getModifierState("AltGraph")) return; e.preventDefault(); change({ id: store.begin() }); show(); return;
      }
      const panel = document.querySelector<HTMLElement>("[data-quicknotes=panel]"), at = document.activeElement as HTMLElement | null, inside = !!panel?.contains(at);
      // On a Mac these keys write ñ and ã; in a field of the page they stay free for that
      if (mac && !inside && at && (at.isContentEditable || /^(INPUT|TEXTAREA)$/.test(at.tagName))) return;
      e.preventDefault(); if (!open) show();
      // Open, but the person is working on the page: the shortcut leads into the note first
      else if (panel && !inside) panel.querySelector<HTMLElement>("[data-qn-start]")?.focus();
      else { close(); back.current?.focus(); }
    };
    const o = (e: Event) => { const a = (e as CustomEvent<Ask>).detail ?? {}; if (a.id) change({ id: a.id }); else if (a.start) change({ id: store.begin(a.start) }); show(); };
    window.addEventListener("keydown", k); window.addEventListener(OPEN, o);
    return () => { window.removeEventListener("keydown", k); window.removeEventListener(OPEN, o); };
  }, [open, close, show, change, store]);

  const entry = useNote(store, min ? s.id : null), name = min ? nameOf(entry?.draft ?? entry?.note) : ""; const { data: soon } = useApi<{ next: { nextAt: string }[] }>("/notes/reminders", { refreshInterval: 5 * 60_000 }); const due = (soon?.next ?? []).filter((r) => +new Date(r.nextAt) < Date.now() + 3600_000).length;
  const dot = min || !!entry?.draft || due > 0; const hint = min && name ? `${t("title")}: ${name}` : due ? `${t("title")}: ${t("soon", { n: String(due) })}` : t("title");
  return (
    <>
      <button ref={button} type="button" data-quicknotes="button" onPointerEnter={loadEditor} onClick={() => (open ? close() : show())} aria-label={`${hint} (Alt+N)`} title={`${hint} · Alt+N`} aria-expanded={open} aria-keyshortcuts="Alt+N" className={cx("qn-launch", open && "is-open")} data-no-translate>
        <NotebookPen className="size-[18px]" aria-hidden /><span className="qn-launch-name">{t("title")}</span>{dot && !open && <span className="qn-dot" aria-hidden />}
      </button>
      {host && createPortal(<>
        <button ref={fab} type="button" data-quicknotes="fab" data-hidden={open || undefined} onPointerEnter={loadEditor} onClick={() => show(fab.current)} aria-label={hint} title={`${hint} · Alt+N`} tabIndex={open ? -1 : undefined} aria-hidden={open || undefined} className="qn-fab" data-no-translate>
          <span className="qn-fab-face"><NotebookPen aria-hidden /><span className="qn-fab-name" dir="auto">{name || t("title")}</span></span>{dot && <span className="qn-dot" aria-hidden />}
        </button>
        <AnimatePresence>{open && <NotesPanel key="panel" store={store} userId={userId} id={s.id} setId={setId} big={s.big} setBig={(big) => change({ big })} back={back} minimise={() => { leave("min"); fab.current?.focus(); }} close={close} />}</AnimatePresence></>, host)}
    </>
  );
}
