import { scrolledBy, stitchRows } from "@sampbidx/core";

/** Pictures of what lies outside our page. The browser always asks the person first and shows what can be chosen; no website can skip that. */
export type Source = "screen" | "window" | "tab" | "this";
export const canShare = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getDisplayMedia;
export class Refused extends Error {}

export async function askScreen(source: Source, o: { sound?: boolean; fps?: number } = {}): Promise<MediaStream> {
  if (!canShare()) throw new Error("This browser cannot share the screen. On a phone, use the screenshot buttons of the phone and open the picture here.");
  const surface = { screen: "monitor", window: "window", tab: "browser", this: "browser" }[source];
  const ask = { video: { displaySurface: surface, frameRate: { ideal: o.fps ?? 30 }, width: { ideal: 3840 }, height: { ideal: 2160 }, cursor: "always" }, audio: o.sound ? { echoCancellation: false, noiseSuppression: false, autoGainControl: false, suppressLocalAudioPlayback: false } : false, preferCurrentTab: source === "this", selfBrowserSurface: "include", surfaceSwitching: source === "this" ? "exclude" : "include", systemAudio: o.sound ? "include" : "exclude", windowAudio: o.sound ? "window" : "exclude", monitorTypeSurfaces: "include" };
  try { return await navigator.mediaDevices.getDisplayMedia(ask as DisplayMediaStreamOptions); }
  catch (e) { const n = (e as Error).name; if (n === "NotAllowedError" || n === "AbortError") throw new Refused("Nothing was shared, so nothing was captured. Choose what to share in the browser window and allow it."); throw new Error("The browser could not share the screen. Check in the settings of your computer that the browser may record the screen."); }
}
export const stopAll = (s: MediaStream | null | undefined) => s?.getTracks().forEach((t) => t.stop());

interface Reader { read(): Promise<{ done: boolean; value?: VideoFrame }>; cancel(): Promise<void> }
type ProcessorOf = new (o: { track: MediaStreamTrack; maxBufferSize?: number }) => { readable: { getReader(): Reader } };
export const processorOf = () => (globalThis as { MediaStreamTrackProcessor?: ProcessorOf }).MediaStreamTrackProcessor;
export type Picture = CanvasImageSource & { w: number; h: number };
/** Gives every new picture of a shared screen. It goes on while another window covers ours, where the browser allows that. The answer ends it. */
export function eachFrame(stream: MediaStream, got: (image: CanvasImageSource, w: number, h: number) => void): () => void {
  let on = true; const P = processorOf(), track = stream.getVideoTracks()[0];
  if (P) {
    const r = new P({ track, maxBufferSize: 2 }).readable.getReader();
    void (async () => { while (on) { const { done, value } = await r.read(); if (done || !value) break; try { if (on) got(value, value.displayWidth, value.displayHeight); } finally { value.close(); } } })().catch(() => undefined);
    return () => { on = false; void r.cancel().catch(() => undefined); };
  }
  const v = document.createElement("video"); v.muted = true; v.playsInline = true; v.srcObject = stream; void v.play(); const t = setInterval(() => { if (on && v.videoWidth) got(v, v.videoWidth, v.videoHeight); }, 40);
  return () => { on = false; clearInterval(t); v.srcObject = null; };
}

/** One picture. The first ones still show the browser's own question fading out, so it waits a moment. */
export function still(stream: MediaStream): Promise<HTMLCanvasElement> {
  return new Promise((ok, no) => {
    const from = performance.now(), c = document.createElement("canvas"); let had = false; const end = (f: () => void) => { clearTimeout(late); clearTimeout(soon); stop(); f(); };
    // A screen on which nothing moves sends only one picture
    const soon = setTimeout(() => had && end(() => ok(c)), 900), late = setTimeout(() => end(() => (had ? ok(c) : no(new Error("The shared window sent no picture. It may be minimised or protected.")))), 5000);
    const stop = eachFrame(stream, (f, w, h) => { c.width = w; c.height = h; c.getContext("2d")!.drawImage(f, 0, 0, w, h); had = true; if (performance.now() - from > 450) end(() => ok(c)); });
  });
}

export interface Scrolling { state: () => { height: number; pieces: number; hint: "scroll" | "good" | "fast" | "full" }; finish: () => HTMLCanvasElement | null; stop: () => void }
const MOST = 32000;
/** Watches a shared window while the person scrolls it, and adds what is new at the lower end. */
export function watchScrolling(stream: MediaStream, changed: () => void): Scrolling {
  const work = document.createElement("canvas"), c = work.getContext("2d", { willReadFrequently: true })!; const parts: HTMLCanvasElement[] = []; let first: HTMLCanvasElement | null = null, last: HTMLCanvasElement | null = null, rows: Uint8Array | null = null, foot = -1, height = 0, at = 0, hint: ReturnType<Scrolling["state"]>["hint"] = "scroll";
  const cut = (y: number, h: number) => { const p = document.createElement("canvas"); p.width = work.width; p.height = h; p.getContext("2d")!.drawImage(work, 0, y, work.width, h, 0, 0, work.width, h); return p; };
  const say = (h: typeof hint) => { if (h !== hint) { hint = h; changed(); } };
  const end = eachFrame(stream, (f, w, h) => {
    if (performance.now() - at < 90) return; at = performance.now(); if (first && (w !== work.width || h !== work.height)) return say("fast");
    if (!first) { work.width = w; work.height = h; } c.drawImage(f, 0, 0, w, h); const now = stitchRows({ w, h, data: c.getImageData(0, 0, w, h).data });
    if (!rows) { rows = now; first = cut(0, h); last = first; height = h; return changed(); }
    const m = scrolledBy(rows, now, h); if (!m) return say("fast"); if (!m.by) return hint === "fast" ? say("good") : undefined;
    if (height + m.by > MOST || (height + m.by) * w > 180_000_000) return say("full"); if (foot < 0) foot = m.bottom;
    parts.push(cut(h - foot - m.by, m.by)); last = cut(0, h); rows = now; height += m.by; hint = "good"; changed();
  });
  return {
    state: () => ({ height, pieces: parts.length, hint }), stop: end,
    finish: () => {
      end(); if (!first || !last) return null; const f = Math.max(0, foot), h = first.height, out = document.createElement("canvas"); out.width = first.width; out.height = height; const o = out.getContext("2d")!; let y = h - f;
      o.drawImage(first, 0, 0, first.width, y, 0, 0, first.width, y); for (const p of parts) { o.drawImage(p, 0, y); y += p.height; } if (f) o.drawImage(last, 0, h - f, last.width, f, 0, y, last.width, f); return out;
    },
  };
}
