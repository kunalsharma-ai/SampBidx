"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Calculator, Copy, Globe2, Lock, Trash2, Undo2, Unlock } from "lucide-react";
import { allocateSample, applyMaster, bandField, BEST_EFFORTS, changeMethodology, COUNTRY_GROUPS, countryByCode, formatColumns, formatFor, formatQuantity, isPassed, PASS, priceKey, priceQuery, quotedQuantity, readFeasibility, specParts, usesField, type BidFormat, type BidPart, type CountrySpec } from "@sampbidx/core";
import { Badge, Button, Input, errorText, useToast } from "@/components/ui";
import { CountryFlag, RegionFlags } from "@/components/ui/CountryFlag";
import { useApi } from "@/lib/hooks";
import { post } from "@/lib/api";
import { cx, fmtMoney, numLocale } from "@/lib/format";
import { COUNTRY_OPTIONS, One, Picker, opts, usePopover, type Option } from "../ops/bits";
import { MasterMany, MasterOne } from "../MasterPick";
import { ServicePick } from "./ServicePick";

export type Spec = CountrySpec;
const REGION_OPTIONS: Option[] = Object.keys(COUNTRY_GROUPS).map((g) => ({ value: g, label: g, mark: <RegionFlags region={g} /> }));
type Col = { k: string; label: string; w: string; kind: "num" | "segment" | "one" | "many" | "feasibility" | "service"; list?: string; max?: number };
const WIDTH: Record<string, string> = { segment: "min-w-48", sampleSize: "min-w-22", sessions: "min-w-20", loi: "min-w-18", ir: "min-w-18", audience: "min-w-40", methodology: "min-w-44", languages: "min-w-36", age: "min-w-28", gender: "min-w-32", setting: "min-w-36", recruitment: "min-w-44", incentive: "min-w-40", deliverables: "min-w-44" };
/** The columns for the services in the list, in the wording of each service. */
const columns = (rows: Spec[], category: string, service: string): Col[] => formatColumns(rows.map((r) => r.values), category, service).map((c) => ({ ...c, w: WIDTH[c.k] ?? "min-w-20", kind: c.k === "methodology" ? "service" : c.kind }));
const FEASIBILITY: Col = { k: "feasibility", label: "Feasibility", w: "min-w-36", kind: "feasibility" };
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const cast = (c: Col, v: string) => (c.kind === "feasibility" ? readFeasibility(v) ?? "" : c.kind !== "num" ? v : v === "" ? "" : Number.isFinite(Number(v)) ? Math.min(Math.max(0, Number(v)), c.max ?? Infinity) : "");
export const specNumber = (v: unknown) => (v === "" || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

function Cell({ c, value, onChange, disabled, segments, label, live, hint, part }: { part: BidPart; hint?: string; c: Col; value: string; onChange: (v: string) => void; disabled?: boolean; segments: string[]; label: string; live?: boolean }) {
  if (c.kind === "num") return <input aria-label={label} inputMode="decimal" disabled={disabled} className="inp px-2! py-1! text-sm! tabular-nums" value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))} />;
  if (c.kind === "feasibility") return <FeasibilityInput value={value} onChange={onChange} disabled={disabled} label={label} live={live} hint={hint} />;
  const p = { small: true, label, disabled, value, onChange };
  if (c.kind === "segment") return <One {...p} options={opts(value && !segments.includes(value) ? [value, ...segments] : segments)} onAdd={async (t) => t.slice(0, 120)} />;
  if (c.kind === "service") return <ServicePick {...p} part={part} />;
  return c.kind === "many" ? <MasterMany {...p} list={c.list!} /> : <MasterOne {...p} list={c.list!} />;
}

/** A number of completes, "Best efforts" or "Pass". What is typed is read when the field is left. */
function FeasibilityInput({ value, onChange, disabled, label, live, hint }: { hint?: string; value: string; onChange: (v: string) => void; disabled?: boolean; label: string; live?: boolean }) {
  const toast = useToast(); const [t, setT] = useState<string | null>(null);
  const save = (raw: string) => { const v = readFeasibility(raw); if (raw.trim() && v === null) { toast({ tone: "info", text: "Enter a number, Best efforts or Pass" }); setT(null); return; } setT(null); if ((v ?? "") !== value) onChange(v ?? ""); };
  const quick = [BEST_EFFORTS, PASS];
  return <div className="space-y-1"><input aria-label={label} disabled={disabled} className={`inp px-2! py-1! text-sm!${hint ? " placeholder:text-(--text)" : ""}`} placeholder={hint ?? "Number"} value={t ?? value} onChange={(e) => (live ? onChange(e.target.value) : setT(e.target.value))} onBlur={() => t !== null && save(t)} onKeyDown={(e) => { if (e.key === "Enter" && t !== null) { e.preventDefault(); save(t); } }} />
    {!disabled && <div className="flex gap-1">{quick.map((x) => <button key={x} type="button" aria-pressed={value === x} className={cx("rounded-md border px-1.5 py-0.5 text-[0.68rem] font-semibold whitespace-nowrap", value === x ? "border-(--accent) bg-(--accent) text-(--accent-ink)" : "hover:bg-(--surface-2)")} onMouseDown={(e) => e.preventDefault()} onClick={() => { setT(null); onChange(value === x ? "" : x); }}>{x}</button>)}</div>}</div>;
}

/** "Apply" under a column name: one value for all countries or for the ticked ones. */
function ApplyMenu({ c, rows, segments, start, onApply, part }: { part: BidPart; c: Col; rows: Spec[]; segments: string[]; start: string; onApply: (k: string, v: unknown, to: string[] | "all" | "empty") => void }) {
  const [open, setOpen] = useState(false); const [v, setV] = useState(""); const [some, setSome] = useState(false); const [pick, setPick] = useState<string[]>([]);
  const { anchor, show } = usePopover(open, () => setOpen(false), 300);
  const go = (to: string[] | "all" | "empty") => { onApply(c.k, cast(c, v), to); setOpen(false); };
  return (
    <span ref={anchor} className="inline-block">
      <button type="button" aria-expanded={open} aria-label={`Apply ${c.label} to countries`} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.68rem] font-semibold normal-case tracking-normal text-(--accent) hover:bg-(--surface-2)" onClick={() => { setV(start); setSome(false); setPick([]); setOpen(!open); }}><Copy className="size-3" />Apply to…</button>
      {show(<div className="space-y-3 p-4 text-start text-sm font-normal normal-case tracking-normal text-(--text)">
        <div className="font-bold">{c.label}</div>
        <Cell part={part} c={c} value={v} onChange={setV} segments={segments} label={c.label} live />
        {!some ? <div className="grid gap-2"><Button size="sm" disabled={cast(c, v) === ""} onClick={() => go("all")}>Apply to all countries</Button><Button size="sm" variant="soft" disabled={cast(c, v) === ""} onClick={() => setSome(true)}>Apply to selected countries</Button><Button size="sm" variant="ghost" disabled={cast(c, v) === ""} onClick={() => go("empty")}>Fill only empty cells</Button></div>
          : <><div className="scroll-thin max-h-44 space-y-1 overflow-y-auto rounded-lg border p-2">{rows.map((r) => <label key={r.country} className="flex items-center gap-2"><input type="checkbox" disabled={r.locked} checked={pick.includes(r.country)} onChange={() => setPick(pick.includes(r.country) ? pick.filter((x) => x !== r.country) : [...pick, r.country])} /><CountryFlag code={r.country} />{countryByCode(r.country)?.name ?? r.country}{r.locked && <Lock className="size-3 muted" />}</label>)}</div><div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setSome(false)}>Back</Button><Button size="sm" disabled={!pick.length} onClick={() => go(pick)}>Apply to selected countries</Button></div></>}
      </div>)}
    </span>
  );
}

export type Quote = { key: string; country: string; rate: { rate: string; currency: string; source: string; estimated: boolean; explanation: string } | null; feasibility: [number, number] | null; problem: string | null };
const PROBLEM: Record<string, string> = { by_hand: "Enter the price here", incomplete: "Enter LOI and IR", no_segment: "Segment not on the rate card", no_rate: "No rate on the card", hidden: "Hidden", choose_segment: "Choose a segment", no_card: "No rate card for this service. Enter price and feasibility yourself." };
const MISSING: Record<string, string> = { audience: "target audience", ir: "IR", qty: "quantity", unit: "unit", sub: "sub-services" };
export function problemText(p: string, x: BidFormat = formatFor("", "other")) {
  if (p.startsWith("no_exchange_rate")) return `No exchange rate for ${p.split(":")[1]}`;
  if (p.startsWith("missing:")) return `For the card price, fill in: ${p.slice(8).split(",").map((k) => (k === "band" ? (bandField(x) === "days" ? "days" : bandField(x) === "loi" ? "LOI" : "duration") : MISSING[k] ?? k)).join(", ")}`;
  return PROBLEM[p] ?? p;
}

/** Prices entered on the bid instead of the card price, by country. Null: back to the card. */
export type OwnPrices = Record<string, string | null>;
const PRICE_COL: Col = { k: "price", label: "Price (CPI)", w: "min-w-30", kind: "num" };
/** Total of a list of countries. With `group` the rows are those of one target group, otherwise whole countries with all their groups. */
export const totalAt = (rows: Spec[], q: Record<string, Quote>, own: OwnPrices, group: string | null, category: string) => rows.flatMap((r) => (group === null ? specParts(r.country, r.values, category) : [{ key: priceKey(r.country, group), values: r.values, part: category }])).reduce((a, p) => a + Number(own[p.key] || q[p.key]?.rate?.rate || 0) * quotedQuantity(p.values, p.part), 0);

/** Live prices from the rate cards for the rows on screen. */
export function useCardPrices(rows: Spec[], o: { clientId: string | null; currency: string; category: string }) {
  const [q, setQ] = useState<Record<string, Quote>>({}); const [busy, setBusy] = useState(false);
  const asked = rows.flatMap((r) => specParts(r.country, r.values, o.category)).map(priceQuery).filter((x) => x.segment || x.service);
  const key = JSON.stringify([o.clientId, o.currency, o.category, asked]);
  useEffect(() => {
    let off = false; const ask = asked;
    const t = setTimeout(async () => {
      if (!ask.length || o.currency.length !== 3) { if (!off) setQ({}); return; }
      setBusy(true);
      try { const list = await post<Quote[]>("/bid-form/rates", { clientId: o.clientId || null, currency: o.currency, rows: ask }); if (!off) setQ(Object.fromEntries(list.map((x) => [x.key, x]))); } catch { if (!off) setQ({}); }
      if (!off) setBusy(false);
    }, 350);
    return () => { off = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return { q, busy };
}
const n = (v: number) => v.toLocaleString(numLocale());

export function SpecTable({ rows, setRows, category, group, service, copy, editable, clientId, currency, prices, own, setOwn, defaults = {}, once }: { /** Service and audience are the same for all countries and stand above the list */ once?: boolean; rows: Spec[]; setRows: (r: Spec[]) => void; /** Study type of these rows */ category: BidPart; /** Target group the rows belong to */ group: string; /** Service of new rows */ service: string; copy?: ReactNode; editable: boolean; clientId: string | null; currency: string; prices: ReturnType<typeof useCardPrices>; own?: OwnPrices; setOwn?: (v: OwnPrices) => void; defaults?: Record<string, unknown> }) {
  const toast = useToast(); const [undo, setUndo] = useState<Spec[] | null>(null); const [total, setTotal] = useState("");
  const { data: seg } = useApi<{ label: string; typed?: boolean }[]>(`/bid-form/segments${clientId ? `?clientId=${clientId}` : ""}`);
  const cards = !seg || seg.some((s) => !s.typed);
  // A segment typed for one country is offered for the others as well.
  const segments = useMemo(() => [...new Set([...(seg ?? []).map((s) => s.label), ...rows.map((r) => String(r.values.segment ?? ""))])].filter(Boolean), [seg, rows]);
  const spec = columns(rows, category, service).filter((c) => !once || !["methodology", "audience"].includes(c.k)); const cols = [...spec, ...(rows.some((r) => str(r.values.cpi) !== "") ? [{ k: "cpi", label: "Own CPI", w: "min-w-20", kind: "num" as const }] : [])];
  const formats = [...new Set((rows.length ? rows : [{ values: { methodology: service } }]).map((r) => formatFor(r.values.methodology, category)))]; const one = new Set(formats.map((x) => x.unit[0])).size === 1; const x0 = formats[0];
  const PRICE: Col = { ...PRICE_COL, label: !one ? "Price per unit" : x0.card ? "Price (CPI)" : x0.price };
  // The results stand next to the figures they follow from.
  const at = Math.max(...["sampleSize", "sessions", "perSession", "loi", "ir", "duration", "days"].map((k) => cols.findIndex((c) => c.k === k))) + 1; const shown = [...cols.slice(0, at), FEASIBILITY, PRICE, ...cols.slice(at)];
  const pk = (code: string) => priceKey(code, group);
  const mine = own ?? {}; const canPrice = editable && !!setOwn; const sum = totalAt(rows, prices.q, mine, group, category);
  const applyPrice = (v: unknown, to: string[] | "all" | "empty") => { const list = rows.filter((r) => !r.locked && (to === "all" || (to === "empty" ? !mine[pk(r.country)] && !prices.q[pk(r.country)]?.rate : to.includes(r.country)))); setOwn?.({ ...mine, ...Object.fromEntries(list.map((r) => [pk(r.country), String(v)])) }); toast({ tone: "ok", text: `Applied to ${list.length} countries` }); };
  const step = (next: Spec[], text?: string) => { setUndo(rows); setRows(next); if (text) toast({ tone: "ok", text }); };
  /** A price typed for another service does not carry over. */
  const forget = (codes: string[]) => { if (setOwn && codes.length) setOwn({ ...mine, ...Object.fromEntries(codes.map((c) => [pk(c), null])) }); };
  const switches = (r: Spec, to: string) => formatFor(r.values.methodology, category).unit[0] !== formatFor(to, category).unit[0];
  const setCell = (code: string, c: Col, v: string) => c.kind === "service" ? (forget(rows.filter((r) => r.country === code && switches(r, v)).map((r) => r.country)), setRows(rows.map((r) => (r.country === code ? { ...r, values: changeMethodology(r.values, v, category), overridden: [...new Set([...r.overridden, c.k])] } : r)))) : setRows(rows.map((r) => (r.country === code ? { ...r, values: { ...r.values, [c.k]: c.kind === "num" && v.endsWith(".") ? v : cast(c, v) }, overridden: [...new Set([...r.overridden, c.k])] } : r)));
  const apply = (k: string, v: unknown, to: string[] | "all" | "empty") => {
    if (k === "methodology") {
      const to_ = rows.filter((r) => !r.locked && (to === "all" || (to === "empty" ? !str(r.values.methodology) : to.includes(r.country)))); forget(to_.filter((r) => switches(r, str(v))).map((r) => r.country));
      step(rows.map((r) => (to_.includes(r) ? { ...r, values: changeMethodology(r.values, str(v), category) } : r)), `Applied to ${to_.length} countries`); return;
    }
    const r = applyMaster({ [k]: v }, rows, { mode: to === "all" ? "all" : to === "empty" ? "fill_empty" : "selected", targets: Array.isArray(to) ? to : undefined, includeCountrySpecific: true, overwriteOverrides: true });
    step(r.countries, r.skippedLocked.length ? `Applied. Locked countries were left as they are: ${r.skippedLocked.join(", ")}` : `Applied to ${r.changes.length} countries`);
  };
  const choose = (codes: string[]) => { const add = codes.filter((c) => !rows.some((r) => r.country === c)); const gone = rows.filter((r) => !codes.includes(r.country)); if (gone.some((r) => r.locked)) { toast({ tone: "info", text: "Unlock a country before you remove it" }); return; } step([...rows.filter((r) => codes.includes(r.country)), ...add.map((c) => ({ country: c, values: { ...defaults }, overridden: [], locked: false }))]); };
  const split = () => { try { const r = allocateSample(Number(total), rows.filter((x) => !x.locked && !isPassed(x.values.feasibility)).map((x) => ({ code: x.country })), "equal"); step(rows.map((x) => (r.allocations[x.country] === undefined ? x : { ...x, values: { ...x.values, [formatFor(x.values.methodology, category).qty]: r.allocations[x.country] } })), "Sample split across countries"); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const all = rows.reduce((a, r) => a + quotedQuantity(r.values, category), 0); const counted = x0.card ? "Total sample" : `Total ${x0.unit[1]}`; const passed = rows.filter((r) => isPassed(r.values.feasibility)).length;
  return (
    <div>
      {editable && <div className="flex flex-wrap items-end gap-3 border-b p-4">
        <div className="min-w-60 flex-1"><div className="mb-1.5 text-[0.8rem] font-semibold">Countries</div><Picker multiple label="Countries" placeholder="Choose countries" options={COUNTRY_OPTIONS} value={rows.map((r) => r.country)} onChange={choose} /></div>
        <div className="w-44"><One label="Add a region" placeholder="Add a region" options={REGION_OPTIONS} value="" onChange={(g) => g && choose([...new Set([...rows.map((r) => r.country), ...COUNTRY_GROUPS[g as keyof typeof COUNTRY_GROUPS]])])} /></div>
        {rows.length > 1 && one && <div className="flex gap-1.5"><Input aria-label={counted} placeholder={counted} inputMode="numeric" className="w-32" value={total} onChange={(e) => setTotal(e.target.value.replace(/\D/g, ""))} /><Button variant="soft" icon={<Calculator className="size-4" />} disabled={!Number(total)} onClick={split}>Split equally</Button></div>}
        {copy}{undo && <Button variant="ghost" icon={<Undo2 className="size-4" />} onClick={() => { setRows(undo); setUndo(null); }}>Undo</Button>}
      </div>}
      {!rows.length ? <div className="flex flex-col items-center gap-2 px-6 py-10 text-center"><Globe2 className="size-8 text-(--accent)" /><b>No countries yet</b><p className="text-sm muted">Choose the countries above. Each one gets its own row with the details of the service.</p></div> : (
        <div className="overflow-x-auto"><table className="tbl text-sm"><thead><tr>
          <th className="sticky start-0 z-10 bg-(--surface-solid) align-top">Country</th>
          {shown.map((c) => <th key={c.k} className={cx("align-top", c.w)}><div className="whitespace-nowrap">{c.label}</div>{editable && rows.length > 1 && (c !== PRICE || canPrice) && <ApplyMenu part={category} c={c} rows={rows} segments={segments} start={str(rows.find((r) => str(r.values[c.k]) !== "")?.values[c.k])} onApply={c === PRICE ? (_k, v, to) => applyPrice(v, to) : apply} />}</th>)}
          {editable && <th />}
        </tr></thead><tbody>{rows.map((r) => { const p = prices.q[pk(r.country)]; const typed = mine[pk(r.country)]; const x = formatFor(r.values.methodology, category); const size = formatQuantity(r.values, category); const pass = isPassed(r.values.feasibility); const can = specNumber(r.values.feasibility); const most = can ?? p?.feasibility?.[1]; return (
          <tr key={r.country} className={cx(r.locked && "bg-(--surface-2)")}>
            <td className="sticky start-0 z-10 whitespace-nowrap bg-(--surface-solid) font-semibold"><span className="flex items-center gap-2"><CountryFlag code={r.country} />{countryByCode(r.country)?.name ?? r.country}</span></td>
            {shown.map((c) => c === PRICE ? <td key={c.k} className="whitespace-nowrap">{pass ? <Badge tone="neutral">Not quoted</Badge> : <>
              {canPrice && p?.problem !== "hidden" && <input aria-label={`${countryByCode(r.country)?.name ?? r.country} ${PRICE.label}`} inputMode="decimal" disabled={r.locked} className="inp px-2! py-1! text-sm! tabular-nums" placeholder={p?.rate?.rate ?? "0.00"} value={typed ?? p?.rate?.rate ?? ""} onChange={(e) => setOwn!({ ...mine, [pk(r.country)]: e.target.value.replace(/[^\d.]/g, "") })} onBlur={() => { const v = typed; if (v !== undefined && v !== null && (!Number(v) || Number(v) === Number(p?.rate?.rate))) setOwn!({ ...mine, [pk(r.country)]: null }); }} />}
              {!canPrice && typed && <b className="tabular-nums">{fmtMoney(typed!, currency)}</b>}
              {(!canPrice || p?.problem === "hidden") && !typed ? (p?.rate ? <span title={`${p.rate.source}: ${p.rate.explanation}`}><b className="tabular-nums">{fmtMoney(p.rate.rate, p.rate.currency)}</b>{p.rate.estimated && <Badge tone="warn" className="ms-1.5">Estimated</Badge>}</span> : p?.problem ? <span className="block max-w-44 whitespace-normal text-xs muted">{problemText(p.problem, x)}</span> : <span className="text-xs muted">{!cards ? PROBLEM.by_hand : r.values.segment ? "" : x.card ? "Choose a segment" : "Choose a service"}</span>) : <div className="mt-1 text-xs">{typed && p?.rate && Number(typed) !== Number(p.rate.rate) ? <span className="muted" title={`${p.rate.source}: ${p.rate.explanation}`}><span>Card:</span> {fmtMoney(p.rate.rate, p.rate.currency)}{canPrice && !r.locked && <button type="button" className="ms-1.5 font-semibold text-(--accent)" onClick={() => setOwn!({ ...mine, [pk(r.country)]: null })}>Use card price</button>}</span> : typed ? <span className="muted">Entered by you</span> : p?.rate ? <span title={`${p.rate.source}: ${p.rate.explanation}`}><Badge tone={p.rate.estimated ? "warn" : "ok"}>{p.rate.estimated ? "Rate card, estimated" : "Rate card"}</Badge></span> : (p?.rate ? <span title={`${p.rate.source}: ${p.rate.explanation}`}><b className="tabular-nums">{fmtMoney(p.rate.rate, p.rate.currency)}</b>{p.rate.estimated && <Badge tone="warn" className="ms-1.5">Estimated</Badge>}</span> : p?.problem ? <span className="block max-w-44 whitespace-normal text-xs muted">{problemText(p.problem, x)}</span> : <span className="text-xs muted">{!cards ? PROBLEM.by_hand : r.values.segment ? "" : x.card ? "Choose a segment" : "Choose a service"}</span>)}</div>}</>}</td> : c === FEASIBILITY ? <td key={c.k}><Cell part={category} c={FEASIBILITY} label={`${countryByCode(r.country)?.name ?? r.country} Feasibility`} value={str(r.values.feasibility)} hint={p?.feasibility ? (p.feasibility[0] === p.feasibility[1] ? n(p.feasibility[1]) : `${n(p.feasibility[0])} to ${n(p.feasibility[1])}`) : undefined} disabled={!editable || r.locked} segments={segments} onChange={(v) => setCell(r.country, FEASIBILITY, v)} />{!pass && (p?.feasibility || can !== null) && <div className="mt-1 whitespace-nowrap text-xs">{p?.feasibility && !str(r.values.feasibility) && <Badge tone="ok">Rate card</Badge>}{p?.feasibility && str(r.values.feasibility) !== "" && <span className="muted"><span>Card:</span> {p.feasibility[0] === p.feasibility[1] ? `up to ${n(p.feasibility[1])}` : `${n(p.feasibility[0])} to ${n(p.feasibility[1])}`}</span>}{size !== null && most !== undefined && size > most && r.values.feasibility !== BEST_EFFORTS && <span className="block font-semibold text-(--bad)">Sample is higher</span>}</div>}</td> : !usesField(r.values, c.k, category) && c.k !== "cpi" ? <td key={c.k} className="text-center muted" title="Not used for this service">–</td> : <td key={c.k}><Cell part={category} c={c} label={`${countryByCode(r.country)?.name ?? r.country} ${c.label}`} value={str(r.values[c.k])} disabled={!editable || r.locked} segments={segments} onChange={(v) => setCell(r.country, c, v)} /></td>)}
            {editable && <td className="whitespace-nowrap"><button type="button" aria-label={r.locked ? "Unlock" : "Lock"} title={r.locked ? "Unlock" : "Lock this country so bulk changes skip it"} className="rounded p-1 hover:bg-(--surface-2)" onClick={() => setRows(rows.map((x) => (x.country === r.country ? { ...x, locked: !x.locked } : x)))}>{r.locked ? <Lock className="size-4 text-(--accent)" /> : <Unlock className="size-4 muted" />}</button><button type="button" aria-label="Remove" disabled={r.locked} className="rounded p-1 muted hover:text-(--bad) disabled:opacity-40" onClick={() => step(rows.filter((x) => x.country !== r.country))}><Trash2 className="size-4" /></button></td>}
          </tr>); })}</tbody></table></div>
      )}
      {rows.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm"><span><b>{rows.length}</b> <span className="muted">countries</span>{passed > 0 && <span className="ms-3"><b>{passed}</b> <span className="muted">not quoted</span></span>}</span>{one && <span><span className="muted">{counted}</span> <b className="tabular-nums">{n(all)}</b></span>}{sum > 0 && <span><span className="muted">Total of the countries</span> <b className="text-base tabular-nums">{fmtMoney(sum, currency)}</b></span>}{editable && !cards && canPrice && <span className="text-xs muted">You can type segment, feasibility and price yourself. A rate card is not needed.</span>}</div>}
    </div>
  );
}
