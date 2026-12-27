"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Search } from "lucide-react";
import { Button, Empty, Input, Select } from "@/components/ui";
import { fmtNumber } from "@/lib/format";

export interface Sort<T> { key: string; label: string; by: (a: T, b: T) => number }
export const newest = <T,>(f: (x: T) => string | null | undefined) => (a: T, b: T) => (f(b) ?? "").localeCompare(f(a) ?? "");
const PAGE = 12;
/** A list with search, one filter, sorting and pages. Every row is drawn by `row`. */
export function RowList<T extends { id: string; state?: string; stateLabel?: string }>({ rows, text, sorts, row, empty, start }: { rows: T[]; /** What the search looks through */ text: (x: T) => string; sorts: Sort<T>[]; row: (x: T) => ReactNode; empty: ReactNode; start?: string }) {
  const [q, setQ] = useState(""), [state, setState] = useState(start ?? ""), [sort, setSort] = useState(sorts[0].key), [page, setPage] = useState(0);
  const states = useMemo(() => [...new Map(rows.filter((r) => r.state).map((r) => [r.state!, r.stateLabel!])).entries()], [rows]), found = useMemo(() => { const w = q.trim().toLowerCase(), by = sorts.find((s) => s.key === sort)!.by; return rows.filter((r) => (!state || r.state === state) && (!w || text(r).toLowerCase().includes(w))).sort(by); }, [rows, q, state, sort]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => setPage(0), [q, state, sort]);
  if (!rows.length) return <div className="xp-panel p-6">{empty}</div>;
  const pages = Math.ceil(found.length / PAGE), at = Math.min(page, Math.max(0, pages - 1));
  return (
    <section className="xp-panel overflow-hidden">
      <div className="flex flex-wrap items-center gap-3 border-b p-4"><label className="relative min-w-0 flex-1 basis-56"><Search aria-hidden className="pointer-events-none absolute inset-y-0 start-3.5 my-auto size-4 muted" /><Input aria-label="Search" placeholder="Search" className="!ps-10" value={q} onChange={(e) => setQ(e.target.value)} /></label>{states.length > 1 && <div className="min-w-0 flex-1 basis-40 sm:max-w-56"><Select aria-label="Status" value={state} onChange={(e) => setState(e.target.value)}><option value="">All statuses</option>{states.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></div>}<div className="min-w-0 flex-1 basis-40 sm:max-w-56"><Select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value)}>{sorts.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}</Select></div></div>
      {found.length ? <ul className="divide-y">{found.slice(at * PAGE, (at + 1) * PAGE).map((r) => <li key={r.id}>{row(r)}</li>)}</ul> : <div className="p-6"><Empty title="Nothing found" text="Try another word or status." action={<Button variant="outline" onClick={() => { setQ(""); setState(""); }}>Show all</Button>} /></div>}
      {pages > 1 && <div className="flex flex-wrap items-center justify-between gap-3 border-t p-4 text-sm"><span className="muted">{fmtNumber(at * PAGE + 1)} to {fmtNumber(Math.min(found.length, (at + 1) * PAGE))} of {fmtNumber(found.length)}</span><span className="flex gap-2"><Button size="sm" variant="outline" disabled={!at} onClick={() => setPage(at - 1)}>Previous</Button><Button size="sm" variant="outline" disabled={at >= pages - 1} onClick={() => setPage(at + 1)}>Next</Button></span></div>}
    </section>
  );
}
