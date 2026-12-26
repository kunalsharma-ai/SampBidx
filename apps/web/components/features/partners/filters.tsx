"use client";
import { useMemo, useState } from "react";
import { Building2, SlidersHorizontal } from "lucide-react";
import { Badge, Button, Field, Input } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { Picker, countryNames, type Option, type Page } from "../ops/bits";
import { Chips, type Q, type SetQ } from "../desk/kit";
import type { PartnerItem, Side } from "./look";

type Count = { value: string; count: number };
export interface Choices { total: number; currency: string; money: boolean; sees: boolean; canSetOwner: boolean; classes: { key: string; label: string; count: number }[]; unclassified: number; groups: { key: string; label: string; text: string; count: number }[]; owners: (Count & { name: string })[]; noOwner: number; countries: Count[]; regions: Count[]; industries: Count[]; categories: Count[]; services: Count[] }
export const useChoices = (side: Side, on = true) => useApi<Choices>(on ? `/partners/${side}/choices` : null, { dedupingInterval: 20_000 });

/** Everything a list, a dashboard and an export can be narrowed down by. */
export const FILTERS = ["q", "class", "group", "owner", "country", "region", "industry", "category", "service", "status", "minRequests", "maxRequests", "minValue", "maxValue", "minScore", "maxScore", "from", "to", "ids"];
export const filterQuery = (q: Q, more: Record<string, string> = {}) => new URLSearchParams({ ...Object.fromEntries(FILTERS.filter((k) => q[k]).map((k) => [k, q[k]])), ...more }).toString();

const o = (l: Count[] | undefined): Option[] => (l ?? []).map((x) => ({ value: x.value, label: x.value, hint: String(x.count) }));
/** The filters as fields. A field only appears when the list has something to choose from. */
function fieldsOf(side: Side, c: Choices | undefined) {
  if (!c) return [];
  const l: { k: string; label: string; options: Option[]; single?: boolean }[] = [
    ...(c.sees ? [{ k: "class", label: "Classification", options: [...c.classes.map((x) => ({ value: x.key, label: x.label, hint: String(x.count) })), { value: "none", label: "Insufficient data", hint: String(c.unclassified) }] }] : []),
    { k: "group", label: "Activity", single: true, options: c.groups.map((x) => ({ value: x.key, label: x.label, hint: String(x.count) })) },
    ...(side === "clients" ? [{ k: "owner", label: "Relationship Owner", options: [...c.owners.map((x) => ({ value: x.value, label: x.name, hint: String(x.count) })), { value: "none", label: "Nobody yet", hint: String(c.noOwner) }] }] : []),
    { k: "country", label: "Country", options: c.countries.map((x) => ({ value: x.value, label: countryNames([x.value]), hint: String(x.count) })) }, { k: "region", label: "Region", options: o(c.regions) },
    { k: "industry", label: "Industry", options: o(c.industries) }, ...(side === "clients" ? [{ k: "category", label: "Business category", options: o(c.categories) }] : [{ k: "service", label: "Service category", options: o(c.services) }, { k: "status", label: "Status", single: true, options: [{ value: "ACTIVE", label: "Switched on" }, { value: "INACTIVE", label: "Switched off" }] }]),
  ];
  return l.filter((x) => x.options.length);
}
const NUMBERS = (side: Side, c?: Choices): [string, string, string][] => [["minRequests", "maxRequests", "Number of requests"], ...(c?.money ? [["minValue", "maxValue", side === "clients" ? "Awarded value" : "Business value"] as [string, string, string]] : []), ...(side === "vendors" && c?.sees ? [["minScore", "maxScore", "Performance score"] as [string, string, string]] : [])];

/** A number that is only applied when the field is left, so typing 250 does not first ask for 2. */
function Num({ label, value, onSet }: { label: string; value: string; onSet: (v: string) => void }) {
  const [v, setV] = useState(value); const [was, setWas] = useState(value); if (was !== value) { setWas(value); setV(value); }
  return <Input inputMode="numeric" aria-label={label} placeholder={label.startsWith("From") ? "From" : "To"} value={v} onChange={(e) => setV(e.target.value.replace(/[^\d]/g, "").slice(0, 13))} onBlur={() => v !== value && onSet(v)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onSet(v); } }} />;
}
export function FilterFields({ side, q, set, c, skip = [] }: { side: Side; q: Q; set: SetQ; c?: Choices; /** Fields the page has already */ skip?: string[] }) {
  return <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{fieldsOf(side, c).filter((i) => !skip.includes(i.k)).map((i) => <Field key={i.k} label={i.label}><Picker multiple={!i.single} label={i.label} options={i.options} value={q[i.k]?.split(",").filter(Boolean) ?? []} onChange={(v) => set({ [i.k]: v.join(",") || undefined })} placeholder="Any" /></Field>)}
    {NUMBERS(side, c).map(([a, b, l]) => <div key={a} className="fld min-w-0"><div className="mb-1.5 flex min-h-5 items-center text-[0.8rem] font-semibold leading-tight">{l}{l.endsWith("value") && c && <span className="ms-1 font-normal muted" data-no-translate>({c.currency})</span>}</div><div className="grid grid-cols-2 gap-2"><Num label={`From: ${l}`} value={q[a] ?? ""} onSet={(v) => set({ [a]: v || undefined })} /><Num label={`To: ${l}`} value={q[b] ?? ""} onSet={(v) => set({ [b]: v || undefined })} /></div></div>)}
    <div className="fld min-w-0 sm:col-span-2 lg:col-span-1"><div className="mb-1.5 flex min-h-5 items-center text-[0.8rem] font-semibold leading-tight">Business between</div><div className="grid grid-cols-2 gap-2"><Input type="date" aria-label="From this day" className="px-2!" value={q.from ?? ""} max={q.to || undefined} onChange={(e) => set({ from: e.target.value || undefined })} /><Input type="date" aria-label="To this day" className="px-2!" value={q.to ?? ""} min={q.from || undefined} onChange={(e) => set({ to: e.target.value || undefined })} /></div></div></div>;
}
export function PartnerFilters({ side, q, set, c }: { side: Side; q: Q; set: SetQ; c?: Choices }) {
  const [open, setOpen] = useState(false); const n = FILTERS.filter((k) => !["q", "ids"].includes(k) && q[k]).length;
  return <><Button variant={n ? "soft" : "outline"} aria-expanded={open} icon={<SlidersHorizontal className="size-4" />} onClick={() => setOpen(!open)}>Filters{n > 0 && <Badge tone="accent">{n}</Badge>}</Button>
    {open && <div className="desk-panel order-last w-full p-4"><FilterFields side={side} q={q} set={set} c={c} /><div className="mt-4 flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => set(Object.fromEntries(FILTERS.map((k) => [k, undefined])))}>Clear filters</Button><Button size="sm" variant="soft" onClick={() => setOpen(false)}>Close</Button></div></div>}</>;
}
export function FilterChips({ side, q, set, c }: { side: Side; q: Q; set: SetQ; c?: Choices }) {
  const items = useMemo(() => {
    const l = fieldsOf(side, c).filter((f) => q[f.k]).map((f) => ({ key: f.k, text: `${f.label}: ${q[f.k].split(",").map((v) => f.options.find((x) => x.value === v)?.label ?? v).join(", ")}`, off: () => set({ [f.k]: undefined }) }));
    for (const [a, b, t] of NUMBERS(side, c)) if (q[a] || q[b]) l.push({ key: a, text: `${t}: ${q[a] ?? "0"} – ${q[b] ?? "∞"}`, off: () => set({ [a]: undefined, [b]: undefined }) });
    if (q.from || q.to) l.push({ key: "from", text: `Business between: ${q.from ?? "…"} – ${q.to ?? "…"}`, off: () => set({ from: undefined, to: undefined }) });
    if (q.ids) l.push({ key: "ids", text: `Chosen records: ${q.ids.split(",").length}`, off: () => set({ ids: undefined }) }); return l;
  }, [side, q, c, set]);
  return <Chips items={items} />;
}

/** Finds one client or vendor by name, however long the list is. */
export function PartnerPick({ side, value, onChange, skip = [], names }: { side: Side; value: string; onChange: (id: string) => void; skip?: string[]; names?: Record<string, string> }) {
  const [text, setText] = useState<string | null>(null); const { data, isLoading } = useApi<Page<PartnerItem>>(text === null ? null : `/partners/${side}/list?${new URLSearchParams({ sort: "name", pageSize: "50", ...(text.trim() ? { q: text.trim() } : {}) })}`);
  const found = (data?.items ?? []).filter((x) => x.id === value || !skip.includes(x.id)).map((x) => ({ value: x.id, label: x.name, hint: x.code })); const options = value && !found.some((x) => x.value === value) ? [{ value, label: names?.[value] ?? "…" }, ...found] : found;
  return <Picker label={side === "clients" ? "Client" : "Vendor"} placeholder={side === "clients" ? "Choose a client" : "Choose a vendor"} look={{ icon: <Building2 className="size-3.5" />, tone: side === "clients" ? "#4338ca" : "#0f766e", title: side === "clients" ? "Clients" : "Vendors" }} options={options} value={value ? [value] : []} onChange={(v) => onChange(v[0] ?? "")} remote={{ search: setText, busy: isLoading, total: data?.total ?? 0 }} />;
}
