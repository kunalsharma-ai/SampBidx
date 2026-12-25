/**
 * Makes the pictures behind the headers and footers of Word quotations (assets/word) from the shapes of the PDF designs.
 * Run it after a design was changed: npm run build && node scripts/word-art.mjs. Needs pdftoppm (poppler-utils).
 */
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const PDFDocument = require("pdfkit"); const { PDF_THEMES } = require("@sampbidx/core");
const { PAGE, pageArt } = require("../dist/documents/pdf.js"); const { ART } = require("../dist/documents/word.js");
const DPI = 150, target = new URL("../assets/word/", import.meta.url).pathname; mkdirSync(target, { recursive: true });
const dir = mkdtempSync(join(tmpdir(), "word-art-"));
for (const d of PDF_THEMES) {
  const doc = new PDFDocument({ size: "A4", margin: 0 }); const parts = []; doc.on("data", (c) => parts.push(c)); const done = new Promise((r) => doc.on("end", r));
  const art = pageArt(doc, d); art.top(PAGE.head); art.foot(); doc.addPage(); art.top(PAGE.slim); doc.end(); await done;
  const file = join(dir, "a.pdf"); writeFileSync(file, Buffer.concat(parts)); const px = (v) => Math.round((v * DPI) / 72); const h = px(doc.page.height), w = px(doc.page.width);
  const cut = (name, page, y, height) => execFileSync("pdftoppm", ["-r", DPI, "-f", page, "-l", page, "-x", 0, "-y", y, "-W", w, "-H", height, "-jpeg", "-jpegopt", "quality=88", "-singlefile", file, join(target, `${d.key}-${name}`)].map(String));
  cut("first", 1, 0, px(ART.first)); cut("next", 2, 0, px(ART.next)); cut("foot", 1, h - px(ART.foot), px(ART.foot));
}
rmSync(dir, { recursive: true });
