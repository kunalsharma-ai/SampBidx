"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { CircleAlert, Copy, Globe2, Plus, ReceiptText, Trash2, X } from "lucide-react";
import { countriesOfGroup, countryByCode, priceKey, RESEARCH, withGroupRows, type BidScope, type CatalogueEntry } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input } from "@/components/ui";
import { CountryFlag } from "@/components/ui/CountryFlag";
import { fmtMoney } from "@/lib/format";
import { COUNTRY_OPTIONS, One, Picker } from "../ops/bits";
import { MasterOne } from "../MasterPick";
import { problemText, totalAt, type OwnPrices, type Spec, type useCardPrices } from "../bids/SpecTable";
import { addLine, linesIn, lineUnit, wantedLines, withCountries } from "./lines";
import { EntryIcon } from "./look";

const digits = (v: string) => v.replace(/[^\d.]/g, "");
/**
 * What is delivered where: for every service its unit, the quantity in each country and the price. The price comes from the rate card that fits,
 * with the reason beside it, or is entered by hand. Without a card nothing is filled in.
 */
export function ServiceLines({ rows, setRows, scope, entries, editable, currency, prices, own = {}, setOwn }: { rows: Spec[]; setRows: (r: Spec[]) => void; scope: Pick<BidScope, "products" | "services">; entries: CatalogueEntry[]; editable: boolean; currency: string; prices: ReturnType<typeof useCardPrices>; own?: OwnPrices; setOwn?: (v: OwnPrices) => void }) {
  const lines = linesIn(rows); const [more, setMore] = useState(""); const offer = wantedLines(scope, entries);
  const patch = (id: string, country: string | null, v: Record<string, unknown>) => setRows(withGroupRows(rows, id, countriesOfGroup(rows, id).map((r) => (country && r.country !== country ? r : { ...r, values: { ...r.values, ...v } }))));
  const forget = (id: string, codes: string[]) => { if (setOwn && codes.some((c) => own[priceKey(c, id)])) setOwn({ ...own, ...Object.fromEntries(codes.map((c) => [priceKey(c, id), null])) }); };
  const drop = (id: string, country?: string) => { const mine = countriesOfGroup(rows, id); forget(id, country ? [country] : mine.map((r) => r.country)); setRows(withGroupRows(rows, id, country ? mine.filter((r) => r.country !== country) : [])); };
  return (
    <div className="cat space-y-4">
      {editable && <Field required label="Countries" hint="Where the client needs the work. Every service starts in each of them; take it out where it is not needed."><Picker multiple label="Countries" options={COUNTRY_OPTIONS} value={rows.map((r) => r.country)} onChange={(codes) => setRows(withCountries(rows, codes, scope, entries))} /></Field>}
      {!rows.length ? <Empty icon={<Globe2 className="size-7" />} title="Choose at least one country" text="Then enter the quantity for each service. Prices from your rate cards appear by themselves." />
        : <AnimatePresence initial={false}>{lines.map((l) => {
          const mine = countriesOfGroup(rows, l.id); const unit = lineUnit(l); const e = entries.find((x) => x.key === (l.prd || l.svc)) ?? entries.find((x) => x.key === l.svc); const look = e?.data.icon ? e : entries.find((x) => x.kind === "INDUSTRY" && e?.industryKeys.includes(x.key)); const sum = totalAt(mine.map((r) => ({ ...r, values: r.values })), prices.q, own, l.id, "other"); const subs = (mine[0]?.values.subs as string[] | undefined) ?? [];
          return (
            <motion.section key={l.id || "first"} layout="position" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, scale: 0.98 }} aria-label={l.name} className="cat-panel overflow-hidden">
              <div className="flex flex-wrap items-center gap-3 border-b bg-(--surface-2) p-4">{look && <EntryIcon e={look} size={38} />}<div className="min-w-0 flex-1 basis-48"><h3 className="break-words font-bold leading-snug">{l.name}</h3>{subs.length > 0 && <p className="text-xs muted">{subs.join(", ")}</p>}</div>
                <div className="flex w-full items-center gap-2 max-sm:flex-wrap sm:w-auto"><span className="shrink-0 text-xs font-semibold muted max-sm:basis-full">Charged per</span><div className="min-w-0 flex-1 sm:w-40">{editable ? <MasterOne list="units" label="Unit" clearable={false} value={l.unit} onChange={(v) => { if (!v) return; forget(l.id, mine.map((r) => r.country)); patch(l.id, null, { unit: v }); }} /> : <b className="text-sm">{l.unit}</b>}</div>
                  {editable && <><button type="button" className="rounded-lg p-2 hover:bg-(--surface)" aria-label={`Add ${l.name} again with another unit`} title="Add again with another unit" onClick={() => setRows(addLine(rows, l, scope))}><Copy className="size-4" /></button><button type="button" className="rounded-lg p-2 text-(--bad) hover:bg-(--surface)" aria-label={`Remove ${l.name}`} title="Remove" onClick={() => drop(l.id)}><Trash2 className="size-4" /></button></>}</div></div>
              <ul className="divide-y">{mine.map((r) => {
                const key = priceKey(r.country, l.id); const q = prices.q[key]; const typed = own[key]; const price = typed || q?.rate?.rate || ""; const name = countryByCode(r.country)?.name ?? r.country; const n = Number(r.values.sampleSize) || 0;
                return (
                  <li key={r.country} className="grid grid-cols-2 items-start gap-3 p-4 md:grid-cols-[minmax(8rem,1.1fr)_7.5rem_9.5rem_minmax(7rem,.8fr)_minmax(0,1.8fr)_2rem]">
                    <div className="col-span-2 flex items-center justify-between gap-2 font-semibold md:col-span-1 md:pt-7"><span className="flex min-w-0 items-center gap-2"><CountryFlag code={r.country} /><span className="min-w-0 break-words">{name}</span></span>{editable && mine.length > 1 && <button type="button" className="rounded-md p-1 muted hover:bg-(--surface-2) md:hidden" aria-label={`Remove ${name} from ${l.name}`} onClick={() => drop(l.id, r.country)}><X className="size-4" /></button>}</div>
                    <Field label="Quantity" icon={null}><Input inputMode="decimal" className="tabular-nums" disabled={!editable || r.locked} aria-label={`Quantity (${unit[1]}), ${l.name}, ${name}`} value={String(r.values.sampleSize ?? "")} onChange={(x) => { const t = digits(x.target.value); patch(l.id, r.country, { sampleSize: t === "" || t.endsWith(".") ? t : Number(t) }); }} /></Field>
                    {setOwn ? <Field label="Price" icon={null} info={<span className="text-xs font-normal muted" data-no-translate>{currency}</span>}><Input inputMode="decimal" className="tabular-nums" disabled={!editable || r.locked} aria-label={`Price, ${l.name}, ${name}`} placeholder={q?.rate?.rate ? Number(q.rate.rate).toString() : "Enter a price"} value={typed ?? ""} onChange={(x) => setOwn({ ...own, [key]: digits(x.target.value) || null })} /></Field> : <span />}
                    {setOwn ? <div className="min-w-0 md:pt-7"><span className="block text-xs font-semibold muted md:sr-only">Subtotal</span><b className="tabular-nums">{price && n ? fmtMoney(Number(price) * n, currency) : "—"}</b></div> : <span />}
                    <div className="col-span-2 min-w-0 text-xs md:col-span-1 md:pt-6.5">{!setOwn ? null : typed ? <><Badge tone="info">Own price</Badge>{q?.rate && editable && <button type="button" className="ms-2 font-semibold text-(--accent)" onClick={() => setOwn({ ...own, [key]: null })}>Use the card price</button>}</> : q?.rate ? <span className="flex items-start gap-1.5"><ReceiptText aria-hidden className="mt-0.5 size-3.5 shrink-0 text-(--ok)" /><span className="min-w-0 break-words"><b data-no-translate>{q.rate.source}</b> <span className="muted">{q.rate.explanation}</span></span></span> : prices.busy && !q ? <span className="muted">Looking for a rate card…</span> : q?.problem && !["hidden"].includes(q.problem) ? <span className="flex items-start gap-1.5 text-(--warn)"><CircleAlert aria-hidden className="mt-0.5 size-3.5 shrink-0" /><span>{q.problem === "no_card" || q.problem === "no_rate" ? "No matching rate card. Enter a price, or ask a vendor after saving." : problemText(q.problem)}</span></span> : null}</div>
                    {editable && mine.length > 1 ? <button type="button" className="hidden rounded-md p-1 muted hover:bg-(--surface-2) md:mt-6.5 md:block" aria-label={`Remove ${name} from ${l.name}`} title="Remove" onClick={() => drop(l.id, r.country)}><X className="size-4" /></button> : <span className="hidden md:block" />}
                  </li>);
              })}</ul>
              {setOwn && sum > 0 && <div className="flex justify-end gap-2 border-t px-4 py-2.5 text-sm"><span className="muted">Total of this service</span><b className="tabular-nums">{fmtMoney(sum, currency)}</b></div>}
            </motion.section>);
        })}</AnimatePresence>}
      {editable && rows.length > 0 && offer.length > 0 && <div className="flex flex-wrap items-center gap-2"><div className="w-full sm:w-80"><One label="Add a service line" placeholder="Add another line for a service" options={offer.map((o) => ({ value: `${o.svc}|${o.prd}`, label: o.name }))} value={more} onChange={setMore} /></div><Button variant="soft" icon={<Plus className="size-4" />} disabled={!more} onClick={() => { const o = offer.find((x) => `${x.svc}|${x.prd}` === more); if (o) setRows(addLine(rows, o, scope)); setMore(""); }}>Add line</Button></div>}
    </div>);
}
export const isServiceBid = (b: { industryKey?: string | null; scope?: BidScope | null }) => !!b.scope && b.industryKey !== RESEARCH;
