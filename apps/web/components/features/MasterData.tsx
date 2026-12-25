"use client";
import { useState } from "react";
import { Database, Pencil, Plus, RotateCcw, Search, Trash2 } from "lucide-react";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Skeleton, errorText } from "@/components/ui";
import { canUse, useMe } from "@/lib/hooks";
import { patch } from "@/lib/api";
import { cx, fmtMoney } from "@/lib/format";
import { One, opts, useAct, useQuery } from "./ops/bits";
import { CURRENCIES } from "./bids/ClientPick";
import { useMaster, type MasterEntry, type MasterList } from "./MasterPick";

/** All closed lists in one place. What is added in a form shows here, and what is added here shows in every form. */
export function MasterData() {
  const { data: me } = useMe(); const m = useMaster(); const { q, set } = useQuery(); const { act, busy } = useAct();
  const [find, setFind] = useState(""); const [text, setText] = useState(""); const [removed, setRemoved] = useState(false); const [edit, setEdit] = useState<MasterEntry | null>(null);
  if (m.error && !m.data) return <div className="card p-6 text-sm">{errorText(m.error)}</div>;
  if (!m.data) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-96" /></div>;
  const cur: MasterList = m.list(q.list ?? "") ?? m.data.lists[0]; const manage = m.data.canManage; const mayAdd = ["bids", "rfqs", "clients", "vendors"].some((k) => canUse(me, k, "edit"));
  const inactive = cur.items.filter((x) => !x.active).length;
  const rows = cur.items.filter((x) => x.active !== removed && `${x.value} ${x.note ?? ""} ${x.data.sku ?? ""}`.toLowerCase().includes(find.trim().toLowerCase()));
  const add = () => act("add", async () => { if (await m.add(cur.key, text.trim())) setText(""); });
  const active = (x: MasterEntry, on: boolean) => act(x.id, async () => { await patch(`/master/${x.id}`, { active: on }); await m.mutate(); }, on ? "Entry restored" : "Entry removed. Records that use it keep it.");
  const products = cur.key === "products";
  return (
    <div>
      <PageHeader title="Master Data" subtitle="The lists behind every dropdown. Anything you add here shows in the bid form at once, and the other way round." />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[260px_minmax(0,1fr)]">
        <nav aria-label="Lists" className="card flex h-fit gap-1 overflow-x-auto p-2 lg:flex-col">{m.data.lists.map((l) => <button key={l.key} aria-current={l.key === cur.key} onClick={() => { set({ list: l.key }); setFind(""); setRemoved(false); }} className={cx("flex shrink-0 items-center justify-between gap-3 rounded-xl px-3 py-2 text-start text-sm font-semibold", l.key === cur.key ? "bg-(--surface-2) text-(--accent)" : "muted hover:text-(--text)")}><span>{l.label}</span><Badge tone={l.key === cur.key ? "accent" : "neutral"}>{l.items.filter((x) => x.active).length}</Badge></button>)}</nav>
        <div className="card overflow-hidden">
          <div className="space-y-4 border-b p-5"><div><h2 className="text-lg font-bold">{cur.label}</h2><p className="text-sm muted">{cur.hint}</p></div>
            <div className="flex flex-wrap items-center gap-2">
              {mayAdd && <form className="flex min-w-64 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void add(); }}><Input aria-label="New entry" placeholder="Type a new entry" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} /><Button type="submit" icon={<Plus className="size-4" />} disabled={!text.trim()} loading={busy === "add"}>Add</Button></form>}
              <div className="flex min-w-48 flex-1 items-center gap-2 rounded-(--radius-sm) border px-3 py-2 sm:max-w-64"><Search className="size-4 muted" /><input aria-label="Search this list" placeholder="Search this list" className="min-w-0 flex-1 bg-transparent text-sm outline-none" value={find} onChange={(e) => setFind(e.target.value)} /></div>
              {(inactive > 0 || removed) && <Button variant="ghost" onClick={() => setRemoved(!removed)}>{removed ? "Show active entries" : `Show removed (${inactive})`}</Button>}
            </div></div>
          {!rows.length ? <Empty icon={<Database className="size-7" />} title="Nothing found" text={removed ? "No removed entries." : "Type a name above to add the first entry."} /> : (
            <ul className="scroll-thin max-h-[65vh] divide-y overflow-y-auto">{rows.map((x) => <li key={x.id} className="flex flex-wrap items-center gap-3 px-5 py-2.5 text-sm">
              <div className="min-w-0 flex-1"><span className="font-semibold" data-no-translate>{x.value}</span>{products && x.data.sku && <span className="ms-2 font-mono text-xs muted" data-no-translate>{x.data.sku}</span>}{x.moved && <Badge className="ms-2" tone="info">Moved from your records</Badge>}{x.note && <p className="text-xs muted" data-no-translate>{x.note}</p>}</div>
              {products && x.data.price && <span className="tabular-nums">{fmtMoney(x.data.price, x.data.currency ?? "USD")}{x.data.unit && <span className="text-xs muted" data-no-translate> / {x.data.unit}</span>}</span>}
              {manage && (x.active ? <span className="flex"><Button size="sm" variant="ghost" aria-label={`Edit ${x.value}`} icon={<Pencil className="size-4" />} onClick={() => setEdit(x)} /><Button size="sm" variant="ghost" aria-label={`Remove ${x.value}`} loading={busy === x.id} icon={<Trash2 className="size-4" />} onClick={() => active(x, false)} /></span> : <Button size="sm" variant="soft" loading={busy === x.id} icon={<RotateCcw className="size-3.5" />} onClick={() => active(x, true)}>Restore</Button>)}
            </li>)}</ul>)}
          {!manage && <p className="border-t px-5 py-3 text-xs muted">You can add entries. Admins and Super Admins rename and remove them.</p>}
        </div>
      </div>
      {edit && <EditEntry x={edit} products={products && canUse(me, "view_selling")} onClose={() => setEdit(null)} onSave={(b) => act("save", async () => { await patch(`/master/${edit.id}`, b); await m.mutate(); setEdit(null); }, "Saved")} busy={busy === "save"} />}
    </div>
  );
}

function EditEntry({ x, products, onClose, onSave, busy }: { x: MasterEntry; products: boolean; onClose: () => void; onSave: (b: object) => void; busy: boolean }) {
  const [f, setF] = useState({ value: x.value, note: x.note ?? "", sku: x.data.sku ?? "", unit: x.data.unit ?? "", price: x.data.price ?? "", currency: x.data.currency ?? "USD" });
  return (
    <Modal open onClose={onClose} title="Edit entry" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!f.value.trim()} loading={busy} onClick={() => onSave({ value: f.value, note: f.note || null, ...(products ? { data: { sku: f.sku, unit: f.unit, price: f.price, currency: f.currency } } : {}) })}>Save</Button></>}>
      <div className="space-y-4"><Field label="Name" hint="Bids and clients that already use the old name keep it."><Input value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field><Field label="Note"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        {products && <div className="grid gap-4 sm:grid-cols-2"><Field label="SKU"><Input value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value })} /></Field><Field label="Unit"><Input value={f.unit} placeholder="project, hour, page" onChange={(e) => setF({ ...f, unit: e.target.value })} /></Field><Field label="Selling price"><Input inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value.replace(/[^\d.]/g, "") })} /></Field><Field label="Currency"><One label="Currency" clearable={false} options={opts([...new Set([...CURRENCIES, f.currency])])} value={f.currency} onChange={(v) => setF({ ...f, currency: v })} /></Field></div>}</div>
    </Modal>
  );
}
