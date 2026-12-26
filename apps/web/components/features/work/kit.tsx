"use client";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { ExternalLink, Eye, Info, ListTree, WifiOff } from "lucide-react";
import { figureOf, RATE_DEFS, targetLabel, TARGET_PERIODS, WORK_FIGURES, WORK_STATUS, WORK_STATUS_INFO, WORK_TRACKED, type AbsenceKind, type DueCounts, type TargetState, type WorkCounts, type WorkGroup, type WorkKey, type WorkRates, type WorkStatus } from "@sampbidx/core";
import { AnimatedNumber, Badge, Button, Empty, Modal, Select, Skeleton } from "@/components/ui";
import { Avatar } from "@/components/ui/Avatar";
import { cx, dateLocale, fmtDateTime, timeAgo } from "@/lib/format";
import { useApi, useMe } from "@/lib/hooks";
import { useConnection, useRealtime } from "@/lib/realtime";
import { APP } from "@/lib/routing";
import { Failed } from "../ops/Work";
import { One, useAct } from "../ops/bits";
import type { Q, SetQ } from "../desk/kit";

export interface TaskRef { text: string; at: string; ref: string | null; link: string | null }
export interface Employee { id: string; name: string; title: string | null; role: "SUPER_ADMIN" | "ADMIN" | "MEMBER"; code: string | null; team: { id: string; name: string } | null; photo: string | null; managers: { id: string; name: string }[]; gone: boolean }
export interface LiveState { status: WorkStatus; since: string | null; absence: { kind: AbsenceKind; label: string; until: string } | null; loginAt: string | null; firstAt: string | null; lastActiveAt: string | null; lastWorkAt: string | null; activeMinutes: number; awayMinutes: number; current: TaskRef | null; lastDone: TaskRef | null; quiet: number; workingHours: boolean }
export interface Row extends Employee, LiveState { counts: WorkCounts; due: DueCounts; rates: WorkRates; targets: TargetState[] }
export interface TeamTarget extends TargetState { team: { id: string; name: string } }
export interface Board {
  at: string; today: string; timezone: string; dayPassed: number | null; own: boolean; canManage: boolean; canConfigure: boolean; teams: { id: string; name: string }[]; hours: { hour: number; bids: number; costings: number; followups: number; all: number }[]; totals: WorkCounts; rates: WorkRates; due: DueCounts; teamTargets: TeamTarget[]; activeTime: boolean;
  status: Record<WorkStatus, number>; doing: Record<"bidding" | "costing" | "followups", number>; headcount: number; attention: { id: string; name: string; photo: string | null; bids: number; followups: number }[]; total: number; page: number; pageSize: number; people: Row[];
}
export const ROLE: Record<Employee["role"], string> = { SUPER_ADMIN: "Super Admin", ADMIN: "Bid Manager", MEMBER: "Bid Executive" };
export const COLOR = { bids: "var(--wk-bid)", costings: "var(--wk-cost)", followups: "var(--wk-fu)" };
export const personLink = (id: string) => `${APP}/work/people/${id}`;
export const clock = (d: string | null | undefined, tz: string) => (d ? new Date(d).toLocaleTimeString(dateLocale(), { hour: "2-digit", minute: "2-digit", timeZone: tz }) : "–");
/** Leave ends with its last day, everything else at a moment. Both in the time zone of the organisation. */
export const until = (a: { kind: AbsenceKind; until: string }, tz: string) => { const d = new Date(+new Date(a.until) - 60_000); return a.kind === "LEAVE" ? d.toLocaleDateString(dateLocale(), { day: "numeric", month: "short", timeZone: tz }) : new Date(a.until).toLocaleString(dateLocale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: tz }); };
/** A moment in the time zone of the organisation, the same for everybody who looks at it. */
export const when = (d: string, tz: string) => new Date(d).toLocaleString(dateLocale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: tz });
/** Days inside a label of the server, such as "2026-12-21 to 2026-12-27", written the way the reader writes dates. */
export const dates = (s: string) => s.replace(/\d{4}-\d{2}-\d{2}/g, (d) => new Date(`${d}T12:00:00Z`).toLocaleDateString(dateLocale(), { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }));
export const mins = (n: number | null | undefined) => (n === null || n === undefined ? "–" : n < 60 ? `${Math.round(n)}m` : `${Math.floor(n / 60)}h ${Math.round(n % 60)}m`);

/** Figures that follow the work: they change as soon as somebody finishes something, and at the latest after 45 seconds. */
export function useWork<T>(path: string | null) {
  const r = useApi<T>(path, { refreshInterval: 45_000, keepPreviousData: true, dedupingInterval: 1000 }); const { mutate } = r; const wait = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Several changes in a moment lead to one request.
  const soon = useCallback((ms: number) => { if (wait.current) return; wait.current = setTimeout(() => { wait.current = null; void mutate(); }, ms); }, [mutate]);
  useEffect(() => () => { if (wait.current) clearTimeout(wait.current); }, []);
  useRealtime("work", () => soon(300 + Math.random() * 900)); useRealtime("presence", () => soon(3000)); return r;
}

export function Live({ at, failed }: { at: string | undefined; failed?: boolean }) {
  const c = useConnection(); const live = c.live && !failed;
  return <span role="status" className="wk-glass inline-flex items-center gap-2 px-3 py-1.5 text-xs font-bold" title={at ? fmtDateTime(at) : undefined}>{live ? <span className="relative grid size-2.5"><span aria-hidden className="wk-ping absolute inset-0 rounded-full bg-[#4ade80]" /><span className="relative rounded-full bg-[#4ade80]" /></span> : <WifiOff className="size-3.5 text-[#fcd34d]" />}<span>{live ? "Live" : "Not live, reconnecting"}</span></span>;
}

export function StatusPill({ s, small }: { s: WorkStatus; small?: boolean }) {
  const i = WORK_STATUS_INFO[s];
  return <span title={i.text} className={cx("inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full font-bold", small ? "px-2 py-0.5 text-[0.7rem]" : "px-2.5 py-1 text-xs")} style={{ background: `color-mix(in oklab, ${i.color} 15%, var(--surface-solid))`, color: `color-mix(in oklab, ${i.color} 62%, var(--text))` }}><Dot s={s} /><span>{i.label}</span></span>;
}
/** The shape differs too, so the status can be read without seeing colours. */
export function Dot({ s, size = 9 }: { s: WorkStatus; size?: number }) {
  const c = WORK_STATUS_INFO[s].color; const hollow = s === "OFFLINE" || s === "INACTIVE";
  return <span aria-hidden className="relative inline-block shrink-0" style={{ width: size, height: size }}>{s === "PROGRESS" && <span className="wk-ping absolute inset-0 rounded-full" style={{ background: c }} />}<span className={cx("relative block size-full", s === "BUSY" ? "rounded-[2px]" : "rounded-full")} style={hollow ? { border: `2.5px solid ${c}` } : { background: s === "AWAY" ? `conic-gradient(${c} 50%, color-mix(in oklab, ${c} 35%, transparent) 0)` : c }} /></span>;
}

export function Hero({ title, text, children, aside, slim }: { title: ReactNode; text?: string; children?: ReactNode; aside?: ReactNode; slim?: boolean }) {
  return <header className={cx("wk-hero px-5 py-6 sm:px-8", slim ? "slim sm:py-7" : "sm:py-8")}><div className="flex flex-wrap items-start justify-between gap-4"><div className="min-w-0 max-w-2xl"><h1 className={cx("font-extrabold leading-tight tracking-tight text-balance", slim ? "text-2xl md:text-[2rem]" : "text-3xl md:text-[2.6rem]")}>{title}</h1>{text && <p className="mt-2 max-w-xl text-sm leading-relaxed text-white/85">{text}</p>}</div>{aside && <div className="flex flex-wrap items-center gap-2">{aside}</div>}</div>{children}</header>;
}

/** What is and is not recorded. Everybody sees the same text, also the people it is about. */
export function Tracked({ light }: { light?: boolean }) {
  const [open, setOpen] = useState(false); const box = useRef<HTMLButtonElement>(null);
  return <><button ref={box} type="button" onClick={() => setOpen(true)} className={cx("inline-flex items-center gap-2 text-xs font-bold", light ? "wk-glass px-3 py-1.5" : "rounded-full border px-3 py-1.5 hover:border-(--d1)")}><Eye className="size-3.5" /><span>What is tracked</span></button>
    {/* Outside the coloured band, which would give the window its white text and its limits */}
    {open && createPortal(<Modal open wide icon={Eye} onClose={() => setOpen(false)} title="What is tracked, and what is not"><div className="space-y-5 text-sm"><Note />
      <div className="grid gap-5 md:grid-cols-2"><div><h3 className="font-extrabold">Recorded</h3><ul className="mt-2 list-disc space-y-1.5 ps-5">{WORK_TRACKED.filter((t) => t.on).map((t) => <li key={t.text}>{t.text}</li>)}</ul></div><div><h3 className="font-extrabold">Never recorded</h3><ul className="mt-2 list-disc space-y-1.5 ps-5">{WORK_TRACKED.filter((t) => !t.on).map((t) => <li key={t.text}>{t.text}</li>)}</ul></div></div>
      <div><h3 className="font-extrabold">Status</h3><dl className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2">{WORK_STATUS.map((s) => <div key={s} className="flex items-start gap-3"><dt className="w-28 shrink-0"><StatusPill s={s} small /></dt><dd className="muted">{WORK_STATUS_INFO[s].text}</dd></div>)}</dl></div>
      <details className="rounded-2xl border p-4"><summary className="cursor-pointer font-extrabold">How every figure is counted</summary><dl className="mt-3 space-y-2">{Object.entries(WORK_FIGURES).map(([k, f]) => <div key={k}><dt className="font-semibold">{f.label}</dt><dd className="muted">{f.def}</dd></div>)}</dl></details></div></Modal>, box.current?.closest(".ws") ?? document.body)}</>;
}
export const Note = ({ className }: { className?: string }) => <p className={cx("flex items-start gap-2.5 rounded-2xl bg-(--surface-2) px-4 py-3 text-sm", className)}><Info className="mt-0.5 size-4 shrink-0 text-(--d1)" /><span>Being online only means that the application is open. It says nothing about how much somebody works. Work is counted from finished steps in the bidding records, never from clicks.</span></p>;

/** Team, person and role in one line, kept in the address. */
export function Who({ q, set, teams, person = true }: { q: Q; set: SetQ; teams: { id: string; name: string }[]; person?: boolean }) {
  const { data: me } = useMe(); const { data } = useApi<{ people: { id: string; name: string; team: { id: string } | null }[] }>(person && me?.level !== "member" ? "/work/targets" : null, { dedupingInterval: 60_000 }); if (me?.level === "member") return null;
  return <>{teams.length > 1 && <Select aria-label="Team" className="h-11! w-44!" value={q.teamId ?? ""} onChange={(e) => set({ teamId: e.target.value, userId: undefined })}><option value="">All teams</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</Select>}
    <Select aria-label="Role" className="h-11! w-40!" value={q.role ?? ""} onChange={(e) => set({ role: e.target.value, userId: undefined })}><option value="">All roles</option>{Object.entries(ROLE).filter(([k]) => k !== "SUPER_ADMIN" || me?.level === "super").map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
    {person && <div className="w-52"><One label="Employee" placeholder="All employees" options={(data?.people ?? []).map((p) => ({ value: p.id, label: p.name }))} value={q.userId ?? ""} onChange={(v) => set({ userId: v || undefined })} /></div>}</>;
}
export const whoQuery = (q: Q, keys = ["teamId", "role", "userId", "period", "from", "to"]) => new URLSearchParams(Object.fromEntries(keys.filter((k) => q[k]).map((k) => [k, q[k]]))).toString();

/** One target as a filling bar, with words for the state so nobody needs the colour. */
export function TargetBar({ t, compact }: { t: TargetState; compact?: boolean }) {
  const p = Math.min(100, Math.round((t.done / t.value) * 100)), done = t.done >= t.value, u = t.metric === ("completion" as WorkKey) ? "%" : ""; const c = done ? "var(--ok)" : "var(--d1)";
  return <div><div className="flex items-baseline justify-between gap-2 text-xs"><span className="min-w-0 truncate font-semibold">{targetLabel(t.metric)}</span><span className="shrink-0 tabular-nums"><b>{t.done}{u}</b><span className="muted"> / {t.value}{u}</span></span></div>
    <div role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100} aria-label={targetLabel(t.metric)} className={cx("mt-1 overflow-hidden rounded-full bg-(--surface-2)", compact ? "h-1.5" : "h-2.5")}><motion.div className="h-full rounded-full" style={{ background: done ? c : "linear-gradient(90deg, var(--d1), var(--wk-fu))" }} initial={{ width: 0 }} animate={{ width: `${p}%` }} transition={{ duration: 0.8, ease: "easeOut" }} /></div>
    {!compact && <div className="mt-1 flex justify-between gap-2 text-xs muted"><span>{TARGET_PERIODS[t.period]}</span><span className={cx(done && "font-bold text-(--ok)")}>{done ? "Reached" : t.value < t.full ? "Smaller because of leave" : ""}</span></div>}</div>;
}

const R = 32, LEN = 2 * Math.PI * R;
/** A rate as a ring. Without enough cases it says so instead of showing a number. */
export function Meter({ value, label, def, color = "var(--d1)", unit = "%", of }: { value: number | null; label: string; def: string; color?: string; unit?: string; of?: ReactNode }) {
  return <div className="flex min-w-0 items-center gap-3" title={def}><div className="relative grid size-20 shrink-0 place-items-center"><svg viewBox="0 0 80 80" className="absolute inset-0 -rotate-90" aria-hidden><circle cx="40" cy="40" r={R} fill="none" stroke="var(--surface-2)" strokeWidth="8" />{value !== null && value > 0 && <motion.circle cx="40" cy="40" r={R} fill="none" stroke={color} strokeWidth="8" strokeLinecap="round" strokeDasharray={LEN} initial={{ strokeDashoffset: LEN }} animate={{ strokeDashoffset: LEN * (1 - Math.min(100, value) / 100) }} transition={{ duration: 0.9, ease: "easeOut" }} />}</svg><b className="text-base tabular-nums">{value === null ? "–" : `${Math.round(value)}${unit}`}</b></div><div className="min-w-0"><div className="text-sm font-bold leading-tight">{label}</div><div className="mt-0.5 text-xs muted">{value === null ? <span>Nothing to measure yet</span> : of}</div></div></div>;
}
export const RATES: { key: keyof WorkRates & keyof typeof RATE_DEFS; label: string; color: string }[] = [{ key: "completion", label: "Completed of what was due", color: "var(--wk-bid)" }, { key: "onTime", label: "Finished in time", color: "var(--wk-fu)" }, { key: "firstTime", label: "Costings accepted the first time", color: "var(--wk-cost)" }];
export function Rates({ r, due }: { r: WorkRates; due: DueCounts }) {
  return <div className="grid gap-5 sm:grid-cols-3">{RATES.map((x) => <Meter key={x.key} label={x.label} def={RATE_DEFS[x.key]} color={x.color} value={r[x.key]} of={x.key === "completion" ? <><span className="tabular-nums">{due.done} / {due.due}</span></> : x.key === "onTime" ? <><span className="tabular-nums">{due.onTime} / {due.done}</span></> : null} />)}</div>;
}

/** A figure that opens the records behind it. */
export function Fig({ k, c, onOpen, loud, big }: { k: WorkKey; c: WorkCounts; onOpen: (k: WorkKey) => void; loud?: boolean; big?: boolean }) {
  const f = figureOf(k), v = c[k];
  return <button type="button" disabled={!v} onClick={() => onOpen(k)} title={f.def} className="group min-w-0 rounded-xl px-2.5 py-2 text-start transition enabled:hover:bg-(--surface-2)"><AnimatedNumber value={v} className={cx("block font-extrabold leading-none tabular-nums", big ? "text-3xl" : "text-xl", loud && v > 0 && "text-(--bad)")} /><span className="mt-1 block text-xs font-medium leading-tight muted group-enabled:group-hover:text-(--text)">{f.label}</span></button>;
}

interface Records { figure: WorkKey; timezone: string; label: string; def: string; now: boolean; range: string | null; limit: number; rows: { key: string; person: { id: string; name: string }; what: string; at: string | null; ref: string | null; title: string | null; link: string | null }[] }
export function RecordsModal({ figure, query, onClose }: { figure: WorkKey; query: string; onClose: () => void }) {
  const { data: d, error } = useApi<Records>(`/work/records?figure=${figure}&${query}`);
  return <Modal open wide onClose={onClose} icon={ListTree} title={figureOf(figure).label} text={figureOf(figure).def}>{error ? <Failed e={error} /> : !d ? <Skeleton className="h-60" /> : !d.rows.length ? <Empty icon={<ListTree className="size-6" />} title="No records" text="There is nothing behind this figure for the chosen dates and people." /> : <div className="space-y-3"><div className="flex flex-wrap gap-2 text-xs"><Badge tone="accent">{d.rows.length}</Badge><span className="muted">{d.now ? "The state now" : d.range}</span>{d.rows.length >= d.limit && <span className="muted">Only the newest are listed</span>}</div>
    <div className="overflow-hidden rounded-2xl border bg-(--surface-solid)"><div className="scroll-thin max-h-[60vh] overflow-auto"><table className="tbl text-sm"><thead><tr><th>Bid</th><th>What</th><th>Employee</th><th>{d.now ? "Due" : "When"}</th></tr></thead><tbody>{d.rows.map((r) => <tr key={r.key}><td className="min-w-48">{r.link ? <Link className="inline-flex items-center gap-1 font-mono text-xs font-bold text-(--accent) hover:underline" href={`${APP}${r.link}`} data-no-translate>{r.ref}<ExternalLink className="size-3" /></Link> : <span className="muted">Not visible to you</span>}{r.title && <div className="max-w-72 truncate" data-no-translate>{r.title}</div>}</td><td>{r.what}</td><td data-no-translate>{r.person.name}</td><td className="whitespace-nowrap">{r.at ? when(r.at, d.timezone) : "–"}</td></tr>)}</tbody></table></div></div></div>}</Modal>;
}

export const Task = ({ t, label, empty }: { t: TaskRef | null; label: string; empty: string }) => <div className="min-w-0"><div className="text-[0.7rem] font-bold uppercase tracking-wide muted">{label}</div>{t ? <div className="mt-0.5 text-sm leading-snug"><span>{t.text}</span>{t.ref && <> {t.link ? <Link href={`${APP}${t.link}`} className="font-mono text-xs font-bold text-(--accent) hover:underline" data-no-translate>{t.ref}</Link> : <span className="font-mono text-xs" data-no-translate>{t.ref}</span>}</>}<span className="ms-1 text-xs muted">{timeAgo(t.at)}</span></div> : <div className="mt-0.5 text-sm muted">{empty}</div>}</div>;

/** The profile card of one employee. */
export function PersonCard({ p, tz, activeTime, i }: { p: Row; tz: string; activeTime: boolean; i: number }) {
  const s = WORK_STATUS_INFO[p.status], c = p.counts, t = p.targets.find((x) => x.period === "DAY") ?? p.targets[0];
  const n = (label: string, v: number, color: string, title: string) => <div className="min-w-0 rounded-xl px-2 py-2 text-center" style={{ background: `color-mix(in oklab, ${color} 9%, var(--surface-solid))` }} title={title}><AnimatedNumber value={v} className="block text-xl font-extrabold leading-none tabular-nums" /><span className="mt-1 block text-[0.7rem] font-semibold leading-tight muted">{label}</span></div>;
  return <motion.article className="wk-card" style={{ ["--tone" as string]: s.color }} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: Math.min(0.3, i * 0.03), duration: 0.35 }}>
    <div className="relative flex items-start gap-3 p-4 pb-3"><Avatar id={p.id} name={p.name} photo={p.photo} size={52} hideStatus ring={`color-mix(in oklab, ${s.color} 70%, transparent)`} /><div className="min-w-0 flex-1"><Link href={personLink(p.id)} className="block truncate text-base font-extrabold leading-tight hover:underline" data-no-translate>{p.name}</Link><div className="mt-0.5 truncate text-xs muted">{p.title ? <span data-no-translate>{p.title}</span> : <span>{ROLE[p.role]}</span>}{p.code && <span data-no-translate> · {p.code}</span>}</div><div className="mt-1.5"><StatusPill s={p.status} small /></div></div></div>
    <dl className="grid grid-cols-3 gap-2 px-4 text-xs"><div><dt className="muted">Signed in</dt><dd className="font-bold tabular-nums">{clock(p.loginAt ?? p.firstAt, tz)}</dd></div><div><dt className="muted">Last active</dt><dd className="font-bold">{p.lastActiveAt ? timeAgo(p.lastActiveAt) : "–"}</dd></div><div>{activeTime ? <><dt className="muted">In the app</dt><dd className="font-bold tabular-nums">{mins(p.activeMinutes)}</dd></> : <><dt className="muted">Pending</dt><dd className="font-bold tabular-nums">{c.bid_pending}</dd></>}</div></dl>
    <div className="mt-3 grid grid-cols-3 gap-2 px-4">{n("Bids", c.bid_submitted, COLOR.bids, figureOf("bid_submitted").def)}{n("Costings", c.cost_completed, COLOR.costings, figureOf("cost_completed").def)}{n("Follow-ups", c.followups, COLOR.followups, figureOf("followups").def)}</div>
    <div className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 px-4 text-xs"><span><b className="tabular-nums">{c.activities}</b> <span className="muted">finished</span></span><span><b className="tabular-nums">{c.bid_progress}</b> <span className="muted">in progress</span></span><span><b className="tabular-nums">{c.bid_pending + c.fu_pending}</b> <span className="muted">pending</span></span>{c.bid_overdue + c.fu_overdue > 0 && <span className="text-(--bad)"><b className="tabular-nums">{c.bid_overdue + c.fu_overdue}</b> <span>overdue</span></span>}</div>
    <div className="mt-3 flex-1 space-y-2.5 border-t px-4 py-3">{p.absence ? <div className="text-sm"><b>{p.absence.label}</b> <span className="muted">until</span> <span className="tabular-nums">{until(p.absence, tz)}</span></div> : <Task t={p.current} label="Now" empty="No task open" />}<Task t={p.lastDone} label="Last completed" empty="Nothing completed yet" />{t && <TargetBar t={t} compact />}</div>
    <div className="flex items-center justify-between gap-2 border-t bg-(--surface-2)/50 px-4 py-2.5 text-xs"><span className="min-w-0 truncate"><span className="muted">{p.role === "MEMBER" ? "Bid Manager" : "Role"}</span> <span className="font-semibold">{p.role === "MEMBER" ? <span data-no-translate>{p.managers.map((m) => m.name).join(", ") || "–"}</span> : ROLE[p.role]}</span></span><Link href={personLink(p.id)} className="shrink-0 font-bold text-(--d1) hover:underline">Details</Link></div>
  </motion.article>;
}
export const GROUPS: { key: WorkGroup; title: string; keys: WorkKey[]; open: WorkKey[] }[] = [
  { key: "bidding", title: "Bidding", keys: ["rfq_assigned", "rfq_processed", "bid_created", "bid_submitted", "bid_completed", "bid_won", "bid_lost", "bid_rejected"], open: ["bid_progress", "bid_pending", "bid_hold", "bid_client", "bid_overdue"] },
  { key: "costing", title: "Costing", keys: ["cost_prepared", "cost_completed", "cost_revised", "cost_approved", "cost_rejected", "reviews"], open: ["cost_pending", "cost_progress", "cost_waiting"] },
  { key: "followups", title: "Follow-ups", keys: ["followups", "fu_client", "fu_vendor", "fu_manual", "fu_auto", "fu_replies", "fu_failed"], open: ["fu_pending", "fu_overdue", "fu_tomorrow"] },
];
export const LoadMore = ({ shown, total, onMore }: { shown: number; total: number; onMore: () => void }) => shown >= total ? null : <div className="flex flex-col items-center gap-2 py-2 text-sm"><span className="muted tabular-nums">{shown} / {total}</span><Button variant="outline" onClick={onMore}>Show more</Button></div>;
export function Confirm({ title, text, confirm, onYes, onClose }: { title: string; text: string; confirm: string; onYes: () => Promise<unknown>; onClose: () => void }) {
  const { act, busy } = useAct(); return <Modal open onClose={onClose} title={title} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={!!busy} onClick={async () => { if (await act("yes", onYes)) onClose(); }}>{confirm}</Button></>}><p className="text-sm">{text}</p></Modal>;
}
