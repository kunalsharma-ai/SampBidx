"use client";
import { useMemo, useState } from "react";
import { Lightbulb, Target, TrendingUp } from "lucide-react";
import { Badge, Button, Field, Input, Modal, Textarea, Toggle, errorText, useToast } from "@/components/ui";
import { post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtMoney } from "@/lib/format";
import { BID_STATUS_LABELS, awardSummary, countryByCode, formatPeople, isPassed, specParts, outcomeKind, reasonList, type AwardLine, type BidStatus } from "@sampbidx/core";

type BidLite = { category: string; id: string; currency: string; countries: { country: string; values: Record<string, unknown> }[]; pricingResult: { lines?: { country?: string; lineTotal: string }[]; hidden?: boolean } | null; quotedValue?: string | null };
type Suggest = { reason: string; label: string; evidence: string };
type Insights = {
  win: { available: false; reason: string } | { available: true; probability: number; confidence: string; basis: { label: string; decided: number; won: number; rate: number | null }[]; note: string };
  prices: { country: string; current: number | null; guidance: { available: boolean; count: number; low?: number; median?: number; high?: number; wonMedian?: number | null; reason?: string }; anomaly: { level: string; text: string } | null }[] | null;
  reasons: Suggest[]; note: string;
};

/** Moving a bid to won, partially won, lost or no-bid: structured reasons (spec 52). */
export function OutcomeModal({ bid, to, onClose, onDone }: { bid: BidLite; to: BidStatus; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const kind = outcomeKind(to)!;
  const list = reasonList(kind);
  const { data: ins } = useApi<Insights>(`/insights/bids/${bid.id}?outcome=${to}`);
  const [o, setO] = useState({ primary: "", secondary: [] as string[], custom: "", notDisclosed: false, clientCommunication: "", internalAnalysis: "", competitor: "" });
  const [note, setNote] = useState("");
  const [awarded, setAwarded] = useState("");
  const [busy, setBusy] = useState(false);
  const partial = to === "partially_won";
  const won = kind === "won";
  const [lines, setLines] = useState<AwardLine[]>(() => bid.countries.filter((c) => specParts(c.country, c.values, bid.category).some((p) => !isPassed(p.values.feasibility))).map((c) => {
    const total = (bid.pricingResult?.lines ?? []).filter((l) => l.country === c.country).reduce((s, l) => s + Number(l.lineTotal), 0);
    const sample = specParts(c.country, c.values, bid.category).reduce((a, p) => a + (isPassed(p.values.feasibility) ? 0 : formatPeople(p.values, p.part) ?? 0), 0) || null;
    return { scope: c.country, level: "country", quotedSample: sample, awardedSample: partial ? null : sample, quotedValue: total ? total.toFixed(2) : null, awardedValue: partial ? null : total ? total.toFixed(2) : null };
  }));
  const sum = useMemo(() => awardSummary(lines.map((l) => ({ ...l, awardedValue: l.awardedValue || null }))), [lines]);
  const setLine = (i: number, k: keyof AwardLine, v: string) => setLines(lines.map((l, j) => j !== i ? l : { ...l, [k]: k.endsWith("Sample") ? (v === "" ? null : Math.max(0, Math.round(Number(v)))) : v === "" ? null : v }));
  const toggle = (k: string) => setO({ ...o, secondary: o.secondary.includes(k) ? o.secondary.filter((x) => x !== k) : [...o.secondary, k] });
  const submit = async () => {
    setBusy(true);
    try {
      const outcome = { ...o, primary: o.notDisclosed && !o.primary ? null : o.primary || null, custom: o.custom || null, clientCommunication: o.clientCommunication || null, internalAnalysis: o.internalAnalysis || null, competitor: o.competitor || null };
      const useLines = partial && lines.some((l) => l.awardedSample !== null || l.awardedValue);
      await post(`/bids/${bid.id}/status`, { to, note: note || undefined, outcome, awardLines: useLines ? lines : undefined, awardedValue: won ? (useLines ? undefined : awarded || undefined) : undefined });
      toast({ tone: "ok", text: `Moved to ${BID_STATUS_LABELS[to]}` }); onDone();
    } catch (e) { toast({ tone: "bad", text: errorText(e) }); }
    setBusy(false);
  };
  return (
    <Modal open onClose={onClose} title={`Move to ${BID_STATUS_LABELS[to]}`} wide footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={submit}>Confirm</Button></>}>
      <div className="space-y-5">
        {ins && ins.reasons.length > 0 && (
          <div className="rounded-xl border border-dashed border-(--accent) bg-(--surface-2) p-3 text-sm">
            <div className="mb-1 flex items-center gap-1.5 font-semibold"><Lightbulb className="size-4 text-(--accent)" />Suggested from the client&apos;s messages <Badge tone="warn">Estimate</Badge></div>
            {ins.reasons.map((s) => <button key={s.reason} type="button" onClick={() => setO(o.primary ? (o.secondary.includes(s.reason) || o.primary === s.reason ? o : { ...o, secondary: [...o.secondary, s.reason] }) : { ...o, primary: s.reason, notDisclosed: false })} className="mt-1 block w-full rounded-lg px-2 py-1 text-start hover:bg-(--surface)"><b>{s.label}</b> <span className="muted">“…{s.evidence}…”</span></button>)}
            <p className="mt-1 text-xs muted">Nothing is chosen for you. Click a suggestion to use it.</p>
          </div>
        )}
        <div>
          <div className="mb-2 text-sm font-semibold">Main reason</div>
          <div className="flex flex-wrap gap-2">
            {[...Object.entries(list), ["custom", "Other (describe)"]].map(([k, label]) => <button key={k} type="button" disabled={o.notDisclosed} onClick={() => setO({ ...o, primary: k, secondary: o.secondary.filter((x) => x !== k) })} className={cx("rounded-full border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-40", o.primary === k ? "border-(--accent) bg-(--accent) text-(--accent-ink)" : "hover:border-(--accent)")}>{label}</button>)}
          </div>
          {o.primary === "custom" && <Input className="mt-2" placeholder="Describe the reason" value={o.custom} onChange={(e) => setO({ ...o, custom: e.target.value })} />}
          <div className="mt-3 flex items-center gap-3 text-sm"><Toggle checked={o.notDisclosed} onChange={(v) => setO({ ...o, notDisclosed: v, primary: v ? "" : o.primary })} label="Reason not disclosed by the client" /><span>Reason not disclosed by the client</span></div>
        </div>
        {o.primary && (
          <div>
            <div className="mb-2 text-sm font-semibold">Other reasons <span className="font-normal muted">(optional)</span></div>
            <div className="flex flex-wrap gap-2">{Object.entries(list).filter(([k]) => k !== o.primary).map(([k, label]) => <button key={k} type="button" onClick={() => toggle(k)} className={cx("rounded-full border px-3 py-1 text-xs transition", o.secondary.includes(k) ? "border-(--accent) bg-(--surface-2) font-semibold text-(--accent)" : "hover:border-(--accent)")}>{label}</button>)}</div>
          </div>
        )}
        {kind === "lost" && <Field label="Competitor chosen (if known)"><Input value={o.competitor} onChange={(e) => setO({ ...o, competitor: e.target.value })} /></Field>}
        {won && !partial && <Field label={`Awarded value (${bid.currency})`}><Input inputMode="decimal" value={awarded} placeholder={bid.quotedValue ?? ""} onChange={(e) => setAwarded(e.target.value)} /></Field>}
        {partial && (
          <div>
            <div className="mb-2 text-sm font-semibold">What was awarded, by country</div>
            <div className="overflow-x-auto rounded-xl border">
              <table className="w-full text-sm">
                <thead className="bg-(--surface-2) text-xs muted"><tr><th className="p-2 text-start">Country</th><th className="p-2 text-end">Quoted sample</th><th className="p-2 text-end">Awarded sample</th><th className="p-2 text-end">Quoted value</th><th className="p-2 text-end">Awarded value</th></tr></thead>
                <tbody>{lines.map((l, i) => <tr key={l.scope} className="border-t"><td className="p-2 font-semibold">{countryByCode(l.scope)?.name ?? l.scope}</td><td className="p-2 text-end">{l.quotedSample ?? "—"}</td><td className="p-2"><Input className="h-8! text-end" inputMode="numeric" value={l.awardedSample ?? ""} onChange={(e) => setLine(i, "awardedSample", e.target.value)} /></td><td className="p-2 text-end">{l.quotedValue ? fmtMoney(l.quotedValue, bid.currency) : "—"}</td><td className="p-2"><Input className="h-8! text-end" inputMode="decimal" value={l.awardedValue ?? ""} onChange={(e) => setLine(i, "awardedValue", e.target.value)} /></td></tr>)}</tbody>
              </table>
            </div>
            <div className="mt-2 flex flex-wrap gap-3 text-xs">
              <span>Awarded <b>{fmtMoney(sum.awardedValue, bid.currency)}</b> of {fmtMoney(sum.quotedValue, bid.currency)}{sum.awardRate !== null ? ` (${sum.awardRate}%)` : ""}</span>
              <span>Sample {sum.awardedSample} of {sum.quotedSample}</span>
              {sum.unawardedScopes.length > 0 && <span className="muted">Not awarded: {sum.unawardedScopes.join(", ")}</span>}
              {sum.errors.map((e) => <span key={e} className="text-(--bad)">{e}</span>)}
            </div>
          </div>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="What the client said"><Textarea className="min-h-20" value={o.clientCommunication} onChange={(e) => setO({ ...o, clientCommunication: e.target.value })} /></Field>
          <Field label="Internal analysis"><Textarea className="min-h-20" value={o.internalAnalysis} onChange={(e) => setO({ ...o, internalAnalysis: e.target.value })} /></Field>
        </div>
        <Field label="Note"><Textarea className="min-h-14" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
    </Modal>
  );
}

type OutcomeView = { primary: string | null; secondary: string[]; custom: string | null; notDisclosed: boolean; clientCommunication: string | null; internalAnalysis: string | null; competitor: string | null };
/** Shows the recorded outcome and partial award on a decided bid. */
export function OutcomeCard({ status, currency, outcome, reason, lines }: { status: string; currency: string; outcome: OutcomeView | null; reason: string | null; lines: AwardLine[] | null }) {
  const kind = outcomeKind(status);
  if (!kind || (!outcome && !reason)) return null;
  const list = reasonList(kind);
  const sum = lines?.length ? awardSummary(lines) : null;
  return (
    <div className="card mb-5 p-5">
      <div className="mb-2 flex items-center gap-2 font-bold"><Target className="size-4 text-(--accent)" />Outcome: {reason ?? "—"}</div>
      {outcome && outcome.secondary.length > 0 && <div className="mb-2 flex flex-wrap gap-1.5">{outcome.secondary.map((s) => <Badge key={s}>{list[s] ?? s}</Badge>)}</div>}
      <div className="grid gap-3 text-sm sm:grid-cols-3">
        {outcome?.competitor && <div><div className="text-xs muted">Competitor</div>{outcome.competitor}</div>}
        {outcome?.clientCommunication && <div data-no-translate><div className="text-xs muted">What the client said</div>{outcome.clientCommunication}</div>}
        {outcome?.internalAnalysis && <div data-no-translate><div className="text-xs muted">Internal analysis</div>{outcome.internalAnalysis}</div>}
      </div>
      {sum && lines && (
        <div className="mt-3 flex flex-wrap gap-2 text-xs">
          {lines.map((l) => <span key={l.scope} className={cx("rounded-lg px-2 py-1", (l.awardedSample ?? 0) > 0 || Number(l.awardedValue ?? 0) > 0 ? "bg-(--surface-2) font-semibold" : "line-through opacity-60")}>{countryByCode(l.scope)?.name ?? l.scope}: {l.awardedSample ?? 0}/{l.quotedSample ?? "?"}{l.awardedValue ? ` · ${fmtMoney(l.awardedValue, currency)}` : ""}</span>)}
          {sum.awardRate !== null && <span className="rounded-lg bg-(--surface-2) px-2 py-1">{sum.awardRate}% of quoted value awarded</span>}
        </div>
      )}
    </div>
  );
}

/** Estimates from the organisation's own history (spec 24, no trained model). */
export function InsightsPanel({ bidId, currency }: { bidId: string; currency: string }) {
  const { data } = useApi<Insights>(`/insights/bids/${bidId}`);
  if (!data) return null;
  return (
    <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
      <div className="card p-5">
        <div className="mb-3 flex items-center gap-2 font-bold"><TrendingUp className="size-4 text-(--accent)" />Chance of winning <Badge tone="warn">Estimate</Badge></div>
        {data.win.available ? <>
          <div className="text-5xl font-extrabold">{data.win.probability}%</div>
          <div className="mt-1 text-xs muted">Confidence: {data.win.confidence}</div>
          <table className="mt-4 w-full text-xs"><tbody>{data.win.basis.map((b) => <tr key={b.label} className="border-t"><td className="py-1.5">{b.label}</td><td className="py-1.5 text-end">{b.won} won of {b.decided}</td><td className="py-1.5 text-end font-semibold">{b.rate === null ? "—" : `${Math.round(b.rate * 100)}%`}</td></tr>)}</tbody></table>
        </> : <p className="text-sm muted">{data.win.reason}</p>}
      </div>
      <div className="card p-5">
        <div className="mb-3 font-bold">Usual price per complete</div>
        {data.prices === null ? <p className="text-sm muted">Prices are hidden for you.</p> : (
          <div className="scroll-thin overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-xs muted"><tr><th className="pb-2 text-start">Country</th><th className="pb-2 text-end">This bid</th><th className="pb-2 text-end">Usual range</th><th className="pb-2 text-end">Median</th><th className="pb-2 text-end">Median when won</th><th className="pb-2 text-start ps-3">Check</th></tr></thead>
            <tbody>{data.prices.map((p) => <tr key={p.country} className="border-t">
              <td className="py-2 font-semibold">{countryByCode(p.country)?.name ?? p.country}</td>
              <td className="py-2 text-end">{p.current === null ? "—" : fmtMoney(p.current, currency)}</td>
              {p.guidance.available ? <><td className="py-2 text-end">{fmtMoney(p.guidance.low!, currency)} to {fmtMoney(p.guidance.high!, currency)}</td><td className="py-2 text-end">{fmtMoney(p.guidance.median!, currency)}</td><td className="py-2 text-end">{p.guidance.wonMedian ? fmtMoney(p.guidance.wonMedian, currency) : "—"}</td></> : <td colSpan={3} className="py-2 text-end text-xs muted">{p.guidance.reason}</td>}
              <td className="py-2 ps-3">{p.anomaly ? <Badge tone="warn">{p.anomaly.text}</Badge> : p.guidance.available && p.current !== null ? <Badge tone="ok">Within usual range</Badge> : null}</td>
            </tr>)}</tbody>
          </table></div>
        )}
        <p className="mt-3 text-xs muted">{data.note} Based on approved quotations for the same country, category, interview length and currency.</p>
      </div>
    </div>
  );
}
