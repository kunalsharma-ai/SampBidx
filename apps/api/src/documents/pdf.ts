import { join } from "path";
import PDFDocument from "pdfkit";
import QRCode from "qrcode";
import type { WordBlock, WordLayout, WordRow } from "./word";
import { DOCUMENT_TYPES, countryByCode, isPassed, pdfDesign, quoteTables, type PdfDesign, type QuoteSnapshot, type QuoteTable } from "@sampbidx/core";

export const SECTION_KEYS = ["cover", "client", "summary", "requirements", "quotation", "country_breakdown", "commercial", "remarks", "timeline", "deliverables", "assumptions", "terms", "validity", "acceptance", "contact", "qr"] as const;
/** The first page already has a full header, so a separate cover page is an extra. */
export const DEFAULT_SECTIONS = SECTION_KEYS.filter((s) => s !== "cover");
export interface PdfOptions { type: string; theme: string; layout: "compact" | "detailed" | "country_wise"; sections?: string[]; summary?: string; timeline?: string; deliverables?: string; assumptions?: string; remarks?: string; /** Taken from the bid itself */ scope?: string; description?: string; requirements?: string }
export interface PdfLogos { company: Buffer | null; client: Buffer | null }

const FONTS = join(__dirname, "..", "..", "assets", "fonts");
const FILES = { body: "Poppins-Regular.ttf", semi: "Poppins-SemiBold.ttf", bold: "Poppins-Bold.ttf", bodyWide: "DejaVuSans.ttf", semiWide: "DejaVuSans-Bold.ttf", boldWide: "DejaVuSans-Bold.ttf" };
type Weight = "body" | "semi" | "bold";
const INK = "#1F2937", MUTED = "#6B7280", LINE = "#E5E7EB", WHITE = "#FFFFFF";
export const PAGE = { margin: 40, head: 178, slim: 58, foot: 54 };
const { margin: M, head: HEAD, slim: SLIM, foot: FOOT } = PAGE;
const group = (v: string) => v.replace(/^(-?\d+)(\.\d+)?$/, (_, a: string, b?: string) => a.replace(/\B(?=(\d{3})+$)/g, ",") + (b ?? ""));
const date = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

/** The decoration of a page: the coloured area at the top, `h` high, and the footer. The pictures for Word files are made from the same shapes (scripts/word-art.mjs). */
export function pageArt(doc: PDFKit.PDFDocument, d: PdfDesign) {
  const PW = doc.page.width, PH = doc.page.height, clean = d.shape === "clean";
  const grad = (x0: number, y0: number, x1: number, y1: number) => doc.linearGradient(x0, y0, x1, y1).stop(0, d.from).stop(1, d.to);
  const top = (h: number) => {
    doc.save();
    if (clean) { doc.rect(0, 0, PW, 5).fill(d.accent); doc.moveTo(M, h - 4).lineTo(PW - M, h - 4).lineWidth(0.8).strokeColor(LINE).stroke(); doc.restore(); return; }
    const g = () => grad(0, 0, PW, h);
    const soft = (c: string, a: number, draw: () => typeof doc) => { draw().fillOpacity(a).fill(c).fillOpacity(1); };
    if (d.shape === "wave") {
      doc.moveTo(0, 0).lineTo(PW, 0).lineTo(PW, h - 6).bezierCurveTo(PW * 0.72, h + 22, PW * 0.36, h - 40, 0, h + 8).fill(d.accent);
      doc.moveTo(0, 0).lineTo(PW, 0).lineTo(PW, h - 14).bezierCurveTo(PW * 0.7, h + 14, PW * 0.34, h - 44, 0, h).fill(g());
      soft(WHITE, 0.1, () => doc.moveTo(0, h * 0.55).bezierCurveTo(PW * 0.3, h * 0.15, PW * 0.6, h * 1.05, PW, h * 0.35).lineTo(PW, h * 0.7).bezierCurveTo(PW * 0.6, h * 1.25, PW * 0.3, h * 0.4, 0, h * 0.85).closePath());
    } else if (d.shape === "diagonal") {
      doc.polygon([0, 0], [PW, 0], [PW, h - 22], [0, h + 4]).fill(d.accent);
      doc.polygon([0, 0], [PW, 0], [PW, h - 28], [0, h - 2]).fill(g());
      soft(WHITE, 0.09, () => doc.polygon([PW * 0.55, 0], [PW * 0.72, 0], [PW * 0.5, h - 16], [PW * 0.33, h - 13]));
      soft(d.accent, 0.35, () => doc.polygon([PW * 0.76, 0], [PW * 0.79, 0], [PW * 0.57, h - 18], [PW * 0.54, h - 17]));
    } else if (d.shape === "arc") {
      doc.moveTo(0, 0).lineTo(PW, 0).lineTo(PW, h - 18).quadraticCurveTo(PW / 2, h + 20, 0, h - 18).fill(d.accent);
      doc.moveTo(0, 0).lineTo(PW, 0).lineTo(PW, h - 23).quadraticCurveTo(PW / 2, h + 15, 0, h - 23).fill(g());
      doc.rect(0, 0, PW, h - 24).clip(); soft(WHITE, 0.08, () => doc.circle(PW * 0.5, -h * 0.5, h * 1.25)); soft(WHITE, 0.07, () => doc.circle(PW * 0.5, -h * 0.5, h * 0.95));
    } else if (d.shape === "circles") {
      doc.rect(0, 0, PW, h - 4).fill(g()); doc.rect(0, h - 4, PW, 4).fill(d.accent); doc.rect(0, 0, PW, h - 4).clip();
      for (const [x, y, r, a] of [[0.86, 0.3, 0.75, 0.09], [0.86, 0.3, 0.5, 0.1], [0.62, 1.05, 0.4, 0.09], [0.08, 1, 0.45, 0.08]]) soft(WHITE, a, () => doc.circle(PW * x, h * y, h * r));
      soft(d.accent, 0.5, () => doc.circle(PW * 0.6, h * 0.2, h * 0.06));
    } else if (d.shape === "mosaic") {
      doc.rect(0, 0, PW, h - 4).fill(g()); const colors = ["#F97316", "#FACC15", "#EC4899", "#06B6D4", "#22C55E"]; const b = h > 100 ? 22 : 10;
      const cells: [number, number, number][] = [[0, 0, 0], [1, 0, 3], [3, 0, 2], [0, 1, 1], [2, 1, 4], [4, 1, 0], [1, 2, 2], [3, 2, 3], [0, 3, 4], [2, 3, 1]];
      doc.rect(0, 0, PW, h - 4).clip();
      for (const [cx, cy, c] of cells) { const x = PW * 0.5 + cx * b - b * 2, y = h - 4 - b * (cy + 1) * 0.98; if ((cx + cy) % 3 === 0) soft(colors[c], 0.85, () => doc.circle(x + b / 2, y + b / 2, b / 2)); else if ((cx + cy) % 3 === 1) soft(colors[c], 0.85, () => doc.polygon([x, y], [x + b, y + b], [x, y + b])); else soft(colors[c], 0.85, () => doc.rect(x, y, b, b)); }
      doc.restore(); doc.save(); colors.forEach((c, i) => doc.rect((PW / 5) * i, h - 4, PW / 5 + 1, 4).fill(c));
    } else { doc.rect(0, 0, PW, h - 4).fill(g()); doc.rect(0, h - 4, PW * 0.35, 4).fill(d.accent); doc.rect(PW * 0.35, h - 4, PW * 0.65, 4).fill(d.from); }
    doc.restore();
  };
  const foot = () => {
    const y = PH - FOOT; doc.save();
    if (clean) doc.moveTo(M, y + 6).lineTo(PW - M, y + 6).lineWidth(0.8).strokeColor(LINE).stroke();
    else {
      const g = () => grad(0, y, PW, PH);
      if (d.shape === "wave") { doc.moveTo(0, y + 2).bezierCurveTo(PW * 0.3, y - 16, PW * 0.66, y + 18, PW, y - 4).lineTo(PW, PH).lineTo(0, PH).fill(d.accent); doc.moveTo(0, y + 6).bezierCurveTo(PW * 0.3, y - 12, PW * 0.66, y + 22, PW, y).lineTo(PW, PH).lineTo(0, PH).fill(g()); }
      else if (d.shape === "diagonal") { doc.polygon([0, y + 6], [PW, y - 8], [PW, PH], [0, PH]).fill(d.accent); doc.polygon([0, y + 10], [PW, y - 4], [PW, PH], [0, PH]).fill(g()); }
      else if (d.shape === "arc") { doc.moveTo(0, y + 8).quadraticCurveTo(PW / 2, y - 14, PW, y + 8).lineTo(PW, PH).lineTo(0, PH).fill(d.accent); doc.moveTo(0, y + 12).quadraticCurveTo(PW / 2, y - 10, PW, y + 12).lineTo(PW, PH).lineTo(0, PH).fill(g()); }
      else { doc.rect(0, y + 3, PW, FOOT - 3).fill(g()); if (d.shape === "mosaic") ["#F97316", "#FACC15", "#EC4899", "#06B6D4", "#22C55E"].forEach((c, i) => doc.rect((PW / 5) * i, y, PW / 5 + 1, 3).fill(c)); else doc.rect(0, y, PW, 3).fill(d.accent); }
    }
    doc.restore();
  };
  return { top, foot };
}

/**
 * Draws a quotation. Header, footer and decoration are vector shapes and the fonts hold only the letters in use,
 * so a document stays at some tens of KB. Headers and footers are drawn last, when the number of pages is known.
 *
 * With `word` everything that is drawn is also written down with its place and size, so that the Word file gets the same layout.
 */
export async function drawPdf(s: QuoteSnapshot, o: PdfOptions, meta: { ref: string; version: number; origin: string; issued: Date; /** Not a document yet: no number and nothing to verify */ preview?: boolean }, logos: PdfLogos, word?: WordLayout): Promise<Buffer> {
  const d = pdfDesign(o.theme); const clean = d.shape === "clean"; const type = DOCUMENT_TYPES[o.type];
  const has = (k: string) => ((o.sections ?? DEFAULT_SECTIONS) as readonly string[]).includes(k); const cover = has("cover");
  const doc = new PDFDocument({ size: "A4", margins: { top: SLIM + 24, bottom: FOOT + 18, left: M, right: M }, bufferPages: true, info: { Title: `${type} ${s.ref}`, Author: s.companyName, Subject: s.title } });
  for (const [k, f] of Object.entries(FILES)) doc.registerFont(k, join(FONTS, f));
  const chunks: Buffer[] = []; doc.on("data", (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((r) => doc.on("end", () => r(Buffer.concat(chunks))));
  const PW = doc.page.width, PH = doc.page.height, W = PW - 2 * M;
  const img = (b: Buffer | null) => { try { return b ? (doc as unknown as { openImage(b: Buffer): { width: number; height: number } }).openImage(b) : null; } catch { return null; } };
  const own = img(logos.company), client = img(logos.client);

  // ---------------------------------------------------------------- basics
  const known = new Map<string, boolean>();
  /** Poppins, or DejaVu for a text with letters that Poppins does not have. */
  const font = (w: Weight, size: number, txt = "") => {
    const wide = [...txt].some((c) => { const n = c.codePointAt(0)!; if (n < 127) return false; if (!known.has(c)) { doc.font("body"); known.set(c, (doc as unknown as { _font: { font: { hasGlyphForCodePoint(n: number): boolean } } })._font.font.hasGlyphForCodePoint(n)); } return !known.get(c); });
    return doc.font(wide ? `${w}Wide` : w).fontSize(size);
  };
  const put = (txt: string, x: number, y: number, w: Weight, size: number, color: string, opt: PDFKit.Mixins.TextOptions = {}) => {
    font(w, size, txt).fillColor(color); const h = block ? doc.heightOfString(txt, { lineGap: 0, ...opt }) : 0; doc.text(txt, x, y, { lineGap: 0, ...opt });
    block?.texts.push({ x, y, w: opt.width ?? W, h: Math.min(h, opt.height ?? h), text: txt, weight: w, size, color, align: (opt.align as "left" | "right" | undefined) ?? "left", lead: lead() + (opt.lineGap ?? 0), wrap: true });
  };
  /** A name on up to `rows` lines: smaller first, and only cut when even that is not enough. */
  const fit = (txt: string, width: number, rows: number, w: Weight, size: number) => { let z = size; const tall = () => font(w, z, txt).heightOfString(txt, { width, lineGap: 0 }); while (z > size * 0.7 && tall() > rows * lead() + 0.5) z -= 0.5; return { size: z, h: Math.min(tall(), rows * lead()) }; };
  /** One line that always fits: smaller first, then cut. */
  const line = (txt: string, x: number, y: number, width: number, w: Weight, size: number, color: string, align: "left" | "right" | "center" = "left") => {
    let z = size; while (z > size * 0.7 && font(w, z, txt).widthOfString(txt) > width) z -= 0.5;
    let t = txt; if (font(w, z, txt).widthOfString(t) > width) { while (t.length > 1 && doc.widthOfString(`${t}…`) > width) t = t.slice(0, -1); t = `${t.trim()}…`; }
    const at = align === "left" ? x : align === "right" ? x + width - doc.widthOfString(t) : x + (width - doc.widthOfString(t)) / 2;
    doc.fillColor(color).text(t, at, y, { lineBreak: false });
    block?.texts.push({ x, y, w: width, h: lead(), text: t, weight: w, size: z, color, align, lead: lead(), wrap: false });
  };
  const grad = (x0: number, y0: number, x1: number, y1: number) => doc.linearGradient(x0, y0, x1, y1).stop(0, d.from).stop(1, d.to);
  const bottom = () => PH - FOOT - 18;
  const ensure = (h: number) => { if (doc.y + h > bottom()) doc.addPage(); };
  const move = (y: number) => { doc.x = M; doc.y = y; };
  const page = () => doc.bufferedPageRange().count - 1;
  // Texts, shapes and pictures of the block that is being drawn, for the Word file.
  let block: WordBlock | null = null;
  const lead = () => doc.currentLineHeight(true);
  /** Draws something with a fixed place on the page and `h` points of the page to itself. */
  const fixed = (y: number, h: number, draw: () => void) => { block = word ? { texts: [], shapes: [], images: [] } : null; draw(); if (word && block) word.pieces.push({ kind: "block", page: page(), y, end: y + h, block }); block = null; };
  type Paint = { fill?: string; grad?: "across" | "corner"; stroke?: string; width?: number };
  /** A box with round corners, or a circle when `r` is half of its size. */
  const panel = (x: number, y: number, w: number, h: number, r: number, p: Paint) => {
    const s = doc.roundedRect(x, y, w, h, r);
    if (p.stroke) s.lineWidth(p.width ?? 1).strokeColor(p.stroke).stroke(); else s.fill(p.grad ? grad(x, y, x + w, p.grad === "corner" ? y + h : y) : p.fill!);
    block?.shapes.push({ x, y, w, h, r, fill: p.grad ? [d.from, d.to] : p.fill, corner: p.grad === "corner", stroke: p.stroke, width: p.width });
  };

  const { top, foot } = pageArt(doc, d);
  const onTop = clean ? "#111827" : WHITE;
  /** A logo on a white plate, or the company's name when there is none. */
  const logo = (i: ReturnType<typeof img>, name: string, y: number, w: number, h: number, side: "left" | "right") => {
    const x0 = side === "left" ? M : PW - M - w;
    if (!i) { const f = fit(name, w, 2, "bold", h > 40 ? (side === "left" ? 16 : 13) : 10); put(name, x0, y + (h - f.h) / 2, "bold", f.size, onTop, { width: w, height: f.h + 1, align: side, ellipsis: true }); return; }
    const pad = clean ? 0 : 6; const k = Math.min((w - 2 * pad) / i.width, (h - 2 * pad) / i.height, 1.5); const iw = i.width * k, ih = i.height * k; const pw = iw + 2 * pad;
    const x = side === "left" ? M : PW - M - pw;
    if (!clean) panel(x, y, pw, h, 7, { fill: WHITE });
    doc.image(i as unknown as Buffer, x + pad, y + (h - ih) / 2, { width: iw, height: ih });
    block?.images.push({ x: x + pad, y: y + (h - ih) / 2, w: iw, h: ih, data: (side === "left" ? logos.company : logos.client)!, name });
  };

  // ---------------------------------------------------------------- content helpers
  const heading = (txt: string, need = 70) => {
    ensure(need); const y = doc.y + 10; const x = clean ? 11 : 24, color = clean ? "#111827" : d.from; block = word ? { texts: [], shapes: [], images: [] } : null;
    if (clean) panel(M, y + 3, 3, 13, 0, { fill: d.accent }); else { panel(M, y + 1, 16, 16, 5, { grad: "corner" }); panel(M + 5, y + 6, 6, 6, 3, { fill: WHITE }); }
    const shapes = block?.shapes ?? []; block = null; put(txt, M + x, y, "semi", 12.5, color); word?.pieces.push({ kind: "heading", page: page(), y, end: y + 25, text: txt, indent: x, size: 12.5, color, lead: lead(), shapes });
    move(y + 25);
  };
  const para = (txt?: string) => { const t = txt?.trim(); if (!t) return; const at = { page: page(), y: doc.y }; font("body", 9.5, t).fillColor(INK).text(t, M, doc.y, { width: W, lineGap: 2 }); word?.pieces.push({ kind: "text", ...at, endPage: page(), end: doc.y, paragraphs: [{ text: t, weight: "body", size: 9.5, color: INK, lead: lead() + 2 }] }); move(doc.y + 6); };
  const table = (t: { head: string[]; rows: string[][]; numeric: number[] }) => {
    const n = t.head.length; const id = word?.pieces.length ?? 0; const add = (v: number[]) => v.reduce((a, b) => a + b, 0);
    const words = (x: string, f: Weight, z: number) => Math.max(...x.split(/\s+/).map((v) => font(f, z, v).widthOfString(v)));
    // No word is ever broken: a table with many columns gets a smaller type instead.
    const least = (z: number) => t.head.map((h, i) => Math.max(words(h, "semi", z), ...t.rows.map((r) => words(r[i], "body", z))) + 15);
    let z = n > 7 ? 8 : 8.8; while (z > 6 && add(least(z)) > W) z -= 0.4;
    const min = least(z);
    // Columns get room by their longest text, so that figures never wrap.
    const want = t.head.map((h, i) => Math.max(min[i], (h.length < 16 ? font("semi", z, h).widthOfString(h) : 0) + 15, ...t.rows.map((r) => (t.numeric.includes(i) ? font("body", z, r[i]).widthOfString(r[i]) : Math.min(font("body", z, r[i]).widthOfString(r[i]) * 0.6, 190)) + 15)));
    const sum = add(want), low = add(min);
    const widths = sum <= W ? want.map((w, i) => (t.numeric.includes(i) ? w + (W - sum) / n / 2 : w)) : low <= W ? want.map((w, i) => min[i] + ((w - min[i]) * (W - low)) / (sum - low)) : min.map((w) => (w * W) / low);
    if (sum <= W) { const rest = W - widths.reduce((a, b) => a + b, 0); const texts = widths.map((_, i) => i).filter((i) => !t.numeric.includes(i)); for (const i of texts.length ? texts : [0]) widths[i] += rest / (texts.length || 1); }
    const height = (c: string[], w: Weight) => Math.max(...c.map((v, i) => font(w, z, v).heightOfString(v || " ", { width: widths[i] - 13 }))) + 11;
    const row = (c: string[], header: boolean, odd: boolean) => {
      const h = height(c, header ? "semi" : "body");
      if (doc.y + h > bottom()) { doc.addPage(); if (!header) row(t.head, true, false); }
      const y = doc.y; const last = word?.pieces[word.pieces.length - 1]; const at = page();
      const made: WordRow = { h, header, cells: c.map((text, i) => ({ text, weight: header ? "semi" : "body", size: z, color: header ? (clean ? "#111827" : WHITE) : INK, align: t.numeric.includes(i) ? "right" : "left", lead: 0 })), line: header ? (clean ? { color: "#111827", width: 1.2 } : null) : { color: LINE, width: 0.5 }, fill: header ? (clean ? null : [d.from, d.to]) : odd ? d.tint : null };
      if (word) { if (last?.kind === "table" && last.id === id && last.page === at) { last.rows.push(made); last.end = y + h; } else word.pieces.push({ kind: "table", id, page: at, y, end: y + h, widths, rows: [made] }); }
      if (header) { if (clean) doc.moveTo(M, y + h).lineTo(M + W, y + h).lineWidth(1.2).strokeColor("#111827").stroke(); else { doc.roundedRect(M, y, W, h, 6).fill(grad(M, y, M + W, y)); doc.rect(M, y + h - 6, W, 6).fill(grad(M, y, M + W, y)); } }
      else { if (odd) doc.rect(M, y, W, h).fill(d.tint); doc.moveTo(M, y + h).lineTo(M + W, y + h).lineWidth(0.5).strokeColor(LINE).stroke(); }
      let x = M; c.forEach((v, i) => { put(v, x + 7, y + 5.5, header ? "semi" : "body", z, header ? (clean ? "#111827" : WHITE) : INK, { width: widths[i] - 13, align: t.numeric.includes(i) ? "right" : "left" }); x += widths[i]; });
      for (const x of made.cells) x.lead = lead(); move(y + h);
    };
    row(t.head, true, false); t.rows.forEach((r, i) => row(r, false, i % 2 === 1)); move(doc.y + 6);
  };
  /** Names on the left and what they stand for on the right. */
  const pairs = (rows: [string, string][]) => {
    const x = 160, id = word?.pieces.length ?? 0;
    for (const [k, v] of rows) {
      const h = Math.max(font("body", 9, v).heightOfString(v, { width: W - x - 13 }), 13.5) + 8; ensure(h); const y = doc.y, at = page(); const last = word?.pieces[word.pieces.length - 1];
      doc.rect(M, y, x, h).fill(d.tint); doc.moveTo(M, y + h).lineTo(M + W, y + h).lineWidth(0.5).strokeColor(LINE).stroke();
      put(k, M + 7, y + 4, "semi", 9, MUTED, { width: x - 13 }); const l = lead(); put(v, M + x + 7, y + 4, "body", 9, INK, { width: W - x - 13 });
      const made: WordRow = { h, header: false, pad: 4, fill: null, line: { color: LINE, width: 0.5 }, cells: [{ text: k, weight: "semi", size: 9, color: MUTED, align: "left", lead: l, fill: d.tint }, { text: v, weight: "body", size: 9, color: INK, align: "left", lead: lead() }] };
      if (word) { if (last?.kind === "table" && last.id === id && last.page === at) { last.rows.push(made); last.end = y + h; } else word.pieces.push({ kind: "table", id, page: at, y, end: y + h, widths: [x, W - x], rows: [made] }); }
      move(y + h);
    }
    move(doc.y + 6);
  };
  const money = (q: QuoteTable): QuoteTable => ({ ...q, rows: q.rows.map((r) => r.map((c, i) => (q.numeric.includes(i) ? group(c) : c))) });
  const qt = quoteTables(s); const total = qt.summary.find(([k]) => k === "Grand total")?.[1] ?? "";

  // ---------------------------------------------------------------- cover
  if (cover) {
    if (clean) doc.rect(0, 0, 14, PH).fill(d.accent);
    else {
      doc.rect(0, 0, PW, PH).fill(grad(0, 0, PW, PH)); doc.save();
      for (const [x, y, r, a] of [[0.95, 0.12, 190, 0.08], [0.95, 0.12, 120, 0.09], [0.02, 0.92, 230, 0.07], [0.6, 0.98, 120, 0.07]]) doc.circle(PW * x, PH * y, r).fillOpacity(a).fill(WHITE);
      doc.fillOpacity(1).restore(); doc.roundedRect(M, 292, 64, 5, 2.5).fill(d.accent);
    }
    logo(own, s.companyName, 56, 190, 62, "left"); logo(client, s.clientName, 56, 190, 62, "right");
    put(type, M, 312, "bold", 34, onTop, { width: W }); put(s.title, M, doc.y + 6, "body", 17, onTop, { width: W });
    put(`Prepared for ${s.clientName}`, M, doc.y + 40, "semi", 13, onTop, { width: W });
    put([`Reference ${s.ref}`, `Date ${date(meta.issued.toISOString())}`, ...(s.validUntil ? [`Valid until ${date(s.validUntil)}`] : [])].join("     "), M, doc.y + 8, "body", 10.5, onTop, { width: W });
    put([s.companyName, s.company?.address?.replace(/\s*\n\s*/g, ", "), s.company?.email, s.company?.phone, s.company?.website].filter(Boolean).join("  |  "), M, PH - 84, "body", 9, onTop, { width: W, height: 26, ellipsis: true });
    doc.addPage();
  }

  // ---------------------------------------------------------------- first page
  move(HEAD + 20);
  if (has("client")) {
    const cw = (W - 20) / 3, y = doc.y;
    const wordsH = qt.totalInWords ? font("body", 7.5, qt.totalInWords).heightOfString(qt.totalInWords, { width: cw - 24 }) : 0; const names = [s.clientName, s.companyName].map((x) => fit(x, cw - 22, 2, "semi", 11)); const more = Math.max(0, Math.max(...names.map((x) => x.h)) - 16.5); const h = 80 + Math.max(6, wordsH, more);
    fixed(y, h, () => {
    const card = (i: number, label: string, title: string, rows: (string | null | undefined)[]) => {
      const x = M + i * (cw + 10); panel(x, y, cw, h, 9, { fill: d.tint }); panel(x, y + 12, 3, 22, 1.5, { fill: d.accent });
      line(label, x + 12, y + 10, cw - 22, "semi", 7.5, MUTED); put(title, x + 12, y + 21, "semi", names[i].size, INK, { width: cw - 22, height: names[i].h + 1, ellipsis: true });
      rows.filter((r): r is string => !!r).slice(0, 3).forEach((r, n) => line(r, x + 12, y + 40 + more + n * 13, cw - 22, "body", 8.5, "#4B5563"));
    };
    card(0, "PREPARED FOR", s.clientName, [s.contactName, s.contactEmail]);
    card(1, "PREPARED BY", s.companyName, [s.senderName, s.senderEmail, s.company?.phone]);
    const x = M + 2 * (cw + 10); panel(x, y, cw, h, 9, clean ? { fill: "#111827" } : { grad: "corner" });
    line("GRAND TOTAL", x + 12, y + 12, cw - 24, "semi", 7.5, WHITE); line(total, x + 12, y + 25, cw - 24, "bold", 18, WHITE);
    if (wordsH) put(qt.totalInWords, x + 12, y + 51, "body", 7.5, WHITE, { width: cw - 24 });
    const sample = s.quote.lines.filter((l) => l.component !== "other" && !isPassed(l.feasibility)); const lands = new Set(sample.map((l) => l.country).filter(Boolean)).size;
    line(lands ? `${lands} ${lands === 1 ? "country" : "countries"}` : (s.categoryLabel ?? ""), x + 12, y + 57 + wordsH, cw - 24, "semi", 8, WHITE);
    });
    move(y + h + 6);
  }
  if (has("summary") && o.summary) { heading("Executive summary"); para(o.summary); }
  if (has("requirements") && o.layout !== "compact") {
    if (s.facts?.length) { heading("Project overview"); pairs(s.facts); }
    if (o.description?.trim()) { heading("Project description"); para(o.description); }
  }
  if (has("summary") && o.scope?.trim()) { heading("Scope of work"); para(o.scope); }
  if (has("requirements") && o.layout !== "compact") {
    // One methodology for every country already stands in the overview.
    const told = !!s.facts?.length && !qt.moreDetails && qt.details?.head.length === 2 && qt.details.head[1] === "Methodology" && new Set(qt.details.rows.map((r) => r[1])).size === 1;
    if (qt.details && !told) { heading("Project specifications"); table(qt.details); if (qt.moreDetails) table(qt.moreDetails); }
    if (o.requirements?.trim()) { heading("Other requirements"); para(o.requirements); }
  }
  if (has("quotation")) {
    if (qt.quantitative) { heading(qt.qualitative ? "Quantitative costs" : "Costs by country"); table(money(qt.quantitative)); }
    if (qt.qualitative) { heading(qt.quantitative ? "Qualitative costs" : "Costs by country"); table(money(qt.qualitative)); }
    if (qt.other) { heading(s.category === "other" ? "Products and services" : "Other items"); table(money(qt.other)); }
  }
  if (has("country_breakdown") && o.layout === "country_wise") {
    const by = new Map<string, number>(); for (const l of s.quote.lines) by.set(l.country ?? "Other", (by.get(l.country ?? "Other") ?? 0) + Number(l.lineTotal));
    heading("Total by country"); table({ head: ["Country", `Total (${s.currency})`], rows: [...by.entries()].map(([c, v]) => [countryByCode(c)?.name ?? c, group(v.toFixed(2))]), numeric: [1] });
  }
  if (has("commercial")) {
    const rows = qt.summary; const bw = W * 0.58; const wordsH = qt.totalInWords ? font("semi", 8.5, qt.totalInWords).heightOfString(qt.totalInWords, { width: bw - 28 }) + 7 : 0;
    const h = rows.reduce((a, [k]) => a + (k === "Grand total" ? 30 + wordsH : 19), 0) + 12; heading("Cost summary", Math.min(h, 500) + 40);
    const x = M + W - bw, y0 = doc.y; let y = y0 + 4;
    fixed(y0, Math.max(h, 66), () => {
    if (!clean) panel(x, y0, bw, h, 9, { fill: d.tint });
    for (const [k, v] of rows) {
      const g = k === "Grand total";
      if (g) panel(x + 4, y + 1, bw - 8, 26, 6, clean ? { fill: "#111827" } : { grad: "across" });
      line(k, x + 14, y + (g ? 7 : 4), bw * 0.55, g ? "bold" : "body", g ? 11 : 9, g ? WHITE : INK); line(v, x + bw * 0.55, y + (g ? 7 : 4), bw * 0.45 - 14, g ? "bold" : "semi", g ? 11.5 : 9, g ? WHITE : INK, "right"); y += g ? 30 : 19;
      if (g && wordsH) { put(qt.totalInWords, x + 14, y + 1, "semi", 8.5, INK, { width: bw - 28 }); y += wordsH; }
    }
    if (has("validity") && s.validUntil) { const lw = W - bw - 14; panel(M, y0, lw, 62, 9, { stroke: d.accent }); line("VALID UNTIL", M + 13, y0 + 12, lw - 26, "semi", 7.5, MUTED); line(date(s.validUntil), M + 13, y0 + 25, lw - 26, "bold", 14, clean ? "#111827" : d.from); }
    });
    move(y0 + Math.max(h, 66) + 6);
  } else if (has("validity") && s.validUntil) { heading("Validity"); para(`This ${type.toLowerCase()} is valid until ${date(s.validUntil)}.`); }
  for (const [k, title, txt] of [["remarks", "Remarks", o.remarks], ["timeline", "Timeline", o.timeline], ["deliverables", "Deliverables", o.deliverables], ["assumptions", "Payment and commercial conditions", o.assumptions]] as const) if (has(k) && txt?.trim()) { heading(title); para(txt); }
  if (has("terms") && s.terms?.length && o.layout !== "compact") {
    // The terms have a page of their own, so that they can be read, printed and signed apart from the prices.
    if (doc.y > SLIM + 24) doc.addPage();
    heading("Terms and conditions");
    s.terms.forEach((x, i) => {
      const w = W - 26; const need = font("semi", 9.2, x.title).heightOfString(x.title, { width: w }) + font("body", 8.6, x.body).heightOfString(x.body, { width: w, lineGap: 1.2 });
      ensure(Math.min(need, 120) + 8); const y = doc.y, from = page(); const spot = clean ? "#111827" : i % 2 ? d.to : d.from; doc.circle(M + 8, y + 8, 8).fill(spot); line(String(i + 1), M, y + 3.4, 16, "semi", 7.5, WHITE, "center");
      put(x.title, M + 26, y, "semi", 9.2, INK, { width: w }); const l = lead(); put(x.body, M + 26, doc.y + 1, "body", 8.6, "#4B5563", { width: w, lineGap: 1.2 });
      word?.pieces.push({ kind: "text", page: from, endPage: page(), y, end: doc.y, indent: 26, number: { text: String(i + 1), size: 7.5, fill: spot }, paragraphs: [{ text: x.title, weight: "semi", size: 9.2, color: INK, lead: l }, { text: x.body, weight: "body", size: 8.6, color: "#4B5563", lead: lead() + 1.2 }] }); move(doc.y + 7);
    });
  }
  if (has("acceptance")) {
    heading("Acceptance", 125); const cw = (W - 12) / 2, y = doc.y;
    fixed(y, 82, () => [[`For ${s.clientName}`, "Name, title and signature"], [`For ${s.companyName}`, s.senderName ?? "Authorised signature"]].forEach(([a, b], i) => {
      const x = M + i * (cw + 12); panel(x, y, cw, 82, 9, { stroke: LINE, width: 0.8 }); line(a, x + 13, y + 10, cw - 26, "semi", 9.5, INK);
      for (const [a1, b1] of [[13, cw * 0.64], [cw * 0.7, cw - 13]]) panel(x + a1, y + 57.6, b1 - a1, 0.7, 0, { fill: "#9CA3AF" });
      line(b, x + 13, y + 63, cw * 0.6, "body", 7.5, MUTED); line("Date", x + cw * 0.7, y + 63, cw * 0.25, "body", 7.5, MUTED);
    }));
    move(y + 90);
  }
  if ((has("contact") && s.senderName) || has("qr")) {
    ensure(84); const y = doc.y + 6; let x = M + 14; const code = has("qr") && !meta.preview ? await QRCode.toBuffer(`${meta.origin}/d/${meta.ref}`, { margin: 1, width: 180 }) : null;
    fixed(y, 70, () => {
    panel(M, y, W, 70, 9, { fill: d.tint });
    if (code) { doc.image(code, x, y + 8, { width: 54 }); x += 66; }
    if (has("contact") && s.senderName) { line("Questions? We are happy to help.", x, y + 11, 220, "semi", 9.5, INK); line([s.senderName, s.companyName].join(", "), x, y + 27, 220, "body", 8.5, "#4B5563"); line([s.senderEmail ?? s.company?.email, s.company?.phone].filter(Boolean).join("  |  "), x, y + 41, 220, "body", 8.5, "#4B5563"); }
    if (has("qr") && meta.preview) { if (!word) put("The code to verify this document is added when the quotation is approved.", M + W - 200, y + 13, "body", 7.5, MUTED, { width: 186, height: 46, ellipsis: true }); }
    else if (has("qr")) { const vx = M + W - 200; put(`Scan the code or open ${meta.origin.replace(/^https?:\/\//, "")}/d/${meta.ref} to verify this document. Fingerprint ${String(s.hash).slice(0, 16)}.`, vx, y + 13, "body", 7.5, MUTED, { width: 186, height: 46, ellipsis: true }); }
    });
    move(y + 76);
  }

  // ---------------------------------------------------------------- header and footer of every page
  const range = doc.bufferedPageRange(); const first = cover ? 1 : 0;
  for (let i = range.start + first; i < range.start + range.count; i++) {
    doc.switchToPage(i); doc.page.margins.top = 0; doc.page.margins.bottom = 0; // otherwise text in the margins would start a new page
    const note = i <= first + 1 ? word : undefined; block = note ? { texts: [], shapes: [], images: [] } : null;
    if (i === first) {
      top(HEAD); logo(own, s.companyName, 22, 185, 50, "left"); logo(client, s.clientName, 22, 185, 50, "right");
      line(type, M, 86, W * 0.62, "bold", 23, onTop); line(s.title, M, 117, W * 0.62, "body", 11.5, onTop);
      [["Reference", s.ref], ["Date", date(meta.issued.toISOString())], ...(s.validUntil ? [["Valid until", date(s.validUntil)]] : [])].forEach(([k, v], n) => { const rx = M + W * 0.66, rw = W * 0.34; line(k, rx, 88 + n * 15, rw * 0.42, "body", 8.5, onTop); line(v, rx + rw * 0.4, 88 + n * 15, rw * 0.6, "semi", 8.5, onTop, "right"); });
    } else { top(SLIM); logo(own, s.companyName, 11, 130, 30, "left"); logo(client, s.clientName, 11, 130, 30, "right"); line(`${type}  ${s.ref}`, PW / 2 - 95, 20, 190, "semi", 9, onTop, "center"); }
    if (note && block) { if (i === first) note.first = block; else note.next = block; block = { texts: [], shapes: [], images: [] }; }
    foot();
    const c = clean ? MUTED : WHITE, y = PH - FOOT; const co = s.company ?? {};
    line(s.companyName, M, y + 17, W - 90, "semi", 8.5, clean ? INK : WHITE);
    line([co.address?.replace(/\s*\n\s*/g, ", "), co.phone, co.email, co.website, co.taxId ? `Tax ID ${co.taxId}` : null].filter(Boolean).join("  |  ") || (meta.preview ? s.ref : `${s.ref}  |  ${meta.ref} v${meta.version}`), M, y + 31, W - 90, "body", 7.5, c);
    line(`Page ${i + 1 - first} of ${range.count - first}`, PW - M - 80, y + 17, 80, "semi", 8, c, "right"); line(meta.preview ? (word?.approved ? " " : "Preview") : `v${meta.version}`, PW - M - 80, y + 31, 80, "body", 7, c, "right");
    if (note && block && i === first) note.foot = block; block = null;
  }
  doc.end();
  return done;
}

export type { PdfDesign };
