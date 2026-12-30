import type { CaptureSettings } from "@sampbidx/core";

export type Format = CaptureSettings["format"];
export const canvasOf = (w: number, h: number) => { const c = document.createElement("canvas"); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return c; };
export const toBlob = (c: HTMLCanvasElement, format: Format, quality = 0.92) => new Promise<Blob>((ok, no) => {
  let from = c; if (format === "jpeg") { from = canvasOf(c.width, c.height); const x = from.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height); x.drawImage(c, 0, 0); }
  from.toBlob((b) => (b ? ok(b) : no(new Error("The browser could not write this picture. It may be too large; make it smaller and try again."))), `image/${format}`, quality);
});
export const EXT: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif", "video/webm": "webm", "video/mp4": "mp4", "application/pdf": "pdf" };
export const plainType = (b: Blob) => b.type.split(";")[0];
export function download(b: Blob, name: string) { const a = document.createElement("a"), ext = `.${EXT[plainType(b)] ?? "bin"}`; a.href = URL.createObjectURL(b); a.download = name.toLowerCase().endsWith(ext) ? name : name + ext; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000); }
/** Only PNG can be put on the clipboard by every browser. The picture is handed over as a promise, because Safari forgets the click otherwise. */
export async function copyPicture(png: Promise<Blob> | Blob) {
  if (typeof ClipboardItem === "undefined" || !navigator.clipboard?.write) throw new Error("This browser cannot copy pictures. Use Download instead."); 
  try { await navigator.clipboard.write([new ClipboardItem({ "image/png": Promise.resolve(png) })]); } catch { throw new Error("The browser did not allow copying. Click into the page and try again, or use Download."); }
}
export async function readPicture(b: Blob): Promise<HTMLCanvasElement> {
  if (!/^image\/(png|jpeg|webp|gif|bmp|avif)$/.test(plainType(b))) throw new Error("Please choose a picture (PNG, JPEG, WebP or GIF).");
  let i: ImageBitmap; try { i = await createImageBitmap(b); } catch { throw new Error("This picture is damaged or in a form that the browser cannot read."); }
  const s = Math.min(1, 16384 / i.width, 32000 / i.height, Math.sqrt(180_000_000 / (i.width * i.height))), c = canvasOf(i.width * s, i.height * s); c.getContext("2d")!.drawImage(i, 0, 0, c.width, c.height); i.close(); return c;
}
export const base64 = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok((r.result as string).split(",")[1] ?? ""); r.onerror = () => no(r.error); r.readAsDataURL(b); });
/** A small preview; of a very long picture its beginning. */
export async function thumbOf(c: CanvasImageSource, w: number, h: number): Promise<string> {
  const part = Math.min(h, w * 0.75), k = Math.min(1, 480 / w), t = canvasOf(w * k, part * k), x = t.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, t.width, t.height); x.imageSmoothingQuality = "high"; x.drawImage(c, 0, 0, w, part, 0, 0, t.width, t.height);
  let q = 0.8, b = await toBlob(t, "jpeg", q); while (b.size > 180_000 && q > 0.3) b = await toBlob(t, "jpeg", (q -= 0.2)); return base64(b);
}

/** One PDF of one or several pictures. "own": every page has the size of its picture. "a4": pages for printing, long pictures go on over several of them. */
export async function toPdf(pictures: HTMLCanvasElement[], pages: "own" | "a4", title: string): Promise<Blob> {
  const list: { jpg: Uint8Array; w: number; h: number; page: [number, number]; box: [number, number, number, number] }[] = []; const jpg = async (c: HTMLCanvasElement) => new Uint8Array(await (await toBlob(c, "jpeg", 0.92)).arrayBuffer());
  for (const c of pictures) {
    if (pages === "own") { const k = Math.min(0.5, 14400 / c.width, 14400 / c.height), w = c.width * k, h = c.height * k; list.push({ jpg: await jpg(c), w: c.width, h: c.height, page: [w, h], box: [0, 0, w, h] }); continue; }
    const wide = c.width > c.height * 1.1, W = wide ? 842 : 595, H = wide ? 595 : 842, m = 28, k = Math.min((W - 2 * m) / c.width, 1), fit = Math.floor((H - 2 * m) / k), alone = c.height * k <= (H - 2 * m) * 1.25;
    if (alone) { const s = Math.min(k, (H - 2 * m) / c.height), w = c.width * s, h = c.height * s; list.push({ jpg: await jpg(c), w: c.width, h: c.height, page: [W, H], box: [(W - w) / 2, H - m - h, w, h] }); continue; }
    for (let y = 0; y < c.height; ) { let to = Math.min(c.height, y + fit); if (to < c.height) to = calmRow(c, Math.max(y + Math.floor(fit * 0.85), y + 1), to); const p = canvasOf(c.width, to - y); p.getContext("2d")!.drawImage(c, 0, -y); const w = c.width * k, h = p.height * k; list.push({ jpg: await jpg(p), w: p.width, h: p.height, page: [W, H], box: [(W - w) / 2, H - m - h, w, h] }); y = to; }
  }
  const text = new TextEncoder(), out: Uint8Array[] = [], at: number[] = []; let size = 0; const add = (x: string | Uint8Array) => { const b = typeof x === "string" ? text.encode(x) : x; out.push(b); size += b.length; }; const obj = (n: number, f: () => void) => { at[n] = size; add(`${n} 0 obj\n`); f(); add("\nendobj\n"); }; const n = (x: number) => x.toFixed(2);
  const name = `<FEFF${[...title].flatMap((c) => [...Array(c.length)].map((_, i) => c.charCodeAt(i).toString(16).padStart(4, "0"))).join("")}>`;
  add("%PDF-1.4\n%\u00e2\u00e3\n"); obj(1, () => add("<< /Type /Catalog /Pages 2 0 R >>")); obj(2, () => add(`<< /Type /Pages /Count ${list.length} /Kids [${list.map((_, i) => `${4 + i * 3} 0 R`).join(" ")}] >>`)); obj(3, () => add(`<< /Title ${name} /Producer (SAMpbidx) >>`));
  list.forEach((p, i) => {
    const a = 4 + i * 3, draw = `q ${n(p.box[2])} 0 0 ${n(p.box[3])} ${n(p.box[0])} ${n(p.box[1])} cm /P Do Q`;
    obj(a, () => add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${n(p.page[0])} ${n(p.page[1])}] /Resources << /XObject << /P ${a + 2} 0 R >> >> /Contents ${a + 1} 0 R >>`)); obj(a + 1, () => add(`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`));
    obj(a + 2, () => { add(`<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.jpg.length} >>\nstream\n`); add(p.jpg); add("\nendstream"); });
  });
  const from = size, count = 4 + list.length * 3; add(`xref\n0 ${count}\n0000000000 65535 f \n${at.slice(1).map((x) => `${String(x).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${from}\n%%EOF`);
  return new Blob(out as BlobPart[], { type: "application/pdf" });
}
/** The row with the least drawing on it, so that a page does not end in the middle of a line of text. */
function calmRow(c: HTMLCanvasElement, from: number, to: number) {
  const w = Math.min(400, c.width), h = to - from, s = canvasOf(w, h), x = s.getContext("2d", { willReadFrequently: true })!; x.drawImage(c, 0, from, c.width, h, 0, 0, w, h); const d = x.getImageData(0, 0, w, h).data; let best = h, least = Infinity;
  for (let y = h - 1; y >= 0; y--) { let v = 0; for (let i = 1; i < w; i++) v += Math.abs(d[(y * w + i) * 4] - d[(y * w + i - 1) * 4]); if (v < least - 1) { least = v; best = y + 1; if (!v) break; } } return from + best;
}
