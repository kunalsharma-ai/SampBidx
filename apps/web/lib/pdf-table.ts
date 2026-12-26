import { pdfRows } from "@sampbidx/core";

/** The rows of the tables in a PDF, read on this device. A scanned page is a picture without text and gives none. */
export async function readPdfTable(file: File): Promise<string[][]> {
  const lib = await import("pdfjs-dist/legacy/build/pdf.mjs");
  lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const pdf = await task.promise; if (pdf.numPages > 100) throw new Error("This PDF has more than 100 pages. Upload only the pages with prices."); const rows: string[][] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      const { items } = await (await pdf.getPage(n)).getTextContent();
      rows.push(...pdfRows(items.flatMap((i) => ("str" in i ? [{ text: i.str, x: i.transform[4], y: i.transform[5], width: i.width, height: i.height || Math.abs(i.transform[3]) }] : []))));
    }
    if (!rows.length) throw new Error("This PDF has no text that can be read. It is probably a scan. Upload the Excel or Word file, or type the prices.");
    return rows.slice(0, 20_000).map((r) => r.slice(0, 80).map((c) => c.slice(0, 500)));
  } finally { void task.destroy(); }
}
