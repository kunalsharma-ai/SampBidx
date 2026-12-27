"use client";
import { useCallback, useEffect, useSyncExternalStore } from "react";
import { mutate as swr } from "swr";
import { NOTE_FILES_MAX, noteDoc, noteText, type NoteColour, type NoteLinkKind, type NoteNode } from "@sampbidx/core";
import { api, ApiError, del, patch as send, post, put } from "@/lib/api";
import { MAX_UPLOAD, toBase64 } from "@/lib/upload";
import { newId } from "../calculator/state";

export interface NoteLink { id: string; kind: NoteLinkKind; refId: string; label: string }
export interface NoteReminder { id: string; kind: "reminder" | "follow_up" | "review"; repeat: "none" | "daily" | "weekly" | "monthly"; at: string; nextAt: string | null; lastAt: string | null }
export interface NoteFile { id: string; name: string; mime: string; size: number; createdAt: string }
/** What a list needs of a note. */
export interface NoteRow {
  id: string; mine: boolean; access: "OWN" | "VIEW" | "EDIT"; title: string; snippet: string; owner: { id: string; name: string } | null; pinned: boolean; starred: boolean; favourite: boolean; draft: boolean; folderId: string | null; category: string | null; tags: string[]; color: NoteColour | null; priority: number;
  reviewAt: string | null; reviewKind: "REVIEW" | "EXPIRY"; version: number; archivedAt: string | null; deletedAt: string | null; createdAt: string; updatedAt: string; tasksDone: number; tasksAll: number; remindAt: string | null; files: number; shares: number; links: NoteLink[];
}
export interface Note extends Omit<NoteRow, "snippet" | "owner" | "tasksDone" | "tasksAll" | "remindAt" | "files" | "shares"> {
  doc: NoteNode; owner: { id: string; name: string }; updatedBy: { id: string; name: string } | null; files: NoteFile[]; reminders: NoteReminder[]; shares: { id: string; name: string; title: string | null; access: "VIEW" | "EDIT"; since: string }[];
}
export interface Overview {
  counts: Record<string, number>; reminders: number; folders: { id: string; name: string; icon: string; color: NoteColour; notes: number }[]; tags: { tag: string; n: number }[]; categories: Record<string, number>; may: { share: boolean; files: boolean; link: NoteLinkKind[] };
}
export type NoteChange = Partial<Pick<Note, "title" | "pinned" | "starred" | "favourite" | "draft" | "folderId" | "category" | "tags" | "color" | "priority" | "reviewAt" | "reviewKind">> & { archived?: boolean; deleted?: boolean };
/** What a new note begins with */
export interface Start { folderId?: string | null; category?: string | null; color?: string | null; draft?: boolean; links?: { kind: NoteLinkKind; refId: string }[] }

/** What was written and is not on the server yet. `base` is the stored version it started from, 0 for a new note. */
interface Draft { title: string; doc: NoteNode; base: number; at: number; start?: Start }
export interface Entry { id: string; note?: Note; draft?: Draft; saving?: boolean; /** The last try did not reach the server */ failed?: boolean; /** A sentence of the server about why it does not take the note */ problem?: string; /** The note could not be opened */ missing?: "gone" | "failed" }
export type SaveState = "saved" | "saving" | "offline" | "syncing" | "failed" | "refused";
export const saveState = (e: Entry | undefined): SaveState => (!e?.draft ? "saved" : e.problem ? "refused" : typeof navigator !== "undefined" && !navigator.onLine ? "offline" : e.failed ? (e.saving ? "syncing" : "failed") : "saving");

export const EMPTY_DOC: NoteNode = { type: "doc", content: [{ type: "paragraph" }] };
const KEY = "sbx-note-", TAB = "sbx-note-tab", OLD = "sbx-notes-";
/** Saved after a short rest, and at the latest this long after the first change. A large note waits longer, because all of it is sent. */
const REST = 700, LATEST = 4000, LARGE = 60_000;
/** Drafts of a tab that is gone are taken over after this time */
const LEFT_ALONE = 2 * 60_000;
/** A browser lets a request outlive its page only when it is small. */
const SMALL = 15_000;
const written = (d: { title: string; doc: NoteNode }) => !!d.title.trim() || !!noteText(d.doc).trim() || /"type":"(image|table|taskList|horizontalRule)"/.test(JSON.stringify(d.doc));

/** Reads all lists of notes again that are on the screen. */
let listTimer: ReturnType<typeof setTimeout> | undefined, listAll = false;
export function refreshLists(all = true, ms = 250) {
  listAll ||= all; clearTimeout(listTimer);
  listTimer = setTimeout(() => { const everything = listAll; listAll = false; void swr((k) => typeof k === "string" && (everything ? /^\/notes(\?|\/(overview|reminders))/ : /^\/notes\?/).test(k)); }, ms);
}

/**
 * Every open note of one person in this browser tab. The notepad and the My Notes pages read and write the same entries, so the same note
 * in two places never becomes two versions. Writing changes a draft at once; the draft goes to the server by itself and disappears when it
 * is stored there. Until then it is also kept in this browser, so that neither a reload nor a lost connection loses a word.
 */
class NoteStore {
  private entries = new Map<string, Entry>(); private heardBy = new Set<() => void>(); private copies = new Set<(from: string, to: string) => void>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>(); private busy = new Map<string, Promise<void>>(); private loading = new Map<string, Promise<void>>(); private tries = new Map<string, number>();
  /** Editors that have written something since their document was last read */
  private reads = new Map<string, () => NoteNode>(); private readTimer: ReturnType<typeof setTimeout> | undefined;
  private tab = "";

  constructor(readonly userId: string) {}

  subscribe = (f: () => void) => { this.heardBy.add(f); return () => { this.heardBy.delete(f); }; };
  /** Both versions of a note were kept: the own one goes on under a new id */
  onCopy = (f: (from: string, to: string) => void) => { this.copies.add(f); return () => { this.copies.delete(f); }; };
  get = (id: string | null) => (id ? this.entries.get(id) : undefined);
  waiting = () => [...this.entries.values()].filter((e) => e.draft);
  private set(id: string, x: Partial<Entry>) { this.entries.set(id, { ...(this.entries.get(id) ?? { id }), ...x }); this.heardBy.forEach((f) => f()); }

  // ---------------------------------------------------------------- this browser

  private keep(id: string) {
    const d = this.entries.get(id)?.draft, k = `${KEY}${this.userId}-${id}`;
    try { if (d) localStorage.setItem(k, JSON.stringify({ ...d, tab: this.tab, seen: Date.now() })); else localStorage.removeItem(k); } catch { /* private window or full: the server still gets it */ }
  }
  /** Notes that were not stored when a page went away: of this tab at once, of another one when it no longer answers. */
  private adopt() {
    try {
      for (const k of Object.keys(localStorage)) {
        if (!k.startsWith(`${KEY}${this.userId}-`)) continue; const id = k.slice(`${KEY}${this.userId}-`.length); if (this.entries.get(id)?.draft) continue;
        const { tab, seen, ...d } = JSON.parse(localStorage.getItem(k) ?? "{}") as Draft & { tab: string; seen: number };
        if (!d.doc) localStorage.removeItem(k); else if (tab === this.tab || seen < Date.now() - LEFT_ALONE) { this.set(id, { draft: d }); void this.save(id); }
      }
      // Drafts of the first notepad, which knew plain words only
      const old = sessionStorage.getItem(OLD + this.userId); sessionStorage.removeItem(OLD + this.userId);
      for (const [id, d] of Object.entries((JSON.parse(old ?? "{}") as { drafts?: Record<string, { text: string; base: number }> }).drafts ?? {})) { this.set(id, { draft: { title: "", doc: noteDoc(d.text), base: d.base, at: Date.now() } }); void this.save(id); }
    } catch { /* storage closed */ }
  }

  /** Runs while the application is open. */
  start() {
    try { this.tab = sessionStorage.getItem(TAB) ?? newId(); sessionStorage.setItem(TAB, this.tab); } catch { this.tab = newId(); }
    this.adopt();
    const again = () => { this.heardBy.forEach((f) => f()); this.flush(); }, offline = () => { for (const e of this.waiting()) this.set(e.id, {}); }, hidden = () => { if (document.visibilityState === "hidden") this.flush(); };
    const leave = (e: BeforeUnloadEvent) => { this.flush(); if (this.waiting().some((x) => x.failed || x.problem)) e.preventDefault(); };
    const beat = setInterval(() => { for (const e of this.waiting()) this.keep(e.id); this.adopt(); }, 60_000);
    window.addEventListener("online", again); window.addEventListener("offline", offline); window.addEventListener("pagehide", this.flush); window.addEventListener("beforeunload", leave); document.addEventListener("visibilitychange", hidden);
    return () => { this.flush(); clearInterval(beat); window.removeEventListener("online", again); window.removeEventListener("offline", offline); window.removeEventListener("pagehide", this.flush); window.removeEventListener("beforeunload", leave); document.removeEventListener("visibilitychange", hidden); };
  }

  // ---------------------------------------------------------------- reading

  load = (id: string): Promise<void> => {
    const going = this.loading.get(id); if (going) return going;
    const run = api<Note>(`/notes/${id}`).then((note) => this.set(id, { note, missing: undefined }), (e: ApiError) => { this.set(id, { missing: e.status === 404 ? "gone" : "failed", ...(e.status === 404 ? { note: undefined } : {}) }); }).finally(() => { this.loading.delete(id); });
    this.loading.set(id, run); return run;
  };
  /** Another page, device or person changed a note. */
  heard = (x: { id?: string; version?: number }) => {
    const e = x.id ? this.entries.get(x.id) : undefined;
    if (x.id && e?.note && !e.draft && !this.busy.has(x.id) && (x.version === undefined || x.version > e.note.version)) void this.load(x.id);
    refreshLists(x.version === undefined, 700);
  };
  /** Begins a note. It exists on the server once something is written in it. */
  begin = (start?: Start) => { const id = newId(); this.starts.set(id, start ?? {}); return id; };
  private starts = new Map<string, Start>();
  isNew = (id: string) => this.starts.has(id) && !this.entries.get(id)?.note;
  startOf = (id: string) => this.starts.get(id);

  // ---------------------------------------------------------------- writing

  change = (id: string, x: { title?: string; read?: () => NoteNode }) => {
    if (x.read) this.reads.set(id, x.read);
    const e = this.entries.get(id), was = e?.draft ?? e?.note;
    const doc = x.read && !was ? x.read() : was?.doc ?? EMPTY_DOC, title = (x.title ?? was?.title ?? "").slice(0, 200);
    // A new note exists once something is written in it
    if (!was && !written({ title, doc })) return;
    this.set(id, { draft: { title, doc, base: e?.draft?.base ?? e?.note?.version ?? 0, at: e?.draft?.at ?? Date.now(), start: e?.draft?.start ?? (e?.note ? undefined : this.starts.get(id)) }, problem: undefined, missing: undefined });
    this.readTimer ??= setTimeout(() => this.readAll(), 300);
    this.later(id);
  };
  private readAll() { clearTimeout(this.readTimer); this.readTimer = undefined; for (const id of [...this.reads.keys()]) this.read(id); for (const e of this.waiting()) this.keep(e.id); }
  private read(id: string) { const f = this.reads.get(id), d = this.entries.get(id)?.draft; if (!f) return; this.reads.delete(id); if (d) this.set(id, { draft: { ...d, doc: f() } }); }
  private later(id: string, ms?: number) {
    const d = this.entries.get(id)?.draft; if (!d) return; clearTimeout(this.timers.get(id));
    const k = JSON.stringify(d.doc).length > LARGE ? 3 : 1; const wait = ms ?? Math.max(0, Math.min(REST * k, d.at + LATEST * k - Date.now()));
    this.timers.set(id, setTimeout(() => void this.save(id), wait));
  }
  flush = () => { this.readAll(); for (const e of this.waiting()) void this.save(e.id); };

  /** Sends a note now. */
  save = (id: string): Promise<void> => {
    clearTimeout(this.timers.get(id)); this.timers.delete(id); this.read(id);
    const going = this.busy.get(id); if (going) return going;
    const d = this.entries.get(id)?.draft; if (!d) return Promise.resolve();
    this.keep(id); this.set(id, { saving: true });
    const run = this.put(id, d).finally(() => { this.busy.delete(id); this.set(id, { saving: false }); if (this.entries.get(id)?.draft && !this.timers.has(id) && !this.entries.get(id)?.problem) this.later(id); });
    this.busy.set(id, run); return run;
  };
  private async put(id: string, d: Draft) {
    const body = { title: d.title, doc: d.doc, base: d.base, ...(d.base ? {} : { start: d.start }) }; const e = () => this.entries.get(id)!;
    try {
      const r = await api<{ version: number; createdAt: string; updatedAt: string }>(`/notes/${id}`, { method: "PUT", body, timeout: 30_000, keepalive: JSON.stringify(body).length < SMALL });
      this.read(id); this.tries.delete(id); const cur = e().draft, first = !e().note;
      const rest = cur && (cur.doc !== d.doc || cur.title !== d.title) ? { ...cur, base: r.version, at: Date.now(), start: undefined } : undefined;
      this.set(id, { failed: false, problem: undefined, draft: rest, note: e().note ? { ...e().note!, ...r, title: d.title, doc: d.doc, deletedAt: null, updatedBy: null } : undefined });
      this.keep(id); if (first) { this.starts.delete(id); await this.load(id); } refreshLists(first, 900);
    } catch (x) {
      const err = x as ApiError; const theirs = err.status === 409 ? (err.body?.note as Note | undefined) : undefined;
      if (theirs || err.status === 404 || err.status === 403) {
        // Changed elsewhere, or closed for this person in the meantime: what is stored stays, and the own words become a note of their own
        this.read(id); const cur = e().draft, copy = newId(); const same = !cur || (theirs && theirs.title === cur.title && noteText(theirs.doc) === noteText(cur.doc) && JSON.stringify(theirs.doc) === JSON.stringify(cur.doc));
        this.set(id, { draft: undefined, failed: false, ...(theirs ? { note: theirs } : { note: undefined, missing: "gone" }) }); this.keep(id);
        if (cur && !same && written(cur)) { this.set(copy, { draft: { ...cur, base: 0, start: undefined } }); this.copies.forEach((f) => f(id, copy)); await this.save(copy); }
        refreshLists(); return;
      }
      if (!err.status || err.status >= 500 || err.status === 429 || err.status === 401 || err.status === 402) { const n = (this.tries.get(id) ?? 0) + 1; this.tries.set(id, n); this.set(id, { failed: true }); this.later(id, Math.min(30_000, 4000 * n)); }
      else this.set(id, { problem: err.message });
    }
  }
  /** Makes sure that a note is on the server, before a file, a link or a reminder is added to it. */
  private async ensure(id: string) {
    if (!this.entries.get(id)?.note && !this.entries.get(id)?.draft && !this.starts.has(id)) await this.load(id);
    if (this.entries.get(id)?.missing) throw new Error("This note could not be opened. Try again.");
    if (!this.entries.get(id)?.note && !this.entries.get(id)?.draft) this.set(id, { draft: { title: "", doc: EMPTY_DOC, base: 0, at: Date.now(), start: this.starts.get(id) } });
    if (this.entries.get(id)?.draft) { await this.busy.get(id); await this.save(id); }
    if (!this.entries.get(id)?.note) throw new Error("The note is not saved yet. Try again when the connection is back.");
  }

  // ---------------------------------------------------------------- everything beside the text

  /** Marks, folder, colour and the like. */
  patch = async (id: string, x: NoteChange) => { await this.ensure(id); if (x.title !== undefined) { this.change(id, { title: x.title }); await this.save(id); return; } const note = await send<Note>(`/notes/${id}`, x); this.merge(id, note); refreshLists(); };
  /** The answer of the server about a note, without touching words that are being written. */
  private merge(id: string, note: Note) { this.set(id, { note }); }
  private async call(id: string, f: () => Promise<unknown>) { await this.ensure(id); const r = await f(); if ((r as Note)?.doc) this.merge(id, r as Note); else await this.load(id); refreshLists(); }
  link = (id: string, kind: NoteLinkKind, refId: string) => this.call(id, () => post(`/notes/${id}/links`, { kind, refId }));
  unlink = (id: string, linkId: string) => this.call(id, () => del(`/notes/${id}/links/${linkId}`));
  share = (id: string, userId: string, access: "VIEW" | "EDIT") => this.call(id, () => put(`/notes/${id}/shares/${userId}`, { access }));
  unshare = (id: string, userId: string) => this.call(id, () => del(`/notes/${id}/shares/${userId}`));
  /** Gives back a note that somebody shared. */
  leave = async (id: string) => { await this.save(id); await del(`/notes/${id}/shares/${this.userId}`); this.set(id, { note: undefined, draft: undefined, missing: "gone" }); refreshLists(); };
  remind = (id: string, r: { kind: string; repeat: string; at: string }, reminderId?: string) => { const b = { ...r, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC" }; return this.call(id, () => (reminderId ? put(`/notes/reminders/${reminderId}`, b) : post(`/notes/${id}/reminders`, b))); };
  forget = (id: string, reminderId: string) => this.call(id, () => del(`/notes/reminders/${reminderId}`));
  restore = (id: string, versionId: string) => this.call(id, () => post(`/notes/${id}/versions/${versionId}/restore`));
  removeFile = (id: string, fileId: string) => this.call(id, () => del(`/notes/${id}/files/${fileId}`));
  upload = async (id: string, f: File) => {
    if (f.size > MAX_UPLOAD) throw new Error(`${f.name} is larger than 8 MB`); await this.ensure(id); if ((this.entries.get(id)?.note?.files.length ?? 0) >= NOTE_FILES_MAX) throw new Error(`A note can carry ${NOTE_FILES_MAX} files`);
    const r = await post<{ id: string; url: string; mime: string }>(`/notes/${id}/files`, { name: f.name || "picture.png", mime: f.type, dataBase64: await toBase64(f) }); await this.load(id); refreshLists(); return r;
  };
  /** Into the recycle bin. The answer brings it back. */
  remove = async (id: string) => { if (this.isNew(id) && !this.entries.get(id)?.draft) return async () => undefined; await this.patch(id, { deleted: true }); return () => this.patch(id, { deleted: false }); };
  duplicate = async (id: string) => { await this.ensure(id); const r = await post<{ id: string }>(`/notes/${id}/duplicate`); refreshLists(); return r.id; };
}
export type { NoteStore };

let store: NoteStore | null = null;
/** One store for each person. Another person signing in here gets a new one. */
export function noteStore(userId: string) { if (store?.userId !== userId) store = new NoteStore(userId); return store; }

/** A note as it is now, loaded when it is not known yet. */
export function useNote(s: NoteStore, id: string | null) {
  const e = useSyncExternalStore(s.subscribe, useCallback(() => s.get(id), [s, id]), () => undefined);
  const need = !!id && !e?.note && !e?.missing && !s.isNew(id);
  useEffect(() => { if (id && need) void s.load(id); }, [s, id, need]);
  return e;
}
