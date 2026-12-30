"use client";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { COUNTRIES, BIG_LISTS, PLACE_LISTS, countryByCode, masterList } from "@sampbidx/core";
import { errorText, useToast } from "@/components/ui";
import { CountryFlag } from "@/components/ui/CountryFlag";
import { useApi } from "@/lib/hooks";
import { FieldId, useControls } from "@/lib/controls";
import { post } from "@/lib/api";
import { Picker, type Option } from "./ops/bits";
import { masterLook } from "./MasterLook";

export type MasterEntry = { id: string; value: string; note: string | null; active: boolean; moved: boolean; data: { sku?: string; unit?: string; price?: string; currency?: string; industries?: string[]; departments?: string[]; aka?: string; utc?: string; countries?: string[]; country?: string; state?: string; timeZone?: string } };
/** Of a `big` list only the numbers are here; its entries are searched on the server. */
export type MasterList = { key: string; label: string; one: string; hint: string; big: boolean; /** Part of the program: shown, but not changed here */ fixed?: boolean; /** The Console Admin decides about its entries */ readonly?: boolean; total: number; removed: number; items: MasterEntry[] };
/** The closed lists of Master Data. Every dropdown and the Master Data page read the same copy, so a new entry shows everywhere at once. */
export function useMaster(on = true) {
  const r = useApi<{ canManage: boolean; canAdd: boolean; lists: MasterList[] }>(on ? "/master" : null, { dedupingInterval: 20_000 }); const toast = useToast();
  const list = (key: string) => r.data?.lists.find((l) => l.key === key);
  const add = async (key: string, value: string, extra: object = {}): Promise<string | null> => {
    try { const e = await post<MasterEntry>(`/master/${key}`, { value, ...extra }); await r.mutate(); toast({ tone: "ok", text: "Added to Master Data" }); return e.value; }
    catch (e) { toast({ tone: "bad", text: errorText(e) }); return null; }
  };
  return { ...r, list, add, values: (key: string) => (list(key)?.items ?? []).filter((x) => x.active).map((x) => x.value) };
}

/** Set around a form that people open without signing in: the address its choices come from. A new value then stays in that form. */
export const OpenFormLists = createContext<string | null>(null);

type P = { clearable?: boolean; list: string; label: string; disabled?: boolean; placeholder?: string; small?: boolean; className?: string;
  /** A second list whose entries are offered too */
  also?: string;
  /** For designations: only those of this department. Empty: the department has to be chosen first. Left out: all of them. */
  department?: string;
  /** Entries that belong to this industry come first */
  industry?: string;
  /** Country code and state: places inside them come first */
  country?: string; state?: string };
const COUNTRY_NAMES: Option[] = [...COUNTRIES].sort((a, b) => a.name.localeCompare(b.name)).map((c) => ({ value: c.name, label: c.name, hint: c.code, mark: <CountryFlag code={c.code} /> }));
type Found = { total?: number; /** The department that was asked for */ department?: string | null; items: { value: string; fits?: boolean; aka?: string; data?: MasterEntry["data"] }[] };
const placeHint = (d: MasterEntry["data"] | undefined, country?: string) => [d?.state, country ? null : countryByCode(d?.country ?? "")?.name].filter(Boolean).join(", ") || undefined;

/** Choices, search and "Add new" of one list, from Master Data or, on a shared form, from the form's own address. */
function useList({ list, also, department, industry, country, state }: P, off = false) {
  const open = useContext(OpenFormLists); const m = useMaster(!open && !off); const countries = list === "countries"; const big = BIG_LISTS.includes(list); const place = PLACE_LISTS.includes(list);
  // Where nobody can choose a department (the Console Admin closed the field beside this one, or the list), every designation is offered.
  const view = useControls(); const id = useContext(FieldId); const beside = id ? view?.fields[`${id.slice(0, id.lastIndexOf("."))}.department`]?.state : undefined;
  const free = (!!beside && beside !== "on") || (!!m.data && !m.data.lists.some((l) => l.key === "departments"));
  const strict = list === "designations" && department !== undefined && (!!department || !free); const locked = strict && !department;
  const [q, setQ] = useState<string | null>(null); const [asked, setAsked] = useState<string | null>(null);
  useEffect(() => { const t = setTimeout(() => setAsked(q), q ? 200 : 0); return () => clearTimeout(t); }, [q]);
  const find = `?${new URLSearchParams({ ...(asked?.trim() ? { q: asked.trim() } : {}), ...(department ? { department, only: "1" } : {}), ...(place && country ? { country } : {}), ...(place && state && list === "cities" ? { state } : {}) })}`;
  const far = useApi<Found>(!big || locked || asked === null ? null : open ? `${open}/${list}${find}` : `/master/${list}/items${find}`);
  const one = useApi<Found>(open && !big && !countries ? `${open}/${list}` : null); const two = useApi<Found>(open && also ? `${open}/${also}` : null);
  const own = m.data; // The answer for the department chosen before stays in memory for a moment; it is not shown.
  const stale = strict && !!far.data && (far.data.department ?? "") !== department; const farData = stale ? undefined : far.data; const { data: oneData } = one; const { data: twoData } = two;
  const options = useMemo<Option[]>(() => {
    if (countries) return COUNTRY_NAMES;
    if (place) return (farData?.items ?? []).map((x, i) => ({ value: `${i}`, label: x.value, hint: placeHint(x.data, country), group: state && farData?.items.some((y) => y.fits) ? (x.fits ? "In this state" : "Everything else") : undefined }));
    if (big) return (farData?.items ?? []).map((x) => ({ value: x.value, label: x.value, hint: x.aka ?? x.data?.aka }));
    const of = (k: string) => own?.lists.find((l) => l.key === k)?.items.filter((x) => x.active) ?? [];
    if (list === "timeZones") {
      const zones = open ? oneData?.items ?? [] : of(list); const here = (x: { data?: MasterEntry["data"] }) => !!country && !!x.data?.countries?.includes(country); const some = zones.some(here);
      return (some ? [...zones.filter(here), ...zones.filter((x) => !here(x))] : zones).map((x) => ({ value: x.value, label: x.value, hint: x.data?.utc, group: some ? (here(x) ? "In this country" : "Everything else") : undefined }));
    }
    if (open) return [...new Set([...(oneData?.items ?? []), ...(twoData?.items ?? [])].map((x) => x.value))].map((v) => ({ value: v, label: v }));
    const fits = (x: MasterEntry) => !!industry && !!x.data.industries?.includes(industry); const rows = of(list); const some = rows.some(fits);
    const main = (some ? [...rows.filter(fits), ...rows.filter((x) => !fits(x))] : rows).map((x) => ({ value: x.value, label: x.value, group: some ? (fits(x) ? "For this industry" : "Everything else") : undefined }));
    return also ? [...main, ...of(also).filter((x) => !main.some((y) => y.value === x.value)).map((x) => ({ value: x.value, label: x.value }))] : main;
  }, [countries, big, farData, own, open, oneData, twoData, list, also, industry, place, country, state]);
  const { Icon, tone } = masterLook(list); const local = !!open || countries;
  return {
    found: farData?.items, options, look: { icon: <Icon className="size-4" />, tone, title: masterList(list)?.label ?? "Countries" }, addText: local ? "Use your own" : "Add new",
    remote: big ? { search: setQ, busy: far.isLoading || q !== asked || (stale && !far.error), total: farData?.total ?? options.length } : undefined,
    ...(locked ? { disabled: true, placeholder: "Select department first" } : {}),
    // Without the right to add, the choices stay and "Add new" goes.
    onAdd: !local && (!own?.canAdd || own.lists.find((l) => l.key === list)?.readonly) ? undefined : async (t: string) => (local ? t : m.add(list, t, list === "designations" && department ? { data: { departments: [department] } } : place ? { data: { ...(country ? { country } : {}), ...(list === "cities" && state ? { state } : {}) } } : {})),
  };
}
/** A dropdown over one Master Data list, with "Add new" at the bottom. */
export function MasterOne({ value, onChange, ...p }: P & { value: string; onChange: (v: string) => void }) {
  const { found: _f, ...l } = useList(p); const { list: _l, also: _a, department: _d, industry: _i, country: _c, state: _s, ...rest } = p;
  return <Picker {...rest} {...l} value={value ? [value] : []} onChange={(v) => onChange(v[0] ?? "")} />;
}
const USUAL = ["USD", "EUR", "GBP", "INR", "AED"];
const nameOfCurrency = (() => { let n: Intl.DisplayNames | null = null; return (c: string) => { try { n ??= new Intl.DisplayNames(["en"], { type: "currency" }); const x = n.of(c); return x === c ? undefined : x; } catch { return undefined; } }; })();
const ALL_CURRENCIES = masterList("currencies")!.defaults;
/** A currency from Master Data, the usual ones first. On pages without Master Data (`plain`) every currency is offered. */
export function CurrencyOne({ value, onChange, plain, label = "Currency", clearable = false, ...p }: { value: string; onChange: (v: string) => void; plain?: boolean; label?: string; clearable?: boolean; disabled?: boolean; small?: boolean; className?: string; placeholder?: string }) {
  const l = useList({ list: "currencies", label }, plain); const { Icon, tone } = masterLook("currencies");
  const options = useMemo<Option[]>(() => { const own = l.options.map((o) => o.value), all = own.length ? own : ALL_CURRENCIES; const o = (c: string, group: string) => ({ value: c, label: c, hint: nameOfCurrency(c), group }); return [...USUAL.filter((c) => all.includes(c)).map((c) => o(c, "Often used")), ...all.filter((c) => !USUAL.includes(c)).map((c) => o(c, "All currencies"))]; }, [l.options]);
  return <Picker {...p} label={label} clearable={clearable} options={options} look={{ icon: <Icon className="size-4" />, tone, title: "Currencies" }} onAdd={plain ? undefined : l.onAdd} value={value ? [value] : []} onChange={(v) => onChange(v[0] ?? "")} />;
}
export type PlaceFields = { country?: string; state?: string; city?: string; timeZone?: string };
/** State or city. Choosing one also fills in what belongs to it: the state and country of a city, and the time zone. */
export function PlaceOne({ list, value, onChange, ...p }: Omit<P, "list"> & { list: "states" | "cities"; value: string; onChange: (v: PlaceFields) => void }) {
  const { found, ...l } = useList({ list, ...p }); const { country, state: _s, also: _a, department: _d, industry: _i, ...rest } = p; const key = list === "states" ? "state" : "city"; const open = useContext(OpenFormLists);
  const pick = (v: string) => {
    if (!v) { onChange({ [key]: "" }); return; }
    const x = /^\d+$/.test(v) ? found?.[Number(v)] : undefined; const d = x?.data;
    onChange({ [key]: x?.value ?? v, ...(d?.country && !country ? { country: d.country } : {}), ...(list === "cities" && d?.state ? { state: d.state } : {}), ...(list === "states" && (x?.value ?? v) !== value ? { city: "" } : {}), ...(d?.timeZone ? { timeZone: d.timeZone } : {}) });
  };
  // Without a country a new place could not be found again, so the country is asked for first.
  return <Picker {...rest} {...l} onAdd={open || country ? l.onAdd : undefined} value={value ? [value] : []} onChange={(v) => pick(v[0] ?? "")} />;
}
/** Another country: its states, cities and time zones are different ones. */
export const newCountry = (country: string): PlaceFields => ({ country, state: "", city: "", timeZone: "" });
/** Several entries, kept as one comma-separated text. */
export function MasterMany({ value, onChange, ...p }: P & { value: string; onChange: (v: string) => void }) {
  const { found: _f, ...l } = useList(p); const { list: _l, also: _a, department: _d, industry: _i, country: _c, state: _s, ...rest } = p;
  return <Picker {...rest} {...l} multiple value={value.split(/\s*,\s*/).filter(Boolean)} onChange={(v) => onChange(v.join(", "))} onAdd={l.onAdd && ((t) => l.onAdd!(t.replace(/,/g, " ").replace(/\s+/g, " ").trim()))} />;
}
