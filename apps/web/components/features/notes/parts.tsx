"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { BriefcaseBusiness, CalendarDays, ChartNoAxesColumn, Check, CloudOff, CloudUpload, FileText, Folder, Heart, Lightbulb, LoaderCircle, Lock, Star, Store, TriangleAlert, Users, Wallet, type LucideIcon } from "lucide-react";
import { NOTE_FOLDER_ICONS, noteText, noteTitle } from "@sampbidx/core";
import { useMe } from "@/lib/hooks";
import { homeFor } from "@/lib/routing";
import { copyText } from "../calculator/insert";
import { saveState, type Entry, type Note, type NoteStore } from "./store";
import type { NoteEditorProps } from "./editor/Editor";
import { useNotesText } from "./text";

export const FOLDER_ICON: Record<(typeof NOTE_FOLDER_ICONS)[number], LucideIcon> = { folder: Folder, briefcase: BriefcaseBusiness, star: Star, heart: Heart, users: Users, store: Store, file: FileText, chart: ChartNoAxesColumn, calendar: CalendarDays, lightbulb: Lightbulb, money: Wallet, lock: Lock };
export const folderIcon = (k: string) => FOLDER_ICON[k as keyof typeof FOLDER_ICON] ?? Folder;

const load = () => import("./editor/Editor");
/** The editor comes on its own, so that pages without a note stay as light as before. */
export const NoteEditor = dynamic<NoteEditorProps>(load, { ssr: false, loading: () => <div className="qn-page" aria-busy /> });
export const loadEditor = () => void load().catch(() => undefined);

/** The address of My Notes: the application and the Console each have their own. */
export function useNotesBase() { const { data: me } = useMe(); return `${homeFor(me?.level ?? "member")}/notes`; }

/** One line that always tells whether the words are safe. */
export function StateLine({ entry, store, quiet }: { entry: Entry | undefined; store: NoteStore; /** Shown while nothing is written yet */ quiet: string }) {
  const t = useNotesText(), s = saveState(entry); if (!entry?.draft && !entry?.note) return <span className="qn-state">{quiet}</span>;
  const [I, text] = { saved: [Check, t("saved")], saving: [LoaderCircle, t("saving")], syncing: [CloudUpload, t("syncing")], offline: [CloudOff, t("offline")], failed: [CloudOff, t("failed")], refused: [TriangleAlert, t("refused", { why: entry.problem ?? "" })] }[s] as [LucideIcon, string]; const bad = s === "failed" || s === "refused" || s === "offline";
  return <span className="qn-state" data-state={s} title={text}><I aria-hidden /><span>{text}</span>{(s === "failed" || s === "refused") && <button type="button" className="qn-again" onClick={() => void store.save(entry.id)}>{t("retry")}</button>}<span className="sr-only" role="status">{bad ? text : ""}</span></span>;
}

export const copyNote = (n: Pick<Note, "title" | "doc">) => copyText([n.title, noteText(n.doc)].filter(Boolean).join("\n\n"));
export const nameOf = (n: Pick<Note, "title" | "doc"> | undefined) => (n ? noteTitle(noteText(n.doc), n.title) : "");

/** A short sentence at the lower edge, with a way back where there is one. */
export function useSay() {
  const t = useNotesText(); const [say, setSay] = useState<{ text: string; undo?: () => unknown } | null>(null); const last = useRef(setSay); last.current = setSay;
  useEffect(() => { if (!say) return; const i = setTimeout(() => setSay(null), say.undo ? 9000 : 3500); return () => clearTimeout(i); }, [say]);
  return { say: (text: string, undo?: () => unknown) => setSay({ text, undo }), line: <div className="qn-say" role="status">{say && <p><span>{say.text}</span>{say.undo && <button type="button" onClick={() => { const u = say.undo!; setSay(null); u(); }}>{t("undo")}</button>}</p>}</div> };
}
export function useWhen() {
  const t = useNotesText();
  return (d: string) => { const at = new Date(d), today = at.toDateString() === new Date().toDateString(); return new Intl.DateTimeFormat(t.lang, today ? { hour: "numeric", minute: "2-digit" } : { day: "numeric", month: "short", ...(at.getFullYear() !== new Date().getFullYear() ? { year: "numeric" } : {}) }).format(at); };
}
/** The value once somebody stops changing it */
export function useRest<T>(v: T, ms = 250) { const [x, setX] = useState(v); useEffect(() => { const i = setTimeout(() => setX(v), ms); return () => clearTimeout(i); }, [v, ms]); return x; }
