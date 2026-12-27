"use client";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Globe2, History, Lock, Pencil, Plus, Power, Search, Share2, Trash2, UploadCloud } from "lucide-react";
import { CATALOGUE_FIELD_TYPES, CATALOGUE_KINDS, SHARED_ONE_BY_ONE, type CatalogueKind } from "@sampbidx/core";
import { Badge, Button, Empty, Modal, Select, Skeleton } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { api, patch, post } from "@/lib/api";
import { cx, fmtDateTime } from "@/lib/format";
import { One, Pager, useAct, useQuery } from "../../features/ops/bits";
import { EntryIcon } from "../../features/catalogue/look";
import { EntryEditor } from "./EntryEditor";
import { ShareChoice } from "./ShareChoice";
import type { All, Entry, Share } from "./types";

const KINDS: CatalogueKind[] = ["INDUSTRY", "PRODUCT", "SERVICE", "CATEGORY", "FIELD"]; const SIZE = 40;
export const ofIndustry = (e: Entry, k: string) => !k || (e.kind === "INDUSTRY" ? e.key === k : e.industryKeys.includes(k) || (e.kind === "FIELD" && !e.industryKeys.length));

export function Entries({ all, again }: { all: All; again: () => Promise<unknown> | unknown }) {
  const { q, set } = useQuery(); const kind = (KINDS.includes(q.kind as CatalogueKind) ? q.kind : "INDUSTRY") as CatalogueKind; const { act, busy } = useAct();
  const [find, setFind] = useState(""); const [state, setState] = useState(""); const [page, setPage] = useState(1); const industry = q.industry ?? "";
  const [edit, setEdit] = useState<Entry | "new" | null>(null); const [share, setShare] = useState<Entry | null>(null); const [info, setInfo] = useState<Entry | null>(null); const [drop, setDrop] = useState<Entry | null>(null);
  const names = useMemo(() => new Map(all.entries.map((e) => [e.key, e.name])), [all.entries]); const industries = all.entries.filter((e) => e.kind === "INDUSTRY");
  const list = all.entries.filter((e) => e.kind === kind && ofIndustry(e, kind === "INDUSTRY" ? "" : industry) && (!state || (state === "off" ? !e.active : state === "own" ? !!e.owner : state === "none" ? !e.sharedWith : e.active)) && (!find.trim() || `${e.name} ${e.description ?? ""} ${e.data.aka ?? ""} ${e.owner ?? ""}`.toLowerCase().includes(find.trim().toLowerCase())));
  const last = Math.max(1, Math.ceil(list.length / SIZE)); const at = Math.min(page, last); const rows = list.slice((at - 1) * SIZE, at * SIZE); const word = CATALOGUE_KINDS[kind];
  const move = (e: Entry, by: number) => { const i = list.indexOf(e), other = list[i + by]; if (other) void act(e.key, async () => { await post("/console/catalogue/order", { keys: by < 0 ? [e.key, other.key] : [other.key, e.key] }); await again(); }); };
  const turn = (e: Entry) => act(e.key, async () => { await patch(`/console/catalogue/entries/${e.key}`, { active: !e.active }); await again(); }, e.active ? "Switched off for every client. Existing bids keep it." : "Switched on");
  return (
    <div className="space-y-4">
      <div className="card space-y-3 p-4">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Kind">{KINDS.map((k) => <button key={k} type="button" className="cat-chip" aria-pressed={k === kind} onClick={() => { set({ kind: k }); setPage(1); }}><span>{CATALOGUE_KINDS[k].many}</span><span className="tabular-nums muted">{all.entries.filter((e) => e.kind === k).length}</span></button>)}</div>
        <div className="flex flex-wrap items-center gap-2"><div className="relative min-w-52 flex-1"><Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><input type="search" className="inp ps-9!" aria-label="Search the catalogue" placeholder="Search the catalogue" value={find} onChange={(e) => { setFind(e.target.value); setPage(1); }} /></div>
          {kind !== "INDUSTRY" && <One className="w-full sm:w-64" label="Industry" placeholder="All industries" options={industries.map((e) => ({ value: e.key, label: e.name }))} value={industry} onChange={(v) => { set({ industry: v || null }); setPage(1); }} />}
          <Select aria-label="Status" className="w-full sm:w-48" value={state} onChange={(e) => { setState(e.target.value); setPage(1); }}><option value="">Every status</option><option value="on">Active</option><option value="off">Inactive</option><option value="none">Shared with nobody</option><option value="own">Added by clients</option></Select>
          <Button icon={<Plus className="size-4" />} onClick={() => setEdit("new")}>{`Add ${word.one.toLowerCase()}`}</Button></div>
        {kind === "FIELD" && <p className="text-xs muted">Country, audience, methodology, sample size, length of interview, incidence and timeline of market research are part of the bid form itself, because prices are calculated from them.</p>}
      </div>
      {!rows.length ? <div className="card"><Empty icon={<Search className="size-7" />} title="Nothing found" text="Try another word or filter, or add a new entry." /></div> : <ul className="grid gap-2.5">{rows.map((e, i) => {
        const look = e.data.icon || e.data.logo ? e : all.entries.find((x) => x.kind === "INDUSTRY" && x.key === e.industryKeys[0]); const subs = e.kind === "SERVICE" ? all.entries.filter((x) => x.parentKey === e.key).length : 0;
        return (
          <li key={e.key} className="cat-card flex-col! gap-3! p-3.5! lg:flex-row! lg:items-center" data-off={!e.active} style={{ "--tone": look?.data.accent } as React.CSSProperties}>
            <div className="flex min-w-0 flex-1 items-start gap-3"><EntryIcon e={look ?? e} size={42} /><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-1.5"><b className="break-words" data-no-translate={e.owner ? true : undefined}>{e.name}</b>{!e.active && <Badge tone="bad">Inactive</Badge>}{e.locked && <Badge tone="info"><Lock className="size-3" />Locked</Badge>}{e.owner && <Badge tone="warn"><span>Added by</span>&nbsp;<span data-no-translate>{e.owner}</span></Badge>}{e.kind === "FIELD" && e.data.type && <Badge>{CATALOGUE_FIELD_TYPES[e.data.type]}</Badge>}{e.kind === "FIELD" && e.data.required && <Badge tone="accent">Mandatory</Badge>}</div>
              <p className="mt-0.5 line-clamp-2 text-xs muted">{e.description || e.data.hint || (e.kind === "PRODUCT" ? "No description yet" : "")}</p>
              {e.kind !== "INDUSTRY" && <p className="mt-0.5 break-words text-xs muted">{e.industryKeys.map((k) => names.get(k) ?? k).join(", ") || <span>Every industry</span>}{e.categoryKey && <> · {names.get(e.categoryKey)}</>}{e.serviceKeys.length > 0 && <> · {e.serviceKeys.map((k) => names.get(k) ?? k).join(", ")}</>}{subs > 0 && <> · <span>{subs} sub-services</span></>}</p>}</div></div>
            <div className="flex w-full flex-wrap items-center gap-1 lg:w-auto lg:justify-end">
              <button type="button" className="cat-chip me-1" onClick={() => (SHARED_ONE_BY_ONE.includes(e.kind) && !e.owner ? setShare(e) : setInfo(e))} title="Clients that can use it now"><Share2 className="size-3.5" /><span className="tabular-nums">{e.sharedWith} / {all.clients.length}</span></button>
              <Icon label={`Move ${e.name} up`} disabled={!i && at === 1} onClick={() => move(e, -1)}><ArrowUp className="size-4" /></Icon><Icon label={`Move ${e.name} down`} disabled={list.indexOf(e) === list.length - 1} onClick={() => move(e, 1)}><ArrowDown className="size-4" /></Icon>
              <Icon label={`Edit ${e.name}`} onClick={() => setEdit(e)}><Pencil className="size-4" /></Icon><Icon label={`Usage and history of ${e.name}`} onClick={() => setInfo(e)}><History className="size-4" /></Icon>
              {e.owner && <Icon label={`Take ${e.name} into the global catalogue`} onClick={() => void act(e.key, async () => { await post(`/console/catalogue/entries/${e.key}/publish`); await again(); }, "Now part of the global catalogue. Share it when you want to.")}><UploadCloud className="size-4" /></Icon>}
              <Icon label={`${e.active ? "Deactivate" : "Reactivate"} ${e.name}`} disabled={busy === e.key || e.locked} onClick={() => void turn(e)} className={e.active ? "text-(--ok)" : "text-(--bad)"}><Power className="size-4" /></Icon><Icon label={`Delete ${e.name}`} disabled={e.locked} className="text-(--bad)" onClick={() => setDrop(e)}><Trash2 className="size-4" /></Icon></div>
          </li>);
      })}</ul>}
      {list.length > SIZE && <div className="card"><Pager page={at} pageSize={SIZE} total={list.length} onPage={setPage} /></div>}
      {edit && <EntryEditor key={edit === "new" ? "new" : edit.key} kind={kind} entry={edit === "new" ? null : edit} all={all} industry={industry} onClose={() => setEdit(null)} again={again} onDone={async () => { await again(); setEdit(null); }} />}
      {share && <ShareModal e={share} all={all} onClose={() => setShare(null)} again={again} />}
      {info && <InfoModal e={info} onClose={() => setInfo(null)} />}
      {drop && <Modal open onClose={() => setDrop(null)} title={`Delete ${drop.name}?`} footer={<><Button variant="ghost" onClick={() => setDrop(null)}>Cancel</Button><Button variant="danger" loading={busy === "drop"} onClick={async () => { if (await act("drop", async () => { await api(`/console/catalogue/entries/${drop.key}`, { method: "DELETE" }); await again(); }, "Deleted")) setDrop(null); }}>Delete</Button></>}><p className="text-sm">Only entries that no bid, rate card or other entry uses can be deleted. To take something away that is in use, deactivate it: existing bids then keep it.</p></Modal>}
    </div>);
}
function Icon({ label, onClick, disabled, children, className }: { label: string; onClick: () => void; disabled?: boolean; children: React.ReactNode; className?: string }) { return <button type="button" aria-label={label} title={label} disabled={disabled} onClick={onClick} className={cx("grid size-9 place-items-center rounded-lg hover:bg-(--surface-2) focus-visible:outline-2 focus-visible:outline-(--accent) disabled:opacity-35", className)}>{children}</button>; }

function ShareModal({ e, all, onClose, again }: { e: Entry; all: All; onClose: () => void; again: () => unknown }) {
  const { act, busy } = useAct(); const [s, setS] = useState<Share>({ mode: "clients", clients: [] }); const { data } = useApi<{ clients: { id: string; name: string }[] }>(`/console/catalogue/entries/${e.key}/info`);
  return <Modal open onClose={onClose} title={`Share ${e.name}`} text="Sharing adds clients. To take it away from one client, use “Sharing with clients”." footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy === "share"} disabled={s.mode === "none" || (s.mode === "clients" && !s.clients.length)} onClick={async () => { if (await act("share", async () => { await post(`/console/catalogue/entries/${e.key}/share`, s); await again(); }, "Shared")) onClose(); }}>Share now</Button></>}>
    <div className="space-y-4"><div className="text-sm"><span className="font-semibold">Can use it now:</span> {!data ? "…" : data.clients.length ? <span data-no-translate>{data.clients.map((c) => c.name).join(", ")}</span> : <span className="muted">Nobody</span>}</div><ShareChoice kind={e.kind} value={s} onChange={setS} clients={all.clients} /></div></Modal>;
}

type Info = { bids: number; clients: { id: string; name: string }[]; history: { id: string; at: string; action: string; actorName: string | null; before: Record<string, unknown> | null; after: Record<string, unknown> | null }[] };
const DID: Record<string, string> = { added: "Added", changed: "Changed", switched_on: "Reactivated", switched_off: "Deactivated", shared: "Shared", ordered: "Put in another order", published: "Taken into the global catalogue" };
const WHAT: Record<string, string> = { name: "Name", description: "Description", active: "Active", locked: "Locked", industryKeys: "Industries", categoryKey: "Category", serviceKeys: "Services", productKeys: "Products", data: "Settings" };
function InfoModal({ e, onClose }: { e: Entry; onClose: () => void }) {
  const { data } = useApi<Info>(`/console/catalogue/entries/${e.key}/info`);
  return <Modal open wide onClose={onClose} title={e.name} text="Where it is used and who changed what">{!data ? <Skeleton className="h-60" /> : <div className="space-y-5 text-sm">
    <dl className="grid grid-cols-2 gap-3 sm:grid-cols-4">{[["Bids with it", data.bids], ["Clients", data.clients.length], ["Version", e.version], ["Internal name", e.key]].map(([k, v]) => <div key={k} className="min-w-0 rounded-xl border p-3"><dt className="text-xs muted">{k}</dt><dd className="break-all font-bold" data-no-translate>{v}</dd></div>)}</dl>
    <div><b className="mb-1 flex items-center gap-1.5"><Globe2 className="size-4" />Clients that can use it now</b><p className="muted" data-no-translate>{data.clients.map((c) => c.name).join(", ") || "–"}</p></div>
    <div><b className="mb-2 block">History</b>{!data.history.length ? <p className="muted">Unchanged since it was added.</p> : <ol className="space-y-2">{data.history.map((h) => { const changed = h.before && h.after ? Object.keys(h.after).filter((k) => JSON.stringify(h.before![k]) !== JSON.stringify(h.after![k])) : []; return <li key={h.id} className="rounded-xl border p-3"><div className="flex flex-wrap justify-between gap-2"><b>{DID[h.action.replace("platform.catalogue_", "")] ?? "Changed"}</b><span className="text-xs muted">{h.actorName} · {fmtDateTime(h.at)}</span></div>{changed.length > 0 && <ul className="mt-1 text-xs muted">{changed.map((k) => <li key={k} className="break-words"><span>{WHAT[k] ?? k}</span>{["name", "description"].includes(k) && <span data-no-translate>: {String(h.before![k] ?? "–")} → {String(h.after![k] ?? "–")}</span>}</li>)}</ul>}</li>; })}</ol>}</div></div>}</Modal>;
}
