"use client";
import { useState } from "react";
import { Archive, BookOpen, CheckCircle2, Lock, Plus, Scale } from "lucide-react";
import { TERMS_CATEGORIES } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Textarea, ToggleRow, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { fmtDate } from "@/lib/format";

type Clause = { id: string; category: string; title: string; body: string; mandatory: boolean; topics: Record<string, string>; clientId: string | null; client: string | null; status: string; version: number; versions: { version: number; title: string; body: string; at: string }[]; legalReviewed: boolean; effectiveFrom: string | null; effectiveTo: string | null };
const CAT_LABEL: Record<string, string> = { quantitative: "Quantitative research", qualitative: "Qualitative research", mixed: "Mixed-method", industry: "Industry-specific", product: "Products", service: "Services", vendor: "Vendors", procurement: "Procurement", client: "Client-specific" };

export function TermsLibrary() {
  const toast = useToast();
  const [cat, setCat] = useState<string>("quantitative");
  const [archived, setArchived] = useState(false);
  const { data, mutate, error } = useApi<{ items: Clause[]; library: number; canEdit: boolean; canApprove: boolean }>(`/terms?category=${cat}${archived ? "&archived=1" : ""}`);
  const [edit, setEdit] = useState<Partial<Clause> | null>(null);
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); toast({ tone: "ok", text: ok }); mutate(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <div className="space-y-5">
      <PageHeader title="Terms and conditions" subtitle="Separate terms per category. Mandatory clauses are locked and can only be changed with full access. Combined terms for mixed bids are checked for conflicts."
        actions={data && <>{data.canApprove && <Button icon={<BookOpen className="size-4" />} onClick={() => run(async () => { const r = await post<{ added: number }>("/terms/load-library"); toast({ tone: "info", text: `${r.added} pre-built clauses added as drafts` }); }, "Library loaded")}>Load pre-built clauses ({data.library})</Button>}
          {data.canEdit && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEdit({ category: cat, title: "", body: "", mandatory: false, topics: {} })}>New clause</Button>}</>} />
      <div className="flex flex-wrap items-center gap-3"><Tabs value={cat} onChange={setCat} tabs={TERMS_CATEGORIES.map((c) => ({ key: c, label: CAT_LABEL[c] }))} /><label className="ms-auto flex items-center gap-2 text-sm"><input type="checkbox" checked={archived} onChange={(e) => setArchived(e.target.checked)} />Archived</label></div>
      {!data && (error ? <div className="card"><Empty icon={<Lock className="size-6" />} title="Not available" text={errorText(error)} /></div> : <Skeleton className="h-40" />)}
      {data?.items.length === 0 && <Empty icon={<Scale className="size-6" />} title="No clauses in this category" text="Add your own or load the pre-built clauses." />}
      <div className="space-y-3">{data?.items.map((c) => (
        <div key={c.id} className="card p-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 font-semibold">{c.mandatory && <Lock className="size-4 text-amber-600" />}{c.title}<Badge tone={c.status === "APPROVED" ? "ok" : "neutral"}>{c.status === "APPROVED" ? "Approved" : "Draft"}</Badge>{c.mandatory && <Badge tone="warn">Mandatory</Badge>}{c.client && <Badge tone="info">{c.client}</Badge>}{c.legalReviewed && <Badge tone="accent">Legal reviewed</Badge>}<span className="text-xs font-normal muted">v{c.version}{c.effectiveFrom ? ` · from ${fmtDate(c.effectiveFrom)}` : ""}{c.effectiveTo ? ` · to ${fmtDate(c.effectiveTo)}` : ""}</span></div>
            <div className="flex gap-1">
              {data.canEdit && (!c.mandatory || data.canApprove) && <Button size="sm" variant="ghost" onClick={() => setEdit(c)}>Edit</Button>}
              {data.canApprove && c.status !== "APPROVED" && <Button size="sm" variant="soft" icon={<CheckCircle2 className="size-3.5" />} onClick={() => run(() => post(`/terms/${c.id}/approve`), "Approved")}>Approve</Button>}
              {data.canEdit && (!c.mandatory || data.canApprove) && <Button size="sm" variant="ghost" icon={<Archive className="size-3.5" />} onClick={() => run(() => post(`/terms/${c.id}/archive`, { restore: archived }), archived ? "Restored" : "Archived")}>{archived ? "Restore" : "Archive"}</Button>}
            </div>
          </div>
          <p data-no-translate className="mt-2 whitespace-pre-wrap text-sm">{c.body}</p>
          {Object.keys(c.topics ?? {}).length > 0 && <div className="mt-2 flex gap-2 text-xs muted">{Object.entries(c.topics).map(([k, v]) => <span key={k} className="rounded bg-(--surface-2) px-1.5 py-0.5 font-mono">{k}={v}</span>)}</div>}
        </div>
      ))}</div>
      {edit && <ClauseModal c={edit} canApprove={!!data?.canApprove} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); mutate(); }} />}
    </div>
  );
}

function ClauseModal({ c, canApprove, onClose, onSaved }: { c: Partial<Clause>; canApprove: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const { data: clients } = useApi<{ id: string; name: string }[]>("/companies?kind=clients");
  const [f, setF] = useState({ category: c.category ?? "quantitative", title: c.title ?? "", body: c.body ?? "", mandatory: !!c.mandatory, clientId: c.clientId ?? "", topics: Object.entries(c.topics ?? {}).map(([k, v]) => `${k}=${v}`).join("\n"), effectiveFrom: c.effectiveFrom?.slice(0, 10) ?? "", effectiveTo: c.effectiveTo?.slice(0, 10) ?? "", legalReviewed: !!c.legalReviewed });
  const save = async () => {
    const body = { category: f.category, title: f.title, body: f.body, mandatory: f.mandatory, clientId: f.clientId || null, topics: Object.fromEntries(f.topics.split("\n").map((l) => l.split("=").map((x) => x.trim())).filter((x) => x[0] && x[1])), effectiveFrom: f.effectiveFrom || null, effectiveTo: f.effectiveTo || null, legalReviewed: f.legalReviewed };
    try { if (c.id) await put(`/terms/${c.id}`, body); else await post("/terms", body); toast({ tone: "ok", text: "Saved" }); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
  };
  return (
    <Modal open onClose={onClose} wide title={c.id ? "Edit clause" : "New clause"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-3"><Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}>{TERMS_CATEGORIES.map((x) => <option key={x} value={x}>{CAT_LABEL[x]}</option>)}</Select></Field><Field label="Title"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field></div>
        <Field label="Clause text"><Textarea rows={6} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
        {f.category === "client" && <Field label="Client"><Select value={f.clientId} onChange={(e) => setF({ ...f, clientId: e.target.value })}><option value="">Choose…</option>{clients?.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</Select></Field>}
        <div className="grid grid-cols-2 gap-3"><Field label="Effective from"><Input type="date" value={f.effectiveFrom} onChange={(e) => setF({ ...f, effectiveFrom: e.target.value })} /></Field><Field label="Effective to"><Input type="date" value={f.effectiveTo} onChange={(e) => setF({ ...f, effectiveTo: e.target.value })} /></Field></div>
        <Field label="Comparable values for conflict checks" hint="One per line, e.g. payment_days=30"><Textarea rows={2} value={f.topics} onChange={(e) => setF({ ...f, topics: e.target.value })} /></Field>
        {canApprove && <ToggleRow checked={f.mandatory} onChange={(v) => setF({ ...f, mandatory: v })} label="Mandatory: cannot be edited or removed without full access" />}
        <ToggleRow checked={f.legalReviewed} onChange={(v) => setF({ ...f, legalReviewed: v })} label="Reviewed by legal" />
        {c.versions && c.versions.length > 0 && <div className="text-xs muted">Earlier versions: {c.versions.map((v) => `v${v.version} (${fmtDate(v.at)})`).join(", ")}</div>}
      </div>
    </Modal>
  );
}
