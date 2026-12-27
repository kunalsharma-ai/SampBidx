"use client";
import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ArrowRight, ChevronRight, History, Undo2, X } from "lucide-react";
import type { AccessLevel, ControlState, Effect, NodeKind } from "@sampbidx/core";
import { Badge, Button, Field, Input, Select, Skeleton, Tabs, ToggleRow, errorText } from "@/components/ui";
import { fromLocal } from "@/components/features/ops/bits";
import { useApi } from "@/lib/hooks";
import { cx, fmtDateTime } from "@/lib/format";
import { EffectText, KIND, SCOPE, STATE, StateBadge, at, useChange, type Change, type Entry, type Rule, type Scope, type Shown } from "./kit";

interface Info { key: string; kind: NodeKind; name: string; path: { key: string; name: string }[]; data: Record<string, unknown>; feature: { key: string; name: string } | null; firstSeenAt: string; fresh: boolean; options: { states: ControlState[]; parts: (keyof Effect)[] }; fixed: string | null; needsDefault: boolean; saved: boolean; siblings: { key: string; name: string }[]; standing: Rule[]; children: Record<string, number>; history: Entry[]; description?: string; levels?: string[]; needs?: { key: string; name: string }[]; neededBy?: { key: string; name: string; needs: string }[]; closes?: number }
interface CompanyRow { id: string; name: string; plan: string | null; people: number; state: Shown; why: string | null; source: string; single: number }
interface InsideRows { workspaces: { id: string; name: string; people: number; state: ControlState; own: ControlState | null }[]; roles: { key: string; name: string; people: number; own: ControlState | null }[]; people: { id: string; name: string; email: string; role: string; primary: boolean; state: ControlState; own: ControlState | null }[] }

/** Everything about one part, beside the list. */
export function Detail({ node, scope, onClose, onOpen }: { node: string | null; scope: Scope; onClose: () => void; onOpen: (key: string) => void }) {
  useEffect(() => { if (!node) return; const k = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector('[role="dialog"][aria-modal="true"]')) onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [node, onClose]);
  return <AnimatePresence>{node && <motion.aside key="panel" role="complementary" aria-label="Details" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="ctl-panel scroll-thin"><Body key={node} node={node} scope={scope} onClose={onClose} onOpen={onOpen} /></motion.aside>}</AnimatePresence>;
}

function Body({ node, scope, onClose, onOpen }: { node: string; scope: Scope; onClose: () => void; onOpen: (key: string) => void }) {
  const { data: n, error } = useApi<Info>(`/console/control/node?key=${encodeURIComponent(node)}`); const [tab, setTab] = useState<"set" | "who" | "history">("set");
  if (error) return <div className="p-6"><p className="text-sm text-(--bad)">{errorText(error)}</p><Button className="mt-4" variant="soft" onClick={onClose}>Close</Button></div>;
  if (!n || n.key !== node) return <div className="space-y-4 p-6"><Skeleton className="h-14" /><Skeleton className="h-60" /></div>;
  const { Icon, name } = KIND[n.kind];
  const facts = [n.kind === "page" && n.closes !== undefined && `${n.closes} API addresses belong to this page alone and close with it`, n.kind === "form" && !!n.closes && `${n.closes} API addresses take this form`, n.children.field && `${n.children.field} fields`, n.children.form && `${n.children.form} forms`, n.children.page && `${n.children.page} pages`, n.children.feature && `${n.children.feature} features`, n.children.operation && `${n.children.operation} API addresses`].filter((x): x is string => !!x);
  return (
    <>
      <header className="flex items-start gap-3 border-b p-5">
        <span aria-hidden className="grid size-11 shrink-0 place-items-center rounded-2xl bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink)"><Icon className="size-5" /></span>
        <div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-1 text-xs muted"><span>{name}</span>{n.path.map((p) => <span key={p.key} className="flex items-center gap-1"><ChevronRight className="size-3 rtl:rotate-180" /><button type="button" className="hover:text-(--text) hover:underline" onClick={() => onOpen(p.key)}>{p.name}</button></span>)}</div><h2 className="mt-0.5 text-xl font-extrabold break-words">{n.name}</h2>{(n.description || typeof n.data.path === "string") && <p className="mt-1 text-sm muted">{n.description || <span data-no-translate>{String(n.data.path)}</span>}</p>}</div>
        <button type="button" aria-label="Close" onClick={onClose} className="rounded-full p-1.5 hover:bg-(--surface-2)"><X className="size-5" /></button>
      </header>
      <div className="space-y-5 p-5">
        <Tabs value={tab} onChange={setTab} tabs={[{ key: "set", label: "Setting" }, { key: "who", label: "Who has it" }, { key: "history", label: "History" }]} />
        {tab === "set" && <>
          <Setting key={`${n.key}:${scope.scope}:${scope.tenantId}:${scope.target}`} n={n} scope={scope} />
          {!!n.needs?.length && <Links title="Needs" items={n.needs.map((x) => ({ key: `feature:${x.key}`, name: x.name }))} onOpen={onOpen} />}
          {!!n.neededBy?.length && <Links title="Needed by" text="These stop when it is switched off." items={n.neededBy.map((x) => ({ key: `feature:${x.key}`, name: x.name }))} onOpen={onOpen} />}
          {!!n.siblings.length && <Links title="The same value in other forms" text="Rules about the value count there too. Name and help text do not." items={n.siblings} onOpen={onOpen} />}
          {n.feature && n.kind !== "feature" && <Links title="Belongs to the feature" items={[{ key: `feature:${n.feature.key}`, name: n.feature.name }]} onOpen={onOpen} />}
          {!!facts.length && <ul className="space-y-1 text-sm muted">{facts.map((f) => <li key={f} className="flex gap-2"><ArrowRight className="mt-0.5 size-3.5 shrink-0 rtl:rotate-180" />{f}</li>)}</ul>}
          <p className="text-xs muted"><span>In the registry since</span> <span data-no-translate>{fmtDateTime(n.firstSeenAt)}</span></p>
        </>}
        {tab === "who" && <Who n={n} />}
        {tab === "history" && <HistoryList items={n.history} />}
      </div>
    </>
  );
}
const Links = ({ title, text, items, onOpen }: { title: string; text?: string; items: { key: string; name: string }[]; onOpen: (key: string) => void }) => <section><h3 className="text-sm font-bold">{title}</h3>{text && <p className="text-xs muted">{text}</p>}<div className="mt-2 flex flex-wrap gap-1.5">{items.map((x) => <button key={x.key} type="button" onClick={() => onOpen(x.key)} className="rounded-full border px-3 py-1 text-xs font-semibold hover:border-(--accent) hover:text-(--accent)">{x.name}</button>)}</div></section>;

const local = (v: string | null) => { if (!v) return ""; const d = new Date(v); return new Date(+d - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
const num = (s: string) => (s.trim() === "" || isNaN(Number(s)) ? undefined : Number(s));
/** The rule of the chosen scope with all its details. */
function Setting({ n, scope }: { n: Info; scope: Scope }) {
  const { change, busy } = useChange(); const own = n.standing.find((r) => r.scope === scope.scope && (r.tenantId ?? null) === scope.tenantId && (r.target ?? null) === scope.target);
  const from = () => ({ e: { ...(own?.effect ?? {}) } as Effect, strict: own?.strict ?? true, startsAt: local(own?.startsAt ?? null), until: local(own?.until ?? null) });
  const [f, setF] = useState(from); const [seen, setSeen] = useState(own?.at ?? null); if ((own?.at ?? null) !== seen) { setSeen(own?.at ?? null); setF(from()); }
  const has = (k: keyof Effect) => n.options.parts.includes(k); const put = (p: Partial<Effect>) => setF((x) => ({ ...x, e: { ...x.e, ...p } })); const state = f.e.state ?? (scope.scope === "GLOBAL" ? "on" : undefined);
  const rules = n.kind !== "field" || n.saved;
  const save = () => { const e = Object.fromEntries(Object.entries(f.e).filter(([, v]) => v !== undefined && v !== "" && v !== null)) as Effect; if (scope.scope === "GLOBAL" && e.state === "on") delete e.state; const c: Change = { node: n.key, ...at(scope), effect: Object.keys(e).length ? e : null, strict: f.strict, startsAt: f.startsAt ? fromLocal(f.startsAt) : null, until: f.until ? fromLocal(f.until) : null }; void change([c]); };
  return (
    <section className="rounded-2xl border p-4">
      <h3 className="flex flex-wrap items-center gap-2 text-sm font-bold"><span>Setting for</span><Badge tone="accent"><span data-no-translate={scope.scope === "GLOBAL" ? undefined : ""}>{scope.name}</span></Badge></h3>
      {n.fixed && <p className="mt-3 rounded-xl bg-(--surface-2) px-3 py-2 text-xs">{n.fixed}</p>}
      <div role="radiogroup" aria-label="State" className="mt-3 grid grid-cols-2 gap-2">
        {scope.scope !== "GLOBAL" && <StateCard on={!state} title="Follow the wider setting" text="No setting of its own" onClick={() => put({ state: undefined })} />}
        {n.options.states.map((k) => <StateCard key={k} on={state === k} title={STATE[k].name} text={STATE[k].text} tone={STATE[k].tone} disabled={k !== "on" && !!n.fixed} onClick={() => put({ state: k })} />)}
      </div>
      {n.kind === "field" && !n.saved && <p className="mt-3 text-xs muted">A search, filter or preview field. It can be hidden and renamed; nothing is saved from it.</p>}
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        {has("label") && <Field label="Another name" hint="Empty: the usual name"><Input value={f.e.label ?? ""} maxLength={80} placeholder={n.name} onChange={(e) => put({ label: e.target.value })} /></Field>}
        {has("order") && scope.scope !== "USER" && <Field label="Place in the menu" hint="1 is the first"><Input inputMode="numeric" value={f.e.order ?? ""} onChange={(e) => put({ order: num(e.target.value) })} /></Field>}
        {has("hint") && <Field label="Help text below the field"><Input value={f.e.hint ?? ""} maxLength={300} onChange={(e) => put({ hint: e.target.value })} /></Field>}
        {has("level") && <Field label="Access at most"><Select value={f.e.level ?? ""} onChange={(e) => put({ level: (e.target.value || undefined) as AccessLevel | undefined })}><option value="">As the company decides</option><option value="view">View</option><option value="edit">Edit</option><option value="full">Full</option></Select></Field>}
        {has("required") && rules && <Field label="Needed"><Select value={f.e.required === undefined ? "" : f.e.required ? "1" : "0"} onChange={(e) => put({ required: e.target.value === "" ? undefined : e.target.value === "1" })}><option value="">As built</option><option value="1">Required</option><option value="0">Optional</option></Select></Field>}
        {has("default") && rules && <Field label="Usual value" required={n.needsDefault && !!f.e.state && f.e.state !== "on"} hint="Stored in new records when nothing is entered"><Input value={f.e.default ?? ""} maxLength={500} onChange={(e) => put({ default: e.target.value })} /></Field>}
        {has("minLength") && rules && <><Field label="Shortest length"><Input inputMode="numeric" value={f.e.minLength ?? ""} onChange={(e) => put({ minLength: num(e.target.value) })} /></Field><Field label="Longest length"><Input inputMode="numeric" value={f.e.maxLength ?? ""} onChange={(e) => put({ maxLength: num(e.target.value) })} /></Field><Field label="Lowest number"><Input inputMode="decimal" value={f.e.min ?? ""} onChange={(e) => put({ min: num(e.target.value) })} /></Field><Field label="Highest number"><Input inputMode="decimal" value={f.e.max ?? ""} onChange={(e) => put({ max: num(e.target.value) })} /></Field>
          <Field label="Pattern" hint="A regular expression, for example ^[A-Z]{2}-\d+$"><Input value={f.e.pattern ?? ""} maxLength={120} onChange={(e) => put({ pattern: e.target.value })} data-no-translate /></Field><Field label="Message when it does not fit"><Input value={f.e.patternText ?? ""} maxLength={200} onChange={(e) => put({ patternText: e.target.value })} /></Field></>}
        <Field label="Begins" hint="Empty: now"><Input type="datetime-local" value={f.startsAt} onChange={(e) => setF({ ...f, startsAt: e.target.value })} /></Field>
        <Field label="Ends" hint="Empty: stays until you change it"><Input type="datetime-local" value={f.until} onChange={(e) => setF({ ...f, until: e.target.value })} /></Field>
      </div>
      {scope.scope !== "USER" && <div className="mt-4"><ToggleRow label="Nothing below may open it again" checked={f.strict} onChange={(strict) => setF({ ...f, strict })} /><p className="ms-13 mt-1 text-xs muted">Switched off, you can still open it here for a single company, workspace, role or person. Companies themselves never can.</p></div>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">{own && <Button variant="ghost" icon={<Undo2 className="size-4" />} disabled={busy} onClick={() => void change([{ node: n.key, ...at(scope), effect: null }])}>Remove this setting</Button>}<Button loading={busy} onClick={save}>Save setting</Button></div>
    </section>
  );
}
const StateCard = ({ on, title, text, tone, onClick, disabled }: { on: boolean; title: string; text: string; tone?: string; onClick: () => void; disabled?: boolean }) => <button type="button" role="radio" aria-checked={on} disabled={disabled} onClick={onClick} className={cx("rounded-xl border-2 px-3 py-2 text-start transition disabled:cursor-not-allowed disabled:opacity-35", on ? "border-(--accent)! bg-[color-mix(in_oklab,var(--accent)_10%,transparent)]" : "hover:border-(--muted)")}><span className="flex items-center gap-2 text-sm font-bold">{tone && <span aria-hidden className={cx("size-2.5 rounded-full", `ctl-${tone}`)} />}{title}</span><span className="block text-xs muted">{text}</span></button>;

/** Companies with the part, and inside a company its workspaces, roles and people. */
function Who({ n }: { n: Info }) {
  const { data, error } = useApi<CompanyRow[]>(`/console/control/access?key=${encodeURIComponent(n.key)}`); const [open, setOpen] = useState<string | null>(null); const { change, busy } = useChange(); const [q, setQ] = useState("");
  if (error) return <p className="text-sm text-(--bad)">{errorText(error)}</p>; if (!data) return <Skeleton className="h-40" />;
  const has = data.filter((c) => c.state === "on" || c.state === "readonly").length; const list = data.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
  return (
    <div className="space-y-3">
      <p className="text-sm"><b className="tabular-nums">{`${has} / ${data.length}`}</b> <span className="muted">companies have it</span></p>
      {data.length > 8 && <Input aria-label="Search companies" placeholder="Search companies" value={q} onChange={(e) => setQ(e.target.value)} />}
      <ul className="divide-y rounded-2xl border">{list.map((c) => { const on = c.state === "on" || c.state === "readonly"; return (
        <li key={c.id}><div className="flex flex-wrap items-center gap-2 px-3 py-2.5">
          <button type="button" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? null : c.id)} className="flex min-w-40 flex-1 items-center gap-2 text-start"><ChevronRight className={cx("size-4 shrink-0 transition-transform", open === c.id ? "rotate-90" : "rtl:rotate-180")} /><span className="min-w-0"><span className="block font-semibold" data-no-translate>{c.name}</span><span className="block text-xs muted"><span data-no-translate>{c.plan}</span>{c.why && <> · <span>{c.why}</span></>}{c.single > 0 && <> · <span>{`${c.single} inside`}</span></>}</span></span></button>
          <StateBadge state={c.state} /><Button size="sm" variant={on ? "outline" : "primary"} disabled={busy} onClick={() => void change([{ node: n.key, scope: "TENANT", tenantId: c.id, effect: { state: on ? "off" : "on" } }])}>{on ? "Switch off" : "Switch on"}</Button>
        </div>{open === c.id && <Within n={n} company={c} />}</li>); })}</ul>
    </div>
  );
}
function Within({ n, company }: { n: Info; company: CompanyRow }) {
  const { data } = useApi<InsideRows>(`/console/control/access/${company.id}?key=${encodeURIComponent(n.key)}`); const { change, busy } = useChange(); if (!data) return <div className="p-3"><Skeleton className="h-16" /></div>;
  const line = (scope: "WORKSPACE" | "ROLE" | "USER", target: string, name: string, extra: string, state: ControlState | null, own: ControlState | null) => { const on = (state ?? own ?? "on") === "on" || (state ?? own) === "readonly"; return (
    <li key={`${scope}${target}`} className="flex flex-wrap items-center gap-2 px-3 py-1.5 text-sm"><span className="min-w-32 flex-1"><b className="font-semibold" data-no-translate={scope === "ROLE" ? undefined : ""}>{name}</b> <span className="text-xs muted">{extra}</span></span>{own && <Badge tone="info">Own setting</Badge>}{state && <StateBadge state={state} />}
      {own && <button type="button" title="Remove this setting" aria-label={`Remove this setting: ${name}`} disabled={busy} onClick={() => void change([{ node: n.key, scope, tenantId: company.id, target, effect: null }])} className="rounded-lg p-1.5 muted hover:bg-(--surface-2)"><Undo2 className="size-4" /></button>}
      <Button size="sm" variant="ghost" disabled={busy} onClick={() => void change([{ node: n.key, scope, tenantId: company.id, target, effect: { state: on ? "off" : "on" } }])}>{on ? "Switch off" : "Switch on"}</Button></li>); };
  const head = (t: string) => <h4 className="px-3 pt-3 text-xs font-bold uppercase tracking-wide muted">{t}</h4>; const role = (r: string) => data.roles.find((x) => x.key === r)?.name ?? r;
  return <div className="border-t bg-(--surface-2) pb-2">{!!data.workspaces.length && <>{head("Workspaces")}<ul>{data.workspaces.map((w) => line("WORKSPACE", w.id, w.name, w.people === 1 ? "1 person" : `${w.people} people`, w.own ? w.state : null, w.own))}</ul></>}{head("Roles")}<ul>{data.roles.map((r) => line("ROLE", r.key, r.name, r.people === 1 ? "1 person" : `${r.people} people`, null, r.own))}</ul>{head("People")}<ul>{data.people.map((p) => line("USER", p.id, p.name, role(p.role), p.state, p.own))}</ul></div>;
}

export const WHAT: Record<string, string> = { RULE: "Setting", REMOVED: "Setting removed", ENDED: "Ended by itself", STARTED: "Began by itself", REGISTRY: "New in the program", CUSTOM_FIELD: "Own field", ENTRY: "Master Data entry", FEATURE: "Changed on another page" };
export function HistoryList({ items, onOpen }: { items: Entry[]; onOpen?: (key: string) => void }) {
  const { undo, busy } = useChange(); if (!items.length) return <p className="flex items-center gap-2 text-sm muted"><History className="size-4" />Nothing was changed yet.</p>;
  return <ol className="space-y-2">{items.map((h) => <li key={h.id} className="rounded-2xl border px-4 py-3 text-sm">
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1">{onOpen && /^(feature|module|section|entry|page|form|field|widget|list|operation):/.test(h.node) ? <button type="button" onClick={() => onOpen(h.node)} className="font-bold hover:underline">{h.nodeName}</button> : <b>{h.nodeName}</b>}<Badge>{WHAT[h.kind] ?? h.kind}</Badge><span className="text-xs muted"><span>{SCOPE[h.scope]}</span>{(h.tenantName || h.targetName) && <span data-no-translate>: {[h.tenantName, h.targetName].filter(Boolean).join(", ")}</span>}</span><span className="flex-1" />{["RULE", "REMOVED", "ENDED"].includes(h.kind) && <Button size="sm" variant="ghost" disabled={busy} icon={<Undo2 className="size-3.5" />} onClick={() => void undo(h.id)}>Take back</Button>}</div>
    {["RULE", "REMOVED", "ENDED"].includes(h.kind) && <div className="mt-1.5 flex flex-wrap items-center gap-2"><EffectText effect={h.before?.effect} /><ArrowRight className="size-3.5 muted rtl:rotate-180" /><EffectText effect={h.after?.effect} /></div>}
    <p className="mt-1.5 text-xs muted"><span data-no-translate>{h.byName ?? "SampBidx"} · {fmtDateTime(h.at)}</span>{h.reason && <> · <span data-no-translate>{h.reason}</span></>}</p>
  </li>)}</ol>;
}
