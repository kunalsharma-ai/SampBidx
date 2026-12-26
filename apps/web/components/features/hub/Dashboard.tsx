"use client";
import Link from "next/link";
import { BellDot, CalendarClock, CheckCircle2, FileWarning, Files, XCircle } from "lucide-react";
import { hubCategoryLabel } from "@sampbidx/core";
import { AreaTrend, Donut, HBars } from "@/components/charts";
import { AnimatedNumber, Badge, Skeleton, Empty, errorText } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { fmtDate, timeAgo } from "@/lib/format";
import { HubStatusBadge, PriorityBadge, RecordLink, place, sideUrl, type PageProps } from "./shared";
import type { HubPriority } from "@sampbidx/core";

interface Small { id: string; ref: string; name: string }
interface Card extends Small { status: string; country: string | null; receivedAt: string; unread: boolean; priority: number }
interface Data {
  total: number; byStatus: { status: string; label: string; count: number }[]; unread: number; docsPending: number; followUpsDue: number; trend: { week: string; received: number; approved: number; added: number }[];
  byCountry: { key: string; count: number }[]; byService: { key: string; count: number }[]; recent: Card[]; pending: Card[]; documents: { id: string; name: string; category: string; missing: boolean; createdAt: string; submission: Small }[];
  decisions: { id: string; decision: string; at: string; by: string | null; note: string | null; submission: Small }[];
  connections: { id: string; name: string; enabled: boolean; lastSuccessAt: string | null; lastFailureAt: string | null; lastError: string | null; receivedCount: number; waiting: number }[] | null;
}
const PRIORITY: HubPriority[] = ["LOW", "NORMAL", "HIGH", "URGENT"];
/** One colour per status, in the order of the workflow. */
export const STATUS_COLOR: Record<string, string> = { NEW: "var(--accent)", UNDER_REVIEW: "#3b82f6", INFO_REQUIRED: "#f59e0b", DOCS_PENDING: "#f97316", COMMERCIAL: "#8b5cf6", APPROVED: "#22c55e", REJECTED: "#ef4444", DUPLICATE: "#64748b", ADDED: "#0f766e" };

function Panel({ title, children, className, more }: { title: string; children: React.ReactNode; className?: string; more?: string }) {
  return <section className={`card min-w-0 p-5 ${className ?? ""}`}><div className="mb-4 flex items-center justify-between gap-2"><h2 className="font-bold">{title}</h2>{more && <Link href={more} className="text-xs font-semibold text-(--accent) hover:underline">See all</Link>}</div>{children}</section>;
}
const Nothing = ({ text }: { text: string }) => <p className="py-4 text-sm muted">{text}</p>;

export function HubDashboard(p: PageProps) {
  const { data: d, error } = useApi<Data>(`/onboarding/${p.side}/dashboard`, { refreshInterval: 60_000, keepPreviousData: false });
  if (error) return <Empty title="The dashboard could not be loaded" text={errorText(error)} />;
  if (!d) return <div className="grid gap-4 md:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-28" />)}</div>;
  const tiles = [
    { label: "All submissions", value: d.total, icon: <Files className="size-5" />, href: sideUrl(p, "all") },
    { label: "Not opened yet", value: d.unread, icon: <BellDot className="size-5" />, href: sideUrl(p, "new") },
    { label: "Documents pending", value: d.docsPending, icon: <FileWarning className="size-5" />, href: sideUrl(p, "status") },
    { label: "Follow-ups due", value: d.followUpsDue, icon: <CalendarClock className="size-5" />, href: `${sideUrl(p, "all")}?followUpBy=${new Date().toISOString().slice(0, 10)}` },
  ];
  const used = d.byStatus.filter((s) => s.count);
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {tiles.map((t) => <Link key={t.label} href={t.href} className="card flex items-start justify-between gap-3 p-5 transition hover:-translate-y-0.5"><div><div className="text-sm muted">{t.label}</div><AnimatedNumber value={t.value} className="mt-1 block text-3xl font-extrabold" /></div><span className="grid size-10 place-items-center rounded-(--radius-sm) bg-(--surface-2) text-(--accent)">{t.icon}</span></Link>)}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="Last 12 weeks" className="lg:col-span-2">
          <AreaTrend height={230} labels={d.trend.map((w) => w.week.slice(8) + "/" + w.week.slice(5, 7))} series={[d.trend.map((w) => w.received), d.trend.map((w) => w.approved), d.trend.map((w) => w.added)]} colors={["var(--accent)", "#22c55e", "#f59e0b"]} names={["Received", "Approved", "Added"]} />
          <div className="mt-2 flex flex-wrap gap-4 text-xs">{[["Received", "var(--accent)"], ["Approved", "#22c55e"], [p.side === "clients" ? "Added to Clients" : "Added to Vendors", "#f59e0b"]].map(([l, c]) => <span key={l} className="flex items-center gap-1.5"><span className="size-2.5 rounded-full" style={{ background: c }} /><span>{l}</span></span>)}</div>
        </Panel>
        <Panel title="By status" more={sideUrl(p, "status")}>
          {!used.length ? <Nothing text="Nothing received yet." /> : <div className="flex flex-col items-center gap-4"><Donut size={150} data={used.map((s) => ({ label: s.label, value: s.count, color: STATUS_COLOR[s.status] }))} center={<div><div className="text-2xl font-extrabold">{d.total}</div><div className="text-xs muted">in total</div></div>} />
            <ul className="w-full space-y-1 text-sm">{used.map((s) => <li key={s.status}><Link className="flex items-center gap-2 rounded px-1 hover:bg-(--surface-2)" href={`${sideUrl(p, "all")}?status=${s.status}`}><span className="size-2.5 rounded-full" style={{ background: STATUS_COLOR[s.status] }} /><span className="flex-1">{s.label}</span><b className="tabular-nums">{s.count}</b></Link></li>)}</ul></div>}
        </Panel>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="By country">{d.byCountry.length ? <HBars data={d.byCountry.map((c) => ({ label: c.key === "Not given" ? c.key : place(c.key), value: c.count }))} /> : <Nothing text="Nothing received yet." />}</Panel>
        <Panel title="By service">{d.byService.length ? <div data-no-translate><HBars data={d.byService.map((c) => ({ label: c.key, value: c.count }))} color="#8b5cf6" /></div> : <Nothing text="No services given yet." />}</Panel>
        {([["Recent submissions", d.recent, "all"], ["Waiting for a decision", d.pending, "status"]] as const).map(([title, list, more]) => (
          <Panel key={title} title={title} more={sideUrl(p, more)}>{list.length ? <ul className="divide-y">{list.map((r) => <li key={r.id} className="flex items-center gap-3 py-2.5 text-sm">{r.unread && <span className="size-2 shrink-0 rounded-full bg-(--bad)" title="Not opened yet" />}<div className="min-w-0 flex-1"><RecordLink p={p} r={r} className="block truncate font-semibold hover:underline" /><div className="text-xs muted" data-no-translate>{r.ref} · {fmtDate(r.receivedAt)}</div></div>{r.priority > 1 && <PriorityBadge p={PRIORITY[r.priority]} />}<HubStatusBadge status={r.status} side={p.side} /></li>)}</ul> : <Nothing text="Nothing here." />}</Panel>
        ))}
        <Panel title="Recent documents" more={sideUrl(p, "documents")}>{d.documents.length ? <ul className="divide-y">{d.documents.map((f) => <li key={f.id} className="flex items-center gap-3 py-2.5 text-sm"><div className="min-w-0 flex-1"><div className="truncate font-semibold" data-no-translate>{f.name}</div><div className="truncate text-xs muted"><RecordLink p={p} r={f.submission} className="hover:underline" /></div></div>{f.missing ? <Badge tone="warn">Not received</Badge> : <Badge>{hubCategoryLabel(f.category)}</Badge>}</li>)}</ul> : <Nothing text="No documents yet." />}</Panel>
        <Panel title="Recent decisions">{d.decisions.length ? <ul className="divide-y">{d.decisions.map((x) => <li key={x.id} className="flex items-start gap-3 py-2.5 text-sm">{x.decision === "APPROVED" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-(--ok)" /> : <XCircle className="mt-0.5 size-4 shrink-0 text-(--bad)" />}<div className="min-w-0 flex-1"><RecordLink p={p} r={x.submission} className="block truncate font-semibold hover:underline" /><div className="text-xs muted"><span>{x.decision === "APPROVED" ? "Approved" : "Rejected"}</span> · <span data-no-translate>{x.by ?? "—"} · {fmtDate(x.at)}</span></div>{x.note && <p className="mt-0.5 break-words text-xs" data-no-translate>{x.note}</p>}</div></li>)}</ul> : <Nothing text="No decisions yet." />}</Panel>
      </div>
      {d.connections && <Panel title="Connected forms" more={sideUrl(p, "settings")}>
        {!d.connections.length ? <Nothing text="No form is connected yet. Connect one in Form settings." /> : <div className="overflow-x-auto"><table className="tbl text-sm"><thead><tr>{["Form", "State", "Last success", "Last failure", "Received", "Waiting for a retry"].map((h) => <th key={h}>{h}</th>)}</tr></thead><tbody>{d.connections.map((c) => <tr key={c.id}><td className="font-semibold" data-no-translate>{c.name}</td><td><Badge tone={c.enabled ? "ok" : "warn"}>{c.enabled ? "Accepting" : "Paused"}</Badge></td><td>{c.lastSuccessAt ? timeAgo(c.lastSuccessAt) : "—"}</td><td>{c.lastFailureAt ? <span title={c.lastError ?? undefined}>{timeAgo(c.lastFailureAt)}</span> : "—"}</td><td className="tabular-nums">{c.receivedCount}</td><td className="tabular-nums">{c.waiting ? <Link className="font-bold text-(--bad) underline" href={`${sideUrl(p, "logs")}?state=FAILED`}>{c.waiting}</Link> : 0}</td></tr>)}</tbody></table></div>}
      </Panel>}
    </div>
  );
}
