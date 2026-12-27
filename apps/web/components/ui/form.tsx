"use client";
import { ReactNode, useId, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, FileUp, Loader2, Trash2, UploadCloud, type LucideIcon } from "lucide-react";
import { cx } from "@/lib/format";

/** Colours of the parts of a form. Fields inside a part take its colour. */
export const SECTION_TONES = { company: "#4f46e5", place: "#0284c7", money: "#15803d", people: "#db2777", skills: "#0891b2", time: "#ea580c", text: "#7c3aed", rules: "#475569", danger: "#dc2626" } as const;
export type SectionTone = keyof typeof SECTION_TONES;

/** One part of a form: icon, title, a line of help and its fields in a grid that never gets too narrow. With `fold` it can be closed. */
export function FormSection({ title, text, icon: Icon, tone = "company", cols = 3, children, fold, start = true, aside, className }: { title: string; text?: string; icon: LucideIcon; tone?: SectionTone; cols?: 1 | 2 | 3 | 4; children: ReactNode; fold?: boolean; /** Open at first */ start?: boolean; aside?: ReactNode; className?: string }) {
  const [open, setOpen] = useState(start); const id = useId(); const shown = !fold || open;
  const head = <><span aria-hidden className="pick-solid grid size-9 shrink-0 place-items-center rounded-xl shadow-md"><Icon className="size-[18px]" /></span><span className="min-w-0 flex-1 text-start"><span id={id} className="block text-[0.95rem] font-extrabold leading-tight">{title}</span>{text && <span className="mt-0.5 block text-xs font-normal muted">{text}</span>}</span></>;
  return (
    <section role="group" aria-labelledby={id} style={{ "--pick": SECTION_TONES[tone], "--sec": SECTION_TONES[tone] } as React.CSSProperties} className={cx("form-sec", className)}>
      <div className="form-sec-head flex items-center gap-3 px-4 py-3 sm:px-5">{fold ? <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="flex min-w-0 flex-1 items-center gap-3">{head}<ChevronDown aria-hidden className={cx("size-5 shrink-0 muted transition-transform duration-200", open && "rotate-180")} /></button> : head}{aside}</div>
      <AnimatePresence initial={false}>{shown && <motion.div key="body" initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden"><div className={cx("form-sec-body grid items-start gap-x-4 gap-y-4 p-4 sm:p-5", { 1: "", 2: "sm:grid-cols-2", 3: "sm:grid-cols-2 lg:grid-cols-3", 4: "sm:grid-cols-2 lg:grid-cols-4" }[cols])}>{children}</div></motion.div>}</AnimatePresence>
    </section>
  );
}

const size = (n: number) => (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1048576).toFixed(1)} MB`);
/** An area for files: click, press Enter, or drop. The caller reads and checks the files. */
export function DropZone({ onFiles, accept, multiple, busy, disabled, title, text, label, icon: Icon = UploadCloud, tone = "var(--accent)", small, className, children }: { onFiles: (f: File[]) => unknown; accept?: string; multiple?: boolean; busy?: boolean; disabled?: boolean; title?: string; text?: string; label?: string; icon?: LucideIcon; tone?: string; small?: boolean; className?: string; children?: ReactNode }) {
  const input = useRef<HTMLInputElement>(null); const [over, setOver] = useState(false); const off = busy || disabled;
  const take = (l: FileList | null) => { const f = Array.from(l ?? []); if (f.length && !off) void onFiles(multiple ? f : f.slice(0, 1)); };
  return (
    <div className={className} style={{ "--pick": tone } as React.CSSProperties}>
      <button type="button" disabled={off} aria-label={label} onClick={(e) => { e.preventDefault(); input.current?.click(); }} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); take(e.dataTransfer.files); }} data-over={over || undefined} className={cx("drop flex w-full items-center text-center disabled:opacity-60", small ? "gap-3 px-4 py-3 text-start" : "min-h-64 flex-col justify-center gap-3 p-8")}>
        <span aria-hidden className={cx("drop-ic pick-solid grid shrink-0 place-items-center shadow-lg", small ? "size-9 rounded-xl" : "size-16 rounded-3xl")}>{busy ? <Loader2 className={cx("animate-spin", small ? "size-4" : "size-7")} /> : <Icon className={small ? "size-4" : "size-7"} />}</span>
        <span className="min-w-0"><span className={cx("block font-extrabold", small ? "text-sm" : "text-lg")}>{busy ? "Reading the file" : over ? "Let go to add it" : title ?? "Drop a file here"}</span>{text && <span className={cx("block muted", small ? "text-xs" : "mt-1 text-sm")}>{text}</span>}</span>{children}
      </button>
      <input ref={input} hidden type="file" accept={accept} multiple={multiple} aria-label={label ?? title} onChange={(e) => { take(e.target.files); e.target.value = ""; }} />
    </div>
  );
}
/** Files chosen for a form, each with its size and a way to take it out. */
export function PickedFiles({ files, onRemove }: { files: { name: string; size?: number }[]; onRemove?: (i: number) => void }) {
  return <ul className="mt-2 space-y-1.5"><AnimatePresence initial={false}>{files.map((f, i) => <motion.li key={`${f.name}-${i}`} layout initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 16 }} className="flex items-center gap-2 rounded-xl border bg-(--surface-2) px-3 py-2 text-sm"><FileUp className="size-4 shrink-0 text-(--accent)" /><span className="min-w-0 flex-1 truncate font-medium" data-no-translate>{f.name}</span>{f.size !== undefined && <span className="shrink-0 text-xs muted">{size(f.size)}</span>}{onRemove && <button type="button" aria-label={`Remove ${f.name}`} title="Remove" onClick={(e) => { e.preventDefault(); onRemove(i); }} className="rounded-lg p-1 text-(--bad) hover:bg-(--surface)"><Trash2 className="size-4" /></button>}</motion.li>)}</AnimatePresence></ul>;
}
