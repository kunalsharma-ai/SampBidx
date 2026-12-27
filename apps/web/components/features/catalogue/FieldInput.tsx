"use client";
import { fieldProblem, optionsNow, type CatalogueEntry, type CatalogueFieldData } from "@sampbidx/core";
import { Field, Input, Textarea, ToggleRow } from "@/components/ui";
import { cx } from "@/lib/format";
import { FileList, One, Picker, UploadButton, opts, type FileMeta } from "../ops/bits";

const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const WIDE = ["textarea", "file", "daterange"];
/** One field of the catalogue, drawn from its type. `show` marks what is wrong, once somebody tried to go on. */
export function FieldInput({ e, values, onChange, show, disabled, className }: { e: CatalogueEntry; values: Record<string, unknown>; onChange: (v: unknown) => void; show?: boolean; disabled?: boolean; className?: string }) {
  const d = e.data as CatalogueFieldData; const v = values[e.key]; const wrong = show ? fieldProblem(e.name, d, v, values) : null; const list = optionsNow(d, values); const waits = !!d.dependsOn && !list.length;
  const p = { label: e.name, disabled: disabled || waits, placeholder: waits ? "Fill in the field above first" : "Choose" }; const r = (v ?? {}) as { from?: string; to?: string }; const files = (Array.isArray(v) ? v : []) as FileMeta[];
  const frame = { label: e.name, hint: e.description || d.hint, required: d.required, error: wrong ?? undefined, className: cx(WIDE.includes(d.type) && "sm:col-span-2", className) };
  // A label may only hold one control, so groups of them get a heading instead.
  if (["radio", "checkbox", "toggle", "file", "daterange"].includes(d.type)) return (
    <div role="group" aria-label={e.name} className={cx("min-w-0", frame.className)}>
      <div className="mb-1.5 text-[0.8rem] font-semibold leading-tight"><span data-no-translate={e.ownerTenantId ? true : undefined}>{e.name}</span>{d.required && <span className="fld-must ms-1" title="Required">*</span>}</div>
      {d.type === "radio" && <div className="flex flex-wrap gap-2">{list.map((o) => <label key={o} className="cat-chip cursor-pointer" data-on={v === o}><input type="radio" name={e.key} disabled={disabled} checked={v === o} onChange={() => onChange(o)} /><span>{o}</span></label>)}</div>}
      {d.type === "checkbox" && <label className="flex items-start gap-2 text-sm"><input type="checkbox" disabled={disabled} checked={v === true} onChange={(x) => onChange(x.target.checked)} /><span>{d.hint || e.name}</span></label>}
      {d.type === "toggle" && <ToggleRow label={v ? "Yes" : "No"} disabled={disabled} checked={v === true} onChange={onChange} />}
      {d.type === "daterange" && <div className="flex flex-wrap items-center gap-2"><Input aria-label={`${e.name}: from`} type="date" disabled={disabled} className="w-auto! flex-1" value={r.from ?? ""} max={r.to || undefined} onChange={(x) => onChange({ ...r, from: x.target.value })} /><span className="text-sm muted">to</span><Input aria-label={`${e.name}: to`} type="date" disabled={disabled} className="w-auto! flex-1" value={r.to ?? ""} min={r.from || undefined} onChange={(x) => onChange({ ...r, to: x.target.value })} /></div>}
      {d.type === "file" && <div className="space-y-2">{!disabled && <UploadButton scope="rfq" onDone={(x) => onChange([...files, ...x.map(({ id, name, mime, size }) => ({ id, name, mime, size }))])} />}<FileList files={files} onRemove={disabled ? undefined : (id) => onChange(files.filter((x) => x.id !== id))} /></div>}
      {wrong ? <p role="alert" className="mt-1.5 text-xs font-medium text-(--bad)">{wrong}</p> : d.type !== "checkbox" && frame.hint && <p className="mt-1.5 text-xs muted">{frame.hint}</p>}
    </div>);
  return (
    <Field {...frame}>
      {d.type === "multiselect" ? <Picker {...p} multiple options={opts(list)} value={Array.isArray(v) ? v.map(String) : []} onChange={onChange} /> : ["select", "search", "dependent"].includes(d.type) ? <One {...p} options={opts(list)} value={str(v)} onChange={onChange} />
        : d.type === "textarea" ? <Textarea className="min-h-20" maxLength={5000} disabled={disabled} value={str(v)} onChange={(x) => onChange(x.target.value)} />
          : d.type === "number" || d.type === "currency" ? <Input inputMode="decimal" disabled={disabled} value={str(v)} onChange={(x) => { const t = x.target.value.replace(/[^\d.]/g, ""); onChange(t === "" || d.type === "currency" || t.endsWith(".") ? t : Number(t)); }} />
            : <Input type={d.type === "date" ? "date" : "text"} maxLength={500} disabled={disabled} value={str(v)} onChange={(x) => onChange(x.target.value)} />}
    </Field>);
}
