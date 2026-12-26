"use client";
import { useEffect, useState } from "react";
import { useSWRConfig } from "swr";
import { Check, RefreshCw } from "lucide-react";
import { MOODS, PRESENCE, PRESENCE_COLOR, PRESENCE_LABEL, STATUS_MESSAGES, moodOf, type PresenceStatus, type StatusAudience } from "@sampbidx/core";
import { Button, Field, Input, Modal, Select, errorText, useToast } from "@/components/ui";
import { StatusDot } from "@/components/ui/Avatar";
import { Picker } from "@/components/features/ops/bits";
import { put } from "@/lib/api";
import { useMe } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { BOARD, CONSOLE_BOARD, FACES, MINE, useFaces, useMyPresence, type MyPresence } from "@/lib/presence";

/** Text in the colour of a status, readable on light and dark. */
export const statusInk = (s: PresenceStatus) => `color-mix(in oklab, ${PRESENCE_COLOR[s]} 68%, var(--text))`;
export function StatusPill({ status, note, className }: { status: PresenceStatus; note?: string | null; className?: string }) {
  return <span className={cx("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-bold", className)} style={{ background: `color-mix(in oklab, ${PRESENCE_COLOR[status]} 14%, transparent)`, color: statusInk(status) }}><StatusDot status={status} size={10} live /><span>{PRESENCE_LABEL[status]}</span>{note && <span className="font-medium opacity-80">· {note}</span>}</span>;
}

export function useSetStatus() {
  const { mutate } = useSWRConfig(); const toast = useToast();
  return async (body: object): Promise<boolean> => {
    try { const r = await put<MyPresence>("/presence/me", body); await mutate(MINE, r, { revalidate: false }); for (const k of [FACES, BOARD, CONSOLE_BOARD]) void mutate(k); return true; }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); return false; }
  };
}

const AUTO_TEXT = "Online while you work, Away after a break, Offline when you leave.";
/** The seven choices: automatic and the six fixed ones. */
export function StatusChoices({ value, onPick, small }: { value: PresenceStatus | null; onPick: (s: PresenceStatus | null) => void; small?: boolean }) {
  return (
    <div role="radiogroup" aria-label="Your status" className="grid grid-cols-2 gap-1.5">
      <button type="button" role="radio" aria-checked={value === null} onClick={() => onPick(null)} className={cx("col-span-2 flex items-center gap-2.5 rounded-xl border px-3 text-start transition hover:border-(--accent)", small ? "py-1.5" : "py-2.5", value === null && "border-(--accent) bg-(--surface-2)")}><RefreshCw className="size-4 shrink-0 text-(--accent)" /><span className="min-w-0 flex-1"><b className="block text-sm">Automatic</b>{!small && <span className="block text-xs muted">{AUTO_TEXT}</span>}</span>{value === null && <Check className="size-4 text-(--accent)" />}</button>
      {PRESENCE.map((s) => <button key={s} type="button" role="radio" aria-checked={value === s} onClick={() => onPick(s)} className={cx("flex items-center gap-2 rounded-xl border px-3 text-start text-sm font-semibold transition", small ? "py-1.5" : "py-2.5")} style={value === s ? { borderColor: PRESENCE_COLOR[s], background: `color-mix(in oklab, ${PRESENCE_COLOR[s]} 12%, transparent)` } : undefined}><StatusDot status={s} /><span className="min-w-0 flex-1 leading-tight">{PRESENCE_LABEL[s]}</span></button>)}
    </div>
  );
}

const DURATIONS: [string, string][] = [["", "Until I change it"], ["30", "30 minutes"], ["60", "1 hour"], ["120", "2 hours"], ["240", "4 hours"], ["day", "Until the end of today"]];
export const AUDIENCE_LABEL: Record<StatusAudience, string> = { ORG: "Everyone in the organisation", TEAM: "My team", PEOPLE: "Selected people", ME: "Only me" };
export const clock = (d: string | Date) => new Date(d).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

/** Status, mood and message with a time limit and an audience. */
export function StatusDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { data } = useMyPresence(); const { data: me } = useMe(); const set = useSetStatus(); const { people } = useFaces(open); const console_ = me?.level === "console";
  const [f, setF] = useState<{ status: PresenceStatus | null; mood: string | null; message: string; audience: StatusAudience; audienceIds: string[]; time: string }>({ status: null, mood: null, message: "", audience: "ORG", audienceIds: [], time: "keep" }); const [busy, setBusy] = useState(false);
  // Filled when it opens, not again with every heartbeat while somebody is typing.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (open && data) setF({ status: data.manual, mood: data.mood, message: data.message ?? "", audience: data.audience, audienceIds: data.audienceIds, time: data.until ? "keep" : "" }); }, [open, !!data]);
  const save = async () => {
    const minutes = f.time === "day" ? Math.max(1, Math.ceil((new Date().setHours(23, 59, 59, 0) - Date.now()) / 60_000)) : f.time ? Number(f.time) : null;
    setBusy(true); const ok = await set({ status: f.status, mood: f.mood, message: f.message.trim() || null, audience: f.audience, audienceIds: f.audienceIds, ...(f.time === "keep" ? {} : { minutes }) }); setBusy(false); if (ok) onClose();
  };
  const limited = f.status !== null || !!f.message.trim();
  return (
    <Modal open={open} onClose={onClose} title="My status" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={f.audience === "PEOPLE" && !f.audienceIds.length} onClick={save}>Save status</Button></>}>
      <div className="space-y-5">
        <StatusChoices value={f.status} onPick={(status) => setF({ ...f, status })} />
        <div><div className="mb-2 text-sm font-semibold">Mood</div><div className="flex flex-wrap gap-1.5">{MOODS.map((m) => <button key={m.key} type="button" aria-pressed={f.mood === m.key} onClick={() => setF({ ...f, mood: f.mood === m.key ? null : m.key })} className={cx("flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition hover:border-(--accent)", f.mood === m.key && "border-(--accent) bg-(--surface-2)")}><span className="text-base leading-none">{m.emoji}</span><span>{m.label}</span></button>)}</div></div>
        <Field label="Status message" hint={`${f.message.length} / 120`}><Input value={f.message} maxLength={120} placeholder="What are you doing right now?" onChange={(e) => setF({ ...f, message: e.target.value })} /></Field>
        <div className="-mt-3 flex flex-wrap gap-1.5">{STATUS_MESSAGES.map((m) => <button key={m} type="button" onClick={() => setF({ ...f, message: m })} className="rounded-full bg-(--surface-2) px-2.5 py-1 text-xs hover:text-(--accent)">{m}</button>)}</div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Clear after" hint="Then your status is automatic again"><Select disabled={!limited} value={f.time} onChange={(e) => setF({ ...f, time: e.target.value })}>{data?.until && <option value="keep">{`Until ${clock(data.until)}`}</option>}{DURATIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
          <Field label="Who sees mood and message"><Select value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value as StatusAudience })}>{(Object.keys(AUDIENCE_LABEL) as StatusAudience[]).filter((a) => !console_ || a !== "TEAM").map((a) => <option key={a} value={a}>{a === "ORG" && console_ ? "All Console Admins" : AUDIENCE_LABEL[a]}</option>)}</Select></Field>
        </div>
        {f.audience === "PEOPLE" && <Picker multiple label="People who see it" placeholder="Choose people" options={people.filter((p) => p.id !== me?.id).map((p) => ({ value: p.id, label: p.name }))} value={f.audienceIds} onChange={(audienceIds) => setF({ ...f, audienceIds })} />}
      </div>
    </Modal>
  );
}

export function MoodLine({ mood, message, className }: { mood: string | null; message: string | null; className?: string }) {
  const m = moodOf(mood); if (!m && !message) return null;
  return <span className={cx("flex min-w-0 items-start gap-1.5", className)}>{m && <span role="img" aria-label={m.label} title={m.label} className="leading-snug">{m.emoji}</span>}<span className="min-w-0 break-words">{message ? <span data-no-translate>{message}</span> : <span>{m!.label}</span>}</span></span>;
}
