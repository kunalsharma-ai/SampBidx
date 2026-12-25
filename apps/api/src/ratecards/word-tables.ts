import { BadRequestException } from "@nestjs/common";
import JSZip from "jszip";
import { markupText, spanGrid, type TableSheet } from "@sampbidx/core";

const MAX_XML = 40_000_000;
/** A Word property such as <w:gridSpan w:val="2"/>: undefined when absent, "" when it has no value. */
const prop = (xml: string, tag: string) => { const t = new RegExp(`<w:${tag}\\b[^>]*>`).exec(xml)?.[0]; return t === undefined ? undefined : /w:val="([^"]*)"/.exec(t)?.[1] ?? ""; };
/** Text of a Word fragment. Runs of one paragraph belong together, paragraphs are separate words. */
const text = (xml: string) => xml.split("</w:p>").map((p) => markupText((p.match(/<w:t(?: [^>]*)?>[^<]*<\/w:t>|<w:(?:tab|br)\b[^>]*>/g) ?? []).map((t) => (t.startsWith("<w:t>") || t.startsWith("<w:t ") ? t.replace(/<[^>]*>/g, "") : " ")).join(""))).filter(Boolean).join(" ");

async function documentXml(buf: Buffer) {
  const bad = () => new BadRequestException("This Word file could not be opened. Save it as .docx and try again.");
  const part = await JSZip.loadAsync(buf).then((z) => z.file("word/document.xml"), () => null);
  if (!part) throw bad();
  // Counted while it unpacks, so that a small file cannot fill the memory.
  return new Promise<string>((ok, no) => {
    const chunks: Buffer[] = []; let size = 0; const s = part.nodeStream();
    s.on("data", (c: Buffer) => { size += c.length; if (size > MAX_XML) { s.pause(); no(new BadRequestException("This Word file is too large")); } else chunks.push(c); });
    s.on("end", () => ok(Buffer.concat(chunks).toString("utf8"))); s.on("error", () => no(bad()));
  });
}

/** The plain text of a .docx file, one line for each paragraph. List items get a dot, because Word does not store their numbers as text. */
export async function wordText(buf: Buffer): Promise<string> {
  const body = (await documentXml(buf)).replace(/<w:del\b[\s\S]*?<\/w:del>/g, "");
  return body.split("</w:p>").map((p) => { const t = text(p); return t && /<w:numPr[\s/>]/.test(p) ? `• ${t}` : t; }).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The tables of a .docx file, each named after the last line of text above it. */
export async function wordTables(buf: Buffer): Promise<TableSheet[]> {
  const xml = await documentXml(buf);
  const parts = xml.split("<w:tbl>"); let title = "";
  return parts.slice(1).map((p, i) => {
    const above = parts[i].split("</w:tbl>").pop()!.split("</w:p>").map(text).filter(Boolean).pop(); if (above) title = above;
    const rows = p.split("</w:tbl>")[0].split(/<w:tr(?= |>)/).slice(1).map((r) => r.split(/<w:tc>/).slice(1).map((c) => {
      const merge = prop(c, "vMerge");
      return { text: text(c), cols: Number(prop(c, "gridSpan")) || 1, rows: 1, follows: merge !== undefined && merge !== "restart" };
    }));
    const grid = spanGrid(rows);
    // A cell merged downwards is stored empty in the rows below: they take the text from above.
    rows.forEach((r, y) => { let x = 0; for (const c of r) { if (c.follows && y > 0) grid[y][x] = grid[y - 1][x] ?? ""; x += c.cols; } });
    return { name: title || `Table ${i + 1}`, rows: grid };
  });
}
