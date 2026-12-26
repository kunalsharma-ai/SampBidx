"use client";
import { Who } from "@/components/ui/Avatar";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { motion } from "motion/react";
import { Lock, AlertTriangle, CheckCircle2, Clock, Eye, Flag, History, Inbox, MessageSquareReply, Pause, Play, Plus, Repeat, Send, SkipForward, Square, Tag, X } from "lucide-react";
import { AnimatedNumber, Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Textarea, ToggleRow, errorText, useToast } from "@/components/ui";
import { FOLLOW_UP_TEXTS, VISUAL_STYLES, addToLetter } from "@sampbidx/core";
import { patch, post, put } from "@/lib/api";
import { canDo, useApi, useMe } from "@/lib/hooks";
import { cx, fmtDateTime, timeAgo, fromField } from "@/lib/format";
import { ReadyTexts } from "./quote/ReadyTexts";
import { EmailPreview } from "./Templates";

type Step = { after: number; unit: "hours" | "days" | "business_days" | "weeks"; subject?: string; body?: string; prices?: boolean; attachPdf?: boolean; visual?: string };
type Ev = { id: string; kind: string; note: string | null; at: string; step: number | null };
type Seq = { id: string; target: string; targetLabel: string; bidId: string | null; mode: string; status: string; steps: Step[]; continuous: boolean; maxAttempts: number; reviewAfter: number; recipients: string[]; attempts: number; nextAt: string | null; lastSentAt: string | null; stopReason: string | null; pendingDraft: { subject: string; body: string } | null; createdAt: string; events: Ev[]; bid: { id: string; ref: string; title: string; status: string; client: { id: string; name: string } } | null };
type ListRes = { rows: Seq[]; counts: Record<string, number>; defaults: Step[]; modes: Record<string, string>; targets: Record<string, string>; replyLabels: Record<string, string> };
type Opp = { id: string; ref: string; title: string; client: string; clientId: string; status: string; sentAt: string | null; daysSinceSent: number | null; replied: boolean; existing: string | null; reason: string | null };

const TONE: Record<string, "ok" | "warn" | "bad" | "info" | "neutral" | "accent"> = { ACTIVE: "info", AWAITING_APPROVAL: "warn", PAUSED: "warn", STOPPED: "neutral", COMPLETED: "ok" };
const UNIT: Record<string, string> = { hours: "hours", days: "calendar days", business_days: "business days", weeks: "weeks" };
const human = (s: string) => s.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

/** Fills a message with one of the ready-made follow-up texts. */
function FollowUpTextPicker({ onPick }: { onPick: (t: { subject: string; body: string }) => void }) {
  return <Select aria-label="Ready-made message" value="" onChange={(e) => { const t = FOLLOW_UP_TEXTS.find((x) => x.key === e.target.value); if (t) onPick({ subject: t.subject, body: t.body }); }}><option value="">Choose a ready-made message</option>{FOLLOW_UP_TEXTS.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}</Select>;
}

/** Shows a follow-up exactly as the client will receive it. */
function FollowUpPreview({ bidId, step, onClose }: { bidId: string; step: Step; onClose: () => void }) {
  const [d, setD] = useState<{ subject: string; html: string; prices: boolean } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => { let on = true; post<NonNullable<typeof d>>("/followups/preview", { bidId, step }).then((r) => on && setD(r), (e) => on && setError(errorText(e))); return () => { on = false; }; }, [bidId, step]);
  return (
    <Modal open wide onClose={onClose} title="Preview">
      {error ? <Empty icon={<Lock className="size-6" />} title="Not available" text={error} /> : !d ? <Skeleton className="h-96" /> : <div className="space-y-3">
        <div className="text-sm font-semibold" data-no-translate>{d.subject}</div>
        {step.prices && !d.prices && <div className="rounded-lg bg-amber-500/10 px-3 py-2 text-xs">The price table is left out: the quotation is not approved in its current form, or you may not see prices.</div>}
        <EmailPreview html={d.html} />
      </div>}
    </Modal>
  );
}

export function StepsEditor({ steps, onChange, bidId }: { steps: Step[]; onChange: (s: Step[]) => void; bidId?: string }) {
  const set = (i: number, p: Partial<Step>) => onChange(steps.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const [show, setShow] = useState<Step | null>(null);
  return (
    <div className="space-y-3">
      {steps.map((s, i) => (
        <div key={i} className="rounded-xl border p-3">
          <div className="mb-2 flex items-center gap-2 text-sm font-semibold"><span className="grid size-6 place-items-center rounded-full bg-(--accent) text-xs text-(--accent-ink)">{i + 1}</span>Send after
            <Input type="number" min={0} className="w-20" value={s.after} onChange={(e) => onChange(steps.map((x, j) => (j === i ? { ...x, after: Number(e.target.value) } : x)))} />
            <Select className="w-40" value={s.unit} onChange={(e) => onChange(steps.map((x, j) => (j === i ? { ...x, unit: e.target.value as Step["unit"] } : x)))}>{Object.entries(UNIT).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
            <span className="muted font-normal">{i === 0 ? "from the quotation" : "from the previous follow-up"}</span>
            {steps.length > 1 && <Button size="sm" variant="ghost" className="ms-auto" aria-label="Remove step" icon={<X className="size-4" />} onClick={() => onChange(steps.filter((_, j) => j !== i))} />}
          </div>
          <div className="mb-2"><FollowUpTextPicker onPick={(t) => set(i, t)} /></div>
          <Input className="mb-2" placeholder="Subject" value={s.subject ?? ""} onChange={(e) => onChange(steps.map((x, j) => (j === i ? { ...x, subject: e.target.value } : x)))} />
          <Textarea rows={4} placeholder="Message" value={s.body ?? ""} onChange={(e) => onChange(steps.map((x, j) => (j === i ? { ...x, body: e.target.value } : x)))} />
          <div className="mt-2 space-y-2">
            <ReadyTexts use="followup" onAdd={(t) => set(i, { body: addToLetter(s.body ?? "", t) })} />
            <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
              <ToggleRow checked={!!s.prices} onChange={(v) => set(i, { prices: v, ...(v ? {} : { attachPdf: false }) })} label="Show the price table in the e-mail" />
              {s.prices && <ToggleRow checked={!!s.attachPdf} onChange={(v) => set(i, { attachPdf: v })} label="Attach quotation PDF" />}
              {s.prices && <Select aria-label="Design" className="w-48" value={s.visual ?? "modern_corporate"} onChange={(e) => set(i, { visual: e.target.value })}>{VISUAL_STYLES.map((v) => <option key={v.key} value={v.key}>{v.name}</option>)}</Select>}
              {bidId && <Button size="sm" variant="ghost" className="ms-auto" icon={<Eye className="size-4" />} onClick={() => setShow(s)}>Preview</Button>}
            </div>
          </div>
        </div>
      ))}
      {steps.length < 12 && <Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => onChange([...steps, { after: 1, unit: "weeks", subject: steps[steps.length - 1]?.subject, body: steps[steps.length - 1]?.body, prices: steps[steps.length - 1]?.prices, visual: steps[steps.length - 1]?.visual }])}>Add step</Button>}
      {show && bidId && <FollowUpPreview bidId={bidId} step={show} onClose={() => setShow(null)} />}
      <p className="text-[11px] muted">Placeholders: {"{{contact_name}} {{client_name}} {{project_name}} {{bid_ref}} {{quote_date}} {{validity}} {{sender_name}} {{company_name}}"}. Times follow your working hours and holidays from Bid Scheduling.</p>
    </div>
  );
}

function SequenceSettings({ v, set, modes, defaults, bidId }: { bidId?: string; v: { mode: string; continuous: boolean; maxAttempts: number; reviewAfter: number; steps: Step[] }; set: (x: typeof v) => void; modes: Record<string, string>; defaults: Step[] }) {
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Mode"><Select value={v.mode} onChange={(e) => set({ ...v, mode: e.target.value })}>{Object.entries(modes).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Maximum attempts"><Input type="number" min={1} max={20} value={v.maxAttempts} onChange={(e) => set({ ...v, maxAttempts: Number(e.target.value) })} /></Field>
        <Field label="Review after (sends)" hint="0 = no mandatory review"><Input type="number" min={0} max={20} value={v.reviewAfter} onChange={(e) => set({ ...v, reviewAfter: Number(e.target.value) })} /></Field>
      </div>
      <ToggleRow checked={v.continuous} onChange={(c) => set({ ...v, continuous: c })} label="Keep following up with the last step until the client responds (up to the maximum)" />
      <StepsEditor bidId={bidId} steps={v.steps.length ? v.steps : defaults} onChange={(s) => set({ ...v, steps: s })} />
    </div>
  );
}

/** Follow-up center: every sequence with its controls, the historical opportunity recovery view and bulk assignment. */
export function FollowUpCenter({ base }: { base: string }) {
  const { data: me } = useMe();
  const toast = useToast();
  const [tab, setTab] = useState<"sequences" | "recovery" | "vendor">("sequences");
  const [status, setStatus] = useState("");
  const { data, mutate, error } = useApi<ListRes>(`/followups${status ? `?status=${status}` : ""}`);
  const [open, setOpen] = useState<Seq | null>(null);
  const canEdit = canDo(me, "follow_ups", "edit");
  const act = async (s: Seq, action: string, extra: object = {}) => { try { await patch(`/followups/${s.id}`, { action, ...extra }); toast({ tone: "ok", text: action === "send_now" || action === "approve" ? "Follow-up processed" : "Updated" }); mutate(); setOpen(null); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const client = data?.rows.filter((r) => r.target === "CLIENT") ?? [];
  const other = data?.rows.filter((r) => r.target !== "CLIENT") ?? [];
  const tiles: [string, string, number][] = [["ACTIVE", "Active", data?.counts.ACTIVE ?? 0], ["AWAITING_APPROVAL", "Waiting for approval", data?.counts.AWAITING_APPROVAL ?? 0], ["PAUSED", "Paused", data?.counts.PAUSED ?? 0], ["COMPLETED", "Completed", data?.counts.COMPLETED ?? 0]];
  const row = (s: Seq) => (
    <button key={s.id} onClick={() => setOpen(s)} className="flex w-full flex-wrap items-center gap-3 p-3 text-start hover:bg-(--accent)/5">
      <span className="grid size-9 place-items-center rounded-lg bg-(--accent)/12 text-(--accent)"><Repeat className="size-4" /></span>
      <div className="min-w-0 flex-1">
        <div className="font-medium">{s.bid ? <><span className="font-mono text-xs">{s.bid.ref}</span> {s.bid.title}</> : s.targetLabel}</div>
        <div className="text-xs muted">{s.targetLabel} · {s.bid?.client.name} · {human(s.mode)} · {s.attempts}/{s.maxAttempts} sent{s.continuous ? " · continuous" : ""}</div>
      </div>
      <div className="text-end text-xs">{s.nextAt ? <>Next {fmtDateTime(s.nextAt)}</> : s.stopReason ?? ""}</div>
      <Badge tone={TONE[s.status]}>{human(s.status)}</Badge>
    </button>
  );
  return (
    <div className="space-y-5">
      <PageHeader title="Follow-ups" subtitle="Client, vendor and internal follow-ups. Each send is checked again first: a recorded client reply, a won or closed bid, an opt-out or a bounced address stops it." />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {tiles.map(([k, l, n], i) => (
          <motion.button key={k} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: i * 0.05 }} onClick={() => setStatus(status === k ? "" : k)} className={cx("card p-4 text-start", status === k && "ring-2 ring-(--accent)")}>
            <div className="text-xs muted">{l}</div><div className="text-2xl font-extrabold"><AnimatedNumber value={n} /></div>
          </motion.button>
        ))}
      </div>
      <Tabs value={tab} onChange={setTab} tabs={[{ key: "sequences", label: `Client follow-ups (${client.length})` }, ...(canEdit ? [{ key: "recovery" as const, label: "Opportunity recovery and bulk" }] : []), { key: "vendor", label: `Vendor and internal (${other.length})` }]} />
      {!data && (error ? <div className="card"><Empty icon={<Lock className="size-6" />} title="Not available" text={errorText(error)} /></div> : <Skeleton className="h-64" />)}
      {data && tab === "sequences" && (client.length ? <div className="card divide-y">{client.map(row)}</div> : <Empty icon={<Repeat className="size-6" />} title="No client follow-ups" text="Start one from a sent quotation (Remarks and follow-ups tab) or assign them in bulk." />)}
      {data && tab === "vendor" && (other.length ? <div className="card divide-y">{other.map(row)}</div> : <Empty icon={<Clock className="size-6" />} title="No vendor or internal reminders" text="Start one from a vendor request, purchase order or pending approval." />)}
      {data && tab === "recovery" && <Recovery base={base} defaults={data.defaults} modes={data.modes} onDone={() => { mutate(); setTab("sequences"); }} />}
      {open && <SequenceModal s={open} base={base} canEdit={canEdit || open.target !== "CLIENT"} onClose={() => setOpen(null)} act={act} />}
    </div>
  );
}

function SequenceModal({ s, base, canEdit, onClose, act }: { s: Seq; base: string; canEdit: boolean; onClose: () => void; act: (s: Seq, a: string, extra?: object) => void }) {
  const { data } = useApi<Seq & { preview: { subject: string; body: string } | null }>(`/followups/${s.id}`);
  const [at, setAt] = useState("");
  const [draft, setDraft] = useState<{ subject: string; body: string } | null>(null);
  const open = ["ACTIVE", "PAUSED", "AWAITING_APPROVAL"].includes(s.status);
  const d = draft ?? data?.preview ?? null;
  const step = s.steps[Math.min(s.attempts, s.steps.length - 1)];
  const forClient = s.target === "CLIENT" && !!s.bidId && !!step;
  const [show, setShow] = useState<Step | null>(null);
  return (
    <Modal open wide onClose={onClose} title={<>{s.bid ? `${s.bid.ref} · ${s.bid.title}` : s.targetLabel} <Badge tone={TONE[s.status]}>{human(s.status)}</Badge></>}>
      <div className="grid gap-5 md:grid-cols-[1fr_18rem]">
        <div className="space-y-3">
          <div className="text-sm">{s.targetLabel} · {human(s.mode)} · to {s.recipients.join(", ") || "the owner (in-app)"}{s.bid && <> · <Link className="text-(--accent) hover:underline" href={`${base}/bids/${s.bid.id}`}>open bid</Link></>}</div>
          {d && open && (
            <div className="rounded-xl border p-3">
              <div className="mb-1 text-xs font-semibold uppercase muted">{s.status === "AWAITING_APPROVAL" ? "Waiting for your approval" : `Next follow-up (step ${s.attempts + 1})`}</div>
              <Input className="mb-2 font-medium" value={d.subject} disabled={!canEdit} onChange={(e) => setDraft({ ...d, subject: e.target.value })} />
              <Textarea rows={8} value={d.body} disabled={!canEdit} onChange={(e) => setDraft({ ...d, body: e.target.value })} />
              {forClient && <div className="mt-2 space-y-2">
                {canEdit && <ReadyTexts use="followup" onAdd={(t) => setDraft({ ...d, body: addToLetter(d.body, t) })} />}
                <div className="flex flex-wrap items-center gap-3">
                  {canEdit && <ToggleRow checked={!!step.prices} onChange={(v) => act(s, "edit", { steps: s.steps.map((x) => ({ ...x, prices: v })) })} label="Show the price table in the e-mail" />}
                  <Button size="sm" variant="ghost" className="ms-auto" icon={<Eye className="size-4" />} onClick={() => setShow({ ...step, subject: d.subject, body: d.body })}>Preview</Button>
                </div>
                {show && <FollowUpPreview bidId={s.bidId!} step={show} onClose={() => setShow(null)} />}
              </div>}
            </div>
          )}
          {canEdit && open && (
            <div className="flex flex-wrap gap-2">
              {s.status === "AWAITING_APPROVAL" && <Button variant="primary" icon={<CheckCircle2 className="size-4" />} onClick={() => act(s, "approve", d ?? {})}>Approve and send</Button>}
              {s.status !== "AWAITING_APPROVAL" && <Button variant="primary" icon={<Send className="size-4" />} onClick={() => act(s, "send_now", draft ?? {})}>{s.mode === "AUTO" || s.mode === "SEMI" ? "Send now" : "Remind now"}</Button>}
              {s.status === "ACTIVE" && <Button icon={<Pause className="size-4" />} onClick={() => act(s, "pause")}>Pause</Button>}
              {s.status === "PAUSED" && <Button icon={<Play className="size-4" />} onClick={() => act(s, "resume")}>Resume</Button>}
              <Button variant="ghost" icon={<SkipForward className="size-4" />} onClick={() => act(s, "skip")}>Skip step</Button>
              <Button variant="danger" icon={<Square className="size-4" />} onClick={() => act(s, "stop")}>Stop</Button>
              <div className="flex items-center gap-1"><Input type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} /><Button size="sm" disabled={!at} onClick={() => act(s, "reschedule", { at: fromField(at).toISOString() })}>Reschedule</Button></div>
            </div>
          )}
          <div>
            <div className="mb-1 text-xs font-semibold uppercase muted">Steps</div>
            <ol className="space-y-1 text-sm">{s.steps.map((st, i) => <li key={i} className={cx("flex gap-2", i < s.attempts && "muted line-through")}><span className="font-mono text-xs">{i + 1}.</span>after {st.after} {UNIT[st.unit]}: {st.subject}</li>)}</ol>
          </div>
        </div>
        <div>
          <div className="mb-2 flex items-center gap-1 text-xs font-semibold uppercase muted"><History className="size-3.5" />Timeline</div>
          <ol className="space-y-2 border-s ps-3 text-xs">
            {(data?.events ?? s.events).map((e) => <li key={e.id}><div className="font-medium">{human(e.kind)}</div><div className="muted">{fmtDateTime(e.at)}{e.note ? ` · ${e.note}` : ""}</div></li>)}
          </ol>
        </div>
      </div>
    </Modal>
  );
}

function Recovery({ base, defaults, modes, onDone }: { base: string; defaults: Step[]; modes: Record<string, string>; onDone: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({ minDaysSinceSent: 7, sentFrom: "", sentTo: "", category: "" });
  const body = useMemo(() => ({ minDaysSinceSent: f.minDaysSinceSent || undefined, sentFrom: f.sentFrom || undefined, sentTo: f.sentTo || undefined, category: f.category ? [f.category] : undefined }), [f]);
  const [data, setData] = useState<{ rows: Opp[]; eligible: number; covered: number; note: string } | null>(null);
  const [sel, setSel] = useState<string[]>([]);
  const [cfg, setCfg] = useState({ mode: "SEMI", continuous: false, maxAttempts: 3, reviewAfter: 0, steps: defaults });
  const [replace, setReplace] = useState(false);
  const [busy, setBusy] = useState(false);
  const [consol, setConsol] = useState<{ clientId: string; client: string; bids: Opp[] } | null>(null);
  const load = async () => { try { const r = await post<typeof data>("/followups/opportunities", body); setData(r); setSel(r!.rows.filter((x) => !x.reason && !x.existing).map((x) => x.id)); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const assign = async () => { setBusy(true); try { const r = await post<{ created: string[]; skipped: { ref: string; reason: string }[] }>("/followups/bulk", { filters: { bidIds: sel, unansweredOnly: true }, sequence: cfg, replace }); toast({ tone: "ok", text: `${r.created.length} follow-up(s) started${r.skipped.length ? `, ${r.skipped.length} skipped` : ""}` }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  const byClient = useMemo(() => { const m = new Map<string, Opp[]>(); for (const r of data?.rows ?? []) if (!r.reason) m.set(r.clientId, [...(m.get(r.clientId) ?? []), r]); return [...m.entries()].filter(([, v]) => v.length > 1); }, [data]);
  return (
    <div className="space-y-4">
      <div className="card grid gap-3 p-4 sm:grid-cols-5">
        <Field label="Sent at least (days ago)"><Input type="number" min={0} value={f.minDaysSinceSent} onChange={(e) => setF({ ...f, minDaysSinceSent: Number(e.target.value) })} /></Field>
        <Field label="Sent from"><Input type="date" value={f.sentFrom} onChange={(e) => setF({ ...f, sentFrom: e.target.value })} /></Field>
        <Field label="Sent to"><Input type="date" value={f.sentTo} onChange={(e) => setF({ ...f, sentTo: e.target.value })} /></Field>
        <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">All</option><option value="quantitative">Quantitative</option><option value="qualitative">Qualitative</option><option value="mixed">Mixed-method</option><option value="other">Other industries</option></Select></Field>
        <div className="flex items-end"><Button variant="primary" className="w-full" icon={<Inbox className="size-4" />} onClick={load}>Find unanswered</Button></div>
      </div>
      {data && (
        <>
          <div className="flex items-start gap-2 rounded-lg bg-amber-500/10 px-3 py-2 text-xs"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />{data.note}</div>
          <div className="grid grid-cols-3 gap-3"><div className="card p-3"><div className="text-xs muted">Found</div><div className="text-xl font-bold">{data.rows.length}</div></div><div className="card p-3"><div className="text-xs muted">Eligible without automation</div><div className="text-xl font-bold">{data.eligible}</div></div><div className="card p-3"><div className="text-xs muted">Already covered</div><div className="text-xl font-bold">{data.covered}</div></div></div>
          <div className="card max-h-96 divide-y overflow-auto">
            {data.rows.map((r) => (
              <label key={r.id} className={cx("flex items-center gap-3 p-2.5 text-sm", r.reason && "opacity-60")}>
                <input type="checkbox" disabled={!!r.reason} checked={sel.includes(r.id)} onChange={() => setSel(sel.includes(r.id) ? sel.filter((x) => x !== r.id) : [...sel, r.id])} />
                <Link href={`${base}/bids/${r.id}`} className="font-mono text-xs text-(--accent) hover:underline">{r.ref}</Link>
                <span className="min-w-0 flex-1 truncate">{r.title} · {r.client}</span>
                <span className="text-xs muted">{r.daysSinceSent != null ? `${r.daysSinceSent} days since sent` : ""}</span>
                {r.existing ? <Badge tone="info">{human(r.existing)}</Badge> : r.reason ? <Badge>{r.reason}</Badge> : <Badge tone="ok">Eligible</Badge>}
              </label>
            ))}
          </div>
          {byClient.length > 0 && (
            <div className="card p-4">
              <div className="mb-2 text-sm font-semibold">Clients with several pending quotations</div>
              <div className="flex flex-wrap gap-2">{byClient.map(([id, bids]) => <Button key={id} size="sm" onClick={() => setConsol({ clientId: id, client: bids[0].client, bids })}>{bids[0].client}: {bids.length} quotations, one e-mail</Button>)}</div>
            </div>
          )}
          <div className="card space-y-3 p-4">
            <div className="font-semibold">Assign a sequence to {sel.length} selected bid(s)</div>
            <SequenceSettings v={cfg} set={setCfg} modes={modes} defaults={defaults} />
            <ToggleRow checked={replace} onChange={setReplace} label="Replace existing automation (needs full access); otherwise existing sequences are kept" />
            <Button variant="primary" loading={busy} disabled={!sel.length} icon={<Repeat className="size-4" />} onClick={assign}>Start follow-ups</Button>
          </div>
        </>
      )}
      {consol && <Consolidated c={consol} onClose={() => setConsol(null)} onDone={onDone} />}
    </div>
  );
}

function Consolidated({ c, onClose, onDone }: { c: { clientId: string; client: string; bids: Opp[] }; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { data: company } = useApi<{ contacts: { name: string; email: string | null; isPrimary: boolean }[] }>(`/companies/${c.clientId}`);
  const [to, setTo] = useState<string[]>([]);
  const [subject, setSubject] = useState(`Pending quotations for ${c.client}`);
  const [intro, setIntro] = useState(`Hello,\n\nWe wanted to check in on the following quotations we shared with you. Please let us know if you need anything to move forward.\n\nKind regards`);
  const [ids, setIds] = useState(c.bids.map((b) => b.id));
  const send = async () => { try { await post("/followups/consolidated", { clientId: c.clientId, bidIds: ids, to, subject, intro }); toast({ tone: "ok", text: "Consolidated follow-up sent" }); onClose(); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <Modal open wide onClose={onClose} title={`One follow-up to ${c.client}`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" icon={<Send className="size-4" />} disabled={!to.length || !ids.length} onClick={send}>Send</Button></>}>
      <div className="space-y-3">
        <Field label="To"><div className="flex flex-wrap gap-2">{company?.contacts.filter((x) => x.email).map((x) => <label key={x.email} className="flex items-center gap-1 rounded-full border px-2 py-1 text-sm"><input type="checkbox" checked={to.includes(x.email!)} onChange={() => setTo(to.includes(x.email!) ? to.filter((y) => y !== x.email) : [...to, x.email!])} />{x.name} &lt;{x.email}&gt;</label>)}</div></Field>
        <Field label="Subject"><Input value={subject} onChange={(e) => setSubject(e.target.value)} /></Field>
        <Field label="Message"><Textarea rows={7} value={intro} onChange={(e) => setIntro(e.target.value)} /></Field>
        <ReadyTexts use="followup" onAdd={(t) => setIntro(addToLetter(intro, t))} />
        <Field label="Quotations in the reference table">{c.bids.map((b) => <label key={b.id} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={ids.includes(b.id)} onChange={() => setIds(ids.includes(b.id) ? ids.filter((x) => x !== b.id) : [...ids, b.id])} /><span className="font-mono text-xs">{b.ref}</span>{b.title}</label>)}</Field>
      </div>
    </Modal>
  );
}

type Remark = { id: string; kind: string; kindLabel: string; text: string; classification: string | null; classificationLabel: string | null; needsReview: boolean; tags: string[]; mentionNames: string[]; priority: string; nextActionAt: string | null; by: string | null; createdAt: string; editedAt: string | null; history: { text?: string; at: string }[]; mine: boolean; files: { id: string; name: string }[] };

/** Remarks, client replies and follow-ups for one bid, as one chronological timeline. */
export function BidRemarks({ bidId, bidStatus, canEdit, base }: { bidId: string; bidStatus: string; canEdit: boolean; base: string }) {
  const { data: me } = useMe();
  const toast = useToast();
  const { data, mutate } = useApi<{ remarks: Remark[]; followUps: Seq[]; kinds: Record<string, string>; replyLabels: Record<string, string> }>(`/bids/${bidId}/remarks`);
  const { data: people } = useApi<{ id: string; name: string }[]>(canEdit ? `/bids/${bidId}/mentionable` : null);
  const [kind, setKind] = useState("INTERNAL");
  const [text, setText] = useState("");
  const [tags, setTags] = useState("");
  const [priority, setPriority] = useState("NORMAL");
  const [next, setNext] = useState("");
  const [mentions, setMentions] = useState<string[]>([]);
  const [reply, setReply] = useState(false);
  const [start, setStart] = useState(false);
  const [editing, setEditing] = useState<Remark | null>(null);
  const add = async () => { try { await post(`/bids/${bidId}/remarks`, { kind, text, tags: tags.split(",").map((t) => t.trim()).filter(Boolean), priority, nextActionAt: next || null, mentions }); setText(""); setTags(""); setNext(""); setMentions([]); mutate(); toast({ tone: "ok", text: "Remark added" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const active = data?.followUps.find((f) => ["ACTIVE", "PAUSED", "AWAITING_APPROVAL"].includes(f.status));
  const canFollow = canDo(me, "follow_ups", "edit") && ["quotation_sent", "awaiting_response", "negotiation", "revised"].includes(bidStatus);
  const kinds = Object.entries(data?.kinds ?? {}).filter(([k]) => k !== "CLIENT_FEEDBACK" && (k !== "MANAGER" || me?.level !== "member"));
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-4">
        {canEdit && (
          <div className="card space-y-3 p-4">
            <div className="flex flex-wrap gap-2">
              <Select className="w-48" value={kind} onChange={(e) => setKind(e.target.value)}>{kinds.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
              <Select className="w-32" value={priority} onChange={(e) => setPriority(e.target.value)}>{["LOW", "NORMAL", "HIGH", "URGENT"].map((p) => <option key={p} value={p}>{human(p)}</option>)}</Select>
              <Input className="w-44" type="date" value={next} onChange={(e) => setNext(e.target.value)} aria-label="Next action date" />
              <Button variant="ghost" icon={<MessageSquareReply className="size-4" />} onClick={() => setReply(true)}>Record client reply</Button>
            </div>
            <Textarea rows={3} placeholder="Write a remark. Internal remarks are never shown to clients." value={text} onChange={(e) => setText(e.target.value)} />
            <div className="flex flex-wrap items-center gap-2">
              <Input className="w-56" placeholder="Tags, comma separated" value={tags} onChange={(e) => setTags(e.target.value)} />
              <Select className="w-56" value="" onChange={(e) => e.target.value && !mentions.includes(e.target.value) && setMentions([...mentions, e.target.value])}><option value="">Mention someone…</option>{people?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</Select>
              {mentions.map((m) => <Badge key={m} tone="accent">@{people?.find((p) => p.id === m)?.name}<button aria-label="Remove" onClick={() => setMentions(mentions.filter((x) => x !== m))}><X className="ms-1 size-3" /></button></Badge>)}
              <Button variant="primary" className="ms-auto" disabled={!text.trim()} onClick={add}>Add remark</Button>
            </div>
          </div>
        )}
        {!data ? <Skeleton className="h-40" /> : data.remarks.length === 0 ? <Empty icon={<Tag className="size-6" />} title="No remarks yet" /> : (
          <ol className="relative space-y-3 border-s ps-5">
            {data.remarks.map((r) => (
              <motion.li key={r.id} initial={{ opacity: 0, x: -6 }} animate={{ opacity: 1, x: 0 }} className="card p-3">
                <span className={cx("absolute -start-[7px] mt-1.5 size-3 rounded-full border-2 border-(--surface)", r.kind === "CLIENT_FEEDBACK" ? "bg-emerald-500" : r.kind === "MANAGER" ? "bg-violet-500" : "bg-(--accent)")} />
                <div className="mb-1 flex flex-wrap items-center gap-2 text-xs">
                  <Badge tone={r.kind === "CLIENT_FEEDBACK" ? "ok" : "neutral"}>{r.kindLabel}</Badge>
                  {r.classificationLabel && <Badge tone={r.needsReview ? "warn" : "info"}>{r.classificationLabel}{r.needsReview ? " · needs review" : ""}</Badge>}
                  {r.priority !== "NORMAL" && <Badge tone={["HIGH", "URGENT"].includes(r.priority) ? "bad" : "neutral"}><Flag className="me-1 size-3" />{human(r.priority)}</Badge>}
                  {r.tags.filter((t) => t !== r.classificationLabel).map((t) => <Badge key={t}>#{t}</Badge>)}
                  <span className="flex min-w-0 items-center gap-1 muted"><Who name={r.by} size={20} /> · {timeAgo(r.createdAt)}{r.editedAt ? ` · edited (${r.history.filter((h) => h.text).length} earlier version${r.history.length > 1 ? "s" : ""})` : ""}</span>
                  {r.nextActionAt && <span className="ms-auto font-medium">Next action {r.nextActionAt.slice(0, 10)}</span>}
                </div>
                <p data-no-translate className="whitespace-pre-wrap text-sm">{r.text}</p>
                {r.mentionNames.length > 0 && <div className="mt-1 text-xs muted">Mentioned: {r.mentionNames.join(", ")}</div>}
                <div className="mt-2 flex gap-2">
                  {r.mine && r.kind !== "CLIENT_FEEDBACK" && <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>Edit</Button>}
                  {r.needsReview && canEdit && <Select className="h-8! w-56 text-xs" value="" onChange={async (e) => { await patch(`/remarks/${r.id}/review`, { classification: e.target.value }); mutate(); }}><option value="">Confirm classification…</option>{Object.entries(data.replyLabels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>}
                </div>
              </motion.li>
            ))}
          </ol>
        )}
      </div>
      <div className="space-y-3">
        <div className="card p-4">
          <div className="mb-2 flex items-center gap-2 font-semibold"><Repeat className="size-4 text-(--accent)" />Follow-up</div>
          {active ? (
            <div className="space-y-1 text-sm"><Badge tone={TONE[active.status]}>{human(active.status)}</Badge><div>{active.attempts}/{active.maxAttempts} sent · {human(active.mode)}</div>{active.nextAt && <div className="muted">Next {fmtDateTime(active.nextAt)}</div>}<Link className="text-(--accent) hover:underline" href={`${base}/follow-ups`}>Manage in Follow-ups</Link></div>
          ) : canFollow ? <Button variant="primary" className="w-full" icon={<Play className="size-4" />} onClick={() => setStart(true)}>Start follow-up</Button> : <p className="text-sm muted">Follow-ups start once the quotation is sent and stop when the client replies or the bid is closed.</p>}
          {data && data.followUps.filter((f) => f !== active).length > 0 && <div className="mt-3 border-t pt-2 text-xs muted">{data.followUps.filter((f) => f !== active).length} earlier sequence(s)</div>}
        </div>
      </div>
      {reply && <ReplyModal bidId={bidId} labels={data?.replyLabels ?? {}} onClose={() => setReply(false)} onDone={() => { setReply(false); mutate(); }} />}
      {start && <StartModal bidId={bidId} onClose={() => setStart(false)} onDone={() => { setStart(false); mutate(); }} />}
      {editing && <EditRemark r={editing} onClose={() => setEditing(null)} onDone={() => { setEditing(null); mutate(); }} />}
    </div>
  );
}

export function ReplyModal({ bidId, labels, onClose, onDone }: { bidId: string; labels: Record<string, string>; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [text, setText] = useState("");
  const [from, setFrom] = useState("");
  const [override, setOverride] = useState("");
  const [preview, setPreview] = useState<{ labelText: string; confidence: string; needsReview: boolean; suggestion: { status?: string; followUp: string } } | null>(null);
  const classify = async (t: string) => { setText(t); if (t.trim().length < 3) return setPreview(null); try { setPreview(await post("/followups/classify", { text: t })); } catch { /* preview only */ } };
  const save = async () => { try { const r = await post<{ classification: { labelText: string }; paused: number; suggestion: { status?: string } }>(`/bids/${bidId}/client-reply`, { text, fromEmail: from || null, classification: override || null }); toast({ tone: "ok", text: `Recorded as ${r.classification.labelText}${r.paused ? `; ${r.paused} follow-up(s) paused or stopped` : ""}${r.suggestion.status ? `. Suggested stage: ${human(r.suggestion.status)}` : ""}` }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <Modal open onClose={onClose} title="Record a client reply" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!text.trim()} onClick={save}>Save reply</Button></>}>
      <div className="space-y-3">
        <Field label="Client's message (kept exactly as received)"><Textarea rows={6} value={text} onChange={(e) => classify(e.target.value)} /></Field>
        <Field label="From (optional)" hint="Used to honour opt-out requests"><Input type="email" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        {preview && <div className="rounded-lg border p-3 text-sm"><div><b>Classification:</b> {preview.labelText} <Badge tone={preview.needsReview ? "warn" : "ok"}>{preview.needsReview ? "needs a person to confirm" : "clear match"}</Badge></div><div className="text-xs muted">Rule-based keyword matching, no external AI. Follow-ups will {preview.suggestion.followUp === "continue" ? "continue" : preview.suggestion.followUp === "snooze" ? "wait a week" : preview.suggestion.followUp}.{preview.suggestion.status ? ` Suggested stage: ${human(preview.suggestion.status)} (not changed automatically).` : ""}</div></div>}
        <Field label="Set classification yourself"><Select value={override} onChange={(e) => setOverride(e.target.value)}><option value="">Use the suggestion</option>{Object.entries(labels).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
      </div>
    </Modal>
  );
}

function StartModal({ bidId, onClose, onDone }: { bidId: string; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { data } = useApi<ListRes>("/followups?status=NONE");
  const [cfg, setCfg] = useState<{ mode: string; continuous: boolean; maxAttempts: number; reviewAfter: number; steps: Step[] } | null>(null);
  const v = cfg ?? (data ? { mode: "AUTO", continuous: false, maxAttempts: 3, reviewAfter: 0, steps: data.defaults } : null);
  const save = async () => { try { await post("/followups", { bidId, ...v }); toast({ tone: "ok", text: "Follow-up started" }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <Modal open wide onClose={onClose} title="Start a follow-up sequence" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" disabled={!v} onClick={save}>Start</Button></>}>
      {!v || !data ? <Skeleton className="h-60" /> : <SequenceSettings bidId={bidId} v={v} set={setCfg} modes={data.modes} defaults={data.defaults} />}
    </Modal>
  );
}

function EditRemark({ r, onClose, onDone }: { r: Remark; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [text, setText] = useState(r.text);
  const save = async () => { try { await put(`/remarks/${r.id}`, { text }); onDone(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <Modal open onClose={onClose} title="Edit remark" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
      <Textarea rows={6} value={text} onChange={(e) => setText(e.target.value)} />
      <p className="mt-2 text-xs muted">The earlier text is kept in the remark's history.</p>
    </Modal>
  );
}
