"use client";
import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { AlertTriangle, ArrowDown, ArrowUp, Boxes, CheckCircle2, Download, Package, Plus, Rocket, Sliders, Target, Trash2, Upload } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Select, Skeleton, Tabs, Textarea, Toggle, errorText, useToast } from "@/components/ui";
import { post, put } from "@/lib/api";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { cx, fmtDateTime, fmtMoney } from "@/lib/format";

// ------------------------------------------------------------------ Industry configuration studio
type F = { key: string; label: string; type: string; required?: boolean; unit?: string; options?: string[]; min?: number; max?: number; help?: string; showIf?: { field: string; equals: string | boolean } | null; formula?: string; columns?: { key: string; label: string; type: "text" | "number" }[] };
type Def = { fields: F[]; subcategories?: string[]; pricingFormula?: string | null; units?: string[] };
type Industry = { id: string; key: string; name: string; description: string | null; definition: Def; status: string; version: number; versions: { version: number; at: string }[]; updatedAt: string };
const TYPES: Record<string, string> = { text: "Text", number: "Number", date: "Date", dropdown: "Dropdown", multiselect: "Multi-select", checkbox: "Checkbox", file: "File", currency: "Currency", percentage: "Percentage", calculated: "Calculated", table: "Repeating table" };

export function IndustryStudio() {
  const { data: me } = useMe();
  const toast = useToast();
  const { data, mutate } = useApi<Industry[]>("/industries");
  const [sel, setSel] = useState<Industry | null>(null);
  const [creating, setCreating] = useState(false);
  const [nk, setNk] = useState({ key: "", name: "" });
  const canEdit = canUse(me, "industry_studio", "edit"), canFull = canUse(me, "industry_studio", "full");
  const create = async () => { try { const r = await post<Industry>("/industries", { ...nk, definition: { fields: [] } }); setCreating(false); setNk({ key: "", name: "" }); await mutate(); setSel(r); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <div className="space-y-5">
      <PageHeader title="Industry configuration studio" subtitle="Create new industry verticals with their own fields, conditions, units and pricing formula. Formulas use a safe calculator; no code is ever executed."
        actions={canEdit && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setCreating(true)}>New industry</Button>} />
      {!data ? <Skeleton className="h-60" /> : (
        <div className="grid gap-5 lg:grid-cols-[18rem_1fr]">
          <div className="space-y-2">
            {data.length === 0 && <Empty icon={<Sliders className="size-6" />} title="No industries yet" text="Start with one, e.g. Hospitality or Events." />}
            {data.map((i) => (
              <button key={i.id} onClick={() => setSel(i)} className={cx("card w-full p-3 text-start", sel?.id === i.id && "ring-2 ring-(--accent)")}>
                <div className="flex items-center gap-2 font-semibold">{i.name}<Badge tone={i.status === "PUBLISHED" ? "ok" : "warn"}>{i.status === "PUBLISHED" ? `v${i.version} live` : `v${i.version} draft`}</Badge></div>
                <div className="text-xs muted">{i.definition.fields?.length ?? 0} fields · {i.key}</div>
              </button>
            ))}
          </div>
          {sel ? <IndustryEditor key={sel.id + sel.updatedAt} ind={data.find((x) => x.id === sel.id) ?? sel} canEdit={canEdit} canFull={canFull} onSaved={async () => { const r = await mutate(); setSel(r?.find((x) => x.id === sel.id) ?? null); }} /> : <Empty icon={<Sliders className="size-6" />} title="Choose an industry to edit" />}
        </div>
      )}
      <Modal open={creating} onClose={() => setCreating(false)} title="New industry" footer={<><Button variant="ghost" onClick={() => setCreating(false)}>Cancel</Button><Button variant="primary" disabled={!nk.key || nk.name.length < 2} onClick={create}>Create</Button></>}>
        <div className="grid gap-3">
          <Field label="Name"><Input value={nk.name} onChange={(e) => setNk({ name: e.target.value, key: nk.key || e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") })} placeholder="Hospitality" /></Field>
          <Field label="Key" hint="Lowercase letters, digits and underscores"><Input value={nk.key} onChange={(e) => setNk({ ...nk, key: e.target.value })} /></Field>
        </div>
      </Modal>
    </div>
  );
}

function IndustryEditor({ ind, canEdit, canFull, onSaved }: { ind: Industry; canEdit: boolean; canFull: boolean; onSaved: () => void }) {
  const toast = useToast();
  const [def, setDef] = useState<Def>({ ...ind.definition, fields: ind.definition?.fields ?? [] });
  const [name, setName] = useState(ind.name);
  const [vals, setVals] = useState<Record<string, unknown>>({});
  const [qty, setQty] = useState(1);
  const [preview, setPreview] = useState<{ problems: string[]; errors: { field: string; message: string }[]; values: Record<string, unknown>; price: string | null } | null>(null);
  const setF = (i: number, p: Partial<F>) => setDef({ ...def, fields: def.fields.map((f, j) => (j === i ? { ...f, ...p } : f)) });
  const move = (i: number, d: number) => { const a = [...def.fields]; const [x] = a.splice(i, 1); a.splice(i + d, 0, x); setDef({ ...def, fields: a }); };
  const run = async () => { try { setPreview(await post("/industries/preview", { definition: def, values: vals, quantity: qty })); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const save = async () => { try { await put(`/industries/${ind.id}`, { name, description: ind.description, definition: def }); toast({ tone: "ok", text: "Saved as draft" }); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const publish = async () => { try { await save(); await post(`/industries/${ind.id}/publish`); toast({ tone: "ok", text: "Published: it is now available on bids" }); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const numeric = def.fields.filter((f) => ["number", "currency", "percentage", "calculated", "checkbox"].includes(f.type)).map((f) => f.key);
  return (
    <div className="grid gap-5 xl:grid-cols-[1fr_20rem]">
      <div className="space-y-3">
        <div className="card flex flex-wrap items-end gap-3 p-4">
          <Field label="Industry name" className="min-w-60 flex-1"><Input value={name} disabled={!canEdit} onChange={(e) => setName(e.target.value)} /></Field>
          {canEdit && <Button onClick={save}>Save draft</Button>}
          {canFull && <Button variant="primary" icon={<Rocket className="size-4" />} onClick={publish}>Publish</Button>}
        </div>
        {def.fields.map((f, i) => (
          <motion.div layout key={i} className="card space-y-2 p-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="grid size-6 place-items-center rounded-full bg-(--accent)/15 text-xs font-bold text-(--accent)">{i + 1}</span>
              <Input className="w-48" placeholder="Label" value={f.label} disabled={!canEdit} onChange={(e) => setF(i, { label: e.target.value, ...(f.key ? {} : { key: e.target.value.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "") }) })} />
              <Input className="w-36 font-mono text-xs" placeholder="key" value={f.key} disabled={!canEdit} onChange={(e) => setF(i, { key: e.target.value })} />
              <Select className="w-40" value={f.type} disabled={!canEdit} onChange={(e) => setF(i, { type: e.target.value })}>{Object.entries(TYPES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select>
              <label className="flex items-center gap-1 text-xs"><input type="checkbox" checked={!!f.required} disabled={!canEdit} onChange={(e) => setF(i, { required: e.target.checked })} />Required</label>
              {canEdit && <div className="ms-auto flex gap-1"><Button size="sm" variant="ghost" aria-label="Up" disabled={i === 0} icon={<ArrowUp className="size-3.5" />} onClick={() => move(i, -1)} /><Button size="sm" variant="ghost" aria-label="Down" disabled={i === def.fields.length - 1} icon={<ArrowDown className="size-3.5" />} onClick={() => move(i, 1)} /><Button size="sm" variant="ghost" aria-label="Remove" icon={<Trash2 className="size-3.5" />} onClick={() => setDef({ ...def, fields: def.fields.filter((_, j) => j !== i) })} /></div>}
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              {["number", "currency", "percentage"].includes(f.type) && <><Input className="w-24" placeholder="Unit" value={f.unit ?? ""} disabled={!canEdit} onChange={(e) => setF(i, { unit: e.target.value })} /><Input className="w-24" type="number" placeholder="Min" value={f.min ?? ""} disabled={!canEdit} onChange={(e) => setF(i, { min: e.target.value === "" ? undefined : Number(e.target.value) })} /><Input className="w-24" type="number" placeholder="Max" value={f.max ?? ""} disabled={!canEdit} onChange={(e) => setF(i, { max: e.target.value === "" ? undefined : Number(e.target.value) })} /></>}
              {["dropdown", "multiselect"].includes(f.type) && <Input className="min-w-72 flex-1" placeholder="Options, comma separated" value={(f.options ?? []).join(", ")} disabled={!canEdit} onChange={(e) => setF(i, { options: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} />}
              {f.type === "calculated" && <Input className="min-w-72 flex-1 font-mono" placeholder={`Formula, e.g. ${numeric.slice(0, 2).join(" * ") || "rooms * nights"}`} value={f.formula ?? ""} disabled={!canEdit} onChange={(e) => setF(i, { formula: e.target.value })} />}
              {f.type === "table" && <Input className="min-w-72 flex-1" placeholder="Columns, e.g. Item:text, Qty:number" value={(f.columns ?? []).map((c) => `${c.label}:${c.type}`).join(", ")} disabled={!canEdit} onChange={(e) => setF(i, { columns: e.target.value.split(",").map((x) => x.trim()).filter(Boolean).map((x) => { const [l, t] = x.split(":"); return { key: l.toLowerCase().replace(/[^a-z0-9]+/g, "_"), label: l, type: t?.trim() === "number" ? "number" : "text" }; }) })} />}
              <Select className="w-44" value={f.showIf?.field ?? ""} disabled={!canEdit} onChange={(e) => setF(i, { showIf: e.target.value ? { field: e.target.value, equals: f.showIf?.equals ?? true } : null })}><option value="">Always shown</option>{def.fields.filter((x) => x.key !== f.key).map((x) => <option key={x.key} value={x.key}>Show if {x.label}</option>)}</Select>
              {f.showIf && <Input className="w-32" placeholder="equals" value={String(f.showIf.equals)} disabled={!canEdit} onChange={(e) => setF(i, { showIf: { field: f.showIf!.field, equals: e.target.value === "true" ? true : e.target.value === "false" ? false : e.target.value } })} />}
            </div>
          </motion.div>
        ))}
        {canEdit && <Button icon={<Plus className="size-4" />} onClick={() => setDef({ ...def, fields: [...def.fields, { key: "", label: "", type: "text" }] })}>Add field</Button>}
        <div className="card p-4"><Field label="Pricing formula" hint={`Uses numeric fields and quantity: ${[...numeric, "quantity"].join(", ")}`}><Input className="font-mono" value={def.pricingFormula ?? ""} disabled={!canEdit} onChange={(e) => setDef({ ...def, pricingFormula: e.target.value || null })} placeholder="room_nights * 120 + transfer * 40" /></Field></div>
        {ind.versions.length > 0 && <div className="text-xs muted">Earlier versions: {ind.versions.map((v) => `v${v.version} (${fmtDateTime(v.at)})`).join(", ")}</div>}
      </div>
      <div className="card h-fit space-y-3 p-4">
        <div className="font-semibold">Live preview</div>
        {def.fields.filter((f) => f.type !== "calculated" && f.type !== "table" && f.type !== "file").map((f) => (
          (!f.showIf || String(vals[f.showIf.field] ?? "") === String(f.showIf.equals)) && <Field key={f.key || f.label} label={`${f.label || "Untitled"}${f.required ? " *" : ""}${f.unit ? ` (${f.unit})` : ""}`}>
            {f.type === "checkbox" ? <Toggle checked={!!vals[f.key]} onChange={(v) => setVals({ ...vals, [f.key]: v })} /> : f.type === "dropdown" ? <Select value={String(vals[f.key] ?? "")} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}><option value="">Choose…</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</Select> : <Input type={["number", "currency", "percentage"].includes(f.type) ? "number" : f.type === "date" ? "date" : "text"} value={String(vals[f.key] ?? "")} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })} />}
          </Field>
        ))}
        <Field label="Quantity"><Input type="number" value={qty} onChange={(e) => setQty(Number(e.target.value))} /></Field>
        <Button variant="primary" className="w-full" onClick={run}>Calculate</Button>
        {preview && (
          <div className="space-y-1 text-sm">
            {preview.problems.map((p) => <div key={p} className="flex gap-1 text-amber-600"><AlertTriangle className="mt-0.5 size-3.5 shrink-0" />{p}</div>)}
            {preview.errors.map((p) => <div key={p.field + p.message} className="text-red-600">{p.message}</div>)}
            {Object.entries(preview.values).filter(([k]) => def.fields.find((f) => f.key === k)?.type === "calculated").map(([k, v]) => <div key={k}>{def.fields.find((f) => f.key === k)?.label}: <b>{String(v)}</b></div>)}
            {preview.price && <div className="text-lg font-bold">Price {preview.price}</div>}
            {!preview.problems.length && !preview.errors.length && <div className="flex items-center gap-1 text-emerald-600"><CheckCircle2 className="size-4" />Ready to publish</div>}
          </div>
        )}
      </div>
    </div>
  );
}

/** Industry fields on a bid, from a published industry definition. */
export function BidIndustryPanel({ bidId, spec, canEdit, onSaved }: { bidId: string; spec: { industryConfig?: { id: string; values: Record<string, unknown>; price: string | null; quantity: number } }; canEdit: boolean; onSaved: () => void }) {
  const toast = useToast();
  const { data } = useApi<{ id: string; name: string; definition: Def; version: number }[]>("/industries/published");
  const [id, setId] = useState(spec.industryConfig?.id ?? "");
  const [vals, setVals] = useState<Record<string, unknown>>(spec.industryConfig?.values ?? {});
  const [qty, setQty] = useState(spec.industryConfig?.quantity ?? 1);
  const ind = data?.find((d) => d.id === id);
  const save = async () => { try { const r = await put<{ price: string | null }>(`/bids/${bidId}/industry`, { industryId: id, values: vals, quantity: qty }); toast({ tone: "ok", text: r.price ? `Saved. Formula price ${r.price}` : "Saved" }); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  if (!data) return <Skeleton className="h-40" />;
  if (!data.length) return <Empty icon={<Sliders className="size-6" />} title="No published industries" text="Create one in the Industry studio." />;
  return (
    <div className="card space-y-3 p-4">
      <Field label="Industry"><Select value={id} disabled={!canEdit} onChange={(e) => { setId(e.target.value); setVals({}); }}><option value="">Choose…</option>{data.map((d) => <option key={d.id} value={d.id}>{d.name} (v{d.version})</option>)}</Select></Field>
      {ind && <div className="grid gap-3 sm:grid-cols-2">
        {ind.definition.fields.filter((f) => !["calculated", "table", "file"].includes(f.type) && (!f.showIf || String(vals[f.showIf.field] ?? "") === String(f.showIf.equals))).map((f) => (
          <Field key={f.key} label={`${f.label}${f.required ? " *" : ""}${f.unit ? ` (${f.unit})` : ""}`}>
            {f.type === "checkbox" ? <Toggle checked={!!vals[f.key]} onChange={(v) => setVals({ ...vals, [f.key]: v })} /> : f.type === "dropdown" ? <Select value={String(vals[f.key] ?? "")} onChange={(e) => setVals({ ...vals, [f.key]: e.target.value })}><option value="">Choose…</option>{f.options?.map((o) => <option key={o}>{o}</option>)}</Select> : <Input disabled={!canEdit} type={["number", "currency", "percentage"].includes(f.type) ? "number" : f.type === "date" ? "date" : "text"} value={String(vals[f.key] ?? "")} onChange={(e) => setVals({ ...vals, [f.key]: ["number", "currency", "percentage"].includes(f.type) ? Number(e.target.value) : e.target.value })} />}
          </Field>
        ))}
        <Field label="Quantity"><Input type="number" value={qty} disabled={!canEdit} onChange={(e) => setQty(Number(e.target.value))} /></Field>
      </div>}
      {spec.industryConfig?.price && <div className="text-sm">Last calculated formula price: <b>{spec.industryConfig.price}</b></div>}
      {canEdit && ind && <Button variant="primary" onClick={save}>Validate and save</Button>}
    </div>
  );
}

// ------------------------------------------------------------------ Catalog
type Item = { id: string; kind: string; sku: string; name: string; category: string | null; unit: string; description: string | null; currency: string; costPrice: string | null; sellingPrice: string | null; tiers: { minQty: number; price: string }[]; supplierPrices: { vendorName: string; price: string; leadDays?: number | null }[]; stock: number | null; leadTimeDays: number | null; warranty: string | null; taxClass: string | null; discountPct: string | null; billingCycle: string | null; components: { itemId: string; qty: number }[]; active: boolean; version: number; priceHistory: { version: number; sellingPrice: string; at: string; by: string }[]; margin: string | null; specs: Record<string, string> };
const KIND: Record<string, string> = { PRODUCT: "Product", SERVICE: "Service", BUNDLE: "Bundle", ADDON: "Add-on", SUBSCRIPTION: "Subscription", PACKAGE: "Service package" };

export function CatalogManager() {
  const { data: me } = useMe();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const { data, mutate } = useApi<{ items: Item[]; categories: string[]; canCosts: boolean }>(`/catalog?${new URLSearchParams({ ...(q ? { q } : {}), ...(kind ? { kind } : {}) })}`);
  const [edit, setEdit] = useState<Partial<Item> | null>(null);
  const [imp, setImp] = useState(false);
  const canEdit = canUse(me, "catalog", "edit");
  return (
    <div className="space-y-5">
      <PageHeader title="Product and service catalog" subtitle="SKUs with tiered, supplier and bundle pricing, stock and lead times. Every price change creates a new version."
        actions={<>
          <a className="inline-flex items-center gap-1 rounded-lg px-3 py-2 text-sm font-medium hover:bg-(--accent)/10" href="/api/catalog-export"><Download className="size-4" />Export CSV</a>
          {canEdit && <Button icon={<Upload className="size-4" />} onClick={() => setImp(true)}>Import CSV</Button>}
          {canEdit && <Button variant="primary" icon={<Plus className="size-4" />} onClick={() => setEdit({ kind: "PRODUCT", unit: "unit", currency: "USD", tiers: [], supplierPrices: [], components: [], specs: {} })}>New item</Button>}
        </>} />
      <div className="flex flex-wrap gap-2"><Input className="w-64" placeholder="Search name or SKU" value={q} onChange={(e) => setQ(e.target.value)} /><Select className="w-48" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All kinds</option>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></div>
      {!data ? <Skeleton className="h-60" /> : data.items.length === 0 ? <Empty icon={<Package className="size-6" />} title="No catalog items" /> : (
        <div className="overflow-auto rounded-xl border">
          <table className="w-full text-sm">
            <thead className="bg-(--surface-2) text-xs"><tr>{["SKU", "Name", "Kind", "Category", "Selling price", ...(data.canCosts ? ["Cost", "Margin"] : []), "Tiers", "Stock", "Lead time", "Version"].map((h) => <th key={h} className="px-3 py-2 text-start font-semibold">{h}</th>)}</tr></thead>
            <tbody>{data.items.map((i) => (
              <tr key={i.id} onClick={() => canEdit && setEdit(i)} className={cx("border-t", canEdit && "cursor-pointer hover:bg-(--accent)/5")}>
                <td className="px-3 py-2 font-mono text-xs">{i.sku}</td><td className="px-3 py-2 font-medium">{i.name}</td><td className="px-3 py-2"><Badge>{KIND[i.kind]}</Badge></td><td className="px-3 py-2">{i.category ?? "—"}</td>
                <td className="px-3 py-2">{i.sellingPrice ? `${fmtMoney(i.sellingPrice, i.currency)} / ${i.unit}` : "Hidden"}</td>
                {data.canCosts && <><td className="px-3 py-2">{i.costPrice ? fmtMoney(i.costPrice, i.currency) : "—"}</td><td className="px-3 py-2">{i.margin ? `${i.margin}%` : "—"}</td></>}
                <td className="px-3 py-2 text-xs">{i.tiers.map((t) => `${t.minQty}+: ${t.price}`).join(" · ") || "—"}</td><td className="px-3 py-2">{i.stock ?? "—"}</td><td className="px-3 py-2">{i.leadTimeDays != null ? `${i.leadTimeDays} d` : "—"}</td><td className="px-3 py-2">v{i.version}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {edit && <ItemModal item={edit} all={data?.items ?? []} canCosts={!!data?.canCosts} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); mutate(); }} />}
      {imp && <ImportModal onClose={() => setImp(false)} onDone={() => { setImp(false); mutate(); }} />}
    </div>
  );
}

function ItemModal({ item, all, canCosts, onClose, onSaved }: { item: Partial<Item>; all: Item[]; canCosts: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState<Partial<Item>>(item);
  const save = async () => {
    const body = { kind: f.kind, sku: f.sku, name: f.name, category: f.category || null, unit: f.unit, description: f.description || null, currency: f.currency, sellingPrice: f.sellingPrice ?? "0", costPrice: canCosts ? f.costPrice || null : undefined, tiers: f.tiers, supplierPrices: canCosts ? f.supplierPrices : [], stock: f.stock ?? null, leadTimeDays: f.leadTimeDays ?? null, warranty: f.warranty || null, taxClass: f.taxClass || null, discountPct: f.discountPct ? Number(f.discountPct) : null, billingCycle: f.kind === "SUBSCRIPTION" ? f.billingCycle || "MONTHLY" : null, components: f.components, specs: f.specs ?? {}, active: f.active ?? true };
    try { if (f.id) await put(`/catalog/${f.id}`, body); else await post("/catalog", body); toast({ tone: "ok", text: "Saved" }); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
  };
  return (
    <Modal open wide onClose={onClose} title={f.id ? `${f.sku} · ${f.name}` : "New catalog item"} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="primary" onClick={save}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Kind"><Select value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{Object.entries(KIND).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="SKU"><Input value={f.sku ?? ""} onChange={(e) => setF({ ...f, sku: e.target.value })} /></Field>
        <Field label="Name"><Input value={f.name ?? ""} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Category"><Input value={f.category ?? ""} onChange={(e) => setF({ ...f, category: e.target.value })} /></Field>
        <Field label="Unit"><Input value={f.unit ?? ""} onChange={(e) => setF({ ...f, unit: e.target.value })} /></Field>
        <Field label="Currency"><Input maxLength={3} value={f.currency ?? ""} onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })} /></Field>
        <Field label="Selling price"><Input value={f.sellingPrice ?? ""} onChange={(e) => setF({ ...f, sellingPrice: e.target.value })} /></Field>
        {canCosts && <Field label="Cost price"><Input value={f.costPrice ?? ""} onChange={(e) => setF({ ...f, costPrice: e.target.value })} /></Field>}
        <Field label="Discount %"><Input value={f.discountPct ?? ""} onChange={(e) => setF({ ...f, discountPct: e.target.value })} /></Field>
        <Field label="Stock"><Input type="number" value={f.stock ?? ""} onChange={(e) => setF({ ...f, stock: e.target.value === "" ? null : Number(e.target.value) })} /></Field>
        <Field label="Lead time (days)"><Input type="number" value={f.leadTimeDays ?? ""} onChange={(e) => setF({ ...f, leadTimeDays: e.target.value === "" ? null : Number(e.target.value) })} /></Field>
        <Field label="Tax class"><Input value={f.taxClass ?? ""} onChange={(e) => setF({ ...f, taxClass: e.target.value })} /></Field>
        <Field label="Warranty"><Input value={f.warranty ?? ""} onChange={(e) => setF({ ...f, warranty: e.target.value })} /></Field>
        {f.kind === "SUBSCRIPTION" && <Field label="Billing cycle"><Select value={f.billingCycle ?? "MONTHLY"} onChange={(e) => setF({ ...f, billingCycle: e.target.value })}><option>MONTHLY</option><option>QUARTERLY</option><option>YEARLY</option></Select></Field>}
        <Field label="Description" className="sm:col-span-3"><Textarea rows={2} value={f.description ?? ""} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        <Field label="Quantity tiers" className="sm:col-span-3" hint="From quantity → unit price"><div className="space-y-1">{(f.tiers ?? []).map((t, i) => <div key={i} className="flex gap-2"><Input type="number" className="w-32" value={t.minQty} onChange={(e) => setF({ ...f, tiers: f.tiers!.map((x, j) => (j === i ? { ...x, minQty: Number(e.target.value) } : x)) })} /><Input className="w-32" value={t.price} onChange={(e) => setF({ ...f, tiers: f.tiers!.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)) })} /><Button size="sm" variant="ghost" aria-label="Remove" icon={<Trash2 className="size-4" />} onClick={() => setF({ ...f, tiers: f.tiers!.filter((_, j) => j !== i) })} /></div>)}<Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setF({ ...f, tiers: [...(f.tiers ?? []), { minQty: 10, price: f.sellingPrice ?? "0" }] })}>Add tier</Button></div></Field>
        {canCosts && <Field label="Supplier prices" className="sm:col-span-3"><div className="space-y-1">{(f.supplierPrices ?? []).map((t, i) => <div key={i} className="flex gap-2"><Input className="w-56" placeholder="Supplier" value={t.vendorName} onChange={(e) => setF({ ...f, supplierPrices: f.supplierPrices!.map((x, j) => (j === i ? { ...x, vendorName: e.target.value } : x)) })} /><Input className="w-32" placeholder="Price" value={t.price} onChange={(e) => setF({ ...f, supplierPrices: f.supplierPrices!.map((x, j) => (j === i ? { ...x, price: e.target.value } : x)) })} /><Button size="sm" variant="ghost" aria-label="Remove" icon={<Trash2 className="size-4" />} onClick={() => setF({ ...f, supplierPrices: f.supplierPrices!.filter((_, j) => j !== i) })} /></div>)}<Button size="sm" variant="ghost" icon={<Plus className="size-4" />} onClick={() => setF({ ...f, supplierPrices: [...(f.supplierPrices ?? []), { vendorName: "", price: "" }] })}>Add supplier price</Button></div></Field>}
        {["BUNDLE", "PACKAGE"].includes(f.kind ?? "") && <Field label="Bundle components" className="sm:col-span-3"><div className="space-y-1">{(f.components ?? []).map((c, i) => <div key={i} className="flex gap-2"><Select className="w-72" value={c.itemId} onChange={(e) => setF({ ...f, components: f.components!.map((x, j) => (j === i ? { ...x, itemId: e.target.value } : x)) })}>{all.filter((a) => a.id !== f.id).map((a) => <option key={a.id} value={a.id}>{a.sku} {a.name}</option>)}</Select><Input type="number" className="w-24" value={c.qty} onChange={(e) => setF({ ...f, components: f.components!.map((x, j) => (j === i ? { ...x, qty: Number(e.target.value) } : x)) })} /></div>)}<Button size="sm" variant="ghost" icon={<Boxes className="size-4" />} disabled={!all.length} onClick={() => setF({ ...f, components: [...(f.components ?? []), { itemId: all[0]?.id, qty: 1 }] })}>Add component</Button></div></Field>}
        {f.priceHistory && f.priceHistory.length > 0 && <div className="text-xs muted sm:col-span-3">Price versions: {f.priceHistory.map((h) => `v${h.version} ${h.sellingPrice} (${h.by}, ${fmtDateTime(h.at)})`).join(" · ")}</div>}
      </div>
    </Modal>
  );
}

function ImportModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [csv, setCsv] = useState("");
  const [check, setCheck] = useState<{ valid: number; errors: { row: number; message: string }[] } | null>(null);
  const go = async (dryRun: boolean) => { try { const r = await post<{ valid: number; errors: { row: number; message: string }[]; imported: number }>("/catalog/import", { csv, dryRun }); if (dryRun) setCheck(r); else { toast({ tone: "ok", text: `${r.imported} item(s) imported` }); onDone(); } } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  return (
    <Modal open wide onClose={onClose} title="Import catalog CSV" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button onClick={() => go(true)} disabled={!csv}>Check file</Button><Button variant="primary" disabled={!check || check.errors.length > 0} onClick={() => go(false)}>Import {check?.valid ?? ""}</Button></>}>
      <div className="space-y-3">
        <input type="file" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) { setCsv(await f.text()); setCheck(null); } }} />
        <p className="text-xs muted">Columns: sku, name, kind, category, unit, currency, sellingPrice, costPrice, stock, leadTimeDays, taxClass, description. Existing SKUs are updated and their price version increases.</p>
        {check && <div className="text-sm">{check.valid} valid row(s){check.errors.map((e) => <div key={e.row} className="text-red-600">Row {e.row}: {e.message}</div>)}</div>}
      </div>
    </Modal>
  );
}

// ------------------------------------------------------------------ Feasibility
type FRow = { country: string; countryName: string; required: number; internal: number; vendorGross: number; vendorNet: number; total: number; coverage: number | null; risk: string; recommendation: string; overlapPct: number; notes: string; vendors: { name: string; feasible: number }[] };
export function FeasibilityPanel({ bidId }: { bidId: string }) {
  const toast = useToast();
  const { data, mutate } = useApi<{ rows: FRow[]; sources: { key: string; name: string; connected: boolean }[]; canEdit: boolean; updatedAt: string | null }>(`/bids/${bidId}/feasibility`);
  const [edits, setEdits] = useState<Record<string, { internal: number; overlapPct: number }>>({});
  const rows = useMemo(() => data?.rows ?? [], [data]);
  const save = async () => { try { await put(`/bids/${bidId}/feasibility`, { rows: rows.map((r) => ({ country: r.country, internal: edits[r.country]?.internal ?? r.internal, overlapPct: edits[r.country]?.overlapPct ?? r.overlapPct, notes: r.notes })) }); setEdits({}); mutate(); toast({ tone: "ok", text: "Feasibility updated" }); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  if (!data) return <Skeleton className="h-40" />;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2 text-xs">{data.sources.map((s) => <Badge key={s.key} tone={s.connected ? "ok" : "neutral"}>{s.name}: {s.connected ? "connected" : "awaiting configuration"}</Badge>)}</div>
      <p className="text-xs muted">Internal capacity is entered by your team. Vendor numbers come from vendor quotations on this bid. Overlapping vendor audiences are not simply added: every vendor after the largest is reduced by the overlap percentage.</p>
      <div className="grid gap-3 md:grid-cols-2">
        {rows.map((r) => {
          const e = edits[r.country];
          return (
            <motion.div key={r.country} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} className="card p-4">
              <div className="mb-2 flex items-center gap-2 font-semibold"><Target className="size-4 text-(--accent)" />{r.countryName}<Badge tone={r.risk === "low" ? "ok" : r.risk === "medium" ? "warn" : r.risk === "high" ? "bad" : "neutral"} className="ms-auto">{r.risk} risk</Badge></div>
              <div className="mb-2 h-3 overflow-hidden rounded-full bg-(--accent)/10"><motion.div initial={{ width: 0 }} animate={{ width: `${Math.min(100, r.coverage ?? 0)}%` }} className={cx("h-full", (r.coverage ?? 0) >= 100 ? "bg-emerald-500" : "bg-amber-500")} /></div>
              <div className="grid grid-cols-4 gap-2 text-center text-xs"><div><div className="muted">Required</div><b>{r.required}</b></div><div><div className="muted">Internal</div><b>{r.internal}</b></div><div><div className="muted">Vendors (net)</div><b>{r.vendorNet}</b><div className="muted">of {r.vendorGross}</div></div><div><div className="muted">Coverage</div><b>{r.coverage != null ? `${r.coverage}%` : "n/a"}</b></div></div>
              <p className="mt-2 text-xs">{r.recommendation}</p>
              {r.vendors.length > 0 && <div className="mt-1 text-[11px] muted">{r.vendors.map((v) => `${v.name}: ${v.feasible}`).join(" · ")}</div>}
              {data.canEdit && <div className="mt-2 flex gap-2"><Field label="Internal capacity"><Input type="number" value={e?.internal ?? r.internal} onChange={(x) => setEdits({ ...edits, [r.country]: { internal: Number(x.target.value), overlapPct: e?.overlapPct ?? r.overlapPct } })} /></Field><Field label="Audience overlap %"><Input type="number" value={e?.overlapPct ?? r.overlapPct} onChange={(x) => setEdits({ ...edits, [r.country]: { internal: e?.internal ?? r.internal, overlapPct: Number(x.target.value) } })} /></Field></div>}
            </motion.div>
          );
        })}
      </div>
      {data.canEdit && Object.keys(edits).length > 0 && <Button variant="primary" onClick={save}>Save feasibility</Button>}
    </div>
  );
}
