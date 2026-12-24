"use client";
import { useState } from "react";
import { Plus, Save, X } from "lucide-react";
import { Button, Field, Input, PageHeader, Select, Skeleton, Toggle } from "@/components/ui";
import { put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { RFQ_STAGE_LABELS, type ApprovalPolicy, type RfqStage, type StageSettings } from "@sampbidx/core";
import { useAct } from "./bits";
import { Failed } from "./Work";

type S = { projectCategories: string[]; departments: string[]; stages: StageSettings; approval: ApprovalPolicy; defaultCapacity: number; approvalReminderHours: number; currency: string; optionalStages: RfqStage[]; allStages: RfqStage[]; sharing: { id: string; name: string; shareRecords: boolean }[] };

function List({ label, hint, value, onChange }: { label: string; hint: string; value: string[]; onChange: (v: string[]) => void }) {
  const [t, setT] = useState(""); const add = () => { const x = t.trim(); if (x && !value.some((v) => v.toLowerCase() === x.toLowerCase())) onChange([...value, x]); setT(""); };
  return <div><h3 className="font-bold">{label}</h3><p className="mb-3 text-xs muted">{hint}</p><div className="mb-3 flex flex-wrap gap-2">{value.map((v) => <span key={v} className="inline-flex items-center gap-1.5 rounded-full border bg-(--surface-2) py-1 ps-3 pe-1.5 text-sm">{v}<button type="button" aria-label={`Remove ${v}`} className="rounded-full p-0.5 hover:bg-(--border)" onClick={() => onChange(value.filter((x) => x !== v))}><X className="size-3.5" /></button></span>)}</div><div className="flex max-w-md gap-2"><Input aria-label={label} value={t} maxLength={80} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} placeholder="Add another" /><Button variant="soft" icon={<Plus className="size-4" />} disabled={!t.trim()} onClick={add}>Add</Button></div></div>;
}

export function BidSettings() {
  const { data, error, mutate } = useApi<S>("/ops/settings"); const [edit, setF] = useState<S | null>(null); const { act, busy } = useAct();
  if (error && !data) return <Failed e={error} />;
  if (!data) return <Skeleton className="h-96" />;
  const f = edit ?? data; const pol = f.approval; const setP = (p: Partial<ApprovalPolicy>) => setF({ ...f, approval: { ...pol, ...p } }); const num = (v: string) => (v === "" ? null : Number(v));
  const stage = (k: RfqStage, p: object) => setF({ ...f, stages: { ...f.stages, [k]: { ...f.stages[k], ...p } } });
  return (
    <div>
      <PageHeader title="Bidding rules" subtitle="Lifecycle, approval limits, categories and record sharing for every Bid Manager and Bid Executive in your organisation." actions={<><Button variant="ghost" disabled={!edit} onClick={() => setF(null)}>Discard changes</Button><Button icon={<Save className="size-4" />} disabled={!edit} loading={!!busy} onClick={() => act("s", async () => { const { currency: _c, optionalStages: _o, allStages: _a, ...b } = f; await put("/ops/settings", { ...b, sharing: f.sharing.map(({ id, shareRecords }) => ({ id, shareRecords })) }); setF(null); await mutate(); }, "Bidding rules saved")}>Save</Button></>} />
      <div className="space-y-5">
        <section className="card space-y-4 p-6"><div><h3 className="font-bold">Approval of quotations</h3><p className="text-xs muted">Nobody can approve a quotation they submitted themselves, whatever is set here.</p></div>
          <div className="grid gap-4 md:grid-cols-3"><Field label="When is approval needed?"><Select value={pol.mode} onChange={(e) => setP({ mode: e.target.value as ApprovalPolicy["mode"] })}><option value="ALWAYS">Always</option><option value="OVER_LIMIT">Only above a limit or with exceptions</option></Select></Field>
            {pol.mode === "OVER_LIMIT" && <Field label={`Approved automatically up to (${f.currency})`} hint="Low margin, missing cost and other exceptions always need a person"><Input type="number" min={0} value={pol.autoApproveUpTo ?? ""} onChange={(e) => setP({ autoApproveUpTo: num(e.target.value) })} /></Field>}
            <Field label={`Bid Managers approve up to (${f.currency})`} hint="Higher amounts go to a Super Workspace administrator. Empty means no limit"><Input type="number" min={0} value={pol.managerLimit ?? ""} onChange={(e) => setP({ managerLimit: num(e.target.value) })} /></Field>
            <Field label="Remind managers after (hours)"><Input type="number" min={1} max={720} value={f.approvalReminderHours} onChange={(e) => setF({ ...f, approvalReminderHours: Number(e.target.value) })} /></Field></div>
          <div className="flex items-center gap-3 text-sm"><Toggle checked={pol.requireCostSheet} onChange={(v) => setP({ requireCostSheet: v })} label="Require a cost sheet" /><span>A cost sheet must be filled in before a quotation can be submitted for approval</span></div></section>
        <section className="card overflow-x-auto"><div className="p-6 pb-3"><h3 className="font-bold">RFQ lifecycle</h3><p className="text-xs muted">Rename stages, switch optional ones off, and set how long an RFQ may stay in a stage before the owner and manager are alerted.</p></div><table className="tbl text-sm"><thead><tr><th>Stage</th><th>Your name for it</th><th>Used</th><th>Alert after (hours)</th></tr></thead><tbody>{f.allStages.map((k) => { const c = f.stages[k] ?? {}; const opt = f.optionalStages.includes(k); return <tr key={k}><td className="font-semibold">{RFQ_STAGE_LABELS[k]}</td><td><Input aria-label={`Name for ${RFQ_STAGE_LABELS[k]}`} className="h-9! min-w-44" maxLength={60} placeholder={RFQ_STAGE_LABELS[k]} value={c.label ?? ""} onChange={(e) => stage(k, { label: e.target.value })} /></td><td>{opt ? <Toggle checked={c.enabled !== false} onChange={(v) => stage(k, { enabled: v })} label={`Use ${RFQ_STAGE_LABELS[k]}`} /> : <span className="text-xs muted">Always</span>}</td><td><Input aria-label={`Hours for ${RFQ_STAGE_LABELS[k]}`} className="h-9! w-28" type="number" min={1} placeholder="No alert" value={c.slaHours ?? ""} onChange={(e) => stage(k, { slaHours: num(e.target.value) })} /></td></tr>; })}</tbody></table></section>
        <section className="card space-y-6 p-6"><List label="Project categories" hint="Used on RFQs, in filters and in assignment suggestions. Removing one keeps it on old RFQs." value={f.projectCategories} onChange={(v) => setF({ ...f, projectCategories: v })} /><List label="Departments" hint="Offered on people’s profiles and in filters." value={f.departments} onChange={(v) => setF({ ...f, departments: v })} /></section>
        <section className="card space-y-4 p-6"><Field label="Default capacity of one person (points)" hint="A medium RFQ is 1 point. Critical, high and near-deadline RFQs count for more." className="max-w-sm"><Input type="number" min={1} max={200} value={f.defaultCapacity} onChange={(e) => setF({ ...f, defaultCapacity: Number(e.target.value) })} /></Field></section>
        <section className="card p-6"><h3 className="font-bold">Record sharing between executives</h3><p className="mb-4 text-xs muted">Off: people in this workspace see only their own RFQs and bids, the ones shared with them, and unassigned ones given to their team. On: they can also read each other’s. Changing a record always stays with its owner and team.</p>{!f.sharing.length ? <p className="text-sm muted">No Bid Executive workspaces yet.</p> : <ul className="divide-y">{f.sharing.map((w) => <li key={w.id} className="flex items-center justify-between py-3 text-sm"><b data-no-translate>{w.name}</b><Toggle checked={w.shareRecords} onChange={(v) => setF({ ...f, sharing: f.sharing.map((x) => (x.id === w.id ? { ...x, shareRecords: v } : x)) })} label={`Share records in ${w.name}`} /></li>)}</ul>}</section>
      </div>
    </div>
  );
}
