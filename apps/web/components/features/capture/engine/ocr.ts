import type { Worker } from "tesseract.js";
import type { Box } from "./page";
import { canvasOf } from "./output";
/** Reads printed text out of a picture, on this device. Program and language file come from our own server (scripts/ocr-files.mjs). */
let worker: Promise<Worker> | null = null, tell: (p: number) => void = () => undefined, rest: ReturnType<typeof setTimeout> | undefined;
export interface Line { text: string; box: Box; words: { text: string; box: Box }[] }
export async function readText(c: HTMLCanvasElement, progress: (p: number) => void): Promise<{ text: string; lines: Line[] }> {
  tell = progress; clearTimeout(rest); const { createWorker } = await import("tesseract.js"), at = `${location.origin}/ocr`;
  const w = await (worker ??= createWorker("eng", 1, { workerPath: `${at}/worker.min.js`, corePath: at, langPath: at, workerBlobURL: false, logger: (m) => { if (m.status === "recognizing text") tell(m.progress); } }).catch((e) => { worker = null; throw e; }));
  // Small letters are read better when they are larger; very large pictures are read in parts
  const k = c.width < 1600 ? 2 : 1, part = 3000, lines: Line[] = [], count = Math.ceil((c.height * k) / part);
  try {
    for (let i = 0; i < count; i++) {
      const y = i * part, over = i ? 60 : 0, s = canvasOf(c.width * k, Math.min(part + over, c.height * k - y + over)), x = s.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, s.width, s.height); x.imageSmoothingQuality = "high"; x.drawImage(c, 0, -(y - over), c.width * k, c.height * k); tell = (p) => progress((i + p) / count);
      const box = (b: { x0: number; y0: number; x1: number; y1: number }): Box => ({ x: b.x0 / k, y: (b.y0 + y - over) / k, w: (b.x1 - b.x0) / k, h: (b.y1 - b.y0) / k }), r = await w.recognize(s, {}, { blocks: true, text: true });
      for (const l of (r.data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines))) { if (l.confidence < 40 || !l.text.trim()) continue; const b = box(l.bbox); if (!lines.some((o) => o.text === l.text.trim() && Math.abs(o.box.y - b.y) < 12)) lines.push({ text: l.text.trim(), box: b, words: l.words.map((q) => ({ text: q.text, box: box(q.bbox) })) }); }
    }
  } finally { rest = setTimeout(() => { void worker?.then((x) => x.terminate()); worker = null; }, 120_000); }
  return { text: lines.map((l) => l.text).join("\n"), lines };
}
