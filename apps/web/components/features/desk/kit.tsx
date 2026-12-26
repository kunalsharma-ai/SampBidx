"use client";
import { ReactNode, useEffect, useState } from "react";
import { ArrowDown, ArrowUp, Bookmark, ChevronDown, Columns3, Download, FileSpreadsheet, FileText, FileType2, SlidersHorizontal, Trash2 } from "lucide-react";
import { AnimatedNumber, Badge, Button, Field, Input, Modal } from "@/components/ui";
import { canUse, useApi, useMe } from "@/lib/hooks";
import { del, post } from "@/lib/api";
import { cx } from "@/lib/format";
import { Picker, useAct, usePopover, type Option } from "../ops/bits";

export type Q = Record<string, string>;
export type SetQ = (next: Record<string, string | undefined | null>, keepPage?: boolean) => void;
export const pick = (q: Q, keys: string[]) => new URLSearchParams(Object.fromEntries(keys.filter((k) => q[k]).map((k) => [k, q[k]]))).toString();
/** Every address value except the ones that only steer the page. */
export const listQuery = (q: Q, drop: string[] = []) => new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([k, v]) => v && !["tab", "view", ...drop].includes(k)))).toString();
export const monthLabel = (m: string) => new Date(`${m}-15T00:00:00Z`).toLocaleDateString(undefined, { month: "short", timeZone: "UTC" });

/** One figure. Choosing it shows exactly the records it counted. */
export function Figure({ label, value, icon, tone = "var(--d1)", active, onClick, note, loud }: { label: string; value: number | undefined; icon: ReactNode; tone?: string; active?: boolean; onClick?: () => void; note?: string; loud?: boolean }) {
  return (
    <button type="button" aria-pressed={onClick ? !!active : undefined} disabled={!onClick} onClick={onClick} className={cx("desk-panel group relative min-w-0 overflow-hidden p-4 text-start transition duration-200 enabled:hover:-translate-y-0.5", active && "ring-2 ring-(--tone)")} style={{ ["--tone" as string]: tone }}>
      <span aria-hidden className="absolute -end-6 -top-6 size-20 rounded-full opacity-10 transition-transform duration-500 group-hover:scale-150" style={{ background: tone }} />
      <span className="relative flex items-center justify-between gap-2"><span className="grid size-8 shrink-0 place-items-center rounded-xl" style={{ color: tone, background: `color-mix(in oklab, ${tone} 13%, transparent)` }}>{icon}</span>{loud && !!value && <span aria-hidden className="desk-late size-2 rounded-full" style={{ background: tone }} />}</span>
      <span className="relative mt-3 block text-2xl font-extrabold leading-none tabular-nums">{value === undefined ? "–" : <AnimatedNumber value={value} />}</span>
      <span className="relative mt-1.5 block text-xs font-semibold leading-tight muted">{label}</span>{note && <span className="relative mt-0.5 block text-[0.68rem] muted">{note}</span>}
    </button>
  );
}
export const FigureGrid = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">{children}</div>;

/** Excel, CSV or PDF of what the filters show at this moment. */
export function ExportMenu({ path, query, disabled, label = "Export", feature = "dashboard_export" }: { path: string; query: string; disabled?: boolean; label?: string; /** The right that allows it */ feature?: string }) {
  const { data: me } = useMe(); const [open, setOpen] = useState(false); const { anchor, show } = usePopover(open, () => setOpen(false), 200);
  if (!canUse(me, feature)) return null;
  const url = (f: string) => { const p = new URLSearchParams(query); p.delete("page"); p.delete("pageSize"); p.set("format", f); return `/api${path}?${p}`; };
  return <div ref={anchor}><Button variant="outline" disabled={disabled} aria-haspopup="menu" aria-expanded={open} icon={<Download className="size-4" />} onClick={() => setOpen(!open)}>{label}<ChevronDown className="size-3.5" /></Button>
    {show(<div role="menu" className="p-1.5">{([["xlsx", "Excel", <FileSpreadsheet key="x" className="size-4" />], ["pdf", "PDF", <FileText key="p" className="size-4" />], ["csv", "CSV", <FileType2 key="c" className="size-4" />]] as const).map(([f, l, i]) => <a key={f} role="menuitem" href={url(f)} download onClick={() => setOpen(false)} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-semibold hover:bg-(--surface-2)">{i}{l}</a>)}</div>)}</div>;
}

/** Filters under a name of one's own. Each list keeps its own views. */
export function SavedViews({ view, q, apply }: { view: string; q: Q; apply: (q: Q) => void }) {
  const { data, mutate } = useApi<{ id: string; name: string; query: Q }[]>(`/ops/saved-filters?view=${view}`); const [open, setOpen] = useState(false); const [name, setName] = useState(""); const { act, busy } = useAct(); const query = Object.fromEntries(Object.entries(q).filter(([k]) => k !== "page" && k !== "tab"));
  return <><Button variant="outline" icon={<Bookmark className="size-4" />} onClick={() => setOpen(true)}>Saved views{!!data?.length && <Badge tone="accent">{data.length}</Badge>}</Button>
    <Modal open={open} onClose={() => setOpen(false)} title="Saved views"><div className="space-y-4"><div className="flex items-end gap-2"><Field label="Save the present view as" className="flex-1"><Input value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="Name of the view" /></Field><Button loading={busy === "save"} disabled={!name.trim() || !Object.keys(query).length} onClick={() => act("save", async () => { await post("/ops/saved-filters", { view, name, query }); setName(""); await mutate(); }, "View saved")}>Save</Button></div>{!Object.keys(query).length && <p className="text-xs muted">Choose a filter or a sorting first.</p>}
      <ul className="divide-y">{(data ?? []).map((s) => <li key={s.id} className="flex items-center gap-2 py-2"><button type="button" className="flex-1 text-start font-semibold hover:text-(--accent)" data-no-translate onClick={() => { apply(s.query); setOpen(false); }}>{s.name}</button><Button size="sm" variant="ghost" aria-label={`Delete ${s.name}`} icon={<Trash2 className="size-4" />} loading={busy === s.id} onClick={() => act(s.id, async () => { await del(`/ops/saved-filters/${s.id}`); await mutate(); })} /></li>)}{data?.length === 0 && <li className="py-2 text-sm muted">No saved views yet.</li>}</ul></div></Modal></>;
}

export function Filters({ q, set, items, children }: { q: Q; set: SetQ; items: { k: string; label: string; options: Option[]; single?: boolean }[]; children?: ReactNode }) {
  const [open, setOpen] = useState(false); const n = items.filter((i) => q[i.k]).length;
  return <><Button variant={n ? "soft" : "outline"} aria-expanded={open} icon={<SlidersHorizontal className="size-4" />} onClick={() => setOpen(!open)}>Filters{n > 0 && <Badge tone="accent">{n}</Badge>}</Button>
    {open && <div className="desk-panel order-last w-full p-4"><div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">{items.map((i) => <Field key={i.k} label={i.label}><Picker multiple={!i.single} label={i.label} options={i.options} value={q[i.k]?.split(",") ?? []} onChange={(v) => set({ [i.k]: v.join(",") || undefined })} placeholder="Any" /></Field>)}{children}</div><div className="mt-3 flex justify-end gap-2"><Button size="sm" variant="ghost" onClick={() => set(Object.fromEntries(items.map((i) => [i.k, undefined])))}>Clear filters</Button><Button size="sm" variant="soft" onClick={() => setOpen(false)}>Close</Button></div></div>}</>;
}

export type Col = { key: string; label: string; sort?: string; on?: boolean };
/** Which columns a person wants to see, remembered in this browser. */
export function useColumns(key: string, cols: Col[]) {
  const first = cols.filter((c) => c.on !== false).map((c) => c.key); const [on, setOn] = useState(first);
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { try { const c = JSON.parse(localStorage.getItem(key) ?? "null"); if (Array.isArray(c)) setOn(c); } catch { /* the usual columns */ } }, [key]);
  const save = (c: string[]) => { setOn(c); try { localStorage.setItem(key, JSON.stringify(c)); } catch { /* private mode */ } };
  return { shown: cols.filter((c) => on.includes(c.key)), on, save, reset: () => save(first), cols };
}
export function ColumnMenu({ c }: { c: ReturnType<typeof useColumns> }) {
  const [open, setOpen] = useState(false); const { anchor, show } = usePopover(open, () => setOpen(false), 240);
  return <div ref={anchor}><Button variant="outline" aria-expanded={open} icon={<Columns3 className="size-4" />} onClick={() => setOpen(!open)}>Columns</Button>{show(<div className="p-2"><div className="scroll-thin max-h-72 overflow-y-auto">{c.cols.map((x) => <label key={x.key} className="flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-(--surface-2)"><input type="checkbox" checked={c.on.includes(x.key)} onChange={() => c.save(c.on.includes(x.key) ? c.on.filter((k) => k !== x.key) : [...c.on, x.key])} />{x.label}</label>)}</div><Button size="sm" variant="ghost" className="mt-1 w-full" onClick={c.reset}>Usual columns</Button></div>)}</div>;
}
export function SortTh({ label, k, q, set, first = "asc" }: { label: string; k?: string; q: Q; set: SetQ; first?: "asc" | "desc" }) {
  if (!k) return <th>{label}</th>;
  const on = q.sort === k; const next = on ? (q.dir === "asc" ? "desc" : "asc") : first;
  return <th aria-sort={on ? (q.dir === "asc" ? "ascending" : "descending") : "none"}><button type="button" className="inline-flex items-center gap-1 whitespace-nowrap uppercase tracking-[inherit] hover:text-(--text)" onClick={() => set({ sort: k, dir: next })}>{label}{on && (q.dir === "asc" ? <ArrowUp className="size-3" /> : <ArrowDown className="size-3" />)}</button></th>;
}
/** What is chosen at the moment, each removable with one click. */
export function Chips({ items }: { items: { key: string; text: string; off: () => void }[] }) {
  if (!items.length) return null;
  return <div className="flex flex-wrap items-center gap-2">{items.map((i) => <button type="button" key={i.key} onClick={i.off} aria-label={`Remove: ${i.text}`} className="inline-flex max-w-64 items-center gap-1.5 rounded-full border bg-(--surface-solid) px-3 py-1 text-xs font-semibold hover:border-(--bad)"><span className="truncate">{i.text}</span><span aria-hidden>×</span></button>)}{items.length > 1 && <button type="button" className="text-xs font-semibold muted underline" onClick={() => items.forEach((i) => i.off())}>Clear all</button>}</div>;
}
export function Section({ title, note, actions, children, id }: { title: string; note?: string; actions?: ReactNode; children: ReactNode; id?: string }) {
  return <section id={id} className="scroll-mt-24"><div className="mb-3 flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-extrabold tracking-tight">{title}</h2>{note && <p className="text-xs muted">{note}</p>}</div>{actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}</div>{children}</section>;
}
export function DeskTabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: string; icon: ReactNode; count?: number }[]; value: T; onChange: (v: T) => void }) {
  return <div role="tablist" className="scroll-thin -mx-4 flex gap-1 overflow-x-auto border-b px-4 md:mx-0 md:px-0">{tabs.map((t) => <button key={t.key} type="button" role="tab" aria-selected={t.key === value} onClick={() => onChange(t.key)} className={cx("-mb-px flex shrink-0 items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-bold transition-colors", t.key === value ? "border-(--d1) text-(--d1)" : "border-transparent muted hover:text-(--text)")}>{t.icon}{t.label}{!!t.count && <span className="rounded-full bg-(--surface-2) px-1.5 text-xs tabular-nums">{t.count}</span>}</button>)}</div>;
}
