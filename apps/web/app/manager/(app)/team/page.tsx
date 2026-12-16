"use client";
import { PageHeader, Skeleton, Stagger } from "@/components/ui";
import { HBars, IsoBars } from "@/components/charts";
import { Panel } from "@/components/features/DashboardBits";
import { useApi } from "@/lib/hooks";
import type { MgrDash } from "../page";

export default function Team() {
  const { data: d } = useApi<MgrDash>("/dashboard");
  if (!d) return <Skeleton className="h-96" />;
  const t = d.teamWorkload;
  return (
    <div>
      <PageHeader title="Team performance" subtitle="Calculated from the bids and RFQs each person owns. No estimates." />
      {!t.length ? <div className="card p-8 text-sm muted">No executives report to this workspace yet.</div> : (
        <Stagger className="grid gap-5 lg:grid-cols-2">
          <Panel title="Bids won by person"><IsoBars data={t.map((p) => ({ label: p.name.split(" ")[0], value: p.won }))} palette={["#14b8a6", "#0ea5e9", "#6366f1", "#f59e0b", "#ef4444", "#22c55e"]} /></Panel>
          <Panel title="Current workload (open RFQs + active bids)"><HBars data={t.map((p) => ({ label: p.name, value: p.openRfqs + p.activeBids, sub: `${p.openRfqs} RFQs · ${p.activeBids} bids` }))} color="#14b8a6" /></Panel>
          <Panel title="Quotations with clients" className="lg:col-span-2"><HBars data={t.map((p) => ({ label: p.name, value: p.submitted, sub: p.title ?? "" }))} color="#0ea5e9" /></Panel>
        </Stagger>
      )}
    </div>
  );
}
