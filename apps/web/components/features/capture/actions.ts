"use client";
import { captureName, type CaptureKind } from "@sampbidx/core";
import type { Box, Shot } from "./engine/page";
import { hub, setHub, tell, problem, firstFrame, type Doc, type PickMode } from "./store";

/** Everything the menu, the shortcuts and the command list can start. */
export type Kind = "visible" | "fullpage" | "content" | "area" | "freeform" | "section" | "size" | "last" | "screen" | "window" | "tab" | "screenarea" | "scroll" | "annotate";
const page = () => import("./engine/page"), screen = () => import("./engine/screen"), output = () => import("./engine/output");
const next = () => new Promise<void>((r) => requestAnimationFrame(() => setTimeout(r, 30)));
export const nameNow = (kind: CaptureKind) => captureName(hub().settings.fileName, kind, new Date(), pageTitle());
const pageTitle = () => (document.querySelector("main h1")?.textContent ?? document.title).trim().slice(0, 60);

let stopCount = false; export const endCount = () => { stopCount = true; };
/** Seconds in which a menu can be opened or a window arranged. False when the person stopped it. */
async function countDown(n: number) { stopCount = false; for (let i = n; i > 0; i--) { setHub({ count: i }); for (let k = 0; k < 10; k++) { await new Promise((r) => setTimeout(r, 100)); if (stopCount) { setHub({ count: 0 }); return false; } } } setHub({ count: 0 }); await next(); return true; }

export async function capture(kind: Kind, delay = hub().settings.delay as number) {
  const h = hub(); if (h.busy || h.count || h.pick || h.scroll) return; setHub({ panel: false, editor: false }); await next();
  try {
    if (kind === "screen" || kind === "window" || kind === "tab" || kind === "screenarea" || kind === "scroll") {
      // The question of the browser has to come directly after the click, the countdown follows
      const s = await screen(), stream = await s.askScreen(kind === "screenarea" ? "screen" : kind === "scroll" ? "window" : kind);
      if (kind === "scroll") { let t = 0; const w = s.watchScrolling(stream, () => { cancelAnimationFrame(t); t = requestAnimationFrame(() => setHub((x) => ({ kept: x.kept, scroll: x.scroll }))); }); const stop = w.stop; w.stop = () => { stop(); s.stopAll(stream); }; const finish = w.finish; w.finish = () => { const c = finish(); s.stopAll(stream); return c; }; stream.getVideoTracks()[0].addEventListener("ended", () => { if (hub().scroll === w) finishScroll(); }); setHub({ scroll: w }); return; }
      try { if (!(await countDown(delay))) return; const c = await s.still(stream); if (kind === "screenarea") { setHub({ pick: { mode: "area", aim: "picture", whole: true, shot: { canvas: c, scale: 1, words: [], secrets: [], reduced: false } } }); return; } await landed({ canvas: c, scale: 1, words: [], secrets: [], reduced: false }, false); } finally { s.stopAll(stream); }
      return;
    }
    if (!(await countDown(delay))) return; const p = await page();
    if (kind === "section") { setHub({ pick: { mode: "section", aim: "picture", shot: null, whole: false } }); return; }
    if (kind === "area" || kind === "freeform" || kind === "size" || kind === "last") {
      const last = hub().last; if (kind === "last" && !last) throw new Error("There is no last area yet. Select an area first.");
      if (kind !== "last") { setHub({ pick: { mode: kind as PickMode, aim: "picture", shot: null, whole: false } }); await next(); }
      const shot = await p.shootVisible(); if (kind === "last") return void (await landed(cropShot(shot, last!), false)); setHub((x) => (x.pick ? { pick: { ...x.pick, shot } } : {})); return;
    }
    setHub({ busy: kind === "fullpage" || kind === "content" ? "Capturing the whole page" : "Taking the picture", part: null });
    const shot = kind === "fullpage" || kind === "content" ? await p.shootPage(kind === "content", (part) => setHub({ part })) : await p.shootVisible(); setHub({ busy: "", part: null });
    if (shot.reduced) tell("This page is very long, so the picture was made a little smaller.", "info"); await landed(shot, kind === "annotate");
  } catch (e) { setHub({ pick: null, count: 0 }); if ((e as Error).message?.startsWith("Nothing was shared")) tell((e as Error).message, "info"); else problem(e instanceof Error && e.name !== "EncodingError" ? e : new Error("The browser could not draw this page. Try Capture Entire Screen instead.")); }
  finally { setHub({ busy: "", part: null }); }
}
export function finishScroll() { const w = hub().scroll; if (!w) return; const c = w.finish(); setHub({ scroll: null }); if (c) void landed({ canvas: c, scale: 1, words: [], secrets: [], reduced: false }, false); else tell("The shared window sent no picture.", "bad"); }

export function cropShot(s: Shot, b: Box, path?: [number, number][]): Shot {
  const k = s.scale, x = Math.round(b.x * k), y = Math.round(b.y * k), w = Math.max(1, Math.round(b.w * k)), h = Math.max(1, Math.round(b.h * k)), c = document.createElement("canvas"); c.width = w; c.height = h; const g = c.getContext("2d")!;
  if (path) { g.beginPath(); path.forEach(([a, z]) => g.lineTo(a * k - x, z * k - y)); g.closePath(); g.clip(); } g.drawImage(s.canvas, -x, -y);
  const inside = <T extends { box: Box }>(l: T[]) => l.filter((o) => o.box.x < x + w && o.box.x + o.box.w > x && o.box.y < y + h && o.box.y + o.box.h > y).map((o) => ({ ...o, box: { ...o.box, x: o.box.x - x, y: o.box.y - y } })); return { canvas: c, scale: k, words: inside(s.words), secrets: inside(s.secrets), reduced: s.reduced };
}

/** The picture is there: into the editor, onto the clipboard or into a file, as the person set it. A copy stays on this device until it is saved or two days old. */
export async function landed(s: Shot, edit: boolean) {
  const st = hub().settings, name = nameNow("IMAGE"), after = edit || hub().docs.length ? "editor" : st.after; const id = crypto.randomUUID(); setHub((h) => ({ flash: h.flash + 1 })); const words = s.words.map((w) => w.text).join("\n").slice(0, 50_000);
  const doc: Doc = { id, name, at: Date.now(), read: null, past: [], next: [], saved: null, description: "", now: { base: s.canvas, items: [], frame: firstFrame(), words: s.words, secrets: s.secrets } };
  if (after === "editor") openDoc(doc);
  else { const o = await output(), png = o.toBlob(s.canvas, after === "copy" ? "png" : st.format); try { if (after === "copy") { await o.copyPicture(png); tell("Copied. Paste it with Ctrl+V. It is also under Recent Captures."); } else { o.download(await png, name); tell("Downloaded. It is also under Recent Captures."); } } catch (e) { problem(e); openDoc(doc); } }
  void remember(id, name, s.canvas, words);
}
export const openDoc = (d: Doc) => setHub((h) => ({ docs: [...h.docs.filter((x) => x.id !== d.id), d].slice(-12), open: d.id, editor: true }));
export async function remember(id: string, name: string, c: HTMLCanvasElement, words: string) {
  try { const [o, k] = await Promise.all([output(), import("./engine/keep")]); const blob = await o.toBlob(c, "png"); await k.keep({ id, user: hub().user, at: Date.now(), kind: "IMAGE", name, mime: "image/png", w: c.width, h: c.height, seconds: 0, notes: [], words, done: true, blob, thumb: `data:image/jpeg;base64,${await o.thumbOf(c, c.width, c.height)}` }); setHub((h) => ({ kept: h.kept + 1 })); } catch { /* only a safety copy */ }
}
/** Opens a picture that exists already: from a file, the clipboard, the history or this device. */
export async function openPicture(b: Blob, name: string, x: { saved?: Doc["saved"]; description?: string; id?: string } = {}) {
  const { readPicture } = await output(), c = await readPicture(b); openDoc({ id: x.id ?? crypto.randomUUID(), name, at: Date.now(), read: null, past: [], next: [], saved: x.saved ?? null, description: x.description ?? "", now: { base: c, items: [], frame: { ...firstFrame(), mark: "" }, words: [], secrets: [] } });
}
export async function pastePicture() {
  try { const items = await navigator.clipboard.read(); for (const i of items) { const t = i.types.find((x) => x.startsWith("image/")); if (t) return await openPicture(await i.getType(t), nameNow("IMAGE")); } throw new Error("There is no picture on the clipboard."); }
  catch (e) { problem((e as Error).name === "NotAllowedError" ? new Error("The browser did not allow reading the clipboard. Open a file instead.") : e); }
}
