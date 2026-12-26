import { BadRequestException } from "@nestjs/common";
import { checkFile } from "../onboarding/filecheck";

export interface Picture { data: Buffer; mime: string; width: number; height: number }
const KINDS: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Width and height from the header of the file, or null when it is damaged. */
export function sizeOf(b: Buffer, mime: string): { width: number; height: number } | null {
  try {
    if (mime === "image/png") return b.toString("latin1", 12, 16) === "IHDR" ? { width: b.readUInt32BE(16), height: b.readUInt32BE(20) } : null;
    if (mime === "image/webp") {
      const kind = b.toString("latin1", 12, 16);
      if (kind === "VP8X") return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
      if (kind === "VP8L") { const n = b.readUInt32LE(21); return { width: 1 + (n & 0x3fff), height: 1 + ((n >> 14) & 0x3fff) }; }
      if (kind === "VP8 ") return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
      return null;
    }
    for (let at = 2; at + 9 < b.length; ) {
      if (b[at] !== 0xff) return null;
      const m = b[at + 1];
      if (m === 0xff) { at++; continue; }
      if (m >= 0xc0 && m <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(m)) return { width: b.readUInt16BE(at + 7), height: b.readUInt16BE(at + 5) };
      at += 2 + b.readUInt16BE(at + 2);
    }
  } catch { /* cut off */ }
  return null;
}

/** Drops EXIF, GPS and comment blocks of a JPEG: a picture must not tell where it was taken. */
export function withoutMeta(b: Buffer): Buffer {
  const out = [b.subarray(0, 2)];
  let at = 2;
  while (at + 4 <= b.length && b[at] === 0xff) {
    const m = b[at + 1];
    if (m === 0xff) { at++; continue; }
    if (m === 0xda) break;
    const end = at + 2 + b.readUInt16BE(at + 2);
    if (!((m >= 0xe1 && m <= 0xed) || m === 0xfe)) out.push(b.subarray(at, end));
    at = end;
  }
  return Buffer.concat([...out, b.subarray(at)]);
}

/** A picture for a profile, recognised by its content. */
export function readPicture(dataBase64: string, o: { maxBytes: number; minWidth: number; minHeight: number }): Picture {
  const bad = (m: string) => new BadRequestException({ message: m, fields: [{ path: "file", message: m }] });
  let data: Buffer = Buffer.from(dataBase64, "base64");
  if (data.length > o.maxBytes) throw bad(`The picture can be at most ${Math.round(o.maxBytes / 1048576)} MB`);
  const c = checkFile("picture", data);
  if (!c.ok || !KINDS[c.type.mime]) throw bad("Use a JPG, PNG or WebP picture");
  const s = sizeOf(data, c.type.mime);
  if (!s || !s.width || !s.height) throw bad("The picture is damaged");
  if (s.width > 4096 || s.height > 4096) throw bad("The picture can be at most 4096 pixels wide or high");
  if (s.width < o.minWidth || s.height < o.minHeight) throw bad(`The picture needs at least ${o.minWidth} × ${o.minHeight} pixels`);
  if (c.type.mime === "image/jpeg") data = withoutMeta(data);
  return { data, mime: c.type.mime, ...s };
}
