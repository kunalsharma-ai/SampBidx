"use client";
import { useState } from "react";
import { ArrowDown, ArrowRight, ArrowUp, Filter, Plus, Scale, SlidersHorizontal, Trash2 } from "lucide-react";
import { CARD_BASIS, cardRuleProblems, COMPLEXITY, RULE_PER, type CardBasis, type CardMatch, type CardRule } from "@sampbidx/core";
import { Badge, Button, Empty, Field, FormSection, Input, Modal, Select, Skeleton, errorText } from "@/components/ui";
import { put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { MasterMany } from "../MasterPick";
import { COUNTRY_OPTIONS, Picker, opts, useAct } from "../ops/bits";
import { ActionBar } from "@/components/ui/ActionBar";

type Range = { min?: number | null; max?: number | null } | null | undefined;
const digits = (v: string) => v.replace(/[^\d.]/g, "").replace(/(\..*)\./g, "$1");
const n = (v: string) => (v === "" ? null : Number(v));
const many = (v: string) => v.split(",").map((x) => x.trim()).filter(Boolean);
/** From and to, both optional. */
function RangeField({ label, value, disabled, onChange }: { label: string; value: Range; disabled?: boolean; onChange: (r: Range) => void }) {
  const set = (k: "min" | "max", v: string) => { const r = { ...value, [k]: n(digits(v)) }; onChange(r.min == null && r.max == null ? null : r); };
  return <Field label={label}><div className="flex items-center gap-2"><Input aria-label={`${label}, from`} placeholder="From" disabled={disabled} inputMode="decimal" value={value?.min ?? ""} onChange={(e) => set("min", e.target.value)} /><span aria-hidden className="muted">–</span><Input aria-label={`${label}, to`} placeholder="To" disabled={disabled} inputMode="decimal" value={value?.max ?? ""} onChange={(e) => set("max", e.target.value)} /></div></Field>;
}

export type RuledCard = { id: string; currency: string; status: string; basis: CardBasis; match: CardMatch; rules: CardRule[]; priority: number; canEdit: boolean; kind: "CLIENT" | "VENDOR" };
/** What the prices are, when the card is used, and what comes on top of its prices. */
export function RulesPanel({ c, onSaved }: { c: RuledCard; onSaved: () => void }) {
  const [f, setF] = useState<{ basis: CardBasis; match: CardMatch; rules: CardRule[]; priority: string } | null>(null); const { act, busy } = useAct(); const { data: teams } = useApi<{ id: string; name: string }[]>("/org/teams");
  const v = f ?? { basis: c.basis, match: c.match ?? {}, rules: c.rules ?? [], priority: String(c.priority ?? 0) }; const off = !c.canEdit;
  const set = (p: Partial<typeof v>) => setF({ ...v, ...p }); const match = (p: CardMatch) => set({ match: { ...v.match, ...p } }); const rule = (i: number, p: Partial<CardRule>) => set({ rules: v.rules.map((r, k) => (k === i ? { ...r, ...p } : r)) });
  const problems = f ? cardRuleProblems(v.rules) : [];
  const save = () => act("s", async () => {
    const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
    // Only what changed is sent: the order between cards needs no new version.
    await put(`/rate-cards/${c.id}`, { ...(v.basis !== c.basis ? { basis: v.basis } : {}), ...(same(v.match, c.match) ? {} : { match: v.match }), ...(same(v.rules, c.rules) ? {} : { rules: v.rules }), ...(Number(v.priority) !== c.priority ? { priority: Number(v.priority) } : {}) });
    setF(null); onSaved();
  }, "Saved");
  return (
    <div className="space-y-5">
      {c.kind === "CLIENT" && <FormSection title="What the prices are" text="Decides whether a profit is added on the bid" icon={Scale} tone="company" cols={2}>
        <Field label="Prices on this card"><Select disabled={off} value={v.basis} onChange={(e) => set({ basis: e.target.value as CardBasis })}>{Object.entries(CARD_BASIS).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Select></Field>
        <Field label="Priority" hint="0 to 100. When two cards fit a bid equally well, the higher number is used."><Input disabled={off} inputMode="numeric" value={v.priority} onChange={(e) => set({ priority: String(Math.min(100, Number(e.target.value.replace(/\D/g, "")) || 0)) })} /></Field>
      </FormSection>}
      <FormSection title="Use this card only for" text="Empty means any. A bid that does not fit never gets these prices." icon={Filter} tone="skills" cols={3}>
        <Field label="Countries"><Picker label="Countries" multiple disabled={off} placeholder="Any country" options={COUNTRY_OPTIONS} value={v.match.countries ?? []} onChange={(countries) => match({ countries })} /></Field>
        <Field label="Methodologies"><MasterMany list="methodologies" label="Methodologies" disabled={off} placeholder="Any" value={(v.match.methodologies ?? []).join(", ")} onChange={(x) => match({ methodologies: many(x) })} /></Field>
        <Field label="Industries"><MasterMany list="industries" label="Industries" disabled={off} placeholder="Any" value={(v.match.industries ?? []).join(", ")} onChange={(x) => match({ industries: many(x) })} /></Field>
        <Field label="Client categories"><MasterMany list="businessCategories" label="Client categories" disabled={off} placeholder="Any" value={(v.match.clientCategories ?? []).join(", ")} onChange={(x) => match({ clientCategories: many(x) })} /></Field>
        <Field label="Project types"><MasterMany list="projectCategories" label="Project types" disabled={off} placeholder="Any" value={(v.match.projectTypes ?? []).join(", ")} onChange={(x) => match({ projectTypes: many(x) })} /></Field>
        <Field label="Business units"><Picker label="Business units" multiple disabled={off} placeholder="Any team" options={opts([...new Set([...(teams ?? []).map((t) => t.name), ...(v.match.businessUnits ?? [])])])} value={v.match.businessUnits ?? []} onChange={(businessUnits) => match({ businessUnits })} /></Field>
        <RangeField label="Interview length (minutes)" disabled={off} value={v.match.loi} onChange={(loi) => match({ loi })} /><RangeField label="Incidence rate (%)" disabled={off} value={v.match.ir} onChange={(ir) => match({ ir })} /><RangeField label="Sample size" disabled={off} value={v.match.sample} onChange={(sample) => match({ sample })} />
      </FormSection>
      {c.kind === "CLIENT" && <FormSection title="Charges and discounts" text="Added to the prices by themselves, for example setup, volume discount or a complexity surcharge" icon={SlidersHorizontal} tone="money" cols={1}>
        {!v.rules.length && <p className="text-sm muted">None yet. The minimum charge is under Terms and validity.</p>}
        <ul className="space-y-3">{v.rules.map((r, i) => (
          <li key={r.id} className="rounded-xl border p-4"><div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.4fr)_9rem_8rem_minmax(0,1.2fr)_auto]">
            <Field label="Name"><Input disabled={off} maxLength={120} placeholder="e.g. Volume discount" value={r.label} onChange={(e) => rule(i, { label: e.target.value })} /></Field>
            <Field label="Kind"><Select disabled={off} value={r.kind} onChange={(e) => rule(i, { kind: e.target.value as CardRule["kind"] })}><option value="CHARGE">Charge</option><option value="DISCOUNT">Discount</option></Select></Field>
            <Field label={r.per === "PERCENT" ? "Percent" : `Amount (${c.currency})`}><Input disabled={off} inputMode="decimal" value={r.amount} onChange={(e) => rule(i, { amount: digits(e.target.value) })} /></Field>
            <Field label="Counted"><Select disabled={off} value={r.per} onChange={(e) => rule(i, { per: e.target.value as CardRule["per"] })}>{Object.entries(RULE_PER).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Select></Field>
            {!off && <button type="button" aria-label={`Remove ${r.label || `rule ${i + 1}`}`} className="self-end p-2.5 muted hover:text-(--bad)" onClick={() => set({ rules: v.rules.filter((_, k) => k !== i) })}><Trash2 className="size-4" /></button>}</div>
            <details className="mt-3" open={!!(r.countries?.length || r.loi || r.ir || r.qty || r.complexity) || undefined}><summary className="cursor-pointer select-none text-xs font-semibold muted">Only when</summary><div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
              <Field label="Countries"><Picker label="Countries" multiple disabled={off} placeholder="Any country" options={COUNTRY_OPTIONS} value={r.countries ?? []} onChange={(countries) => rule(i, { countries })} /></Field>
              <RangeField label="Quantity" disabled={off} value={r.qty} onChange={(qty) => rule(i, { qty })} /><RangeField label="LOI (minutes)" disabled={off} value={r.loi} onChange={(loi) => rule(i, { loi })} /><RangeField label="IR (%)" disabled={off} value={r.ir} onChange={(ir) => rule(i, { ir })} />
              <Field label="Complexity"><Select disabled={off} value={r.complexity ?? ""} onChange={(e) => rule(i, { complexity: (e.target.value || null) as CardRule["complexity"] })}><option value="">Any</option>{Object.entries(COMPLEXITY).map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Select></Field></div></details></li>))}</ul>
        {!off && <div><Button size="sm" variant="soft" icon={<Plus className="size-3.5" />} onClick={() => set({ rules: [...v.rules, { id: `r${Date.now()}`, label: "", kind: "CHARGE", per: "UNIT", amount: "" }] })}>Add a charge or discount</Button></div>}
      </FormSection>}
      {f && <ActionBar className="text-sm"><span className="min-w-0 flex-1 text-xs muted">{problems[0] ?? (c.status === "APPROVED" ? "Saving starts a new draft. The approved version stays in use until you approve it. A new priority counts at once." : "Unsaved changes")}</span><Button size="sm" variant="ghost" onClick={() => setF(null)}>Discard</Button><Button size="sm" disabled={problems.length > 0} loading={!!busy} onClick={save}>Save rules</Button></ActionBar>}
    </div>
  );
}

type Diff = { from: number; to: number; changes: number; rows: { what: string; before: string | null; after: string | null; percent: number | null }[] };
/** Two versions side by side: only what is different. */
export function CompareVersions({ id, versions, current, currency, from, onClose }: { id: string; versions: number[]; /** The draft being edited, when there is one */ current: number | null; currency: string; from: number; onClose: () => void }) {
  const list = current !== null && !versions.includes(current) ? [...versions, current] : versions; const [a, setA] = useState(from); const [b, setB] = useState(list.at(-1) === from ? list.at(-2) ?? from : list.at(-1)!);
  const ask = (v: number) => (versions.includes(v) ? v : 0); const { data, error } = useApi<Diff>(a === b ? null : `/rate-cards/${id}/compare?from=${ask(a)}&to=${ask(b)}`);
  const pick = (label: string, v: number, set: (n: number) => void) => <div className="w-44"><Select aria-label={label} value={String(v)} onChange={(e) => set(Number(e.target.value))}>{list.map((x) => <option key={x} value={String(x)}>{versions.includes(x) ? `Version ${x}` : `Version ${x} (draft)`}</option>)}</Select></div>;
  return (
    <Modal open wide onClose={onClose} title="Compare versions" footer={<Button variant="ghost" onClick={onClose}>Close</Button>}>
      <div className="space-y-4"><div className="flex flex-wrap items-center gap-3">{pick("First version", a, setA)}<ArrowRight className="size-4 muted" />{pick("Second version", b, setB)}{data && a !== b && <Badge tone={data.changes ? "info" : "ok"}>{data.changes} differences</Badge>}</div>
        {a === b ? <p className="text-sm muted">Choose two different versions.</p> : error ? <p className="text-sm text-(--bad)">{errorText(error)}</p> : !data ? <Skeleton className="h-40" /> : !data.rows.length ? <Empty title="No difference" text="Both versions have the same prices, charges and discounts." /> : (
          <div className="max-h-[55vh] overflow-auto rounded-xl border"><table className="tbl text-sm"><thead><tr><th>Price</th><th>Version {data.from}</th><th>Version {data.to}</th><th>Change</th></tr></thead><tbody>{data.rows.map((r) => (
            <tr key={r.what}><td data-no-translate>{r.what}</td><td className="whitespace-nowrap tabular-nums">{r.before ?? <span className="muted">Not there</span>}</td><td className="whitespace-nowrap font-semibold tabular-nums">{r.after ?? <span className="font-normal muted">Removed</span>}</td>
              <td className="whitespace-nowrap">{r.percent === null ? <Badge tone={r.before === null ? "info" : "warn"}>{r.before === null ? "New" : r.after === null ? "Removed" : "Changed"}</Badge> : <span className="inline-flex items-center gap-1 tabular-nums">{r.percent > 0 ? <ArrowUp className="size-3.5" /> : <ArrowDown className="size-3.5" />}{Math.abs(r.percent)}%</span>}</td></tr>))}</tbody></table></div>)}
        <p className="text-xs muted">Prices are in {currency}. Bids keep the version they were priced with.</p></div>
    </Modal>
  );
}
