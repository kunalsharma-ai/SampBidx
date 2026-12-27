"use client";
import { CheckCheck, Clock, FileEdit, Inbox, MailWarning, MessageSquareReply, Send, type LucideIcon, BellRing, Briefcase, AlarmClock } from "lucide-react";
import { AnimatedNumber, Empty, Skeleton } from "@/components/ui";
import { Who } from "@/components/ui/Avatar";
import { useApi, useMe } from "@/lib/hooks";
import { useQuery } from "../ops/bits";
import { Chip, Failed } from "../ops/Work";
import { addDays } from "./shared";

type Keys = "sent" | "bid" | "followUp" | "delivered" | "bounced" | "failed" | "responses" | "scheduled" | "waiting" | "drafts" | "pending" | "overdue" | "completed";
type Resp = { timezone: string; totals: Record<Keys, number>; rows: ({ id: string; name: string; team: string | null } & Record<Keys, number>)[] };
const TILES: [Keys, string, LucideIcon, string, string?][] = [
  ["sent", "Emails sent", Send, "#1d4ed8", "Accepted by the mail server"], ["bid", "Bid emails", Briefcase, "#4f46e5"], ["followUp", "Follow-up emails", BellRing, "#7c3aed"], ["responses", "Client responses", MessageSquareReply, "#15803d", "Recorded by your team"], ["delivered", "Delivery confirmed", CheckCheck, "#059669", "Only if your provider reports it"],
  ["failed", "Failed", MailWarning, "#dc2626"], ["scheduled", "Scheduled", Clock, "#0891b2"], ["waiting", "Outbox", Inbox, "#d97706"], ["drafts", "Drafts", FileEdit, "#64748b"], ["overdue", "Overdue follow-ups", AlarmClock, "#dc2626"],
];
/** Counted from what really left the application. "Delivered" is shown only where a provider confirmed it. */
export function Performance() {
  const { data: me } = useMe(); const { q, set } = useQuery(); const now = new Date(); const today = new Date(+now - now.getTimezoneOffset() * 60_000).toISOString().slice(0, 10); const span = q.days ?? "today";
  const range = span === "custom" ? { from: q.from || today, to: q.to || today } : span === "7" ? { from: addDays(today, -6), to: today } : span === "30" ? { from: addDays(today, -29), to: today } : span === "yesterday" ? { from: addDays(today, -1), to: addDays(today, -1) } : null;
  const { data: d, error } = useApi<Resp>(`/follow-up-center/performance${range ? `?${new URLSearchParams(range)}` : ""}`, { refreshInterval: 60_000, keepPreviousData: true });
  if (error && !d) return <Failed e={error} />;
  const cols: [Keys, string][] = [["sent", "Sent"], ["bid", "Bid emails"], ["followUp", "Follow-ups"], ["responses", "Responses"], ["failed", "Failed"], ["scheduled", "Scheduled"], ["drafts", "Drafts"], ["pending", "Open follow-ups"], ["overdue", "Overdue"], ["completed", "Done"]]; const top = Math.max(1, ...(d?.rows ?? []).map((r) => r.sent));
  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">{[["today", "Today"], ["yesterday", "Yesterday"], ["7", "Last 7 days"], ["30", "Last 30 days"], ["custom", "Custom dates"]].map(([k, l]) => <Chip key={k} on={span === k} onClick={() => set({ days: k === "today" ? undefined : k })}>{l}</Chip>)}
        {span === "custom" && <><input type="date" aria-label="From date" className="inp h-9 w-40! py-1!" value={q.from ?? today} onChange={(e) => set({ from: e.target.value })} /><input type="date" aria-label="To date" className="inp h-9 w-40! py-1!" value={q.to ?? today} onChange={(e) => set({ to: e.target.value })} /></>}</div>
      {!d ? <Skeleton className="h-80" /> : <>
        <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" data-performance>{TILES.map(([k, l, Icon, color, hint]) => <div key={k} className="card relative min-w-0 overflow-hidden p-4"><span aria-hidden className="absolute inset-y-0 start-0 w-1" style={{ background: color }} /><div className="flex items-start justify-between gap-2"><span className="text-xs font-semibold muted">{l}</span><Icon className="size-4 shrink-0" style={{ color }} /></div><div className="mt-2 text-2xl font-extrabold tabular-nums"><AnimatedNumber value={d.totals[k]} /></div>{hint && <div className="mt-0.5 text-[0.7rem] muted">{hint}</div>}</div>)}</div>
        {!d.rows.length ? <div className="card"><Empty title="No people to show" /></div> : <div className="card overflow-x-auto"><table className="tbl text-sm [&_td]:px-2.5! [&_th]:px-2.5! [&_th]:tracking-normal!"><thead><tr><th>{me?.level === "member" ? "You" : "Employee"}</th>{cols.map(([k, l]) => <th key={k} className="text-end!">{l}</th>)}</tr></thead>
          <tbody>{d.rows.map((r) => <tr key={r.id}><td className="min-w-44"><Who id={r.id} name={r.name} /><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-(--surface-2)" aria-hidden><div className="h-full rounded-full bg-(--accent)" style={{ width: `${(r.sent / top) * 100}%` }} /></div></td>{cols.map(([k]) => <td key={k} className={`text-end tabular-nums ${k === "sent" ? "font-extrabold" : ["overdue", "failed"].includes(k) && r[k] ? "font-bold text-(--bad)" : r[k] ? "" : "muted"}`}>{r[k]}</td>)}</tr>)}</tbody></table></div>}
        <p className="mt-3 text-xs muted">Drafts, scheduled, outbox and open follow-ups show the situation now; all other figures count the chosen days.</p></>}
    </div>
  );
}
