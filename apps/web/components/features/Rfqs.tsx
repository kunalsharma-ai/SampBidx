"use client";
import { AlertTriangle } from "lucide-react";
import { Badge } from "@/components/ui";
import { cx } from "@/lib/format";
import { countryByCode, type ExtractionResult } from "@sampbidx/core";

function Confidence({ c }: { c: string }) {
  return <Badge tone={c === "high" ? "ok" : c === "medium" ? "warn" : "bad"}>{c}</Badge>;
}

export function ExtractionView({ ex }: { ex: Partial<ExtractionResult> }) {
  const rows: { label: string; v?: { value: unknown; confidence: string; source: string } }[] = [
    { label: "Sample size", v: ex.sampleSize }, { label: "LOI (minutes)", v: ex.loiMinutes }, { label: "Incidence rate (%)", v: ex.incidenceRate },
    { label: "Audience", v: ex.audience }, { label: "Age", v: ex.ageRange }, { label: "Gender", v: ex.gender }, { label: "Category", v: ex.category }, { label: "Deadline", v: ex.deadline }, { label: "Budget", v: ex.budget },
  ];
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        {rows.map((r) => (
          <div key={r.label} className={cx("rounded-xl border p-3", !r.v && "border-dashed opacity-70")}>
            <div className="flex items-center justify-between text-xs muted">{r.label}{r.v && <Confidence c={r.v.confidence} />}</div>
            <div className="mt-0.5 font-bold">{r.v ? String(r.v.value) : "Not found"}</div>
            {r.v && <div className="mt-1 line-clamp-2 text-[0.7rem] italic muted" title={r.v.source}>“{r.v.source}”</div>}
          </div>
        ))}
      </div>
      {!!ex.countries?.length && <div><div className="mb-1 text-xs font-semibold muted">Countries</div><div className="flex flex-wrap gap-1.5">{ex.countries.map((c) => <Badge key={c.value} tone="accent">{countryByCode(c.value)?.name ?? c.value}</Badge>)}</div></div>}
      {!!ex.methodologies?.length && <div><div className="mb-1 text-xs font-semibold muted">Methods</div><div className="flex flex-wrap gap-1.5">{ex.methodologies.map((c) => <Badge key={c.value}>{c.value}</Badge>)}</div></div>}
      {!!ex.conflicts?.length && <div className="rounded-xl border border-(--bad) p-3 text-sm"><div className="flex items-center gap-1.5 font-semibold text-(--bad)"><AlertTriangle className="size-4" />Conflicts to check</div><ul className="mt-1 list-disc pl-5">{ex.conflicts.map((c) => <li key={c}>{c}</li>)}</ul></div>}
      {!!ex.missing?.length && <p className="text-xs muted">Not in the text: {ex.missing.join(", ")}. Ask the client or fill these in on the bid.</p>}
      {ex.engine && <p className="text-[0.7rem] muted">Read by SampBidX’s built-in rules. Nothing leaves SampBidX.</p>}
    </div>
  );
}
