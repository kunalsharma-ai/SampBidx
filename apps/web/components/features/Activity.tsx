"use client";
import { useState } from "react";
import { History, Search } from "lucide-react";
import { Badge, Empty, PageHeader, Skeleton } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { fmtDateTime, timeAgo } from "@/lib/format";

type Row = { id: string; action: string; actorEmail: string | null; at: string; entityType: string | null; entityId: string | null; details: Record<string, unknown> | null };
const TONE: Record<string, "ok" | "warn" | "bad" | "info" | "accent"> = { created: "ok", approved: "ok", updated: "info", assigned: "accent", archived: "warn", suspended: "bad", rejected: "bad", deleted: "bad", password_reset: "warn", permissions_changed: "accent" };

export function describe(r: Row) {
  const d = r.details ?? {};
  const bits = [d.ref, d.title, d.name, d.email, d.workspace, d.to ? `to ${String(d.to).replace(/_/g, " ")}` : null].filter(Boolean);
  return bits.join(" · ");
}

export function ActivityPanel({ title = "Activity", subtitle = "Every change in your organisation. Entries are permanent and cannot be edited." }: { title?: string; subtitle?: string }) {
  const [q, setQ] = useState("");
  const { data, isLoading } = useApi<Row[]>(`/workspace/audit${q ? `?q=${encodeURIComponent(q)}` : ""}`);
  return (
    <div>
      {title && <PageHeader title={title} subtitle={subtitle} />}
      <div className="card overflow-hidden">
        <div className="flex items-center gap-2 border-b px-4 py-3"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by action or person" className="flex-1 bg-transparent text-sm outline-none" aria-label="Filter activity" /></div>
        {isLoading && !data ? <div className="p-4"><Skeleton className="h-60" /></div> : !data?.length ? <Empty icon={<History className="size-7" />} title="No activity yet" /> : (
          <ol className="relative divide-y">
            {data.map((r) => {
              const [area, verb] = r.action.split(".");
              const tone = Object.entries(TONE).find(([k]) => verb?.includes(k))?.[1] ?? "info";
              return (
                <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
                  <Badge tone={tone}>{area}</Badge>
                  <span className="font-semibold">{(verb ?? "").replace(/_/g, " ")}</span>
                  <span className="min-w-0 flex-1 truncate muted">{describe(r)}</span>
                  <span className="text-xs muted">{r.actorEmail}</span>
                  <span className="w-24 text-right text-xs muted" title={fmtDateTime(r.at)}>{timeAgo(r.at)}</span>
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </div>
  );
}
