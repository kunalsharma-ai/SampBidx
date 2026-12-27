"use client";
import { useEffect, useState } from "react";
import { AlertTriangle, Plus, Trash2 } from "lucide-react";
import { CATALOGUE_FIELD_TYPES, CHOICE_TYPES, productsFor, type CatalogueFieldType, type EnabledEntry } from "@sampbidx/core";
import { Button, Field, Input, Modal, Select, Textarea, ToggleRow, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { One, Picker } from "../ops/bits";

type Similar = { key: string; name: string; exact: boolean; clientOff: boolean };
type NewField = { name: string; type: CatalogueFieldType; options: string; required: boolean };
/** Types that need nothing more than a list of options. The others are built in the Console. */
const SIMPLE = (Object.keys(CATALOGUE_FIELD_TYPES) as CatalogueFieldType[]).filter((t) => t !== "dependent");
const lines = (v: string) => [...new Set(v.split(/\n|;/).map((x) => x.trim()).filter(Boolean))];

/** "+ Add New Service": saved for this organisation at once, so everybody there can choose it in the next bid. */
export function AddService({ industryKey, productKeys, entries, onClose, onDone }: { industryKey: string; productKeys: string[]; entries: EnabledEntry[]; onClose: () => void; onDone: (key: string) => Promise<void> | void }) {
  const toast = useToast(); const [busy, setBusy] = useState(false); const [name, setName] = useState(""); const [text, setText] = useState(""); const [industries, setIndustries] = useState([industryKey].filter(Boolean)); const [products, setProducts] = useState(productKeys); const [cat, setCat] = useState(""); const [subs, setSubs] = useState(""); const [active, setActive] = useState(true); const [fields, setFields] = useState<NewField[]>([]); const [near, setNear] = useState<Similar[]>([]);
  useEffect(() => { let off = false; const t = setTimeout(async () => { if (name.trim().length < 2) { setNear([]); return; } try { const r = await post<Similar[]>("/catalogue/similar", { name }); if (!off) setNear(r); } catch { if (!off) setNear([]); } }, 300); return () => { off = true; clearTimeout(t); }; }, [name]);
  const of = (k: string) => entries.filter((e) => e.kind === k); const options = (l: EnabledEntry[]) => l.map((e) => ({ value: e.key, label: e.name })); const offered = [...new Map(industries.flatMap((k) => productsFor(entries, k)).map((p) => [p.key, p])).values()]; const cats = of("CATEGORY").filter((c) => c.industryKeys.some((k) => industries.includes(k))); const same = near.find((x) => x.exact);
  const put = (i: number, p: Partial<NewField>) => setFields(fields.map((f, j) => (j === i ? { ...f, ...p } : f))); const badField = fields.some((f) => f.name.trim().length < 2 || (CHOICE_TYPES.includes(f.type) && !lines(f.options).length));
  const save = async () => {
    setBusy(true);
    try {
      const r = await post<{ key: string }>("/catalogue", { kind: "SERVICE", name, description: text || null, industryKeys: industries, categoryKey: cat || null, productKeys: products.filter((k) => offered.some((p) => p.key === k)), subs: lines(subs), active });
      // The service exists from here on. A question that is refused can be added again on the Master Data page.
      for (const f of fields) await post("/catalogue", { kind: "FIELD", name: f.name, industryKeys: industries, serviceKeys: [r.key], data: { type: f.type, required: f.required, ...(CHOICE_TYPES.includes(f.type) ? { options: lines(f.options).map((value) => ({ value })) } : {}) } }).catch((e: unknown) => toast({ tone: "bad", text: `${f.name}: ${errorText(e)}` }));
      toast({ tone: "ok", text: "Saved in your catalogue" }); await onDone(r.key);
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  return (
    <Modal open wide onClose={onClose} title="Add New Service" text="It is saved for your organisation and can be chosen in every new bid." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={name.trim().length < 2 || !industries.length || !!same || badField} onClick={save}>Save service</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field required label="Service name" className="sm:col-span-2" error={same ? `"${same.name}" is already in your catalogue${same.clientOff ? ", switched off" : ""}` : undefined}><Input autoFocus maxLength={160} value={name} onChange={(e) => setName(e.target.value)} /></Field>
        {!same && near.length > 0 && <p className="flex items-start gap-2 rounded-xl border p-3 text-sm sm:col-span-2"><AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0 text-(--warn)" /><span><span>Close to this name:</span> <b>{near.map((x) => x.name).join(", ")}</b>. <span>Is it the same service?</span></span></p>}
        <Field label="Description (optional)" className="sm:col-span-2"><Textarea className="min-h-20" maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></Field>
        <Field required label="Industries"><Picker multiple label="Industries" options={options(of("INDUSTRY"))} value={industries} onChange={setIndustries} /></Field>
        <Field label="Category (optional)"><One label="Category" options={options(cats)} value={cat} onChange={setCat} /></Field>
        {offered.length > 0 && <Field label="Products (optional)" hint="Leave empty when it fits every product."><Picker multiple label="Products" options={options(offered)} value={products} onChange={setProducts} /></Field>}
        <Field label="Sub-services (optional)" hint="One in each line."><Textarea className="min-h-20" value={subs} onChange={(e) => setSubs(e.target.value)} /></Field>
        <div className="space-y-3 sm:col-span-2"><div className="flex flex-wrap items-center justify-between gap-2"><b className="text-sm">Questions for this service</b><Button size="sm" variant="soft" icon={<Plus className="size-4" />} onClick={() => setFields([...fields, { name: "", type: "text", options: "", required: false }])}>Add a question</Button></div>
          {fields.map((f, i) => <div key={i} className="grid gap-3 rounded-xl border p-3 sm:grid-cols-2"><Field required label="Question"><Input maxLength={160} value={f.name} onChange={(e) => put(i, { name: e.target.value })} /></Field><Field label="Type"><Select value={f.type} onChange={(e) => put(i, { type: e.target.value as CatalogueFieldType })}>{SIMPLE.map((t) => <option key={t} value={t}>{CATALOGUE_FIELD_TYPES[t]}</option>)}</Select></Field>{CHOICE_TYPES.includes(f.type) && <Field required label="Options" hint="One in each line." className="sm:col-span-2"><Textarea className="min-h-20" value={f.options} onChange={(e) => put(i, { options: e.target.value })} /></Field>}<div className="flex items-center justify-between gap-3 sm:col-span-2"><ToggleRow label="Must be filled in" checked={f.required} onChange={(required) => put(i, { required })} /><Button size="sm" variant="ghost" icon={<Trash2 className="size-4" />} onClick={() => setFields(fields.filter((_, j) => j !== i))}>Remove</Button></div></div>)}</div>
        <div className="sm:col-span-2"><ToggleRow label="Active: people can choose it now" checked={active} onChange={setActive} /></div>
      </div>
    </Modal>);
}
