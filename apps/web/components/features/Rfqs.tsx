"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle } from "lucide-react";
import { Badge, Button, Field, Input, Modal, Select, errorText, useToast } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { ApiError, post } from "@/lib/api";
import { cx } from "@/lib/format";
import { BID_CATEGORIES, countryByCode, type ExtractionResult } from "@sampbidx/core";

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
      {ex.engine && <p className="text-[0.7rem] muted">Read by SampBidX’s built-in rules. Nothing leaves your workspace.</p>}
    </div>
  );
}

export function NewBidModal({ base, rfq, onClose }: { base: string; rfq?: { id: string; title: string; client: { id: string } | null; extracted?: Partial<ExtractionResult> }; onClose: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const { data: clients } = useApi<{ id: string; name: string; currency: string }[]>("/companies?kind=clients");
  const cat = rfq?.extracted?.category?.value;
  const [f, setF] = useState({ title: rfq?.title ?? "", clientId: rfq?.client?.id ?? "", category: (cat ?? "quantitative") as string, industry: "", countries: "" });
  const [busy, setBusy] = useState(false);
  const [other, setOther] = useState<{ id: string; ref: string } | null>(null);
  return (
    <Modal open onClose={onClose} title={rfq ? "Create bid from RFQ" : "New bid"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={async () => {
      setBusy(true);
      try {
        const b = await post<{ id: string }>("/bids", { title: f.title, clientId: f.clientId, category: f.category, industry: f.industry || undefined, rfqId: rfq?.id, confirmSecondBid: !!other, countries: f.countries.split(/[,\s]+/).filter(Boolean).map((c) => c.toUpperCase()) });
        router.push(`${base}/bids/${b.id}`);
      } catch (e) { const x = e instanceof ApiError ? (e.body.existingBid as { id: string; ref: string } | undefined) : undefined; if (x) setOther(x); else toast({ tone: "bad", text: errorText(e) }); setBusy(false); }
    }}>{other ? "Create a second bid" : "Create bid"}</Button></>}>
      <div className="space-y-4">
        {other && <div role="alert" className="rounded-xl border border-(--warn) p-3 text-sm"><span>This RFQ already has a bid. Open</span> <Link className="font-semibold text-(--accent)" href={`${base}/bids/${other.id}`}>{other.ref}</Link><span>, or create a second one for a separate offer.</span></div>}
        <Field label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <Field label="Client">{clients && !clients.length ? <p className="text-sm muted">Add a client first in Clients.</p> : <Select value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })}><option value="">Choose a client</option>{clients?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>}</Field>
        <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{Object.entries(BID_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
        <Field label="Industry"><Input value={f.industry} onChange={(e) => setF({ ...f, industry: e.target.value })} placeholder="FMCG, healthcare…" /></Field>
        <Field label="Countries" hint={rfq?.extracted?.countries?.length ? `Leave empty to use the ${rfq.extracted.countries.length} countries found in the RFQ` : "Country codes, e.g. US GB DE"}><Input value={f.countries} onChange={(e) => setF({ ...f, countries: e.target.value })} /></Field>
      </div>
    </Modal>
  );
}
