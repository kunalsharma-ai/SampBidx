"use client";
import { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes, forwardRef, useEffect, useState, createContext, useContext, useCallback } from "react";
import { AnimatePresence, motion, useMotionValue, useSpring, useTransform } from "motion/react";
import { Loader2, X, CheckCircle2, AlertTriangle, Info } from "lucide-react";
import { cx } from "@/lib/format";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { helpForPath } from "@sampbidx/core";
import { InfoTip } from "./InfoTip";
import { Prop, tone } from "@/components/roles";
import { sectionFor } from "@/lib/sections";

/* ---------- Button ---------- */
type Variant = "primary" | "ghost" | "soft" | "danger" | "outline";
export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean; icon?: ReactNode; size?: "sm" | "md" | "lg" }>(
  function Button({ variant = "primary", loading, icon, size = "md", className, children, disabled, ...p }, ref) {
    const base = "inline-flex items-center justify-center gap-2 font-semibold transition-all duration-150 active:scale-[0.97] disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap select-none";
    const sizes = { sm: "text-xs px-3 h-8", md: "text-sm px-4 h-10", lg: "text-base px-6 h-12" }[size];
    const v = {
      primary: "text-(--accent-ink) bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] shadow-[0_8px_24px_-10px_var(--accent)] hover:brightness-110 hover:-translate-y-px",
      soft: "bg-(--surface-2) text-(--text) hover:brightness-95 border border-(--border)",
      ghost: "text-(--text) hover:bg-(--surface-2)",
      outline: "border border-(--border) text-(--text) hover:border-(--accent) hover:text-(--accent)",
      danger: "bg-(--bad) text-white hover:brightness-110",
    }[variant];
    return (
      <button ref={ref} data-variant={variant} className={cx(base, sizes, v, "rounded-(--radius-sm)", className)} disabled={disabled || loading} {...p}>
        {loading ? <Loader2 className="size-4 animate-spin" /> : icon}
        {children}
      </button>
    );
  },
);

/* ---------- Form fields ---------- */
export function Field({ label, hint, error, children, info, className }: { label: string; hint?: string; error?: string; children: ReactNode; info?: ReactNode; className?: string }) {
  return (
    <label className={cx("block", className)}>
      <span className="mb-1.5 flex items-center gap-1.5 text-[0.8rem] font-semibold">{label}{info}</span>
      {children}
      {error ? <span className="mt-1 block text-xs text-(--bad)">{error}</span> : hint ? <span className="mt-1 block text-xs muted">{hint}</span> : null}
    </label>
  );
}
export const Input = forwardRef<HTMLInputElement, InputHTMLAttributes<HTMLInputElement> & { invalid?: boolean }>(function Input({ invalid, className, ...p }, ref) {
  return <input ref={ref} aria-invalid={invalid || undefined} className={cx("inp", invalid && "border-(--bad)!", className)} {...p} />;
});
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement>>(function Textarea({ className, ...p }, ref) {
  return <textarea ref={ref} className={cx("inp min-h-28 resize-y", className)} {...p} />;
});
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement>>(function Select({ className, ...p }, ref) {
  return <select ref={ref} className={cx("inp", className)} {...p} />;
});
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label?: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} disabled={disabled} onClick={() => onChange(!checked)}
      className={cx("relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors disabled:opacity-40", checked ? "bg-[linear-gradient(135deg,var(--accent),var(--accent-2))]" : "bg-(--surface-2) border border-(--border)")}>
      <motion.span layout transition={{ type: "spring", stiffness: 500, damping: 32 }} className={cx("block size-5 rounded-full bg-white shadow", checked ? "ml-[22px]" : "ml-[2px]")} />
    </button>
  );
}

/** A switch with its text beside it; the text can be clicked too. */
export function ToggleRow({ label, ...t }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <div className="flex items-center gap-2.5 text-sm"><Toggle {...t} label={label} /><span className={t.disabled ? "opacity-60" : "cursor-pointer"} onClick={() => !t.disabled && t.onChange(!t.checked)}>{label}</span></div>;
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
  return <span className={cx("inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[0.72rem] font-semibold whitespace-nowrap", t, className)}>{children}</span>;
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
  const text = useTransform(spring, (v) => `${prefix}${v.toLocaleString(undefined, { minimumFractionDigits: decimals, maximumFractionDigits: decimals })}${suffix}`);
  useEffect(() => { mv.set(value); }, [value, mv]);
  return <motion.span className={cx("tabular-nums", className)}>{text}</motion.span>;
}

/* ---------- Modal ---------- */
export function Modal({ open, onClose, title, children, wide, footer }: { open: boolean; onClose: () => void; title: ReactNode; children: ReactNode; wide?: boolean; footer?: ReactNode }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-50 flex items-end justify-center p-0 sm:items-center sm:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <div className="absolute inset-0 bg-black/45 backdrop-blur-sm" onClick={onClose} />
          <motion.div role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : undefined}
            initial={{ y: 30, scale: 0.97, opacity: 0 }} animate={{ y: 0, scale: 1, opacity: 1 }} exit={{ y: 20, opacity: 0 }} transition={{ type: "spring", stiffness: 380, damping: 30 }}
            className={cx("card relative flex max-h-[92vh] w-full flex-col overflow-hidden bg-(--surface-solid)!", wide ? "sm:max-w-4xl" : "sm:max-w-lg")}>
            <div className="flex items-center justify-between gap-4 border-b px-6 py-4">
              <h2 className="text-lg font-bold">{title}</h2>
              <button onClick={onClose} aria-label="Close" className="rounded-full p-1.5 hover:bg-(--surface-2)"><X className="size-5" /></button>
            </div>
            <div className="scroll-thin overflow-y-auto px-6 py-5">{children}</div>
            {footer && <div className="flex justify-end gap-2 border-t px-6 py-4">{footer}</div>}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ---------- Toasts ---------- */
type Toast = { id: number; tone: "ok" | "bad" | "info"; text: string };
const ToastCtx = createContext<(t: Omit<Toast, "id">) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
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
  return (
    <ToastCtx.Provider value={push}>
      {children}
      {host && createPortal(
        <div className="pointer-events-none fixed bottom-5 right-5 z-[60] flex w-[min(380px,90vw)] flex-col gap-2" aria-live="polite">
          <AnimatePresence>
            {items.map((t) => (
              <motion.div key={t.id} initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }} className="card pointer-events-auto flex items-start gap-3 rounded-xl! border-black/10! bg-[var(--surface-solid,#ffffff)]! px-4 py-3 text-sm text-[var(--text,#0f172a)] shadow-xl!">
                {t.tone === "ok" ? <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-(--ok)" /> : t.tone === "bad" ? <AlertTriangle className="mt-0.5 size-4 shrink-0 text-(--bad)" /> : <Info className="mt-0.5 size-4 shrink-0 text-(--accent)" />}
                <span>{t.text}</span>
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
          <span className="relative">{t.label}</span>
        </button>
      ))}
    </div>
  );
}

/* ---------- Page header ---------- */
/** The page's own information icon, looked up from the route (spec 10). */
function PageInfo() {
  const path = usePathname();
  const h = path ? helpForPath(path) : null;
  return h ? <InfoTip entry={h.entry} /> : null;
}

/** The head of a page: the 3D picture and the two colours of its section beside the title. */
export function PageHeader({ title, subtitle, actions, info }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode; info?: ReactNode }) {
  const sec = sectionFor(usePathname() ?? "");
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4" style={tone(sec.c1, sec.c2)}>
      <div className="flex min-w-0 max-w-full items-start gap-3.5 sm:gap-4">
        <motion.span className="page-pic" aria-hidden initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", stiffness: 260, damping: 20 }}><Prop name={sec.prop} size={58} /></motion.span>
        <div className="min-w-0">
          <h1 className="flex items-center gap-2 text-2xl font-extrabold tracking-tight [overflow-wrap:anywhere] md:text-[1.75rem]">{title}{info === undefined ? <PageInfo /> : info}</h1>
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
