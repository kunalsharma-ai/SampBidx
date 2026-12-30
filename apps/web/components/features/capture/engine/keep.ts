/** Unfinished work on this device only: recordings piece by piece while they run, and pictures that were not saved yet. It survives a closed page and is deleted after two days or when somebody else signs in. */
import type { TimeNote } from "@sampbidx/core";
export interface Kept { id: string; user: string; at: number; kind: "IMAGE" | "VIDEO"; name: string; mime: string; w: number; h: number; seconds: number; notes: TimeNote[]; words: string; /** The recording ran to its end */ done: boolean; blob?: Blob; thumb?: string }
let open: Promise<IDBDatabase> | null = null; const DAYS = 2 * 86400_000, PICTURES = 12;
const db = () => (open ??= new Promise<IDBDatabase>((ok, no) => { const r = indexedDB.open("sbx-capture", 1); r.onupgradeneeded = () => { r.result.createObjectStore("items", { keyPath: "id" }); r.result.createObjectStore("chunks", { keyPath: ["id", "n"] }); }; r.onsuccess = () => ok(r.result); r.onerror = () => { open = null; no(r.error); }; }));
async function run<T>(stores: string[], mode: IDBTransactionMode, f: (t: IDBTransaction) => IDBRequest<T> | void): Promise<T | undefined> { const d = await db(); return new Promise((ok, no) => { const t = d.transaction(stores, mode), r = f(t); t.oncomplete = () => ok(r ? r.result : undefined); t.onerror = t.onabort = () => no(t.error); }); }
const chunksOf = (id: string) => IDBKeyRange.bound([id, 0], [id, Infinity]);
const quiet = <T,>(p: Promise<T>) => p.catch(() => undefined);

export const keep = (k: Kept) => quiet(run(["items"], "readwrite", (t) => { t.objectStore("items").put(k); }));
export const keepChunk = (id: string, n: number, data: Blob) => quiet(run(["chunks"], "readwrite", (t) => { t.objectStore("chunks").put({ id, n, data }); }));
export const forget = (id: string) => quiet(run(["items", "chunks"], "readwrite", (t) => { t.objectStore("items").delete(id); t.objectStore("chunks").delete(chunksOf(id)); }));
/** What this person left behind. Everything old and everything of other people goes. */
export async function kept(user: string): Promise<Kept[]> {
  const all = (await quiet(run<Kept[]>(["items"], "readonly", (t) => t.objectStore("items").getAll()))) ?? []; const mine = all.filter((k) => k.user === user && Date.now() - k.at < DAYS).sort((a, b) => b.at - a.at); let pictures = 0; const stay = mine.filter((k) => k.kind === "VIDEO" || ++pictures <= PICTURES);
  await Promise.all(all.filter((k) => !stay.includes(k)).map((k) => forget(k.id))); return stay;
}
export async function blobOf(k: Kept): Promise<Blob | null> { if (k.blob) return k.blob; const c = await quiet(run<{ data: Blob }[]>(["chunks"], "readonly", (t) => t.objectStore("chunks").getAll(chunksOf(k.id)))); return c?.length ? new Blob(c.map((x) => x.data), { type: k.mime }) : null; }
