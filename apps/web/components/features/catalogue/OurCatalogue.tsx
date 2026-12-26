"use client";
import { useMemo, useState } from "react";
import { ChevronDown, Lock, Pencil, Plus, Search, SearchX, Trash2 } from "lucide-react";
import type { CatalogueKind, EnabledEntry } from "@sampbidx/core";
import { CATALOGUE_FIELD_TYPES } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, Skeleton, Textarea, Toggle, errorText } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { api, patch } from "@/lib/api";
import { cx } from "@/lib/format";
import { useAct } from "../ops/bits";
import { AddService } from "./AddService";
import { EntryIcon, useCatalogue, type Catalogue } from "./look";

/**
 * Industries, products, services and fields of this organisation. A Super Admin can switch off what nobody here needs and look after own services.
 * What was not shared is not listed, because the server does not send it.
 */
export function OurCatalogue() {
  const mine = useCatalogue(); const manage = !!mine.data?.canManage; const all = useApi<Pick<Catalogue, "entries">>(manage ? "/catalogue/manage" : null); const { act, busy } = useAct();
  const [open, setOpen] = useState<string | null>(null); const [find, setFind] = useState(""); const [add, setAdd] = useState<string | null>(null); const [edit, setEdit] = useState<EnabledEntry | null>(null); const [drop, setDrop] = useState<EnabledEntry | null>(null); const [f, setF] = useState({ name: "", description: "" });
  const entries = useMemo(() => (manage ? all.data?.entries : mine.data?.entries) ?? [], [manage, all.data, mine.data]); const q = find.trim().toLowerCase(); const error = mine.error ?? all.error;
  if (error) return <div className="card p-6 text-sm">{errorText(error)}</div>; if (!mine.data || (manage && !all.data)) return <div className="space-y-3">{[1, 2, 3].map((i) => <Skeleton key={i} className="h-20" />)}</div>;
  const again = async () => { await Promise.all([mine.mutate(), all.mutate()]); }; const industries = entries.filter((e) => e.kind === "INDUSTRY"); const hit = (e: EnabledEntry) => !q || e.name.toLowerCase().includes(q);
  const turn = (e: EnabledEntry, on: boolean) => act(e.key, async () => { await patch(`/catalogue/${encodeURIComponent(e.key)}`, { on }); await again(); }, on ? "Switched on" : "Switched off here. Existing bids keep it.");
  const line = (e: EnabledEntry) => <li key={e.key} className={cx("flex min-w-0 items-center gap-2 rounded-xl border px-3 py-2 text-sm", e.clientOff && "opacity-70")}><div className="min-w-0 flex-1"><span className="break-words font-semibold" data-no-translate={e.own ? true : undefined}>{e.name}</span>{e.own && <Badge className="ms-2" tone="info">Own</Badge>}{e.kind === "FIELD" && e.data.type && <span className="block text-xs muted">{CATALOGUE_FIELD_TYPES[e.data.type]}{e.data.required && <>, <span>mandatory</span></>}</span>}</div>
    {e.own && manage && <><button type="button" aria-label={`Edit ${e.name}`} className="rounded-lg p-1.5 hover:bg-(--surface-2)" onClick={() => { setF({ name: e.name, description: e.description ?? "" }); setEdit(e); }}><Pencil className="size-4" /></button><button type="button" aria-label={`Delete ${e.name}`} className="rounded-lg p-1.5 text-(--bad) hover:bg-(--surface-2)" onClick={() => setDrop(e)}><Trash2 className="size-4" /></button></>}
    {e.locked ? <span title="Locked by SampBidx" aria-label="Locked by SampBidx" role="img"><Lock className="size-4 muted" /></span> : manage && <Toggle label={e.name} checked={!e.clientOff} disabled={!!busy} onChange={(on) => void turn(e, on)} />}</li>;
  return (
    <div className="cat space-y-3">
      <div className="card flex flex-wrap items-center gap-3 p-4"><p className="min-w-0 flex-1 basis-64 text-sm muted">{manage ? "This is what your organisation may use. Switch off what you do not sell; it then disappears from new bids." : "This is what your organisation can use in bids."}</p><div className="relative w-full sm:w-72"><Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><input type="search" className="inp ps-9!" aria-label="Search industries and services" placeholder="Search industries and services" value={find} onChange={(e) => setFind(e.target.value)} /></div>{mine.data.canAdd && industries.length > 0 && <Button icon={<Plus className="size-4" />} onClick={() => setAdd(open ?? industries[0].key)}>Add New Service</Button>}</div>
      {!industries.length ? <div className="card"><Empty icon={<Lock className="size-7" />} title="No industry is available yet" text="Your organisation has not been given an industry. Ask the SampBidx team to switch one on." /></div> : industries.map((i) => {
        const of = (k: CatalogueKind) => entries.filter((e) => e.kind === k && e.industryKeys.includes(i.key) && (hit(e) || hit(i))); const parts = [["Products", of("PRODUCT")], ["Services", of("SERVICE")], ["Fields", of("FIELD")]] as const; if (q && !hit(i) && !parts.some(([, l]) => l.length)) return null; const show = open === i.key || !!q;
        return <section key={i.key} aria-label={i.name} className="cat-panel overflow-hidden" style={{ "--tone": i.data.accent } as React.CSSProperties}><div className="flex items-center gap-3 p-3.5"><EntryIcon e={i} size={42} /><button type="button" aria-expanded={show} className="flex min-w-0 flex-1 items-center gap-2 text-start" onClick={() => setOpen(open === i.key ? null : i.key)}><span className="min-w-0 flex-1"><b className="block break-words">{i.name}</b><span className="text-xs muted">{of("SERVICE").filter((e) => !e.clientOff).length} services</span></span><ChevronDown className={cx("size-4 shrink-0 transition-transform", show && "rotate-180")} /></button>{i.locked ? <Lock aria-label="Locked by SampBidx" className="size-4 muted" /> : manage && <Toggle label={i.name} checked={!i.clientOff} disabled={!!busy} onChange={(on) => void turn(i, on)} />}</div>
          {show && <div className="space-y-4 border-t p-4">{parts.map(([title, l]) => l.length > 0 && <div key={title}><h3 className="mb-2 text-sm font-bold">{title}</h3><ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3">{l.map(line)}</ul></div>)}</div>}</section>;
      })}
      {q && !entries.some((e) => ["INDUSTRY", "PRODUCT", "SERVICE", "FIELD"].includes(e.kind) && hit(e)) && <div className="card"><Empty icon={<SearchX className="size-6" />} title="Nothing found" text="Try another word, or clear the search." /></div>}
      {add && <AddService industryKey={add} productKeys={[]} entries={mine.data.entries} onClose={() => setAdd(null)} onDone={async () => { await again(); setAdd(null); }} />}
      {edit && <Modal open onClose={() => setEdit(null)} title="Edit entry" footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button loading={busy === "edit"} disabled={f.name.trim().length < 2} onClick={async () => { if (await act("edit", async () => { await patch(`/catalogue/${encodeURIComponent(edit.key)}`, { name: f.name, description: f.description || null, confirm: true }); await again(); }, "Saved")) setEdit(null); }}>Save</Button></>}><div className="space-y-4"><Field required label="Name" hint="Bids that exist keep the old name."><Input maxLength={160} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field><Field label="Description"><Textarea className="min-h-20" maxLength={1000} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div></Modal>}
      {drop && <Modal open onClose={() => setDrop(null)} title={`Delete ${drop.name}?`} footer={<><Button variant="ghost" onClick={() => setDrop(null)}>Cancel</Button><Button variant="danger" loading={busy === "drop"} onClick={async () => { if (await act("drop", async () => { await api(`/catalogue/${encodeURIComponent(drop.key)}`, { method: "DELETE" }); await again(); }, "Deleted")) setDrop(null); }}>Delete</Button></>}><p className="text-sm">Only what no bid and no rate card uses can be deleted. Otherwise switch it off.</p></Modal>}
    </div>);
}
