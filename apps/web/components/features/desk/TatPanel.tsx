"use client";
import Link from "next/link";
import { useState } from "react";
import { AlarmClockPlus, ChevronDown, Settings2, Truck } from "lucide-react";
import { formatMinutes, type TatCalendar, type TatSettings } from "@sampbidx/core";
import { Button, Field, Input, Select, Textarea, Modal, errorText, useToast } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { post } from "@/lib/api";
import { cx, fmtDateTime } from "@/lib/format";
import { fromLocal, toLocal, One } from "../ops/bits";
import { REAL_TIME, TatChip, TatRing, useClock, type Clock } from "./time";

type One = { id: string; ref: string; clock: Clock | null; originalDeadline: string | null; clientDeadline: string | null; calendar: TatCalendar; canEdit: boolean; milestones: { key: string; label: string; at: string | null; minutes: number | null }[]; events: { id: string; kind: string; from: string | null; to: string | null; minutes: number | null; rule: string | null; reason: string | null; by: string | null; at: string }[]; vendors: { id: string; requestId: string; ref: string; vendor: string; clock: Clock; minutes: number | null }[] };
const EVENT: Record<string, string> = { STARTED: "TAT started", RULE: "Another TAT rule applies", SET: "Own TAT set", EXTENDED: "TAT extended", ENDED: "TAT ended", REOPENED: "TAT continues" };

/** The time of one bid: countdown, steps, every change, and the vendors' own clocks kept apart from it. */
export function TatPanel({ id, base }: { id: string; base: string }) {
  const { data: d, mutate } = useApi<One>(`/tat/bids/${id}`, { refreshInterval: 60_000 }); const [open, setOpen] = useState(false); const [dlg, setDlg] = useState<"extend" | "set" | null>(null);
  if (!d) return null;
  const extended = !!d.clock && d.originalDeadline !== d.clock.deadline;
  return (
    <section className="desk-tat desk-panel mb-5 overflow-hidden" aria-label="Turnaround time">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-4 p-4 md:p-5">
        {d.clock ? <><TatRing clock={d.clock} calendar={d.calendar} size={112} /><div className="min-w-52 flex-1"><Head clock={d.clock} calendar={d.calendar} /><dl className="mt-2 grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm md:grid-cols-4"><Fact l="Received" v={fmtDateTime(d.clock.startedAt)} /><Fact l="Assigned TAT" v={`${formatMinutes(d.clock.minutes ?? 0)}${d.clock.basis === "working" ? " of working time" : ""}`} n={d.clock.manual ? "Own TAT" : d.clock.rule ?? undefined} /><Fact l="TAT deadline" v={fmtDateTime(d.clock.deadline)} n={extended ? `First: ${fmtDateTime(d.originalDeadline)}` : undefined} /><Used clock={d.clock} calendar={d.calendar} /></dl></div></> :
          <div className="flex-1"><h2 className="font-bold">No turnaround time</h2><p className="text-sm muted">This bid is older than the TAT, or its rule is switched off. {d.canEdit && "You can give it a time of its own, which starts now."}</p></div>}
        <div className="flex flex-wrap items-center gap-2">{d.canEdit && (d.clock ? <><Button size="sm" icon={<AlarmClockPlus className="size-4" />} onClick={() => setDlg("extend")}>Extend</Button>{!extended && <Button size="sm" variant="outline" icon={<Settings2 className="size-4" />} onClick={() => setDlg("set")}>Own TAT</Button>}</> : <Button size="sm" onClick={() => setDlg("set")}>Set a TAT</Button>)}<Button size="sm" variant="ghost" aria-expanded={open} onClick={() => setOpen(!open)}>Steps and history<ChevronDown className={cx("size-4 transition-transform", open && "rotate-180")} /></Button></div>
      </div>
      {open && <div className="grid gap-6 border-t p-5 lg:grid-cols-3">
        <div><h3 className="mb-3 text-sm font-bold">Time per step</h3><ol className="space-y-3 border-s-2 ps-4">{d.milestones.map((m) => <li key={m.key} className="relative text-sm"><span className="absolute -start-[21px] top-1.5 size-2.5 rounded-full border-2 border-(--surface-solid)" style={{ background: m.at ? "var(--d1)" : "var(--border)" }} /><div className={cx("flex justify-between gap-3", !m.at && "muted")}><span>{m.label}</span>{m.minutes !== null && <b className="whitespace-nowrap tabular-nums">+{formatMinutes(m.minutes)}</b>}</div><div className="text-xs muted">{m.at ? fmtDateTime(m.at) : "Not yet"}</div></li>)}</ol></div>
        <div><h3 className="mb-3 flex items-center gap-2 text-sm font-bold"><Truck className="size-4" />Vendors&apos; own response times</h3><p className="mb-3 text-xs muted">A slow vendor never stops or changes the client&apos;s TAT.</p>{!d.vendors.length ? <p className="text-sm muted">No vendor was asked yet.</p> : <ul className="space-y-3">{d.vendors.map((v) => <li key={v.id} className="rounded-xl border p-3 text-sm"><Link href={`${base}/procurement/${v.requestId}`} className="font-semibold hover:underline" data-no-translate>{v.vendor}</Link><div className="mt-1">{v.minutes !== null ? <span className="text-xs">Answered after <b>{formatMinutes(v.minutes)}</b></span> : <TatChip clock={v.clock} calendar={REAL_TIME} wide />}</div></li>)}</ul>}</div>
        <div><h3 className="mb-3 text-sm font-bold">Changes</h3>{!d.events.length ? <p className="text-sm muted">Nothing recorded yet.</p> : <ul className="space-y-3">{[...d.events].reverse().map((e) => <li key={e.id} className="text-sm"><div className="font-semibold">{EVENT[e.kind] ?? e.kind}</div>{e.kind === "EXTENDED" ? <div className="text-xs">{fmtDateTime(e.from)} to <b>{fmtDateTime(e.to)}</b></div> : e.minutes ? <div className="text-xs">{formatMinutes(e.minutes)}{e.rule && <>, <span data-no-translate>{e.rule}</span></>}</div> : null}{e.reason && <div className="text-xs" data-no-translate>“{e.reason}”</div>}<div className="text-xs muted"><span data-no-translate>{e.by ?? "SampBidX"}</span>, {fmtDateTime(e.at)}</div></li>)}</ul>}</div>
      </div>}
      {dlg && d && <ChangeTat d={d} kind={dlg} onClose={() => setDlg(null)} onDone={(x) => { void mutate(x, { revalidate: false }); setDlg(null); }} />}
    </section>
  );
}
const Fact = ({ l, v, n }: { l: string; v: string; n?: string }) => <div className="min-w-0"><dt className="text-xs muted">{l}</dt><dd className="font-semibold tabular-nums">{v}</dd>{n && <dd className="truncate text-xs muted" title={n}>{n}</dd>}</div>;
function Head({ clock, calendar }: { clock: Clock; calendar: TatCalendar }) { const c = useClock(clock, calendar); return <div className="flex flex-wrap items-center gap-2"><h2 className="text-lg font-extrabold">Turnaround time</h2><span className="rounded-full px-2.5 py-0.5 text-xs font-bold text-white" style={{ background: c.state === "stopped" ? "var(--v0)" : c.solid ? "var(--tat-over)" : `color-mix(in oklab, ${c.color} 80%, black)` }}>{c.label}</span></div>; }
function Used({ clock, calendar }: { clock: Clock; calendar: TatCalendar }) { const c = useClock(clock, calendar); return <Fact l="Used" v={formatMinutes(c.elapsedMinutes)} n={`${c.percent}%`} />; }

function ChangeTat({ d, kind, onClose, onDone }: { d: One; kind: "extend" | "set"; onClose: () => void; onDone: (x: One) => void }) {
  const [how, setHow] = useState<"time" | "date">("time"); const [n, setN] = useState("30"); const [unit, setUnit] = useState("1"); const [at, setAt] = useState(toLocal(d.clock?.deadline)); const [reason, setReason] = useState(""); const [busy, setBusy] = useState(false); const toast = useToast(); const minutes = Math.round(Number(n) * Number(unit));
  const ok = reason.trim().length >= 3 && (kind === "extend" && how === "date" ? !!at : minutes > 0);
  const save = async () => { setBusy(true); try { onDone(await post<One>(`/tat/bids/${d.id}/${kind}`, { reason, ...(kind === "extend" && how === "date" ? { deadline: fromLocal(at) } : { minutes }) })); toast({ tone: "ok", text: kind === "extend" ? "TAT extended" : "TAT set" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } };
  return <Modal open onClose={onClose} title={kind === "extend" ? "Extend the TAT" : "A TAT for this bid"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!ok} onClick={save}>{kind === "extend" ? "Extend" : "Set the TAT"}</Button></>}><div className="space-y-4">
    <p className="text-sm muted">{kind === "extend" ? "The start and the first deadline stay on record. Your name, the reason and both deadlines are kept for good." : "It replaces the time of the rule and counts from the moment the bid was received. Older bids without a TAT start now."}</p>
    {kind === "extend" && <Select aria-label="How" value={how} onChange={(e) => setHow(e.target.value as "time")}><option value="time">Add time</option><option value="date">Choose a new deadline</option></Select>}
    {kind === "extend" && how === "date" ? <Field label="New deadline"><Input type="datetime-local" value={at} min={toLocal(d.clock?.deadline)} onChange={(e) => setAt(e.target.value)} /></Field> : <div className="grid grid-cols-2 gap-3"><Field label={kind === "extend" ? "Extra time" : "Time"}><Input inputMode="decimal" value={n} onChange={(e) => setN(e.target.value.replace(/[^\d.]/g, ""))} /></Field><Field label="Unit"><Units value={unit} onChange={setUnit} /></Field></div>}
    <Field label="Reason" hint="Required"><Textarea value={reason} onChange={(e) => setReason(e.target.value)} /></Field></div></Modal>;
}
export const Units = ({ value, onChange }: { value: string; onChange: (v: string) => void }) => <Select value={value} onChange={(e) => onChange(e.target.value)}><option value="1">Minutes</option><option value="60">Hours</option><option value="1440">Days</option></Select>;

/** In the form of a new bid: the time of the rules, one of them, or an own one. */
export function TatChoice({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { data: me } = useMe(); const { data: s } = useApi<TatSettings>(canUse(me, "tat") ? "/tat/settings" : null); const [own, setOwn] = useState(false);
  if (!s?.enabled) return null;
  const rules = s.rules.filter((r) => r.enabled); const isRule = rules.some((r) => String(r.minutes) === value);
  return <Field label="TAT" hint={own || (value && !isRule) ? "Minutes from the time received" : "Starts with the time received"}>{own || (value && !isRule) ? <div className="flex gap-2"><Input aria-label="Minutes" inputMode="numeric" autoFocus={own} value={value} onChange={(e) => onChange(e.target.value.replace(/\D/g, "").slice(0, 6))} /><Button type="button" variant="ghost" onClick={() => { setOwn(false); onChange(""); }}>Automatic</Button></div> : <Select value={value} onChange={(e) => { if (e.target.value === "own") { setOwn(true); onChange(""); } else onChange(e.target.value); }}><option value="">Automatic, by study type</option>{[...new Map(rules.map((r) => [r.minutes, r])).values()].map((r) => <option key={r.id} value={r.minutes}>{r.name}: {formatMinutes(r.minutes)}</option>)}<option value="own">Another time…</option></Select>}</Field>;
}
