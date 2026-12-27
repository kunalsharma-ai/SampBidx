"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { NOTE_MAX, type QuickNote } from "@sampbidx/core";
import { api, ApiError, del } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { newId } from "../calculator/state";

/** What was typed and is not on the server yet. `base` is the stored version it started from, 0 for a new note. */
interface Draft { text: string; pinned: boolean; base: number; at: string }
type Drafts = Record<string, Draft>;
interface Kept { open: boolean; id: string | null; drafts: Drafts }
export type SaveState = "saved" | "saving" | "waiting" | "failed";

const KEY = "sbx-notes-";
/** While somebody types, a note is saved this often. */
const EVERY = 700, AGAIN = 5000;
/** A browser lets a request outlive its page only when it is small. */
const SMALL = 15_000;

function start(userId: string): Kept {
  const first: Kept = { open: false, id: null, drafts: {} };
  if (typeof window === "undefined") return first;
  try {
    for (const k of Object.keys(sessionStorage)) if (k.startsWith(KEY) && k !== KEY + userId) sessionStorage.removeItem(k);
    return { ...first, ...JSON.parse(sessionStorage.getItem(KEY + userId) ?? "{}") };
  } catch { return first; }
}

/**
 * The notes of one person. Typing changes a draft at once; the draft goes to the server by itself and disappears when it is stored there.
 * Until then it is also kept in this browser tab, so that neither a reload nor a lost connection loses a word.
 */
export function useNotes(userId: string) {
  const [first] = useState(() => start(userId));
  const [open, setOpen] = useState(first.open);
  const [id, setId] = useState(first.id);
  const [drafts, setDrafts] = useState(first.drafts);
  const [state, setState] = useState<SaveState>("saved");
  /** A sentence of the server about why it does not take a note */
  const [problem, setProblem] = useState<string | null>(null);
  const [copied, setCopied] = useState(0);
  const now = useRef(drafts), timer = useRef<Record<string, ReturnType<typeof setTimeout>>>({}), busy = useRef<Record<string, Promise<void> | undefined>>({}), alive = useRef(true);
  const failing = useRef(false); failing.current = state === "failed" && Object.keys(drafts).length > 0;
  const openId = useRef(id); openId.current = id;

  // Loaded when the notepad is opened for the first time, and kept up to date from then on
  const [asked, setAsked] = useState(first.open);
  if (open && !asked) setAsked(true);
  const { data, error, mutate } = useApi<{ notes: QuickNote[] }>(asked ? "/notes" : null, { revalidateOnFocus: true });
  // Opened again: another device may have written something since
  useEffect(() => { if (open && stored.current) void mutate(); }, [open, mutate]);
  const stored = useRef<QuickNote[] | undefined>(undefined); stored.current = data?.notes;

  useEffect(() => { try { sessionStorage.setItem(KEY + userId, JSON.stringify({ open, id, drafts })); } catch { /* private window or full: it simply is not remembered */ } }, [userId, open, id, drafts]);

  const put = useCallback((f: (d: Drafts) => Drafts) => { now.current = f(now.current); if (alive.current) setDrafts(now.current); }, []);
  // Before the list is there, one note must not pass for all of them: then the list is simply asked for again
  const store = useCallback((n: QuickNote) => (stored.current ? mutate((x) => x && { notes: [n, ...x.notes.filter((o) => o.id !== n.id)] }, { revalidate: false }) : mutate()), [mutate]);

  const save = useCallback((key: string): Promise<void> => {
    clearTimeout(timer.current[key]); delete timer.current[key];
    const going = busy.current[key]; if (going !== undefined) return going;
    const d = now.current[key];
    if (!d) return Promise.resolve();
    const later = (ms: number) => { timer.current[key] ??= setTimeout(() => void save(key), ms); };
    const run = async () => {
      setState("saving");
      try {
        const n = await api<QuickNote>(`/notes/${key}`, { method: "PUT", body: { text: d.text, pinned: d.pinned, base: d.base }, timeout: 20_000, keepalive: d.text.length < SMALL });
        void store(n); setProblem(null);
        const cur = now.current[key];
        if (cur && cur.text === d.text && cur.pinned === d.pinned) put(({ [key]: _, ...rest }) => rest);
        else if (cur) { put((x) => ({ ...x, [key]: { ...cur, base: n.version } })); later(EVERY); }
        setState(Object.keys(now.current).length ? "waiting" : "saved");
      } catch (e) {
        const err = e as ApiError, theirs = err.status === 409 ? err.body?.note as QuickNote | undefined : undefined;
        if (theirs) {
          // Changed on another page or device in the meantime: that version stays, and this one becomes a note of its own
          const cur = now.current[key], copy = newId();
          void store(theirs);
          put(({ [key]: _, ...rest }) => cur && cur.text !== theirs.text ? { ...rest, [copy]: { ...cur, base: 0 } } : rest);
          if (now.current[copy]) { if (openId.current === key) setId(copy); setCopied((n) => n + 1); timer.current[copy] = setTimeout(() => void save(copy), 0); }
          setState(now.current[copy] ? "waiting" : "saved");
          return;
        }
        const pass = !err.status || err.status >= 500 || err.status === 429;
        setState("failed"); setProblem(pass ? null : err.message);
        if (pass) later(AGAIN);
      }
    };
    return (busy.current[key] = run().finally(() => { delete busy.current[key]; }));
  }, [put, store]);
  const flush = useCallback(() => { for (const k of Object.keys(now.current)) void save(k); }, [save]);

  useEffect(() => {
    alive.current = true;
    const waiting = timer.current;
    flush(); // left over from before a reload
    const hidden = () => { if (document.visibilityState === "hidden") flush(); };
    const leave = (e: BeforeUnloadEvent) => { flush(); if (failing.current) e.preventDefault(); };
    window.addEventListener("online", flush); window.addEventListener("pagehide", flush); window.addEventListener("beforeunload", leave); document.addEventListener("visibilitychange", hidden);
    return () => {
      alive.current = false; flush(); for (const t of Object.values(waiting)) clearTimeout(t);
      window.removeEventListener("online", flush); window.removeEventListener("pagehide", flush); window.removeEventListener("beforeunload", leave); document.removeEventListener("visibilitychange", hidden);
    };
  }, [flush]);

  /** The notes as the person sees them: what is stored, with what was just typed on top. */
  const notes = useMemo<QuickNote[]>(() => {
    const seen = new Map((data?.notes ?? []).map((n) => [n.id, n]));
    for (const [k, d] of Object.entries(drafts)) seen.set(k, { id: k, text: d.text, pinned: d.pinned, version: d.base, updatedAt: d.at });
    return [...seen.values()];
  }, [data, drafts]);

  const change = useCallback((key: string, x: Partial<Pick<Draft, "text" | "pinned">>) => {
    const old = now.current[key] ?? stored.current?.find((n) => n.id === key);
    // A new note exists once something is written in it
    if (!old && !x.text) return;
    put((d) => ({ ...d, [key]: { text: (x.text ?? old?.text ?? "").slice(0, NOTE_MAX), pinned: x.pinned ?? old?.pinned ?? false, base: d[key]?.base ?? stored.current?.find((n) => n.id === key)?.version ?? 0, at: new Date().toISOString() } }));
    setState((s) => (s === "failed" ? s : "waiting"));
    timer.current[key] ??= setTimeout(() => void save(key), EVERY);
  }, [put, save]);

  /** Deletes a note. The answer brings it back. */
  const remove = useCallback(async (n: QuickNote) => {
    clearTimeout(timer.current[n.id]); delete timer.current[n.id];
    put(({ [n.id]: _, ...rest }) => rest);
    await busy.current[n.id];
    // A request that was on its way may have asked for another round
    clearTimeout(timer.current[n.id]); delete timer.current[n.id];
    const before = stored.current?.find((o) => o.id === n.id);
    void mutate((x) => x && { notes: x.notes.filter((o) => o.id !== n.id) }, { revalidate: false });
    try { await del(`/notes/${n.id}`); } catch (e) { if (before) void store(before); throw e; }
    if (!Object.keys(now.current).length) { setState("saved"); setProblem(null); }
    return () => { change(n.id, { text: n.text, pinned: n.pinned }); setId(n.id); };
  }, [put, mutate, store, change]);

  return { open, setOpen, id, setId, notes, loaded: !!data, error: !data && !!error, retry: () => void mutate(), change, remove, save, flush, state: Object.keys(drafts).length ? (state === "saved" ? "waiting" : state) : "saved" as SaveState, problem, copied };
}
export type Notes = ReturnType<typeof useNotes>;
