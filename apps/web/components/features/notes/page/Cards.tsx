"use client";
import Link from "next/link";
import { ArrowDown, ArrowUp, BellRing, Check, Heart, Link2, ListChecks, MoreHorizontal, Paperclip, Pin, Share2, Star, Users, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { motion } from "motion/react";
import { NOTE_CATEGORIES, NOTE_PRIORITIES, type NoteCategory } from "@sampbidx/core";
import { usePopover } from "@/components/ui";
import { cx } from "@/lib/format";
import { useWhen } from "../parts";
import type { NoteRow, Overview } from "../store";
import { DRAG } from "./Rail";

export type Shape = "grid" | "list" | "compact";
export interface CardActions { mark: (n: NoteRow, k: "pinned" | "starred" | "favourite") => void; patch: (n: NoteRow, x: object, text: string) => void; duplicate: (n: NoteRow) => void; restore: (n: NoteRow) => void; purge: (n: NoteRow) => void; shift?: (n: NoteRow, by: -1 | 1) => void; dropped?: (id: string, on: NoteRow) => void }
const P_INK = ["", "#64748b", "#2563eb", "#d97706", "#dc2626"];
export const Priority = ({ n }: { n: number }) => (n ? <span className="mn-prio" style={{ "--p": P_INK[n] } as React.CSSProperties}><i aria-hidden />{NOTE_PRIORITIES[n]}</span> : null);
export const reviewText = (n: Pick<NoteRow, "reviewAt" | "reviewKind">) => (!n.reviewAt || +new Date(n.reviewAt) > Date.now() ? null : n.reviewKind === "EXPIRY" ? "Expired" : "Review due");

const Mark = ({ icon: I, on, label, act }: { icon: LucideIcon; on: boolean; label: string; act: () => void }) => <button type="button" className="mn-mark" aria-pressed={on} aria-label={label} title={label} onClick={act}><I aria-hidden /></button>;

export function NoteCard({ n, shape, base, over, picked, onPick, act, i }: { n: NoteRow; shape: Shape; base: string; over: Overview | undefined; picked: boolean; onPick: () => void; act: CardActions; i: number }) {
  const when = useWhen(); const folder = over?.folders.find((f) => f.id === n.folderId); const due = reviewText(n); const [drop, setDrop] = useState(false);
  const facts: [LucideIcon, string, string][] = [...(n.tasksAll ? [[ListChecks, `${n.tasksDone}/${n.tasksAll}`, "Tasks done"] as [LucideIcon, string, string]] : []), ...(n.remindAt ? [[BellRing, when(n.remindAt), "Next reminder"] as [LucideIcon, string, string]] : []), ...(n.files ? [[Paperclip, String(n.files), "Files"] as [LucideIcon, string, string]] : []), ...(n.mine && n.shares ? [[Share2, String(n.shares), "Shared with"] as [LucideIcon, string, string]] : [])];
  return <motion.li layout="position" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.22, delay: Math.min(i, 12) * 0.018 }} className="mn-cell">
    <div className={cx("mn-card", `is-${shape}`, picked && "is-picked", drop && "is-over")} data-color={n.color ?? "yellow"} draggable={n.mine} onDragStart={(e) => { e.dataTransfer.setData(DRAG, n.id); e.dataTransfer.effectAllowed = "move"; }} onDragOver={(e) => { if (act.dropped && n.mine && e.dataTransfer.types.includes(DRAG)) { e.preventDefault(); setDrop(true); } }} onDragLeave={() => setDrop(false)} onDrop={(e) => { setDrop(false); const id = e.dataTransfer.getData(DRAG); if (id && id !== n.id) { e.preventDefault(); act.dropped?.(id, n); } }}>
      <button type="button" role="checkbox" aria-checked={picked} aria-label={`Select ${n.title || "note"}`} className="mn-check" onClick={onPick}><Check aria-hidden /></button>
      <div className="mn-main">
        <Link href={`${base}/${n.id}`} className="mn-open" draggable={false}><b dir="auto" data-no-translate={n.title ? true : undefined}>{n.title || "Empty note"}</b></Link>
        {n.snippet && <p className="mn-text" dir="auto" data-no-translate>{n.snippet}</p>}
        {shape !== "compact" && (n.category || n.priority > 0 || due || folder || n.draft || !n.mine || n.tags.length > 0 || n.links.length > 0) && <div className="mn-chips">
          {due && <span className="mn-chip is-due">{due}</span>}<Priority n={n.priority} />{!n.mine && n.owner && <span className="mn-chip"><Users aria-hidden /><span data-no-translate>{n.owner.name}</span></span>}{n.draft && <span className="mn-chip">Draft</span>}{n.category && <span className="mn-chip">{NOTE_CATEGORIES[n.category as NoteCategory]}</span>}{folder && <span className="mn-chip" data-no-translate>{folder.name}</span>}
          {n.links.slice(0, 2).map((l) => <span key={l.id} className="mn-chip"><Link2 aria-hidden /><span className="truncate" data-no-translate>{l.label}</span></span>)}{n.tags.slice(0, 4).map((t) => <span key={t} className="mn-tag" data-no-translate>#{t}</span>)}</div>}
      </div>
      <div className="mn-foot"><time dateTime={n.updatedAt} data-no-translate>{when(n.updatedAt)}</time>{facts.map(([I, v, l]) => <span key={l} title={l}><I aria-hidden /><span className="sr-only">{l}</span><span data-no-translate>{v}</span></span>)}</div>
      <div className="mn-acts">
        {!n.deletedAt && <><Mark icon={Pin} on={n.pinned} label={n.pinned ? "Unpin" : "Pin"} act={() => act.mark(n, "pinned")} /><Mark icon={Star} on={n.starred} label={n.starred ? "Remove star" : "Star"} act={() => act.mark(n, "starred")} />{shape !== "grid" && <Mark icon={Heart} on={n.favourite} label={n.favourite ? "Remove from favourites" : "Favourite"} act={() => act.mark(n, "favourite")} />}</>}
        {act.shift && n.mine && <><Mark icon={ArrowUp} on={false} label="Move up" act={() => act.shift!(n, -1)} /><Mark icon={ArrowDown} on={false} label="Move down" act={() => act.shift!(n, 1)} /></>}<More n={n} act={act} over={over} /></div>
    </div>
  </motion.li>;
}

function More({ n, act, over }: { n: NoteRow; act: CardActions; over: Overview | undefined }) {
  const [open, setOpen] = useState(false); const pop = usePopover<HTMLButtonElement>(open, () => setOpen(false), 210); const Do = ({ on, children, bad }: { on: () => void; children: React.ReactNode; bad?: boolean }) => <button type="button" className={cx("qn-row", bad && "text-(--bad)")} onClick={() => { setOpen(false); on(); }}><span>{children}</span></button>;
  return <><button ref={pop.anchor} type="button" className="mn-mark" aria-label="More actions" title="More actions" aria-expanded={open} onClick={() => setOpen((o) => !o)}><MoreHorizontal aria-hidden /></button>{pop.show(<div className="qn-menu">
    {n.deletedAt ? <><Do on={() => act.restore(n)}>Restore</Do><Do bad on={() => act.purge(n)}>Delete permanently</Do></> : <>
      <Do on={() => act.mark(n, "favourite")}>{n.favourite ? "Remove from favourites" : "Add to favourites"}</Do><Do on={() => act.duplicate(n)}>Duplicate</Do>
      {n.mine && <><Do on={() => act.patch(n, { archived: !n.archivedAt }, n.archivedAt ? "Back in All notes" : "Note archived")}>{n.archivedAt ? "Take out of the archive" : "Archive"}</Do>
        {!!over?.folders.length && <><p className="qn-cap">Move to folder</p>{over.folders.filter((f) => f.id !== n.folderId).map((f) => <Do key={f.id} on={() => act.patch(n, { folderId: f.id }, "Note moved")}><span data-no-translate>{f.name}</span></Do>)}{n.folderId && <Do on={() => act.patch(n, { folderId: null }, "Note moved")}>Out of the folder</Do>}</>}
        <Do bad on={() => act.patch(n, { deleted: true }, "Note moved to the recycle bin")}>Delete</Do></>}</>}
  </div>)}</>;
}
