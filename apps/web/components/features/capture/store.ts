"use client";
import { useSyncExternalStore } from "react";
import type { CaptureSettings } from "@sampbidx/core";
import { CAPTURE_SETTINGS } from "@sampbidx/core";
import type { Box, Shot } from "./engine/page";
import type { Recorded } from "./engine/recorder";
import type { Scrolling } from "./engine/screen";
import type { Saved } from "./engine/upload";
import type { Frame, Sheet } from "./types";
import { PLAIN } from "./types";

/** A picture that is open in the editor, with everything that was done to it. */
export interface Doc { id: string; name: string; at: number; read: string | null; past: Sheet[]; now: Sheet; next: Sheet[]; saved: Saved | null; description: string }
export type PickMode = "area" | "freeform" | "section" | "size";
export interface Pick { mode: PickMode; /** What the marked part is for */ aim: "picture" | "record"; /** A frozen picture of the page or of a shared screen */ shot: Shot | null; whole: boolean }
export interface Setup { mic: boolean; system: boolean; area: boolean }
export interface Hub { panel: boolean; pick: Pick | null; count: number; busy: string; part: number | null; docs: Doc[]; open: string | null; editor: boolean; video: Recorded | null; setup: Setup | null; scroll: Scrolling | null; settings: CaptureSettings; user: string; home: string; page: string; flash: number; last: Box | null; /** Counts up when something is kept or saved, so that lists look again */ kept: number; may: { record: boolean; share: boolean }; maxMinutes: number }
const START: Hub = { panel: false, pick: null, count: 0, busy: "", part: null, docs: [], open: null, editor: false, video: null, setup: null, scroll: null, settings: CAPTURE_SETTINGS, user: "", home: "/app/captures", page: "", flash: 0, last: null, kept: 0, may: { record: true, share: true }, maxMinutes: 30 };
let state = START; const heard = new Set<() => void>();
export const hub = () => state;
export const setHub = (x: Partial<Hub> | ((h: Hub) => Partial<Hub>)) => { state = { ...state, ...(typeof x === "function" ? x(state) : x) }; heard.forEach((f) => f()); };
const listen = (f: () => void) => { heard.add(f); return () => { heard.delete(f); }; };
export const useHub = () => useSyncExternalStore(listen, () => state, () => START);
/** Only draws again when this part changes */
export const useHubPart = <T,>(part: (h: Hub) => T) => useSyncExternalStore(listen, () => part(state), () => part(START));

const STEPS = 60, BASES = 6;
/** Changes the open picture and remembers how it was. Large pictures are kept only a few times. */
export function change(id: string, x: Partial<Sheet>, silent = false) {
  setHub((h) => ({ docs: h.docs.map((d) => { if (d.id !== id) return d; const now = { ...d.now, ...x }; if (silent) return { ...d, now, saved: null }; let past = [...d.past, d.now].slice(-STEPS); while (new Set(past.map((p) => p.base)).size > BASES) past = past.slice(1); return { ...d, past, now, next: [], saved: null }; }) }));
}
export const setDoc = (id: string, x: Partial<Doc>) => setHub((h) => ({ docs: h.docs.map((d) => (d.id === id ? { ...d, ...x } : d)) }));
export const undo = (id: string) => setHub((h) => ({ docs: h.docs.map((d) => (d.id === id && d.past.length ? { ...d, now: d.past.at(-1)!, past: d.past.slice(0, -1), next: [d.now, ...d.next], saved: null } : d)) }));
export const redo = (id: string) => setHub((h) => ({ docs: h.docs.map((d) => (d.id === id && d.next.length ? { ...d, now: d.next[0], next: d.next.slice(1), past: [...d.past, d.now], saved: null } : d)) }));
export const firstFrame = (): Frame => ({ ...PLAIN, mark: state.settings.watermark });
let say: (text: string, tone?: "ok" | "bad" | "info") => void = () => undefined;
export const setSay = (f: typeof say) => { say = f; }; export const tell = (text: string, tone: "ok" | "bad" | "info" = "ok") => say(text, tone);
export const problem = (e: unknown) => tell(e instanceof Error ? e.message : "That did not work. Please try again.", "bad");
