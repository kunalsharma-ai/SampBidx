"use client";
import Link from "next/link";
import { useState } from "react";
import { BellRing, Check, CircleHelp, Handshake, Minus, PencilLine, SearchX, X } from "lucide-react";
import { COMPLEXITY, SCOPE_LABEL, type RateCardScope } from "@sampbidx/core";
import { Badge, Button, Field, Modal, Select, Textarea, ToggleRow } from "@/components/ui";
import { post } from "@/lib/api";
import { cx } from "@/lib/format";
import type { Bid } from "../../Bids";
import { useAct } from "../../ops/bits";
import { AdjustDialog, Note, RowsTable } from "./Breakdown";
import type { Costing, Part, Row } from "./state";

type Edit = { row: { key: string; label: string; rate: string | null; quantity: string; changed: Row["changed"] }; field: "rate" | "quantity" };

/** Manual Pricing: the rate cards of the organisation price the bid by themselves. */
export function RateCosting({ c, bid }: { c: Costing; bid: Bid }) {
  const { now, plan, change, s, can } = c; const [edit, setEdit] = useState<Edit | null>(null); const [why, setWhy] = useState<Part | null>(null); const [asking, setAsking] = useState(false); const [note, setNote] = useState(""); const { act, busy } = useAct();
  if (!now) return null; const calc = now.calc; const adjust = can && s!.rights.adjust.MANUAL && plan.adjustments !== undefined; const list = plan.adjustments ?? []; const cards = plan.cards ?? {};
  const save = (value: string, reason: string) => { const e = edit!; change({ adjustments: [...list.filter((a) => !(a.key === e.row.key && a.field === e.field)), { key: e.row.key, field: e.field, value, reason }] }); setEdit(null); };
  const reset = () => { const e = edit!; change({ adjustments: list.filter((a) => !(a.key === e.row.key && a.field === e.field)) }); setEdit(null); };
  const pick = (key: string, id: string | null) => { const { [key]: _old, ...rest } = cards; change({ cards: id ? { ...rest, [key]: id } : rest }); };
  const all = [...new Map(now.parts.flatMap((p) => p.cards.filter((x) => x.hasRate)).map((x) => [x.id, x])).values()]; const open = now.problems.filter((p) => p.key); const other = now.problems.filter((p) => !p.key); const chosen = Object.keys(cards).length > 0;
  return (
    <>
      {now.notices.map((x, i) => <Note key={i}><span data-no-translate>{x}</span></Note>)}
      {other.map((p, i) => <Note key={i} tone="warn">{p.text}{p.code === "CHOSEN_CARD" && can && <button type="button" className="ms-2 font-semibold text-(--accent)" onClick={() => change({ cards: {} })}>Choose the card automatically</button>}</Note>)}
      {open.length > 0 && <section className="card overflow-hidden border-(--warn)!">
        <div className="flex items-start gap-3 border-b px-5 py-4"><SearchX className="mt-0.5 size-6 shrink-0 text-(--warn)" /><div><h3 className="font-bold">{open.some((p) => p.code === "NO_CARD") ? "No applicable rate card found." : "Some lines have no price yet"}</h3><p className="text-sm muted">Nothing is estimated. Choose how to go on for each line.</p></div></div>
        <ul className="divide-y">{open.map((p) => { const part = now.parts.find((x) => x.key === p.key); return (
          <li key={p.key} className="space-y-2.5 px-5 py-4 text-sm"><p className="font-semibold">{p.text}</p>
            <div className="flex flex-wrap gap-2">{part && part.cards.length > 0 && <Button size="sm" variant="soft" icon={<CircleHelp className="size-3.5" />} onClick={() => setWhy(part)}>See all rate cards</Button>}
              {p.code === "CHOSEN_CARD" && can && <Button size="sm" variant="soft" onClick={() => { const { [p.key!]: _a, "*": _b, ...rest } = cards; change({ cards: rest }); }}>Choose the card automatically</Button>}
              {adjust && <Button size="sm" variant="soft" icon={<PencilLine className="size-3.5" />} onClick={() => setEdit({ row: { key: p.key!, label: part?.label ?? p.label, rate: null, quantity: String(part?.quantity ?? 0), changed: [] }, field: p.code === "NO_QUANTITY" ? "quantity" : "rate" })}>{p.code === "NO_QUANTITY" ? "Enter the quantity" : "Enter the missing rate"}</Button>}</div></li>); })}</ul>
        <div className="flex flex-wrap gap-2 border-t bg-(--surface-2) px-5 py-3">{s!.rights.cards ? <Link href="/app/rate-cards"><Button size="sm" variant="outline">Open the rate cards</Button></Link> : <Button size="sm" variant="outline" icon={<BellRing className="size-3.5" />} onClick={() => setAsking(true)}>Ask an Admin for a rate card</Button>}
          {s!.rights.VENDOR && can && <Button size="sm" variant="outline" icon={<Handshake className="size-3.5" />} loading={c.busy === "VENDOR"} onClick={() => void c.choose("VENDOR")}>Ask vendors instead</Button>}</div>
      </section>}
      {calc && <RowsTable calc={calc} parts={now.parts} onEdit={adjust ? (r, field) => setEdit({ row: r, field }) : undefined} onCard={can ? pick : undefined} />}
      {can && (all.length > 1 || chosen || calc) && <details className="card group p-5"><summary className="cursor-pointer select-none text-sm font-semibold">Settings of this calculation</summary>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="Rate card" hint="Automatic takes the most fitting card for each line."><Select value={cards["*"] ?? ""} onChange={(e) => change({ cards: e.target.value ? { "*": e.target.value } : {} })}><option value="">Automatic</option>{all.map((x) => <option key={x.id} value={x.id}>{`${x.name} v${x.version}`}</option>)}</Select></Field>
          <Field label="Complexity" hint="Only counts when a rate card has a rule for it."><Select value={plan.complexity ?? ""} onChange={(e) => change({ complexity: (e.target.value || null) as keyof typeof COMPLEXITY | null })}><option value="">Not set</option>{Object.entries(COMPLEXITY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <div className="sm:col-span-2"><ToggleRow checked={!!plan.single} onChange={(v) => change({ single: v })} label="Show the client one price for the whole project" /></div>
        </div></details>}
      {edit && <AdjustDialog row={edit.row} field={edit.field} cur={s!.currency} onClose={() => setEdit(null)} onSave={save} onReset={reset} />}
      {why && <CardsModal part={why} onClose={() => setWhy(null)} onPick={can ? (id) => { pick(why.key, id); setWhy(null); } : undefined} />}
      {asking && <Modal open onClose={() => setAsking(false)} icon={BellRing} title="Ask for a rate card" text={bid.title} footer={<><Button variant="ghost" onClick={() => setAsking(false)}>Cancel</Button><Button loading={busy === "ask"} onClick={() => act("ask", async () => { await post(`/bids/${bid.id}/costing/request-card`, { note }); setAsking(false); setNote(""); }, "Your Admins have been asked")}>Send the request</Button></>}><Field label="Note" optional hint="What is missing is added by itself."><Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} /></Field></Modal>}
    </>
  );
}

/** All cards in use, and what speaks for and against each of them on this line. */
export function CardsModal({ part, onClose, onPick }: { part: Part; onClose: () => void; onPick?: (id: string) => void }) {
  const icon = { match: <Check className="size-3.5 text-(--ok)" />, no: <X className="size-3.5 text-(--bad)" />, missing: <CircleHelp className="size-3.5 text-(--warn)" />, any: <Minus className="size-3.5 muted" /> };
  return (
    <Modal open wide onClose={onClose} title="Rate cards for this line" text={part.label}><ul className="space-y-3">{part.cards.map((x) => (
      <li key={x.id} className={cx("rounded-xl border p-4", part.card === x.id && "border-(--accent)!")}><div className="flex flex-wrap items-center gap-2"><b data-no-translate>{x.name}</b><span className="text-xs muted" data-no-translate>v{x.version}</span><Badge>{SCOPE_LABEL[x.scope as RateCardScope]}</Badge>{part.card === x.id ? <Badge tone="ok">In use</Badge> : x.hasRate ? onPick && <Button size="sm" variant="soft" className="ms-auto" onClick={() => onPick(x.id)}>Use this card</Button> : <Badge tone="warn">{x.fits ? "No rate for this line" : "Does not fit"}</Badge>}</div>
        <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">{x.reasons.filter((r) => r.state !== "any").map((r) => <li key={r.criterion} className="flex items-center gap-1">{icon[r.state]}{r.text}</li>)}</ul></li>))}</ul></Modal>
  );
}
