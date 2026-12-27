"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence } from "motion/react";
import { NotebookPen } from "lucide-react";
import { useMe } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { sheetOpened, useOtherSheet } from "../calculator/useFloat";
import { NotesPanel } from "./Panel";
import { useNotes } from "./state";
import { useNotesText } from "./text";
import "./notes.css";

const OPEN = "sbx:quicknotes";
/** Opens Quick Notes from anywhere in the application. */
export const openQuickNotes = () => window.dispatchEvent(new Event(OPEN));

/** The notes button of the header and, over every page, the notepad itself. Mounted once, in HeaderTools. */
export function QuickNotes() {
  const { data: me } = useMe();
  return me ? <Mounted key={me.id} userId={me.id} /> : null;
}

function Mounted({ userId }: { userId: string }) {
  const t = useNotesText(), notes = useNotes(userId);
  const button = useRef<HTMLButtonElement>(null);
  const [host, setHost] = useState<Element | null>(null);
  const { open, setOpen, flush } = notes;
  // Drawn into the open workspace, outside the header, so that it has the colours of the workspace
  useEffect(() => { setHost(button.current?.closest(".ws") ?? null); }, []);
  const close = useCallback(() => { flush(); setOpen(false); }, [flush, setOpen]);
  useOtherSheet("notes", () => { if (open) close(); });
  useEffect(() => { if (open) sheetOpened("notes"); }, [open]);

  useEffect(() => {
    const mac = /mac/i.test(navigator.platform);
    const k = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.code !== "KeyN" || e.repeat) return;
      const panel = document.querySelector<HTMLElement>("[data-quicknotes=panel]"), at = document.activeElement as HTMLElement | null, inside = !!panel?.contains(at);
      // On a Mac these keys write ñ and ã; in a field of the page they stay free for that
      if (mac && !inside && at && (at.isContentEditable || /^(INPUT|TEXTAREA)$/.test(at.tagName))) return;
      e.preventDefault();
      if (!open) setOpen(true);
      // Open, but the person is working on the page: the shortcut leads into the note first
      else if (panel && !inside) panel.querySelector<HTMLElement>("[data-qn-start]")?.focus();
      else { close(); button.current?.focus(); }
    };
    const o = () => setOpen(true);
    window.addEventListener("keydown", k); window.addEventListener(OPEN, o);
    return () => { window.removeEventListener("keydown", k); window.removeEventListener(OPEN, o); };
  }, [open, setOpen, close]);

  return (
    <>
      <button ref={button} type="button" data-quicknotes="button" onClick={() => (open ? close() : setOpen(true))} aria-label={`${t("title")} (Alt+N)`} title={`${t("title")} · Alt+N`} aria-expanded={open} aria-keyshortcuts="Alt+N" className={cx("qn-launch", open && "is-open")} data-no-translate>
        <NotebookPen className="size-[18px]" />
      </button>
      {host && createPortal(<AnimatePresence>{open && <NotesPanel key="panel" notes={notes} userId={userId} button={button} close={close} />}</AnimatePresence>, host)}
    </>
  );
}
