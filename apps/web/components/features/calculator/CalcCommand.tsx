"use client";
import { Calculator, CornerDownLeft } from "lucide-react";
import { calcGrouped, calculate } from "@sampbidx/core";
import { openQuickCalc } from "./QuickCalc";
import { useCalcText } from "./text";

/** The calculator in the command palette. A calculation typed there is answered at once and can be taken into the calculator. */
export function CalcCommand({ q, onPick }: { q: string; onPick: () => void }) {
  const t = useCalcText();
  const a = /\d.*[+\-−*×x/÷^%]/.test(q) ? calculate(q) : null;
  const named = !q.trim() || `quickcalc calculator ${t("title")}`.toLowerCase().includes(q.trim().toLowerCase());
  if (!named && !a?.ok) return null;
  return (
    <div className="border-b p-2" data-no-translate>
      <button type="button" onClick={() => { onPick(); openQuickCalc(a?.ok ? q : undefined); }} className="flex w-full items-center gap-3 rounded-lg px-3 py-2 text-start text-sm hover:bg-(--surface-2)">
        <span className="qc-launch !size-7"><Calculator className="size-4" /></span>
        <span className="flex-1 font-semibold">{a?.ok ? <bdi dir="ltr">{q.trim()} = {calcGrouped(a.text)}</bdi> : `QuickCalc · ${t("title")}`}</span>
        <kbd className="rounded border px-1.5 text-[0.65rem]">Alt+C</kbd>{a?.ok && <CornerDownLeft className="size-3.5 muted" />}
      </button>
    </div>
  );
}
