import { fileDay, stamp } from "../company/clock";
import { BadRequestException } from "@nestjs/common";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { join } from "path";
import { biFormat, drawChart, MONEY_KINDS, type BiBlock, type BiChart, type BiColumn, type BiKpi, type BiPage, type Shape } from "@sampbidx/core";
import { safeCell } from "../common/table";
import type { Cell } from "./bi.build";

const FONTS = join(__dirname, "..", "..", "assets", "fonts"); const NAVY = "#0F172A", MUTED = "#64748B", ACCENT = "#4F46E5";
/** "This year (2026-01-01 to 2026-12-26)", so a file explains itself later too. */
const dates = (p: BiPage) => (p.range.first && !/\d{4}-\d\d-\d\d/.test(p.range.label) ? `${p.range.label} (${p.range.first} to ${p.range.last})` : p.range.label);
export interface FileMeta { company: string; by: string; at: Date; /** Shown in the head of a PDF */ logo?: Buffer | null }
export interface MadeFile { name: string; mime: string; data: Buffer }
interface Sheet { name: string; note: string; columns: BiColumn[]; rows: Cell[][] }

const kpis = (p: BiPage) => { const seen = new Set<string>(); return [p.top, ...p.groups.map((g) => g.kpis)].flat().filter((k) => !seen.has(k.key) && seen.add(k.key)); };
const shown = (k: BiKpi, c: string) => (k.value === null ? "No data" : biFormat(k.value, k.unit, k.unit === "money" ? c : ""));
/** Charts and tables as plain tables, in the order of the page. */
export function sheets(p: BiPage): Sheet[] {
  const t = (key: string, label: string, unit: BiColumn["unit"] = "text"): BiColumn => ({ key, label, unit });
  const list = kpis(p); const own = list.filter((k) => k.money && k.money.by.length);
  return [
    { name: "Key figures", note: p.currency ? `${dates(p)}. Amounts in ${p.currency}.` : `${dates(p)}.`, columns: [t("f", "Figure"), t("v", "Value"), t("k", "Kind of amount"), t("b", "Before"), t("d", "How it is calculated")], rows: list.map((k) => [k.label, k.unit === "count" ? k.value : shown(k, p.currency), k.kind ? MONEY_KINDS[k.kind] : null, k.before === null || k.before === undefined ? null : biFormat(k.before, k.unit, k.unit === "money" ? p.currency : ""), k.def]) },
    ...(own.length ? [{ name: "Amounts by currency", note: "The original amounts before any conversion.", columns: [t("f", "Figure"), t("c", "Currency"), t("a", "Amount", "money")], rows: own.flatMap((k) => k.money!.by.map((m) => [k.label, m.currency, Number(m.amount)] as Cell[])) }] : []),
    ...p.groups.flatMap((g) => g.blocks).filter((b): b is Exclude<BiBlock, { type: "notice" }> => b.type !== "notice").map((b): Sheet => b.type === "table" ? { name: b.title, note: b.def, columns: b.columns, rows: b.rows.map((r) => r.cells) } : { name: b.title, note: b.def, columns: [t("n", b.time ? "Period" : "Name"), ...b.series.map((s): BiColumn => ({ key: s.key, label: b.series.length === 1 ? (b.unit === "count" ? "Number" : s.name) : s.name, unit: b.unit }))], rows: b.rows.map((r) => [r.title ?? r.label, ...r.values]) }),
  ];
}
const head = (c: BiColumn, currency: string) => (c.unit === "money" ? `${c.label} (${currency})` : c.unit === "percent" ? `${c.label} %` : c.unit === "minutes" ? `${c.label} (minutes)` : c.unit === "days" ? `${c.label} (days)` : c.label);

export async function pageFile(p: BiPage, format: string, meta: FileMeta): Promise<MadeFile> {
  const base = `${p.name.replace(/[^\w\- ]+/g, "").trim().replace(/\s+/g, "-")}-${fileDay(meta.at)}`; const all = sheets(p);
  if (format === "csv") { const esc = (v: unknown) => `"${safeCell(v).replace(/"/g, '""')}"`; return { name: `${base}.csv`, mime: "text/csv; charset=utf-8", data: Buffer.from("\ufeff" + all.map((s) => [[s.name], s.columns.map((c) => head(c, p.currency)), ...s.rows].map((r) => r.map(esc).join(",")).join("\r\n")).join("\r\n\r\n")) }; }
  if (format === "pdf") return { name: `${base}.pdf`, mime: "application/pdf", data: await pagePdf(p, meta) };
  if (format !== "xlsx") throw new BadRequestException("Analytics pages can be downloaded as Excel, PDF or CSV");
  const wb = new ExcelJS.Workbook(); wb.creator = meta.company; wb.created = meta.at; const used = new Set<string>();
  for (const s of all) {
    let name = s.name.replace(/[\\/*?:[\]]/g, " ").slice(0, 28).trim(); for (let i = 2; used.has(name.toLowerCase()); i++) name = `${name.slice(0, 25)} ${i}`; used.add(name.toLowerCase()); const ws = wb.addWorksheet(name, { views: [{ state: "frozen", ySplit: 4 }] });
    ws.addRow([s.name]).font = { bold: true, size: 14 }; ws.addRow([`${meta.company} · ${p.name} · ${dates(p)} · ${stamp(meta.at)} · ${meta.by}`]).font = { color: { argb: "FF64748B" } }; ws.addRow([s.note]).font = { italic: true, color: { argb: "FF64748B" } };
    const h = ws.addRow(s.columns.map((c) => head(c, p.currency))); h.eachCell((c) => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF0F172A" } }; });
    for (const r of s.rows) ws.addRow(r.map((v) => (typeof v === "number" ? v : v === null ? null : safeCell(v)))); s.columns.forEach((c, i) => { const w = ws.getColumn(i + 1); w.width = Math.min(48, Math.max(12, head(c, p.currency).length + 3, ...s.rows.slice(0, 200).map((r) => String(r[i] ?? "").length + 2))); if (c.unit === "money") w.numFmt = "#,##0.00"; });
    if (s.rows.length) ws.autoFilter = { from: { row: 4, column: 1 }, to: { row: 4, column: s.columns.length } };
  }
  return { name: `${base}.xlsx`, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", data: Buffer.from(await wb.xlsx.writeBuffer()) };
}

/** The page as a report: figures, the same charts as on the screen, and the tables. */
async function pagePdf(p: BiPage, meta: FileMeta): Promise<Buffer> {
  const doc = new PDFDocument({ size: "A4", layout: "landscape", margin: 32, bufferPages: true, info: { Title: p.name, Author: meta.company } }); doc.registerFont("body", join(FONTS, "DejaVuSans.ttf")); doc.registerFont("bold", join(FONTS, "DejaVuSans-Bold.ttf"));
  const chunks: Buffer[] = []; doc.on("data", (c: Buffer) => chunks.push(c)); const end = new Promise<void>((r) => doc.on("end", () => r())); const L = 32, W = doc.page.width - 64, bottom = doc.page.height - 38; let y = 0; const room = (h: number) => { if (y + h > bottom) { doc.addPage(); y = 34; } };
  const line = (t: string, x: number, top: number, w: number, size: number, color: string, font = "body", align: "left" | "right" | "center" = "left") => doc.font(font).fontSize(size).fillColor(color).text(t, x, top, { width: w, lineBreak: false, ellipsis: true, align });
  doc.rect(0, 0, doc.page.width, 66).fill(NAVY); if (meta.logo) { doc.roundedRect(L + W - 116, 11, 116, 44, 6).fill("#FFFFFF"); doc.image(meta.logo, L + W - 110, 15, { fit: [104, 36], align: "center", valign: "center" }); } line(p.name, L, 16, W - (meta.logo ? 126 : 0), 18, "#FFFFFF", "bold"); line([meta.company, dates(p), `${stamp(meta.at)}`, meta.by, ...(p.currency ? [`Amounts in ${p.currency}`] : [])].join(" · "), L, 42, W - (meta.logo ? 126 : 0), 8.5, "#CBD5E1"); y = 80;
  const cards = (l: BiKpi[]) => { const n = l.length % 5 === 1 || l.length === 7 ? (l.length % 6 === 0 ? 6 : 4) : 5, w = (W - (n - 1) * 8) / n; for (let i = 0; i < l.length; i += n) { room(46); l.slice(i, i + n).forEach((k, j) => { const x = L + j * (w + 8); doc.roundedRect(x, y, w, 40, 5).fill("#F1F5F9"); line(k.label, x + 8, y + 6, w - 16, 7, MUTED); line(shown(k, p.currency), x + 8, y + 16, w - 16, 12, NAVY, "bold"); if (k.kind) line(MONEY_KINDS[k.kind], x + 8, y + 31, w - 16, 5.5, MUTED); }); y += 46; } };
  cards(p.top); if (p.findings.length) { room(20 + p.findings.length * 12); line("What stands out", L, y + 4, W, 9, NAVY, "bold"); y += 18; for (const f of p.findings) { room(14); doc.circle(L + 3, y + 4.5, 2).fill(f.tone === "good" ? "#00A383" : f.tone === "bad" ? "#D93A3C" : ACCENT); doc.font("body").fontSize(8).fillColor(NAVY).text(f.text, L + 11, y, { width: W - 11 }); y = doc.y + 3; } y += 4; }
  const paint = (s: Shape, ox: number, oy: number) => { doc.save(); if (s.k === "rect") { if (s.w > 0 && s.h > 0) doc.roundedRect(ox + s.x, oy + s.y, s.w, s.h, Math.min(s.r ?? 0, s.w / 2, s.h / 2)).fill(s.fill); } else if (s.k === "line") doc.lineWidth(0.5).moveTo(ox + s.x1, oy + s.y1).lineTo(ox + s.x2, oy + s.y2).stroke(s.stroke); else if (s.k === "path") { doc.translate(ox, oy).path(s.d); if (s.stroke) doc.lineWidth(s.width ?? 1).lineJoin("round").stroke(s.stroke); else doc.fill(s.fill ?? NAVY); } else { doc.font(s.bold ? "bold" : "body").fontSize(s.size * 0.86).fillColor(s.fill); const w = doc.widthOfString(s.t); doc.text(s.t, ox + s.x - (s.anchor === "end" ? w : s.anchor === "middle" ? w / 2 : 0), oy + s.y - s.size * 0.8, { lineBreak: false }); } doc.restore(); };
  const table = (b: Extract<BiBlock, { type: "table" }>) => {
    const rows = b.rows.map((r) => r.cells.map((c, i) => (typeof c === "number" ? biFormat(c, b.columns[i].unit) : c ?? "–"))); const heads = b.columns.map((c) => c.label); const size = heads.length > 11 ? 6 : 7, pad = 4; const want = heads.map((h, i) => Math.min(170, Math.max(doc.font("bold").fontSize(size).widthOfString(h) * (h.includes(" ") ? 0.7 : 1), ...rows.slice(0, 150).map((r) => doc.font("body").widthOfString(r[i]))) + pad * 2 + 2)); const longest = (t: string, f: string) => Math.max(0, ...t.split(/[\s-]+/).map((w, i, l) => doc.font(f).fontSize(size).widthOfString(i < l.length - 1 ? `${w}-` : w)));
    // A column is never narrower than its longest word, so that no word and no number of a bid is broken. What is left over goes to the wide columns.
    const least = heads.map((h, i) => Math.min(want[i], Math.max(longest(h, "bold"), ...rows.slice(0, 150).map((r) => (/^[\w-]{1,14}$/.test(r[i]) ? doc.font("body").fontSize(size).widthOfString(r[i]) : longest(r[i], "body")))) + pad * 2 + 1)); const total = (l: number[]) => l.reduce((a, x) => a + x, 0), sum = total(want), base = total(least);
    const width = sum <= W || base >= W ? (base >= W ? least : want).map((x, _, l) => (x * W) / total(l)) : want.map((x, i) => least[i] + ((x - least[i]) * (W - base)) / (sum - base)); const num = b.columns.map((c) => c.unit !== "text");
    const high = (r: string[], f: string) => Math.max(...r.map((c, i) => doc.font(f).fontSize(size).heightOfString(c || " ", { width: width[i] - pad * 2 }))) + 6; const put = (r: string[], f: string, fill: string | null, color: string) => { const h = high(r, f); if (fill) doc.rect(L, y, W, h).fill(fill); let x = L; r.forEach((c, i) => { doc.font(f).fontSize(size).fillColor(color).text(c, x + pad, y + 3, { width: width[i] - pad * 2, align: num[i] ? "right" : "left" }); x += width[i]; }); y += h; };
    room(52); line(b.title, L, y, W, 10, NAVY, "bold"); y += 15; put(heads, "bold", "#1E293B", "#FFFFFF"); if (!rows.length) { line(b.empty ?? "No records", L + pad, y + 4, W, 7.5, MUTED); y += 18; } rows.forEach((r, n) => { if (y + high(r, "body") > bottom) { doc.addPage(); y = 34; put(heads, "bold", "#1E293B", "#FFFFFF"); } put(r, "body", n % 2 ? "#F8FAFC" : null, NAVY); }); y += 14;
  };
  for (const g of p.groups) {
    room(70); doc.rect(L, y + 1, 3, 13).fill(ACCENT); line(g.title, L + 9, y, W, 12, NAVY, "bold"); y += 20; if (g.kpis.length) cards(g.kpis); const charts = g.blocks.filter((b): b is BiChart => b.type === "chart"); 
    for (let i = 0; i < charts.length; ) { const one = charts[i].span >= 9; const row = one ? [charts[i]] : charts.slice(i, i + (charts.slice(i, i + 3).length === 3 && charts.slice(i, i + 3).every((c) => c.span <= 4) ? 3 : 2)).filter((c, j) => !j || c.span < 9); const gap = 16, w = (W - gap * (Math.max(2, row.length) - 1)) / Math.max(2, row.length); const drawn = row.map((c) => drawChart(c, one ? W - 16 : w - 16, p.currency, ACCENT)); const h = Math.max(...drawn.map((x) => x.height)) + 16; room(h + 8); row.forEach((_, j) => { const x = L + j * (w + gap); doc.roundedRect(x, y, one ? W : w, h, 6).lineWidth(0.6).stroke("#E2E8F0"); for (const s of drawn[j].shapes) paint(s, x + 8, y + 6); }); y += h + 10; i += row.length; }
    for (const b of g.blocks) { if (b.type === "table") table(b); if (b.type === "notice") { doc.font("body").fontSize(7.5); const h = doc.heightOfString(b.text, { width: W - 20 }) + 24; room(h + 6); doc.roundedRect(L, y, W, h, 5).fill("#EEF2FF"); line(b.title, L + 10, y + 7, W - 20, 8.5, NAVY, "bold"); doc.font("body").fontSize(7.5).fillColor("#334155").text(b.text, L + 10, y + 19, { width: W - 20 }); y += h + 8; } } y += 4;
  }
  if (p.ratesMissing.length || p.hidden.length) room(24); if (p.ratesMissing.length) { line(`Not included in totals because no exchange rate is stored: ${p.ratesMissing.join(", ")}`, L, y, W, 7.5, "#B45309"); y += 12; } if (p.hidden.length) line(`Not included for this access level: ${p.hidden.join(", ")}`, L, y, W, 7.5, MUTED);
  const range = doc.bufferedPageRange(); for (let i = 0; i < range.count; i++) { doc.switchToPage(i); doc.page.margins.bottom = 0; line(`SampBidX · ${p.name} · page ${i + 1} of ${range.count}`, L, doc.page.height - 22, W, 7, "#94A3B8", "body", "right"); } doc.end(); await end; return Buffer.concat(chunks);
}
