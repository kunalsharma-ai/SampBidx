import { join } from "path";
import PDFDocument from "pdfkit";
import { TERMS_NOT_SIGNED, pdfDesign, type CompanyDetails, type PdfDesign, type TermsSettings } from "@sampbidx/core";
import { PAGE, pageArt, type PdfLogos } from "../documents/pdf";
import type { TermsContent } from "./engine.service";
import { FACE_FILES, FACE_GROW, WIDE_FILES } from "../documents/faces";

const DIR = join(__dirname, "..", "..", "assets", "fonts");
/** POPPINS is the name saved settings have for the standard typeface; it is Source Sans 3 now. */
const FONTS = { POPPINS: FACE_FILES, DEJAVU: WIDE_FILES };
type Weight = "body" | "semi" | "bold";
const INK = "#1F2937", MUTED = "#6B7280", LINE = "#E5E7EB", WHITE = "#FFFFFF", { margin: M, head: HEAD, slim: SLIM, foot: FOOT } = PAGE;
const date = (d: Date) => d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });

/** The design of the quotation PDF with the organisation's own colours on top. */
export function termsDesign(theme: string | null, look: TermsSettings["pdf"]): PdfDesign {
  const d = pdfDesign(theme); return { ...d, from: look.from ?? d.from, to: look.to ?? look.from ?? d.to, accent: look.accent ?? d.accent };
}

/**
 * The terms and conditions as a document of their own, in the design of the quotation. Every block is measured before it is drawn:
 * a heading never stands alone at the end of a page, and nothing is drawn over something else.
 */
export async function drawTerms(c: TermsContent, o: { ref: string; version: number; issued: Date; preview?: boolean; theme: string | null; look: TermsSettings["pdf"]; company: CompanyDetails & { name: string } }, logos: PdfLogos): Promise<Buffer> {
  const d = termsDesign(o.theme, o.look), clean = d.shape === "clean", org = o.company;
  const doc = new PDFDocument({ size: "A4", margins: { top: SLIM + 24, bottom: FOOT + 18, left: M, right: M }, bufferPages: true, info: { Title: `${c.title} ${o.ref}`, Author: org.name, Subject: c.project } });
  const files = FONTS[o.look.font] ?? FONTS.POPPINS; for (const w of ["body", "semi", "bold"] as Weight[]) { doc.registerFont(w, join(DIR, files[w])); doc.registerFont(`${w}Wide`, join(DIR, FONTS.DEJAVU[w])); }
  const chunks: Buffer[] = []; doc.on("data", (x: Buffer) => chunks.push(x)); const done = new Promise<Buffer>((r) => doc.on("end", () => r(Buffer.concat(chunks))));
  const PW = doc.page.width, PH = doc.page.height, W = PW - 2 * M, bottom = PH - FOOT - 20;
  const known = new Map<string, boolean>();
  /** The chosen font, or DejaVu for a text with letters it does not have. */
  const font = (w: Weight, size: number, txt = "") => {
    const wide = [...txt].some((ch) => { const n = ch.codePointAt(0)!; if (n < 127) return false; if (!known.has(ch)) { doc.font("body"); known.set(ch, (doc as unknown as { _font: { font: { hasGlyphForCodePoint(n: number): boolean } } })._font.font.hasGlyphForCodePoint(n)); } return !known.get(ch); });
    return doc.font(wide ? `${w}Wide` : w).fontSize(wide || files === FONTS.DEJAVU ? size : size * FACE_GROW);
  };
  const tall = (txt: string, w: Weight, size: number, width: number, lineGap = 0) => font(w, size, txt).heightOfString(txt, { width, lineGap });
  const put = (txt: string, x: number, y: number, w: Weight, size: number, color: string, opt: PDFKit.Mixins.TextOptions = {}) => { font(w, size, txt).fillColor(color).text(txt, x, y, { lineGap: 0, ...opt }); };
  /** One line that always fits: smaller first, then cut. */
  const line = (txt: string, x: number, y: number, width: number, w: Weight, size: number, color: string, align: "left" | "right" | "center" = "left") => {
    let z = size; while (z > size * 0.7 && font(w, z, txt).widthOfString(txt) > width) z -= 0.5;
    let t = txt; if (font(w, z, txt).widthOfString(t) > width) { while (t.length > 1 && doc.widthOfString(`${t}…`) > width) t = t.slice(0, -1); t = `${t.trim()}…`; }
    doc.fillColor(color).text(t, align === "left" ? x : align === "right" ? x + width - doc.widthOfString(t) : x + (width - doc.widthOfString(t)) / 2, y, { lineBreak: false });
  };
  const img = (b: Buffer | null) => { try { return b ? (doc as unknown as { openImage(b: Buffer): { width: number; height: number } }).openImage(b) : null; } catch { return null; } };
  const own = img(logos.company), theirs = img(logos.client); const { top, foot } = pageArt(doc, d); const onTop = clean ? "#111827" : WHITE;
  const logo = (i: ReturnType<typeof img>, name: string, y: number, w: number, h: number, side: "left" | "right") => {
    if (!i) { if (!name) return; let z = h > 40 ? 16 : 10; const width = w; while (z > 7 && tall(name, "bold", z, width) > h) z -= 0.5; const th = Math.min(tall(name, "bold", z, width), h); put(name, side === "left" ? M : PW - M - w, y + (h - th) / 2, "bold", z, onTop, { width, height: h, align: side, ellipsis: true }); return; }
    const pad = clean ? 0 : 6, k = Math.min((w - 2 * pad) / i.width, (h - 2 * pad) / i.height, 1.5), iw = i.width * k, ih = i.height * k, x = side === "left" ? M : PW - M - iw - 2 * pad;
    if (!clean) doc.roundedRect(x, y, iw + 2 * pad, h, 7).fill(WHITE); doc.image(i as unknown as Buffer, x + pad, y + (h - ih) / 2, { width: iw, height: ih });
  };
  const move = (y: number) => { doc.x = M; doc.y = y; };

  // ---------------------------------------------------------------- who and what
  const facts: [string, string][] = ([[c.audience === "VENDOR" ? "Vendor" : "Client", c.party], ["Project", c.project], ...(c.about ? [["Industry and service", c.about] as [string, string]] : []), ...c.refs, ["Document", o.preview ? "Preview" : `${o.ref}, version ${o.version}`], ["Issue date", date(o.issued)]] as [string, string][]).filter(([, v]) => v);
  const cw = (W - 14) / 2, half = Math.ceil(facts.length / 2); let y = HEAD + 22;
  const colH = (rows: [string, string][]) => rows.reduce((a, [, v]) => a + 12 + tall(v, "semi", 9.5, cw - 28) + 7, 0); const boxH = Math.max(colH(facts.slice(0, half)), colH(facts.slice(half))) + 18;
  [facts.slice(0, half), facts.slice(half)].forEach((rows, i) => {
    const x = M + i * (cw + 14); doc.roundedRect(x, y, cw, boxH, 9).fill(d.tint); doc.roundedRect(x, y + 12, 3, 24, 1.5).fill(d.accent); let at = y + 13;
    for (const [k, v] of rows) { line(k.toUpperCase(), x + 14, at, cw - 28, "semi", 6.8, MUTED); at += 12; put(v, x + 14, at, "semi", 9.5, INK, { width: cw - 28 }); at += tall(v, "semi", 9.5, cw - 28) + 7; }
  });
  move(y + boxH + 14);

  // ---------------------------------------------------------------- the clauses, one heading for each category
  const groups: { name: string; items: TermsContent["clauses"] }[] = [];
  for (const x of c.clauses) { const g = groups.find((q) => q.name === x.section); if (g) g.items.push(x); else groups.push({ name: x.section, items: [x] }); }
  let n = 0; const tw = W - 40;
  const need = (x: TermsContent["clauses"][number]) => (x.uploaded ? 60 : tall(x.title, "semi", 10, tw) + Math.min(tall(x.body, "body", 9.2, tw, 2), 60) + 16);
  for (const g of groups) {
    if (doc.y + 36 + need(g.items[0]) > bottom) { doc.addPage(); move(SLIM + 24); }
    y = doc.y + 6; if (clean) doc.rect(M, y + 2, 3, 13).fill(d.accent); else { const s = doc.roundedRect(M, y, 16, 16, 5); s.fill(doc.linearGradient(M, y, M + 16, y + 16).stop(0, d.from).stop(1, d.to)); doc.roundedRect(M + 5, y + 5, 6, 6, 3).fill(WHITE); }
    line(g.name, M + (clean ? 12 : 24), y + 0.5, W - 30, "semi", 12, clean ? "#111827" : d.from); doc.moveTo(M, y + 22).lineTo(M + W, y + 22).lineWidth(0.7).strokeColor(LINE).stroke(); move(y + 30);
    for (const x of g.items) {
      n++; if (doc.y + need(x) > bottom) { doc.addPage(); move(SLIM + 24); }
      y = doc.y; doc.circle(M + 11, y + 8, 10).fill(clean ? "#111827" : d.from); line(String(n), M + 1, y + 2.4, 20, "semi", 8.5, WHITE, "center");
      put(x.title, M + 32, y + 0.5, "semi", 10, INK, { width: tw }); put(x.body, M + 32, doc.y + 2, "body", 9.2, "#4B5563", { width: tw, lineGap: 2 }); move(doc.y + 10);
    }
  }
  // ---------------------------------------------------------------- notice and contact
  const contact = [org.email, org.phone, org.website].filter(Boolean).join("  |  "); const notice = [o.look.notice.trim(), c.audience === "CLIENT" ? TERMS_NOT_SIGNED : ""].filter(Boolean).join(" ");
  const nh = notice ? tall(notice, "body", 8, W - 28, 1.5) : 0, ch = contact ? 15 : 0, h = nh + ch + 24; if (nh || ch) { if (doc.y + h + 8 > bottom) { doc.addPage(); move(SLIM + 24); } y = doc.y + 6; doc.roundedRect(M, y, W, h, 9).lineWidth(0.8).strokeColor(clean ? "#111827" : d.from).stroke(); if (nh) put(notice, M + 14, y + 12, "body", 8, MUTED, { width: W - 28, lineGap: 1.5 }); if (ch) line(`Questions about these terms: ${contact}`, M + 14, y + 13 + nh, W - 28, "semi", 8.5, INK); move(y + h); }

  // ---------------------------------------------------------------- header and footer of every page
  const range = doc.bufferedPageRange();
  for (let i = 0; i < range.count; i++) {
    doc.switchToPage(range.start + i); doc.page.margins.top = 0; doc.page.margins.bottom = 0;
    if (!i) { top(HEAD); logo(own, org.name, 22, 185, 50, "left"); if (c.audience === "CLIENT" && theirs) logo(theirs, "", 22, 185, 50, "right"); line(c.title, M, 86, W * 0.75, "bold", 23, onTop); line([org.name, c.about].filter(Boolean).join("  |  "), M, 117, W * 0.75, "body", 11, onTop); }
    else { top(SLIM); logo(own, org.name, 11, 130, 30, "left"); line([c.title, c.refs[0]?.[1]].filter(Boolean).join("  "), PW - M - 250, 20, 250, "semi", 9, onTop, "right"); }
    foot(); const at = PH - FOOT, soft = clean ? MUTED : WHITE;
    line(org.name, M, at + 17, W - 100, "semi", 8.5, clean ? INK : WHITE); line(o.look.footer.trim() || [org.address?.replace(/\s*\n\s*/g, ", "), org.phone, org.email, org.website, org.taxId ? `Tax ID ${org.taxId}` : null].filter(Boolean).join("  |  ") || o.ref, M, at + 31, W - 100, "body", 7.5, soft);
    line(`Page ${i + 1} of ${range.count}`, PW - M - 90, at + 17, 90, "semi", 8, soft, "right"); line(o.preview ? "Preview" : `${o.ref} v${o.version}`, PW - M - 90, at + 31, 90, "body", 7, soft, "right");
  }
  doc.end(); return done;
}
