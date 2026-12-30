"use client";
import { mutate } from "swr";
import type { TimeNote } from "@sampbidx/core";
import { upload, type Meta, type Saved } from "./engine/upload";
import { forget } from "./engine/keep";
import { setHub } from "./store";

/** Uploads that were interrupted go on with the same id, so nothing is sent twice. */
const open = new Map<string, { id: string; size: number }>();
export async function save(key: string, file: Blob, meta: Meta & { notes?: TimeNote[] }, progress: (p: number) => void, stop?: AbortSignal): Promise<Saved> {
  let o = open.get(key); if (!o || o.size !== file.size) { o = { id: crypto.randomUUID(), size: file.size }; open.set(key, o); }
  const r = await upload(o.id, file, meta, progress, stop); open.delete(key); void forget(key); refresh(); return r;
}
/** Every list of captures looks again. */
export const refresh = () => { setHub((h) => ({ kept: h.kept + 1 })); void mutate((k) => typeof k === "string" && k.startsWith("/captures")); };
