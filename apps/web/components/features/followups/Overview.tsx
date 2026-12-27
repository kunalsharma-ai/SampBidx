"use client";
import Link from "next/link";
import { useState } from "react";
import { motion } from "motion/react";
import { AlarmClock, Ban, BellRing, CalendarClock, CalendarDays, CheckCircle2, Hourglass, Layers, MessageSquareReply, PauseCircle, Sunrise, X, type LucideIcon } from "lucide-react";
import { AnimatedNumber, Badge, Button, Empty, Skeleton } from "@/components/ui";
import { Who } from "@/components/ui/Avatar";
import { cx } from "@/lib/format";
import { useApi, useMe } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { One, Pager, PriorityBadge, useQuery } from "../ops/bits";
import { Failed, SearchBox } from "../ops/Work";
import { Drawer } from "./Drawer";
import { LOOK, Status, dayIn, timeIn, useOptions, type Counts, type Follow, type Items } from "./shared";

const CARDS: { key: keyof Counts; label: string; icon: LucideIcon; color: string; go: Record<string, string> }[] = [
  { key: "overdue", label: "Overdue", icon: AlarmClock, color: "#dc2626", go: { status: "OVERDUE" } }, { key: "dueToday", label: "Due today", icon: BellRing, color: "#d97706", go: { status: "DUE_TODAY" } },
  { key: "tomorrow", label: "Tomorrow", icon: Sunrise, color: "#0891b2", go: { view: "tomorrow" } }, { key: "week", label: "This week", icon: CalendarDays, color: "#2563eb", go: { view: "week" } }, { key: "upcoming", label: "Upcoming", icon: CalendarClock, color: "#4f46e5", go: { status: "SCHEDULED" } },
  { key: "pending", label: "Pending client responses", icon: Hourglass, color: "#7c3aed", go: { status: "AWAITING" } }, { key: "responses", label: "Responses received", icon: MessageSquareReply, color: "#15803d", go: { status: "RESPONDED" } }, { key: "completed", label: "Completed", icon: CheckCircle2, color: "#059669", go: { status: "COMPLETED,SENT,AWAITING,RESPONDED" } },
  { key: "paused", label: "Paused", icon: PauseCircle, color: "#64748b", go: { status: "PAUSED" } }, { key: "cancelled", label: "Cancelled", icon: Ban, color: "#94a3b8", go: { status: "CANCELLED" } }, { key: "total", label: "All follow-ups", icon: Layers, color: "#1e3a8a", go: {} },
];
const FILTERS = ["ref", "employee", "clientId", "category", "status", "view", "from", "to", "priority"];

export function Overview() {
  const { data: me } = useMe(); const { q, set } = useQuery(); const { data: o } = useOptions(); const [open, setOpen] = useState<string | null>(null);
  const qs = new URLSearchParams(Object.entries(q).filter(([k, v]) => v && [...FILTERS, "page", "pageSize"].includes(k)));
  const { data: d, error, mutate } = useApi<Items>(`/follow-up-center/items?${qs}`, { refreshInterval: 60_000, keepPreviousData: true });
  const on = (go: Record<string, string>) => (q.status ?? "") === (go.status ?? "") && (q.view ?? "") === (go.view ?? ""); const n = FILTERS.filter((k) => q[k]).length;
  const category = (k: string | null) => o?.categories.find((c) => c.key === k)?.name ?? null;
  if (error && !d) return <Failed e={error} />;
  return (
    <div>
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-6" data-counts>
        {CARDS.map((c, i) => <motion.button key={c.key} type="button" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.02 }} aria-pressed={on(c.go)} onClick={() => set({ status: undefined, view: undefined, ...c.go })} className={cx("card relative min-w-0 overflow-hidden p-4 text-start transition hover:-translate-y-0.5 hover:shadow-lg", on(c.go) && "ring-2 ring-(--accent)", c.key === "total" && "xl:col-span-2")}>
          <span aria-hidden className="absolute inset-y-0 start-0 w-1" style={{ background: c.color }} />
          <span className="flex items-start justify-between gap-2"><span className="text-xs font-semibold leading-snug muted">{c.label}</span><c.icon className="size-4 shrink-0" style={{ color: c.color }} /></span>
          <span className="mt-2 block text-2xl font-extrabold tabular-nums">{d ? <AnimatedNumber value={d.counts[c.key]} /> : "–"}</span></motion.button>)}
      </div>
      <div className="card mb-4 p-3">
        <div className="flex flex-wrap items-center gap-2"><SearchBox value={q.ref ?? ""} onChange={(v) => set({ ref: v })} placeholder="Search RFQ ID, bid ID, title or client" />
          {me?.level !== "member" && <div className="w-48 max-sm:w-full"><One label="Employee" placeholder="Every employee" options={(o?.people ?? []).map((p) => ({ value: p.id, label: p.name }))} value={q.employee ?? ""} onChange={(v) => set({ employee: v })} /></div>}
          <div className="w-48 max-sm:w-full"><One label="Client" placeholder="Every client" options={(o?.clients ?? []).map((p) => ({ value: p.id, label: p.name }))} value={q.clientId ?? ""} onChange={(v) => set({ clientId: v })} /></div>
          <div className="w-48 max-sm:w-full"><One label="Category" placeholder="Every category" options={(o?.categories ?? []).filter((c) => c.active).map((c) => ({ value: c.key, label: c.name }))} value={q.category ?? ""} onChange={(v) => set({ category: v })} /></div>
          <div className="w-44 max-sm:w-full"><One label="Status" placeholder="Every status" options={Object.entries(o?.statuses ?? {}).map(([value, label]) => ({ value, label }))} value={(q.status ?? "").includes(",") ? "" : q.status ?? ""} onChange={(v) => set({ status: v, view: undefined })} /></div>
          <span className="flex flex-wrap items-center gap-2"><label className="flex items-center gap-1.5 text-xs muted">From <input type="date" aria-label="From date" className="inp h-10 w-36! py-1!" value={q.from ?? ""} onChange={(e) => set({ from: e.target.value })} /></label><label className="flex items-center gap-1.5 text-xs muted">to <input type="date" aria-label="To date" className="inp h-10 w-36! py-1!" value={q.to ?? ""} onChange={(e) => set({ to: e.target.value })} /></label></span>
          {n > 0 && <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={() => set(Object.fromEntries(FILTERS.map((k) => [k, undefined])))}>Clear</Button>}</div>
      </div>
      {!d ? <Skeleton className="h-72" /> : !d.items.length ? <div className="card"><Empty icon={<BellRing className="size-7" />} title={n ? "No follow-up matches" : "No follow-ups yet"} text={n ? "Change or clear the filters." : "Send a bid from the Email Center. Its follow-up appears here by itself."} action={!n ? <Link href={`${APP}/email/compose`}><Button>Write e-mail</Button></Link> : undefined} /></div> : (
        <div className="card overflow-hidden">
          <ul className="divide-y" data-follow-list>{d.items.map((f) => <Row key={f.id} f={f} tz={d.timezone} today={d.today} category={category(f.category)} mine={me?.level === "member"} onOpen={() => setOpen(f.id)} />)}</ul>
          <Pager page={d.page} pageSize={d.pageSize} total={d.total} onPage={(p) => set({ page: String(p) }, true)} />
        </div>
      )}
      {open && <Drawer id={open} tz={d?.timezone ?? "UTC"} onClose={() => setOpen(null)} onChanged={() => mutate()} />}
    </div>
  );
}

function Row({ f, tz, today, category, mine, onOpen }: { f: Follow; tz: string; today: string; category: string | null; mine?: boolean; onOpen: () => void }) {
  const at = f.sentAt ?? f.completedAt; const done = ["SENT", "AWAITING", "RESPONDED", "COMPLETED", "CANCELLED"].includes(f.status); const day = dayIn(done && at ? at : f.dueAt, tz);
  return (
    <li><button type="button" onClick={onOpen} className="grid w-full grid-cols-[52px_minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 px-4 py-3 text-start transition hover:bg-(--surface-2) lg:grid-cols-[52px_minmax(0,2.2fr)_minmax(0,1.2fr)_150px_150px]">
      <span className="grid place-items-center rounded-xl border py-1.5 text-center leading-none" style={{ borderColor: `color-mix(in srgb, ${LOOK[f.status].color} 40%, transparent)`, background: `color-mix(in srgb, ${LOOK[f.status].color} 8%, transparent)` }} data-no-translate><b className="text-lg tabular-nums">{Number(day.slice(8))}</b><span className="mt-0.5 text-[0.65rem] font-semibold uppercase">{new Date(`${day}T12:00:00Z`).toLocaleDateString("en-GB", { month: "short", timeZone: "UTC" })}</span></span>
      <span className="min-w-0"><span className="flex min-w-0 items-center gap-2"><b className="truncate" data-no-translate>{f.bid?.title ?? f.action}</b>{f.priority !== "NORMAL" && <PriorityBadge p={f.priority} />}</span><span className="mt-0.5 block truncate text-xs muted">{f.bid && <span className="font-mono text-(--accent)">{f.bid.ref} </span>}<span data-no-translate>{f.client?.name}</span></span></span>
      <span className="min-w-0 text-xs max-lg:hidden"><span className="block font-semibold">Follow-up {f.number}{f.plan ? ` of ${f.plan.of}` : ""}</span><span className="block truncate muted">{category}</span></span>
      <span className="min-w-0 text-xs max-lg:col-start-2 max-lg:row-start-2">{!mine && <Who id={f.assignee.id} name={f.assignee.name} size={20} />}<span className="block muted">{day === today && !done ? <b className="text-(--warn)">today </b> : null}<span data-no-translate>{done && at ? timeIn(at, tz) : timeIn(f.dueAt, tz)}</span></span></span>
      <span className="justify-self-end max-lg:col-start-3 max-lg:row-start-1"><Status f={f} />{f.plan && !f.plan.automatic && <Badge className="ms-1 max-xl:hidden">Own plan</Badge>}</span>
    </button></li>
  );
}
