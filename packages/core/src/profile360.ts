/**
 * Client 360 and Vendor 360: what every figure on the page of one company means.
 *
 * One record is one bid of a client (however often it was revised), one request to a vendor, or one purchase order. Each set below is used
 * for the figure, for its charts and for the list behind both, so they always agree. Quoted, awarded, invoiced, collected and outstanding
 * money are different things and are never added to each other.
 */
import { BI_PENDING, bucketOf, within, type BiState, type Grain, type Named, type Span } from "./bi";
import { countryByCode } from "./countries";
import type { PartnerSide } from "./partnerRules";

export interface Amount { amount: string; currency: string }

// ------------------------------------------------------------------ Records
/** One bid of a client. */
export interface Deal360 {
  id: string; ref: string; title: string; href: string | null; bidId: string | null; stage: string; state: BiState; status: string | null; revision: number;
  receivedAt: Date; preparedAt: Date | null; submittedAt: Date | null; repliedAt: Date | null; decidedAt: Date | null; closedAt: Date | null; deadline: Date | null; negotiated: boolean;
  owner: Named | null; service: string | null; projectType: string | null; methodologies: string[]; industry: string | null; countries: string[]; specs: Record<SpecKey, string | null>;
  currency: string; quoted: string | null; awarded: string | null; invoiced: Amount[]; collected: Amount[]; outstanding: Amount[]; cost: string | null; costCurrency: string;
  /** Awarded and already invoiced or paid amounts by day, for charts over time */ ledger: { kind: "INVOICED" | "COLLECTED"; day: Date; amount: string; currency: string }[];
  project: { state: string; startedAt: Date | null; doneAt: Date | null } | null;
  profit: { kind: "estimated" | "actual"; revenue: number; profit: number } | null;
}
/** One request to a vendor. */
export interface Ask360 {
  id: string; ref: string; title: string; href: string | null; bid: { id: string; ref: string } | null; state: AskState; sentAt: Date; dueAt: Date; answeredAt: Date | null; quotedAt: Date | null; versions: number;
  person: Named | null; service: string | null; projectType: string | null; methodologies: string[]; countries: string[]; currency: string | null; first: string | null; total: string | null; approved: string | null; ordered: string | null;
}
export type AskState = "waiting" | "overdue" | "quoted" | "selected" | "not_selected" | "declined" | "closed";
export const ASK_STATES: Record<AskState, string> = { waiting: "Waiting for a quotation", overdue: "Overdue", quoted: "Quotation received", selected: "Selected", not_selected: "Not selected", declined: "Declined by the vendor", closed: "Closed without an answer" };
/** One purchase order. */
export interface Order360 {
  id: string; ref: string; title: string | null; href: string | null; bid: { id: string; ref: string } | null; status: string; issuedAt: Date; dueAt: Date | null; doneAt: Date | null; cancelledAt: Date | null;
  service: string | null; projectType: string | null; methodologies: string[]; countries: string[]; currency: string; total: string; invoices: Invoice360[];
}
export interface Invoice360 { id: string; number: string; status: string; amount: string; currency: string; submittedAt: Date; paidAt: Date | null; paymentRef: string | null }

// ------------------------------------------------------------------ Commercial specifications
/** Bands of the numbers a request is priced by, kept apart from service, methodology and project type. */
export type SpecKey = "sample" | "loi" | "ir" | "audience";
export const SPEC_LABELS: Record<SpecKey, string> = { sample: "Sample size", loi: "Length of interview", ir: "Incidence rate", audience: "Target audience" };
const num = (v: unknown) => { const n = typeof v === "number" ? v : typeof v === "string" ? Number(v.replace(/[,\s%]/g, "")) : NaN; return Number.isFinite(n) && n > 0 ? n : null; };
const band = (n: number | null, steps: [number, string][], last: string) => (n === null ? null : steps.find(([max]) => n <= max)?.[1] ?? last);
export function specsOf(spec: unknown): Record<SpecKey, string | null> {
  const s = (spec && typeof spec === "object" ? spec : {}) as Record<string, unknown>; const audience = typeof s.audience === "string" ? s.audience.trim().slice(0, 80) : "";
  return {
    sample: band(num(s.sampleSize), [[100, "Up to 100"], [300, "101 to 300"], [500, "301 to 500"], [1000, "501 to 1,000"]], "More than 1,000"),
    loi: band(num(s.loi), [[10, "Up to 10 minutes"], [20, "11 to 20 minutes"], [30, "21 to 30 minutes"], [45, "31 to 45 minutes"]], "More than 45 minutes"),
    ir: band(num(s.ir), [[10, "Up to 10%"], [30, "11% to 30%"], [60, "31% to 60%"]], "More than 60%"), audience: audience || null,
  };
}

// ------------------------------------------------------------------ Sets
export interface Set360<T> { label: string; /** What is counted, in words people can check */ def: string; /** The date that decides about the period */ on: (r: T) => Date | null; /** Ignores the period: a state at this moment */ now?: boolean; test: (r: T, now: Date) => boolean }
const decided = (d: Deal360) => d.decidedAt ?? d.closedAt; const has = (l: Amount[]) => l.some((a) => Number(a.amount) > 0); const got = (d: Deal360) => d.receivedAt;
const lastDay = (d: Deal360, k: "INVOICED" | "COLLECTED") => d.ledger.filter((e) => e.kind === k).reduce<Date | null>((a, e) => (!a || e.day > a ? e.day : a), null);
const deal = (label: string, def: string, on: Set360<Deal360>["on"], test: Set360<Deal360>["test"] = () => true, now = false): Set360<Deal360> => ({ label, def, on, test, now });
const PROJECT_DONE = ["COMPLETED", "CLOSED"];
export const DEAL_SETS: Record<string, Set360<Deal360>> = {
  received: deal("RFQs received", "Requests of this client that arrived in the chosen dates. Each counts once, however often it was revised.", got),
  prepared: deal("Bids prepared", "Requests received in the chosen dates for which a bid was created.", got, (d) => !!d.bidId),
  without_bid: deal("RFQs without a bid", "Open requests received in the chosen dates for which nobody has created a bid yet.", got, (d) => !d.bidId && BI_PENDING.includes(d.state)),
  submitted: deal("Bids submitted", "Bids whose first quotation was sent in the chosen dates. Revisions do not count again.", (d) => d.submittedAt, (d) => !!d.submittedAt),
  won: deal("Bids won", "Bids the client decided for us in the chosen dates, including partial awards.", decided, (d) => d.state === "won"),
  lost: deal("Bids lost", "Bids the client decided against us in the chosen dates.", decided, (d) => d.state === "lost"),
  decided: deal("Bids decided", "Bids won or lost in the chosen dates.", decided, (d) => ["won", "lost"].includes(d.state)),
  pending: deal("Pending bids", "Bids received in the chosen dates that still have to be submitted.", got, (d) => BI_PENDING.includes(d.state)),
  evaluation: deal("Pending evaluation", "Requests received in the chosen dates that are new, being assigned or under review.", got, (d) => ["new", "assignment", "review"].includes(d.state)),
  awaiting: deal("Awaiting client feedback", "Bids submitted in the chosen dates that wait for the client, without a recorded reply.", (d) => d.submittedAt, (d) => d.state === "submitted" && !d.repliedAt),
  with_client: deal("With the client", "Bids submitted in the chosen dates that wait for the client's decision.", (d) => d.submittedAt, (d) => d.state === "submitted"),
  negotiation: deal("Bids under negotiation", "Bids in negotiation at this moment.", got, (d) => d.stage === "NEGOTIATION", true),
  revised: deal("Bids revised", "Bids received in the chosen dates whose quotation has more than one revision.", got, (d) => d.revision > 1),
  rejected: deal("RFQs declined by us", "Requests we decided not to quote (no bid) in the chosen dates.", (d) => d.closedAt, (d) => d.state === "rejected"),
  cancelled: deal("RFQs cancelled", "Requests cancelled or withdrawn in the chosen dates.", (d) => d.closedAt, (d) => d.state === "cancelled"),
  hold: deal("On hold", "Requests on hold at this moment.", got, (d) => d.state === "hold", true),
  expired: deal("Quotations expired", "Bids received in the chosen dates whose quotation ran out without a decision.", got, (d) => d.status === "expired"),
  replied: deal("Bids the client answered", "Bids submitted in the chosen dates with a decision or a recorded reply of the client.", (d) => d.submittedAt, (d) => !!d.submittedAt && (!!d.repliedAt || ["won", "lost"].includes(d.state))),
  won_of_submitted: deal("Won of those submitted", "Bids submitted in the chosen dates that were won since.", (d) => d.submittedAt, (d) => !!d.submittedAt && d.state === "won"),
  prepared_of_submitted: deal("Quoted value", "Bids submitted in the chosen dates that carry a quotation value.", (d) => d.submittedAt, (d) => !!d.submittedAt && !!d.quoted),
  ongoing: deal("Ongoing orders", "Won bids whose project is not completed, closed or cancelled at this moment.", decided, (d) => d.state === "won" && !PROJECT_DONE.includes(d.project?.state ?? "") && d.project?.state !== "CANCELLED", true),
  completed: deal("Projects completed", "Won bids whose project SampTrek reported as completed or closed in the chosen dates.", (d) => d.project?.doneAt ?? null, (d) => PROJECT_DONE.includes(d.project?.state ?? "")),
  invoiced: deal("Invoiced", "Won bids with an invoice recorded in the chosen dates.", (d) => lastDay(d, "INVOICED"), (d) => has(d.invoiced)),
  collected: deal("Payments received", "Won bids with money received, recorded here or reported by SampTrek.", (d) => lastDay(d, "COLLECTED") ?? decided(d), (d) => has(d.collected)),
  outstanding: deal("Outstanding payments", "Won bids with money still to be paid at this moment.", decided, (d) => has(d.outstanding), true),
  overdue: deal("Overdue", "Bids still in work whose deadline has passed at this moment.", (d) => d.deadline, (d, now) => BI_PENDING.includes(d.state) && !!d.deadline && d.deadline < now, true),
  profit: deal("Won with known cost", "Won bids of the chosen dates that have a recorded cost, so a gross profit can be worked out.", decided, (d) => !!d.profit),
};
const asked = (label: string, def: string, test: Set360<Ask360>["test"] = () => true, on: Set360<Ask360>["on"] = (a) => a.sentAt, now = false): Set360<Ask360> => ({ label, def, on, test, now });
export const ASK_SETS: Record<string, Set360<Ask360>> = {
  sent: asked("RFQs shared", "Requests sent to this vendor in the chosen dates."),
  answered: asked("Requests answered", "Requests sent in the chosen dates that the vendor answered with a quotation or declined.", (a) => !!a.answeredAt),
  quoted: asked("Quotations received", "Quotations whose first version arrived in the chosen dates.", (a) => !!a.quotedAt, (a) => a.quotedAt),
  quoted_of_sent: asked("Quoted of those shared", "Requests sent in the chosen dates for which the vendor sent a quotation.", (a) => !!a.quotedAt),
  revised: asked("Quotations revised", "Requests sent in the chosen dates with more than one version of the quotation.", (a) => a.versions > 1),
  selected: asked("Quotations selected", "Requests sent in the chosen dates whose quotation we accepted.", (a) => a.state === "selected"),
  declined: asked("Requests declined", "Requests sent in the chosen dates that the vendor declined.", (a) => a.state === "declined"),
  not_selected: asked("Quotations not selected", "Requests sent in the chosen dates that went to another vendor or were closed after the quotation.", (a) => a.state === "not_selected"),
  waiting: asked("Quotations pending", "Requests without an answer at this moment, inside or past the deadline.", (a) => ["waiting", "overdue"].includes(a.state), (a) => a.sentAt, true),
  overdue: asked("Quotations overdue", "Requests without an answer although the vendor's deadline has passed.", (a) => a.state === "overdue", (a) => a.dueAt, true),
};
const ord = (label: string, def: string, on: Set360<Order360>["on"], test: Set360<Order360>["test"] = () => true, now = false): Set360<Order360> => ({ label, def, on, test, now });
const gone = (o: Order360) => !!o.cancelledAt; const paid = (o: Order360) => o.invoices.filter((i) => i.status === "PAID"), due = (o: Order360) => o.invoices.filter((i) => i.status === "APPROVED" || i.status === "SUBMITTED");
export const onTime = (o: Order360) => !!o.doneAt && !!o.dueAt && +o.doneAt < +o.dueAt + 86400_000;
export const ORDER_SETS: Record<string, Set360<Order360>> = {
  issued: ord("Orders awarded", "Purchase orders issued to this vendor in the chosen dates, without cancelled ones.", (o) => o.issuedAt, (o) => !gone(o)),
  completed: ord("Orders completed", "Orders delivered in the chosen dates.", (o) => o.doneAt, (o) => !!o.doneAt && !gone(o)),
  pending: ord("Orders pending", "Orders that are neither delivered nor cancelled at this moment.", (o) => o.issuedAt, (o) => !o.doneAt && !gone(o), true),
  cancelled: ord("Orders cancelled", "Orders cancelled by us or refused by the vendor in the chosen dates.", (o) => o.cancelledAt, gone),
  delayed: ord("Deliveries overdue", "Orders whose delivery date has passed without a delivery at this moment.", (o) => o.dueAt, (o, now) => !o.doneAt && !gone(o) && !!o.dueAt && +o.dueAt + 86400_000 < +now, true),
  on_time: ord("Delivered on time", "Orders delivered in the chosen dates, by the agreed day.", (o) => o.doneAt, (o) => !gone(o) && onTime(o)),
  dated: ord("Deliveries with an agreed date", "Orders delivered in the chosen dates that had a delivery date.", (o) => o.doneAt, (o) => !gone(o) && !!o.doneAt && !!o.dueAt),
  paid: ord("Payments made", "Orders with an invoice paid in the chosen dates.", (o) => paid(o).reduce<Date | null>((a, i) => (i.paidAt && (!a || i.paidAt > a) ? i.paidAt : a), null), (o) => paid(o).length > 0),
  payable: ord("Outstanding payables", "Orders with an invoice that is not paid yet at this moment.", (o) => o.issuedAt, (o) => due(o).length > 0, true),
};
export type Sets360 = "deals" | "asks" | "orders";
export const SETS_360 = { deals: DEAL_SETS, asks: ASK_SETS, orders: ORDER_SETS } as const;
/** The records of a set inside a span. States of this moment ignore the span. */
export function pick360<T>(rows: T[], set: Set360<T>, span: Span, now: Date): T[] { return rows.filter((r) => set.test(r, now) && (!!set.now || (!span.from && !span.to) || within(set.on(r), span))); }

// ------------------------------------------------------------------ Dimensions
type Common = Pick<Deal360, "service" | "projectType" | "methodologies" | "countries">;
const NONE = "-"; const single = (v: string | null | undefined, label = "Not set"): [string, string][] => (v ? [[v, v]] : [[NONE, label]]); const several = (v: string[]): [string, string][] => (v.length ? [...new Set(v)].map((x) => [x, x]) : [[NONE, "Not set"]]);
export const SERVICE_NAMES: Record<string, string> = { quantitative: "Quantitative", qualitative: "Qualitative", mixed: "Mixed-method", other: "Other services" };
const shared = <T extends Common>() => ({
  service: { label: "Service category", of: (r: T): [string, string][] => (r.service ? [[r.service, SERVICE_NAMES[r.service] ?? r.service]] : [[NONE, "Not set"]]) }, methodology: { label: "Methodology", of: (r: T) => several(r.methodologies) },
  projectType: { label: "Project type", of: (r: T) => single(r.projectType) }, country: { label: "Country", of: (r: T): [string, string][] => several(r.countries).map(([k, l]) => [k, countryByCode(k)?.name ?? l]) },
});
type Dim<T> = { label: string; of: (r: T) => [string, string][] };
export const DEAL_DIMS: Record<string, Dim<Deal360>> = {
  ...shared<Deal360>(), industry: { label: "Industry", of: (d) => single(d.industry) }, employee: { label: "Employee", of: (d) => (d.owner ? [[d.owner.id, d.owner.name]] : [[NONE, "Not assigned"]]) }, state: { label: "Status", of: (d) => [[d.state, d.state]] }, currency: { label: "Currency", of: (d) => single(d.currency) },
  ...Object.fromEntries((Object.keys(SPEC_LABELS) as SpecKey[]).map((k) => [`spec_${k}`, { label: SPEC_LABELS[k], of: (d: Deal360) => single(d.specs[k]) }])),
};
export const ASK_DIMS: Record<string, Dim<Ask360>> = { ...shared<Ask360>(), employee: { label: "Sent by", of: (a) => (a.person ? [[a.person.id, a.person.name]] : [[NONE, "Unknown"]]) }, state: { label: "Status", of: (a) => [[a.state, ASK_STATES[a.state]]] }, currency: { label: "Currency", of: (a) => single(a.currency) } };
export const ORDER_DIMS: Record<string, Dim<Order360>> = { ...shared<Order360>(), state: { label: "Status", of: (o) => single(o.status) }, currency: { label: "Currency", of: (o) => single(o.currency) } };
export const DIMS_360 = { deals: DEAL_DIMS, asks: ASK_DIMS, orders: ORDER_DIMS } as const;
export interface Filter360 { service?: string[]; methodology?: string[]; projectType?: string[]; country?: string[]; industry?: string[]; employee?: string[]; state?: string[]; currency?: string[] }
/** Each filter works on its own: two services and one country mean either service, in that country. */
export function filter360<T>(rows: T[], dims: Record<string, Dim<T>>, f: Filter360): T[] {
  const on = Object.entries(f).filter(([k, v]) => v?.length && dims[k]) as [string, string[]][]; return on.length ? rows.filter((r) => on.every(([k, v]) => dims[k].of(r).some(([x]) => v.includes(x)))) : rows;
}
export const inBucket = <T>(rows: T[], set: Set360<T>, bucket: string, grain: Grain, tz: string) => rows.filter((r) => { const at = set.on(r); return !!at && bucketOf(at, grain, tz) === bucket; });

// ------------------------------------------------------------------ Money that came in
/** Invoiced, received and open money of one won bid. An entry and the report of SampTrek can be the same payment: the larger one counts, never both. */
export function dealMoney(entries: { kind: string; amount: string; currency: string }[], project: { paid: string | null; outstanding: string | null; currency: string } | null): Pick<Deal360, "invoiced" | "collected" | "outstanding"> {
  const sum = (k: string) => { const m = new Map<string, number>(); for (const e of entries) if (e.kind === k) m.set(e.currency, (m.get(e.currency) ?? 0) + Number(e.amount)); return m; }; const invoiced = sum("INVOICED"), collected = sum("COLLECTED");
  if (project?.paid && Number(project.paid) > 0 && (!collected.size || collected.has(project.currency))) collected.set(project.currency, Math.max(collected.get(project.currency) ?? 0, Number(project.paid)));
  const list = (m: Map<string, number>) => [...m].map(([currency, v]) => ({ currency, amount: v.toFixed(2) }));
  const open = invoiced.size ? new Map([...invoiced].map(([c, v]) => [c, Math.max(0, v - (collected.get(c) ?? 0))])) : project?.outstanding ? new Map([[project.currency, Number(project.outstanding)]]) : new Map<string, number>();
  return { invoiced: list(invoiced), collected: list(collected), outstanding: list(open).filter((a) => Number(a.amount) > 0) };
}
/** Average days between an invoice and its payment, weighted by amount. The oldest invoice is paid first. Null without both dates. */
export function collectionDays(deals: Pick<Deal360, "ledger">[]): number | null {
  let days = 0, money = 0;
  for (const d of deals) for (const cur of new Set(d.ledger.map((e) => e.currency))) {
    const of = (k: string) => d.ledger.filter((e) => e.kind === k && e.currency === cur).map((e) => ({ day: +e.day, left: Number(e.amount) })).sort((a, b) => a.day - b.day); const inv = of("INVOICED");
    for (const p of of("COLLECTED")) for (const i of inv) { if (p.left <= 0) break; const x = Math.min(p.left, i.left); if (x <= 0) continue; days += x * Math.max(0, (p.day - i.day) / 86400_000); money += x; p.left -= x; i.left -= x; }
  }
  return money > 0 ? Math.round((days / money) * 10) / 10 : null;
}

// ------------------------------------------------------------------ Client Lifetime Value
export interface LifetimeValue { /** Awarded so far */ awarded: number; collected: number | null; perYear: number | null; /** Expected in the next 12 months if the client keeps its pace */ next12: number | null; pipeline: number | null; total: number | null; years: number; wonDeals: number; reason: "history" | null }
/** Awarded so far plus an estimate for the next 12 months from the client's own pace. No estimate from fewer than two awards or less than 180 days. */
export function lifetimeValue(cases: { result: string | null; receivedAt: Date; decidedAt: Date | null; closedAt: Date | null; submittedAt: Date | null; quoted: number | null; awarded: number | null }[], collected: number | null, winRate: number | null, now: Date): LifetimeValue | null {
  const won = cases.filter((c) => c.result === "won" && c.awarded !== null); const first = Math.min(...cases.map((c) => +c.receivedAt)); if (!cases.length) return null;
  const awarded = won.reduce((a, c) => a + c.awarded!, 0), years = (+now - first) / (365.25 * 86400_000); const since = +now - 730.5 * 86400_000; const recent = won.filter((c) => +(c.decidedAt ?? c.closedAt ?? c.receivedAt) >= since).reduce((a, c) => a + c.awarded!, 0);
  const open = cases.filter((c) => !c.result && c.submittedAt && c.quoted !== null); const pipeline = open.length && winRate !== null ? Math.round(open.reduce((a, c) => a + c.quoted!, 0) * (winRate / 100)) : null;
  const enough = won.length >= 2 && years >= 0.5; const pace = enough ? Math.round(recent / Math.min(2, years)) : null;
  return { awarded: Math.round(awarded), collected, perYear: pace, next12: pace, pipeline, total: pace === null ? null : Math.round(awarded + pace), years: Math.round(years * 10) / 10, wonDeals: won.length, reason: enough ? null : "history" };
}

// ------------------------------------------------------------------ Vendor Reliability Index
export const RELIABILITY_PARTS = {
  response: { label: "Quotation response", weight: 25, text: "Requests answered out of those that were due." }, delivery: { label: "Delivery punctuality", weight: 30, text: "Orders delivered by the agreed day. An open order past its date counts as late." },
  quality: { label: "Quality acceptance", weight: 20, text: "Average quality in approved evaluations." }, accuracy: { label: "Pricing accuracy", weight: 15, text: "How close the invoices came to the value of the order. Paying more than ordered lowers it." },
  compliance: { label: "Compliance", weight: 10, text: "Required documents that are signed and valid, together with compliance in approved evaluations." },
} as const;
export type ReliabilityPart = keyof typeof RELIABILITY_PARTS;
export interface Reliability { value: number | null; coverage: number; parts: { key: ReliabilityPart; label: string; text: string; weight: number; value: number | null }[] }
/** A weighted average of the parts with recorded data. Below half of the weights there is no index, because too little is known. */
export function reliabilityIndex(v: Record<ReliabilityPart, number | null>): Reliability {
  const keys = Object.keys(RELIABILITY_PARTS) as ReliabilityPart[]; const known = keys.filter((k) => v[k] !== null), coverage = known.reduce((a, k) => a + RELIABILITY_PARTS[k].weight, 0);
  return { value: coverage >= 50 ? Math.round(known.reduce((a, k) => a + v[k]! * RELIABILITY_PARTS[k].weight, 0) / coverage) : null, coverage, parts: keys.map((key) => ({ key, ...RELIABILITY_PARTS[key], value: v[key] })) };
}
/** 100 when the invoices match the order, 0 when they are twice as high or nothing like it. */
export function pricingAccuracy(orders: Pick<Order360, "total" | "currency" | "invoices" | "cancelledAt">[]): number | null {
  const l = orders.flatMap((o) => { const inv = o.invoices.filter((i) => i.status !== "REJECTED" && i.currency === o.currency); const t = Number(o.total); if (o.cancelledAt || !inv.length || !(t > 0)) return []; const s = inv.reduce((a, i) => a + Number(i.amount), 0); return [Math.max(0, 100 - (Math.max(0, s - t) / t) * 100)]; });
  return l.length ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : null;
}

// ------------------------------------------------------------------ Concentration
export interface Concentration { top1: number; top3: number; /** Herfindahl index, 0 to 10,000 */ hhi: number; level: "low" | "medium" | "high" }
/** How much of the whole depends on few. Null when there is nothing to share out. */
export function concentration(values: number[]): Concentration | null {
  const l = values.filter((v) => v > 0).sort((a, b) => b - a), all = l.reduce((a, b) => a + b, 0); if (!all) return null; const p = l.map((v) => (v / all) * 100); const hhi = Math.round(p.reduce((a, x) => a + x * x, 0)), top1 = Math.round(p[0] * 10) / 10, top3 = Math.round(p.slice(0, 3).reduce((a, b) => a + b, 0) * 10) / 10;
  return { top1, top3, hhi, level: top1 >= 40 || hhi >= 2500 ? "high" : top1 >= 25 || hhi >= 1500 ? "medium" : "low" };
}

// ------------------------------------------------------------------ Commercial terms
export type TermType = "text" | "long" | "number" | "percent" | "yesno" | "choice" | "email" | "list";
export interface TermField { key: string; label: string; group: "payment" | "tax" | "billing" | "other"; type: TermType; options?: Record<string, string>; unit?: string; side?: PartnerSide; /** Choices come from this Master Data list */ master?: string }
const t = (group: TermField["group"], key: string, label: string, type: TermType, more: Partial<TermField> = {}): TermField => ({ group, key, label, type, ...more });
export const TERM_GROUPS: Record<TermField["group"], string> = { payment: "Payment terms", tax: "Tax", billing: "Billing and invoices", other: "Special conditions" };
export const TERM_FIELDS: TermField[] = [
  t("payment", "paymentTerms", "Payment terms", "text", { master: "paymentTerms" }), t("payment", "advancePercent", "Advance payment", "percent"), t("payment", "balance", "Balance payment", "text"), t("payment", "dueDays", "Due after the invoice", "number", { unit: "days" }), t("payment", "creditDays", "Credit period", "number", { unit: "days" }),
  t("payment", "milestones", "Milestone payments", "long"), t("payment", "currency", "Payment currency", "text", { master: "currencies" }), t("payment", "methods", "Payment methods", "list"), t("payment", "latePayment", "Late payment", "long"), t("payment", "creditLimit", "Credit limit", "number"), t("payment", "approvals", "Approvals needed", "text"),
  t("tax", "taxTreatment", "Prices", "choice", { options: { EXCLUSIVE: "Tax is added", INCLUSIVE: "Tax is included", EXEMPT: "No tax applies" } }), t("tax", "taxName", "Kind of tax", "text"), t("tax", "taxRate", "Tax rate", "percent"), t("tax", "taxSeparate", "Tax shown as its own line", "yesno"), t("tax", "withholding", "Withholding tax (TDS)", "percent"), t("tax", "taxNote", "Tax remarks", "long"),
  t("billing", "jurisdiction", "Tax jurisdiction", "text"), t("billing", "shippingAddress", "Shipping address", "long"), t("billing", "billingEmail", "Billing e-mail", "email"), t("billing", "financeContact", "Finance contact", "text"), t("billing", "poRequired", "Purchase order needed", "yesno"), t("billing", "invoiceCurrency", "Invoice currency", "text", { master: "currencies" }), t("billing", "invoiceInstructions", "Invoice instructions", "long"),
  t("other", "special", "Special commercial conditions", "long"),
];
export type TermData = Record<string, string | number | boolean | string[]>;
/** Keeps known fields with a sensible value. Everything else is refused by name. */
export function cleanTerms(raw: Record<string, unknown>): { data: TermData; problems: { key: string; message: string }[] } {
  const data: TermData = {}, problems: { key: string; message: string }[] = [];
  for (const f of TERM_FIELDS) {
    const v = raw[f.key]; if (v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length)) continue; const bad = (m: string) => problems.push({ key: f.key, message: `${f.label}: ${m}` });
    if (f.type === "number" || f.type === "percent") { const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > (f.type === "percent" ? 100 : 1e12)) bad(f.type === "percent" ? "enter a number from 0 to 100" : "enter a positive number"); else data[f.key] = n; }
    else if (f.type === "yesno") { if (typeof v !== "boolean") bad("choose yes or no"); else data[f.key] = v; } else if (f.type === "choice") { if (!f.options?.[String(v)]) bad("choose one of the options"); else data[f.key] = String(v); }
    else if (f.type === "list") { const l = (Array.isArray(v) ? v : [v]).map((x) => String(x).trim()).filter(Boolean); if (l.length > 20 || l.some((x) => x.length > 100)) bad("too long"); else data[f.key] = l; }
    else { const s = String(v).trim(); if (f.type === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)) bad("enter a valid e-mail address"); else if (s.length > (f.type === "long" ? 4000 : 300)) bad("too long"); else if (s) data[f.key] = s; }
  }
  return { data, problems };
}
export function termText(f: TermField, v: TermData[string] | undefined): string { if (v === undefined) return ""; if (f.type === "yesno") return v ? "Yes" : "No"; if (f.type === "choice") return f.options?.[String(v)] ?? String(v); if (f.type === "percent") return `${v}%`; if (Array.isArray(v)) return v.join(", "); return `${v}${f.unit ? ` ${f.unit}` : ""}`; }
export interface TermVersion { id: string; arrangement: string; validFrom: Date | string; createdAt: Date | string; dealIds: string[]; endedAt?: Date | string | null }
/** The version of an arrangement that applied on a day: the latest start not after it. Of two with the same start the one saved last counts. */
export function termsOn<T extends TermVersion>(all: T[], day: Date, dealId?: string | null): T | null {
  const names = [...new Set(all.map((x) => x.arrangement))]; const latest = (n: string) => all.filter((x) => x.arrangement === n && +new Date(x.validFrom) <= +day).sort((a, b) => +new Date(b.validFrom) - +new Date(a.validFrom) || +new Date(b.createdAt) - +new Date(a.createdAt))[0] ?? null;
  // An arrangement made for this one deal goes before the general one
  const now = names.map(latest).filter((x): x is T => !!x && !(x.endedAt && +new Date(x.endedAt) <= +day)); const own = dealId ? now.find((x) => x.dealIds.includes(dealId)) : undefined; return own ?? now.find((x) => x.arrangement === MAIN_TERMS) ?? null;
}
export const MAIN_TERMS = "Standard terms";

// ------------------------------------------------------------------ Agreements and documents
export const PAPER_KINDS: Record<string, { label: string; side?: PartnerSide; signed?: boolean }> = {
  MSA: { label: "Master services agreement", signed: true }, NDA: { label: "Non-disclosure agreement", signed: true }, AGREEMENT: { label: "Agreement", signed: true }, SOW: { label: "Statement of work", signed: true }, PO: { label: "Purchase order", side: "CLIENT" }, TERMS: { label: "Terms and conditions", side: "CLIENT" },
  DPA: { label: "Data protection agreement", signed: true }, REGISTRATION: { label: "Registration certificate" }, TAX: { label: "Tax document" }, INSURANCE: { label: "Insurance", side: "VENDOR" }, CERTIFICATE: { label: "Quality or security certificate", side: "VENDOR" }, COMPLIANCE: { label: "Compliance document", side: "VENDOR" }, OTHER: { label: "Other document" },
};
export const SIGNING = { SIGNED: "Signed", PENDING: "Signature pending", NOT_SIGNED: "Not signed", UNDER_REVIEW: "Under review", NOT_NEEDED: "No signature needed" } as const;
export type Signing = keyof typeof SIGNING;
export type PaperState = "ok" | "unknown" | "unsigned" | "pending" | "review" | "expiring" | "expired";
export const PAPER_STATES: Record<PaperState, string> = { ok: "Valid", unknown: "Signing status not set", unsigned: "Not signed", pending: "Signature pending", review: "Under review", expiring: "Expires soon", expired: "Expired" };
/** What needs attention first: an expired paper is expired, whoever signed it. */
export function paperState(p: { kind?: string; signing: string | null; expiresAt?: Date | string | null; renewalAt?: Date | string | null }, now = new Date(), days = 30): PaperState {
  const end = p.expiresAt ? +new Date(p.expiresAt) : null; if (end !== null && end + 86400_000 <= +now) return "expired"; if (p.signing === "NOT_SIGNED") return "unsigned"; if (p.signing === "PENDING") return "pending"; if (p.signing === "UNDER_REVIEW") return "review";
  const next = Math.min(end ?? Infinity, p.renewalAt ? +new Date(p.renewalAt) : Infinity); return next - +now < days * 86400_000 ? "expiring" : !p.signing && p.kind && PAPER_KINDS[p.kind]?.signed ? "unknown" : "ok";
}

// ------------------------------------------------------------------ Alerts
export interface AlertDef { key: string; label: string; text: string; limit?: { label: string; value: number; max: number }; on: boolean; /** Who may read it, besides opening the company */ needs?: "money" | "papers" | "deal" | "contacts" | "work"; tone: "bad" | "warn" | "info" }
const a = (key: string, label: string, text: string, tone: AlertDef["tone"], limit?: [string, number, number], needs?: AlertDef["needs"], on = true): AlertDef => ({ key, label, text, tone, on, ...(limit ? { limit: { label: limit[0], value: limit[1], max: limit[2] } } : {}), ...(needs ? { needs } : {}) });
export const ALERTS: Record<PartnerSide, AlertDef[]> = {
  CLIENT: [
    a("no_request", "No new request", "The client asked before, but not for a while.", "warn", ["Days without a request", 90, 1000]), a("pending_response", "Client has not answered", "A quotation waits for an answer.", "warn", ["Days since the quotation", 14, 365], "deal"), a("follow_up", "Follow-up overdue", "A planned follow-up was not done.", "bad", undefined, "deal"),
    a("paper", "Agreement expires or is not signed", "MSA, NDA and other agreements.", "bad", ["Days before the end", 30, 365], "papers"), a("payment", "Payment overdue", "An invoice is past its due day, or SampTrek reports a missed payment.", "bad", ["Days after the invoice, without agreed terms", 30, 365], "money"),
    a("decline", "Business is declining", "Clearly fewer requests than in the half before.", "warn", ["Fewer requests, in percent", 30, 100]), a("high_value", "High-value opportunity", "An open quotation above the limit.", "info", ["Value in the reporting currency", 50000, 1e12], "money"), a("contact", "Main contact changed", "Somebody else is the primary contact now.", "info", ["Days it stays visible", 14, 365], "contacts"),
  ],
  VENDOR: [
    a("quotation", "Quotation overdue", "A request has no answer after its deadline.", "warn", undefined, "work"), a("delivery", "Delivery overdue", "An order is past its delivery date.", "bad", undefined, "work"), a("paper", "Agreement expires or is not signed", "MSA, NDA and other agreements.", "bad", ["Days before the end", 30, 365], "papers"),
    a("missing_paper", "Required document missing", "A vendor with orders has no valid document of a required kind.", "bad", undefined, "papers"), a("payable", "Payable overdue", "An approved invoice is not paid after the agreed days.", "bad", ["Days after the invoice, without agreed terms", 30, 365], "money"), a("quality", "Quality concern", "An open issue, or a low rating in an approved evaluation.", "bad", ["Lowest acceptable quality, 1 to 5", 3, 5]),
    a("inactive", "No activity", "No request, answer or order for a while.", "info", ["Days without activity", 180, 1000]), a("price", "Price changed clearly", "The last price in a country differs from the one before.", "warn", ["Change in percent", 20, 1000], "money"),
  ],
};
export interface AlertRules { CLIENT: Record<string, { on: boolean; limit?: number }>; VENDOR: Record<string, { on: boolean; limit?: number }>; /** Kinds of papers every vendor with orders must have */ required: string[]; notify: boolean }
export const DEFAULT_ALERT_RULES: AlertRules = { CLIENT: Object.fromEntries(ALERTS.CLIENT.map((x) => [x.key, { on: x.on, ...(x.limit ? { limit: x.limit.value } : {}) }])), VENDOR: Object.fromEntries(ALERTS.VENDOR.map((x) => [x.key, { on: x.on, ...(x.limit ? { limit: x.limit.value } : {}) }])), required: ["NDA"], notify: true };
export const alertRules = (stored: Partial<AlertRules> | null | undefined): AlertRules => ({ CLIENT: { ...DEFAULT_ALERT_RULES.CLIENT, ...stored?.CLIENT }, VENDOR: { ...DEFAULT_ALERT_RULES.VENDOR, ...stored?.VENDOR }, required: stored?.required ?? DEFAULT_ALERT_RULES.required, notify: stored?.notify ?? true });

// ------------------------------------------------------------------ Covers and report sections
/** Backgrounds drawn by the application. An uploaded picture is the alternative. */
export const COVERS: Record<string, { label: string; colors: [string, string, string] }> = {
  royal: { label: "Royal blue", colors: ["#0b1f5c", "#1d4ed8", "#22d3ee"] }, violet: { label: "Violet", colors: ["#1c1763", "#6d28d9", "#38bdf8"] }, midnight: { label: "Midnight", colors: ["#050b23", "#1e3a8a", "#7c3aed"] }, ocean: { label: "Ocean", colors: ["#062a4f", "#0369a1", "#2dd4bf"] },
  electric: { label: "Electric", colors: ["#111c5e", "#2563eb", "#a78bfa"] }, aurora: { label: "Aurora", colors: ["#0a2540", "#0e7490", "#818cf8"] },
};
export const defaultCover = (id: string) => { const k = Object.keys(COVERS); let h = 7; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return k[h % k.length]; };
export const REPORT_SECTIONS: Record<PartnerSide, Record<string, string>> = {
  CLIENT: { profile: "Client profile", contacts: "Contacts", deals: "RFQ and bid history", money: "Revenue and payments", terms: "Commercial terms", papers: "Contracts and agreements", timeline: "Communication and activity", performance: "Performance and classification" },
  VENDOR: { profile: "Vendor profile", contacts: "Contacts", asks: "RFQs and quotations", orders: "Orders", money: "Costs and payments", terms: "Commercial terms", papers: "Agreements and compliance", timeline: "Communication and activity", performance: "Performance and reliability" },
};
