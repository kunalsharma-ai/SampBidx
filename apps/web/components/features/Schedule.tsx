"use client";
import { MasterOne } from "@/components/features/MasterPick";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Lock, AlertTriangle, CalendarClock, ChevronLeft, ChevronRight, Pause, Play, Send, Settings2, X } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, errorText, useToast, Textarea } from "@/components/ui";
import { patch, post, put } from "@/lib/api";
import { canDo, useApi, useMe } from "@/lib/hooks";
import { cx, fmtDateTime } from "@/lib/format";
import { CompanyName } from "@/components/features/logos/Mark";

type Job = { id: string; bidId: string; bid?: { ref: string; title: string; client: { name: string } }; status: string; sendAt: string; timezone: string; mode: string; recurrence: { every: string; interval: number } | null; to: string[]; subject: string; attempts: number; lastError: string | null; sentAt: string | null; createdBy?: string; history: { at: string; event: string; error?: string }[] };
type Rules = { timezone: string; workingDays: number[]; startHour: number; endHour: number; holidays: string[]; weekendRule: string };
const TONE: Record<string, "neutral" | "info" | "ok" | "warn" | "bad" | "accent"> = { SCHEDULED: "info", PAUSED: "warn", SENDING: "accent", SENT: "ok", FAILED: "bad", BLOCKED: "bad", CANCELLED: "neutral" };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const day = (d: Date) => d.toISOString().slice(0, 10);
const human = (s: string) => s.charAt(0) + s.slice(1).toLowerCase();

/** Bid Scheduling Center: calendar views with drag-and-drop rescheduling, plus failed-job monitoring. */
export function ScheduleCenter({ base }: { base: string }) {
  const { data: me } = useMe();
  const toast = useToast();
  const [view, setView] = useState<"month" | "week" | "day" | "agenda" | "list">("month");
  const [anchor, setAnchor] = useState(() => new Date());
  const range = useMemo(() => {
    const a = new Date(Date.UTC(anchor.getFullYear(), anchor.getMonth(), anchor.getDate()));
    if (view === "month") { const s = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), 1)); s.setUTCDate(s.getUTCDate() - s.getUTCDay()); const e = new Date(s); e.setUTCDate(e.getUTCDate() + 42); return [s, e]; }
    if (view === "week") { const s = new Date(a); s.setUTCDate(s.getUTCDate() - s.getUTCDay()); const e = new Date(s); e.setUTCDate(e.getUTCDate() + 7); return [s, e]; }
    if (view === "day") { const e = new Date(a); e.setUTCDate(e.getUTCDate() + 1); return [a, e]; }
    const e = new Date(a); e.setUTCDate(e.getUTCDate() + 60); return [new Date(a.getTime() - 30 * 86400000), e];
  }, [anchor, view]);
  const { data, mutate, error } = useApi<{ items: Job[]; rules: Rules; canEdit: boolean }>(view === "list" ? "/schedule" : `/schedule?from=${range[0].toISOString()}&to=${range[1].toISOString()}`);
  const { data: problems } = useApi<{ items: Job[] }>("/schedule?status=FAILED,BLOCKED");
  const [open, setOpen] = useState<Job | null>(null);
  const [rules, setRules] = useState(false);
  const [drag, setDrag] = useState<string | null>(null);
  const act = async (j: Job, action: string, extra: object = {}) => { try { if (action === "send-now") await post(`/schedule/${j.id}/send-now`); else await patch(`/schedule/${j.id}`, { action, ...extra }); toast({ tone: "ok", text: action === "send-now" ? "Sent" : "Updated" }); mutate(); setOpen(null); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const moveTo = (id: string, date: string) => { const j = data?.items.find((x) => x.id === id); if (!j || !data?.canEdit) return; const t = new Date(j.sendAt); const [y, m, d] = date.split("-").map(Number); const n = new Date(t); n.setUTCFullYear(y, m - 1, d); act(j, "reschedule", { sendAt: n.toISOString() }); };
  const byDay = (d: string) => (data?.items ?? []).filter((j) => day(new Date(j.sendAt)) === d);
  const shift = (n: number) => { const d = new Date(anchor); if (view === "month") d.setMonth(d.getMonth() + n); else if (view === "week") d.setDate(d.getDate() + 7 * n); else d.setDate(d.getDate() + n); setAnchor(d); };
  const chip = (j: Job) => (
    <button key={j.id} draggable={data?.canEdit && ["SCHEDULED", "PAUSED", "FAILED", "BLOCKED"].includes(j.status)} onDragStart={() => setDrag(j.id)} onClick={() => setOpen(j)} className={cx("block w-full truncate rounded-md px-1.5 py-0.5 text-start text-[11px]", j.status === "SENT" ? "bg-emerald-500/15" : ["FAILED", "BLOCKED"].includes(j.status) ? "bg-red-500/15" : j.status === "PAUSED" ? "bg-amber-500/15" : "bg-(--accent)/15")}>
      {new Date(j.sendAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })} {j.bid?.ref}
    </button>
  );
  const dayCell = (d: Date, tall = false) => { const k = day(d); const today = k === day(new Date()); return (
    <div key={k} onDragOver={(e) => e.preventDefault()} onDrop={() => { if (drag) moveTo(drag, k); setDrag(null); }} className={cx("min-h-24 space-y-1 border p-1.5", tall && "min-h-80", d.getUTCMonth() !== anchor.getMonth() && view === "month" && "opacity-50")}>
      <div className={cx("text-xs", today && "font-bold text-(--accent)")}>{view !== "month" && `${DAYS[d.getUTCDay()]} `}{d.getUTCDate()}</div>{byDay(k).map(chip)}
    </div>
  ); };
  const days = (n: number) => Array.from({ length: n }, (_, i) => { const d = new Date(range[0]); d.setUTCDate(d.getUTCDate() + i); return d; });
  return (
    <div className="space-y-5">
      <PageHeader title="Bid scheduling" subtitle="Quotation e-mails scheduled for later. Approval, pricing, validity and recipients are checked again right before sending; changed quotations are blocked, never sent."
        actions={canDo(me, "scheduling", "configure") && <Button icon={<Settings2 className="size-4" />} onClick={() => setRules(true)}>Working hours and holidays</Button>} />
      {!!problems?.items.length && <div className="card border-red-500/40 p-3 text-sm"><div className="mb-1 flex items-center gap-2 font-semibold text-red-600"><AlertTriangle className="size-4" />{problems.items.length} e-mail(s) need attention</div>{problems.items.slice(0, 5).map((j) => <button key={j.id} className="block text-start hover:underline" onClick={() => setOpen(j)}>{j.bid?.ref} · {j.subject}: {j.lastError}</button>)}</div>}
      <div className="flex flex-wrap items-center gap-3">
        <Tabs value={view} onChange={setView} tabs={[{ key: "month", label: "Month" }, { key: "week", label: "Week" }, { key: "day", label: "Day" }, { key: "agenda", label: "Agenda" }, { key: "list", label: "List" }]} />
        {["month", "week", "day"].includes(view) && <div className="flex items-center gap-1"><Button size="sm" variant="ghost" aria-label="Previous" icon={<ChevronLeft className="size-4" />} onClick={() => shift(-1)} /><Button size="sm" variant="ghost" onClick={() => setAnchor(new Date())}>Today</Button><Button size="sm" variant="ghost" aria-label="Next" icon={<ChevronRight className="size-4" />} onClick={() => shift(1)} /><span className="ms-2 font-semibold">{anchor.toLocaleDateString(undefined, { month: "long", year: "numeric", ...(view === "day" ? { day: "numeric" } : {}) })}</span></div>}
        {data && <span className="ms-auto text-xs muted">Working hours {data.rules.startHour}:00–{data.rules.endHour}:00 {data.rules.timezone}, {data.rules.workingDays.map((d) => DAYS[d]).join(" ")}</span>}
      </div>
      {!data && (error ? <div className="card"><Empty icon={<Lock className="size-6" />} title="Not available" text={errorText(error)} /></div> : <Skeleton className="h-96" />)}
      {data && view === "month" && <div className="card overflow-hidden"><div className="grid grid-cols-7 text-center text-xs font-semibold muted">{DAYS.map((d) => <div key={d} className="py-1">{d}</div>)}</div><div className="grid grid-cols-7">{days(42).map((d) => dayCell(d))}</div></div>}
      {data && view === "week" && <div className="card grid grid-cols-7 overflow-hidden">{days(7).map((d) => dayCell(d, true))}</div>}
      {data && view === "day" && <div className="card p-3">{days(1).map((d) => dayCell(d, true))}</div>}
      {data && ["agenda", "list"].includes(view) && (data.items.length === 0 ? <Empty icon={<CalendarClock className="size-6" />} title="Nothing scheduled" text="Schedule a quotation from an approved bid with Email quotation → Schedule." /> : (
        <div className="card overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>When</th><th>Bid</th><th>Subject</th><th>To</th><th>Mode</th><th>Status</th></tr></thead>
          <tbody>{data.items.filter((j) => view === "list" || ["SCHEDULED", "PAUSED"].includes(j.status)).map((j) => <tr key={j.id} className="cursor-pointer" onClick={() => setOpen(j)}><td>{fmtDateTime(j.sendAt)}<div className="text-xs muted">{j.timezone}</div></td><td>{j.bid?.ref}{j.bid && <div className="mt-0.5 text-xs muted"><CompanyName name={j.bid.client.name} mark="size-5 text-[0.55rem]" /></div>}</td><td className="max-w-64 truncate">{j.subject}</td><td className="text-xs">{j.to.join(", ")}</td><td>{j.mode === "AUTO" ? "Automatic" : "Manual"}{j.recurrence ? ` · every ${j.recurrence.interval} ${j.recurrence.every}` : ""}</td><td><Badge tone={TONE[j.status]}>{human(j.status)}</Badge></td></tr>)}</tbody></table></div>
      ))}
      {open && (
        <Modal open onClose={() => setOpen(null)} title={<>{open.subject} <Badge tone={TONE[open.status]}>{human(open.status)}</Badge></>}>
          <div className="space-y-3 text-sm">
            <div><Link className="text-(--accent)" href={`${base}/bids/${open.bidId}`}>{open.bid?.ref} · {open.bid?.title}</Link> for {open.bid?.client.name}</div>
            <div>Send at <b>{fmtDateTime(open.sendAt)}</b> ({open.timezone}) to {open.to.join(", ")}</div>
            {open.lastError && <div className="rounded-lg bg-red-500/10 p-2 text-red-700">{open.lastError}</div>}
            {data?.canEdit && ["SCHEDULED", "PAUSED", "FAILED", "BLOCKED"].includes(open.status) && <Reschedule j={open} onSave={(iso) => act(open, "reschedule", { sendAt: iso })} />}
            <div className="flex flex-wrap gap-2">{data?.canEdit && <>
              {open.status === "SCHEDULED" && <Button size="sm" icon={<Pause className="size-3.5" />} onClick={() => act(open, "pause")}>Pause</Button>}
              {open.status === "PAUSED" && <Button size="sm" icon={<Play className="size-3.5" />} onClick={() => act(open, "resume")}>Resume</Button>}
              {["SCHEDULED", "PAUSED", "FAILED", "BLOCKED"].includes(open.status) && <Button size="sm" variant="primary" icon={<Send className="size-3.5" />} onClick={() => act(open, "send-now")}>Send now</Button>}
              {["SCHEDULED", "PAUSED", "FAILED", "BLOCKED"].includes(open.status) && <Button size="sm" variant="danger" icon={<X className="size-3.5" />} onClick={() => act(open, "cancel")}>Cancel</Button>}
            </>}</div>
            <div><div className="mb-1 font-semibold">History</div>{open.history.map((h, i) => <div key={i} className="text-xs muted">{fmtDateTime(h.at)} · {h.event.replace(/_/g, " ")}{h.error ? `: ${h.error}` : ""}</div>)}</div>
          </div>
        </Modal>
      )}
      {rules && data && <RulesModal r={data.rules} onClose={() => setRules(false)} onSaved={() => { setRules(false); mutate(); }} />}
    </div>
  );
}

function Reschedule({ j, onSave }: { j: Job; onSave: (iso: string) => void }) {
  const [v, setV] = useState(() => { const d = new Date(j.sendAt); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 16); });
  return <div className="flex items-end gap-2"><Field label="New time (your local time)"><Input type="datetime-local" value={v} onChange={(e) => setV(e.target.value)} /></Field><Button size="sm" onClick={() => onSave(new Date(v).toISOString())}>Reschedule</Button></div>;
}

function RulesModal({ r, onClose, onSaved }: { r: Rules; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ ...r, holidays: r.holidays.join("\n") });
  return (
    <Modal open onClose={onClose} title="Working hours, weekends and holidays" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={async () => { try { await put("/schedule/rules", { ...f, holidays: f.holidays.split(/\s+/).filter(Boolean) }); toast({ tone: "ok", text: "Saved" }); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }}>Save</Button></>}>
      <div className="space-y-3">
        <Field label="Time zone" hint="IANA name, e.g. Asia/Kolkata, Europe/London, America/New_York"><MasterOne list="timeZones" label="Time zone" value={f.timezone} onChange={(v) => setF({ ...f, timezone: v })} /></Field>
        <Field label="Working days"><div className="flex flex-wrap gap-2">{DAYS.map((d, i) => <label key={d} className="flex items-center gap-1 text-sm"><input type="checkbox" checked={f.workingDays.includes(i)} onChange={(e) => setF({ ...f, workingDays: e.target.checked ? [...f.workingDays, i].sort() : f.workingDays.filter((x) => x !== i) })} />{d}</label>)}</div></Field>
        <div className="grid grid-cols-2 gap-3"><Field label="Start hour"><Input type="number" min={0} max={23} value={f.startHour} onChange={(e) => setF({ ...f, startHour: Number(e.target.value) })} /></Field><Field label="End hour"><Input type="number" min={1} max={24} value={f.endHour} onChange={(e) => setF({ ...f, endHour: Number(e.target.value) })} /></Field></div>
        <Field label="Manual times on weekends"><Select value={f.weekendRule} onChange={(e) => setF({ ...f, weekendRule: e.target.value })}><option value="next_working_day">Move to the next working day</option><option value="allow">Send as chosen</option></Select></Field>
        <Field label="Holidays (one date per line, YYYY-MM-DD)"><Textarea className="min-h-24" rows={4} value={f.holidays} onChange={(e) => setF({ ...f, holidays: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
