"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Database, Lock, Pencil, Plus, RotateCcw, Search, Trash2, FileUp, Link2 } from "lucide-react";
import { PLACE_LISTS, countryByCode } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, PageHeader, Skeleton, Tabs, errorText } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { patch } from "@/lib/api";
import { cx, fmtMoney, numLocale } from "@/lib/format";
import { COUNTRY_OPTIONS, One, Pager, useAct, useQuery } from "./ops/bits";
import { OurCatalogue } from "./catalogue/OurCatalogue";
import { MASTER_GROUPS, masterLook } from "./MasterLook";
import { MasterOne, PlaceOne, useMaster, type MasterEntry, type MasterList, CurrencyOne } from "./MasterPick";
import { DeleteDialog, mayPurge } from "./records";

type Found = { total: number; page: number; size: number; items: MasterEntry[] };
/** All closed lists in one place. What is added in a form shows here, and what is added here shows in every form. */
export function MasterData() {
  const { q, set } = useQuery(); const services = q.view === "services";
  return <>{services && <PageHeader title="Master Data" subtitle="Industries, products, services and questions of your bids." />}<div className={services ? "mb-5" : "mb-4"}><Tabs value={services ? "services" : "lists"} onChange={(v) => set({ view: v === "services" ? "services" : null })} tabs={[{ key: "lists", label: "Lists" }, { key: "services", label: "Industries and services" }]} /></div>{services ? <OurCatalogue /> : <Lists />}</>;
}
function Lists() {
  const { data: me } = useMe(); const m = useMaster(); const { q, set } = useQuery(); const { act, busy } = useAct();
  const [find, setFind] = useState(""); const [text, setText] = useState(""); const [removed, setRemoved] = useState(false); const [edit, setEdit] = useState<MasterEntry | null>(null); const [off, setOff] = useState<MasterEntry | null>(null); const [drop, setDrop] = useState<string | null>(null);
  const [dep, setDep] = useState(""); const [country, setCountry] = useState(""); const [state, setState] = useState(""); const [page, setPage] = useState(1); const [asked, setAsked] = useState("");
  const cur: MasterList | undefined = m.list(q.list ?? "") ?? m.data?.lists[0]; const big = !!cur?.big;
  useEffect(() => { const t = setTimeout(() => setAsked(find.trim()), 250); return () => clearTimeout(t); }, [find]);
  const far = useApi<Found>(big ? `/master/${cur.key}/items?${new URLSearchParams({ page: String(page), ...(asked ? { q: asked } : {}), ...(dep ? { department: dep, only: "1" } : {}), ...(country && PLACE_LISTS.includes(cur.key) ? { country } : {}), ...(state && cur.key === "cities" ? { state, only: "1" } : {}), ...(removed ? { removed: "1" } : {}) })}` : null);
  if (m.error && !m.data) return <div className="card p-6 text-sm">{errorText(m.error)}</div>;
  if (!m.data || !cur) return <div className="space-y-4"><Skeleton className="h-16" /><Skeleton className="h-96" /></div>;
  const locked = !!cur.locked; const manage = m.data.canManage && !locked; const mayAdd = m.data.canAdd && !locked;
  const place = PLACE_LISTS.includes(cur.key); const rows = big ? far.data?.items ?? [] : cur.items.filter((x) => x.active !== removed && `${x.value} ${x.note ?? ""} ${x.data.sku ?? ""} ${x.data.utc ?? ""}`.toLowerCase().includes(find.trim().toLowerCase()));
  const again = async () => { await Promise.all([m.mutate(), big ? far.mutate() : null]); };
  const add = () => act("add", async () => { if (await m.add(cur.key, text.trim(), place ? { data: { country, ...(cur.key === "cities" && state ? { state } : {}) } } : big && dep ? { data: { departments: [dep] } } : {})) { setText(""); await again(); } });
  const active = (x: MasterEntry, on: boolean) => act(x.id, async () => { await patch(`/master/${encodeURIComponent(x.id)}`, { active: on }); await again(); }, on ? "Entry restored" : "Entry removed. Records that use it keep it.");
  const products = cur.key === "products"; const look = masterLook(cur.key); const all = m.data.lists.reduce((a, l) => a + l.total, 0);
  const named = new Set(MASTER_GROUPS.flatMap((g) => g.keys)); const groups = MASTER_GROUPS.map((g) => ({ ...g, lists: g.keys.length ? g.keys.flatMap((k) => m.data!.lists.filter((l) => l.key === k)) : m.data!.lists.filter((l) => !named.has(l.key)) }));
  const open = (key: string) => { set({ list: key }); setFind(""); setAsked(""); setText(""); setRemoved(false); setDep(""); setState(""); setPage(1); };
  return (
    <div>
      <PageHeader title="Master Data" subtitle="The lists behind every dropdown. Anything you add here shows in the bid form at once, and the other way round."
        actions={<div className="card flex items-center gap-3 px-4 py-2.5"><Database className="size-5 text-(--accent)" /><span className="text-sm"><b className="tabular-nums">{all.toLocaleString(numLocale())}</b> <span className="muted">entries ready to choose</span></span></div>} />
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-5 lg:grid-cols-[280px_minmax(0,1fr)]">
        <nav aria-label="Lists" className="card scroll-thin flex gap-1 overflow-x-auto p-2 lg:flex-col lg:overflow-visible">{groups.map((g) => (
          <div key={g.title} className="contents lg:block lg:space-y-0.5 lg:pb-2">
            <div className="hidden items-center gap-2 px-3 pb-1 pt-2 text-[0.7rem] font-bold uppercase tracking-wide muted lg:flex"><g.icon className="size-3.5 shrink-0" /><span>{g.title}</span></div>
            {g.lists.map((l) => { const { Icon, tone } = masterLook(l.key); const on = l.key === cur.key; return (
              <button key={l.key} aria-current={on} onClick={() => open(l.key)} style={{ "--pick": tone } as React.CSSProperties} className={cx("flex shrink-0 items-center gap-2.5 rounded-xl px-2.5 py-1.5 text-start text-sm font-semibold transition lg:w-full", on ? "pick-add" : "hover:bg-(--surface-2)")}>
                <span aria-hidden className={cx("grid size-7 shrink-0 place-items-center rounded-lg", on ? "pick-solid" : "pick-tile")}><Icon className="size-4" /></span><span className="whitespace-nowrap lg:min-w-0 lg:flex-1 lg:whitespace-normal lg:leading-tight">{l.label}</span><span className="shrink-0 text-xs tabular-nums muted">{l.total.toLocaleString(numLocale())}</span>
              </button>); })}
          </div>))}</nav>
        <div className="card overflow-hidden" style={{ "--pick": look.tone } as React.CSSProperties}>
          <div className="pick-head flex items-center gap-4 border-b p-5"><span aria-hidden className="pick-solid grid size-12 shrink-0 place-items-center rounded-2xl shadow-lg"><look.Icon className="size-6" /></span><div className="min-w-0 flex-1"><h2 className="text-xl font-extrabold">{cur.label}</h2><p className="text-sm text-(--text) opacity-80">{cur.hint}</p></div><div className="shrink-0 text-end"><div className="text-2xl font-extrabold tabular-nums">{cur.total.toLocaleString(numLocale())}</div><div className="text-xs font-semibold">entries</div></div></div>
          <div className="space-y-3 border-b p-5">
            {mayAdd && !cur.fixed && <form className="flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void add(); }}><Input className="min-w-48 flex-1" aria-label="New entry" placeholder="Type a new entry" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} /><Button type="submit" icon={<Plus className="size-4" />} disabled={!text.trim() || (place && !country)} loading={busy === "add"}>Add new</Button>{canUse(me, "master_import", "edit") && mayAdd && <Link href={`/app/master-data/import?list=${cur.key}`}><Button type="button" variant="outline" icon={<FileUp className="size-4" />}>Import a list</Button></Link>}{place && !country && text.trim() && <p className="w-full text-xs text-(--warn)">Choose the country below first</p>}</form>}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex min-w-48 flex-1 items-center gap-2 rounded-(--radius-sm) border px-3 py-2"><Search className="size-4 shrink-0 muted" /><input aria-label="Search this list" placeholder="Search this list" className="min-w-0 flex-1 bg-transparent text-sm outline-none" value={find} onChange={(e) => { setFind(e.target.value); setPage(1); }} /></div>
              {cur.key === "designations" && <MasterOne className="w-full sm:w-80" list="departments" label="Department" placeholder="All departments" value={dep} onChange={(v) => { setDep(v); setPage(1); }} />}
              {place && <One className="w-full sm:w-60" label="Country" placeholder="All countries" options={COUNTRY_OPTIONS} value={country} onChange={(v) => { setCountry(v); setState(""); setPage(1); }} />}
              {cur.key === "cities" && country && <PlaceOne className="w-full sm:w-60" list="states" label="State or province" placeholder="All states" country={country} value={state} onChange={(v) => { setState(v.state ?? ""); setPage(1); }} />}
              {(cur.removed > 0 || removed) && <Button variant="ghost" onClick={() => { setRemoved(!removed); setPage(1); }}>{removed ? "Show active entries" : `Show removed (${cur.removed})`}</Button>}
            </div></div>
          {big && !far.data ? <div className="p-5"><Skeleton className="h-72" /></div> : !rows.length ? <Empty icon={<look.Icon className="size-7" />} title="Nothing found" text={removed ? "No removed entries." : "Type a name above to add the first entry."} /> : (
            <ul className="scroll-thin grid max-h-[65vh] grid-cols-[minmax(0,1fr)] gap-2 overflow-y-auto p-4 xl:grid-cols-2">{rows.map((x) => <li key={x.id} className="flex items-center gap-3 rounded-xl border py-2 pe-2 ps-3 text-sm transition hover:border-(--pick)">
              <span aria-hidden className="size-2 shrink-0 rounded-full bg-(--pick)" />
              <div className="min-w-0 flex-1"><span className="break-words font-semibold" data-no-translate>{x.value}</span>{products && x.data.sku && <span className="ms-2 font-mono text-xs muted" data-no-translate>{x.data.sku}</span>}{x.moved && <Badge className="ms-2" tone="info">Moved from your records</Badge>}
                {products && x.data.price && <p className="text-xs tabular-nums">{fmtMoney(x.data.price, x.data.currency ?? "USD")}{x.data.unit && <span className="muted" data-no-translate> / {x.data.unit}</span>}</p>}
                {(x.data.aka || x.data.departments?.length) && <p className="truncate text-xs muted" title={[x.data.aka, ...(x.data.departments ?? [])].filter(Boolean).join(", ")} data-no-translate>{[x.data.aka, ...(x.data.departments ?? [])].filter(Boolean).join(", ")}</p>}
                {place && <p className="break-words text-xs muted" data-no-translate>{[x.data.state, countryByCode(x.data.country ?? "")?.name, x.data.timeZone].filter(Boolean).join(" · ")}</p>}{x.data.utc && <p className="text-xs tabular-nums muted" data-no-translate>{x.data.utc}</p>}
                {x.note && <p className="break-words text-xs muted" data-no-translate>{x.note}</p>}</div>
              {manage && !cur.fixed && (x.active ? <span className="flex shrink-0"><Button size="sm" variant="ghost" aria-label={`Edit ${x.value}`} icon={<Pencil className="size-4" />} onClick={() => setEdit(x)} /><Button size="sm" variant="ghost" aria-label={`Remove ${x.value}`} loading={busy === x.id} icon={<Trash2 className="size-4" />} onClick={() => setOff(x)} /></span> : <span className="flex shrink-0 gap-1"><Button size="sm" variant="soft" loading={busy === x.id} icon={<RotateCcw className="size-3.5" />} onClick={() => active(x, true)}>Restore</Button>{mayPurge(me) && <Button size="sm" variant="ghost" className="text-(--bad)!" aria-label={`Delete ${x.value} permanently`} title="Delete permanently" icon={<Trash2 className="size-4" />} onClick={() => setDrop(x.id)} />}</span>)}
            </li>)}</ul>)}
          {big && far.data && far.data.total > 0 && <Pager page={page} pageSize={far.data.size} total={far.data.total} onPage={setPage} />}
          {cur.fixed && <p className="border-t px-5 py-3 text-xs muted">All countries are here already, so nothing has to be added.</p>}
          {locked && <p className="flex items-center gap-2 border-t px-5 py-3 text-xs muted"><Lock className="size-3.5 shrink-0" />This list is kept by SampBidx for your organisation. You can choose from it, but not change it.</p>}
          {!locked && !manage && !cur.fixed && <p className="border-t px-5 py-3 text-xs muted">{mayAdd ? "You can add entries. Renaming and removing them needs full access to Master Data." : "You can read these lists. Adding entries needs edit access to Master Data."}</p>}
        </div>
      </div>
      {drop && <DeleteDialog kind="master" ids={[drop]} onClose={() => setDrop(null)} onDone={() => void again()} />}
      {off && <RemoveEntry x={off} onClose={() => setOff(null)} busy={busy === off.id} onRemove={async () => { await active(off, false); setOff(null); }} />}
      {edit && <EditEntry x={edit} products={products && canUse(me, "view_selling")} onClose={() => setEdit(null)} onSave={(b) => act("save", async () => { await patch(`/master/${encodeURIComponent(edit.id)}`, b); await again(); setEdit(null); }, "Saved")} busy={busy === "save"} />}
    </div>
  );
}

type Usage = { companies: number; bids: number; known: boolean };
/** Tells how many records use an entry, so that nobody changes it by accident. */
function UsedBy({ u }: { u?: Usage }) {
  if (!u) return <Skeleton className="h-11" />;
  const n = u.companies + u.bids; if (!u.known && !n) return null;
  return <p role="status" className={cx("flex items-start gap-2.5 rounded-xl border p-3 text-sm", n > 0 && "border-(--warn)!")}><Link2 className={cx("mt-0.5 size-4 shrink-0", n ? "text-(--warn)" : "text-(--ok)")} />{n ? <span><b className="tabular-nums">{n.toLocaleString(numLocale())}</b> <span>records use this entry now.</span> <span className="muted tabular-nums">{[u.companies && `Clients and vendors: ${u.companies}`, u.bids && `Bids: ${u.bids}`].filter(Boolean).join(", ")}</span></span> : <span>No record uses this entry.</span>}</p>;
}
function RemoveEntry({ x, onClose, onRemove, busy }: { x: MasterEntry; onClose: () => void; onRemove: () => void; busy: boolean }) {
  const u = useApi<Usage>(`/master/usage/${encodeURIComponent(x.id)}`);
  return <Modal open onClose={onClose} title="Remove entry" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant="danger" loading={busy} disabled={!u.data && !u.error} onClick={onRemove}>Remove from the lists</Button></>}>
    <div className="space-y-4"><p className="text-lg font-extrabold break-words" data-no-translate>{x.value}</p><UsedBy u={u.error ? { companies: 0, bids: 0, known: false } : u.data} /><p className="text-sm muted">It can no longer be chosen in any form. Records that use it keep it, and you can restore it at any time under Show removed.</p></div>
  </Modal>;
}

function EditEntry({ x, products, onClose, onSave, busy }: { x: MasterEntry; products: boolean; onClose: () => void; onSave: (b: object) => void; busy: boolean }) {
  const [f, setF] = useState({ value: x.value, note: x.note ?? "", sku: x.data.sku ?? "", unit: x.data.unit ?? "", price: x.data.price ?? "", currency: x.data.currency ?? "USD" });
  const u = useApi<Usage>(`/master/usage/${encodeURIComponent(x.id)}`);
  return (
    <Modal open onClose={onClose} title="Edit entry" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button disabled={!f.value.trim()} loading={busy} onClick={() => onSave({ value: f.value, note: f.note || null, ...(products ? { data: { sku: f.sku, unit: f.unit, price: f.price, currency: f.currency } } : {}) })}>Save</Button></>}>
      <div className="space-y-4"><UsedBy u={u.data} />
        <Field required label="Name" hint="Records that already use the old name keep it."><Input value={f.value} onChange={(e) => setF({ ...f, value: e.target.value })} /></Field><Field label="Note"><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        {products && <div className="grid gap-4 sm:grid-cols-2"><Field label="SKU"><Input value={f.sku} onChange={(e) => setF({ ...f, sku: e.target.value })} /></Field><Field label="Unit"><Input value={f.unit} placeholder="project, hour, page" onChange={(e) => setF({ ...f, unit: e.target.value })} /></Field><Field label="Selling price"><Input inputMode="decimal" value={f.price} onChange={(e) => setF({ ...f, price: e.target.value.replace(/[^\d.]/g, "") })} /></Field><Field label="Currency"><CurrencyOne value={f.currency} onChange={(v) => setF({ ...f, currency: v })} /></Field></div>}</div>
    </Modal>
  );
}
