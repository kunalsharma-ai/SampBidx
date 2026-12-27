"use client";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { AlertTriangle, ChevronDown, Plus, Trash2 } from "lucide-react";
import { countryByCode, formatLineLabel, formatOf, formatQuantity, isPassed, specParts } from "@sampbidx/core";
import { Badge, Button, Input, Select, errorText, useToast } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { post, put } from "@/lib/api";
import { cx, fmtMoney } from "@/lib/format";
import type { Bid, ChargeDefaults, Country, Line, PricingInput, Result } from "../Bids";
import { useMaster } from "../MasterPick";
import { One } from "../ops/bits";
import { RateSuggestModal } from "../RateCards";
import { Restored, useKept } from "./Drafts";
import { FeasibilityBadge, QuoteTotals } from "./totals";
import type { Bar } from "./Steps";

/** Lines for the countries of the bid. A line starts with a price to fill in, or with its cost when one is known already. */
function emptyInput(bid: Bid): PricingInput {
  const parts = bid.countries.flatMap((c) => specParts(c.country, c.values, bid.category));
  const start = (cost: unknown) => (cost !== undefined ? { unitCost: String(cost), method: "markup", value: "40" } : { unitCost: null, method: "manual", value: "0" });
  return { lines: parts.length ? parts.map((p) => { const x = formatOf(p.values, p.part); const name = countryByCode(p.country)?.name ?? p.country; return { id: `l-${p.key}`, label: x.card && !p.values.groupName ? `${name} completes` : formatLineLabel(name, p.values, p.part), component: p.part === "qualitative" ? "qualitative" : "quantitative", country: p.country, ...(p.group ? { group: p.group } : {}), quantity: String(formatQuantity(p.values, p.part) ?? 0), ...start(p.values.cpi) }; }) : [{ id: "l-1", label: "Completes", component: "quantitative", quantity: "0", ...start(undefined) }], discounts: [], charges: [], taxes: [], minimumCharge: null };
}
const digits = (v: string) => v.replace(/[^\d.]/g, "");
/** A field that was emptied counts as nothing, instead of stopping the calculation. */
const zero = (v: string) => (v.trim() === "" ? "0" : v);
const METHODS = [["markup", "% on the cost"], ["margin", "% of the price"], ["fixed_profit", "Amount per unit"], ["manual", "Price set by hand"]] as const;
const START: Record<string, string> = { markup: "40", margin: "30", fixed_profit: "0" };

/**
 * What the client pays. The simple view asks for a quantity and a price; people who may see costs can switch to a view in which
 * the price is worked out from cost and profit. Everything else (discount, fees, tax, advance) is optional and folded away.
 */
export function PricingPanel({ bid, editable, onSaved, bar }: { bid: Bid; editable: boolean; onSaved: () => void; bar?: Bar }) {
  const { data: me } = useMe(); const costed = !!bid.pricingInput?.costing; const seeCosts = canUse(me, "view_costs"); const toast = useToast(); const master = useMaster();
  const kept = useKept<PricingInput>(`${me?.id}:${bid.id}:pricing`, JSON.stringify([bid.pricingInput, bid.countries.map((c) => [c.country, c.values])]));
  const first = (): PricingInput => {
    const blank = emptyInput(bid); if (!bid.pricingInput) return blank;
    // Until pricing is saved, countries without a card price get an empty line, so that none is forgotten.
    const open = ["draft", "under_analysis", "procurement_pending"].includes(bid.status);
    return open ? { ...bid.pricingInput, lines: [...bid.pricingInput.lines, ...blank.lines.filter((l) => l.country && !bid.pricingInput!.lines.some((x) => x.country === l.country && (x.group ?? "") === (l.group ?? "")))] } : bid.pricingInput;
  };
  const [input, fill] = useState<PricingInput>(() => (editable && kept.start) || first());
  const [dirty, setDirty] = useState(editable && kept.restored);
  const setInput = (v: PricingInput) => { fill(v); setDirty(true); kept.keep(v); };
  const [preview, setPreview] = useState<Result | null>(bid.pricingResult); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false); const [suggest, setSuggest] = useState(false);
  const [byCost, setByCost] = useState(() => !costed && input.lines.some((l) => l.method !== "manual" || Number(l.unitCost) > 0)); const costs = seeCosts && byCost;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const body = useMemo(() => ({
    ...input, minimumCharge: input.minimumCharge || null,
    lines: input.lines.map((l) => ({ ...l, quantity: zero(l.quantity), value: zero(l.value), ...(l.ownPrice === undefined ? {} : { ownPrice: zero(l.ownPrice) }), unitCost: !seeCosts ? undefined : l.unitCost === "" ? null : l.unitCost })),
    discounts: input.discounts.map((d) => ({ ...d, value: zero(d.value) })), charges: input.charges.map((c) => ({ ...c, amount: zero(c.amount) })), taxes: input.taxes.map((t) => ({ ...t, rate: zero(t.rate) })),
  }), [input, seeCosts]);
  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => { try { setPreview(await post<Result>(`/bids/${bid.id}/pricing/preview`, body)); setErr(null); } catch (e) { setErr(errorText(e)); } }, 350);
    return () => { if (timer.current) clearTimeout(timer.current); };
  }, [body, bid.id]);
  const setLine = (i: number, patch: Partial<Line>) => setInput({ ...input, lines: input.lines.map((l, j) => (j === i ? { ...l, ...patch, ...("unitCost" in patch ? { costFromCard: false } : l.fromCard && "value" in patch && (patch.method ?? l.method) === "manual" ? { ownPrice: patch.value, estimated: false } : { fromCard: false, ownPrice: undefined }) } : l)) });
  const setCost = (i: number, unitCost: string) => { const l = input.lines[i]; setLine(i, { unitCost, ...(l.method === "manual" && !Number(l.value) && Number(unitCost) > 0 ? { method: "markup", value: START.markup } : {}) }); };
  const setMethod = (i: number, method: string) => { const l = input.lines[i]; setLine(i, { method, value: method === "manual" ? String(Number(unit(l)) || 0) : START[method] }); };
  const products = (master.list("products")?.items ?? []).filter((x) => x.active);
  const addLine = (label: string, price?: string) => setInput({ ...input, lines: [...input.lines, { id: `l-${Date.now()}`, label, component: "other", quantity: "1", unitCost: null, method: "manual", value: price || "0" }] });
  const { data: rules } = useApi<ChargeDefaults>(`/bids/${bid.id}/charge-defaults`);
  // Pricing that nobody has saved yet starts with the tax, fees and advance payment of the bidding rules.
  const [fresh, setFresh] = useState(!bid.pricingInput && !kept.start);
  if (fresh && rules) { setFresh(false); fill((x) => ({ ...x, taxes: x.taxes.length ? x.taxes : rules.taxes, charges: x.charges.length || !rules.setupFee ? x.charges : [rules.setupFee], minimumCharge: x.minimumCharge || (rules.pmf?.amount ?? null), minimumPer: x.minimumCharge ? x.minimumPer : rules.pmf?.per, advance: x.advance ?? rules.advance })); }
  const cur = bid.currency; const result = (l: Line) => preview?.lines?.find((x) => x.id === l.id); const unit = (l: Line) => result(l)?.unitPrice ?? "";
  // A price set by hand is shown as it was typed, a calculated one as the result. Nothing yet stays empty, so that the field asks for it.
  const price = (l: Line) => (l.fromCosting ? String(Number(unit(l) || l.value)) : l.method === "manual" ? (l.value === "0" ? "" : l.value) : Number(unit(l)) ? String(Number(Number(unit(l)).toFixed(2))) : "");
  const save = async () => { setBusy(true); let ok = false; try { await put(`/bids/${bid.id}/pricing`, body); kept.keep(null); setDirty(false); ok = true; if (!bar) toast({ tone: "ok", text: "Pricing saved" }); onSaved(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } setBusy(false); return ok; };
  const discard = () => { fill(first()); setFresh(!bid.pricingInput); setDirty(false); kept.keep(null); };
  const missing = preview?.warnings?.filter((w) => w.code === "MISSING_COST").length ?? 0; const warnings = preview?.warnings?.filter((w) => w.code !== "MISSING_COST") ?? [];
  const cell = "inp px-2.5! py-1.5! text-sm! tabular-nums";
  return (<>
    <Restored show={editable && kept.restored} onDiscard={discard} />
    {/* The cost view has two more columns, so the total moves below the table until the screen is wide enough. */}
    <div className={cx("grid grid-cols-[minmax(0,1fr)] gap-5", costs ? "2xl:grid-cols-[minmax(0,1fr)_340px]" : "xl:grid-cols-[minmax(0,1fr)_340px]")}>
      <div className="space-y-5">
        <section className="card overflow-hidden">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-3 border-b px-5 py-4">
            <div className="min-w-0 flex-1 basis-60"><h3 className="font-bold">What the client pays</h3><p className="text-xs muted">{costed ? "These prices come from the costing above. Add other items here if the client pays for more." : costs ? "Enter your cost and the profit. The price is worked out from them." : "Enter the price of each item. The totals are worked out for you."}</p></div>
            {seeCosts && !costed && <div role="radiogroup" aria-label="How to price" className="flex rounded-full border bg-(--surface-2) p-0.5 text-xs font-semibold">{([[false, "Enter prices"], [true, "Work out from cost"]] as const).map(([v, l]) => <button key={l} type="button" role="radio" aria-checked={byCost === v} className={cx("rounded-full px-3 py-1.5", byCost === v ? "bg-(--surface-solid) shadow-sm" : "muted")} onClick={() => setByCost(v)}>{l}</button>)}</div>}
          </div>
          {suggest && <RateSuggestModal bidId={bid.id} onClose={() => setSuggest(false)} onApply={(rows) => { setInput({ ...input, lines: input.lines.map((l) => { const r = rows.find((x) => x.country === l.country && (x.group ?? "") === (l.group ?? "")); if (!r) return l; return { ...l, ...(r.cost && seeCosts ? { unitCost: r.cost } : {}), ...(r.selling ? { method: "manual", value: r.selling, fromCard: true, ownPrice: undefined } : {}) }; }) }); setSuggest(false); toast({ tone: "info", text: "Rates filled in. Review and save pricing." }); }} />}
          <div className="overflow-x-auto"><table className="tbl text-sm">
            <thead><tr><th>Item</th><th>Quantity</th>{costs && <><th>Your cost per unit</th><th>Profit</th></>}<th>Price per unit</th><th className="text-end!">Total</th>{editable && <th><span className="sr-only">Remove</span></th>}</tr></thead>
            <tbody>{input.lines.map((l, i) => { const r = result(l); const hand = l.method === "manual"; const fix = !editable || !!l.fromCosting; return (
              <tr key={l.id ?? i}>
                <td className="w-full"><textarea aria-label="Item" rows={Math.min(4, Math.max(1, Math.ceil(l.label.length / (costs ? 20 : 34))))} disabled={!editable} className={cx("inp resize-none px-2.5! py-1.5! text-sm! leading-snug", costs ? "min-w-44" : "min-w-52")} value={l.label} onChange={(e) => setLine(i, { label: e.target.value.replace(/\n/g, " ") })} />
                  {(l.fromCard || l.fromCosting || r?.feasibility) && <div className="mt-1 flex flex-wrap gap-1.5" title={l.fromCosting ? undefined : l.rateSource}>{l.fromCosting && <Badge tone="info">From the costing</Badge>}{l.fromCard && <Badge tone={l.ownPrice || l.estimated ? "warn" : "ok"}>{l.ownPrice ? "Own price" : l.estimated ? "Rate card, estimated" : "Rate card"}</Badge>}<FeasibilityBadge value={r?.feasibility} /></div>}</td>
                <td><input aria-label="Quantity" disabled={fix} className={cx(cell, "w-22!")} inputMode="decimal" value={l.quantity} onChange={(e) => setLine(i, { quantity: digits(e.target.value) })} /></td>
                {costs && <><td><input aria-label="Your cost per unit" disabled={fix} className={cx(cell, "w-26!")} inputMode="decimal" placeholder="0.00" value={l.unitCost ?? ""} onChange={(e) => setCost(i, digits(e.target.value))} /></td>
                  <td><div className="flex gap-1.5">{!hand && <input aria-label="Profit" disabled={fix} className={cx(cell, "w-18!")} inputMode="decimal" value={l.value} onChange={(e) => setLine(i, { value: digits(e.target.value) })} />}<Select aria-label="How the profit is added" disabled={fix} className="w-40! py-1.5! text-sm!" value={l.method} onChange={(e) => setMethod(i, e.target.value)}>{METHODS.map(([k, t]) => <option key={k} value={k}>{t}</option>)}</Select></div></td></>}
                <td><input aria-label="Price per unit" title={hand ? undefined : "Worked out from cost and profit. Type a price to set it by hand."} disabled={fix} className={cx(cell, "w-28!", !hand && "bg-(--surface-2)!")} inputMode="decimal" placeholder="0.00" value={price(l)} onChange={(e) => setLine(i, { method: "manual", value: digits(e.target.value) })} /></td>
                <td className="whitespace-nowrap text-end! font-semibold tabular-nums">{r ? fmtMoney(r.lineTotal, cur) : "—"}</td>
                {editable && <td>{input.lines.length > 1 && !l.fromCosting && <button type="button" aria-label="Remove line" title="Remove line" className="muted hover:text-(--bad)" onClick={() => setInput({ ...input, lines: input.lines.filter((_, j) => j !== i) })}><Trash2 className="size-4" /></button>}</td>}
              </tr>); })}</tbody></table></div>
          {editable && <div className="flex flex-wrap items-center gap-2 border-t px-5 py-3"><Button size="sm" variant="soft" icon={<Plus className="size-3.5" />} onClick={() => addLine("New line")}>Add line</Button><One small className="w-56" label="Add a product or service" placeholder="Add a product or service" options={products.map((x) => ({ value: x.id, label: x.value, hint: x.data.price && (x.data.currency ?? cur) === cur ? fmtMoney(x.data.price, cur) : undefined }))} value="" onChange={(v) => { const x = products.find((y) => y.id === v); if (x) addLine(x.value, (x.data.currency ?? cur) === cur ? x.data.price : undefined); }} onAdd={async (t) => { const v = await master.add("products", t); if (v) addLine(v); return null; }} />{canUse(me, "rate_cards") && !costed && <Button size="sm" variant="ghost" className="ms-auto" onClick={() => setSuggest(true)}>Fill from rate cards</Button>}</div>}
        </section>
        <Extras input={input} setInput={setInput} editable={editable} currency={cur} countries={bid.countries} rules={rules} />
      </div>
      <aside className="card top-24 h-fit xl:sticky space-y-3 p-5">
        <h3 className="font-bold">Total for the client</h3>
        {err && <p role="alert" className="rounded-lg bg-[color-mix(in_oklab,var(--bad)_10%,transparent)] p-2 text-xs text-(--bad)">{err}</p>}
        {preview && !preview.hidden && <>
          <QuoteTotals q={{ ...preview, currency: cur }} />
          {preview.internal?.grossMarginPercent && <div className="grid grid-cols-2 gap-2 text-xs"><div className="rounded-lg bg-(--surface-2) p-2"><div className="muted">Cost</div><b>{fmtMoney(preview.internal.totalCost, cur)}</b></div><div className="rounded-lg bg-(--surface-2) p-2"><div className="muted">Margin</div><b>{Number(preview.internal.grossMarginPercent).toFixed(1)}%</b></div></div>}
          {warnings.map((w, i) => <div key={i} className={cx("flex items-start gap-2 rounded-lg px-2.5 py-2 text-xs", w.requiresApproval ? "bg-[color-mix(in_oklab,var(--bad)_10%,transparent)]" : "bg-(--surface-2)")}><AlertTriangle className={cx("mt-0.5 size-3.5 shrink-0", w.requiresApproval ? "text-(--bad)" : "text-(--warn)")} />{w.message}</div>)}
          {costs && missing > 0 && <p className="text-xs muted"><span>Items without a cost:</span> {missing}. <span>The margin is shown once every item has one.</span></p>}
        </>}
        {!seeCosts && <p className="text-xs muted">Purchase costs are hidden for you. Any costs already entered are kept when you save.</p>}
        {editable && !bar && <><Button className="w-full" loading={busy} onClick={save}>Save pricing</Button>{dirty && <p className="text-center text-xs text-(--warn)">Not saved yet</p>}</>}
      </aside>
    </div>
    {bar?.({ dirty, busy, save, problem: err ?? (preview && Number(preview.grandTotal) > 0 ? null : "Enter a price to go on") })}</>
  );
}

/** One optional part of the price: its name and what is set, and the fields when it is opened. */
function Extra({ title, value, alert, children }: { title: string; value: ReactNode; alert?: boolean; children: ReactNode }) {
  return (
    <details className="group">
      <summary className="flex cursor-pointer select-none list-none items-center gap-3 px-5 py-3.5 text-sm hover:bg-(--surface-2) [&::-webkit-details-marker]:hidden"><span className="font-semibold">{title}</span><span className={cx("min-w-0 flex-1 truncate text-end", !value && "muted")}>{value || "None"}</span>{alert && <Badge tone="warn">Check</Badge>}<ChevronDown className="size-4 shrink-0 muted transition-transform group-open:rotate-180" /></summary>
      <div className="space-y-2.5 px-5 pb-5 pt-1">{children}</div>
    </details>
  );
}
/** Discount, minimum fee, other charges, tax and advance payment of one bid. */
function Extras({ input, setInput, editable, currency: cur, countries, rules }: { input: PricingInput; setInput: (v: PricingInput) => void; editable: boolean; currency: string; countries: Country[]; rules?: ChargeDefaults }) {
  const { data: me } = useMe(); const [own, setOwn] = useState(Object.keys(input.countryMinimums ?? {}).length > 0);
  const row = "flex flex-wrap items-center gap-2"; const small = "py-1.5! text-sm!"; const change = <T,>(list: T[], i: number, p: Partial<T>) => list.map((x, j) => (j === i ? { ...x, ...p } : x));
  const bin = (label: string, onClick: () => void) => editable && <button type="button" aria-label={label} title={label} className="muted hover:text-(--bad)" onClick={onClick}><Trash2 className="size-4" /></button>;
  const add = (label: string, onClick: () => void) => editable && <Button size="sm" variant="soft" icon={<Plus className="size-3.5" />} onClick={onClick}>{label}</Button>;
  const per = input.minimumPer ?? "project"; const quoted = countries.filter((c) => !isPassed(c.values.feasibility)); const hasSetup = input.charges.some((c) => c.label === "Project setup fee");
  const sameTax = !!rules && JSON.stringify(rules.taxes.map((t) => [t.label, Number(t.rate)])) === JSON.stringify(input.taxes.map((t) => [t.label, Number(t.rate)]));
  const min = Number(input.minimumCharge) > 0; const mins = Object.keys(input.countryMinimums ?? {}).length > 0; const adv = Number(input.advance?.value) > 0;
  return (
    <section className="card overflow-hidden">
      <div className="border-b px-5 py-4"><h3 className="font-bold">Discount, fees and tax</h3><p className="text-xs muted">All optional. Open a line to change it.</p></div>
      <div className="divide-y">
        <Extra title="Discount" value={input.discounts.length > 0 && <span className="tabular-nums" data-no-translate>{input.discounts.map((d) => (d.type === "percent" ? `${d.value || 0}%` : fmtMoney(d.value || 0, cur))).join(" + ")}</span>}>
          {input.discounts.map((d, i) => <div key={i} className={row}><Input aria-label="Discount label" className={cx(small, "min-w-36 flex-1")} value={d.label} disabled={!editable} onChange={(e) => setInput({ ...input, discounts: change(input.discounts, i, { label: e.target.value }) })} /><Input aria-label="Discount value" inputMode="decimal" className={cx(small, "w-24!")} value={d.value} disabled={!editable} onChange={(e) => setInput({ ...input, discounts: change(input.discounts, i, { value: digits(e.target.value) }) })} /><Select aria-label="Discount type" className={cx(small, "w-24!")} value={d.type} disabled={!editable} onChange={(e) => setInput({ ...input, discounts: change(input.discounts, i, { type: e.target.value }) })}><option value="percent">%</option><option value="fixed">{cur}</option></Select>{bin("Remove discount", () => setInput({ ...input, discounts: input.discounts.filter((_, j) => j !== i) }))}</div>)}
          {add("Add a discount", () => setInput({ ...input, discounts: [...input.discounts, { label: "Volume discount", type: "percent", value: "5" }] }))}
        </Extra>
        <Extra title="Setup fee and other charges" value={input.charges.length > 0 && <span className="tabular-nums" data-no-translate>{fmtMoney(input.charges.reduce((a, c) => a + (Number(c.amount) || 0), 0), cur)}</span>}>
          {input.charges.map((c, i) => <div key={i} className={row}><Input aria-label="Charge label" className={cx(small, "min-w-36 flex-1")} value={c.label} disabled={!editable} onChange={(e) => setInput({ ...input, charges: change(input.charges, i, { label: e.target.value }) })} /><Input aria-label="Charge amount" inputMode="decimal" className={cx(small, "w-28!")} value={c.amount} disabled={!editable} onChange={(e) => setInput({ ...input, charges: change(input.charges, i, { amount: digits(e.target.value) }) })} /><span className="text-xs muted">{cur}</span><label className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={c.taxable !== false} disabled={!editable} onChange={(e) => setInput({ ...input, charges: change(input.charges, i, { taxable: e.target.checked }) })} />Taxed</label>{bin("Remove charge", () => setInput({ ...input, charges: input.charges.filter((_, j) => j !== i) }))}</div>)}
          <div className={row}>{!hasSetup && add("Project setup fee", () => setInput({ ...input, charges: [...input.charges, rules?.setupFee ?? { label: "Project setup fee", amount: "0", taxable: true }] }))}{add("Other charge", () => setInput({ ...input, charges: [...input.charges, { label: "Extra charge", amount: "0", taxable: true }] }))}</div>
        </Extra>
        <Extra title="Project minimum fee (PMF)" value={(min || mins) && <><span className="tabular-nums" data-no-translate>{min ? fmtMoney(input.minimumCharge!, cur) : ""}</span> <span className="muted">{per === "project" ? "Full project" : "Per country"}</span></>}>
          <div className={row}><Input aria-label="Project minimum fee" placeholder="No minimum" inputMode="decimal" className={cx(small, "w-36!")} value={input.minimumCharge ?? ""} disabled={!editable} onChange={(e) => setInput({ ...input, minimumCharge: digits(e.target.value) })} /><span className="text-xs muted">{cur}</span>
            <Select aria-label="Apply the minimum fee to" className={cx(small, "w-40!")} value={per} disabled={!editable} onChange={(e) => { const v = e.target.value as "project" | "country"; setInput({ ...input, minimumPer: v, ...(v === "project" ? { countryMinimums: {} } : {}) }); if (v === "project") setOwn(false); }}><option value="project">Full project</option><option value="country">Per country</option></Select></div>
          <p className="text-xs muted">{per === "project" ? "If the price after discounts is lower, the whole project is raised to this fee." : "Each quoted country whose price after discounts is lower is raised to this fee."}</p>
          {per === "country" && !own && editable && quoted.length > 0 && <button type="button" className="text-xs font-semibold text-(--accent)" onClick={() => setOwn(true)}>Set a different fee for some countries</button>}
          {per === "country" && own && <div className="scroll-thin max-h-56 max-w-sm space-y-1.5 overflow-y-auto">{quoted.map((c) => { const name = countryByCode(c.country)?.name ?? c.country; return <div key={c.country} className="flex items-center gap-2 text-sm"><span className="min-w-0 flex-1 truncate">{name}</span><Input aria-label={`Minimum fee for ${name}`} inputMode="decimal" className={cx(small, "w-28!")} placeholder={input.minimumCharge || "—"} value={input.countryMinimums?.[c.country] ?? ""} disabled={!editable} onChange={(e) => { const { [c.country]: _old, ...rest } = input.countryMinimums ?? {}; const v = digits(e.target.value); setInput({ ...input, countryMinimums: v ? { ...rest, [c.country]: v } : rest }); }} /></div>; })}</div>}
        </Extra>
        <Extra title="Tax" alert={!!rules?.taxes.length && !sameTax && editable} value={input.taxes.length > 0 && <span data-no-translate>{input.taxes.map((t) => `${t.label} ${t.rate || 0}%`).join(" + ")}</span>}>
          {input.taxes.map((t, i) => <div key={i} className={row}><Input aria-label="Tax label" className={cx(small, "min-w-36 flex-1")} value={t.label} disabled={!editable} onChange={(e) => setInput({ ...input, taxes: change(input.taxes, i, { label: e.target.value }) })} /><Input aria-label="Tax rate" inputMode="decimal" className={cx(small, "w-24!")} value={t.rate} disabled={!editable} onChange={(e) => setInput({ ...input, taxes: change(input.taxes, i, { rate: digits(e.target.value) }) })} /><span className="text-xs muted">%</span>{bin("Remove tax", () => setInput({ ...input, taxes: input.taxes.filter((_, j) => j !== i) }))}</div>)}
          {add("Add tax", () => setInput({ ...input, taxes: [...input.taxes, { label: "Tax", rate: "0" }] }))}
          {rules && editable && (rules.taxes.length && !sameTax
            ? <div className="flex flex-wrap items-center gap-2 rounded-lg bg-(--surface-2) p-2.5 text-xs"><span><span>Tax in the client’s country</span> <b>{rules.countryName}</b>: <b data-no-translate>{rules.taxes.map((t) => `${t.label} ${t.rate}%`).join(" + ")}</b></span><button type="button" className="font-semibold text-(--accent)" onClick={() => setInput({ ...input, taxes: rules.taxes })}>Use this tax</button></div>
            : !rules.taxes.length && <p className="text-xs muted">{rules.country ? <><span>No tax rate is saved for</span> <b>{rules.countryName}</b>. {me?.level === "super" && <Link href="/app/settings/bidding" className="font-semibold text-(--accent)">Add it in Bidding rules</Link>}</> : <span>The client has no country yet, so tax cannot be filled in by itself.</span>}</p>)}
        </Extra>
        <Extra title="Advance payment" alert={!!rules?.missingRates.length} value={adv && <span className="tabular-nums" data-no-translate>{input.advance!.type === "percent" ? `${input.advance!.value}%` : fmtMoney(input.advance!.value, cur)}</span>}>
          <div className={row}><Input aria-label="Advance payment" placeholder="No advance" inputMode="decimal" className={cx(small, "w-36!")} value={input.advance?.value ?? ""} disabled={!editable} onChange={(e) => { const v = digits(e.target.value); setInput({ ...input, advance: v ? { type: input.advance?.type ?? "percent", value: v } : null }); }} />
            <Select aria-label="Advance payment type" className={cx(small, "w-48!")} value={input.advance?.type ?? "percent"} disabled={!editable || !input.advance} onChange={(e) => setInput({ ...input, advance: { value: input.advance?.value ?? "0", type: e.target.value } })}><option value="percent">% of the grand total</option><option value="fixed">{cur}</option></Select></div>
          <p className="text-xs muted">Paid before the work starts. The balance is shown to the client too.</p>
          {!!rules?.missingRates.length && <p className="text-xs text-(--warn)"><span>Fees from the bidding rules were left out, because an exchange rate is missing for</span> {rules.missingRates.join(", ")}.</p>}
        </Extra>
      </div>
    </section>
  );
}
