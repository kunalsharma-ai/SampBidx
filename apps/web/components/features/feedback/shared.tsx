"use client";
import { ReactNode, useEffect, useRef } from "react";
import { Bug, CircleHelp, Flag, Gauge, Heart, Lightbulb, MessageCircleHeart, Palette, Paperclip, Play, Shapes, Shield, Sparkles, Star, TrendingUp, UsersRound, type LucideIcon } from "lucide-react";
import type { FeedbackCategory, FeedbackConfig, FeedbackField, FeedbackIcon, FeedbackPriority, FeedbackStatus } from "@sampbidx/core";
import { useApi } from "@/lib/hooks";
import { fileUrl, fmtSize } from "@/lib/upload";
import { cx, fmtDateTime } from "@/lib/format";

export const FEEDBACK_ICON: Record<FeedbackIcon, LucideIcon> = { message: MessageCircleHeart, sparkles: Sparkles, "trending-up": TrendingUp, bug: Bug, help: CircleHelp, palette: Palette, gauge: Gauge, heart: Heart, shapes: Shapes, lightbulb: Lightbulb, star: Star, flag: Flag, shield: Shield, users: UsersRound };
export interface Setup extends Pick<FeedbackConfig, "texts" | "categories" | "fields" | "quick" | "statuses" | "priorities" | "ratings" | "anonymous" | "technical" | "users" | "shortcut"> {
  allPriorities: FeedbackPriority[]; files: FeedbackConfig["files"] | null; companyReads: boolean; me: { name: string; email: string; company: string; workspace: string | null; role: string }; may: { send: boolean; answer: boolean; withdraw: boolean };
}
export type { FeedbackCategory, FeedbackField, FeedbackPriority, FeedbackStatus };
export interface FileMeta { id: string; name: string; mime: string; size: number }
export interface Entry { id: string; kind: string; at: string; side: "USER" | "TEAM" | "COMPANY" | "SYSTEM"; internal?: boolean; by: string | null; text: string | null; details: Record<string, unknown>; files: FileMeta[]; mails?: { event: string; to: "user" | "team"; state: string; problem: string | null; at: string | null }[] }
export interface Answer { key: string; label: string; value: string | number | boolean }
export const useSetup = (on = true) => useApi<Setup>(on ? "/feedback/setup" : null);

// ---------------------------------------------------------------- opening the form from anywhere
export interface FormStart { category?: string; title?: string; description?: string; rating?: number }
const OPEN = "sbx:feedback"; export const openFeedback = (start: FormStart = {}) => window.dispatchEvent(new CustomEvent(OPEN, { detail: start }));
export function useFeedbackOpen(fn: (s: FormStart) => void) { const last = useRef(fn); useEffect(() => { last.current = fn; }); useEffect(() => { const f = (e: Event) => last.current((e as CustomEvent<FormStart>).detail ?? {}); window.addEventListener(OPEN, f); return () => window.removeEventListener(OPEN, f); }, []); }
/** Sent, answered, withdrawn: open lists ask again. */
export const isFeedbackKey = (k: unknown) => typeof k === "string" && k.startsWith("/feedback") && k !== "/feedback/setup";

const TAB = "sbx-feedback-tab"; export const TAB_EVENT = "sbx:feedback-tab";
export const tabHidden = () => { try { return localStorage.getItem(TAB) === "off"; } catch { return false; } };
export const setTabHidden = (off: boolean) => { try { if (off) localStorage.setItem(TAB, "off"); else localStorage.removeItem(TAB); } catch { /* private window */ } window.dispatchEvent(new Event(TAB_EVENT)); };

// ---------------------------------------------------------------- small parts
export function CategoryMark({ c, size = 40 }: { c?: Pick<FeedbackCategory, "icon" | "tone">; size?: number }) { const I = FEEDBACK_ICON[c?.icon ?? "message"] ?? MessageCircleHeart; return <span aria-hidden className="fb-mark" style={{ "--tone": c?.tone ?? "#475569", width: size, height: size } as React.CSSProperties}><I style={{ width: size * 0.48, height: size * 0.48 }} /></span>; }
export function Pill({ tone, children, className, title }: { tone: string; children: ReactNode; className?: string; title?: string }) { return <span title={title} className={cx("fb-pill", className)} style={{ "--tone": tone } as React.CSSProperties}>{children}</span>; }
export function StatusPill({ list, value }: { list: FeedbackStatus[]; value: string }) { const s = list.find((x) => x.key === value); return <Pill tone={s?.tone ?? "#475569"} title={s?.text}><i aria-hidden className="fb-dot" />{s?.name ?? value}</Pill>; }
export function PriorityPill({ list, value }: { list: FeedbackPriority[]; value: string | null }) { const p = list.find((x) => x.key === value); return value ? <Pill tone={p?.tone ?? "#475569"}><Flag aria-hidden className="size-3" />{p?.name ?? value}</Pill> : <span className="muted">–</span>; }
export const nameOf = (l: { key: string; name: string }[] | undefined, k: unknown) => l?.find((x) => x.key === k)?.name ?? (k ? String(k) : "–");

/** The living sign of the Feedback Centre: a speech bubble whose heart beats while small ideas rise from it. */
export function FeedbackSign({ size = 72, still }: { size?: number; still?: boolean }) {
  return (
    <svg width={size} height={size} viewBox="0 0 96 96" aria-hidden className={cx("fb-sign", still && "fb-still")}>
      <defs><linearGradient id="fbs-a" x1="0" y1="0" x2="1" y2="1"><stop stopColor="#8b5cf6" /><stop offset="0.55" stopColor="#ec4899" /><stop offset="1" stopColor="#f97316" /></linearGradient><linearGradient id="fbs-b" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff" /><stop offset="1" stopColor="#ffe4f1" /></linearGradient></defs>
      <g className="fb-bubble"><path d="M20 22h56a12 12 0 0 1 12 12v26a12 12 0 0 1-12 12H48L31 87c-1.600 1.400-4 .3-4-1.900V72h-7A12 12 0 0 1 8 60V34a12 12 0 0 1 12-12Z" fill="url(#fbs-a)" /><path d="M20 22h56a12 12 0 0 1 12 12v5C64 30 32 30 8 42v-8a12 12 0 0 1 12-12Z" fill="#fff" opacity="0.22" /></g>
      <path className="fb-heart" d="M48 62S31 52.500 31 41.500c0-5 3.800-8.500 8.300-8.500 3.700 0 6.700 2 8.700 5.200 2-3.200 5-5.200 8.700-5.200 4.500 0 8.300 3.500 8.300 8.500C65 52.500 48 62 48 62Z" fill="url(#fbs-b)" />
      <g fill="#fbbf24"><path className="fb-star s1" d="m78 4 2.200 5.800L86 12l-5.800 2.200L78 20l-2.200-5.800L70 12l5.800-2.200Z" /><path className="fb-star s2" d="m14 6 1.600 4.400L20 12l-4.400 1.600L14 18l-1.600-4.400L8 12l4.400-1.600Z" /><circle className="fb-star s3" cx="48" cy="9" r="3" fill="#22d3ee" /></g>
    </svg>
  );
}

/** Chosen from the best to the worst; 5 is the best. */
const FACES = ["🤩", "😊", "😐", "🙁", "😣"];
export function RatingPick({ value, onChange, ratings, label, invalid }: { value: number | null; onChange: (v: number | null) => void; ratings: FeedbackConfig["ratings"]; label: string; invalid?: boolean }) {
  const best = [5, 4, 3, 2, 1]; const face = ratings.emoji || ratings.words;
  return (
    <div className="space-y-3" data-invalid={invalid || undefined}>
      {ratings.stars && <div role="radiogroup" aria-label={`${label}: 1 to 5 stars`} className="fb-stars flex gap-1">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} of 5 stars`} onClick={() => onChange(value === n ? null : n)} className="fb-starbtn"><Star aria-hidden className="size-7" fill={value !== null && n <= value ? "currentColor" : "none"} data-on={(value !== null && n <= value) || undefined} /></button>)}</div>}
      {face && <div role="radiogroup" aria-label={label} className="fb-faces grid grid-cols-5 gap-1.5 sm:gap-2">{best.map((n, i) => <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={ratings.labels[i]} onClick={() => onChange(value === n ? null : n)} className="fb-face">{ratings.emoji && <span aria-hidden className="fb-emoji">{FACES[i]}</span>}{ratings.words && <span className="text-[0.68rem] font-bold leading-tight sm:text-xs">{ratings.labels[i]}</span>}</button>)}</div>}
    </div>
  );
}
export function RatingShow({ value, labels }: { value: number | null; labels?: string[] }) { return value === null ? <span className="muted">–</span> : <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={labels?.[5 - value]}><span aria-hidden>{FACES[5 - value]}</span><span className="inline-flex text-[#d97706]" role="img" aria-label={`${value} of 5 stars`}>{[1, 2, 3, 4, 5].map((n) => <Star key={n} aria-hidden className="size-3.5" fill={n <= value ? "currentColor" : "none"} />)}</span></span>; }

export function FileList({ files }: { files: FileMeta[] }) {
  return !files.length ? null : <ul className="flex flex-wrap gap-2">{files.map((f) => <li key={f.id} className="max-w-full">{f.mime.startsWith("image/") ? <a href={`${fileUrl(f.id)}?inline=1`} target="_blank" rel="noreferrer" className="fb-shot" title={f.name}>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={`${fileUrl(f.id)}?inline=1`} alt={f.name} loading="lazy" /></a> : <a href={f.mime === "application/pdf" ? `${fileUrl(f.id)}?inline=1` : fileUrl(f.id)} target={f.mime === "application/pdf" ? "_blank" : undefined} rel="noreferrer" className="fb-file">{f.mime.startsWith("video/") ? <Play aria-hidden className="size-4 shrink-0" /> : <Paperclip aria-hidden className="size-4 shrink-0" />}<span className="min-w-0 truncate" data-no-translate>{f.name}</span><span className="shrink-0 muted">{fmtSize(f.size)}</span></a>}</li>)}</ul>;
}
/** The first and the last moment beside their words. */
export function Fact({ label, children }: { label: string; children: ReactNode }) { return <div className="min-w-0"><dt className="text-xs font-semibold muted">{label}</dt><dd className="mt-0.5 min-w-0 text-sm font-semibold break-words">{children}</dd></div>; }

const SAYS: Record<string, string> = { CREATED: "Feedback sent", MESSAGE: "Message", NOTE: "Internal note", STATUS: "Status changed", ASSIGNED: "Responsible person", PRIORITY: "Priority changed", CATEGORY: "Category changed", MODULE: "Module changed", TOPIC: "Linked work", ARCHIVED: "Archive", FILES_DELETED: "Files deleted" };
const MAIL: Record<string, string> = { sent: "E-mail sent", waiting: "E-mail waiting to be sent", failed: "E-mail not sent", handed_over: "E-mail handed over" };
/** Everything that happened, oldest first: messages as bubbles, changes as lines. */
export function Timeline({ entries, statuses, priorities, categories, mine }: { entries: Entry[]; statuses: FeedbackStatus[]; priorities: FeedbackPriority[]; categories: { key: string; name: string }[]; /** The reader is the person who sent it */ mine?: boolean }) {
  const what = (e: Entry): ReactNode => {
    const d = e.details as Record<string, string | number | boolean | null | undefined>;
    if (e.kind === "STATUS") return <span className="inline-flex flex-wrap items-center gap-1.5">{d.reopened ? <b>Reopened</b> : null}<StatusPill list={statuses} value={String(d.from)} /><span aria-hidden className="rtl:rotate-180">→</span><StatusPill list={statuses} value={String(d.to)} /></span>;
    if (e.kind === "PRIORITY") return <span className="inline-flex flex-wrap items-center gap-1.5"><span>Priority</span><PriorityPill list={priorities} value={d.to as string | null} /></span>;
    if (e.kind === "CATEGORY") return <><span>Category</span>: <b>{nameOf(categories, d.to)}</b></>; if (e.kind === "MODULE") return <><span>Module</span>: <b>{d.to || "–"}</b></>;
    if (e.kind === "ASSIGNED") return d.to ? <><span>Responsible</span>: <b data-no-translate>{d.to}</b></> : d.from ? <span>Nobody is responsible any more</span> : <span>Somebody is responsible for this now</span>; if (e.kind === "TOPIC") return d.to ? <><span>Linked to</span> <b data-no-translate>{d.to}</b></> : <span>Link to planned work removed</span>;
    if (e.kind === "ARCHIVED") return <span>{d.archived ? "Moved to the archive" : "Taken out of the archive"}</span>; return <span>{SAYS[e.kind] ?? e.kind}</span>;
  };
  return (
    <ol className="fb-line space-y-4" aria-label="History">
      {entries.map((e) => { const bubble = !!e.text || e.files.length > 0; const own = mine ? e.side === "USER" : e.side !== "USER"; return (
        <li key={e.id} className="fb-step" data-side={e.side} data-own={own || undefined} data-internal={e.internal || undefined}>
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs"><b className="text-sm" {...(e.by === "You" || e.by === "SampBidx team" ? {} : { "data-no-translate": "" })}>{e.by ?? "SampBidx"}</b>{e.internal && <Pill tone="#b45309">Internal</Pill>}{e.kind === "MESSAGE" && !!e.details.ask && <Pill tone="#b45309">Question</Pill>}<time className="muted" dateTime={e.at}>{fmtDateTime(e.at)}</time>{e.kind !== "MESSAGE" && e.kind !== "NOTE" && <span className="basis-full text-sm">{what(e)}</span>}</div>
          {bubble && <div className="fb-bub">{e.text && <p className="whitespace-pre-wrap break-words" data-no-translate>{e.text}</p>}<FileList files={e.files} /></div>}
          {!!e.mails?.length && <div className="mt-1.5 flex flex-wrap gap-1.5">{e.mails.map((m, i) => <Pill key={i} tone={m.state === "sent" ? "#15803d" : m.state === "failed" ? "#b91c1c" : "#475569"} title={m.problem ?? undefined}>{MAIL[m.state] ?? m.state}{m.to === "team" && <> (team)</>}</Pill>)}</div>}
        </li>); })}
    </ol>
  );
}
