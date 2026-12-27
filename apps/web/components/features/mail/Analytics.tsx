"use client";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Activity, AlertTriangle, CheckCircle2, Clock, Info, MailCheck, MailOpen, MailX, Send, ServerCog, Undo2 } from "lucide-react";
import { Badge, Input, Select, Skeleton } from "@/components/ui";
import { AreaTrend, Donut, HBars } from "@/components/charts";
import { useApi } from "@/lib/hooks";
import { timeAgo, numLocale } from "@/lib/format";
import { ConnectionStatus, KIND_LABEL, SCOPE_LABEL, Stat } from "./common";

type Bucket = { key: string; label: string; total: number; accepted?: number; failed?: number; bounced?: number; delivered?: number };
interface Resp {
  totals: { total: number; accepted: number; delivered: number; bounced: number; failed: number; pending: number; opened: number; cancelled: number };
  rates: { acceptance: number | null; delivery: number | null; bounce: number | null; open: number | null };
  evidence: boolean;
  daily: { day: string; accepted: number; failed: number; bounced: number; delivered: number }[];
  byWorkspace: Bucket[]; byUser: Bucket[]; byProvider: Bucket[]; bySender: Bucket[]; byKind: Bucket[];
  health: { id: string; name: string; scope: string; provider: string; status: string; active: boolean; isDefault: boolean; lastTestedAt: string | null; lastError: string | null; owner: string | null; events: boolean; sent7: number; failed7: number }[];
  filters: { workspaces: { id: string; name: string }[]; users: { id: string; name: string }[]; providers: string[]; senders: string[] };
}
const pct = (v: number | null) => (v === null ? "—" : `${(v * 100).toFixed(v >= 0.995 || v === 0 ? 0 : 1)}%`);

/**
 * Email analytics. "Accepted" is what the SMTP server took. Delivered, bounced and opened come only from
 * provider events or bounce messages SampBidX actually received, so they stay empty without that evidence.
 */
export function AnalyticsPanel() {
  const [range, setRange] = useState("30");
  const [f, setF] = useState({ workspaceId: "", userId: "", provider: "", status: "", sender: "", kind: "", from: "", to: "" });
  // Start of the first day of the period, so the request key stays the same between renders.
  const from = useMemo(() => { if (f.from) return new Date(f.from).toISOString(); const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - (Number(range) - 1)); return d.toISOString(); }, [f.from, range]);
  const to = f.to ? new Date(`${f.to}T23:59:59`).toISOString() : "";
  const qs = new URLSearchParams(Object.entries({ ...f, from, to }).filter(([, v]) => v));
  const { data } = useApi<Resp>(`/mail/analytics?${qs}`, { refreshInterval: 60_000 });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  if (!data) return <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">{[0, 1, 2, 3, 4, 5, 6, 7].map((i) => <Skeleton key={i} className="h-28" />)}</div>;
  const t = data.totals;
  const labels = data.daily.map((d) => new Date(d.day).toLocaleDateString(undefined, { day: "numeric", month: "short" }));
  return (
    <div className="space-y-6">
      <div className="card flex flex-wrap items-center gap-2 p-3">
        <Select className="w-auto!" value={range} onChange={(e) => { setRange(e.target.value); setF({ ...f, from: "", to: "" }); }} aria-label="Period"><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option></Select>
        <Input type="date" className="w-auto!" value={f.from} onChange={set("from")} aria-label="From" />
        <Input type="date" className="w-auto!" value={f.to} onChange={set("to")} aria-label="To" />
        <Select className="w-auto!" value={f.workspaceId} onChange={set("workspaceId")} aria-label="Team"><option value="">All teams</option>{data.filters.workspaces.map((w) => <option key={w.id} value={w.id}>{w.name}</option>)}</Select>
        <Select className="w-auto!" value={f.userId} onChange={set("userId")} aria-label="Person"><option value="">Everyone</option>{data.filters.users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}</Select>
        <Select className="w-auto!" value={f.provider} onChange={set("provider")} aria-label="Provider"><option value="">All providers</option>{data.filters.providers.map((p) => <option key={p} value={p}>{p}</option>)}</Select>
        <Select className="w-auto!" value={f.sender} onChange={set("sender")} aria-label="Sender"><option value="">All senders</option>{data.filters.senders.map((p) => <option key={p} value={p}>{p}</option>)}</Select>
        <Select className="w-auto!" value={f.status} onChange={set("status")} aria-label="Status"><option value="">All statuses</option>{["SENT", "DELIVERED", "BOUNCED", "FAILED", "RETRYING", "QUEUED", "SCHEDULED", "CANCELLED"].map((s) => <option key={s} value={s}>{s === "SENT" ? "Accepted" : s[0] + s.slice(1).toLowerCase()}</option>)}</Select>
        <Select className="w-auto!" value={f.kind} onChange={set("kind")} aria-label="Type"><option value="">All types</option>{Object.entries(KIND_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Total emails" value={t.total.toLocaleString(numLocale())} sub="Excluding drafts" icon={<Send className="size-3.5" />} />
        <Stat label="Accepted by SMTP" value={t.accepted.toLocaleString(numLocale())} sub={`Acceptance ${pct(data.rates.acceptance)}`} tone="#6366f1" icon={<MailCheck className="size-3.5" />} />
        <Stat label="Failed" value={t.failed.toLocaleString(numLocale())} sub="Not accepted after all retries" tone="var(--bad)" icon={<MailX className="size-3.5" />} />
        <Stat label="Pending" value={t.pending.toLocaleString(numLocale())} sub="Queued, retrying or scheduled" tone="var(--warn)" icon={<Clock className="size-3.5" />} />
        <Stat label="Delivered" value={data.evidence ? t.delivered.toLocaleString(numLocale()) : "—"} sub={data.evidence ? `Delivery rate ${pct(data.rates.delivery)}` : "Needs provider delivery events"} tone="var(--ok)" icon={<CheckCircle2 className="size-3.5" />} />
        <Stat label="Bounced" value={data.evidence ? t.bounced.toLocaleString(numLocale()) : t.bounced ? t.bounced.toLocaleString(numLocale()) : "—"} sub={data.evidence ? `Bounce rate ${pct(data.rates.bounce)}` : "From bounce messages received"} tone="#e11d48" icon={<Undo2 className="size-3.5" />} />
        <Stat label="Opened" value={t.opened ? t.opened.toLocaleString(numLocale()) : "—"} sub={t.opened ? `Open rate ${pct(data.rates.open)}` : "Only from provider open events"} tone="#0ea5e9" icon={<MailOpen className="size-3.5" />} />
        <Stat label="Cancelled" value={t.cancelled.toLocaleString(numLocale())} sub="Stopped before sending" icon={<Activity className="size-3.5" />} />
      </div>

      <div className="flex gap-3 rounded-(--radius) border border-dashed p-4 text-sm">
        <Info className="mt-0.5 size-5 shrink-0 text-(--accent)" />
        <p><b>How to read these numbers.</b> Accepted means your mail server took the email; it does not prove it reached the inbox. Delivered, bounced and opened are counted only when the provider reports them (connect delivery events on a connection) or a bounce message arrives in the connected inbox. {data.evidence ? "" : "No delivery events have been received yet, so delivery and bounce rates are not shown."}</p>
      </div>

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <section className="card p-5">
          <h3 className="mb-4 font-bold">Volume per day</h3>
          {t.total ? <AreaTrend series={[data.daily.map((d) => d.accepted), data.daily.map((d) => d.failed), ...(data.evidence ? [data.daily.map((d) => d.delivered)] : [])]} names={["Accepted", "Failed", ...(data.evidence ? ["Delivered"] : [])]} labels={labels} colors={["#6366f1", "#e11d48", "#10b981"]} height={240} />
            : <p className="py-16 text-center text-sm muted">No emails in this period</p>}
        </section>
        <section className="card flex flex-col items-center p-5">
          <h3 className="mb-4 self-start font-bold">Outcome</h3>
          <Donut size={190} data={[
            { label: "Accepted", value: Math.max(0, t.accepted - (data.evidence ? t.delivered + t.bounced : 0)), color: "#6366f1" },
            ...(data.evidence ? [{ label: "Delivered", value: t.delivered, color: "#10b981" }] : []),
            { label: "Bounced", value: t.bounced, color: "#e11d48" }, { label: "Failed", value: t.failed, color: "#f97316" }, { label: "Pending", value: t.pending, color: "#f59e0b" },
          ]} center={<div className="text-center"><div className="text-2xl font-extrabold">{t.total}</div><div className="text-xs muted">emails</div></div>} />
          <div className="mt-4 grid w-full grid-cols-2 gap-2 text-xs">
            {[["Accepted", "#6366f1"], ...(data.evidence ? [["Delivered", "#10b981"]] : []), ["Bounced", "#e11d48"], ["Failed", "#f97316"], ["Pending", "#f59e0b"]].map(([l, c]) => <span key={l} className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: c }} />{l}</span>)}
          </div>
        </section>
      </div>

      <div className="grid gap-6 lg:grid-cols-2 xl:grid-cols-3">
        <Breakdown title="By team" rows={data.byWorkspace} color="#6366f1" />
        <Breakdown title="By person" rows={data.byUser} color="#0ea5e9" />
        <Breakdown title="By provider" rows={data.byProvider} color="#f59e0b" />
        <Breakdown title="By sender address" rows={data.bySender} color="#10b981" />
        <Breakdown title="By type" rows={data.byKind.map((k) => ({ ...k, label: KIND_LABEL[k.key] ?? k.label }))} color="#a855f7" />
      </div>

      <section className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b p-5"><ServerCog className="size-5 text-(--accent)" /><h3 className="font-bold">SMTP health</h3></div>
        <div className="overflow-x-auto">
          <table className="tbl text-sm">
            <thead><tr><th>Connection</th><th>Used by</th><th>Status</th><th>Accepted (7 days)</th><th>Failed (7 days)</th><th>Delivery events</th><th>Last tested</th></tr></thead>
            <tbody>
              {data.health.map((h) => (
                <tr key={h.id}>
                  <td><div className="font-semibold" data-no-translate>{h.name}{h.isDefault && <Badge tone="accent" className="ms-2">Default</Badge>}</div><div className="text-xs muted">{h.provider}</div>{h.lastError && <div className="max-w-72 truncate text-xs text-(--bad)" title={h.lastError} data-no-translate><AlertTriangle className="me-1 inline size-3" />{h.lastError}</div>}</td>
                  <td className="text-xs" data-no-translate>{SCOPE_LABEL[h.scope]}{h.owner ? ` · ${h.owner}` : ""}</td>
                  <td><ConnectionStatus c={h} /></td>
                  <td>{h.sent7}</td>
                  <td className={h.failed7 ? "text-(--bad)" : ""}>{h.failed7}</td>
                  <td>{h.events ? <Badge tone="ok">Connected</Badge> : <span className="text-xs muted">Not set up</span>}</td>
                  <td className="text-xs muted">{h.lastTestedAt ? timeAgo(h.lastTestedAt) : "Never"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!data.health.length && <p className="p-8 text-center text-sm muted">No SMTP connections yet</p>}
        </div>
      </section>
    </div>
  );
}

function Breakdown({ title, rows, color }: { title: string; rows: Bucket[]; color: string }) {
  return (
    <motion.section initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} className="card p-5">
      <h3 className="mb-4 font-bold">{title}</h3>
      {rows.length ? <HBars data={rows.slice(0, 8).map((r) => ({ label: r.label, value: r.total, sub: `${r.accepted ?? 0} accepted${r.failed ? ` · ${r.failed} failed` : ""}` }))} color={color} /> : <p className="text-sm muted">No data</p>}
    </motion.section>
  );
}
