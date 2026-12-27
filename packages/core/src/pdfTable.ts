/** Finds the table of a PDF page from the place of its texts. A PDF has no cells, so the result is always shown to a person before it is used. */
export interface PdfText { text: string; x: number; y: number; width: number; height: number }

interface Cell { text: string; from: number; to: number }
/** Texts on one height are a row, texts close to each other are one cell. Columns are where the cells of the full rows stand. */
export function pdfRows(items: PdfText[]): string[][] {
  const lines: { y: number; h: number; items: PdfText[] }[] = [];
  for (const t of [...items].filter((x) => x.text.trim()).sort((a, b) => b.y - a.y || a.x - b.x)) {
    const l = lines.find((x) => Math.abs(x.y - t.y) <= Math.max(2, Math.min(x.h, t.height) * 0.4));
    if (l) { l.items.push(t); l.h = Math.max(l.h, t.height); } else lines.push({ y: t.y, h: t.height, items: [t] });
  }
  const rows = lines.map((l) => {
    const cells: Cell[] = [];
    for (const t of l.items.sort((a, b) => a.x - b.x)) {
      const last = cells.at(-1); const gap = last ? t.x - last.to : Infinity; const size = Math.max(t.height, 6);
      if (last && gap < size * 0.7) { last.text += (gap > size * 0.15 && !last.text.endsWith(" ") ? " " : "") + t.text; last.to = Math.max(last.to, t.x + t.width); } else cells.push({ text: t.text, from: t.x, to: t.x + t.width });
    }
    return cells;
  });
  const columns: { from: number; to: number }[] = [];
  for (const c of rows.filter((r) => r.length > 2).flat().sort((a, b) => a.from - b.from)) { const last = columns.at(-1); if (last && c.from < last.to) last.to = Math.max(last.to, c.to); else columns.push({ from: c.from, to: c.to }); }
  if (!columns.length) return rows.map((r) => r.map((c) => c.text.trim()));
  return rows.map((r) => {
    const out = columns.map(() => "");
    for (const c of r) {
      const far = (k: { from: number; to: number }) => Math.max(0, k.from - c.to, c.from - k.to); let at = 0; columns.forEach((k, i) => { if (far(k) < far(columns[at])) at = i; });
      out[at] = `${out[at]} ${c.text}`.trim();
    }
    return out;
  });
}
