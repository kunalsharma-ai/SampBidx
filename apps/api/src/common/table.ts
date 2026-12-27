import { companyClock, dayText, isPlainDay, momentText, sheetDate, stamp } from "../company/clock";
import { BadRequestException } from "@nestjs/common";
import type { Response } from "express";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { join } from "path";
import { parseCsv } from "@sampbidx/core";

const FONTS = join(__dirname, "..", "..", "assets", "fonts");
/** Spreadsheet programs run cells that start with these characters as formulas. */
export const safeCell = (v: unknown) => { const s = v === null || v === undefined ? "" : String(v); return /^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s) ? `'${s}` : s; };
/** Files keep the exact moment until the company has chosen its own clock. */
const csvDate = (d: Date) => (!companyClock.getStore() ? d.toISOString() : isPlainDay(d) ? dayText(d) : momentText(d));
const attach = (res: Response, mime: string, name: string) => { res.setHeader("Content-Type", mime); res.setHeader("Content-Disposition", `attachment; filename="${name}"`); };

export interface TableSheet { name: string; header: string[]; rows: unknown[][] }
export interface TableMeta { company?: string; by?: string; /** Figures printed above the table of a PDF */ facts?: [string, string][]; /** Name of the first sheet, when it differs from the file */ sheet?: string }

/** A list as Excel, CSV or PDF. More sheets follow in the same workbook or PDF; a CSV holds the first one. */
export async function sendTable(res: Response, format: string, name: string, header: string[], rows: unknown[][], more: TableSheet[] = [], meta: TableMeta = {}) {
  const sheets = [{ name: meta.sheet ?? name, header, rows }, ...more];
  if (format === "csv") {
    const esc = (v: unknown) => `"${safeCell(v instanceof Date ? csvDate(v) : v).replace(/"/g, '""')}"`;
    attach(res, "text/csv; charset=utf-8", `${name}.csv`);
    return res.send("\ufeff" + [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n"));
  }
  if (format === "pdf") { attach(res, "application/pdf", `${name}.pdf`); return res.send(await tablePdf(name, sheets, meta)); }
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name.replace(/[\\/*?:[\]]/g, " ").slice(0, 30));
    ws.columns = s.header.map((h) => ({ header: h, width: Math.max(14, h.length + 4) }));
    for (const r of s.rows) ws.addRow(r.map((v) => (typeof v === "number" ? v : v instanceof Date ? sheetDate(v) : safeCell(v))));
    ws.getRow(1).font = { bold: true }; ws.views = [{ state: "frozen", ySplit: 1 }];
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: s.header.length } };
  }
  attach(res, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", `${name}.xlsx`);
  return res.send(Buffer.from(await wb.xlsx.writeBuffer()));
}

/** Landscape tables with columns as wide as their content needs. Long cells wrap; nothing is cut off. */
export async function tablePdf(title: string, sheets: TableSheet[], meta: TableMeta = {}): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 32, bufferPages: true, info: { Title: title, Author: meta.company ?? "SampBidX" } });
  doc.registerFont("body", join(FONTS, "DejaVuSans.ttf")); doc.registerFont("bold", join(FONTS, "DejaVuSans-Bold.ttf"));
  const chunks: Buffer[] = []; doc.on("data", (c: Buffer) => chunks.push(c)); const end = new Promise<void>((r) => doc.on("end", () => r()));
  const L = 32, W = doc.page.width - 64, bottom = doc.page.height - 40;
  doc.rect(0, 0, doc.page.width, 62).fill("#0F172A"); doc.fillColor("#FFFFFF").font("bold").fontSize(16).text(title, L, 16, { width: W, lineBreak: false, ellipsis: true });
  doc.font("body").fontSize(8).text([meta.company, stamp(new Date()), meta.by].filter(Boolean).join(" · "), L, 40, { width: W, lineBreak: false, ellipsis: true });
  let y = 76;
  if (meta.facts?.length) {
    const n = Math.min(6, meta.facts.length), w = W / n;
    meta.facts.forEach(([k, v], i) => { const x = L + (i % n) * w, top = y + Math.floor(i / n) * 40; doc.roundedRect(x, top, w - 6, 34, 4).fill("#F1F5F9"); doc.fillColor("#475569").font("body").fontSize(6.5).text(k, x + 6, top + 6, { width: w - 18, lineBreak: false, ellipsis: true }); doc.fillColor("#0F172A").font("bold").fontSize(11).text(v, x + 6, top + 16, { width: w - 18, lineBreak: false, ellipsis: true }); });
    y += Math.ceil(meta.facts.length / n) * 40 + 8;
  }
  const show = (v: unknown) => (v === null || v === undefined ? "" : v instanceof Date ? (companyClock.getStore() && isPlainDay(v) ? dayText(v) : momentText(v)) : typeof v === "number" ? v.toLocaleString("en-US") : String(v));
  for (const [si, s] of sheets.entries()) {
    const size = s.header.length > 14 ? 5.5 : s.header.length > 10 ? 6.2 : 7.2, pad = 3;
    const cells = s.rows.map((r) => r.map(show));
    doc.font("body").fontSize(size);
    const want = s.header.map((h, i) => Math.min(150, Math.max(doc.font("bold").widthOfString(h) * (h.includes(" ") ? 0.7 : 1), ...cells.slice(0, 200).map((c) => doc.font("body").widthOfString(c[i] ?? ""))) + pad * 2 + 2));
    const sum = want.reduce((a, b) => a + b, 0) || 1; const width = want.map((x) => (x * W) / sum);
    const height = (r: string[], font: string) => { doc.font(font).fontSize(size); return Math.max(...r.map((c, i) => doc.heightOfString(c || " ", { width: width[i] - pad * 2 }))) + pad * 2; };
    const draw = (r: string[], font: string, fill: string | null, color: string) => { const h = height(r, font); if (fill) doc.rect(L, y, W, h).fill(fill); let x = L; r.forEach((c, i) => { doc.fillColor(color).font(font).fontSize(size).text(c, x + pad, y + pad, { width: width[i] - pad * 2 }); x += width[i]; }); y += h; };
    const head = () => draw(s.header, "bold", "#1E293B", "#FFFFFF");
    if (si > 0 || sheets.length > 1) { if (y > bottom - 60) { doc.addPage(); y = 36; } doc.fillColor("#0F172A").font("bold").fontSize(11).text(s.name, L, y); y += 18; }
    head();
    if (!cells.length) { doc.fillColor("#64748B").font("body").fontSize(8).text("No records", L + pad, y + 5); y += 20; }
    cells.forEach((r, n) => { if (y + height(r, "body") > bottom) { doc.addPage(); y = 36; head(); } draw(r, "body", n % 2 ? "#F8FAFC" : null, "#0F172A"); });
    y += 16;
  }
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) { doc.switchToPage(i); doc.page.margins.bottom = 0; doc.font("body").fontSize(7).fillColor("#94A3B8").text(`SampBidX · page ${i + 1} of ${range.count}`, L, doc.page.height - 24, { width: W, align: "right", lineBreak: false }); }
  doc.end(); await end;
  return Buffer.concat(chunks);
}

/** The first sheet of an Excel file, or a CSV, as text. */
export async function readTable(name: string, dataBase64: string): Promise<string[][]> {
  const buf = Buffer.from(dataBase64, "base64");
  const ext = name.toLowerCase().split(".").pop();
  if (ext === "csv" || ext === "txt") return parseCsv(buf.toString("utf8").replace(/^\ufeff/, ""));
  if (ext !== "xlsx") throw new BadRequestException("Upload a CSV or Excel (.xlsx) file");
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf as unknown as ArrayBuffer); } catch { throw new BadRequestException("This Excel file could not be opened. Save it as .xlsx and try again."); }
  const ws = wb.worksheets[0];
  const out: string[][] = [];
  ws?.eachRow((row) => { const cells: string[] = []; for (let i = 1; i <= Math.min(row.cellCount, 60); i++) { const v = row.getCell(i).value; cells.push(v == null ? "" : v instanceof Date ? v.toISOString() : typeof v === "object" ? String((v as { text?: string; result?: unknown }).text ?? (v as { result?: unknown }).result ?? "") : String(v)); } out.push(cells); });
  return out;
}
