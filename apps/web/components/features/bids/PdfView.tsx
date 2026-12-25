"use client";
import { useEffect, useRef, useState } from "react";
import { Skeleton } from "@/components/ui";

/** Shows a PDF page by page on the screen. Phones have no built-in viewer inside a page, so the pages are drawn here. */
export function PdfView({ url, title }: { url: string; title: string }) {
  const box = useRef<HTMLDivElement>(null); const [state, setState] = useState<{ url: string; error?: string } | null>(null);
  useEffect(() => {
    let gone = false; let stop: (() => void) | undefined;
    (async () => {
      const [lib, res] = await Promise.all([import("pdfjs-dist/legacy/build/pdf.mjs"), fetch(url, { credentials: "same-origin" })]);
      if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { message?: string }).message ?? "The PDF could not be made");
      lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
      const task = lib.getDocument({ data: new Uint8Array(await res.arrayBuffer()) }); stop = () => void task.destroy(); const pdf = await task.promise;
      const pages: HTMLCanvasElement[] = [];
      for (let n = 1; n <= pdf.numPages && !gone; n++) {
        const page = await pdf.getPage(n); const width = Math.min(1000, box.current?.clientWidth || 800) * Math.min(2, window.devicePixelRatio || 1);
        const view = page.getViewport({ scale: width / page.getViewport({ scale: 1 }).width }); const c = document.createElement("canvas");
        c.width = view.width; c.height = view.height; c.className = "w-full rounded-lg border bg-white shadow-sm"; c.setAttribute("role", "img"); c.setAttribute("aria-label", `${title}, ${n}/${pdf.numPages}`);
        await page.render({ canvas: c, viewport: view }).promise; pages.push(c);
      }
      // The old pages stay until the new ones are ready, so that changing the design does not flicker.
      if (!gone) { box.current?.replaceChildren(...pages); setState({ url }); }
    })().catch((e: Error) => { if (!gone) setState({ url, error: e.message }); });
    return () => { gone = true; stop?.(); };
  }, [url, title]);
  const busy = state?.url !== url;
  return (
    <div aria-busy={busy} className="relative">
      {!state && <Skeleton className="aspect-[210/297] w-full" />}
      {state?.error && !busy && <p role="alert" className="card p-5 text-sm">{state.error}</p>}
      <div ref={box} data-testid="pdf-pages" className={`space-y-4 transition-opacity ${busy && state ? "opacity-50" : ""} ${state?.error ? "hidden" : ""}`} />
    </div>
  );
}
