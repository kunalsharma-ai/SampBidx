"use client";
import { useMemo, useState } from "react";
import { ArrowRight, Eye, Plus, SlidersHorizontal, TriangleAlert } from "lucide-react";
import { COUNTRIES, type MapRule, type MapRules, type ValueKind } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, Select, Skeleton, Textarea, ToggleRow, errorText } from "@/components/ui";
import { post, put } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { useApi } from "@/lib/hooks";
import { useAction } from "@/components/features/hub/shared";
import { Head } from "./kit";

export interface MapPath { path: string; label: string; example?: string; suggested: string | null }
export interface MapTarget { key: string; label: string; kind: ValueKind; always?: boolean; /** Several answers are put together instead of the first one winning */ joins?: boolean }
export interface PreviewResult { from: string | null; fields: { key: string; label: string; value: string }[]; extra: { path: string; label: string; value: string }[]; problems: { field?: string; message: string; blocking: boolean }[] }
const OWN = "_extra";
const count = (r: MapRule | undefined) => (r ? [r.required, r.default, r.dates, r.phoneCountry, r.values && Object.keys(r.values).length].filter(Boolean).length : 0);

/** Field by field: where it goes, what happens to it on the way, and what the last record would look like. */
export function MappingEditor({ title, text, paths, targets, start, save, preview }: {
  title: string; text: string; paths: MapPath[]; targets: MapTarget[]; start: { map: Record<string, string>; rules: MapRules };
  save: (v: { map: Record<string, string>; rules: MapRules }) => Promise<unknown>; preview: (v: { map: Record<string, string>; rules: MapRules }) => Promise<PreviewResult>;
}) {
  const [map, setMap] = useState(start.map), [rules, setRules] = useState<MapRules>(start.rules), [edit, setEdit] = useState<MapTarget | null>(null), [seen, setSeen] = useState<PreviewResult | null>(null), [q, setQ] = useState(""), [add, setAdd] = useState("");
  const { busy, run } = useAction();
  const rows = useMemo(() => [...paths, ...Object.keys(map).filter((k) => !paths.some((p) => p.path === k)).map((k) => ({ path: k, label: k, example: "", suggested: null }))], [paths, map]);
  const goes = (r: MapPath) => map[r.path] ?? r.suggested ?? OWN, own = (v: string) => v === OWN || v.startsWith(`${OWN}:`), dirty = JSON.stringify([map, rules]) !== JSON.stringify([start.map, start.rules]);
  const used = new Map<string, number>(); for (const r of rows) { const g = goes(r); if (!own(g)) used.set(g, (used.get(g) ?? 0) + 1); }
  const set = (path: string, v: string, suggested: string | null) => setMap((m) => { const n = { ...m }; if (v === (suggested ?? OWN)) delete n[path]; else n[path] = v; return n; });
  const missing = targets.filter((t) => (t.always || rules[t.key]?.required) && !used.has(t.key) && !rules[t.key]?.default), list = rows.filter((r) => !q || `${r.path} ${r.label}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <section className="card space-y-4 p-5">
      <Head icon={<SlidersHorizontal className="size-5" />} title={title} text={text} actions={<><Button size="sm" variant="soft" loading={busy === "preview"} icon={<Eye className="size-4" />} onClick={() => run("preview", async () => setSeen(await preview({ map, rules })))}>Preview</Button><Button size="sm" disabled={!dirty} loading={busy === "save"} onClick={() => run("save", () => save({ map, rules }), "Mapping saved. It applies to records that arrive from now on.")}>Save mapping</Button></>} />
      {missing.length > 0 && <p className="flex items-start gap-2 rounded-(--radius-sm) bg-(--surface-2) p-3 text-sm"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-(--warn)" /><span><b>Nothing fills:</b> {missing.map((t) => t.label).join(", ")}</span></p>}
      {rows.length > 12 && <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a field" aria-label="Search a field" className="max-w-sm" />}
      <div className="scroll-thin max-h-[34rem] divide-y overflow-y-auto rounded-(--radius-sm) border">
        {list.map((r) => { const g = goes(r), t = targets.find((x) => x.key === g), n = count(rules[g]); return (
          <div key={r.path} className="grid items-center gap-x-3 gap-y-2 p-3 text-sm md:grid-cols-[minmax(0,1fr)_1.25rem_minmax(0,1.1fr)_auto]">
            <div className="min-w-0"><div className="truncate font-semibold" data-no-translate>{r.label}</div><code className="block truncate text-xs muted" title={r.path}>{r.path}</code>{r.example && <div className="truncate text-xs muted" data-no-translate>{r.example}</div>}</div>
            <ArrowRight className="hidden size-4 muted md:block" aria-hidden />
            <div className="min-w-0 space-y-2"><Select aria-label={r.path} value={own(g) ? OWN : g} onChange={(e) => set(r.path, e.target.value, r.suggested)}><option value={OWN}>Additional information (kept as it is)</option>{targets.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}</Select>
              {own(g) && map[r.path] !== undefined && <Input aria-label="Name shown in SampBidx" placeholder="Name shown in SampBidx (optional)" value={g.slice(OWN.length + 1)} onChange={(e) => setMap({ ...map, [r.path]: e.target.value ? `${OWN}:${e.target.value.slice(0, 90)}` : OWN })} />}
              {!own(g) && (used.get(g) ?? 0) > 1 && (t?.joins ? <p className="text-xs muted">Another field goes here too. Both answers are put together.</p> : <p className="text-xs text-(--warn)">Another field goes here too. The first one with a value wins, the other is kept as additional information.</p>)}</div>
            <div className="flex items-center gap-2 md:justify-end">{own(g) ? map[r.path] === undefined && <Button size="sm" variant="ghost" onClick={() => setMap({ ...map, [r.path]: OWN })}>Rename</Button> : t && <Button size="sm" variant={n ? "soft" : "ghost"} icon={<SlidersHorizontal className="size-3.5" />} onClick={() => setEdit(t)}>{n ? `Rules (${n})` : "Rules"}</Button>}</div>
          </div>); })}
        {!list.length && <p className="p-6 text-center text-sm muted">{rows.length ? "No field matches your search." : "The fields are listed here after the first record arrives. You can also add one by its path now."}</p>}
      </div>
      <form className="flex flex-wrap items-end gap-2" onSubmit={(e) => { e.preventDefault(); const p = add.trim(); if (p) { setMap({ ...map, [p]: OWN }); setAdd(""); } }}><Field label="Add a field by its path" className="min-w-52 flex-1"><Input value={add} placeholder="client.region" onChange={(e) => setAdd(e.target.value)} /></Field><Button type="submit" variant="soft" icon={<Plus className="size-4" />} disabled={!add.trim() || rows.some((r) => r.path === add.trim())}>Add</Button></form>
      {edit && <RuleDialog target={edit} rule={rules[edit.key] ?? {}} onClose={() => setEdit(null)} onSave={(r) => { const n = { ...rules }; if (count(r)) n[edit.key] = r; else delete n[edit.key]; setRules(n); setEdit(null); }} />}
      <Modal open={!!seen} onClose={() => setSeen(null)} title="Preview" wide footer={<Button variant="soft" onClick={() => setSeen(null)}>Close</Button>}>{seen && <Preview r={seen} />}</Modal>
    </section>
  );
}

function RuleDialog({ target: t, rule, onClose, onSave }: { target: MapTarget; rule: MapRule; onClose: () => void; onSave: (r: MapRule) => void }) {
  const [r, setR] = useState<MapRule>(rule), [values, setValues] = useState(Object.entries(rule.values ?? {}).map(([a, b]) => `${a} = ${b}`).join("\n"));
  const done = () => { const v = Object.fromEntries(values.split("\n").map((l) => l.split("=")).filter((p) => p.length > 1 && p[0].trim() && p.slice(1).join("=").trim()).map((p) => [p[0].trim(), p.slice(1).join("=").trim()])); onSave({ ...(r.required ? { required: true } : {}), ...(r.default?.trim() ? { default: r.default.trim() } : {}), ...(r.dates ? { dates: r.dates } : {}), ...(r.phoneCountry ? { phoneCountry: r.phoneCountry } : {}), ...(Object.keys(v).length ? { values: v } : {}) }); };
  return (
    <Modal open onClose={onClose} title={<span><span>Rules for</span> {t.label}</span>} footer={<><Button variant="soft" onClick={onClose}>Cancel</Button><Button onClick={done}>Apply</Button></>}>
      <div className="space-y-4">
        <ToggleRow checked={!!r.required} onChange={(v) => setR({ ...r, required: v })} label="This field must be filled" />
        <Field label="If nothing arrives, use"><Input value={r.default ?? ""} onChange={(e) => setR({ ...r, default: e.target.value })} /></Field>
        {t.kind === "date" && <Field label="How dates are written" hint="Dates that start with the year are always understood."><Select value={r.dates ?? ""} onChange={(e) => setR({ ...r, dates: (e.target.value || undefined) as MapRule["dates"] })}><option value="">Year first (2027-01-31)</option><option value="DMY">Day first (31/01/2027)</option><option value="MDY">Month first (01/31/2027)</option></Select></Field>}
        {t.kind === "phone" && <Field label="Country for numbers without a country code"><Select value={r.phoneCountry ?? ""} onChange={(e) => setR({ ...r, phoneCountry: e.target.value || undefined })}><option value="">Leave the number as it is</option>{COUNTRIES.map((c) => <option key={c.code} value={c.code}>{c.name}</option>)}</Select></Field>}
        <Field label="Replace values" hint="One per line: the word that arrives = the word SampBidx uses."><Textarea value={values} placeholder={"Healthcare & Life Sciences = Healthcare\nU.K. = United Kingdom"} onChange={(e) => setValues(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

export function Preview({ r }: { r: PreviewResult }) {
  return (
    <div className="space-y-5 text-sm">
      <p className="muted">{r.from ? <><span>Read from the last record:</span> <b data-no-translate>{r.from}</b></> : "Read from an invented example, because nothing has arrived yet."} <span>Nothing is stored.</span></p>
      {r.problems.length > 0 && <ul className="space-y-1.5">{r.problems.map((p, i) => <li key={i} className="flex items-start gap-2"><Badge tone={p.blocking ? "bad" : "warn"}>{p.blocking ? "Blocks" : "Check"}</Badge><span>{p.message}</span></li>)}</ul>}
      <div><h3 className="mb-2 font-bold">Fields in SampBidx</h3>{r.fields.length ? <Pairs list={r.fields.map((f) => [f.label, f.value])} /> : <p className="muted">No field is filled.</p>}</div>
      {r.extra.length > 0 && <div><h3 className="mb-2 font-bold">Kept as additional information</h3><Pairs list={r.extra.map((f) => [f.label, f.value])} raw /></div>}
    </div>
  );
}
export function Pairs({ list, raw }: { list: [string, string][]; raw?: boolean }) {
  return <dl className="grid gap-x-6 gap-y-2.5 sm:grid-cols-2">{list.map(([a, b], i) => <div key={i} className="min-w-0"><dt className="text-xs muted" {...(raw ? { "data-no-translate": true } : {})}>{a}</dt><dd className="break-words" data-no-translate>{/^\d{4}-\d{2}-\d{2}T/.test(b) ? fmtDateTime(b) : b}</dd></div>)}</dl>;
}

interface Mapping { configured: boolean; map: Record<string, string>; rules: MapRules; paths: MapPath[]; targets: MapTarget[] }
export function SampForceMapping({ kind }: { kind: "rfq" | "client" }) {
  const url = `/integration-hub/mapping/${kind}`, { data, error, mutate } = useApi<Mapping>(url);
  if (error) return <Empty title="The mapping could not be loaded" text={errorText(error)} />;
  if (!data) return <Skeleton className="h-72" />;
  return <MappingEditor key={JSON.stringify([data.map, data.rules])} title={kind === "rfq" ? "Fields of a request" : "Fields of a client"} text="The usual SampForce fields are matched already. Change where a field goes only if your SampForce uses other fields." paths={data.paths} targets={data.targets} start={{ map: data.map, rules: data.rules }}
    save={async (v) => { await mutate(await put<Mapping>(url, v), { revalidate: false }); }} preview={(v) => post<PreviewResult>(`${url}/preview`, v)} />;
}
