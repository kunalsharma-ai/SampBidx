"use client";
import { useState } from "react";
import { Download } from "lucide-react";
import { Button } from "@/components/ui";
import { download, toBlob, toPdf, type Format } from "../engine/output";
import { nameNow } from "../actions";
import { problem, tell, useHub, type Doc } from "../store";
import { finish } from "./draw";

/** PNG, JPEG, WebP or PDF; several open pictures become one PDF. */
export function DownloadMenu({ docs, doc, onDone }: { docs: Doc[]; doc: Doc; onDone: () => void }) {
  const { settings } = useHub(); const [type, setType] = useState<Format | "pdf">(settings.format), [all, setAll] = useState(docs.length > 1), [pages, setPages] = useState<"own" | "a4">("own"), [quality, setQuality] = useState(92), [busy, setBusy] = useState(false); const list = all ? docs : [doc];
  const go = async () => { setBusy(true); try { if (type === "pdf") download(await toPdf(list.map((d) => finish(d.now, true)), pages, list[0].name), list.length > 1 ? `${nameNow("IMAGE")}_${list.length}` : doc.name); else for (const d of list) download(await toBlob(finish(d.now, true), type, quality / 100), d.name); tell("Downloaded"); onDone(); } catch (e) { problem(e); } finally { setBusy(false); } };
  return <div className="space-y-3" data-capture-ui><p className="font-bold">Download</p><div className="flex flex-wrap gap-1.5">{(["png", "jpeg", "webp", "pdf"] as const).map((f) => <Button key={f} size="sm" variant={type === f ? "primary" : "outline"} aria-pressed={type === f} onClick={() => setType(f)}>{f.toUpperCase()}</Button>)}</div>
    {type === "pdf" && <div className="space-y-1 text-sm">{([["own", "Pages as large as the picture"], ["a4", "A4 pages for printing"]] as const).map(([k, n]) => <label key={k} className="flex items-center gap-2"><input type="radio" name="cap-pages" checked={pages === k} onChange={() => setPages(k)} />{n}</label>)}</div>}
    {(type === "jpeg" || type === "webp") && <label className="block text-sm font-semibold">Quality <span className="muted" data-no-translate>{quality}%</span><input type="range" min={40} max={100} value={quality} onChange={(e) => setQuality(Number(e.target.value))} className="w-full accent-(--accent)" /></label>}
    {docs.length > 1 && <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} />{type === "pdf" ? "All open pictures in one PDF" : "All open pictures"}</label>}
    <Button size="sm" loading={busy} onClick={() => void go()} icon={<Download className="size-4" />}>Download</Button></div>;
}
