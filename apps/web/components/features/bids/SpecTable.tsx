"use client";
import { useEffect, useMemo, useState } from "react";
import { Calculator, Copy, Globe2, Lock, Trash2, Undo2, Unlock } from "lucide-react";
import { allocateSample, applyMaster, BEST_EFFORTS, COUNTRY_GROUPS, countryByCode, isPassed, PASS, readFeasibility, type CountrySpec } from "@sampbidx/core";
import { Badge, Button, Input, errorText, useToast } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { post } from "@/lib/api";
import { cx, fmtMoney } from "@/lib/format";
import { COUNTRY_OPTIONS, One, Picker, opts, usePopover } from "../ops/bits";
import { MasterMany, MasterOne } from "../MasterPick";

export type Spec = CountrySpec;
type Col = { k: string; label: string; w: string; kind: "num" | "segment" | "one" | "many" | "feasibility"; list?: string; max?: number };
const COLS: Col[] = [
  { k: "segment", label: "Panel / Segment", w: "min-w-48", kind: "segment" }, { k: "sampleSize", label: "Sample (N)", w: "min-w-22", kind: "num", max: 10_000_000 }, { k: "loi", label: "LOI (min)", w: "min-w-18", kind: "num", max: 600 }, { k: "ir", label: "IR (%)", w: "min-w-18", kind: "num", max: 100 },
  { k: "audience", label: "Target audience", w: "min-w-40", kind: "one", list: "audiences" }, { k: "methodology", label: "Methodology", w: "min-w-40", kind: "one", list: "methodologies" }, { k: "languages", label: "Language", w: "min-w-36", kind: "many", list: "languages" }, { k: "age", label: "Age", w: "min-w-28", kind: "one", list: "ages" }, { k: "gender", label: "Gender", w: "min-w-32", kind: "one", list: "genders" },
];
const FEASIBILITY: Col = { k: "feasibility", label: "Feasibility", w: "min-w-36", kind: "feasibility" };
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));
const cast = (c: Col, v: string) => (c.kind === "feasibility" ? readFeasibility(v) ?? "" : c.kind !== "num" ? v : v === "" ? "" : Number.isFinite(Number(v)) ? Math.min(Math.max(0, Number(v)), c.max ?? Infinity) : "");
export const specNumber = (v: unknown) => (v === "" || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));

function Cell({ c, value, onChange, disabled, segments, label, live }: { c: Col; value: string; onChange: (v: string) => void; disabled?: boolean; segments: string[]; label: string; live?: boolean }) {
  if (c.kind === "num") return <input aria-label={label} inputMode="decimal" disabled={disabled} className="inp px-2! py-1! text-sm! tabular-nums" value={value} onChange={(e) => onChange(e.target.value.replace(/[^\d.]/g, ""))} />;
  if (c.kind === "feasibility") return <FeasibilityInput value={value} onChange={onChange} disabled={disabled} label={label} live={live} />;
  const p = { small: true, label, disabled, value, onChange };
  if (c.kind === "segment") return <One {...p} options={opts(segments)} />;
  return c.kind === "many" ? <MasterMany {...p} list={c.list!} /> : <MasterOne {...p} list={c.list!} />;
}

/** A number of completes, "Best efforts" or "Pass". What is typed is read when the field is left. */
function FeasibilityInput({ value, onChange, disabled, label, live }: { value: string; onChange: (v: string) => void; disabled?: boolean; label: string; live?: boolean }) {
  const toast = useToast(); const [t, setT] = useState<string | null>(null);
  const save = (raw: string) => { const v = readFeasibility(raw); if (raw.trim() && v === null) { toast({ tone: "info", text: "Enter a number, Best efforts or Pass" }); setT(null); return; } setT(null); if ((v ?? "") !== value) onChange(v ?? ""); };
  const quick = [BEST_EFFORTS, PASS];
  return <div className="space-y-1"><input aria-label={label} disabled={disabled} className="inp px-2! py-1! text-sm!" placeholder="Number" value={t ?? value} onChange={(e) => (live ? onChange(e.target.value) : setT(e.target.value))} onBlur={() => t !== null && save(t)} onKeyDown={(e) => { if (e.key === "Enter" && t !== null) { e.preventDefault(); save(t); } }} />
    {!disabled && <div className="flex gap-1">{quick.map((x) => <button key={x} type="button" aria-pressed={value === x} className={cx("rounded-md border px-1.5 py-0.5 text-[0.68rem] font-semibold whitespace-nowrap", value === x ? "border-(--accent) bg-(--accent) text-(--accent-ink)" : "hover:bg-(--surface-2)")} onMouseDown={(e) => e.preventDefault()} onClick={() => { setT(null); onChange(value === x ? "" : x); }}>{x}</button>)}</div>}</div>;
}

/** "Apply" under a column name: one value for all countries or for the ticked ones. */
function ApplyMenu({ c, rows, segments, start, onApply }: { c: Col; rows: Spec[]; segments: string[]; start: string; onApply: (k: string, v: unknown, to: string[] | "all" | "empty") => void }) {
  const [open, setOpen] = useState(false); const [v, setV] = useState(""); const [some, setSome] = useState(false); const [pick, setPick] = useState<string[]>([]);
  const { anchor, show } = usePopover(open, () => setOpen(false), 300);
  const go = (to: string[] | "all" | "empty") => { onApply(c.k, cast(c, v), to); setOpen(false); };
  return (
    <span ref={anchor} className="inline-block">
      <button type="button" aria-expanded={open} aria-label={`Apply ${c.label} to countries`} className="inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[0.68rem] font-semibold normal-case tracking-normal text-(--accent) hover:bg-(--surface-2)" onClick={() => { setV(start); setSome(false); setPick([]); setOpen(!open); }}><Copy className="size-3" />Apply to…</button>
      {show(<div className="space-y-3 p-4 text-start text-sm font-normal normal-case tracking-normal text-(--text)">
        <div className="font-bold">{c.label}</div>
        <Cell c={c} value={v} onChange={setV} segments={segments} label={c.label} live />
        {!some ? <div className="grid gap-2"><Button size="sm" disabled={cast(c, v) === ""} onClick={() => go("all")}>Apply to all countries</Button><Button size="sm" variant="soft" disabled={cast(c, v) === ""} onClick={() => setSome(true)}>Apply to selected countries</Button><Button size="sm" variant="ghost" disabled={cast(c, v) === ""} onClick={() => go("empty")}>Fill only empty cells</Button></div>
          : <><div className="scroll-thin max-h-44 space-y-1 overflow-y-auto rounded-lg border p-2">{rows.map((r) => <label key={r.country} className="flex items-center gap-2"><input type="checkbox" disabled={r.locked} checked={pick.includes(r.country)} onChange={() => setPick(pick.includes(r.country) ? pick.filter((x) => x !== r.country) : [...pick, r.country])} />{countryByCode(r.country)?.name ?? r.country}{r.locked && <Lock className="size-3 muted" />}</label>)}</div><div className="flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => setSome(false)}>Back</Button><Button size="sm" disabled={!pick.length} onClick={() => go(pick)}>Apply to selected countries</Button></div></>}
      </div>)}
    </span>
  );
}

export type Quote = { country: string; rate: { rate: string; currency: string; source: string; estimated: boolean; explanation: string } | null; feasibility: [number, number] | null; problem: string | null };
const PROBLEM: Record<string, string> = { incomplete: "Enter LOI and IR", no_segment: "Segment not on the rate card", no_rate: "No rate on the card", hidden: "Hidden" };

/** Sample that counts in totals: a passed country (Pass or 0) counts as zero. */
export const quotedSample = (r: Spec) => (isPassed(r.values.feasibility) ? 0 : specNumber(r.values.sampleSize) ?? 0);

/** Live prices from the rate cards for the rows on screen. */
export function useCardPrices(rows: Spec[], o: { clientId: string | null; currency: string; category: string }) {
  const [q, setQ] = useState<Record<string, Quote>>({}); const [busy, setBusy] = useState(false);
  const key = JSON.stringify([o.clientId, o.currency, o.category, rows.map((r) => [r.country, r.values.segment, r.values.loi, r.values.ir, r.values.sampleSize, r.values.audience])]);
  useEffect(() => {
    let off = false; const ask = rows.filter((r) => r.values.segment);
    const t = setTimeout(async () => {
      if (!ask.length || o.currency.length !== 3) { if (!off) setQ({}); return; }
      setBusy(true);
      try { const list = await post<Quote[]>("/bid-form/rates", { clientId: o.clientId || null, currency: o.currency, component: o.category === "qualitative" ? "qualitative" : "quantitative", rows: ask.map((r) => ({ country: r.country, segment: str(r.values.segment) || null, loi: specNumber(r.values.loi), ir: specNumber(r.values.ir), qty: specNumber(r.values.sampleSize), audience: str(r.values.audience) || null })) }); if (!off) setQ(Object.fromEntries(list.map((x) => [x.country, x]))); } catch { if (!off) setQ({}); }
      if (!off) setBusy(false);
    }, 350);
    return () => { off = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const total = rows.reduce((a, r) => a + Number(q[r.country]?.rate?.rate ?? 0) * quotedSample(r), 0);
  return { q, busy, total };
}
const n = (v: number) => v.toLocaleString("en-US");

export function SpecTable({ rows, setRows, editable, clientId, currency, prices, defaults = {} }: { rows: Spec[]; setRows: (r: Spec[]) => void; editable: boolean; clientId: string | null; currency: string; prices: ReturnType<typeof useCardPrices>; defaults?: Record<string, unknown> }) {
  const toast = useToast(); const [undo, setUndo] = useState<Spec[] | null>(null); const [total, setTotal] = useState("");
  const { data: seg } = useApi<{ label: string }[]>(`/bid-form/segments${clientId ? `?clientId=${clientId}` : ""}`);
  const segments = useMemo(() => (seg ?? []).map((s) => s.label), [seg]);
  const cols = [...COLS, ...(rows.some((r) => str(r.values.cpi) !== "") ? [{ k: "cpi", label: "Own CPI", w: "min-w-20", kind: "num" as const }] : [])];
  const shown = [...cols.slice(0, 4), FEASIBILITY, ...cols.slice(4)]; // next to sample, LOI and IR
  const step = (next: Spec[], text?: string) => { setUndo(rows); setRows(next); if (text) toast({ tone: "ok", text }); };
  const setCell = (code: string, c: Col, v: string) => setRows(rows.map((r) => (r.country === code ? { ...r, values: { ...r.values, [c.k]: c.kind === "num" && v.endsWith(".") ? v : cast(c, v) }, overridden: [...new Set([...r.overridden, c.k])] } : r)));
  const apply = (k: string, v: unknown, to: string[] | "all" | "empty") => {
    const r = applyMaster({ [k]: v }, rows, { mode: to === "all" ? "all" : to === "empty" ? "fill_empty" : "selected", targets: Array.isArray(to) ? to : undefined, includeCountrySpecific: true, overwriteOverrides: true });
    step(r.countries, r.skippedLocked.length ? `Applied. Locked countries were left as they are: ${r.skippedLocked.join(", ")}` : `Applied to ${r.changes.length} countries`);
  };
  const choose = (codes: string[]) => { const add = codes.filter((c) => !rows.some((r) => r.country === c)); const gone = rows.filter((r) => !codes.includes(r.country)); if (gone.some((r) => r.locked)) { toast({ tone: "info", text: "Unlock a country before you remove it" }); return; } step([...rows.filter((r) => codes.includes(r.country)), ...add.map((c) => ({ country: c, values: { ...defaults }, overridden: [], locked: false }))]); };
  const split = () => { try { const r = allocateSample(Number(total), rows.filter((x) => !x.locked && !isPassed(x.values.feasibility)).map((x) => ({ code: x.country })), "equal"); step(rows.map((x) => (r.allocations[x.country] === undefined ? x : { ...x, values: { ...x.values, sampleSize: r.allocations[x.country] } })), "Sample split across countries"); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } };
  const all = rows.reduce((a, r) => a + quotedSample(r), 0); const passed = rows.filter((r) => isPassed(r.values.feasibility)).length;
  return (
    <div>
      {editable && <div className="flex flex-wrap items-end gap-3 border-b p-4">
        <div className="min-w-60 flex-1"><div className="mb-1.5 text-[0.8rem] font-semibold">Countries</div><Picker multiple label="Countries" placeholder="Choose countries" options={COUNTRY_OPTIONS} value={rows.map((r) => r.country)} onChange={choose} /></div>
        <div className="w-44"><One label="Add a region" placeholder="Add a region" options={opts(Object.keys(COUNTRY_GROUPS))} value="" onChange={(g) => g && choose([...new Set([...rows.map((r) => r.country), ...COUNTRY_GROUPS[g as keyof typeof COUNTRY_GROUPS]])])} /></div>
        {rows.length > 1 && <div className="flex gap-1.5"><Input aria-label="Total sample" placeholder="Total sample" inputMode="numeric" className="w-32" value={total} onChange={(e) => setTotal(e.target.value.replace(/\D/g, ""))} /><Button variant="soft" icon={<Calculator className="size-4" />} disabled={!Number(total)} onClick={split}>Split equally</Button></div>}
        {undo && <Button variant="ghost" icon={<Undo2 className="size-4" />} onClick={() => { setRows(undo); setUndo(null); }}>Undo</Button>}
      </div>}
      {!rows.length ? <div className="flex flex-col items-center gap-2 px-6 py-10 text-center"><Globe2 className="size-8 text-(--accent)" /><b>No countries yet</b><p className="text-sm muted">Choose the countries above. Each one gets its own row for segment, sample, LOI, IR and audience.</p></div> : (
        <div className="overflow-x-auto"><table className="tbl text-sm"><thead><tr>
          <th className="sticky start-0 z-10 bg-(--surface-solid) align-top">Country</th>
          {shown.map((c) => <th key={c.k} className={cx("align-top", c.w)}><div className="whitespace-nowrap">{c.label}</div>{editable && rows.length > 1 && <ApplyMenu c={c} rows={rows} segments={segments} start={str(rows.find((r) => str(r.values[c.k]) !== "")?.values[c.k])} onApply={apply} />}</th>)}
          <th className="align-top whitespace-nowrap">Card price (CPI)</th>{editable && <th />}
        </tr></thead><tbody>{rows.map((r) => { const p = prices.q[r.country]; const size = specNumber(r.values.sampleSize); const pass = isPassed(r.values.feasibility); const can = specNumber(r.values.feasibility); const most = can ?? p?.feasibility?.[1]; return (
          <tr key={r.country} className={cx(r.locked && "bg-(--surface-2)")}>
            <td className="sticky start-0 z-10 whitespace-nowrap bg-(--surface-solid) font-semibold">{countryByCode(r.country)?.name ?? r.country}</td>
            {shown.map((c) => c === FEASIBILITY ? <td key={c.k}><Cell c={FEASIBILITY} label={`${countryByCode(r.country)?.name ?? r.country} Feasibility`} value={str(r.values.feasibility)} disabled={!editable || r.locked} segments={segments} onChange={(v) => setCell(r.country, FEASIBILITY, v)} />{!pass && (p?.feasibility || can !== null) && <div className="mt-1 whitespace-nowrap text-xs">{p?.feasibility && <span className="muted"><span>Card:</span> {p.feasibility[0] === p.feasibility[1] ? `up to ${n(p.feasibility[1])}` : `${n(p.feasibility[0])} to ${n(p.feasibility[1])}`}</span>}{size !== null && most !== undefined && size > most && r.values.feasibility !== BEST_EFFORTS && <span className="block font-semibold text-(--bad)">Sample is higher</span>}</div>}</td> : <td key={c.k}><Cell c={c} label={`${countryByCode(r.country)?.name ?? r.country} ${c.label}`} value={str(r.values[c.k])} disabled={!editable || r.locked} segments={segments} onChange={(v) => setCell(r.country, c, v)} /></td>)}
            <td className="whitespace-nowrap">{pass ? <Badge tone="neutral">Not quoted</Badge> : p?.rate ? <span title={`${p.rate.source}: ${p.rate.explanation}`}><b className="tabular-nums">{fmtMoney(p.rate.rate, p.rate.currency)}</b>{p.rate.estimated && <Badge tone="warn" className="ms-1.5">Estimated</Badge>}</span> : p?.problem ? <span className="text-xs muted">{PROBLEM[p.problem] ?? (p.problem.startsWith("no_exchange_rate") ? `No exchange rate for ${p.problem.split(":")[1]}` : p.problem)}</span> : <span className="text-xs muted">{r.values.segment ? "" : "Choose a segment"}</span>}</td>
            {editable && <td className="whitespace-nowrap"><button type="button" aria-label={r.locked ? "Unlock" : "Lock"} title={r.locked ? "Unlock" : "Lock this country so bulk changes skip it"} className="rounded p-1 hover:bg-(--surface-2)" onClick={() => setRows(rows.map((x) => (x.country === r.country ? { ...x, locked: !x.locked } : x)))}>{r.locked ? <Lock className="size-4 text-(--accent)" /> : <Unlock className="size-4 muted" />}</button><button type="button" aria-label="Remove" disabled={r.locked} className="rounded p-1 muted hover:text-(--bad) disabled:opacity-40" onClick={() => step(rows.filter((x) => x.country !== r.country))}><Trash2 className="size-4" /></button></td>}
          </tr>); })}</tbody></table></div>
      )}
      {rows.length > 0 && <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm"><span><b>{rows.length}</b> <span className="muted">countries</span>{passed > 0 && <span className="ms-3"><b>{passed}</b> <span className="muted">not quoted</span></span>}</span><span><span className="muted">Total sample</span> <b className="tabular-nums">{n(all)}</b></span>{prices.total > 0 && <span><span className="muted">Total at card prices</span> <b className="text-base tabular-nums">{fmtMoney(prices.total, currency)}</b></span>}{!segments.length && seg && <span className="text-xs muted">Segments appear here when a segment-wise rate card is approved.</span>}</div>}
    </div>
  );
}
