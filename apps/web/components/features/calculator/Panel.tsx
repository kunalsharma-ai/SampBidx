"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { motion } from "motion/react";
import { ClipboardCopy, Copy, Delete, GripHorizontal, History as HistoryIcon, Maximize2, Minimize2, Minus, Settings2, SquareArrowOutDownLeft, SquareFunction, X, Calculator } from "lucide-react";
import { calcGrouped, padEdit, type CalcCarry } from "@sampbidx/core";
import { cx } from "@/lib/format";
import { copyText, fieldName, isNumberField, planInsert, putInto } from "./insert";
import { useCalcText } from "./text";
import { useSpots, type Calc, type Tab } from "./state";
import { freePlace, useFloat, useSmall } from "./useFloat";
import { Tools } from "./Tools";
import { HistoryList } from "./HistoryList";
import { SettingsView } from "./SettingsView";

export const ART = "/brand/quickcalc-3d.webp";
type Look = Record<string, unknown>;
const spring = { type: "spring", stiffness: 420, damping: 34 } as const;

/** Where the cursor goes when somebody enters the calculator: its number field, or the open tab where there is none. */
export const startOf = (panel: HTMLElement | null) => panel?.querySelector<HTMLElement>("[data-qc-start]") ?? panel?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? panel?.querySelector<HTMLElement>("button");

/** What the parts of the panel share. */
export interface Desk { calc: Calc; say: (text: string, tone?: "ok" | "bad") => void; copy: (text: string) => Promise<boolean>; insert: (value: string, done?: () => void) => void; group: (text: string, places?: number | null) => string }

/** The minimised calculator: a small 3D icon with the current number. */
export function Bubble({ calc, look }: { calc: Calc; look: Look }) {
  const t = useCalcText(), ref = useRef<HTMLDivElement>(null);
  const [spots, setSpot] = useSpots(calc.userId);
  const f = useFloat(ref, spots.bubble, (s) => setSpot("bubble", s), (el) => {
    const w = document.documentElement.clientWidth;
    return { x: t.dir === "rtl" ? 12 : w - el.offsetWidth - 12, y: Math.round(window.innerHeight * 0.42) };
  });
  const text = calc.answer.ok ? calcGrouped(calc.answer.text, calc.settings.grouping) : "";
  return (
    <motion.div ref={ref} data-quickcalc="bubble" {...look} className="qc qc-float qc-bubble" style={{ left: f.spot?.x ?? 0, top: f.spot?.y ?? 0, visibility: f.spot ? "visible" : "hidden" }}
      initial={{ opacity: 0, scale: 0.3, rotate: -25 }} animate={{ opacity: 1, scale: 1, rotate: 0 }} exit={{ opacity: 0, scale: 0.5, transition: { duration: 0.12 } }} transition={{ type: "spring", stiffness: 380, damping: 22 }}>
      <button type="button" {...f.handle} onKeyDown={f.keys} onClick={() => { if (!f.moved()) calc.setView("open"); }} aria-label={`${t("open")}${text ? `, ${text}` : ""}`} title={`${t("open")} · Alt+C`} className={cx("qc-orb", f.dragging && "is-dragging")}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={ART} alt="" width={50} height={50} draggable={false} />
      </button>
      {text && <span className="qc-orb-text" aria-hidden dir="ltr">{text.length > 14 ? `${text.slice(0, 13)}…` : text}</span>}
      <button type="button" className="qc-orb-close" data-layout-ok aria-label={t("close")} onClick={() => calc.setView("closed")}><X className="size-3" /></button>
    </motion.div>
  );
}

export function Panel({ calc, look, field, button }: { calc: Calc; look: Look; field: HTMLInputElement | null; button: RefObject<HTMLButtonElement | null> }) {
  const t = useCalcText(), small = useSmall();
  const ref = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null);
  const [spots, setSpot] = useSpots(calc.userId);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [note, setNote] = useState<{ text: string; tone: "ok" | "bad"; n: number } | null>(null);
  const [ask, setAsk] = useState<{ text: string; options: string[]; go: (v: string) => void } | null>(null);
  const wide = calc.settings.layout === "expanded" && !small;
  const tab: Tab = wide && calc.tab === "calc" ? "tools" : calc.tab;

  const f = useFloat(ref, spots.panel, (s) => setSpot("panel", s), (el) => {
    const b = button.current?.getBoundingClientRect(), w = document.documentElement.clientWidth;
    const x = t.dir === "rtl" ? Math.max(16, (b?.left ?? 0) - 60) : Math.min((b?.right ?? w) + 60, w - 16) - el.offsetWidth;
    return freePlace(el, x, 80);
  }, !small);

  const focus = useCallback(() => startOf(ref.current)?.focus({ preventScroll: true }), []);
  useEffect(() => { focus(); }, [focus]);
  useEffect(() => { if (!note) return; const i = setTimeout(() => setNote(null), 4500); return () => clearTimeout(i); }, [note]);
  const say = useCallback((text: string, tone: "ok" | "bad" = "ok") => setNote({ text, tone, n: Date.now() }), []);

  // Escape belongs to the calculator only while the person is in it, so a dialog behind it stays open. A listener of the
  // browser itself is needed: the dialogs listen on the window.
  const { setView } = calc;
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const k = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation(); e.preventDefault();
      if (ask) setAsk(null); else if (settingsOpen) { setSettingsOpen(false); setTimeout(focus); }
      else { setView("min"); if (field?.isConnected) field.focus(); else button.current?.focus(); }
    };
    el.addEventListener("keydown", k);
    return () => el.removeEventListener("keydown", k);
  }, [ask, settingsOpen, setView, field, button, focus]);

  const target = field?.isConnected && isNumberField(field) ? field : null;
  const mark = (on: boolean) => target?.toggleAttribute("data-qc-target", on);
  useEffect(() => { if (!ask) return; target?.toggleAttribute("data-qc-target", true); return () => target?.removeAttribute("data-qc-target"); }, [ask, target]);

  const group = (text: string, places: number | null = null) => calcGrouped(text, calc.settings.grouping, places);
  const copy = async (text: string) => { const ok = await copyText(text); say(ok ? `${t("copied")}: ${text}` : t("noCopy"), ok ? "ok" : "bad"); return ok; };
  const insert = (value: string, done?: () => void) => {
    if (!target) return say(t("noField"), "bad");
    const name = fieldName(target) ?? t("aField"), plan = planInsert(target, value);
    if (!plan.options.length) return say(t("refused", { field: name, value: group(value) }), "bad");
    const go = async (v: string) => {
      setAsk(null);
      const ok = await putInto(target, v);
      say(ok ? t("inserted", { value: group(v), field: name }) : t("refused", { field: name, value: group(v) }), ok ? "ok" : "bad");
      if (ok) done?.();
    };
    const old = target.value.trim();
    // An empty field that takes the number as it is: the press on Insert was the decision
    if (!old && plan.options.length === 1 && !plan.limit && plan.options[0] === value) return void go(value);
    setAsk({ text: old ? t("replace", { field: name, old }) : plan.limit !== undefined ? t("fits", { field: name, n: plan.limit }) : t("which", { field: name }), options: plan.options, go });
  };
  const desk: Desk = { calc, say, copy, insert, group };

  const tabs: { key: Tab; icon: ReactNode; label: string }[] = [
    ...(wide ? [] : [{ key: "calc" as const, icon: <Calculator />, label: t("calc") }]),
    { key: "tools", icon: <SquareFunction />, label: t("tools") }, { key: "history", icon: <HistoryIcon />, label: t("history") },
  ];
  const side = tab === "tools" ? <Tools desk={desk} insertProps={{ onMouseEnter: () => mark(true), onMouseLeave: () => mark(false) }} /> : <HistoryList desk={desk} onUse={() => { if (!wide) calc.change({ tab: "calc" }); setTimeout(focus); }} />;

  return (
    <motion.div ref={ref} data-quickcalc="panel" {...look} data-wide={wide || undefined} role="dialog" aria-label={`QuickCalc, ${t("title")}`} className={cx("qc qc-float qc-panel", small && "is-sheet", f.dragging && "is-dragging")}
      style={small ? undefined : { left: f.spot?.x ?? 0, top: f.spot?.y ?? 0, transformOrigin: t.dir === "rtl" ? "20% 0%" : "80% 0%" }}
      initial={small ? { opacity: 0, y: 60 } : { opacity: 0, scale: 0.86, y: -14 }} animate={{ opacity: 1, scale: 1, y: 0 }} exit={{ opacity: 0, scale: small ? 1 : 0.7, y: small ? 60 : 10, transition: { duration: 0.14 } }} transition={spring}>
      <div className="qc-sky" aria-hidden><i /><i /><i /></div>
      <header className="qc-bar" {...f.handle} onDoubleClick={(e) => { if (!small && !(e.target as Element).closest("button")) void calc.save({ ...calc.settings, layout: wide ? "compact" : "expanded" }).catch(() => say(t("failed"), "bad")); }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={ART} alt="" width={38} height={38} draggable={false} className="qc-art" />
        <b className="qc-name">Quick<span>Calc</span></b>
        <div className="qc-bar-tools" data-no-drag>
          {!small && <button type="button" className="qc-tool" aria-label={t("move")} title={t("move")} onKeyDown={f.keys}><GripHorizontal /></button>}
          <button type="button" className="qc-tool" aria-label={t("settings")} title={t("settings")} aria-pressed={settingsOpen} onClick={() => setSettingsOpen((o) => !o)}><Settings2 /></button>
          {!small && <button type="button" className="qc-tool" aria-label={t(wide ? "compact" : "expand")} title={t(wide ? "compact" : "expand")} onClick={() => calc.save({ ...calc.settings, layout: wide ? "compact" : "expanded" }).catch(() => say(t("failed"), "bad"))}>{wide ? <Minimize2 /> : <Maximize2 />}</button>}
          <button type="button" className="qc-tool" aria-label={t("minimize")} title={t("minimize")} onClick={() => setView("min")}><Minus /></button>
          <button type="button" className="qc-tool is-close" aria-label={t("close")} title={t("close")} onClick={() => setView("closed")}><X /></button>
        </div>
      </header>

      {settingsOpen ? <SettingsView desk={desk} onReset={() => { setSpot("panel", undefined); setSpot("bubble", undefined); }} /> : (
        <div className="qc-body">
          {(wide || tab === "calc") && <Pad desk={desk} input={input} target={target} mark={mark} />}
          <div className={cx("qc-side", tab === "calc" && "is-tabs-only")}>
            <div className="qc-tabs" role="tablist" aria-label="QuickCalc">
              {tabs.map((x) => (
                <button key={x.key} type="button" role="tab" id={`qc-tab-${x.key}`} aria-selected={tab === x.key} tabIndex={tab === x.key ? 0 : -1} onClick={() => calc.change({ tab: x.key })}
                  onKeyDown={(e) => { const n = tabs.findIndex((y) => y.key === tab) + (e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0) * (t.dir === "rtl" ? -1 : 1); const to = tabs[(n + tabs.length) % tabs.length]; if (to.key !== tab) { e.preventDefault(); calc.change({ tab: to.key }); setTimeout(() => document.getElementById(`qc-tab-${to.key}`)?.focus()); } }}>
                  {tab === x.key && <motion.i layoutId="qc-tab" className="qc-tab-on" transition={spring} />}<span>{x.icon}{x.label}</span>
                </button>
              ))}
            </div>
            {tab !== "calc" && <div role="tabpanel" aria-labelledby={`qc-tab-${tab}`} className="qc-scroll">{side}</div>}
          </div>
        </div>
      )}

      {ask && (
        <div className="qc-ask" role="alertdialog" aria-label={ask.text}>
          <p>{ask.text}</p>
          <div>
            <button type="button" className="qc-btn" onClick={() => { setAsk(null); focus(); }}>{t("cancel")}</button>
            {ask.options.map((v, i) => <button key={v} type="button" autoFocus={!i} className={cx("qc-btn", !i && "is-main")} onClick={() => ask.go(v)}><span>{t("insert")}</span> <bdi>{group(v)}</bdi></button>)}
          </div>
        </div>
      )}
      <div className="qc-live" role="status">{note && !ask && <motion.p key={note.n} data-tone={note.tone} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>{note.text}</motion.p>}</div>
    </motion.div>
  );
}

const FN: [string, ReactNode, string][] = [
  ["mc", "MC", "mc"], ["mr", "MR", "mr"], ["m+", "M+", "m+"], ["m-", "M−", "m-"], ["mod", "mod", "mod"], ["1/x", "1/x", "inverse"],
  ["(", "(", "open("], [")", ")", "close)"], ["²", <>x<sup>2</sup></>, "square"], ["^", <>x<sup>y</sup></>, "power"], ["√", "√", "root"], ["ans", "Ans", "ans"],
];
const MAIN: [string, ReactNode, string | null, string][] = [
  ["AC", "AC", "clear", "clear"], ["⌫", <Delete key="d" />, "back", "clear"], ["%", "%", "percent", "op"], ["/", "÷", "divide", "op"],
  ["7", "7", null, "num"], ["8", "8", null, "num"], ["9", "9", null, "num"], ["*", "×", "times", "op"],
  ["4", "4", null, "num"], ["5", "5", null, "num"], ["6", "6", null, "num"], ["-", "−", "minus", "op"],
  ["1", "1", null, "num"], ["2", "2", null, "num"], ["3", "3", null, "num"], ["+", "+", "plus", "op"],
  ["±", "±", "sign", "num"], ["0", "0", null, "num"], [".", ".", "point", "num"], ["=", "=", "equals", "eq"],
];

function Pad({ desk, input, target, mark }: { desk: Desk; input: RefObject<HTMLInputElement | null>; target: HTMLInputElement | null; mark: (on: boolean) => void }) {
  const { calc, group } = desk, { pad, press, settings } = calc, t = useCalcText();
  const [hit, setHit] = useState<{ key: string; n: number } | null>(null);
  const push = (key: string) => { setHit({ key, n: Date.now() }); press(key); };
  useLayoutEffect(() => {
    const el = input.current;
    if (el && document.activeElement === el && (el.selectionStart !== pad.at || el.selectionStart !== el.selectionEnd) && el.value === pad.expr) el.setSelectionRange(pad.at, pad.at);
    if (el && pad.at >= pad.expr.length) el.scrollLeft = el.scrollWidth;
  }, [pad.expr, pad.at, input]);

  // While something is missing, the last number that worked stays on the screen in grey
  const lastGood = useRef<CalcCarry | null>(null);
  if (calc.answer.ok) lastGood.current = calc.answer; else if (!pad.expr) lastGood.current = null;
  const shown: CalcCarry = pad.done && pad.carry ? pad.carry : lastGood.current ?? { text: "0", full: "0" };
  const rounded = shown.text !== shown.full && calc.answer.ok, value = shown.text;
  // 5 ÷ 0 has no number, not even an old one
  const none = !calc.answer.ok && !["empty", "incomplete", "percent"].includes(calc.answer.error);
  const usable = calc.answer.ok || pad.done;

  const onKey = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const el = e.target as HTMLElement, onButton = el.tagName === "BUTTON";
    // On a button Enter and Space press that button
    if (onButton && (e.key === "Enter" || e.key === " ")) return;
    const key = ({ Enter: "=", "=": "=", x: "*", X: "*", "×": "*", "÷": "/", ":": "/", ",": ".", m: "mod", M: "mod", Delete: el === input.current ? "" : "AC", Backspace: el === input.current ? "" : "⌫" } as Record<string, string>)[e.key] ?? (/^[\d.+\-*/^%()]$/.test(e.key) ? e.key : "");
    if (!key) return;
    e.preventDefault();
    // A marked part is replaced, as in any field
    const i = input.current;
    if (i && el === i && i.selectionStart !== i.selectionEnd && key !== "=" && !pad.done) { const a = i.selectionStart ?? 0; calc.setPad((p) => padEdit(p, p.expr.slice(0, a) + p.expr.slice(i.selectionEnd ?? a), a)); }
    push(key);
  };
  const all = `${pad.done ? pad.before : pad.expr} = ${value}`;
  return (
    <div className="qc-calc" onKeyDown={onKey}>
      <div className={cx("qc-screen", pad.error && "has-error")} onPointerDown={(e) => { if (e.target !== input.current) { e.preventDefault(); input.current?.focus(); } }}>
        <span className="qc-floor" aria-hidden /><span className="qc-shine" aria-hidden />
        <div className="qc-before" dir="ltr">{pad.memory !== null && <em title={`${t("memory")}: ${pad.memory}`}>M</em>}<span>{pad.done && pad.before ? `${pad.before} =` : ""}</span></div>
        <input ref={input} data-qc-start dir="ltr" value={pad.expr} inputMode="none" autoComplete="off" spellCheck={false} maxLength={500} placeholder="0" aria-label={t("expression")} aria-invalid={!!pad.error} aria-describedby="qc-error"
          onChange={(e) => { const v = e.target.value, at = e.target.selectionStart ?? v.length; calc.setPad((p) => padEdit(p, v, at)); }}
          onSelect={(e) => { const at = e.currentTarget.selectionStart ?? 0; if (at !== pad.at && e.currentTarget.value === pad.expr) calc.setPad((p) => ({ ...p, at })); }} />
        <div id="qc-error" className="qc-error" role="alert">{pad.error ? t(`e.${pad.error}`) : ""}</div>
        <Digits text={none ? "—" : group(value, settings.decimals !== null && !/e/.test(value) ? settings.decimals : null)} dim={!usable || (!pad.done && !pad.expr)} rounded={rounded && usable ? t("rounded") : ""} />
        <span className="sr-only" role="status">{pad.done ? `${t("result")} ${group(value)}` : ""}</span>
      </div>
      <div className="qc-actions">
        <button type="button" className="qc-act" disabled={!usable} title={t("copy")} onClick={() => desk.copy(value)}><Copy /><span>{t("copyShort")}</span></button>
        <button type="button" className="qc-act" disabled={!usable} title={t("copyAll")} onClick={() => desk.copy(all)}><ClipboardCopy /><span>{t("copyAllShort")}</span></button>
        <button type="button" className="qc-act is-insert" disabled={!usable} title={target ? t("insertInto", { field: fieldName(target) ?? t("aField") }) : t("noField")} onMouseEnter={() => mark(true)} onMouseLeave={() => mark(false)} onClick={() => { mark(false); desk.insert(value); }}><SquareArrowOutDownLeft /><span>{t("insert")}</span></button>
      </div>
      {/* The mouse does not take the cursor out of the field */}
      <div className="qc-keys" role="group" aria-label={t("title")} dir="ltr" onMouseDown={(e) => { e.preventDefault(); input.current?.focus({ preventScroll: true }); }}>
        <div className="qc-fn">{FN.map(([k, face, name]) => <Key key={k} k={k} face={face} label={t(name)} kind="fn" hit={hit} push={push} disabled={(k === "mr" || k === "mc") && pad.memory === null || k === "ans" && !pad.last} />)}</div>
        <div className="qc-main">{MAIN.map(([k, face, name, kind]) => <Key key={k} k={k} face={face} label={name ? t(name) : k} kind={kind} hit={hit} push={push} />)}</div>
      </div>
    </div>
  );
}

function Key({ k, face, label, kind, hit, push, disabled }: { k: string; face: ReactNode; label: string; kind: string; hit: { key: string; n: number } | null; push: (k: string) => void; disabled?: boolean }) {
  return (
    <button type="button" data-key={k} data-kind={kind} aria-label={label} title={/^\d$/.test(k) ? undefined : label} disabled={disabled} onClick={() => push(k)} className="qc-key">
      <span>{face}</span>{hit?.key === k && <i key={hit.n} aria-hidden />}
    </button>
  );
}

/** The large number. A digit that changes rolls in. */
function Digits({ text, dim, rounded }: { text: string; dim: boolean; rounded: string }) {
  const n = text.length, size = n <= 10 ? 38 : n <= 14 ? 30 : n <= 19 ? 23 : n <= 26 ? 17 : 13;
  return (
    <div className={cx("qc-digits", dim && "is-dim")} style={{ fontSize: size }} dir="ltr" data-qc-value={text} aria-hidden>
      {rounded && <small>≈ {rounded}</small>}
      <span>{[...text].map((c, i) => <b key={`${n - i}${c}`}>{c}</b>)}</span>
    </div>
  );
}
