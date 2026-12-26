"use client";
import { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, forwardRef, useEffect, useId, useRef, useState } from "react";
import { cx } from "@/lib/format";

interface Around { label: string; icon?: ReactNode; error?: string; hint?: ReactNode; required?: boolean; note?: ReactNode; className?: string }
function Box({ id, label, icon, error, hint, required, note, className, trailing, children }: Around & { id: string; trailing?: ReactNode; children: ReactNode }) {
  return (
    <div className={cx("af", className)} data-invalid={error ? "1" : undefined}>
      <div className="af-top"><label htmlFor={id}>{label}{required && <b aria-hidden> *</b>}</label>{note}</div>
      <div className="af-box">{icon && <span className="af-ic">{icon}</span>}{children}{trailing}</div>
      {error ? <p id={`${id}-m`} className="af-err">{error}</p> : hint ? <p id={`${id}-m`} className="af-hint">{hint}</p> : null}
    </div>
  );
}

export const AuthField = forwardRef<HTMLInputElement, Around & InputHTMLAttributes<HTMLInputElement> & { trailing?: ReactNode; before?: ReactNode }>(function AuthField({ label, icon, error, hint, required, note, className, trailing, before, id, ...p }, ref) {
  const own = useId(); const i = id ?? own;
  return <Box {...{ label, icon, error, hint, required, note, className, trailing }} id={i}>{before}<input ref={ref} id={i} aria-required={required || undefined} aria-invalid={!!error || undefined} aria-describedby={error || hint ? `${i}-m` : undefined} {...p} /></Box>;
});

export function AuthSelect({ label, icon, error, hint, required, note, className, children, id, ...p }: Around & SelectHTMLAttributes<HTMLSelectElement>) {
  const own = useId(); const i = id ?? own;
  return <Box {...{ label, icon, error, hint, required, note, className }} id={i}><select id={i} aria-required={required || undefined} aria-invalid={!!error || undefined} {...p}>{children}</select></Box>;
}

/** The eye opens and closes; the text stays where it is. */
export function EyeButton({ shown, onToggle }: { shown: boolean; onToggle: () => void }) {
  return (
    <button type="button" className="af-eye" data-open={shown || undefined} aria-pressed={shown} aria-label={shown ? "Hide password" : "Show password"} onMouseDown={(e) => e.preventDefault()} onClick={onToggle}>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="3" /><path className="slash" pathLength="1" d="M4 4 L20 20" /></svg>
    </button>
  );
}

/** Tells people that Caps Lock is on, in space that is there already, so nothing moves. */
export function useCapsLock() {
  const [on, setOn] = useState(false);
  const check = (e: React.KeyboardEvent) => { if (typeof e.getModifierState === "function") setOn(e.getModifierState("CapsLock")); };
  return { on, props: { onKeyUp: check, onKeyDown: check, onBlur: () => setOn(false) } };
}
export const CapsNote = ({ on }: { on: boolean }) => <span className="af-caps" role="status">{on ? "Caps Lock is on" : ""}</span>;

/** True once the page answers to clicks. A form sent before that would lose what the browser filled in. */
export function useAwake() { const [on, set] = useState(false); useEffect(() => set(true), []); return on; }

export function AuthButton({ busy, done, children, icon, className, disabled, ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; done?: boolean; icon?: ReactNode }) {
  return (
    <button {...p} disabled={disabled || busy || done} aria-busy={busy || undefined} data-state={done ? "done" : busy ? "busy" : undefined} className={cx("ab", className)}>
      <span className="ab-in">{done ? <svg className="ab-tick" viewBox="0 0 24 24" aria-hidden><path pathLength="1" d="M4 12.5 L10 18 L20 6.5" /></svg> : busy ? <i className="ab-ring" aria-hidden /> : icon}<span>{children}</span></span>
    </button>
  );
}

/** Text field with suggestions. Anything can be typed unless `strict` is set. */
export function AuthCombo({ value, onChange, options, load, strict, ...a }: Around & { value: string; onChange: (v: string) => void; /** A fixed list: value and text */ options?: { value: string; text: string }[]; /** Or a list looked up while typing */ load?: (q: string) => Promise<string[]>; strict?: boolean; placeholder?: string; disabled?: boolean }) {
  const id = useId(); const { label, icon, error, hint, required, note, className, placeholder, disabled } = a;
  const shown = options?.find((o) => o.value === value)?.text ?? (options && strict ? "" : value);
  const [open, setOpen] = useState(false); const [q, setQ] = useState<string | null>(null); const first = strict ? 0 : -1; const [at, setAt] = useState(first); const [found, setFound] = useState<string[]>([]); const list = useRef<HTMLUListElement>(null);
  const text = q ?? shown; const ask = useRef(load); ask.current = load;
  useEffect(() => {
    if (!open || !ask.current) return; let on = true;
    const t = setTimeout(() => ask.current!(q ?? "").then((r) => on && setFound(r)).catch(() => on && setFound([])), 180);
    return () => { on = false; clearTimeout(t); };
  }, [open, q]);
  const s = (q ?? "").trim().toLowerCase();
  const rows = options ? (s ? options.filter((o) => `${o.text} ${o.value}`.toLowerCase().includes(s)) : options) : found.map((x) => ({ value: x, text: x }));
  const choose = (v: string) => { onChange(v); setQ(null); setOpen(false); };
  const close = () => { if (strict && q !== null) { const hit = options?.find((o) => o.text.toLowerCase() === s); if (hit) onChange(hit.value); } setQ(null); setOpen(false); };
  useEffect(() => { list.current?.children[at]?.scrollIntoView({ block: "nearest" }); }, [at]);
  return (
    <Box {...{ label, icon, error, hint, required, note, className: cx("relative", className) }} id={id} trailing={open && rows.length > 0 ? (
      <ul ref={list} id={`${id}-l`} role="listbox" className="af-list scroll-thin">{rows.slice(0, 260).map((o, i) => <li key={o.value} role="option" aria-selected={o.value === value} data-at={i === at || undefined} onMouseDown={(e) => { e.preventDefault(); choose(o.value); }}>{o.text}</li>)}</ul>
    ) : null}>
      <input id={id} role="combobox" aria-expanded={open} aria-controls={`${id}-l`} aria-autocomplete="list" aria-required={required || undefined} aria-invalid={!!error || undefined} autoComplete="off" placeholder={placeholder} disabled={disabled} value={text}
        onFocus={(e) => { setOpen(true); setAt(first); e.target.select(); }} onBlur={close}
        onChange={(e) => { setQ(e.target.value); setAt(first); setOpen(true); if (!strict) onChange(e.target.value); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setAt(Math.min(at + 1, rows.length - 1)); }
          else if (e.key === "ArrowUp") { e.preventDefault(); setAt(Math.max(at - 1, 0)); }
          else if (e.key === "Enter" && open && rows[at] && rows[at].text !== text) { e.preventDefault(); choose(rows[at].value); }
          else if (e.key === "Escape") setOpen(false);
        }} />
    </Box>
  );
}
