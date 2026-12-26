"use client";
import { useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowUp, BadgeCheck, Braces, CalendarRange, FileText, Filter, Percent, Plus, Search, Trash2 } from "lucide-react";
import { TERMS_AUDIENCES, pickedValues, termsVariablesIn, withPick, type TermsAudience, type TermsGroup } from "@sampbidx/core";
import { Badge, Button, Field, FormSection, Input, Modal, Select, Textarea, ToggleRow } from "@/components/ui";
import { post, put } from "@/lib/api";
import { fmtDateTime } from "@/lib/format";
import { MasterOne } from "../MasterPick";
import { One, Picker, useAct } from "../ops/bits";
import { WhenEditor, optionsOf, type ClauseRow, type Meta, type RuleRow, type TemplateRow } from "./shared";

type Common = { meta: Meta; onClose: () => void; onSaved: () => void };
/** The form starts from the change that is being prepared, not from what is published. */
const start = <T extends { draft: { changes: object } | null }>(r: Partial<T>): Partial<T> => ({ ...r, ...((r.draft?.changes ?? {}) as Partial<T>) });
const day = (v: string | null | undefined) => v?.slice(0, 10) ?? "";

/** Reason, and whether it is only kept, sent for approval or published right away. */
function useSaving(kind: "clause" | "template" | "rule", r: { id?: string; status?: string; draft?: { reason: string } | null }, meta: Meta, onSaved: () => void) {
  const { act, busy } = useAct(); const [reason, setReason] = useState(r.draft?.reason ?? ""); const published = r.status === "APPROVED"; const at = kind === "clause" ? "/terms" : `/terms/${kind}s`;
  const save = (body: object, then: "keep" | "ask" | "publish") => act(then, async () => {
    const x = { ...body, ask: then === "ask", ...(reason.trim() ? { reason: reason.trim() } : {}) }; const s = r.id ? await put<{ id: string }>(`${at}/${r.id}`, x) : await post<{ id: string }>(at, x);
    if (then === "publish") await post(`/terms/items/${kind}/${s.id}/approve`, {}); onSaved();
  }, then === "publish" ? "Published" : then === "ask" ? "Sent for approval" : "Saved as a draft");
  const why = published && <Field label="Reason for the change" required hint="Kept in the history. Bids that are approved or sent keep the text they have."><Input value={reason} onChange={(e) => setReason(e.target.value)} /></Field>;
  const buttons = (body: () => object, ok: boolean) => { const off = !ok || (published && reason.trim().length < 3); return <><Button variant="ghost" loading={busy === "keep"} disabled={off || !!busy} onClick={() => save(body(), "keep")}>Save as a draft</Button>{meta.canApprove ? <Button icon={<BadgeCheck className="size-4" />} loading={busy === "publish"} disabled={off || !!busy} onClick={() => save(body(), "publish")}>Save and publish</Button> : <Button loading={busy === "ask"} disabled={off || !!busy} onClick={() => save(body(), "ask")}>Send for approval</Button>}</>; };
  return { why, buttons };
}

const QUICK = ["industry", "service", "projectType", "methodology"];
/** The usual choices as simple fields; the full builder below them. */
function Applies({ when, set, meta, audience }: { when: TermsGroup | null; set: (w: TermsGroup) => void; meta: Meta; audience: TermsAudience }) {
  const [all, setAll] = useState(() => !!when?.items.some((x) => "items" in x || !QUICK.includes(x.fact) || x.op !== "is") || (when?.match === "any" && (when.items.length ?? 0) > 1));
  return <div className="space-y-3 sm:col-span-full">
    {audience === "CLIENT" && !all && <div className="grid gap-4 sm:grid-cols-2">{QUICK.map((k) => { const f = meta.facts.find((x) => x.key === k)!, o = optionsOf(meta, f).filter((x) => k !== "service" || !pickedValues(when, "industry").length || pickedValues(when, "industry").some((a) => meta.areas.find((y) => y.key === a)?.services.some((s) => s.key === x.value))), v = pickedValues(when, k); return <Field key={k} label={f.label} hint={v.length ? undefined : "Empty means all"}><Picker multiple label={f.label} placeholder="All" options={[...o, ...v.filter((x) => !o.some((y) => y.value === x)).map((x) => ({ value: x, label: x }))]} value={v} onChange={(x) => set(withPick(when, k, x))} /></Field>; })}</div>}
    {audience === "CLIENT" && <ToggleRow checked={all} onChange={setAll} label="Show all conditions, with and / or" />}
    {(all || audience === "VENDOR") && <WhenEditor value={when} onChange={set} meta={meta} audience={audience} />}
  </div>;
}
const Dates = ({ f, set }: { f: { effectiveFrom: string; effectiveTo: string }; set: (p: Partial<{ effectiveFrom: string; effectiveTo: string }>) => void }) => <><Field label="Effective from" hint="Empty means at once"><Input type="date" value={f.effectiveFrom} onChange={(e) => set({ effectiveFrom: e.target.value })} /></Field><Field label="Expires on" hint="Empty means never"><Input type="date" value={f.effectiveTo} onChange={(e) => set({ effectiveTo: e.target.value })} /></Field></>;
const Audience = ({ value, onChange, fixed }: { value: TermsAudience; onChange: (v: TermsAudience) => void; fixed: boolean }) => <Field label="For" hint={value === "VENDOR" ? "Never sent to clients. Client details cannot be used." : "Never sent to vendors."}><Select disabled={fixed} value={value} onChange={(e) => onChange(e.target.value as TermsAudience)}>{Object.entries(TERMS_AUDIENCES).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</Select></Field>;

export function ClauseEditor({ c, meta, clauses, onClose, onSaved }: Common & { c: Partial<ClauseRow>; clauses: ClauseRow[] }) {
  const s = start(c); const area = useRef<HTMLTextAreaElement>(null);
  const [f, setF] = useState({ title: s.title ?? "", body: s.body ?? "", section: s.section ?? "Other Commercial Conditions", audience: (s.audience ?? "CLIENT") as TermsAudience, mandatory: !!s.mandatory, apply: s.apply ?? "AUTO", when: s.when ?? null, priority: String(s.priority ?? 100), clientId: s.clientId ?? "", topics: Object.entries(s.topics ?? {}).map(([k, v]) => `${k}=${v}`).join("\n"), replaces: s.replaces ?? [], effectiveFrom: day(s.effectiveFrom), effectiveTo: day(s.effectiveTo), legalReviewed: !!s.legalReviewed });
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p }); const { why, buttons } = useSaving("clause", c, meta, onSaved); const known = meta.variables[f.audience], strange = termsVariablesIn(`${f.title} ${f.body}`).filter((k) => !known.some((v) => v.key === k));
  const insert = (key: string) => { const el = area.current, at = el?.selectionStart ?? f.body.length, end = el?.selectionEnd ?? at; set({ body: `${f.body.slice(0, at)}{{${key}}}${f.body.slice(end)}` }); setTimeout(() => { el?.focus(); el?.setSelectionRange(at + key.length + 4, at + key.length + 4); }, 0); };
  const body = () => ({ title: f.title, body: f.body, section: f.section, audience: f.audience, mandatory: f.mandatory, apply: f.apply, when: f.when, priority: Number(f.priority) || 0, clientId: f.clientId || null, topics: Object.fromEntries(f.topics.split("\n").map((l) => l.split("=").map((x) => x.trim())).filter((x) => x[0] && x[1])), replaces: f.replaces, effectiveFrom: f.effectiveFrom || null, effectiveTo: f.effectiveTo || null, legalReviewed: f.legalReviewed });
  return (
    <Modal open wide onClose={onClose} icon={FileText} title={c.id ? "Change clause" : "New clause"} text={c.id ? `${c.ref}, version ${c.version}` : "It gets its number when you save it."} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button>{buttons(body, f.title.trim().length > 1 && f.body.trim().length > 2 && !strange.length)}</>}>
      <div className="space-y-4">
        <FormSection title="The clause" icon={FileText} tone="text" cols={2}>
          <Field label="Title" required className="sm:col-span-2"><Input value={f.title} onChange={(e) => set({ title: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Text" required error={strange.length ? `Unknown variable: ${strange.map((k) => `{{${k}}}`).join(", ")}` : undefined}><Textarea ref={area} rows={7} value={f.body} onChange={(e) => set({ body: e.target.value })} /></Field>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-xs"><Braces className="size-4 muted" /><span className="muted">Insert a value from the bid:</span><One small label="Variable" placeholder="Choose" className="w-56" options={known.map((v) => ({ value: v.key, label: v.label, hint: `{{${v.key}}}` }))} value="" onChange={insert} /></div></div>
          <Field label="Section"><MasterOne list="clauseSections" label="Section" value={f.section} onChange={(v) => set({ section: v })} /></Field>
          <Audience value={f.audience} fixed={!!c.id} onChange={(audience) => set({ audience, when: null, clientId: "" })} />
        </FormSection>
        <FormSection title="Where it applies" icon={Filter} tone="company" cols={2}>
          <Field label="Used" className="sm:col-span-2"><Select value={f.apply} onChange={(e) => set({ apply: e.target.value as "AUTO" })}><option value="AUTO">By itself, wherever its conditions fit</option><option value="TEMPLATE">Only through a template or a rule</option></Select></Field>
          {f.audience === "CLIENT" && <Field label="Only for one client (optional)" className="sm:col-span-2"><One label="Client" options={meta.choices.clients ?? []} value={f.clientId} onChange={(v) => set({ clientId: v })} placeholder="All clients" /></Field>}
          <Applies when={f.when} set={(when) => set({ when })} meta={meta} audience={f.audience} />
        </FormSection>
        <FormSection title="Weight and dates" icon={CalendarRange} tone="rules" cols={2}>
          <div className="space-y-2 sm:col-span-2">{meta.canApprove && <ToggleRow checked={f.mandatory} onChange={(v) => set({ mandatory: v })} label="Mandatory: nobody can take it off a bid without an approved exception" />}<ToggleRow checked={f.legalReviewed} onChange={(v) => set({ legalReviewed: v })} label="Reviewed by legal" /></div>
          <Dates f={f} set={set} />
          <Field label="Order number" hint="A smaller number stands further up"><Input inputMode="numeric" value={f.priority} onChange={(e) => set({ priority: e.target.value.replace(/\D/g, "") })} /></Field>
          <Field label="Values to compare" hint="One per line, such as payment_days=30. Two clauses with different values are shown as a conflict."><Textarea rows={2} value={f.topics} onChange={(e) => set({ topics: e.target.value })} /></Field>
          <Field label="Takes the place of (optional)" hint="These clauses do not appear where this one applies, also when they are mandatory." className="sm:col-span-2"><Picker multiple label="Takes the place of" options={clauses.filter((x) => x.id !== c.id && x.audience === f.audience).map((x) => ({ value: x.id, label: x.title, hint: x.ref ?? "" }))} value={f.replaces} onChange={(replaces) => set({ replaces })} /></Field>
        </FormSection>
        {why}
        {!!c.versions?.length && <details className="rounded-xl border p-3"><summary className="cursor-pointer select-none text-sm font-semibold">Earlier versions</summary><ul className="mt-3 space-y-3 text-sm">{[...c.versions].reverse().map((v) => <li key={v.version} className="rounded-lg bg-(--surface-2) p-3"><b>v{v.version}</b> <span className="text-xs muted">{fmtDateTime(v.at)}</span><p data-no-translate className="mt-1 whitespace-pre-wrap">{v.body}</p></li>)}</ul></details>}
      </div>
    </Modal>
  );
}

export function TemplateEditor({ t, meta, clauses, onClose, onSaved }: Common & { t: Partial<TemplateRow>; clauses: ClauseRow[] }) {
  const s = start(t); const [f, setF] = useState({ name: s.name ?? "", description: s.description ?? "", applicability: s.applicability ?? "", audience: (s.audience ?? "CLIENT") as TermsAudience, when: s.when ?? null, priority: String(s.priority ?? 50), fallback: !!s.fallback, clauses: s.clauses ?? [], effectiveFrom: day(s.effectiveFrom), effectiveTo: day(s.effectiveTo) }); const [q, setQ] = useState("");
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p }); const { why, buttons } = useSaving("template", t, meta, onSaved); const by = useMemo(() => new Map(clauses.map((c) => [c.id, c])), [clauses]);
  const list = f.clauses.filter((x) => by.has(x.id)), left = clauses.filter((c) => c.audience === f.audience && !f.clauses.some((x) => x.id === c.id) && `${c.title} ${c.ref} ${c.section} ${c.body}`.toLowerCase().includes(q.toLowerCase()));
  const move = (i: number, by2: number) => { const l = [...list], [x] = l.splice(i, 1); l.splice(i + by2, 0, x); set({ clauses: l }); };
  const body = () => ({ name: f.name, description: f.description || null, applicability: f.applicability || null, audience: f.audience, when: f.when, priority: Number(f.priority) || 0, fallback: f.fallback, clauses: list, effectiveFrom: f.effectiveFrom || null, effectiveTo: f.effectiveTo || null });
  return (
    <Modal open wide onClose={onClose} icon={FileText} title={t.id ? "Change template" : "New template"} text={t.id ? `${t.ref}, version ${t.version}` : "It gets its number when you save it."} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button>{buttons(body, f.name.trim().length > 1 && list.length > 0)}</>}>
      <div className="space-y-4">
        <FormSection title="The template" icon={FileText} tone="text" cols={2}><Field label="Name" required><Input value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field><Audience value={f.audience} fixed={!!t.id || f.clauses.length > 0} onChange={(audience) => set({ audience, when: null })} />
          <Field label="Description (optional)" className="sm:col-span-2"><Textarea rows={2} value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field><Field label="Commercial applicability (optional)" hint="For colleagues, not printed" className="sm:col-span-2"><Input value={f.applicability} onChange={(e) => set({ applicability: e.target.value })} /></Field></FormSection>
        <FormSection title="Where it applies" icon={Filter} tone="company" cols={2}><Applies when={f.when} set={(when) => set({ when })} meta={meta} audience={f.audience} /><div className="sm:col-span-2"><ToggleRow checked={f.fallback} onChange={(v) => set({ fallback: v })} label="Only when no other template fits" /></div></FormSection>
        <FormSection title="Clauses" icon={BadgeCheck} tone="money" cols={2}>
          <div className="min-w-0 sm:col-span-2">{!list.length ? <p className="rounded-xl border border-dashed p-4 text-center text-sm muted">Add at least one clause.</p> : <ol className="divide-y rounded-xl border">{list.map((x, i) => { const c = by.get(x.id)!; return <li key={x.id} className="flex items-center gap-2 px-3 py-2 text-sm"><span className="w-6 shrink-0 tabular-nums muted">{i + 1}.</span><label className="flex min-w-0 flex-1 items-center gap-2"><input type="checkbox" checked={x.on} aria-label={`Use ${c.title}`} onChange={(e) => set({ clauses: list.map((y) => (y.id === x.id ? { ...y, on: e.target.checked } : y)) })} /><span className={x.on ? "min-w-0 truncate" : "min-w-0 truncate line-through muted"} data-no-translate>{c.title}</span>{c.mandatory && <Badge tone="warn">Mandatory</Badge>}{c.status !== "APPROVED" && <Badge>Draft</Badge>}</label><Button size="sm" variant="ghost" disabled={!i} aria-label="Move up" icon={<ArrowUp className="size-4" />} onClick={() => move(i, -1)} /><Button size="sm" variant="ghost" disabled={i === list.length - 1} aria-label="Move down" icon={<ArrowDown className="size-4" />} onClick={() => move(i, 1)} /><Button size="sm" variant="ghost" aria-label="Take out" icon={<Trash2 className="size-4" />} onClick={() => set({ clauses: list.filter((y) => y.id !== x.id) })} /></li>; })}</ol>}</div>
          <div className="min-w-0 space-y-2 sm:col-span-2"><div className="relative"><Search className="pointer-events-none absolute start-3 top-3 size-4 muted" /><Input aria-label="Search clauses" className="ps-9!" placeholder="Search clauses to add" value={q} onChange={(e) => setQ(e.target.value)} /></div><ul className="scroll-thin max-h-56 divide-y overflow-y-auto rounded-xl border">{left.map((c) => <li key={c.id}><button type="button" className="flex w-full items-start gap-2 px-3 py-2 text-start text-sm hover:bg-(--surface-2)" onClick={() => set({ clauses: [...list, { id: c.id, on: true }] })}><Plus className="mt-0.5 size-4 shrink-0 text-(--accent)" /><span className="min-w-0"><b data-no-translate>{c.title}</b> <span className="text-xs muted">{c.ref}</span><span className="line-clamp-1 text-xs muted" data-no-translate>{c.body}</span></span></button></li>)}{!left.length && <li className="px-3 py-3 text-sm muted">Nothing found</li>}</ul></div>
        </FormSection>
        <FormSection title="Weight and dates" icon={CalendarRange} tone="rules" cols={3}><Field label="Order number" hint="Several templates fit: a smaller number stands further up"><Input inputMode="numeric" value={f.priority} onChange={(e) => set({ priority: e.target.value.replace(/\D/g, "") })} /></Field><Dates f={f} set={set} /></FormSection>
        {why}
      </div>
    </Modal>
  );
}

export function RuleEditor({ r, meta, clauses, onClose, onSaved }: Common & { r: Partial<RuleRow>; clauses: ClauseRow[] }) {
  const s = start(r); const [f, setF] = useState({ name: s.name ?? "", description: s.description ?? "", audience: (s.audience ?? "CLIENT") as TermsAudience, when: s.when ?? null, priority: String(s.priority ?? 50), include: s.include ?? [], exclude: s.exclude ?? [], advance: s.set?.advancePercent ?? "", needsApproval: !!s.needsApproval, effectiveFrom: day(s.effectiveFrom), effectiveTo: day(s.effectiveTo) });
  const set = (p: Partial<typeof f>) => setF({ ...f, ...p }); const { why, buttons } = useSaving("rule", r, meta, onSaved); const o = clauses.filter((c) => c.audience === f.audience).map((c) => ({ value: c.id, label: c.title, hint: c.ref ?? "" }));
  const body = () => ({ name: f.name, description: f.description || null, audience: f.audience, when: f.when, priority: Number(f.priority) || 0, include: f.include, exclude: f.exclude, set: f.advance ? { advancePercent: f.advance } : {}, needsApproval: f.needsApproval, effectiveFrom: f.effectiveFrom || null, effectiveTo: f.effectiveTo || null });
  return (
    <Modal open wide onClose={onClose} icon={Filter} title={r.id ? "Change rule" : "New rule"} text={r.id ? `${r.ref}, version ${r.version}` : "It gets its number when you save it."} footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button>{buttons(body, f.name.trim().length > 1 && (f.include.length > 0 || f.exclude.length > 0 || !!f.advance || f.needsApproval))}</>}>
      <div className="space-y-4">
        <FormSection title="The rule" icon={FileText} tone="text" cols={2}><Field label="Name" required><Input value={f.name} onChange={(e) => set({ name: e.target.value })} /></Field><Audience value={f.audience} fixed={!!r.id || f.include.length + f.exclude.length > 0} onChange={(audience) => set({ audience, when: null, advance: "" })} /><Field label="Description (optional)" className="sm:col-span-2"><Input value={f.description} onChange={(e) => set({ description: e.target.value })} /></Field></FormSection>
        <FormSection title="If" icon={Filter} tone="company" cols={1}><WhenEditor value={f.when} onChange={(when) => set({ when })} meta={meta} audience={f.audience} /></FormSection>
        <FormSection title="Then" icon={Percent} tone="money" cols={2}><Field label="Add these clauses" className="sm:col-span-2"><Picker multiple label="Add these clauses" options={o} value={f.include} onChange={(include) => set({ include })} /></Field><Field label="Leave these clauses out" hint="Mandatory clauses stay." className="sm:col-span-2"><Picker multiple label="Leave these clauses out" options={o} value={f.exclude} onChange={(exclude) => set({ exclude })} /></Field>
          {f.audience === "CLIENT" && <Field label="Advance payment (%)" hint="Filled into the price of the bid, and checked against it"><Input inputMode="decimal" value={f.advance} onChange={(e) => set({ advance: e.target.value.replace(",", ".") })} /></Field>}<div className="self-end"><ToggleRow checked={f.needsApproval} onChange={(v) => set({ needsApproval: v })} label="A person has to look at these bids" /></div></FormSection>
        <FormSection title="Weight and dates" icon={CalendarRange} tone="rules" cols={3}><Field label="Priority" hint="Rules disagree: the higher number wins"><Input inputMode="numeric" value={f.priority} onChange={(e) => set({ priority: e.target.value.replace(/\D/g, "") })} /></Field><Dates f={f} set={set} /></FormSection>
        {why}
      </div>
    </Modal>
  );
}
