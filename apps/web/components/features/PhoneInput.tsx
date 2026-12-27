"use client";
import { useEffect, useId, useRef, useState } from "react";
import { Check, ChevronDown, Globe, Search } from "lucide-react";
import { DIAL_CODES, joinPhone, splitPhone } from "@sampbidx/core";
import { cx } from "@/lib/format";
import { usePopover } from "./ops/bits";

const LAST = "sbx-dial"; const LIST = [...DIAL_CODES].sort((a, b) => a.name.localeCompare(b.name));
/** The flags are pictures, because Windows has no flags in its fonts. */
export const Flag = ({ code, className }: { code: string; className?: string }) => /* eslint-disable-next-line @next/next/no-img-element */ <img src={`/flags/${code.toLowerCase()}.svg`} alt="" width={21} height={14} className={cx("h-3.5 w-[21px] shrink-0 rounded-[2px] object-cover ring-1 ring-black/10", className)} />;

/** Country code with its flag. Search by country, code or number. */
export function DialPicker({ code, onChange, disabled, className }: { code: string | null; onChange: (code: string) => void; disabled?: boolean; className?: string }) {
  const [open, setOpen] = useState(false); const [q, setQ] = useState(""); const [at, setAt] = useState(0); const input = useRef<HTMLInputElement>(null); const id = useId();
  const { anchor, show } = usePopover(open, () => setOpen(false), 280); const c = LIST.find((x) => x.code === code);
  useEffect(() => { if (open) { const t = setTimeout(() => input.current?.focus(), 0); return () => clearTimeout(t); } }, [open]);
  const s = q.trim().toLowerCase(); const shown = s ? LIST.filter((x) => `${x.name} ${x.code} ${x.dial}`.toLowerCase().includes(s)) : LIST;
  const choose = (v: string) => { try { localStorage.setItem(LAST, v); } catch { /* private window */ } onChange(v); setOpen(false); };
  return (
    <div ref={anchor} className="shrink-0" onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); } }}>
      <button type="button" disabled={disabled} aria-haspopup="listbox" aria-expanded={open} aria-label={`Country code: ${c ? `${c.name} ${c.dial}` : "Choose"}`} onClick={(e) => { e.preventDefault(); setQ(""); setAt(0); setOpen(!open); }} className={cx("inp flex items-center gap-1.5 px-2.5! disabled:opacity-60", className)}>
        {c ? <><Flag code={c.code} /><span className="tabular-nums" dir="ltr" data-no-translate>{c.dial}</span></> : <><Globe className="size-4 muted" /><span className="muted">Code</span></>}<ChevronDown className="size-3.5 shrink-0 muted" />
      </button>
      {show(<>
        <div className="flex items-center gap-2 border-b px-3"><Search className="size-4 shrink-0 muted" /><input ref={input} value={q} aria-label="Search the list" aria-controls={id} placeholder="Country or code" onChange={(e) => { setQ(e.target.value); setAt(0); }} onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setAt(Math.min(at + 1, shown.length - 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setAt(Math.max(at - 1, 0)); } else if (e.key === "Enter") { e.preventDefault(); if (shown[at]) choose(shown[at].code); } }} className="bare min-w-0 flex-1 bg-transparent py-2.5 text-sm" /></div>
        <ul id={id} role="listbox" className="scroll-thin max-h-60 overflow-y-auto py-1">
          {shown.map((x, i) => <li key={x.code} role="option" aria-selected={x.code === code} onMouseEnter={() => setAt(i)} onClick={(e) => { e.preventDefault(); choose(x.code); }} className={cx("flex cursor-pointer items-center gap-2.5 px-3 py-1.5 text-sm", i === at && "bg-(--surface-2)", x.code === code && "font-semibold text-(--accent)")}><Flag code={x.code} /><span className="min-w-0 flex-1 truncate">{x.name}</span><span className="text-xs tabular-nums muted" dir="ltr" data-no-translate>{x.dial}</span>{x.code === code && <Check className="size-4" />}</li>)}
          {!shown.length && <li className="px-3 py-1.5 text-sm muted">Nothing found</li>}
        </ul></>, "overflow-hidden")}
    </div>
  );
}

/**
 * A phone number with the country code in front, stored as one text ("+91 98765 43210"). An empty field starts with the country given,
 * otherwise with the last one chosen here. An older number without a code stays as it is until somebody chooses the code.
 */
export function PhoneInput({ value, onChange, country, disabled, invalid, placeholder, className }: { value: string; onChange: (v: string) => void; country?: string | null; disabled?: boolean; invalid?: boolean; placeholder?: string; className?: string }) {
  const [picked, setPicked] = useState<string | null>(null); const [last, setLast] = useState("IN");
  useEffect(() => { try { const v = localStorage.getItem(LAST); if (v) setLast(v); } catch { /* private window */ } }, []);
  const known = (c?: string | null) => (c && DIAL_CODES.some((x) => x.code === c) ? c : null);
  const p = splitPhone(value, picked ?? country); const code = p.code ?? (value.trim() ? null : picked ?? known(country) ?? known(last));
  return (
    <div className={cx("flex flex-wrap gap-1.5", className)}>
      <DialPicker code={code} disabled={disabled} onChange={(c) => { setPicked(c); if (p.number.trim()) onChange(joinPhone(c, p.code ? p.number : p.number.replace(/^\+/, ""))); else if (value) onChange(""); }} />
      <input type="tel" dir="ltr" autoComplete="tel-national" aria-label="Phone number" aria-invalid={invalid || undefined} disabled={disabled} value={p.number} maxLength={34} placeholder={placeholder} onChange={(e) => onChange(joinPhone(code, e.target.value))} className="inp min-w-0 flex-1 basis-28" />
    </div>
  );
}
