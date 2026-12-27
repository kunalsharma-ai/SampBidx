"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { BadgeCheck, BriefcaseBusiness, Building2, Calculator, CircleDot, Clock3, FileInput, FileText, LogIn, Mail, Truck } from "lucide-react";
import { WORK_CATEGORIES, type WorkCategory } from "@sampbidx/core";
import { Button, Empty, Skeleton, errorText, useToast } from "@/components/ui";
import { Avatar } from "@/components/ui/Avatar";
import { api } from "@/lib/api";
import { cx, fmtDay } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { Failed } from "../ops/Work";
import { useQuery } from "../ops/bits";
import { DATED_PERIODS, PeriodButton } from "../bi/BiView";
import type { Q } from "../desk/kit";
import { clock, Hero, mins, personLink, Tracked, Who, whoQuery, useWork } from "./kit";

interface Entry { id: string; person: { id: string; name: string; photo: string | null; team: { id: string; name: string } | null }; category: WorkCategory; text: string; done: boolean; at: string; day: string; ref: string | null; title: string | null; link: string | null; spent: { minutes: number; what: string } | null }
interface Page { timezone: string; range: { label: string }; next: string | null; rows: Entry[] }
const LOOK: Record<WorkCategory, { I: typeof Mail; c: string }> = { session: { I: LogIn, c: "#64748b" }, request: { I: FileInput, c: "#0369a1" }, bid: { I: FileText, c: "#1d4ed8" }, costing: { I: Calculator, c: "#7c3aed" }, approval: { I: BadgeCheck, c: "#0f766e" }, followup: { I: Mail, c: "#0891b2" }, vendor: { I: Truck, c: "#b45309" }, client: { I: Building2, c: "#be185d" }, other: { I: BriefcaseBusiness, c: "#475569" } };

/** Entries of the activity log in the order they happened. New ones come in by themselves. */
export function Entries({ query, person }: { query: string; person?: boolean }) {
  const { data: first, error } = useWork<Page>(`/work/timeline?${query}`); const [more, setMore] = useState<Page[]>([]); const [busy, setBusy] = useState(false); const toast = useToast();
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setMore([]), [query]);
  if (!first) return error ? <Failed e={error} /> : <Skeleton className="h-96" />; const seen = new Set<string>(); const rows = [first, ...more].flatMap((p) => p.rows).filter((r) => !seen.has(r.id) && seen.add(r.id)); const next = (more.at(-1) ?? first).next;
  const load = async () => { setBusy(true); try { const p = await api<Page>(`/work/timeline?${query}&before=${encodeURIComponent(next!)}`); setMore((m) => [...m, p]); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  if (!rows.length) return <Empty icon={<Clock3 className="size-7" />} title="No recorded work" text="Nothing was recorded for the chosen dates and filters." />; const days = [...new Set(rows.map((r) => r.day))];
  return <div className="space-y-7">{days.map((d) => <section key={d} aria-label={fmtDay(d)}><h3 className="sticky top-16 z-10 mb-3 inline-block rounded-full border bg-(--surface-solid) px-3 py-1 text-xs font-extrabold">{fmtDay(d)}</h3><ol className="wk-line relative space-y-1">{rows.filter((r) => r.day === d).map((r, i) => { const { I, c } = LOOK[r.category]; return <motion.li key={r.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: Math.min(0.3, i * 0.02) }} className="relative flex gap-3 rounded-2xl py-2 pe-3 transition hover:bg-(--surface-2)/60 sm:gap-4">
    <span className="relative z-1 grid size-10 shrink-0 place-items-center rounded-2xl text-white" style={{ background: c }} title={WORK_CATEGORIES[r.category]}><I className="size-[18px]" /></span>
    <div className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-3 gap-y-0.5 pt-0.5"><time dateTime={r.at} className="w-16 shrink-0 text-sm font-bold tabular-nums">{clock(r.at, first.timezone)}</time><div className="min-w-0 flex-[1_1_14rem]"><div className="text-sm font-semibold"><span>{r.text}</span>{r.done && <CircleDot aria-label="Finished step" className="ms-1.5 inline size-3.5 text-(--ok)" />}</div><div className="flex flex-wrap items-center gap-x-2 text-xs muted">{r.ref && (r.link ? <Link href={`${APP}${r.link}`} className="font-mono font-bold text-(--accent) hover:underline" data-no-translate>{r.ref}</Link> : <span className="font-mono" data-no-translate>{r.ref}</span>)}{r.title && <span className="max-w-80 truncate" data-no-translate>{r.title}</span>}{!r.ref && <span>{WORK_CATEGORIES[r.category]}</span>}</div></div>
      {r.spent && <span className="inline-flex items-center gap-1 rounded-full bg-(--surface-2) px-2 py-0.5 text-xs font-semibold" title={r.spent.what}><Clock3 className="size-3" /><span className="tabular-nums">{mins(r.spent.minutes)}</span></span>}
      {!person && <Link href={personLink(r.person.id)} className="inline-flex w-44 min-w-0 items-center gap-2 text-sm hover:underline"><Avatar id={r.person.id} name={r.person.name} photo={r.person.photo} size={24} hideStatus /><span className="min-w-0 truncate" data-no-translate>{r.person.name}</span></Link>}</div></motion.li>; })}</ol></section>)}
    {next && <div className="text-center"><Button variant="outline" loading={busy} onClick={load}>Show earlier entries</Button></div>}</div>;
}
export const CategoryChips = ({ value, onChange }: { value?: string; onChange: (v: string | undefined) => void }) => <div role="group" aria-label="Kind of work" className="flex flex-wrap gap-2">{[undefined, ...(Object.keys(WORK_CATEGORIES) as WorkCategory[])].map((k) => { const on = value === k, I = k ? LOOK[k].I : null; return <button key={k ?? "all"} type="button" aria-pressed={on} onClick={() => onChange(k)} className={cx("inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold transition", on ? "border-(--d1) bg-(--d1)/12 text-(--d1)" : "bg-(--surface-solid) hover:border-(--d1)")}>{I && <I className="size-3.5" style={{ color: LOOK[k!].c }} />}<span>{k ? WORK_CATEGORIES[k] : "All work"}</span></button>; })}</div>;

export function Timeline() {
  const { q: raw, set } = useQuery(); const q: Q = { ...raw, period: raw.period ?? "today" }; const { data } = useApi<{ teams: { id: string; name: string }[] }>("/work/targets", { dedupingInterval: 60_000 }); const query = `${whoQuery(q)}${q.category ? `&category=${q.category}` : ""}`;
  return <div className="wk space-y-5"><Hero slim title="Activity timeline" text="Every recorded step of work with its time, bid and person. Time spent is shown only where the start and the end are recorded." aside={<Tracked light />} /><div className="flex flex-wrap items-center gap-2"><PeriodButton periods={DATED_PERIODS} key={`${q.period}${q.from}${q.to}`} q={q} set={set} /><Who q={q} set={set} teams={data?.teams ?? []} /></div><CategoryChips value={q.category} onChange={(category) => set({ category })} /><div className="desk-panel p-4 sm:p-6"><Entries query={query} /></div></div>;
}
