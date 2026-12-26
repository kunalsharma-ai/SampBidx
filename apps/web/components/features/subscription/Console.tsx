"use client";
import { createPortal } from "react-dom";
import "./subscription.css";
import { useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { CalendarClock, CalendarPlus, Check, Hourglass, LockKeyhole, MessageSquareText, RefreshCw, SlidersHorizontal, Unlock } from "lucide-react";
import { SUBSCRIPTION_MOMENTS, subscriptionRules, subscriptionText, subscriptionView, type SubscriptionMoment, type SubscriptionOverrides, type SubscriptionRules, type SubscriptionWording } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, StatusBadge, Tabs, Textarea, Toggle, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtDay, fmtDateTime, timeAgo } from "@/lib/format";
import { CountdownRing, toneFor } from "./Gate";

type Phase = "NONE" | "ACTIVE" | "EXPIRING" | "GRACE" | "LOCKED";
interface Row {
  id: string; name: string; status: string; plan: { name: string; billingCycle: string } | null; phase: Phase; endsAt: string | null; locksAt: string | null; daysLeft: number | null; graceDaysLeft: number;
  lockMode: "READ_ONLY" | "FULL"; nextEnd: string | null; overrides: SubscriptionOverrides; renewalTicket: string | null; quotationTicket: string | null; lastNotice: { stage: string; at: string; detail: { emails?: number; mailServer?: boolean } } | null;
}
interface Data { serverNow: string; rules: SubscriptionRules; items: Row[] }
type Act = "trial" | "extend" | "renew" | "unlock" | "lock" | "message" | "rules";

const DAY = 86400_000;
const PATH = "/console/subscriptions";
const CLOSED = ["SUSPENDED", "INACTIVE", "ARCHIVED"];
const useSubscriptions = () => useApi<Data>(PATH, { refreshInterval: 60_000 });
const needsAttention = (r: Row) => !CLOSED.includes(r.status) && (r.phase === "EXPIRING" || r.phase === "GRACE" || r.phase === "LOCKED");

const PHASE: Record<Phase, { label: string; tone: "ok" | "warn" | "bad" | "neutral" }> = {
  NONE: { label: "No end date", tone: "neutral" }, ACTIVE: { label: "Active", tone: "ok" }, EXPIRING: { label: "Expiring", tone: "warn" }, GRACE: { label: "Grace period", tone: "bad" }, LOCKED: { label: "Locked", tone: "bad" },
};
const NOTICE = (s: string) => (s.startsWith("REMIND_") ? `${s.slice(7)}-day reminder` : ({ EXPIRED: "Expiry notice", LOCKED: "Lock notice", RENEWED: "Welcome back" })[s] ?? s);

/** One client with its four main actions. Used on the dashboard and on the Subscription end page. */
function ClientRow({ r, serverNow, onAct, full }: { r: Row; serverNow: string; onAct: (a: Act | "done", r: Row) => void; full?: boolean }) {
  const over = r.phase === "GRACE" || r.phase === "LOCKED", closed = CLOSED.includes(r.status);
  const until = (d: string | null) => (d ? new Date(d).getTime() - new Date(serverNow).getTime() : 0);
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 px-5 py-4">
      <span className={cx("flex w-[52px] flex-none justify-center", over ? "sub-red" : toneFor(r.daysLeft ?? 99))}>
        {r.phase === "LOCKED" ? <LockKeyhole className="size-7" style={{ color: "var(--bad)" }} /> : r.phase === "NONE" ? <CalendarClock className="size-7 muted" /> : <CountdownRing size={52} msLeft={until(r.phase === "GRACE" ? r.locksAt : r.endsAt)} totalMs={r.phase === "GRACE" ? until(r.locksAt) - until(r.endsAt) : 30 * DAY} />}
      </span>
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex flex-wrap items-center gap-2"><Link href={`/console/clients/${r.id}`} className="truncate font-bold hover:underline" data-no-translate>{r.name}</Link><Badge tone={PHASE[r.phase].tone}>{PHASE[r.phase].label}</Badge>{(closed || r.status === "TRIAL") && <StatusBadge status={r.status} />}
          {r.renewalTicket && <Badge tone="accent">Renewal requested</Badge>}{r.quotationTicket && <Badge tone="info">Quotation requested</Badge>}{full && Object.keys(r.overrides).length > 0 && <Badge>Own rules</Badge>}</div>
        <div className="mt-1 text-xs muted">{r.plan?.name ?? "No plan"}{r.endsAt && <> · {over ? "ended" : "ends"} {fmtDay(r.endsAt)}</>}{r.phase === "GRACE" && <> · locks {fmtDay(r.locksAt)}</>}{r.phase === "LOCKED" && <> · {r.lockMode === "READ_ONLY" ? "read-only" : "fully locked"} since {fmtDay(r.locksAt)}</>}</div>
        {full && r.lastNotice && <div className="mt-0.5 text-xs muted">Last sent: {NOTICE(r.lastNotice.stage)}, {timeAgo(r.lastNotice.at)}{r.lastNotice.detail.mailServer === false && <span className="text-(--warn)"> · not e-mailed, no mail server is connected</span>}</div>}
      </div>
      <div className="flex flex-wrap gap-2">
        {r.status === "TRIAL" && <Button size="sm" variant="outline" icon={<Hourglass className="size-3.5" />} onClick={() => onAct("trial", r)}>Change trial</Button>}
        {r.endsAt && <Button size="sm" variant="outline" icon={<CalendarPlus className="size-3.5" />} onClick={() => onAct("extend", r)}>Extend</Button>}
        <Button size="sm" variant={over || r.renewalTicket ? "primary" : "outline"} icon={<RefreshCw className="size-3.5" />} onClick={() => onAct("renew", r)}>Renew</Button>
        <Button size="sm" variant="outline" icon={<Unlock className="size-3.5" />} disabled={!over} title={over ? undefined : "The workspaces are open"} onClick={() => onAct("unlock", r)}>Unlock</Button>
        <Button size="sm" variant="outline" icon={<MessageSquareText className="size-3.5" />} onClick={() => onAct("message", r)}>Message client</Button>
        {r.quotationTicket && <Button size="sm" variant="ghost" icon={<Check className="size-3.5" />} onClick={() => onAct("done", r)}>Quotation sent</Button>}
        {full && r.phase === "GRACE" && <Button size="sm" variant="ghost" icon={<LockKeyhole className="size-3.5" />} onClick={() => onAct("lock", r)}>Lock now</Button>}
        {full && <Button size="sm" variant="ghost" icon={<SlidersHorizontal className="size-3.5" />} onClick={() => onAct("rules", r)}>Rules</Button>}
      </div>
    </li>
  );
}

const TITLE: Record<Exclude<Act, "rules">, string> = { trial: "Change trial", extend: "Extend", renew: "Renew", unlock: "Unlock", lock: "Lock now", message: "Message client" };

function ActionModal({ act, r, onClose, onDone }: { act: Exclude<Act, "rules">; r: Row; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [days, setDays] = useState(act === "trial" ? String(Math.max(1, r.daysLeft ?? 15)) : "7");
  const [until, setUntil] = useState(r.nextEnd?.slice(0, 10) ?? "");
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState({ title: "", body: "", everyone: false });
  const [busy, setBusy] = useState(false);
  async function run() {
    setBusy(true);
    const why = reason.trim() || undefined;
    // An untouched date means "one more period of the plan", worked out on the server.
    const body = act === "message" ? msg : act === "lock" ? { reason: why } : act === "unlock" ? { days: Number(days), reason: why } : act === "extend" || act === "trial" ? { days: Number(days), seenEnd: r.endsAt, reason: why } : { until: until && until !== r.nextEnd?.slice(0, 10) ? until : undefined, seenEnd: r.endsAt, reason: why };
    try {
      const res = await post<{ endsAt?: string; locksAt?: string; emails?: number; inApp?: number; mailServer?: boolean }>(`${PATH}/${r.id}/${act}`, body);
      toast({ tone: "ok", text: act === "message" ? `Sent to ${res.inApp} ${res.inApp === 1 ? "person" : "people"}${res.mailServer ? "" : ", in the app only: no mail server is connected"}` : act === "lock" ? `${r.name} is locked` : act === "unlock" ? `${r.name} is open until ${fmtDay(res.locksAt)}` : `${r.name} is valid until ${fmtDay(res.endsAt)}` });
      onDone(); onClose();
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  }
  const info = { trial: "Sets how many days the trial still runs, counted from today. It can become longer or shorter.", extend: "Adds days to the end date, counted from today when it has passed.", renew: "Starts the next period. The workspaces open at once and everyone sees the welcome back.", unlock: "Opens the workspaces for some days. The end date stays, and they lock again by themselves.", lock: "Ends the grace period now. Nothing is deleted.", message: "Arrives as an e-mail and a notification in the app." }[act];
  return (
    <Modal open onClose={onClose} title={`${TITLE[act]}: ${r.name}`} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant={act === "lock" ? "danger" : "primary"} loading={busy} onClick={run}>{act === "message" ? "Send message" : TITLE[act]}</Button></>}>
      <div className="space-y-4">
        <p className="text-sm muted">{info}</p>
        {(act === "extend" || act === "unlock" || act === "trial") && <Field label={act === "trial" ? "Days left from today" : "Days"}><Input type="number" min={1} max={act === "extend" ? 3650 : 365} value={days} onChange={(e) => setDays(e.target.value)} /></Field>}
        {act === "renew" && <Field label="New end date" hint={r.plan ? `Suggested: one more period of the ${r.plan.name} plan.` : "This client has no plan, so choose a date."}><Input type="date" value={until} onChange={(e) => setUntil(e.target.value)} /></Field>}
        {act === "message" ? <>
          <Field label="Title"><Input value={msg.title} maxLength={140} onChange={(e) => setMsg({ ...msg, title: e.target.value })} /></Field>
          <Field label="Message"><Textarea value={msg.body} maxLength={2000} onChange={(e) => setMsg({ ...msg, body: e.target.value })} /></Field>
          <Switch label="Send to everyone" hint="Off: only the Super Admins get it." on={msg.everyone} set={(everyone) => setMsg({ ...msg, everyone })} />
        </> : <Field label="Reason (optional)" hint="Kept in the audit log."><Input value={reason} maxLength={500} onChange={(e) => setReason(e.target.value)} /></Field>}
      </div>
    </Modal>
  );
}

function Switch({ label, hint, on, set }: { label: string; hint?: string; on: boolean; set: (v: boolean) => void }) {
  return <div className="flex items-center justify-between gap-4 rounded-xl border px-4 py-3"><div><div className="text-sm font-semibold">{label}</div>{hint && <div className="text-xs muted">{hint}</div>}</div><Toggle checked={on} onChange={set} label={label} /></div>;
}

const MOMENT: Record<SubscriptionMoment, string> = { reminder: "Reminder", expired: "Expired, grace period", locked: "Locked", renewed: "Renewed" };

/** Default rules, or one client's own rules. For a client only what differs from the defaults is kept. */
function RulesForm({ base, value, onSave, client }: { base: SubscriptionRules; value: SubscriptionOverrides; onSave: (r: SubscriptionOverrides) => Promise<void>; client?: string }) {
  const start = subscriptionRules(base, value);
  const [r, setR] = useState(start);
  const [days, setDays] = useState(start.reminderDays.join(", "));
  const [grace, setGrace] = useState(String(start.graceDays));
  const [moment, setMoment] = useState<SubscriptionMoment>("reminder");
  const [busy, setBusy] = useState(false);
  const w = r.wording[moment];
  const word = (k: keyof SubscriptionWording) => (e: { target: { value: string } }) => setR({ ...r, wording: { ...r.wording, [moment]: { ...w, [k]: e.target.value } } });
  const reminderDays = [...new Set(days.split(/[\s,;]+/).filter(Boolean).map(Number))].sort((a, b) => b - a);
  const daysOk = reminderDays.every((d) => Number.isInteger(d) && d >= 1 && d <= 365);
  const graceDays = grace.trim() === "" ? NaN : Number(grace);
  const graceOk = Number.isInteger(graceDays) && graceDays >= 0 && graceDays <= 365;
  const now = new Date(), end = new Date(now.getTime() + (moment === "reminder" ? 7 : moment === "renewed" ? 365 : moment === "expired" ? -1 : -30) * DAY);
  const view = subscriptionView({ endsAt: end, now, rules: { reminderDays: [7], graceDays: graceOk ? graceDays : 7 } });
  const preview = (a: "super" | "member") => subscriptionText(w, a, { company: client ?? "Northwind Research", plan: "Growth", view });
  async function save(reset = false) {
    setBusy(true);
    const next: SubscriptionRules = { ...r, reminderDays, graceDays };
    let out: SubscriptionOverrides = next;
    if (client) {
      const wording = Object.fromEntries(SUBSCRIPTION_MOMENTS.map((m) => [m, Object.fromEntries(Object.entries(next.wording[m]).filter(([k, v]) => v.trim() && v !== base.wording[m][k as keyof SubscriptionWording]))]).filter(([, v]) => Object.keys(v as object).length));
      out = { ...Object.fromEntries((Object.keys(next) as (keyof SubscriptionRules)[]).filter((k) => k !== "wording" && JSON.stringify(next[k]) !== JSON.stringify(base[k])).map((k) => [k, next[k]])), ...(Object.keys(wording).length ? { wording } : {}) };
    }
    await onSave(reset ? {} : out);
    setBusy(false);
  }
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Reminder days before the end date" hint="Separate with commas. Empty: no reminders." error={daysOk ? undefined : "Use whole numbers from 1 to 365"}><Input value={days} invalid={!daysOk} onChange={(e) => setDays(e.target.value)} /></Field>
        <Field label="Grace days after the end date" hint="0 locks on the end date." error={graceOk ? undefined : "Use a whole number from 0 to 365"}><Input type="number" min={0} max={365} value={grace} invalid={!graceOk} onChange={(e) => setGrace(e.target.value)} /></Field>
        <Field label="When the grace period is over"><Select value={r.lockMode} onChange={(e) => setR({ ...r, lockMode: e.target.value as SubscriptionRules["lockMode"] })}><option value="FULL">Fully locked: only account, renewal and support</option><option value="READ_ONLY">Read-only: people can look, not change</option></Select></Field>
        <Field label="Support chat address in SampConnect" hint="Used only for clients without SampConnect. Everyone else gets the chat with the SampBidx team by itself."><Input type="url" placeholder="https://" value={r.supportChatUrl} onChange={(e) => setR({ ...r, supportChatUrl: e.target.value })} /></Field>
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <Switch label="Send e-mails" on={r.email} set={(email) => setR({ ...r, email })} />
        <Switch label="Send in-app notifications" on={r.inApp} set={(inApp) => setR({ ...r, inApp })} />
        <Switch label="E-mail reminders to everyone" hint="Off: reminders go to Super Admins. From expiry on, everyone is e-mailed." on={r.emailTeamReminders} set={(emailTeamReminders) => setR({ ...r, emailTeamReminders })} />
      </div>
      <div>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><h3 className="font-bold">Message wording</h3><Tabs<SubscriptionMoment> value={moment} onChange={setMoment} tabs={SUBSCRIPTION_MOMENTS.map((m) => ({ key: m, label: MOMENT[m] }))} /></div>
        <div className="grid gap-5 lg:grid-cols-2">
          <div className="space-y-4">
            <Field label="Title"><Input value={w.title} maxLength={120} onChange={word("title")} /></Field>
            <Field label="Text for the Super Admin"><Textarea className="min-h-20" value={w.superText} maxLength={500} onChange={word("superText")} /></Field>
            <Field label="Text for Admins and Members"><Textarea className="min-h-20" value={w.teamText} maxLength={500} onChange={word("teamText")} /></Field>
            <p className="text-xs muted">You can use <code>{"{company} {plan} {days} {end_date} {lock_date}"}</code></p>
          </div>
          <div className="space-y-3" data-no-translate>
            {(["super", "member"] as const).map((a) => <div key={a} className={cx("sub-banner p-4", moment === "reminder" ? "sub-amber" : moment === "renewed" ? "sub-calm" : "sub-red")}><div className="text-[0.68rem] font-bold uppercase tracking-wider muted">{a === "super" ? "Super Admin sees" : "Admins and Members see"}</div><div className="mt-1 font-extrabold">{preview(a).title}</div><p className="mt-0.5 text-sm muted">{preview(a).body}</p></div>)}
          </div>
        </div>
      </div>
      <div className="flex flex-wrap gap-3"><Button loading={busy} disabled={!daysOk || !graceOk} onClick={() => save()}>{client ? "Save client rules" : "Save default rules"}</Button>{client && Object.keys(value).length > 0 && <Button variant="ghost" disabled={busy} onClick={() => save(true)}>Use the defaults</Button>}</div>
    </div>
  );
}

function useActs(data: Data | undefined, reload: () => void) {
  const toast = useToast();
  const [open, setOpen] = useState<{ act: Act; r: Row } | null>(null);
  const close = () => setOpen(null);
  const modal = !open || !data ? null : open.act === "rules" ? (
    <Modal open wide onClose={close} title={`Rules for ${open.r.name}`}>
      <RulesForm base={data.rules} value={open.r.overrides} client={open.r.name} onSave={async (v) => { try { await put(`${PATH}/${open.r.id}/rules`, v); toast({ tone: "ok", text: "Client rules saved" }); reload(); close(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }} />
    </Modal>
  ) : <ActionModal key={`${open.act}${open.r.id}`} act={open.act} r={open.r} onClose={close} onDone={reload} />;
  const done = async (id: string) => { try { await post(`${PATH}/requests/${id}/done`); toast({ tone: "ok", text: "Request closed" }); reload(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return { modal, onAct: (act: Act | "done", r: Row) => (act === "done" ? void done(r.quotationTicket as string) : setOpen({ act, r })) };
}

/** Console dashboard: clients that end soon, are in their grace period, or are locked. */
export function ExpiringSoon({ className }: { className?: string }) {
  const { data, mutate } = useSubscriptions();
  const { modal, onAct } = useActs(data, () => void mutate());
  const rows = data?.items.filter(needsAttention) ?? [];
  return (
    <section className={cx("card overflow-hidden", className)}>
      <div className="flex items-center justify-between gap-3 border-b px-5 py-4"><h2 className="flex items-center gap-2 font-bold"><CalendarClock className="size-4 text-(--accent-3)" />Expiring soon</h2><Link href={PATH} className="text-xs text-(--accent-3) hover:underline">All clients and rules</Link></div>
      {!data ? <div className="p-5"><Skeleton className="h-24" /></div> : rows.length ? <ul className="divide-y">{rows.slice(0, 6).map((r) => <ClientRow key={r.id} r={r} serverNow={data.serverNow} onAct={onAct} />)}</ul> : <p className="px-5 py-6 text-sm muted">No subscription ends soon.</p>}
      {rows.length > 6 && <Link href={PATH} className="block border-t px-5 py-3 text-center text-sm font-semibold hover:bg-white/5">Show all {rows.length}</Link>}
      {/* A blurred card would hold the window inside itself, so it opens on the page */}
      {modal && createPortal(modal, document.querySelector(".ws") ?? document.body)}
    </section>
  );
}

type LogRow = { id: string; action: string; by: string | null; client: string | null; details: Record<string, unknown>; at: string };
function ActivityLog() {
  const { data } = useApi<LogRow[]>(`${PATH}/log`);
  if (!data) return <Skeleton className="h-60" />;
  const detail = (d: Record<string, unknown>) => [d.stage && NOTICE(String(d.stage).split("@")[0]), d.days && `${d.days} days`, d.title, d.emails !== undefined && `${d.emails} ${d.emails === 1 ? "e-mail" : "e-mails"}`, d.inApp !== undefined && `${d.inApp} in the app`, d.reason].filter(Boolean).join(" · ");
  return (
    <div className="card overflow-x-auto">
      <table className="tbl text-sm"><thead><tr><th>When</th><th>What</th><th>Client</th><th>By</th><th>Details</th></tr></thead>
        <tbody>{data.map((l) => <tr key={l.id}><td className="whitespace-nowrap text-xs">{fmtDateTime(l.at)}</td><td><Badge tone={l.by ? "accent" : "neutral"}>{l.action.replace("platform.subscription_", "").replace(/_/g, " ")}</Badge></td><td data-no-translate>{l.client ?? "All clients"}</td><td className="text-xs">{l.by ?? "Automatic"}</td><td className="text-xs muted">{detail(l.details)}</td></tr>)}</tbody>
      </table>
      {!data.length && <Empty icon={<CalendarClock className="size-6" />} title="Nothing yet" text="Reminders, locks, renewals and changes by hand are listed here." />}
    </div>
  );
}

export function SubscriptionsPage() {
  const { data, mutate } = useSubscriptions();
  const toast = useToast();
  const start = useSearchParams().get("tab");
  const [tab, setTab] = useState<"clients" | "rules" | "log">(start === "rules" || start === "log" ? start : "clients");
  const { modal, onAct } = useActs(data, () => void mutate());
  return (
    <div>
      <PageHeader title="Subscription end" subtitle="Reminders, grace period, lock and reopening run by themselves. Step in here when you want to." />
      <div className="mb-5"><Tabs value={tab} onChange={setTab} tabs={[{ key: "clients", label: "Clients" }, { key: "rules", label: "Default rules" }, { key: "log", label: "Audit log" }]} /></div>
      {!data ? <Skeleton className="h-80" /> : tab === "clients" ? (
        <section className="card overflow-hidden">{data.items.length ? <ul className="divide-y">{data.items.map((r) => <ClientRow key={r.id} r={r} serverNow={data.serverNow} onAct={onAct} full />)}</ul> : <Empty icon={<CalendarClock className="size-6" />} title="No clients yet" />}</section>
      ) : tab === "rules" ? (
        <section className="card p-6"><RulesForm base={data.rules} value={{}} onSave={async (v) => { try { await put(`${PATH}/rules`, v); toast({ tone: "ok", text: "Default rules saved" }); void mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } }} /></section>
      ) : <ActivityLog />}
      {modal}
    </div>
  );
}
