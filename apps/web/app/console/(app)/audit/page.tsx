"use client";
import { useState } from "react";
import { CheckCircle2, Search, XCircle } from "lucide-react";
import { Badge, PageHeader, Skeleton, Tabs } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { fmtDateTime } from "@/lib/format";

type Row = { id: string; action: string; actorEmail: string | null; at: string; entityType: string | null; entityId: string | null; tenantId: string | null; details: unknown; ip: string | null };
type Login = { id: string; email: string; success: boolean; reason: string | null; ip: string | null; userAgent: string | null; at: string };

export default function AuditPage() {
  const [tab, setTab] = useState<"audit" | "logins">("audit");
  const [q, setQ] = useState("");
  const audit = useApi<Row[]>(tab === "audit" ? `/console/audit${q ? `?q=${encodeURIComponent(q)}` : ""}` : null);
  const logins = useApi<Login[]>(tab === "logins" ? "/console/logins" : null);
  return (
    <div>
      <PageHeader title="Audit and Logins" subtitle="Append-only record of every Console change. Entries cannot be edited or deleted, even by the database user." />
      <div className="mb-4 flex flex-wrap items-center gap-3"><Tabs value={tab} onChange={setTab} tabs={[{ key: "audit", label: "Console changes" }, { key: "logins", label: "Console sign-ins" }]} />
        {tab === "audit" && <div className="card flex flex-1 items-center gap-2 px-3 py-2"><Search className="size-4 muted" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Filter by action or person" className="flex-1 bg-transparent text-sm outline-none" aria-label="Filter audit" /></div>}
      </div>
      <div className="card overflow-x-auto">
        {tab === "audit" ? (!audit.data ? <div className="p-4"><Skeleton className="h-60" /></div> : (
          <table className="tbl text-sm"><thead><tr><th>When</th><th>Action</th><th>By</th><th>Target</th><th>Details</th></tr></thead>
            <tbody>{audit.data.map((r) => <tr key={r.id}><td className="whitespace-nowrap text-xs">{fmtDateTime(r.at)}</td><td><Badge tone="accent">{r.action.replace("platform.", "").replace(/_/g, " ")}</Badge></td><td className="text-xs">{r.actorEmail ?? "Automatic"}</td><td className="font-mono text-xs">{r.entityType ? `${r.entityType}:${(r.entityId ?? "").slice(0, 12)}` : "—"}</td><td className="max-w-md truncate font-mono text-[0.7rem] muted" title={JSON.stringify(r.details)}>{r.details ? JSON.stringify(r.details).slice(0, 140) : ""}</td></tr>)}</tbody>
          </table>
        )) : (!logins.data ? <div className="p-4"><Skeleton className="h-60" /></div> : (
          <div className="scroll-thin overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>When</th><th>Result</th><th>Account</th><th>IP</th><th>Device</th></tr></thead>
            <tbody>{logins.data.map((l) => <tr key={l.id}><td className="whitespace-nowrap text-xs">{fmtDateTime(l.at)}</td><td>{l.success ? <span className="flex items-center gap-1 text-emerald-300"><CheckCircle2 className="size-4" />Signed in</span> : <span className="flex items-center gap-1 text-rose-300"><XCircle className="size-4" />{l.reason ?? "Failed"}</span>}</td><td className="text-xs">{l.email}</td><td className="font-mono text-xs">{l.ip}</td><td className="max-w-xs truncate text-xs muted">{l.userAgent}</td></tr>)}</tbody>
          </table></div>
        ))}
      </div>
    </div>
  );
}
