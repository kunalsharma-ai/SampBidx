import type { ReactNode } from "react";
import { AlertTriangle, Info } from "lucide-react";
/** One message inside a form: something to correct, or something to know. */
export function Notice({ children, tone = "bad" }: { children: ReactNode; tone?: "bad" | "info" | "warn" }) {
  const c = { bad: "var(--bad)", warn: "var(--warn)", info: "var(--accent)" }[tone]; const I = tone === "info" ? Info : AlertTriangle;
  return <div role={tone === "bad" ? "alert" : "status"} className="flex items-start gap-2.5 rounded-2xl border p-3.5 text-sm" style={{ borderColor: `color-mix(in oklab, ${c} 34%, transparent)`, background: `color-mix(in oklab, ${c} 8%, var(--surface-solid))` }}><I aria-hidden className="mt-0.5 size-4 shrink-0" style={{ color: c }} /><span className="min-w-0 break-words">{children}</span></div>;
}
