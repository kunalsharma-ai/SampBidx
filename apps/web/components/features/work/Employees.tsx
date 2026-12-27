"use client";
import { useDeferredValue, useEffect, useState } from "react";
import { Search, Users } from "lucide-react";
import { WORK_STATUS, WORK_STATUS_INFO } from "@sampbidx/core";
import { Empty, Input, Select, Skeleton } from "@/components/ui";
import { cx } from "@/lib/format";
import { Failed } from "../ops/Work";
import { useQuery } from "../ops/bits";
import { Dot, Hero, Live, LoadMore, PersonCard, Tracked, useWork, Who, whoQuery, type Board } from "./kit";

const DOING: Record<string, string> = { bidding: "Worked on bidding today", costing: "Worked on costing today", followups: "Sent follow-ups today" };
/** A card for every employee, with search and filters. Only the cards in view are loaded. */
export function Employees() {
  const { q, set } = useQuery(); const [word, setWord] = useState(q.q ?? ""); const late = useDeferredValue(word.trim()); const base = whoQuery(q, ["teamId", "role", "status", "doing", "sort"]); const [size, setSize] = useState(24);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setSize(24), [base, late]);
  const { data: b, error, isValidating } = useWork<Board>(`/work/live?${base}${late ? `&q=${encodeURIComponent(late)}` : ""}&pageSize=${size}`);
  if (!b) return <div className="wk space-y-5">{error ? <Failed e={error} /> : <><Skeleton className="h-40" /><div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-96" />)}</div></>}</div>;
  return <div className="wk space-y-5"><Hero slim title="Employees" text="Status, current task and today's finished work of everybody you look after." aside={<><Live at={b.at} failed={!!error} /><Tracked light /></>} />
    <div className="flex flex-wrap items-center gap-2"><div className="relative min-w-48 flex-[1_1_14rem] sm:max-w-xs"><Search className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input aria-label="Search employees" placeholder="Name, employee ID or team" className="h-11! ps-9!" value={word} onChange={(e) => setWord(e.target.value)} /></div><Who q={q} set={set} teams={b.teams} person={false} />
      <Select aria-label="Today's work" className="h-11! w-56!" value={q.doing ?? ""} onChange={(e) => set({ doing: e.target.value })}><option value="">Any work today</option>{Object.entries(DOING).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
      <Select aria-label="Sort" className="h-11! w-48!" value={q.sort ?? "status"} onChange={(e) => set({ sort: e.target.value })}><option value="status">By status</option><option value="name">By name</option><option value="overdue">Overdue work first</option><option value="pending">Most pending bids</option><option value="active">Last active</option></Select></div>
    <div role="group" aria-label="Status" className="flex flex-wrap gap-2">{[null, ...WORK_STATUS].map((s) => { const on = (q.status ?? null) === s; return <button key={s ?? "all"} type="button" aria-pressed={on} title={s ? WORK_STATUS_INFO[s].text : undefined} onClick={() => set({ status: s })} className={cx("inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-bold transition", on ? "border-(--d1) bg-(--d1)/12 text-(--d1)" : "bg-(--surface-solid) hover:border-(--d1)")}>{s ? <Dot s={s} /> : <Users className="size-3.5" />}<span>{s ? WORK_STATUS_INFO[s].label : "Everyone"}</span><span className="tabular-nums">{s ? b.status[s] : b.headcount}</span></button>; })}</div>
    {!b.people.length ? <div className="desk-panel"><Empty icon={<Users className="size-7" />} title="Nobody matches" text="Change the search or the filters." /></div> : <div className={cx("grid gap-4 md:grid-cols-2 xl:grid-cols-3 min-[1900px]:grid-cols-4", isValidating && "transition-opacity")}>{b.people.map((p, i) => <PersonCard key={p.id} p={p} tz={b.timezone} activeTime={b.activeTime} i={i % 24} />)}</div>}
    <LoadMore shown={b.people.length} total={b.total} onMore={() => setSize(Math.min(100, size + 24))} />{b.total > 100 && b.people.length >= 100 && <p className="text-center text-sm muted">Search or filter to see others.</p>}</div>;
}
