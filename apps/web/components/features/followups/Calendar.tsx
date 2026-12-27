"use client";
import { useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button, Skeleton } from "@/components/ui";
import { cx } from "@/lib/format";
import { useApi, useMe } from "@/lib/hooks";
import { One, useQuery } from "../ops/bits";
import { Failed } from "../ops/Work";
import { Drawer } from "./Drawer";
import { LOOK, addDays, dayIn, timeIn, useOptions, type Follow, type Items } from "./shared";

type View = "day" | "week" | "month"; type By = "" | "employee" | "client";
const DONE = ["SENT", "AWAITING", "RESPONDED", "COMPLETED", "CANCELLED"];
const label = (d: string, o: Intl.DateTimeFormatOptions) => new Date(`${d}T12:00:00Z`).toLocaleDateString(undefined, { ...o, timeZone: "UTC" });
const monday = (d: string) => addDays(d, -((new Date(`${d}T12:00:00Z`).getUTCDay() + 6) % 7));

/** Follow-ups by day, in the time zone of the company. Overdue ones stay on the day they were due and are red. */
/** A finished follow-up stands on the day it was sent or closed, an open one on the day it is due. */
const moment = (f: Follow) => (DONE.includes(f.status) ? f.sentAt ?? f.completedAt : null) ?? f.dueAt;

export function Calendar() {
  const { data: me } = useMe(); const { q, set } = useQuery(); const { data: o } = useOptions(); const [open, setOpen] = useState<string | null>(null);
  const view = (["day", "week", "month"].includes(q.span) ? q.span : "month") as View, by = (q.by ?? "") as By; const now = new Date().toISOString().slice(0, 10); const at = /^\d{4}-\d{2}-\d{2}$/.test(q.at ?? "") ? q.at : now;
  const first = view === "day" ? at : view === "week" ? monday(at) : monday(`${at.slice(0, 7)}-01`);
  const lastOf = new Date(Date.UTC(Number(at.slice(0, 4)), Number(at.slice(5, 7)), 0, 12)).toISOString().slice(0, 10); const last = view === "day" ? at : view === "week" ? addDays(first, 6) : addDays(monday(lastOf), 6);
  const days: string[] = []; for (let d = first; d <= last; d = addDays(d, 1)) days.push(d);
  const qs = new URLSearchParams({ from: first, to: last, pageSize: "500", ...(q.employee ? { employee: q.employee } : {}), ...(q.clientId ? { clientId: q.clientId } : {}), ...(q.show === "overdue" ? { status: "OVERDUE" } : q.show === "upcoming" ? { status: "SCHEDULED,DUE_TODAY,IN_PROGRESS" } : {}) });
  const { data: d, error, mutate } = useApi<Items>(`/follow-up-center/items?${qs}`, { keepPreviousData: true, refreshInterval: 60_000 });
  const tz = d?.timezone ?? "UTC", today = d?.today ?? now; const list = [...(d?.items ?? [])].filter((f) => f.status !== "CANCELLED").sort((a, b) => moment(a).localeCompare(moment(b)));
  const on = (day: string, l = list) => l.filter((f) => dayIn(moment(f), tz) === day);
  const move = (n: number) => { if (view !== "month") return set({ at: addDays(at, n * (view === "day" ? 1 : 7)) }); const x = new Date(Date.UTC(Number(at.slice(0, 4)), Number(at.slice(5, 7)) - 1 + n, 1, 12)); set({ at: x.toISOString().slice(0, 10) }); };
  const title = view === "month" ? label(`${at.slice(0, 7)}-01`, { month: "long", year: "numeric" }) : view === "day" ? label(at, { weekday: "short", day: "numeric", month: "short", year: "numeric" }) : `${label(first, { day: "numeric", month: "short" })} – ${label(last, { day: "numeric", month: "short", year: "numeric" })}`;
  const lanes = by ? [...new Map(list.map((f) => (by === "employee" ? [f.assignee.id, f.assignee.name ?? "—"] : [f.client?.id ?? "", f.client?.name ?? "—"]) as [string, string])).entries()].sort((a, b) => a[1].localeCompare(b[1])) : [];
  const chip = (f: Follow, full?: boolean) => <button key={f.id} type="button" onClick={() => setOpen(f.id)} title={`${timeIn(moment(f), tz)} ${f.bid?.title ?? f.action}`} className={cx("block w-full min-w-0 rounded-lg px-2 py-1 text-start text-xs transition hover:brightness-95", DONE.includes(f.status) && "opacity-60")} style={{ background: `color-mix(in srgb, ${LOOK[f.status].color} 13%, transparent)`, borderInlineStart: `3px solid ${LOOK[f.status].color}` }}><span className="flex min-w-0 gap-1.5" data-no-translate><b className="shrink-0 tabular-nums">{timeIn(moment(f), tz)}</b><span className="truncate">{f.client?.name ?? f.bid?.title ?? f.action}</span></span>{full && <span className="mt-0.5 block truncate muted" data-no-translate>{f.bid?.ref} · {f.bid?.title ?? f.action} · {f.assignee.name}</span>}</button>;
  if (error && !d) return <Failed e={error} />;
  const seg = <T extends string>(name: string, items: [T, string][], now: T, put: (v: T) => void) => <div role="group" aria-label={name} className="flex rounded-(--radius-sm) border p-1">{items.map(([k, l]) => <button key={k} type="button" aria-pressed={now === k} onClick={() => put(k)} className={cx("rounded-lg px-3 py-1.5 text-sm font-semibold", now === k ? "bg-(--accent) text-(--accent-ink)" : "muted hover:text-(--text)")}>{l}</button>)}</div>;
  return (
    <div data-calendar={view}>
      <div className="card mb-4 flex flex-wrap items-center gap-3 p-3">
        <div className="flex items-center gap-1"><Button size="sm" variant="ghost" aria-label="Earlier" icon={<ChevronLeft className="size-4" />} onClick={() => move(-1)} /><Button size="sm" variant="soft" onClick={() => set({ at: today })}>Today</Button><Button size="sm" variant="ghost" aria-label="Later" icon={<ChevronRight className="size-4" />} onClick={() => move(1)} /></div>
        <h2 className="min-w-max flex-1 text-lg font-extrabold" data-no-translate>{title}</h2>
        {seg("Period", [["day", "Day"], ["week", "Week"], ["month", "Month"]], view, (v) => set({ span: v }))}
        {seg("Group", [["", "All"], ...(me?.level !== "member" ? [["employee", "By employee"] as [By, string]] : []), ["client", "By client"]], by, (v) => set({ by: v, ...(v && view === "month" ? { span: "week" } : {}) }))}
        {seg("Show", [["", "All"], ["overdue", "Overdue"], ["upcoming", "Upcoming"]], q.show ?? "", (v) => set({ show: v }))}
        {me?.level !== "member" && <div className="w-44"><One label="Employee" placeholder="Every employee" options={(o?.people ?? []).map((p) => ({ value: p.id, label: p.name }))} value={q.employee ?? ""} onChange={(v) => set({ employee: v })} /></div>}
        <div className="w-44"><One label="Client" placeholder="Every client" options={(o?.clients ?? []).map((p) => ({ value: p.id, label: p.name }))} value={q.clientId ?? ""} onChange={(v) => set({ clientId: v })} /></div>
      </div>
      {!d ? <Skeleton className="h-96" /> : by && view !== "month" ? (
        <div className="card overflow-x-auto"><table className="w-full border-collapse text-sm" style={{ minWidth: view === "week" ? 900 : 420 }}><thead><tr className="border-b text-start"><th className="w-44 p-3 text-start text-xs muted">{by === "employee" ? "Employee" : "Client"}</th>{days.map((x) => <th key={x} className={cx("p-3 text-start text-xs", x === today ? "text-(--accent)" : "muted")} data-no-translate>{label(x, { weekday: "short", day: "numeric" })}</th>)}</tr></thead>
          <tbody>{!lanes.length ? <tr><td colSpan={days.length + 1} className="p-8 text-center text-sm muted">No follow-ups in this period.</td></tr> : lanes.map(([k, n]) => { const mine = list.filter((f) => (by === "employee" ? f.assignee.id : f.client?.id ?? "") === k); return <tr key={k} className="border-b align-top last:border-0"><th scope="row" className="p-3 text-start font-semibold" data-no-translate>{n}</th>{days.map((x) => <td key={x} className="p-1.5"><div className="grid gap-1">{on(x, mine).map((f) => chip(f, view === "day"))}</div></td>)}</tr>; })}</tbody></table></div>
      ) : view === "day" ? (
        <div className="card space-y-2 p-4">{!on(at).length ? <p className="p-8 text-center text-sm muted">No follow-ups on this day.</p> : on(at).map((f) => chip(f, true))}</div>
      ) : (
        <div className="card overflow-hidden"><div className="grid grid-cols-7 border-b max-md:hidden">{days.slice(0, 7).map((x) => <div key={x} className="p-2 text-center text-xs font-semibold muted" data-no-translate>{label(x, { weekday: "short" })}</div>)}</div>
          <div className="grid grid-cols-1 md:grid-cols-7">{days.map((x) => { const l = on(x); const out = view === "month" && x.slice(0, 7) !== at.slice(0, 7); return (
            <div key={x} className={cx("min-w-0 border-b p-1.5 md:border-e md:nth-[7n]:border-e-0", view === "month" ? "md:min-h-28" : "md:min-h-80", out && "bg-(--surface-2)/50 max-md:hidden", !l.length && "max-md:hidden")}>
              <button type="button" onClick={() => set({ span: "day", at: x })} className={cx("mb-1 grid h-7 min-w-7 place-items-center rounded-full px-2 text-xs font-bold tabular-nums hover:bg-(--surface-2) md:px-0", x === today && "bg-(--accent)! text-(--accent-ink)", out && "muted")} data-no-translate><span className="max-md:hidden">{Number(x.slice(8))}</span><span className="md:hidden">{label(x, { weekday: "short", day: "numeric", month: "short" })}</span></button>
              <div className="grid gap-1">{(view === "month" ? l.slice(0, 3) : l).map((f) => chip(f))}{view === "month" && l.length > 3 && <button type="button" onClick={() => set({ span: "day", at: x })} className="px-2 text-start text-xs font-semibold text-(--accent)">{l.length - 3} more</button>}</div></div>); })}</div>
          {!list.length && <p className="border-t p-6 text-center text-sm muted">No follow-ups in this period.</p>}</div>
      )}
      <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs muted">{(["OVERDUE", "DUE_TODAY", "SCHEDULED", "AWAITING", "RESPONDED", "PAUSED"] as const).map((k) => <span key={k} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: LOOK[k].color }} />{o?.statuses[k]}</span>)}<span className="ms-auto">Times in <span data-no-translate>{tz}</span></span></p>
      {d && d.total > 500 && <p className="mt-2 text-xs text-(--warn)">Only the first 500 follow-ups of this period are shown. Choose an employee or client.</p>}
      {open && <Drawer id={open} tz={tz} onClose={() => setOpen(null)} onChanged={() => mutate()} />}
    </div>
  );
}
