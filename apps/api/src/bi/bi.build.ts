import { autoGrain, average, BID_DIMS, BID_SETS, bucketLabel, bucketOf, buckets, groupBy, growth, localDay, percent, PROJECT_SETS, readableGrain, REQUEST_SETS, round, type BiBid, type BiBlock, type BiChart, type BiColumn, type BiFinding, type BiKpi, type BiProject, type BiRequest, type BiSeries, type BiTable, type BiUnit, type Drill, type Grain, type Money, type MoneyKind, type Span } from "@sampbidx/core";
import type { Facts } from "./bi.facts";

export type Cell = string | number | null;
export const C = { blue: "var(--v1)", orange: "var(--v2)", teal: "var(--v3)", yellow: "var(--v4)", pink: "var(--v5)", green: "var(--v6)", violet: "var(--v7)", red: "var(--v8)", grey: "var(--v0)", win: "var(--win)", loss: "var(--loss)", ok: "var(--tat-ok)", over: "var(--tat-over)", warn: "var(--tat-warn)", own: "var(--d1)", own2: "var(--d2)" };
export const col = (key: string, label: string, unit: BiUnit = "count"): BiColumn => ({ key, label, unit });
const HOUR = 3600_000; export const minutes = (a: Date | null, b: Date | null) => (a && b && b >= a ? (+b - +a) / 60_000 : null); export const known = (v: (number | null | undefined)[]) => v.filter((x): x is number => x !== null && x !== undefined);
export const meanOf = (v: (number | null | undefined)[]) => { const a = average(known(v)); return a === null ? null : round(a, 2); };
export const sumOf = (v: (number | null | undefined)[]) => round(known(v).reduce((a, b) => a + b, 0), 2);
type Opt = { key?: string; label?: string; good?: "up" | "down"; tone?: string; icon?: string; note?: string; def?: string };
type Need = "sell" | "cost" | "margin";

/** Builds figures, charts and tables so that each carries its own definition and the way to the records behind it. */
export class Build {
  readonly hidden = new Set<string>(); readonly findings: BiFinding[] = []; readonly grain: Grain; readonly keys: string[];
  constructor(readonly d: Facts) {
    const all = [...d.bids.map((b) => b.receivedAt), ...d.requests.map((r) => r.sentAt), ...d.projects.map((p) => p.createdAt)]; const first = all.length ? new Date(Math.min(...all.map(Number))) : d.now;
    const from = localDay(d.span.from ?? first, d.tz), end = d.span.to && d.span.to <= d.now ? new Date(+d.span.to - 1) : d.now; const to = localDay(end, d.tz);
    this.grain = readableGrain(d.grain ?? autoGrain(from, to), from, to); this.keys = buckets(from, to < from ? from : to, this.grain);
  }
  /** Checks a right once and remembers what stayed hidden, so the page can say so. */
  may(need: Need, label: string) { const ok = this.d.see[need]; if (!ok) this.hidden.add(label); return ok; }
  get cur() { return this.d.x.currency; }

  // ---------------------------------------------------------------- Figures
  private kpi(key: string, label: string, unit: BiUnit, def: string, f: (s: Span) => number | null, o: Opt & { drill?: Drill } = {}): BiKpi { return { key: o.key ?? key, label: o.label ?? label, value: f(this.d.span), unit, before: this.d.before ? f(this.d.before) : null, def: o.def ?? def, drill: o.drill, good: o.good, tone: o.tone, icon: o.icon, note: o.note }; }
  bids(set: string, o: Opt = {}) { const s = BID_SETS[set]; return { ...this.kpi(set, s.label, "count", s.def, (sp) => this.d.bidsIn(set, sp).length, { ...o, drill: { of: "bids", set } }), ...(s.now ? { before: null } : {}) }; }
  requests(set: string, o: Opt = {}) { const s = REQUEST_SETS[set]; return this.kpi(`r_${set}`, s.label, "count", s.def, (sp) => this.d.requestsIn(set, sp).length, { ...o, drill: { of: "requests", set } }); }
  projects(set: string, o: Opt = {}) { const s = PROJECT_SETS[set]; return { ...this.kpi(`p_${set}`, s.label, "count", s.def, (sp) => this.d.projectsIn(set, sp).length, { ...o, drill: { of: "projects", set } }), ...(s.now ? { before: null } : {}) }; }
  value(key: string, label: string, unit: BiUnit, def: string, f: (s: Span) => number | null, o: Opt & { drill?: Drill } = {}) { return this.kpi(key, label, unit, def, f, o); }
  money(key: string, label: string, kind: MoneyKind, need: Need, def: string, items: (s: Span) => { amount: string | null; currency: string | null }[], o: Opt & { drill?: Drill } = {}): BiKpi[] {
    if (!this.may(need, label)) return []; const m: Money = this.d.x.sum(items(this.d.span)); return [{ ...this.kpi(key, label, "money", def, (s) => this.d.x.sum(items(s)).total, o), value: m.total, money: m, kind }];
  }
  amount(key: string, label: string, kind: MoneyKind, need: Need, def: string, f: (s: Span) => number | null, o: Opt & { drill?: Drill } = {}): BiKpi[] { return this.may(need, label) ? [{ ...this.kpi(key, label, "money", def, f, o), kind }] : []; }
  quoted(set: string) { return (s: Span) => this.d.bidsIn(set, s).map((b) => ({ amount: b.quoted, currency: b.currency })); }
  awarded(s: Span) { return this.d.bidsIn("won", s).map((b) => ({ amount: b.awarded, currency: b.currency })); }
  winRate = (o: Opt = {}) => this.value("win_rate", "Win rate", "percent", "Bids won divided by bids won plus lost, both by decision date. Open, cancelled and rejected bids are not counted.", (s) => percent(this.d.bidsIn("won", s).length, this.d.bidsIn("decided", s).length), { good: "up", drill: { of: "bids", set: "decided" }, ...o });
  tatRate = (o: Opt = {}) => this.value("tat_rate", "TAT compliance", "percent", "Bids finished within their turnaround time divided by all measured bids. Cancelled and rejected bids are not measured.", (s) => percent(this.d.bidsIn("tat_met", s).length, this.d.bidsIn("tat_done", s).length), { good: "up", drill: { of: "bids", set: "tat_done" }, ...o });
  answerRate = (o: Opt = {}) => this.value("vendor_rate", "Vendor response rate", "percent", "Vendor requests answered (costing or decline) divided by requests sent in the chosen dates.", (s) => percent(this.d.requestsIn("answered", s).length, this.d.requestsIn("sent", s).length), { good: "up", drill: { of: "requests", set: "answered" }, ...o });
  closureRate = (o: Opt = {}) => this.value("closure_rate", "Project closure rate", "percent", "Projects created in the chosen dates that are completed or closed by now, divided by all projects created in these dates.", (s) => percent(this.d.projectsIn("done_of_created", s).length, this.d.projectsIn("created", s).length), { good: "up", drill: { of: "projects", set: "done_of_created" }, ...o });

  // ---------------------------------------------------------------- Over time
  /** Rows of a set by the period they fall in. */
  spread<T>(rows: T[], on: (r: T) => Date | null) { const m = new Map<string, T[]>(this.keys.map((k) => [k, []])); for (const r of rows) { const d = on(r); if (d) m.get(bucketOf(d, this.grain, this.d.tz))?.push(r); } return m; }
  trend(key: string, title: string, def: string, form: BiChart["form"], unit: BiUnit, series: BiSeries[], values: (k: string) => (number | null)[], drill?: (k: string) => (Drill | null)[], span = 6): BiChart {
    return { type: "chart", key, title, def, form, unit, series, time: true, span, rows: this.keys.map((k) => ({ key: k, label: bucketLabel(k), title: bucketLabel(k, true), values: values(k), drill: drill?.(k) })) };
  }
  bidTrend(key: string, title: string, sets: [string, string, string][], form: BiChart["form"] = "lines", span = 6) {
    const m = sets.map(([s]) => this.spread(this.d.bidsIn(s), BID_SETS[s].on)); return this.trend(key, title, sets.map(([s]) => `${BID_SETS[s].label}: ${BID_SETS[s].def}`).join(" "), form, "count", sets.map(([k, name, color]) => ({ key: k, name, color })), (k) => m.map((x) => x.get(k)?.length ?? 0), (k) => sets.map(([set]) => ({ of: "bids", set, bucket: k })), span);
  }
  valueTrend(key: string, title: string, def: string, sets: [string, string, string, "quoted" | "awarded"][], form: BiChart["form"] = "grouped", span = 6): BiBlock[] {
    if (!this.may("sell", title)) return []; const m = sets.map(([s]) => this.spread(this.d.bidsIn(s), BID_SETS[s].on));
    return [this.trend(key, title, def, form, "money", sets.map(([k, name, color]) => ({ key: k, name, color })), (k) => m.map((x, i) => sumOf((x.get(k) ?? []).map((b) => this.d.x.to(b[sets[i][3]], b.currency)))), (k) => sets.map(([set]) => ({ of: "bids", set, bucket: k })), span)];
  }

  // ---------------------------------------------------------------- By client, country, methodology ...
  ranked<T>(key: string, title: string, def: string, rows: T[], of: (r: T) => [string, string][], unit: BiUnit, measure: (rows: T[]) => number | null, o: { form?: "bars" | "pie" | "columns"; top?: number; color?: string; note?: (rows: T[]) => string; drill?: (key: string) => Drill; span?: number; name?: string; colors?: Record<string, string>; low?: boolean; empty?: string } = {}): BiChart {
    const g = groupBy(rows, of).map((x) => ({ ...x, v: measure(x.rows) })).filter((x) => x.v !== null && (x.v !== 0 || o.low)).sort((a, b) => (o.low ? a.v! - b.v! : b.v! - a.v!) || b.rows.length - a.rows.length); const top = g.slice(0, o.top ?? (o.form === "pie" ? 8 : 10));
    // What does not fit becomes one honest rest instead of disappearing.
    const rest = o.form === "pie" && (unit === "count" || unit === "money") ? g.slice(top.length) : [];
    return { type: "chart", key, title, def, form: o.form ?? "bars", unit, span: o.span ?? 6, empty: o.empty, series: [{ key: "v", name: o.name ?? title, color: o.color ?? C.own }], rows: [...top.map((x) => ({ key: x.key, label: x.label, values: [x.v], note: o.colors?.[x.key] ?? o.note?.(x.rows), drill: o.drill ? [o.drill(x.key)] : undefined })), ...(rest.length ? [{ key: "+", label: `${rest.length} more`, values: [sumOf(rest.map((x) => x.v))], note: C.grey }] : [])] };
  }
  bidsBy(key: string, title: string, set: string, dim: string, o: Parameters<Build["ranked"]>[7] & { value?: "quoted" | "awarded" } = {}): BiBlock[] {
    const rows = this.d.bidsIn(set); const drill = (k: string): Drill => ({ of: "bids", set, dim, key: k }); const twice = BID_DIMS[dim].many ? ` A bid with more than one ${BID_DIMS[dim].label.toLowerCase()} counts in each of them.` : "";
    if (o.value) { const f = o.value; return this.may("sell", title) ? [this.ranked(key, title, `${f === "quoted" ? "Quoted" : "Awarded"} value. ${BID_SETS[set].def}${twice}`, rows, BID_DIMS[dim].of, "money", (r) => sumOf(r.map((b) => this.d.x.to(b[f], b.currency))), { note: (r) => `${r.length} ${r.length === 1 ? "bid" : "bids"}`, ...(o as object), drill })] : []; }
    return [this.ranked(key, title, BID_SETS[set].def + twice, rows, BID_DIMS[dim].of, "count", (r) => r.length, { ...(o as object), drill })];
  }
  /** Received, submitted, won, lost, win rate and values for each client, country and so on. */
  performance(key: string, dim: string, o: { title?: string; span?: number; top?: number; compare?: boolean } = {}): BiTable {
    const d = this.d, of = BID_DIMS[dim].of; const m = new Map<string, { label: string; r: number; s: number; w: BiBid[]; l: BiBid[]; q: BiBid[] }>(); const at = ([k, label]: [string, string]) => { let x = m.get(k); if (!x) m.set(k, (x = { label, r: 0, s: 0, w: [], l: [], q: [] })); return x; };
    for (const b of d.bidsIn("received")) for (const k of of(b)) at(k).r++; for (const b of d.bidsIn("submitted")) for (const k of of(b)) { const x = at(k); x.s++; x.q.push(b); } for (const b of d.bidsIn("won")) for (const k of of(b)) at(k).w.push(b); for (const b of d.bidsIn("lost")) for (const k of of(b)) at(k).l.push(b);
    const v = (l: BiBid[], f: "quoted" | "awarded") => sumOf(l.map((b) => d.x.to(b[f], b.currency))); const sell = d.see.sell;
    return {
      type: "table", key, title: o.title ?? `Performance by ${BID_DIMS[dim].label.toLowerCase()}`, span: o.span ?? 12, compare: o.compare ?? true, def: `Received, submitted, won and lost by their own dates. Win rate = won / (won + lost).${BID_DIMS[dim].many ? ` A bid with more than one ${BID_DIMS[dim].label.toLowerCase()} counts in each, so the rows can add up to more than the total.` : ""}`,
      columns: [col("name", BID_DIMS[dim].label, "text"), col("received", "Received"), col("submitted", "Submitted"), col("won", "Won"), col("lost", "Lost"), col("rate", "Win rate", "percent"), ...(sell ? [col("quoted", "Quoted value", "money"), col("wonValue", "Won value", "money"), col("lostValue", "Lost value", "money")] : [])],
      rows: [...m].sort((a, b) => b[1].r + b[1].s - a[1].r - a[1].s || a[1].label.localeCompare(b[1].label)).slice(0, o.top ?? 100).map(([k, x]) => ({ key: k, drill: { of: "bids" as const, set: "received", dim, key: k }, cells: [x.label, x.r, x.s, x.w.length, x.l.length, percent(x.w.length, x.w.length + x.l.length), ...(sell ? [v(x.q, "quoted"), v(x.w, "awarded"), v(x.l, "quoted")] : [])] })),
    };
  }
  /** The same figures by month, quarter or year, for the comparison of periods. */
  periods(key: string, title: string, span = 12): BiTable {
    const sets = ["received", "submitted", "won", "lost"] as const; const m = sets.map((s) => this.spread(this.d.bidsIn(s), BID_SETS[s].on)); const sell = this.d.see.sell; let last: number | null = null;
    return { type: "table", key, title, span, def: "Each bid stands in the period of the event: receipt, submission or decision. Change compares the won value with the period before.", columns: [col("p", "Period", "text"), col("r", "Received"), col("s", "Submitted"), col("w", "Won"), col("l", "Lost"), col("rate", "Win rate", "percent"), ...(sell ? [col("v", "Won value", "money"), col("g", "Change", "percent")] : [])],
      rows: this.keys.map((k) => { const [r, s, w, l] = m.map((x) => x.get(k) ?? []); const v = sumOf(w.map((b) => this.d.x.to(b.awarded, b.currency))); const g = growth(v, last); last = v; return { key: k, drill: { of: "bids" as const, set: "received", bucket: k }, cells: [bucketLabel(k, true), r.length, s.length, w.length, l.length, percent(w.length, w.length + l.length), ...(sell ? [v, g] : [])] as Cell[] }; }).reverse() };
  }

  // ---------------------------------------------------------------- Vendors
  quotes(rows: BiRequest[] = this.d.requestsIn("quoted")) { return rows.filter((r) => r.total !== null); }
  /** Prices per interview in the display currency, one for each priced country. */
  cpis(rows: BiRequest[]) { return rows.flatMap((r) => r.lines.filter((l) => l.cpi !== null).map((l) => ({ r, country: l.country, cpi: this.d.x.to(l.cpi, r.currency) }))).filter((x): x is { r: BiRequest; country: string; cpi: number } => x.cpi !== null); }
  answerMinutes = (rows: BiRequest[]) => meanOf(rows.map((r) => minutes(r.sentAt, r.answeredAt)));
  find(tone: BiFinding["tone"], text: string, drill?: Drill) { this.findings.push({ tone, text, drill }); }
}
export const hours = (m: number | null) => (m === null ? null : round((m * 60_000) / HOUR));
export const projectDays = (p: BiProject) => (p.doneAt ? ((+p.doneAt - +(p.startDate ?? p.createdAt)) / 86400_000 >= 0 ? (+p.doneAt - +(p.startDate ?? p.createdAt)) / 86400_000 : null) : null);
