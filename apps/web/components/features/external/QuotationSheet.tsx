"use client";
import { fmtDate, fmtMoney, fmtNumber } from "@/lib/format";

/** The frozen quotation exactly as it was released. It has no cost, no margin and no vendor, because the server never puts them in. */
export interface QuotationData {
  ref: string; title: string; category?: string | null; currency: string; revision?: number; company?: string | null; contact?: string | null; preparedBy?: string | null; validUntil?: string | null; note?: string | null;
  countries?: { code: string; name: string }[]; facts?: { label: string; value: string }[] | [string, string][]; texts?: [string, string][]; terms?: { title: string; body: string }[]; clientTerms?: string | null;
  quote: { lines: { label: string; component?: string; country?: string | null; quantity: number | string; unitPrice: string; lineTotal: string; feasibility?: string }[]; subtotal: string; discountTotal: string; minimumChargeAdjustment?: string; countryTopUps?: { country: string; amount: string }[]; charges: { label: string; amount: string }[]; taxes: { label: string; amount: string }[]; taxTotal: string; grandTotal: string; advance?: { percent: number | string | null; amount: string } | null };
}
const zero = (v?: string | null) => !v || Number(v) === 0;
export function QuotationSheet({ d }: { d: QuotationData }) {
  const m = (v: string) => fmtMoney(v, d.currency), names = new Map(d.countries?.map((c) => [c.code, c.name])), q = d.quote, row = (l: string, v: string, key?: string) => <div key={key ?? l} className="flex items-baseline justify-between gap-4 py-1.5 text-sm"><dt className="min-w-0 muted">{l}</dt><dd className="font-semibold tabular-nums" data-no-translate>{v}</dd></div>;
  const facts = (d.facts ?? []).map((f) => (Array.isArray(f) ? { label: f[0], value: f[1] } : f)).filter((f) => f.value);
  return (
    <div className="space-y-6">
      {d.note && <blockquote className="rounded-2xl border-s-4 border-(--accent) bg-(--surface-2) p-4 text-sm whitespace-pre-line" data-no-translate>{d.note}</blockquote>}
      <dl className="grid grid-cols-[repeat(auto-fill,minmax(11rem,1fr))] gap-4 text-sm">{([["Service", d.category], ["Countries", d.countries?.map((c) => c.name).join(", ")], ["Prepared by", d.preparedBy], ["Valid until", d.validUntil ? fmtDate(d.validUntil) : null], ...facts.map((f) => [f.label, f.value])] as [string, string | null | undefined][]).filter(([, v]) => v).map(([l, v], i) => <div key={`${l}${i}`} className="min-w-0"><dt className="text-xs muted">{l}</dt><dd className="mt-0.5 break-words font-semibold">{v}</dd></div>)}</dl>
      <div className="overflow-hidden rounded-2xl border">
        <div className="scroll-thin overflow-x-auto"><table className="tbl min-w-[36rem]"><thead><tr><th>Item</th><th className="!text-end">Quantity</th><th className="!text-end">Unit price</th><th className="!text-end">Total</th></tr></thead><tbody>{q.lines.map((l, i) => <tr key={i}><td className="max-w-96 break-words"><b data-no-translate>{l.label}</b>{(l.country || l.feasibility) && <span className="block text-xs muted">{[l.country && (names.get(l.country) ?? l.country), l.feasibility].filter(Boolean).join(", ")}</span>}</td><td className="text-end tabular-nums">{fmtNumber(Number(l.quantity))}</td><td className="text-end tabular-nums" data-no-translate>{m(l.unitPrice)}</td><td className="text-end font-semibold tabular-nums" data-no-translate>{m(l.lineTotal)}</td></tr>)}</tbody></table></div>
        <div className="border-t bg-(--surface-2) p-4 sm:p-5"><dl className="ms-auto max-w-sm">{row("Subtotal", m(q.subtotal))}{!zero(q.discountTotal) && row("Discount", `− ${m(q.discountTotal)}`)}{!zero(q.minimumChargeAdjustment) && row("Minimum charge", m(q.minimumChargeAdjustment!))}{q.countryTopUps?.map((t) => row(`Minimum charge ${names.get(t.country) ?? t.country}`, m(t.amount)))}{q.charges.map((c, i) => row(c.label, m(c.amount), `c${i}`))}{q.taxes.map((t, i) => row(t.label, m(t.amount), `t${i}`))}<div className="mt-2 flex items-baseline justify-between gap-4 border-t pt-3"><dt className="font-extrabold">Total</dt><dd className="text-2xl font-extrabold tabular-nums text-(--accent)" data-no-translate>{m(q.grandTotal)}</dd></div>{q.advance && !zero(q.advance.amount) && row(q.advance.percent === null ? "Advance payment" : `Advance payment (${Number(q.advance.percent)}%)`, m(q.advance.amount))}</dl></div>
      </div>
      {!!d.texts?.length && <div className="grid gap-5 md:grid-cols-2">{d.texts.map(([t, v], i) => <section key={i} className="min-w-0"><h3 className="font-extrabold">{t}</h3><p className="mt-1.5 whitespace-pre-line break-words text-sm" data-no-translate>{v}</p></section>)}</div>}
      {(!!d.terms?.length || d.clientTerms) && <details className="rounded-2xl border p-4"><summary className="cursor-pointer font-extrabold">Terms and conditions</summary><div className="mt-4 space-y-4 text-sm">{d.terms?.map((t, i) => <section key={i}><h4 className="font-bold" data-no-translate>{t.title}</h4><p className="mt-1 whitespace-pre-line break-words muted" data-no-translate>{t.body}</p></section>)}{d.clientTerms && <p className="whitespace-pre-line break-words muted" data-no-translate>{d.clientTerms}</p>}</div></details>}
    </div>
  );
}
