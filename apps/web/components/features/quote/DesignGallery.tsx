"use client";
import { Check } from "lucide-react";
import { PDF_THEMES } from "@sampbidx/core";
import { cx } from "@/lib/format";

/** The PDF designs as pictures of a real sample quotation. */
export function DesignGallery({ value, onChange, standard, small }: { value: string; onChange: (key: string) => void; standard?: string; small?: boolean }) {
  return (
    <div role="radiogroup" aria-label="PDF design" className={cx("grid gap-3", small ? "max-h-64 grid-cols-3 overflow-y-auto p-1" : "grid-cols-2 sm:grid-cols-4 lg:grid-cols-6")}>
      {PDF_THEMES.map((t) => {
        const on = t.key === value;
        return (
          <button key={t.key} type="button" role="radio" aria-checked={on} aria-label={t.name} title={t.description} onClick={() => onChange(t.key)}
            className={cx("group relative overflow-hidden rounded-xl border bg-white text-start transition hover:-translate-y-0.5 hover:shadow-lg", on && "ring-2 ring-(--accent)")}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={`/pdf-designs/${t.key}.webp`} alt="" width={360} height={509} loading="lazy" className="w-full" />
            <div className="flex items-center gap-1 border-t border-slate-200 px-2 py-1.5 text-xs font-semibold text-slate-800"><span className="size-2.5 shrink-0 rounded-full" style={{ background: `linear-gradient(135deg,${t.from},${t.to})` }} /><span className="truncate" data-no-translate>{t.name}</span>{standard === t.key && !small && <span className="ms-auto rounded bg-slate-100 px-1 text-[10px] text-slate-600">Default</span>}</div>
            {on && <span className="absolute end-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-(--accent) text-(--accent-ink) shadow"><Check className="size-3.5" /></span>}
          </button>
        );
      })}
    </div>
  );
}
