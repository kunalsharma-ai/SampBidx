"use client";
import { useId, type HTMLAttributes } from "react";
import { ArrowLeftRight, BadgePercent, ChartNoAxesCombined, Copy, CornerUpLeft, Equal, Goal, HandCoins, History, Landmark, Percent, ReceiptText, Scale, SquareArrowOutDownLeft, Tag, TrendingUp, Coins } from "lucide-react";
import { CALC_TOOLS, GST_RATES, calcTool, calculate, padNumber, type CalcRow, type CalcTool } from "@sampbidx/core";
import { cx } from "@/lib/format";
import { useCalcText } from "./text";
import type { Desk } from "./Panel";

const ICONS: Record<CalcTool, typeof Percent> = { percent: Percent, discount: Tag, profit: Scale, margin: ChartNoAxesCombined, markup: TrendingUp, gst: ReceiptText, tax: Landmark, currency: Coins, revenue: BadgePercent, commission: HandCoins, target: Goal };
const CODES = ["INR", "USD", "EUR", "GBP", "AED", "AUD", "CAD", "CHF", "CNY", "JPY", "SAR", "SGD", "ZAR", "BRL", "MXN"];

/** Everyday business calculations. They only show numbers: nothing is written to a bid unless the person inserts it. */
export function Tools({ desk, insertProps }: { desk: Desk; insertProps: HTMLAttributes<HTMLButtonElement> }) {
  const { calc, group } = desk, t = useCalcText(), id = useId();
  const tool = calc.tool, modes = Object.keys(CALC_TOOLS[tool].modes), mode = calc.modes[tool] ?? modes[0];
  const fields = (CALC_TOOLS[tool].modes as Record<string, readonly string[]>)[mode];
  const key = (f: string) => `${tool}.${mode}.${f}`;
  const input = Object.fromEntries(fields.map((f) => [f, calc.inputs[key(f)] ?? ""]));
  const setInput = (x: Record<string, string>) => calc.change({ inputs: { ...calc.inputs, ...Object.fromEntries(Object.entries(x).map(([f, v]) => [key(f), v.slice(0, 200)])) } });
  const answer = calcTool(tool, mode, input);
  const name = (f: string) => (t.has(`f.${tool}.${f}`) ? t(`f.${tool}.${f}`) : t(`f.${f}`));
  const [from, to] = calc.codes;
  const unit = (r: CalcRow) => (r.kind === "percent" ? "%" : tool === "currency" ? (r.kind === "rate" ? "" : to) : "");
  const show = (r: CalcRow) => group(r.value, r.kind === "rate" ? null : 2);
  const record = (r: CalcRow) => calc.add(tool, `${t(`t.${tool}`)}: ${fields.map((f) => `${name(f)} ${input[f].trim()}${f === "pct" && !input[f].trim().endsWith("%") ? "%" : ""}`).join(", ")} → ${t(`r.${r.key}`)}`, { text: r.value, full: r.value });
  const bad = !answer.ok && answer.error !== "missing" ? answer : null;

  const row = (r: CalcRow) => (
    <li key={`${r.group}${r.key}`} className={cx("qc-row", r.main && "is-main")} data-tone={r.tone}>
      <span className="qc-row-name">{t(`r.${r.key}`)}</span>
      <span className="qc-row-value" dir="ltr" data-row={`${r.group ? `${r.group}.` : ""}${r.key}`}>{show(r)}{unit(r) && <small>{unit(r)}</small>}</span>
      <span className="qc-row-tools">
        <button type="button" className="qc-mini" aria-label={`${t("copy")}: ${t(`r.${r.key}`)}`} title={t("copy")} onClick={() => { void desk.copy(r.value); void record(r); }}><Copy /></button>
        <button type="button" className="qc-mini" aria-label={`${t("insert")}: ${t(`r.${r.key}`)}`} title={t("insert")} {...insertProps} onClick={() => desk.insert(r.value, () => void record(r))}><SquareArrowOutDownLeft /></button>
        <button type="button" className="qc-mini" aria-label={`${t("useResult")}: ${t(`r.${r.key}`)}`} title={t("useResult")} onClick={() => { calc.setPad((p) => padNumber(p, { text: r.value, full: r.value })); calc.change({ tab: "calc" }); void record(r); }}><CornerUpLeft /></button>
      </span>
    </li>
  );
  const rows = answer.ok ? answer.rows : [];
  const main = rows.find((r) => r.main);

  return (
    <div className="qc-tools">
      <div className="qc-pick" role="radiogroup" aria-label={t("tools")}>
        {(Object.keys(CALC_TOOLS) as CalcTool[]).map((k) => { const Icon = ICONS[k]; return <button key={k} type="button" role="radio" aria-checked={tool === k} data-tool={k} onClick={() => calc.change({ tool: k })}><Icon /><span>{t(`t.${k}`)}</span></button>; })}
      </div>
      <form className="qc-form" onSubmit={(e) => { e.preventDefault(); if (main) void record(main).then(() => desk.say(t("saved"))); }}>
        {modes.length > 1 && <div className="qc-seg" role="radiogroup">{modes.map((m) => <button key={m} type="button" role="radio" aria-checked={mode === m} data-mode-key={m} onClick={() => calc.change({ modes: { ...calc.modes, [tool]: m } })}>{t(`m.${m}`)}</button>)}</div>}
        {tool === "currency" && (
          <div className="qc-codes">
            <label><span>{t("from")}</span><select value={from} onChange={(e) => calc.change({ codes: [e.target.value, to] })}>{CODES.map((c) => <option key={c}>{c}</option>)}</select></label>
            <button type="button" className="qc-mini" aria-label={t("swap")} title={t("swap")} onClick={() => { const r = calculate(`1/(${input.rate})`); calc.change({ codes: [to, from], ...(r.ok ? { inputs: { ...calc.inputs, [key("rate")]: answer.ok ? answer.rows[1].value : r.text } } : {}) }); }}><ArrowLeftRight /></button>
            <label><span>{t("into")}</span><select value={to} onChange={(e) => calc.change({ codes: [from, e.target.value] })}>{CODES.map((c) => <option key={c}>{c}</option>)}</select></label>
          </div>
        )}
        <div className="qc-fields">
          {fields.map((f, i) => (
            <div key={`${tool}.${mode}.${f}`} className="qc-field" data-bad={bad?.field === f || undefined}>
              <label htmlFor={`${id}${f}`}>{name(f)}</label>
              <div>
                <input id={`${id}${f}`} data-qc-start={i === 0 && calc.settings.layout === "compact" ? true : undefined} dir="ltr" value={input[f]} inputMode="decimal" autoComplete="off" placeholder="0" aria-invalid={bad?.field === f || undefined} aria-describedby={bad?.field === f ? `${id}bad` : undefined} onChange={(e) => setInput({ [f]: e.target.value })} />
                {f === "pct" && <small>%</small>}{f === "rate" && <small>{to}/{from}</small>}{f === "amount" && tool === "currency" && <small>{from}</small>}
                <button type="button" className="qc-mini" disabled={!calc.answer.ok} aria-label={`${name(f)}: ${t("useAnswer")}`} title={t("useAnswer")} onClick={() => { if (calc.answer.ok) setInput({ [f]: calc.answer.text }); }}><Equal /></button>
              </div>
            </div>
          ))}
        </div>
        {tool === "gst" && <div className="qc-rates" role="group" aria-label={t("rates")}>{GST_RATES.map((g) => <button key={g.rate} type="button" aria-pressed={input.pct.replace(/%$/, "") === g.rate} title={"old" in g ? t("oldRate") : undefined} data-old={"old" in g || undefined} onClick={() => setInput({ pct: g.rate })}>{g.rate}%</button>)}</div>}
        {tool === "gst" && ["12", "28"].includes(input.pct) && <p className="qc-hint">{input.pct}%: {t("oldRate")}</p>}
        {tool === "currency" && <p className="qc-hint">{t("manual")}</p>}
        {bad ? <p id={`${id}bad`} role="alert" className="qc-bad">{t(`e.${bad.error}`)}</p> : !answer.ok ? <p className="qc-hint is-empty">{t("fill")}</p> : null}
        {(["added", "included"] as const).map((g) => { const own = rows.filter((r) => r.group === g); return own.length > 0 && <div key={g}><h4>{t(`g.${g}`)}</h4><ul className="qc-rows">{own.map(row)}</ul></div>; })}
        {rows.some((r) => !r.group) && <ul className="qc-rows">{rows.map(row)}</ul>}
        {main && <button type="submit" className="qc-btn is-wide"><History />{t("saveEntry")}</button>}
      </form>
    </div>
  );
}
