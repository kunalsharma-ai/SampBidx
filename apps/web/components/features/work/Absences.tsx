"use client";
import { useState } from "react";
import { CalendarOff, MapPin, Plus, Users, X } from "lucide-react";
import { ABSENCE_KINDS, type AbsenceKind } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, Select, Skeleton } from "@/components/ui";
import { Avatar } from "@/components/ui/Avatar";
import { del, post } from "@/lib/api";
import { fmtDay } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { Failed } from "../ops/Work";
import { One, useAct } from "../ops/bits";
import { Confirm, Hero, Tracked, useWork, when } from "./kit";

interface Data { canManage: boolean; timezone: string; people: { id: string; name: string }[]; rows: { id: string; person: { id: string; name: string; photo: string | null }; kind: AbsenceKind; label: string; fromAt: string; toAt: string; note: string | null; running: boolean; canChange: boolean }[] }
const ICON: Record<AbsenceKind, typeof MapPin> = { LEAVE: CalendarOff, MEETING: Users, OFFSITE: MapPin };

function Editor({ d, onClose, onDone }: { d: Data; onClose: () => void; onDone: () => unknown }) {
  // Days and times of this form are those of the organisation, wherever the device is.
  const local = new Date().toLocaleString("sv-SE", { timeZone: d.timezone }).slice(0, 16).replace(" ", "T");
  const { data: me } = useMe(); const [f, setF] = useState({ userId: "", kind: "LEAVE" as AbsenceKind, a: local.slice(0, 10), b: local.slice(0, 10), from: local, to: "", note: "" }); const put = (x: Partial<typeof f>) => setF({ ...f, ...x }); const { act, busy } = useAct(); const leave = f.kind === "LEAVE"; const ok = leave ? !!f.a && f.b >= f.a : !!f.from && f.to > f.from;
  const save = async () => { if (await act("save", () => post("/work/absences", { userId: f.userId || undefined, kind: f.kind, note: f.note || undefined, ...(leave ? { fromDay: f.a, toDay: f.b } : { fromAt: f.from, toAt: f.to }) }), "Saved")) { await onDone(); onClose(); } };
  return <Modal open icon={CalendarOff} onClose={onClose} title="Leave or work away from the screen" text="So that nobody is taken for inactive while on leave, in a meeting or at a client." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy === "save"} disabled={!ok} onClick={save}>Save</Button></>}><div className="grid gap-4 sm:grid-cols-2">
    {d.canManage && <Field label="Employee" className="sm:col-span-2"><One label="Employee" placeholder="Myself" options={d.people.filter((p) => p.id !== me?.id).map((p) => ({ value: p.id, label: p.name }))} value={f.userId} onChange={(userId) => put({ userId })} /></Field>}
    <Field label="Kind" className="sm:col-span-2"><Select value={f.kind} onChange={(e) => put({ kind: e.target.value as AbsenceKind })}>{Object.entries(ABSENCE_KINDS).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
    {leave ? <><Field label="First day" required><Input type="date" value={f.a} onChange={(e) => put({ a: e.target.value, b: f.b < e.target.value ? e.target.value : f.b })} /></Field><Field label="Last day" required><Input type="date" min={f.a} value={f.b} onChange={(e) => put({ b: e.target.value })} /></Field></> : <><Field label="From" required hint={d.timezone}><Input type="datetime-local" value={f.from} onChange={(e) => put({ from: e.target.value })} /></Field><Field label="Until" required><Input type="datetime-local" min={f.from} value={f.to} onChange={(e) => put({ to: e.target.value })} /></Field></>}
    <Field label="Note" optional className="sm:col-span-2" hint="Only you and the people who manage your team see it."><Input maxLength={200} value={f.note} onChange={(e) => put({ note: e.target.value })} /></Field></div></Modal>;
}

export function Absences() {
  const { data: d, error, mutate } = useWork<Data>("/work/absences"); const [add, setAdd] = useState(false); const [end, setEnd] = useState<Data["rows"][number] | null>(null); const now = new Date().toISOString();
  const groups = d ? [{ t: "Now", rows: d.rows.filter((r) => r.running) }, { t: "Planned", rows: d.rows.filter((r) => !r.running && r.fromAt > now) }, { t: "Last two weeks", rows: d.rows.filter((r) => !r.running && r.fromAt <= now).reverse() }].filter((g) => g.rows.length) : [];
  return <div className="wk space-y-6"><Hero slim title="Leave and offline work" text="Days of leave, meetings and work at a client. During these times nobody is shown as inactive or gets a warning." aside={<><Tracked light /><Button icon={<Plus className="size-4" />} disabled={!d} onClick={() => setAdd(true)}>Add an entry</Button></>} />
    {!d ? error ? <Failed e={error} /> : <Skeleton className="h-64" /> : !groups.length ? <div className="desk-panel"><Empty icon={<CalendarOff className="size-7" />} title="No entries" text="Leave, meetings and offline work appear here." /></div> : groups.map((g) => <section key={g.t} className="desk-panel p-5"><h2 className="text-lg font-extrabold">{g.t}</h2><ul className="mt-2 divide-y">{g.rows.map((r) => { const I = ICON[r.kind]; return <li key={r.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3"><Avatar id={r.person.id} name={r.person.name} photo={r.person.photo} size={38} hideStatus /><div className="min-w-0 flex-[1_1_10rem]"><div className="font-bold" data-no-translate>{r.person.name}</div>{r.note && <div className="truncate text-xs muted" data-no-translate>{r.note}</div>}</div><Badge tone={r.kind === "LEAVE" ? "accent" : "info"}><I className="me-1 inline size-3.5" />{r.label}</Badge><span className="text-sm tabular-nums">{r.kind === "LEAVE" ? <Days a={r.fromAt} b={r.toAt} /> : `${when(r.fromAt, d.timezone)} – ${when(r.toAt, d.timezone)}`}</span>{r.canChange && r.toAt > now ? <Button size="sm" variant="ghost" icon={<X className="size-4" />} onClick={() => setEnd(r)}>End</Button> : <span className="w-16" />}</li>; })}</ul></section>)}
    {add && d && <Editor d={d} onClose={() => setAdd(false)} onDone={() => mutate()} />}{end && <Confirm title="End this entry?" text="From now on the usual status applies again." confirm="End" onClose={() => setEnd(null)} onYes={async () => { await del(`/work/absences/${end.id}`); await mutate(); }} />}</div>;
}
/** Leave is stored from midnight to midnight of the organisation; the last day is the one before the end. */
const Days = ({ a, b }: { a: string; b: string }) => { const x = fmtDay(new Date(+new Date(a) + 12 * 3600_000)), y = fmtDay(new Date(+new Date(b) - 12 * 3600_000)); return <>{x === y ? x : `${x} – ${y}`}</>; };
