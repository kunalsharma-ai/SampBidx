"use client";
import { Children, Fragment, ReactElement, ReactNode, SelectHTMLAttributes, isValidElement, useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { cx } from "@/lib/format";
import { usePopover } from "./popover";
import { useFieldControl, type Registered } from "@/lib/controls";

interface Opt { value: string; label: ReactNode; text: string; group?: string; disabled?: boolean; own?: boolean }
const textOf = (n: ReactNode): string => (n === null || n === undefined || typeof n === "boolean" ? "" : typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(textOf).join("") : isValidElement(n) ? textOf((n as ReactElement<{ children?: ReactNode }>).props.children) : "");
/** Reads <option> and <optgroup>, also inside lists and fragments. */
function read(children: ReactNode, out: Opt[] = [], group?: string): Opt[] {
  Children.forEach(children, (c) => {
    if (!isValidElement(c)) return; const p = (c as ReactElement<Record<string, unknown>>).props as { value?: string | number; children?: ReactNode; label?: string; disabled?: boolean; hidden?: boolean; "data-no-translate"?: unknown };
    if (c.type === "option") { if (!p.hidden) out.push({ value: String(p.value ?? textOf(p.children)), label: p.children, text: textOf(p.children), group, disabled: p.disabled, own: p["data-no-translate"] !== undefined }); }
    else if (c.type === "optgroup") read(p.children, out, p.label); else read(p.children, out, group);
  });
  return out;
}

/**
 * A dropdown for short closed lists. It is written like a <select> with <option>s, and looks and works like
 * every other dropdown of the application: search from nine entries, arrow keys, typing to jump, Escape to close.
 */
export function Select({ className, children, value, defaultValue, onChange, disabled: given, required, id, title, autoFocus, name, reg, regIn, ...p }: SelectHTMLAttributes<HTMLSelectElement> & Registered) {
  const rule = useFieldControl({ reg, regIn }, p["aria-label"]); const disabled = given || rule.closed; if (rule.label) p["aria-label"] = rule.label;
  const opts = useMemo(() => read(children), [children]); const [own, setOwn] = useState(String(defaultValue ?? opts[0]?.value ?? "")); const cur = value === undefined ? own : String(value);
  const [open, setOpen] = useState(false); const [q, setQ] = useState(""); const [at, setAt] = useState(0); const list = useRef<HTMLUListElement>(null); const find = useRef<HTMLInputElement>(null); const typed = useRef({ text: "", at: 0 });
  const { anchor, show } = usePopover<HTMLButtonElement>(open, () => setOpen(false), 180); const box = useId(); const long = opts.length > 8;
  const now = opts.find((o) => o.value === cur); const s = q.trim().toLowerCase(); const shown = s ? opts.filter((o) => o.text.toLowerCase().includes(s)) : opts;
  const see = (i: number) => { setAt(i); requestAnimationFrame(() => list.current?.querySelector(`[data-i="${i}"]`)?.scrollIntoView({ block: "nearest" })); };
  const start = () => { if (disabled) return; setQ(""); setOpen(true); see(Math.max(0, opts.findIndex((o) => o.value === cur))); };
  useEffect(() => { if (!open) return; const t = setTimeout(() => (find.current ?? list.current)?.focus(), 0); return () => clearTimeout(t); }, [open]);
  const shut = () => { setOpen(false); anchor.current?.focus(); };
  const choose = (o?: Opt) => { if (!o || o.disabled) return; shut(); if (o.value === cur) return; setOwn(o.value); const target = { value: o.value, name: name ?? "" }; onChange?.({ target, currentTarget: target, preventDefault() {}, stopPropagation() {} } as unknown as React.ChangeEvent<HTMLSelectElement>); };
  const move = (d: number) => { let i = at; for (let n = 0; n < shown.length; n++) { i = Math.min(shown.length - 1, Math.max(0, i + d)); if (!shown[i]?.disabled) break; } see(i); };
  const jump = (k: string) => { const t = Date.now(); typed.current = { text: t - typed.current.at < 800 ? typed.current.text + k : k, at: t }; return shown.findIndex((o) => !o.disabled && o.text.toLowerCase().startsWith(typed.current.text.toLowerCase())); };
  const keys = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); shut(); } else if (e.key === "Tab") setOpen(false);
    else if (e.key === "ArrowDown") { e.preventDefault(); move(1); } else if (e.key === "ArrowUp") { e.preventDefault(); move(-1); }
    else if (e.key === "Enter" || (e.key === " " && !long)) { e.preventDefault(); choose(shown[at]); }
    else if (!long && (e.key === "Home" || e.key === "End")) { e.preventDefault(); see(e.key === "Home" ? 0 : shown.length - 1); }
    else if (!long && e.key.length === 1 && !e.ctrlKey && !e.metaKey) { const i = jump(e.key); if (i >= 0) see(i); }
  };
  if (rule.hidden) return null;
  return (
    <>
      <button ref={anchor} id={id} type="button" role="combobox" aria-haspopup="listbox" aria-expanded={open} aria-controls={box} aria-required={required} aria-label={p["aria-label"]} aria-invalid={p["aria-invalid"]} title={title} disabled={disabled} autoFocus={autoFocus} data-open={open || undefined}
        onClick={(e) => { e.preventDefault(); if (open) setOpen(false); else start(); }} onKeyDown={(e) => { if (open) return keys(e); if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); start(); } else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey) { const i = jump(e.key); if (i >= 0) { start(); see(i); } } }}
        className={cx("inp sel flex items-center gap-2 text-start", className)}>
        <span className={cx("min-w-0 flex-1 truncate", (!now || !cur) && "muted")} {...(now?.own ? { "data-no-translate": "" } : {})}>{now?.label ?? "Choose"}</span><ChevronDown aria-hidden className={cx("size-4 shrink-0 muted transition-transform duration-200", open && "rotate-180")} />
      </button>
      {name && <input type="hidden" name={name} value={cur} />}
      {show(<div onKeyDown={keys} className="overflow-hidden rounded-2xl">
        {long && <div className="flex items-center gap-2 border-b px-3"><Search className="size-4 shrink-0 muted" /><input ref={find} value={q} aria-label="Search the list" aria-controls={box} placeholder="Type to search" onChange={(e) => { setQ(e.target.value); setAt(0); }} className="bare min-w-0 flex-1 bg-transparent py-2.5 text-sm" /></div>}
        <ul ref={list} id={box} role="listbox" tabIndex={-1} className="bare scroll-thin max-h-64 overflow-y-auto p-1.5">
          {shown.map((o, i) => <Fragment key={`${o.value}-${i}`}>{o.group && o.group !== shown[i - 1]?.group && <li role="presentation" className="px-2.5 pb-1 pt-2 text-[0.7rem] font-bold uppercase tracking-wide muted">{o.group}</li>}
            <li data-i={i} role="option" aria-selected={o.value === cur} aria-disabled={o.disabled} onMouseEnter={() => setAt(i)} onClick={(e) => { e.preventDefault(); choose(o); }} className={cx("opt flex cursor-pointer items-start gap-2 rounded-xl px-2.5 py-2 text-sm leading-5", i === at && "opt-at", o.value === cur && "font-bold text-(--accent)", o.disabled && "cursor-not-allowed opacity-45")} {...(o.own ? { "data-no-translate": "" } : {})}><span className="min-w-0 flex-1 break-words">{o.label}</span>{o.value === cur && <Check aria-hidden className="size-4 shrink-0 translate-y-0.5" />}</li></Fragment>)}
          {!shown.length && <li className="px-2.5 py-2 text-sm muted">Nothing found</li>}
        </ul></div>)}
    </>
  );
}
