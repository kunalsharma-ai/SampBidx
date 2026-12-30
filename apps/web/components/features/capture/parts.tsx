"use client";
import { useEffect, useState, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cx } from "@/lib/format";
import { secondsNow, useRecorder } from "./engine/recorder";

/** Seconds of the running recording, twice a second */
export function useNow() { const r = useRecorder(); const [, again] = useState(0); useEffect(() => { if (r.phase !== "recording") return; const t = setInterval(() => again((n) => n + 1), 500); return () => clearInterval(t); }, [r.phase]); return secondsNow(); }
export const fileSize = (n: number) => (n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : n < 1024 ** 3 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${(n / 1024 ** 3).toFixed(2)} GB`);
export function Tip({ children }: { children: ReactNode }) { return <kbd className="rounded border px-1.5 py-0.5 text-[0.65rem] font-semibold muted" data-no-translate>{children}</kbd>; }
export function IconButton({ icon: Icon, label, on, tone, className, text, ...p }: React.ButtonHTMLAttributes<HTMLButtonElement> & { icon: LucideIcon; label: string; on?: boolean; tone?: string; text?: string }) {
  return <button type="button" aria-label={label} title={label} aria-pressed={on} {...p} className={cx("cap-ib", on && "is-on", text && "has-text", className)} style={tone ? ({ "--pick": tone } as React.CSSProperties) : undefined}><Icon aria-hidden className="size-[18px] shrink-0" />{text && <span>{text}</span>}</button>;
}
export function Bar({ part, label }: { part: number | null; label: string }) { return <div role="progressbar" aria-label={label} aria-valuenow={part === null ? undefined : Math.round(part * 100)} aria-valuemin={0} aria-valuemax={100} className="h-2 w-full overflow-hidden rounded-full bg-(--surface-2)"><div className={cx("h-full rounded-full bg-[linear-gradient(90deg,var(--accent),var(--accent-2))] transition-[width]", part === null && "cap-wait")} style={{ width: part === null ? "35%" : `${Math.max(3, part * 100)}%` }} /></div>; }
export const COLOUR: Record<string, string> = { blue: "#2563eb", violet: "#7c3aed", pink: "#db2777", orange: "#ea580c", green: "#16a34a", teal: "#0d9488", grey: "#64748b" };
