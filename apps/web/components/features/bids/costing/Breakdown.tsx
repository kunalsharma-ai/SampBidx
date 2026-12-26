"use client";
import { useState, type ReactNode } from "react";
import { AlertTriangle, ChevronDown, History, Info, Pencil, Plus, RotateCcw, Trash2 } from "lucide-react";
import { CARD_BASIS, COST_KINDS, COST_METHODS, countryByCode, EXPENSE_KINDS, MARKUP_TYPES, SCOPE_LABEL, type CostKind, type Expense, type MarkupType, type RateCardScope, type Scenario } from "@sampbidx/core";
import { Badge, Button, Field, Input, Modal, Select, Skeleton, Textarea, errorText } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { cx, fmtDateTime, fmtMoney, fmtNumber } from "@/lib/format";
import type { Calc, Costing, Difference, Part, Plan, Row, Version, View } from "./state";

export const digits = (v: string) => v.replace(/[^\d.]/g, "");
export const num = (v: string) => (v.trim() === "" || Number.isNaN(Number(v)) ? "0" : v);
const uid = () => Math.random().toString(36).slice(2, 10);
const rateText = (v: string, cur: string) => fmtMoney(v, cur);
export const Note = ({ tone = "info", children }: { tone?: "info" | "warn" | "bad"; children: ReactNode }) => (
  <div role={tone === "info" ? undefined : "alert"} className={cx("flex items-start gap-2.5 rounded-xl px-3.5 py-2.5 text-sm", tone === "bad" ? "bg-[color-mix(in_oklab,var(--bad)_10%,transparent)]" : tone === "warn" ? "bg-[color-mix(in_oklab,var(--warn)_14%,transparent)]" : "bg-(--surface-2)")}>
    {tone === "info" ? <Info className="mt-0.5 size-4 shrink-0 text-(--accent)" /> : <AlertTriangle className={cx("mt-0.5 size-4 shrink-0", tone === "bad" ? "text-(--bad)" : "text-(--warn)")} />}<div className="min-w-0 flex-1">{children}</div>
  </div>
);

/* ---------------------------------------------------------------- One line of the calculation and where it comes from */
function RowDetails({ r, part, cur, onCard }: { r: Row; part?: Part; cur: string; onCard?: (id: string | null) => void }) {
  const s = r.source; const best = part?.cards.find((c) => c.id === s.cardId); const eligible = part?.cards.filter((c) => c.hasRate) ?? [];
  const facts: [string, ReactNode][] = s.type === "CARD" ? [
    ["Rate card", <><span data-no-translate>{s.card}</span> <span className="muted">v{s.version}</span></>], ["Rate rule", s.rule], ["Country", r.country ? countryByCode(r.country)?.name ?? r.country : null], ["Methodology", r.methodology], ["Interview length", r.loi != null ? `${r.loi} min` : null], ["Incidence rate", r.ir != null ? `${r.ir}%` : null],
    ["Rate on the card", s.rate ? <span className="tabular-nums" data-no-translate>{rateText(s.rate, s.currency ?? cur)}</span> : null], ["Exchange rate", s.currency && s.currency !== cur ? `1 ${s.currency} = ${Number(s.fx).toFixed(4)} ${cur}` : null], ["The card holds", s.basis ? CARD_BASIS[s.basis] : null],
  ] : s.type === "VENDOR" ? [
    ["Vendor", s.vendor && <span data-no-translate>{s.vendor}</span>], ["Quotation", s.reference || (s.version ? `Version ${s.version}` : null)], ["Quoted service", s.description && <span data-no-translate>{s.description}</span>], ["Quoted rate", s.rate ? <span className="tabular-nums" data-no-translate>{rateText(s.rate, s.currency ?? cur)}</span> : null], ["Exchange rate", s.currency && s.currency !== cur ? `1 ${s.currency} = ${Number(s.fx).toFixed(4)} ${cur}` : null], ["Payment terms", s.paymentTerms && <span data-no-translate>{s.paymentTerms}</span>], ["Delivery", s.deliveryTimeline && <span data-no-translate>{s.deliveryTimeline}</span>],
  ] : [["Source", "Entered on this bid"], ["Reason", s.note && <span data-no-translate>{s.note}</span>]];
  return (
    <div className="space-y-3 rounded-xl border bg-(--surface-2) p-4 text-sm">
      <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2 xl:grid-cols-3">{facts.filter(([, v]) => v).map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs muted">{k}</dt><dd className="break-words font-semibold">{v}</dd></div>)}</dl>
      {r.rate && r.total && <p className="tabular-nums" data-no-translate>{fmtNumber(Number(r.quantity))} × {rateText(r.rate, cur)} = <b>{fmtMoney(r.total, cur)}</b></p>}
      {r.changed.map((a) => <p key={a.field} className="border-s-2 border-(--warn) ps-3 text-xs"><b>{a.field === "rate" ? "Rate changed by hand" : "Quantity changed by hand"}</b>: <span className="tabular-nums" data-no-translate>{a.original ?? "—"} → {a.value}{a.percent ? ` (${Number(a.percent) > 0 ? "+" : ""}${a.percent}%)` : ""}</span>. <span data-no-translate>{a.reason}</span>{a.by && <span className="muted" data-no-translate> · {a.by}{a.at ? `, ${fmtDateTime(a.at)}` : ""}</span>}{a.approval === "NEEDED" && <Badge tone="warn" className="ms-2">Needs approval</Badge>}</p>)}
      {best && <div><div className="mb-1 text-xs font-semibold muted">Why this rate card</div><ul className="flex flex-wrap gap-1.5">{best.reasons.filter((x) => x.state === "match").map((x) => <li key={x.criterion}><Badge tone="ok">{x.text}</Badge></li>)}{!best.reasons.some((x) => x.state === "match") && <li className="text-xs muted">{SCOPE_LABEL[best.scope as RateCardScope]}. It applies to everything.</li>}</ul></div>}
      {onCard && eligible.length > 1 && <Field label="Use another rate card for this line" className="max-w-md"><Select value={s.cardId ?? ""} onChange={(e) => onCard(e.target.value || null)}>{eligible.map((c) => <option key={c.id} value={c.id}>{`${c.name} v${c.version}`}</option>)}</Select></Field>}
    </div>
  );
}

/** Quantities, rates and totals. A click on a line shows the rule and the source behind it. */
export function RowsTable({ calc, parts, onEdit, onCard, title = "Calculation" }: { calc: Calc; parts?: Part[]; onEdit?: (r: Row, field: "rate" | "quantity") => void; onCard?: (key: string, id: string | null) => void; title?: string }) {
  const [open, setOpen] = useState<string | null>(null); const cur = calc.currency; const hidden = calc.rows.some((r) => r.rate === null);
  const pen = (r: Row, f: "rate" | "quantity") => onEdit && <button type="button" className="rounded p-1 muted hover:bg-(--surface-2) hover:text-(--accent)" aria-label={f === "rate" ? `Change the rate of ${r.label}` : `Change the quantity of ${r.label}`} title={f === "rate" ? "Change the rate" : "Change the quantity"} onClick={() => onEdit(r, f)}><Pencil className="size-3.5" /></button>;
  return (
    <section className="card overflow-hidden">
      <div className="border-b px-5 py-4"><h3 className="font-bold">{title}</h3><p className="text-xs muted">Open a line to see the rate, the rule and where they come from.</p></div>
      <div className="overflow-x-auto"><table className="tbl text-sm"><thead><tr><th>Item</th><th className="text-end!">Quantity</th>{!hidden && <><th className="text-end!">Rate</th><th className="text-end!">Total</th></>}</tr></thead>
        <tbody>{calc.rows.map((r) => { const on = open === r.key; return [
          <tr key={r.key}><td className="w-full"><button type="button" aria-expanded={on} className="flex items-start gap-2 text-start font-semibold hover:text-(--accent)" onClick={() => setOpen(on ? null : r.key)}><ChevronDown className={cx("mt-0.5 size-4 shrink-0 muted transition-transform", !on && "-rotate-90 rtl:rotate-90")} /><span data-no-translate>{r.label}</span></button>
            <div className="ms-6 mt-1 flex flex-wrap gap-1.5">{r.source.type === "CARD" && r.source.card && <Badge tone="info"><span data-no-translate>{r.source.card} v{r.source.version}</span></Badge>}{r.source.type === "VENDOR" && <Badge tone="info">{r.source.vendor ? <span data-no-translate>{r.source.vendor}</span> : "Vendor quotation"}</Badge>}{r.source.type === "HAND" && <Badge tone="warn">Entered by hand</Badge>}{r.source.estimated && <Badge tone="warn">Estimated rate</Badge>}{r.changed.length > 0 && <Badge tone="warn">Changed by hand</Badge>}</div></td>
            <td className="whitespace-nowrap text-end! tabular-nums"><span data-no-translate>{fmtNumber(Number(r.quantity))}</span>{pen(r, "quantity")}</td>
            {!hidden && <><td className="whitespace-nowrap text-end! tabular-nums"><span data-no-translate>{rateText(r.rate!, cur)}</span>{pen(r, "rate")}</td><td className="whitespace-nowrap text-end! font-semibold tabular-nums" data-no-translate>{fmtMoney(r.total, cur)}</td></>}</tr>,
          on && <tr key={`${r.key}-d`}><td colSpan={4}><RowDetails r={r} part={parts?.find((p) => p.key === r.key)} cur={cur} onCard={onCard && ((id) => onCard(r.key, id))} /></td></tr>]; })}
          {calc.charges.map((c) => <tr key={c.id}><td className="w-full"><span className="ms-6 font-medium" data-no-translate>{c.label}</span><div className="ms-6 text-xs muted" data-no-translate>{c.card}: {c.logic}</div></td><td /><td /><td className="whitespace-nowrap text-end! font-semibold tabular-nums" data-no-translate>{fmtMoney(c.amount, cur)}</td></tr>)}
        </tbody></table></div>
    </section>
  );
}

/** A rate or quantity changed by hand always has a reason; the original value stays visible. */
export function AdjustDialog({ row, field, cur, onClose, onSave, onReset }: { row: { label: string; rate: string | null; quantity: string; changed: Row["changed"] }; field: "rate" | "quantity"; cur: string; onClose: () => void; onSave: (value: string, reason: string) => void; onReset?: () => void }) {
  const old = row.changed.find((a) => a.field === field); const from = old?.original ?? (field === "rate" ? row.rate : row.quantity); const [v, setV] = useState(field === "rate" ? (row.rate ? String(Number(row.rate)) : "") : String(Number(row.quantity))); const [why, setWhy] = useState(old?.reason ?? ""); const diff = from && Number(from) && v ? ((Number(v) - Number(from)) / Number(from)) * 100 : null;
  return (
    <Modal open onClose={onClose} icon={Pencil} title={field === "rate" ? (from ? "Change the rate" : "Add a rate") : "Change the quantity"} text={row.label} footer={<>{old && onReset && <Button variant="ghost" icon={<RotateCcw className="size-4" />} onClick={onReset}>Back to the original</Button>}<Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!(Number(v) >= 0) || v === "" || why.trim().length < 3} onClick={() => onSave(v, why.trim())}>Use this value</Button></>}>
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">{from && <Field label="Original"><Input disabled value={field === "rate" ? rateText(from, cur) : fmtNumber(Number(from))} /></Field>}<Field label={field === "rate" ? `New rate (${cur})` : "New quantity"} required hint={diff !== null && Math.abs(diff) > 0.004 ? <span className="tabular-nums" data-no-translate>{diff > 0 ? "+" : ""}{diff.toFixed(1)}%</span> : undefined}><Input autoFocus inputMode="decimal" value={v} onChange={(e) => setV(digits(e.target.value))} /></Field></div>
        <Field label="Reason" required hint="Kept with your name in the history of this bid."><Textarea rows={2} value={why} onChange={(e) => setWhy(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

/* ---------------------------------------------------------------- Own expenses, profit and price */
const QUICK: CostKind[] = ["PROJECT_MANAGEMENT", "OPERATIONS", "RESOURCES", "DATA_PROCESSING", "TRAVEL", "OVERHEAD"];
export function PriceBuilder({ c }: { c: Costing }) {
  const { plan, change, now, s } = c; const calc = now?.calc; const cur = s!.currency; const r = s!.rights; const edit = c.can && r.markup && r.costs; if (!r.costs || !plan.markup) return null;
  const list = plan.expenses ?? []; const set = (e: Expense[]) => change({ expenses: e }); const one = (id: string, p: Partial<Expense>) => set(list.map((x) => (x.id === id ? { ...x, ...p } : x))); const markup = plan.markup; const left = QUICK.filter((k) => !list.some((x) => x.kind === k));
  const add = (kind: CostKind) => set([...list, { id: uid(), kind, label: COST_KINDS[kind], amount: "0" }]); const cell = "py-1.5! text-sm!"; const known = calc?.costKnown !== false;
  return (
    <section className="card overflow-hidden">
      <div className="border-b px-5 py-4"><h3 className="font-bold">Your expenses and profit</h3><p className="text-xs muted">Only for your team. The client never sees these figures.</p></div>
      <div className="space-y-5 p-5">
        <div className="space-y-2.5"><div className="text-[0.8rem] font-semibold">Internal expenses</div>
          {list.map((e) => <div key={e.id} className="flex flex-wrap items-center gap-2"><Select aria-label="Kind of expense" className={cx(cell, "w-48! max-w-full")} disabled={!edit} value={e.kind} onChange={(x) => { const k = x.target.value as CostKind; one(e.id, { kind: k, ...(e.label === COST_KINDS[e.kind] ? { label: COST_KINDS[k] } : {}) }); }}>{EXPENSE_KINDS.map((k) => <option key={k} value={k}>{COST_KINDS[k]}</option>)}</Select>
            <Input aria-label="Description" className={cx(cell, "min-w-36 flex-1")} disabled={!edit} value={e.label} onChange={(x) => one(e.id, { label: x.target.value })} /><Input aria-label="Amount" inputMode="decimal" className={cx(cell, "w-28!")} disabled={!edit} value={e.amount === "0" ? "" : e.amount} placeholder="0" onChange={(x) => one(e.id, { amount: num(digits(x.target.value)) })} />
            <Select aria-label="Amount or percent" className={cx(cell, "w-28!")} disabled={!edit} value={e.percent ? "p" : "a"} onChange={(x) => one(e.id, { percent: x.target.value === "p" })}><option value="a">{cur}</option><option value="p">% of base</option></Select>{edit && <button type="button" aria-label="Remove expense" title="Remove expense" className="muted hover:text-(--bad)" onClick={() => set(list.filter((x) => x.id !== e.id))}><Trash2 className="size-4" /></button>}</div>)}
          {!list.length && !edit && <p className="text-sm muted">None</p>}
          {edit && <div className="flex flex-wrap gap-1.5">{left.slice(0, 4).map((k) => <Button key={k} size="sm" variant="soft" icon={<Plus className="size-3.5" />} onClick={() => add(k)}>{COST_KINDS[k]}</Button>)}<Button size="sm" variant="ghost" icon={<Plus className="size-3.5" />} onClick={() => add("OTHER")}>Other</Button></div>}
        </div>
        <div className="grid gap-4 border-t pt-5 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <Field label="How the profit is added"><Select disabled={!edit} value={markup.type} onChange={(e) => change({ markup: { type: e.target.value as MarkupType, value: markup.value } })}>{(Object.keys(MARKUP_TYPES) as MarkupType[]).map((k) => <option key={k} value={k}>{MARKUP_TYPES[k]}</option>)}</Select></Field>
          <Field label={markup.type === "fixed" ? `Profit (${cur})` : "Profit (%)"}><Input inputMode="decimal" disabled={!edit} value={markup.value === "0" ? "" : markup.value} placeholder="0" onChange={(e) => change({ markup: { ...markup, value: num(digits(e.target.value)) } })} /></Field>
          <Field label="Contingency (%)" optional><Input inputMode="decimal" disabled={!edit} value={plan.contingencyPercent === "0" ? "" : plan.contingencyPercent ?? ""} placeholder="0" onChange={(e) => change({ contingencyPercent: num(digits(e.target.value)) })} /></Field>
        </div>
        {!known && <Note>Your rate card holds selling prices, so your own cost is not known. A profit entered here is added on top of the card price.</Note>}
        {known && calc && Number(calc.markup?.amount) === 0 && <Note tone="warn">No profit has been added yet. The price below is your cost.</Note>}
        {edit && calc && <Scenarios c={c} />}
      </div>
    </section>
  );
}

/** Other profits on the same costs, side by side. */
function Scenarios({ c }: { c: Costing }) {
  const { plan, change, now, s } = c; const list = plan.scenarios ?? []; const cur = s!.currency; const calc = now!.calc!; const markup = plan.markup!;
  const add = () => change({ scenarios: [...list, { id: uid(), name: `Option ${list.length + 1}`, markup } as Scenario] }); const one = (id: string, p: Partial<Scenario>) => change({ scenarios: list.map((x) => (x.id === id ? { ...x, ...p } : x)) });
  return (
    <details className="group border-t pt-4" open={list.length > 0 || undefined}><summary className="flex cursor-pointer select-none list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden"><ChevronDown className="size-4 muted transition-transform group-open:rotate-180" />Compare other prices<span className="font-normal muted">Optional</span></summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">{list.map((x) => { const r = now!.scenarios.find((y) => y.id === x.id); const on = x.markup.type === markup.type && x.markup.value === markup.value; return (
        <div key={x.id} className={cx("space-y-2.5 rounded-xl border p-3.5", on && "border-(--accent)!")}><div className="flex items-center gap-2"><Input aria-label="Name of this option" className="py-1.5! text-sm! font-semibold" value={x.name} onChange={(e) => one(x.id, { name: e.target.value || "Option" })} /><button type="button" aria-label="Remove this option" title="Remove this option" className="muted hover:text-(--bad)" onClick={() => change({ scenarios: list.filter((y) => y.id !== x.id) })}><Trash2 className="size-4" /></button></div>
          <div className="flex gap-2"><Select aria-label="How the profit is added" className="py-1.5! text-sm!" value={x.markup.type} onChange={(e) => one(x.id, { markup: { ...x.markup, type: e.target.value as MarkupType } })}><option value="markup">Markup %</option><option value="margin">Margin %</option><option value="fixed">{cur}</option></Select><Input aria-label="Profit" inputMode="decimal" className="w-24! py-1.5! text-sm!" value={x.markup.value === "0" ? "" : x.markup.value} placeholder="0" onChange={(e) => one(x.id, { markup: { ...x.markup, value: num(digits(e.target.value)) } })} /></div>
          {r ? <div className="flex items-end justify-between gap-2"><div><div className="text-lg font-extrabold tabular-nums" data-no-translate>{fmtMoney(r.price, cur)}</div>{calc.costKnown && r.margin && <div className="text-xs muted"><span>Margin</span> <span data-no-translate>{r.margin}%</span></div>}</div><Button size="sm" variant={on ? "ghost" : "soft"} disabled={on} onClick={() => change({ markup: x.markup })}>{on ? "In use" : "Use this"}</Button></div> : <Skeleton className="h-10" />}</div>); })}
        {list.length < 8 && <button type="button" onClick={add} className="grid min-h-28 place-items-center rounded-xl border border-dashed text-sm font-semibold muted transition hover:border-(--accent) hover:text-(--accent)"><span className="flex items-center gap-1.5"><Plus className="size-4" />Add an option</span></button>}
      </div>
    </details>
  );
}

/* ---------------------------------------------------------------- The sum */
export function Steps({ calc, method }: { calc: Calc; method: "MANUAL" | "VENDOR" }) {
  const cur = calc.currency; const row = (label: ReactNode, v: string | null, strong?: boolean, sub?: ReactNode) => v !== null && <div className={cx("flex items-baseline justify-between gap-3", strong && "border-t pt-2.5 font-bold")}><dt className="min-w-0">{label}{sub && <div className="text-xs font-normal muted">{sub}</div>}</dt><dd className="shrink-0 tabular-nums" data-no-translate>{fmtMoney(v, cur)}</dd></div>;
  return (
    <dl className="space-y-2.5 text-sm">
      {row(method === "VENDOR" ? "Vendor quotations" : "Rate card total", calc.base)}
      {calc.expenses.map((e) => <div key={e.id} className="flex items-baseline justify-between gap-3"><dt className="min-w-0 break-words" data-no-translate>{e.label}{e.percent && <span className="muted"> {e.amount}%</span>}</dt><dd className="shrink-0 tabular-nums" data-no-translate>{fmtMoney(e.total, cur)}</dd></div>)}
      {Number(calc.contingency) > 0 && row("Contingency", calc.contingency)}
      {calc.costKnown && calc.costBase !== null && row("Total cost", calc.costBase, true)}
      {calc.markup && (calc.costKnown || Number(calc.markup.amount) > 0) && row(<><span>Profit</span>{calc.markup.type !== "fixed" && <span className="font-normal muted" data-no-translate> {calc.markup.value}%</span>}</>, calc.markup.amount, false, calc.costKnown && calc.markup.margin && Number(calc.markup.amount) > 0 ? <><span>Margin</span> <span data-no-translate>{calc.markup.margin}%</span></> : null)}
      <div className="flex items-baseline justify-between gap-3 rounded-xl bg-(--surface-2) px-3 py-3"><dt className="font-bold">Price before tax</dt><dd className="text-xl font-extrabold tabular-nums text-(--accent)" data-no-translate>{fmtMoney(calc.price, cur)}</dd></div>
    </dl>
  );
}

/* ---------------------------------------------------------------- What changed, and the history */
export function DifferenceTable({ d, cur }: { d: Difference; cur: string }) {
  const sign = (v: string) => <span className={cx("tabular-nums font-semibold", Number(v) > 0 ? "text-(--warn)" : Number(v) < 0 && "text-(--ok)")} data-no-translate>{Number(v) > 0 ? "+" : ""}{fmtMoney(v, cur)}</span>;
  return (
    <div className="overflow-x-auto rounded-xl border"><table className="tbl text-sm"><thead><tr><th>Item</th><th className="text-end!">Now on the bid</th><th className="text-end!">With the newest card</th><th className="text-end!">Difference</th></tr></thead>
      <tbody>{d.rows.map((r) => <tr key={r.key}><td className="w-full" data-no-translate>{r.label}</td>{[r.before, r.after].map((x, i) => <td key={i} className="whitespace-nowrap text-end! tabular-nums" data-no-translate>{x ? <>{fmtMoney(x.total, cur)}<div className="text-xs muted">{fmtNumber(Number(x.quantity))} × {fmtMoney(x.rate, cur)}</div></> : "—"}</td>)}<td className="whitespace-nowrap text-end!">{sign(r.difference)}</td></tr>)}
        <tr className="font-bold"><td>Price before tax</td><td className="whitespace-nowrap text-end! tabular-nums" data-no-translate>{fmtMoney(d.price.before, cur)}</td><td className="whitespace-nowrap text-end! tabular-nums" data-no-translate>{fmtMoney(d.price.after, cur)}</td><td className="whitespace-nowrap text-end!">{sign(d.price.difference)}</td></tr></tbody></table></div>
  );
}

/** Every calculation this bid was priced with. They never change. */
export function HistoryList({ bidId, versions, applied }: { bidId: string; versions: Version[]; applied: number | null }) {
  const [open, setOpen] = useState<number | null>(null); if (!versions.length) return null;
  return (
    <details className="group card p-5"><summary className="flex cursor-pointer select-none list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden"><History className="size-4 text-(--accent)" />History of calculations<Badge>{String(versions.length)}</Badge><ChevronDown className="ms-auto size-4 muted transition-transform group-open:rotate-180" /></summary>
      <ul className="mt-3 divide-y">{versions.map((v) => <li key={v.number} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3 text-sm"><b data-no-translate>v{v.number}</b><span>{COST_METHODS[v.method]}</span>{applied === v.number && <Badge tone="ok">Used on the bid</Badge>}<span className="min-w-0 flex-1 text-xs muted" data-no-translate>{[v.by, fmtDateTime(v.at), v.reason].filter(Boolean).join(" · ")}</span><b className="tabular-nums" data-no-translate>{fmtMoney(v.price, v.currency)}</b><Button size="sm" variant="ghost" onClick={() => setOpen(v.number)}>View calculation details</Button></li>)}</ul>
      {open !== null && <VersionDetails bidId={bidId} number={open} onClose={() => setOpen(null)} />}
    </details>
  );
}
export function VersionDetails({ bidId, number, onClose }: { bidId: string; number: number; onClose: () => void }) {
  const { data: v, error } = useApi<Omit<View, "problems" | "parts" | "notices"> & { at: string; by: string | null; reason: string | null }>(`/bids/${bidId}/costing/versions/${number}`);
  return <Modal open wide onClose={onClose} icon={History} title={`Calculation v${number}`} text={v ? [COST_METHODS[v.method], v.by, fmtDateTime(v.at)].filter(Boolean).join(" · ") : undefined}>{error ? <Note tone="bad">{errorText(error)}</Note> : v?.calc ? <div className="space-y-5"><RowsTable calc={v.calc} /><div className="card p-5"><Steps calc={v.calc} method={v.method} /></div>{v.exceptions.map((x, i) => <Note key={i} tone="warn"><span data-no-translate>{x}</span></Note>)}{v.reason && <p className="text-sm"><b>Reason</b>: <span data-no-translate>{v.reason}</span></p>}</div> : <Skeleton className="h-72" />}</Modal>;
}
export type { Plan };
