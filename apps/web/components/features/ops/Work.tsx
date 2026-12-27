"use client";
import { Who } from "@/components/ui/Avatar";
import Link from "next/link";
import { useState } from "react";
import { BellRing, CheckCircle2, Plus, Search, Send } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Textarea, errorText, useToast } from "@/components/ui";
import { canDo, canUse, useApi, useMe } from "@/lib/hooks";
import { patch, post } from "@/lib/api";
import { cx, fmtDate, fmtDateTime, fmtMoney } from "@/lib/format";
import { FOLLOWUP_TASK_TYPES } from "@sampbidx/core";
import { Countdown, FilterPanel, One, Page, Pager, PeriodPicker, PriorityBadge, ReasonModal, fromLocal, toLocal, useAct, useLookups, useQuery } from "./bits";
import { CompanyName } from "@/components/features/logos/Mark";

/* ---------------------------------------------------------------- My tasks */
export type Task = { id: string; name: string; action: string; kind: string; rfqId: string | null; bidId: string | null; ref: string; title: string; assignedAt: string | null; dueAt: string | null; priority: string; status: string; link: string; overdue: boolean };
const KIND: Record<string, string> = { RFQ: "Bid work", SUBMIT: "Submission", RETURNED: "Returned", REVISION: "Revision", FOLLOW_UP: "Follow-up", CLARIFICATION: "Clarification", REVIEW: "Review" };
export function TaskList({ tasks, base, compact }: { tasks: Task[]; base: string; compact?: boolean }) {
  if (!tasks.length) return <Empty icon={<CheckCircle2 className="size-7" />} title="Nothing to do right now" text="New bids, returned quotations and follow-ups appear here by themselves." />;
  if (compact) return <ul className="space-y-2">{tasks.map((t) => <li key={t.id}><Link href={`${base}${t.link}`} className={cx("flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border px-4 py-3 transition hover:-translate-y-px hover:border-(--accent)", t.overdue && "border-[color-mix(in_oklab,var(--bad)_40%,transparent)]")}><span className="min-w-0 flex-1 basis-48"><span className="block truncate font-bold">{t.name}</span><span className="block truncate text-xs muted" data-no-translate>{t.ref}{t.title ? ` · ${t.title}` : ""}</span></span><PriorityBadge p={t.priority} /><Countdown at={t.dueAt} compact /></Link></li>)}</ul>;
  return (
    <div className="card overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Task</th><th>Bid</th><th>Assigned</th><th>Due</th><th>Priority</th><th>Status</th><th>Next step</th></tr></thead>
      <tbody>{tasks.map((t) => <tr key={t.id}><td><Link href={`${base}${t.link}`} className="font-semibold hover:text-(--accent)">{t.name}</Link><div className="text-xs muted">{KIND[t.kind] ?? t.kind}</div></td><td><span className="whitespace-nowrap font-mono text-xs">{t.ref}</span><div className="max-w-56 truncate text-xs muted" data-no-translate>{t.title}</div></td><td className="whitespace-nowrap text-xs">{fmtDate(t.assignedAt)}</td><td><Countdown at={t.dueAt} /></td><td><PriorityBadge p={t.priority} /></td><td><Badge tone={t.overdue ? "bad" : ["Changes needed", "Waiting for you"].includes(t.status) ? "warn" : t.status === "Ready" ? "ok" : "info"}>{t.overdue ? "Overdue" : t.status}</Badge></td><td className="max-w-72 text-xs">{t.action}</td></tr>)}</tbody></table></div>
  );
}
export function MyTasks({ base }: { base: string }) {
  const { data, error } = useApi<Task[]>("/ops/tasks", { refreshInterval: 60_000 }); const { q, set } = useQuery();
  const text = (q.q ?? "").toLowerCase();
  const rows = (data ?? []).filter((t) => (!q.kind || t.kind === q.kind) && (!q.priority || t.priority === q.priority) && (!q.due || (q.due === "overdue" ? t.overdue : !!t.dueAt && +new Date(t.dueAt) < new Date().setHours(23, 59, 59, 999))) && (!text || `${t.name} ${t.ref} ${t.title} ${t.action}`.toLowerCase().includes(text)));
  return (
    <div>
      <PageHeader title="My tasks" subtitle="Everything that waits for you, most urgent first. Tasks close by themselves when the work is done." />
      <div className="mb-4 flex flex-wrap gap-2"><SearchBox value={q.q ?? ""} onChange={(v) => set({ q: v })} placeholder="Search tasks" />
        <Select aria-label="Kind of task" className="h-10! w-44" value={q.kind ?? ""} onChange={(e) => set({ kind: e.target.value })}><option value="">All kinds</option>{Object.entries(KIND).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
        <Select aria-label="Due" className="h-10! w-40" value={q.due ?? ""} onChange={(e) => set({ due: e.target.value })}><option value="">Any due date</option><option value="today">Due by today</option><option value="overdue">Overdue</option></Select></div>
      {error && !data ? <Failed e={error} /> : !data ? <Skeleton className="h-72" /> : <TaskList tasks={rows} base={base} />}
    </div>
  );
}
export const Failed = ({ e }: { e: unknown }) => <div role="alert" className="card p-6 text-sm text-(--bad)">{errorText(e)}</div>;
/** Searches a moment after the last keystroke. */
export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  const [v, setV] = useState(value); const [t, setT] = useState<ReturnType<typeof setTimeout>>();
  return <div className="card flex h-10 min-w-56 flex-1 items-center gap-2 px-3"><Search className="size-4 muted" /><input type="search" value={v} aria-label={placeholder} placeholder={placeholder} className="min-w-0 flex-1 bg-transparent text-sm outline-none" onChange={(e) => { const x = e.target.value; setV(x); clearTimeout(t); setT(setTimeout(() => onChange(x), 350)); }} onKeyDown={(e) => { if (e.key === "Enter") { clearTimeout(t); onChange(v); } }} /></div>;
}

/* ---------------------------------------------------------------- Submissions */
type Sub = { id: string; ref: string; title: string; rfq: { id: string; ref: string } | null; client: string; version: number; status: string; statusLabel: string; owner: string | null; value: string | null; currency: string; dueAt: string | null; late: boolean; approved: boolean; submittedAt: string | null; method: string | null; submittedBy: string | null; confirmationRef: string | null; clientResponse: string | null; outcome: string | null };
const SUB_TONE = (s: string) => (["won", "partially_won", "converted_to_project", "approved"].includes(s) ? "ok" : s === "lost" ? "bad" : ["approval_pending", "negotiation"].includes(s) ? "warn" : ["cancelled", "no_bid", "on_hold", "expired"].includes(s) ? "neutral" : "info");
export function Submissions({ base }: { base: string }) {
  const { data: me } = useMe(); const { q, set, search } = useQuery();
  const { data: d, error } = useApi<Page<Sub> & { counts: { status: string; label: string; count: number }[] }>(`/ops/submissions?${search}`);
  const exec = me?.level === "member";
  return (
    <div>
      <PageHeader title="Bid submissions" subtitle="Which quotation went to which client, how, when, and what came back. Only approved quotations can be submitted." />
      <div className="mb-4 flex flex-wrap items-center gap-2"><SearchBox value={q.q ?? ""} onChange={(v) => set({ q: v })} placeholder="Search bid, client or project" /><PeriodPicker q={q} set={set} /><FilterPanel q={q} set={set} team={!exec} />{q.metric && <Badge tone="accent">Figure: {q.metric.replace(/_/g, " ")} <button aria-label="Show all" onClick={() => set({ metric: undefined, mine: undefined })}>×</button></Badge>}</div>
      {!!d?.counts.length && <div className="mb-4 flex flex-wrap gap-1.5"><Chip on={!q.status} onClick={() => set({ status: undefined })}>All</Chip>{d.counts.map((c) => <Chip key={c.status} on={q.status === c.status} onClick={() => set({ status: c.status, metric: undefined })}>{c.label} <b>{c.count}</b></Chip>)}</div>}
      {error && !d ? <Failed e={error} /> : !d ? <Skeleton className="h-72" /> : !d.items.length ? <div className="card"><Empty icon={<Send className="size-7" />} title="No bids match" text="Bids appear here as soon as they are created." /></div> : (
        <div className="card overflow-hidden"><div className="overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Bid</th><th>Client</th><th>Version</th><th>Status</th><th>Deadline</th><th>Submitted</th><th>Method</th><th>By</th><th>Client response</th><th>Outcome</th>{canUse(me, "view_selling") && <th className="text-right!">Value</th>}</tr></thead>
          <tbody>{d.items.map((r) => <tr key={r.id}><td><Link href={`${base}/bids/${r.id}?tab=submission`} className="font-semibold hover:text-(--accent)" data-no-translate>{r.title}</Link><div className="whitespace-nowrap font-mono text-xs muted">{r.ref}</div></td><td>{r.client && <CompanyName name={r.client} />}</td><td>rev {r.version}</td><td><Badge tone={SUB_TONE(r.status)}>{r.statusLabel}</Badge></td><td><Countdown at={r.dueAt} done={!!r.submittedAt} compact /></td><td className="whitespace-nowrap text-xs">{r.submittedAt ? fmtDateTime(r.submittedAt) : "Not yet"}</td><td className="text-xs">{r.method}{r.confirmationRef && <div className="muted" data-no-translate>{r.confirmationRef}</div>}</td><td className="text-xs"><Who name={r.submittedBy ?? r.owner} size={22} /></td><td className="max-w-48 truncate text-xs" data-no-translate>{r.clientResponse}</td><td className="max-w-40 truncate text-xs" data-no-translate>{r.outcome}</td>{canUse(me, "view_selling") && <td className="whitespace-nowrap text-right tabular-nums">{r.value ? fmtMoney(r.value, r.currency) : "–"}</td>}</tr>)}</tbody></table></div>
          <Pager {...d} onPage={(p) => set({ page: String(p) }, true)} onSize={(n) => set({ pageSize: String(n) })} /></div>
      )}
    </div>
  );
}
export const Chip = ({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) => <button aria-pressed={on} onClick={onClick} className={cx("rounded-full border px-3 py-1 text-xs font-semibold transition", on ? "border-transparent bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink)" : "bg-(--surface) muted hover:text-(--text)")}>{children}</button>;

/* ---------------------------------------------------------------- Follow-ups */
type Follow = { id: string; rfqId: string | null; bidId: string | null; type: string; typeLabel: string; contactName: string | null; contactEmail: string | null; dueAt: string; previous: string | null; nextAction: string; remarks: string | null; outcome: string | null; status: string; state: string; assigneeId: string; assignee: string | null; client: string | null; rfq: { id: string; ref: string; title: string } | null; bid: { id: string; ref: string; title: string } | null; canChange: boolean };
const ST: Record<string, ["info" | "ok" | "warn" | "bad" | "neutral", string]> = { PENDING: ["info", "Pending"], RESCHEDULED: ["warn", "Rescheduled"], OVERDUE: ["bad", "Overdue"], COMPLETED: ["ok", "Completed"], CANCELLED: ["neutral", "Cancelled"] };
export function FollowUpTasks({ base, rfqId, bidId, embedded }: { base: string; rfqId?: string; bidId?: string; embedded?: boolean }) {
  const { data: me } = useMe(); const nav = useQuery(); const [local, setLocal] = useState<Record<string, string>>({});
  // Inside an RFQ or bid the page address belongs to that page, so the filters stay here.
  const q = embedded ? local : nav.q; const set = (v: Record<string, string | undefined>) => (embedded ? setLocal((o) => Object.fromEntries(Object.entries({ ...o, page: undefined, ...v }).filter(([, x]) => x)) as unknown as Record<string, string>) : nav.set(v, "page" in v));
  const qs = new URLSearchParams({ ...(embedded ? local : nav.q), ...(rfqId ? { rfqId } : {}), ...(bidId ? { bidId } : {}) }).toString();
  const { data: d, mutate, error } = useApi<Page<Follow>>(`/ops/follow-ups?${qs}`);
  const [form, setForm] = useState<Partial<Follow> | null>(null); const [done, setDone] = useState<Follow | null>(null); const [move, setMove] = useState<Follow | null>(null); const [stop, setStop] = useState<Follow | null>(null); const { act, busy } = useAct();
  const edit = canDo(me, "follow_up_tasks", "edit");
  const add = edit && <Button icon={<Plus className="size-4" />} size={embedded ? "sm" : "md"} onClick={() => setForm({})}>Plan follow-up</Button>;
  return (
    <div data-nolock>
      {embedded ? <div className="mb-3 flex items-center justify-between"><h3 className="font-bold">Follow-ups</h3>{add}</div> : <PageHeader title="Client follow-ups" subtitle={me?.level === "member" ? "Your planned contacts with clients. Overdue ones come first." : "Planned client contacts of your whole team. Overdue ones come first."} actions={add} />}
      {!embedded && <div className="mb-4 flex flex-wrap items-center gap-2"><SearchBox value={q.q ?? ""} onChange={(v) => set({ q: v })} placeholder="Search action, contact or bid" />{me?.level !== "member" && <FilterPanel q={q} set={set} stages={false} />}</div>}
      <div className="mb-3 flex flex-wrap gap-1.5">{[["", "All"], ["PENDING,RESCHEDULED", "Open"], ["OVERDUE", "Overdue"], ["COMPLETED", "Completed"], ["CANCELLED", "Cancelled"]].map(([k, l]) => <Chip key={k} on={(q.status ?? "") === k && !q.metric} onClick={() => set({ status: k || undefined, metric: undefined, mine: undefined })}>{l}</Chip>)}{q.metric && <Chip on onClick={() => set({ metric: undefined, mine: undefined })}>{q.metric.replace("followups_", "").replace(/_/g, " ")} ×</Chip>}</div>
      {error && !d ? <Failed e={error} /> : !d ? <Skeleton className="h-60" /> : !d.items.length ? <div className="card"><Empty icon={<BellRing className="size-7" />} title="No follow-ups here" text="Plan the next contact so no quotation goes quiet. You are reminded before it is due." action={add} /></div> : (
        <div className="card overflow-hidden"><div className="overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Next action</th>{!embedded && <th>Bid</th>}<th>Contact</th><th>Due</th><th>Status</th><th>Assigned to</th><th /></tr></thead>
          <tbody>{d.items.map((f) => <tr key={f.id}><td className="max-w-72"><div className="font-semibold" data-no-translate>{f.nextAction}</div><div className="text-xs muted">{f.typeLabel}</div>{f.previous && <div className="text-xs"><span className="muted">Before: </span><span data-no-translate>{f.previous}</span></div>}{f.outcome && <div className="text-xs text-(--ok)" data-no-translate>{f.outcome}</div>}{f.remarks && <div className="text-xs muted" data-no-translate>{f.remarks}</div>}</td>
            {!embedded && <td>{f.rfq ? <Link href={`${base}/rfqs/${f.rfq.id}`} className="whitespace-nowrap font-mono text-xs text-(--accent)">{f.rfq.ref}</Link> : f.bid && <Link href={`${base}/bids/${f.bid.id}`} className="whitespace-nowrap font-mono text-xs text-(--accent)">{f.bid.ref}</Link>}<div className="max-w-48 truncate text-xs muted" data-no-translate>{f.client}</div></td>}
            <td className="text-xs" data-no-translate>{f.contactName}<div className="muted">{f.contactEmail}</div></td><td><Countdown at={f.dueAt} done={["COMPLETED", "CANCELLED"].includes(f.status)} /><div className="text-xs muted">{fmtDateTime(f.dueAt)}</div></td><td><Badge tone={ST[f.state][0]}>{ST[f.state][1]}</Badge></td><td className="text-xs" data-no-translate>{f.assignee}</td>
            <td className="whitespace-nowrap text-end">{edit && f.canChange && (["PENDING", "RESCHEDULED"].includes(f.status) ? <div className="flex justify-end gap-1"><Button size="sm" variant="soft" onClick={() => setDone(f)}>Complete</Button><Button size="sm" variant="ghost" onClick={() => setMove(f)}>Reschedule</Button><Button size="sm" variant="ghost" onClick={() => setForm(f)}>Edit</Button><Button size="sm" variant="ghost" onClick={() => setStop(f)}>Cancel</Button></div> : <Button size="sm" variant="ghost" loading={busy === f.id} onClick={() => act(f.id, async () => { await patch(`/ops/follow-ups/${f.id}`, { action: "reopen" }); await mutate(); }, "Opened again")}>Reopen</Button>)}</td></tr>)}</tbody></table></div>
          <Pager {...d} onPage={(p) => set({ page: String(p) })} /></div>
      )}
      {form && <FollowUpForm f={form} rfqId={rfqId} bidId={bidId} onClose={() => setForm(null)} onDone={async () => { setForm(null); await mutate(); }} />}
      {done && <ReasonModal title="Complete follow-up" text={done.nextAction} label="What did the client say?" confirm="Complete" required={false} onClose={() => setDone(null)} onSave={async (outcome) => { await patch(`/ops/follow-ups/${done.id}`, { action: "complete", outcome }); setDone(null); await mutate(); }} />}
      {stop && <ReasonModal title="Cancel follow-up" text={stop.nextAction} confirm="Cancel follow-up" danger onClose={() => setStop(null)} onSave={async (outcome) => { await patch(`/ops/follow-ups/${stop.id}`, { action: "cancel", outcome }); setStop(null); await mutate(); }} />}
      {move && <MoveModal f={move} onClose={() => setMove(null)} onDone={async () => { setMove(null); await mutate(); }} />}
    </div>
  );
}
function MoveModal({ f, onClose, onDone }: { f: Follow; onClose: () => void; onDone: () => Promise<void> }) {
  const [at, setAt] = useState(""); const { act, busy } = useAct();
  return <Modal open onClose={onClose} title="Reschedule follow-up" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!at} loading={!!busy} onClick={() => act("m", async () => { await patch(`/ops/follow-ups/${f.id}`, { action: "reschedule", dueAt: fromLocal(at) }); await onDone(); }, "Rescheduled")}>Save</Button></>}><Field required label="New date and time"><Input type="datetime-local" min={toLocal(new Date().toISOString())} value={at} onChange={(e) => setAt(e.target.value)} /></Field></Modal>;
}
export function FollowUpForm({ f: init, rfqId, bidId, clientId, onClose, onDone }: { f: Partial<Follow>; rfqId?: string; bidId?: string; /** Offers only the requests of this client */ clientId?: string; onClose: () => void; onDone: () => Promise<void> }) {
  const { data: l } = useLookups(); const { data: me } = useMe(); const toast = useToast();
  const { data: rfqs } = useApi<Page<{ id: string; ref: string; title: string; contactName: string | null; contactEmail: string | null }>>(rfqId || bidId || init.id ? null : `/ops/rfqs?pageSize=200${clientId ? `&clientId=${clientId}` : ""}`);
  const [f, setF] = useState({ rfqId: rfqId ?? "", type: init.type ?? "QUOTATION", contactName: init.contactName ?? "", contactEmail: init.contactEmail ?? "", dueAt: toLocal(init.dueAt), previous: init.previous ?? "", nextAction: init.nextAction ?? "", remarks: init.remarks ?? "", assigneeId: init.assigneeId ?? "" }); const [busy, setBusy] = useState(false);
  const s = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  const [planned, setPlanned] = useState<{ id: string; dueAt: string } | null>(null);
  const moveIt = async () => { setBusy(true); try { await patch(`/follow-up-center/items/${planned!.id}`, { action: "reschedule", dueAt: fromLocal(f.dueAt) }); toast({ tone: "ok", text: "The planned follow-up has the new date" }); await onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); setBusy(false); } };
  const save = async (alongside = false) => { setBusy(true); try { if (init.id) await patch(`/ops/follow-ups/${init.id}`, { action: "edit", nextAction: f.nextAction, remarks: f.remarks, contactName: f.contactName, dueAt: fromLocal(f.dueAt), assigneeId: f.assigneeId || undefined }); else await post("/ops/follow-ups", { ...f, ...(alongside ? { alongside: true } : {}), rfqId: bidId ? undefined : f.rfqId || undefined, bidId, dueAt: fromLocal(f.dueAt), assigneeId: f.assigneeId || undefined }); toast({ tone: "ok", text: init.id ? "Follow-up saved" : "Follow-up planned" }); await onDone(); } catch (e) { const p = (e as { body?: { planned?: { id: string; dueAt: string } } }).body?.planned; if (p) { setPlanned(p); setBusy(false); return; } toast({ tone: "bad", text: errorText(e) }); setBusy(false); } };
  return (
    <Modal open onClose={onClose} wide title={init.id ? "Edit follow-up" : "Plan a follow-up"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!f.dueAt || f.nextAction.trim().length < 2 || (!init.id && !bidId && !f.rfqId)} onClick={() => save()}>Save</Button></>}>
      {planned && <div role="alert" className="mb-4 rounded-(--radius-sm) border border-(--warn) p-4 text-sm"><b>A follow-up for this bid is already planned</b><p className="mt-1 muted"><span>It is due on</span> <span data-no-translate>{fmtDateTime(planned.dueAt)}</span>. <span>Two follow-ups can mean two e-mails to the client.</span></p><div className="mt-3 flex flex-wrap gap-2"><Button size="sm" loading={busy} onClick={moveIt}>Move it to this date</Button><Button size="sm" variant="ghost" onClick={() => save(true)}>Plan both</Button></div></div>}
      <div className="grid gap-4 sm:grid-cols-2">
        {rfqs && <Field label="Bid" className="sm:col-span-2"><One options={rfqs.items.map((r) => ({ value: r.id, label: `${r.ref} ${r.title}` }))} value={f.rfqId} onChange={(v) => { const r = rfqs.items.find((x) => x.id === v); setF({ ...f, rfqId: v, contactName: f.contactName || r?.contactName || "", contactEmail: f.contactEmail || r?.contactEmail || "" }); }} placeholder="Choose the bid" /></Field>}
        {!init.id && <Field label="Type"><Select value={f.type} onChange={s("type")}>{Object.entries(FOLLOWUP_TASK_TYPES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>}
        <Field required label="Date and time"><Input type="datetime-local" value={f.dueAt} onChange={s("dueAt")} /></Field>
        <Field label="Client contact"><Input value={f.contactName} onChange={s("contactName")} /></Field>
        {!init.id && <Field label="Contact e-mail"><Input type="email" value={f.contactEmail} onChange={s("contactEmail")} /></Field>}
        <Field required label="Next action" className="sm:col-span-2"><Input value={f.nextAction} onChange={s("nextAction")} placeholder="Call to confirm the sample split" /></Field>
        {!init.id && <Field label="Previous communication" className="sm:col-span-2"><Textarea className="min-h-16" value={f.previous} onChange={s("previous")} /></Field>}
        <Field label="Remarks" className="sm:col-span-2"><Textarea className="min-h-16" value={f.remarks} onChange={s("remarks")} /></Field>
        {me?.level !== "member" && <Field label="Assigned to" hint="Empty: the owner of the bid"><One options={(l?.people ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.workspace }))} value={f.assigneeId} onChange={(v) => setF({ ...f, assigneeId: v })} placeholder="Owner of the bid" /></Field>}
      </div>
    </Modal>
  );
}
