"use client";
import { useEffect, useState } from "react";
import { ListPlus } from "lucide-react";
import type { CustomFieldDef, CustomRecord } from "@sampbidx/core";
import { Button, CardTitle, Field, FormSection, Input, Select, Textarea, errorText, useToast } from "@/components/ui";
import { patch } from "@/lib/api";
import { useApi, useMe } from "@/lib/hooks";
import { fmtDay } from "@/lib/format";

export type ExtraValues = Record<string, string>;
const KIND: Record<CustomRecord, "company" | "bid" | "contact"> = { client: "company", vendor: "company", bid: "bid", contact: "contact" };

/**
 * Fields the Console Admin added to a kind of record, for a form that saves it. Hand `body` over with the request; the
 * server checks and stores the values. Without such fields nothing is shown and nothing is sent.
 */
export function useExtraFields(record: CustomRecord, id?: string | null) {
  const { data: me } = useMe(); const fields = (me?.extraFields ?? []).filter((f) => f.record === record);
  const { data } = useApi<(CustomFieldDef & { value: string | null })[]>(id && fields.length ? `/extra-fields/${KIND[record]}/${id}` : null);
  const [typed, setTyped] = useState<ExtraValues>({}); useEffect(() => { setTyped({}); }, [id]);
  const values: ExtraValues = { ...Object.fromEntries((data ?? []).map((f) => [f.id, f.value ?? ""])), ...typed };
  const missing = fields.find((f) => f.required && !values[f.id]?.trim());
  return { fields, values, set: (key: string, v: string) => setTyped((t) => ({ ...t, [key]: v })), missing: missing ? `${missing.label} is needed` : null, body: fields.length ? { extraFields: id ? typed : values } : {} };
}
type Extra = ReturnType<typeof useExtraFields>;

/** The inputs alone, for a form that has its own grid. */
export function ExtraInputs({ x }: { x: Extra }) {
  return <>{x.fields.map((f) => { const v = x.values[f.id] ?? "", set = (s: string) => x.set(f.id, s); return (
    <Field key={f.id} label={f.label} hint={f.hint ?? undefined} required={f.required} optional={!f.required} className={f.type === "long" ? "col-span-full" : undefined}>
      {f.type === "long" ? <Textarea value={v} maxLength={5000} onChange={(e) => set(e.target.value)} />
        : f.type === "choice" ? <Select value={v} onChange={(e) => set(e.target.value)}><option value="">Choose</option>{f.options.map((o) => <option key={o} data-no-translate>{o}</option>)}</Select>
        : f.type === "check" ? <Select value={v} onChange={(e) => set(e.target.value)}><option value="">Choose</option><option value="true">Yes</option><option value="false">No</option></Select>
        : <Input type={f.type === "date" ? "date" : "text"} inputMode={f.type === "number" ? "decimal" : undefined} value={v} maxLength={500} onChange={(e) => set(e.target.value)} />}
    </Field>); })}</>;
}
/** The same as a section of a form. */
export const ExtraSection = ({ x }: { x: Extra }) => (x.fields.length ? <FormSection title="Additional details" icon={ListPlus} tone="rules"><ExtraInputs x={x} /></FormSection> : null);

/** The added fields on the page of a record, changed in place. `path` takes them with PATCH. */
export function ExtraCard({ record, id, path, editable, onSaved }: { record: CustomRecord; id: string; path: string; editable: boolean; onSaved?: () => unknown }) {
  const x = useExtraFields(record, id); const toast = useToast(); const [busy, setBusy] = useState(false); if (!x.fields.length) return null; const changed = Object.keys(x.body.extraFields ?? {}).length > 0;
  const save = async () => { setBusy(true); try { await patch(path, x.body); await onSaved?.(); toast({ tone: "ok", text: "Saved" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); };
  return <div className="card p-5"><CardTitle className="mb-4">Additional details</CardTitle>{editable ? <><div className="grid gap-4 sm:grid-cols-2"><ExtraInputs x={x} /></div><div className="mt-4 flex justify-end"><Button size="sm" disabled={!changed} loading={busy} onClick={save}>Save</Button></div></> : <ExtraDetails record={record} id={id} />}</div>;
}

/** What was filled in, on the page of a record. */
export function ExtraDetails({ record, id, className }: { record: CustomRecord; id: string; className?: string }) {
  const { fields, values } = useExtraFields(record, id); const filled = fields.filter((f) => values[f.id]); if (!filled.length) return null;
  const show = (f: CustomFieldDef) => { const v = values[f.id]; return f.type === "check" ? (v === "true" ? "Yes" : "No") : f.type === "date" ? fmtDay(v) : v; };
  return <dl className={className ?? "grid gap-3 text-sm sm:grid-cols-2"}>{filled.map((f) => <div key={f.id} className="min-w-0"><dt className="text-xs font-semibold muted">{f.label}</dt><dd className="break-words font-semibold" data-no-translate>{show(f)}</dd></div>)}</dl>;
}
