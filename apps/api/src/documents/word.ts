import { createHash } from "crypto";
import { readFile } from "fs/promises";
import { join } from "path";
import JSZip from "jszip";
import { pdfDesign } from "@sampbidx/core";
import { PAGE } from "./pdf";
import { FACE, FACE_FILES, FACE_GROW, FACE_SEMI } from "./faces";

/**
 * Word version of a quotation. The PDF is drawn first and writes down the place and size of everything on its pages;
 * this file turns that list into a Word document with the same page breaks, column widths and line heights.
 * Headings, texts and tables are real Word text and can be edited; cards and the cost summary are text boxes.
 * All measures are points, as in the PDF.
 */
type Weight = "body" | "semi" | "bold"; type Align = "left" | "right" | "center";
export interface WordText { x: number; y: number; w: number; h: number; text: string; weight: Weight; size: number; color: string; align: Align; /** Height of one line */ lead: number; wrap: boolean }
export interface WordShape { x: number; y: number; w: number; h: number; r: number; /** One colour, or two for a gradient */ fill?: string | [string, string]; corner?: boolean; stroke?: string; width?: number }
export interface WordImage { x: number; y: number; w: number; h: number; data: Buffer; name: string }
export interface WordBlock { texts: WordText[]; shapes: WordShape[]; images: WordImage[] }
interface Cell { text: string; weight: Weight; size: number; color: string; align: Align; lead: number; fill?: string }
export interface WordRow { h: number; header: boolean; cells: Cell[]; /** Space above and below the text */ pad?: number; fill: string | [string, string] | null; line: { color: string; width: number } | null }
interface Paragraph { text: string; weight: Weight; size: number; color: string; lead: number }
type Place = { page: number; y: number; end: number };
export type WordPiece = Place & (
  | { kind: "block"; block: WordBlock }
  | { kind: "heading"; text: string; indent: number; size: number; color: string; lead: number; shapes: WordShape[] }
  | { kind: "text"; endPage: number; indent?: number; number?: { text: string; size: number; fill: string }; paragraphs: Paragraph[] }
  | { kind: "table"; id: number; widths: number[]; rows: WordRow[] });
export interface WordLayout { pieces: WordPiece[]; first: WordBlock; next: WordBlock | null; foot: WordBlock; /** The figures are approved, so the pages are not marked as a preview */ approved: boolean }
export const wordLayout = (approved: boolean): WordLayout => { const none = (): WordBlock => ({ texts: [], shapes: [], images: [] }); return { pieces: [], first: none(), next: null, foot: none(), approved }; };

const ASSETS = join(__dirname, "..", "..", "assets");
const PW = 595.28, PH = 841.89, M = PAGE.margin, TOP = PAGE.slim + 24;
/** Word breaks lines a little differently. The page is this much longer than in the PDF, so that a line more does not start a new page. */
const SPARE = 14;
const esc = (t: string) => t.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff]/g, "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const tw = (pt: number) => Math.round(pt * 20);
const emu = (pt: number) => Math.round(pt * 12700);
const hex = (c: string) => c.replace("#", "").toUpperCase();
const mix = (a: string, b: string, k: number) => [1, 3, 5].map((i) => Math.round(parseInt(a.slice(i, i + 2), 16) * (1 - k) + parseInt(b.slice(i, i + 2), 16) * k).toString(16).padStart(2, "0")).join("").toUpperCase();

/** With a fixed line height Word sets text a little lower in the line than the PDF does; it is raised by the difference. */
const runProps = (weight: Weight, size: number, color: string, lead: number) => { const f = weight === "semi" ? FACE_SEMI : FACE; return `<w:rPr><w:rFonts w:ascii="${f}" w:hAnsi="${f}" w:cs="${f}" w:eastAsia="${f}"/>${weight === "bold" ? "<w:b/><w:bCs/>" : ""}<w:color w:val="${hex(color)}"/><w:position w:val="${Math.round(lead * 0.19)}"/><w:sz w:val="${Math.round(size * 2 * FACE_GROW)}"/><w:szCs w:val="${Math.round(size * 2 * FACE_GROW)}"/></w:rPr>`; };
const run = (text: string, weight: Weight, size: number, color: string, lead: number) => { const p = runProps(weight, size, color, lead); return `<w:r>${p}${text.split(/\r?\n/).map((l) => `<w:t xml:space="preserve">${esc(l)}</w:t>`).join("<w:br/>")}</w:r>`; };
const field = (code: string, shown: string, p: string) => `<w:r>${p}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${p}<w:instrText xml:space="preserve"> ${code} </w:instrText></w:r><w:r>${p}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${p}<w:t>${shown}</w:t></w:r><w:r>${p}<w:fldChar w:fldCharType="end"/></w:r>`;
const exact = (lead: number, more = "") => `<w:spacing w:before="0" w:after="0" w:line="${Math.max(20, tw(lead))}" w:lineRule="exact"/>${more}`;
/** An empty line of a given height: Word keeps no other distance between a table and what follows. */
const gap = (h: number, more = "") => `<w:p><w:pPr>${more}${exact(h)}<w:rPr><w:sz w:val="2"/></w:rPr></w:pPr></w:p>`;

/** The parts of a .docx that hold drawings each have their own list of pictures. */
class Part {
  rels: string[] = [];
  constructor(private file: Files) {}
  image(data: Buffer) { const target = this.file.media(data); const id = `rId${this.rels.length + 1}`; this.rels.push(`<Relationship Id="${id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="${target}"/>`); return id; }
  id() { return this.file.next(); }
}
class Files {
  private n = 0; private known = new Map<string, string>(); constructor(private zip: JSZip) {}
  next() { return ++this.n; }
  media(data: Buffer) {
    const key = createHash("sha1").update(data).digest("hex"); const had = this.known.get(key); if (had) return had;
    const name = `media/image${this.known.size + 1}.${data[0] === 0xff ? "jpg" : "png"}`; this.zip.file(`word/${name}`, data); this.known.set(key, name); return name;
  }
}

/** Places something on the page. `from` is the top of the paragraph that carries it; without it the place counts from the top of the page. */
const anchor = (o: { x: number; y: number; w: number; h: number }, from: number | null, behind: boolean, id: number, name: string, graphic: string) =>
  `<wp:anchor distT="0" distB="0" distL="0" distR="0" simplePos="0" relativeHeight="${id + (behind ? 0 : 5000)}" behindDoc="${behind ? 1 : 0}" locked="0" layoutInCell="1" allowOverlap="1"><wp:simplePos x="0" y="0"/><wp:positionH relativeFrom="page"><wp:posOffset>${emu(o.x)}</wp:posOffset></wp:positionH><wp:positionV relativeFrom="${from === null ? "page" : "paragraph"}"><wp:posOffset>${emu(o.y - (from ?? 0))}</wp:posOffset></wp:positionV><wp:extent cx="${emu(o.w)}" cy="${emu(o.h)}"/><wp:effectExtent l="0" t="0" r="0" b="0"/><wp:wrapNone/><wp:docPr id="${id}" name="${esc(name)} ${id}"/><wp:cNvGraphicFramePr/>${graphic}</wp:anchor>`;
const shapeXml = (geometry: string, paint: string, text: string | null) => `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.microsoft.com/office/word/2010/wordprocessingShape"><wps:wsp><wps:cNvSpPr${text === null ? "" : ' txBox="1"'}/><wps:spPr>${geometry}${paint}</wps:spPr>${text === null ? "" : `<wps:txbx><w:txbxContent>${text}</w:txbxContent></wps:txbx>`}<wps:bodyPr wrap="square" lIns="0" tIns="0" rIns="0" bIns="0" anchor="t"><a:noAutofit/></wps:bodyPr></wps:wsp></a:graphicData></a:graphic>`;
const drawn = (xml: string) => `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing>${xml}</w:drawing></mc:Choice></mc:AlternateContent></w:r>`;
const box = (o: { w: number; h: number }, preset: string, adjust = "") => `<a:xfrm><a:off x="0" y="0"/><a:ext cx="${emu(o.w)}" cy="${emu(o.h)}"/></a:xfrm><a:prstGeom prst="${preset}"><a:avLst>${adjust}</a:avLst></a:prstGeom>`;

function shape(s: WordShape, from: number | null, part: Part) {
  const r = Math.min(s.r / Math.min(s.w, s.h), 0.5); const round = r >= 0.499 && Math.abs(s.w - s.h) < 0.1 ? box(s, "ellipse") : r > 0 ? box(s, "roundRect", `<a:gd name="adj" fmla="val ${Math.round(r * 100000)}"/>`) : box(s, "rect");
  const fill = !s.fill ? "<a:noFill/>" : typeof s.fill === "string" ? `<a:solidFill><a:srgbClr val="${hex(s.fill)}"/></a:solidFill>` : `<a:gradFill rotWithShape="1"><a:gsLst><a:gs pos="0"><a:srgbClr val="${hex(s.fill[0])}"/></a:gs><a:gs pos="100000"><a:srgbClr val="${hex(s.fill[1])}"/></a:gs></a:gsLst><a:lin ang="${s.corner ? Math.round((Math.atan2(s.h, s.w) * 180) / Math.PI * 60000) : 0}" scaled="0"/></a:gradFill>`;
  const line = s.stroke ? `<a:ln w="${emu(s.width ?? 1)}"><a:solidFill><a:srgbClr val="${hex(s.stroke)}"/></a:solidFill></a:ln>` : "<a:ln><a:noFill/></a:ln>";
  return drawn(anchor(s, from, true, part.id(), "Shape", shapeXml(round, fill + line, null)));
}
function picture(i: WordImage, from: number | null, part: Part) {
  const rel = part.image(i.data), id = part.id();
  return `<w:r><w:drawing>${anchor(i, from, true, id, i.name, `<a:graphic xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:nvPicPr><pic:cNvPr id="${id}" name="${esc(i.name)}"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rel}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr>${box(i, "rect")}</pic:spPr></pic:pic></a:graphicData></a:graphic>`)}</w:drawing></w:r>`;
}
/** Texts that stand below each other become one text box, so that a card is not a heap of single lines. */
function textBoxes(texts: WordText[], from: number | null, part: Part) {
  const groups = new Map<string, WordText[]>(); for (const t of texts) { const k = `${Math.round(t.align === "right" ? t.x + t.w : t.x)}:${t.align}`; groups.set(k, [...(groups.get(k) ?? []), t]); }
  return [...groups.values()].map((g) => {
    const list = [...g].sort((a, b) => a.y - b.y); const y = list[0].y, w = Math.max(...list.map((t) => t.w)), right = list[0].align === "right" ? list[0].x + list[0].w : 0; let at = y;
    const body = list.map((t) => {
      const before = Math.max(0, t.y - at); at = Math.max(at, t.y) + (t.wrap ? Math.max(t.h, t.lead) : t.lead); const page = /^Page (\d+) of (\d+)$/.exec(t.text); const p = runProps(t.weight, t.size, t.color, page ? 0 : t.lead);
      // A line that ran over its place in the PDF has less room than the box: the rest is kept free on the other side.
      const spare = w - t.w; const ind = spare > 0.5 && t.wrap ? `<w:ind w:right="${tw(spare)}"/>` : "";
      return `<w:p><w:pPr><w:spacing w:before="${tw(before)}" w:after="0" w:line="${tw(t.lead)}" w:lineRule="exact"/>${ind}<w:jc w:val="${t.align}"/></w:pPr>${page ? `<w:r>${p}<w:t xml:space="preserve">Page </w:t></w:r>${field("PAGE", page[1], p)}<w:r>${p}<w:t xml:space="preserve"> of </w:t></w:r>${field("NUMPAGES", page[2], p)}` : run(t.text, t.weight, t.size, t.color, t.lead)}</w:p>`;
    }).join("");
    // Two points more than in the PDF, because Word rounds the width of letters.
    const o = { x: right ? right - w - 2 : list[0].x - (list[0].align === "center" ? 1 : 0), y, w: w + 2, h: at - y + 2 };
    return drawn(anchor(o, from, false, part.id(), "Text", shapeXml(box(o, "rect"), "<a:noFill/><a:ln><a:noFill/></a:ln>", body)));
  }).join("");
}
const blockXml = (b: WordBlock, from: number | null, part: Part) => b.shapes.map((s) => shape(s, from, part)).join("") + b.images.map((i) => picture(i, from, part)).join("") + textBoxes(b.texts, from, part);

function tableXml(t: Extract<WordPiece, { kind: "table" }>) {
  const w = t.widths.map(tw), sum = w.reduce((a, b) => a + b, 0); const all = t.widths.reduce((a, b) => a + b, 0);
  const rows = t.rows.map((r) => {
    let x = 0; const pad = r.pad ?? 5.5;
    const cells = r.cells.map((c, i) => {
      const mid = (x + t.widths[i] / 2) / all; x += t.widths[i]; const fill = c.fill ? hex(c.fill) : !r.fill ? null : typeof r.fill === "string" ? hex(r.fill) : mix(r.fill[0], r.fill[1], mid);
      return `<w:tc><w:tcPr><w:tcW w:w="${w[i]}" w:type="dxa"/>${r.line ? `<w:tcBorders><w:bottom w:val="single" w:sz="${Math.max(2, Math.round(r.line.width * 8))}" w:space="0" w:color="${hex(r.line.color)}"/></w:tcBorders>` : ""}${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ""}<w:tcMar><w:top w:w="${tw(pad)}" w:type="dxa"/><w:left w:w="${tw(7)}" w:type="dxa"/><w:bottom w:w="${tw(pad - 1)}" w:type="dxa"/><w:right w:w="${tw(5)}" w:type="dxa"/></w:tcMar></w:tcPr><w:p><w:pPr>${exact(c.lead)}<w:jc w:val="${c.align}"/></w:pPr>${run(c.text, c.weight, c.size, c.color, c.lead)}</w:p></w:tc>`;
    }).join("");
    return `<w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="${tw(r.h)}" w:hRule="atLeast"/>${r.header ? "<w:tblHeader/>" : ""}</w:trPr>${cells}</w:tr>`;
  }).join("");
  return `<w:tbl><w:tblPr><w:tblW w:w="${sum}" w:type="dxa"/><w:tblInd w:w="0" w:type="dxa"/><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="0" w:type="dxa"/><w:right w:w="0" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid>${w.map((v) => `<w:gridCol w:w="${v}"/>`).join("")}</w:tblGrid>${rows}</w:tbl>`;
}

const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:w14="http://schemas.microsoft.com/office/word/2010/wordml" mc:Ignorable="w14"';
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

/** Fonts travel inside the file, scrambled with a key as the format asks for, so that the text looks the same on computers without them. */
const FONTS = [[FACE, "embedRegular", FACE_FILES.body], [FACE, "embedBold", FACE_FILES.bold], [FACE_SEMI, "embedRegular", FACE_FILES.semi]] as const;
async function fonts(zip: JSZip) {
  const made = await Promise.all(FONTS.map(async ([family, use, file], i) => {
    const data = Buffer.from(await readFile(join(ASSETS, "fonts", file))); const key = createHash("md5").update(file).digest(); const guid = key.toString("hex").toUpperCase();
    for (let n = 0; n < 32; n++) data[n] ^= key[15 - (n % 16)];
    zip.file(`word/fonts/font${i + 1}.odttf`, data);
    return { family, xml: `<w:${use} r:id="rId${i + 1}" w:fontKey="{${guid.slice(0, 8)}-${guid.slice(8, 12)}-${guid.slice(12, 16)}-${guid.slice(16, 20)}-${guid.slice(20)}}"/>` };
  }));
  zip.file("word/fontTable.xml", `${XML}<w:fonts ${NS}>${[...new Set(made.map((m) => m.family))].map((f) => `<w:font w:name="${f}"><w:charset w:val="00"/><w:family w:val="auto"/><w:pitch w:val="variable"/>${made.filter((m) => m.family === f).map((m) => m.xml).join("")}</w:font>`).join("")}</w:fonts>`);
  zip.file("word/_rels/fontTable.xml.rels", `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${made.map((_, i) => `<Relationship Id="rId${i + 1}" Type="${REL}/font" Target="fonts/font${i + 1}.odttf"/>`).join("")}</Relationships>`);
}

export async function writeWord(l: WordLayout, o: { theme: string; title: string; author: string }): Promise<Buffer> {
  const zip = new JSZip(); // Entries for folders keep some services from opening the file.
  const plain = zip.file.bind(zip) as (n: string, d: string | Buffer, o: object) => JSZip; zip.file = ((n: string, d: string | Buffer) => plain(n, d, { createFolders: false })) as typeof zip.file;
  const files = new Files(zip); const theme = pdfDesign(o.theme).key;
  const art = (part: string) => readFile(join(ASSETS, "word", `${theme}-${part}.jpg`));
  const margins = async (file: string, tag: "hdr" | "ftr", b: WordBlock, back: Buffer, at: { y: number; h: number }) => {
    const part = new Part(files); const body = picture({ x: 0, y: at.y, w: PW, h: at.h, data: back, name: "Background" }, null, part) + blockXml(b, null, part);
    zip.file(`word/${file}.xml`, `${XML}<w:${tag} ${NS}><w:p><w:pPr>${exact(1)}</w:pPr>${body}</w:p></w:${tag}>`);
    zip.file(`word/_rels/${file}.xml.rels`, `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${part.rels.join("")}</Relationships>`);
  };
  const [first, next, foot] = await Promise.all([art("first"), art("next"), art("foot")]);
  await margins("header1", "hdr", l.first, first, { y: 0, h: ART.first }); await margins("header2", "hdr", l.next ?? { texts: [], shapes: [], images: [] }, next, { y: 0, h: ART.next });
  await margins("footer1", "ftr", l.foot, foot, { y: PH - ART.foot, h: ART.foot });

  // `at` is where Word stands on the page after what has been written, so that every distance can be filled up exactly.
  const main = new Part(files); const out: string[] = []; let page = 0, at = TOP;
  for (const p of l.pieces) {
    if (p.page > page) { out.push(gap(1, "<w:pageBreakBefore/>")); page = p.page; at = TOP + 1; }
    const space = p.y - at; const previous = out[out.length - 1] ?? "";
    if (space >= 1) { out.push(gap(space, p.kind === "heading" ? "<w:keepNext/>" : "")); at = p.y; } else if (p.kind === "table" && previous.endsWith("</w:tbl>")) { out.push(gap(1)); at += 1; }
    if (p.kind === "table") out.push(tableXml(p));
    else if (p.kind === "block") out.push(`<w:p><w:pPr>${exact(p.end - p.y)}</w:pPr>${blockXml(p.block, p.y, main)}</w:p>`);
    else if (p.kind === "heading") out.push(`<w:p><w:pPr><w:pStyle w:val="Heading1"/><w:keepNext/><w:spacing w:before="0" w:after="${tw(p.end - p.y - p.lead)}" w:line="${tw(p.lead)}" w:lineRule="exact"/><w:ind w:left="${tw(p.indent)}"/></w:pPr>${p.shapes.map((s) => shape(s, p.y, main)).join("")}${run(p.text, "semi", p.size, p.color, p.lead)}</w:p>`);
    else p.paragraphs.forEach((x, i) => {
      const n = i === 0 ? p.number : undefined; const left = tw(p.indent ?? 0);
      out.push(`<w:p><w:pPr>${n ? `<w:keepNext/><w:tabs><w:tab w:val="center" w:pos="${tw(8)}"/><w:tab w:val="left" w:pos="${left}"/></w:tabs>` : ""}${exact(x.lead, `<w:ind w:left="${left}"${n ? ` w:hanging="${left}"` : ""}/>`)}</w:pPr>${n ? `${shape({ x: M, y: p.y, w: 16, h: 16, r: 8, fill: n.fill }, p.y, main)}<w:r><w:tab/></w:r>${run(n.text, "semi", n.size, "#FFFFFF", 5)}<w:r><w:tab/></w:r>` : ""}${run(x.text, x.weight, x.size, x.color, x.lead)}</w:p>`);
    });
    at = p.end; if (p.kind === "text" && p.endPage > page) page = p.endPage;
  }
  const section = `<w:sectPr><w:headerReference w:type="first" r:id="rIdH1"/><w:headerReference w:type="default" r:id="rIdH2"/><w:footerReference w:type="first" r:id="rIdF1"/><w:footerReference w:type="default" r:id="rIdF1"/><w:pgSz w:w="${tw(PW)}" w:h="${tw(PH)}"/><w:pgMar w:top="${tw(TOP)}" w:right="${tw(M)}" w:bottom="${tw(PAGE.foot + 18 - SPARE)}" w:left="${tw(M)}" w:header="200" w:footer="200" w:gutter="0"/><w:titlePg/></w:sectPr>`;
  zip.file("word/document.xml", `${XML}<w:document ${NS}><w:body>${out.join("")}${gap(1)}${section}</w:body></w:document>`);
  zip.file("word/_rels/document.xml.rels", `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${main.rels.join("")}<Relationship Id="rIdH1" Type="${REL}/header" Target="header1.xml"/><Relationship Id="rIdH2" Type="${REL}/header" Target="header2.xml"/><Relationship Id="rIdF1" Type="${REL}/footer" Target="footer1.xml"/><Relationship Id="rIdS" Type="${REL}/styles" Target="styles.xml"/><Relationship Id="rIdT" Type="${REL}/settings" Target="settings.xml"/><Relationship Id="rIdFt" Type="${REL}/fontTable" Target="fontTable.xml"/></Relationships>`);
  zip.file("word/styles.xml", `${XML}<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="${FACE}" w:hAnsi="${FACE}" w:cs="${FACE}" w:eastAsia="${FACE}"/><w:sz w:val="19"/><w:szCs w:val="19"/><w:lang w:val="en-US"/></w:rPr></w:rPrDefault></w:docDefaults><w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:outlineLvl w:val="0"/></w:pPr></w:style></w:styles>`);
  zip.file("word/settings.xml", `${XML}<w:settings ${NS}><w:embedTrueTypeFonts/><w:defaultTabStop w:val="720"/><w:characterSpacingControl w:val="doNotCompress"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat></w:settings>`);
  await fonts(zip);
  zip.file("docProps/core.xml", `${XML}<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>${esc(o.title)}</dc:title><dc:creator>${esc(o.author)}</dc:creator></cp:coreProperties>`);
  zip.file("_rels/.rels", `${XML}<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`);
  const type = "application/vnd.openxmlformats-officedocument.wordprocessingml";
  zip.file("[Content_Types].xml", `${XML}<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="png" ContentType="image/png"/><Default Extension="jpg" ContentType="image/jpeg"/><Default Extension="odttf" ContentType="application/vnd.openxmlformats-officedocument.obfuscatedFont"/><Override PartName="/word/document.xml" ContentType="${type}.document.main+xml"/>${["header1", "header2"].map((h) => `<Override PartName="/word/${h}.xml" ContentType="${type}.header+xml"/>`).join("")}<Override PartName="/word/footer1.xml" ContentType="${type}.footer+xml"/><Override PartName="/word/styles.xml" ContentType="${type}.styles+xml"/><Override PartName="/word/settings.xml" ContentType="${type}.settings+xml"/><Override PartName="/word/fontTable.xml" ContentType="${type}.fontTable+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`);
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
/** Heights of the pictures behind the header of the first page, of the other pages, and behind the footer. */
export const ART = { first: 204, next: 82, foot: 76 };
