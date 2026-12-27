/**
 * Revenue & Performance Hub: who brought which business, and what it is worth.
 *
 * It builds on the records of Analytics (bi.ts): one bid is one record, every figure uses the date of its own event, and the kinds of
 * money (opportunity, submitted, awarded, invoiced, collected) never stand for one another. What is added here is the credit: the
 * Business Relationship Owner of a bid on the day of the event, with shares when several people brought it together.
 * Everything in this file is pure: the API gives it records, the tests give it records whose answer is known.
 */
import Decimal from "decimal.js";
import { fxConvert, type FxRate, type FxTable } from "./fx";
import { bucketOfDay, percent, round, type BiState, type Grain } from "./bi";

// ------------------------------------------------------------------ Credit
export interface CreditShare { ownerId: string; /** Percent of the credit, 0 to 100 */ share: number }
/** From this day on (null: from the beginning) the credit is shared like this. Later entries win over earlier ones. */
export interface CreditSpan { from: string | null; shares: CreditShare[] }
/** Null when the shares are fine, otherwise what is wrong with them. */
export function sharesProblem(shares: CreditShare[]): string | null {
  if (!shares.length) return "Choose a Business Relationship Owner";
  if (new Set(shares.map((s) => s.ownerId)).size !== shares.length) return "Each person can be named only once";
  if (shares.some((s) => !(s.share > 0) || s.share > 100)) return "Every share must be more than 0% and at most 100%";
  if (shares.reduce((a, s) => a.plus(s.share), new Decimal(0)).gt(100)) return "The shares add up to more than 100%";
  return null;
}
/** Who gets the credit for something that happened on `day`. */
export function creditOn(spans: CreditSpan[], day: string): CreditShare[] {
  for (let i = spans.length - 1; i >= 0; i--) if (spans[i].from === null || spans[i].from! <= day) return spans[i].shares;
  return [];
}
export const shareOf = (spans: CreditSpan[], day: string, ownerId: string) => (creditOn(spans, day).find((s) => s.ownerId === ownerId)?.share ?? 0) / 100;

/** "Kunal  SHARMA" and "kunal sharma" are the same person. */
export const ownerKey = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();

// ------------------------------------------------------------------ Records
export interface PerfOwner { id: string; name: string; active: boolean; teamIds: string[] }
export interface Deal {
  id: string; ref: string; title: string; client: { id: string; name: string }; category: string | null; industries: string[]; teamId: string | null; state: BiState;
  /** Days in the time zone of the organisation */
  received: string; submitted: string | null; decided: string | null;
  currency: string; estimated: string | null; quoted: string | null; awarded: string | null; netShare: number;
  credits: CreditSpan[]; /** Marked as the same request as another one, and not taken up since */ duplicate: boolean;
}
export type LedgerKind = "CONFIRMED" | "INVOICED" | "COLLECTED";
export interface LedgerItem { id: string; dealId: string; kind: LedgerKind; day: string; amount: string; /** Part of the amount that is tax */ tax: string; currency: string; reference: string | null; source: string }
export interface DaySpan { from: string | null; to: string | null /** first and last day, both included */ }
export const inDays = (d: string | null | undefined, s: DaySpan) => !!d && (!s.from || d >= s.from) && (!s.to || d <= s.to);

// ------------------------------------------------------------------ Money
export type FxPolicy = "LATEST" | "EVENT";
export interface RateRow { currency: string; rate: string; day: string; source: string }
/** Converts with the stored rates only. LATEST: the newest rate for everything, as in Analytics. EVENT: the rate that applied on the day of the event. */
export class RateBook {
  private by = new Map<string, RateRow[]>(); private tables = new Map<string, FxTable>(); readonly missing = new Set<string>();
  constructor(readonly base: string, rows: RateRow[], readonly policy: FxPolicy, readonly today: string) { for (const r of [...rows].sort((a, b) => (a.day < b.day ? 1 : -1))) { const l = this.by.get(r.currency) ?? []; l.push(r); this.by.set(r.currency, l); } }
  table(day: string): FxTable {
    const at = this.policy === "EVENT" && day < this.today ? day : this.today; let t = this.tables.get(at);
    if (!t) { const rates: Record<string, FxRate> = {}; for (const [c, l] of this.by) { const r = l.find((x) => x.day <= at); if (r) rates[c] = { currency: c, rate: r.rate, effectiveDate: r.day, source: r.source }; } t = { base: this.base, rates }; this.tables.set(at, t); }
    return t;
  }
  /** Null when there is no rate. Such an amount is left out and its currency is named, never guessed. */
  convert(amount: string | number, from: string, to: string, day: string): string | null { const v = fxConvert(amount, from, to, this.table(day)); if (v === null) this.missing.add(from === this.base ? to : from); return v; }
}

// ------------------------------------------------------------------ Metrics
export const PERF_METRICS = {
  collected: { label: "Collected revenue", unit: "money", kind: "collected", def: "Money received from clients, by the day of the payment. Entered by a person with that right, or reported by SampTrek." },
  confirmed: { label: "Confirmed revenue", unit: "money", kind: "actual", def: "Revenue that counts as confirmed under the rule the organisation chose in Rules & settings." },
  invoiced: { label: "Invoiced revenue", unit: "money", kind: "actual", def: "Client invoices, by invoice date. Only invoices that were entered count: no invoicing system is connected." },
  awarded: { label: "Awarded business", unit: "money", kind: "confirmed", def: "Awarded value of bids won, by decision date. It is neither invoiced nor paid yet." },
  submitted_value: { label: "Submitted business", unit: "money", kind: "quoted", def: "Value of the quotations first sent in the chosen dates. Revisions do not count again." },
  opportunity: { label: "Business generated", unit: "money", kind: "estimated", def: "Opportunity value of the requests received in the chosen dates: the quotation, or the estimate as long as there is no quotation. It is potential business, never revenue." },
  lost_value: { label: "Lost business", unit: "money", kind: "lost", def: "Quoted value of bids lost, by decision date." },
  received: { label: "RFQs received", unit: "count", kind: null, def: "Requests received in the chosen dates." },
  qualified: { label: "Qualified RFQs", unit: "count", kind: null, def: "Requests received in the chosen dates that somebody works on or has worked on. New, unassigned, cancelled, rejected and duplicate requests are not qualified." },
  submitted: { label: "Bids submitted", unit: "count", kind: null, def: "Bids whose first quotation was sent in the chosen dates." },
  won: { label: "Projects won", unit: "count", kind: null, def: "Bids won in the chosen dates, including partial awards." },
  lost: { label: "Projects lost", unit: "count", kind: null, def: "Bids lost in the chosen dates." },
  new_clients: { label: "New clients", unit: "count", kind: null, def: "Clients whose very first request arrived in the chosen dates. A client is new only once." },
  won_clients: { label: "Clients won", unit: "count", kind: null, def: "Clients whose very first won bid was decided in the chosen dates." },
  conversion: { label: "Conversion rate", unit: "percent", kind: null, def: "Projects won / (won + lost), by decision date. Open and cancelled bids are not counted." },
  avg_opportunity: { label: "Average opportunity", unit: "money", kind: "estimated", def: "Business generated divided by the requests that have a value." },
  avg_project: { label: "Average project", unit: "money", kind: "confirmed", def: "Awarded business divided by the projects won." },
} as const;
export type PerfMetric = keyof typeof PERF_METRICS;
export const PERF_METRIC_KEYS = Object.keys(PERF_METRICS) as PerfMetric[];
export const isMoneyMetric = (m: PerfMetric) => PERF_METRICS[m].unit === "money";
type EventMetric = Exclude<PerfMetric, "conversion" | "avg_opportunity" | "avg_project">;
export type ConfirmedBasis = "INVOICED" | "COLLECTED" | "AWARDED" | "CONFIRMED";
export const CONFIRMED_BASES: Record<ConfirmedBasis, string> = { INVOICED: "When it is invoiced", COLLECTED: "When it is paid", AWARDED: "When the project is awarded", CONFIRMED: "When finance confirms it by hand" };

/** One thing that happened: which bid, when, and what it was worth in the reporting currency (without a rate: null). */
export interface PerfEvent { deal: Deal; day: string; value: number | null; amount: string | null; currency: string; entry?: LedgerItem }
export interface PerfInput { deals: Deal[]; ledger: LedgerItem[]; owners: PerfOwner[]; rates: RateBook; confirmedBasis: ConfirmedBasis; /** Study types that never count */ excluded?: string[]; /** Shows only these bids. What is new or first is still decided among all of them */ only?: (d: Deal) => boolean }

const num = (v: string | null) => (v === null || v === "" ? null : Number(v));
const add = (v: number[]) => v.reduce((a, b) => a.plus(b), new Decimal(0)).toDecimalPlaces(2).toNumber();
export class Performance {
  readonly deals: Deal[]; readonly deal = new Map<string, Deal>(); private cache = new Map<string, PerfEvent[]>(); private ledgerOf = new Map<string, LedgerItem[]>();
  constructor(readonly input: PerfInput) {
    const out = new Set(input.excluded ?? []); this.deals = input.deals.filter((d) => !d.duplicate && !(d.category && out.has(d.category))); for (const d of this.deals) this.deal.set(d.id, d);
    for (const l of input.ledger) if (this.deal.has(l.dealId)) this.ledgerOf.set(l.dealId, [...(this.ledgerOf.get(l.dealId) ?? []), l]);
  }
  get base() { return this.input.rates.base; }
  /** The value of an opportunity: the quotation, or the estimate as long as there is none. */
  static worth = (d: Deal) => (num(d.quoted) ? d.quoted : d.estimated);
  private ev(deal: Deal, day: string, amount: string | null, currency = deal.currency, entry?: LedgerItem): PerfEvent { const c = amount === null || amount === "" ? null : this.input.rates.convert(amount, currency, this.base, day); return { deal, day, amount: amount === "" ? null : amount, currency, value: c === null ? null : Number(c), entry }; }
  private firsts(on: (d: Deal) => string | null) { const m = new Map<string, Deal>(); for (const d of this.deals) { const day = on(d); if (!day) continue; const h = m.get(d.client.id); if (!h || day < on(h)! || (day === on(h) && d.ref < h.ref)) m.set(d.client.id, d); } return [...m.values()]; }

  /** Every event of a metric, whoever gets the credit and whenever it was. */
  events(m: EventMetric): PerfEvent[] {
    const have = this.cache.get(m); if (have) return have; const one = (d: Deal, day: string) => ({ deal: d, day, value: 1, amount: null, currency: "" }) as PerfEvent; const dead = (d: Deal) => d.state === "cancelled" || d.state === "rejected";
    const ledger = (k: LedgerKind) => this.input.ledger.filter((l) => l.kind === k && this.deal.has(l.dealId)).map((l) => this.ev(this.deal.get(l.dealId)!, l.day, l.amount, l.currency, l));
    const won = this.deals.filter((d) => d.state === "won" && d.decided), lost = this.deals.filter((d) => d.state === "lost" && d.decided); let out: PerfEvent[];
    switch (m) {
      case "received": out = this.deals.map((d) => one(d, d.received)); break;
      case "qualified": out = this.deals.filter((d) => !dead(d) && !["new", "assignment"].includes(d.state)).map((d) => one(d, d.received)); break;
      case "opportunity": out = this.deals.filter((d) => !dead(d) && num(Performance.worth(d))).map((d) => this.ev(d, d.received, Performance.worth(d))); break;
      case "submitted": out = this.deals.filter((d) => d.submitted).map((d) => one(d, d.submitted!)); break;
      case "submitted_value": out = this.deals.filter((d) => d.submitted && num(d.quoted)).map((d) => this.ev(d, d.submitted!, d.quoted)); break;
      case "won": out = won.map((d) => one(d, d.decided!)); break;
      case "lost": out = lost.map((d) => one(d, d.decided!)); break;
      case "awarded": out = won.filter((d) => num(d.awarded)).map((d) => this.ev(d, d.decided!, d.awarded)); break;
      case "lost_value": out = lost.filter((d) => num(d.quoted)).map((d) => this.ev(d, d.decided!, d.quoted)); break;
      case "new_clients": out = this.firsts((d) => d.received).map((d) => one(d, d.received)); break;
      case "won_clients": out = this.firsts((d) => (d.state === "won" ? d.decided : null)).map((d) => one(d, d.decided!)); break;
      case "invoiced": out = ledger("INVOICED"); break;
      case "collected": out = ledger("COLLECTED"); break;
      case "confirmed": out = this.input.confirmedBasis === "AWARDED" ? this.events("awarded") : ledger(this.input.confirmedBasis); break;
    }
    if (this.input.only) { const only = this.input.only; out = out.filter((e) => only(e.deal)); } this.cache.set(m, out); return out;
  }
  /** The credit of one person in an event. Without a person: the whole event, once, also when nobody is named. */
  credit(e: { deal: Deal; day: string }, who: string | string[] | null): number { if (who === null) return 1; const c = creditOn(e.deal.credits, e.day); return c.filter((s) => (Array.isArray(who) ? who.includes(s.ownerId) : s.ownerId === who)).reduce((a, s) => a + s.share, 0) / 100; }
  within(m: EventMetric, s: DaySpan, who: string | string[] | null = null) { return this.events(m).filter((e) => inDays(e.day, s) && this.credit(e, who) > 0); }
  /** The figure of one person, several people together, or the whole organisation (null). Counts follow the shares, so a project two people won counts once in total. */
  value(m: PerfMetric, s: DaySpan, who: string | string[] | null = null): number | null {
    if (m === "conversion") { const w = this.value("won", s, who)!, l = this.value("lost", s, who)!; return percent(w, w + l); }
    if (m === "avg_project") { const n = add(this.within("awarded", s, who).map((e) => this.credit(e, who))); return n ? round(this.value("awarded", s, who)! / n, 2) : null; }
    if (m === "avg_opportunity") { const n = add(this.within("opportunity", s, who).map((e) => this.credit(e, who))); return n ? round(this.value("opportunity", s, who)! / n, 2) : null; }
    return add(this.within(m, s, who).filter((e) => e.value !== null).map((e) => e.value! * this.credit(e, who)));
  }
  /** Amounts in their own currencies, before any conversion. */
  amounts(m: EventMetric, s: DaySpan, who: string | string[] | null = null) { const by = new Map<string, Decimal>(); for (const e of this.within(m, s, who)) if (e.amount !== null) by.set(e.currency, (by.get(e.currency) ?? new Decimal(0)).plus(new Decimal(e.amount).mul(this.credit(e, who)))); return [...by].sort((a, b) => a[0].localeCompare(b[0])).map(([currency, v]) => ({ currency, amount: v.toFixed(2) })); }
  series(m: EventMetric, s: DaySpan, grain: Grain, who: string | string[] | null = null) { const out = new Map<string, number>(); for (const e of this.within(m, s, who)) if (e.value !== null) { const k = bucketOfDay(e.day, grain); out.set(k, round((out.get(k) ?? 0) + e.value * this.credit(e, who), 2)); } return out; }
  /** Bids without a result at this moment: with the client (quoted value) and still in work (opportunity value). */
  open(who: string | string[] | null = null) {
    const today = this.input.rates.today; const live = this.visible().filter((d) => !["won", "lost", "rejected", "cancelled"].includes(d.state)).map((d) => ({ d, c: this.credit({ deal: d, day: today }, who) })).filter((x) => x.c > 0);
    const val = (l: typeof live) => add(l.map(({ d, c }) => (this.ev(d, today, Performance.worth(d)).value ?? 0) * c)); const sent = live.filter((x) => x.d.state === "submitted"); return { value: val(live), sent: val(sent), count: round(add(live.map((x) => x.c)), 2), deals: live.map((x) => x.d) };
  }
  /** Invoiced and not yet collected up to the end of the span. */
  outstanding(s: DaySpan, who: string | string[] | null = null) { const u = { from: null, to: s.to }; return Math.max(0, round((this.value("invoiced", u, who) ?? 0) - (this.value("collected", u, who) ?? 0), 2)); }
  /** Bids a person had credit for at any time. */
  dealsOf(who: string) { return this.visible().filter((d) => d.credits.some((c) => c.shares.some((s) => s.ownerId === who))); }
  visible() { return this.input.only ? this.deals.filter(this.input.only) : this.deals; }
  /** People named on a bid today. */
  now(d: Deal) { return creditOn(d.credits, this.input.rates.today); }

  /**
   * Money that goes into a combined score. The same money passes several stages (awarded, invoiced, collected), so it counts only at the
   * furthest one that the score looks at: what is collected is taken out of awarded, and so on.
   */
  scored(m: PerfMetric, among: PerfMetric[], s: DaySpan, who: string): number {
    if (!STAGES.includes(m)) return this.value(m, s, who) ?? 0;
    const later = STAGES.slice(0, STAGES.indexOf(m)).filter((x) => among.includes(x)) as EventMetric[]; const upTo = { from: null, to: s.to }; const done = new Map<string, number>();
    // Only one of the later stages is taken off: they overlap among themselves.
    for (const x of later) { const sum = new Map<string, number>(); for (const e of this.events(x)) if (inDays(e.day, upTo) && e.value !== null) sum.set(e.deal.id, (sum.get(e.deal.id) ?? 0) + e.value); for (const [k, v] of sum) done.set(k, Math.max(done.get(k) ?? 0, v)); }
    const left = new Map(done); let total = new Decimal(0);
    for (const e of [...this.events(m as EventMetric)].filter((x) => inDays(x.day, upTo) && x.value !== null).sort((a, b) => a.day.localeCompare(b.day))) { const off = Math.min(Math.max(0, left.get(e.deal.id) ?? 0), Math.max(0, e.value!)); left.set(e.deal.id, (left.get(e.deal.id) ?? 0) - off); if (inDays(e.day, s)) total = total.plus((e.value! - off) * this.credit(e, who)); }
    return total.toDecimalPlaces(2).toNumber();
  }
}
/** The same money at different stages, the furthest first. */
export const STAGES: PerfMetric[] = ["collected", "invoiced", "confirmed", "awarded", "opportunity"];

// ------------------------------------------------------------------ Periods
export const PERF_PERIODS = ["MONTH", "QUARTER", "YEAR"] as const;
export type PerfPeriodKind = (typeof PERF_PERIODS)[number];
export interface PerfPeriod { kind: PerfPeriodKind; key: string; label: string; from: string; to: string }
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const isoDay = (y: number, m0: number, d: number) => new Date(Date.UTC(y, m0, d)).toISOString().slice(0, 10);
/** The month, quarter or financial year a day belongs to. fy is the first month of the financial year, 1 to 12. */
export function perfPeriod(kind: PerfPeriodKind, day: string, fy = 4): PerfPeriod {
  const y = Number(day.slice(0, 4)), m = Number(day.slice(5, 7)) - 1;
  if (kind === "MONTH") return { kind, key: day.slice(0, 7), label: `${MONTHS[m]} ${y}`, from: isoDay(y, m, 1), to: isoDay(y, m + 1, 0) };
  if (kind === "QUARTER") { const q = Math.floor(m / 3); return { kind, key: `${y}-Q${q + 1}`, label: `Q${q + 1} ${y} (${MONTHS[q * 3].slice(0, 3)} to ${MONTHS[q * 3 + 2].slice(0, 3)})`, from: isoDay(y, q * 3, 1), to: isoDay(y, q * 3 + 3, 0) }; }
  const s = m >= fy - 1 ? y : y - 1; return { kind, key: `FY${s}`, label: fy === 1 ? `Year ${s}` : `Financial year ${s}-${String(s + 1).slice(2)}`, from: isoDay(s, fy - 1, 1), to: isoDay(s + 1, fy - 1, 0) };
}
export const dayBefore = (day: string) => new Date(+new Date(`${day}T00:00:00Z`) - 86400_000).toISOString().slice(0, 10);
export const dayAfter = (day: string) => new Date(+new Date(`${day}T00:00:00Z`) + 86400_000).toISOString().slice(0, 10);
export const previousPeriod = (p: PerfPeriod, fy = 4) => perfPeriod(p.kind, dayBefore(p.from), fy);
export const nextPeriod = (p: PerfPeriod, fy = 4) => perfPeriod(p.kind, dayAfter(p.to), fy);
/** Every period that touches the days, oldest first. At most the last `most`. */
export function periodsIn(kind: PerfPeriodKind, from: string, to: string, fy = 4, most = 60): PerfPeriod[] { const out: PerfPeriod[] = []; let p = perfPeriod(kind, to, fy); while (p.to >= from && out.length < most) { out.unshift(p); p = previousPeriod(p, fy); } return out; }

// ------------------------------------------------------------------ Commission
export const COMMISSION_BASES = { COLLECTED: "Collected revenue", INVOICED: "Invoiced revenue", CONFIRMED: "Confirmed revenue", AWARDED: "Awarded business", OPPORTUNITY: "Unconfirmed opportunities" } as const;
export type CommissionBasis = keyof typeof COMMISSION_BASES;
export const COMMISSION_KINDS = { PERCENT: "Percentage", SLAB: "Revenue slabs", FIXED_DEAL: "Fixed amount per project", FIXED_PERIOD: "Fixed amount per period" } as const;
export type CommissionKind = keyof typeof COMMISSION_KINDS;
export interface Slab { /** Slab starts here */ from: number; /** Percent */ rate: number }
export interface CommissionRuleDef {
  id: string; name: string; version: number; basis: CommissionBasis; kind: CommissionKind; rate: number | null; amount: number | null; slabs: Slab[]; /** STEP: each slice has its own rate. WHOLE: the rate of the slab reached counts for everything */ slabMode: "STEP" | "WHOLE"; currency: string; period: PerfPeriodKind;
  /** Empty: everybody */ ownerIds: string[]; /** Study types. Empty: every one */ categories: string[]; /** Eligible business needed in the period */ minimum: number | null; withoutTax: boolean; /** Paid on top of the rule that fits best */ additive: boolean; from: string; to: string | null;
}
export function slabProblem(s: Slab[]): string | null { if (!s.length) return "Add at least one slab"; if (s[0].from !== 0) return "The first slab starts at 0"; for (let i = 1; i < s.length; i++) if (s[i].from <= s[i - 1].from) return "Each slab must start above the one before"; if (s.some((x) => !(x.rate >= 0) || x.rate > 100)) return "A rate is between 0% and 100%"; return null; }
export interface CommissionLine { dealId: string; ref: string; title: string; client: string; day: string; reference: string | null; share: number; amount: string; currency: string; /** Eligible in the currency of the rule. Null: no exchange rate */ eligible: string | null; commission: string | null }
export interface CommissionStep { from: string; to: string | null; rate: number; amount: string; commission: string }
export interface CommissionResult { rule: CommissionRuleDef; ownerId: string; period: PerfPeriod; currency: string; eligible: string; commission: string; lines: CommissionLine[]; steps: CommissionStep[]; missing: string[]; note: string | null }

const BASIS_METRIC: Record<CommissionBasis, EventMetric> = { COLLECTED: "collected", INVOICED: "invoiced", CONFIRMED: "confirmed", AWARDED: "awarded", OPPORTUNITY: "opportunity" };
const fits = (r: CommissionRuleDef, ownerId: string, category: string | null, day: string) => day >= r.from && (!r.to || day <= r.to) && (!r.ownerIds.length || r.ownerIds.includes(ownerId)) && (!r.categories.length || (!!category && r.categories.includes(category)));
const closeness = (r: CommissionRuleDef) => (r.ownerIds.length ? 2 : 0) + (r.categories.length ? 1 : 0);
/**
 * The rule that pays one person for one bid on one day. A rule for the person goes before a rule for the study type, and that before a
 * general one; the newer of two equal rules wins. Only one rule pays for the same business, except rules marked as additional.
 */
export function ruleFor(rules: CommissionRuleDef[], ownerId: string, category: string | null, day: string): CommissionRuleDef | null {
  return rules.filter((r) => !r.additive && fits(r, ownerId, category, day)).sort((a, b) => closeness(b) - closeness(a) || b.from.localeCompare(a.from) || b.version - a.version || a.id.localeCompare(b.id))[0] ?? null;
}
const D = (v: string | number) => new Decimal(v);
/** Works out every commission, one result for each rule, person and period. Nothing is stored here. */
export function commissions(p: Performance, rules: CommissionRuleDef[], fy = 4): CommissionResult[] {
  const groups = new Map<string, CommissionResult>(); const paidOnce = new Set<string>();
  for (const basis of [...new Set(rules.map((r) => r.basis))]) for (const e of [...p.events(BASIS_METRIC[basis])].sort((a, b) => a.day.localeCompare(b.day) || a.deal.ref.localeCompare(b.deal.ref))) {
    if (e.amount === null) continue;
    for (const s of creditOn(e.deal.credits, e.day)) {
      const main = ruleFor(rules, s.ownerId, e.deal.category, e.day); const pays = rules.filter((r) => r.basis === basis && (r.id === main?.id || (r.additive && fits(r, s.ownerId, e.deal.category, e.day))));
      for (const rule of pays) {
        const period = perfPeriod(rule.period, e.day, fy), k = `${rule.id}|${s.ownerId}|${period.key}`; let g = groups.get(k); if (!g) groups.set(k, (g = { rule, ownerId: s.ownerId, period, currency: rule.currency, eligible: "0.00", commission: "0.00", lines: [], steps: [], missing: [], note: null }));
        const tax = e.entry ? D(e.entry.tax || 0) : D(e.amount).mul(1 - e.deal.netShare); const net = (rule.withoutTax ? D(e.amount).minus(tax) : D(e.amount)).mul(s.share).div(100); const conv = p.input.rates.convert(net.toString(), e.currency, rule.currency, e.day);
        if (conv === null && !g.missing.includes(e.currency)) g.missing.push(e.currency);
        g.lines.push({ dealId: e.deal.id, ref: e.deal.ref, title: e.deal.title, client: e.deal.client.name, day: e.day, reference: e.entry?.reference ?? null, share: s.share, amount: net.toFixed(2), currency: e.currency, eligible: conv === null ? null : D(conv).toFixed(2), commission: null });
        // A fixed amount per project is paid once for a project, at its first payment or invoice.
        if (rule.kind === "FIXED_DEAL" && D(e.amount).gt(0)) { const once = `${rule.id}|${s.ownerId}|${e.deal.id}`; const l = g.lines[g.lines.length - 1]; l.commission = paidOnce.has(once) ? "0.00" : D(rule.amount ?? 0).mul(s.share).div(100).toFixed(2); paidOnce.add(once); }
      }
    }
  }
  return [...groups.values()].map(settleStatement).sort((a, b) => b.period.from.localeCompare(a.period.from) || a.ownerId.localeCompare(b.ownerId));
}
/** Applies the rule to the eligible business of one period. The lines always add up to the total. */
export function settleStatement(g: CommissionResult): CommissionResult {
  const { rule } = g; const eligible = g.lines.reduce((a, l) => a.plus(l.eligible ?? 0), D(0)); const none = (note: string): CommissionResult => ({ ...g, eligible: eligible.toFixed(2), commission: "0.00", steps: [], note, lines: g.lines.map((l) => ({ ...l, commission: l.eligible === null ? null : "0.00" })) });
  if (rule.minimum && eligible.lt(rule.minimum)) return none(`The rule needs at least ${rule.currency} ${D(rule.minimum).toFixed(2)} in the period`);
  if (rule.kind === "FIXED_DEAL") return { ...g, eligible: eligible.toFixed(2), commission: g.lines.reduce((a, l) => a.plus(l.commission ?? 0), D(0)).toFixed(2) };
  if (rule.kind === "FIXED_PERIOD") return eligible.gt(0) ? { ...g, eligible: eligible.toFixed(2), commission: D(rule.amount ?? 0).toFixed(2) } : none("There is no eligible business in the period");
  if (rule.kind === "PERCENT") { const lines = g.lines.map((l) => ({ ...l, commission: l.eligible === null ? null : D(l.eligible).mul(rule.rate ?? 0).div(100).toFixed(2) })); return { ...g, lines, eligible: eligible.toFixed(2), commission: lines.reduce((a, l) => a.plus(l.commission ?? 0), D(0)).toFixed(2) }; }
  if (eligible.lte(0)) return none("There is no eligible business in the period");
  const slabs = [...rule.slabs].sort((a, b) => a.from - b.from); const steps: CommissionStep[] = [];
  if (rule.slabMode === "WHOLE") { const s = [...slabs].reverse().find((x) => eligible.gte(x.from)) ?? slabs[0]; const i = slabs.indexOf(s); steps.push({ from: D(s.from).toFixed(2), to: slabs[i + 1] ? D(slabs[i + 1].from).toFixed(2) : null, rate: s.rate, amount: eligible.toFixed(2), commission: eligible.mul(s.rate).div(100).toFixed(2) }); }
  else slabs.forEach((s, i) => { const end = slabs[i + 1]?.from; const part = Decimal.max(0, (end === undefined ? eligible : Decimal.min(eligible, end)).minus(s.from)); if (part.gt(0)) steps.push({ from: D(s.from).toFixed(2), to: end === undefined ? null : D(end).toFixed(2), rate: s.rate, amount: part.toFixed(2), commission: part.mul(s.rate).div(100).toFixed(2) }); });
  return { ...g, eligible: eligible.toFixed(2), steps, commission: steps.reduce((a, s) => a.plus(s.commission), D(0)).toFixed(2) };
}

// ------------------------------------------------------------------ Targets
export const TARGET_METRICS: PerfMetric[] = ["collected", "confirmed", "invoiced", "awarded", "opportunity", "submitted_value", "new_clients", "won_clients", "received", "qualified", "submitted", "won", "conversion"];
export type TargetState = "ACHIEVED" | "ON_TRACK" | "AT_RISK" | "MISSED" | "UPCOMING";
export const TARGET_STATES: Record<TargetState, string> = { ACHIEVED: "Target achieved", ON_TRACK: "Target in progress", AT_RISK: "Target at risk", MISSED: "Target not achieved", UPCOMING: "Not started yet" };
/** At risk: the progress is more than a quarter behind the time that has passed. */
export function targetState(value: number, goal: number, from: string, to: string, today: string): { state: TargetState; percent: number; /** Share of the time that has passed */ time: number; daysLeft: number } {
  const t = (d: string) => +new Date(`${d}T00:00:00Z`); const total = (t(to) - t(from)) / 86400_000 + 1, gone = Math.min(total, Math.max(0, (t(today) - t(from)) / 86400_000)); const p = goal > 0 ? round((value / goal) * 100) : 0, time = round((gone / total) * 100), daysLeft = Math.max(0, Math.round((t(to) - t(today)) / 86400_000));
  const state: TargetState = p >= 100 ? "ACHIEVED" : today > to ? "MISSED" : today < from ? "UPCOMING" : p < time * 0.75 ? "AT_RISK" : "ON_TRACK"; return { state, percent: p, time, daysLeft };
}
