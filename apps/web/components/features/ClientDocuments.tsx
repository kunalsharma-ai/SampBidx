"use client";
import { useRef, useState } from "react";
import { FileText, Pencil, ScrollText, Trash2, Upload } from "lucide-react";
import { Badge, Button, Field, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { patch, post } from "@/lib/api";
import { fmtDate } from "@/lib/format";
import { MAX_UPLOAD, fileUrl, fmtSize } from "@/lib/upload";
import { readBase64 } from "./hub/shared";

type Doc = { id: string; kind: string; title: string; text: string | null; createdAt: string; by: string | null; file: { id: string; name: string; mime: string; size: number } | null };
type FileBody = { name: string; mime: string; dataBase64: string };
const KINDS: [string, string][] = [["NDA", "NDA"], ["MSA", "MSA"], ["AGREEMENT", "Agreement"], ["OTHER", "Other document"]];
const ACCEPT = ".pdf,.doc,.docx,.txt,.png,.jpg,.jpeg"; const MAX = 20_000;

/** Text of a PDF, read in the browser. A scan has none. */
async function pdfText(file: File) {
  const lib = await import("pdfjs-dist/legacy/build/pdf.mjs"); lib.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/legacy/build/pdf.worker.min.mjs", import.meta.url).toString();
  const task = lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const pdf = await task.promise; const pages: string[] = [];
    for (let n = 1; n <= pdf.numPages; n++) {
      let out = "", y: number | null = null, h = 0;
      for (const i of (await (await pdf.getPage(n)).getTextContent()).items) {
        if (!("str" in i)) continue; const at = i.transform[5] as number;
        // A gap clearly larger than a line starts a new paragraph; the lines of one paragraph are joined again.
        if (y !== null && i.str.trim() && Math.abs(at - y) > 2) out = Math.abs(at - y) > (i.height || h) * 1.7 || /^\s*(\d+[.)]|[•–-]|\([a-z0-9]+\))\s*/i.test(i.str) ? `${out.trimEnd()}\n` : /\s$/.test(out) ? out : `${out} `;
        out += i.str; if (i.str.trim()) { y = at; h = i.height || h; }
      }
      pages.push(out.trim());
    }
    return pages.filter(Boolean).join("\n");
  } finally { void task.destroy(); }
}

/** The papers of a client. Its terms are printed in every bid PDF and under the signature of the e-mail. */
export function ClientDocuments({ companyId, canEdit }: { companyId: string; canEdit: boolean }) {
  const path = `/companies/${companyId}/documents`; const { data, mutate } = useApi<Doc[]>(path); const toast = useToast();
  const [busy, setBusy] = useState(""); const [draft, setDraft] = useState<{ text: string; id?: string; file?: FileBody; note?: string } | null>(null); const [asked, setAsked] = useState("");
  const input = useRef<HTMLInputElement>(null); const kind = useRef("TERMS");
  const act = async (key: string, f: () => Promise<unknown>, done?: string) => { setBusy(key); try { await f(); await mutate(); if (done) toast({ tone: "ok", text: done }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(""); };
  const pick = (k: string) => { kind.current = k; input.current?.click(); };
  const chosen = (f: File) => act(kind.current, async () => {
    if (f.size > MAX_UPLOAD) throw new Error("Files can be at most 8 MB");
    const file: FileBody = { name: f.name, mime: f.type || "application/octet-stream", dataBase64: await readBase64(f) };
    if (kind.current !== "TERMS") { await post(path, { kind: kind.current, file }); toast({ tone: "ok", text: "Document saved" }); return; }
    let text = "";
    try { text = /\.docx$/i.test(f.name) ? (await post<{ text: string }>(`${path}/read`, { dataBase64: file.dataBase64 })).text : /\.pdf$/i.test(f.name) ? await pdfText(f) : /\.txt$/i.test(f.name) ? (await f.text()).trim() : ""; } catch { /* The person types the text instead. */ }
    setDraft({ text: text.slice(0, MAX), file, note: !text ? "No text could be read from this file, for example because it is a scan. Type or paste the terms here." : text.length > MAX ? "The text is longer than 20,000 characters. Only the first part was taken over." : "Check the text. Exactly this is printed." });
  });
  const save = () => draft && act("save", async () => { if (draft.id) await patch(`${path}/${draft.id}`, { text: draft.text }); else await post(path, { kind: "TERMS", text: draft.text, file: draft.file }); setDraft(null); }, "Terms saved");
  const remove = (d: Doc) => { if (asked !== d.id) return setAsked(d.id); setAsked(""); void act(d.id, () => post(`${path}/${d.id}/archive`), "Removed"); };
  const bin = (d: Doc) => canEdit && <Button size="sm" variant={asked === d.id ? "danger" : "ghost"} loading={busy === d.id} aria-label="Remove document" icon={asked === d.id ? undefined : <Trash2 className="size-3.5" />} onClick={() => remove(d)} onBlur={() => setAsked("")}>{asked === d.id ? "Remove?" : null}</Button>;
  const link = (d: Doc) => d.file && <a href={`${fileUrl(d.file.id)}?inline=1`} target="_blank" rel="noreferrer" className="inline-flex max-w-full items-center gap-1.5 text-xs font-semibold text-(--accent)"><FileText className="size-3.5 shrink-0" /><span className="truncate" data-no-translate>{d.file.name}</span><span className="shrink-0 font-normal muted">{fmtSize(d.file.size)}</span></a>;
  if (!data) return <Skeleton className="h-32" />;
  const terms = data.find((d) => d.kind === "TERMS"), papers = data.filter((d) => d.kind !== "TERMS");
  return (
    <section className="space-y-4 text-sm">
      <input ref={input} hidden type="file" aria-label="Client document" accept={ACCEPT} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void chosen(f); }} />
      <div className="rounded-xl border p-3">
        <div className="flex items-center gap-2 font-bold"><ScrollText className="size-4 text-(--accent)" />Terms and conditions of this client</div>
        <p className="mt-1 text-xs muted">Printed in the PDF of every bid for this client, and as a note under the signature of the e-mail.</p>
        {draft ? <div className="mt-3 space-y-2">{draft.note && <p className="text-xs text-(--warn)">{draft.note}</p>}<Field required label="Text of the terms"><Textarea autoFocus rows={10} maxLength={MAX} value={draft.text} onChange={(e) => setDraft({ ...draft, text: e.target.value })} data-no-translate /></Field><div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setDraft(null)}>Cancel</Button><Button size="sm" loading={busy === "save"} disabled={draft.text.trim().length < 2} onClick={() => void save()}>Save terms</Button></div></div>
          : <>{terms && <div className="mt-2 space-y-1.5"><p className="scroll-thin max-h-32 overflow-y-auto whitespace-pre-line rounded-lg bg-(--surface-2) p-2.5 text-xs" data-no-translate>{terms.text}</p>{link(terms)}</div>}
            {canEdit && <div className="mt-2 flex flex-wrap gap-2"><Button size="sm" variant="soft" loading={busy === "TERMS"} icon={<Upload className="size-3.5" />} onClick={() => pick("TERMS")}>{terms ? "Upload new terms" : "Upload terms"}</Button><Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setDraft({ text: terms?.text ?? "", id: terms?.id })}>{terms ? "Edit text" : "Type the terms"}</Button>{terms && bin(terms)}</div>}
            {!terms && !canEdit && <p className="mt-2 muted">None yet. Your general terms are used.</p>}</>}
      </div>
      <div className="rounded-xl border p-3">
        <div className="font-bold">NDA, MSA and agreements</div><p className="mt-1 text-xs muted">Only for your team. These files are never sent with a bid.</p>
        {papers.map((d) => <div key={d.id} className="mt-2 flex items-center gap-2 rounded-lg bg-(--surface-2) px-2.5 py-2"><div className="min-w-0 flex-1"><div className="flex items-center gap-2"><Badge tone="info">{KINDS.find(([k]) => k === d.kind)?.[1] ?? d.kind}</Badge><span className="truncate font-semibold" data-no-translate title={d.title}>{d.title}</span></div><div className="mt-1 flex flex-wrap items-center gap-x-3">{link(d)}<span className="text-xs muted">{fmtDate(d.createdAt)}{d.by && <span data-no-translate> · {d.by}</span>}</span></div></div>{bin(d)}</div>)}
        {!papers.length && !canEdit && <p className="mt-2 muted">No documents yet.</p>}
        {canEdit && <div className="mt-2 flex flex-wrap gap-2">{KINDS.map(([k, l]) => <Button key={k} size="sm" variant="soft" loading={busy === k} icon={<Upload className="size-3.5" />} onClick={() => pick(k)}>{l}</Button>)}</div>}
      </div>
    </section>
  );
}
