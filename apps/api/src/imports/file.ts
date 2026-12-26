import { BadRequestException } from "@nestjs/common";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { createHash } from "crypto";
import { MAX_IMPORT_BYTES, parseCsv } from "@sampbidx/core";

export interface FileSheet { name: string; rows: string[][] }
export interface ReadFile { hash: string; sheets: FileSheet[] }
/** Rows of a sheet that are read at most; the limits of each kind are lower. */
const MAX_ROWS = 12_000, MAX_COLUMNS = 200, MAX_UNPACKED = 200 * 1024 * 1024;
export const breathe = () => new Promise<void>((ok) => setImmediate(ok));

const cellText = (v: ExcelJS.CellValue): string => {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return isNaN(+v) ? "" : v.toISOString().slice(0, 10);
  if (typeof v !== "object") return String(v);
  if ("richText" in v) return v.richText.map((x) => x.text).join("");
  if ("text" in v) return typeof v.text === "object" ? cellText(v.text as ExcelJS.CellValue) : String(v.text ?? "");
  if ("result" in v) return cellText(v.result as ExcelJS.CellValue);
  return "";
};
/** CSV as Excel saves it: UTF-8, UTF-16 or Windows letters, separated by comma, semicolon, tab or bar. */
function csvRows(buf: Buffer): string[][] {
  let t: string;
  if (buf[0] === 0xff && buf[1] === 0xfe) t = buf.toString("utf16le");
  else { try { t = new TextDecoder("utf-8", { fatal: true }).decode(buf); } catch { t = new TextDecoder("windows-1252").decode(buf); } }
  t = t.replace(/^\ufeff/, "");
  const first = t.split(/\r?\n/, 1)[0], n = (c: string) => first.split(c).length;
  const sep = [",", ";", "\t", "|"].sort((a, b) => n(b) - n(a))[0];
  if (sep === ",") return parseCsv(t);
  // The reader knows commas only: outside quotation marks the two signs change places.
  let quoted = false; const out: string[] = [];
  for (const ch of t) { if (ch === '"') quoted = !quoted; out.push(quoted ? ch : ch === sep ? "," : ch === "," ? "\u0001" : ch); }
  return parseCsv(out.join("")).map((r) => r.map((c) => c.replace(/\u0001/g, ",")));
}
async function xlsxRows(buf: Buffer): Promise<FileSheet[]> {
  const bad = () => new BadRequestException("This Excel file could not be opened. Save it as .xlsx and try again. A file with a password cannot be read.");
  // A small file can unpack into gigabytes; its table of contents tells the size before anything is unpacked.
  let size = 0;
  try { for (const f of Object.values((await JSZip.loadAsync(buf)).files)) size += (f as unknown as { _data?: { uncompressedSize?: number } })._data?.uncompressedSize ?? 0; } catch { throw bad(); }
  if (size > MAX_UNPACKED) throw new BadRequestException("This Excel file is too large to read. Copy the list into a new file without pictures and formatting, or save it as CSV.");
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as unknown as ArrayBuffer); } catch { throw bad(); }
  const out: FileSheet[] = [];
  for (const ws of wb.worksheets.filter((w) => w.state === "visible")) {
    const rows: string[][] = []; let seen = 0;
    for (let n = 1; n <= Math.min(ws.rowCount, MAX_ROWS); n++) {
      const row = ws.findRow(n), cells: string[] = [];
      if (row) for (let i = 1; i <= Math.min(row.cellCount, MAX_COLUMNS); i++) cells.push(cellText(row.getCell(i).value).trim());
      rows.push(cells); if (++seen % 1000 === 0) await breathe();
    }
    out.push({ name: ws.name, rows });
  }
  return out;
}

/** The last few files stay in memory for some minutes, because one import reads the same file at every step. */
const kept = new Map<string, { at: number; file: ReadFile }>();
const KEEP = 6, MINUTES = 5;
export async function readFile(name: string, dataBase64: string): Promise<ReadFile> {
  const buf = Buffer.from(dataBase64, "base64"), ext = name.toLowerCase().split(".").pop() ?? "";
  if (!buf.length) throw new BadRequestException("The file is empty");
  if (buf.length > MAX_IMPORT_BYTES) throw new BadRequestException("The file is larger than 8 MB. Split it into smaller files.");
  const hash = createHash("sha256").update(buf).digest("hex"), key = `${hash}:${ext}`;
  for (const [k, v] of kept) if (Date.now() - v.at > MINUTES * 60_000) kept.delete(k);
  const have = kept.get(key); if (have) { have.at = Date.now(); return have.file; }
  if (ext === "xls") throw new BadRequestException("Old .xls files cannot be read. Open the file, save it as .xlsx and upload it again.");
  if (!["csv", "txt", "tsv", "xlsx"].includes(ext)) throw new BadRequestException("Upload an Excel (.xlsx) or CSV file");
  const sheets = (ext === "xlsx" ? await xlsxRows(buf) : [{ name: "CSV", rows: csvRows(buf) }]).filter((s) => s.rows.some((r) => r.some(Boolean)));
  if (!sheets.length) throw new BadRequestException("The file is empty");
  const file = { hash, sheets }; kept.set(key, { at: Date.now(), file });
  while (kept.size > KEEP) kept.delete([...kept].sort((a, b) => a[1].at - b[1].at)[0][0]);
  return file;
}
