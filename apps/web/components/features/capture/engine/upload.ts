import type { TimeNote } from "@sampbidx/core";
import { CAPTURE_PART } from "@sampbidx/core";
import { ApiError, post, put } from "@/lib/api";
import { base64, plainType } from "./output";

export interface Meta { name: string; width: number; height: number; durationMs?: number; description?: string; words?: string; tags?: string[]; folderId?: string | null; notes?: TimeNote[]; thumbBase64?: string | null }
export interface Saved { id: string; name: string; kind: "IMAGE" | "VIDEO"; mime: string; size: number }
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Sends a file to the person's own library. The progress counts only what the server has confirmed. After an interruption the same id goes on where it stopped. */
export async function upload(id: string, file: Blob, meta: Meta, progress: (part: number) => void, stop?: AbortSignal): Promise<Saved> {
  const again = async <T,>(f: () => Promise<T>): Promise<T> => { for (let i = 0; ; i++) { if (stop?.aborted) throw new Error("Saving was stopped"); try { return await f(); } catch (e) { const s = (e as ApiError).status; if (i >= 4 || (s && s < 500 && s !== 429 && s !== 408)) throw e; await wait(800 * 2 ** i); } } };
  const b = await again(() => post<{ ready: boolean; have: number[] }>("/captures", { id, mime: plainType(file), size: file.size, durationMs: 0, description: "", words: "", tags: [], notes: [], ...meta })); const count = Math.ceil(file.size / CAPTURE_PART), have = new Set(b.have); progress(have.size / count);
  if (!b.ready) for (let n = 0; n < count; n++) { if (have.has(n)) continue; const dataBase64 = await base64(file.slice(n * CAPTURE_PART, (n + 1) * CAPTURE_PART)); await again(() => put(`/captures/${id}/parts/${n}`, { dataBase64 })); have.add(n); progress(have.size / count); }
  return again(() => post<Saved>(`/captures/${id}/complete`));
}
