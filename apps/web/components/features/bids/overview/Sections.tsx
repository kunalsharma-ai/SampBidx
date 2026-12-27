"use client";
import { AlarmClock, CalendarClock, CheckCheck, ClipboardList, Info, MailWarning, MessagesSquare, PhoneCall, Target, Trophy, UsersRound } from "lucide-react";
import { useState, type ReactNode } from "react";
import { MAIL_STATE, mailState, PRIORITY_LABELS } from "@sampbidx/core";
import { Badge, Button, Modal } from "@/components/ui";
import { cx, fmtDate, fmtNumber } from "@/lib/format";
import { Card, cash, Digits, Fact, Facts, Long, Missing, PAGE_LIGHT, Person, Ring, span, TONE, useLeft, useLight, when } from "./parts";
import type { Bid360, Follow, MailRow } from "./types";

type P<K extends keyof Bid360> = { d: NonNullable<Bid360[K]>; i: number; go: (tab: string) => void };
const list = (x: string[]) => (x.length ? x.join(", ") : null);

export function Basic({ o, i }: { o: Bid360; i: number }) {
  const b = o.basic, h = o.head;
  return <Card id="basic" title="Bid information" icon={Info} color={TONE.basic} i={i}><Facts>
    <Fact l="Client" own>{h.client.name}</Fact><Fact l="Sender" own>{h.sender.name}</Fact><Fact l="Sender's e-mail" own wide>{h.sender.email}</Fact><Fact l="Sender's designation" own>{h.sender.designation}</Fact>
    <Fact l="Bid ID" own>{h.ref}</Fact><Fact l="Bid source">{b.source}</Fact><Fact l="Received">{when(b.receivedAt)}</Fact><Fact l="Created">{when(b.createdAt)}</Fact><Fact l="Last updated">{when(b.updatedAt)}</Fact>
    <Fact l="Bid category">{b.category}</Fact>{b.projectCategory && <Fact l="Project category" own>{b.projectCategory}</Fact>}<Fact l="Industry">{b.industry}</Fact><Fact l="Country or region">{list(b.countries)}</Fact><Fact l="Currency">{b.currency}</Fact><Fact l="Status">{h.statusLabel}</Fact><Fact l="Priority">{PRIORITY_LABELS[h.priority] ?? h.priority}</Fact>
  </Facts></Card>;
}

const num = (v: string | null, unit?: string) => (v ? <><span data-no-translate>{/^\d+$/.test(v) ? fmtNumber(Number(v)) : v}</span>{unit && /^\d+$/.test(v) && <> <span>{unit}</span></>}</> : null);
export function Spec({ d, i, go }: P<"spec">) {
  const [open, setOpen] = useState(false); const cols = d.columns.filter((c) => d.rows.some((r) => r.values[c.key] !== undefined && r.values[c.key] !== ""));
  return (
    <Card id="spec" title="Specifications" icon={ClipboardList} color={TONE.spec} i={i} actions={<>{d.original && <Button size="sm" variant="soft" onClick={() => setOpen(true)}>Original request</Button>}<Button size="sm" variant="ghost" onClick={() => go("details")}>All details</Button></>}>
      {d.methodologies.length > 0 && <div className="flex flex-wrap gap-2">{d.methodologies.map((m) => <Badge key={m} tone="accent" className="whitespace-normal!">{m}</Badge>)}</div>}
      <Facts>
        {d.research && <><Fact l="Target audience" own>{d.audience}</Fact><Fact l="Sample size">{num(d.sampleSize ?? d.targetCompletes)}</Fact><Fact l="LOI">{num(d.loi, "minutes")}</Fact><Fact l="Incidence rate">{d.ir && <span data-no-translate>{/^[\d.]+$/.test(d.ir) ? `${d.ir}%` : d.ir}</span>}</Fact><Fact l="Segments" own>{list(d.segments)}</Fact></>}<Fact l="Languages" own>{d.languages}</Fact><Fact l="Timeline" own>{d.timeline ?? d.duration}</Fact><Fact l="Project start">{d.startAt && <span data-no-translate>{fmtDate(d.startAt)}</span>}</Fact><Fact l="Complexity">{d.complexity && <span className="capitalize">{d.complexity.replace(/_/g, " ").toLowerCase()}</span>}</Fact><Fact l="Attachments" none="None">{d.attachments > 0 && d.attachments}</Fact>
        {d.extra.map((x) => <Fact key={x.label} l={x.label} own>{x.value}</Fact>)}
      </Facts>
      {d.rows.length > 0 && cols.length > 0 && <div className="scroll-thin overflow-x-auto rounded-xl border" tabIndex={0} role="region" aria-label="Countries and target groups"><table className="tbl text-sm"><thead><tr><th>Country</th>{cols.map((c) => <th key={c.key}>{c.label}{c.unit ? ` (${c.unit})` : ""}</th>)}</tr></thead><tbody>{d.rows.map((r) => <tr key={r.key} data-no-translate><td className="whitespace-nowrap font-semibold">{r.country}{r.group && <div className="text-xs font-normal muted">{r.group}</div>}</td>{cols.map((c) => <td key={c.key} className="min-w-24">{String(r.values[c.key] ?? "—")}</td>)}</tr>)}</tbody></table></div>}
      <Long l="Description" text={d.description} /><Long l="Research objective" text={d.objective} /><Long l="Deliverables" text={d.deliverables} /><Long l="Special client requirements" text={d.requirements} /><Long l="Additional instructions" text={d.instructions} />
      {open && d.original && <Modal open wide onClose={() => setOpen(false)} title="Original request" text="Kept exactly as the client wrote it."><div className="space-y-3">{d.original.subject && <h3 className="b3-wrap font-bold" data-no-translate>{d.original.subject}</h3>}{d.original.text ? <pre className="b3-wrap whitespace-pre-wrap rounded-xl bg-(--surface-2) p-4 font-sans text-sm" data-no-translate>{d.original.text}</pre> : <Missing text="No text was kept with this request." />}</div></Modal>}
    </Card>
  );
}

const MAIL_ICON = { delivered: CheckCheck, accepted: CheckCheck, bounced: MailWarning, failed: MailWarning, waiting: CalendarClock, none: MailWarning };
export function Email({ d, i, go }: P<"email">) {
  const m = d.quotation, s = mailState(m), look = MAIL_STATE[s], I = MAIL_ICON[s]; const color = { ok: "var(--ok)", info: "var(--ok)", bad: "var(--bad)", warn: "var(--warn)", neutral: "var(--muted)" }[look.tone];
  return (
    <Card id="email" title="Quotation e-mail" note="Status as the mail server reported it" icon={MessagesSquare} color={TONE.email} i={i} actions={<Button size="sm" variant="ghost" onClick={() => go("emails")}>Open the e-mail thread</Button>}>
      <div className="flex items-start gap-3 rounded-xl border p-3.5" style={{ borderColor: `color-mix(in oklab, ${color} 45%, transparent)`, background: `color-mix(in oklab, ${color} 9%, transparent)` }}><I className="mt-0.5 size-6 shrink-0" style={{ color }} aria-hidden /><div className="b3-wrap min-w-0"><b className="text-lg leading-tight">{look.label}</b><p className="text-sm muted">{look.text}</p>{m?.error && ["failed", "bounced"].includes(s) && <p className="mt-1 text-sm font-semibold text-(--bad)">{m.error}</p>}</div></div>
      {d.scheduled && <p className="b3-box text-sm"><b>Planned for</b> {when(d.scheduled.at)} · <span className="b3-wrap" data-no-translate>{d.scheduled.to.join(", ")}</span></p>}
      {d.lastSent && <p className="b3-box text-sm"><span>An earlier quotation e-mail did go out:</span> {when(d.lastSent.sentAt)}, <span className="b3-wrap" data-no-translate>{d.lastSent.to.join(", ")}</span></p>}
      {m && <Mail m={m} />}
      <Facts><Fact l="Client replies" none="None recorded">{d.replies > 0 && d.replies}</Fact><Fact l="Last communication" none="None recorded">{d.last && <>{when(d.last.at)} <span className="font-normal muted">{d.last.what === "sent" ? "sent" : "client reply"}</span></>}</Fact><Fact l="E-mails sent">{d.sent}</Fact><Fact l="Failed or returned">{d.failed}</Fact></Facts>
      {d.lastReply && <Long l="Last client reply" text={d.lastReply.text} />}
      {d.recent.length > 1 && <div><h3 className="mb-2 text-sm font-bold">Latest e-mails</h3><ul className="divide-y rounded-xl border">{d.recent.map((x) => { const st = MAIL_STATE[mailState(x)]; return <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm"><span className="b3-wrap min-w-32 flex-1"><b className="block" data-no-translate>{x.subject}</b><span className="text-xs muted" data-no-translate>{x.sender ?? x.fromName ?? ""} · {x.to.join(", ")}</span></span><span className="text-end"><Badge tone={st.tone}>{st.label}</Badge><span className="mt-0.5 block text-xs muted">{when(x.sentAt ?? x.createdAt)}</span></span></li>; })}</ul></div>}
    </Card>
  );
}
const Mail = ({ m }: { m: MailRow }) => <Facts col={170}>
  <Fact l="Subject" own wide>{m.subject}</Fact><Fact l="Sent" none="Not sent">{when(m.sentAt)}</Fact><Fact l="Sent by" own none={m.automatic ? "Automatic" : undefined}>{m.sender}</Fact><Fact l="Sender account" own>{m.from}</Fact><Fact l="To" own>{list(m.to)}</Fact><Fact l="CC" own none="None">{list(m.cc)}</Fact><Fact l="BCC" none="None">{m.bcc.length ? <span data-no-translate>{m.bcc.join(", ")}</span> : m.hiddenCopies > 0 && <>{m.hiddenCopies} <span>hidden copies</span></>}</Fact><Fact l="Template" own none="None">{m.template}</Fact><Fact l="Attachments" none="None">{m.attachments > 0 && m.attachments}</Fact><Fact l="Delivery" none={m.bouncedAt ? undefined : "Not confirmed by the provider"}>{m.bouncedAt ? <span className="text-(--bad)"><span>Returned</span> {when(m.bouncedAt)}</span> : when(m.deliveredAt)}</Fact>
</Facts>;

export function Time({ o, i, go }: { o: Bid360; i: number; go: (tab: string) => void }) {
  const t = o.tat, cal = o.head.calendar;
  return (
    <Card id="tat" title="Turnaround time" note={t.clock?.basis === "working" ? "Counts working hours only" : undefined} icon={AlarmClock} color={TONE.tat} i={i} actions={t.clock && o.head.rfqId && <Button size="sm" variant="ghost" onClick={() => go("details")}>Change or extend</Button>}>
      {t.clock ? <Clocked clock={t.clock} cal={cal} manual={!!t.clock.manual} /> : <Unclocked at={t.expectedAt} done={o.head.decided || !!t.submittedAt} />}
      <Facts col={138}>
        <Fact l="Received">{when(t.receivedAt)}</Fact><Fact l="Assigned" none="Not Assigned">{when(t.assignedAt)}</Fact><Fact l="Internal review deadline" none="Not set">{when(t.reviewDeadline)}</Fact><Fact l="Preparation deadline" none="Not set">{when(t.prepareDeadline)}</Fact><Fact l="TAT deadline" none="Not set">{when(t.tatDeadline)}</Fact>{t.originalDeadline && t.originalDeadline !== t.tatDeadline && <Fact l="First deadline">{when(t.originalDeadline)}</Fact>}<Fact l="Expected submission" none="Not set">{when(t.expectedAt)}</Fact><Fact l="Actual submission" none="Pending">{when(t.submittedAt)}</Fact>
        {t.clock?.rule && <Fact l="Rule" own>{t.clock.rule}</Fact>}
      </Facts>
      {t.delay && <div className="b3-box text-sm"><div className="text-xs font-semibold muted">Reason for delay</div><p className="b3-wrap" data-no-translate>{t.delay.reason ?? "—"}</p><p className="text-xs muted"><span data-no-translate>{t.delay.by}</span> {when(t.delay.at)}</p></div>}
    </Card>
  );
}
function Clocked({ clock, cal, manual }: { clock: NonNullable<Bid360["tat"]["clock"]>; cal: Bid360["head"]["calendar"]; manual: boolean }) {
  const c = useLight(clock, cal), color = PAGE_LIGHT[c.light]; const over = c.running ? c.remainingMinutes < 0 : c.state === "missed"; const late = c.running ? -c.remainingMinutes : clock.endedAt ? (+new Date(clock.endedAt) - +new Date(clock.deadline)) / 60_000 : 0;
  return <div className="flex flex-wrap items-center gap-x-5 gap-y-4"><Ring percent={c.running && c.remainingMinutes < 0 ? 100 : c.percent} color={color}><div><c.Icon className="mx-auto size-5" style={{ color }} aria-hidden /><b className="text-xl tabular-nums">{c.percent}%</b><div className="text-[0.7rem] muted">used</div></div></Ring>
    <div className="min-w-44 flex-1 space-y-2" role="timer" aria-label={`${c.word}: ${c.text}`}><div className="flex flex-wrap gap-2"><span className="rounded-full px-2.5 py-0.5 text-xs font-bold text-white" style={{ background: `color-mix(in oklab, ${color} 78%, #0f172a)` }}>{c.word}</span>{manual && <Badge>Own TAT</Badge>}</div>{c.running && <div className="text-xl"><Digits minutes={c.remainingMinutes} color={color} /></div>}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-sm"><Fact l="Target">{span(c.totalMinutes)}</Fact><Fact l="Used">{span(c.elapsedMinutes)}</Fact><Fact l={over ? "Delay" : "Remaining"} none="None">{over ? span(late) : c.running ? span(c.remainingMinutes) : null}</Fact></dl></div></div>;
}
function Unclocked({ at, done }: { at: string | null; done: boolean }) {
  const left = useLeft(at); const light = done || left === null ? "off" : left < 0 ? "bad" : left < 1440 ? "warn" : "ok";
  return <div className="b3-box"><p className="text-sm muted">No turnaround time is set for this bid.</p>{left !== null && !done && <div className="mt-2 text-xl"><Digits minutes={left} color={PAGE_LIGHT[light]} /><p className="mt-1 text-xs font-semibold" style={{ color: PAGE_LIGHT[light] }}>{left < 0 ? "Past the submission deadline" : "To the submission deadline"}</p></div>}</div>;
}

const ROLE: Record<string, [string, string]> = { OWNER: ["Bid Executive", "Prepares the quotation"], COLLABORATOR: ["Collaborator", "Works on the bid"], BACKUP: ["Backup", "Takes over when needed"], VIEWER: ["Viewer", "Reads the bid"] };
export function Team({ d, i, go, assign, children }: P<"team"> & { assign?: () => void; children?: ReactNode }) {
  const others = d.members.filter((m) => m.role !== "OWNER"), lead = d.members.find((m) => m.role === "OWNER");
  return (
    <Card id="team" title="Team and points of contact" icon={UsersRound} color={TONE.team} i={i} actions={<>{assign && <Button size="sm" variant="soft" onClick={assign}>{d.executive ? "Reassign" : "Assign"}</Button>}<Button size="sm" variant="ghost" onClick={() => go("team")}>Manage team</Button></>}>
      <div className="grid gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,225px),1fr))]">
        {(d.managers.length ? d.managers : [null]).map((m, n) => <div key={m?.id ?? n} className="b3-box"><Person p={m} label="Bid Manager" size={44} /></div>)}
        <div className="b3-box"><Person p={d.executive} label="Bid Executive" size={44} extra={lead && <div className="mt-1 text-xs muted"><span>Assigned</span> {when(lead.assignedAt)}{!lead.opened && <span className="ms-1 font-semibold text-(--warn)">Not opened yet</span>}</div>} /></div>
        <div className="b3-box"><Person p={d.sales} label="Sales POC" size={44} /></div>
        {others.map((m) => <div key={m.assignment} className="b3-box"><Person p={m} label={ROLE[m.role]?.[0] ?? m.role} size={44} extra={<><div className="text-xs muted">{ROLE[m.role]?.[1]}</div><div className="mt-1 text-xs muted"><span>Assigned</span> {when(m.assignedAt)}</div></>} /></div>)}
      </div>
      <div className="grid gap-4 border-t pt-4 [grid-template-columns:repeat(auto-fit,minmax(min(100%,190px),1fr))]"><Person p={d.createdBy} label="Created by" size={32} /><Person p={d.receivedBy} label="Registered by" size={32} /><Person p={d.assignedBy} label="Assigned by" size={32} /><Person p={d.updatedBy} label="Last updated by" size={32} extra={d.updatedBy && <div className="text-xs muted">{when(d.updatedBy.at)}</div>} /></div>
      {children}
    </Card>
  );
}

const DUE: Record<string, [string, "ok" | "bad" | "info" | "neutral"]> = { COMPLETED: ["Completed", "ok"], OVERDUE: ["Overdue", "bad"], PENDING: ["Planned", "info"], RESCHEDULED: ["Moved", "info"], IN_PROGRESS: ["In progress", "info"], PAUSED: ["Paused", "neutral"], CANCELLED: ["Cancelled", "neutral"], SKIPPED: ["Skipped", "neutral"] };
export function FollowUps({ d, i, go, actions }: P<"followups"> & { actions?: ReactNode }) {
  const one = (l: string, f: Follow | null, none: string) => <div className="b3-box"><div className="text-xs muted">{l}</div>{f ? <><div className="text-sm font-bold">{when(l === "Next follow-up" ? f.dueAt : f.doneAt ?? f.dueAt)}</div><p className="b3-wrap text-sm" data-no-translate>{f.action}</p><p className="text-xs muted"><span data-no-translate>{f.assignee ?? ""}</span></p></> : <div className="text-sm"><Missing text={none} /></div>}</div>;
  return (
    <Card id="followups" title="Follow-ups" icon={PhoneCall} color={TONE.followups} i={i} actions={<Button size="sm" variant="ghost" onClick={() => go("followups")}>Manage</Button>}>
      <div className="grid grid-cols-3 gap-2 text-center">{([["Completed", d.done, ""], ["Pending", d.open, ""], ["Overdue", d.overdue, d.overdue ? "text-(--bad)" : ""]] as const).map(([l, n, c]) => <div key={l} className="b3-box"><div className={cx("text-2xl font-extrabold tabular-nums", c)}>{n}</div><div className="text-xs muted">{l}</div></div>)}</div>
      <div className="grid gap-2 [grid-template-columns:repeat(auto-fit,minmax(min(100%,170px),1fr))]">{one("Last follow-up", d.last, "None yet")}{one("Next follow-up", d.next, "None planned")}</div>
      {d.plan && <p className="text-sm"><b>Automatic plan</b>: <span data-no-translate>{d.plan.sent} / {d.plan.max}</span>{d.plan.nextAt && <> · <span>next</span> {when(d.plan.nextAt)}</>}</p>}
      <Long l="Client response" text={d.response?.text} />
      {d.list.length > 0 && <ul className="divide-y rounded-xl border">{d.list.slice(0, 5).map((f) => { const [l, t] = DUE[f.status] ?? [f.status, "neutral"]; return <li key={f.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-sm"><span className="b3-wrap min-w-32 flex-1"><b className="block" data-no-translate>{f.action}</b><span className="text-xs muted"><span>{f.type}</span>{f.method && <> · <span>{f.method}</span></>}{f.outcome && <> · <span data-no-translate>{f.outcome}</span></>}</span></span><span className="text-end"><Badge tone={t}>{l}</Badge><span className="mt-0.5 block text-xs muted">{when(f.doneAt ?? f.dueAt)}</span></span></li>; })}</ul>}
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </Card>
  );
}

const END = { won: ["var(--ok)", Trophy], closed: ["var(--bad)", Target], hold: ["var(--warn)", CalendarClock], pending: ["var(--accent)", Target] } as const;
export function Outcome({ d, i }: Omit<P<"outcome">, "go">) {
  const [color, I] = END[d.kind]; const m = (v: string | null) => cash({ value: v, currency: d.currency });
  return (
    <Card id="outcome" title="Outcome" icon={Trophy} color={TONE.outcome} i={i}>
      <div className="flex items-center gap-3 rounded-xl p-3.5" style={{ background: `color-mix(in oklab, ${color} 12%, transparent)` }}><I className="size-7 shrink-0" style={{ color }} aria-hidden /><div className="min-w-0"><div className="text-xs muted">{d.running ? "Still open" : "Final result"}</div><b className="text-xl leading-tight">{d.label}</b></div></div>
      <Facts>
        {!d.hidden && <><Fact l="Final quoted value" none="Not priced yet">{m(d.quoted)}</Fact><Fact l="Negotiated value" none="None recorded">{m(d.negotiated)}</Fact><Fact l="Confirmed value" none="Pending">{m(d.confirmed)}</Fact></>}
        <Fact l="Closed" none="Pending">{when(d.closedAt)}</Fact><Fact l={d.running ? "Time so far" : "Overall processing time"}>{span(d.minutes)}</Fact><Fact l="Conversion" none="Pending">{d.conversion}</Fact>{d.project && <Fact l="Project status">{d.project}</Fact>}{d.awarded !== null && <Fact l="Awarded scopes"><span className="tabular-nums">{d.awarded} / {d.scopes}</span></Fact>}
        <Fact l="Reason" own none={d.running ? "Pending" : undefined}>{[d.reason, ...d.more].filter(Boolean).join(", ")}</Fact><Fact l="Competitor" own>{d.competitor}</Fact><Fact l="Recorded by" own>{d.by}</Fact>
      </Facts>
      <Long l="Client feedback" text={d.feedback} /><Long l="Internal analysis" text={d.analysis} />
    </Card>
  );
}
