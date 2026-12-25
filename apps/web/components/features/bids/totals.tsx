"use client";
import { amountInWords, BEST_EFFORTS, countryByCode, PASS } from "@sampbidx/core";
import { Badge } from "@/components/ui";
import { cx, fmtMoney } from "@/lib/format";

/** The parts of a quotation total that the Pricing tab, the quotation and the client portal show the same way. */
export type Totals = {
  currency: string; subtotal: string; discountTotal: string; minimumChargeAdjustment?: string; countryTopUps?: { country: string; amount: string }[];
  charges?: { label: string; amount: string }[]; taxes?: { label: string; rate: string; amount: string }[]; grandTotal: string; advance?: { percent: string | null; amount: string; balance: string } | null;
};
type Row = { label: string; note?: string; value: string; minus?: boolean; own?: boolean };

const above = (q: Totals): Row[] => [
  { label: "Subtotal", value: q.subtotal },
  ...(Number(q.discountTotal) ? [{ label: "Discount", value: q.discountTotal, minus: true }] : []),
  ...(q.countryTopUps?.length ? q.countryTopUps.map((c) => ({ label: "Project minimum fee", note: `(${countryByCode(c.country)?.name ?? c.country})`, value: c.amount })) : Number(q.minimumChargeAdjustment) ? [{ label: "Project minimum fee adjustment", value: q.minimumChargeAdjustment as string }] : []),
  ...(q.charges ?? []).map((c) => ({ label: c.label, value: c.amount, own: true })),
  ...(q.taxes ?? []).map((t) => ({ label: t.label, note: `${t.rate}%`, value: t.amount, own: true })),
];

export function QuoteTotals({ q, className }: { q: Totals; className?: string }) {
  const line = (r: Row, i: number) => <div key={i} className="flex justify-between gap-4 text-sm"><span className="muted"><span data-no-translate={r.own || undefined}>{r.label}</span>{r.note && <> <span>{r.note}</span></>}</span><span className="whitespace-nowrap tabular-nums">{r.minus && "-"}{fmtMoney(r.value, q.currency)}</span></div>;
  return (
    <div className={cx("space-y-1.5", className)}>
      {above(q).map(line)}
      <div className="flex items-end justify-between gap-4 border-t pt-2"><span className="font-semibold">Grand total</span><span className="text-xl font-extrabold tabular-nums">{fmtMoney(q.grandTotal, q.currency)}</span></div>
      <div className="text-end text-xs italic muted" data-no-translate>{amountInWords(q.grandTotal, q.currency)}</div>
      {q.advance && <div className="space-y-1.5 rounded-lg bg-(--surface-2) p-2.5">{[{ label: "Advance payment", note: q.advance.percent ? `${q.advance.percent}%` : undefined, value: q.advance.amount }, { label: "Balance due", value: q.advance.balance }].map(line)}</div>}
    </div>
  );
}

/** "Pass" or "Best efforts" next to a price line. */
export const FeasibilityBadge = ({ value }: { value?: string }) => (value === PASS || value === BEST_EFFORTS ? <Badge tone={value === PASS ? "neutral" : "warn"}>{value}</Badge> : null);
