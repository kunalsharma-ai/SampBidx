"use client";
import { CurrencyOne } from "@/components/features/MasterPick";
import { useState } from "react";
import { ArrowDown, ArrowUp, Plus, Save, Trash2, X } from "lucide-react";
import { Button, Field, Input, PageHeader, Select, Skeleton, Toggle } from "@/components/ui";
import { put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { CARD_CRITERIA, RFQ_STAGE_LABELS, type ApprovalPolicy, type CardCriterion, type CostLimits, type RfqStage, type StageSettings } from "@sampbidx/core";
import { COUNTRY_OPTIONS, One, useAct } from "./bits";
import { Failed } from "./Work";

type Fee = { amount: string; currency: string };
type QuoteDefaults = { taxes: { country: string; label: string; rate: string }[]; pmf: (Fee & { per: "project" | "country" }) | null; setupFee: Fee | null; advancePercent: string | null };
type S = { quoteDefaults: QuoteDefaults; costing: CostLimits; projectCategories: string[]; departments: string[]; stages: StageSettings; approval: ApprovalPolicy; defaultCapacity: number; approvalReminderHours: number; currency: string; optionalStages: RfqStage[]; allStages: RfqStage[]; sharing: { id: string; name: string; shareRecords: boolean }[] };

function List({ label, hint, value, onChange }: { label: string; hint: string; value: string[]; onChange: (v: string[]) => void }) {
  const [t, setT] = useState(""); const add = () => { const x = t.trim(); if (x && !value.some((v) => v.toLowerCase() === x.toLowerCase())) onChange([...value, x]); setT(""); };
  return <div><h3 className="font-bold">{label}</h3><p className="mb-3 text-xs muted">{hint}</p><div className="mb-3 flex flex-wrap gap-2">{value.map((v) => <span key={v} className="inline-flex items-center gap-1.5 rounded-full border bg-(--surface-2) py-1 ps-3 pe-1.5 text-sm">{v}<button type="button" aria-label={`Remove ${v}`} className="rounded-full p-0.5 hover:bg-(--border)" onClick={() => onChange(value.filter((x) => x !== v))}><X className="size-3.5" /></button></span>)}</div><div className="flex max-w-md gap-2"><Input aria-label={label} value={t} maxLength={80} onChange={(e) => setT(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} placeholder="Add another" /><Button variant="soft" icon={<Plus className="size-4" />} disabled={!t.trim()} onClick={add}>Add</Button></div></div>;
}

const digits = (v: string) => v.replace(/[^\d.]/g, "");
/** Tax by country, minimum fee, setup fee and advance payment that every new bid starts with. */
function PriceRules({ d, currency, onChange }: { d: QuoteDefaults; currency: string; onChange: (d: QuoteDefaults) => void }) {
  const set = (p: Partial<QuoteDefaults>) => onChange({ ...d, ...p });
  const tax = (i: number, p: Partial<QuoteDefaults["taxes"][number]>) => set({ taxes: d.taxes.map((t, j) => (j === i ? { ...t, ...p } : t)) });
  const pmf = { currency, per: "project" as const, ...d.pmf }; const setup = { currency, ...d.setupFee };
  const cur = (label: string, value: string, change: (v: string) => void) => <div className="w-28 shrink-0"><CurrencyOne label={label} value={value} onChange={change} /></div>;
  return (
    <section className="card space-y-5 p-6"><div><h3 className="font-bold">Minimum fee, setup fee, advance payment and tax</h3><p className="text-xs muted">Every new bid starts with these values. They can be changed on the Pricing tab of each bid. Other currencies are converted with your exchange rates.</p></div>
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Project minimum fee (PMF)"><div className="flex gap-2"><Input aria-label="Project minimum fee" inputMode="decimal" placeholder="No minimum" value={pmf.amount ?? ""} onChange={(e) => set({ pmf: { ...pmf, amount: digits(e.target.value) } })} />{cur("Currency of the minimum fee", pmf.currency, (v) => set({ pmf: { ...pmf, amount: pmf.amount ?? "", currency: v } }))}</div></Field>
        <Field label="Apply the minimum fee to"><Select value={pmf.per} onChange={(e) => set({ pmf: { ...pmf, amount: pmf.amount ?? "", per: e.target.value as "project" | "country" } })}><option value="project">Full project</option><option value="country">Per country</option></Select></Field>
        <Field label="Project setup fee"><div className="flex gap-2"><Input aria-label="Project setup fee" inputMode="decimal" placeholder="No setup fee" value={setup.amount ?? ""} onChange={(e) => set({ setupFee: { ...setup, amount: digits(e.target.value) } })} />{cur("Currency of the setup fee", setup.currency, (v) => set({ setupFee: { amount: setup.amount ?? "", currency: v } }))}</div></Field>
        <Field label="Advance payment (% of the grand total)"><Input inputMode="decimal" placeholder="No advance" value={d.advancePercent ?? ""} onChange={(e) => set({ advancePercent: digits(e.target.value) })} /></Field>
      </div>
      <div><div className="mb-1 text-sm font-semibold">Tax by the client’s country</div><p className="mb-3 text-xs muted">Enter the rates that your accountant confirms. A country can have more than one row, for example CGST and SGST.</p>
        <div className="space-y-2">{d.taxes.map((t, i) => <div key={i} className="flex flex-wrap items-center gap-2"><div className="w-56"><One label="Country" clearable={false} options={COUNTRY_OPTIONS} value={t.country} onChange={(v) => tax(i, { country: v })} /></div><Input aria-label="Tax name" className="w-44" maxLength={60} placeholder="Tax name" value={t.label} onChange={(e) => tax(i, { label: e.target.value })} /><Input aria-label="Tax rate" className="w-24" inputMode="decimal" placeholder="Rate" value={t.rate} onChange={(e) => tax(i, { rate: digits(e.target.value) })} /><span className="text-sm muted">%</span><button type="button" aria-label="Remove tax" className="rounded p-1.5 muted hover:text-(--bad)" onClick={() => set({ taxes: d.taxes.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></button></div>)}</div>
        <Button className="mt-3" size="sm" variant="soft" icon={<Plus className="size-4" />} onClick={() => set({ taxes: [...d.taxes, { country: "", label: "", rate: "" }] })}>Add tax</Button></div>
    </section>
  );
}
/** When a change to a rate needs approval, and which rate card wins when several fit. */
function CostingRules({ v, onChange }: { v: CostLimits; onChange: (v: CostLimits) => void }) {
  const move = (i: number, by: number) => { const o = [...v.cardOrder]; [o[i], o[i + by]] = [o[i + by], o[i]]; onChange({ ...v, cardOrder: o }); };
  return (
    <section className="card space-y-5 p-6"><div><h3 className="font-bold">Costing with rate cards and vendors</h3><p className="text-xs muted">A bid that breaks one of these rules can only be sent after somebody approved it.</p></div>
      <div className="grid items-start gap-4 md:grid-cols-2"><Field label="A rate may be changed by hand by up to (%)" hint="Empty means no limit. Every change needs a reason."><Input inputMode="decimal" disabled={v.approveChanges} placeholder="No limit" value={v.maxRateChange ?? ""} onChange={(e) => onChange({ ...v, maxRateChange: digits(e.target.value) || null })} /></Field>
        <div className="flex items-center gap-3 text-sm md:pt-7"><Toggle checked={v.approveChanges} onChange={(x) => onChange({ ...v, approveChanges: x })} label="Approve every change by hand" /><span>Every change of a rate or quantity by hand needs approval</span></div></div>
      <div><div className="mb-1 text-sm font-semibold">Which rate card comes first</div><p className="mb-3 text-xs muted">When several cards fit a bid, the card that matches the first line wins, then the second, and so on.</p>
        <ol className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{v.cardOrder.map((k: CardCriterion, i) => <li key={k} className="flex items-center gap-2 rounded-xl border px-3 py-2 text-sm"><b className="w-5 tabular-nums muted">{i + 1}</b><span className="min-w-0 flex-1">{CARD_CRITERIA[k]}</span><button type="button" disabled={!i} aria-label={`Move ${CARD_CRITERIA[k]} up`} className="rounded-md p-1 hover:bg-(--surface-2) disabled:opacity-30" onClick={() => move(i, -1)}><ArrowUp className="size-4" /></button><button type="button" disabled={i === v.cardOrder.length - 1} aria-label={`Move ${CARD_CRITERIA[k]} down`} className="rounded-md p-1 hover:bg-(--surface-2) disabled:opacity-30" onClick={() => move(i, 1)}><ArrowDown className="size-4" /></button></li>)}</ol></div>
    </section>
  );
}
/** Empty boxes mean "not used"; tax rows without anything filled in are left out. */
const cleanDefaults = (d: QuoteDefaults): QuoteDefaults => ({ taxes: d.taxes.filter((t) => t.country || t.label || t.rate), pmf: d.pmf?.amount ? d.pmf : null, setupFee: d.setupFee?.amount ? d.setupFee : null, advancePercent: d.advancePercent || null });

export function BidSettings() {
  const { data, error, mutate } = useApi<S>("/ops/settings"); const [edit, setF] = useState<S | null>(null); const { act, busy } = useAct();
  if (error && !data) return <Failed e={error} />;
  if (!data) return <Skeleton className="h-96" />;
  const f = edit ?? data; const pol = f.approval; const setP = (p: Partial<ApprovalPolicy>) => setF({ ...f, approval: { ...pol, ...p } }); const num = (v: string) => (v === "" ? null : Number(v));
  const stage = (k: RfqStage, p: object) => setF({ ...f, stages: { ...f.stages, [k]: { ...f.stages[k], ...p } } });
  return (
    <div>
      <PageHeader title="Bidding rules" subtitle="Lifecycle, approval limits, fees and tax, categories and record sharing for every Admin and Member in your organisation." actions={<><Button variant="ghost" disabled={!edit} onClick={() => setF(null)}>Discard changes</Button><Button icon={<Save className="size-4" />} disabled={!edit} loading={!!busy} onClick={() => act("s", async () => { const { currency: _c, optionalStages: _o, allStages: _a, ...b } = f; await put("/ops/settings", { ...b, quoteDefaults: cleanDefaults(f.quoteDefaults), sharing: f.sharing.map(({ id, shareRecords }) => ({ id, shareRecords })) }); setF(null); await mutate(); }, "Bidding rules saved")}>Save</Button></>} />
      <div className="space-y-5">
        <section className="card space-y-4 p-6"><div><h3 className="font-bold">Approval of quotations</h3><p className="text-xs muted">Admins and Members never approve a quotation they submitted themselves.</p></div>
          <div className="grid gap-4 md:grid-cols-3"><Field label="When is approval needed?"><Select value={pol.mode} onChange={(e) => setP({ mode: e.target.value as ApprovalPolicy["mode"] })}><option value="ALWAYS">Always</option><option value="OVER_LIMIT">Only above a limit or with exceptions</option></Select></Field>
            {pol.mode === "OVER_LIMIT" && <Field label={`Approved automatically up to (${f.currency})`} hint="Low margin, missing cost and other exceptions always need a person"><Input type="number" min={0} value={pol.autoApproveUpTo ?? ""} onChange={(e) => setP({ autoApproveUpTo: num(e.target.value) })} /></Field>}
            <Field label={`Admins approve up to (${f.currency})`} hint="Higher amounts go to a Super Admin. Empty means no limit"><Input type="number" min={0} value={pol.adminLimit ?? ""} onChange={(e) => setP({ adminLimit: num(e.target.value) })} /></Field>
            <Field label="Remind Admins after (hours)"><Input type="number" min={1} max={720} value={f.approvalReminderHours} onChange={(e) => setF({ ...f, approvalReminderHours: Number(e.target.value) })} /></Field></div>
          <div className="flex items-center gap-3 text-sm"><Toggle checked={pol.requireCostSheet} onChange={(v) => setP({ requireCostSheet: v })} label="Require a cost sheet" /><span>A cost sheet must be filled in before a quotation can be submitted for approval</span></div>
          <div className="flex items-center gap-3 text-sm"><Toggle checked={pol.superApprovesOwn !== false} onChange={(v) => setP({ superApprovesOwn: v })} label="Super Admins approve their own quotations" /><span>A Super Admin can approve and send a quotation they prepared themselves, without a second person</span></div></section>
        <PriceRules d={f.quoteDefaults} currency={f.currency} onChange={(quoteDefaults) => setF({ ...f, quoteDefaults })} />
        <CostingRules v={f.costing} onChange={(costing) => setF({ ...f, costing })} />
        <section className="card overflow-x-auto"><div className="p-6 pb-3"><h3 className="font-bold">Bid stages</h3><p className="text-xs muted">Rename stages, switch optional ones off, and set how long a bid may stay in a stage before the owner and the Admins are alerted.</p></div><table className="tbl text-sm"><thead><tr><th>Stage</th><th>Your name for it</th><th>Used</th><th>Alert after (hours)</th></tr></thead><tbody>{f.allStages.map((k) => { const c = f.stages[k] ?? {}; const opt = f.optionalStages.includes(k); return <tr key={k}><td className="font-semibold">{RFQ_STAGE_LABELS[k]}</td><td><Input aria-label={`Name for ${RFQ_STAGE_LABELS[k]}`} className="h-9! min-w-44" maxLength={60} placeholder={RFQ_STAGE_LABELS[k]} value={c.label ?? ""} onChange={(e) => stage(k, { label: e.target.value })} /></td><td>{opt ? <Toggle checked={c.enabled !== false} onChange={(v) => stage(k, { enabled: v })} label={`Use ${RFQ_STAGE_LABELS[k]}`} /> : <span className="text-xs muted">Always</span>}</td><td><Input aria-label={`Hours for ${RFQ_STAGE_LABELS[k]}`} className="h-9! w-28" type="number" min={1} placeholder="No alert" value={c.slaHours ?? ""} onChange={(e) => stage(k, { slaHours: num(e.target.value) })} /></td></tr>; })}</tbody></table></section>
        <section className="card space-y-6 p-6"><List label="Project categories" hint="Used on bids, in filters and in assignment suggestions. The same list is in Master Data. Removing one keeps it on old bids." value={f.projectCategories} onChange={(v) => setF({ ...f, projectCategories: v })} /><List label="Departments" hint="Offered on people’s profiles and in filters." value={f.departments} onChange={(v) => setF({ ...f, departments: v })} /></section>
        <section className="card space-y-4 p-6"><Field label="Default capacity of one person (points)" hint="A medium bid is 1 point. Critical, high and near-deadline bids count for more." className="max-w-sm"><Input type="number" min={1} max={200} value={f.defaultCapacity} onChange={(e) => setF({ ...f, defaultCapacity: Number(e.target.value) })} /></Field></section>
        <section className="card p-6"><h3 className="font-bold">Record sharing in teams</h3><p className="mb-4 text-xs muted">Off: people in this team see only their own bids, the ones shared with them, and unassigned ones given to their team. On: they can also read each other’s. Changing a record always stays with its owner and team.</p>{!f.sharing.length ? <p className="text-sm muted">No teams yet.</p> : <ul className="divide-y">{f.sharing.map((w) => <li key={w.id} className="flex items-center justify-between py-3 text-sm"><b data-no-translate>{w.name}</b><Toggle checked={w.shareRecords} onChange={(v) => setF({ ...f, sharing: f.sharing.map((x) => (x.id === w.id ? { ...x, shareRecords: v } : x)) })} label={`Share records in ${w.name}`} /></li>)}</ul>}</section>
      </div>
    </div>
  );
}
