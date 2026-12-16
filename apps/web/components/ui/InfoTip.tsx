"use client";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Info } from "lucide-react";
import { HELP, type HelpEntry } from "@sampbidx/core";

/** The consistent ⓘ icon (spec section 10): What, Where, How, Why, Example, Permission, Impact. */
export function InfoTip({ id, entry, className }: { id?: string; entry?: HelpEntry; className?: string }) {
  const h = entry ?? (id ? HELP[id] : undefined);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);
  if (!h) return null;
  const rows: [string, string][] = [["What", h.what], ["Where", h.where], ["How", h.how], ["Why", h.why], ["Example", h.example], ["Who can use it", h.permission], ["What happens", h.impact]].filter(([, v]) => !!v) as [string, string][];
  return (
    <span ref={ref} className={`relative inline-flex align-middle ${className ?? ""}`}>
      <button type="button" aria-label={`About ${h.title}`} aria-expanded={open} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((o) => !o); }}
        className="grid size-5 place-items-center rounded-full text-(--muted) transition hover:scale-110 hover:text-(--accent)">
        <Info className="size-4" />
      </button>
      <AnimatePresence>
        {open && (
          <motion.div role="dialog" aria-label={h.title} initial={{ opacity: 0, y: 6, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 6 }}
            className="card absolute left-1/2 top-7 z-50 w-[min(360px,86vw)] -translate-x-1/2 bg-(--surface-solid)! p-4 text-left text-[0.8rem] font-normal normal-case tracking-normal" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 text-sm font-bold">{h.title}</div>
            <dl className="space-y-1.5">
              {rows.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[92px_1fr] gap-2">
                  <dt className="font-semibold text-(--accent)">{k}</dt>
                  <dd className="text-(--text) opacity-90">{v}</dd>
                </div>
              ))}
            </dl>
          </motion.div>
        )}
      </AnimatePresence>
    </span>
  );
}
