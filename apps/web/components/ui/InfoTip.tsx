"use client";
import { useEffect, useState } from "react";
import { Info } from "lucide-react";
import { HELP, type HelpEntry } from "@sampbidx/core";
import { usePopover } from "./popover";

/** The consistent ⓘ icon (spec section 10): What, Where, How, Why, Example, Permission, Impact. */
export function InfoTip({ id, entry, className }: { id?: string; entry?: HelpEntry; className?: string }) {
  const h = entry ?? (id ? HELP[id] : undefined);
  const [open, setOpen] = useState(false);
  const { anchor, show } = usePopover<HTMLSpanElement>(open, () => setOpen(false), 360);
  useEffect(() => {
    if (!open) return;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("keydown", esc); };
  }, [open]);
  if (!h) return null;
  const rows: [string, string][] = [["What", h.what], ["Where", h.where], ["How", h.how], ["Why", h.why], ["Example", h.example], ["Who can use it", h.permission], ["What happens", h.impact]].filter(([, v]) => !!v) as [string, string][];
  return (
    <span ref={anchor} className={`relative inline-flex align-middle ${className ?? ""}`}>
      <button type="button" aria-label={`About ${h.title}`} aria-expanded={open} onClick={(e) => { e.preventDefault(); e.stopPropagation(); setOpen((o) => !o); }}
        className="grid size-5 place-items-center rounded-full text-(--muted) transition hover:scale-110 hover:text-(--accent)">
        <Info className="size-4" />
      </button>
      {show(
          <div role="dialog" aria-label={h.title} className="p-4 text-start text-[0.8rem] font-normal normal-case tracking-normal" onClick={(e) => e.stopPropagation()}>
            <div className="mb-2 text-sm font-bold">{h.title}</div>
            <dl className="space-y-1.5">
              {rows.map(([k, v]) => (
                <div key={k} className="grid grid-cols-[92px_minmax(0,1fr)] gap-2">
                  <dt className="font-semibold text-(--accent)">{k}</dt>
                  <dd className="text-(--text) opacity-90">{v}</dd>
                </div>
              ))}
            </dl>
          </div>)}
    </span>
  );
}
