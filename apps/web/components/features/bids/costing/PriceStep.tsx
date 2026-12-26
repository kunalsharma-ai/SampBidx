"use client";
import { useState, type ReactNode } from "react";
import { ArrowRight, Calculator, Check, CheckCircle2, Handshake, Lock, PencilLine, RefreshCw, type LucideIcon } from "lucide-react";
import { COST_METHODS, type CostMethod } from "@sampbidx/core";
import { Badge, Button, Field, Input, Modal, Skeleton, ToggleRow, errorText } from "@/components/ui";
import { cx, fmtMoney } from "@/lib/format";
import type { Bid } from "../../Bids";
import { PricingPanel } from "../Pricing";
import { StepBar, type Bar } from "../Steps";
import { DifferenceTable, HistoryList, Note, PriceBuilder, Steps } from "./Breakdown";
import { RateCosting } from "./RateCosting";
import { useCosting, type Costing } from "./state";
import { VendorCosting } from "./VendorCosting";

const LOOK: Record<CostMethod, { icon: LucideIcon; tone: string; art: string; text: string; points: string[] }> = {
  MANUAL: { icon: Calculator, tone: "var(--accent)", art: "/art/prop-plans.webp", text: "The price is calculated from your rate cards and the details of this bid.", points: ["Finds the right rate card by itself", "Shows every rate and rule it used", "No vendor needed"] },
  VENDOR: { icon: Handshake, tone: "var(--accent-3)", art: "/art/prop-vendors.webp", text: "Ask vendors for a quotation and build your price on the one you choose.", points: ["Send requests from this page", "Compare the answers side by side", "The client never sees your vendor"] },
};

/** The two ways to a price. Large while nothing is chosen, one line high afterwards. */
function Methods({ c, editable }: { c: Costing; editable: boolean }) {
  const s = c.s!; const small = !!c.method; const list = (Object.keys(LOOK) as CostMethod[]).filter((m) => s.rights[m] || c.method === m); if (!list.length) return null;
  return (
    <div role="radiogroup" aria-label="How would you like to prepare your bid pricing?" className={cx("grid gap-4", list.length > 1 && "md:grid-cols-2")}>
      {list.map((m) => { const { icon: Icon, tone, art, text, points } = LOOK[m]; const on = c.method === m; const off = !editable || !s.rights[m]; return (
        <button key={m} type="button" role="radio" aria-checked={on} disabled={(off && !on) || !!c.busy} onClick={() => !on && void c.choose(m)} style={{ "--pick": tone } as React.CSSProperties}
          className={cx("group card relative overflow-hidden text-start transition duration-200 disabled:cursor-default", on ? "border-(--pick)! shadow-[0_14px_34px_-22px_var(--pick)]" : !off && "hover:-translate-y-0.5 hover:border-(--pick)!", small ? "flex items-center gap-3 p-3.5" : "flex min-h-56 flex-col p-6")}>
          {!small && /* eslint-disable-next-line @next/next/no-img-element */ <img src={art} alt="" width={112} height={112} className="pointer-events-none absolute end-4 top-4 size-24 object-contain transition-transform duration-300 group-hover:scale-105 sm:size-28" />}
          <span aria-hidden className={cx("pick-solid grid shrink-0 place-items-center rounded-2xl shadow-md", small ? "size-10" : "size-12")}><Icon className={small ? "size-5" : "size-6"} /></span>
          <span className={cx("min-w-0", small ? "flex-1" : "mt-4 max-w-[calc(100%-7.5rem)]")}><span className={cx("block font-extrabold leading-tight", small ? "text-sm" : "text-lg")}>{COST_METHODS[m]}</span>{!small && <span className="mt-1.5 block text-sm muted">{text}</span>}{small && <span className="block truncate text-xs muted">{m === "MANUAL" ? "From your rate cards" : "From vendor quotations"}</span>}</span>
          {!small && <span className="mt-4 flex flex-1 flex-col gap-1.5 text-sm">{points.map((p) => <span key={p} className="flex items-center gap-2"><Check className="size-4 shrink-0 text-(--pick)" />{p}</span>)}<span className="mt-auto flex items-center gap-1.5 pt-3 font-bold text-(--pick)">{off ? <><Lock className="size-4" />Not in your access</> : <><span>Choose</span><ArrowRight className="size-4 transition-transform group-hover:translate-x-1 rtl:rotate-180" /></>}</span></span>}
          {small && <span aria-hidden className={cx("grid size-6 shrink-0 place-items-center rounded-full border-2", on ? "border-(--pick) bg-(--pick) text-white" : "border-(--border)")}>{on && <Check className="size-3.5" />}</span>}
        </button>); })}
    </div>
  );
}

/** Step 3 of a bid: choose how the price is made, build it, then add discount, tax and advance. */
export function PriceStep({ bid, editable, onSaved, bar }: { bid: Bid; editable: boolean; onSaved: () => void; bar?: Bar }) {
  const c = useCosting(bid.id, editable, onSaved); const { s, method, now } = c; const [ask, setAsk] = useState<string | null>(null); const [hand, setHand] = useState(false); const [leave, setLeave] = useState(false); const [reason, setReason] = useState("");
  if (c.error && !s) return <Note tone="bad">{errorText(c.error)}</Note>;
  if (!s) return <div className="space-y-4"><Skeleton className="h-56" /><Skeleton className="h-72" /></div>;
  const none = !s.rights.MANUAL && !s.rights.VENDOR; const canSee = !!method && s.rights[method]; const edit = c.can; const applied = !!s.applied; const redo = applied && !s.applied!.stale && !c.current;
  const last = <PricingPanel key={`${JSON.stringify(bid.countries.map((x) => x.values))}:${bid.pricingInput?.costing?.number ?? 0}`} bid={bid} editable={editable} onSaved={() => { onSaved(); void c.reload(); }} bar={bar && (applied && editable && (s.applied!.stale || (method && method !== s.applied!.method)) ? (x) => bar({ ...x, problem: s.applied!.stale ? "The bid was changed after this price. Use the new price first" : "The new price is not used yet. Use it, or go back to the other way" }) : bar)} />;
  // Prices typed by hand, or bids from before: nothing changes for them until a method is chosen.
  const showFinal = none || applied || (!method && (hand || s.handPriced || !editable));
  const use = async (confirm?: boolean) => { const r = await c.apply({ confirm, ...(reason.trim() ? { reason: reason.trim() } : {}) }); setAsk(r.ask ?? null); if (r.ok) { setReason(""); setTimeout(() => document.getElementById("final-price")?.scrollIntoView({ behavior: "smooth", block: "start" }), 250); } };
  const wait = c.problem ?? (c.problem === null && now?.problems.length ? now.problems[0].text : null);
  const useButton = edit && canSee && !c.current && now?.calc && <Button size="lg" className="w-full" loading={c.busy === "apply"} disabled={!!c.problem} icon={<CheckCircle2 className="size-5" />} onClick={() => void use()}>{applied ? "Use the new price" : "Use this price for the bid"}</Button>;
  return (
    <div className="space-y-5">
      {!none && (editable || method) && <section aria-labelledby="price-how" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2"><div><h2 id="price-how" className={cx("font-extrabold tracking-tight", method ? "text-lg" : "text-xl")}>How would you like to prepare your bid pricing?</h2>{!method && <p className="mt-0.5 text-sm muted">You can change this later. What you entered in the other way is kept.</p>}</div>
          {edit && <span className="text-xs muted" role="status">{method ? (c.problem ? "" : c.stored ? "Saved" : "Saving…") : ""}</span>}</div>
        <Methods c={c} editable={edit} />
        {edit && !hand && !s.handPriced && !method && <button type="button" className="inline-flex items-center gap-1.5 text-sm font-semibold muted hover:text-(--accent)" onClick={() => setHand(true)}><PencilLine className="size-4" />Enter prices by hand instead</button>}
        {edit && method && <button type="button" className="inline-flex items-center gap-1.5 text-sm font-semibold muted hover:text-(--accent)" onClick={() => (applied ? setLeave(true) : void c.release())}><PencilLine className="size-4" />Enter prices by hand instead</button>}
      </section>}
      {c.problem && <Note tone="bad"><div className="flex flex-wrap items-center gap-3"><span className="flex-1">{c.problem}</span><Button size="sm" variant="outline" icon={<RefreshCw className="size-3.5" />} onClick={() => { void c.reload(); }}>Reload</Button></div></Note>}
      {method && !canSee && <Note>{method === "MANUAL" ? "This bid is priced from rate cards. You do not have access to that calculation." : "This bid is priced with vendor quotations. You do not have access to that calculation."}</Note>}

      {method && canSee && now && <>
        {s.applied?.stale && edit && <Note tone="warn"><b>The bid was changed after this price.</b> Check the calculation below and use the new price.</Note>}
        {s.newer && edit && method === "MANUAL" && <section className="card space-y-3 p-5"><div className="flex flex-wrap items-center gap-3"><div className="min-w-0 flex-1"><h3 className="font-bold">A newer rate card is available</h3><p className="text-sm muted">The bid keeps its present price until you decide.</p></div><Button loading={c.busy === "apply"} onClick={() => void use()}>Recalculate with the latest card</Button></div>{s.newer.rows.length > 0 && <DifferenceTable d={s.newer} cur={s.currency} />}</section>}
        <div className="grid grid-cols-[minmax(0,1fr)] gap-5 xl:grid-cols-[minmax(0,1fr)_340px]">
          <div className="min-w-0 space-y-5">{method === "MANUAL" ? <RateCosting c={c} bid={bid} /> : <VendorCosting c={c} bid={bid} />}{now.calc && <PriceBuilder c={c} />}{now.calc && edit && <div className="card p-4"><ToggleRow checked={!!c.plan.single} onChange={(v) => c.change({ single: v })} label="Show the client one price for the whole project" /></div>}</div>
          <aside className="h-fit space-y-4 xl:sticky xl:top-24">
            <section className="card space-y-4 p-5"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold">Price of the bid</h3>{c.current && <Badge tone="ok">Used on the bid</Badge>}{redo && <Badge tone="warn">Not used yet</Badge>}</div>
              {now.calc ? <Steps calc={now.calc} method={method} /> : <p className="text-sm muted">{method === "VENDOR" ? "Choose a quotation, and the price is worked out here." : "The price appears here as soon as every line has a rate."}</p>}
              {now.exceptions.map((x, i) => <Note key={i} tone="warn"><b>Needs approval.</b> <span data-no-translate>{x}</span></Note>)}
              {useButton}{useButton && applied && c.last && <><p className="text-center text-xs muted"><span>Now on the bid</span>: <span className="tabular-nums" data-no-translate>{fmtMoney(c.last.price, s.currency)}</span></p><Field label="Reason for the new price" optional><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field></>}
              {c.current && <p className="flex items-start gap-2 text-sm"><CheckCircle2 className="mt-0.5 size-4 shrink-0 text-(--ok)" />{edit ? "Add a discount, tax or advance payment below if you need them." : "The bid uses this calculation."}</p>}</section>
          </aside>
        </div>
      </>}
      {canSee && <HistoryList bidId={bid.id} versions={s.versions} applied={s.applied?.number ?? null} />}

      {showFinal ? <section className="space-y-4">{applied && <h2 id="final-price" className="scroll-mt-24 text-lg font-extrabold tracking-tight">Final price for the client</h2>}{last}</section>
        : <FinalBar bar={bar} edit={editable} note={method ? wait ?? "Use the price for the bid to go on" : "Choose how the price is made"} />}

      {ask && <Modal open onClose={() => setAsk(null)} title="Replace the present price?" text={ask} footer={<><Button variant="ghost" onClick={() => setAsk(null)}>Keep the present price</Button><Button loading={c.busy === "apply"} onClick={() => void use(true)}>Use the new price</Button></>}><p className="text-sm muted">Discounts, tax and the advance payment stay as they are.</p></Modal>}
      {leave && <Modal open onClose={() => setLeave(false)} title="Enter prices by hand?" footer={<><Button variant="ghost" onClick={() => setLeave(false)}>Cancel</Button><Button loading={c.busy === "release"} onClick={() => void c.release().then(() => { setLeave(false); setHand(true); })}>Enter prices by hand</Button></>}><p className="text-sm">The present prices stay as a starting point and are no longer tied to the calculation. The calculation itself stays in the history.</p></Modal>}
    </div>
  );
}
/** While there is no price, the bar below only leads back. */
function FinalBar({ bar, edit, note }: { bar?: Bar; edit: boolean; note: ReactNode }) {
  if (!bar) return null; if (!edit) return <>{bar({ dirty: false, busy: false, save: async () => true, problem: null })}</>;
  return typeof note === "string" ? <>{bar({ dirty: false, busy: false, save: async () => false, problem: note })}</> : <StepBar label="Next" disabled note={note} onNext={() => undefined} />;
}
