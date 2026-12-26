import sharp from "sharp";

const MAX_W = 480, MAX_H = 160, MAX_BYTES = 300_000, MAX_PIXELS = 24_000_000;
const FORMATS = new Set(["png", "jpeg", "webp", "gif", "svg", "heif"]);
sharp.cache(false);

/** The largest picture inside an .ico file: a PNG, or an uncompressed 32 bit image. */
function fromIco(b: Buffer): { input: Buffer; raw?: { width: number; height: number; channels: 4 } } | null {
  if (b.length < 22 || b.readUInt32LE(0) !== 0x00010000) return null;
  const all = Array.from({ length: Math.min(b.readUInt16LE(4), 20) }, (_, i) => 6 + i * 16).filter((o) => o + 16 <= b.length).map((o) => ({ w: b[o] || 256, size: b.readUInt32LE(o + 8), at: b.readUInt32LE(o + 12) })).filter((e) => e.at + e.size <= b.length).sort((x, y) => y.w - x.w || y.size - x.size);
  for (const e of all) {
    const d = b.subarray(e.at, e.at + e.size); if (d.length < 40) continue;
    if (d.subarray(0, 4).toString("hex") === "89504e47") return { input: d };
    const head = d.readUInt32LE(0), w = d.readInt32LE(4), h = Math.floor(d.readInt32LE(8) / 2); if (d.readUInt16LE(14) !== 32 || w < 1 || h < 1 || w > 256 || h > 256 || head + w * h * 4 > d.length) continue;
    const px = Buffer.alloc(w * h * 4); let seen = false;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const s = head + ((h - 1 - y) * w + x) * 4, t = (y * w + x) * 4; px[t] = d[s + 2]; px[t + 1] = d[s + 1]; px[t + 2] = d[s]; px[t + 3] = d[s + 3]; if (d[s + 3]) seen = true; }
    if (!seen) for (let i = 3; i < px.length; i += 4) px[i] = 255;
    return { input: px, raw: { width: w, height: h, channels: 4 } };
  }
  return null;
}

export interface Picture { png: Buffer; width: number; height: number; /** Taken off the score of a picture that is usable but not ideal */ minus: number }

/**
 * Turns whatever a website sent into a small, clean PNG, or null when it is no usable logo. The original bytes are never
 * stored: the picture is drawn again, so scripts, metadata and hidden content are gone.
 */
export async function drawLogo(data: Buffer): Promise<Picture | null> {
  try {
    const ico = fromIco(data); const input = ico?.input ?? data; const text = ico ? "" : data.subarray(0, 2000).toString("utf8"); let minus = 0;
    const isSvg = !ico && /<svg[\s>]/i.test(data.subarray(0, 20_000).toString("utf8")) && /^\s*(\uFEFF)?\s*</.test(text);
    // Entities can grow without end, and pictures inside pictures are not needed for a logo
    if (isSvg && (data.length > 600_000 || /<!ENTITY/i.test(data.toString("utf8")))) return null;
    const open = (density?: number) => sharp(input, { limitInputPixels: MAX_PIXELS, failOn: "error", ...(ico?.raw ? { raw: ico.raw } : {}), ...(density ? { density } : {}) }).timeout({ seconds: 10 });
    const m = await open().metadata(); const w = m.width ?? 0, h = m.height ?? 0; if ((!ico?.raw && !FORMATS.has(m.format ?? "")) || !w || !h) return null;
    // Bigger drawings of a vector picture stay sharp; density counts from 72
    const density = m.format === "svg" ? Math.min(2400, Math.max(72, Math.ceil(72 * Math.min((MAX_W * 2) / w, (MAX_H * 2) / h)))) : undefined;
    if (m.format === "svg" && /<text[\s>]/i.test(data.toString("utf8"))) minus += 25; // letters need a font that may be missing here
    // First small, then look at the pixels
    let { data: px, info } = await open(density).rotate().resize({ width: 960, height: 640, fit: "inside", withoutEnlargement: true }).toColourspace("srgb").ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => (y * info.width + x) * 4; const corner = [at(0, 0), at(info.width - 1, 0), at(0, info.height - 1), at(info.width - 1, info.height - 1)];
    const clear = corner.every((i) => px[i + 3] < 10), white = corner.every((i) => px[i + 3] > 245 && px[i] > 245 && px[i + 1] > 245 && px[i + 2] > 245);
    if (clear || white) {
      // Cuts the empty margin, so logos of different websites look equally large
      let x0 = info.width, x1 = -1, y0 = info.height, y1 = -1;
      for (let y = 0; y < info.height; y++) for (let x = 0; x < info.width; x++) { const i = at(x, y); if (clear ? px[i + 3] > 12 : px[i] < 240 || px[i + 1] < 240 || px[i + 2] < 240) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
      if (x1 < 0) return null;
      ({ data: px, info } = await sharp(px, { raw: { width: info.width, height: info.height, channels: 4 } }).extract({ left: x0, top: y0, width: x1 - x0 + 1, height: y1 - y0 + 1 }).raw().toBuffer({ resolveWithObject: true }));
    }
    const { width, height } = info; const ratio = width / height; if (ratio > 14 || ratio < 0.2) return null;
    // How much of it can be seen on white paper, and whether there is anything to see at all
    let solid = 0, seen = 0, lo = 255, hi = 0; const n = width * height;
    for (let i = 0; i < px.length; i += 4) { const a = px[i + 3] / 255; if (a < 0.1) continue; solid++; const l = (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) * a + 255 * (1 - a); if (l < lo) lo = l; if (l > hi) hi = l; if (l < 215) seen++; }
    if (solid < n * 0.005 || (solid > n * 0.97 && hi - lo < 12)) return null;
    const small = ratio > 1.8 ? height < 20 || width < 70 : Math.max(width, height) < 48; if (Math.max(width, height) < 24 || height < 10) return null; if (small) minus += 45;
    let out = sharp(px, { raw: { width, height, channels: 4 } }).resize({ width: MAX_W, height: MAX_H, fit: "inside", withoutEnlargement: m.format !== "svg" });
    if (solid < n * 0.97 && seen < solid * 0.12) {
      // Made for a dark page: on white it could not be read, so it gets a dark ground
      minus += 30; const b = await out.png().toBuffer({ resolveWithObject: true }); const pad = Math.max(6, Math.round(b.info.height * 0.18));
      const flat = await sharp(b.data).extend({ top: pad, bottom: pad, left: pad * 2, right: pad * 2, background: { r: 15, g: 23, b: 42, alpha: 1 } }).flatten({ background: { r: 15, g: 23, b: 42 } }).png().toBuffer();
      out = sharp(flat).resize({ width: MAX_W, height: MAX_H, fit: "inside", withoutEnlargement: true });
    }
    let r = await out.png({ compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
    if (r.data.length > MAX_BYTES / 2) r = await sharp(r.data).png({ palette: true, quality: 90, compressionLevel: 9 }).toBuffer({ resolveWithObject: true });
    return r.data.length > MAX_BYTES ? null : { png: r.data, width: r.info.width, height: r.info.height, minus };
  } catch { return null; }
}
