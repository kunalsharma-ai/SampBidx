"use client";
import { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, TextareaHTMLAttributes, forwardRef, isValidElement, useEffect, useState, createContext, useContext, useCallback } from "react";
import { AnimatePresence, motion, useMotionValue, useSpring, useTransform } from "motion/react";
import { AlertTriangle, ArrowLeft, Check, CheckCircle2, Download, Info, Loader2, Lock, Plus, RotateCcw, Send, Trash2, X, type LucideIcon } from "lucide-react";
import { cx, numLocale } from "@/lib/format";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { helpForPath } from "@sampbidx/core";
import { InfoTip } from "./InfoTip";
import { Prop, tone } from "@/components/roles";
import { sectionFor } from "@/lib/sections";
import { fieldLook } from "./fieldLook";
import { Layer, useDialog } from "./layer";
import { FieldId, useControls, useFieldControl, type Registered } from "@/lib/controls";

import { Select } from "./select";
export { Select };
export { usePopover } from "./popover";
export { DropZone, FormSection, PickedFiles, SECTION_TONES, type SectionTone } from "./form";

/* ---------- Button ---------- */
/** The same action has the same sign everywhere. A button with an icon of its own, or a small one, keeps what it has. */
const SIGNS: [RegExp, LucideIcon][] = [[/^(save|update|confirm|apply|approve)\b/i, Check], [/^(cancel|close)\b/i, X], [/^(reset|clear|start over|undo)\b/i, RotateCcw], [/^(submit|send)\b/i, Send], [/^(delete|remove)\b/i, Trash2], [/^(add|new|create)\b/i, Plus], [/^download\b/i, Download], [/^back\b/i, ArrowLeft]];
const signOf = (c: ReactNode) => { const t = typeof c === "string" ? c : Array.isArray(c) && typeof c[0] === "string" ? c[0] : ""; const I = t && SIGNS.find(([r]) => r.test(t.trim()))?.[1]; return I ? <I aria-hidden className={cx("size-4 shrink-0", I === ArrowLeft && "rtl:rotate-180")} /> : null; };
/** The words inside something, to see how much room it needs. */
const wordsOf = (n: ReactNode): string => (typeof n === "string" || typeof n === "number" ? String(n) : Array.isArray(n) ? n.map(wordsOf).join("") : isValidElement(n) ? wordsOf((n.props as { children?: ReactNode }).children) : "");
type Variant = "primary" | "ghost" | "soft" | "danger" | "outline";
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean; icon?: ReactNode; size?: "sm" | "md" | "lg" }>(
  function Button({ variant = "primary", loading, icon, size = "md", className, children, disabled, ...p }, ref) {
    const base = "btn inline-flex items-center justify-center gap-2 font-semibold transition-all duration-150 active:scale-[0.97] disabled:opacity-50 disabled:pointer-events-none max-w-full shrink-0 select-none";
    const sizes = { sm: "text-xs px-3 h-8", md: "text-sm px-4 h-10", lg: "text-base px-6 h-12" }[size];
    // Short texts stay on one line. A long one may take two lines on a phone, and the button grows with it.
    const long = wordsOf(children).length > 24 ? "max-sm:h-auto max-sm:py-2 max-sm:shrink max-sm:text-balance sm:whitespace-nowrap " + { sm: "max-sm:min-h-8", md: "max-sm:min-h-10", lg: "max-sm:min-h-12" }[size] : "whitespace-nowrap";
    const v = {
      primary: "text-(--accent-ink) bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] shadow-[0_8px_24px_-10px_var(--accent)] hover:brightness-110 hover:-translate-y-px",
      soft: "bg-(--surface-2) text-(--text) border border-(--border) hover:border-[color-mix(in_oklab,var(--accent)_45%,transparent)] hover:-translate-y-px",
      ghost: "text-(--text) hover:bg-(--surface-2)",
      outline: "border border-(--border) bg-(--surface-solid) text-(--text) hover:border-(--accent) hover:text-(--accent) hover:-translate-y-px hover:shadow-md",
      danger: "text-white bg-[linear-gradient(135deg,var(--bad-fill,var(--bad)),color-mix(in_oklab,var(--bad-fill,var(--bad))_72%,#7f1d1d))] shadow-[0_8px_24px_-12px_var(--bad)] hover:brightness-110 hover:-translate-y-px",
    }[variant];
    return (
      <button ref={ref} data-variant={variant} className={cx(base, sizes, long, v, "rounded-(--radius-sm)", className)} disabled={disabled || loading} {...p}>
        {loading ? <Loader2 className="size-4 animate-spin" /> : icon ?? (size === "sm" ? null : signOf(children))}
        {children}
      </button>
    );
  },
);

/* ---------- Form fields ---------- */
/**
 * Label, help and message around one control. The icon and its colour come from the label (fieldLook.ts), or from the part of
 * the form it stands in. "Name *" and "Note (optional)" become markers; `required` and `optional` do the same.
 */
export function Field({ label: given, hint: help, error, children, info, className, required, optional, icon, reg, regIn }: Registered & { label: string; hint?: ReactNode; error?: string; children: ReactNode; info?: ReactNode; className?: string; required?: boolean; optional?: boolean; /** Another icon than the one found from the label, or none */ icon?: LucideIcon | null }) {
  // The Console Admin may hide, lock or rename every field, see lib/controls.tsx
  const rule = useFieldControl({ reg, regIn }, given); useUsual(rule, children);
  if (rule.hidden) return null;
  const label = rule.label ? `${rule.label}${/\s*(\*|\(optional\))$/i.exec(given)?.[0] ?? ""}` : given; const hint = rule.hint ?? (rule.patternText && !help ? rule.patternText : help);
  const star = /\s*\*$/.test(label), opt = /\s*\(optional\)$/i.test(label), text = label.replace(/\s*(\*|\(optional\))$/i, ""), look = fieldLook(text), Icon = icon === null ? null : icon ?? look.Icon;
  const must = rule.required || required || star || (isValidElement(children) && !!(children.props as { required?: boolean }).required);
  return (
    <label className={cx("fld block min-w-0", error && "fld-bad", className)} style={{ "--pick": look.tone } as React.CSSProperties}>
      <span className="mb-1.5 flex min-h-5 items-center gap-1.5 text-[0.8rem] font-semibold leading-tight">{Icon && <span aria-hidden className="fld-ic"><Icon className="size-3" /></span>}<span className="min-w-0 break-words" {...(rule.label ? { "data-no-translate": "" } : {})}>{text}</span>{rule.closed && <Lock className="size-3 shrink-0 muted" role="img" aria-label="Locked by the platform" />}{must && <span className="fld-must" title="Required">*<span className="sr-only">Required</span></span>}{(optional || opt) && !must && <span className="fld-opt">Optional</span>}{info}</span>
      <FieldId.Provider value={reg}>{rule.closed ? <fieldset disabled className="min-w-0 opacity-70">{children}</fieldset> : children}</FieldId.Provider>
      <AnimatePresence initial={false} mode="wait">{error ? <motion.span key="bad" role="alert" initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} className="mt-1.5 flex items-start gap-1 text-xs font-medium text-(--bad)"><AlertTriangle aria-hidden className="mt-px size-3.5 shrink-0" /><span className="min-w-0 break-words">{error}</span></motion.span> : hint ? <span key="hint" className="mt-1.5 block text-xs leading-snug muted">{hint}</span> : null}</AnimatePresence>
    </label>
  );
}
/** A hidden field the program needs is filled with the Console's usual value, so that the form can be sent. */
function useUsual(rule: { hidden: boolean; default?: string }, children: ReactNode) {
  const el = isValidElement(children) ? (children.props as { value?: unknown; onChange?: (v: unknown) => void }) : null; const need = rule.hidden && !!rule.default && el?.value === "" && !!el.onChange;
  useEffect(() => { if (!need || !el || !isValidElement(children)) return; const target = { value: rule.default }; el.onChange!([Input, Textarea, Select].includes(children.type as never) ? { target, currentTarget: target, preventDefault() {}, stopPropagation() {} } : rule.default); }, [need]); // eslint-disable-line react-hooks/exhaustive-deps
}
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & Registered & { invalid?: boolean }>(function Input({ invalid, className, reg, regIn, ...p }, ref) {
  const rule = useFieldControl({ reg, regIn }, p["aria-label"]); if (rule.hidden) return null; if (rule.closed) p.disabled = true; if (rule.label) p["aria-label"] = rule.label;
  return <input ref={ref} aria-invalid={invalid || undefined} className={cx("inp", className)} {...p} />;
});
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & Registered>(function Textarea({ className, reg, regIn, ...p }, ref) {
  const rule = useFieldControl({ reg, regIn }, p["aria-label"]); if (rule.hidden) return null; if (rule.closed) p.disabled = true; if (rule.label) p["aria-label"] = rule.label;
  return <textarea ref={ref} className={cx("inp min-h-28 resize-y", className)} {...p} />;
});
export function Toggle({ checked, onChange, label: given, disabled: off, reg, regIn }: Registered & { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  const rule = useFieldControl({ reg, regIn }, given); if (rule.hidden) return null; const label = rule.label ?? given, disabled = off || rule.closed;
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={cx("relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-40", checked ? "bg-[linear-gradient(135deg,var(--accent),var(--accent-2))]" : "bg-(--surface-2) border border-(--border)")}>
      <motion.span layout transition={{ type: "spring", stiffness: 500, damping: 32 }} className={cx("block size-5 rounded-full bg-white shadow", checked ? "ml-[22px]" : "ml-[2px]")} />
    </button>
  );
}

/** A switch with its text beside it; the text can be clicked too. */
export function ToggleRow({ label: given, reg, regIn, ...props }: Registered & { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  const rule = useFieldControl({ reg, regIn }, given); if (rule.hidden) return null; const label = rule.label ?? given, t = { ...props, disabled: props.disabled || rule.closed };
  return <div className="flex items-center gap-2.5 text-sm"><Toggle {...t} label={label} /><span className={cx("min-w-0", t.disabled ? "opacity-60" : "cursor-pointer")} onClick={() => !t.disabled && t.onChange(!t.checked)}>{label}</span></div>;
}

/* ---------- Badges ---------- */
export function Badge({ children, tone = "neutral", className }: { children: ReactNode; tone?: "neutral" | "ok" | "warn" | "bad" | "accent" | "info"; className?: string }) {
  const t = {
    neutral: "bg-(--surface-2) text-(--muted) border-(--border)",
    ok: "bg-[color-mix(in_oklab,var(--ok)_14%,transparent)] text-(--ok) border-[color-mix(in_oklab,var(--ok)_30%,transparent)]",
    warn: "bg-[color-mix(in_oklab,var(--warn)_16%,transparent)] text-(--warn) border-[color-mix(in_oklab,var(--warn)_30%,transparent)]",
    bad: "bg-[color-mix(in_oklab,var(--bad)_14%,transparent)] text-(--bad) border-[color-mix(in_oklab,var(--bad)_30%,transparent)]",
    accent: "bg-[color-mix(in_oklab,var(--accent)_14%,transparent)] text-(--accent) border-[color-mix(in_oklab,var(--accent)_30%,transparent)]",
    info: "bg-[color-mix(in_oklab,var(--accent-3)_14%,transparent)] text-[color-mix(in_oklab,var(--accent-3)_60%,var(--text))] border-[color-mix(in_oklab,var(--accent-3)_30%,transparent)]",
  }[tone];
  // A word or two stay on one line and keep their width. A sentence wraps inside its badge.
  const long = wordsOf(children).length > 18;
  return <span className={cx("inline-flex max-w-full items-center gap-1 border px-2.5 py-0.5 text-[0.72rem] font-semibold", long ? "min-w-0 rounded-xl text-start leading-snug" : "shrink-0 rounded-full whitespace-nowrap", t, className)}>{children}</span>;
}

const STATUS_TONE: Record<string, "neutral" | "ok" | "warn" | "bad" | "accent" | "info"> = {
  draft: "neutral", under_analysis: "info", procurement_pending: "info", quotation_prepared: "accent", approval_pending: "warn", approved: "ok", scheduled: "info",
  quotation_sent: "info", awaiting_response: "info", negotiation: "warn", revised: "accent", won: "ok", partially_won: "ok", lost: "bad", on_hold: "neutral",
  cancelled: "neutral", no_bid: "neutral", expired: "bad", converted_to_project: "ok",
  NEW: "accent", IN_REVIEW: "info", ASSIGNED: "info", IN_PROGRESS: "warn", QUOTED: "ok", CLOSED: "neutral", NO_BID: "neutral",
  ACTIVE: "ok", TRIAL: "info", INACTIVE: "neutral", SUSPENDED: "bad", ARCHIVED: "neutral",
  URGENT: "bad", HIGH: "warn", NORMAL: "neutral", LOW: "neutral",
};
export function StatusBadge({ status, label }: { status: string; label?: string }) {
  return <Badge tone={STATUS_TONE[status] ?? "neutral"}>{label ?? status.replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase())}</Badge>;
}

/* ---------- Animated number ---------- */
export function AnimatedNumber({ value, decimals = 0, prefix = "", suffix = "", className }: { value: number; decimals?: number; prefix?: string; suffix?: string; className?: string }) {
  const mv = useMotionValue(0);
  const spring = useSpring(mv, { stiffness: 90, damping: 22 });
  const text = useTransform(spring, (v) => `${prefix}${v.toLocaleString(numLocale(), { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`);
  useEffect(() => { mv.set(value); }, [value, mv]);
  return <motion.span className={cx("tabular-nums", className)}>{text}</motion.span>;
}

/* ---------- Modal ---------- */
/** The icon and colour of a dialog or a card come from its title, unless the caller chose them. */
const DANGER = /^(delete|remove|archive|reject|decline|cancel|end|revoke|stop)\b/i;
const titleLook = (t: ReactNode) => { const s = typeof t === "string" ? t : ""; return !s ? null : DANGER.test(s) ? { Icon: Trash2, tone: "#dc2626" } : fieldLook(s.replace(/^(add|new|edit|change|choose|create|save|set|open)\s+(an?\s+|the\s+)?/i, "")); };
/** Heading of a card with fields. */
export function CardTitle({ children, className }: { children: string; className?: string }) {
  const { Icon, tone } = titleLook(children)!;
  return <h2 className={cx("flex items-center gap-2.5 font-extrabold", className)} style={{ "--pick": tone } as React.CSSProperties}><span aria-hidden className="pick-solid grid size-8 shrink-0 place-items-center rounded-xl shadow-md"><Icon className="size-4" /></span><span className="min-w-0">{children}</span></h2>;
}
export function Modal({ open, onClose, title, text, icon, tone: own, children, wide, footer }: { open: boolean; onClose: () => void; title: ReactNode; /** One line below the title */ text?: ReactNode; icon?: LucideIcon; tone?: string; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  const auto = titleLook(title), Icon = icon ?? auto?.Icon, tone = own ?? auto?.tone;
  const box = useDialog(open, onClose);
  return (
    <Layer open={open}><AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" onClick={onClose} />
          <motion.div ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined}
            initial={{ y: 30, scale: 0.97, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} exit={{ y: 20, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className={cx("card bare relative flex max-h-[92dvh] w-full min-w-0 flex-col overflow-hidden bg-(--surface-solid)! text-start font-normal", wide ? "sm:max-w-4xl" : "sm:max-w-lg")}>
            <div className="modal-head flex shrink-0 items-center gap-3 border-b px-5 py-4 sm:px-6" style={{ "--pick": tone ?? "var(--accent)" } as React.CSSProperties}>
              {Icon && <span aria-hidden className="pick-solid grid size-10 shrink-0 place-items-center rounded-2xl shadow-md"><Icon className="size-5" /></span>}
              <div className="min-w-0 flex-1"><h2 className="text-lg font-extrabold leading-tight break-words">{title}</h2>{text && <p className="mt-0.5 text-sm muted">{text}</p>}</div>
              <button type="button" onClick={onClose} aria-label="Close" className="shrink-0 self-start rounded-full p-1.5 transition hover:rotate-90 hover:bg-(--surface-2)"><X className="size-5" /></button>
            </div>
            <div className="scroll-thin min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain px-5 py-5 sm:px-6">{children}</div>
            {footer && <div className="modal-foot flex shrink-0 flex-wrap justify-end gap-2 border-t px-5 py-3.5 sm:px-6">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence></Layer>
  );
}

/* ---------- Toasts ---------- */
type Toast = { id: number; tone: "ok" | "bad" | "info"; text: string };
const ToastCtx = createContext<(t: Omit<Toast, "id">) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
/** Keeps the messages off the buttons that go on, save or send: they move above the bar they would cover, and below it where there is no room above. */
function useClearOfButtons(on: boolean) {
  const [box, setBox] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!box || !on) return;
    const place = () => {
      box.style.translate = "none"; const r = box.getBoundingClientRect(); if (!r.height) return;
      const bars = [...document.querySelectorAll("[data-action-bar], .modal-foot")].map((b) => b.getBoundingClientRect()).filter((b) => b.height > 0 && b.left < r.right && b.right > r.left);
      const free = (y: number) => bars.every((b) => r.bottom + y <= b.top || r.top + y >= b.bottom);
      if (free(0)) return;
      const y = [...bars.map((b) => b.top - 12 - r.bottom), ...bars.map((b) => b.bottom + 12 - r.top)].filter((v) => r.top + v >= 8 && r.bottom + v <= window.innerHeight - 8 && free(v)).sort((a, b) => Number(a > 0) - Number(b > 0) || Math.abs(a) - Math.abs(b))[0];
      if (y !== undefined) box.style.translate = `0 ${y}px`;
    };
    // The size changes with every message, the place of the bar with scrolling and with what the page shows
    const size = new ResizeObserver(place); size.observe(box); size.observe(document.body); place();
    window.addEventListener("scroll", place, { capture: true, passive: true }); window.addEventListener("resize", place);
    return () => { size.disconnect(); window.removeEventListener("scroll", place, { capture: true }); window.removeEventListener("resize", place); };
  }, [box, on]);
  return setBox;
}
export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  // Colours are defined on the open workspace, so the messages are shown inside it.
  const [host, setHost] = useState<Element | null>(null);
  const push = useCallback((t: Omit<Toast, "id">) => {
    setHost(document.querySelector(".ws") ?? document.body);
    const id = Date.now() + Math.random();
    // Only the newest few: a burst of messages must never cover the page.
    setItems((s) => [...s, { ...t, id }].slice(-3));
    setTimeout(() => setItems((s) => s.filter((x) => x.id !== id)), 4200);
  }, []);
  const stack = useClearOfButtons(items.length > 0);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      {host && createPortal(
        <div ref={stack} className="toast-stack pointer-events-none fixed bottom-5 right-5 z-[60] flex w-[min(380px,90vw)] flex-col gap-2" aria-live="polite">
          <AnimatePresence>
            {items.map((t) => (
              <motion.div key={t.id} initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }} className="card pointer-events-auto flex items-start gap-3 rounded-xl! border-black/10! bg-[var(--surface-solid,#ffffff)]! px-4 py-3 text-sm text-[var(--text,#0f172a)] shadow-xl!">
                {t.tone === "ok" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-(--ok)" /> : t.tone === "bad" ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-(--bad)" /> : <Info className="mt-0.5 size-4 shrink-0 text-(--accent)" />}
                <span className="min-w-0 break-words">{t.text}</span>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>,
        host,
      )}
    </ToastCtx.Provider>
  );
}

/* ---------- Empty and skeleton ---------- */
/** Nothing to show yet: the 3D picture of the section, with the icon of the list as a small badge. */
export function Empty({ icon, title, text, action }: { icon?: ReactNode; title: string; text?: string; action?: ReactNode }) {
  const path = usePathname(); const sec = sectionFor(path ?? ""); const home = path === "/app" || path === "/console";
  return (
    <div className="flex flex-col items-center justify-center gap-2.5 px-5 py-9 text-center" style={tone(sec.c1, sec.c2)}>
      <motion.div initial={{ scale: 0.7, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 200, damping: 18 }} className="floaty relative" aria-hidden>
        <Prop name={home ? "empty" : sec.prop} size={104} />
        {icon && <span className="absolute -bottom-1 -end-1 grid size-9 place-items-center rounded-full border bg-(--surface-solid) text-(--accent) shadow-sm [&_svg]:size-4">{icon}</span>}
      </motion.div>
      <div className="mt-1 text-base font-bold">{title}</div>
      {text && <p className="max-w-sm text-sm muted">{text}</p>}
      {action}
    </div>
  );
}
export function Skeleton({ className }: { className?: string }) {
  return <div className={cx("skeleton", className)} />;
}

/* ---------- Tabs ---------- */
export function Tabs<T extends string>({ tabs, value, onChange }: { tabs: { key: T; label: ReactNode }[]; value: T; onChange: (v: T) => void }) {
  return (
    <div role="tablist" className="inline-flex flex-wrap gap-1 rounded-(--radius-sm) border bg-(--surface-2) p-1">
      {tabs.map((t) => (
        <button key={t.key} role="tab" aria-selected={value === t.key} onClick={() => onChange(t.key)} className={cx("relative rounded-[calc(var(--radius-sm)-4px)] px-3.5 py-1.5 text-sm font-semibold transition-colors", value === t.key ? "text-(--text)" : "muted hover:text-(--text)")}>
          {value === t.key && <motion.span layoutId="tab-pill" className="absolute inset-0 rounded-[calc(var(--radius-sm)-4px)] bg-(--surface-solid) shadow-sm" transition={{ type: "spring", stiffness: 500, damping: 35 }} />}
          <span className="relative min-w-0">{t.label}</span>
        </button>
      ))}
    </div>
  );
}

/* ---------- Page header ---------- */
/** The page's own information icon, looked up from the route (spec 10). */
export function PageInfo() {
  const path = usePathname();
  const h = path ? helpForPath(path) : null;
  return h ? <InfoTip entry={h.entry} /> : null;
}

/** The head of a page: the 3D picture and the two colours of its section beside the title. */
export function PageHeader({ title, subtitle, actions, info }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; info?: ReactNode }) {
  const path = usePathname() ?? ""; const sec = sectionFor(path);
  // A page the Console Admin renamed carries that name here as well
  const own = useControls()?.pages[path.replace(/^\/app(?=\/|$)/, "") || "/"]?.label;
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4" style={tone(sec.c1, sec.c2)}>
      <div className="flex min-w-0 max-w-full items-start gap-3.5 sm:gap-4">
        <motion.span className="page-pic" aria-hidden initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 20 }}><Prop name={sec.prop} size={58} /></motion.span>
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-xl font-extrabold tracking-tight wrap-anywhere min-[360px]:text-2xl md:text-[1.75rem]">{own ? <span data-no-translate>{own}</span> : <span className="min-w-0">{title}</span>}{info === undefined ? <PageInfo /> : info}</h1>
          {subtitle && <p className="mt-1 text-sm muted">{subtitle}</p>}
          <div className="page-rule" aria-hidden />
        </div>
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/* ---------- Error helper ---------- */
export function errorText(e: unknown) {
  const err = e as { message?: string; problems?: string[]; fields?: { message: string }[] };
  const extra = err.problems?.length ? `: ${err.problems.join("; ")}` : err.fields?.some((f) => f.message !== err.message) ? `: ${err.fields.map((f) => f.message).join("; ")}` : "";
  return `${err.message ?? "Something went wrong"}${extra}`;
}

export function Stagger({ children, className }: { children: ReactNode; className?: string }) {
  return <motion.div className={className} initial="hidden" animate="show" variants={{ hidden: {}, show: { transition: { staggerChildren: 0.05 } } }}>{children}</motion.div>;
}
export function Item({ children, className }: { children: ReactNode; className?: string }) {
  // Starts itself instead of waiting for the parent, so cards that load later never stay invisible.
  return <motion.div className={className} initial="hidden" animate="show" variants={{ hidden: { opacity: 0, y: 14 }, show: { opacity: 1, y: 0, transition: { type: "spring", stiffness: 260, damping: 26 } } }}>{children}</motion.div>;
}
