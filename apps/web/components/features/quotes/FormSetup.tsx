"use client";
import { useState } from "react";
import { Check, ChevronDown, SlidersHorizontal } from "lucide-react";
import { FORM_PRESETS, PRICE_WAYS, QUOTE_FIELDS, QUOTE_SECTIONS, STANDARD_FORM, STANDARD_REMINDERS, type FieldMode, type PriceWay, type QuoteFormSetup, type QuoteSection, type ReminderPlan, type ReminderStep } from "@sampbidx/core";
import { Button, Field, Input, Select, ToggleRow } from "@/components/ui";

const same = (a: QuoteFormSetup, b: QuoteFormSetup) => JSON.stringify([QUOTE_FIELDS.map((f) => a.fields[f.key]), [...a.ways].sort(), a.documents]) === JSON.stringify([QUOTE_FIELDS.map((f) => b.fields[f.key]), [...b.ways].sort(), b.documents]);
const MODES: [FieldMode, string][] = [["off", "Not asked"], ["optional", "Optional"], ["required", "Required"]];

/** What vendors fill in: a ready form, or every question by itself. */
export function FormSetup({ value, onChange, disabled }: { value: QuoteFormSetup; onChange: (v: QuoteFormSetup) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false); const now = FORM_PRESETS.find((p) => same(p.setup, value)); const way = (w: PriceWay) => { const ways = value.ways.includes(w) ? value.ways.filter((x) => x !== w) : [...value.ways, w]; if (ways.length) onChange({ ...value, ways }); };
  const mode = (label: string, v: FieldMode, on: (m: FieldMode) => void) => <Field label={label} icon={null}><Select disabled={disabled} value={v} onChange={(e) => on(e.target.value as FieldMode)}>{MODES.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Select></Field>;
  return (
    <div className="space-y-4">
      <div role="radiogroup" aria-label="Quotation form" className="grid gap-2 sm:grid-cols-3">{FORM_PRESETS.map((p) => <button key={p.key} type="button" role="radio" disabled={disabled} aria-checked={now?.key === p.key} className="vq-way" onClick={() => onChange(p.setup)}><span className="min-w-0 flex-1"><b className="block text-sm">{p.name}</b><span className="mt-0.5 block text-xs muted">{p.text}</span></span>{now?.key === p.key && <Check className="size-4 shrink-0 text-(--vq-2)" />}</button>)}</div>
      <Button size="sm" variant="soft" aria-expanded={open} icon={<SlidersHorizontal className="size-4" />} onClick={() => setOpen(!open)}>{now ? "Choose the questions yourself" : "Your own choice of questions"}<ChevronDown className={`size-3.5 transition-transform ${open ? "rotate-180" : ""}`} /></Button>
      {open && <div className="space-y-5 rounded-2xl border p-4">
        <fieldset disabled={disabled}><legend className="mb-2 text-sm font-extrabold">Ways to give a price</legend><div className="flex flex-wrap gap-x-6 gap-y-2">{(Object.keys(PRICE_WAYS) as PriceWay[]).map((w) => <label key={w} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.ways.includes(w)} onChange={() => way(w)} />{PRICE_WAYS[w]}</label>)}</div></fieldset>
        {(Object.keys(QUOTE_SECTIONS) as QuoteSection[]).map((s) => <section key={s}><h4 className="mb-2 text-sm font-extrabold">{QUOTE_SECTIONS[s]}</h4><div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 lg:grid-cols-4">{QUOTE_FIELDS.filter((f) => f.section === s).map((f) => <div key={f.key}>{mode(f.label, value.fields[f.key], (m) => onChange({ ...value, fields: { ...value.fields, [f.key]: m } }))}</div>)}</div></section>)}
        <div className="max-w-52">{mode("Documents", value.documents, (m) => onChange({ ...value, documents: m }))}</div>
      </div>}
    </div>
  );
}

export const planOf = (r: Partial<ReminderPlan> | undefined): ReminderPlan => ({ ...STANDARD_REMINDERS, ...(r && "on" in r ? r : {}) });
/** When vendors who have not answered get a reminder. */
export function Reminders({ value, onChange, disabled }: { value: ReminderPlan; onChange: (v: ReminderPlan) => void; disabled?: boolean }) {
  const after = value.steps.filter((s) => s.kind === "AFTER") as Extract<ReminderStep, { kind: "AFTER" }>[], before = value.steps.find((s) => s.kind === "BEFORE") as Extract<ReminderStep, { kind: "BEFORE" }> | undefined; const put = (a: (number | null)[], b: number | null) => onChange({ ...value, steps: [...a.filter((x): x is number => !!x).map((days) => ({ kind: "AFTER" as const, days: Math.min(60, days) })), ...(b ? [{ kind: "BEFORE" as const, hours: Math.min(336, b) }] : [])] });
  const n = (v: string) => { const x = Number(v.replace(/\D/g, "")); return x || null; }; const days = [after[0]?.days ?? null, after[1]?.days ?? null];
  return <div className="space-y-3"><ToggleRow disabled={disabled} label="Remind vendors who have not answered" checked={value.on} onChange={(on) => onChange({ ...value, on })} />{value.on && <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-3"><Field label="First, after days" icon={null}><Input disabled={disabled} inputMode="numeric" value={days[0] ?? ""} onChange={(e) => put([n(e.target.value), days[1]], before?.hours ?? null)} /></Field><Field label="Second, after days" icon={null}><Input disabled={disabled} inputMode="numeric" value={days[1] ?? ""} onChange={(e) => put([days[0], n(e.target.value)], before?.hours ?? null)} /></Field><Field label="Last, hours before the end" icon={null}><Input disabled={disabled} inputMode="numeric" value={before?.hours ?? ""} onChange={(e) => put(days, n(e.target.value))} /></Field></div>}<ToggleRow disabled={disabled} label="Tell me when the deadline has passed" checked={value.expiry} onChange={(expiry) => onChange({ ...value, expiry })} /></div>;
}
export { STANDARD_FORM };
