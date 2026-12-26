"use client";
import { useRef, useState, type ReactNode } from "react";
import { Send } from "lucide-react";
import { feedbackAccept, feedbackFileKind, type FeedbackConfig } from "@sampbidx/core";
import { post } from "@/lib/api";
import { toBase64 } from "@/lib/upload";
import { Button, DropZone, Field, PickedFiles, Textarea, errorText } from "@/components/ui";

/** A message with files, for both sides of a submission. The key stops a repeated click from sending it twice. */
export function MessageBox({ label, button, files, uploadTo, send, more, hint }: { label: string; button: string; files: FeedbackConfig["files"] | null; uploadTo: string; send: (b: { text: string; fileIds: string[]; key: string }) => Promise<unknown>; more?: ReactNode; hint?: string }) {
  const [text, setText] = useState(""), [list, setList] = useState<File[]>([]), [busy, setBusy] = useState(false), [bad, setBad] = useState(""); const key = useRef(""), done = useRef(new Map<File, string>());
  const go = async () => {
    if (busy) return; if (!text.trim()) return setBad("Please write something"); setBusy(true); setBad(""); key.current ||= crypto.randomUUID();
    try { const fileIds: string[] = []; for (const f of list) { let id = done.current.get(f); if (!id) { id = (await post<{ id: string }>(uploadTo, { name: f.name, mime: f.type || "application/octet-stream", dataBase64: await toBase64(f) })).id; done.current.set(f, id); } fileIds.push(id); } await send({ text: text.trim(), fileIds, key: key.current }); key.current = ""; done.current.clear(); setText(""); setList([]); }
    catch (e) { setBad(errorText(e)); } finally { setBusy(false); }
  };
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void go(); }}><Field label={label} hint={hint} error={bad || undefined}><Textarea rows={4} maxLength={5000} value={text} onChange={(e) => { setText(e.target.value); setBad(""); }} /></Field>
      {files && <><DropZone small multiple label="Add files" title="Add files" text={`Up to ${files.maxCount} files, ${files.maxMb} MB each`} accept={feedbackAccept(files.kinds)} disabled={busy || list.length >= files.maxCount} onFiles={(l) => { const good = l.filter((f) => { const k = feedbackFileKind(f.name); return !!k && files.kinds.includes(k) && f.size <= files.maxMb * 1048576; }).slice(0, files.maxCount - list.length); setList([...list, ...good]); setBad(good.length < l.length ? "Some files were left out: too large, too many or not an allowed kind" : ""); }} />{list.length > 0 && <PickedFiles files={list} onRemove={(i) => setList(list.filter((_, n) => n !== i))} />}</>}
      <div className="flex flex-wrap items-center justify-between gap-3">{more ?? <span />}<Button type="submit" loading={busy} icon={<Send className="size-4 rtl:-scale-x-100" />}>{button}</Button></div></form>
  );
}
