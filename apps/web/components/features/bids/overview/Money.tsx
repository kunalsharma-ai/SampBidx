"use client";
import { ArrowDown, ArrowUp, CircleDollarSign, FileSignature, Fingerprint, Lock } from "lucide-react";
import { useState } from "react";
import { Badge, Button } from "@/components/ui";
import { Avatar } from "@/components/ui/Avatar";
import { cx, fmtDate, fmtMoney, fmtNumber } from "@/lib/format";
import { Card, cash, Fact, Facts, Long, Missing, TONE, when } from "./parts";
import type { Bid360, Dated, VersionRow } from "./types";

export function Commercial({ d, i, go }: { d: NonNullable<Bid360["commercial"]>; i: number; go: (tab: string) => void }) {
  const [all, setAll] = useState(false); const m = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? null : <span className="tabular-nums" data-no-translate>{fmtMoney(v, d.currency)}</span>);
  const way: [string, Dated | null, string][] = [["First quotation", d.first, "Not Available"], ["Revised quotation", d.revised, "No revision"], ["Final submitted", d.submitted, "Not submitted yet"], ["Client's counter-offer", d.counter, "None recorded"], ["Agreed price", d.agreed, "None recorded"]];
  return (
    <Card id="commercial" title="Quotation and commercials" icon={CircleDollarSign} color={TONE.commercial} i={i} actions={<Button size="sm" variant="ghost" onClick={() => go("pricing")}>Open pricing</Button>}>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3"><div className="min-w-0"><div className="text-xs muted">Total quotation amount</div><div className="b3-ink b3-wrap text-3xl font-extrabold leading-tight tabular-nums">{m(d.total) ?? <Missing text="Not priced yet" />}</div></div>
        {d.margin !== undefined && <div className="flex flex-wrap gap-2">{d.cost !== undefined && <Secret l="Estimated cost" v={m(d.cost)} />}<Secret l="Profit" v={m(d.profit)} /><Secret l="Margin" v={d.margin ? <span className="tabular-nums">{Number(d.margin).toFixed(1)}%</span> : null} /></div>}{d.margin === undefined && d.cost !== undefined && <Secret l="Estimated cost" v={m(d.cost)} />}</div>
      <ol className="b3-way">{way.map(([l, x, none]) => <li key={l} className="b3-box"><div className="text-xs muted">{l}</div><div className="b3-wrap mt-0.5 text-sm font-extrabold">{cash(x) ?? <Missing text={none} />}</div>{x?.at && <div className="text-[0.7rem] muted" data-no-translate>{fmtDate(x.at)}</div>}</li>)}</ol>
      <Facts>
        <Fact l="Currency">{d.currency}</Fact><Fact l="CPI or unit price">{d.unitPrice && (d.unitPrice.min === d.unitPrice.max ? m(d.unitPrice.min) : <span className="tabular-nums" data-no-translate>{fmtMoney(d.unitPrice.min, d.currency)} – {fmtMoney(d.unitPrice.max, d.currency)}</span>)}</Fact><Fact l="Units">{d.units !== null && <span className="tabular-nums">{fmtNumber(d.units)}</span>}</Fact>
        <Fact l="Initial estimate" none="Not entered">{cash(d.estimate)}</Fact><Fact l="Client's budget" none="Not entered">{cash(d.budget)}</Fact><Fact l="Subtotal">{m(d.subtotal)}</Fact>
        {Number(d.discount) > 0 && <Fact l="Discount">{m(d.discount)}</Fact>}{d.charges.map((c, n) => <Fact key={n} l={c.label}>{m(c.amount)}</Fact>)}
        <Fact l="Taxes" none="None">{Number(d.taxTotal) > 0 && m(d.taxTotal)}</Fact><Fact l="Advance payment" none="None">{d.advance && m(d.advance.amount)}</Fact><Fact l="Submitted" none="Not submitted yet">{when(d.submittedAt)}</Fact><Fact l="Valid until">{d.validUntil && <span data-no-translate>{fmtDate(d.validUntil)}</span>}</Fact>
        {d.awarded && <Fact l="Confirmed value">{cash(d.awarded)}</Fact>}
      </Facts>
      <Long l="Payment terms" text={d.paymentTerms} /><Long l="Commercial terms" text={d.conditions} />
      {d.lines.length > 0 && <div><Button size="sm" variant="soft" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Hide the price lines" : "Show the price lines"}</Button>{all && <div className="scroll-thin mt-3 overflow-x-auto rounded-xl border"><table className="tbl text-sm"><thead><tr><th>Item</th><th className="text-end!">Quantity</th><th className="text-end!">Unit price</th><th className="text-end!">Total</th></tr></thead><tbody>{d.lines.map((l, n) => <tr key={n} data-no-translate><td className="min-w-44">{l.label}</td><td className="text-end tabular-nums">{l.quantity}</td><td className="whitespace-nowrap text-end">{m(l.unitPrice)}</td><td className="whitespace-nowrap text-end font-semibold">{m(l.total)}</td></tr>)}</tbody></table>{d.moreLines > 0 && <p className="p-3 text-xs muted">{d.moreLines} <span>more lines are on the pricing page.</span></p>}</div>}</div>}
      <Versions rows={d.versions} />
    </Card>
  );
}
const Secret = ({ l, v }: { l: string; v: React.ReactNode }) => <div className="b3-box min-w-24"><div className="flex items-center gap-1 text-xs muted"><Lock className="size-3" aria-hidden />{l}</div><div className="text-sm font-extrabold">{v ?? <Missing />}</div></div>;

export function Versions({ rows, title = "Version history" }: { rows: VersionRow[]; title?: string }) {
  const [all, setAll] = useState(false); const shown = all ? rows : rows.slice(0, 3);
  return <div><h3 className="mb-2 text-sm font-bold">{title}</h3>{!rows.length ? <p className="text-sm muted">No version was kept yet. The first one is made when the quotation goes for approval.</p> : <ul className="divide-y rounded-xl border">{shown.map((v, n) => <li key={v.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2.5 text-sm"><span className={cx("grid size-8 shrink-0 place-items-center rounded-lg text-xs font-extrabold", n === 0 ? "b3-sign" : "bg-(--surface-2)")}>V{v.number}</span><span className="min-w-28 flex-1"><b>{v.event}</b>{n === 0 && <Badge tone="ok" className="ms-2">Current</Badge>}<span className="b3-wrap block text-xs muted" data-no-translate>{v.by ?? "—"} · {fmtDate(v.at)}</span></span>
    <span className="text-end">{v.total && <b className="block tabular-nums" data-no-translate>{fmtMoney(v.total, v.currency)}</b>}{v.change && Number(v.change) !== 0 && <span className={cx("inline-flex items-center gap-0.5 text-xs font-semibold", Number(v.change) > 0 ? "text-(--ok)" : "text-(--warn)")} data-no-translate>{Number(v.change) > 0 ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />}{fmtMoney(Math.abs(Number(v.change)), v.currency)}</span>}</span></li>)}</ul>}
    {rows.length > 3 && <Button size="sm" variant="ghost" className="mt-2" onClick={() => setAll(!all)}>{all ? "Show fewer" : "Show all versions"}</Button>}</div>;
}

/** Who did what on the quotation, each taken from its own record. Nobody is credited for a step they did not do. */
export function Ownership({ d, i, versions }: { d: NonNullable<Bid360["ownership"]>; i: number; versions: boolean }) {
  return (
    <Card id="ownership" title="Quotation ownership" note="Who prepared, reviewed, approved and sent it" icon={FileSignature} color={TONE.ownership} i={i}>
      <ol className="space-y-2">{d.steps.map((s) => <li key={s.key} className="b3-box flex items-start gap-3">{s.person ? s.person.id ? <Avatar id={s.person.id} name={s.person.name} size={36} hideStatus /> : <span className="b3-sign" aria-hidden><Fingerprint className="size-4" /></span> : <span aria-hidden className="size-9 shrink-0 rounded-full border-2 border-dashed" />}
        <div className="b3-wrap min-w-0 flex-1"><div className="text-xs muted">{s.label}</div><div className="text-sm font-bold">{s.person ? <span data-no-translate>{s.person.name}</span> : <Missing text={s.at ? "Former colleague" : "Pending"} />}</div>{s.note && <div className="text-xs muted">{s.note}</div>}</div><div className="shrink-0 text-end text-xs muted">{when(s.at)}</div></li>)}</ol>
      {versions && <Versions rows={d.versions} title="Versions and who made them" />}
    </Card>
  );
}
