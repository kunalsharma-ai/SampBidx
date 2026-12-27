/**
 * Automatic classes of clients and vendors. A class is a list of conditions on recorded figures; the first class whose
 * conditions hold is the class of the company. Nothing is guessed: a figure nobody recorded is null and never fulfils a
 * condition, and a company without enough history has no class at all ("Insufficient data").
 */
export type PartnerSide = "CLIENT" | "VENDOR";
export type MetricUnit = "count" | "money" | "percent" | "days" | "score" | "hours" | "flag" | "perQuarter";
export interface MetricDef { key: string; label: string; unit: MetricUnit; text: string }
type Metric = [key: string, label: string, unit: MetricUnit, text: string];
/** Also a share of the business tells something about money. */
export const isMoney = (m: MetricDef) => m.unit === "money" || m.key === "contribution" || m.key === "collectionRate";
const defs = (l: Metric[]): MetricDef[] => l.map(([key, label, unit, text]) => ({ key, label, unit, text }));

export const CLIENT_METRICS = defs([
  ["requests", "Total requests", "count", "Every request for quotation received from the client."],
  ["opportunities", "Open opportunities", "count", "Requests that are not decided or closed yet."],
  ["submitted", "Bids submitted", "count", "Quotations sent to the client."],
  ["won", "Projects awarded", "count", "Bids the client awarded to you, fully or partly."],
  ["lost", "Bids lost", "count", "Bids the client awarded to somebody else."],
  ["winRate", "Success rate", "percent", "Won / (won + lost)."],
  ["potentialValue", "Potential value", "money", "Quoted value of bids that are not decided yet. An estimate, not income."],
  ["awardedValue", "Awarded value", "money", "Value of the bids the client awarded."],
  ["confirmedRevenue", "Confirmed revenue", "money", "Value of the projects confirmed by SampTrek."],
  ["invoicedValue", "Invoiced value", "money", "Invoices entered under Revenue & business tracking. No invoicing system is connected."],
  ["collectedValue", "Collected revenue", "money", "Payments received, entered under Revenue & business tracking or reported by SampTrek."],
  ["pendingValue", "Pending payments", "money", "Invoiced and not paid yet. Without an invoice: still open as reported by SampTrek."],
  ["collectionRate", "Collected share", "percent", "Collected / (collected + pending)."],
  ["averageValue", "Average awarded value", "money", "Awarded value / projects awarded."],
  ["contribution", "Share of all awarded business", "percent", "Awarded value of the client / awarded value of all clients."],
  ["recentRequests", "Requests in the activity period", "count", "Requests received within the activity period."],
  ["recentWon", "Projects awarded in the activity period", "count", "Bids awarded within the activity period."],
  ["recentAwardedValue", "Awarded value in the activity period", "money", "Value of the bids awarded within the activity period."],
  ["requestsPerQuarter", "Requests per quarter", "perQuarter", "Average number of requests in each quarter of the activity period."],
  ["winsPerQuarter", "Awards per quarter", "perQuarter", "Average number of awarded bids in each quarter of the activity period."],
  ["growth", "Change in requests", "percent", "Requests in the newer half of the activity period against the older half."],
  ["relationshipDays", "Length of the relationship", "days", "Days since the first request."],
  ["knownDays", "Days since the first contact", "days", "Days since the first request, or since the client was added when there is no request yet."],
  ["daysSinceRequest", "Days since the last request", "days", "Days since the client last sent a request."],
  ["daysSinceActivity", "Days since the last activity", "days", "Days since the last request, quotation, decision or payment update."],
  ["daysSinceAward", "Days since the last award", "days", "Days since the client last awarded a project."],
]);

export const VENDOR_METRICS = defs([
  ["score", "Performance score", "score", "Weighted score out of 100."],
  ["quality", "Quality", "score", "Average of the approved evaluations."],
  ["delivery", "On-time delivery", "score", "Orders delivered by their due date."],
  ["response", "Response time", "score", "100 when answers arrive within the fast limit, 0 at the slow limit."],
  ["cost", "Cost competitiveness", "score", "Lowest comparable quotation / the vendor's quotation. Only the same request and the same currency are compared."],
  ["completion", "Completion rate", "score", "Completed orders / (completed + cancelled)."],
  ["communication", "Communication and reliability", "score", "Requests answered, together with the approved communication ratings."],
  ["compliance", "Compliance", "score", "Average of the approved compliance ratings."],
  ["feedback", "Client feedback", "score", "Average client feedback in the approved evaluations."],
  ["requests", "Requests received", "count", "Requests really sent to the vendor."],
  ["answered", "Requests answered", "count", "Requests the vendor answered, also with a refusal."],
  ["responseRate", "Response rate", "percent", "Answered / requests that were answered or are past their deadline."],
  ["responseHours", "Average response time", "hours", "Average time between a request and its answer."],
  ["quotes", "Quotations submitted", "count", "Requests with at least one quotation of the vendor."],
  ["revisions", "Revisions", "count", "Further versions of a quotation after the first one."],
  ["selected", "Selected quotations", "count", "Requests where this vendor was selected."],
  ["orders", "Projects awarded", "count", "Purchase orders issued to the vendor."],
  ["completed", "Projects completed", "count", "Orders delivered, invoiced or paid."],
  ["cancelled", "Orders cancelled", "count", "Orders cancelled or refused by the vendor."],
  ["evaluations", "Approved evaluations", "count", "Evaluations an authorised person approved."],
  ["businessValue", "Business value", "money", "Value of the orders given to the vendor, without cancelled ones."],
  ["contribution", "Share of all vendor business", "percent", "Order value of the vendor / order value of all vendors."],
  ["recentOrders", "Projects awarded in the activity period", "count", "Orders issued within the activity period."],
  ["relationshipDays", "Length of the relationship", "days", "Days since the first request or order."],
  ["daysSinceActivity", "Days since the last activity", "days", "Days since the last request, answer, order or delivery."],
  ["markedInactive", "Set to inactive by a person", "flag", "1 when somebody switched the vendor to inactive."],
]);
export const partnerMetrics = (side: PartnerSide) => (side === "CLIENT" ? CLIENT_METRICS : VENDOR_METRICS);
export const metricDef = (side: PartnerSide, key: string) => partnerMetrics(side).find((m) => m.key === key);
export type Figures = Record<string, number | null>;

export interface PartnerCondition { metric: string; op: "min" | "max"; value: number; /** Skipped while the figure is not recorded, instead of failing */ ifKnown?: boolean }
export const PARTNER_TONES = { platinum: "#64748b", gold: "#b7791f", silver: "#7b8794", teal: "#0f766e", blue: "#2563eb", emerald: "#047857", cyan: "#0e7490", navy: "#1e3a8a", purple: "#7c3aed", green: "#15803d", amber: "#c2410c", red: "#b91c1c", grey: "#6b7280" } as const;
export type PartnerTone = keyof typeof PARTNER_TONES;
export const PARTNER_ICONS = ["gem", "crown", "medal", "award", "star", "shield", "handshake", "sprout", "pulse", "clock", "moon", "arrow-down", "sparkles", "badge-check", "tag", "search", "wrench", "trending-up"] as const;
export type PartnerIcon = (typeof PARTNER_ICONS)[number];
export interface PartnerClass {
  key: string; label: string; /** One word for small places */ short: string; description: string; tone: PartnerTone; icon: PartnerIcon; enabled: boolean;
  /** Higher is better. Only used to tell an upgrade from a downgrade. */
  rank: number;
  /** Only for companies with the minimum history */
  history: boolean;
  /** all: every condition must hold. any: one is enough. */
  match: "all" | "any"; when: PartnerCondition[];
}
export interface PartnerRules {
  classes: PartnerClass[];
  /** Months that count as recent */
  activityMonths: number;
  /** Requests (vendors: requests and orders) a company needs before classes marked "history" are possible */
  minHistory: number;
  /** A better class is given after the conditions held for so many days; a lower one likewise */
  upgradeAfterDays: number; downgradeAfterDays: number;
}
export interface ScoreRules {
  weights: Record<ScorePart, number>;
  /** Answers within this time get 100, after the slow limit 0 */
  fastHours: number; slowHours: number;
  /** Requests and orders a vendor needs before it gets a score */
  minRecords: number;
  /** Per cent of the weights that must be backed by recorded data */
  minCoverage: number;
}
export interface VendorRules extends PartnerRules { score: ScoreRules }

const c = (metric: string, op: "min" | "max", value: number, ifKnown = false): PartnerCondition => ({ metric, op, value, ...(ifKnown ? { ifKnown } : {}) });
const k = (key: string, label: string, short: string, tone: PartnerTone, icon: PartnerIcon, rank: number, history: boolean, description: string, when: PartnerCondition[], match: "all" | "any" = "all"): PartnerClass => ({ key, label, short, tone, icon, rank, history, description, when, match, enabled: true });

export const DEFAULT_CLIENT_RULES: PartnerRules = {
  activityMonths: 12, minHistory: 2, upgradeAfterDays: 0, downgradeAfterDays: 14,
  classes: [
    k("dormant", "Dormant Client", "Inactive", "grey", "moon", 0, false, "Worked with you before, but has been quiet for a long time.", [c("daysSinceActivity", "min", 180)]),
    k("new", "New Client", "New", "blue", "sparkles", 2, false, "Came to you only a short time ago. Too early for another class.", [c("requests", "max", 2), c("knownDays", "max", 90)]),
    k("platinum", "Platinum Partner", "Premium", "platinum", "gem", 9, true, "Your most valuable clients: high awarded business, awarded again and again.", [c("awardedValue", "min", 250000), c("won", "min", 5), c("recentWon", "min", 1), c("collectionRate", "min", 70, true)]),
    k("strategic", "Strategic Partner", "Strategic", "navy", "crown", 8, true, "Large awarded business and a steady flow of new requests.", [c("awardedValue", "min", 100000), c("won", "min", 3), c("recentRequests", "min", 4), c("recentWon", "min", 1)]),
    k("gold", "Gold Partner", "Regular", "gold", "medal", 7, true, "Awards projects regularly, with solid value.", [c("awardedValue", "min", 40000), c("won", "min", 3), c("recentWon", "min", 1)]),
    k("silver", "Silver Partner", "Regular", "silver", "award", 6, true, "Has awarded business and keeps asking.", [c("awardedValue", "min", 10000), c("won", "min", 1), c("recentRequests", "min", 1)]),
    k("emerging", "Emerging Client", "Growing", "teal", "sprout", 5, false, "A young relationship that already brought business.", [c("relationshipDays", "max", 365), c("requests", "min", 2), c("won", "min", 1)]),
    k("active", "Active Client", "Active", "green", "pulse", 4, true, "Sends requests regularly. Little or nothing awarded yet.", [c("recentRequests", "min", 3), c("daysSinceRequest", "max", 90)]),
    k("occasional", "Occasional Client", "Occasional", "cyan", "clock", 3, false, "Asks now and then.", [c("recentRequests", "min", 1), c("daysSinceRequest", "max", 120)]),
    k("low", "Low Engagement", "Low activity", "amber", "arrow-down", 1, false, "Few signs of activity lately. Worth a call.", [c("requests", "min", 1)]),
  ],
};

export const SCORE_PARTS = { quality: "Quality", delivery: "On-time delivery", response: "Response time", cost: "Cost competitiveness", completion: "Completion rate", communication: "Communication and reliability" } as const;
export type ScorePart = keyof typeof SCORE_PARTS;
export const DEFAULT_SCORE_RULES: ScoreRules = { weights: { quality: 25, delivery: 25, response: 15, cost: 15, completion: 10, communication: 10 }, fastHours: 24, slowHours: 120, minRecords: 3, minCoverage: 60 };
export const DEFAULT_VENDOR_RULES: VendorRules = {
  activityMonths: 12, minHistory: 3, upgradeAfterDays: 0, downgradeAfterDays: 14, score: DEFAULT_SCORE_RULES,
  classes: [
    k("inactive", "Inactive Vendor", "Inactive", "grey", "moon", 0, false, "No activity for a long time, or switched off by a person.", [c("daysSinceActivity", "min", 180), c("markedInactive", "min", 1)], "any"),
    k("improve", "Improvement Required", "Improve", "red", "wrench", 1, true, "The recorded performance is below what you need.", [c("score", "max", 49)]),
    k("elite", "Elite Partner", "Exceptional", "emerald", "gem", 9, true, "Excellent quality and delivery, proven on many projects.", [c("score", "min", 88), c("completed", "min", 5), c("quality", "min", 85), c("delivery", "min", 90)]),
    k("preferred", "Preferred Partner", "Preferred", "navy", "crown", 8, true, "A strong record. First choice for suitable projects.", [c("score", "min", 75), c("completed", "min", 3), c("delivery", "min", 80)]),
    k("premium", "Premium Vendor", "Quality", "purple", "star", 7, true, "Stands out for the quality of its work.", [c("quality", "min", 85), c("completed", "min", 2), c("score", "min", 65)]),
    k("reliable", "Reliable Vendor", "Reliable", "cyan", "shield", 6, true, "Delivers on time and answers dependably.", [c("score", "min", 65), c("delivery", "min", 75), c("communication", "min", 70)]),
    k("competitive", "Competitive Vendor", "Value", "teal", "tag", 5, true, "Good prices. This says nothing yet about quality or delivery.", [c("cost", "min", 90), c("quotes", "min", 3)]),
    k("emerging", "Emerging Vendor", "Rising", "blue", "sprout", 4, false, "New to you, with promising first answers.", [c("relationshipDays", "max", 180), c("quotes", "min", 1), c("responseRate", "min", 60)]),
    k("active", "Active Vendor", "Active", "green", "pulse", 3, false, "Answers requests at the moment.", [c("daysSinceActivity", "max", 90), c("answered", "min", 2)]),
    k("evaluation", "Under Evaluation", "Review", "amber", "search", 2, false, "Too few results for a judgement. Keep collecting experience.", [c("orders", "min", 0)]),
  ],
};
export const NO_CLASS = { label: "Insufficient data", short: "No data", text: "There is not enough recorded history for a class yet." };

export interface Reason { metric: string; op: "min" | "max"; value: number; actual: number | null; ok: boolean; /** Not checked, because nothing was recorded */ skipped?: boolean }
const check = (w: PartnerCondition, f: Figures): Reason => {
  const actual = f[w.metric] ?? null; const skipped = actual === null && !!w.ifKnown;
  return { metric: w.metric, op: w.op, value: w.value, actual, ok: skipped || (actual !== null && (w.op === "min" ? actual >= w.value : actual <= w.value)), ...(skipped ? { skipped } : {}) };
};
export const historyOf = (side: PartnerSide, f: Figures) => (f.requests ?? 0) + (side === "VENDOR" ? f.orders ?? 0 : 0);
export function holds(side: PartnerSide, x: PartnerClass, f: Figures, r: PartnerRules): { ok: boolean; reasons: Reason[] } {
  const reasons = x.when.map((w) => check(w, f));
  // A class without conditions would catch everybody, so it never applies on its own.
  const ok = !!reasons.length && (x.match === "any" ? reasons.some((y) => y.ok && !y.skipped) : reasons.every((y) => y.ok) && reasons.some((y) => !y.skipped));
  return { ok: ok && (!x.history || historyOf(side, f) >= r.minHistory), reasons };
}
export interface Verdict { key: string | null; reasons: Reason[]; /** The next better class and what is missing for it */ next: { key: string; missing: Reason[]; history: number | null } | null }
/** The class these figures lead to, with the reason. */
export function classify(side: PartnerSide, f: Figures, r: PartnerRules): Verdict {
  const on = r.classes.filter((x) => x.enabled); const hit = on.find((x) => holds(side, x, f, r).ok) ?? null;
  // A young relationship cannot be had again, so such a class is never shown as the next step.
  const better = on.filter((x) => x.rank > (hit?.rank ?? -1) && x.rank >= 5 && x.when.length && !holds(side, x, f, r).reasons.some((y) => !y.ok && y.metric === "relationshipDays" && y.op === "max")).sort((a, b) => a.rank - b.rank)[0] ?? null;
  const miss = better ? holds(side, better, f, r).reasons.filter((y) => !y.ok) : []; const short = better?.history && historyOf(side, f) < r.minHistory ? r.minHistory : null;
  return { key: hit?.key ?? null, reasons: hit ? holds(side, hit, f, r).reasons : [], next: better && (miss.length || short) ? { key: better.key, missing: miss, history: short } : null };
}

export interface Standing { classKey: string | null; since: Date; previousKey: string | null; pendingKey: string | null; pendingSince: Date | null }
export const rankOf = (r: PartnerRules, key: string | null) => (key === null ? -1 : r.classes.find((x) => x.key === key)?.rank ?? -1);
/** Whether a new verdict takes effect now or first has to hold for the days the rules ask for. */
export function settle(old: Standing | null, key: string | null, r: PartnerRules, now: Date, /** After a change of the rules nobody waits */ atOnce = false): Standing & { moved: "UP" | "DOWN" | "SAME" | null } {
  if (!old) return { classKey: key, since: now, previousKey: null, pendingKey: null, pendingSince: null, moved: null };
  if (old.classKey === key) return { ...old, pendingKey: null, pendingSince: null, moved: null };
  const from = rankOf(r, old.classKey), to = rankOf(r, key); const up = to > from; const known = old.classKey !== null && key !== null && r.classes.some((x) => x.key === old.classKey && x.enabled);
  // Rank 0 (dormant, inactive) already waited for its own number of quiet days.
  const wait = atOnce || !known || to === 0 || from === 0 ? 0 : up ? r.upgradeAfterDays : r.downgradeAfterDays;
  const sinceAt = old.pendingKey === key && old.pendingSince ? old.pendingSince : now;
  if (wait > 0 && +now - +sinceAt < wait * 86400_000) return { ...old, pendingKey: key, pendingSince: sinceAt, moved: null };
  return { classKey: key, since: now, previousKey: old.classKey, pendingKey: null, pendingSince: null, moved: old.classKey === null || key === null || to === from ? "SAME" : up ? "UP" : "DOWN" };
}

export interface VendorScore { score: number | null; coverage: number; parts: { key: ScorePart; label: string; value: number | null; weight: number }[]; /** Why there is no score */ missing: "records" | "coverage" | null }
/** The score out of 100. Parts without recorded data are left out, and with too little data there is no score. */
export function partnerScore(f: Figures, r: ScoreRules): VendorScore {
  const parts = (Object.keys(SCORE_PARTS) as ScorePart[]).map((key) => ({ key, label: SCORE_PARTS[key], value: f[key] ?? null, weight: Math.max(0, r.weights[key] ?? 0) }));
  const all = parts.reduce((a, p) => a + p.weight, 0), known = parts.filter((p) => p.value !== null && p.weight > 0), w = known.reduce((a, p) => a + p.weight, 0); const coverage = all ? Math.round((w / all) * 100) : 0;
  const missing = historyOf("VENDOR", f) < r.minRecords ? "records" as const : !w || coverage < r.minCoverage ? "coverage" as const : null;
  return { score: missing ? null : Math.round(known.reduce((a, p) => a + p.value! * p.weight, 0) / w), coverage, parts, missing };
}

/** Problems in a set of rules, in words a person can act on. */
export function ruleProblems(side: PartnerSide, r: PartnerRules & { score?: ScoreRules }): string[] {
  const out: string[] = []; const names = new Set<string>();
  if (!r.classes.some((x) => x.enabled)) out.push("At least one class must be switched on.");
  for (const x of r.classes) {
    if (names.has(x.label.trim().toLowerCase())) out.push(`The name "${x.label}" is used twice.`); names.add(x.label.trim().toLowerCase());
    if (x.enabled && !x.when.length) out.push(`"${x.label}" needs at least one condition.`);
    for (const w of x.when) if (!metricDef(side, w.metric)) out.push(`"${x.label}" uses a figure that does not exist.`);
    // Asking a lot is not business, and a low price is not performance.
    if (side === "CLIENT" && x.enabled && ["platinum", "strategic", "gold", "silver"].includes(x.key) && !x.when.some((w) => !w.ifKnown && w.op === "min" && w.value > 0 && ["won", "awardedValue", "confirmedRevenue", "collectedValue", "recentWon", "recentAwardedValue"].includes(w.metric))) out.push(`"${x.label}" needs a condition on awarded projects or on awarded, confirmed or collected money. The number of requests alone is not enough.`);
    if (side === "VENDOR" && x.enabled && ["elite", "preferred"].includes(x.key) && !x.when.some((w) => !w.ifKnown && w.op === "min" && w.value > 0 && ["score", "quality", "delivery", "completed"].includes(w.metric))) out.push(`"${x.label}" needs a condition on the score, quality, delivery or completed projects. A low price alone is not enough.`);
  }
  if (r.score && Object.values(r.score.weights).reduce((a, b) => a + b, 0) !== 100) out.push("The weights of the score must add up to 100.");
  if (r.score && r.score.slowHours <= r.score.fastHours) out.push("The slow limit must be longer than the fast limit.");
  return out;
}

export interface PartnerRow { side: PartnerSide; classKey: string | null; rank: number; score: number | null; figures: Figures; status?: string; verified?: boolean }
export interface PartnerGroup { key: string; label: string; text: string; test: (r: PartnerRow, quietDays: number) => boolean }
const n = (r: PartnerRow, m: string) => r.figures[m] ?? 0; const quiet = (r: PartnerRow, d: number) => (r.figures.daysSinceActivity ?? -1) >= d;
/** Groups for lists, dashboards and exports, so a number on a dashboard always opens exactly the records it counted. */
export const CLIENT_GROUPS: PartnerGroup[] = [
  { key: "active", label: "Active clients", text: "Sent a request in the activity period and are not dormant.", test: (r, d) => n(r, "recentRequests") > 0 && !quiet(r, d) },
  { key: "inactive", label: "Inactive clients", text: "Worked with you before, but without any activity since the limit for dormant clients.", test: quiet },
  { key: "regular", label: "Regular business clients", text: "On average at least one request in every quarter of the activity period.", test: (r) => n(r, "requestsPerQuarter") >= 1 },
  { key: "occasional", label: "Occasional clients", text: "Requests in the activity period, but fewer than one in a quarter.", test: (r) => n(r, "recentRequests") > 0 && n(r, "requestsPerQuarter") < 1 },
  { key: "new", label: "New clients", text: "First request, or first entry in the list, within the last 90 days.", test: (r) => r.figures.knownDays !== null && n(r, "knownDays") <= 90 },
  { key: "no_recent", label: "Clients with no recent business", text: "No project awarded in the activity period.", test: (r) => n(r, "recentWon") === 0 },
  { key: "awarded", label: "Clients with awarded projects", text: "Awarded at least one project.", test: (r) => n(r, "won") > 0 },
  { key: "asking", label: "Many requests, no award", text: "At least 5 requests and no awarded project.", test: (r) => n(r, "requests") >= 5 && n(r, "won") === 0 },
  { key: "growing", label: "Growing relationships", text: "At least 20% more requests than in the period before.", test: (r) => n(r, "growth") >= 20 && n(r, "recentRequests") >= 2 },
  { key: "declining", label: "Declining relationships", text: "At least 30% fewer requests than in the period before.", test: (r) => n(r, "growth") <= -30 },
  { key: "unknown", label: "No history yet", text: "Nothing was recorded for these clients yet.", test: (r) => n(r, "requests") === 0 },
];
export const HIGH_SCORE = 75, LOW_SCORE = 50;
export const VENDOR_GROUPS: PartnerGroup[] = [
  { key: "active", label: "Active vendors", text: "Not switched off, with activity since the limit for inactive vendors.", test: (r, d) => r.status !== "INACTIVE" && r.figures.daysSinceActivity !== null && !quiet(r, d) },
  { key: "inactive", label: "Inactive vendors", text: "Switched off by a person, or without activity since the limit.", test: (r, d) => r.status === "INACTIVE" || quiet(r, d) },
  { key: "approved", label: "Approved vendors", text: "Their details were checked by a person.", test: (r) => !!r.verified },
  { key: "pending", label: "Pending verification", text: "Nobody checked the details of these vendors yet.", test: (r) => !r.verified },
  { key: "high", label: "High-performing vendors", text: `Score of ${HIGH_SCORE} or more.`, test: (r) => (r.score ?? -1) >= HIGH_SCORE },
  { key: "low", label: "Low-performing vendors", text: `Score below ${LOW_SCORE}.`, test: (r) => r.score !== null && r.score < LOW_SCORE },
  { key: "unscored", label: "Insufficient data", text: "Not enough recorded results for a score.", test: (r) => r.score === null },
  { key: "business", label: "Vendors with orders", text: "Received at least one order.", test: (r) => n(r, "orders") > 0 },
  { key: "unused", label: "Never asked", text: "No request was ever sent to these vendors.", test: (r) => n(r, "requests") + n(r, "orders") === 0 },
];
export const partnerGroups = (side: PartnerSide) => (side === "CLIENT" ? CLIENT_GROUPS : VENDOR_GROUPS);
/** Days without activity after which a company counts as inactive: the limit in the rules of the dormant class. */
export const quietDays = (r: PartnerRules) => r.classes.filter((x) => x.rank === 0).flatMap((x) => x.when.filter((w) => w.metric === "daysSinceActivity" && w.op === "min").map((w) => w.value))[0] ?? 180;

// ------------------------------------------------------------------ Columns of the exports
export interface PartnerColumn { k: string; label: string; /** Only for people who may see the value */ money?: boolean; /** Chosen at the start */ on?: boolean; unit?: MetricUnit }
const own = (l: [string, string, boolean?][]): PartnerColumn[] => l.map(([k2, label, on]) => ({ k: k2, label, ...(on ? { on } : {}) }));
/** A class can only be worked out from these figures; the columns repeat them so that a list explains itself. */
const figures = (l: MetricDef[], on: string[], skip: string[] = []): PartnerColumn[] => l.filter((m) => !skip.includes(m.key)).map((m) => ({ k: m.key, label: m.label, unit: m.unit, ...(isMoney(m) ? { money: true } : {}), ...(on.includes(m.key) ? { on: true } : {}) }));
export const CLIENT_EXPORT: PartnerColumn[] = [
  ...own([["code", "Client ID", true], ["name", "Client", true], ["class", "Classification", true], ["short", "Short label"], ["since", "Classified since"], ["owner", "Relationship Owner", true], ["category", "Business category"], ["industry", "Industry", true], ["country", "Country", true], ["region", "Region"], ["city", "City"], ["website", "Website"], ["contact", "Contact person"], ["email", "E-mail"], ["phone", "Phone"], ["currency", "Currency"], ["paymentTerms", "Payment terms"], ["added", "Added on"], ["firstAt", "First request on"], ["lastAt", "Last activity on", true]]),
  ...figures(CLIENT_METRICS, ["requests", "submitted", "won", "lost", "winRate", "awardedValue", "collectedValue"], ["invoicedValue"]),
];
export const VENDOR_EXPORT: PartnerColumn[] = [
  ...own([["code", "Vendor ID", true], ["name", "Vendor", true], ["class", "Classification", true], ["short", "Short label"], ["since", "Classified since"], ["status", "Status", true], ["verified", "Verification", true], ["services", "Service categories", true], ["country", "Country", true], ["region", "Region"], ["city", "City"], ["countriesCovered", "Countries covered"], ["website", "Website"], ["contact", "Contact person"], ["email", "E-mail"], ["phone", "Phone"], ["currency", "Currency"], ["paymentTerms", "Payment terms"], ["added", "Added on"], ["firstAt", "First request on"], ["lastAt", "Last activity on", true]]),
  ...figures(VENDOR_METRICS, ["score", "requests", "responseRate", "orders", "completed"], ["markedInactive"]),
];
export const partnerColumns = (side: PartnerSide) => (side === "CLIENT" ? CLIENT_EXPORT : VENDOR_EXPORT);
/** More columns than this cannot be read on a page. */
export const PDF_COLUMNS = 14;
