"use client";
import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, ChevronDown, Layers3, Lock, PencilLine, Plus, Search, SearchX, SlidersHorizontal } from "lucide-react";
import { fieldProblem, fieldsFor, fieldText, optionsNow, productsFor, RESEARCH, servicesFor, type BidChoice, type BidScope, type CatalogueFieldData, type EnabledEntry } from "@sampbidx/core";
import { Badge, Button, Empty, Skeleton, errorText } from "@/components/ui";
import { cx } from "@/lib/format";
import { useMe } from "@/lib/hooks";
import { AddService } from "./AddService";
import { FieldInput } from "./FieldInput";
import { EntryIcon, toneOf, useCatalogue } from "./look";

export const NO_CHOICE: BidChoice = { industryKey: "", productKeys: [], services: [], fields: {} };
const has = (e: EnabledEntry, q: string) => q.toLowerCase().split(/\s+/).every((w) => `${e.name} ${e.description ?? ""} ${e.data.aka ?? ""} ${e.data.category ?? ""}`.toLowerCase().includes(w));

/** What is still missing before somebody can go on. */
export function choiceProblem(c: BidChoice, entries: EnabledEntry[] | undefined, level = "super"): string | null {
  if (!entries) return "Loading"; if (!entries.some((e) => e.key === c.industryKey)) return "Choose an industry";
  if (productsFor(entries, c.industryKey).length && !c.productKeys.some((k) => entries.some((e) => e.key === k))) return "Choose at least one product";
  const services = c.services.filter((s) => entries.some((e) => e.key === s.key)); if (!services.length) return "Choose at least one service";
  for (const f of fieldsFor(entries, { ...c, serviceKeys: services.map((s) => s.key) })) { const d = f.data as CatalogueFieldData; if (d.roles?.length && !d.roles.includes(level)) continue; const p = fieldProblem(f.name, d, c.fields[f.key], c.fields); if (p) return p; }
  return null;
}
/** The choice without anything that is not in the catalogue (any more), so that an old draft never sends what was taken away. */
export function tidyChoice(c: BidChoice, entries: EnabledEntry[], before?: BidScope | null): BidChoice {
  const on = new Set(entries.map((e) => e.key)); const ok = (k: string, old?: { key: string }[]) => on.has(k) || !!old?.some((x) => x.key === k); const services = c.services.filter((s) => ok(s.key, before?.services)).map((s) => ({ key: s.key, subs: s.subs.filter((k) => ok(k, before?.services.find((x) => x.key === s.key)?.subs)) }));
  const ask = new Set(fieldsFor(entries, { ...c, serviceKeys: services.map((s) => s.key) }).map((f) => f.key)); return { industryKey: c.industryKey, productKeys: c.productKeys.filter((k) => ok(k, before?.products)), services, fields: Object.fromEntries(Object.entries(c.fields).filter(([k, v]) => ask.has(k) && v !== "" && v !== null && v !== undefined)) };
}

function Find({ value, onChange, label }: { value: string; onChange: (v: string) => void; label: string }) { return <div className="relative w-full sm:w-72"><Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><input type="search" aria-label={label} placeholder={label} className="inp ps-9!" value={value} onChange={(e) => onChange(e.target.value)} /></div>; }
export function Section({ n, title, text, aside, children }: { n: number; title: string; text?: string; aside?: ReactNode; children: ReactNode }) {
  return <motion.section layout="position" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }} aria-label={title} className="cat-panel p-4 sm:p-5"><div className="mb-4 flex flex-wrap items-center gap-3"><span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-full bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-sm font-extrabold text-(--accent-ink)">{n}</span><div className="min-w-0 flex-1 basis-52"><h2 className="font-extrabold leading-tight">{title}</h2>{text && <p className="text-sm muted">{text}</p>}</div>{aside}</div>{children}</motion.section>;
}
/** Arrow keys move between the cards, as in every group of choices. */
const arrows = (e: KeyboardEvent<HTMLElement>) => { const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!step) return; const all = [...e.currentTarget.querySelectorAll<HTMLButtonElement>("button[data-card]")]; const i = all.indexOf(document.activeElement as HTMLButtonElement); if (i < 0) return; e.preventDefault(); all[(i + step + all.length) % all.length]?.focus(); };

export function EntryCard({ e, on, onClick, role = "radio", foot }: { e: EnabledEntry; on: boolean; onClick: () => void; role?: "radio" | "checkbox"; foot?: ReactNode }) {
  return (
    <button type="button" data-card role={role} aria-checked={on} aria-label={e.name} onClick={onClick} className="cat-card" style={toneOf(e)}>
      <span className="cat-top flex w-full items-start justify-between gap-2"><EntryIcon e={e} /><span aria-hidden className="cat-tick"><Check className="size-3.5" strokeWidth={3} /></span></span>
      <span className="block min-w-0"><span className="block break-words font-bold leading-snug">{e.name}</span>{e.data.category && <span className="mt-0.5 block text-xs font-semibold muted">{e.data.category}</span>}{e.description && <span className="mt-1 line-clamp-3 block text-xs leading-relaxed muted">{e.description}</span>}</span>
      {foot && <span className="mt-auto block text-[0.7rem] font-semibold muted">{foot}</span>}
    </button>);
}

/**
 * Industry, products, services and the fields that belong to them. Everything comes from the catalogue of the organisation; nothing is written in the page.
 * `before` is what an existing bid already carries: it can stay there although it was taken out of the catalogue, but its industry cannot change.
 */
export function ChooseScope({ value: c, onChange, before, show }: { value: BidChoice; onChange: (c: BidChoice) => void; before?: BidScope | null; show?: boolean }) {
  const { data: me } = useMe(); const { data, error, mutate } = useCatalogue(); const [open, setOpen] = useState(!c.industryKey); const [q, setQ] = useState(""); const [find, setFind] = useState(""); const [cat, setCat] = useState(""); const [adding, setAdding] = useState(false);
  const all = useMemo(() => data?.entries ?? [], [data]); const industries = all.filter((e) => e.kind === "INDUSTRY"); const industry = industries.find((e) => e.key === c.industryKey);
  const products = productsFor(all, c.industryKey), services = servicesFor(all, c.industryKey, c.productKeys); const cats = all.filter((e) => e.kind === "CATEGORY" && services.some((s) => s.categoryKey === e.key));
  const fields = fieldsFor(all, { ...c, serviceKeys: c.services.map((s) => s.key) }).filter((f) => { const r = (f.data as CatalogueFieldData).roles; return !r?.length || r.includes(me?.level ?? ""); });
  if (error) return <div className="card"><Empty icon={<SearchX className="size-7" />} title="The catalogue could not be loaded" text={errorText(error)} action={<Button onClick={() => void mutate()}>Try again</Button>} /></div>;
  if (!data) return <div className="cat-grid" aria-busy="true">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-40" />)}</div>;
  if (!industries.length && !before) return <div className="card"><Empty icon={<Lock className="size-7" />} title="No industry is available yet" text="Your organisation has not been given an industry. Ask your Super Admin or the SampBidx team to switch one on." /></div>;
  const pick = (k: string) => { if (k !== c.industryKey) { onChange({ ...NO_CHOICE, industryKey: k }); setFind(""); setCat(""); } setOpen(false); };
  const setProducts = (productKeys: string[]) => { const still = new Set(servicesFor(all, c.industryKey, productKeys).map((s) => s.key)); onChange({ ...c, productKeys, services: c.services.filter((s) => still.has(s.key) || before?.services.some((x) => x.key === s.key)) }); };
  const toggle = (key: string) => onChange({ ...c, services: c.services.some((s) => s.key === key) ? c.services.filter((s) => s.key !== key) : [...c.services, { key, subs: [] }] });
  const sub = (key: string, k: string) => onChange({ ...c, services: c.services.map((s) => (s.key !== key ? s : { key, subs: s.subs.includes(k) ? s.subs.filter((x) => x !== k) : [...s.subs, k] })) });
  // A dropdown that follows another one loses a value that no longer fits.
  const setField = (key: string, v: unknown) => { const next = { ...c.fields, [key]: v }; for (const f of fields) { const d = f.data as CatalogueFieldData; if (d.dependsOn && next[f.key] !== undefined && !optionsNow(d, next).includes(String(next[f.key]))) delete next[f.key]; } onChange({ ...c, fields: next }); };
  const listed = industries.filter((e) => has(e, q)); const shown = services.filter((e) => (!cat || e.categoryKey === cat) && (!find || has(e, find) || all.some((x) => x.parentKey === e.key && has(x, find)))); const lost = before?.services.filter((s) => c.services.some((x) => x.key === s.key) && !services.some((x) => x.key === s.key)) ?? [];
  const closed = !!industry && !open; let n = 1; const chosen = c.services.length;
  const groups: [string, EnabledEntry[]][] = [...cats.map((k): [string, EnabledEntry[]] => [k.name, shown.filter((s) => s.categoryKey === k.key)]), [cats.length ? "More services" : "", shown.filter((s) => !cats.some((k) => k.key === s.categoryKey))]].filter(([, l]) => l.length) as [string, EnabledEntry[]][];
  return (
    <div className="cat space-y-5">
      {!before && <Section n={n++} title="Choose the industry" text={closed ? undefined : "The products, services and questions that follow fit the industry you choose."} aside={closed ? null : industries.length > 6 && <Find value={q} onChange={setQ} label="Search industries" />}>
        <AnimatePresence mode="wait" initial={false}>
          {closed ? <motion.div key="one" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} className="cat-card sm:flex-row! sm:items-center" data-on="true" style={toneOf(industry)}><EntryIcon e={industry!} size={58} /><div className="min-w-0 flex-1"><div className="text-lg font-extrabold leading-tight">{industry!.name}</div><p className="text-sm muted">{industry!.description}</p></div>{industries.length > 1 && <Button variant="outline" icon={<PencilLine className="size-4" />} onClick={() => setOpen(true)}>Change industry</Button>}</motion.div>
            : <motion.div key="all" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>{listed.length ? <div role="radiogroup" aria-label="Industry" className="cat-grid" onKeyDown={arrows}>{listed.map((e) => { const k = servicesFor(all, e.key, all.filter((x) => x.kind === "PRODUCT").map((x) => x.key)).length; return <EntryCard key={e.key} e={e} on={e.key === c.industryKey} onClick={() => pick(e.key)} foot={<>{k} {k === 1 ? "service" : "services"}</>} />; })}</div> : <Empty icon={<SearchX className="size-6" />} title="Nothing found" text="Try another word, or clear the search." action={<Button variant="soft" onClick={() => setQ("")}>Clear the search</Button>} />}</motion.div>}
        </AnimatePresence>
      </Section>}
      {(closed || before) && products.length > 0 && <Section n={n++} title="Choose the products" text="One or several. The services and questions below follow your choice." aside={products.length > 1 && <Button size="sm" variant="ghost" onClick={() => setProducts(c.productKeys.length === products.length ? [] : products.map((p) => p.key))}>{c.productKeys.length === products.length ? "Clear all" : "Choose all"}</Button>}>
        <div role="group" aria-label="Products" className="cat-grid" onKeyDown={arrows}>{products.map((e) => <EntryCard key={e.key} role="checkbox" e={e} on={c.productKeys.includes(e.key)} onClick={() => setProducts(c.productKeys.includes(e.key) ? c.productKeys.filter((k) => k !== e.key) : [...c.productKeys, e.key])} />)}</div>
      </Section>}
      {(closed || before) && (!products.length || c.productKeys.length > 0) && <Section n={n++} title="Choose the services" text="As many as the client asked for. Open a chosen service to say which parts are included." aside={<div className="flex flex-wrap items-center gap-2">{chosen > 0 && <Badge tone="accent">{chosen} chosen</Badge>}{data.canAdd && <Button size="sm" variant="soft" icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add New Service</Button>}</div>}>
        {services.length > 8 && <div className="mb-4 space-y-3"><Find value={find} onChange={setFind} label="Search services" />{cats.length > 1 && <div className="flex flex-wrap gap-1.5" role="group" aria-label="Category">{[{ key: "", name: "All" }, ...cats].map((k) => <button key={k.key} type="button" className="cat-chip" style={toneOf(industry)} aria-pressed={cat === k.key} onClick={() => setCat(k.key)}>{k.name}</button>)}</div>}</div>}
        {lost.length > 0 && <div className="mb-4 rounded-xl border border-dashed p-3 text-sm"><p className="mb-2 text-xs muted">On this bid, but no longer in your catalogue. They can stay; once removed they cannot be added again.</p><div className="flex flex-wrap gap-2">{lost.map((s) => <button key={s.key} type="button" className="cat-chip" aria-pressed onClick={() => toggle(s.key)}><Lock className="size-3" />{s.name}</button>)}</div></div>}
        {!services.length && !lost.length ? <Empty icon={<Layers3 className="size-7" />} title="No services yet" text={data.canAdd ? "This industry has no services so far. Add the first one." : "This industry has no services so far. Ask your Super Admin to add one."} action={data.canAdd && <Button icon={<Plus className="size-4" />} onClick={() => setAdding(true)}>Add New Service</Button>} />
          : !shown.length ? <Empty icon={<SearchX className="size-6" />} title="Nothing found" text="Try another word, or choose another category." action={<Button variant="soft" onClick={() => { setFind(""); setCat(""); }}>Show all services</Button>} />
            : <div className="space-y-5">{groups.map(([name, list]) => <div key={name}>{name && <h3 className="mb-2 text-xs font-bold uppercase tracking-wide muted">{name}</h3>}<div className="grid items-start gap-2.5 sm:grid-cols-2 xl:grid-cols-3">{list.map((e) => <ServiceTile key={e.key} e={e} tone={industry} subs={all.filter((x) => x.parentKey === e.key)} picked={c.services.find((s) => s.key === e.key)?.subs ?? null} onToggle={() => toggle(e.key)} onSub={(k) => sub(e.key, k)} />)}</div></div>)}</div>}
      </Section>}
      {(closed || before) && chosen > 0 && fields.length > 0 && <Section n={n++} title="Project details" text="These questions belong to the industry and the services you chose." aside={<SlidersHorizontal aria-hidden className="size-5 text-(--accent)" />}><div className="grid grid-flow-dense gap-4 sm:grid-cols-2 xl:grid-cols-3">{fields.map((f) => <FieldInput key={f.key} e={f} values={c.fields} show={show} onChange={(v) => setField(f.key, v)} />)}</div>{c.industryKey === RESEARCH && <p className="mt-4 text-xs muted">Country, target audience, methodology, sample size, length of interview and incidence follow in the step “Countries”.</p>}</Section>}
      {adding && <AddService industryKey={c.industryKey} productKeys={c.productKeys} entries={all} onClose={() => setAdding(false)} onDone={async (key) => { await mutate(); onChange({ ...c, services: [...c.services, { key, subs: [] }] }); setAdding(false); }} />}
    </div>);
}
function ServiceTile({ e, tone, subs, picked, onToggle, onSub }: { e: EnabledEntry; tone?: EnabledEntry; subs: EnabledEntry[]; picked: string[] | null; onToggle: () => void; onSub: (k: string) => void }) {
  const [open, setOpen] = useState(true); const on = picked !== null;
  return (
    <div className="min-w-0" style={toneOf(tone)}>
      <button type="button" role="checkbox" aria-checked={on} aria-label={e.name} className="cat-row" onClick={onToggle}><span aria-hidden className="cat-tick mt-0.5"><Check className="size-3.5" strokeWidth={3} /></span><span className="min-w-0 flex-1"><span className="block break-words text-sm font-bold leading-snug">{e.name}{e.own && <Badge className="ms-2" tone="info">Own</Badge>}</span>{e.description && <span className="mt-0.5 line-clamp-2 block text-xs muted">{e.description}</span>}</span></button>
      <AnimatePresence initial={false}>{on && subs.length > 0 && <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} className="overflow-hidden"><div className="ps-3 pt-2"><button type="button" aria-expanded={open} className="mb-1.5 flex items-center gap-1 text-xs font-semibold muted" onClick={() => setOpen(!open)}><ChevronDown className={cx("size-3.5 transition-transform", !open && "-rotate-90")} /><span>{picked!.length ? "Included parts" : "Parts, if you want to name them"}</span></button>{open && <div className="flex flex-wrap gap-1.5 pb-1">{subs.map((s) => <button key={s.key} type="button" className="cat-chip" aria-pressed={picked!.includes(s.key)} onClick={() => onSub(s.key)}>{picked!.includes(s.key) && <Check className="size-3" strokeWidth={3} />}<span>{s.name}</span></button>)}</div>}</div></motion.div>}</AnimatePresence>
    </div>);
}
/** What was chosen, in words of the day it was chosen. */
export function ScopeSummary({ s }: { s: BidScope }) {
  return <div className="space-y-4 text-sm">{s.products.length > 0 && <div><div className="mb-1.5 text-xs font-semibold muted">Products</div><div className="flex flex-wrap gap-1.5">{s.products.map((p) => <span key={p.key} className="cat-chip" data-on="true">{p.name}</span>)}</div></div>}
    <div><div className="mb-1.5 text-xs font-semibold muted">Services</div>{s.services.length ? <ul className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">{s.services.map((x) => <li key={x.key} className="min-w-0 rounded-xl border p-3"><b className="break-words">{x.name}</b>{x.subs.length > 0 && <div className="mt-0.5 text-xs muted">{x.subs.map((y) => y.name).join(", ")}</div>}</li>)}</ul> : <span className="muted">None named</span>}</div>
    {s.fields.length > 0 && <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-3">{s.fields.map((f) => <div key={f.key} className="min-w-0"><dt className="text-xs font-semibold muted">{f.label}{f.internal && <Badge className="ms-1.5">Team only</Badge>}</dt><dd className="whitespace-pre-line break-words" data-no-translate>{fieldText(f.type, f.value)}</dd></div>)}</dl>}</div>;
}
