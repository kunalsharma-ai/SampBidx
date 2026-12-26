"use client";
import Link from "next/link";
import { useState } from "react";
import { CalendarClock, CheckCircle2, ExternalLink, MessageSquareReply, PauseCircle, PenSquare, Play, PlayCircle, Send, UserRoundPen, XCircle } from "lucide-react";
import { Badge, Button, Field, Input, Modal, Select, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { Who } from "@/components/ui/Avatar";
import { patch } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { APP } from "@/lib/routing";
import { fromLocal, toLocal } from "../ops/bits";
import { Status, composeLink, useOptions, type Follow } from "./shared";

type Full = Follow & { draft: { subject: string; body?: string; html?: string; missing?: string[] } | null; events: { id: string; kind: string; at: string; note: string | null; by: string | null }[] };
const EVENT: Record<string, string> = { STARTED: "Planned", SENT: "Follow-up sent", DONE: "Done", MOVED: "Moved, because another e-mail was sent", RESCHEDULED: "Date changed", REASSIGNED: "Handed over", PAUSE: "Paused", RESUME: "Continued", STOPPED: "Ended", COMPLETED: "All follow-ups done", FAILED: "Not sent", REMINDER: "Reminder sent", ESCALATED: "Reported to the people above", RECALCULATED: "New date by the changed policy", REPLY: "Client replied", DRAFTED: "Prepared for approval", APPROVED: "Approved" };
type Mode = "reschedule" | "reassign" | "replied" | "complete" | "pause" | "cancel" | "send";
const TITLE: Record<Mode, string> = { reschedule: "Choose another date", reassign: "Hand over to", replied: "What did the client answer?", complete: "Done without an e-mail", pause: "Pause this follow-up", cancel: "Cancel the follow-ups of this bid", send: "Send this follow-up now?" };

export function Drawer({ id, tz, onClose, onChanged }: { id: string; tz: string; onClose: () => void; onChanged: () => unknown }) {
  const { data: f, mutate, error } = useApi<Full>(`/follow-up-center/items/${id}`); const { data: o } = useOptions(); const toast = useToast();
  const [mode, setMode] = useState<Mode | null>(null); const [busy, setBusy] = useState(""); const [at, setAt] = useState(""); const [who, setWho] = useState(""); const [reply, setReply] = useState("under_review"); const [note, setNote] = useState("");
  const act = async (action: string, more: object = {}) => {
    setBusy(action);
    try { const r = await patch<{ suggestion?: string | null }>(`/follow-up-center/items/${id}`, { action, ...(note.trim() ? { note } : {}), ...more }); toast({ tone: "ok", text: action === "send" ? "Sent. The mail server accepted your email." : action === "replied" ? "Saved. No further follow-up goes out until you continue." : "Saved" }); setMode(null); setNote(""); await mutate(); onChanged(); void r; }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(""); }
  };
  const ask = (m: Mode) => { setMode(m); setNote(""); if (m === "reschedule") setAt(toLocal(f?.dueAt)); };
  const go = () => mode && act(mode, mode === "reschedule" ? { dueAt: fromLocal(at) } : mode === "reassign" ? { assigneeId: who } : mode === "replied" ? { reply } : {});
  const open = !!f && !["SENT", "AWAITING", "RESPONDED", "COMPLETED", "CANCELLED"].includes(f.status); const c = f?.can;
  return (
    <Modal open wide onClose={onClose} title={f?.bid ? <span data-no-translate>{f.bid.title}</span> : f?.action ?? "Follow-up"} footer={f && mode ? <><Button variant="ghost" onClick={() => setMode(null)}>Back</Button><Button variant={mode === "cancel" ? "danger" : "primary"} loading={busy === mode} disabled={(mode === "reschedule" && !at) || (mode === "reassign" && !who)} onClick={go}>{mode === "send" ? "Send now" : mode === "cancel" ? "Cancel follow-ups" : "Save"}</Button></> : undefined}>
      {error ? <p className="text-sm text-(--bad)">{errorText(error)}</p> : !f ? <Skeleton className="h-72" /> : mode ? (
        <div className="space-y-4" data-mode={mode}><h3 className="font-bold">{TITLE[mode]}</h3>
          {mode === "reschedule" && <Field required label="Date and time" hint="Your local time"><Input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /></Field>}
          {mode === "reassign" && <Field required label="Responsible person"><Select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Choose…</option>{(o?.people ?? []).filter((p) => p.id !== f.assignee.id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select></Field>}
          {mode === "replied" && <><p className="text-sm muted">Replies arrive in your own mailbox. Record the answer here, and the follow-ups stop.</p><Field label="Kind of answer"><Select value={reply} onChange={(e) => setReply(e.target.value)}>{o?.replies.map((r) => <option key={r.key} value={r.key}>{r.name}</option>)}</Select></Field></>}
          {mode === "cancel" && <p className="text-sm">{f.plan ? "No further follow-up is planned for this bid until you send another bid e-mail." : "This follow-up is taken out of your list."}</p>}
          {mode === "send" && <p className="text-sm">{f.draft ? <>To <b data-no-translate>{f.contactEmail}</b>, <span data-no-translate>{f.draft.subject}</span></> : null}</p>}
          {!["reschedule", "reassign", "send"].includes(mode) && <Field label={mode === "replied" ? "Text of the answer" : "Note"}><Textarea className="min-h-24" value={note} onChange={(e) => setNote(e.target.value)} /></Field>}</div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-2"><Status f={f} />{f.plan?.purpose && <Badge tone="accent">{f.plan.purpose}</Badge>}{f.plan?.rule && <Badge>Rule: {f.plan.rule}</Badge>}{f.plan?.stopReason && f.status !== "SCHEDULED" && <span className="text-xs muted">{f.plan.stopReason}</span>}</div>
          <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            <div><dt className="text-xs muted">Bid</dt><dd>{f.bid ? <Link href={`${APP}/bids/${f.bid.id}`} className="font-mono font-semibold text-(--accent)">{f.bid.ref}</Link> : "—"}</dd></div><div><dt className="text-xs muted">Client</dt><dd className="font-semibold" data-no-translate>{f.client?.name ?? "—"}</dd></div><div><dt className="text-xs muted">Contact</dt><dd className="break-words" data-no-translate>{f.contactName ?? f.contactEmail ?? "—"}</dd></div>
            <div><dt className="text-xs muted">{f.sentAt ? "Sent" : "Due"}</dt><dd className="font-semibold" data-no-translate>{f.sentAt ? fmtDateTime(f.sentAt) : new Date(f.dueAt).toLocaleString(undefined, { timeZone: tz, weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}</dd></div><div><dt className="text-xs muted">Step</dt><dd>Follow-up {f.number}{f.plan ? ` of ${f.plan.of}` : ""}</dd></div><div><dt className="text-xs muted">Responsible</dt><dd><Who id={f.assignee.id} name={f.assignee.name} size={20} /></dd></div>
          </dl>
          {f.remarks && <p className="rounded-(--radius-sm) bg-(--surface-2) p-3 text-sm" data-no-translate>{f.remarks}</p>}
          {open && c && <div className="flex flex-wrap gap-2">
            {c.send && <Button icon={<Send className="size-4" />} onClick={() => ask("send")}>Send follow-up</Button>}{f.bid && c.send && <Link href={composeLink(f)}><Button variant="soft" icon={<PenSquare className="size-4" />}>Edit before sending</Button></Link>}
            {c.replied && <Button variant="soft" icon={<MessageSquareReply className="size-4" />} onClick={() => ask("replied")}>Client replied</Button>}{c.reschedule && <Button variant="soft" icon={<CalendarClock className="size-4" />} onClick={() => ask("reschedule")}>Reschedule</Button>}
            {c.pause && (f.status === "PAUSED" ? <Button variant="soft" icon={<Play className="size-4" />} loading={busy === "resume"} onClick={() => act("resume")}>Continue</Button> : <Button variant="ghost" icon={<PauseCircle className="size-4" />} onClick={() => ask("pause")}>Pause</Button>)}
            {c.reassign && <Button variant="ghost" icon={<UserRoundPen className="size-4" />} onClick={() => ask("reassign")}>Hand over</Button>}{c.complete && f.status !== "PAUSED" && <><Button variant="ghost" icon={<PlayCircle className="size-4" />} loading={busy === "start"} onClick={() => act("start")}>{f.status === "IN_PROGRESS" ? "Not started" : "In progress"}</Button><Button variant="ghost" icon={<CheckCircle2 className="size-4" />} onClick={() => ask("complete")}>Done without e-mail</Button></>}{c.complete && <Button variant="ghost" className="text-(--bad)!" icon={<XCircle className="size-4" />} onClick={() => ask("cancel")}>Cancel</Button>}
          </div>}
          {!open && c?.replied && <Button variant="soft" icon={<MessageSquareReply className="size-4" />} onClick={() => ask("replied")}>Client replied</Button>}
          {f.draft && <details className="rounded-(--radius-sm) border" open={f.status !== "PAUSED"}><summary className="cursor-pointer p-4 text-sm font-bold">E-mail that would go out</summary><div className="border-t p-4 text-sm"><div className="mb-2 font-semibold" data-no-translate>{f.draft.subject}</div>{!!f.draft.missing?.length && <p className="mb-2 rounded-lg bg-(--surface-2) p-2 text-xs text-(--warn)">Still empty: <span data-no-translate>{f.draft.missing.join(", ")}</span>. Edit the e-mail before sending.</p>}{f.draft.html ? <iframe title="Follow-up e-mail" sandbox="" className="h-72 w-full rounded-lg border bg-white" srcDoc={f.draft.html} /> : <p className="whitespace-pre-wrap" data-no-translate>{f.draft.body}</p>}</div></details>}
          {f.events.length > 0 && <div><h3 className="mb-3 text-sm font-bold">History</h3><ol className="space-y-3 border-s ps-5">{f.events.map((e) => <li key={e.id} className="relative text-sm"><span className="absolute -start-[1.45rem] top-1.5 size-2.5 rounded-full bg-(--accent) ring-4 ring-(--surface-solid)" /><b>{EVENT[e.kind] ?? e.kind}</b><div className="text-xs muted"><span data-no-translate>{fmtDateTime(e.at)}{e.by ? ` · ${e.by}` : ""}</span></div>{e.note && <div className="text-xs muted" data-no-translate>{e.kind === "RESCHEDULED" ? fmtDateTime(e.note) : e.note}</div>}</li>)}</ol></div>}
          {f.bid && <Link href={`${APP}/bids/${f.bid.id}?tab=emails`} className="inline-flex items-center gap-1.5 text-sm font-semibold text-(--accent)"><ExternalLink className="size-4" />All e-mails of this bid</Link>}
        </div>
      )}
    </Modal>
  );
}
