import Decimal from "decimal.js";

/**
 * QuickCalc: the calculation engine behind the floating calculator.
 * It reads the expression with a small parser and never runs text as code. Every step works on exact decimal numbers,
 * so 0.1 + 0.2 is 0.3. The screen translates the error codes.
 */
const D = Decimal.clone({ precision: 60, rounding: Decimal.ROUND_HALF_UP, maxE: 3000, minE: -3000 });
type Num = InstanceType<typeof D>;

export const CALC_MAX_LENGTH = 500;
const MAX_DEPTH = 100;
/** An exact answer is shown in full up to this many digits. */
const EXACT_DIGITS = 24;
/** An endless one, such as 1 ÷ 3, is shown with this many. */
const ROUNDED_DIGITS = 16;

export type CalcError = "empty" | "invalid" | "number" | "comma" | "incomplete" | "brackets" | "zero" | "root" | "large" | "long" | "percent";
class CalcFault extends Error { constructor(public code: CalcError) { super(code); } }

/** A number on the screen together with the full precision behind it. */
export interface CalcCarry { text: string; full: string }
export interface CalcResult extends CalcCarry { ok: true; /** false: the digits on the screen are rounded */ exact: boolean }
export type CalcAnswer = CalcResult | { ok: false; error: CalcError };

type Tok = { t: "num"; v: string } | { t: "+" | "-" | "*" | "/" | "^" | "%" | "²" | "√" | "mod" | "(" | ")" };

const SAME: Record<string, string> = { "×": "*", "·": "*", x: "*", X: "*", "÷": "/", "−": "-", "–": "-", "[": "(", "]": ")", "{": "(", "}": ")" };

/** Commas may only group digits: 1,234,567 or 12,34,567. "1,5" is refused rather than read as fifteen. */
function readNumber(raw: string): string {
  let s = raw;
  if (s.includes(",")) {
    const [whole, ...rest] = s.split(".");
    if (rest.join("").includes(",")) throw new CalcFault("number");
    if (!/^\d{1,3}(,\d{2,3})*,\d{3}$/.test(whole)) throw new CalcFault("comma");
    s = [whole.replace(/,/g, ""), ...rest].join(".");
  }
  if (!/^(\d+\.?\d*|\.\d+)(e[+-]?\d{1,4})?$/i.test(s)) throw new CalcFault("number");
  return s;
}

function lex(src: string): Tok[] {
  if (src.length > CALC_MAX_LENGTH) throw new CalcFault("long");
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const rest = src.slice(i);
    const c = SAME[src[i]] ?? src[i];
    if (/[\s₹$€£¥]/.test(c)) { i++; continue; }
    const num = /^[\d.,]+(?:e[+-]?\d+)?/i.exec(rest);
    if (num) { out.push({ t: "num", v: readNumber(num[0]) }); i += num[0].length; continue; }
    if (/^mod/i.test(rest)) { out.push({ t: "mod" }); i += 3; continue; }
    if (/^sqrt/i.test(rest)) { out.push({ t: "√" }); i += 4; continue; }
    if (rest.startsWith("**")) { out.push({ t: "^" }); i += 2; continue; }
    if ("+-*/^%²√()".includes(c)) { out.push({ t: c as "+" }); i++; continue; }
    throw new CalcFault("invalid");
  }
  return out;
}

/** v: the value; pct: a lone percentage, so that 200 + 10% means ten percent of 200. */
interface Part { v: Num; pct: boolean }

function parse(toks: Tok[], known?: CalcCarry): Num {
  let p = 0, depth = 0;
  const at = () => toks[p]?.t;
  const deeper = <T>(f: () => T): T => { if (++depth > MAX_DEPTH) throw new CalcFault("long"); const r = f(); depth--; return r; };
  const good = (v: Num): Num => { if (v.isNaN()) throw new CalcFault("root"); if (!v.isFinite()) throw new CalcFault("large"); return v; };

  const sum = (): Num => deeper(() => {
    let a = product().v;
    while (at() === "+" || at() === "-") {
      const minus = toks[p++].t === "-";
      const b = product();
      const by = b.pct ? a.times(b.v) : b.v;
      a = good(minus ? a.minus(by) : a.plus(by));
    }
    return a;
  });
  const product = (): Part => {
    let a = signed();
    for (;;) {
      const op = at();
      // 2(3), (2)(3) and 2√9 multiply without a sign between them
      const joined = op === "(" || op === "√" || (op === "num" && toks[p - 1].t === ")");
      if (op !== "*" && op !== "/" && op !== "mod" && !joined) return a;
      if (!joined) p++;
      const b = signed().v;
      if ((op === "/" || op === "mod") && b.isZero()) throw new CalcFault("zero");
      // The remainder takes the sign of the divisor, as in a spreadsheet: -7 mod 3 = 2
      a = { pct: false, v: good(op === "/" ? a.v.div(b) : op === "mod" ? a.v.minus(b.times(a.v.div(b).floor())) : a.v.times(b)) };
    }
  };
  const signed = (): Part => {
    if (at() === "-") { p++; return deeper(() => { const x = signed(); return { v: x.v.neg(), pct: x.pct }; }); }
    if (at() === "+") { p++; return deeper(signed); }
    return power();
  };
  const power = (): Part => {
    const a = postfix();
    if (at() !== "^") return a;
    p++;
    const e = deeper(signed).v; // from the right: 2^3^2 = 2^9
    if (a.v.isZero() && e.isNegative()) throw new CalcFault("zero");
    return { v: good(a.v.pow(e)), pct: false };
  };
  const postfix = (): Part => {
    let v = primary(), pct = false;
    while (at() === "%" || at() === "²") { pct = toks[p++].t === "%"; v = good(pct ? v.div(100) : v.times(v)); }
    if (at() === "num" && toks[p - 1].t !== ")" && toks[p - 1].t !== "num") throw new CalcFault("percent");
    return { v, pct };
  };
  const primary = (): Num => {
    const k = toks[p++];
    if (!k) throw new CalcFault("incomplete");
    if (k.t === "num") return good(new D(known && k.v === known.text ? known.full : k.v));
    if (k.t === "√") return deeper(() => { const x = at() === "-" ? signed().v : primary(); if (x.isNegative() && !x.isZero()) throw new CalcFault("root"); return x.sqrt(); });
    if (k.t === "(") {
      if (at() === ")") throw new CalcFault("incomplete");
      const v = sum();
      // A bracket left open at the end is closed for the person
      if (at() === ")") p++; else if (at()) throw new CalcFault("invalid");
      return v;
    }
    throw new CalcFault(k.t === ")" ? "brackets" : "incomplete");
  };
  const v = sum();
  if (p < toks.length) throw new CalcFault(at() === ")" ? "brackets" : "invalid");
  return v;
}

function show(v: Num): CalcResult {
  const exact = v.sd() <= EXACT_DIGITS;
  const s = v.isZero() ? new D(0) : exact ? v : v.toSD(ROUNDED_DIGITS);
  const wide = s.e >= EXACT_DIGITS || s.e < -15;
  return { ok: true, text: wide ? s.toExponential() : s.toFixed(), full: v.toString(), exact };
}

/** Works out an expression. `known` gives the full value behind a rounded number on the screen, so 1 ÷ 3 × 3 is 1. */
export function calculate(src: string, known?: CalcCarry | null): CalcAnswer {
  try {
    const toks = lex(src);
    if (!toks.length) return { ok: false, error: "empty" };
    return show(parse(toks, known ? { ...known, text: known.text.replace(/^-/, "") , full: known.full.replace(/^-/, "") } : undefined));
  } catch (e) {
    if (e instanceof CalcFault) return { ok: false, error: e.code };
    return { ok: false, error: "invalid" };
  }
}

/** Adds the brackets that are still open at the end, for the history. */
export function closeBrackets(src: string): string {
  let open = 0;
  for (const c of src) open += c === "(" ? 1 : c === ")" ? -1 : 0;
  return open > 0 ? src + ")".repeat(open) : src;
}

/** Rounds half away from zero, the usual commercial way. Null keeps every digit. */
export function calcRound(text: string, places: number | null): string {
  if (places === null) return text;
  try { const v = new D(text); return v.e >= EXACT_DIGITS ? text : v.toDecimalPlaces(places).toFixed(); } catch { return text; }
}

export type CalcGrouping = "western" | "indian";
/** 1234567.5 as 1,234,567.5 or 12,34,567.5. Only for reading: copied and inserted numbers have no separators. */
export function calcGrouped(text: string, grouping: CalcGrouping = "western", places: number | null = null): string {
  if (/e/i.test(text)) return text.replace(/e\+?/i, " × 10^").replace(/^-/, "−");
  const m = /^(-?)(\d+)(\.\d+)?$/.exec(places === null ? text : new D(calcRound(text, places)).toFixed(places));
  if (!m) return text;
  const whole = grouping === "indian" && m[2].length > 3
    ? `${m[2].slice(0, -3).replace(/\B(?=(\d{2})+$)/g, ",")},${m[2].slice(-3)}`
    : m[2].replace(/\B(?=(\d{3})+$)/g, ",");
  return `${m[1] ? "−" : ""}${whole}${m[3] ?? ""}`;
}

/* ------------------------------------------------------------------ business tools */

export const CALC_TOOLS = {
  percent: { modes: { of: ["pct", "amount"], share: ["part", "whole"], change: ["from", "to"] } },
  discount: { modes: { main: ["price", "pct"] } },
  profit: { modes: { main: ["cost", "sell"] } },
  margin: { modes: { main: ["cost", "pct"] } },
  markup: { modes: { main: ["cost", "pct"] } },
  gst: { modes: { main: ["amount", "pct"] } },
  tax: { modes: { main: ["amount", "pct"] } },
  currency: { modes: { main: ["amount", "rate"] } },
  revenue: { modes: { main: ["before", "after"] } },
  commission: { modes: { main: ["amount", "pct"] } },
  target: { modes: { main: ["target", "achieved"] } },
} as const;
export type CalcTool = keyof typeof CALC_TOOLS;

export interface CalcRow { key: string; value: string; kind: "money" | "percent" | "rate"; main?: boolean; group?: "added" | "included"; tone?: "good" | "bad" }
export type CalcToolAnswer = { ok: true; rows: CalcRow[] } | { ok: false; error: CalcError | "missing" | "margin"; field?: string };

/** The rates GST knows today first; 12 and 28 percent ended in September 2025 and stay for older papers. */
export const GST_RATES = [{ rate: "5" }, { rate: "18" }, { rate: "40" }, { rate: "3" }, { rate: "12", old: true }, { rate: "28", old: true }] as const;

/** Amounts are rounded to two decimals, and the parts of a tax always add up to its total. Every field also takes an expression. */
export function calcTool(tool: CalcTool, mode: string, input: Record<string, string>): CalcToolAnswer {
  const fields = (CALC_TOOLS[tool].modes as Record<string, readonly string[]>)[mode];
  if (!fields) return { ok: false, error: "invalid" };
  const v: Record<string, Num> = {};
  for (const f of fields) {
    if (!input[f]?.trim()) return { ok: false, error: "missing", field: f };
    // "18%" in a field that already asks for a percentage means 18
    const r = calculate(f === "pct" ? input[f].trim().replace(/%$/, "") : input[f]);
    if (!r.ok) return { ok: false, error: r.error, field: f };
    v[f] = new D(r.full);
  }
  const r2 = (x: Num) => x.toDecimalPlaces(2);
  const money = (key: string, x: Num, more: Partial<CalcRow> = {}): CalcRow => ({ key, value: r2(x).toFixed(2), kind: "money", ...more });
  const pct = (key: string, x: Num, more: Partial<CalcRow> = {}): CalcRow => ({ key, value: r2(x).toFixed(2), kind: "percent", ...more });
  const zero = (field: string): CalcToolAnswer => ({ ok: false, error: "zero", field });
  const tone = (x: Num) => (x.isZero() ? undefined : x.isNegative() ? "bad" as const : "good" as const);
  const share = v.pct?.div(100);
  switch (`${tool}.${mode}`) {
    case "percent.of": { const x = v.amount.times(share); return { ok: true, rows: [money("result", x, { main: true }), money("plus", v.amount.plus(x)), money("less", v.amount.minus(x))] }; }
    case "percent.share": return v.whole.isZero() ? zero("whole") : { ok: true, rows: [pct("share", v.part.div(v.whole).times(100), { main: true })] };
    case "percent.change": case "revenue.main": {
      const [a, b, first] = tool === "revenue" ? [v.before, v.after, "before"] : [v.from, v.to, "from"];
      if (a.isZero()) return zero(first);
      const d = b.minus(a), p = pct("change", d.div(a.abs()).times(100), { tone: tone(d) }), m = money("difference", d, { tone: tone(d) });
      return { ok: true, rows: tool === "revenue" ? [{ ...m, main: true }, p] : [{ ...p, main: true }, m] };
    }
    case "discount.main": { const s = r2(v.price.times(share)); return { ok: true, rows: [money("final", v.price.minus(s), { main: true }), money("saved", s)] }; }
    case "profit.main": {
      const d = v.sell.minus(v.cost), rows = [money(d.isNegative() && !d.isZero() ? "loss" : "profit", d.abs(), { main: true, tone: tone(d) })];
      if (!v.sell.isZero()) rows.push(pct("margin", d.div(v.sell).times(100)));
      if (!v.cost.isZero()) rows.push(pct("markup", d.div(v.cost).times(100)));
      return { ok: true, rows };
    }
    case "margin.main": {
      if (v.pct.gte(100)) return { ok: false, error: "margin", field: "pct" };
      const s = v.cost.div(new D(1).minus(share)), d = r2(s).minus(v.cost);
      return { ok: true, rows: [money("sell", s, { main: true }), money("profit", d), ...(v.cost.isZero() ? [] : [pct("markup", s.minus(v.cost).div(v.cost).times(100))])] };
    }
    case "markup.main": {
      const s = v.cost.times(share.plus(1)), d = r2(s).minus(v.cost);
      return { ok: true, rows: [money("sell", s, { main: true }), money("profit", d), ...(s.isZero() ? [] : [pct("margin", s.minus(v.cost).div(s).times(100))])] };
    }
    case "gst.main": case "tax.main": {
      if (v.pct.lte(-100)) return { ok: false, error: "invalid", field: "pct" };
      const split = (tax: Num, group: "added" | "included") => { if (tool !== "gst") return []; const c = r2(tax.div(2)); return [money("cgst", c, { group }), money("sgst", tax.minus(c), { group })]; };
      const added = r2(v.amount.times(share)), base = r2(v.amount.div(share.plus(1))), inside = r2(v.amount.minus(base));
      return { ok: true, rows: [
        money("total", v.amount.plus(added), { main: true, group: "added" }), money("tax", added, { group: "added" }), ...split(added, "added"),
        money("base", base, { main: true, group: "included" }), money("tax", inside, { group: "included" }), ...split(inside, "included"),
      ] };
    }
    case "currency.main": return v.rate.lte(0) ? zero("rate") : { ok: true, rows: [money("converted", v.amount.times(v.rate), { main: true }), { key: "inverse", value: new D(1).div(v.rate).toSD(8).toFixed(), kind: "rate" }] };
    case "commission.main": { const c = r2(v.amount.times(share)); return { ok: true, rows: [money("commission", c, { main: true }), money("after", v.amount.minus(c))] }; }
    case "target.main": {
      if (v.target.lte(0)) return zero("target");
      const left = v.target.minus(v.achieved);
      return { ok: true, rows: [pct("achievement", v.achieved.div(v.target).times(100), { main: true, tone: left.gt(0) ? undefined : "good" }), money(left.isNegative() && !left.isZero() ? "above" : "remaining", left.abs())] };
    }
  }
  return { ok: false, error: "invalid" };
}

/* ------------------------------------------------------------------ what is saved for a person */

export interface CalcSettings {
  keepHistory: boolean; layout: "compact" | "expanded"; mode: "app" | "light" | "dark" | "system"; colours: "quickcalc" | "app"; decimals: number | null; grouping: CalcGrouping;
}
export const DEFAULT_CALC_SETTINGS: CalcSettings = { keepHistory: true, layout: "compact", mode: "app", colours: "quickcalc", decimals: null, grouping: "western" };
/** How many calculations the history keeps. */
export const CALC_HISTORY = 100;

export function sanitizeCalcSettings(raw: unknown): CalcSettings {
  const r = (raw && typeof raw === "object" ? raw : {}) as Partial<Record<keyof CalcSettings, unknown>>, d = DEFAULT_CALC_SETTINGS;
  const pick = <T extends string>(x: unknown, all: readonly T[], or: T) => (all.includes(x as T) ? (x as T) : or);
  return {
    keepHistory: r.keepHistory !== false,
    layout: pick(r.layout, ["compact", "expanded"], d.layout),
    mode: pick(r.mode, ["app", "light", "dark", "system"], d.mode),
    colours: pick(r.colours, ["quickcalc", "app"], d.colours),
    decimals: [0, 2, 3, 4].includes(r.decimals as number) ? (r.decimals as number) : null,
    grouping: pick(r.grouping, ["western", "indian"], d.grouping),
  };
}
