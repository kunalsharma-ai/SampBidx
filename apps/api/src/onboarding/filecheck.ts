/** Recognises a file by its content, never by its name or the type the sender claims. */
export interface Recognised { mime: string; ext: string }
export type FileCheck = { ok: true; type: Recognised } | { ok: false; why: string };

const PROGRAM_EXT = /\.(exe|bat|cmd|com|msi|scr|js|mjs|cjs|vbs|vbe|wsf|wsh|hta|ps1|sh|bash|jar|apk|app|dll|dmg|iso|lnk|reg|py|php|pl|rb|html?|xhtml|svg|swf)$/i;
const PROGRAM = "Programs, scripts, web pages and SVG files are not accepted";
const MACRO = "Office files with macros are not accepted";
const OFFICE = {
  word: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", ext: "docx" },
  xl: { mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", ext: "xlsx" },
  ppt: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", ext: "pptx" },
};
const yes = (mime: string, ext: string): FileCheck => ({ ok: true, type: { mime, ext } });
const no = (why: string): FileCheck => ({ ok: false, why });

/** File names in a ZIP, read from its central directory. Null when the ZIP is damaged. */
export function zipNames(b: Buffer): string[] | null {
  const end = b.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  if (end < 0 || end + 22 > b.length) return null;
  const count = b.readUInt16LE(end + 10);
  let at = b.readUInt32LE(end + 16);
  const out: string[] = [];
  for (let i = 0; i < count; i++) {
    if (at + 46 > b.length || b.readUInt32LE(at) !== 0x02014b50) return null;
    const n = b.readUInt16LE(at + 28), x = b.readUInt16LE(at + 30), c = b.readUInt16LE(at + 32);
    out.push(b.toString("utf8", at + 46, at + 46 + n));
    at += 46 + n + x + c;
  }
  return out;
}

export function checkFile(name: string, b: Buffer): FileCheck {
  if (!b.length) return no("The file is empty");
  if (PROGRAM_EXT.test(name.trim())) return no(PROGRAM);
  const ext = (name.match(/\.([a-z0-9]+)$/i)?.[1] ?? "").toLowerCase();
  const hex = b.toString("hex", 0, 8);
  const ascii = b.toString("latin1", 0, 16);
  if (b.subarray(0, 1024).includes("%PDF-")) return yes("application/pdf", "pdf");
  if (hex.startsWith("ffd8ff")) return yes("image/jpeg", "jpg");
  if (hex === "89504e470d0a1a0a") return yes("image/png", "png");
  if (/^GIF8[79]a/.test(ascii)) return yes("image/gif", "gif");
  if (ascii.startsWith("RIFF") && ascii.slice(8, 12) === "WEBP") return yes("image/webp", "webp");
  if (ascii.slice(4, 8) === "ftyp") return /^(heic|heix|hevc|hevx|heim|heis|mif1|msf1)$/.test(ascii.slice(8, 12)) ? yes("image/heic", "heic") : no("This file type is not accepted");
  if (hex === "d0cf11e0a1b11ae1") {
    const has = (s: string) => b.includes(Buffer.from(s, "utf16le"));
    if (has("_VBA_PROJECT")) return no(MACRO);
    if (has("WordDocument")) return yes("application/msword", "doc");
    if (has("PowerPoint Document")) return yes("application/vnd.ms-powerpoint", "ppt");
    if (has("Workbook") || has("Book")) return yes("application/vnd.ms-excel", "xls");
    return no("This file type is not accepted");
  }
  if (hex.startsWith("504b0304") || hex.startsWith("504b0506")) {
    const names = zipNames(b);
    if (!names) return no("The file is damaged");
    if (names.some((n) => /vbaProject\.bin$/i.test(n))) return no(MACRO);
    if (names.includes("[Content_Types].xml")) {
      const kind = (Object.keys(OFFICE) as (keyof typeof OFFICE)[]).find((k) => names.some((n) => n.startsWith(`${k}/`)));
      return kind ? yes(OFFICE[kind].mime, OFFICE[kind].ext) : no("This file type is not accepted");
    }
    if (names.some((n) => PROGRAM_EXT.test(n) || /^META-INF\/MANIFEST\.MF$/i.test(n))) return no("The ZIP contains a program, script or web page");
    return yes("application/zip", "zip");
  }
  if (["txt", "csv", "text"].includes(ext)) {
    const utf16 = hex.startsWith("fffe") || hex.startsWith("feff");
    if (!utf16 && b.includes(0)) return no("This file type is not accepted");
    const head = (utf16 ? b.toString("utf16le", 0, 2048) : b.toString("utf8", 0, 2048)).replace(/^\uFEFF/, "").trimStart().toLowerCase();
    if (/^(#!|<\?|<!doctype|<html|<svg|<script|<head|<body|mz)/.test(head)) return no(PROGRAM);
    return ext === "csv" ? yes("text/csv", "csv") : yes("text/plain", "txt");
  }
  return no("This file type is not accepted");
}
