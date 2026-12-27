"use client";
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, BookOpen, Copy, FileText, History, ListChecks, Lock, Pencil, Plus, Power, Scale, Search, Send, Trash2, Undo2, Workflow } from "lucide-react";
import { TERMS_SCOPE_LABEL, TERMS_STATUSES } from "@sampbidx/core";
import { Badge, Button, Empty, Input, Select, Skeleton, errorText } from "@/components/ui";
import { post } from "@/lib/api";
import { useApi } from "@/lib/hooks";
import { cx, fmtDate, fmtDateTime } from "@/lib/format";
import { useAct } from "../ops/bits";
import { RecordActions, WithArchive } from "../records";
import { ClauseEditor, RuleEditor, TemplateEditor } from "./Editors";
import { HistoryModal } from "./Setup";
import { StateBadges, isWaiting, useClauses, useMeta, useWhenText, type ClauseRow, type Entry, type Kind, type Meta, type Rights, type RuleRow, type TemplateRow } from "./shared";

const blocked = (e: unknown) => <div className="card"><Empty icon={<Lock className="size-6" />} title="Not available" text={errorText(e)} /></div>;

/** What can be done with a clause, template or rule. The server checks every one of them again. */
function Actions({ kind, r, rights, onEdit, reload, archived }: { kind: Kind; r: Entry & { mandatory?: boolean }; rights: Rights; onEdit: () => void; reload: () => void; archived?: boolean }) {
  const { act, busy } = useAct(); const [past, setPast] = useState(false); const free = !r.mandatory || rights.canApprove; const go = (what: string, body: object, ok: string) => act(what, async () => { await post(`/terms/items/${kind}/${r.id}/${what}`, body); reload(); }, ok); const open = r.status !== "APPROVED" || !!r.draft;
  if (archived) return rights.canArchive ? <Button size="sm" variant="soft" loading={busy === "archive"} icon={<Undo2 className="size-3.5" />} onClick={() => go("archive", { restore: true }, "Restored")}>Restore</Button> : null;
  return (
    <div className="flex flex-wrap items-center gap-1">
      {rights.canEdit && free && <Button size="sm" variant="soft" icon={<Pencil className="size-3.5" />} onClick={onEdit}>Edit</Button>}
      {rights.canApprove && open && <Button size="sm" loading={busy === "approve"} onClick={() => go("approve", {}, "Published")}>Publish</Button>}
      {rights.canEdit && !rights.canApprove && open && !isWaiting(r) && free && <Button size="sm" variant="soft" loading={busy === "ask"} icon={<Send className="size-3.5" />} onClick={() => go("ask", {}, "Sent for approval")}>Send for approval</Button>}
      {rights.canApprove && r.status === "APPROVED" && <Button size="sm" variant="ghost" loading={busy === "active"} icon={<Power className="size-3.5" />} onClick={() => go("active", { on: !r.active }, r.active ? "Switched off" : "Switched on")}>{r.active ? "Switch off" : "Switch on"}</Button>}
      {rights.canCreate && <Button size="sm" variant="ghost" loading={busy === "duplicate"} icon={<Copy className="size-3.5" />} onClick={() => go("duplicate", {}, "A copy was added as a draft")}>Duplicate</Button>}
      <Button size="sm" variant="ghost" icon={<History className="size-3.5" />} onClick={() => setPast(true)}>History</Button>
      {rights.canArchive && free && (kind === "clause" ? <RecordActions size="sm" kind="terms" id={r.id} archived={false} onDone={reload} /> : (rights.canApprove || r.status !== "APPROVED") && <Button size="sm" variant="ghost" loading={busy === "archive"} icon={<Trash2 className="size-3.5" />} onClick={() => go("archive", {}, "Moved to the archive")}>Archive</Button>)}
      {past && <HistoryModal itemId={r.id} onClose={() => setPast(false)} />}
    </div>
  );
}
const Dates = ({ r }: { r: Entry }) => <span className="text-xs muted">{r.ref} · v{r.version}{r.effectiveFrom ? <> · <span>from</span> {fmtDate(r.effectiveFrom)}</> : ""}{r.effectiveTo ? <> · <span>until</span> {fmtDate(r.effectiveTo)}</> : ""}</span>;
const By = ({ r }: { r: Entry }) => <p className="text-xs muted"><span>Last change</span> {fmtDateTime(r.updatedAt)}{r.updatedBy && <>, <span data-no-translate>{r.updatedBy}</span></>}{r.approvedBy && <> · <span>Published by</span> <span data-no-translate>{r.approvedBy}</span></>}{r.seedKey && !r.updatedBy && <> · <span>From the first setup</span></>}</p>;

export function ClausesTab() {
  const { data: meta } = useMeta(); const { data, error, mutate } = useClauses(); const text = useWhenText(meta); const { act, busy } = useAct();
  const [edit, setEdit] = useState<Partial<ClauseRow> | null>(null); const [q, setQ] = useState(""); const [section, setSection] = useState(""); const [aud, setAud] = useState("CLIENT"); const [state, setState] = useState(""); const [order, setOrder] = useState<ClauseRow[] | null>(null);
  const rows = useMemo(() => (data?.items ?? []).filter((c) => c.audience === aud && (!section || c.section === section) && (!state || (state === "WAIT" ? isWaiting(c) : c.status === state)) && `${c.title} ${c.body} ${c.ref} ${c.section} ${c.client ?? ""}`.toLowerCase().includes(q.trim().toLowerCase())), [data, aud, section, state, q]);
  if (!data || !meta) return error ? blocked(error) : <Skeleton className="h-72" />;
  const reload = () => void mutate(); const sections = [...new Set(data.items.filter((c) => c.audience === aud).map((c) => c.section))].sort(); const shown = order ?? rows;
  const move = (i: number, by: number) => { const l = [...shown], [x] = l.splice(i, 1); l.splice(i + by, 0, x); setOrder(l); };
  const store = () => act("sort", async () => { const rest = data.items.filter((c) => !order!.some((o) => o.id === c.id)); await post("/terms/sort", { ids: [...order!, ...rest].map((c) => c.id) }); await mutate(); setOrder(null); }, "Order saved");
  return (
    <WithArchive kind="terms" onChanged={() => mutate()} extra={<div className="ms-auto flex flex-wrap gap-2">
      {order ? <><Button variant="ghost" onClick={() => setOrder(null)}>Cancel</Button><Button loading={busy === "sort"} onClick={store}>Save order</Button></> : <>
        {data.canEdit && <Button variant="ghost" disabled={rows.length < 2} icon={<ListChecks className="size-4" />} onClick={() => setOrder(rows)}>Change order</Button>}
        {data.canImport && <Button variant="soft" loading={busy === "load"} icon={<BookOpen className="size-4" />} onClick={() => act("load", async () => { const r = await post<{ added: number }>("/terms/load-library"); await mutate(); if (!r.added) throw new Error("All ready-made clauses are in your library already"); }, "Ready-made clauses were added as drafts")}>Add ready-made clauses</Button>}
        {data.canCreate && <Button icon={<Plus className="size-4" />} onClick={() => setEdit({ audience: aud as "CLIENT" })}>New clause</Button>}</>}</div>}>
      {!order && <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_11rem_14rem_13rem]">
        <div className="relative"><Search className="pointer-events-none absolute start-3 top-3 size-4 muted" /><Input aria-label="Search clauses" className="ps-9!" placeholder="Search clauses" value={q} onChange={(e) => setQ(e.target.value)} /></div>
        <Select aria-label="For" value={aud} onChange={(e) => { setAud(e.target.value); setSection(""); }}><option value="CLIENT">For clients</option><option value="VENDOR">For vendors</option></Select>
        <Select aria-label="Section" value={section} onChange={(e) => setSection(e.target.value)}><option value="">All sections</option>{sections.map((s) => <option key={s} value={s}>{s}</option>)}</Select>
        <Select aria-label="Status" value={state} onChange={(e) => setState(e.target.value)}><option value="">Every status</option>{Object.entries(TERMS_STATUSES).filter(([k]) => k !== "PENDING").map(([k, l]) => <option key={k} value={k}>{l}</option>)}<option value="WAIT">Waiting for approval</option></Select>
      </div>}
      {!shown.length && <div className="card"><Empty icon={<Scale className="size-6" />} title="No clauses found" text={data.items.length ? "Change the search or the filters." : "Add your first clause."} /></div>}
      <div className="space-y-3">{shown.map((c, i) => order ? (
        <div key={c.id} className="card flex items-center gap-2 px-4 py-2 text-sm"><span className="w-7 tabular-nums muted">{i + 1}.</span><b className="min-w-0 flex-1 truncate" data-no-translate>{c.title}</b><Button size="sm" variant="ghost" aria-label="Move up" disabled={!i} icon={<ArrowUp className="size-4" />} onClick={() => move(i, -1)} /><Button size="sm" variant="ghost" aria-label="Move down" disabled={i === shown.length - 1} icon={<ArrowDown className="size-4" />} onClick={() => move(i, 1)} /></div>
      ) : (
        <article key={c.id} className={cx("card space-y-2 p-4", !c.active && "opacity-70")}>
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div className="min-w-0"><h3 className="flex flex-wrap items-center gap-2 font-bold">{c.mandatory && <Lock className="size-4 text-(--warn)" />}<span data-no-translate className="min-w-0 break-words">{c.title}</span><StateBadges r={c} />{c.mandatory && <Badge tone="warn">Mandatory</Badge>}{c.client && <Badge tone="info"><span data-no-translate>{c.client}</span></Badge>}{c.legalReviewed && <Badge tone="accent">Reviewed by legal</Badge>}</h3><Dates r={c} /></div>
            <Actions kind="clause" r={c} rights={data} onEdit={() => setEdit(c)} reload={reload} />
          </div>
          <p data-no-translate className="whitespace-pre-wrap text-sm">{c.body}</p>
          {c.draft && <Pending r={c} />}
          <dl className="grid gap-x-6 gap-y-1 text-xs sm:grid-cols-2"><div><dt className="inline muted">Section: </dt><dd className="inline">{c.section}</dd></div><div><dt className="inline muted">Scope: </dt><dd className="inline">{TERMS_SCOPE_LABEL[c.scope]}</dd></div><div><dt className="inline muted">Applies to: </dt><dd className="inline">{c.apply === "TEMPLATE" && !c.when?.items?.length ? "Where a template or rule brings it in" : text(c.when)}</dd></div>{c.usedIn.length > 0 && <div><dt className="inline muted">Used in: </dt><dd className="inline" data-no-translate>{c.usedIn.map((u) => u.name).join(", ")}</dd></div>}</dl>
          <By r={c} />
        </article>
      ))}</div>
      {edit && <ClauseEditor c={edit} meta={meta} clauses={data.items} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </WithArchive>
  );
}
function Pending({ r }: { r: Entry }) {
  const c = r.draft!.changes as { body?: string; title?: string }; return <div className="rounded-xl border border-dashed border-(--warn) p-3 text-sm"><b>Change that is not published yet</b>{c.title && <p data-no-translate>{c.title}</p>}{c.body && <p data-no-translate className="whitespace-pre-wrap">{c.body}</p>}{!c.body && !c.title && <p className="muted">Settings of this entry change.</p>}<p className="mt-1 text-xs muted"><span>Reason:</span> <span data-no-translate>{r.draft!.reason}</span></p></div>;
}

export function EntriesTab({ kind }: { kind: "template" | "rule" }) {
  const [archived, setArchived] = useState(false); const { data: meta } = useMeta(); const { data: lib } = useClauses(); const { data, error, mutate } = useApi<{ items: (TemplateRow | RuleRow)[] } & Rights>(`/terms/${kind}s${archived ? "?archived=1" : ""}`); const text = useWhenText(meta); const [edit, setEdit] = useState<Partial<TemplateRow & RuleRow> | null>(null);
  if (!data || !meta || !lib) return error ? blocked(error) : <Skeleton className="h-72" />;
  const name = new Map(lib.items.map((c) => [c.id, c.title])); const done = () => { setEdit(null); void mutate(); }; const P = { meta, clauses: lib.items, onClose: () => setEdit(null), onSaved: done };
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3"><div role="group" aria-label="Show" className="flex w-fit rounded-xl border bg-(--surface-2) p-1 text-sm font-semibold">{([[false, "Current"], [true, "Archived"]] as const).map(([v, l]) => <button key={l} type="button" aria-pressed={archived === v} onClick={() => setArchived(v)} className={cx("rounded-lg px-3.5 py-1.5", archived === v ? "bg-(--surface-solid) shadow-sm" : "muted hover:text-(--text)")}>{l}</button>)}</div>{data.canCreate && <Button className="ms-auto" icon={<Plus className="size-4" />} onClick={() => setEdit({})}>{kind === "template" ? "New template" : "New rule"}</Button>}</div>
      <p className="text-sm muted">{kind === "template" ? "A template is a set of clauses for a kind of work. Every template that fits a bid is used; the same clause is printed once." : "A rule adds clauses or leaves them out when its conditions fit, and can set the advance payment for the price as well."}</p>
      {!data.items.length && <div className="card"><Empty icon={kind === "template" ? <FileText className="size-6" /> : <Workflow className="size-6" />} title={archived ? "The archive is empty" : "Nothing here yet"} /></div>}
      <div className="grid gap-4 xl:grid-cols-2">{data.items.map((r) => { const t = r as TemplateRow, u = r as RuleRow; const list = kind === "template" ? t.clauses.filter((c) => c.on && name.has(c.id)) : [];
        return (
          <article key={r.id} className={cx("card flex min-w-0 flex-col gap-3 p-4", !r.active && "opacity-70")}>
            <div><h3 className="flex flex-wrap items-center gap-2 font-bold"><span className="min-w-0 break-words" data-no-translate>{r.name}</span><StateBadges r={r} />{r.audience === "VENDOR" && <Badge tone="info">For vendors</Badge>}{kind === "template" && t.fallback && <Badge tone="accent">When nothing else fits</Badge>}</h3><Dates r={r} /></div>
            {r.description && <p className="text-sm" data-no-translate>{r.description}</p>}
            <p className="text-sm"><span className="muted">{kind === "template" ? "Applies to:" : "If:"}</span> <span>{text(r.when)}</span></p>
            {kind === "template" ? <details className="text-sm"><summary className="cursor-pointer select-none font-semibold"><span>{list.length}</span> <span>clauses</span></summary><ol className="mt-2 list-decimal space-y-0.5 ps-6">{list.map((c) => <li key={c.id} data-no-translate>{name.get(c.id)}</li>)}</ol></details>
              : <ul className="space-y-1 text-sm">{u.include.length > 0 && <li><Badge tone="ok">Add</Badge> <span data-no-translate>{u.include.map((x) => name.get(x)).filter(Boolean).join(", ")}</span></li>}{u.exclude.length > 0 && <li><Badge tone="bad">Leave out</Badge> <span data-no-translate>{u.exclude.map((x) => name.get(x)).filter(Boolean).join(", ")}</span></li>}{u.set?.advancePercent && <li><Badge tone="accent">Advance payment</Badge> {u.set.advancePercent}%</li>}{u.needsApproval && <li>A person has to look at these bids</li>}</ul>}
            {r.draft && <Pending r={r} />}
            <div className="mt-auto space-y-2"><By r={r} /><Actions kind={kind} r={r} rights={data} archived={archived} onEdit={() => setEdit(r as never)} reload={() => void mutate()} /></div>
          </article>
        ); })}</div>
      {edit && (kind === "template" ? <TemplateEditor t={edit as Partial<TemplateRow>} {...P} /> : <RuleEditor r={edit as Partial<RuleRow>} {...P} />)}
    </div>
  );
}
export type { Meta };
