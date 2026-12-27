"use client";
import { useState } from "react";
import { Search, X } from "lucide-react";
import type { NoteLinkKind } from "@sampbidx/core";
import { usePopover } from "@/components/ui";
import { useApi } from "@/lib/hooks";
import { useRest } from "../parts";

/** Search for one of many: a record to link, or a colleague to share with. */
export function Finder<T extends { id: string }>({ url, value, placeholder, label, name, onPick, clear }: { url: (q: string) => string; value?: string; placeholder: string; label: string; name: (x: T) => { text: string; more?: string | null }; onPick: (x: T) => void; clear?: () => void }) {
  const [q, setQ] = useState(""); const [open, setOpen] = useState(false); const rest = useRest(q.trim()); const pop = usePopover<HTMLDivElement>(open, () => setOpen(false), 260); const { data } = useApi<T[]>(open ? url(rest) : null); const [at, setAt] = useState(0);
  const take = (x: T | undefined) => { if (!x) return; setOpen(false); setQ(""); onPick(x); };
  return <div ref={pop.anchor} className="relative"><Search aria-hidden className="pointer-events-none absolute start-3 top-1/2 size-4 -translate-y-1/2 muted" />
    <input className="inp ps-9! pe-9!" data-no-translate={value && !open ? true : undefined} role="combobox" aria-expanded={open} aria-label={label} placeholder={placeholder} value={open ? q : value ?? ""} onFocus={() => setOpen(true)} onClick={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); setAt(0); }} onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => Math.min(i + 1, (data?.length ?? 1) - 1)); } if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => Math.max(0, i - 1)); } if (e.key === "Enter" && open) { e.preventDefault(); take(data?.[at]); } if (e.key === "Tab") setOpen(false); }} />
    {value && clear && !open && <button type="button" aria-label="Clear" className="absolute end-2 top-1/2 -translate-y-1/2 p-1 muted" onClick={clear}><X className="size-4" /></button>}
    {pop.show(<ul className="p-1.5 text-sm" role="listbox">{data?.map((x, i) => { const n = name(x); return <li key={x.id} role="option" aria-selected={i === at}><button type="button" className="qn-row" aria-pressed={i === at} onMouseDown={(e) => e.preventDefault()} onClick={() => take(x)}><span data-no-translate>{n.text}{n.more && <small className="block muted">{n.more}</small>}</span></button></li>; })}{data && !data.length && <li className="px-3 py-2 muted">Nothing found</li>}{!data && <li className="px-3 py-2 muted">Searching…</li>}</ul>)}
  </div>;
}
export const RecordPick = ({ kind, value, onPick }: { kind: NoteLinkKind; value?: string; onPick: (r: { id: string; label: string } | null) => void }) => <Finder<{ id: string; label: string }> url={(q) => `/notes/records?kind=${kind}&q=${encodeURIComponent(q)}`} value={value} placeholder="Search by name or number" label="Search a record" name={(x) => ({ text: x.label })} onPick={onPick} clear={() => onPick(null)} />;
