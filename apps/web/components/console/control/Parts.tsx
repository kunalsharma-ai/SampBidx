"use client";
import { useEffect, useState, type ReactNode } from "react";
import { ChevronRight, Lock, Search, SlidersHorizontal, X } from "lucide-react";
import { Badge, Button, Empty, Input, Select, Skeleton, errorText } from "@/components/ui";
import { Pager } from "@/components/features/ops/bits";
import { useApi } from "@/lib/hooks";
import { cx } from "@/lib/format";
import { KIND, StateSwitch, at, scopeQuery, useChange, withState, type NodeItem, type Scope } from "./kit";

export type Listing = { total: number; page: number; size: number; items: NodeItem[] };
const url = (q: Record<string, string | undefined>) => `/console/control/nodes?${new URLSearchParams(Object.entries(q).filter((x): x is [string, string] => !!x[1]))}`;
export interface RowTools { scope: Scope; open: (key: string) => void; picked: Map<string, NodeItem>; pick: (n: NodeItem) => void }

/** One part with its state. Parts with others inside can be opened in place. */
export function Row({ n, tools, depth = 0, path }: { n: NodeItem; tools: RowTools; depth?: number; path?: boolean }) {
  const [open, setOpen] = useState(false); const { Icon } = KIND[n.kind]; const label = n.effect?.label; const described = typeof n.data.description === "string" ? n.data.description : n.kind === "page" || n.kind === "operation" ? String(n.data.path ?? "") : "";
  return (
    <li>
      <div className="ctl-row flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:px-4" style={{ paddingInlineStart: `${0.75 + depth * 1.5}rem` }}>
        <input type="checkbox" aria-label={`Select ${n.name}`} checked={tools.picked.has(n.key)} onChange={() => tools.pick(n)} className="size-4 shrink-0 accent-(--accent)" />
        {n.children > 0 && n.kind !== "feature" ? <button type="button" aria-expanded={open} aria-label={open ? `Close ${n.name}` : `Open ${n.name}`} onClick={() => setOpen(!open)} className="rounded-lg p-1 hover:bg-(--surface-2)"><ChevronRight className={cx("size-4 transition-transform", open ? "rotate-90" : "rtl:rotate-180")} /></button> : !["feature", "operation", "widget"].includes(n.kind) && <span className="w-6 shrink-0" aria-hidden />}
        <span aria-hidden className="grid size-8 shrink-0 place-items-center rounded-xl border bg-(--surface-2) text-(--accent-3)"><Icon className="size-4" /></span>
        <button type="button" onClick={() => tools.open(n.key)} className="min-w-40 flex-1 text-start">
          <span className="flex flex-wrap items-center gap-1.5 font-semibold"><span>{n.name}</span>{label && <span className="text-(--accent)" data-no-translate>→ {label}</span>}{n.fresh && <Badge tone="accent">New</Badge>}{n.state === "not_included" && <Badge>Not in the plan</Badge>}{n.fixed && <span title={n.fixed}><Lock aria-label="Only with its form" className="size-3.5 muted" /></span>}{n.others > 0 && <Badge tone="info">{n.others === 1 ? "1 special setting" : `${n.others} special settings`}</Badge>}{n.until && <Badge tone="warn">For a time</Badge>}</span>
          {(path || described) && <span className="mt-0.5 block text-xs muted">{path ? [KIND[n.kind].name, ...n.path.map((p) => p.name)].map((x, i) => <span key={i}>{i > 0 && " › "}<span>{x}</span></span>) : <span data-no-translate={n.kind === "page" || n.kind === "operation" ? "" : undefined}>{described}</span>}</span>}
        </button>
        <StateSwitch n={n} scope={tools.scope} />
        <button type="button" onClick={() => tools.open(n.key)} aria-label={`Details of ${n.name}`} title="Details" className="rounded-lg p-1.5 hover:bg-(--surface-2)"><SlidersHorizontal className="size-4" /></button>
      </div>
      {open && <Inside parent={n.key} tools={tools} depth={depth + 1} />}
    </li>
  );
}
function Inside({ parent, tools, depth }: { parent: string; tools: RowTools; depth: number }) {
  const { data, error } = useApi<Listing>(url({ parent, size: "200", ...scopeQuery(tools.scope) }));
  if (error) return <p className="px-6 py-3 text-sm text-(--bad)">{errorText(error)}</p>; if (!data) return <div className="p-3"><Skeleton className="h-10" /></div>;
  return <ul className="ctl-inside">{data.items.map((n) => <Row key={n.key} n={n} tools={tools} depth={depth} />)}</ul>;
}

/** A list with search and filters, in groups when `group` gives a heading. */
export function Parts({ query, scope, open, group, size = 50, path, head, search = "", tree }: { query: Record<string, string>; scope: Scope; open: (key: string) => void; group?: (n: NodeItem) => string; size?: number; path?: boolean; head?: ReactNode; /** From the search over everything */ search?: string; /** Without a search the parts stand below each other instead of in one list */ tree?: Record<string, string> }) {
  const [text, setText] = useState(""); const [q, setQ] = useState(""); const [state, setState] = useState(""); const [page, setPage] = useState(1); const [picked, setPicked] = useState(new Map<string, NodeItem>()); const { change, busy } = useChange();
  useEffect(() => { const t = setTimeout(() => { setQ(text.trim()); setPage(1); }, 250); return () => clearTimeout(t); }, [text]);
  const key = JSON.stringify([query, scope, search]); useEffect(() => { setPage(1); setPicked(new Map()); }, [key]);
  const asked = [q, search].filter(Boolean).join(" "), found = !!asked || !!state; const { data, error, isLoading } = useApi<Listing>(url({ ...(tree && !found ? tree : query), q: asked, state, page: String(page), size: String(size), ...scopeQuery(scope) }));
  const tools: RowTools = { scope, open, picked, pick: (n) => setPicked((m) => { const x = new Map(m); if (!x.delete(n.key)) x.set(n.key, n); return x; }) };
  const groups = new Map<string, NodeItem[]>(); for (const n of data?.items ?? []) { const g = group && !(tree && !found) ? group(n) : ""; groups.set(g, [...(groups.get(g) ?? []), n]); }
  const all = async (s: "on" | "off" | "readonly" | "locked") => { const l = [...picked.values()].filter((n) => !(n.fixed && s !== "on")); if (l.length && (await change(l.map((n) => ({ node: n.key, ...at(scope), effect: withState(n, scope, s) }))))) setPicked(new Map()); };
  const whole = (data?.items.length ?? 0) > 0 && data!.items.every((n) => picked.has(n.key));
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-56 flex-1"><Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" /><Input aria-label="Search this list" className="ps-9" placeholder="Search this list" value={text} onChange={(e) => setText(e.target.value)} /></div>
        <Select aria-label="State" className="w-52" value={state} onChange={(e) => { setState(e.target.value); setPage(1); }}><option value="">All states</option><option value="closed">Off, locked or read only</option><option value="changed">Changed in any way</option><option value="open">Not changed</option></Select>
        {head}
      </div>
      {picked.size > 0 && <div role="status" className="card sticky top-20 z-20 flex flex-wrap items-center gap-2 border-(--accent)! px-4 py-2.5 text-sm"><b>{picked.size === 1 ? "1 part chosen" : `${picked.size} parts chosen`}</b><span className="flex-1" />{([["on", "On"], ["readonly", "Read only"], ["locked", "Locked"], ["off", "Off"]] as const).map(([k, l]) => <Button key={k} size="sm" variant={k === "off" ? "danger" : "outline"} disabled={busy} onClick={() => void all(k)}>{l}</Button>)}<button type="button" aria-label="Clear selection" onClick={() => setPicked(new Map())} className="rounded-lg p-1.5 hover:bg-(--surface-2)"><X className="size-4" /></button></div>}
      {error ? <div className="card p-6 text-sm text-(--bad)">{errorText(error)}</div> : !data ? <div className="space-y-2">{[1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-14" />)}</div> : !data.items.length ? <div className="card"><Empty title="Nothing found" text="Try another word, or choose all states." /></div> : (
        <div className={cx("space-y-4 transition-opacity", isLoading && "opacity-60")}>{[...groups].map(([g, items]) => <section key={g} className="card overflow-hidden">
          {g && <h3 className="flex items-center gap-2 border-b bg-(--surface-2) px-4 py-2.5 text-sm font-bold"><span className="flex-1">{g}</span><span className="text-xs font-semibold muted tabular-nums">{items.length}</span></h3>}
          <ul className="divide-y">{items.map((n) => <Row key={n.key} n={n} tools={tools} path={path || (found && !group)} />)}</ul>
        </section>)}
          <div className="flex flex-wrap items-center gap-3 text-xs muted"><label className="flex items-center gap-2"><input type="checkbox" className="size-4 accent-(--accent)" checked={whole} onChange={() => setPicked((m) => { const x = new Map(m); for (const n of data.items) if (whole) x.delete(n.key); else x.set(n.key, n); return x; })} />Choose everything on this page</label><span className="flex-1" /><span className="tabular-nums">{`${data.total} parts`}</span></div>
          {data.total > data.size && <Pager page={page} pageSize={data.size} total={data.total} onPage={setPage} />}
        </div>)}
    </div>
  );
}
