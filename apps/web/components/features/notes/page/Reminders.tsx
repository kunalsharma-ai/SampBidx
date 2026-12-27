"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, BellRing, CalendarCheck, Clock3, Trash2 } from "lucide-react";
import { NOTE_REMINDERS, NOTE_REPEATS } from "@sampbidx/core";
import { Badge, Button, Empty, PageHeader, Skeleton, errorText, useToast } from "@/components/ui";
import { useApi, useMe } from "@/lib/hooks";
import { cx, fmtDate, fmtDateTime } from "@/lib/format";
import { useNotesBase } from "../parts";
import { noteStore, type NoteReminder } from "../store";
import { ReminderDialog } from "./Details";

type Row = NoteReminder & { note: { id: string; title: string; color: string | null } };
/** All reminders and review dates of the person's notes. */
export function NoteReminders() {
  const { data: me } = useMe(), base = useNotesBase(), toast = useToast(); const { data, mutate } = useApi<{ next: Row[]; past: Row[]; review: { at: string; kind: string; note: Row["note"] }[] }>("/notes/reminders"); const [edit, setEdit] = useState<Row | null>(null); const store = me && noteStore(me.id);
  const drop = async (r: Row) => { try { await store!.forget(r.note.id, r.id); await mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const line = (r: Row) => <li key={r.id} className="mn-line p-3!" data-color={r.note.color ?? "yellow"}><span className="mn-when"><b data-no-translate>{fmtDateTime(r.nextAt ?? r.at)}</b><small className="muted"><span>{NOTE_REMINDERS[r.kind]}</span> · <span>{NOTE_REPEATS[r.repeat]}</span></small></span><Link href={`${base}/${r.note.id}`} className="min-w-0 flex-1 basis-40 break-words font-semibold hover:underline" data-no-translate={r.note.title ? true : undefined}>{r.note.title || "Empty note"}</Link><Button size="sm" variant="ghost" icon={<Clock3 className="size-4" />} onClick={() => setEdit(r)}>{r.nextAt ? "Change" : "Remind again"}</Button><button type="button" className="qn-tool" aria-label="Delete reminder" title="Delete reminder" onClick={() => void drop(r)}><Trash2 aria-hidden className="size-4" /></button></li>;
  return <div className="mn space-y-5"><PageHeader title="Reminders of my notes" subtitle="What you asked to be reminded of. Each reminder reaches you as a notification and opens its note." actions={<Link href={base} className="inline-flex items-center gap-1.5 text-sm font-semibold"><ArrowLeft className="size-4 rtl:rotate-180" />My Notes</Link>} />
    {!data ? <Skeleton className="h-60" /> : !data.next.length && !data.past.length && !data.review.length ? <div className="card"><Empty icon={<BellRing />} title="No reminders yet" text="Open a note and choose Add reminder in its details." /></div> : <>
      <section className="card p-4 sm:p-5"><h2 className="mn-title"><BellRing aria-hidden />Upcoming<Badge><span data-no-translate>{data.next.length}</span></Badge></h2>{data.next.length ? <ul className="space-y-2">{data.next.map(line)}</ul> : <p className="text-sm muted">Nothing is planned.</p>}</section>
      {data.review.length > 0 && <section className="card p-4 sm:p-5"><h2 className="mn-title"><CalendarCheck aria-hidden />Review and expiry dates</h2><ul className="space-y-2">{data.review.map((r) => <li key={r.note.id} className="mn-line p-3!" data-color={r.note.color ?? "yellow"}><span className="mn-when"><b data-no-translate>{fmtDate(r.at)}</b><small className={cx(+new Date(r.at) < Date.now() ? "text-(--bad)" : "muted")}>{r.kind === "EXPIRY" ? "Expiry" : "Review"}</small></span><Link href={`${base}/${r.note.id}`} className="min-w-0 flex-1 basis-40 break-words font-semibold hover:underline" data-no-translate={r.note.title ? true : undefined}>{r.note.title || "Empty note"}</Link></li>)}</ul></section>}
      {data.past.length > 0 && <section className="card p-4 sm:p-5"><h2 className="mn-title"><Clock3 aria-hidden />Past</h2><ul className="space-y-2 opacity-80">{data.past.map(line)}</ul></section>}</>}
    {edit && store && <ReminderDialog store={store} noteId={edit.note.id} reminder={edit} onClose={() => { setEdit(null); void mutate(); }} />}
  </div>;
}
