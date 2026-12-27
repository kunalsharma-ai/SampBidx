"use client";
import { useEffect, useRef, useState } from "react";
import { FileText, Paperclip, Send } from "lucide-react";
import { EXT_MESSAGE_KINDS } from "@sampbidx/core";
import { Badge, Button, Empty, Field, PickedFiles, Select, Skeleton, Textarea, ToggleRow, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { uploadFiles, type UploadedFile } from "@/lib/upload";

export interface Message { id: string; kind: keyof typeof EXT_MESSAGE_KINDS; mine: boolean; author: string; text: string; at: string; readAt: string | null; needsAnswer: boolean; answeredAt: string | null; rfq: { id: string; ref: string; title: string } | null; files: UploadedFile[] }

/** The conversation between a workspace and the organisation, used on both sides. */
export function Talk({ url, upload, file, may, topics, fixed, inside, empty, onRead }: { url: string; upload: string; file: (id: string) => string; may: boolean; topics?: { id: string; label: string }[]; /** Only this request */ fixed?: string; inside?: boolean; empty: string; onRead?: () => void }) {
  const { data, error, mutate } = useApi<Message[]>(fixed ? `${url}?rfqId=${fixed}` : url, { refreshInterval: 20_000 }), toast = useToast(), [text, setText] = useState(""), [topic, setTopic] = useState(""), [kind, setKind] = useState("GENERAL"), [ask, setAsk] = useState(false), [files, setFiles] = useState<UploadedFile[]>([]), [busy, setBusy] = useState(""), box = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null), n = data?.length ?? 0;
  useEffect(() => { if (n) { box.current?.scrollTo({ top: box.current.scrollHeight }); onRead?.(); } }, [n]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async () => { if (!text.trim()) return; setBusy("send"); try { await post(url, { text, kind, rfqId: fixed ?? (topic || null), needsAnswer: ask, attachmentIds: files.map((f) => f.id) }); setText(""); setFiles([]); setAsk(false); await mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(""); };
  const add = async (l: FileList | null) => { if (!l?.length) return; setBusy("file"); try { const f = await uploadFiles(l, "external", upload); setFiles((x) => [...x, ...f].slice(0, 10)); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(""); if (input.current) input.current.value = ""; };
  if (!data) return error ? <Empty title="The messages could not be loaded" text={errorText(error)} action={<Button onClick={() => void mutate()}>Try again</Button>} /> : <Skeleton className="h-80" />;
  return (
    <section className="xw-panel overflow-hidden">
      <div ref={box} className="scroll-thin max-h-[60dvh] space-y-3 overflow-y-auto p-4 sm:p-6" tabIndex={0} aria-label="Messages">{!data.length ? <Empty title="No messages yet" text={empty} /> : data.map((m) => <article key={m.id} className="xw-bubble" data-mine={m.mine}><p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"><b data-no-translate>{m.author}</b>{m.rfq && <span className="opacity-90" data-no-translate>{m.rfq.ref}</span>}{m.kind !== "GENERAL" && m.kind !== "RFQ" && <span className="opacity-90">{EXT_MESSAGE_KINDS[m.kind]}</span>}</p><p className="mt-1 whitespace-pre-line break-words" data-no-translate>{m.text}</p>{m.files.length > 0 && <ul className="mt-2 space-y-1">{m.files.map((f) => <li key={f.id}><a className="inline-flex max-w-full items-center gap-1.5 font-semibold underline underline-offset-2" href={file(f.id)} target="_blank" rel="noopener"><FileText aria-hidden className="size-4 shrink-0" /><span className="min-w-0 break-all" data-no-translate>{f.name}</span></a></li>)}</ul>}<p className="mt-1.5 flex flex-wrap items-center gap-2 text-[0.7rem] opacity-90"><time dateTime={m.at}>{fmtDateTime(m.at)}</time>{m.mine && <span>{m.readAt ? "Read" : "Sent"}</span>}{m.needsAnswer && !m.answeredAt && <Badge tone="warn" className="!bg-(--surface-solid)">Answer needed</Badge>}</p></article>)}</div>
      {may && <div className="space-y-3 border-t p-4 sm:p-5">
        {(topics || !inside) && !fixed && <div className="grid gap-3 sm:grid-cols-2">{!!topics?.length && <Field label="About"><Select value={topic} onChange={(e) => setTopic(e.target.value)}><option value="">Nothing special</option>{topics.map((t) => <option key={t.id} value={t.id} data-no-translate>{t.label}</option>)}</Select></Field>}<Field label="Kind of message"><Select value={kind} onChange={(e) => setKind(e.target.value)}>{Object.entries(EXT_MESSAGE_KINDS).filter(([v]) => v !== "RFQ").map(([v, l]) => <option key={v} value={v}>{l}</option>)}</Select></Field></div>}
        <Field label="Message"><Textarea rows={3} className="!min-h-20" maxLength={8000} value={text} onChange={(e) => setText(e.target.value)} /></Field>{files.length > 0 && <PickedFiles files={files} onRemove={(i) => setFiles(files.filter((_, x) => x !== i))} />}
        <div className="flex flex-wrap items-center gap-3"><Button loading={busy === "send"} disabled={!text.trim() || busy === "file"} icon={<Send className="size-4" />} onClick={() => void send()}>Send message</Button><input ref={input} hidden multiple type="file" aria-label="Files for the message" onChange={(e) => void add(e.target.files)} /><Button variant="outline" loading={busy === "file"} disabled={files.length >= 10} icon={<Paperclip className="size-4" />} onClick={() => input.current?.click()}>Add files</Button>{inside && <ToggleRow label="I need an answer" checked={ask} onChange={setAsk} />}</div>
      </div>}
    </section>
  );
}
