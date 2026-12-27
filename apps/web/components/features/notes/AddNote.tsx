"use client";
import Link from "next/link";
import { NotebookPen } from "lucide-react";
import { NOTE_CATEGORIES, type NoteLinkKind } from "@sampbidx/core";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { useNotesBase } from "./parts";
import { openQuickNotes } from "./QuickNotes";
import "./notes.css";

const CATEGORY: Record<NoteLinkKind, keyof typeof NOTE_CATEGORIES> = { bid: "bidding", client: "client", vendor: "vendor", project: "project" };

/** Writes a note about a record: the notepad opens over the page with a new note that is already linked. Beside it stands how many of my notes belong here.
 *  The vendor page already has "Add a note", which writes into the timeline everybody sees. */
export function AddNote({ kind, id, name, className }: { kind: NoteLinkKind; id: string; name: string; className?: string }) {
  const { data: me } = useMe(), base = useNotesBase(); const on = canUse(me, "quick_notes"); const link = `${kind}:${id}`; const { data } = useApi<{ total: number }>(on ? `/notes?link=${encodeURIComponent(link)}&pageSize=1` : null);
  if (!on) return null; const n = data?.total ?? 0;
  return <span className={cx("mn-add", className)}><button type="button" onClick={() => openQuickNotes({ start: { category: CATEGORY[kind], links: [{ kind, refId: id }] } })} title="Write a private note linked to this record"><NotebookPen aria-hidden /><span>{kind === "vendor" ? "Private note" : "Add note"}</span></button>
    {n > 0 && <Link href={`${base}?link=${encodeURIComponent(`${link}|${name}`)}`} aria-label="My notes about this record" title="My notes about this record"><b data-no-translate>{n}</b></Link>}</span>;
}
