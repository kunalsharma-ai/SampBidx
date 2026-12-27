import { BadRequestException } from "@nestjs/common";
import type { TableSheet } from "@sampbidx/core";

const bad = (why = "This old Excel file could not be opened. Save it as .xlsx and try again.") => new BadRequestException(why);
const FREE = 0xfffffffa; const MAX_ROWS = 20_000, MAX_COLS = 80;

/** The "Workbook" part of an old Excel file, which is a small file system of its own (compound file). */
function workbookStream(b: Buffer): Buffer {
  if (b.length < 512 || b.readUInt32BE(0) !== 0xd0cf11e0) throw bad();
  const size = 1 << b.readUInt16LE(30), small = 1 << b.readUInt16LE(32), cutoff = b.readUInt32LE(56); if (![512, 4096].includes(size) || small !== 64) throw bad();
  const sector = (n: number) => { const at = (n + 1) * size; if (at >= b.length) throw bad(); return b.subarray(at, at + size); };
  const per = size / 4; const fatAt: number[] = []; for (let i = 0; i < 109; i++) fatAt.push(b.readUInt32LE(76 + i * 4));
  for (let n = b.readUInt32LE(68), left = b.readUInt32LE(72); n < FREE && left > 0; left--) { const s = sector(n); for (let i = 0; i < per - 1; i++) fatAt.push(s.readUInt32LE(i * 4)); n = s.readUInt32LE((per - 1) * 4); }
  const table = (list: Buffer[]) => list.flatMap((s) => Array.from({ length: Math.floor(s.length / 4) }, (_, i) => s.readUInt32LE(i * 4)));
  const fat = table(fatAt.filter((n) => n < FREE).map(sector));
  const chain = (start: number, next: number[], read: (n: number) => Buffer) => { const out: Buffer[] = []; for (let n = start; n < FREE; n = next[n] ?? 0xffffffff) { if (out.length > next.length) throw bad(); out.push(read(n)); } return out; };
  const dir = Buffer.concat(chain(b.readUInt32LE(48), fat, sector));
  const entries = Array.from({ length: Math.floor(dir.length / 128) }, (_, i) => { const e = dir.subarray(i * 128, i * 128 + 128); return { name: e.toString("utf16le", 0, Math.max(0, Math.min(64, e.readUInt16LE(64)) - 2)), type: e[66], start: e.readUInt32LE(116), size: e.readUInt32LE(120) }; });
  const root = entries.find((e) => e.type === 5), book = entries.find((e) => e.type === 2 && e.name === "Workbook");
  if (!root || !book) throw bad(entries.some((e) => e.name === "Book") ? "This Excel file is from before Excel 97. Save it as .xlsx and try again." : undefined);
  if (book.size >= cutoff) return Buffer.concat(chain(book.start, fat, sector)).subarray(0, book.size);
  const mini = Buffer.concat(chain(root.start, fat, sector)); const miniFat = table(chain(b.readUInt32LE(60), fat, sector));
  return Buffer.concat(chain(book.start, miniFat, (n) => mini.subarray(n * small, (n + 1) * small))).subarray(0, book.size);
}

/** Reads the shared texts, which run over several records; a text that is cut in two says its width again. */
function sharedTexts(parts: Buffer[]): string[] {
  let p = 0, at = 8; const out: string[] = []; const total = parts[0].readUInt32LE(4);
  const step = () => { while (p < parts.length && at >= parts[p].length) { p++; at = 0; } if (p >= parts.length) throw bad(); };
  const byte = () => { step(); return parts[p][at++]; }; const word = () => byte() | (byte() << 8);
  for (let i = 0; i < total; i++) {
    let left = word(); const flags = byte(); let wide = !!(flags & 1); const runs = flags & 8 ? word() : 0; const ext = flags & 4 ? word() + word() * 65536 : 0; let t = "";
    while (left > 0) {
      if (at >= parts[p].length) { step(); wide = !!(parts[p][at++] & 1); }
      const n = Math.min(left, Math.floor((parts[p].length - at) / (wide ? 2 : 1))); if (!n) throw bad();
      t += parts[p].toString(wide ? "utf16le" : "latin1", at, at + n * (wide ? 2 : 1)); at += n * (wide ? 2 : 1); left -= n;
    }
    for (let skip = runs * 4 + ext; skip > 0; ) { step(); const n = Math.min(skip, parts[p].length - at); at += n; skip -= n; }
    out.push(t);
  }
  return out;
}
const textAt = (d: Buffer, at: number, n: number) => (d[at] & 1 ? d.toString("utf16le", at + 1, at + 1 + n * 2) : d.toString("latin1", at + 1, at + 1 + n));
/** A number the way a person typed it, without the noise of binary fractions. */
const shown = (n: number) => String(Number(n.toPrecision(15)));
const rk = (v: number) => { let n: number; if (v & 2) n = v >> 2; else { const b = Buffer.alloc(8); b.writeUInt32LE((v & 0xfffffffc) >>> 0, 4); n = b.readDoubleLE(0); } return shown(v & 1 ? n / 100 : n); };

/** The tables of an old Excel file (.xls, Excel 97 to 2003): texts, numbers and the last results of formulas. */
export function xlsTables(file: Buffer): TableSheet[] {
  try {
    const s = workbookStream(file); const sheets: { name: string; at: number; hidden: boolean }[] = []; let texts: string[] = [];
    const next = (at: number) => { if (at + 4 > s.length) return null; const len = s.readUInt16LE(at + 2); return { type: s.readUInt16LE(at), d: s.subarray(at + 4, at + 4 + len), to: at + 4 + len }; };
    for (let r = next(0); r && r.type !== 0x0a; r = next(r.to)) {
      if (r.type === 0x2f) throw bad("This Excel file is protected with a password. Remove the password and try again.");
      if (r.type === 0x85 && r.d[5] === 0) sheets.push({ at: r.d.readUInt32LE(0), hidden: (r.d[4] & 3) > 0, name: textAt(r.d, 7, r.d[6]) });
      if (r.type === 0xfc) { const parts = [r.d]; for (let c = next(r.to); c?.type === 0x3c; c = next(c.to)) parts.push(c.d); texts = sharedTexts(parts); }
    }
    return sheets.filter((x) => !x.hidden).map((sheet) => {
      const rows: string[][] = []; let waiting: [number, number] | null = null;
      const put = (row: number, col: number, v: string) => { if (row < MAX_ROWS && col < MAX_COLS) (rows[row] ??= [])[col] = v; };
      let depth = 0;
      for (let r = next(sheet.at); r; r = next(r.to)) {
        const { type, d } = r;
        if (type === 0x809) { depth++; continue; } if (type === 0x0a) { if (--depth <= 0) break; continue; }
        // Charts inside a sheet have cells of their own, which are not part of the table.
        if (depth > 1) continue;
        if (type === 0xfd) put(d.readUInt16LE(0), d.readUInt16LE(2), texts[d.readUInt32LE(6)] ?? "");
        else if (type === 0x203) put(d.readUInt16LE(0), d.readUInt16LE(2), shown(d.readDoubleLE(6)));
        else if (type === 0x27e) put(d.readUInt16LE(0), d.readUInt16LE(2), rk(d.readInt32LE(6)));
        else if (type === 0xbd) { const row = d.readUInt16LE(0), first = d.readUInt16LE(2); for (let i = 0; 4 + i * 6 + 6 <= d.length - 2; i++) put(row, first + i, rk(d.readInt32LE(4 + i * 6 + 2))); }
        else if (type === 0x204) put(d.readUInt16LE(0), d.readUInt16LE(2), textAt(d, 8, d.readUInt16LE(6)));
        else if (type === 0x06) { if (d.readUInt16LE(12) !== 0xffff) put(d.readUInt16LE(0), d.readUInt16LE(2), shown(d.readDoubleLE(6))); else if (d[6] === 0) waiting = [d.readUInt16LE(0), d.readUInt16LE(2)]; }
        else if (type === 0x207 && waiting) { put(waiting[0], waiting[1], textAt(d, 2, d.readUInt16LE(0))); waiting = null; }
      }
      return { name: sheet.name, rows: Array.from(rows, (r) => Array.from(r ?? [], (c) => c ?? "")) };
    });
  } catch (e) { if (e instanceof BadRequestException) throw e; throw bad(); }
}
