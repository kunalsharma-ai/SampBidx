/** Figures of clients and vendors, worked out from dated records. With an earlier `now` the same records give the figures of that day. */
import type { Figures, PartnerRules, ScoreRules } from "./partnerRules";

/** One request of a client with the quotation that speaks for it. Amounts are already in the reporting currency; null: no value or no exchange rate. */
export interface ClientCase { /** Invoices and payments of the Revenue & Performance Hub, which include what SampTrek reported */ ledger?: { kind: string; day: Date; amount: number | null }[]; receivedAt: Date; submittedAt: Date | null; decidedAt: Date | null; closedAt: Date | null; result: "won" | "lost" | "closed" | null; quoted: number | null; awarded: number | null; project: { at: Date; value: number | null; paid: number | null; open: number | null; updatedAt: Date | null } | null }
export interface VendorRequestFact { sentAt: Date; answeredAt: Date | null; dueAt: Date; quotedAt: Date[]; selected: boolean; closed: boolean; /** Lowest comparable quotation / own, 0 to 100 */ cost: number | null }
export interface VendorOrderFact { at: Date; dueAt: Date | null; doneAt: Date | null; cancelledAt: Date | null; value: number | null }
/** Ratings from 1 to 5 of an approved evaluation */
export interface VendorEvalFact { at: Date; quality: number | null; communication: number | null; compliance: number | null; feedback: number | null }
export interface VendorRecords { requests: VendorRequestFact[]; orders: VendorOrderFact[]; evals: VendorEvalFact[]; markedInactive: boolean }

const DAY = 86400_000;
const mean = (l: number[]) => (l.length ? l.reduce((a, b) => a + b, 0) / l.length : null);
const r0 = (n: number | null) => (n === null ? null : Math.round(n)), r2 = (n: number) => Math.round(n * 100) / 100;
const share = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 100) : null);
const days = (now: Date, d: Date | null) => (d ? Math.max(0, Math.floor((+now - +d) / DAY)) : null);
const latest = (l: (Date | null | undefined)[], now: Date) => l.reduce<Date | null>((a, d) => (d && d <= now && (!a || d > a) ? d : a), null);
/** Nothing with a value: no figure, instead of a zero that looks like a result. */
const total = (l: (number | null)[]) => (l.some((x) => x !== null) ? r2(l.reduce<number>((a, x) => a + (x ?? 0), 0)) : null);
export const periodStart = (now: Date, months: number) => { const d = new Date(now); d.setUTCMonth(d.getUTCMonth() - months); return d; };

export function clientFigures(all: ClientCase[], r: Pick<PartnerRules, "activityMonths">, now: Date, added: Date | null = null): Figures {
  const l = all.filter((x) => x.receivedAt <= now), start = periodStart(now, r.activityMonths), quarters = r.activityMonths / 3;
  const is = (x: ClientCase, k: ClientCase["result"]) => x.result === k && (x.decidedAt ?? x.closedAt ?? x.receivedAt) <= now; const when = (x: ClientCase) => x.decidedAt ?? x.closedAt ?? x.receivedAt;
  const won = l.filter((x) => is(x, "won")), lost = l.filter((x) => is(x, "lost")), open = l.filter((x) => !is(x, "won") && !is(x, "lost") && !is(x, "closed")), sent = l.filter((x) => x.submittedAt && x.submittedAt <= now);
  const recent = l.filter((x) => x.receivedAt >= start), recentWon = won.filter((x) => when(x) >= start), projects = l.flatMap((x) => (x.project && x.project.at <= now ? [x.project] : []));
  const awarded = total(won.map((x) => x.awarded));
  // An entry and a report of SampTrek can be the same payment, so the larger one counts and never both
  const money = l.map((x) => { const of = (k: string) => total((x.ledger ?? []).filter((e) => e.kind === k && e.day <= now).map((e) => e.amount)); const invoiced = of("INVOICED"), entered = of("COLLECTED"), p = x.project && x.project.at <= now ? x.project : null; const got = entered === null ? p?.paid ?? null : Math.max(entered, p?.paid ?? 0); return { invoiced, got, open: invoiced !== null ? Math.max(0, r2(invoiced - (got ?? 0))) : p?.open ?? null }; });
  const paid = total(money.map((x) => x.got)), pending = total(money.map((x) => x.open)); const valued = won.filter((x) => x.awarded !== null).length;
  const half = periodStart(now, r.activityMonths / 2), newer = recent.filter((x) => x.receivedAt >= half).length, older = recent.length - newer;
  const first = l.reduce<Date | null>((a, x) => (!a || x.receivedAt < a ? x.receivedAt : a), null);
  return {
    requests: l.length, opportunities: open.length, submitted: sent.length, won: won.length, lost: lost.length, winRate: share(won.length, won.length + lost.length),
    potentialValue: total(open.filter((x) => x.submittedAt && x.submittedAt <= now).map((x) => x.quoted)), awardedValue: awarded, confirmedRevenue: total(projects.map((p) => p.value)), invoicedValue: total(money.map((x) => x.invoiced)), collectedValue: paid, pendingValue: pending,
    collectionRate: paid === null && pending === null ? null : share(paid ?? 0, (paid ?? 0) + (pending ?? 0)), averageValue: awarded !== null && valued ? r2(awarded / valued) : null, contribution: null,
    recentRequests: recent.length, recentWon: recentWon.length, recentAwardedValue: total(recentWon.map((x) => x.awarded)), requestsPerQuarter: l.length ? Math.round((recent.length / quarters) * 10) / 10 : null, winsPerQuarter: l.length ? Math.round((recentWon.length / quarters) * 10) / 10 : null,
    growth: older ? Math.round(((newer - older) / older) * 100) : null, relationshipDays: days(now, first), knownDays: days(now, first ?? added), daysSinceRequest: days(now, latest(l.map((x) => x.receivedAt), now)), daysSinceAward: days(now, latest(won.map(when), now)),
    daysSinceActivity: days(now, latest(l.flatMap((x) => [x.receivedAt, x.submittedAt, x.decidedAt, x.closedAt, x.project?.updatedAt]), now)),
  };
}

export function vendorFigures(v: VendorRecords, r: Pick<PartnerRules, "activityMonths"> & { score: ScoreRules }, now: Date): Figures {
  const req = v.requests.filter((x) => x.sentAt <= now), ord = v.orders.filter((x) => x.at <= now), ev = v.evals.filter((x) => x.at <= now), start = periodStart(now, r.activityMonths);
  const answered = req.filter((x) => x.answeredAt && x.answeredAt <= now), due = req.filter((x) => answered.includes(x) || x.dueAt < now || x.closed), quoted = req.map((x) => x.quotedAt.filter((d) => d <= now)).filter((q) => q.length);
  const hours = mean(answered.map((x) => (+x.answeredAt! - +x.sentAt) / 3600_000)), done = ord.filter((x) => x.doneAt && x.doneAt <= now), cancelled = ord.filter((x) => x.cancelledAt && x.cancelledAt <= now), dated = done.filter((x) => x.dueAt);
  // An order that is late and still open is already late.
  const late = ord.filter((x) => x.dueAt && x.dueAt < now && !done.includes(x) && !cancelled.includes(x)); const costs = req.filter((x) => x.quotedAt.some((d) => d <= now)).flatMap((x) => (x.cost === null ? [] : [x.cost]));
  const stars = (k: "quality" | "communication" | "compliance" | "feedback") => { const m = mean(ev.flatMap((x) => (x[k] === null ? [] : [x[k] as number]))); return m === null ? null : ((m - 1) / 4) * 100; };
  const talk = stars("communication"), rate = share(answered.length, due.length), { fastHours: a, slowHours: b } = r.score;
  const all = [...req.flatMap((x) => [x.sentAt, x.answeredAt, ...x.quotedAt]), ...ord.flatMap((x) => [x.at, x.doneAt])]; const first = all.reduce<Date | null>((m, d) => (d && d <= now && (!m || d < m) ? d : m), null);
  return {
    score: null, quality: r0(stars("quality")), delivery: share(dated.filter((x) => +x.doneAt! < +x.dueAt! + DAY).length, dated.length + late.length), response: hours === null ? null : Math.round(Math.max(0, Math.min(100, ((b - hours) / (b - a)) * 100))), cost: r0(mean(costs)),
    completion: share(done.length, done.length + cancelled.length), communication: r0(mean([rate, talk].filter((x): x is number => x !== null))), compliance: r0(stars("compliance")), feedback: r0(stars("feedback")),
    requests: req.length, answered: answered.length, responseRate: rate, responseHours: hours === null ? null : Math.round(hours * 10) / 10, quotes: quoted.length, revisions: quoted.reduce((n, q) => n + q.length - 1, 0), selected: req.filter((x) => x.selected).length,
    orders: ord.length, completed: done.length, cancelled: cancelled.length, evaluations: ev.length, businessValue: total(ord.filter((x) => !cancelled.includes(x)).map((x) => x.value)), contribution: null, recentOrders: ord.filter((x) => x.at >= start).length,
    relationshipDays: days(now, first), daysSinceActivity: days(now, latest(all, now)), markedInactive: v.markedInactive ? 1 : 0,
  };
}

/** How close each quotation of one request is to the lowest one. Only prices in the same currency are compared, and one price alone says nothing. */
export function costIndex(quotes: { id: string; currency: string; total: number | null }[]): Map<string, number> {
  const out = new Map<string, number>(); const by = new Map<string, { id: string; total: number }[]>();
  for (const q of quotes) if (q.total !== null && q.total > 0) by.set(q.currency, [...(by.get(q.currency) ?? []), { id: q.id, total: q.total }]);
  for (const l of by.values()) if (l.length > 1) { const low = Math.min(...l.map((q) => q.total)); for (const q of l) out.set(q.id, Math.round((low / q.total) * 100)); }
  return out;
}

export interface PartnerPoint { key: string; from: Date; to: Date }
/** The months, quarters or years up to now, oldest first. */
export function partnerPeriods(grain: "month" | "quarter" | "year", now: Date): PartnerPoint[] {
  const n = grain === "month" ? 12 : grain === "quarter" ? 8 : 5, step = grain === "month" ? 1 : grain === "quarter" ? 3 : 12; const y = now.getUTCFullYear(), m = now.getUTCMonth(), base = grain === "month" ? m : grain === "quarter" ? m - (m % 3) : 0;
  return Array.from({ length: n }, (_, i) => { const from = new Date(Date.UTC(y, base - (n - 1 - i) * step, 1)), to = new Date(Date.UTC(y, base - (n - 2 - i) * step, 1)); return { key: grain === "month" ? from.toISOString().slice(0, 7) : grain === "quarter" ? `${from.getUTCFullYear()} Q${from.getUTCMonth() / 3 + 1}` : String(from.getUTCFullYear()), from, to }; });
}
export function clientSeries(l: ClientCase[], grain: "month" | "quarter" | "year", now: Date) {
  return partnerPeriods(grain, now).map((p) => { const inn = (d: Date | null | undefined) => !!d && d >= p.from && d < p.to; const won = l.filter((x) => x.result === "won" && inn(x.decidedAt ?? x.closedAt)); return { key: p.key, requests: l.filter((x) => inn(x.receivedAt)).length, submitted: l.filter((x) => inn(x.submittedAt)).length, won: won.length, lost: l.filter((x) => x.result === "lost" && inn(x.decidedAt ?? x.closedAt)).length, awarded: r2(won.reduce((a, x) => a + (x.awarded ?? 0), 0)) }; });
}
