"use client";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Copy, CornerUpLeft, RotateCcw, Trash2 } from "lucide-react";
import { padNumber, padReopen } from "@sampbidx/core";
import { fmtDateTime } from "@/lib/format";
import { useCalcText } from "./text";
import { ART, type Desk } from "./Panel";
import type { Entry } from "./state";

export function HistoryList({ desk, onUse }: { desk: Desk; onUse: () => void }) {
  const { calc, group } = desk, t = useCalcText(), [sure, setSure] = useState(false);
  const run = (f: () => Promise<unknown>) => f().catch(() => desk.say(t("failed"), "bad"));
  const again = (e: Entry) => { calc.setPad((p) => (e.tool === "calc" ? padReopen(p, e.expression) : padNumber(p, { text: e.result, full: e.full }))); onUse(); };
  if (!calc.history.length) return (
    <div className="qc-empty">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={ART} alt="" width={132} height={132} />
      <b>{t("historyEmpty")}</b><p>{t(calc.settings.keepHistory ? "historyPrivate" : "historyOff")}</p>
    </div>
  );
  return (
    <div className="qc-history">
      <div className="qc-history-top">
        {sure ? <><span>{t("clearSure")}</span><button type="button" className="qc-btn" autoFocus onClick={() => setSure(false)}>{t("cancel")}</button><button type="button" className="qc-btn is-bad" onClick={() => { setSure(false); void run(calc.clear); }}>{t("delete")}</button></>
          : <><span>{t(calc.settings.keepHistory ? "historyPrivate" : "historyOff")}</span><button type="button" className="qc-btn" onClick={() => setSure(true)}><Trash2 />{t("clearAll")}</button></>}
      </div>
      <ul>
        <AnimatePresence initial={false}>
          {calc.history.map((e) => (
            <motion.li key={e.id} layout="position" initial={{ opacity: 0, y: -10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, x: 30, transition: { duration: 0.14 } }} className="qc-card" data-tool={e.tool}>
              <button type="button" className="qc-card-main" onClick={() => again(e)} title={t("reuse")}>
                <span className="qc-card-expr" dir={e.tool === "calc" ? "ltr" : undefined}>{e.expression}</span>
                <span className="qc-card-result" dir="ltr">{group(e.result)}</span>
              </button>
              <div className="qc-card-foot">
                <span>{fmtDateTime(e.createdAt)}{e.local && calc.settings.keepHistory && <em> · {t("notSaved")}</em>}</span>
                <button type="button" className="qc-mini" aria-label={t("reuse")} title={t("reuse")} onClick={() => again(e)}><RotateCcw /></button>
                <button type="button" className="qc-mini" aria-label={t("useResult")} title={t("useResult")} onClick={() => { calc.setPad((p) => padNumber(p, { text: e.result, full: e.full })); onUse(); }}><CornerUpLeft /></button>
                <button type="button" className="qc-mini" aria-label={t("copy")} title={t("copy")} onClick={() => desk.copy(e.result)}><Copy /></button>
                <button type="button" className="qc-mini is-bad" aria-label={t("remove")} title={t("remove")} onClick={() => run(() => calc.remove(e))}><Trash2 /></button>
              </div>
            </motion.li>
          ))}
        </AnimatePresence>
      </ul>
    </div>
  );
}
