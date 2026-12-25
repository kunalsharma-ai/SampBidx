"use client";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { Target } from "lucide-react";
import { Badge, Button, Field, Input, Skeleton, errorText, useToast } from "@/components/ui";
import { put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx } from "@/lib/format";

// ------------------------------------------------------------------ Feasibility
type FRow = { country: string; countryName: string; required: number; internal: number; vendorGross: number; vendorNet: number; total: number; coverage: number | null; risk: string; recommendation: string; overlapPct: number; notes: string; vendors: { name: string; feasible: number }[] };
export function FeasibilityPanel({ bidId }: { bidId: string }) {
  const toast = useToast();
  const { data, mutate } = useApi<{ rows: FRow[]; sources: { key: string; name: string; connected: boolean }[]; canEdit: boolean; updatedAt: string | null }>(`/bids/${bidId}/feasibility`);
  const [edits, setEdits] = useState<Record<string, { internal: number; overlapPct: number }>>({});
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const save = async () => { try { await put(`/bids/${bidId}/feasibility`, { rows: rows.map((r) => ({ country: r.country, internal: edits[r.country]?.internal ?? r.internal, overlapPct: edits[r.country]?.overlapPct ?? r.overlapPct, notes: r.notes })) }); setEdits({}); mutate(); toast({ tone: "ok", text: "Feasibility updated" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  if (!data) return <Skeleton className="h-40" />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 text-xs">{data.sources.map((s) => <Badge key={s.key} tone={s.connected ? "ok" : "neutral"}>{s.name}: {s.connected ? "connected" : "awaiting configuration"}</Badge>)}</div>
      <p className="text-xs muted">Internal capacity is entered by your team. Vendor numbers come from vendor quotations on this bid. Overlapping vendor audiences are not simply added: every vendor after the largest is reduced by the overlap percentage.</p>
      <div className="grid gap-3 md:grid-cols-2">
        {rows.map((r) => {
          const e = edits[r.country];
          return (
            <motion.div key={r.country} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="card p-4">
              <div className="mb-2 flex items-center gap-2 font-semibold"><Target className="size-4 text-(--accent)" />{r.countryName}<Badge tone={r.risk === "low" ? "ok" : r.risk === "medium" ? "warn" : r.risk === "high" ? "bad" : "neutral"} className="ms-auto">{r.risk} risk</Badge></div>
              <div className="mb-2 h-3 overflow-hidden rounded-full bg-(--accent)/10"><motion.div initial={{ width: 0 }} animate={{ width: `${Math.min(100, r.coverage ?? 0)}%` }} className={cx("h-full", (r.coverage ?? 0) >= 100 ? "bg-emerald-500" : "bg-amber-500")} /></div>
              <div className="grid grid-cols-4 gap-2 text-center text-xs"><div><div className="muted">Required</div><b>{r.required}</b></div><div><div className="muted">Internal</div><b>{r.internal}</b></div><div><div className="muted">Vendors (net)</div><b>{r.vendorNet}</b><div className="muted">of {r.vendorGross}</div></div><div><div className="muted">Coverage</div><b>{r.coverage != null ? `${r.coverage}%` : "n/a"}</b></div></div>
              <p className="mt-2 text-xs">{r.recommendation}</p>
              {r.vendors.length > 0 && <div className="mt-1 text-[11px] muted">{r.vendors.map((v) => `${v.name}: ${v.feasible}`).join(" · ")}</div>}
              {data.canEdit && <div className="mt-2 flex gap-2"><Field label="Internal capacity"><Input type="number" value={e?.internal ?? r.internal} onChange={(x) => setEdits({ ...edits, [r.country]: { internal: Number(x.target.value), overlapPct: e?.overlapPct ?? r.overlapPct } })} /></Field><Field label="Audience overlap %"><Input type="number" value={e?.overlapPct ?? r.overlapPct} onChange={(x) => setEdits({ ...edits, [r.country]: { internal: e?.internal ?? r.internal, overlapPct: Number(x.target.value) } })} /></Field></div>}
            </motion.div>
          );
        })}
      </div>
      {data.canEdit && Object.keys(edits).length > 0 && <Button variant="primary" onClick={save}>Save feasibility</Button>}
    </div>
  );
}
