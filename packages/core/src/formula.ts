import Decimal from "decimal.js";

/**
 * Safe formula engine for no-code pricing fields (spec sections 20 and 34).
 * It parses a small expression language and never evaluates user code.
 * Supported: numbers, field names, + - * / ^, comparisons, and/or/not,
 * parentheses and the functions min, max, round, ceil, floor, abs, if.
 */

type Tok = { t: "num" | "id" | "op" | "lp" | "rp" | "comma"; v: string };

export class FormulaError extends Error {}

function lex(src: string): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  if (src.length > 2000) throw new FormulaError("Formula is too long");
  while (i < src.length) {
    const c = src[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) {
      let j = i; while (j < src.length && /[0-9.]/.test(src[j])) j++;
      out.push({ t: "num", v: src.slice(i, j) }); i = j; continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i; while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      out.push({ t: "id", v: src.slice(i, j) }); i = j; continue;
    }
    const two = src.slice(i, i + 2);
    if ([">=", "<=", "==", "!="].includes(two)) { out.push({ t: "op", v: two }); i += 2; continue; }
    if ("+-*/^<>".includes(c)) { out.push({ t: "op", v: c }); i++; continue; }
    if (c === "(") { out.push({ t: "lp", v: c }); i++; continue; }
    if (c === ")") { out.push({ t: "rp", v: c }); i++; continue; }
    if (c === ",") { out.push({ t: "comma", v: c }); i++; continue; }
    throw new FormulaError(`Unexpected character "${c}"`);
  }
  return out;
}

export type Node =
  | { k: "num"; v: Decimal }
  | { k: "var"; name: string }
  | { k: "un"; op: string; a: Node }
  | { k: "bin"; op: string; a: Node; b: Node }
  | { k: "call"; fn: string; args: Node[] };

const FUNCS: Record<string, [number, number]> = { min: [1, 50], max: [1, 50], round: [1, 2], ceil: [1, 1], floor: [1, 1], abs: [1, 1], if: [3, 3] };

export function parseFormula(src: string): Node {
  const toks = lex(src);
  let p = 0;
  const peek = () => toks[p];
  const eat = (t?: Tok["t"], v?: string) => {
    const tok = toks[p];
    if (!tok || (t && tok.t !== t) || (v && tok.v !== v)) throw new FormulaError(`Expected ${v ?? t ?? "more input"}`);
    p++; return tok;
  };
  const isKw = (v: string) => peek()?.t === "id" && peek()!.v.toLowerCase() === v;
  const or = (): Node => { let a = and(); while (isKw("or")) { p++; a = { k: "bin", op: "or", a, b: and() }; } return a; };
  const and = (): Node => { let a = not(); while (isKw("and")) { p++; a = { k: "bin", op: "and", a, b: not() }; } return a; };
  const not = (): Node => (isKw("not") ? (p++, { k: "un", op: "not", a: not() }) : cmp());
  const cmp = (): Node => {
    let a = add();
    while (peek()?.t === "op" && ["<", ">", "<=", ">=", "==", "!="].includes(peek()!.v)) { const op = eat().v; a = { k: "bin", op, a, b: add() }; }
    return a;
  };
  const add = (): Node => {
    let a = mul();
    while (peek()?.t === "op" && "+-".includes(peek()!.v)) { const op = eat().v; a = { k: "bin", op, a, b: mul() }; }
    return a;
  };
  const mul = (): Node => {
    let a = unary();
    while (peek()?.t === "op" && "*/".includes(peek()!.v)) { const op = eat().v; a = { k: "bin", op, a, b: unary() }; }
    return a;
  };
  const unary = (): Node => (peek()?.t === "op" && peek()!.v === "-" ? (p++, { k: "un", op: "-", a: unary() }) : pow());
  const pow = (): Node => { const a = atom(); if (peek()?.t === "op" && peek()!.v === "^") { p++; return { k: "bin", op: "^", a, b: unary() }; } return a; };
  const atom = (): Node => {
    const tok = peek();
    if (!tok) throw new FormulaError("Formula ended unexpectedly");
    if (tok.t === "num") { p++; try { return { k: "num", v: new Decimal(tok.v) }; } catch { throw new FormulaError(`Bad number "${tok.v}"`); } }
    if (tok.t === "lp") { p++; const e = or(); eat("rp"); return e; }
    if (tok.t === "id") {
      p++;
      if (peek()?.t === "lp") {
        const fn = tok.v.toLowerCase();
        if (!FUNCS[fn]) throw new FormulaError(`Unknown function "${tok.v}"`);
        p++;
        const args: Node[] = [];
        if (peek()?.t !== "rp") { args.push(or()); while (peek()?.t === "comma") { p++; args.push(or()); } }
        eat("rp");
        const [lo, hi] = FUNCS[fn];
        if (args.length < lo || args.length > hi) throw new FormulaError(`${fn} takes ${lo === hi ? lo : `${lo} to ${hi}`} arguments`);
        return { k: "call", fn, args };
      }
      return { k: "var", name: tok.v };
    }
    throw new FormulaError(`Unexpected "${tok.v}"`);
  };
  const tree = or();
  if (p !== toks.length) throw new FormulaError(`Unexpected "${toks[p].v}"`);
  return tree;
}

export function formulaVariables(node: Node, acc = new Set<string>()): Set<string> {
  if (node.k === "var") acc.add(node.name);
  else if (node.k === "un") formulaVariables(node.a, acc);
  else if (node.k === "bin") { formulaVariables(node.a, acc); formulaVariables(node.b, acc); }
  else if (node.k === "call") node.args.forEach((a) => formulaVariables(a, acc));
  return acc;
}

export function evaluate(node: Node, vars: Record<string, string | number | Decimal | boolean | null | undefined>): Decimal {
  const b = (d: Decimal) => !d.isZero();
  const D = (x: boolean) => new Decimal(x ? 1 : 0);
  switch (node.k) {
    case "num": return node.v;
    case "var": {
      const v = vars[node.name];
      if (v === undefined || v === null || v === "") throw new FormulaError(`"${node.name}" has no value`);
      if (typeof v === "boolean") return D(v);
      try { return new Decimal(v as Decimal.Value); } catch { throw new FormulaError(`"${node.name}" is not a number`); }
    }
    case "un": { const a = evaluate(node.a, vars); return node.op === "-" ? a.neg() : D(!b(a)); }
    case "bin": {
      if (node.op === "and") return D(b(evaluate(node.a, vars)) && b(evaluate(node.b, vars)));
      if (node.op === "or") return D(b(evaluate(node.a, vars)) || b(evaluate(node.b, vars)));
      const a = evaluate(node.a, vars), c = evaluate(node.b, vars);
      switch (node.op) {
        case "+": return a.add(c);
        case "-": return a.sub(c);
        case "*": return a.mul(c);
        case "/": if (c.isZero()) throw new FormulaError("Division by zero"); return a.div(c);
        case "^": if (!c.isInteger() || c.abs().gt(100)) throw new FormulaError("Powers must be whole numbers up to 100"); return a.pow(c);
        case "<": return D(a.lt(c)); case ">": return D(a.gt(c));
        case "<=": return D(a.lte(c)); case ">=": return D(a.gte(c));
        case "==": return D(a.eq(c)); case "!=": return D(!a.eq(c));
      }
      throw new FormulaError(`Unknown operator ${node.op}`);
    }
    case "call": {
      if (node.fn === "if") return b(evaluate(node.args[0], vars)) ? evaluate(node.args[1], vars) : evaluate(node.args[2], vars);
      const args = node.args.map((a) => evaluate(a, vars));
      switch (node.fn) {
        case "min": return Decimal.min(...args);
        case "max": return Decimal.max(...args);
        case "round": return args[0].toDecimalPlaces(args[1] ? args[1].toNumber() : 0, Decimal.ROUND_HALF_UP);
        case "ceil": return args[0].ceil();
        case "floor": return args[0].floor();
        case "abs": return args[0].abs();
      }
      throw new FormulaError(`Unknown function ${node.fn}`);
    }
  }
}

export function evaluateFormula(src: string, vars: Parameters<typeof evaluate>[1]): Decimal {
  return evaluate(parseFormula(src), vars);
}
