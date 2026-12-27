"use client";
import { useEffect, useState } from "react";
import { ArchiveRestore, Download, Eye, ListPlus, Pencil, Plus, Search, Trash2, UserSearch } from "lucide-react";
import type { CustomRecord, CustomType, Effect, RoleLevel } from "@sampbidx/core";
import { Badge, Button, Empty, Field, Input, Modal, Select, Skeleton, Textarea, ToggleRow, errorText, useToast } from "@/components/ui";
import { Pager } from "@/components/features/ops/bits";
import { patch, post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtDateTime } from "@/lib/format";
import { EffectText, KIND, ROLES, SCOPE, StateBadge, at, useChange, useControlRefresh, type Entry, type Rule, type Scope, type Shown } from "./kit";
import { HistoryList, WHAT } from "./Detail";

/** Runs one request, tells how it went and reads everything again. */
function useDo() {
  const toast = useToast(); const refresh = useControlRefresh(); const [busy, setBusy] = useState(false);
  return { busy, run: async (f: () => Promise<unknown>, text: string) => { setBusy(true); try { await f(); await refresh(); toast({ tone: "ok", text }); return true; } catch (e) { toast({ tone: "bad", text: errorText(e) }); return false; } finally { setBusy(false); } } };
}
const useLater = (v: string) => { const [x, setX] = useState(v); useEffect(() => { const t = setTimeout(() => setX(v.trim()), 250); return () => clearTimeout(t); }, [v]); return x; };

/* ---------- Everything that differs ---------- */
export function Rules({ open }: { open: (key: string) => void }) {
  const { data, error } = useApi<Rule[]>("/console/control/rules"); const { change, busy } = useChange(); const [q, setQ] = useState(""); const [scope, setScope] = useState("");
  if (error) return <div className="card p-6 text-sm text-(--bad)">{errorText(error)}</div>; if (!data) return <Skeleton className="h-60" />;
  const list = data.filter((r) => (!scope || r.scope === scope) && `${r.name} ${r.tenantName ?? ""} ${r.targetName ?? ""} ${r.by ?? ""}`.toLowerCase().includes(q.trim().toLowerCase()));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2"><Input aria-label="Search settings" placeholder="Part, company or person" className="min-w-56 flex-1" value={q} onChange={(e) => setQ(e.target.value)} /><Select aria-label="For" className="w-48" value={scope} onChange={(e) => setScope(e.target.value)}><option value="">For anybody</option>{Object.entries(SCOPE).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></div>
      {!list.length ? <div className="card"><Empty title={data.length ? "Nothing found" : "Nothing is restricted"} text={data.length ? "Try another word." : "Everything works the way it was built and the plans say."} /></div> : <ul className="card divide-y">{list.map((r) => { const { Icon } = KIND[r.kind as keyof typeof KIND] ?? KIND.item; return (
        <li key={r.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
          <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-xl border bg-(--surface-2) text-(--accent-3)"><Icon className="size-4" /></span>
          <button type="button" className="min-w-48 flex-1 text-start" onClick={() => !r.node.startsWith("item:") && open(r.node)}><b>{r.name}</b><span className="block text-xs muted"><span>{SCOPE[r.scope]}</span>{(r.tenantName || r.targetName) && <span data-no-translate>: {[r.tenantName, r.targetName].filter(Boolean).join(", ")}</span>}{r.by && <span data-no-translate> · {r.by}</span>}{r.at && <span data-no-translate> · {fmtDateTime(r.at)}</span>}</span></button>
          <EffectText effect={r.effect} />{r.until && <Badge tone="warn"><span>Until</span> <span data-no-translate>{fmtDateTime(r.until)}</span></Badge>}{!r.active && <Badge>Not yet</Badge>}{!r.strict && <Badge tone="info">Can be opened below</Badge>}
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => void change([{ node: r.node, scope: r.scope, tenantId: r.tenantId, target: r.target, effect: null }])}>Remove</Button>
        </li>); })}</ul>}
    </div>
  );
}

/* ---------- Who changed what ---------- */
export function HistoryTab({ open }: { open: (key: string) => void }) {
  const [q, setQ] = useState(""); const [kind, setKind] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState(""); const [page, setPage] = useState(1); const asked = useLater(q); useEffect(() => { setPage(1); }, [asked, kind, from, to]);
  const p = new URLSearchParams({ ...(asked ? { q: asked } : {}), ...(kind ? { kind } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) }); const { data, error } = useApi<{ total: number; size: number; items: Entry[] }>(`/console/control/history?${p}&page=${page}`);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-2"><Input aria-label="Search the history" placeholder="Part, company, person or reason" className="min-w-56 flex-1" value={q} onChange={(e) => setQ(e.target.value)} /><Select aria-label="Kind of change" className="w-52" value={kind} onChange={(e) => setKind(e.target.value)}><option value="">All changes</option>{Object.entries(WHAT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select><Input aria-label="From" type="date" className="w-40" value={from} onChange={(e) => setFrom(e.target.value)} /><Input aria-label="To" type="date" className="w-40" value={to} onChange={(e) => setTo(e.target.value)} /><a href={`/api/console/control/history/export?${p}`} download><Button variant="outline" icon={<Download className="size-4" />}>Export</Button></a></div>
      {error ? <div className="card p-6 text-sm text-(--bad)">{errorText(error)}</div> : !data ? <Skeleton className="h-60" /> : <><HistoryList items={data.items} onOpen={open} />{data.total > data.size && <Pager page={page} pageSize={data.size} total={data.total} onPage={setPage} />}</>}
    </div>
  );
}

/* ---------- Fields of your own ---------- */
interface Own { id: string; record: CustomRecord; label: string; hint: string | null; type: CustomType; options: string[]; required: boolean; order: number; tenantId: string | null; tenantName: string | null; archivedAt: string | null; values: number }
export function OwnFields() {
  const { data, error } = useApi<{ records: Record<CustomRecord, string>; types: Record<CustomType, string>; items: Own[] }>("/console/control/fields"); const [edit, setEdit] = useState<Own | "new" | null>(null); const { run, busy } = useDo();
  if (error) return <div className="card p-6 text-sm text-(--bad)">{errorText(error)}</div>; if (!data) return <Skeleton className="h-60" />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3"><p className="min-w-60 flex-1 text-sm muted">Add a field to clients, vendors, bids or contact persons, for every company or for one. Taking a field off keeps what was entered.</p><Button icon={<Plus className="size-4" />} onClick={() => setEdit("new")}>Add a field</Button></div>
      {!data.items.length ? <div className="card"><Empty icon={<ListPlus className="size-7" />} title="No fields of your own yet" text="The first one shows in the form as soon as you save it." /></div> : <ul className="card divide-y">{data.items.map((f) => <li key={f.id} className={cx("flex flex-wrap items-center gap-3 px-4 py-3 text-sm", f.archivedAt && "opacity-60")}>
        <div className="min-w-48 flex-1"><b data-no-translate>{f.label}</b><span className="block text-xs muted"><span>{data.records[f.record]}</span> · <span>{data.types[f.type]}</span> · {f.tenantName ? <span data-no-translate>{f.tenantName}</span> : <span>Every company</span>} · <span>{`${f.values} filled in`}</span></span></div>
        {f.required && <Badge tone="warn">Required</Badge>}{f.archivedAt && <Badge>Taken off</Badge>}
        {f.archivedAt ? <Button size="sm" variant="soft" disabled={busy} icon={<ArchiveRestore className="size-3.5" />} onClick={() => void run(() => patch(`/console/control/fields/${f.id}`, { archived: false }), "The field is back")}>Restore</Button> : <><Button size="sm" variant="ghost" icon={<Pencil className="size-3.5" />} onClick={() => setEdit(f)}>Edit</Button><Button size="sm" variant="ghost" disabled={busy} icon={<Trash2 className="size-3.5" />} onClick={() => void run(() => patch(`/console/control/fields/${f.id}`, { archived: true }), "Taken off the form. What was entered is kept.")}>Take off</Button></>}
      </li>)}</ul>}
      {edit && <OwnField f={edit === "new" ? null : edit} records={data.records} types={data.types} onClose={() => setEdit(null)} />}
    </div>
  );
}
function OwnField({ f, records, types, onClose }: { f: Own | null; records: Record<string, string>; types: Record<string, string>; onClose: () => void }) {
  const { data: scopes } = useApi<{ companies: { id: string; name: string }[] }>("/console/control/scopes"); const { run, busy } = useDo();
  const [x, setX] = useState({ record: f?.record ?? "client", label: f?.label ?? "", hint: f?.hint ?? "", type: f?.type ?? "text", options: f?.options.join("\n") ?? "", required: f?.required ?? false, order: String(f?.order ?? 0), tenantId: f?.tenantId ?? "" }); const put = (p: Partial<typeof x>) => setX((o) => ({ ...o, ...p }));
  const save = async () => { const same = { label: x.label, hint: x.hint, required: x.required, order: Number(x.order) || 0, options: x.options.split("\n").map((s) => s.trim()).filter(Boolean) }; if (await run(() => (f ? patch(`/console/control/fields/${f.id}`, same) : post("/console/control/fields", { ...same, record: x.record, type: x.type, tenantId: x.tenantId || null })), f ? "Saved" : "The field is in the form now")) onClose(); };
  return (
    <Modal open icon={ListPlus} title={f ? "Change the field" : "Add a field"} onClose={onClose} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={x.label.trim().length < 2} onClick={() => void save()}>{f ? "Save changes" : "Add field"}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required className="sm:col-span-2"><Input autoFocus value={x.label} maxLength={80} onChange={(e) => put({ label: e.target.value })} /></Field>
        <Field label="Form"><Select value={x.record} disabled={!!f} onChange={(e) => put({ record: e.target.value as CustomRecord })}>{Object.entries(records).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        <Field label="Type"><Select value={x.type} disabled={!!f} onChange={(e) => put({ type: e.target.value as CustomType })}>{Object.entries(types).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>
        {x.type === "choice" && <Field label="Entries" hint="One per line" className="sm:col-span-2"><Textarea value={x.options} onChange={(e) => put({ options: e.target.value })} /></Field>}
        <Field label="Company" className="sm:col-span-2"><Select value={x.tenantId} disabled={!!f} onChange={(e) => put({ tenantId: e.target.value })}><option value="">Every company</option>{scopes?.companies.map((c) => <option key={c.id} value={c.id} data-no-translate>{c.name}</option>)}</Select></Field>
        <Field label="Help text"><Input value={x.hint} maxLength={200} onChange={(e) => put({ hint: e.target.value })} /></Field><Field label="Place" hint="Small numbers come first"><Input inputMode="numeric" value={x.order} onChange={(e) => put({ order: e.target.value.replace(/\D/g, "").slice(0, 3) })} /></Field>
        <ToggleRow label="Required in new records" checked={x.required} onChange={(required) => put({ required })} />
      </div>
    </Modal>
  );
}

/* ---------- Entries of the lists ---------- */
interface EntryRow { valueKey: string; value: string; n: number; active: number; central: boolean; node: string; rules: { scope: string; tenantId: string | null; target: string | null; effect: Effect }[] }
export function Entries({ scope }: { scope: Scope }) {
  const { data: lists } = useApi<{ items: { key: string; name: string }[] }>("/console/control/nodes?kind=list&size=200"); const [list, setList] = useState("industries"); const [q, setQ] = useState(""); const [page, setPage] = useState(1); const asked = useLater(q); useEffect(() => { setPage(1); }, [asked, list]);
  const fixed = list === "countries"; const { data, error } = useApi<{ list: { label: string; place: boolean }; total: number; size: number; items: EntryRow[] }>(fixed ? null : `/console/control/lists/${list}/entries?${new URLSearchParams({ page: String(page), ...(asked ? { q: asked } : {}), ...(scope.tenantId ? { tenantId: scope.tenantId } : {}) })}`);
  const { change, busy: saving } = useChange(); const { run, busy } = useDo(); const [text, setText] = useState(""); const [edit, setEdit] = useState<EntryRow | null>(null); const [name, setName] = useState("");
  const mine = (e: EntryRow) => e.rules.find((r) => r.scope === scope.scope && r.tenantId === scope.tenantId && r.target === scope.target);
  const wider = (e: EntryRow) => scope.scope !== "GLOBAL" && !mine(e) && e.rules.some((r) => r.effect.state === "off" && (r.scope === "GLOBAL" || (r.scope === "TENANT" && r.tenantId === scope.tenantId)));
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[230px_minmax(0,1fr)]">
      <nav aria-label="Lists" className="card scroll-thin flex gap-1 overflow-x-auto p-2 lg:max-h-[70vh] lg:flex-col lg:overflow-y-auto">{lists?.items.map((l) => { const k = l.key.slice(5); return <button key={k} type="button" aria-current={k === list} onClick={() => setList(k)} className={cx("shrink-0 rounded-xl px-3 py-2 text-start text-sm font-semibold", k === list ? "bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink)" : "hover:bg-(--surface-2)")}>{l.name}</button>; })}</nav>
      <div className="space-y-4">
        <div className="flex flex-wrap gap-2"><div className="relative min-w-52 flex-1"><Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input aria-label="Search entries" placeholder="Search entries" className="ps-9" value={q} onChange={(e) => setQ(e.target.value)} /></div>
          {!fixed && data && !data.list.place && <form className="flex min-w-64 flex-1 gap-2" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void run(async () => { await post(`/console/control/lists/${list}/entries`, { value: text.trim() }); setText(""); }, "Added for every company"); }}><Input aria-label="New entry for every company" placeholder="New entry for every company" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} /><Button type="submit" loading={busy} disabled={!text.trim()} icon={<Plus className="size-4" />}>Add</Button></form>}</div>
        {fixed ? <div className="card p-6 text-sm muted">Countries are part of the program. The whole list can be closed, single countries cannot.</div> : error ? <div className="card p-6 text-sm text-(--bad)">{errorText(error)}</div> : !data ? <Skeleton className="h-60" /> : !data.items.length ? <div className="card"><Empty title="Nothing found" /></div> : <ul className="card divide-y">{data.items.map((e) => { const own = mine(e), w = wider(e), off = own ? own.effect.state === "off" : w; return (
          <li key={e.valueKey} className="flex flex-wrap items-center gap-2 px-4 py-2 text-sm"><span className={cx("min-w-40 flex-1 font-semibold", off && "line-through opacity-60")} data-no-translate>{e.value}</span>{e.central && <Badge tone="accent">From the Console</Badge>}{w && <Badge tone="bad">Off by a wider setting</Badge>}{e.rules.length > (own ? 1 : 0) && !w && <Badge tone="info">Special settings</Badge>}
            {!data.list.place && !scope.tenantId && <Button size="sm" variant="ghost" aria-label={`Rename ${e.value}`} icon={<Pencil className="size-3.5" />} onClick={() => { setEdit(e); setName(e.value); }} />}
            <Button size="sm" variant="outline" disabled={saving || w} onClick={() => void change([{ node: e.node, ...at(scope), effect: off ? null : { state: "off" } }])}>{off ? "Switch on" : "Switch off"}</Button></li>); })}</ul>}
        {data && data.total > data.size && <Pager page={page} pageSize={data.size} total={data.total} onPage={setPage} />}
      </div>
      <Modal open={!!edit} title="Rename entry" onClose={() => setEdit(null)} footer={<><Button variant="ghost" onClick={() => setEdit(null)}>Cancel</Button><Button loading={busy} disabled={!name.trim()} onClick={async () => { if (edit && (await run(() => patch(`/console/control/lists/${list}/entries`, { valueKey: edit.valueKey, value: name.trim() }), "Renamed in every company"))) setEdit(null); }}>Save</Button></>}><Field label="Name" hint="Records keep the wording they were saved with."><Input autoFocus value={name} maxLength={200} onChange={(e) => setName(e.target.value)} /></Field></Modal>
    </div>
  );
}

/* ---------- As a person sees it ---------- */
interface Seen { person: { name: string; role: RoleLevel; company: string; workspace: string | null }; features: { key: string; name: string; module: string; level: string; reason: string | null }[]; menu: { key: string; name: string; state: Shown; entries: { key: string; name: string; state: Shown; pages: number }[] }[]; fields: { id: string; name: string; form: string; effect: Effect }[]; forms: { id: string; name: string; effect: Effect }[] }
export function Preview({ onClose }: { onClose: () => void }) {
  const { data: scopes } = useApi<{ companies: { id: string; name: string }[] }>("/console/control/scopes"); const [company, setCompany] = useState(""); const [person, setPerson] = useState(""); const { data: inside } = useApi<{ people: { id: string; name: string; role: string }[] }>(company ? `/console/control/scopes/${company}` : null); const { data, error } = useApi<Seen>(person ? `/console/control/preview/${person}` : null, { keepPreviousData: false });
  const role = (r: string) => ROLES.find(([k]) => k === r)?.[1] ?? r;
  return (
    <Modal open wide icon={Eye} title="As a person sees it" text="What is left after every rule, the plan and the company's own rights." onClose={onClose}>
      <div className="grid gap-3 sm:grid-cols-2"><Field label="Company"><Select value={company} onChange={(e) => { setCompany(e.target.value); setPerson(""); }}><option value="">Choose</option>{scopes?.companies.map((c) => <option key={c.id} value={c.id} data-no-translate>{c.name}</option>)}</Select></Field><Field label="Person"><Select value={person} disabled={!company} onChange={(e) => setPerson(e.target.value)}><option value="">Choose</option>{inside?.people.map((p) => <option key={p.id} value={p.id} data-no-translate>{p.name}</option>)}</Select></Field></div>
      {error ? <p className="mt-4 text-sm text-(--bad)">{errorText(error)}</p> : !person ? <Empty icon={<UserSearch className="size-7" />} title="Choose a person" /> : !data ? <Skeleton className="mt-4 h-60" /> : <div className="mt-5 space-y-5 text-sm">
        <p><b data-no-translate>{data.person.name}</b> · <span>{role(data.person.role)}</span> · <span data-no-translate>{[data.person.company, data.person.workspace].filter(Boolean).join(", ")}</span></p>
        <div className="grid gap-3 sm:grid-cols-2">{data.menu.map((s) => { const l = s.state === "off" ? [] : s.entries.filter((e) => e.state !== "off"); return <section key={s.key} className="rounded-2xl border p-3"><h3 className={cx("font-bold", !l.length && "line-through opacity-50")}>{s.name}</h3><ul className="mt-1.5 space-y-1">{s.entries.map((e) => { const on = l.includes(e); return <li key={e.key} className={cx("flex items-center gap-2", !on && "opacity-45")}><span className="flex-1">{e.name}</span>{on && e.state === "on" ? <span className="text-xs muted">{e.pages === 1 ? "1 page" : `${e.pages} pages`}</span> : <StateBadge state={on ? e.state : "off"} />}</li>; })}</ul></section>; })}</div>
        <section><h3 className="font-bold">Features</h3><div className="mt-2 flex flex-wrap gap-1.5">{data.features.map((f) => <span key={f.key} title={f.reason ?? undefined}><Badge tone={f.level === "none" ? "neutral" : f.level === "view" ? "info" : "ok"}>{f.name}</Badge></span>)}</div></section>
        {!!(data.fields.length + data.forms.length) && <section><h3 className="font-bold">Changed forms and fields</h3><ul className="mt-2 space-y-1">{[...data.forms.map((x) => ({ ...x, form: "" })), ...data.fields].map((x) => <li key={x.id} className="flex flex-wrap items-center gap-2"><span>{[x.form, x.name].filter(Boolean).join(": ")}</span><EffectText effect={x.effect} /></li>)}</ul></section>}
      </div>}
    </Modal>
  );
}
