"use client";
import { CurrencyOne } from "@/components/features/MasterPick";
import { useState } from "react";
import { ArrowRightLeft, CloudDownload, Coins, Plus, Trash2 } from "lucide-react";
import { Badge, Button, Empty, Field, Input, PageHeader, errorText, useToast, CardTitle } from "@/components/ui";
import { del, post, put } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { fmtDate } from "@/lib/format";

interface Rate { currency: string; rate: string; effectiveDate: string; source: string }
interface RatesResp { base: string; rates: Record<string, Rate>; history: (Rate & { id: string })[]; canEdit: boolean; ecbUrl: string }

const SOURCE: Record<string, string> = { MANUAL: "Entered by hand", ECB: "European Central Bank" };

/** Exchange rates used to add up quotations in different currencies. */
export function CurrencyCenter() {
  const toast = useToast();
  const { data, mutate } = useApi<RatesResp>("/fx/rates");
  const today = new Date().toISOString().slice(0, 10);
  const [f, setF] = useState({ currency: "", rate: "", effectiveDate: today });
  const [busy, setBusy] = useState<string | null>(null);
  const run = async (k: string, fn: () => Promise<unknown>) => { setBusy(k); try { await fn(); } catch (e) { toast({ tone: "bad", text: errorText(e) }); } finally { setBusy(null); } };
  if (!data) return null;
  const current = Object.values(data.rates);
  const add = () => run("add", async () => { await put("/fx/rates", { ...f, currency: f.currency.trim().toUpperCase() }); setF({ currency: "", rate: "", effectiveDate: today }); mutate(); toast({ tone: "ok", text: "Rate saved" }); });
  const ecb = () => run("ecb", async () => { const r = await post<{ date: string; saved: number }>("/fx/import-ecb"); mutate(); toast({ tone: "ok", text: `Imported ${r.saved} rates published on ${r.date}` }); });
  const remove = (id: string) => run(id, async () => { await del(`/fx/rates/${id}`); mutate(); });
  return (
    <div className="space-y-5">
      <PageHeader title="Currency conversion" subtitle={`Quotations stay in the client's currency. For dashboards and reports SampBidX adds them up in your reporting currency, ${data.base}.`} actions={data.canEdit && <Button icon={<CloudDownload className="size-4" />} loading={busy === "ecb"} onClick={ecb}>Import ECB rates</Button>} />
      <div className="grid gap-5 lg:grid-cols-[1fr_340px]">
        <div className="card p-6">
          <h2 className="mb-4 flex items-center gap-2 text-lg font-bold"><ArrowRightLeft className="size-5 text-(--accent)" />Rates in use today</h2>
          {current.length ? (
            <div className="scroll-thin overflow-x-auto"><table className="w-full text-sm">
              <thead><tr className="text-start text-xs muted"><th className="pb-2 text-start">Currency</th><th className="pb-2 text-start">1 unit is worth</th><th className="pb-2 text-start">Effective from</th><th className="pb-2 text-start">Source</th></tr></thead>
              <tbody>{current.map((r) => <tr key={r.currency} className="border-t border-(--border)"><td className="py-2 font-bold">{r.currency}</td><td className="py-2 font-mono">{r.rate} {data.base}</td><td className="py-2">{fmtDate(r.effectiveDate)}</td><td className="py-2"><Badge tone={r.source === "ECB" ? "ok" : "neutral"}>{SOURCE[r.source] ?? r.source}</Badge></td></tr>)}</tbody>
            </table></div>
          ) : <Empty icon={<Coins className="size-6" />} title="No exchange rates yet" text={`Totals in other currencies are listed separately until a rate to ${data.base} is added. SampBidX never guesses a rate.`} />}
        </div>
        <div className="space-y-5">
          {data.canEdit && (
            <div className="card space-y-3 p-5">
              <h3 className="font-bold">Add or change a rate</h3>
              <Field required label="Currency code"><CurrencyOne value={f.currency} onChange={(v) => setF({ ...f, currency: v })} /></Field>
              <Field label={`Value of 1 unit in ${data.base}`}><Input value={f.rate} inputMode="decimal" placeholder="0.92" onChange={(e) => setF({ ...f, rate: e.target.value })} /></Field>
              <Field label="Effective from"><Input type="date" value={f.effectiveDate} onChange={(e) => setF({ ...f, effectiveDate: e.target.value })} /></Field>
              <Button icon={<Plus className="size-4" />} loading={busy === "add"} disabled={!f.currency || !f.rate} onClick={add}>Save rate</Button>
            </div>
          )}
          <div className="card p-5 text-sm muted">
            <b className="text-(--text)">How it works</b><br />Each total uses the latest rate on or before today. If a currency has no rate, dashboards show it separately and say which rate is missing. The ECB import reads the European Central Bank&apos;s public daily reference rates and converts them to {data.base}.
          </div>
        </div>
      </div>
      <div className="card p-6">
        <CardTitle className="mb-4">Rate history</CardTitle>
        {data.history.length ? (
          <div className="scroll-thin overflow-x-auto"><table className="w-full min-w-md text-sm">
            <thead><tr className="text-xs muted"><th className="pb-2 text-start">Currency</th><th className="pb-2 text-start">Rate</th><th className="pb-2 text-start">Effective from</th><th className="pb-2 text-start">Source</th>{data.canEdit && <th />}</tr></thead>
            <tbody>{data.history.map((h) => <tr key={h.id} className="border-t border-(--border)"><td className="py-2 font-bold">{h.currency}</td><td className="py-2 font-mono">{h.rate}</td><td className="py-2">{fmtDate(h.effectiveDate)}</td><td className="py-2">{SOURCE[h.source] ?? h.source}</td>{data.canEdit && <td className="py-2 text-end"><Button size="sm" variant="ghost" icon={<Trash2 className="size-3.5" />} loading={busy === h.id} onClick={() => remove(h.id)}>Delete</Button></td>}</tr>)}</tbody>
          </table></div>
        ) : <p className="text-sm muted">No rates recorded.</p>}
      </div>
    </div>
  );
}
