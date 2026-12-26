"use client";
import Link from "next/link";
import { type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { Button } from "@/components/ui";
import { cx } from "@/lib/format";

/** The way from a new bid to the client's mailbox. The first three belong to the new bid form, the others to the bid that was created. */
export const STEPS = [["scope", "Industry and services"], ["details", "Client and project"], ["countries", "Countries and quantities"], ["pricing", "Price"], ["pdf", "Check the PDF"], ["email", "Send to client"]] as const;
export type StepKey = (typeof STEPS)[number][0];
export const stepIndex = (k: StepKey) => STEPS.findIndex(([x]) => x === k);

/** What a panel gives to the bar below it: whether something is unsaved, how to save it, and what is still missing. */
export type Bar = (x: { dirty: boolean; busy: boolean; save: () => Promise<boolean>; problem: string | null }) => ReactNode;

/** The numbered steps on top. Steps up to `reach` can be opened with a click. */
export function Steps({ at, reach, onGo }: { at: StepKey; reach: StepKey; onGo: (k: StepKey) => void }) {
  const now = stepIndex(at), max = stepIndex(reach);
  return (
    <nav aria-label="Steps" className="card mb-5 p-2">
      <ol className="flex items-center gap-1">{STEPS.map(([k, label], i) => (
        <li key={k} className={cx("min-w-0 flex-1", i === now && "sm:max-lg:min-w-40")}>
          <button type="button" disabled={i > max || i === now} aria-current={i === now ? "step" : undefined} aria-label={label} onClick={() => onGo(k)}
            className={cx("flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-start text-sm font-semibold transition-colors sm:px-3", i === now ? "bg-(--surface-2)" : i <= max ? "hover:bg-(--surface-2)" : "muted")}>
            <span className={cx("grid size-7 shrink-0 place-items-center rounded-full text-xs font-extrabold", i <= now ? "bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] text-(--accent-ink)" : "border bg-(--surface-solid)")}>{i < now ? <Check className="size-4" /> : i + 1}</span>
            <span className={cx("line-clamp-2 min-w-0 leading-tight", i === now ? "max-sm:hidden" : "hidden lg:inline")}>{label}</span>
          </button>
        </li>))}</ol>
      {/* A phone has no room for the name beside six numbers */}
      <p className="px-2 pt-1 pb-1.5 text-sm font-semibold sm:hidden" aria-hidden>{STEPS[now][1]}</p>
    </nav>
  );
}

/** Back and Next, always at the same place. */
export function StepBar({ back, label, icon, onNext, busy, disabled, note, extra, children }: { extra?: ReactNode; back?: () => void; label: string; icon?: ReactNode; onNext?: () => void; busy?: boolean; disabled?: boolean; note?: ReactNode; children?: ReactNode }) {
  return (
    <div className="dock-aware card sticky bottom-20 z-20 mt-5 flex flex-wrap items-center gap-3 bg-(--surface-solid)! px-4 py-3 shadow-lg md:bottom-4 md:px-5">
      {back && <Button variant="outline" size="lg" icon={<ArrowLeft className="size-4 rtl:rotate-180" />} onClick={back}>Back</Button>}
      <div className="min-w-0 flex-1 text-end text-sm break-words max-sm:order-first max-sm:basis-full max-sm:text-start max-sm:empty:hidden">{note}{children && <div className="text-xs">{children}</div>}</div>
      {extra}
      {onNext && <Button size="lg" className="ms-auto" icon={icon} disabled={disabled} loading={busy} onClick={onNext}>{label}{!icon && <ArrowRight className="size-4 rtl:rotate-180" />}</Button>}
    </div>
  );
}

/** Where a bid stands on this way. Null once the quotation is with the client or the bid is closed. */
export function openStep(b: { status: string; countries: unknown[]; pricingInput: unknown }): StepKey | null {
  if (["draft", "under_analysis", "procurement_pending", "revised"].includes(b.status)) return b.countries.length ? "pricing" : "countries";
  if (["quotation_prepared", "approval_pending"].includes(b.status)) return "pdf";
  return b.status === "approved" ? "email" : null;
}
const TODO: Record<StepKey, string> = { scope: "Choose the industry and the services.", details: "Fill in the client and the project.", countries: "Choose the countries and the sample.", pricing: "Check the price.", pdf: "Look at the PDF and confirm it.", email: "The PDF is confirmed. Send it to the client." };
/** On the page of a bid: what comes next, with one button that leads there. */
export function NextStep({ base, bid }: { base: string; bid: { id: string; status: string; countries: unknown[]; pricingInput: unknown } }) {
  const k = openStep(bid); if (!k) return null; const i = stepIndex(k);
  return (
    <div className="card mb-5 flex flex-wrap items-center gap-4 border-(--accent)! p-5">
      <span className="grid size-10 shrink-0 place-items-center rounded-full bg-[linear-gradient(135deg,var(--accent),var(--accent-2))] font-extrabold text-(--accent-ink)">{i + 1}</span>
      <div className="min-w-0 flex-1 basis-52"><div className="text-xs muted">Next step</div><div className="font-bold">{STEPS[i][1]}</div><p className="text-sm muted">{TODO[k]}</p></div>
      <Link href={`${base}/bids/${bid.id}/send?step=${k}`}><Button size="lg" tabIndex={-1}><span>Continue</span><ArrowRight className="size-4 rtl:rotate-180" /></Button></Link>
    </div>
  );
}
