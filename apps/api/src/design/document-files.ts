import { join } from "path";
import JSZip from "jszip";
import PDFDocument from "pdfkit";
import { fillDocText, mixHex, pdfDesign, underWhite, type DocSection, type DocSpec, type PdfDesign } from "@sampbidx/core";
import { PAGE, pageArt } from "../documents/pdf";
import { imageSize } from "../documents/logo";
import type { Vars } from "./mail-data";
import { FACE, FACE_FILES, FACE_GROW, WIDE_FILES } from "../documents/faces";

/** A business document with all values in it, as a PDF or as a Word file that flows and can be edited. */
const FONTS = join(__dirname, "..", "..", "assets", "fonts");
const INK = "#1F2937", MUTED = "#6B7280", LINE = "#D7DCE3", WHITE = "#FFFFFF"; const { margin: M, slim: SLIM, foot: FOOT } = PAGE;

export function fillDoc(spec: DocSpec, vars: Vars, countries: string[][] = []): DocSpec {
  const f = (s: string) => fillDocText(s, vars).trim(); const hasRow = (r: string[]) => r.some((c) => c.trim());
  return { ...spec, title: f(spec.title), subtitle: f(spec.subtitle), number: f(spec.number), footer: f(spec.footer), sections: spec.sections.map((s): DocSection => {
    switch (s.kind) {
      case "facts": return { ...s, rows: s.rows.map(([a, b]) => [f(a), f(b)] as [string, string]) };
      case "table": return { ...s, head: s.head.map(f), rows: s.source === "countries" && countries.length ? countries.map((r) => s.head.map((_, i) => r[i] ?? "")) : s.rows.map((r) => r.map(f)).filter((r, _, all) => hasRow(r) || !all.some(hasRow)) };
      case "list": return { ...s, items: s.items.map(f).filter(Boolean) };
      case "terms": return { ...s, title: f(s.title), items: s.items.map(f).filter(Boolean) };
      case "form": return { ...s, title: f(s.title), fields: s.fields.map(f) };
      case "signatures": return { ...s, left: f(s.left), right: f(s.right) };
      case "break": return s;
      default: return { ...s, text: f(s.text) };
    }
  }) };
}
function designOf(s: DocSpec): PdfDesign { const d = pdfDesign(s.design); if (!s.accent) return d; const from = underWhite(s.accent, 4.6); return d.shape === "clean" ? { ...d, accent: from } : { ...d, from, to: mixHex(from, "#000000", 0.25), tint: mixHex(from, "#FFFFFF", 0.93) }; }

export async function docPdf(spec: DocSpec, o: { company: string; logo: Buffer | null }): Promise<Buffer> {
  const d = designOf(spec); const clean = d.shape === "clean"; const z = spec.size; const head = clean ? 118 : 150;
  const doc = new PDFDocument({ size: "A4", margins: { top: SLIM + 22, bottom: FOOT + 18, left: M, right: M }, bufferPages: true, info: { Title: spec.title, Author: o.company } });
  const files = { ...FACE_FILES, bodyWide: WIDE_FILES.body, semiWide: WIDE_FILES.semi, boldWide: WIDE_FILES.bold }; for (const [k, f] of Object.entries(files)) doc.registerFont(k, join(FONTS, f));
  const chunks: Buffer[] = []; doc.on("data", (c: Buffer) => chunks.push(c)); const done = new Promise<Buffer>((r) => doc.on("end", () => r(Buffer.concat(chunks))));
  const PW = doc.page.width, PH = doc.page.height, W = PW - 2 * M; const known = new Map<string, boolean>();
  // Source Sans 3 has no letters of many scripts; those texts use DejaVu.
  const font = (w: "body" | "semi" | "bold", size: number, t = "") => { const wide = spec.font === "dejavu" || [...t].some((c) => { if (c.codePointAt(0)! < 127) return false; if (!known.has(c)) { doc.font("body"); known.set(c, (doc as unknown as { _font: { font: { hasGlyphForCodePoint(n: number): boolean } } })._font.font.hasGlyphForCodePoint(c.codePointAt(0)!)); } return !known.get(c); }); return doc.font(wide ? `${w}Wide` : w).fontSize(wide ? size : size * FACE_GROW); };
  const bottom = () => PH - FOOT - 20; const ensure = (h: number) => { if (doc.y + h > bottom()) doc.addPage(); }; const { top, foot } = pageArt(doc, d); const ink = clean ? "#111827" : d.from;
  const para = (t: string, x = M, w = W, color = INK) => { if (t) font("body", z, t).fillColor(color).text(t, x, doc.y, { width: w, lineGap: 2.5 }); };
  doc.y = head + 20; doc.x = M;
  for (const s of spec.sections) switch (s.kind) {
    case "heading": if (!s.text) break; ensure(z * 6); doc.y += 6; if (!clean) doc.roundedRect(M, doc.y + 2, 4, z + 5, 2).fill(d.accent); font("semi", z + 3, s.text).fillColor(ink).text(s.text, M + (clean ? 0 : 11), doc.y, { width: W - 11 }); doc.x = M; doc.y += 5; break;
    case "text": if (s.text) { ensure(z * 2.6); para(s.text); doc.y += 8; } break;
    case "note": { if (!s.text) break; const h = font("body", z, s.text).heightOfString(s.text, { width: W - 30, lineGap: 2.5 }) + 18; ensure(h + 6); const y = doc.y; doc.roundedRect(M, y, W, h, 7).fill(clean ? "#F3F4F6" : d.tint); doc.roundedRect(M, y, 4, h, 2).fill(d.accent); font("body", z, s.text).fillColor(INK).text(s.text, M + 17, y + 9, { width: W - 30, lineGap: 2.5 }); doc.x = M; doc.y = y + h + 10; break; }
    case "facts": for (const [k, v] of s.rows) { if (!k && !v) continue; const h = Math.max(font("body", z - 0.5, v).heightOfString(v || " ", { width: W - 176 }), font("semi", z - 0.5, k).heightOfString(k || " ", { width: 146 })) + 9; ensure(h); const y = doc.y; doc.rect(M, y, 160, h).fill(clean ? "#F8F9FB" : d.tint); font("semi", z - 0.5, k).fillColor(MUTED).text(k, M + 8, y + 5, { width: 146 }); font("body", z - 0.5, v).fillColor(INK).text(v, M + 170, y + 5, { width: W - 176 }); doc.moveTo(M, y + h).lineTo(M + W, y + h).lineWidth(0.5).strokeColor(LINE).stroke(); doc.x = M; doc.y = y + h; } doc.y += 12; break;
    case "table": {
      const n = s.head.length; const need = s.head.map((h, i) => Math.min(220, Math.max(font("semi", z - 1, h).widthOfString(h), ...s.rows.map((r) => font("body", z - 1, r[i] ?? "").widthOfString(r[i] ?? ""))) + 18)); const sum = need.reduce((a, b) => a + b, 0); const widths = need.map((w) => (sum <= W ? w + (W - sum) / n : (w * W) / sum));
      const row = (c: string[], header: boolean, odd: boolean) => { const f = header ? "semi" : "body"; const h = Math.max(...c.map((v, i) => font(f, z - 1, v).heightOfString(v || " ", { width: widths[i] - 14 })), 11) + 11; if (doc.y + h > bottom()) { doc.addPage(); if (!header) row(s.head, true, false); } const y = doc.y; if (header) doc.roundedRect(M, y, W, h, clean ? 0 : 5).fill(clean ? "#111827" : d.from); else if (odd) doc.rect(M, y, W, h).fill(clean ? "#F8F9FB" : d.tint); let x = M; c.forEach((v, i) => { font(f, z - 1, v).fillColor(header ? WHITE : INK).text(v, x + 7, y + 5.5, { width: widths[i] - 14 }); x += widths[i]; }); if (!header) doc.moveTo(M, y + h).lineTo(M + W, y + h).lineWidth(0.5).strokeColor(LINE).stroke(); doc.x = M; doc.y = y + h; };
      ensure(60); row(s.head, true, false); s.rows.forEach((r, i) => row(s.head.map((_, k) => r[k] ?? ""), false, i % 2 === 1)); doc.y += 12; break;
    }
    case "list": case "terms": if (s.kind === "terms" && s.title) { ensure(z * 5); doc.y += 4; font("semi", z + 2, s.title).fillColor(ink).text(s.title, M, doc.y, { width: W }); doc.y += 4; }
      s.items.forEach((t, i) => { ensure(z * 2.4); const y = doc.y; if (clean) font("semi", z).fillColor(INK).text(`${i + 1}.`, M, y, { width: 18 }); else { doc.circle(M + 8, y + z * 0.72, 7.5).fill(d.from); font("semi", 7.5).fillColor(WHITE).text(String(i + 1), M, y + z * 0.72 - 5.4, { width: 16, align: "center" }); } doc.y = y; para(t, M + 24, W - 24); doc.x = M; doc.y += 5; }); doc.y += 6; break;
    case "form": if (s.title) { ensure(z * 6); doc.y += 4; font("semi", z + 1.5, s.title).fillColor(ink).text(s.title, M, doc.y, { width: W }); doc.y += 4; } for (const f of s.fields) { ensure(38); const y = doc.y; font("body", z - 1.5, f).fillColor(MUTED).text(f, M, y, { width: W }); doc.roundedRect(M, y + 13, W, 20, 4).lineWidth(0.8).strokeColor(LINE).stroke(); doc.x = M; doc.y = y + 39; } doc.y += 6; break;
    case "signatures": { ensure(96); const y = doc.y + 48, w = (W - 40) / 2; [s.left, s.right].forEach((t, i) => { if (!t) return; const x = M + i * (w + 40); doc.moveTo(x, y).lineTo(x + w, y).lineWidth(0.8).strokeColor("#6B7280").stroke(); font("body", z - 1, t).fillColor(MUTED).text(t, x, y + 5, { width: w }); font("body", z - 2).text("Name, date, signature", x, y + 19, { width: w }); }); doc.x = M; doc.y = y + 44; break; }
    case "break": if (doc.y > SLIM + 30) doc.addPage(); break;
  }
  const pages = doc.bufferedPageRange().count; const img = o.logo && spec.logo !== "none" ? (doc as unknown as { openImage(b: Buffer): { width: number; height: number } }).openImage(o.logo) : null; const on = clean ? "#111827" : WHITE;
  const one = (t: string, w: number, f: "semi" | "body" | "bold", size: number) => { let k = size; while (k > size * 0.6 && font(f, k, t).widthOfString(t) > w) k -= 0.5; let v = t; while (v.length > 1 && doc.widthOfString(v) > w) v = `${v.slice(0, -2)}…`; return v; };
  for (let i = 0; i < pages; i++) {
    // Below the margin pdfkit would start a new page, so the margin is taken away for the footer.
    doc.switchToPage(i); doc.page.margins.bottom = 0; const first = i === 0; top(first ? head : SLIM); foot(); const right = spec.logo === "right";
    if (first) {
      const lw = 150, lh = 40; if (img) { const pad = clean ? 0 : 6; const k = Math.min((lw - 2 * pad) / img.width, (lh - 2 * pad) / img.height, 1.5); const w = img.width * k, h = img.height * k; const x = right ? PW - M - w - 2 * pad : M; if (!clean) doc.roundedRect(x, 22, w + 2 * pad, lh, 7).fill(WHITE); doc.image(img as unknown as Buffer, x + pad, 22 + (lh - h) / 2, { width: w, height: h }); } else { const t = one(o.company, W * 0.6, "bold", 15); doc.fillColor(on).text(t, right ? PW - M - doc.widthOfString(t) : M, 32, { lineBreak: false }); }
      if (spec.number) { const t = one(spec.number, 180, "semi", 10); doc.fillColor(on).text(t, right ? M : PW - M - doc.widthOfString(t), 35, { lineBreak: false }); }
      const t = one(spec.title, W - 10, "bold", 20); doc.fillColor(on).text(t, M, spec.subtitle ? 72 : 80, { lineBreak: false }); if (spec.subtitle) { const v = one(spec.subtitle, W - 10, "body", 10.5); doc.fillColor(on).text(v, M, 100, { lineBreak: false }); }
    } else { const t = one(spec.title, W * 0.65, "semi", 10); doc.fillColor(on).text(t, M, 18, { lineBreak: false }); const v = one(spec.number || o.company, W * 0.3, "body", 9); doc.fillColor(on).text(v, PW - M - doc.widthOfString(v), 19, { lineBreak: false }); }
    const y = PH - FOOT + 27; const f = one(spec.footer || o.company, W - 90, "body", 8); doc.fillColor(clean ? MUTED : WHITE).text(f, M, y, { lineBreak: false }); if (spec.pages) { const n = `${i + 1} / ${pages}`; font("body", 8); doc.text(n, PW - M - doc.widthOfString(n), y, { lineBreak: false }); }
  }
  doc.end(); return done;
}

// ------------------------------------------------------------------ Word
const esc = (t: string) => t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const hex = (c: string) => c.replace("#", "").toUpperCase(); const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'; const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships", PKG = "http://schemas.openxmlformats.org/package/2006/relationships";
const NS = `xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="${REL}" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing"`;

export async function docWord(spec: DocSpec, o: { company: string; logo: Buffer | null }): Promise<Buffer> {
  const d = designOf(spec); const clean = d.shape === "clean"; const brand = clean ? "#111827" : d.from; const face = spec.font === "dejavu" ? "DejaVu Sans" : FACE; const W = 10320; const z = spec.size * (spec.font === "dejavu" ? 1 : FACE_GROW);
  const run = (t: string, r: { b?: boolean; size?: number; color?: string } = {}) => `<w:r><w:rPr>${r.b ? "<w:b/><w:bCs/>" : ""}<w:color w:val="${hex(r.color ?? INK)}"/><w:sz w:val="${Math.round((r.size ?? z) * 2)}"/><w:szCs w:val="${Math.round((r.size ?? z) * 2)}"/></w:rPr>${t.split(/\r?\n/).map((l) => `<w:t xml:space="preserve">${esc(l)}</w:t>`).join("<w:br/>")}</w:r>`;
  const p = (inner: string, more = "", after = 120) => `<w:p><w:pPr>${more}<w:spacing w:before="0" w:after="${after}" w:line="276" w:lineRule="auto"/></w:pPr>${inner}</w:p>`; const right = '<w:jc w:val="right"/>';
  const cell = (w: number, inner: string, fill?: string, borders = "") => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${borders}${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${hex(fill)}"/>` : ""}<w:tcMar><w:top w:w="80" w:type="dxa"/><w:left w:w="140" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="140" w:type="dxa"/></w:tcMar></w:tcPr>${inner}</w:tc>`;
  const table = (widths: number[], rows: string[], lines = true) => `<w:tbl><w:tblPr><w:tblW w:w="${W}" w:type="dxa"/>${lines ? `<w:tblBorders><w:bottom w:val="single" w:sz="4" w:color="${hex(LINE)}"/><w:insideH w:val="single" w:sz="4" w:color="${hex(LINE)}"/></w:tblBorders>` : ""}<w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join("")}</w:tblGrid>${rows.join("")}</w:tbl>${p("", "", 60)}`;
  const tr = (cells: string, header = false) => `<w:tr><w:trPr><w:cantSplit/>${header ? "<w:tblHeader/>" : ""}</w:trPr>${cells}</w:tr>`; const heading = (t: string, size = z + 3) => `<w:p><w:pPr><w:pStyle w:val="Heading1"/><w:keepNext/><w:spacing w:before="200" w:after="100"/></w:pPr>${run(t, { b: true, size, color: brand })}</w:p>`;
  const zip = new JSZip(); const size = o.logo && spec.logo !== "none" ? imageSize(o.logo) : null; const k = size ? Math.min(150 / size.width, 40 / size.height, 1.5) : 0;
  const pic = size ? `<w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${Math.round(size.width * k * 12700)}" cy="${Math.round(size.height * k * 12700)}"/><wp:docPr id="1" name="Logo" descr="${esc(o.company)}"/><a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="1" name="Logo"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdLogo"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${Math.round(size.width * k * 12700)}" cy="${Math.round(size.height * k * 12700)}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>` : run(o.company, { b: true, size: 14, color: brand });
  const out: string[] = []; const a = cell(W / 2, p(pic, spec.logo === "right" ? right : "", 0)), b = cell(W / 2, p(run(spec.number, { b: true, color: MUTED }), spec.logo === "right" ? "" : right, 0)); out.push(table([W / 2, W / 2], [tr(spec.logo === "right" ? b + a : a + b)], false));
  out.push(table([W], [tr(cell(W, p(run(spec.title, { b: true, size: 20, color: clean ? "#111827" : WHITE }), "", spec.subtitle ? 40 : 0) + (spec.subtitle ? p(run(spec.subtitle, { size: 10.5, color: clean ? MUTED : WHITE }), "", 0) : ""), clean ? undefined : d.from, `<w:tcBorders><w:bottom w:val="single" w:sz="24" w:color="${hex(d.accent)}"/></w:tcBorders>`))], false));
  for (const s of spec.sections) switch (s.kind) {
    case "heading": if (s.text) out.push(heading(s.text)); break; case "text": if (s.text) out.push(p(run(s.text), "", 160)); break;
    case "note": if (s.text) out.push(table([W], [tr(cell(W, p(run(s.text), "", 0), clean ? "#F3F4F6" : d.tint, `<w:tcBorders><w:left w:val="single" w:sz="36" w:color="${hex(d.accent)}"/></w:tcBorders>`))], false)); break;
    case "facts": { const r = s.rows.filter(([x, y]) => x || y); if (r.length) out.push(table([3000, W - 3000], r.map(([x, y]) => tr(cell(3000, p(run(x, { b: true, color: MUTED, size: z - 0.5 }), "", 0), clean ? "#F8F9FB" : d.tint) + cell(W - 3000, p(run(y, { size: z - 0.5 }), "", 0)))))); break; }
    case "table": { const w = Math.floor(W / s.head.length); out.push(table(s.head.map(() => w), [tr(s.head.map((h) => cell(w, p(run(h, { b: true, color: WHITE, size: z - 1 }), "", 0), brand)).join(""), true), ...s.rows.map((r, i) => tr(s.head.map((_, n) => cell(w, p(run(r[n] ?? "", { size: z - 1 }), "", 0), i % 2 ? (clean ? "#F8F9FB" : d.tint) : undefined)).join("")))])); break; }
    case "list": case "terms": if (s.kind === "terms" && s.title) out.push(heading(s.title, z + 2)); s.items.forEach((t, i) => out.push(p(`${run(`${i + 1}.`, { b: true, color: brand })}<w:r><w:tab/></w:r>${run(t)}`, '<w:tabs><w:tab w:val="left" w:pos="480"/></w:tabs><w:ind w:left="480" w:hanging="480"/>'))); break;
    case "form": if (s.title) out.push(heading(s.title, z + 1.5)); if (s.fields.length) out.push(table([3600, W - 3600], s.fields.map((f) => tr(cell(3600, p(run(f, { color: MUTED, size: z - 1 }), "", 0)) + cell(W - 3600, p("", "", 0)))))); break;
    case "signatures": { const line = `<w:tcBorders><w:top w:val="single" w:sz="6" w:color="6B7280"/></w:tcBorders>`; const side = (t: string) => cell(4860, t ? p(run(t, { size: z - 1, color: MUTED }), "", 0) + p(run("Name, date, signature", { size: z - 2, color: MUTED }), "", 0) : p("", "", 0), undefined, t ? line : ""); out.push(p("", "", 700), table([4860, 600, 4860], [tr(side(s.left) + cell(600, p("", "", 0)) + side(s.right))], false)); break; }
    case "break": out.push('<w:p><w:r><w:br w:type="page"/></w:r></w:p>'); break;
  }
  const field = (c: string) => `<w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:instrText xml:space="preserve"> ${c} </w:instrText></w:r><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:t>1</w:t></w:r><w:r><w:rPr><w:sz w:val="16"/></w:rPr><w:fldChar w:fldCharType="end"/></w:r>`;
  const put = (n: string, v: string | Buffer) => zip.file(n, v, { createFolders: false }); const type = "application/vnd.openxmlformats-officedocument.wordprocessingml";
  put("[Content_Types].xml", `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="${type}.document.main+xml"/><Override PartName="/word/footer1.xml" ContentType="${type}.footer+xml"/><Override PartName="/word/styles.xml" ContentType="${type}.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
  put("_rels/.rels", `${XML}<Relationships xmlns="${PKG}"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="${PKG}/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
  put("docProps/core.xml", `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(spec.title)}</dc:title><dc:creator>${esc(o.company)}</dc:creator></cp:coreProperties>`);
  const ext = size?.mime === "image/png" ? "png" : "jpg"; if (size) put(`word/media/logo.${ext}`, o.logo!);
  put("word/_rels/document.xml.rels", `${XML}<Relationships xmlns="${PKG}"><Relationship Id="rIdS" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rIdF" Type="${REL}/footer" Target="footer1.xml"/>${size ? `<Relationship Id="rIdLogo" Type="${REL}/image" Target="media/logo.${ext}"/>` : ""}</Relationships>`);
  put("word/styles.xml", `${XML}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${face}" w:hAnsi="${face}" w:cs="${face}" w:eastAsia="${face}"/><w:sz w:val="${z * 2}"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="0"/></w:pPr></w:style></w:styles>`);
  put("word/footer1.xml", `${XML}<w:ftr ${NS}><w:p><w:pPr><w:pBdr><w:top w:val="single" w:sz="8" w:space="6" w:color="${hex(d.accent)}"/></w:pBdr><w:tabs><w:tab w:val="right" w:pos="${W}"/></w:tabs></w:pPr>${run(spec.footer || o.company, { size: 8, color: MUTED })}${spec.pages ? `<w:r><w:tab/></w:r>${field("PAGE")}${run(" / ", { size: 8 })}${field("NUMPAGES")}` : ""}</w:p></w:ftr>`);
  put("word/document.xml", `${XML}<w:document ${NS}><w:body>${out.join("")}<w:sectPr><w:footerReference w:type="default" r:id="rIdF"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="720" w:right="793" w:bottom="900" w:left="793" w:header="400" w:footer="400" w:gutter="0"/></w:sectPr></w:body></w:document>`);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
