"use client";
import { useState } from "react";
import type { CalcSettings } from "@sampbidx/core";
import { useCalcText } from "./text";
import type { Desk } from "./Panel";

export function SettingsView({ desk, onReset }: { desk: Desk; onReset: () => void }) {
  const { calc } = desk, s = calc.settings, t = useCalcText(), [sure, setSure] = useState(false);
  const save = (x: Partial<CalcSettings>) => void calc.save({ ...s, ...x }).catch(() => desk.say(t("failed"), "bad"));
  const choice = <K extends keyof CalcSettings>(k: K, options: [CalcSettings[K], string][]) => (
    <div key={k} className="qc-set"><span id={`qc-s-${k}`}>{t(`s.${k}`)}</span>
      <div className="qc-seg" role="radiogroup" aria-labelledby={`qc-s-${k}`}>{options.map(([v, label]) => <button key={String(v)} type="button" role="radio" aria-checked={s[k] === v} data-value={`${k}:${v}`} onClick={() => save({ [k]: v } as Partial<CalcSettings>)}>{label}</button>)}</div>
    </div>
  );
  return (
    <div className="qc-scroll qc-settings">
      <div className="qc-set">
        <label className="qc-switch"><span><b>{t("s.keep")}</b><small>{t("s.keepHint")} {t("historyPrivate")}</small></span>
          <input type="checkbox" role="switch" checked={s.keepHistory} onChange={(e) => (e.target.checked ? save({ keepHistory: true }) : calc.history.length ? setSure(true) : save({ keepHistory: false }))} /><i aria-hidden /></label>
        {sure && <div className="qc-history-top"><span>{t("s.offSure")}</span><button type="button" className="qc-btn" autoFocus onClick={() => setSure(false)}>{t("cancel")}</button><button type="button" className="qc-btn is-bad" onClick={() => { setSure(false); save({ keepHistory: false }); }}>{t("s.off")}</button></div>}
      </div>
      {choice("layout", [["compact", t("s.compact")], ["expanded", t("s.expanded")]])}
      {choice("mode", [["app", t("s.app")], ["light", t("s.light")], ["dark", t("s.dark")], ["system", t("s.system")]])}
      {choice("colours", [["quickcalc", t("s.own")], ["app", t("s.theme")]])}
      {choice("decimals", [[null, t("s.all")], [0, "0"], [2, "2"], [3, "3"], [4, "4"]])}
      {choice("grouping", [["western", "1,234,567"], ["indian", "12,34,567"]])}
      <div className="qc-set"><span>{t("s.keys")}</span>
        <dl className="qc-shortcuts">{([["Alt+C", "open"], ["Enter", "enter"], ["Esc", "esc"], ["M", "mod"], ["^", "pow"]] as const).map(([k, x]) => <div key={k}><dt><kbd>{k}</kbd></dt><dd>{t(`s.k.${x}`)}</dd></div>)}</dl>
      </div>
      <button type="button" className="qc-btn is-wide" onClick={onReset}>{t("s.reset")}</button>
    </div>
  );
}
