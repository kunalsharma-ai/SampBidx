/**
 * Rankings, badges, champions and incentives of the Revenue & Performance Hub.
 *
 * Two leaderboards that never mix: revenue (money that exists) and business development (clients, qualified requests, wins, conversion),
 * and one overall score with weights the organisation sets. Every score comes with its parts, so anybody can check it.
 */
import { PERF_METRICS, STAGES, isMoneyMetric, type DaySpan, type PerfMetric, type Performance, type PerfPeriodKind } from "./performance";
import { round } from "./bi";

// ------------------------------------------------------------------ Formula
export const BOARDS = { revenue: "Revenue leaderboard", development: "Business development leaderboard", overall: "Overall performance" } as const;
export type Board = keyof typeof BOARDS;
/** What each board may be sorted by. */
export const REVENUE_METRICS: PerfMetric[] = ["collected", "confirmed", "invoiced", "awarded", "opportunity"];
export const DEVELOPMENT_METRICS: PerfMetric[] = ["new_clients", "won_clients", "qualified", "submitted", "won", "conversion", "avg_opportunity", "opportunity"];
/** What a weighted score may use. Averages are left out: one lucky deal would decide them. */
export const SCORE_METRICS: PerfMetric[] = ["collected", "invoiced", "confirmed", "awarded", "opportunity", "new_clients", "won_clients", "qualified", "submitted", "won", "conversion"];
export type RankWeights = Partial<Record<PerfMetric, number>>;
export interface RankFormula {
  overall: RankWeights; development: RankWeights; /** The metric the revenue board starts with */ revenueMetric: PerfMetric;
  /** Won and lost bids needed before a conversion rate counts */ minDecided: number;
  /** Bids received or decided in the period that somebody needs to be ranked */ minDeals: number;
  /** BEST: against the best person. TARGET: against the person's own target where there is one, which is fairer across different roles */ against: "BEST" | "TARGET";
}
export const DEFAULT_FORMULA: RankFormula = { overall: { collected: 35, awarded: 25, new_clients: 15, won: 15, conversion: 10 }, development: { new_clients: 35, qualified: 20, won: 30, conversion: 15 }, revenueMetric: "collected", minDecided: 3, minDeals: 1, against: "BEST" };
export function formulaProblem(f: RankFormula): string | null {
  for (const [name, w] of [["overall score", f.overall], ["business development score", f.development]] as const) {
    const l = Object.entries(w).filter(([, v]) => v !== 0); if (!l.length) return `Give at least one metric of the ${name} a weight`; if (l.some(([k, v]) => !SCORE_METRICS.includes(k as PerfMetric) || !(v! > 0))) return `The weights of the ${name} must be positive`;
    const sum = l.reduce((a, [, v]) => a + v!, 0); if (Math.abs(sum - 100) > 0.001) return `The weights of the ${name} add up to ${round(sum, 2)}%, not 100%`;
  }
  if (Object.keys(f.development).some((k) => f.development[k as PerfMetric] && !DEVELOPMENT_METRICS.includes(k as PerfMetric))) return "The business development score uses only business development metrics";
  return REVENUE_METRICS.includes(f.revenueMetric) ? null : "Choose a revenue metric";
}

// ------------------------------------------------------------------ Ranking
/** 1, 2, 2, 4: equal values share a rank, and nobody is ranked with nothing. */
export function competitionRanks<T>(rows: T[], value: (r: T) => number | null): Map<T, number> {
  const l = rows.filter((r) => (value(r) ?? 0) > 0).sort((a, b) => value(b)! - value(a)!); const out = new Map<T, number>();
  l.forEach((r, i) => out.set(r, i && value(l[i - 1]) === value(r) ? out.get(l[i - 1])! : i + 1)); return out;
}
export interface RankPart { metric: PerfMetric; /** Weight as set */ weight: number; /** Weight used, after metrics without data gave theirs away */ used: number; value: number | null; /** What earns all points */ full: number | null; /** Revenue stages: how much of its value counts, 0 to 1 */ factor: number; points: number }
export interface Scored { ownerId: string; score: number | null; parts: RankPart[] }
/**
 * Points of everybody from their values.
 *
 * Money is one group: an amount counts once, at the furthest stage it has reached, and is worth the weights of all stages up to there.
 * With collected 35 and awarded 25, money received counts in full and money only awarded counts 25/60. So getting paid always raises
 * a score and never pays twice. Metrics in which nobody has a value give their weight to the others, so that 100 stays reachable.
 */
export function score(values: { ownerId: string; v: Partial<Record<PerfMetric, number | null>>; goal?: Partial<Record<PerfMetric, number>> }[], weights: RankWeights): Scored[] {
  const metrics = (Object.keys(weights) as PerfMetric[]).filter((m) => weights[m]! > 0); const stages = STAGES.filter((m) => metrics.includes(m)); const purse = stages.reduce((a, m) => a + weights[m]!, 0);
  const factor = new Map(stages.map((m, i) => [m, stages.slice(i).reduce((a, x) => a + weights[x]!, 0) / purse])); const money = (x: (typeof values)[number]) => stages.reduce((a, m) => a + (x.v[m] ?? 0) * factor.get(m)!, 0);
  const best = new Map(metrics.map((m) => [m, Math.max(0, ...values.map((x) => (factor.has(m) ? money(x) : x.v[m] ?? 0)))])); const live = metrics.filter((m) => best.get(m)! > 0); const all = live.reduce((a, m) => a + weights[m]!, 0);
  return values.map((x) => {
    const total = money(x), aim = stages.map((m) => x.goal?.[m]).find((g) => !!g), fullMoney = stages.length ? aim || best.get(stages[0]) || null : null; let sum = 0;
    const parts = metrics.map((m): RankPart => {
      const used = live.includes(m) ? (weights[m]! / all) * 100 : 0, value = x.v[m] ?? null, own = factor.get(m); let points = 0; const full = own ? fullMoney : x.goal?.[m] || best.get(m) || null;
      // The group earns at most its own weight. Each stage shows the part it brought.
      if (own && full && total > 0) points = Math.min(1, total / full) * ((purse / all) * 100) * (((value ?? 0) * own) / total); else if (!own && full && value) points = Math.min(1, Math.max(0, value / full)) * used;
      points = Math.max(0, points); sum += points; return { metric: m, weight: weights[m]!, used: round(used, 2), value, full, factor: own ? round(own, 3) : 1, points: round(points, 2) };
    });
    return { ownerId: x.ownerId, score: all ? round(sum, 2) : null, parts };
  });
}
export interface RankRow {
  ownerId: string; /** Null: not ranked, and `why` says so */ rank: number | null; why: string | null; value: number | null; score: number | null; parts: RankPart[];
  /** What is missing to the next rank, in the unit of the board */ gap: number | null; nextRank: number | null; /** Extra eligible business that would reach the next rank, if everybody else stays where they are */ need: { metric: PerfMetric; amount: number } | null;
}
export interface RankOptions { board: Board; metric?: PerfMetric; formula: RankFormula; span: DaySpan; ownerIds: string[]; /** Targets of each person for the period */ goals?: Map<string, Partial<Record<PerfMetric, number>>> }
/** The value of a person in a score: no conversion below the least number of results, and no money that is counted already at a later stage. */
function valuesFor(p: Performance, w: RankWeights, f: RankFormula, s: DaySpan, id: string) {
  const among = (Object.keys(w) as PerfMetric[]).filter((m) => w[m]! > 0); const v: Partial<Record<PerfMetric, number | null>> = {};
  for (const m of among) v[m] = m === "conversion" ? conversionOf(p, f, s, id) : p.scored(m, among, s, id); return v;
}
export const conversionOf = (p: Performance, f: RankFormula, s: DaySpan, id: string) => (p.value("won", s, id)! + p.value("lost", s, id)! >= f.minDecided ? p.value("conversion", s, id) : null);
export function ranking(p: Performance, o: RankOptions): RankRow[] {
  const { formula: f, span } = o; const deals = (id: string) => new Set((["received", "submitted", "won", "lost", "collected", "invoiced"] as const).flatMap((m) => p.within(m, span, id).map((e) => e.deal.id))).size;
  const ok = new Map(o.ownerIds.map((id) => [id, deals(id) >= f.minDeals])); const weights = o.board === "overall" ? f.overall : o.board === "development" && !o.metric ? f.development : null; const metric = weights ? null : o.metric ?? f.revenueMetric;
  let rows: { ownerId: string; value: number | null; score: number | null; parts: RankPart[] }[]; const eligible = o.ownerIds.filter((id) => ok.get(id));
  const input = weights ? eligible.map((id) => ({ ownerId: id, v: valuesFor(p, weights, f, span, id), goal: f.against === "TARGET" ? o.goals?.get(id) : undefined })) : [];
  if (weights) rows = score(input, weights).map((s) => ({ ownerId: s.ownerId, value: s.score, score: s.score, parts: s.parts }));
  else rows = eligible.map((id) => ({ ownerId: id, value: metric === "conversion" ? conversionOf(p, f, span, id) : p.value(metric!, span, id), score: null, parts: [] }));
  const ranks = competitionRanks(rows, (r) => r.value); const sorted = [...rows].sort((a, b) => (ranks.get(a) ?? 1e9) - (ranks.get(b) ?? 1e9) || a.ownerId.localeCompare(b.ownerId));
  const out = sorted.map((r): RankRow => {
    const rank = ranks.get(r) ?? null; const above = rank === null ? sorted.filter((x) => ranks.has(x)).pop() : sorted.filter((x) => ranks.has(x) && ranks.get(x)! < rank).pop(); const gap = above ? round(above.value! - (r.value ?? 0), 2) : null;
    let need: RankRow["need"] = null;
    if (above && metric && metric !== "conversion" && metric !== "avg_opportunity") need = { metric, amount: gap! };
    if (above && weights) { const m = STAGES.find((x) => weights[x]! > 0); if (m) { const a = needed(input, weights, r.ownerId, above.ownerId, m); if (a !== null) need = { metric: m, amount: a }; } }
    return { ...r, rank, why: rank === null ? (metric === "conversion" ? `Fewer than ${f.minDecided} results in this period` : "No eligible business in this period") : null, gap, nextRank: above ? ranks.get(above)! : null, need };
  });
  return [...out, ...o.ownerIds.filter((id) => !ok.get(id)).map((ownerId): RankRow => ({ ownerId, rank: null, why: f.minDeals > 1 ? `Fewer than ${f.minDeals} bids in this period` : "No business in this period", value: null, score: null, parts: [], gap: null, nextRank: null, need: null }))];
}
/** The least extra amount of one metric with which `me` draws level with `other`. Null when that metric alone is not enough. */
function needed(input: Parameters<typeof score>[0], w: RankWeights, me: string, other: string, m: PerfMetric): number | null {
  const reach = (extra: number) => { const s = score(input.map((x) => (x.ownerId === me ? { ...x, v: { ...x.v, [m]: (x.v[m] ?? 0) + extra } } : x)), w); return s.find((x) => x.ownerId === me)!.score! >= s.find((x) => x.ownerId === other)!.score!; };
  let hi = 1; while (!reach(hi)) { hi *= 2; if (hi > 1e13) return null; } let lo = 0; for (let i = 0; i < 60 && hi - lo > 0.005; i++) { const mid = (lo + hi) / 2; if (reach(mid)) hi = mid; else lo = mid; } return round(hi, 2);
}

/** "Moved up 3", in words. Null when there is nothing to say. */
export function movement(rank: number | null, before: number | null): { by: number; text: string; tone: "up" | "down" | "same" | "new" } | null {
  if (rank === null) return null; if (before === null) return { by: 0, tone: "new", text: rank === 1 ? "New at Number 1" : rank <= 3 ? "New in the Top 3" : rank <= 5 ? "New in the Top 5" : "New in the ranking" };
  const by = before - rank; if (!by) return { by, tone: "same", text: rank === 1 ? "Still Number 1" : "Same rank as before" }; if (by < 0) return { by, tone: "down", text: `Moved down ${-by} ${by === -1 ? "place" : "places"}` };
  const top = rank === 1 ? "Reached Number 1" : rank <= 3 && before > 3 ? "Reached the Top 3" : rank <= 5 && before > 5 ? "Entered the Top 5" : rank <= 10 && before > 10 ? "Entered the Top 10" : null; return { by, tone: "up", text: top ?? `Moved up ${by} ${by === 1 ? "place" : "places"}` };
}
/** Notable moments worth a message, best first. */
export function rankMoment(rank: number | null, before: number | null): "number_one" | "top_3" | "top_5" | "top_10" | "moved_up" | null { if (rank === null || (before !== null && rank >= before)) return null; const was = before ?? 1e9; return rank === 1 ? "number_one" : rank <= 3 && was > 3 ? "top_3" : rank <= 5 && was > 5 ? "top_5" : rank <= 10 && was > 10 ? "top_10" : before !== null ? "moved_up" : null; }

// ------------------------------------------------------------------ Champions and badges
export const CHAMPIONS = { overall: "Business Champion", revenue: "Highest revenue", clients: "Highest client acquisition", conversion: "Highest conversion rate", improved: "Most improved" } as const;
export type ChampionKind = keyof typeof CHAMPIONS;
export type BadgeRule =
  | { type: "RANK"; board: Board; metric?: PerfMetric; top: number }
  | { type: "VALUE"; metric: PerfMetric; atLeast: number }
  | { type: "CHAMPION"; kind: ChampionKind }
  | { type: "TARGETS"; atLeast: number }
  | { type: "STREAK"; board: Board; top: number; periods: number }
  | { type: "MANUAL" };
export interface BadgeDef { key: string; name: string; description: string; icon: string; color: string; period: PerfPeriodKind | "ANY"; rule: BadgeRule }
export const BADGES: BadgeDef[] = [
  { key: "business_champion", name: "Business Champion", description: "Number 1 of the overall performance score in a finalised month", icon: "crown", color: "gold", period: "MONTH", rule: { type: "CHAMPION", kind: "overall" } },
  { key: "revenue_leader", name: "Revenue Leader", description: "Number 1 of the revenue leaderboard", icon: "gem", color: "emerald", period: "ANY", rule: { type: "RANK", board: "revenue", top: 1 } },
  { key: "top_performer", name: "Top Performer", description: "In the Top 3 of the overall performance score", icon: "star", color: "royal", period: "ANY", rule: { type: "RANK", board: "overall", top: 3 } },
  { key: "client_acquisition", name: "Client Acquisition Champion", description: "Brought the most new clients in the period", icon: "handshake", color: "teal", period: "ANY", rule: { type: "CHAMPION", kind: "clients" } },
  { key: "highest_conversion", name: "Highest Conversion Rate", description: "Best share of won bids, with enough results to judge", icon: "target", color: "cyan", period: "ANY", rule: { type: "CHAMPION", kind: "conversion" } },
  { key: "rising_star", name: "Rising Star", description: "Improved the most against the period before", icon: "rocket", color: "purple", period: "ANY", rule: { type: "CHAMPION", kind: "improved" } },
  { key: "monthly_achiever", name: "Monthly Achiever", description: "Reached at least one monthly target", icon: "calendar", color: "blue", period: "MONTH", rule: { type: "TARGETS", atLeast: 1 } },
  { key: "quarterly_champion", name: "Quarterly Champion", description: "Number 1 of the overall performance score in a finalised quarter", icon: "trophy", color: "gold", period: "QUARTER", rule: { type: "CHAMPION", kind: "overall" } },
  { key: "annual_leader", name: "Annual Business Leader", description: "Number 1 of the overall performance score in a finalised financial year", icon: "medal", color: "gold", period: "YEAR", rule: { type: "CHAMPION", kind: "overall" } },
  { key: "consistent_performer", name: "Consistent Performer", description: "In the Top 3 three finalised months in a row", icon: "shield", color: "navy", period: "MONTH", rule: { type: "STREAK", board: "overall", top: 3, periods: 3 } },
  { key: "target_crusher", name: "Target Crusher", description: "Reached at least three targets in one period", icon: "bolt", color: "orange", period: "ANY", rule: { type: "TARGETS", atLeast: 3 } },
  { key: "new_business", name: "New Business Specialist", description: "Brought at least three new clients in one period", icon: "spark", color: "pink", period: "ANY", rule: { type: "VALUE", metric: "new_clients", atLeast: 3 } },
];
export const BADGE_ICONS = ["crown", "gem", "star", "handshake", "target", "rocket", "calendar", "trophy", "medal", "shield", "bolt", "spark"] as const;
export const BADGE_COLORS = ["gold", "emerald", "royal", "teal", "cyan", "purple", "blue", "navy", "orange", "pink"] as const;
/** The figure a badge or program must never use: potential business is not verified. */
export const UNVERIFIED: PerfMetric[] = ["opportunity", "avg_opportunity", "submitted_value"];

/** Final figures of one period. A stored one is never worked out again. */
export interface PeriodStanding { ownerId: string; name: string; ranks: Record<Board, number | null>; score: number | null; values: Partial<Record<PerfMetric, number | null>>; targets: number }
export interface Champion { kind: ChampionKind; ownerId: string; value: number }
const tops = (l: PeriodStanding[], v: (x: PeriodStanding) => number | null) => { const m = Math.max(0, ...l.map((x) => v(x) ?? 0)); return m > 0 ? l.filter((x) => v(x) === m).map((x) => ({ ownerId: x.ownerId, value: m })) : []; };
/** Ties are shared: nobody is dropped by chance. */
export function champions(l: PeriodStanding[], before: PeriodStanding[], revenueMetric: PerfMetric): Champion[] {
  const was = new Map(before.map((b) => [b.ownerId, b.score])); const list = (kind: ChampionKind, v: (x: PeriodStanding) => number | null) => tops(l, v).map((x) => ({ kind, ...x }));
  return [...list("overall", (x) => x.score), ...list("revenue", (x) => x.values[revenueMetric] ?? null), ...list("clients", (x) => x.values.new_clients ?? null), ...list("conversion", (x) => x.values.conversion ?? null), ...list("improved", (x) => (x.score !== null && was.get(x.ownerId) != null ? round(x.score - was.get(x.ownerId)!, 2) : null))];
}
/** Who earned a badge in a finalised period. `past` holds the finalised periods before it, the newest first and without gaps. */
export function badgeWinners(rule: BadgeRule, l: PeriodStanding[], won: Champion[], past: PeriodStanding[][], revenueMetric: PerfMetric): string[] {
  const inTop = (x: PeriodStanding | undefined, b: Board, n: number) => !!x && x.ranks[b] !== null && x.ranks[b]! <= n;
  switch (rule.type) {
    case "RANK": if (rule.metric && rule.metric !== revenueMetric) { const r = competitionRanks(l, (x) => x.values[rule.metric!] ?? null); return l.filter((x) => (r.get(x) ?? 1e9) <= rule.top).map((x) => x.ownerId); } return l.filter((x) => inTop(x, rule.board, rule.top)).map((x) => x.ownerId);
    case "VALUE": return UNVERIFIED.includes(rule.metric) ? [] : l.filter((x) => (x.values[rule.metric] ?? 0) >= rule.atLeast).map((x) => x.ownerId);
    case "CHAMPION": return won.filter((c) => c.kind === rule.kind).map((c) => c.ownerId);
    case "TARGETS": return l.filter((x) => x.targets >= rule.atLeast).map((x) => x.ownerId);
    case "STREAK": return past.length < rule.periods - 1 ? [] : l.filter((x) => [l, ...past.slice(0, rule.periods - 1)].every((s) => inTop(s.find((y) => y.ownerId === x.ownerId), rule.board, rule.top))).map((x) => x.ownerId);
    case "MANUAL": return [];
  }
}

// ------------------------------------------------------------------ Incentives
/** Reach a goal: every tier reached replaces the one below. A reward is an amount, or a percentage of the metric. */
export interface IncentiveTier { goal: number; amount: number | null; percent: number | null }
export interface RankReward { from: number; to: number; amount: number }
export type IncentiveRule = { type: "GOAL"; metric: PerfMetric; tiers: IncentiveTier[] } | { type: "RANK"; board: Board; rewards: RankReward[] } | { type: "CHAMPION"; kind: ChampionKind; amount: number } | { type: "MANUAL" };
export function incentiveProblem(r: IncentiveRule): string | null {
  if (r.type === "GOAL") { if (!r.tiers.length) return "Add at least one goal"; if (UNVERIFIED.includes(r.metric)) return `${PERF_METRICS[r.metric].label} is not verified business and cannot earn an incentive`; for (let i = 0; i < r.tiers.length; i++) { const t = r.tiers[i]; if (!(t.goal > 0)) return "Every goal must be more than 0"; if (i && t.goal <= r.tiers[i - 1].goal) return "Each goal must be higher than the one before"; if ((t.amount === null) === (t.percent === null)) return "Every goal has either an amount or a percentage"; if (t.percent !== null && !isMoneyMetric(r.metric)) return "A percentage needs a revenue metric"; if ((t.amount ?? t.percent!) <= 0 || (t.percent ?? 0) > 100) return "A reward must be more than 0"; } }
  if (r.type === "RANK") { if (!r.rewards.length) return "Add at least one rank"; for (const x of r.rewards) if (!(x.from >= 1) || x.to < x.from || !(x.amount > 0)) return "Every reward needs ranks from 1 on and an amount"; const s = [...r.rewards].sort((a, b) => a.from - b.from); for (let i = 1; i < s.length; i++) if (s[i].from <= s[i - 1].to) return "The ranks of two rewards overlap"; }
  if (r.type === "CHAMPION" && !(r.amount > 0)) return "Enter the amount of the reward"; return null;
}
/** The tier reached and the next one. */
export function goalReward(tiers: IncentiveTier[], value: number) { const i = tiers.filter((t) => value >= t.goal).length; const t = tiers[i - 1] ?? null, next = tiers[i] ?? null; return { tier: t, next, reached: i, amount: t ? round(t.amount ?? (value * t.percent!) / 100, 2) : 0, percent: next ? round(Math.min(100, (value / next.goal) * 100)) : 100 }; }
/** The most a rank program can cost in one period: every rank taken once. Ties can cost more, so they are named with the figure. */
export const rankCost = (r: RankReward[]) => r.reduce((a, x) => a + (x.to - x.from + 1) * x.amount, 0);
