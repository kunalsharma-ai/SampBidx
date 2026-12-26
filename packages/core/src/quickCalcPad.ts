import { calcRound, calculate, closeBrackets, type CalcAnswer, type CalcCarry, type CalcError } from "./quickCalc";

/** What the calculator holds while somebody works with it. Pure functions, so every key can be tested without a browser. */
export interface CalcPad {
  expr: string;
  /** Where the cursor stands in expr */
  at: number;
  /** The full number behind a rounded result in expr */
  carry: CalcCarry | null;
  /** The answer is on the screen: a digit starts afresh, an operator goes on with it */
  done: boolean;
  /** The calculation that led to the answer */
  before: string;
  last: CalcCarry | null;
  memory: string | null;
  error: CalcError | null;
}
export const EMPTY_PAD: CalcPad = { expr: "", at: 0, carry: null, done: false, before: "", last: null, memory: null, error: null };

const NUM = "(?:\\d[\\d,]*\\.?\\d*|\\.\\d+)(?:e[+-]?\\d+)?";
const pretty = (s: string) => s.replace(/-/g, "−").replace(/e−/g, "e-").replace(/\*/g, "×").replace(/\//g, "÷");
/** Keeps what a calculation can contain, for pasted text. */
export const padText = (s: string) => pretty(s.replace(/[\r\n\t]+/g, " ").replace(/\*\*/g, "^").replace(/sqrt/gi, "√").replace(/x/gi, "×").replace(/[^\d.,+\-−*×/÷()^%√² mode]/gi, "")).replace(/^\s+/, "").slice(0, 500);

export const padAnswer = (p: CalcPad): CalcAnswer => calculate(p.expr, p.carry);
const set = (p: CalcPad, expr: string, at = expr.length, more: Partial<CalcPad> = {}): CalcPad => ({ ...p, expr: expr.slice(0, 500), at: Math.min(at, 500), done: false, error: null, ...more });
/** The answer as a number that calculations can start from. */
const start = (p: CalcPad, c: CalcCarry): CalcPad => { const t = pretty(c.text); return { ...p, expr: t, at: t.length, carry: c, done: false, error: null }; };



export function padPress(p: CalcPad, key: string, decimals: number | null = null): CalcPad {
  const left = p.expr.slice(0, p.at), right = p.expr.slice(p.at);
  const put = (s: string, q = p) => set(q, q.expr.slice(0, q.at) + s + q.expr.slice(q.at), q.at + s.length);
  const fresh: CalcPad = { ...p, expr: "", at: 0, carry: null, done: false, before: "", error: null };

  if (/^\d+$/.test(key)) return put(key, p.done ? fresh : p);
  switch (key) {
    case ".": {
      const q = p.done ? fresh : p, l = q.expr.slice(0, q.at), n = new RegExp(`${NUM}$`).exec(l)?.[0] ?? "", r = /^[\d.]*/.exec(q.expr.slice(q.at))![0];
      return n.includes(".") || r.includes(".") ? p : put(/\d$/.test(l) ? "." : "0.", q);
    }
    case "+": case "-": case "*": case "/": case "^": case "mod": {
      const s = key === "mod" ? " mod " : pretty(key);
      if (!p.expr) return key === "-" ? put("−") : p.last ? put(s, start(p, p.last)) : p;
      const tail = /( mod |[+−×÷^])$/.exec(left);
      if (!tail) return /[(√]$/.test(left) && key !== "-" ? p : put(s);
      // 5 × −3 is a calculation; any other second operator replaces the first
      if (key === "-" && /[×÷^]| mod /.test(tail[0])) return put(s);
      const cut = left.slice(0, -tail[0].length);
      return !cut || /[(√×÷^]$/.test(cut) ? p : set(p, cut + s + right, cut.length + s.length);
    }
    case "%": case "²": return /[\d.)%²]$/.test(left) ? put(key) : !p.expr && p.last ? put(key, start(p, p.last)) : p;
    case "(": return put("(", p.done ? fresh : p);
    case ")": return (left.match(/\(/g)?.length ?? 0) > (left.match(/\)/g)?.length ?? 0) ? put(")") : p;
    // On a finished number the root is taken of it; otherwise it waits for one
    case "√": return p.done || new RegExp(`^−?${NUM}$`).test(p.expr) ? set(p, `√(${p.expr})`) : put("√(");
    case "1/x": return p.expr ? set(p, `1÷(${closeBrackets(p.expr)})`) : p;
    case "±": {
      if (!p.expr) return put("−");
      const inside = new RegExp(`\\(−(${NUM})\\)$`).exec(left), m = inside ?? new RegExp(`(${NUM})$`).exec(left);
      if (!m) {
        const all = closeBrackets(p.expr), whole = (x: string) => /^\(.*\)$/.test(x) && calculate(x.slice(1, -1)).ok;
        return all.startsWith("−") && whole(all.slice(1)) ? set(p, all.slice(2, -1)) : /[)%²]$/.test(all) ? set(p, `−${whole(all) ? all : `(${all})`}`) : p;
      }
      const head = left.slice(0, m.index), n = m[1];
      if (inside || head === "−") { const h = inside ? head : ""; return set(p, h + n + right, h.length + n.length); }
      return head ? set(p, `${head}(−${n})${right}`, head.length + n.length + 3) : set(p, `−${n}${right}`, n.length + 1);
    }
    case "AC": return { ...fresh, last: p.last };
    case "⌫": {
      if (!p.at) return p;
      const n = / mod $/.test(left) ? 5 : 1;
      return set(p, left.slice(0, -n) + right, p.at - n);
    }
    case "ans": return p.last ? padNumber(p, p.last) : p;
    case "mc": return { ...p, memory: null };
    case "mr": { const m = p.memory === null ? null : calculate(p.memory); return m?.ok ? padNumber(p, m) : p; }
    case "m+": case "m-": {
      const a = padAnswer(p);
      if (!a.ok) return { ...p, error: a.error };
      const sum = calculate(`${p.memory ?? "0"}${key === "m+" ? "+" : "-"}(${a.full})`);
      return sum.ok ? { ...p, memory: sum.full, error: null } : { ...p, error: sum.error };
    }
    case "=": {
      const a = padAnswer(p);
      if (!a.ok) return a.error === "empty" ? p : { ...p, error: a.error };
      const c = { text: calcRound(a.text, decimals), full: a.full }, text = pretty(c.text);
      return { ...p, expr: text, at: text.length, carry: c, last: c, done: true, before: p.done ? p.before : closeBrackets(p.expr), error: null };
    }
  }
  return p;
}

/** Puts a finished number in: as the start of a new calculation, or at the cursor behind an operator. */
export function padNumber(p: CalcPad, c: CalcCarry): CalcPad {
  const t = pretty(c.text);
  if (p.done || !p.expr || /^[\d.,−]+$/.test(p.expr)) return { ...start(p, c), before: "", done: true, last: c };
  const s = t.startsWith("−") ? `(${t})` : t;
  if (/[\d.]$/.test(p.expr.slice(0, p.at))) return p;
  return { ...set(p, p.expr.slice(0, p.at) + s + p.expr.slice(p.at), p.at + s.length), carry: c.text === c.full ? p.carry : c };
}

/** Typing, pasting and deleting inside the field itself. */
export function padEdit(p: CalcPad, raw: string, at: number): CalcPad {
  const expr = padText(raw);
  return { ...p, expr, at: Math.max(0, Math.min(expr.length, at - (raw.length - expr.length))), carry: expr ? p.carry : null, done: false, before: p.done ? "" : p.before, error: null };
}

/** A calculation from the history, ready to be changed. */
export const padReopen = (p: CalcPad, expression: string): CalcPad => { const e = padText(expression); return { ...p, expr: e, at: e.length, carry: null, done: false, before: "", error: null }; };
